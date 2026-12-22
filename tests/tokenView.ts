import { type Token, tokenize } from '../src/tokenize';
import { K, type Known } from '../src/words';

const WORDS: readonly (readonly [number, string])[] = [
  [K.And, 'and'],
  [K.A, 'a'],
  [K.An, 'an'],
  [K.Half, 'half'],
  [K.Point, 'point'],
  [K.I, 'i'],
  [K.Am, 'am'],
  [K.Weigh, 'weigh'],
  [K.My, 'my'],
  [K.Height, 'height'],
  [K.Weight, 'weight'],
  [K.Is, 'is'],
  [K.About, 'qual'],
  [K.Tall, 'tall'],
  [K.Im, "i'm"],
  [K.Minus, '−'],
  [K.Dash, 'udash'],
  [K.Other, 'other'],
];
const SYMBOL = /^[!-/:-@[-^`{-~]$/;

function numberTag(text: string, value: number): string {
  if (text.endsWith('.')) return `tdot:${value}`;
  if (text.includes('.')) return `dec:${value}`;
  return `int:${value}:${text.length > 15 ? 0 : text.length}`;
}

function unitTag(text: string, unit: string): string {
  if (/^\W/.test(text)) return `mark:${unit}`;
  if (text.endsWith('.')) return `unit.${unit}`;
  return `unit:${unit}${text === 'in' || text === 'm' ? '!' : ''}`;
}

export function readTokens(input: string, fuzzy = false): [tokens: Known[], texts: string[]] {
  const pull = tokenize(input, fuzzy);
  const found: Token[] = [];
  for (let token = pull(); token.known.kind; token = token.next ?? pull()) found.push(token);
  return [found.map(({ known }) => known), found.map(({ text }) => text)];
}

export function tokenTags(input: string, fuzzy = false, includeAdj = false): string[] {
  const [tokens, texts] = readTokens(input, fuzzy);
  return texts.map((text, i) => {
    const { kind, value, unit } = tokens[i];
    const touches =
      includeAdj &&
      i > 0 &&
      ((kind & K.Hyphen && !text.startsWith(' ')) ||
        (tokens[i - 1].kind & K.Hyphen && !texts[i - 1].endsWith(' ')));
    const prefix = touches ? '^' : '';
    if (kind & K.Number) return prefix + numberTag(text, value);
    if (kind & K.Word) return `${prefix}word:${value}`;
    if (kind & K.Times) return `${prefix}mult:${value}`;
    if (unit) return prefix + unitTag(text, unit);
    if (kind & K.Other && SYMBOL.test(text)) return prefix + text;
    const word = WORDS.find(([known]) => known === kind)?.[1];
    return prefix + (word ? word + (text.endsWith('.') ? '.' : '') : text.trim());
  });
}

export function textsAfter(start: Token): string[] {
  const texts: string[] = [];
  for (let { next } = start; next; { next } = next) texts.push(next.text);
  return texts;
}

export const hyphenJoins = (tags: readonly string[]): string[] =>
  tags.map((tag, i) =>
    /^\^?-$/.test(tag) || /^\^?-$/.test(tags[i - 1]) ? tag : tag.replace(/^\^(?=.)/, '')
  );
