import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { checkTable, LIST, MODULE, parseLetters, SEPARATES, tableOf } from '../latin-letters.ts';
import { repositoryRoot } from '../lib/workspace.ts';

const HEADER = '# A comment.\nletters\tspelling\tlanguages or reason\n';
const LETTERS = `${HEADER}\u0253\tb\tHausa\n\u00e6\tae\tDanish\n\u01c0\u0294\t-\tsigns\n\u0259\te\tAzerbaijani\n`;

/** Runs `check` on a folder that holds a list and a module. */
function withFiles(list: string, code: string, check: (root: string) => void): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-letters-'));
  try {
    for (const [file, text] of [
      [LIST, list],
      [MODULE, code],
    ] as const) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), text);
    }
    check(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('the module holds the table of the list kept beside it', () => {
  assert.deepEqual(checkTable(repositoryRoot, false), []);
});

test('the guide of each language and the contract say which letters are spelt, how, and how many', () => {
  const read = (file: string): string => fs.readFileSync(path.join(repositoryRoot, file), 'utf8');
  const spelt = parseLetters(read(LIST)).filter(({ spelling }) => spelling !== SEPARATES);
  const expected = spelt.flatMap(({ letters, spelling }) => letters.map((letter) => `${spelling} ${letter}`));
  for (const language of ['en', 'fr']) {
    const guide = read(`docs/guide/${language}/string.md`);
    const cells = [...guide.matchAll(/\| `([a-z]+)` \| ([^|`]+?) (?=\|)/g)];
    const told = cells.flatMap(([, spelling, letters]) => letters!.split(' ').map((letter) => `${spelling} ${letter}`));
    assert.deepEqual(told.toSorted(), expected.toSorted(), language);
    assert.ok(guide.includes(` ${expected.length} `), language);
  }
  assert.ok(read(MODULE).includes(`${expected.length} letters, listed in the guide`));
});

test('the table holds the letters to spell in their order, each by its distance from the one before', () => {
  assert.equal(tableOf(parseLetters(LETTERS)), '230ae365b6e');
});

test('a list is refused for a letter written twice, a line cut short or a spelling out of ASCII letters', () => {
  assert.throws(() => parseLetters(`${LETTERS}\u01c0\t-\tagain\n`), /\u01c0 is written twice/);
  for (const line of ['\u0254\to', '\u0254\t\tTwi', '\u0254\tO\tTwi', '\u0254\t\u00f3\tTwi', '\u0254\to\tTwi\tmore']) {
    assert.throws(() => parseLetters(`${LETTERS}${line}\n`), /and a reason expected/, line);
  }
});

test('a letter that slugify never looks up as it is has no place in the table', () => {
  // Decomposed, a capital, ASCII, of another script, a mark, of two code units.
  for (const letter of ['\u00e9', '\u0181', 'a', '\u03b1', '\u0301', '\u{1DF00}']) {
    assert.throws(
      () => tableOf(parseLetters(`${HEADER}${letter}\ta\tsome\n`)),
      /not a Latin letter that slugify looks up/,
      letter,
    );
    assert.equal(tableOf(parseLetters(`${HEADER}${letter}\t-\tsome\n`)), '');
  }
});

test('a table that is not the one of the list is refused, then written, the rest of the module kept', () => {
  const [before, after] = ["const LF = 10;\nconst LATIN =\n  '1a' +\n  '2b';\n", '\nexport const other = 1;\n'];
  withFiles(LETTERS, before + after, (root) => {
    assert.match(checkTable(root, false).join('\n'), /not the table of .*latin-letters\.tsv/);
    assert.deepEqual(checkTable(root, true), []);
    const written = fs.readFileSync(path.join(root, MODULE), 'utf8');
    assert.equal(written, `const LF = 10;\nconst LATIN =\n  '230ae365b6e';\n${after}`);
    assert.deepEqual(checkTable(root, false), []);
  });
  withFiles(LETTERS, after, (root) => {
    assert.match(checkTable(root, true).join('\n'), /no table/);
  });
});
