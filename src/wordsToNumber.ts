export const NUMBER_WORDS = new Map(
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety'
    .split(' ')
    .map((word, index): [string, number] => [word, index <= 19 ? index : (index - 18) * 10])
);

export const MULTIPLIERS = new Map<string, number>([
  ['hundred', 100],
  ['thousand', 1000],
]);

export interface NumberReading {
  value: number | null;
  invalidAt: number;
}

export function readNumberTokens(tokens: readonly string[]): NumberReading {
  let end = tokens.length;
  while (tokens[end - 1] === 'and') end--;
  const point = tokens.indexOf('point');
  const words = tokens
    .slice(0, point < 0 ? end : point)
    .map((word, index) => ({ word, index }))
    .filter(part => part.word !== 'and');

  let hasHundred = false;
  let hasThousand = false;
  let total = 0;
  let current = 0;
  for (let index = 0; index < words.length; index++) {
    const word = words[index].word;
    const number =
      NUMBER_WORDS.get(word) ?? (/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(word) ? +word : undefined);
    const multiplier = MULTIPLIERS.get(word);

    if (number !== undefined) {
      if (index > 0) {
        const previous = words[index - 1].word;
        const previousMultiplier = MULTIPLIERS.get(previous);
        const previousNumber = NUMBER_WORDS.get(previous) ?? 0;
        const followsTens =
          previousNumber >= 10 && previousNumber % 10 === 0 && number > 0 && number < 10;
        if (index === 1 && previousNumber && previousNumber < 10 && NUMBER_WORDS.get(word)! >= 20) {
          current *= 100;
          hasHundred = true;
        } else if (previousMultiplier !== undefined ? number >= previousMultiplier : !followsTens) {
          return { value: null, invalidAt: words[index].index };
        }
      }
      current += number;
    } else if (multiplier !== undefined) {
      if (word === 'hundred') {
        if (hasHundred) return { value: null, invalidAt: words[index].index };
        hasHundred = true;
      } else {
        if (hasThousand) return { value: null, invalidAt: words[index].index };
        hasThousand = true;
        hasHundred = false;
      }
      current = current === 0 ? multiplier : current * multiplier;

      if (word === 'thousand') {
        total += current;
        current = 0;
      }
    } else {
      return { value: null, invalidAt: words[index].index };
    }
  }
  const whole = words.length ? total + current : point === 0 ? 0 : null;
  if (point < 0) return { value: whole, invalidAt: tokens.length };
  if (!Number.isInteger(whole)) return { value: null, invalidAt: point };
  let digits = '';
  for (let index = point + 1; index < end; index++) {
    const word = tokens[index];
    const number = NUMBER_WORDS.get(word) ?? 10;
    const digit = number < 10 ? String(number) : word;
    if (!/^\d*$/.test(digit)) return { value: null, invalidAt: index };
    digits += digit;
  }
  return digits
    ? { value: whole! + Number(`0.${digits}`), invalidAt: tokens.length }
    : { value: null, invalidAt: end };
}

export function wordsToNumber(input: string): number | null {
  return readNumberTokens(input.toLowerCase().split(/\s+/)).value;
}
