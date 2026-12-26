import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGraph } from '@yaltaan/core/reactive';
import type { Issue } from '@yaltaan/core/issue';
import { array, createForm, field, group, placeIssues, submitWithSnapshot } from './index.ts';
import { List } from './array.ts';
import { ABSENT, locate, Node } from './node.ts';

test('a view can keep any state across a write, a submission and a reset', () => {
  const rules = [{ reads: [[]], targets: [[]], check: () => [], required: () => [[]] }];
  const item = group({ name: field('', { rules }) }, { rules });
  const form = createForm(array(item, { initial: [{ name: 'A' }], rules }));
  const row = form.items.get()[0]!;
  const states = [
    'raw',
    'parsed',
    'issues',
    'required',
    'dirty',
    'touched',
    'pending',
    'submitted',
    'disabled',
    'hidden',
    'readonly',
  ] as const;
  const nodes = [form, row, row.children.name];
  const held = nodes.flatMap((node) => states.map((key) => ({ node, key, state: node[key] })));
  const check = () => {
    for (const { node, key, state } of held) assert.equal(node[key], state, key);
    for (const node of nodes) assert.ok(node.required.get());
  };
  row.children.name.set('B');
  check();
  form.submit();
  check();
  form.reset();
  check();
});

test('only a node that can have descendants needs another state to collect their issues', () => {
  for (const leaf of [createForm(field('')), createForm(group({}))]) {
    assert.ok(leaf instanceof Node);
    assert.equal(leaf.all, leaf.issues);
    assert.equal(leaf.pending, leaf.disabled);
  }
  const list = createForm(array(field('')));
  assert.ok(list instanceof Node);
  assert.notEqual(list.all, list.issues);
});

test('a write into an existing group uses the names already collected at construction', () => {
  const spec = group({ name: field('A') });
  let enumerations = 0;
  const children = new Proxy(spec.children, {
    ownKeys(target) {
      enumerations++;
      return Reflect.ownKeys(target);
    },
  });
  const form = createForm({ ...spec, children });
  const built = enumerations;
  form.set({ name: 'B' });
  form.reset({ name: 'C' });
  form.reset();
  assert.equal(enumerations, built);
  assert.deepEqual(form.raw.get(), { name: 'C' });
});

test('a condition can cross only lists containing the condition, throughout the path', () => {
  const wildcard = { key: undefined };
  const expected = new TypeError('reads: no node of this form');
  for (const name of ['hidden', 'disabled', 'readonly']) {
    const when = () => true;
    const self = { [name]: { reads: [[wildcard]], when } };
    assert.throws(() => createForm(array(field(1), self)), expected);
    const other = { [name]: { reads: [['right', 'rows', wildcard]], when } };
    const left = group({ rows: array(field(1, other)) });
    const right = group({ rows: array(field(2)) });
    assert.throws(() => createForm(group({ left, right })), expected);
  }
});

test('with no omissions, validators share the raw object even under read-only conditions', () => {
  const inputs = new Set<unknown>();
  const options = {
    readonly: { reads: [], when: () => true },
    validate: (input: unknown) => {
      inputs.add(input);
      return [];
    },
  };
  const row = group({ value: field('A') }, options);
  const form = createForm(array(row, { ...options, initial: [{ value: 'B' }] }));
  assert.ok(form.submit().ok);
  const raw = form.raw.get();
  assert.ok(inputs.has(raw));
  assert.ok(inputs.has(raw[0]));
});

test('a condition stops at a field even if the description also carries a children property', () => {
  const hidden = { reads: [['nested']], when: () => false };
  const spec = { ...field('A', { hidden }), children: { nested: field(1) } };
  assert.throws(() => createForm(spec), new TypeError('reads: no node of this form'));
});

test('moving an item reconnects existing rule projections without creating new computations', () => {
  const graph = createGraph();
  const derive = graph.derived.bind(graph);
  let built = 0;
  graph.derived = (...args) => {
    built++;
    return derive(...args);
  };
  const rules = ['x', 'y'].map((key) => ({ reads: [[0, key]], targets: [], check: () => [] }));
  const row = group({ x: field(0), y: field(0) });
  const initial = [
    { x: 1, y: 2 },
    { x: 3, y: 4 },
  ];
  const form = createForm(array(row, { rules, initial }), { graph });
  const before = built;
  assert.ok(form.move(form.items.get()[0]!, 1));
  assert.equal(built, before);
});

test('a rule reading nothing receives the same input on a list as on a field', () => {
  const seen: unknown[] = [];
  const rules = [
    {
      reads: [],
      targets: [],
      check: (input: unknown) => {
        seen.push(input);
        return [];
      },
    },
  ];
  const form = createForm(array(field(1, { rules }), { initial: [2], rules }));
  assert.ok(form.submit().ok);
  assert.deepEqual(seen, [undefined, undefined]);
});

test('a promise advances its revision once even if another check starts above it', async () => {
  const graph = createGraph();
  const source = graph.source.bind(graph);
  const versions: unknown[] = [];
  graph.source = (value, options) => {
    const node = source(value, options);
    if (value === 0) {
      const set = node.set;
      Object.defineProperty(node, 'set', {
        value(next: unknown) {
          versions.push(next);
          Reflect.apply(set, node, [next]);
        },
      });
    }
    return node;
  };
  const next = () => new Promise<void>((done) => setImmediate(done));
  const schema = {
    '~standard': { version: 1, vendor: 'example', validate: async (value: unknown) => ({ value }) },
  } as const;
  const name = field('A', { validate: async () => [] });
  const form = createForm(group({ name, other: field('B') }, { schema }), { graph });
  assert.ok(form.pending.get());
  await next();
  assert.ok(form.pending.get());
  form.children.other.set('C');
  assert.ok(form.pending.get());
  await next();
  assert.ok(form.submit().ok);
  await next();
  assert.deepEqual(versions.sort(), [1, 1, 2]);
});

test('placement on the root keeps the issue already copied at the input boundary', () => {
  const form = createForm(field('A'));
  assert.ok(form instanceof Node);
  const issue = { code: 'example', path: [] };
  const placed = new Map<Node, Issue[]>();
  locate(form, [issue], 'A', placed);
  assert.equal(placed.get(form)?.[0], issue);
});

test('recovering from a throwing condition differs from submitting undefined', () => {
  const hidden = {
    reads: [['stop']],
    when: (stop: unknown) => {
      if (stop) throw new RangeError('condition');
      return false;
    },
  };
  const form = createForm(group({ stop: field(true), note: field(undefined, { hidden }) }));
  placeIssues(form, [{ code: 'stale', path: ['note'] }]);
  assert.throws(() => form.children.note.issues.get(), RangeError);
  form.children.stop.set(false);
  assert.deepEqual(form.children.note.issues.get(), []);
});

test('one condition needs only one computation for the states it controls', () => {
  for (const name of ['hidden', 'disabled'] as const) {
    const form = createForm(field('', { [name]: { reads: [], when: () => true } }));
    assert.ok(form instanceof Node);
    assert.equal(form.off, form[name]);
    assert.equal(form.idle, form[name]);
    assert.equal(form.gone, form[name]);
  }
});

test('all conditions on the same node share one walk up the tree', () => {
  function walks(more: boolean) {
    let count = 0;
    class Observed extends List {
      override fill(values: unknown[]) {
        const { parent } = this;
        Object.defineProperty(this, 'parent', {
          get() {
            count++;
            return parent;
          },
        });
        super.fill(values);
      }
    }
    const condition = { reads: [['flag']], when: Boolean };
    const options = more ? { hidden: condition, readonly: condition } : {};
    const rows = { ...array(field(0), { disabled: condition, ...options }), type: Observed };
    createForm(group({ flag: field(true), rows }));
    return count;
  }
  assert.equal(walks(true), walks(false));
});

test('a child without conditions shares its parent’s flags and drops its input with its parent', () => {
  const condition = { reads: [], when: () => true };
  const form = createForm(
    group(
      { item: field('A') },
      {
        hidden: condition,
        disabled: condition,
        readonly: condition,
      },
    ),
  );
  const { item } = form.children;
  assert.ok(form instanceof Node && item instanceof Node);
  assert.equal(item.idle, form.idle);
  assert.equal(item.off, form.off);
  assert.equal(item.gone, form.gone);
  assert.equal(item.sent.get(), ABSENT);
  const plain = createForm(field('A'));
  assert.ok(plain instanceof Node);
  assert.equal(plain.touched, plain.marked);
  assert.equal(plain.judged, plain.sent);
});

test('row lookup distinguishes schema, rule and server coordinates without inventing an issue for required', () => {
  const sources: unknown[] = [];
  class Observed extends List {
    override named(...args: Parameters<List['named']>) {
      sources.push(args[2]);
      return super.named(...args);
    }
  }
  const schema = {
    '~standard': { version: 1, vendor: 'example', validate: () => ({ issues: [{ message: 'bad', path: [0] }] }) },
  } as const;
  const rules = [
    {
      reads: [[]],
      targets: [[0]],
      check: () => [{ code: 'local', path: [0] }],
      required: () => [[0]],
    },
  ];
  const form = createForm({ ...array(field(0), { initial: [1], schema, rules }), type: Observed });
  const item = form.items.get()[0]!;
  assert.ok(form instanceof List && item instanceof Node);
  assert.ok(item.required.get());
  assert.equal(form.mandated!.get().get(item)![0]!.code, '');
  assert.deepEqual(
    item.issues.get().map((issue) => issue.code),
    ['issue.external', 'local'],
  );
  placeIssues(form, [{ code: 'remote', path: [0] }]);
  assert.deepEqual(sources, ['rule', 'schema', 'rule', undefined]);
  const checked = createForm({
    ...array(field(0), { initial: [1], validate: () => [{ code: 'custom', path: [0] }] }),
    type: Observed,
  });
  assert.equal(checked.submit().ok, false);
  assert.equal(sources.at(-1), 'schema');
});

test('only a validator and its descendants need a state tracking unfinished checks below them', () => {
  const part = group({ name: field('') }, { validate: () => [] });
  const form = createForm(group({ part, other: field('') }));
  const { other } = form.children;
  assert.ok(form instanceof Node && other instanceof Node);
  assert.equal(form.doubt, undefined);
  assert.equal(other.doubt, undefined);
  for (const node of [form.children.part, form.children.part.children.name]) {
    assert.ok(node instanceof Node);
    assert.equal(node.doubt!.get(), 0);
  }
});

test('only the removable row tracks its lifetime and a departing run is cancelled once', async (t) => {
  const calls = t.mock.method(AbortController.prototype, 'abort');
  const name = field('', { validate: () => new Promise<never>(() => {}) });
  const form = createForm(array(group({ name }), { initial: [{ name: 'A' }] }));
  const row = form.items.get()[0]!;
  const leaf = row.children.name;
  assert.ok(row instanceof Node && leaf instanceof Node);
  assert.ok(row.late.life);
  assert.equal(leaf.late.life, undefined);
  assert.ok(leaf.pending.get());
  form.remove(row);
  assert.equal(leaf.pending.get(), false);
  await Promise.resolve();
  assert.equal(calls.mock.callCount(), 1);
});

test('discarded replies keep no node to disconnect when the next reply arrives', (t) => {
  const form = createForm(group({ name: field('A') }));
  assert.ok(submitWithSnapshot(form).ok);
  form.children.name.set('B');
  placeIssues(form, [{ code: 'stale', path: ['name'] }]);
  assert.deepEqual(form.children.name.issues.get(), []);
  const reads = t.mock.getter(Node.prototype, 'issues');
  placeIssues(form, []);
  assert.equal(reads.mock.callCount(), 0);
});

test('one server error needs only one cleanup in a burst of writes', (t) => {
  const form = createForm(field('A'));
  placeIssues(form, [{ code: 'taken', path: [] }]);
  assert.equal(form.issues.get().length, 1);
  const queued = t.mock.method(Promise, 'resolve');
  for (const name of ['B', 'C', 'A']) {
    form.set(name);
    assert.deepEqual(form.issues.get(), []);
  }
  assert.equal(queued.mock.callCount(), 1);
});

test('even an omitted root can receive a server issue and has no parent to pass it to', () => {
  const form = createForm(group({ item: field('A') }, { hidden: { reads: [], when: () => true } }));
  const issue = { code: 'server', path: ['item'] };
  placeIssues(form, [issue]);
  assert.deepEqual(form.issues.get(), [issue]);
});
