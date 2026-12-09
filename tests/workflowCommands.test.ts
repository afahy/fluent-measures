import { describe, expect, it } from 'vitest';
import { escapeData, escapeProperty, logText } from '../.github/scripts/workflow-commands.mjs';

describe('workflow command escapes', () => {
  it.each([
    ['src/units.ts', 'src/units.ts'],
    ['50%', '50%25'],
    ['a\rb', 'a%0Db'],
    ['a\nb', 'a%0Ab'],
    ['a\r\n::warning::b', 'a%0D%0A::warning::b'],
    ['%0A', '%250A'],
  ])('escapes the message %j as %j', (text, escaped) => {
    expect(escapeData(text)).toBe(escaped);
  });

  it.each([
    ['src/units.ts', 'src/units.ts'],
    ['src/a,b.ts', 'src/a%2Cb.ts'],
    ['src/a:b.ts', 'src/a%3Ab.ts'],
    ['src/a%b.ts', 'src/a%25b.ts'],
    ['src/a\nb.ts', 'src/a%0Ab.ts'],
    ['src/a\r,b:c.ts', 'src/a%0D%2Cb%3Ac.ts'],
  ])('escapes the property %j as %j', (text, escaped) => {
    expect(escapeProperty(text)).toBe(escaped);
  });

  it.each([
    ['src/units.ts', 'src/units.ts'],
    ['src/a\nb.ts', 'src/a\\nb.ts'],
    ['src/a\r\n::error::b', 'src/a\\r\\n::error::b'],
    ['src/a\\nb.ts', 'src/a\\\\nb.ts'],
  ])('writes %j in a log line as %j', (text, written) => {
    expect(logText(text)).toBe(written);
  });

  it.each([
    ['x ##[error]fake', 'x ##\\[error]fake'],
    ['##[ErRoR]fake', '##\\[ErRoR]fake'],
    ['##[warning]one ##[error]two', '##\\[warning]one ##\\[error]two'],
  ])('escapes legacy commands in a plain log (case %#)', (text, written) => {
    expect(logText(text)).toBe(written);
  });
});
