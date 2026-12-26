// The arrays of a form (index.ts tells what each state means): `array`, and the node of an array, which builds its
// items, writes and plans its lists, names an item in a raw value, and rewires the states that follow its items each
// time they change (ADR 0044). Only the spec `array` builds reaches this module, so that a form without an array ships
// none of it.
import { equal } from '@yaltaan/core/equal';
import type { Path } from '@yaltaan/core/path';
import { rewire, type ReadableNode, type SourceNode } from '@yaltaan/core/reactive';

import {
  ABSENT,
  build,
  check,
  checkOptions,
  doubtsOf,
  initialOf,
  isBlank,
  isObject,
  isSpec,
  NONE,
  Node,
  own,
  plan,
  resolve,
  under,
  wire,
  writesOf,
  type Finder,
  type Mode,
  type Reads,
  type Shared,
  type Writes,
} from './node.ts';
import type {
  ArrayOptions,
  ArrayOptionsGiven,
  ArraySpec,
  FieldOptions,
  GroupOptions,
  OutputOf,
  RawOf,
  Spec,
  Staying,
} from './types.ts';

const MAX_LENGTH = 1000;
// V8 hashes a longer string by its length alone: keys are compared on this many code units, as @yaltaan/rules does.
const KEY_LENGTH = 16_000;

// A key as two keys are compared, by SameValueZero on their first `KEY_LENGTH` code units.
const bounded = (key: unknown): unknown => (typeof key === 'string' ? key.slice(0, KEY_LENGTH) : key);

const sameKey = (a: unknown, b: unknown): boolean => new Set([bounded(a)]).has(bounded(b));

// The index of each key in a raw value of an array as a schema or a rule read it, as `named` builds it: made by the
// first `named` that needs it, so that loading the module runs nothing.
let indexes: WeakMap<object, Map<unknown, number>> | undefined;

/**
 * An array of items, each built from `element`: its raw value is the list of theirs. Each item holds a key for as long
 * as it lives, its business key at `identity` or one the form gives it, so that its states and its issues follow it
 * when it moves; `initial` items are read and checked when a form is built. With a `disabled` or a `hidden` condition,
 * or options of a wider type, its read value may be `undefined` in its group's.
 * @pure
 * @sharing structural
 * @complexity O(r) (r = rules of the options)
 * @throws TypeError when `element` is not a spec, or an option is not of its kind: `schema` a Standard Schema,
 *   `disabled`, `hidden` and `readonly` conditions, `validate` a function, `rules` rules, `initial` an array,
 *   `identity` a path, `maxLength` a whole number from 0; when given `optional`
 * @since 0.3
 * @experimental
 * @example array(group({ sku: field(''), qty: field(1) }), { identity: ['sku'], initial: [{ sku: 'A', qty: 2 }] })
 */
export function array<const E extends Spec, Disabled, Hidden, Output = OutputOf<E>[]>(
  element: E,
  options: ArrayOptionsGiven<RawOf<NoInfer<E>>, Output, Disabled, Hidden>,
): ArraySpec<E, NoInfer<Output> | (unknown extends Disabled & Hidden ? never : undefined)>;
export function array<const E extends Spec, Output = OutputOf<E>[]>(
  element: E,
  options?: ArrayOptions<RawOf<NoInfer<E>>, Output> & Staying,
): ArraySpec<E, NoInfer<Output>>;
export function array<const E extends Spec, Output = OutputOf<E>[]>(
  element: E,
  options?: ArrayOptions<RawOf<NoInfer<E>>, Output>,
): ArraySpec<E, NoInfer<Output> | undefined>;
export function array<const E extends Spec, Output = OutputOf<E>[]>(
  element: E,
  options: ArrayOptions<RawOf<NoInfer<E>>, Output> = {},
): ArraySpec<E, NoInfer<Output>> {
  check(isSpec(element), 'element is a spec of field, group or array');
  checkOptions(options, 'array');
  const { initial, identity, maxLength } = options as { readonly [K in keyof ArrayOptions<unknown>]?: unknown };
  check(initial === undefined || Array.isArray(initial), 'initial is a list of items');
  check(identity === undefined || Array.isArray(identity), 'identity is a path');
  check(maxLength === undefined || (Number.isInteger(maxLength) && (maxLength as number) >= 0), 'maxLength is whole');
  return { kind: 'array', element, options, type: List } as ArraySpec<E, NoInfer<Output>>;
}

// Whether a node of `spec`, or one below it, may be left out of the submission by an option of its own.
const loose = (spec: Spec, shared: Shared): boolean =>
  !!(spec.options.disabled || spec.options.hidden || (spec.options as GroupOptions<unknown>).optional) ||
  (spec.kind === 'group'
    ? Object.values(spec.children).some((child) => loose(child, shared))
    : spec.kind === 'array' && List.loose(spec as ArrayInternal, shared));

// The key at `identity` in an item's raw value, from its segment `at` on, through own properties.
function keyAt(value: unknown, identity: Path, at = 0): unknown {
  for (; at < identity.length; at++) {
    value = own(value, identity[at] as PropertyKey);
  }
  return value;
}

// The key an item holds now, read through its groups down to the node at `identity`: a write in a batch then composes
// no raw value of a group anew, which would tell its listeners of a change that a later write of the batch undoes.
function keyOf(item: Node, identity: Path): unknown {
  let at = 0;
  for (let child; at < identity.length && (child = item.children?.[identity[at] as string]) instanceof Node; at++) {
    item = child;
  }
  return keyAt(item.raw.get(), identity, at);
}

// What an array spec holds beside what its type shows.
export interface ArrayInternal extends ArraySpec {
  readonly type: typeof List;
}

// An array node, and all that only arrays do, reached only through the spec `array` builds.
export class List extends Node {
  declare readonly items: SourceNode<readonly Node[]>;

  // Whether an item of `spec`, or a node below it, may be left out of the submission by an option of its own: read once
  // for a form, whatever the number of its arrays that `spec` describes.
  static loose(spec: ArrayInternal, shared: Shared): boolean {
    const known = (shared.loose ??= new Map());
    if (!known.has(spec)) {
      known.set(spec, loose(spec.element, shared));
    }
    return known.get(spec)!;
  }

  override get dirty(): ReadableNode<boolean> {
    return (this.late.dirty ??= this.graph.derived(
      [this.start, this.raw, this.off],
      (initial, raw, off) => !off && !same(this.spec, initial, raw),
    ));
  }

  // Builds its items from `value`, a list as the form holds it, and its raw value.
  fill(value: unknown[]): void {
    const { graph, rows } = this.shared;
    const items = value.map((inner) => item(this, inner));
    this.late.first = items;
    const list = graph.source<readonly Node[]>(items);
    Object.assign(this, {
      items: list,
      start: graph.source(value),
      raw: graph.derived([list, ...items.map((inner) => inner.raw)], (named, ...values) => {
        rows.set(values, named);
        return values;
      }),
    });
  }

  // What it submits: what its items submit, those left out dropped, each named in `rows`; `ABSENT` when it is left out.
  ship(): void {
    this.sent = this.graph.derived(
      [this.off, this.items, ...this.items.get().map((inner) => inner.sent)],
      (off, items, ...values) => (off ? ABSENT : listed(this, items as readonly Node[], values)),
    );
  }

  // What a rule reads of every item submitted, a list, its items named in `rows`: one node for each `reads`, rewired by
  // `relist`.
  view(reads: Reads): ReadableNode<unknown> {
    const views = (this.late.views ??= new Map());
    let made = views.get(reads);
    if (!made) {
      let make: (values: unknown[]) => unknown;
      const node = this.graph.derived(NONE, (...values) => make(values));
      const refresh = (): void => {
        const deps: ReadableNode<unknown>[] = [];
        const items = this.items.get();
        const parts = items.map((item) => resolve(item, reads, deps));
        make = (values) =>
          listed(
            this,
            items,
            parts.map((part) => part(values)),
          );
        rewire(node, deps);
      };
      views.set(reads, (made = [node, refresh]));
      refresh();
    }
    return made[0];
  }

  insert(index: number, raw?: unknown): Node {
    const items = this.items!.get();
    const { element, options } = this.spec as ArraySpec;
    checkIndex(index, items.length);
    if (items.length >= (options.maxLength ?? MAX_LENGTH)) {
      throw new RangeError('an array holds no more items than its maxLength');
    }
    const writes = writesOf(this.shared);
    const value = raw === undefined ? initialOf(element, writes) : plan(element, undefined, raw, 'set', writes);
    const { identity } = options;
    if (identity) {
      const key = keyAt(value, identity);
      check(
        !isBlank(key) && !items.some((item) => sameKey(keyOf(item, identity), key)),
        "an item's key is blank or taken",
      );
    }
    return this.graph.batch(() => {
      const node = item(this, value);
      wire(node, this.shared);
      relist(this, items.toSpliced(index, 0, node));
      return node;
    });
  }

  remove(node: Node): boolean {
    const items = this.items!.get();
    const index = items.indexOf(node);
    if (index >= 0) {
      this.graph.batch(() => relist(this, items.toSpliced(index, 1)));
    }
    return index >= 0;
  }

  move(node: Node, index: number): boolean {
    const items = this.items!.get();
    checkIndex(index, items.length - 1);
    const from = items.indexOf(node);
    if (from >= 0 && from !== index) {
      this.graph.batch(() => relist(this, items.toSpliced(from, 1).toSpliced(index, 0, node)));
    }
    return from >= 0;
  }

  // Writes what `plan` noted for this array, in the batch of the caller: its items, kept or built, and its initial
  // list on a reset.
  commit(entries: readonly (Node | { readonly value: unknown })[], values: unknown[], how: Mode): void {
    const items = entries.map((entry) => {
      if (entry instanceof Node) {
        return entry;
      }
      const built = item(this, entry.value);
      wire(built, this.shared);
      return built;
    });
    const current = this.items.get();
    if (items.length !== current.length || items.some((node, index) => node !== current[index])) {
      relist(this, items);
    }
    if (how !== 'set') {
      this.late.first = items;
      this.start.set(values);
    }
  }

  // The item `segment` names in `value`, a raw value of this array, and its raw value there: by its index, or by its
  // `{ key }`, the key that value holds at `identity`, or the key the form gave the item, which a rule never sees. A
  // rule gives both, and its index is right in the value it read, `by` it; in another one, where the item there has
  // this key, or where the key is none the form knows, without `identity`. A value that is no list the form composed
  // names none.
  named(segment: unknown, value: unknown, by?: Finder): [Node, unknown] | undefined {
    const items = (isObject(value) && this.shared.rows.get(value)) || NONE;
    const { identity } = (this.spec as ArraySpec).options;
    const { index: given, key } = (isObject(segment) ? segment : { index: segment }) as {
      index?: unknown;
      key?: unknown;
    };
    let index = typeof given === 'number' ? given : -1;
    if (
      isObject(segment) &&
      items.length &&
      (identity
        ? !items[index] || !(by || sameKey(keyAt((value as unknown[])[index], identity), key))
        : index < 0 && by !== 'rule')
    ) {
      // The index of each key in this value, its first item holding it, built once: an answer may name every item.
      let keys = (indexes ??= new WeakMap()).get(value as object);
      if (!keys) {
        indexes.set(value as object, (keys = new Map()));
        // From the last, so that the first one stays.
        for (let at = items.length; at--;) {
          keys.set(bounded(identity ? keyAt((value as unknown[])[at], identity) : items[at]!.key), at);
        }
      }
      index = keys.get(bounded(key)) ?? -1;
    }
    const found = items[index];
    return found && [found, (value as unknown[])[index]];
  }

  // The array part of `plan`.
  static plan(
    spec: ArraySpec<Spec, unknown>,
    node: List | undefined,
    raw: unknown,
    mode: Mode,
    writes: Writes,
  ): unknown {
    const restore = mode === 'restore';
    const { element, options } = spec;
    const { identity, maxLength = MAX_LENGTH } = options;
    if (restore) {
      const values = node!.late.first!.map((item) => plan(element, item, undefined, mode, writes));
      writes.arrays.push([node!, [...node!.late.first!], values, mode]);
      return values;
    }
    check(Array.isArray(raw), 'an array is set to an array');
    const { length } = raw;
    if (length > maxLength) {
      throw new RangeError('an array holds no more items than its maxLength');
    }
    if ((writes.left -= length) < 0) {
      throw new RangeError("a write reads no more items than its form's maxItems");
    }
    const current = node?.items!.get() ?? NONE;
    const kept = new Map(identity ? current.map((item) => [bounded(keyOf(item, identity)), item]) : NONE);
    const seen = new Set<unknown>();
    const values: unknown[] = [];
    const items = Array.from({ length }, (_, index) => {
      const value = own(raw, index);
      let found = current[index];
      if (identity) {
        const key = bounded(keyAt(value, identity));
        check(!isBlank(key) && !seen.has(key), "an item's key is blank or taken");
        seen.add(key);
        found = kept.get(key);
      }
      values.push(plan(element, found, value, mode, writes));
      return found ?? { value: values[index] };
    });
    if (node) {
      writes.arrays.push([node, items, values, mode]);
    }
    return values;
  }
}

// `values`, what `items` submit or what a rule reads of them, as a list: those left out dropped, each named by its item
// in `rows`.
function listed(array: Node, items: readonly Node[], values: readonly unknown[]): unknown[] {
  const list: unknown[] = [];
  const named: Node[] = [];
  values.forEach((value, index) => {
    if (value !== ABSENT) {
      list.push(value);
      named.push(items[index]!);
    }
  });
  array.shared.rows.set(list, named);
  return list;
}

// Whether two raw values of `spec`, as the form holds them, are the same by the comparisons of its fields.
function same(spec: Spec, initial: unknown, raw: unknown): boolean {
  if (spec.kind === 'field') {
    return ((spec.options as FieldOptions<unknown>).equals ?? equal)(initial, raw);
  }
  if (spec.kind === 'group') {
    return Object.keys(spec.children).every((key) => same(spec.children[key]!, own(initial, key), own(raw, key)));
  }
  const [a, b] = [initial as unknown[], raw as unknown[]];
  return a.length === b.length && a.every((item, index) => same(spec.element, item, b[index]));
}

function checkIndex(index: number, last: number): void {
  if (!Number.isInteger(index) || index < 0 || index > last) {
    throw new RangeError(`an index is a whole number from 0 to ${last}`);
  }
}

// An item of `array` built from `value`, a raw value as the form holds it, with the next key of the form.
function item(array: Node, value: unknown): Node {
  const key = array.shared.keys++;
  return build((array.spec as ArraySpec).element, [...array.path, { key }], array, array.shared, value, key);
}

// Aborts the runs in flight of the validators at or below `node`.
function stopAll(node: Node): void {
  node.stop?.();
  under(node).forEach(stopAll);
}

// Gives an array its items, and rewires to them the states that follow them, in the batch of the caller; the validators
// of an item that leaves are aborted and stay idle until it comes back, by `reset()`, when they may ask again.
function relist(array: Node, items: readonly Node[]): void {
  const { answer } = array;
  const before = array.items!.get();
  array.items!.set(items);
  rewire(array.raw, [array.items!, ...items.map((item) => item.raw)]);
  rewire(
    array.touched,
    items.map((item) => item.touched),
  );
  if (array.sent !== array.raw) {
    rewire(array.sent, [array.off, array.items!, ...items.map((item) => item.sent)]);
  }
  rewire(array.below, [...(answer ? [answer] : []), ...items.map((item) => item.below)]);
  if (array.late.all) {
    rewire(array.late.all, [array.issues, ...items.map((item) => item.all)]);
  }
  if (!array.own) {
    rewire(array.output, [array.gone, ...items.map((item) => item.output)]);
  }
  if (array.doubt) {
    rewire(array.doubt, doubtsOf(array));
  }
  array.late.views?.forEach(([, refresh]) => refresh());
  for (const item of before) {
    item.late.out = true;
  }
  for (const item of items) {
    item.late.out = false;
    if (item.late.life?.get() === null) {
      item.late.life.set({});
    }
  }
  for (const item of before) {
    if (item.late.out && item.late.life) {
      item.late.life.set(null);
      stopAll(item);
    }
  }
}
