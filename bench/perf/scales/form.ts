import type { Issue } from '@yaltaan/core/issue';
import type { Path } from '@yaltaan/core/path';
import { array, createForm, field, group, placeIssues, type ArrayNode, type FormNode, type Spec } from '@yaltaan/form';
import { names, onRecord, record, type Prepared, type Scales } from '../scale.ts';

const fields = (count: number): Record<string, Spec> => record<Spec>(count, field(0));
const list = (count: number) => array(field(''), { initial: names(count), maxLength: 10_000 });
const listOf = (count: number) => createForm(list(count));

/**
 * 200 groups and 100 fields whatever the depth: a chain of `depth` groups, and in the last one the fields and the other
 * groups, empty.
 */
const deep = (depth: number): Spec => {
  const last = { ...fields(100), ...Object.fromEntries(names(200 - depth).map((name) => [`${name}Empty`, group({})])) };
  return names(depth - 1).reduce((inner: Spec, name) => group({ [name]: inner }), group(last));
};

/** The insertion of an item at the head of a list, removed before the next one. */
function inserted<E extends Spec>(form: ArrayNode<E>): Prepared {
  let added: ReturnType<typeof form.insert> | undefined;
  return { before: () => added && form.remove(added), call: () => (added = form.insert(0)) };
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

const issueAt = (path: Path): Issue => ({ code: 'server.refused', path });

/** Eight issues at a path of `length` segments that goes down lists `depth` deep, in a form of `items` other nodes. */
function besideItems(items: number, depth: number, length: number) {
  const { spec, path } = lists(depth);
  const form = createForm(group({ deep: spec, more: list(items) }));
  const issue = issueAt(['deep', ...path, ...names(length - depth)]);
  return { form, issues: names(8).map(() => issue) };
}

const scales: Scales = {
  specifier: '@yaltaan/form',
  works: {
    'ArrayNode.insert: n of O(n + m)': (n) => inserted(createForm(array(list(n)))),
    'ArrayNode.insert: m of O(n + m)': (m) => inserted(listOf(m)),
    'ArrayNode.insert: n, m of O(n + m)': (size) => {
      const initial = names(size).map((): string[] => []);
      return inserted(createForm(array(list(size), { initial, maxLength: 10_000 })));
    },
    'ArrayNode.move: m of O(m)': (m) => {
      const form = listOf(m);
      let first = form.items.get()[0]!;
      return { before: () => (first = form.items.get()[0]!), call: () => form.move(first, m - 1) };
    },
    'ArrayNode.remove: m of O(m)': (m) => {
      const form = listOf(m);
      let first = form.items.get()[0]!;
      const before = (): void => {
        form.insert(m, 'added');
        first = form.items.get()[0]!;
      };
      return { before, call: () => form.remove(first) };
    },
    'Form.submit: n of O(n)': (n) => {
      const form = listOf(n);
      return () => form.submit();
    },
    'FormNode.reset: n of O(n)': (n) => {
      const [form, values] = [listOf(n), [names(n), names(n).reverse()]];
      let turn = 0;
      return () => form.reset(values[(turn += 1) % 2]!);
    },
    'FormNode.set: n of O(n)': (n) => {
      const [form, values] = [listOf(n), [names(n), names(n).reverse()]];
      let turn = 0;
      return () => form.set(values[(turn += 1) % 2]!);
    },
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
    'createForm: n of O(n × d)': (n) => {
      const spec = list(n);
      return () => createForm(spec);
    },
    'createForm: d of O(n × d)': {
      from: 8,
      at: (d) => {
        const spec = deep(d);
        return () => createForm(spec);
      },
    },
    'group: c of O(c)': onRecord((c) => {
      const children = fields(c);
      return () => group(children);
    }),
    'placeIssues: n of O(n + i × d × p)': (n) => {
      const [form, issues] = [listOf(n), [issueAt([0])]];
      return () => placeIssues(form, issues);
    },
    'placeIssues: i of O(n + i × d × p)': (i) => {
      const form = listOf(8);
      const issues = Array.from({ length: i }, (_, index) => issueAt([index % 8]));
      return () => placeIssues(form, issues);
    },
    // One form, 64 lists deep, whatever the size: the issues alone go deeper.
    'placeIssues: d of O(n + i × d × p)': {
      from: 16,
      at: (d) => {
        const { spec, path } = lists(64);
        const form = createForm(spec);
        const issues = names(8).map(() => issueAt([...path.slice(0, d), ...names(100 - d)]));
        return () => placeIssues(form, issues);
      },
    },
    // V8 copies a path past some thousand segments another way, for each of them twice as much.
    'placeIssues: p of O(n + i × d × p)': {
      from: 1600,
      at: (p) => {
        const { form, issues } = besideItems(8, 4, p);
        return () => placeIssues(form, issues);
      },
    },
    'placeIssues: n, i of O(n + i × d × p)': (size) => {
      const form = listOf(size);
      const issues = Array.from({ length: size }, (_, index) => issueAt([index]));
      return () => placeIssues(form, issues);
    },
    'placeIssues: n, d of O(n + i × d × p)': {
      from: 8,
      at: (d) => {
        const { form, issues } = besideItems(64 * d, d, 40);
        return () => placeIssues(form, issues);
      },
    },
    'placeIssues: n, p of O(n + i × d × p)': (size) => {
      const { form, issues } = besideItems(size, 4, size);
      return () => placeIssues(form, issues);
    },
  },
};

export default scales;
