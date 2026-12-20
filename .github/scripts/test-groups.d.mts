export function findChildProcessTests(testsDir?: string): string[];
export function testGroups(
  testsDir?: string
): Record<'unit' | 'subprocess' | 'git-isolation', string[]>;
export function filterOverlaps(groups: Record<string, string[]>): [string, string, string][];
