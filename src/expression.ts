import { tokenize } from './tokenize';
import type { MeasurementType, Unit } from './types';
import { FACTOR, typeOf } from './units';
import { K, type Known, SPACE_BEFORE, TIGHT } from './words';

export interface Part {
  value: number;
  unit: Unit;
}

export let tokens: Known[];
export let texts: string[];
let at = 0;

export function scan<T>(input: string, fuzzy: boolean | undefined, run: () => T): T | null {
  const found = tokenize(input, fuzzy);
  if (!found) return null;
  const known = tokens;
  const pieces = texts;
  const from = at;
  tokens = found[0];
  texts = found[1];
  at = 0;
  try {
    return run();
  } finally {
    tokens = known;
    texts = pieces;
    at = from;
  }
}
export const wholeNumber = (): number => {
  at = 0;
  const value = readNumber();
  return kindAt() ? 0 : value;
};
export const kindAt = (ahead = 0): number => tokens[at + ahead].kind;
export const skip = (kinds: number): boolean => !!(tokens[at].kind & kinds) && !!++at;

function step(): void {
  const digits = kindAt() & K.Number;
  at++;
  if (
    kindAt() & K.Hyphen &&
    tokens[at].value === TIGHT &&
    kindAt(1) & (digits ? K.Spoken : K.Numeric | K.Period)
  )
    at++;
}

function andAHalf(): boolean {
  const from = at;
  step();
  if (kindAt() & K.A) {
    step();
    if (kindAt() & K.Half) {
      step();
      return true;
    }
  }
  at = from;
  return false;
}

function readNumber(brief?: boolean): number {
  if (kindAt() & (K.A | K.An)) {
    step();
    if (!(kindAt() & (K.Word | K.Times))) return NaN;
  } else if (!(kindAt() & (K.Number | K.Word | K.Times | K.Point))) return NaN;
  let total = 0;
  let current = 0;
  let count = 0;
  let last = 0;
  let scale = 0;
  let hundred = false;
  let thousand = false;
  let and = 0;
  let point = false;
  let half = false;
  while (!point) {
    const { kind, value } = tokens[at];
    if (kind & K.And) {
      if (and || brief) break;
      if ((half = andAHalf())) break;
      and = at;
      step();
      continue;
    }
    if (kind & K.Point) {
      if ((total + current) % 1) break;
      point = true;
    } else if (kind & (K.Number | K.Word)) {
      const spoken = kind & K.Word ? value : 0;
      if (count) {
        if (count < 2 && last > 0 && last < 10 && spoken > 19) {
          current *= 100;
          hundred = true;
        } else if (scale ? value >= scale : last < 10 || last % 10 || value <= 0 || value >= 10)
          break;
      }
      current += value;
      last = spoken;
      scale = 0;
    } else if (kind & K.Times) {
      if (value > 100 ? thousand : hundred) break;
      current = (current || 1) * value;
      hundred = value < 1000;
      if (!hundred) {
        thousand = true;
        total += current;
        current = 0;
      }
      scale = value;
    } else break;
    and = 0;
    count++;
    step();
  }
  let result = total + current;
  if (and) {
    at = and;
    return result;
  }
  if (point) {
    let digits = '';
    while (
      kindAt() & K.Number ? !texts[at].includes('.') : kindAt() & K.Word && tokens[at].value < 10
    ) {
      digits += kindAt() & K.Word ? `${tokens[at].value}` : texts[at];
      step();
    }
    if (!digits) return NaN;
    result += +`0.${digits}`;
    half = !brief && !!(kindAt() & K.And) && andAHalf();
  }
  if (half) {
    if (result % 1) return NaN;
    let previous = result;
    result += 0.5;
    while (kindAt() & K.Times && tokens[at].value > previous) {
      previous = tokens[at].value;
      result *= previous;
      step();
    }
  }
  return result;
}

const closes = (open: number): boolean =>
  tokens[at].value === tokens[open].value + 1 && skip(K.Close);

function readUnit(prefix: boolean): Unit | undefined {
  const from = at;
  const open = skip(K.Open);
  if (kindAt() & K.Unit || (!prefix && kindAt() & K.Hash)) {
    const text = texts[at];
    const { unit = 'lb' } = tokens[at++];
    if ((!open || closes(from)) && (!prefix || skip(K.Colon) || open || !/^(in|m|\W)$/.test(text)))
      return unit;
  }
  at = from;
  return;
}

function readPart(bareUnit?: Unit): Part | undefined {
  let unit = kindAt() & (K.Unit | K.Open) ? readUnit(true) : undefined;
  const after = at;
  let value = readNumber();
  if (isNaN(value)) return;
  if (unit) {
    if (readUnit(false)) {
      at = after;
      value = readNumber(true);
    }
  } else {
    if (
      kindAt() & K.Hyphen &&
      tokens[at].value === TIGHT &&
      kindAt(1) & K.Unit &&
      /\w/.test(texts[at + 1])
    )
      at++;
    unit = readUnit(false) ?? (value > 0 ? bareUnit : undefined);
  }
  return unit && { value, unit };
}

const ended = (): boolean => texts[at - 1].endsWith('.');

export function expression(bracket?: boolean): Part[] | undefined {
  const from = at;
  if (bracket) {
    at++;
    const inner = expression();
    if (inner) {
      const last = at - 1;
      const dot = ended();
      if (closes(from)) {
        const tall = skip(K.Tall);
        if (tall && (typeOf(inner[0].unit) === 'weight' || tokens[last].kind & (K.Period | K.Tall)))
          return;
        if ((tall || !dot) && !ended()) skip(K.Period);
        return inner;
      }
    }
    at = from;
  }
  let named: MeasurementType | undefined;
  if (kindAt() >= 256) {
    if (skip(K.I)) {
      if (skip(K.Weigh)) named = 'weight';
      else if (!skip(K.Am)) return;
    } else if (skip(K.Weigh)) {
      skip(K.Hyphen);
      if (texts[at++] !== 'in' || texts[at] !== ':') return;
      at++;
      named = 'weight';
    } else if (!skip(K.Im)) {
      const my = skip(K.My);
      if (kindAt() & (K.Height | K.Weight)) {
        named = texts[at++] as MeasurementType;
        skip(K.Is | K.Colon);
      } else if (my) return;
    }
    skip(K.About);
  }

  const prefixed = kindAt() & (K.Unit | K.Open);
  const first = readPart();
  if (!first) return;
  const matches = [first];
  const { unit } = first;
  const type = typeOf(unit);
  const smaller = unit === 'ft' ? 'in' : unit === 'm' ? 'cm' : undefined;
  const join = at;
  const kind = kindAt();
  let open = kind & K.Open;
  if (
    kind & (K.Hyphen | K.Minus | K.Dash) &&
    (prefixed || (kind & K.Hyphen && tokens[at].value <= SPACE_BEFORE))
  )
    return;
  if (skip(K.Comma)) skip(K.Minus);
  else skip(K.Open | K.And | K.Hyphen | K.Minus | K.Dash);
  let next = readPart(kind & (K.Open | K.Comma) ? undefined : smaller);
  if (!next && open) {
    at = join;
    next = readPart();
    open = 0;
  }
  if (
    next &&
    next.unit === smaller &&
    first.value % 1 === 0 &&
    next.value < FACTOR[unit] &&
    (!open || closes(join))
  )
    matches.push(next);
  else at = join;
  if ((named ?? type) !== type || (skip(K.Tall) && type === 'weight')) return;
  if (!ended()) skip(K.Period);
  return matches;
}
