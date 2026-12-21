import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const EXACT_VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const PACKAGE_MANAGER = /^pnpm@(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\+sha512\.[a-f0-9]{128}$/;
const NPX_CALL = /\bnpx(?:[ \t]+--yes)?[ \t]+(@?[\w./-]+)(?:@([^\s"'\\]+))?/g;
const BUILT_ALLOWLIST_KEYS = [
  'onlyBuiltDependencies',
  'onlyBuiltDependenciesFile',
  'neverBuiltDependencies',
  'ignoredBuiltDependencies',
] as const;

type Manifest = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  packageManager?: string;
  pnpm?: Record<string, unknown>;
};

type VersionEntry = { path: string; version: string };

function dependencyMaps(manifest: Manifest): VersionEntry[] {
  const sections = [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
  ] as const;
  return sections.flatMap(section =>
    Object.entries(manifest[section] ?? {}).map(([name, version]) => ({
      path: `${section}.${name}`,
      version,
    }))
  );
}

function overrideVersions(manifest: Manifest): VersionEntry[] {
  const overrides = manifest.pnpm?.overrides;
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) return [];
  return Object.entries(overrides as Record<string, unknown>)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([name, version]) => ({ path: `pnpm.overrides.${name}`, version }));
}

function rangedVersions(manifest: Manifest): string[] {
  return [...dependencyMaps(manifest), ...overrideVersions(manifest)]
    .filter(({ version }) => !EXACT_VERSION.test(version))
    .map(({ path, version }) => `${path}=${version}`);
}

function runtimeDependencies(manifest: Manifest): string[] {
  return Object.keys(manifest.dependencies ?? {});
}

function builtDependencyAllowlists(manifest: Manifest): string[] {
  const pnpm = manifest.pnpm ?? {};
  return BUILT_ALLOWLIST_KEYS.flatMap(key => {
    const value = pnpm[key];
    if (value === undefined) return [];
    if (Array.isArray(value) && value.length === 0) return [];
    return [`pnpm.${key}=${JSON.stringify(value)}`];
  });
}

function saveExactEnabled(npmrc: string): boolean {
  return /^save-exact\s*=\s*true\s*$/m.test(npmrc);
}

function unpinnedNpxCalls(text: string): string[] {
  return [...text.matchAll(NPX_CALL)]
    .filter(([, , version]) => !version || !EXACT_VERSION.test(version))
    .map(([match]) => match.trim());
}

function toolFiles(): string[] {
  return [
    'package.json',
    ...readdirSync('.github/workflows')
      .filter(name => /\.ya?ml$/.test(name))
      .map(name => `.github/workflows/${name}`),
    ...readdirSync('.github/actions', { recursive: true, encoding: 'utf8' })
      .map(name => name.replace(/\\/g, '/'))
      .filter(name => /(?:^|\/)action\.ya?ml$/.test(name))
      .map(name => `.github/actions/${name}`),
  ];
}

describe('exact dependency and tool version pins', () => {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as Manifest;
  const npmrc = readFileSync('.npmrc', 'utf8');

  it('keeps package.json versions exact, with no runtime or build-script allowlists', () => {
    expect(rangedVersions(manifest)).toEqual([]);
    expect(runtimeDependencies(manifest)).toEqual([]);
    expect(builtDependencyAllowlists(manifest)).toEqual([]);
    expect(manifest.packageManager).toMatch(PACKAGE_MANAGER);
    expect(saveExactEnabled(npmrc)).toBe(true);
  });

  it('pins each npx package in scripts, workflows and actions to an exact version', () => {
    expect(
      toolFiles().flatMap(file =>
        unpinnedNpxCalls(readFileSync(file, 'utf8')).map(call => `${file}: ${call}`)
      )
    ).toEqual([]);
  });

  it('reports the pre-#281 caret ranges, unhashed packageManager and missing save-exact', () => {
    const past = {
      dependencies: { leftpad: '^1.0.0' },
      devDependencies: {
        '@changesets/cli': '^3.0.3',
        '@commitlint/cli': '^19.8.1',
        eslint: 'latest',
        vitest: '~4.1.0',
      },
      pnpm: {
        overrides: { 'typed-rest-client>qs': '^6.16.0' },
        onlyBuiltDependencies: ['esbuild'],
      },
      packageManager: 'pnpm@10.10.0',
    } satisfies Manifest;
    expect(rangedVersions(past)).toEqual([
      'dependencies.leftpad=^1.0.0',
      'devDependencies.@changesets/cli=^3.0.3',
      'devDependencies.@commitlint/cli=^19.8.1',
      'devDependencies.eslint=latest',
      'devDependencies.vitest=~4.1.0',
      'pnpm.overrides.typed-rest-client>qs=^6.16.0',
    ]);
    expect(runtimeDependencies(past)).toEqual(['leftpad']);
    expect(builtDependencyAllowlists(past)).toEqual(['pnpm.onlyBuiltDependencies=["esbuild"]']);
    expect(past.packageManager).not.toMatch(PACKAGE_MANAGER);
    expect(saveExactEnabled('')).toBe(false);
    expect(saveExactEnabled('# comment\nsave-exact=false\n')).toBe(false);
  });

  it('reports an npx call with no version, a range, or latest', () => {
    const script = [
      'npx publint --strict',
      'npx publint@^0.3.24 --strict',
      'npx --yes pnpm@latest audit',
      'npx publint@0.3.24 --strict',
      'npx --yes pnpm@11.29.1 --pm-on-fail=ignore audit',
      'npx @arethetypeswrong/cli@0.18.5 package.tgz',
    ].join('\n');
    expect(unpinnedNpxCalls(script)).toEqual([
      'npx publint',
      'npx publint@^0.3.24',
      'npx --yes pnpm@latest',
    ]);
  });
});
