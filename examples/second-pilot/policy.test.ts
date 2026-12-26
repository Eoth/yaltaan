import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertDeclaredReads, checkRules } from '@yaltaan/rules';
import { fc } from '@yaltaan/testing';
import { blank, units } from './model.ts';
import { cents, openDraft, rules } from './policy.ts';
import { acceptances, expectedCents } from './scenarios.ts';

test('line amounts match exact ratios, including invalid input and half cents', () => {
  const quantity = fc.oneof(
    fc.string(),
    fc.integer({ min: 0, max: 1_000_000 }).map(String),
    fc.integer({ min: 0, max: 100_000_000 }).map((n) => (n / 100).toFixed(2)),
    fc.constantFrom('0.05', '0.10', '1.', '1e2', '01', '0.00', '10.001', '999999.99'),
  );
  fc.assert(
    fc.property(quantity, (quantity) => {
      for (const unit of units) {
        const row = { ...blank('a'), unit, quantity };
        assert.equal(cents(row), expectedCents(row));
      }
    }),
    { numRuns: 2000 },
  );
});

test('only bounded drafts with distinct keys and restorable input text may open', () => {
  const row = blank('a');
  const draft = { lines: [row] };
  assert.deepEqual(openDraft(draft), draft);
  for (const change of [
    { unit: 'JPY' },
    { quantity: '0'.repeat(10) },
    { receipt: 'a'.repeat(17) },
    { key: '' },
    { receipt: 'x\ny' },
    { quantity: '4\r2' },
    { receipt: undefined },
  ]) {
    assert.equal(openDraft({ lines: [{ ...row, ...change }] }), undefined);
  }
  assert.equal(openDraft({ lines: [row, row] }), undefined);
  const lines = new Array(21);
  Object.defineProperty(lines, '0', {
    get() {
      throw new Error('read past the limit');
    },
  });
  assert.equal(openDraft({ lines }), undefined);
});

test('the rules read only their declared inputs and mark exactly the keyed fields in the catalogue', () => {
  for (const { opens, steps, name } of acceptances) {
    const lines = opens.lines.map((line) => (line.unit === 'km' ? { ...line, receipt: undefined } : line));
    for (const rule of rules) assertDeclaredReads(rule, { lines });
    const issues = checkRules(rules, { lines }).map(({ path, code }) => {
      const key = path[1];
      return (typeof key === 'object' ? key.key + '.' + String(path[2]) : 'lines') + ' ' + code;
    });
    assert.deepEqual(issues.sort(), [...steps[0]!.errors!].sort(), name);
  }
});

test('reordering a claim keeps every duplicate on its key and leaves the rounded total unchanged', () => {
  const values = fc.array(
    fc.record({
      unit: fc.constantFrom(...units),
      quantity: fc.integer({ min: 1, max: 999999 }).map(String),
      receipt: fc.constantFrom('A', 'B', 'C', 'D'),
    }),
    { minLength: 1, maxLength: 20 },
  );
  fc.assert(
    fc.property(values, (values) => {
      const rows = values.map((value, i) => ({ ...value, key: String(i) }));
      const total = rows.reduce((sum, row) => sum + expectedCents(row)!, 0);
      const duplicates = rows.filter(
        (row) =>
          row.unit !== 'km' &&
          rows.some((other) => other !== row && other.unit !== 'km' && other.receipt === row.receipt),
      );
      const keys = duplicates.map((row) => row.key).sort();
      for (const order of [rows, rows.toReversed()]) {
        const lines = order.map((row) => (row.unit === 'km' ? { ...row, receipt: undefined } : row));
        const issues = checkRules(rules, { lines });
        assert.deepEqual(issues.map(({ path }) => (path[1] as { key: string }).key).sort(), keys);
        assert.equal(
          lines.reduce((sum, row) => sum + cents(row)!, 0),
          total,
        );
      }
    }),
  );
});
