import { NW } from './words';

export const VULGAR = /[¼-¾⅐-⅞↉]/;
const FR = VULGAR.source.slice(1, -1);
const LETTER = 'a-zſ';
const NUM = '((?:\\d*\\.)?\\d+)';

export const MINUS = new RegExp(
  `[−﹣](?=[.,]?\\d|[${FR}]|(?:an?[ -]+)?(?:${NW})\\b)(?<!(?:\\d|[${FR}]|\\b(?:${NW})\\b)[^]*?.)`
);

export const QUOTES = new RegExp(
  `(?<=[\\d${FR}])['’′]{2}|[’”](?:(?<=[\\d${FR}]['’′]? ?.)|(?![a-z](?!\\u0307))(?<=(?:\\d|\\b(?:${NW}))(?:[ -]+and[ -]+a[ -]+half)? ?.))`,
  'g'
);

export const LETTERS = /(?=[^ -~¼-¾⅐-⅞↉‐-″ſ])(?:([^\P{L}a-zſ]{1,256})|[\p{N}\p{M}])/gu;

export const COMPACT = new RegExp(
  `(?:i['’]m|(?=[fm])(?<![${LETTER}_][\\d.${FR}]*|[${FR}][\\d.]*[\\d.${FR}]|\\.(?:\\d*\\.\\d*)?[${FR}]?)(?:f(?:oo|ee)?t|m(?:et(?:er|re)[sſ]?)?))\\.?(?=[\\d${FR}])`,
  'g'
);

export const COMMAS = /[a-zſ_][\d.¼-¾⅐-⅞↉]*,|[.,]?\d(?:[\d.,]*\d)?/g;

export const FRACTIONS = new RegExp(`(?<![\\d/.])(?:${NUM} ?)?[${FR}](\\d*)`, 'g');

export const GATE = /,\d|\d\/|[emrst]\.?\d|[^ -~‐-‘“′″]| {2}|['′]{2}|fourty|ninty/;
export const EARLY = /[^ -~¼-¾⅐-⅞↉⁄′″]| {2}|['′]{2}|fourty|ninty/;

export const RATIO = new RegExp(
  `(?<![\\d/⁄.])(?:${NUM} |(?<![${LETTER}'"′″] ?(?:\\/? {2})?))${NUM}[/⁄]${NUM}(?![\\d/⁄])`,
  'g'
);

export const PIECE = / ?- ?| #|i['’]m\b|[a-zſ_][\wſ]*\.?|[\d.]+|[^ ][\udc00-\udfff]?/g;

export const DASH = /^\p{Dash}$/u;

export const GLYPHS = new RegExp(String.raw`(?:(\d+) ?)?([¼-¾⅐-⅞])|${PIECE.source}`, 'g');

export const RATIOS = new RegExp(`${RATIO.source}|${PIECE.source}`, 'g');
