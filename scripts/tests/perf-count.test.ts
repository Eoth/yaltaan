import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

import {
  callgrindTotal,
  changePercent,
  conclude,
  formatTable,
  formatTsv,
  judge,
  movedRows,
  movedWitnesses,
  parseVariant,
  placements,
  spreadPercent,
  toJavaScript,
  valgrindVersion,
  workPerCall,
  type CountRow,
} from '../lib/perf-count.ts';
import { namesIn, textOfNames } from '../lib/names.ts';

const RUNNER = path.join(import.meta.dirname, '../lib/perf-runner.ts');

test('a variant name is a side and a known dataset', () => {
  assert.deepEqual(parseVariant('native/micro'), { side: 'native', dataset: 'micro' });
  assert.deepEqual(parseVariant('es-toolkit/pathological'), { side: 'es-toolkit', dataset: 'pathological' });
  for (const name of ['native', 'native/huge', 'Native/micro', 'native/micro/x', '/micro', 'native/']) {
    assert.equal(parseVariant(name), undefined, name);
  }
});

test("Callgrind's total is its summary line, or its totals line without one", () => {
  assert.equal(callgrindTotal('version: 1\nevents: Ir\nfn=main\n1 5\nsummary: 422081923\ntotals: 1\n'), 422081923);
  assert.equal(callgrindTotal('events: Ir\ntotals: 1234\n'), 1234);
  assert.throws(() => callgrindTotal('events: Ir\n'), /neither a summary nor a totals line/);
  assert.throws(() => callgrindTotal('events: Ir\ntotals: 0\n'), /counted nothing/);
});

test('a valgrind that cannot run is an error, and is not taken for one that is not installed', () => {
  assert.equal(valgrindVersion('/nowhere/valgrind'), undefined);
  assert.equal(valgrindVersion(process.execPath), process.version);
  assert.throws(() => valgrindVersion('false'), /installed and cannot run/);
  assert.throws(() => valgrindVersion(import.meta.dirname), /installed and cannot run: .*EACCES/);
});

test('the work of one call is the difference of two processes over the extra calls', () => {
  assert.equal(workPerCall(93_000_000, 93_000_000 + 4 * 2500, 4), 2500);
  assert.throws(() => workPerCall(1, 2, 0), /positive integer/);
  assert.throws(() => workPerCall(1, 2, 1.5), /positive integer/);
});

test('the spread of repeated counts is relative to the smallest', () => {
  assert.equal(spreadPercent([1000, 1001, 1000.5]), 0.1);
  assert.equal(spreadPercent([1000]), 0);
  assert.equal(changePercent(200, 210), 5);
});

/** Counts under one placement. */
const once = (counts: Readonly<Record<string, number>>): Map<string, readonly number[]> =>
  new Map(Object.entries(counts).map(([name, count]) => [name, [count]]));

const verdicts = (rows: readonly CountRow[]): readonly string[] => rows.map((row) => `${row.name}: ${row.verdict}`);

test('a change past the threshold is more or less work, within it the same work', () => {
  const rows = judge(
    once({
      'omit yaltaan/micro': 1000,
      'omit yaltaan/realistic': 1000,
      'omit yaltaan/pathological': 1000,
      'omit native/micro': 1000,
      'login native/micro': 1000,
    }),
    once({
      'omit yaltaan/micro': 1050,
      'omit yaltaan/realistic': 1000.9,
      'omit yaltaan/pathological': 990,
      'omit native/micro': 999.1,
      'omit es-toolkit/micro': 10,
    }),
    0.1,
  );
  assert.deepEqual(verdicts(rows), [
    'login native/micro: only in A',
    'omit es-toolkit/micro: only in B',
    'omit native/micro: same work',
    'omit yaltaan/micro: MORE work',
    'omit yaltaan/realistic: same work',
    'omit yaltaan/pathological: less work',
  ]);
  assert.deepEqual(
    movedRows(rows).map((row) => row.name),
    ['omit yaltaan/micro', 'omit yaltaan/pathological'],
  );
  assert.equal(conclude(rows), rows, 'no native variant moved: every verdict stands');
});

test('a regression of one tenth of a percent and a hair is caught, one of a tenth is not', () => {
  const a = once({ 's yaltaan/micro': 1_000_000 });
  assert.equal(judge(a, once({ 's yaltaan/micro': 1_001_001 }), 0.1)[0]?.verdict, 'MORE work');
  assert.equal(judge(a, once({ 's yaltaan/micro': 1_001_000 }), 0.1)[0]?.verdict, 'same work');
});

test('a move is believed when every placement shows it in one direction, and is of the placement otherwise', () => {
  const judged = (changes: readonly number[]): string | undefined =>
    judge(
      new Map([['s yaltaan/micro', changes.map(() => 1000)]]),
      new Map([['s yaltaan/micro', changes.map((change) => 1000 + 10 * change)]]),
      0.1,
    )[0]?.verdict;
  assert.equal(judged([3, 2.9, 0.2]), 'MORE work');
  assert.equal(judged([-3, -2.9, -0.2]), 'less work');
  assert.equal(judged([3, 2.9, 0.1]), 'placement', 'a placement that does not move it');
  assert.equal(judged([3, 2.9, -3]), 'placement', 'a placement that moves it the other way');
  assert.equal(judged([-3, 0]), 'placement');
  // Every way eight placements can cost less, the same or more, the code being the same.
  let believed = 0;
  for (let draw = 0; draw < 3 ** placements; draw++) {
    const changes = Array.from({ length: placements }, (_, i) => (Math.floor(draw / 3 ** i) % 3) - 1);
    believed += ['MORE work', 'less work'].includes(judged(changes) ?? '') ? 1 : 0;
  }
  assert.equal(believed, 2, `of ${3 ** placements} draws, the two where every placement agrees`);
});

test('a native variant that moves leaves every other unjudged, on every scenario, whichever way it moves', () => {
  for (const [count, verdict] of [
    [1002, 'MORE work'],
    [998, 'less work'],
  ] as const) {
    const rows = conclude(
      judge(
        once({
          'equal native/micro': 1000,
          'equal yaltaan/micro': 1000,
          'login yaltaan/micro': 1000,
          'omit native/micro': 1000,
        }),
        once({
          'equal native/micro': count,
          'equal yaltaan/micro': 2000,
          'login yaltaan/micro': 500,
          'login es-toolkit/micro': 500,
          'omit native/micro': 1000,
        }),
        0.1,
      ),
    );
    assert.deepEqual(verdicts(rows), [
      `equal native/micro: ${verdict}`,
      'equal yaltaan/micro: not judged',
      'login es-toolkit/micro: only in B',
      'login yaltaan/micro: not judged',
      'omit native/micro: not judged',
    ]);
    assert.deepEqual(
      movedWitnesses(rows).map((row) => row.name),
      ['equal native/micro'],
    );
    assert.deepEqual(rows[1]?.changes, [100], 'the change is still written, for who reads the table');
  }
});

test('a native variant moved by its placement alone leaves the others judged', () => {
  const rows = judge(
    new Map([
      ['equal native/micro', [1000, 1000]],
      ['equal yaltaan/micro', [1000, 1000]],
    ]),
    new Map([
      ['equal native/micro', [1090, 1000]],
      ['equal yaltaan/micro', [1020, 1030]],
    ]),
    0.1,
  );
  assert.deepEqual(verdicts(conclude(rows)), ['equal native/micro: placement', 'equal yaltaan/micro: MORE work']);
});

test('the table carries both counts, the signed changes and the verdict', () => {
  const rows = judge(
    new Map([
      ['omit native/micro', [12851.04]],
      ['omit yaltaan/micro', [5026.9, 5000, 5000]],
    ]),
    new Map([
      ['omit native/micro', [12851.04]],
      ['omit yaltaan/micro', [5278.25, 5100, 4950]],
    ]),
    0.1,
  );
  assert.equal(
    formatTable(rows),
    [
      '| Scenario | Variant | A, instructions per call | B | Change | Other placements | Verdict |',
      '|---|---|---:|---:|---:|---:|---|',
      '| omit | native/micro | 12,851.0 | 12,851.0 | 0.000 % | - | same work |',
      '| omit | yaltaan/micro | 5,026.9 | 5,278.3 | +5.000 % | -1.000 % to +2.000 % (2) | placement |',
    ].join('\n'),
  );
  assert.equal(
    formatTsv(rows).split('\n')[2],
    'omit\tyaltaan/micro\t5026.9\t5278.25\t5.000099\t2.000000,-1.000000\tplacement',
  );
});

test('a module becomes JavaScript: types erased, relative .ts imports pointed at .js', () => {
  const source = [
    "import { omit } from 'es-toolkit';",
    "import { seededRandom, type PerfScenario } from '../scenario.ts';",
    'import type { Other } from "./other.ts";',
    "const later = await import('./lazy.ts');",
    'const calls: number = 2;',
    "export const name = 'not/a/path.ts';",
  ].join('\n');
  const output = toJavaScript(source);
  assert.match(output, /from 'es-toolkit'/);
  assert.match(output, /from '\.\.\/scenario\.js'/);
  assert.match(output, /import\('\.\/lazy\.js'\)/);
  assert.match(output, /'not\/a\/path\.ts'/);
  assert.doesNotMatch(output, /PerfScenario|Other|: number/);
  // Stripping keeps every line where it was, so that an error in the counted process points at the source line.
  assert.equal(output.split('\n').length, source.split('\n').length);
});

test('the names a module can write are its identifiers and its strings, whatever quote or escape writes them', () => {
  const source = String.raw`
    // It doesn't hide the next line, nor "this one".
    const row = { firstName: 1, "first'name": 2, 'last"name': 3, 'été': 4 };
    const other = { [${'`by tick`'}]: 5, "\u0061b\x63\u{1F600}": 6 };
    const long = { ${'x'.repeat(80)}: 1, 'don\'t': 2 };
    const beside = [{ \u0061bcd: 1 }, { quote: /'/, 'a-b': 0 }, { 'a\nb': 0 }];
  `;
  const names = namesIn(source);
  for (const name of [
    'firstName',
    "first'name",
    'last"name',
    'été',
    'by tick',
    'abc\u{1F600}',
    'x'.repeat(80),
    "don't",
    'abcd',
    'a-b',
    'a\nb',
  ]) {
    assert.ok(names.includes(name), `${name}, in ${names.join(' | ')}`);
  }
});

test('the counted process reads every name that the count writes, whatever its characters', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'yaltaan-names-'));
  try {
    const scenario = path.join(dir, 'scenario.ts');
    writeFileSync(
      scenario,
      'const names = Object.keys((globalThis as any).placement[0]);\n' +
        'export default { calls: {}, variants: { names: () => () => console.log(JSON.stringify(names)) } };\n',
    );
    const unit = fc.oneof(
      fc.constantFrom('\0', '\\', '\ud83d', '\ude00', '0', 'd'),
      fc.string({ unit: 'binary', maxLength: 3 }),
    );
    const names = fc.uniqueArray(
      // Not a whole number, which an object holds before its other names.
      fc.array(unit, { maxLength: 6 }).map((units) => `n${units.join('')}`),
      { minLength: 1, maxLength: 200 },
    );
    fc.assert(
      fc.property(names, (written) => {
        const file = path.join(dir, 'names.txt');
        writeFileSync(file, textOfNames(written));
        const output = execFileSync(process.execPath, ['--expose-gc', RUNNER, scenario, 'names', '0', '0', file]);
        const read = JSON.parse(output.toString()) as string[];
        assert.deepEqual(read.sort(), [...written].sort());
      }),
      { numRuns: 15 },
    );
  } finally {
    rmSync(dir, { recursive: true });
  }
});
