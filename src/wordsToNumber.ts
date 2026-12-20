export const NUMBER_WORD_LIST =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety';

let numberWords: Map<string, number> | undefined;

export const getNumberWords = (): Map<string, number> =>
  numberWords ||
  (numberWords = new Map(
    NUMBER_WORD_LIST.split(' ').map((word, index): [string, number] => [
      word,
      index <= 19 ? index : (index - 18) * 10,
    ])
  ));

export const multiplierValue = (word: string | undefined): number =>
  word === 'hundred' ? 100 : word === 'thousand' ? 1000 : 0;

export interface NumberReading {
  value: number | null;
  invalidAt: number;
}

function isDigits(word: string): boolean {
  for (let i = 0; i < word.length; i++) {
    const code = word.charCodeAt(i);
    if (!(code >= 48 && code <= 57)) return false;
  }
  return true;
}

export function parseDecimal(word: string): number | undefined {
  let dots = 0;
  for (let i = 0; i < word.length; i++) {
    const code = word.charCodeAt(i);
    if (code === 46) {
      if (++dots > 1) return undefined;
    } else if (!(code >= 48 && code <= 57)) {
      return undefined;
    }
  }
  return word.length > dots ? +word : undefined;
}

export function readNumberTokens(tokens: readonly string[]): NumberReading {
  let end = tokens.length;
  while (tokens[end - 1] === 'and') end--;

  let point = -1;
  let wordCount = 0;
  let previousWordNumber = 0;
  let previousMultiplier = 0;
  let hasHundred = false;
  let hasThousand = false;
  let total = 0;
  let current = 0;
  for (let index = 0; index !== end; index++) {
    const word = tokens[index] as string | undefined;
    if (word === undefined || word === 'and') continue;
    if (word === 'point') {
      point = index;
      break;
    }

    let number = parseDecimal(word);
    let wordNumber: number | undefined;
    if (number === undefined) number = wordNumber = getNumberWords().get(word);

    if (number !== undefined) {
      if (wordCount > 0) {
        if (
          wordCount === 1 &&
          previousWordNumber > 0 &&
          previousWordNumber < 10 &&
          wordNumber! >= 20
        ) {
          current *= 100;
          hasHundred = true;
        } else if (
          previousMultiplier
            ? number >= previousMultiplier
            : !(
                previousWordNumber >= 10 &&
                previousWordNumber % 10 === 0 &&
                number > 0 &&
                number < 10
              )
        ) {
          return { value: null, invalidAt: index };
        }
      }
      current += number;
      previousWordNumber = wordNumber ?? 0;
      previousMultiplier = 0;
      wordCount++;
    } else if (word === 'hundred') {
      if (hasHundred) return { value: null, invalidAt: index };
      hasHundred = true;
      current = current === 0 ? 100 : current * 100;
      previousMultiplier = 100;
      wordCount++;
    } else if (word === 'thousand') {
      if (hasThousand) return { value: null, invalidAt: index };
      hasThousand = true;
      hasHundred = false;
      total += current === 0 ? 1000 : current * 1000;
      current = 0;
      previousMultiplier = 1000;
      wordCount++;
    } else {
      return { value: null, invalidAt: index };
    }
  }

  const whole = wordCount ? total + current : point === 0 ? 0 : null;
  if (point < 0) return { value: whole, invalidAt: tokens.length };
  if (!Number.isInteger(whole)) return { value: null, invalidAt: point };
  let digits = '';
  for (let index = point + 1; index < end; index++) {
    const word = tokens[index] as string | undefined;
    if (word === undefined) return { value: null, invalidAt: index };
    if (isDigits(word)) {
      digits += word;
    } else {
      const number = getNumberWords().get(word);
      if (number === undefined || number >= 10) return { value: null, invalidAt: index };
      digits += `${number}`;
    }
  }
  return digits
    ? { value: whole! + Number(`0.${digits}`), invalidAt: tokens.length }
    : { value: null, invalidAt: end };
}

export function wordsToNumber(input: string): number | null {
  return readNumberTokens(input.toLowerCase().split(/\s+/)).value;
}
