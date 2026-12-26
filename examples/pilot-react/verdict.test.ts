import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fc } from '@yaltaan/testing';
import { wiredByHand } from '../../bench/pilot/by-hand.ts';
import { countPageLines, declarations, PAGES_DIR } from '../../bench/pilot/lines.ts';
import { BUNDLERS } from '../../scripts/lib/bundle.ts';
import { nativePage } from './bundle.ts';
import { pages, verdict, type Trial } from './verdict.ts';

const scenarios = Object.fromEntries(pages.map((page) => [page, true]));
const bytes = Object.fromEntries(pages.map((page) => [page, [100, 100]]));
const lines = { library: 100, native: 101 };
const names = ['yaltaan/form-realistic', 'yaltaan/form-array', 'yaltaan/angular-adapter', 'yaltaan/react-adapter'];
const budgets = new Map(names.map((scenario) => [scenario, { scenario, brotli: 100, basis: 'pilot' }]));
const sizes = names.flatMap((scenario) =>
  BUNDLERS.map((bundler) => ({ scenario, bundler, brotli: 100, raw: 500, gzip: 110, sha256: '' })),
);
const trial: Trial = { scenarios, bytes, lines, budgets, sizes };

test('the line count follows the field template compiled for each Angular binding', () => {
  const file = PAGES_DIR + '/signal-forms-field.component.html';
  const source = readFileSync(file, 'utf8');
  const manual = wiredByHand(file, source);
  const linesOf = (text: string) => text.split('\n').filter((line) => line.trim()).length;
  assert.ok(source.includes('type="date"'));
  assert.ok(!manual.includes('type="date"'));
  const rows = countPageLines(process.cwd());
  for (const name of ['Signal Forms alone', 'Signal Forms on the schema and rules']) {
    const standard = rows.find((row) => row.page === name)!;
    const hand = rows.find((row) => row.page === name + ', without [formField]')!;
    assert.equal(standard.templates - hand.templates, linesOf(source) - linesOf(manual));
  }
});

function fails(condition: number, change: Partial<Trial>): void {
  const errors = verdict({ ...trial, ...change });
  assert.deepEqual(
    errors.map((text) => Number(text[0])),
    [condition],
    errors.join('\n'),
  );
}

test('one failing page blocks the decision, including each wiring of Signal Forms', () => {
  assert.deepEqual(verdict(trial), []);
  for (const page of pages) fails(1, { scenarios: { ...scenarios, [page]: false } });
});
test('a tie in application lines loses', () => {
  fc.assert(
    fc.property(fc.nat(), (n) => {
      fails(2, { lines: { library: n, native: n } });
      assert.deepEqual(verdict({ ...trial, lines: { library: n, native: n + 1 } }), []);
    }),
  );
});
test('a single byte over the lighter wiring loses in either framework under either bundler', () => {
  for (const page of ['React library', 'Angular library']) {
    for (const i of [0, 1])
      fails(3, { bytes: { ...bytes, 'Signal Forms': [120, 120], [page]: [100, 100].with(i, 101) } });
  }
});
test('an absent or excessive measurement of any import loses under either bundler', () => {
  for (const row of sizes) {
    fails(4, { sizes: sizes.filter((item) => item !== row) });
    fails(4, { sizes: sizes.map((item) => (item === row ? { ...row, brotli: 101 } : item)) });
  }
});

test('a second entry pays only for new application lines and neither entry pays for native states', async () => {
  const { applicationLines } = await import(new URL('../../bench/pilot/cross-framework.ts', import.meta.url).href);
  const root = process.cwd();
  const repeated = applicationLines(root, false, 'bench/pilot/entries/library-page.ts');
  assert.equal(repeated.additionalReact, 0);
  assert.equal(repeated.total, repeated.angular);
  const native = applicationLines(root, true, nativePage);
  assert.ok(native.angularStates > 0 && native.reactStates > 0 && native.additionalReact > 0);
  assert.equal(native.total, native.angular + native.additionalReact);
  const states = declarations(root, 'examples/pilot-react/states.ts');
  assert.equal(
    native.reactStates,
    ['same', 'below', 'cancel', 'states'].reduce((n, name) => n + states.get(name)!, 0),
  );
});
