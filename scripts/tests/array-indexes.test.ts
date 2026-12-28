// Node runs this file in its own process. For every set of own indexes, adding indexes to Array.prototype
// preserves structural results, including the distinction between absent and present undefined. Dense schema readers
// and iterables see what the native array iterator yields.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import fc from 'fast-check';

import * as collection from '@yaltaan/core/collection';
import { apply, diff, fromJsonPatch, invert, toJsonPatch, type Operation } from '@yaltaan/core/diff';
import { equal } from '@yaltaan/core/equal';
import * as object from '@yaltaan/core/object';
import { array, createForm, field, group, placeIssues, submitWithSnapshot, type Issue } from '@yaltaan/form';
import { parseDraft } from '@yaltaan/form/draft';
import * as rules from '@yaltaan/rules';
import * as s from '@yaltaan/schema';

type Item = number | undefined;
const item = fc.oneof(fc.integer({ min: 0, max: 10 }), fc.constant(undefined));
const lists = fc.array(fc.tuple(fc.boolean(), item, item), { maxLength: 10 }).map((slots) => {
  const values: Item[] = Array(slots.length + 2);
  const inherited = new Map<number, Item>();
  for (const [i, [present, value, shadow]] of slots.entries()) {
    if (present) values[i] = value;
    inherited.set(i, shadow);
  }
  values[slots.length + 1] = -1;
  inherited.set(slots.length, -2);
  return { values, inherited, hole: slots.length };
});

function plant(index: number, value: unknown): void {
  Object.defineProperty(Array.prototype, index, { value, writable: true, configurable: true });
}

function structural(values: Item[], hole: number, dense: Item[]) {
  const last = values.length - 1;
  const by = { keyOf: (value: unknown) => value };
  const path = [{ key: -1 }];
  const form = createForm(array(field<Item>(0), { initial: values }));
  const rule = rules.atLeast(1, [[hole]]);
  const checks = [
    rule,
    rules.requiredIf({ reads: [[hole]], when: (n) => n === undefined }, [[hole]]),
    rules.when([hole], new Map([[undefined, [rule]]])),
    rules.withContext(1, (n) => rules.atLeast(n, [[hole]])),
    rules.atMost(0, [[hole]]),
    rules.exactly(1, [[hole]]),
    rules.allOrNone([[hole], [last]]),
    rules.mutuallyExclusive([[hole], [last]]),
    rules.ordered([hole], [last]),
    rules.atLeast(values.length, { list: [] }),
    rules.exactly(1, { list: [] }),
    rules.unique([], []),
    rules.aggregate([], { initial: 0, reduce: (n) => n + 1, check: (n) => n === 1 }),
    rules.each([], [rules.atLeast(1, [[]])]),
  ];
  rules.assertDeclaredReads(rule, values);
  const fresh = createForm(array(field<Item>(0)));
  fresh.set(values);
  form.set(values);
  const raw = form.raw.get();
  form.reset(values);
  return {
    get: object.get(values, [hole]),
    has: object.has(values, [hole]),
    keyed: object.get(values, [{ key: -2 }], by),
    set: object.set(values, [last], 27),
    update: object.update(values, path, () => 27, by),
    remove: object.remove(values, [last]),
    missing: object.remove(values, [hole]),
    pick: object.pick(values as unknown, {}),
    omit: object.omit(values as unknown, {}),
    redact: object.redact(values as unknown, {}),
    merge: object.merge(values, values, { arrays: 'concat' }),
    defaults: object.defaults(values, []),
    diff: diff(values, dense),
    apply: apply(values, [{ op: 'replace', path: [last], value: 27 }]),
    byKey: apply(values, [{ op: 'remove', path: [{ key: -2 }] }], by),
    from: fromJsonPatch([{ op: 'copy', from: '/a', path: '/b' }], { a: values }),
    to: toJsonPatch([{ op: 'remove', path: [hole] }], values),
    json: toJsonPatch([{ op: 'add', path: ['a'], value: values }], {}),
    fresh: fresh.raw.get(),
    encode: s.encode(s.array(s.optional(s.number())), values),
    rules: rules.checkRules(checks, values),
    required: rules.requiredPaths(checks, values),
    explain: rules.explainRequired(checks, values),
    raw,
    reset: form.raw.get(),
  };
}

async function iterated(values: Item[]) {
  const optional = s.optional(s.number());
  const list = s.array(optional);
  const wrapped = createForm(group({ items: field(values, { schema: list }) }));
  const form = createForm(array(field<Item>(0)));
  const checks = [rules.atLeast(1, { list: [] })];
  const key = (n: Item) => n;
  const mapped = [];
  for await (const n of collection.mapConcurrent(values, key, { concurrency: 2 })) mapped.push(n);
  const compare = (a: Item, b: Item) => (a ?? 0) - (b ?? 0);
  return {
    parse: s.parse(list, values),
    async: await s.parseAsync(
      s.refineAsync(list, async () => true),
      values,
    ),
    standard: await list['~standard'].validate(values),
    refined: await rules.refine(list, checks)['~standard'].validate(values),
    draft: parseDraft(form, s.object({ version: s.number(), raw: list }), { version: 1, raw: values }),
    submitted: submitWithSnapshot(wrapped),
    decode: s.decode(list, values),
    tuple: s.parse(s.tuple(Array.from(values, () => optional)), values),
    partition: collection.partition(values, Boolean),
    count: collection.countBy(values, key),
    index: collection.indexBy(values, key),
    unique: collection.uniqueBy(values, key),
    difference: collection.differenceBy(values, [0], key),
    intersection: collection.intersectionBy(values, [-2], key),
    min: collection.minBy(values, key),
    max: collection.maxBy(values, key),
    top: collection.topK(values, 2, compare),
    sorted: collection.sortBy(values, key),
    page: collection.paginate(values, { pageIndex: 0, pageSize: values.length }),
    chunks: [...collection.chunks(values, 2)],
    windows: [...collection.windows(values, 2)],
    zipped: [...collection.zip([values])],
    padded: [...collection.zip([[], values], { mode: 'longest' })],
    mapped,
  };
}

test('structural walks ignore inherited indexes and iterables follow the platform', async () => {
  await fc.assert(
    fc.asyncProperty(lists, async ({ values, hole, inherited }) => {
      const dense = Array.from(values);
      const expected = structural(values, hole, dense);
      assert.deepEqual(expected.raw, dense);
      assert.deepEqual(expected.has, Object.getOwnPropertyDescriptor(values, hole) !== undefined);
      assert.throws(() => object.mapKeys(values, String), TypeError);
      assert.throws(() => object.mapValues(values, String), TypeError);
      assert.equal(equal(values, dense), isDeepStrictEqual(values, dense));
      let actual;
      let native;
      let seen;
      try {
        for (const [index, value] of inherited) plant(index, value);
        native = [...values];
        assert.throws(() => object.mapKeys(values, String), TypeError);
        assert.throws(() => object.mapValues(values, String), TypeError);
        actual = structural(values, hole, dense);
        assert.equal(equal(values, native), true);
        assert.equal(equal(values as unknown, native, { pick: {} }), true);
        assert.equal(equal(values as unknown, native, { omit: {} }), true);
        seen = await iterated(values);
      } finally {
        for (const index of inherited.keys()) Reflect.deleteProperty(Array.prototype, index);
        Array.prototype.length = 0;
      }
      assert.deepEqual(actual, expected);
      assert.deepEqual(seen.parse, { ok: true, value: native });
      assert.deepEqual(seen, await iterated(native));
    }),
  );
});

test('a hole cannot supply an operation, a declaration or a server issue', () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 10 }), (index) => {
      const gap = <T>(entry: T): T[] => {
        const list = Array<T>(index + 1).fill(entry);
        Reflect.deleteProperty(list, index);
        plant(index, entry);
        return list;
      };
      try {
        const op = gap<Operation>({ op: 'replace', path: [], value: 1, old: 1 });
        for (const result of [
          apply(1, op),
          invert(op),
          toJsonPatch(op, 1),
          fromJsonPatch(gap({ op: 'replace', path: '', value: 1 }), 1),
        ]) {
          assert.deepEqual(result, { ok: false, error: { code: 'diff.malformed', path: [index] } });
        }
        const report = gap<Issue>({ code: 'test', path: [] });
        const external = { reads: [[]], targets: [[]], check: () => report };
        assert.throws(() => rules.checkRules([external], {}), TypeError);
        assert.throws(() => rules.each([], [external]).check([1]), TypeError);
        const schemas = gap<s.Schema>(s.number()) as [s.Schema, ...s.Schema[]];
        assert.throws(() => s.tuple(schemas), TypeError);
        assert.throws(() => s.intersect(schemas), TypeError);
        assert.throws(() => s.union(schemas), TypeError);
        assert.throws(() => s.picklist(gap('key')), TypeError);
        const record = s.object({ key: s.literal('item') });
        assert.throws(() => s.discriminatedUnion('key', gap(record)), TypeError);
        assert.throws(() => s.pick(record, gap('key' as const)), TypeError);
        assert.throws(() => s.omit(record, gap('key' as const)), TypeError);
        assert.throws(() => s.refineAsync(s.number(), gap({ test: async () => true })), TypeError);
        assert.throws(() => placeIssues(createForm(field(1)), gap<Issue>({ code: 'test', path: [] })), TypeError);
      } finally {
        Reflect.deleteProperty(Array.prototype, index);
        Array.prototype.length = 0;
      }
    }),
  );
});
