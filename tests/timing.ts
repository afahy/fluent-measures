import { cpuUsage } from 'node:process';
import { expect } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';

export const underStryker = '__stryker__' in globalThis || '__stryker2__' in globalThis;

export function parseWithin(
  raw: string,
  limit: number,
  options?: ParseOptions,
  note: (time: number, limit: number) => void = printNote
): ReturnType<typeof parseMeasurement> {
  const start = cpuUsage();
  const result = parseMeasurement(raw, options);
  const { user, system } = cpuUsage(start);
  const time = (user + system) / 1000;
  note(time, limit);
  expect(time).toBeLessThan(limit);
  return result;
}

function printNote(time: number, limit: number): void {
  console.warn(cpuTimeNote(time, limit));
}

export function cpuTimeNote(time: number, limit: number): string {
  return `parseWithin: ${Math.round(time)} ms of CPU time, limit ${limit} ms`;
}
