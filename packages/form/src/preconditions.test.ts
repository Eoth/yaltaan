import assert from 'node:assert/strict';
import { test } from 'node:test';

import { array, createForm, field, group, placeIssues, submitWithSnapshot, type Spec } from './index.ts';

test('bad descriptions fail at construction and identify the offending option', () => {
  const shared: [unknown, string][] = [
    [null, 'options: not an object'],
    [42, 'options: not an object'],
    [{ schema: null }, 'expected Standard Schema'],
    [{ schema: {} }, 'expected Standard Schema'],
    [{ schema: { '~standard': { validate: 0 } } }, 'expected Standard Schema'],
    [{ equals: 0 }, 'equals: not a function'],
    [{ validate: false }, 'validate: not a function'],
    [{ rules: {} }, 'rules: not a list'],
    [{ rules: [null] }, 'rules: not a rule'],
    [{ rules: [{ reads: 42, check: () => [] }] }, 'rules: not a rule'],
    [{ rules: [{ reads: [], check: 1 }] }, 'rules: not a rule'],
    [{ rules: [{ reads: [], check: () => [], required: 2 }] }, 'rules: not a rule'],
  ];
  for (const name of ['hidden', 'disabled', 'readonly']) {
    for (const value of [null, { reads: {}, when: Boolean }, { reads: [], when: 0 }]) {
      shared.push([{ [name]: value }, `${name}: not a condition`]);
    }
  }
  for (const [options, message] of shared) {
    assert.throws(() => field(0, options as never), new TypeError(message));
    assert.throws(() => group({}, options as never), new TypeError(message));
    assert.throws(() => array(field(0), options as never), new TypeError(message));
  }

  const optional = new TypeError('optional: not a boolean of a group');
  assert.throws(() => group({}, { optional: 0 } as never), optional);
  assert.throws(() => field(1, { optional: false } as never), optional);
  assert.throws(() => array(field(1), { optional: false } as never), optional);
  assert.throws(() => group(null as never), new TypeError('children: not an object'));
  for (const wrong of [null, {}, { kind: 'array' }, { kind: 'array', type: Object }]) {
    const spec = wrong as Spec;
    assert.throws(() => group({ total: spec }), new TypeError('total: not a spec'));
    assert.throws(() => array(spec), new TypeError('element: not a spec'));
    assert.throws(() => createForm(spec), new TypeError('spec: not a spec'));
  }
  assert.throws(() => array(field(0), { initial: {} as never }), new TypeError('initial: not a list'));
  assert.throws(() => array(field(0), { identity: 0 as never }), new TypeError('identity: not a path'));
  for (const n of [-1, 0.1, Infinity, NaN]) {
    assert.throws(() => array(field(1), { maxLength: n }), new TypeError('maxLength: not an integer >= 0'));
    assert.throws(() => createForm(field(1), { maxItems: n }), new TypeError('maxItems: not an integer >= 0'));
  }
  const empty = createForm(array(field(0), { maxLength: 0 }), { maxItems: 0 });
  assert.deepEqual(empty.submit(), { ok: true, value: [] });
  assert.throws(() => empty.insert(0), new RangeError('maxLength: 0..0, got 1'));
});

test('paths must name nodes before the first row exists', () => {
  const rows = (path: unknown) =>
    createForm(array(field(0, { disabled: { reads: [path as never], when: () => false } })));
  assert.throws(() => rows(''), new TypeError('reads: not a path'));
  for (const path of [[0], [{ key: 0 }], [{ key: undefined }, 'extra']]) {
    assert.throws(() => rows(path), new TypeError('reads: no node of this form'));
  }
  assert.throws(
    () => createForm(group({}, { rules: [{ reads: [42 as never], targets: [], check: () => [] }] })),
    new TypeError('reads: not a path'),
  );
});

test('a refused write or reply identifies the boundary and leaves the previous value intact', () => {
  const row = group({ sku: field('A') });
  const form = createForm(array(row, { identity: ['sku'], initial: [{ sku: 'A' }] }));
  const item = form.items.get()[0]!;
  const expected = new TypeError('form is the root of a form');
  for (const bad of [item, {}]) {
    assert.throws(() => placeIssues(bad as never, []), expected);
    assert.throws(() => submitWithSnapshot(bad as never), expected);
  }
  assert.throws(() => placeIssues(form, [null as never]), new TypeError('expected issues with code and path'));
  assert.throws(() => item.set(null as never), new TypeError('group: not an object'));
  assert.throws(() => form.set(null as never), new TypeError('array: not a list'));
  assert.throws(() => form.move(item, '0' as never), new RangeError('index: 0..0, got string'));
  for (const sku of ['', 'A']) {
    const taken = new TypeError("an item's key is blank or taken");
    assert.throws(() => form.insert(0, { sku }), taken);
    assert.throws(() => form.reset([{ sku: 'A' }, { sku }]), taken);
  }
  assert.deepEqual(form.raw.get(), [{ sku: 'A' }]);
  assert.equal(form.items.get()[0], item);
});
