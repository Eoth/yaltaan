// The Latin letters slugify spells, kept in latin-letters.tsv with the language or the reason of each. Three judges
// that owe nothing to that list:
//   - the engine's own Unicode tables name every letter of the Latin script: each gives ASCII letters, or leaves one
//     that the list says why to separate;
//   - the alphabets of living languages: the main exemplar characters of CLDR 48, read through ICU 78, and gflanguages
//     0.7.12, written below. A letter is spelt when one of them has it, and only then, but for two said there;
//   - the root collation of the platform sorts a letter after the ASCII one it was made from, which its spelling
//     starts with.
// Blind spots: a letter borrowed from the Greek or the Cyrillic script, which no Latin table names; an alphabet that
// neither source has; the capitals and the letters a later version of Unicode adds, until the engine that
// runs the tests knows them, which one may do in its expressions before its case tables and its collation; and the
// second letter of `ae`, `oe`, `ou`, `ss` and `th`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

import { leftOf, parseLetters, SEPARATES } from '../../../../scripts/latin-letters.ts';
import { slugify } from './index.ts';

const rows = parseLetters(readFileSync(new URL('./latin-letters.tsv', import.meta.url), 'utf8'));
const spellings = new Map(
  rows.flatMap(({ letters, spelling }) => letters.map((letter) => [letter, spelling] as const)),
);
const separated = new Set([...spellings].filter(([, spelling]) => spelling === SEPARATES).map(([letter]) => letter));
const spelt = [...spellings.keys()].filter((letter) => !separated.has(letter));

/**
 * Every letter of the Latin script that the engine knows, capitals and compatibility forms included. A capital without
 * a small letter is one that its case tables do not have yet.
 */
const latin: string[] = [];
for (let codePoint = 0; codePoint <= 0x1ffff; codePoint += 1) {
  const letter = String.fromCodePoint(codePoint);
  const isCased = !/^\p{Lu}$/u.test(letter) || letter.toLowerCase() !== letter;
  if (/^\p{Script=Latin}$/u.test(letter) && /^\p{L}$/u.test(letter) && isCased) {
    latin.push(letter);
  }
}
const nameOf = (letter: string): string => `${letter} U+${letter.codePointAt(0)!.toString(16).toUpperCase()}`;

test('slugify spells each letter of the list as the list says, capital or not, and separates the others', () => {
  for (const [letter, spelling] of spellings) {
    const kept = spelling === SEPARATES ? '' : spelling;
    assert.equal(slugify(letter), kept, nameOf(letter));
    assert.equal(slugify(`x${letter}y`), `x${spelling}y`, nameOf(letter));
  }
});

test('every letter of the Latin script gives ASCII letters, or leaves a letter the list says why to separate', () => {
  assert.ok(latin.length > 1300, `${latin.length} letters`);
  const used = new Set<string>();
  for (const letter of latin) {
    const left = Array.from(leftOf(letter)).filter((each) => separated.has(each));
    left.forEach((each) => used.add(each));
    if (left.length === 0) {
      assert.match(slugify(letter), /^[a-z]+$/, `${nameOf(letter)}: to spell, or to separate with its reason`);
    }
    for (const same of [letter.toUpperCase(), letter.toLowerCase(), letter.normalize('NFD'), letter.normalize('NFC')]) {
      assert.equal(slugify(same), slugify(letter), `${nameOf(letter)} as ${nameOf(same)}`);
    }
  }
  // A reason given for a letter that nothing leaves would be a line to remove; the engine may not know it yet.
  const unused = [...separated].filter((letter) => !used.has(letter) && !/^\P{Assigned}$/u.test(letter));
  assert.deepEqual(unused, []);
});

// What NFKD, lower case and the removal of marks leave outside ASCII of the main exemplar characters of each language
// of CLDR 48, by its code: ulocdata_getExemplarSet of ICU 78.2, ULOCDATA_ES_STANDARD.
const CLDR = `
  agq ŋɔɛɨʉʔ, ak ɔɛ, az ıə, bas ŋɓɔɛ, blo ŋǝɔɖɛɩʊ, bm ŋɔɛɲ, bs đ, da æø, de ß, dje ŋɲ, dsb ł, dua ŋɓɔɗɛ, dyo ŋ,
  ee ŋƒɔɖɛɣʋ, ewo ŋɔəɛ, ff ŋƴɓɗ, fo æðø, fr æœ, gaa ŋɔɛ, ha ƙƴɓɗ, hr đ, hsb ł, is æðþ, jgo ŋɔɛʉꞌ, kab ɛɣ,
  khq ŋɲ, kkj ŋɓɔɗɛ, kl æø, kok ø, ksf ŋǝɔɛ, ksh ßæœ, lag ɨʉ, lg ŋ, lij æ, lkt ŋ, ln ɔɛ, lu ɔɛ, mas ŋɔɛɨʉ,
  mgo ŋɔə, mt ħ, mua ŋǝɓɗ, naq ǀǁǂǃ, nb æø, nmg ŋǝɓɔɛ, nn æø, no æø, nnh ŋɔɛʉ, nus ŋɔɛɣ, pl ł, se đŋŧ, ses ŋɲ,
  shi ɛɣ, smn đŋ, sr đ, szl ł, tr ı, twq ŋɲ, tzm ɛɣ, vai ŋɓɔɗɛ, vi đ, wo ŋ, yav ŋɔɛ, yo ɔɛ
`;
// The same of the main alphabets of the living languages of gflanguages, historical ones left out.
const GFLANGUAGES = 'ßæðøþđħıłŋœŧƀƈƒƙƚƛƥƭƴǀǁǂǃǝǥȣȼɂɇɉɋɍɏɑɓɔɖɗəɛɠɣɤɥɦɨɩɫɬɯɲɵɽʀʃʉʊʋʌʒʔʕʘʝᵽⱡⱥⱦⱳꞌꞹꟈꟛ';

/** The signs of these alphabets that separate, as the apostrophe that the same languages also write does. */
const SIGNS = 'ǀǁǂǃʘɂʔʕꞌ';

test('slugify spells the letters of the alphabets of living languages, but the signs of stops and clicks', () => {
  const alphabets = new Set(`${CLDR}${GFLANGUAGES}`.match(/[^\0-\x7f]/g));
  // ɪ, which Kulango writes beside ʊ, is in neither, and ĸ is no longer: Greenlandic wrote it until its reform.
  assert.deepEqual(new Set([...spelt, ...SIGNS]), alphabets.add('ɪ').add('ĸ'));
  assert.ok(Array.from(SIGNS).every((sign) => separated.has(sign)));
});

test('the root collation sorts each letter after the first one of its spelling, but three', () => {
  const { compare } = new Intl.Collator('en');
  // A letter that the collation does not have goes after every script: the one of Unicode 16, on an engine of before.
  const isKnown = (letter: string): boolean => compare(letter, '一') < 0;
  assert.deepEqual(
    spelt.filter((letter) => !isKnown(letter) && letter !== 'ꟛ'),
    [],
  );
  const differing = spelt
    .filter(isKnown)
    .map((letter) => ({
      letter,
      after: Array.from('abcdefghijklmnopqrstuvwxyz').findLast((ascii) => compare(ascii, letter) <= 0),
    }))
    .filter(({ letter, after }) => after !== spellings.get(letter)!.charAt(0));
  assert.deepEqual(
    differing.toSorted((a, b) => (a.letter < b.letter ? -1 : 1)),
    [
      // After the whole alphabet, as in Icelandic.
      { letter: 'þ', after: 'z' },
      // By its sound, which Greenlandic writes q now; es-toolkit writes k, the letter it was made from.
      { letter: 'ĸ', after: 'q' },
      // By its shape, a v turned; it is a vowel.
      { letter: 'ʌ', after: 'v' },
    ],
  );
});

test('slugify gives readable slugs in the languages whose letters it dropped', () => {
  const titles: readonly (readonly [title: string, slug: string])[] = [
    ['Azərbaycan Respublikası', 'azerbaycan-respublikasi'],
    ['ƏLİYEV', 'eliyev'],
    ['Ɓauchi ɗan ƙasa', 'bauchi-dan-kasa'],
    ['ɛʋɛ, Eʋegbe', 'eve-evegbe'],
    ['Ɔkyerɛwfoɔ', 'okyerewfoo'],
    ['Lɛlɔ́ mɔ́kɔ́', 'lelo-moko'],
    ['SENĆOŦEN, W̱SÁNEĆ', 'sencoten-wsanec'],
    // The signs of a glottal stop and of clicks separate, as an apostrophe does.
    ['haʔum', 'ha-um'],
    ['ǃNamiǂNûs', 'nami-nus'],
  ];
  for (const [title, slug] of titles) {
    for (const form of ['NFC', 'NFD', 'NFKC', 'NFKD'] as const) {
      assert.equal(slugify(title.normalize(form)), slug, `${title}, ${form}`);
    }
    assert.equal(slugify(title.toUpperCase()), slug, title.toUpperCase());
  }
});

test('slugify gives one slug to a text composed or not, in capitals or not, and the same to this slug', () => {
  const marks = fc.constantFrom('\u0301', '\u0300', '\u0323', '\u0331', '\u030c', '\u0328');
  const words = fc.array(fc.oneof(fc.constantFrom(...latin), marks, fc.constantFrom(' ', '-', '7', "'")), {
    maxLength: 12,
  });
  fc.assert(
    fc.property(words, (pieces) => {
      const text = pieces.join('');
      const slug = slugify(text);
      for (const form of ['NFC', 'NFD', 'NFKC', 'NFKD'] as const) {
        assert.equal(slugify(text.normalize(form)), slug, form);
      }
      assert.equal(slugify(text.toUpperCase()), slug, 'capitals');
      assert.equal(slugify(slug), slug);
    }),
    { numRuns: 2000 },
  );
});
