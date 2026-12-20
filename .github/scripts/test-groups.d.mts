export function findChildProcessTests(testsDir?: string): string[];
export function testGroups(
  testsDir?: string
): Record<'unit' | 'subprocess' | 'git-isolation', string[]>;
