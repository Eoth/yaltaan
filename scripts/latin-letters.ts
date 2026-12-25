// Writes the table of the Latin letters that `slugify` spells, in packages/core/src/string/index.ts, from the list
// kept beside it, latin-letters.tsv, where each letter has its spelling and a language, or the reason it has none. The
// table is one string, the shortest form found once compressed: the letters in the order of their code units, each as
// its distance from the one before, in digits, then its spelling.
//
// Refused: a letter written twice; a spelling that is not made of ASCII letters; a letter to spell that is not Latin,
// or that `slugify` never looks up, since NFKD, lower case or the removal of marks changes it, or since it is ASCII or
// of two code units.
//
// Not seen: a Latin letter that the list does not name, and whether a spelling is the right one: the tests of the
// module go through the letters of Unicode, and ask the collation of the platform.
//
// Exit status 0, or 1 when the table of the module is not the one of the list. Usage:
// node scripts/latin-letters.ts [--update]
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describeError, repositoryRoot, report } from './lib/workspace.ts';

export const LIST = 'packages/core/src/string/latin-letters.tsv';
export const MODULE = 'packages/core/src/string/index.ts';
/** What the list writes in the place of a spelling for the letters that separate. */
export const SEPARATES = '-';
const TABLE = /^const LATIN =(?:\n  '\w*'(?: \+|;$))+/m;
/** The most code units of the table on a line of the module. */
const WIDTH = 100;

/** The letters of one line of the list, which share a spelling or a reason to have none. */
export interface LatinRow {
  readonly letters: readonly string[];
  readonly spelling: string;
  /** Languages that write with the letter, or the reason it separates. */
  readonly reason: string;
}

/** Reads the list: comments, a header, then a line for each letter to spell or each reason to separate. */
export function parseLetters(text: string): readonly LatinRow[] {
  const rows = text
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#'))
    .slice(1)
    .map((line): LatinRow => {
      const [letters = '', spelling = '', reason = '', ...others] = line.split('\t');
      if (letters === '' || !/^(?:-|[a-z]+)$/.test(spelling) || reason === '' || others.length > 0) {
        throw new Error(`${LIST}: letters, a spelling or ${SEPARATES}, and a reason expected: ${line}`);
      }
      return { letters: Array.from(letters), spelling, reason };
    });
  const all = rows.flatMap(({ letters }) => letters);
  const twice = all.find((letter, index) => all.indexOf(letter) !== index);
  if (twice !== undefined) {
    throw new Error(`${LIST}: ${twice} is written twice`);
  }
  return rows;
}

/** What `slugify` looks a letter up as: decomposed, in lower case, without its marks. */
export const leftOf = (text: string): string =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replaceAll(/\p{M}+/gu, '');

export function tableOf(rows: readonly LatinRow[]): string {
  const spelt = rows
    .filter(({ spelling }) => spelling !== SEPARATES)
    .flatMap(({ letters, spelling }) => letters.map((letter) => ({ letter, spelling })))
    .toSorted((a, b) => a.letter.charCodeAt(0) - b.letter.charCodeAt(0));
  let last = 0;
  return spelt
    .map(({ letter, spelling }) => {
      if (letter.length > 1 || !/^[^\0-\x7f\P{Script=Latin}]$/u.test(letter) || leftOf(letter) !== letter) {
        throw new Error(`${LIST}: ${letter} is not a Latin letter that slugify looks up as it is`);
      }
      const distance = letter.charCodeAt(0) - last;
      last += distance;
      return `${distance}${spelling}`;
    })
    .join('');
}

/** The declaration of the module that holds `table`, as Prettier leaves it. */
function declarationOf(table: string): string {
  const lines = table.match(new RegExp(`.{1,${WIDTH}}`, 'g')) ?? [''];
  return `const LATIN =\n${lines.map((line) => `  '${line}'`).join(' +\n')};`;
}

/** Compares the table of the module with the list, once written from it when `update` is set. */
export function checkTable(root: string, update: boolean): readonly string[] {
  const expected = declarationOf(tableOf(parseLetters(readFileSync(path.join(root, LIST), 'utf8'))));
  const file = path.join(root, MODULE);
  const code = readFileSync(file, 'utf8');
  const written = TABLE.exec(code)?.[0];
  if (written === undefined) {
    return [`${MODULE}: no table, a line that starts with const LATIN =`];
  }
  if (update) {
    writeFileSync(file, code.replace(TABLE, expected));
    return [];
  }
  return written === expected ? [] : [`${MODULE}: not the table of ${LIST}: node scripts/latin-letters.ts --update`];
}

if (import.meta.main) {
  try {
    report(checkTable(repositoryRoot, process.argv.includes('--update')), `the table of ${MODULE} is that of ${LIST}.`);
  } catch (error) {
    report([describeError(error)], '');
  }
}
