import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { runScripts, shellCommands, workflowFiles } from './workflowSteps';

const EXACT_VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const PACKAGE_MANAGER = /^pnpm@[1-9]\d+\.(0|[1-9]\d*)\.(0|[1-9]\d*)\+sha512\.[a-f0-9]{128}$/;

type Versions = Record<string, string>;
type Settings = {
  overrides?: Versions;
  onlyBuiltDependencies?: string[];
  onlyBuiltDependenciesFile?: string;
  neverBuiltDependencies?: string[];
  allowBuilds?: Record<string, boolean>;
  dangerouslyAllowAllBuilds?: boolean;
  saveExact?: boolean;
};
type Manifest = {
  dependencies?: Versions;
  devDependencies?: Versions;
  optionalDependencies?: Versions;
  peerDependencies?: Versions;
  bundledDependencies?: string[] | boolean;
  bundleDependencies?: string[] | boolean;
  resolutions?: Versions;
  packageManager?: string;
  pnpm?: Settings;
  scripts?: Record<string, string>;
};

function rangedVersions(manifest: Manifest, workspace: Settings = {}): string[] {
  const sources = {
    dependencies: manifest.dependencies,
    devDependencies: manifest.devDependencies,
    optionalDependencies: manifest.optionalDependencies,
    peerDependencies: manifest.peerDependencies,
    resolutions: manifest.resolutions,
    'pnpm.overrides': manifest.pnpm?.overrides,
    'workspace.overrides': workspace.overrides,
  };
  return Object.entries(sources).flatMap(([section, versions]) =>
    Object.entries(versions ?? {})
      .filter(([, version]) => typeof version !== 'string' || !EXACT_VERSION.test(version))
      .map(([name, version]) => `${section}.${name}=${version}`)
  );
}

function runtimeDependencies(manifest: Manifest): string[] {
  const sections = [
    'dependencies',
    'optionalDependencies',
    'peerDependencies',
    'bundledDependencies',
    'bundleDependencies',
  ] as const;
  return sections.filter(section => {
    const value = manifest[section];
    return value === true || (value && Object.keys(value).length > 0);
  });
}

function buildPermissions(settings: Settings): string[] {
  const grants: string[] = [];
  if (settings.onlyBuiltDependencies?.length) grants.push('onlyBuiltDependencies');
  if (settings.onlyBuiltDependenciesFile) grants.push('onlyBuiltDependenciesFile');
  if (settings.neverBuiltDependencies !== undefined) grants.push('neverBuiltDependencies');
  if (Object.values(settings.allowBuilds ?? {}).includes(true)) grants.push('allowBuilds');
  if (settings.dangerouslyAllowAllBuilds) grants.push('dangerouslyAllowAllBuilds');
  return grants;
}

function npmrcProblems(text: string): string[] {
  const lines = text.split(/\r?\n/).map(line => line.replace(/[#;].*$/, '').trim());
  const save = lines.filter(line => /^save-exact\b/.test(line));
  const problems = lines.filter(
    line =>
      /^(?:dangerously-allow-all-builds|only-built-dependencies(?:-file)?|never-built-dependencies|allow-builds)\b/.test(
        line
      ) && !/^dangerously-allow-all-builds\s*=\s*false$/.test(line)
  );
  if (save.length !== 1 || !/^save-exact\s*=\s*true$/.test(save[0]))
    problems.push('expected save-exact=true');
  return problems;
}

function toolPackages([tool, ...args]: string[]): string[] {
  if (tool === 'pnpm' || tool === 'npm') {
    const subcommand = args.findIndex(arg => !arg.startsWith('-'));
    if (args[subcommand] !== (tool === 'pnpm' ? 'dlx' : 'exec')) return [];
    args.splice(subcommand, 1);
  } else if (tool !== 'npx' && tool !== 'pnpx') return [];

  const packages: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--package' || arg === '-p') packages.push(args[++i] ?? '');
    else if (/^(?:--package|-p)=/.test(arg)) packages.push(arg.slice(arg.indexOf('=') + 1));
    else if (arg === '--') {
      if (!packages.length) packages.push(args[i + 1] ?? '');
      break;
    } else if (!arg.startsWith('-')) {
      if (!packages.length) packages.push(arg);
      break;
    }
  }
  return packages.length ? packages : [''];
}

function unpinnedTools(script: string): string[] {
  return shellCommands(script)
    .filter(command =>
      toolPackages(command).some(spec => {
        const at = spec.lastIndexOf('@');
        return (
          at <= 0 ||
          !/^(?:@[\w.-]+\/)?[\w.-]+$/.test(spec.slice(0, at)) ||
          !EXACT_VERSION.test(spec.slice(at + 1))
        );
      })
    )
    .map(command => command.join(' '));
}

describe('exact dependency and tool version pins', () => {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as Manifest;
  const workspace = existsSync('pnpm-workspace.yaml')
    ? ((parse(readFileSync('pnpm-workspace.yaml', 'utf8')) as Settings | null) ?? {})
    : {};

  it('pins each version and installs only development dependencies', () => {
    expect(rangedVersions(manifest, workspace)).toEqual([]);
    expect(runtimeDependencies(manifest)).toEqual([]);
    expect(manifest.packageManager).toMatch(PACKAGE_MANAGER);
    expect(npmrcProblems(readFileSync('.npmrc', 'utf8'))).toEqual([]);
    expect(workspace.saveExact).not.toBe(false);
  });

  it('keeps dependency build scripts disabled', () => {
    expect(buildPermissions(manifest.pnpm ?? {})).toEqual([]);
    expect(buildPermissions(workspace)).toEqual([]);
  });

  it('pins tools in package scripts, workflow steps and local actions', () => {
    const files = workflowFiles();
    expect(files).toContain('.github/workflows/ci.yml');
    expect(files).toContain('.github/actions/setup/action.yml');
    const scripts = Object.entries(manifest.scripts ?? {}).map(([name, script]) => ({
      file: 'scripts.' + name,
      script,
    }));
    const steps = files.flatMap(file => runScripts(file).map(script => ({ file, script })));
    expect(
      [...scripts, ...steps].flatMap(({ file, script }) =>
        unpinnedTools(script).map(call => file + ': ' + call)
      )
    ).toEqual([]);
  });

  it('reports ranges like those before #281, resolutions and workspace overrides', () => {
    const past = {
      dependencies: { leftpad: '^1.0.0' },
      devDependencies: {
        '@changesets/cli': '^3.0.3',
        '@commitlint/cli': '^19.8.1',
        eslint: 'latest',
        vitest: '~4.1.0',
      },
      resolutions: { qs: '^6.0.0' },
      pnpm: { overrides: { 'typed-rest-client>qs': '^6.16.0' } },
      packageManager: 'pnpm@10.10.0',
    };
    expect(rangedVersions(past, { overrides: { glob: '^14.0.0' } })).toEqual([
      'dependencies.leftpad=^1.0.0',
      'devDependencies.@changesets/cli=^3.0.3',
      'devDependencies.@commitlint/cli=^19.8.1',
      'devDependencies.eslint=latest',
      'devDependencies.vitest=~4.1.0',
      'resolutions.qs=^6.0.0',
      'pnpm.overrides.typed-rest-client>qs=^6.16.0',
      'workspace.overrides.glob=^14.0.0',
    ]);
    expect(past.packageManager).not.toMatch(PACKAGE_MANAGER);
    expect('pnpm@9.15.0+sha512.' + 'a'.repeat(128)).not.toMatch(PACKAGE_MANAGER);
  });

  it('rejects consumer dependencies even at exact versions', () => {
    const dep = { leftpad: '1.0.0' };
    expect(
      runtimeDependencies({
        dependencies: dep,
        optionalDependencies: dep,
        peerDependencies: dep,
        bundledDependencies: ['leftpad'],
        bundleDependencies: true,
      })
    ).toEqual([
      'dependencies',
      'optionalDependencies',
      'peerDependencies',
      'bundledDependencies',
      'bundleDependencies',
    ]);
  });

  it('distinguishes build permissions from explicit denials', () => {
    expect(buildPermissions({ onlyBuiltDependencies: ['esbuild'] })).toEqual([
      'onlyBuiltDependencies',
    ]);
    expect(buildPermissions({ onlyBuiltDependenciesFile: 'allowed.json' })).toEqual([
      'onlyBuiltDependenciesFile',
    ]);
    expect(buildPermissions({ neverBuiltDependencies: [] })).toEqual(['neverBuiltDependencies']);
    expect(buildPermissions({ allowBuilds: { esbuild: true } })).toEqual(['allowBuilds']);
    expect(buildPermissions({ dangerouslyAllowAllBuilds: true })).toEqual([
      'dangerouslyAllowAllBuilds',
    ]);
    const denied = { allowBuilds: { esbuild: false }, ignoredBuiltDependencies: ['esbuild'] };
    expect(buildPermissions(denied)).toEqual([]);
  });

  it('requires an unambiguous save-exact and rejects build grants in .npmrc', () => {
    expect(npmrcProblems('')).toHaveLength(1);
    expect(npmrcProblems('# comment\nsave-exact=false\n')).toHaveLength(1);
    expect(npmrcProblems('save-exact=true\nsave-exact=false')).toHaveLength(1);
    expect(npmrcProblems('save-exact=true\ndangerously-allow-all-builds=true')).toEqual([
      'dangerously-allow-all-builds=true',
    ]);
  });

  it.each([
    'npx publint --strict',
    'npx publint@^0.3.24 --strict',
    'npx --yes pnpm@latest audit',
    'npx "publint"',
    "npx 'publint@latest'",
    'npx "$TOOL"',
    'npx \\\n  publint',
    'npx -p a@1.2.3 --package=b@latest tool',
    'pnpx publint',
    'pnpm dlx publint@latest',
    'npm exec -- publint',
    'npx -p=publint@latest publint',
    'pnpm --package=tool@latest dlx tool',
    'npx tool@1.2.3 && npx other@latest',
    'npx tool@1.2.3-alpha..1',
  ])('rejects floating or invalid tool versions in %s', script => {
    expect(unpinnedTools(script)).toHaveLength(1);
  });

  it('accepts exact tool versions and ignores comments and prose', () => {
    expect(
      unpinnedTools(
        [
          'npx publint@0.3.24 --strict; echo ok',
          'npx --yes pnpm@11.29.1 --pm-on-fail=ignore audit',
          'npx @arethetypeswrong/cli@0.18.5 package.tgz',
          'npx -y "publint@0.3.24" && npx --quiet tool@1.2.3',
          'npx --package=publint@0.3.24 publint',
          'npx -p a@1.2.3 -p b@1.2.3 tool',
          'pnpm dlx tool@1.2.3',
          'npm exec -- tool@1.2.3',
          'npx tool@1.2.3 -p forwarded',
          'echo $(npx publint@0.3.24)',
          '# npx publint',
          'echo "npx publint"',
        ].join('\n')
      )
    ).toEqual([]);
  });
});
