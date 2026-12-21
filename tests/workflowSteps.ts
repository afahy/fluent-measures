import { readdirSync, readFileSync } from 'node:fs';
import parseShell from 'shell-quote/parse.js';
import { parse } from 'yaml';

type Directory = { 'working-directory'?: string };
type Defaults = { defaults?: { run?: Directory } };
type Step = Directory & { run?: string; uses?: string };
type Steps = Defaults & { steps?: Step[] };
type Workflow = Defaults & {
  on?: string | string[] | Record<string, unknown>;
  permissions?: unknown;
  jobs?: Record<string, Steps>;
  runs?: Steps;
};

export function parseWorkflow(text: string): Workflow {
  return parse(text) as Workflow;
}

export function workflowFiles(): string[] {
  return [
    ...readdirSync('.github/workflows')
      .filter(name => /\.ya?ml$/.test(name))
      .map(name => `.github/workflows/${name}`),
    ...readdirSync('.github/actions', { recursive: true, encoding: 'utf8' })
      .map(name => name.replace(/\\/g, '/'))
      .filter(name => /(?:^|\/)action\.ya?ml$/.test(name))
      .map(name => `.github/actions/${name}`),
  ];
}

export function workflowSteps({ jobs, runs, defaults }: Workflow): Step[] {
  const groups = runs ? [runs] : Object.values(jobs ?? {});
  return groups.flatMap(group =>
    (group.steps ?? []).map(step => ({ ...defaults?.run, ...group.defaults?.run, ...step }))
  );
}

export function runScripts(file: string): string[] {
  return workflowSteps(parseWorkflow(readFileSync(file, 'utf8'))).flatMap(step => step.run ?? []);
}

export function shellCommands(script: string): string[][] {
  const commands: string[][] = [];
  const lines = script
    .replace(/\\\r?\n/g, '')
    .replace(/\$\{\{.*?\}\}/g, 'EXPRESSION')
    .split(/\r?\n/);
  for (const line of lines) {
    if (!/\b(?:pnpm|npm|npx|pnpx)\b/.test(line)) continue;
    let args: string[] = [];
    for (const token of parseShell(line, key => '$' + key)) {
      if (typeof token === 'string') {
        if (
          !args.length &&
          /^(?:\w+=.*|if|then|elif|do|!|env|exec|command|corepack|sudo|time)$/.test(token)
        )
          continue;
        args.push(token);
      } else if ('pattern' in token) {
        args.push(token.pattern);
      } else {
        if (args.length) commands.push(args);
        args = [];
      }
    }
    if (args.length) commands.push(args);
  }
  return commands;
}
