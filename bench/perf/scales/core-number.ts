import { parseNumber, type ParseNumberOptions } from '@yaltaan/core/number';
import type { Scales, SizedWork } from '../scale.ts';

// The texts are made, not chosen: in each part of a number, a long run of digits, that the reading goes through, then
// a long run of each thing a text can hold, so that a search that starts again along one run meets the other. An
// exponent brings the value back near 1 where a run takes it out of the numbers, so that no size ends earlier than
// another. A text refused at its first code units costs the same whatever its length, and has no work here.
const PLACES = { integer: '', fraction: '1.', exponent: '1e' };
const DIGITS = { zeros: '0', ones: '1' };
const OTHERS = {
  'group separators': ',',
  'decimal separators': '.',
  'exponent marks': 'e',
  signs: '-',
  'marks of direction': '\u200E',
  letters: 'x',
};
const ARABIC = '\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669';
const ADLAM = '\u{1E950}\u{1E951}\u{1E952}\u{1E953}\u{1E954}\u{1E955}\u{1E956}\u{1E957}\u{1E958}\u{1E959}';
// The smallest runs, past the 767 digits that are compared with a number exactly, and within them up to four times as
// long, both together.
const LONG = 400;
const COMPARED = 95;

const works: Record<string, SizedWork> = {};

function add(shape: string, from: number, given: ParseNumberOptions, textAt: (size: number) => string): void {
  const options: ParseNumberOptions = { grouping: ',', ...given, maxLength: Number.POSITIVE_INFINITY };
  works[`parseNumber: n of O(n): ${shape}`] = {
    from,
    at: (n) => {
      const text = textAt(n);
      return () => parseNumber(text, options);
    },
  };
}

for (const [first, digit] of Object.entries(DIGITS)) {
  for (const [second, other] of Object.entries(DIGITS)) {
    const runs = `${first} then ${second}`;
    for (const [place, head] of Object.entries(PLACES)) {
      const at = (n: number): string => head + digit.repeat(n) + other.repeat(n) + (head === '' ? `e-${2 * n}` : '');
      add(`${place}, ${runs}`, LONG, {}, at);
    }
    add(`compared exactly, ${runs}`, COMPARED, {}, (n) => `1.${digit.repeat(n)}${other.repeat(n)}`);
    const groups = (n: number): string => `1${`,${digit}`.repeat(n)}${`,${other}`.repeat(n)}e-${2 * n}`;
    add(`groups of one, ${runs}`, LONG, { groupSizes: [1] }, groups);
  }
}
for (const [name, unit] of Object.entries(OTHERS)) {
  for (const [place, head] of Object.entries(PLACES)) {
    add(`${place}, digits then ${name}`, LONG, {}, (n) => head + '01'.repeat(n) + unit.repeat(n));
  }
}
for (const [name, numerals] of Object.entries({ 'Arabic numerals': ARABIC, 'numerals of two code units': ADLAM })) {
  const [zero = '', one = ''] = numerals.match(/./gu) ?? [];
  add(`${name}, ones then zeros`, LONG, { numerals }, (n) => `${one}.${one.repeat(n)}${zero.repeat(n)}`);
  add(`${name}, zeros then ones`, LONG, { numerals }, (n) => `${one}.${zero.repeat(n)}${one.repeat(n)}`);
}
add('halves of numerals', LONG, { numerals: ADLAM }, (n) => ADLAM.slice(0, 2).repeat(n) + ADLAM.slice(0, 1).repeat(n));
// Seventeen digits, compared with the number exactly, and zeros that the exponent makes up for.
add('zeros before the digits', LONG, {}, (n) => `0.${'0'.repeat(n)}12345678901234567e${n}`);
add('zeros after the digits', LONG, {}, (n) => `12345678901234567${'0'.repeat(n)}e-${n}`);

const scales: Scales = { specifier: '@yaltaan/core/number', works };

export default scales;
