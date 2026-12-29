import { START, STRICT_START, type Token, tokenize } from './tokenize';
import type { MeasurementType, Unit } from './types';
import { FACTOR, typeOf } from './units';
import { Bit, K } from './words';

export interface Part {
  value: number;
  unit: Unit;
}

export type Parts = [first: Part, second: Part | undefined];

export let at: Token;
let pull: () => Token;

export function scan<T>(
  input: string,
  fuzzy: boolean | undefined,
  run: (input: string) => T,
  strict?: boolean
): T | null {
  const source = pull;
  const from = at;
  try {
    if (strict !== undefined && !(strict && input.length <= 26 ? STRICT_START : START).test(input))
      return null;
    at = { text: '', next: undefined } as Token;
    pull = tokenize(input, fuzzy);
    return run(input);
  } finally {
    at = from;
    pull = source;
    if (input.length > 1000) /$/.test('');
  }
}
export const token = (ahead?: number, from = at): Token => {
  from = from.next ??= pull();
  return ahead ? token(ahead - 1, from) : from;
};
export const kindAt = (ahead?: number): number => token(ahead).known.kind;
const advance = (): Token => (at = token());
export const skip = (kinds: number): boolean => !!(kindAt() & kinds && advance());
const skipBit = (index: Bit): boolean => skip(1 << index);

function step(): void {
  advance();
  if (
    token().text === '-' &&
    kindAt(1) & (at.known.kind & K.Number ? K.Spoken : K.Numeric | K.Period)
  )
    advance();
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
  let starts = K.Number | K.Word | K.Times | K.Point;
  if (kindAt() & (K.A | K.An)) {
    step();
    starts = K.Word | K.Times;
  }
  if (!(kindAt() & starts)) return NaN;
  let thousands = 0;
  let current = 0;
  let count = 0;
  let last = 0;
  let scale = 0;
  let hundred: boolean | undefined;
  let and: Token | undefined;
  let point: boolean | undefined;
  let half: boolean | undefined;
  while (!point && token().text) {
    const { kind, value } = token().known;
    if (kind & K.And) {
      if (and || brief) break;
      if ((half = andAHalf())) break;
      and = at;
      step();
      continue;
    }
    if (kind & K.Point) {
      if ((thousands + current) % 1) break;
      point = true;
    } else if (kind & (K.Number | K.Word)) {
      const spoken = kind & K.Word ? value : 0;
      if (count) {
        if (count === 1 && spoken > 19 && last && last < 10) {
          current *= 100;
          hundred = true;
        } else if (scale ? value >= scale : last % 10 || !last || !value || value >= 10) break;
      }
      current += value;
      last = spoken;
      scale = 0;
    } else if (kind & K.Times) {
      if (value === 100 ? hundred : thousands) break;
      current = (current || 1) * value;
      hundred = value === 100;
      if (!hundred) {
        thousands = current;
        current = 0;
      }
      scale = value;
    } else break;
    and = undefined;
    count++;
    step();
  }
  let result = thousands + current;
  if (and) at = and;
  if (point) {
    let digits = '';
    let chunk = '';
    const from = token();
    while (
      kindAt() & K.Number
        ? !token().text.includes('.')
        : kindAt() & K.Word && token().known.value < 10
    ) {
      // Stryker disable next-line ConditionalExpression,EqualityOperator,BlockStatement: the length of a chunk changes only the memory, which tests/hugeInputs.test.ts limits
      if (chunk.length > 9) {
        digits += chunk;
        chunk = '';
      }
      chunk += String(kindAt() & K.Number ? token().text : token().known.value);
      step();
      from.next = at.next;
      at = from;
    }
    if (!chunk) return NaN;
    from.text = digits + chunk;
    from.known = { kind: K.Number, value: 0 };
    result += +`0.${from.text}`;
    half = !brief && !!(kindAt() & K.And && andAHalf());
  }
  if (half) {
    if (result % 1) return NaN;
    let previous = result;
    result += 0.5;
    while (kindAt() & K.Times && token().known.value > previous) {
      previous = token().known.value;
      result *= previous;
      step();
    }
  }
  return result;
}

const closes = (from: Token): boolean =>
  token().known.value === from.next!.known.value + 1 && skipBit(Bit.Close);

function readUnit(prefix?: boolean): Unit | undefined {
  const from = at;
  const open = skipBit(Bit.Open);
  const { known, text } = advance();
  if (known.kind & (prefix ? K.Unit : K.Unit | K.Hash)) {
    if (
      (!open || closes(from)) &&
      (!prefix || skipBit(Bit.Colon) || open || (text.length > 1 && text !== 'in'))
    )
      return known.kind & K.Unit ? known.unit : 'lb';
  }
  at = from;
  return;
}

function readPart(bareUnit?: Unit): Part | undefined {
  const first = token();
  if (first.known.kind & (K.Number | K.Word) && kindAt(1) & K.Unit) {
    at = first.next!;
    return { value: first.known.value, unit: at.known.unit! };
  }
  let unit = readUnit(true);
  const after = at;
  let value = readNumber();
  if (!(value >= 0)) return;
  if (unit) {
    if (readUnit()) {
      at = after;
      value = readNumber(true);
    }
  } else {
    if (token().text === '-' && kindAt(1) & K.Unit && /\w/.test(token(1).text)) advance();
    unit = readUnit() || (value > 0 && (after.text || !kindAt()) ? bareUnit : undefined);
  }
  if (unit) return { value, unit };
}

export const ended = (from: Token = at): boolean => from.text.endsWith('.');

export function expression(bracket?: number, defaultUnit?: Unit): Parts | undefined {
  const from = at;
  if (bracket) {
    advance();
    const inner = expression();
    if (inner) {
      const end = at;
      if (closes(from)) {
        const tall = skipBit(Bit.Tall);
        if (tall && (typeOf(inner[0].unit) === 'weight' || end.known.kind & (K.Period | K.Tall)))
          return;
        if ((tall || !ended(end)) && !ended()) skipBit(Bit.Period);
        return inner;
      }
    }
    at = from;
  }
  let named: MeasurementType | undefined;
  if (kindAt() & ~K.Numeric) {
    if (skipBit(Bit.I)) {
      if (skipBit(Bit.Weigh)) named = 'weight';
      else if (!skipBit(Bit.Am)) return;
    } else if (skipBit(Bit.Weigh)) {
      skipBit(Bit.Hyphen);
      if (token().text !== 'in' || token(1).text !== ':') return;
      at = token(1);
      named = 'weight';
    } else if (!skipBit(Bit.Im)) {
      const my = skipBit(Bit.My);
      if (kindAt() & (K.Height | K.Weight)) {
        named = advance().text as MeasurementType;
        skip(K.Is | K.Colon);
      } else if (my) return;
    }
    skipBit(Bit.About);
  }

  const prefixed = kindAt() & (K.Unit | K.Open);
  const first = readPart(at.text ? undefined : defaultUnit);
  if (!first || (named && typeOf(first.unit) !== named)) return;
  let next: Part | undefined;
  const { unit } = first;
  const kind = kindAt();
  if (kind) {
    const smaller = first.value % 1 ? 0 : unit === 'ft' ? 'in' : unit === 'm' && 'cm';
    if (kind & (K.Hyphen | K.Minus | K.Dash) && (prefixed || token().text[0] === ' ')) return;
    if (smaller) {
      const join = at;
      let open = kind & K.Open;
      if (skipBit(Bit.Comma)) skipBit(Bit.Minus);
      else skip(K.Open | K.And | K.Hyphen | K.Minus | K.Dash);
      next = readPart(kind & (K.Open | K.Comma) ? undefined : smaller);
      if (!next && open) {
        at = join;
        next = readPart();
        open = 0;
      }
      if (!(next?.unit === smaller && next.value < FACTOR[unit] && (!open || closes(join)))) {
        at = join;
        next = undefined;
      }
    }
    if (skipBit(Bit.Tall) && typeOf(unit) === 'weight') return;
    if (!ended()) skipBit(Bit.Period);
  }
  return [first, next];
}
