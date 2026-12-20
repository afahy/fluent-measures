export interface Finding {
  advisory: string;
  package: string;
  summary: string;
}
export interface Accepted {
  advisory: string;
  package: string;
  reason: string;
}
export const ACCEPTED: string;
export function readReport(text: string): Finding[];
export function readAccepted(text: string): Accepted[];
export function compare(
  findings: Finding[],
  accepted: Accepted[]
): { open: Finding[]; unused: Accepted[] };
