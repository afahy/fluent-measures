export const REPORT: string;
export const WASM_REPORT: string;
export function apiReport(declarations: string, reportFile?: string): Promise<string>;
