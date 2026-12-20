import { matchAnyUnit } from './matchUnit';
import { normalizeCommaNumber } from './tokenize';
import { NEXT_PART, UNIT_TYPES } from './units';
import { Match, MeasurementType, Unit } from './types';

export type QualifiedMatch = Match & { unit: Unit };

function resolveUnit(raw: string, sep: string): Unit | null {
  if (/[a-z]/i.test(raw)) {
    return matchAnyUnit((raw.endsWith('.') ? raw.slice(0, -1) : raw).toLowerCase());
  }
  if (raw === '#') return sep ? null : 'lb';
  if (raw.length === 2) return !sep && /['’′]{2}/.test(raw) ? 'in' : null;
  return sep === '-' ? null : /['’′]/.test(raw) ? 'ft' : 'in';
}

function parseNumber(raw: string): number {
  return raw.includes(',') ? Number(normalizeCommaNumber(raw)) : +raw;
}

export function parseFastRegex(
  input: string,
  onlyType: MeasurementType | undefined
): QualifiedMatch[] | null | undefined {
  const match =
    /^(?:i(?:['’]m|\s+am)\s+|(i\s+weigh\s+|weigh(?:\s+|-)in\s*:\s*|(?:my\s+)?(?:height|weight)(?:[:=]\s*|\s+(?:[:=]\s*|is\s+)?)))?(?:(?:about|around|roughly|approximately|approx\.)\s+)?([.,]?\d{1,15}(?:[.,]\d{1,15}){0,4})(\s*|-)([#"”″'’′]{1,2}|[a-z]{1,11}\.?)(?:(,\s+|-\s*|\s+(?:,\s+|and\s+)?)?(\.?\d{1,15}(?:[.,]\d{1,15}){0,4})(?:(\s*|-)([#"”″'’′]{1,2}|[a-z]{1,11}\.?))?)?(\.\s*|\s+(?:tall(?:\.\s*|\s+(?:\.\s*)?)?|\.\s*)?)?$/i.exec(
      input
    );
  if (!match) return undefined;

  const u1Raw = match[4];
  const u1 = resolveUnit(u1Raw, match[3]);
  if (!u1) return undefined;

  const joiner = match[5] as string | undefined;
  const v2Raw = match[6] as string | undefined;
  const u2Raw = match[8] as string | undefined;
  const nextUnit = NEXT_PART[u1];
  if (v2Raw && (!nextUnit || (u2Raw && resolveUnit(u2Raw, match[7]) !== nextUnit))) {
    return undefined;
  }

  const tail = match[9] as string | undefined;
  const isTall = !!tail && /t/i.test(tail);
  const type = UNIT_TYPES[u1];
  if (
    (!u2Raw && joiner?.includes(',')) ||
    (isTall && type !== 'height') ||
    (!isTall && tail?.includes('.') && (v2Raw ? u2Raw : u1Raw)?.endsWith('.')) ||
    (match[1] && (/w/i.test(match[1]) ? 'weight' : 'height') !== type) ||
    (onlyType && onlyType !== type)
  ) {
    return null;
  }

  const v1 = parseNumber(match[2]);
  if (!(v1 >= 0)) return undefined;
  if (!v2Raw) return [{ value: v1, unit: u1 }];

  const v2 = parseNumber(v2Raw);
  if (!(v2 >= 0)) return undefined;
  return !Number.isInteger(v1) || v2 >= (u1 === 'ft' ? 12 : 100) || (!u2Raw && !v2)
    ? null
    : [
        { value: v1, unit: u1 },
        { value: v2, unit: nextUnit! },
      ];
}
