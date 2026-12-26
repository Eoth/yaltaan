import type { Issue } from '@yaltaan/core/issue';
import type { Path } from '@yaltaan/core/path';
import type { Rule } from '@yaltaan/rules';
import type { StandardSchema } from '@yaltaan/schema';
import {
  array,
  createForm,
  field,
  group,
  placeIssues,
  submitWithSnapshot,
  type ArrayNode,
  type Form,
  type FormNode,
  type Spec,
} from '@yaltaan/form';
import { names, onRecord, record, type Prepared, type Scales, type SizedWork, type WorkAt } from '../scale.ts';

const fields = (count: number): Record<string, Spec> => record<Spec>(count, field(0));
const list = (count: number) => array(field(''), { initial: names(count), maxLength: 10_000 });
const listOf = (count: number) => createForm(list(count));

/** What a schema answers of any value. */
const accepted: StandardSchema = {
  '~standard': { version: 1, vendor: 'bench', validate: (value) => ({ value }) },
};

/** `spec` below `depth` groups, each with a schema, which every node below follows, and the first with a validator. */
function checked(depth: number, spec: Spec): Spec {
  let inner = spec;
  for (let level = depth; level > 0; level -= 1) {
    const validate = level === 1 ? { validate: () => [] } : {};
    inner = group({ x: inner }, { schema: accepted, ...validate });
  }
  return inner;
}

/** A form whose only list, of `initial` items, is below `depth` groups that check their values; and this list. */
function sunk<E extends Spec>(depth: number, element: E, initial: readonly unknown[] = []) {
  const spec = array(element, { initial: initial as never[], maxLength: 10_000 });
  let node = createForm(checked(depth, spec)) as unknown as { readonly children: { readonly x: typeof node } };
  for (let level = 0; level < depth; level += 1) {
    node = node.children.x;
  }
  return node as unknown as ArrayNode<E>;
}

/** The insertion of an item at the head of a list, removed before the next one. */
function inserted<E extends Spec>(form: ArrayNode<E>, raw?: unknown): Prepared {
  let added: ReturnType<typeof form.insert> | undefined;
  return { before: () => added && form.remove(added), call: () => (added = form.insert(0, raw as never)) };
}

/** A condition that reads the node `other` of the root, and always holds. */
const shown = { hidden: { reads: [['other']], when: () => false } } as const;

/**
 * A list whose items are fields that read `other`, below `depth` groups that check their values, beside
 * `other`.
 */
function reading(other: Spec, initial: readonly string[] = [], depth = 0): ArrayNode<Spec> {
  const items = array(field('', shown), { initial, maxLength: 10_000 });
  const form = createForm(group({ other, items: checked(depth, items) }));
  let node = form.children.items as unknown as { readonly children: { readonly x: typeof node } };
  for (let level = 0; level < depth; level += 1) {
    node = node.children.x;
  }
  return node as unknown as ArrayNode<Spec>;
}

type Write = (form: ArrayNode<Spec>, raw: readonly unknown[]) => void;

/** What a list builds from `values`, set to `others` before the next time. */
const built = (write: Write, list: unknown, values: readonly unknown[], others: readonly unknown[] = []): Prepared => {
  const form = list as ArrayNode<Spec>;
  return { before: () => form.set(others as never), call: () => write(form, values) };
};

/** `items` items, a field of each read by each of `rules` rules, set in one order and in the other. */
function reversed(write: Write, items: number, rules: number): Prepared {
  const rows = names(items).map((x) => ({ x }));
  return built(write, createForm(crossed(items, rules, { identity: ['x'] })), rows.toReversed(), rows);
}

/** Each level is a schema that every node follows: few of them show. */
const deeper = (at: WorkAt): SizedWork => ({ from: 32, at });

/** What `set` and `reset` cost. */
function writes(name: 'set' | 'reset', write: Write): Scales['works'] {
  const rows = (from: number, count: number) =>
    names(from + count)
      .slice(from)
      .map((id) => ({ id }));
  return {
    [`FormNode.${name}: n of O(n + r + b × d + b × r)`]: (n) => {
      const [form, values] = [listOf(n) as unknown as ArrayNode<Spec>, [names(n), names(n).reverse()]];
      let turn = 0;
      return () => write(form, values[(turn += 1) % 2]!);
    },
    [`FormNode.${name}: b of O(n + r + b × d + b × r)`]: (b) => built(write, listOf(0), names(b)),
    [`FormNode.${name}: b of O(n + r + b × d + b × r): a chain`]: (b) => {
      const { spec, value } = chain(b);
      return built(write, createForm(array(spec)), [value]);
    },
    [`FormNode.${name}: d of O(n + r + b × d + b × r)`]: deeper((d) => built(write, sunk(d, group(fields(8))), [{}])),
    [`FormNode.${name}: r of O(n + r + b × d + b × r)`]: (r) => built(write, reading(group(fields(r))), names(8)),
    [`FormNode.${name}: r of O(n + r + b × d + b × r): a chain`]: (r) => built(write, reading(chain(r).spec), names(8)),
    [`FormNode.${name}: n, r of O(n + r + b × d + b × r)`]: (size) =>
      built(write, reading(group(fields(size)), names(size)), names(size + 1), names(size)),
    [`FormNode.${name}: r, d of O(n + r + b × d + b × r)`]: deeper((size) =>
      built(write, reading(group(fields(size)), [], size), names(8)),
    ),
    // As many new items as old ones, each looked for by its key.
    [`FormNode.${name}: n, b of O(n + r + b × d + b × r)`]: (size) => {
      const form = createForm(array(group({ id: field('') }), { identity: ['id'], maxLength: 10_000 }));
      return built(write, form, rows(0, size), rows(size, size));
    },
    // The same items in another order: none is built, and each rule reads them again.
    [`FormNode.${name}: r of O(n + r + b × d + b × r): the items reversed`]: (r) => reversed(write, 8, r),
    [`FormNode.${name}: n, r of O(n + r + b × d + b × r): the items reversed`]: (size) => reversed(write, size, 8),
    [`FormNode.${name}: n, d of O(n + r + b × d + b × r)`]: deeper((size) => {
      const form = sunk(size, field(''), names(size));
      return built(write, form, names(size + 1), names(size));
    }),
  };
}

/** Lists of one item, one in the other, and the path of the last one. */
function lists(depth: number): { readonly spec: Spec; readonly path: Path } {
  let spec: Spec = field('');
  let initial: unknown = '';
  for (let level = 0; level < depth; level += 1) {
    initial = [initial];
    spec = array(spec, { initial: initial as never[] });
  }
  return { spec, path: Array.from({ length: depth }, () => 0) };
}

/**
 * Lists of one item, `depth` of them one in the other among 100 whatever the depth, and in the last 100 fields that
 * each read the one beside them.
 */
function across(depth: number): Spec {
  const reads = [[...names(depth).flatMap(() => ['x', { key: undefined }]), 'flag']];
  const readers = names(100).map((name) => [name, field('', { hidden: { reads, when: () => false } })]);
  const others = names(100 - depth).map((name) => [`${name}Empty`, array(field(''))]);
  let spec: Spec = group({ flag: field(''), ...Object.fromEntries([...readers, ...others]) });
  let value: unknown = Object.fromEntries(others.map(([name]) => [name, []]));
  for (let level = 0; level < depth; level += 1) {
    spec = group({ x: array(spec, { initial: [value as never] }) });
    value = { x: [value] };
  }
  return spec;
}

/** `count` nodes, each in the one before, the last one a field; and a value for them. */
function chain(count: number): { readonly spec: Spec; readonly value: unknown } {
  let [spec, value]: [Spec, unknown] = [field(0), 1];
  for (let node = 1; node < count; node += 1) {
    [spec, value] = [group({ x: spec }), { x: value }];
  }
  return { spec, value };
}

/** Fields that call a validator, each an item of a list. */
const validated = (count: number) =>
  array(field('', { validate: () => [] }), { initial: names(count), maxLength: 10_000 });

const last = field('', { validate: () => [] });

/** The move of the first item of a list to its end. */
function moved(list: unknown, count: number): Prepared {
  const form = list as ArrayNode<Spec>;
  let first = form.items.get()[0]!;
  return { before: () => (first = form.items.get()[0]!), call: () => form.move(first, count - 1) };
}

/** `rules` rules that each read the node at `path` in every item of a list. */
const readers = (rules: number, path: Path) =>
  names(rules).map((): Rule => ({ reads: [[0, ...path]], targets: [], check: () => [] }));

/**
 * The removal of the first item of a list of `count` groups, each holding `last`, which `rules` read, put back at its
 * end before the next one.
 */
function removed(children: Record<string, Spec>, count: number, raw: unknown = {}, rules: Rule[] = []): Prepared {
  const initial = names(count).map(() => raw) as never[];
  const form = createForm(array(group(children), { initial, maxLength: 10_000, rules }));
  let first = form.items.get()[0]!;
  const before = (): void => {
    form.insert(form.items.get().length);
    first = form.items.get()[0]!;
  };
  return { before, call: () => form.remove(first) };
}

const issueAt = (path: Path): Issue => ({ code: 'server.refused', path });

/** Options that hold `count` rules, each accepting every value. */
const ruled = (count: number) => ({
  rules: names(count).map((): Rule => ({ reads: [[]], targets: [], check: () => [] })),
});

/** A list of `items`, each of whose `rules` reads a field of every item. */
function crossed(items: number, rules: number, options: { readonly identity?: Path } = {}): Spec {
  const initial = names(items).map((x) => ({ x }));
  return array(group({ x: field('') }), {
    initial,
    maxLength: 10_000,
    rules: readers(rules, ['x']),
    ...options,
  });
}

/** A list of eight items, each `count` nodes one in the other, and a rule that reads the last node of each. */
function deep(count: number): Spec {
  const { spec, value } = chain(count + 1);
  const rules = readers(1, names(count).fill('x'));
  return array(spec, { initial: names(8).map(() => value) as never[], rules });
}

/**
 * `children` and 100 fields, `depth` groups deep, among 100 groups whatever the depth: those that check nothing are
 * empty, below the last that does.
 */
function among(depth: number, children: Record<string, Spec> = {}): Spec {
  const others = Object.fromEntries(names(100 - depth).map((name) => [`${name}Empty`, group({})]));
  return checked(depth, group({ ...fields(100), ...others, ...children }));
}

/** `call` on a list of `items`, `depth` groups deep, whose items each hold an issue of a server. */
function answered(items: number, depth: number, call: (form: FormNode<unknown, unknown>) => void): Prepared {
  let spec: Spec = list(items);
  for (let level = 0; level < depth; level += 1) {
    spec = group({ x: spec });
  }
  const form = createForm(spec);
  const above = Array.from({ length: depth }, () => 'x');
  const issues = names(items).map((_, index) => issueAt([...above, index]));
  return { before: () => placeIssues(form, issues), call: () => call(form as FormNode<unknown, unknown>) };
}

/** Eight issues at a path of `length` segments that goes down lists `depth` deep, in a form of `items` other nodes. */
function besideItems(items: number, depth: number, length: number) {
  const { spec, path } = lists(depth);
  const form = createForm(group({ deep: spec, more: list(items) }));
  const issue = issueAt(['deep', ...path, ...names(length - depth)]);
  return { form, issues: names(8).map(() => issue) };
}

/** Eight issues, each on a field that reads `other`, `depth` lists deep, at a path of `length` segments more. */
function placed(other: Spec, items = 8, depth = 1, length = 0) {
  let [deep, initial]: [Spec, unknown] = [field('', shown), 'a'];
  for (let level = 0; level < depth; level += 1) {
    initial = level === 0 ? names(items) : [initial];
    deep = array(deep, { initial: initial as never[], maxLength: 10_000 });
  }
  const form = createForm(group({ other, deep }));
  const above = Array.from({ length: depth - 1 }, () => 0);
  const issues = names(8).map((_, index) => issueAt(['deep', ...above, index, ...names(length)]));
  return () => placeIssues(form, issues);
}

const scales: Scales = {
  specifier: '@yaltaan/form',
  works: {
    'ArrayNode.insert: n of O(n × d + m + r)': (n) => inserted(createForm(array(list(n)))),
    'ArrayNode.insert: n of O(n × d + m + r): a chain': (n) => {
      const { spec, value } = chain(n);
      return inserted(createForm(array(spec)), value);
    },
    'ArrayNode.insert: d of O(n × d + m + r)': deeper((d) => inserted(sunk(d, group(fields(8))))),
    'ArrayNode.insert: m of O(n × d + m + r)': (m) => inserted(listOf(m)),
    'ArrayNode.insert: n, m of O(n × d + m + r)': (size) => {
      const initial = names(size).map((): string[] => []);
      return inserted(createForm(array(list(size), { initial, maxLength: 10_000 })));
    },
    'ArrayNode.insert: d, m of O(n × d + m + r)': deeper((size) => inserted(sunk(size, field(''), names(size)))),
    'ArrayNode.insert: r of O(n × d + m + r)': (r) => inserted(reading(group(fields(r)))),
    'ArrayNode.insert: r of O(n × d + m + r): a chain': (r) => inserted(reading(chain(r).spec)),
    'ArrayNode.insert: n, r of O(n × d + m + r)': (size) => {
      const items = array(array(field(''), { initial: names(size), maxLength: 10_000, ...shown }));
      return inserted(createForm(group({ other: group(fields(size)), items })).children.items);
    },
    'ArrayNode.insert: d, r of O(n × d + m + r)': deeper((size) => inserted(reading(group(fields(size)), [], size))),
    'ArrayNode.insert: m, r of O(n × d + m + r)': (size) => inserted(reading(group(fields(size)), names(size))),
    'ArrayNode.move: m of O(m + r)': (m) => moved(createForm(list(m)), m),
    'ArrayNode.move: r of O(m + r)': (r) => moved(createForm(crossed(8, r)), 8),
    'ArrayNode.move: r of O(m + r): a chain': (r) => moved(createForm(deep(r)), 8),
    'ArrayNode.move: m, r of O(m + r)': (size) => moved(createForm(crossed(size, 8)), size),
    'ArrayNode.remove: m of O(m + n + r)': (m) => removed({ last }, m),
    'ArrayNode.remove: n of O(m + n + r)': (n) => removed({ ...fields(n), last }, 1),
    'ArrayNode.remove: n of O(m + n + r): a chain': (n) =>
      removed({ deep: chain(n).spec, last }, 1, { deep: chain(n).value }),
    'ArrayNode.remove: r of O(m + n + r)': (r) => removed({ last }, 8, {}, readers(r, ['last'])),
    'ArrayNode.remove: r of O(m + n + r): a chain': (r) =>
      removed({ last: chain(r).spec }, 8, { last: chain(r).value }, readers(1, ['last', ...names(r - 1).fill('x')])),
    'ArrayNode.remove: m, n of O(m + n + r)': (size) => removed({ ...fields(size), last }, size),
    'ArrayNode.remove: m, r of O(m + n + r)': (size) => removed({ last }, size, {}, readers(8, ['last'])),
    'ArrayNode.remove: n, r of O(m + n + r)': (size) =>
      removed({ ...fields(size), last }, 8, {}, readers(size, ['last'])),
    'submitWithSnapshot: n of O(n)': (n) => {
      const form = listOf(n);
      return () => submitWithSnapshot(form);
    },
    'submitWithSnapshot: n of O(n): a chain': (n) => {
      const form = createForm(chain(n).spec);
      return () => submitWithSnapshot(form);
    },
    'Form.submit: n of O(n)': (n) => {
      const form = listOf(n);
      return () => form.submit();
    },
    'Form.submit: n of O(n): a chain': (n) => {
      const form = createForm(chain(n).spec);
      return () => form.submit();
    },
    'FormNode.touch: n of O(n): a chain': (n) => {
      const form = createForm(chain(n).spec);
      return { before: () => form.reset(), call: () => form.touch() };
    },
    'createForm: n of O(n × d + r): validators': (n) => {
      const spec = validated(n);
      return () => createForm(spec);
    },
    ...writes('reset', (form, raw) => form.reset(raw as never)),
    ...writes('set', (form, raw) => form.set(raw as never)),
    'FormNode.set: c of O(c)': {
      from: 1100,
      at: (c) => {
        const form = createForm(group(fields(c)));
        form.raw.subscribe(() => {});
        const child = form.children['key0'] as FormNode<unknown, unknown>;
        let written = 0;
        return () => child.set((written += 1));
      },
    },
    'FormNode.touch: n of O(n)': (n) => {
      const form = listOf(n);
      return { before: () => form.reset(), call: () => form.touch() };
    },
    'createForm: n of O(n × d + r)': (n) => {
      const spec = list(n);
      return () => createForm(spec);
    },
    'createForm: d of O(n × d + r)': {
      from: 16,
      at: (d) => {
        const spec = among(d);
        return () => createForm(spec);
      },
    },
    'createForm: n of O(n × d + r): rules': (n) => {
      const spec = field('', ruled(n));
      return () => createForm(spec);
    },
    'createForm: r of O(n × d + r)': (r) => {
      const spec = crossed(8, r);
      return () => createForm(spec);
    },
    'createForm: n, r of O(n × d + r)': (size) => {
      const spec = crossed(size, 8);
      return () => createForm(spec);
    },
    'createForm: d, r of O(n × d + r)': {
      from: 16,
      at: (size) => {
        const spec = among(size, { list: crossed(8, size) });
        return () => createForm(spec);
      },
    },
    'createForm: d of O(n × d + r): conditions across lists': {
      from: 16,
      at: (depth) => {
        const spec = across(depth);
        return () => createForm(spec);
      },
    },
    'createForm: n of O(n × d + r): the segments of identity': (n) => {
      let [element, key]: [Spec, unknown] = [field(''), 'a'];
      const identity = names(n);
      for (const name of [...identity].reverse()) {
        element = group({ [name]: element });
        key = { [name]: key };
      }
      const spec = array(element, { identity, initial: [key as never] });
      return () => createForm(spec);
    },
    'array: r of O(r)': (r) => {
      const [element, options] = [field(''), ruled(r)];
      return () => array(element, options);
    },
    'field: r of O(r)': (r) => {
      const options = ruled(r);
      return () => field('', options);
    },
    'group: c of O(c + r)': onRecord((c) => {
      const children = fields(c);
      return () => group(children);
    }),
    'group: r of O(c + r)': (r) => {
      const [children, options] = [fields(1), ruled(r)];
      return () => group(children, options);
    },
    'group: c, r of O(c + r)': onRecord((size) => {
      const [children, options] = [fields(size), ruled(size)];
      return () => group(children, options);
    }),
    'FormNode.reset: i of O(i × d)': (i) => answered(i, 1, (form) => form.reset()),
    'FormNode.reset: d of O(i × d)': deeper((d) => answered(64, d, (form) => form.reset())),
    'placeIssues: n of O(n + i × d × p + i × r)': (n) => {
      const [form, issues] = [listOf(n), [issueAt([0])]];
      return () => placeIssues(form, issues);
    },
    'placeIssues: i of O(n + i × d × p + i × r)': (i) => {
      const form = listOf(8);
      const issues = Array.from({ length: i }, (_, index) => issueAt([index % 8]));
      return () => placeIssues(form, issues);
    },
    'placeIssues: i of O(n + i × d × p + i × r): dropped': (i) =>
      answered(i, 1, (form) => placeIssues(form as unknown as Form<Spec>, [])),
    // One form, 64 lists deep, whatever the size: the issues alone go deeper.
    'placeIssues: d of O(n + i × d × p + i × r)': {
      from: 16,
      at: (d) => {
        const { spec, path } = lists(64);
        const form = createForm(spec);
        const issues = names(8).map(() => issueAt([...path.slice(0, d), ...names(100 - d)]));
        return () => placeIssues(form, issues);
      },
    },
    // V8 copies a path past some thousand segments another way, for each of them twice as much.
    'placeIssues: p of O(n + i × d × p + i × r)': {
      from: 1600,
      at: (p) => {
        const { form, issues } = besideItems(8, 4, p);
        return () => placeIssues(form, issues);
      },
    },
    'placeIssues: r of O(n + i × d × p + i × r)': (r) => placed(group(fields(r))),
    'placeIssues: r of O(n + i × d × p + i × r): a chain': (r) => placed(chain(r).spec),
    'placeIssues: n, r of O(n + i × d × p + i × r)': (size) => placed(group(fields(size)), size),
    'placeIssues: d, r of O(n + i × d × p + i × r)': { from: 16, at: (size) => placed(group(fields(size)), 8, size) },
    'placeIssues: p, r of O(n + i × d × p + i × r)': (size) => placed(group(fields(size)), 8, 1, size),
    'placeIssues: n, i of O(n + i × d × p + i × r)': (size) => {
      const form = listOf(size);
      const issues = Array.from({ length: size }, (_, index) => issueAt([index]));
      return () => placeIssues(form, issues);
    },
    'placeIssues: n, d of O(n + i × d × p + i × r)': {
      from: 8,
      at: (d) => {
        const { form, issues } = besideItems(64 * d, d, 40);
        return () => placeIssues(form, issues);
      },
    },
    'placeIssues: n, p of O(n + i × d × p + i × r)': (size) => {
      const { form, issues } = besideItems(size, 4, size);
      return () => placeIssues(form, issues);
    },
  },
};

export default scales;
