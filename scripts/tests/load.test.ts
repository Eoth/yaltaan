import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import {
  BASELINE_FILE,
  UNIT,
  WHOLE,
  countLoads,
  formatBaseline,
  movedLoads,
  nearestLoad,
  parseBaseline,
  publishedSubpaths,
  recordOf,
  type Load,
} from '../check-load.ts';
import { valgrindVersion } from '../lib/perf-count.ts';
import { listScenarios } from '../size-report.ts';
import { repositoryRoot } from '../lib/workspace.ts';

const recorded: ReadonlyMap<string, Load> = new Map([
  [UNIT, { compile: 1000, run: 200 }],
  ['yaltaan/a', { compile: 30, run: 0.5 }],
]);

test('the record is read as it was written, and holds every scenario and every sub-path published', () => {
  assert.deepEqual(parseBaseline(formatBaseline(recorded)), recorded);
  const text = readFileSync(path.join(repositoryRoot, BASELINE_FILE), 'utf8');
  assert.equal(formatBaseline(parseBaseline(text)), text);
  const names = [...parseBaseline(text).keys()];
  const scenarios = listScenarios(repositoryRoot);
  assert.deepEqual(
    names.filter((name) => !name.startsWith(WHOLE)),
    scenarios.map(({ name }) => name),
  );
  const entries = scenarios.map(({ file }) => readFileSync(file, 'utf8')).join('\n');
  const subpaths = publishedSubpaths(repositoryRoot);
  assert.ok(subpaths.includes('@yaltaan/core/path') && subpaths.includes('@yaltaan/schema'), subpaths.join());
  assert.deepEqual(
    names.filter((name) => name.startsWith(WHOLE)),
    subpaths.filter((subpath) => !entries.includes(`'${subpath}'`)).map((subpath) => `${WHOLE}${subpath}`),
  );
});

test('a count over a tenth and two units away is refused, up or down, and so is a scenario on one side only', () => {
  const at = (compile: number, run: number): readonly string[] =>
    movedLoads(recorded, new Map([...recorded, ['yaltaan/a', { compile, run }]]));
  assert.deepEqual(at(34.9, 2.5), []);
  assert.deepEqual(at(25.1, 0), []);
  assert.deepEqual(at(35.1, 2.6), ['yaltaan/a: compile 30.0 -> 35.1', 'yaltaan/a: run 0.5 -> 2.6']);
  assert.deepEqual(at(24.9, 0.5), ['yaltaan/a: compile 30.0 -> 24.9']);
  const near = new Map([...recorded, ['yaltaan/a', { compile: 34, run: 0.5 }]]);
  assert.equal(nearestLoad(recorded, near), 'yaltaan/a, compile, at 80 % of what is allowed');
  assert.deepEqual(at(Number.NaN, 0.5), ['yaltaan/a: compile 30.0 -> NaN']);
  assert.deepEqual(movedLoads(recorded, new Map([[UNIT, { compile: 1000, run: 200 }]])), [
    'yaltaan/a: recorded, and no longer a scenario',
  ]);
  assert.match(movedLoads(new Map(), recorded).join(), /yaltaan\/a: not recorded, compile 30\.0, run 0\.5/);
});

test('a count recorded otherwise than it is written is no number, from which every count has moved', () => {
  const text = formatBaseline(recorded);
  assert.deepEqual(parseBaseline(text), recorded);
  for (const cell of ['Infinity', '1e999', '-0.5', '', ' 0.5', '0x1', '.5', '1e3.0']) {
    const planted = parseBaseline(text.replace(/\t0\.5$/m, `\t${cell}`));
    assert.deepEqual(movedLoads(planted, recorded), ['yaltaan/a: run NaN -> 0.5'], cell);
  }
  // Nor does a number too large to be read hold anything.
  const endless = new Map([...recorded, ['yaltaan/a', { compile: 30, run: Number.POSITIVE_INFINITY }]]);
  assert.deepEqual(movedLoads(endless, recorded), ['yaltaan/a: run Infinity -> 0.5']);
});

test('a count recorded again leaves the other as it was, so that no rise is taken in by steps', () => {
  const at = (compile: number, run: number): ReadonlyMap<string, Load> => new Map([['yaltaan/a', { compile, run }]]);
  let record: ReadonlyMap<string, Load> = recorded;
  for (const counted of [at(36, 2.4), at(30, 2.4)]) {
    record = recordOf(record, counted);
  }
  assert.deepEqual(record, at(30, 0.5));
  assert.deepEqual(recordOf(record, at(30, 4.4)), at(30, 4.4));
  assert.deepEqual(recordOf(new Map(), at(1, 2)), at(1, 2));
  // Named, it is recorded however little it moved.
  assert.deepEqual(recordOf(record, at(31, 0.6), ['yaltaan/a']), at(31, 0.6));
});

const skip = valgrindVersion() === undefined ? 'valgrind is not installed' : false;

test(
  'a bundle that works when it is loaded shows in its run, and the same one counts the same twice',
  { skip },
  async () => {
    const lines = (count: number): string =>
      Array.from({ length: count }, (_, index) => `export const f${index} = (value) => value + ${index};`).join('\n');
    const quiet = lines(100);
    const busy = `${quiet}\nexport const squares = Array.from({ length: 20000 }, (_, index) => index * index);`;
    // The same one twenty times: where a bundle comes among the others changes nothing.
    const again = Array.from({ length: 20 }, (_, index) => [`yaltaan/again-${index}`, quiet] as const);
    const loads = await countLoads(
      repositoryRoot,
      new Map([['yaltaan/first', quiet], [UNIT, lines(1000)], ...again, ['yaltaan/busy', busy]]),
    );
    const first = loads.get('yaltaan/first')!;
    for (const [name] of again) {
      const { compile } = loads.get(name)!;
      assert.ok(Math.abs(first.compile / compile - 1) < 0.02, `${name}: ${first.compile} and ${compile}`);
    }
    assert.ok(Math.abs(first.compile / 100 - 1) < 0.2, `a tenth of the unit compiles in ${first.compile}`);
    const worked = loads.get('yaltaan/busy')!;
    const moved = movedLoads(new Map([['yaltaan/busy', first]]), new Map([['yaltaan/busy', worked]]));
    assert.match(moved.join('\n'), /yaltaan\/busy: run /);
  },
);
