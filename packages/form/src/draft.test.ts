import assert from 'node:assert/strict';
import { test } from 'node:test';

import { anyElement, unique } from '@yaltaan/rules';
import {
  array as list,
  encode,
  literal,
  number,
  object,
  optional,
  parse,
  picklist,
  record,
  refine,
  refineAsync,
  string,
  transform,
  versioned,
} from '@yaltaan/schema';
import { assertType, declareAdversarial, fc, type Equal } from '@yaltaan/testing';

import { parseDraft } from './draft.ts';
import { array, createForm, field, group, placeIssues, type Spec } from './index.ts';

const key = string({ minLength: 1, maxLength: 64 });
const quantity = string({ maxLength: 9 });
const unit = picklist(['EUR', 'GBP', 'USD', 'km']);
const receipt = string({ maxLength: 16 });
const old = object({
  version: literal(1),
  raw: object({ lines: list(object({ key, quantity, unit, proof: receipt }), { maxLength: 20 }) }),
});
const current = object({
  version: literal(2),
  raw: object({ lines: list(object({ key, quantity, unit, receipt }), { maxLength: 20 }) }),
});
const claims = versioned(
  { 1: old, 2: current },
  {
    1: ({ raw }) => ({
      version: 2,
      raw: { lines: raw.lines.map(({ proof, ...row }) => ({ ...row, receipt: proof })) },
    }),
  },
);
const line = group({
  key: field(''),
  quantity: field(''),
  unit: field<'EUR' | 'GBP' | 'USD' | 'km'>('EUR'),
  receipt: field('', { hidden: { reads: [['lines', anyElement, 'unit']], when: (value) => value === 'km' } }),
});
const claim = () => createForm(group({ lines: array(line, { identity: ['key'], maxLength: 20 }) }));
const saved = { key: 'a', quantity: '3.', unit: 'km', proof: 'R1' };

test('a v1 expense claim restores the editable text and hidden receipt, clearing the previous submission', () => {
  const form = claim();
  form.children.lines.insert(0, { key: 'a', quantity: '1', unit: 'EUR', receipt: '' });
  form.submit();
  placeIssues(form, [{ code: 'server.amount', path: ['lines', 0, 'quantity'] }]);
  const result = parseDraft(form, claims, { version: 1, raw: { lines: [saved] } });
  assert.ok(result.ok);
  assertType<Equal<typeof result.value, ReturnType<typeof form.raw.get>>>();
  assert.ok(form.submitted.get() && form.touched.get() && form.dirty.get());
  assert.equal(form.parsed.get().ok, false);
  form.reset(result.value);
  assert.deepEqual(form.raw.get(), { lines: [{ key: 'a', quantity: '3.', unit: 'km', receipt: 'R1' }] });
  assert.equal(form.children.lines.items.get()[0]!.children.receipt.hidden.get(), true);
  assert.deepEqual([form.submitted.get(), form.touched.get(), form.dirty.get()], [false, false, false]);
  assert.ok(form.parsed.get().ok);
  form.reset();
  assert.deepEqual(form.raw.get(), result.value);
  if (false) {
    // @ts-expect-error The old line has no receipt.
    parseDraft(form, old, {});
    // @ts-expect-error Only the root can be reset from a draft.
    parseDraft(form.children.lines, current, {});
  }
});

test('a draft needs a form root and the same synchronous schema as parse', () => {
  const form = claim();
  const input = { version: 2, raw: { lines: [] } };
  for (const other of [{}, form.children.lines]) {
    assert.throws(() => parseDraft(other as typeof form, claims, input), new TypeError('form'));
  }
  const foreign = { '~standard': { version: 1, vendor: 'other', validate: () => ({ value: input }) } };
  for (const invalid of [undefined, null, foreign, refineAsync(current, async () => true)]) {
    // @ts-expect-error A synchronous read needs a synchronous schema from this package.
    assert.throws(() => parse(invalid, input), new TypeError('expected schema'));
    // @ts-expect-error The same precondition applies before a draft can be read.
    assert.throws(() => parseDraft(form, invalid, input), new TypeError('expected schema'));
  }
  const broken = refine(current, () => {
    throw new TypeError('expected schema');
  });
  assert.deepEqual(parseDraft(form, broken, input), { ok: false, error: [{ code: 'schema.unreadable', path: [] }] });
});

test('every saved edit reads back, and a refused edit leaves the previous draft readable', () => {
  const edit = fc.record(
    {
      id: fc.oneof(fc.constantFrom('a', 'b', ''), fc.string({ maxLength: 64 })),
      amount: fc.oneof(fc.constant('1234567890'), fc.string({ maxLength: 9 })),
    },
    { noNullPrototype: true },
  );
  const storage = object({
    version: literal(2),
    raw: object({ lines: list(object({ id: key, amount: quantity }), { maxLength: 20 }) }),
  });
  const drafts = versioned(
    { 1: object({ version: literal(1), raw: list(object({ id: key, text: quantity })) }), 2: storage },
    { 1: ({ raw }) => ({ version: 2, raw: { lines: raw.map(({ id, text }) => ({ id, amount: text })) } }) },
  );
  fc.assert(
    fc.property(fc.array(edit, { maxLength: 21 }), (lines) => {
      const spec = group({ lines: array(group({ id: field(''), amount: field('') }), { identity: ['id'] }) });
      const form = createForm(spec);
      form.set({ lines: lines.map(({ amount }, i) => ({ id: String(i), amount })) });
      form.children.lines.items.get().forEach((row, i) => row.children.id.set(lines[i]!.id));
      const previous = { version: 1, raw: [{ id: 'old', text: '3.' }] };
      let stored: unknown = previous;
      const saved = encode(storage, { version: 2, raw: form.raw.get() });
      if (saved.ok && parseDraft(form, drafts, saved.value).ok) stored = saved.value;

      const target = createForm(spec);
      const read = parseDraft(target, drafts, JSON.parse(JSON.stringify(stored)));
      assert.ok(read.ok);
      target.reset(read.value);
      const valid = lines.length <= 20 && lines.every(({ id, amount }) => id.length > 0 && amount.length <= 9);
      const distinct = new Set(lines.map(({ id }) => id)).size === lines.length;
      assert.deepEqual(target.raw.get().lines, valid && distinct ? lines : [{ id: 'old', amount: '3.' }]);
      assert.equal(stored === previous, !(valid && distinct));
    }),
    {
      examples: [
        [
          [
            { id: 'a', amount: '' },
            { id: 'a', amount: '' },
          ],
        ],
      ],
    },
  );
});

// A conversion may produce values that a storage schema would never accept directly.
const converted = <T>(raw: T) => transform(literal(1), (version) => ({ version, raw }));

test('within the draft limits, reset judges the converted lists and all their keys', () => {
  const id = fc.oneof(fc.constantFrom(null, undefined, [], NaN, 0, -0, false, 1, '1', ''), fc.string());
  const rows = fc.array(fc.record({ id }), { maxLength: 5 });
  const list = array(group({ id: field<unknown>(null) }), { identity: ['id'], maxLength: 4 });
  const spec = group({ a: list, b: list, c: list });
  fc.assert(
    fc.property(fc.record({ a: rows, b: rows, c: rows }), fc.nat(14), (raw, maxItems) => {
      const form = createForm(spec, { maxItems });
      const before = form.raw.get();
      const result = parseDraft(form, converted(raw), 1);
      assert.equal(form.raw.get(), before);
      if (result.ok) {
        assert.equal(result.value, raw);
        form.reset(result.value);
      } else {
        assert.throws(() => form.reset(raw));
      }
    }),
    { examples: [[{ a: [{ id: NaN }], b: [{ id: 0 }, { id: false }], c: [] }, 3]] },
  );
});

test('only own slots count, including holes, and a bad container keeps its position', () => {
  const form = createForm(group({ toString: group({}), rows: array(group({})) }));
  const rows = new Array(1);
  Object.setPrototypeOf(rows, [{}]);
  const raw = Object.assign(Object.create({ toString: {} }) as { toString: object }, { rows });
  const invalid = { code: 'schema.invalid_type', params: { expected: 'object' } };
  assert.deepEqual(parseDraft(form, converted(raw), 1), {
    ok: false,
    error: [
      { ...invalid, path: ['raw', 'toString'] },
      { ...invalid, path: ['raw', 'rows', 0] },
    ],
  });
  assert.throws(() => form.reset(raw), TypeError);
  const wrong = { toString: 1, rows: { length: 0 } } as unknown as typeof raw;
  assert.deepEqual(parseDraft(form, converted(wrong), 1), {
    ok: false,
    error: [
      { ...invalid, path: ['raw', 'toString'] },
      { code: 'schema.invalid_type', path: ['raw', 'rows'], params: { expected: 'array' } },
    ],
  });
  const valid = { toString: [], rows: [] };
  assert.ok(parseDraft(form, converted(valid), 1).ok);
  form.reset(valid);
});

test('a converted array can lie about its length or throw while reading a key', () => {
  const form = createForm(array(group({ id: field('') }), { identity: ['id'] }));
  for (const length of [-1, 0.5]) {
    const rows = new Proxy([], { get: (_, key) => (key === 'length' ? length : undefined) });
    assert.deepEqual(parseDraft(form, converted(rows), 1), {
      ok: false,
      error: [{ code: 'schema.unreadable', path: ['raw'] }],
    });
  }
  const rows = [
    { id: 'a' },
    {
      get id(): never {
        throw null;
      },
    },
  ];
  assert.deepEqual(parseDraft(form, converted(rows), 1), {
    ok: false,
    error: [{ code: 'schema.unreadable', path: ['raw', 1] }],
  });
});

test('the last slot may be a field, row or identity segment, and exhaustion stops siblings at every level', () => {
  const keys = array(field<unknown>(null), { identity: Array<string>(999).fill('id') });
  const items = Array.from({ length: 1000 }, () => ({
    get id() {
      return this;
    },
  }));
  assert.ok(parseDraft(createForm(keys), converted(items), 1).ok);

  assert.deepEqual(parseDraft(createForm(group({ keys })), converted({ keys: items }), 1), {
    ok: false,
    error: [{ code: 'schema.too_complex', path: ['raw', 'keys'] }],
  });

  const row = group({ keys, pad: array(field(0)) });
  const form = createForm(group({ rows: array(row), tail: field(0) }));
  const visits: string[] = [];
  const empty = {
    keys: [],
    get pad() {
      visits.push('pad');
      return [];
    },
  };
  // Two root fields, four rows, four fields in the first two rows, 999 × 1,000 key slots and 990 plain items.
  const raw = {
    rows: [{ keys: items.slice(1), pad: Array<number>(990).fill(0) }, empty, empty, empty],
    get tail() {
      visits.push('tail');
      return 0;
    },
  };
  assert.deepEqual(parseDraft(form, converted(raw), 1), {
    ok: false,
    error: [{ code: 'schema.too_complex', path: ['raw', 'rows', 2] }],
  });
  assert.deepEqual(visits, ['pad']);
});

test('the overflow notice ends all reads, even between a key and the fields of its row', () => {
  const row = group({ text: field(''), id: field('') });
  const form = createForm(group({ rows: array(row, { identity: ['id'], maxLength: 1002 }), tail: field('') }));
  const visits: string[] = [];
  const blank = {
    id: '',
    get text() {
      visits.push('text');
      return '';
    },
  };
  const raw = {
    rows: Array<typeof blank>(1002).fill(blank),
    get tail() {
      visits.push('tail');
      return '';
    },
  };
  const read = parseDraft(form, converted(raw), 1);
  assert.equal(read.ok, false);
  assert.equal(read.error.length, 1001);
  assert.equal(visits.length, 1000);

  const full = Array<typeof blank>(1000).fill(blank);
  const nested = createForm(array(array(row, { identity: ['id'], maxLength: 1001 })));
  const lists = [[...full, blank]];
  Object.defineProperty(lists, 1, {
    get() {
      visits.push('list');
      return [];
    },
  });
  const overflow = parseDraft(nested, converted(lists), 1);
  assert.equal(overflow.ok, false);
  assert.equal(visits.includes('list'), false);
  const two = { id: 'a', text: '' };
  for (const rows of [[two, ...full, two], full]) {
    const form = createForm(
      group({ rows: array(row, { identity: ['id'], maxLength: 1002 }), extra: array(field(''), { identity: [] }) }),
    );
    const result = parseDraft(form, converted({ rows, extra: [''] }), 1);
    assert.equal(result.ok, false);
    assert.equal(result.error.length, 1001);
    assert.deepEqual(result.error.at(-1), { code: 'schema.too_many_issues', path: [], params: { maximum: 1000 } });
  }
});

test('restore after encoding and JSON storage is the identity on representable claims', () => {
  const rows = fc.uniqueArray(
    fc.record({
      key: fc.string({ minLength: 1 }),
      quantity: fc.string({ maxLength: 9 }),
      unit: fc.constantFrom('EUR', 'USD', 'GBP', 'km'),
      receipt: fc.string({ maxLength: 16 }),
    }),
    { selector: (row) => row.key, maxLength: 20 },
  );
  fc.assert(
    fc.property(rows, (lines) => {
      const source = claim();
      source.set({ lines });
      const written = encode(current, { version: 2, raw: source.raw.get() });
      assert.ok(written.ok);
      const target = claim();
      const read = parseDraft(target, claims, JSON.parse(JSON.stringify(written.value)));
      assert.ok(read.ok);
      target.reset(read.value);
      assert.deepEqual(target.raw.get(), source.raw.get());
    }),
  );
});

test('generated forms keep even disabled inputs through storage', () => {
  const schema = object({ version: literal(1), raw: record(string(), string()) });
  fc.assert(
    fc.property(fc.array(fc.tuple(fc.string(), fc.boolean())), (entries) => {
      const spec = group(
        Object.fromEntries(
          entries.map(([text, disabled], i) => [i, field(text, { disabled: { reads: [], when: () => disabled } })]),
        ),
      );
      const form = createForm(spec);
      const original = form.raw.get();
      const stored = encode(schema, { version: 1, raw: original });
      assert.ok(stored.ok);
      form.set(Object.fromEntries(entries.map((_, i) => [i, 'changed'])));
      const result = parseDraft(form, schema, JSON.parse(JSON.stringify(stored.value)));
      assert.ok(result.ok);
      form.reset(result.value);
      assert.deepEqual(form.raw.get(), original);
    }),
  );
});

test('every repeated identity gets its position in the migrated draft and nothing changes on refusal', () => {
  fc.assert(
    fc.property(fc.array(fc.constantFrom('a', 'b', 'c'), { minLength: 4, maxLength: 20 }), (keys) => {
      const form = claim();
      const row = form.children.lines.insert(0, { key: 'a', unit: 'USD', quantity: '1', receipt: 'R' });
      form.submit();
      placeIssues(form, [{ code: 'server.amount', path: row.path }]);
      const raw = form.raw.get();
      const parsed = form.parsed.get();
      const lines = keys.map((key) => ({ ...saved, key }));
      const read = parseDraft(form, claims, { version: 1, raw: { lines } });
      assert.equal(read.ok, false);
      const expected = keys.flatMap((key, index) =>
        keys.indexOf(key) === keys.lastIndexOf(key) ? [] : [['raw', 'lines', index, 'key']],
      );
      assert.deepEqual(read.error.map((issue) => issue.path).sort(), expected.sort());
      assert.ok(read.error.every((issue) => issue.code === 'rules.unique'));
      assert.equal(form.raw.get(), raw);
      assert.equal(form.parsed.get(), parsed);
      assert.equal(form.children.lines.items.get()[0], row);
      assert.ok(form.dirty.get() && form.touched.get() && form.submitted.get());
    }),
  );
});

test('nested lists compare only siblings, like unique and reset, including blank and truncated keys', () => {
  const form = createForm(array(array(group({ data: group({ id: field('') }) }), { identity: ['data', 'id'] })));
  const schema = object({ version: literal(1), raw: list(list(object({ data: object({ id: string() }) }))) });
  const long = 'a'.repeat(16_000);
  const rows = (...keys: string[]) => keys.map((id) => ({ data: { id } }));
  const raw = [rows('a', long + 'b', long + 'c'), rows('a', '', 'd', 'd', 'd')];
  const result = parseDraft(form, schema, { version: 1, raw });
  assert.equal(result.ok, false);
  const duplicates = raw.flatMap((_, i) => unique(['raw', i], ['data', 'id']).check({ raw }));
  assert.deepEqual(
    result.error.filter((issue) => issue.code === 'rules.unique'),
    duplicates,
  );
  assert.deepEqual(
    result.error.filter((issue) => issue.code !== 'rules.unique'),
    [{ code: 'schema.refinement', path: ['raw', 1, 1, 'data', 'id'] }],
  );
  assert.throws(() => form.reset(raw), TypeError);
  const good = [rows('a', long), rows('a')];
  assert.deepEqual(parseDraft(form, schema, { version: 1, raw: good }), { ok: true, value: good });
});

test('check maxLength, the sum of list lengths and the issue cap before reset', () => {
  const schema = object({ version: literal(1), raw: list(list(number())) });
  const form = createForm(array(array(field(0), { identity: [], maxLength: 3 })), { maxItems: 5 });
  const read = (raw: number[][]) => parseDraft(form, schema, { version: 1, raw });
  assert.ok(read([[1], [1, 2]]).ok);
  for (const raw of [[[1, 2, 3, 4]], [[1], [2, 3, 4]]]) {
    const result = read(raw);
    assert.deepEqual(result, {
      ok: false,
      error: [{ code: 'schema.too_large', path: ['raw', raw.length - 1], params: { maximum: 3 - (raw.length - 1) } }],
    });
    assert.throws(() => form.reset(raw), RangeError);
  }
  const many = createForm(array(field(0), { identity: [], maxLength: 20_000 }), { maxItems: 20_000 });
  const numbers = object({ version: literal(1), raw: list(number()) });
  const check = (raw: number[]) => parseDraft(many, numbers, { version: 1, raw });
  const full = check(Array<number>(1000).fill(1));
  assert.equal(full.ok, false);
  assert.equal(full.error.length, 1000);
  assert.ok(full.error.every((issue) => issue.code === 'rules.unique'));
  const repeated = check([0, ...Array<number>(1000).fill(-0)]);
  assert.equal(repeated.ok, false);
  assert.equal(repeated.error.length, 1001);
  assert.deepEqual(repeated.error.at(-2), { code: 'rules.unique', path: ['raw', 999] });
  assert.deepEqual(repeated.error.at(-1), { code: 'schema.too_many_issues', path: [], params: { maximum: 1000 } });
  assert.deepEqual(check(Array<number>(10_001).fill(1)), {
    ok: false,
    error: [{ code: 'schema.too_large', path: ['raw'], params: { maximum: 10_000 } }],
  });
});

test('check the final tree even when a short input expands inside a conversion', () => {
  const form = createForm(array(field(0)));
  const expanded = transform(picklist([1000, 1001]), (n) => ({ version: 1, raw: Array<number>(n).fill(0) }));
  assert.ok(parseDraft(form, expanded, 1000).ok);
  assert.deepEqual(parseDraft(form, expanded, 1001), {
    ok: false,
    error: [{ code: 'schema.too_large', path: ['raw'], params: { maximum: 1000 } }],
  });
  const identity = Array<string>(1000).fill('id');
  const keyed = createForm(array(field(0), { identity }));
  const excessive = parseDraft(keyed, expanded, 1000);
  assert.equal(excessive.ok, false);
  assert.equal(excessive.error.length, 1);
  assert.deepEqual(excessive, {
    ok: false,
    error: [{ code: 'schema.too_complex', path: ['raw'] }],
  });
  let spec: Spec = field(0);
  let raw: unknown = 0;
  for (let depth = 1; depth < 64; depth++) {
    spec = array(spec);
    raw = [raw];
  }
  const deep = transform(number(), () => ({ version: 1, raw: [raw] }));
  assert.deepEqual(parseDraft(createForm(array(spec)), deep, 1), {
    ok: false,
    error: [{ code: 'schema.too_deep', path: ['raw', ...Array<number>(63).fill(0)], params: { maximum: 64 } }],
  });
});

test('schema and access failures retain their paths, and an undefined root cannot be reset', () => {
  const form = claim();
  const lines = [
    saved,
    {
      ...saved,
      get proof(): never {
        throw null;
      },
    },
  ];
  assert.deepEqual(parseDraft(form, claims, { version: 1, raw: { lines } }), {
    ok: false,
    error: [{ code: 'schema.unreadable', path: ['raw', 'lines', 1, 'proof'] }],
  });
  assert.deepEqual(parseDraft(form, claims, { version: 1, raw: { lines: new Array(2 ** 32 - 1) } }), {
    ok: false,
    error: [{ code: 'schema.too_large', path: ['raw', 'lines'], params: { maximum: 20 } }],
  });
  const amount = createForm(field<number | null | undefined>(1));
  assert.deepEqual(parseDraft(amount, converted(null), 1), { ok: true, value: null });
  const schema = object({ version: literal(1), raw: number() });
  assert.equal(encode(schema, { version: 1, raw: NaN }).ok, false);
  const omitted = transform(optional(number()), (raw) => ({ version: 1, raw }));
  assert.deepEqual(parseDraft(amount, omitted, undefined), {
    ok: false,
    error: [{ code: 'schema.refinement', path: ['raw'] }],
  });
});

test('a pending check survives refusal and an unchanged reset, and leaves on a changed value', async () => {
  const signals: AbortSignal[] = [];
  const form = createForm(
    field('a', {
      validate: (_, { signal }) => {
        signals.push(signal);
        return new Promise(() => {});
      },
    }),
  );
  const schema = object({ version: literal(1), raw: string() });
  assert.ok(form.pending.get());
  for (const raw of [null, 'a', 'b']) {
    const read = parseDraft(form, schema, { version: 1, raw });
    assert.equal(read.ok, raw !== null);
    if (read.ok) form.reset(read.value);
    assert.ok(form.pending.get());
    await Promise.resolve();
    assert.deepEqual(
      signals.map((signal) => signal.aborted),
      raw === 'b' ? [true, false] : [false],
    );
  }
});

test('damaged envelopes and damaged rows never throw or write, and a success can always be reset', () => {
  fc.assert(
    fc.property(fc.anything(), (value) => {
      const form = claim();
      for (const input of [value, { version: value }, { version: 1, raw: { lines: [saved, value] } }]) {
        const before = form.raw.get();
        const result = parseDraft(form, claims, input);
        assert.equal(form.raw.get(), before);
        const decoded = parse(claims, input);
        if (!decoded.ok) assert.deepEqual(result, decoded);
        else if (result.ok) {
          form.reset(result.value);
          assert.deepEqual(form.raw.get(), decoded.value.raw);
        } else assert.throws(() => form.reset(decoded.value.raw), TypeError);
      }
    }),
  );
});

function damaged(input: unknown): void {
  const form = claim();
  const result = parseDraft(form, claims, input);
  if (result.ok) form.reset(result.value);
  else assert.ok(result.error.length);
}

declareAdversarial('@yaltaan/form/draft', 'parseDraft', {
  boundary: damaged,
  structures: damaged,
  hostile: damaged,
  unicode: (key) => damaged({ version: 1, raw: { lines: [{ ...saved, key }] } }),
  callbacks: (callback) => {
    const schema = refine(current, (value) => {
      callback(value, 0, [value]);
      throw null;
    });
    assert.deepEqual(parseDraft(claim(), schema, { version: 2, raw: { lines: [] } }), {
      ok: false,
      error: [{ code: 'schema.unreadable', path: [] }],
    });
  },
  async: { na: 'reading drafts is synchronous and starts no validation' },
});
