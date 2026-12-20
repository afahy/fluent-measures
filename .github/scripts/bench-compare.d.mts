export type Medians = Map<string, number | null>;

export interface Report {
  files: {
    groups: { fullName: string; benchmarks: { name: string; median?: number }[] }[];
  }[];
}

export interface Row {
  group: string;
  name: string;
  before: number | null;
  after: number | null;
  change: number | null;
  verdict: '' | 'faster' | 'slower';
}

export function medians(report: Report): Medians;
export function compare(baseRuns: Medians[], headRuns: Medians[]): Row[];
export function problems(rows: Row[]): string[];
export function summary(rows: Row[], rounds: number): string;
