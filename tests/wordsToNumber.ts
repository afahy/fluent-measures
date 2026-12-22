import { parseMeasurement } from '../src';

export function wordsToNumber(text: string): number | null {
  const whole = parseMeasurement(text, { defaultUnit: 'lb' });
  if (whole) return whole.value;
  return parseMeasurement(`1 m ${text} cm`)?.matches[1]?.value === 0 ? 0 : null;
}
