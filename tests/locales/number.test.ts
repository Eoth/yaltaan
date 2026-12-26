// parseNumber against the platform that writes the numbers: Intl.NumberFormat in every language the engine has and in
// the regions and scripts that write otherwise than their language, each in every numbering system, read back through
// the options that the recipe of the guides takes from the platform itself.
// Blind spots: the languages and the numbering systems are those of this engine (Chrome and Deno have a quarter of the
// languages of Node), the regions those listed; fourteen numbers in each format, the others, each power of two and its
// neighbours among them, only in ten.
// Apart from the tests of the module: it formats 300,000 numbers, and what it shows of the code, the grammar judged
// beside the module shows as well.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

import { parseNumber, type ParseNumberOptions } from '../../packages/core/src/number/index.ts';

function writtenIn(locale: string): ParseNumberOptions {
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567890.5);
  const part = (type: string): string | undefined => parts.find((each) => each.type === type)?.value;
  const groups = parts.filter((each) => each.type === 'integer').map((each) => [...each.value]);
  const digits = groups.flat();
  const grouping = part('group');
  const groupSizes = [groups.at(-1)?.length ?? 3, groups.at(-2)?.length ?? 3] as const;
  return {
    decimal: part('decimal') ?? '.',
    ...(grouping === undefined ? {} : { grouping, groupSizes }),
    // The integer is written from 1 to 9, then 0.
    numerals: [...digits.slice(-1), ...digits.slice(0, -1)].join(''),
  };
}

test('the recipe judged here is the one that both guides give', () => {
  const recipeOf = (file: string): string => {
    const [recipe] = /^function writtenIn\([^]*?^\}$/m.exec(readFileSync(new URL(file, import.meta.url), 'utf8')) ?? [];
    assert.ok(recipe !== undefined, file);
    return recipe.replace(/^ *\/\/.*\n/gm, '');
  };
  for (const language of ['en', 'fr']) {
    assert.equal(recipeOf(`../../docs/guide/${language}/number.md`), recipeOf('./number.test.ts'));
  }
});

// Every language this engine formats numbers for, and the regions and scripts that write them otherwise than the
// language alone: groups by two, other separators, other numerals.
const LETTERS = [...'abcdefghijklmnopqrstuvwxyz'];
const LANGUAGES = LETTERS.flatMap((a) => LETTERS.flatMap((b) => [a + b, ...LETTERS.map((c) => a + b + c)]));
const REGIONS =
  'en-IN en-ZA en-CH fr-CH fr-CA de-AT de-CH de-LI it-CH es-MX es-AR es-US pt-PT ar-EG ar-MA ar-SA ' +
  'ur-IN ms-BN nl-BE sv-FI uz-Cyrl uz-Arab pa-Arab ff-Adlm sat-Deva ks-Deva sd-Deva mni-Mtei bn-IN ne-IN ta-MY';
const LOCALES = Intl.NumberFormat.supportedLocalesOf([...LANGUAGES, ...REGIONS.split(' ')]);
const SYSTEMS = Intl.supportedValuesOf('numberingSystem');

const NUMBERS = [
  0,
  -0,
  7,
  -42,
  999,
  1234,
  -98765,
  123456.75,
  -1234567,
  98765432.1,
  2 ** 53,
  -1e21,
  5e-7,
  Number.MAX_VALUE,
];

// The locale data of the engine hold words, "standard decimal" in Azerbaijani, in the place of the pattern of these
// two: `Intl.NumberFormat` writes them before the digits of every number.
const WORDS = ['az-u-nu-arab', 'az-u-nu-arabext'];

const writes = (locale: string): Intl.NumberFormat => new Intl.NumberFormat(locale, { maximumSignificantDigits: 17 });

test('a number reads back from Intl.NumberFormat at 17 digits, in every locale and every numbering system', () => {
  assert.ok(LOCALES.length > 80 && SYSTEMS.length > 60, `${String(LOCALES.length)} × ${String(SYSTEMS.length)}`);
  const seen = new Set<string>();
  const unread: string[] = [];
  for (const locale of LOCALES) {
    for (const system of SYSTEMS) {
      const name = `${locale}-u-nu-${system}`;
      const format = writes(name);
      const options = writtenIn(name);
      seen.add(JSON.stringify(options));
      const missed = NUMBERS.filter((x) => {
        const result = parseNumber(format.format(x), options);
        return !result.ok || !Object.is(result.value, x);
      });
      if (missed.length > 0 && !(WORDS.includes(name) && missed.length === NUMBERS.length)) {
        unread.push(`${name}: ${missed.map((x) => format.format(x)).join(' ; ')}`);
      }
    }
  }
  assert.deepEqual(unread, []);
  assert.ok(seen.size > 300, String(seen.size));
});

test('the two formats that write words before a number are refused at the first letter', () => {
  for (const name of WORDS) {
    const format = writes(name);
    const [sign, words] = format.formatToParts(-1);
    // An engine whose data are right writes the digits after the sign, and the test above reads them.
    if (words?.type === 'literal') {
      assert.deepEqual(parseNumber(format.format(-1), writtenIn(name)), {
        ok: false,
        error: { code: 'number.syntax', path: [], params: { index: sign!.value.length } },
      });
    }
  }
});

const DRAWN = ['en-US', 'fr-FR', 'de-CH', 'sv-SE', 'he', 'hi-IN', 'ar-EG', 'fa-IR', 'ff-Adlm', 'ps'].map((locale) => ({
  format: writes(locale),
  options: writtenIn(locale),
}));

test('any finite number reads back from Intl.NumberFormat, its groups, its numerals and its sign', () => {
  const finite = fc.double({ noNaN: true, noDefaultInfinity: true });
  fc.assert(
    fc.property(finite, fc.constantFrom(...DRAWN), (x, { format, options }) => {
      const text = format.format(x);
      const result = parseNumber(text, options);
      assert.ok(result.ok && Object.is(result.value, x), text);
    }),
    { numRuns: 1000 },
  );
});

test('each power of two reads back from Intl.NumberFormat, and so do the numbers beside it', () => {
  // Below a power of two, numbers are twice as close as above: the shortest decimal of one may not be the nearest.
  const bits = new BigUint64Array(1);
  const number = new Float64Array(bits.buffer);
  const unread: string[] = [];
  for (let exponent = -1074; exponent <= 1023; exponent += 1) {
    for (const step of [-1n, 0n, 1n]) {
      number[0] = 2 ** exponent;
      bits[0]! += step;
      const x = number[0]!;
      for (const { format, options } of DRAWN) {
        const result = parseNumber(format.format(x), options);
        if (!result.ok || !Object.is(result.value, x)) {
          unread.push(format.format(x));
        }
      }
    }
  }
  assert.deepEqual(unread, []);
});
