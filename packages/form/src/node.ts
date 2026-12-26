// The nodes of a form (index.ts tells what each state means, types.ts what each holds): the specs of fields and groups,
// how a node is built and wired on the graph, how a write is planned and made. What only arrays do is in array.ts,
// reached through the spec `array` builds, so that a form without an array ships none of it.
import { equal } from '@yaltaan/core/equal';
import { fromStandardIssue, type Issue } from '@yaltaan/core/issue';
import type { Path } from '@yaltaan/core/path';
import { createGraph, type Graph, type ReadableNode, type SourceNode } from '@yaltaan/core/reactive';
import { err, ok, type Result } from '@yaltaan/core/result';
import type { Condition, Rule } from '@yaltaan/rules';
import { parse, type Schema, type StandardResult, type StandardSchema } from '@yaltaan/schema';

import type { ArrayInternal, List } from './array.ts';
import type {
  Children,
  FieldOptions,
  FieldOptionsGiven,
  FieldSpec,
  Form,
  FormIssue,
  FormOptions,
  GroupOptions,
  GroupOptionsGiven,
  GroupSpec,
  NodeSpecOptions,
  Staying,
  OutputOf,
  RawOf,
  Spec,
} from './types.ts';
// What a schema or a validator answered: its value, or its issues, their paths from the root of the form, and the raw
// value it read, through which an index names an item.
/** Who finds an issue: a rule, or a schema or a validator. */
export type Finder = 'rule' | 'schema';

interface Answer {
  readonly value?: unknown;
  readonly issues: readonly Issue[];
  readonly read?: unknown;
}

// What a promise of a schema or a validator settled to, by promise.
type Settled = WeakMap<object, Answer>;

export const NONE: readonly never[] = [];
const PENDING: Answer = { issues: NONE };
// What a validator that found nothing, or was not asked, answers.
const CLEAR: Answer = { issues: NONE };
// What a node left out of the submission holds instead of a value: its group holds `undefined`, its array drops it.
export const ABSENT = {};
// What the schema of a node left out answers: nothing, since it is not asked.
const GONE: Answer = { value: ABSENT, issues: NONE };
const CONDITIONS = ['disabled', 'hidden', 'readonly'] as const;
const DANGEROUS = ['__proto__', 'constructor', 'prototype'];
const KINDS = ['field', 'group', 'array'];
const MAX_ITEMS = 10_000;

export function check(holds: unknown, message: string): asserts holds {
  if (!holds) {
    throw new TypeError(message);
  }
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return isObject(value) && typeof value['then'] === 'function';
}

// An array's spec carries the class of its node, so that a form without an array ships no code of arrays.
export const isSpec = (spec: unknown): spec is Spec => {
  const kind = (spec as Partial<Spec> | null)?.kind;
  return KINDS.includes(kind!) && (kind !== 'array' || (spec as ArrayInternal).type?.prototype instanceof Node);
};

// The own property `key` of `value`, `undefined` when it has none.
export const own = (value: unknown, key: PropertyKey): unknown =>
  isObject(value) && Object.hasOwn(value, key) ? value[key as string] : undefined;

// A blank, as @yaltaan/rules reads one: `undefined`, `null`, an empty string or an empty list.
export const isBlank = (value: unknown): boolean =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

// Whether `value`, what a node of `spec` submits, holds nothing: a blank, or a group whose children all hold nothing.
const empty = (spec: Spec, value: unknown): boolean =>
  isBlank(value) ||
  (spec.kind === 'group' && Object.keys(spec.children).every((key) => empty(spec.children[key]!, own(value, key))));

export function checkOptions(options: unknown, kind?: Spec['kind']): void {
  check(isObject(options), 'options are an object');
  const { schema, equals, validate, rules, optional } = options as {
    readonly schema?: Partial<StandardSchema> | null;
    readonly equals?: unknown;
    readonly validate?: unknown;
    readonly rules?: readonly Partial<Rule>[];
    readonly optional?: unknown;
  };
  check(schema === undefined || typeof schema?.['~standard']?.validate === 'function', 'schema is a Standard Schema');
  for (const name of CONDITIONS) {
    const condition = options[name] as Partial<Condition> | null | undefined;
    check(
      condition === undefined || (Array.isArray(condition?.reads) && typeof condition.when === 'function'),
      `${name} is a condition: reads and when`,
    );
  }
  check(
    optional === undefined || (kind === 'group' && typeof optional === 'boolean'),
    'optional is a boolean of a group',
  );
  check(equals === undefined || typeof equals === 'function', 'equals is a function');
  check(validate === undefined || typeof validate === 'function', 'validate is a function');
  check(
    rules === undefined ||
      (Array.isArray(rules) &&
        rules.every(
          (rule) =>
            Array.isArray(rule?.reads) &&
            typeof rule.check === 'function' &&
            (rule.required === undefined || typeof rule.required === 'function'),
        )),
    'rules are rules: reads, check and required',
  );
}

/**
 * A field holding `initial` until it is set; with a `disabled` or a `hidden` condition, or options of a wider type,
 * its read value may be `undefined` in its group's.
 * @pure
 * @sharing structural
 * @complexity O(r) (r = rules of the options)
 * @throws TypeError when an option is not of its kind: `schema` a Standard Schema, `disabled`, `hidden` and
 *   `readonly` conditions, `equals` and `validate` functions, `rules` rules; when given `optional`
 * @since 0.3
 * @experimental
 * @example field('', { schema: string({ minLength: 1 }) })
 */
export function field<Raw, Disabled, Hidden, Output = Raw>(
  initial: Raw,
  options: FieldOptionsGiven<NoInfer<Raw>, Output, Disabled, Hidden>,
): FieldSpec<Raw, NoInfer<Output> | (unknown extends Disabled & Hidden ? never : undefined)>;
export function field<Raw, Output = Raw>(
  initial: Raw,
  options?: FieldOptions<NoInfer<Raw>, Output> & Staying,
): FieldSpec<Raw, NoInfer<Output>>;
export function field<Raw, Output = Raw>(
  initial: Raw,
  options?: FieldOptions<NoInfer<Raw>, Output>,
): FieldSpec<Raw, NoInfer<Output> | undefined>;
export function field<Raw, Output = Raw>(
  initial: Raw,
  options: FieldOptions<NoInfer<Raw>, Output> = {},
): FieldSpec<Raw, NoInfer<Output>> {
  checkOptions(options);
  return { kind: 'field', initial, options };
}

/**
 * A group of `children`, by key: its raw value is the object of theirs; with a `disabled` or a `hidden` condition, or
 * `optional`, or options of a wider type, its read value may be `undefined` in its parent's.
 * @pure
 * @sharing structural
 * @complexity O(c + r) (c = number of children, r = rules of the options)
 * @throws TypeError when `children` is not an object of specs, a key is `__proto__`, `constructor` or `prototype`, or
 *   an option is not of its kind
 * @since 0.3
 * @experimental
 * @example group({ email: field(''), password: field('') })
 */
export function group<const C extends Children, Disabled, Hidden, Optional, Output = OutputOf<C>>(
  children: C,
  options: GroupOptionsGiven<Output, RawOf<C>, Disabled, Hidden, Optional>,
): GroupSpec<
  C,
  | NoInfer<Output>
  | (unknown extends Disabled & Hidden
      ? unknown extends Optional
        ? never
        : true extends Optional
          ? undefined
          : never
      : undefined)
>;
export function group<const C extends Children, Output = OutputOf<C>>(
  children: C,
  options?: GroupOptions<Output, RawOf<C>> & Staying & { readonly optional?: false },
): GroupSpec<C, NoInfer<Output>>;
export function group<const C extends Children, Output = OutputOf<C>>(
  children: C,
  options?: GroupOptions<Output, RawOf<C>>,
): GroupSpec<C, NoInfer<Output> | undefined>;
export function group<const C extends Children, Output = OutputOf<C>>(
  children: C,
  options: GroupOptions<Output, RawOf<C>> = {},
): GroupSpec<C, NoInfer<Output>> {
  check(isObject(children), 'children are an object of specs');
  for (const key of Object.keys(children)) {
    check(isSpec(children[key]), `${key} is not a spec of field, group or array`);
    check(!DANGEROUS.includes(key), `${key} cannot name a child`);
  }
  checkOptions(options, 'group');
  return { kind: 'group', children, options };
}

// Places an issue whose path starts at the node at `path`.
const placeAt =
  (path: Path) =>
  (issue: Issue): Issue =>
    path.length ? { ...issue, path: [...path, ...issue.path] } : issue;

// What a schema that gave nothing to show answers, on its node.
const failed = (path: Path, cause?: unknown): Answer => {
  const issue: FormIssue = { code: 'form.validation_failed', path };
  return { issues: [cause === undefined ? issue : { ...issue, cause }] };
};

// A schema's answer for `value`, read at `path` of the form: an answer, or a promise of one, always settled after the
// read that asked for it, whatever kind of promise the schema gave, and never rejected: a node never stays pending for
// an answer it cannot read. A schema of @yaltaan/schema is told by its vendor and its `~run`, which valibot's schemas
// also have, with another meaning.
function judge(schema: StandardSchema, value: unknown, path: Path): Answer | Promise<Answer> {
  const place = placeAt(path);
  const answer = (result: StandardResult<unknown>): Answer =>
    !result.issues
      ? { value: result.value, issues: NONE }
      : result.issues.length
        ? { issues: result.issues.map((issue) => place(fromStandardIssue(issue))), read: value }
        : failed(path);
  const props = schema['~standard'];
  if (props.vendor === 'yaltaan' && typeof (schema as Partial<Schema>)['~run'] === 'function') {
    const result = parse(schema as Schema, value);
    return result.ok ? { value: result.value, issues: NONE } : { issues: result.error.map(place), read: value };
  }
  const result = props.validate(value);
  return isThenable(result)
    ? Promise.resolve(result)
        .then(answer)
        .catch((reason: unknown) => failed(path, reason))
    : answer(result);
}

// Whether `list` is a list of issues: each with a code and a path.
export const isIssues = (list: unknown): list is readonly Issue[] =>
  Array.isArray(list) &&
  (list as Issue[]).every((issue) => typeof issue?.code === 'string' && Array.isArray(issue.path));

// What a validator's answer means, `value` the raw value it read at `path`: its issues placed from there, nothing found
// for an empty list, or when it is not a list of issues, a failure whose cause is that answer.
const heard = (list: unknown, value: unknown, path: Path): Answer =>
  isIssues(list) ? (list.length ? { issues: list.map(placeAt(path)), read: value } : CLEAR) : failed(path, list);

// The object of `values` by `keys`, a value left out holding `undefined`.
export const compose = (keys: readonly string[], values: readonly unknown[]): unknown =>
  Object.fromEntries(keys.map((key, index) => [key, values[index] === ABSENT ? undefined : values[index]]));

export const some = (...values: unknown[]): boolean => values.some((value) => value === true || value === PENDING);

// An array's read value: what its items submit, those left out dropped; `ABSENT` when it is left out itself.
export const kept = (gone: unknown, ...values: unknown[]): unknown =>
  gone ? ABSENT : values.filter((value) => value !== ABSENT);

// Whether an issue blocks: any but a warning, which is shown and holds nothing back.
const blocks = (issue: Issue): boolean => issue.severity !== 'warning';

// The same read value: issues are kept by `equal` upstream, so an error compares by identity, as a value does.
const sameParsed = (a: Result<unknown, readonly Issue[]>, b: Result<unknown, readonly Issue[]>): boolean =>
  a.ok ? b.ok && Object.is(a.value, b.value) : !b.ok && a.error === b.error;

/**
 * What is written on a node once it is built, apart from it: an application may have frozen the node it was given, and
 * a write that stopped there would leave the form half-way.
 */
interface Late {
  /**
   * `dirty`, `parsed`, `required`, `issues` and the issues of this node and below it (`all`), built on their first
   * read: few views read them on every field, nor every item of a long list.
   */
  dirty?: ReadableNode<boolean>;
  issues?: ReadableNode<readonly Issue[]>;
  all?: ReadableNode<readonly Issue[]>;
  required?: ReadableNode<boolean>;
  parsed?: ReadableNode<Result<unknown, readonly Issue[]>>;
  /** The items of an array's last reset, which `reset()` gives back. */
  first?: readonly Node[];
  /** For a node that may be left out, what each rule that reads it reads of it, by what it reads: built once. */
  reading?: Map<Reads, ReadableNode<unknown>>;
  /** What rules read of every item of an array, by what each reads, and what rewires it to the items. */
  views?: Map<Reads, readonly [ReadableNode<unknown>, () => void]>;
  /** Whether an item was taken out of its array, and is not back. */
  out?: boolean;
  /** While a validator sits at or below an item: a new object each time it enters the form, null out. */
  life?: SourceNode<object | null>;
}

export class Node {
  declare readonly kind: 'field' | 'group' | 'array';
  declare readonly path: Path;
  declare readonly spec: Spec;
  declare readonly parent: Node | undefined;
  declare readonly shared: Shared;
  /** An item's key; `undefined` for any other node. */
  declare readonly key: unknown;
  declare readonly children: Readonly<Record<string, Node>> | undefined;
  /** An array's items. */
  declare readonly items: SourceNode<readonly Node[]> | undefined;
  /** A field's initial raw value; an array's, the list of its items' at its last reset. */
  declare readonly start: SourceNode<unknown>;
  declare readonly raw: ReadableNode<unknown>;
  declare readonly touched: ReadableNode<boolean>;
  declare disabled: ReadableNode<boolean>;
  declare hidden: ReadableNode<boolean>;
  declare readonly: ReadableNode<boolean>;
  /** Whether it is disabled or hidden, and so left out of the submission: it shows no `dirty`. */
  declare off: ReadableNode<boolean>;
  /** Whether it is disabled, hidden or read only: the user cannot act on it, and it shows no `touched`. */
  declare idle: ReadableNode<boolean>;
  /** What it submits if its parent is submitted: its raw value without what is left out; `ABSENT` when left out. */
  declare sent: ReadableNode<unknown>;
  /** What its schema, validator and rules read: what it submits, `ABSENT` when it or an ancestor is left out. */
  declare judged: ReadableNode<unknown>;
  /** Whether it or an ancestor is left out of the submission. */
  declare gone: ReadableNode<boolean>;
  declare pending: ReadableNode<boolean>;
  declare output: ReadableNode<unknown>;
  /** Whether the schema of an ancestor has not answered. */
  declare above: ReadableNode<boolean>;
  /** Whether the schema of this node or of a node below has not answered. */
  declare below: ReadableNode<boolean>;
  /** What this node's schema answered for its raw value; `PENDING` while it has not. */
  declare own: ReadableNode<Answer> | undefined;
  /** The issues of that answer, by the node each is placed on. */
  declare ownPlaced: ReadableNode<Map<Node, Issue[]>> | undefined;
  /** What its schema answered, or once it found nothing, its validator: what places issues and holds pending. */
  declare answer: ReadableNode<Answer> | undefined;
  /** The issues of that answer, by the node each is placed on. */
  declare placed: ReadableNode<Map<Node, Issue[]>> | undefined;
  /** The issues of its rules, by the node each is placed on. */
  declare ruled: ReadableNode<Map<Node, Issue[]>> | undefined;
  /** The paths its rules require, by the node each names. */
  declare mandated: ReadableNode<Map<Node, Issue[]>> | undefined;
  /** Whether a validator sits at or above this node; absent otherwise. */
  declare checked: true | undefined;
  /**
   * For such a node: 2 when a schema placed an issue on it or below, 1 when one of the node, below it or above it has
   * not answered, 0 otherwise.
   */
  declare doubt: ReadableNode<number> | undefined;
  /** Aborts the run of this node's validator in flight. */
  declare stop: (() => void) | undefined;
  /** All that is written on the node once it is built. */
  declare readonly late: Late;

  get graph(): Graph {
    return this.shared.graph;
  }

  get required(): ReadableNode<boolean> {
    return (this.late.required ??= requiredOf(this));
  }

  get dirty(): ReadableNode<boolean> {
    return (this.late.dirty ??= dirtyOf(this));
  }

  // No issue is the shared empty list, so that a node holds no list of its own until it has one.
  get issues(): ReadableNode<readonly Issue[]> {
    return (this.late.issues ??= this.graph.derived(
      sourcesOf(this),
      (...placed) => {
        const issues = placed.flatMap((map): readonly Issue[] => map.get(this) ?? NONE);
        return issues.length ? issues : NONE;
      },
      { equals: equal },
    ));
  }

  /** The issues placed on this node and below it, this node's first. */
  get all(): ReadableNode<readonly Issue[]> {
    return (this.late.all ??=
      this.items || under(this).length
        ? this.graph.derived([this.issues, ...under(this).map((child) => child.all)], (...lists) => lists.flat(), {
            equals: equal,
          })
        : this.issues);
  }

  get parsed(): ReadableNode<Result<unknown, readonly Issue[]>> {
    return (this.late.parsed ??= this.graph.derived(
      [this.all, this.pending, this.output, this.gone],
      (all, pending, output, gone) => (gone || all.some(blocks) || pending ? err(all) : ok(output)),
      { equals: sameParsed },
    ));
  }

  get submitted(): SourceNode<boolean> {
    return this.shared.submitted;
  }

  set(raw: unknown): void {
    write(this, raw, 'set');
  }

  touch(): void {
    this.graph.batch(() => fieldsOf(this).forEach((field) => field.marked.set(true)));
  }

  reset(raw?: unknown): void {
    write(this, raw, raw === undefined ? 'restore' : 'reset');
  }
}

class Field extends Node {
  declare readonly value: SourceNode<unknown>;
  declare readonly marked: SourceNode<boolean>;
}

export type Writable<T> = { -readonly [K in keyof T]: T[K] };

export interface Shared {
  readonly graph: Graph;
  readonly maxItems: number;
  readonly submitted: SourceNode<boolean>;
  readonly settled: Settled;
  /** The items of each raw value of an array, as its node composed it: an index of an issue names one of them. */
  readonly rows: WeakMap<object, readonly Node[]>;
  readonly no: ReadableNode<boolean>;
  /** Whether each array may leave out an item, or a node below it. */
  loose?: Map<ArrayInternal, boolean>;
  /** The issues `placeIssues` put on each node, until a reset drops them or it puts others; none before its call. */
  posted?: Map<Node, Issue[]>;
  /** Drops the issues `placeIssues` put at or below `node`, or every one without it: set by its first call. */
  drop?: (shared: Shared, node?: Node) => void;
  /** The next key the form gives an item. */
  keys: number;
}

// The children or the items of a node.
export const under = (node: Node): readonly Node[] => node.items?.get() ?? Object.values(node.children ?? {});

// Each field at or below `node`, through the items of arrays.
function fieldsOf(node: Node, into: Field[] = []): Field[] {
  if (node.kind === 'field') {
    into.push(node as Field);
  }
  for (const child of under(node)) {
    fieldsOf(child, into);
  }
  return into;
}

// `set` writes raw values; `reset`, initial values too; `restore`, a reset without a value, gives each field its own
// initial value back, and each array the items of its last reset, each restored, their raw values its initial list.
export type Mode = 'set' | 'reset' | 'restore';

// What a write gives each field, and each array: its new items, an item kept or the raw value of one to build, and the
// list of their raw values.
export interface Writes {
  readonly fields: [Field, unknown, Mode][];
  readonly arrays: [List, (Node | { readonly value: unknown })[], unknown[], Mode][];
  /** How many more items of arrays the write may read: the form's `maxItems` at its start. */
  left: number;
}

// What a write of the form starts from: nothing noted, its budget of items whole.
export const writesOf = (shared: Shared): Writes => ({ fields: [], arrays: [], left: shared.maxItems });

// Reads `raw` for `spec`, once, checking it, and returns it as the form holds it, groups and lists built anew; with
// `node`, notes in `writes` what writing it there does: an item is kept by its key with `identity`, otherwise by
// position. `restore` reads no value, and returns the initial raw value it gives back.
export function plan(spec: Spec, node: Node | undefined, raw: unknown, mode: Mode, writes: Writes): unknown {
  const restore = mode === 'restore';
  if (spec.kind === 'field') {
    if (node) {
      writes.fields.push([node as Field, raw, mode]);
    }
    return restore ? node!.start.get() : raw;
  }
  if (spec.kind === 'group') {
    check(restore || isObject(raw), 'a group is set to an object');
    const keys = Object.keys(spec.children);
    return compose(
      keys,
      keys.map((key) => plan(spec.children[key]!, node?.children![key], own(raw, key), mode, writes)),
    );
  }
  return (spec as ArrayInternal).type.plan(spec, node as List | undefined, raw, mode, writes);
}

// The initial raw value of `spec`, as the form holds it, its items counted in `writes`.
export function initialOf(spec: Spec, writes: Writes): unknown {
  if (spec.kind === 'field') {
    return spec.initial;
  }
  if (spec.kind === 'group') {
    const keys = Object.keys(spec.children);
    return compose(
      keys,
      keys.map((key) => initialOf(spec.children[key]!, writes)),
    );
  }
  return plan(spec, undefined, spec.options.initial ?? [], 'set', writes);
}

// Writes what `plan` noted, in one batch: the items of arrays first, then the fields.
function write(node: Node, raw: unknown, mode: Mode): void {
  const writes = writesOf(node.shared);
  plan(node.spec, node, raw, mode, writes);
  node.graph.batch(() => {
    for (const [array, entries, values, how] of writes.arrays) {
      array.commit(entries, values, how);
    }
    for (const [field, value, how] of writes.fields) {
      if (how === 'reset') {
        field.start.set(value);
      }
      field.value.set(how === 'restore' ? field.start.get() : value);
      if (how !== 'set') {
        field.marked.set(false);
      }
    }
    if (mode !== 'set') {
      node.shared.drop?.(node.shared, node);
      if (!node.parent) {
        node.submitted.set(false);
      }
    }
  });
}

// Builds the sources of a node from `value`, its raw value as the form holds it, and its raw value; its states need
// the whole tree.
export function build(
  spec: Spec,
  path: Path,
  parent: Node | undefined,
  shared: Shared,
  value: unknown,
  key?: unknown,
): Node {
  const node = new (spec.kind === 'field'
    ? Field
    : spec.kind === 'group'
      ? Node
      : (spec as ArrayInternal).type)() as Writable<Field & List>;
  const { graph } = shared;
  Object.assign(node, {
    kind: spec.kind,
    path,
    spec,
    parent,
    shared,
    key,
    late: {},
  });
  if (spec.kind === 'field') {
    node.value = node.raw = graph.source(value);
    node.start = graph.source(value);
    node.marked = node.touched = graph.source(false);
  } else if (spec.kind === 'group') {
    const keys = Object.keys(spec.children);
    const children = keys.map((key) => build(spec.children[key]!, [...path, key], node, shared, own(value, key)));
    node.children = compose(keys, children) as Record<string, Node>;
    node.raw = graph.derived(
      children.map((child) => child.raw),
      (...values) => compose(keys, values),
    );
  } else {
    node.fill(value as unknown[]);
  }
  return node;
}

// Checks every condition and rule of `spec` and below against the description, `root` the spec of the form and `place`
// the keys that lead from it to `spec`, `undefined` for an array: a path of a condition names a node through group keys
// and, for an array that holds the condition, a `{ key }` segment without a key; a rule's, as `readsOf` reads it; so
// that a condition or a rule of an item fails when the form is built, not when an item is. An array holds the condition
// when the path has followed `place` so far: one description may be used at two places.
function checkReads(spec: Spec, root: Spec, place: readonly (string | undefined)[]): void {
  for (const read of CONDITIONS.flatMap((name) => spec.options[name]?.reads ?? NONE)) {
    check(Array.isArray(read), 'a condition reads paths');
    let at: Spec | undefined = root;
    let above = true;
    for (const [index, key] of read.entries()) {
      if (at?.kind === 'array') {
        at = above && index < place.length && isObject(key) && key['key'] === undefined ? at.element : undefined;
      } else {
        at =
          at?.kind === 'group' && typeof key === 'string' && Object.hasOwn(at.children, key)
            ? at.children[key]
            : undefined;
        above &&= key === place[index];
      }
    }
    check(at, 'a condition reads a path that names no node of this form');
  }
  for (const rule of spec.options.rules ?? NONE) {
    readsOf(spec, rule.reads);
  }
  if (spec.kind === 'array') {
    checkReads(spec.element, root, [...place, undefined]);
  } else if (spec.kind === 'group') {
    for (const [key, child] of Object.entries(spec.children)) {
      checkReads(child, root, [...place, key]);
    }
  }
}

/**
 * What a rule reads below a node: all of it (`true`), or by the key of each child it reads below, an array by `0` for
 * every item.
 */
export type Reads = true | Map<unknown, Reads>;

// What `paths` read below a node of `spec`, checked against the description: a group's segment names a child, any
// segment of an array stands for every item, and a path that reaches a field reads it whole.
function readsOf(spec: Spec, paths: readonly Path[]): Reads {
  const top = new Map<unknown, Reads>();
  for (const path of paths) {
    check(Array.isArray(path), 'a rule reads paths');
    let at = spec;
    let map = top;
    let key: unknown = '';
    for (const segment of path) {
      let reads = map.get(key);
      if (reads === true || at.kind === 'field') {
        break;
      }
      map.set(key, (reads ??= new Map()));
      map = reads;
      if (at.kind === 'array') {
        key = 0;
        at = at.element;
      } else {
        check(
          typeof segment === 'string' && Object.hasOwn(at.children, segment),
          'a rule reads a path that names no node of this form',
        );
        at = at.children[(key = segment)]!;
      }
    }
    map.set(key, true);
  }
  return top.get('') ?? new Map();
}

/**
 * Notes in `deps` the nodes whose submitted values `reads` names at and below `node`, and returns what builds, from
 * their values, the values a rule reads: what it does not read left out, through an array the list of what it reads of
 * each item submitted, a node the array rewires with its items, nothing for a rule that reads nothing, and `ABSENT`
 * once `node` is left out of the submission. What a node that may be left out gives is a node of its own, which keeps
 * `ABSENT` while it is out, so that nothing below it reaches the rule then.
 */
export function resolve(node: Node, reads: Reads, deps: ReadableNode<unknown>[]): (values: unknown[]) => unknown {
  const { graph, no } = node.shared;
  const made = node.gone === no ? undefined : node.late.reading?.get(reads);
  if (made) {
    const at = deps.push(made) - 1;
    return (values) => values[at];
  }
  const inner: ReadableNode<unknown>[] = node.gone === no ? deps : [];
  let make: (values: unknown[]) => unknown = () => undefined;
  if (reads === true || (reads.size && !node.children)) {
    const at = inner.push(node.items && reads !== true ? (node as List).view(reads.get(0)!) : node.sent) - 1;
    make = (values) => values[at];
  } else if (reads.size) {
    const keys = [...reads.keys()] as string[];
    const parts = keys.map((key) => resolve(node.children![key]!, reads.get(key)!, inner));
    make = (values) =>
      compose(
        keys,
        parts.map((part) => part(values)),
      );
  }
  if (inner === deps) {
    return make;
  }
  const read = graph.derived([node.gone, ...inner], (gone, ...values) => (gone ? ABSENT : make(values)));
  (node.late.reading ??= new Map()).set(reads, read);
  const at = deps.push(read) - 1;
  return (values) => values[at];
}

// The node `path` names from the root, as `checkReads` checked it: through group keys and, for an array, the item
// that holds the node which reads it, the first of `above`, the nodes from it up to the root.
function find(path: Path, above: readonly Node[]): Node {
  let node = above.at(-1)!;
  for (const [index, key] of path.entries()) {
    // Down to the last array of the path, its nodes are those of `above`.
    node = node.items ? above.at(-2 - index)! : node.children![key as string]!;
  }
  return node;
}

// The node `segment` names below `target`, and what it holds of `value`, the raw value of `target` as a schema read
// it: a child by its own key, an item by its index or its `{ key }` in that value.
function step(target: Node, segment: unknown, value: unknown, by?: Finder): [Node, unknown] | undefined {
  if (target.items) {
    return (target as List).named(segment, value, by);
  }
  return typeof segment === 'string' && target.children && Object.hasOwn(target.children, segment)
    ? [target.children[segment]!, own(value, segment)]
    : undefined;
}

// What a schema or a validator answers for the values of `deps`: what `call` gives, or once the promise it gives has
// settled, what it settled to, as long as it is still the last one asked; a promise given again is followed once.
function answerOf(
  shared: Shared,
  deps: readonly ReadableNode<unknown>[],
  call: (...values: unknown[]) => Answer | Promise<Answer>,
): ReadableNode<Answer> {
  const { graph, settled } = shared;
  const last = graph.source<unknown>(undefined);
  let hooked: unknown;
  const asked = graph.derived(deps, (...values) => {
    const answer = call(...values);
    if (isThenable(answer) && answer !== hooked) {
      hooked = answer;
      void answer.then((settles) => {
        settled.set(answer, settles);
        last.set(answer);
      });
    }
    return answer;
  });
  return graph.derived([asked, last], (answer) => (isThenable(answer) ? (settled.get(answer) ?? PENDING) : answer));
}

// Each of `issues`, its path from the root, put on the deepest node its path names below `node`, read in `value`, the
// value of `node` that named it: through a child's own key, and an item's index or `{ key }` in that value, replaced by
// the item's own `{ key }`; added to `placed`, by node. `by` who found them in `value` itself: a rule, which knows no
// key of the form, or a schema or a validator, which may have been given one.
export function locate(
  node: Node,
  issues: readonly Issue[],
  value: unknown,
  placed: Map<Node, Issue[]>,
  by?: Finder,
): void {
  for (let issue of issues) {
    let target = node;
    let read = value;
    for (let at = node.path.length; at < issue.path.length; at++) {
      const next = step(target, issue.path[at], read, by);
      if (!next) {
        break;
      }
      if (target.items) {
        issue = { ...issue, path: issue.path.with(at, next[0].path.at(-1)!) };
      }
      [target, read] = next;
    }
    const here = placed.get(target);
    if (here) {
      here.push(issue);
    } else {
      placed.set(target, [issue]);
    }
  }
}

// What a node submits now, the error a condition threw standing for it, as a listener compares what `get` gives; while
// a condition throws, a node that depends on this one does not compute, and sees the value that follows.
export const now = (node: Node): unknown => {
  try {
    return node.judged.get();
  } catch (error) {
    return error;
  }
};

// The issues of `answers`, by the node each is placed on: the deepest node its path names below `node`.
function placedOf(node: Node, answers: readonly ReadableNode<Answer>[], by: Finder): ReadableNode<Map<Node, Issue[]>> {
  return node.graph.derived(answers, (...list) => {
    const placed = new Map<Node, Issue[]>();
    for (const { issues, read } of list) {
      locate(node, issues, read, placed, by);
    }
    return placed;
  });
}

// The sources of the issues of `node`: what the schemas, validators and rules of the node and of its ancestors place,
// the outermost first, a node's schema or validator before its rules.
export function sourcesOf(node: Node): ReadableNode<Map<Node, Issue[]>>[] {
  const sources: ReadableNode<Map<Node, Issue[]>>[] = [];
  for (let at: Node | undefined = node; at; at = at.parent) {
    if (at.ruled) {
      sources.push(at.ruled);
    }
    if (at.placed) {
      sources.push(at.placed);
    }
  }
  return sources.reverse();
}

// What tells whether a schema may still place an issue on `node` or below, or a schema or a rule has: what the
// schemas of the node and of its ancestors answered and the issues they and their rules placed, and the same of each
// node below.
export const doubtsOf = (node: Node): ReadableNode<unknown>[] => {
  const deps: ReadableNode<unknown>[] = [];
  for (let at: Node | undefined = node; at; at = at.parent) {
    if (at.own) {
      deps.push(at.own, at.ownPlaced!);
    }
    if (at.ruled) {
      deps.push(at.ruled);
    }
  }
  return [...deps, ...under(node).map((child) => child.doubt!)];
};

// A node's whole state, its own and that of every node below: its conditions and what it submits (`prepare`), what
// schemas and validators answer (`ask`), then what follows from it (`connect`), so that a validator may wait for the
// schemas below it.
export function wire(node: Node, shared: Shared): void {
  prepare(node, shared);
  settle(node, shared);
  ask(node, shared);
  connect(node, shared);
}

// Either of two states, without a node when one of them never holds.
const either = (shared: Shared, a: ReadableNode<boolean>, b: ReadableNode<boolean>): ReadableNode<boolean> =>
  a === shared.no ? b : b === shared.no ? a : shared.graph.derived([a, b], some);

// Builds the conditions of a node from the root down, each holding on the raw values it reads or on its parent, then
// from the leaves up, what touches it and what it submits: nothing while it is disabled or hidden, nor, for an
// optional group, while it holds nothing; otherwise its raw value, a child left out holding `undefined`, an item left
// out dropped from its array.
function prepare(node: Node, shared: Shared): void {
  const { graph, no } = shared;
  const { spec, parent } = node;
  const { options } = spec;
  const fresh = CONDITIONS.some((name) => options[name]);
  // Once for all the paths of its conditions.
  const above: Node[] = [];
  for (let at = fresh ? node : undefined; at; at = at.parent) {
    above.push(at);
  }
  for (const name of CONDITIONS) {
    const condition = options[name];
    const holds =
      condition &&
      graph.derived(
        condition.reads.map((read) => find(read, above).raw),
        (...values) => !!condition.when(...values),
      );
    node[name] = holds ? (parent ? graph.derived([parent[name], holds], some) : holds) : (parent?.[name] ?? no);
  }
  node.off = fresh ? either(shared, node.disabled, node.hidden) : (parent?.off ?? no);
  node.idle = fresh ? either(shared, node.off, node.readonly) : (parent?.idle ?? no);
  const children = under(node);
  for (const child of children) {
    prepare(child, shared);
  }
  const touched = node as Writable<Node>;
  touched.touched =
    spec.kind !== 'field'
      ? graph.derived(
          children.map((child) => child.touched),
          some,
        )
      : node.idle === no
        ? (node as Field).marked
        : graph.derived([(node as Field).marked, node.idle], (marked, idle) => marked && !idle);
  // Nothing at or below the node may be left out: it submits its raw value.
  if (
    node.off === no &&
    !(options as GroupOptions<unknown>).optional &&
    !(spec.kind === 'array' && (spec as ArrayInternal).type.loose(spec as ArrayInternal, shared)) &&
    children.every((child) => child.sent === child.raw)
  ) {
    node.sent = node.raw;
  } else if (spec.kind === 'field') {
    node.sent = graph.derived([node.off, node.raw], (off, raw) => (off ? ABSENT : raw));
  } else if (spec.kind === 'group') {
    const keys = Object.keys(spec.children);
    node.sent = graph.derived([node.off, ...children.map((child) => child.sent)], (off, ...values) => {
      if (off) {
        return ABSENT;
      }
      const value = compose(keys, values);
      return (options as GroupOptions<unknown>).optional && empty(spec, value) ? ABSENT : value;
    });
  } else {
    (node as List).ship();
  }
}

// From the root down, whether each node is left out, by an ancestor or by itself: an optional group by what it
// submits, any other node by a condition of its own, so that a write elsewhere never reaches it; and what its schema,
// validator and rules read: what it submits, `ABSENT` once it is left out.
function settle(node: Node, shared: Shared): void {
  const { graph, no } = shared;
  const { parent, spec } = node;
  const self = (spec.options as GroupOptions<unknown>).optional
    ? graph.derived([node.sent], (sent) => sent === ABSENT)
    : node.off === (parent?.off ?? no)
      ? no
      : node.off;
  node.gone = either(shared, parent?.gone ?? no, self);
  node.judged =
    node.gone === no ? node.sent : graph.derived([node.gone, node.sent], (gone, sent) => (gone ? ABSENT : sent));
  for (const child of under(node)) {
    settle(child, shared);
  }
}

// Builds what the schema of a node answers, from the root down; then, from the leaves up, for a node at or below a
// validator, whether a schema places an issue on it or may still, and what its validator answers: a run starts once no
// schema may, and counts until its raw value or the lives of its items change, or a schema places an issue; a schema
// that has not answered yet neither starts nor aborts one.
function ask(node: Node, shared: Shared): void {
  const { graph } = shared;
  const { spec, parent, path } = node;
  const { schema, validate, rules } = spec.options as NodeSpecOptions<unknown>;
  if (schema) {
    node.own = node.answer = answerOf(shared, [node.judged], (value) =>
      value === ABSENT ? GONE : judge(schema, value, path),
    );
    node.ownPlaced = node.placed = placedOf(node, [node.own], 'schema');
  }
  if (rules?.length) {
    // Each rule is a node that reads the values of its paths: what it says, and what it requires, are computed again
    // only once one of them changes, each when a state that needs it is read.
    const said: ReadableNode<Answer>[] = [];
    const needed: ReadableNode<Answer>[] = [];
    for (const { reads, check, required } of rules) {
      const deps: ReadableNode<unknown>[] = [];
      const make = resolve(node, readsOf(spec, reads), deps);
      said.push(
        graph.derived(deps, (...values) => {
          const read = make(values);
          return read === ABSENT ? CLEAR : { issues: check(read).map(placeAt(path)), read };
        }),
      );
      if (required) {
        needed.push(
          graph.derived(deps, (...values) => {
            const read = make(values);
            return read === ABSENT
              ? CLEAR
              : { issues: required(read).map((at) => ({ code: '', path: [...path, ...at] })), read };
          }),
        );
      }
    }
    node.ruled = placedOf(node, said, 'rule');
    node.mandated = placedOf(node, needed, 'rule');
  }
  if (validate || parent?.checked) {
    node.checked = true;
  }
  const children = under(node);
  for (const child of children) {
    ask(child, shared);
  }
  if (node.checked) {
    node.doubt = graph.derived(doubtsOf(node), (...values) =>
      Math.max(
        0,
        ...values.map((value) =>
          value instanceof Map ? (value.get(node)?.some(blocks) ? 2 : 0) : value === PENDING ? 1 : Number(value) || 0,
        ),
      ),
    );
  }
  if (validate) {
    const own = node.own;
    // The life of each item that holds the node, out of the form already when it is out of its array.
    const lives: SourceNode<object | null>[] = [];
    for (let at = node; at.parent; at = at.parent) {
      if (at.parent.items) {
        const { late } = at;
        lives.push((late.life ??= graph.source(late.out ? null : {})));
      }
    }
    // The run that counts: the raw value and the lives it was asked for, and what it answered or will.
    let run: { readonly raw: unknown; readonly alive: readonly unknown[]; readonly answer: unknown } | undefined;
    let flight: AbortController | undefined;
    // Aborts the run in flight on the next microtask, out of any computation or write, so that what listens to the
    // signal may read the form.
    const stop = (node.stop = () => {
      const controller = flight;
      flight = undefined;
      if (controller) {
        void Promise.resolve().then(() => controller.abort());
      }
    });
    const verdict = answerOf(shared, [node.judged, node.doubt!, ...lives], (raw, shut, ...alive) => {
      if (run && (shut === 2 || !Object.is(run.raw, raw) || alive.some((life, index) => life !== run!.alive[index]))) {
        stop();
        run = undefined;
      }
      if (!run && shut === 0 && raw !== ABSENT && !alive.includes(null)) {
        const controller = new AbortController();
        const answer = validate(raw, { signal: controller.signal, path });
        if (isThenable(answer)) {
          flight = controller;
          const done = (answer: Answer): Answer => {
            if (flight === controller) {
              flight = undefined;
            }
            return answer;
          };
          run = {
            raw,
            alive,
            answer: Promise.resolve(answer)
              .then((list) => heard(list, raw, path))
              .catch((reason: unknown) => failed(path, reason))
              .then(done),
          };
        } else {
          run = { raw, alive, answer: heard(answer, raw, path) };
        }
      }
      return (run?.answer ?? CLEAR) as Answer | Promise<Answer>;
    });
    node.answer = own
      ? graph.derived([own, verdict], (first, then) => (then === PENDING || then.issues.length ? then : first))
      : verdict;
    node.placed = placedOf(node, [node.answer], 'schema');
  }
}

// Builds the states that read other nodes than its children, from the root down, then those that follow its
// children or items, from the leaves up: a node's dependencies always exist before it.
function connect(node: Node, shared: Shared): void {
  const { graph } = shared;
  const { parent } = node;
  node.above = parent?.answer ? graph.derived([parent.above, parent.answer], some) : (parent?.above ?? shared.no);
  const children = under(node);
  for (const child of children) {
    connect(child, shared);
  }
  const below = [...(node.answer ? [node.answer] : []), ...children.map((child) => child.below)];
  node.below = below.length || node.items ? graph.derived(below, some) : shared.no;
  node.pending =
    node.above === shared.no
      ? node.below
      : node.below === shared.no
        ? node.above
        : graph.derived([node.above, node.below], some);
  node.output = node.own
    ? graph.derived([node.own], (answer) => answer.value)
    : node.items
      ? graph.derived([node.gone, ...children.map((child) => child.output)], kept)
      : node.children
        ? graph.derived([node.gone, ...children.map((child) => child.output)], (gone, ...values) =>
            gone ? ABSENT : compose(Object.keys(node.children!), values),
          )
        : node.judged;
}

// A node's `required`: whether what a rule of the node or of an ancestor requires names it.
function requiredOf(node: Node): ReadableNode<boolean> {
  const needs: ReadableNode<Map<Node, Issue[]>>[] = [];
  for (let at: Node | undefined = node; at; at = at.parent) {
    if (at.mandated) {
      needs.push(at.mandated);
    }
  }
  return needs.length ? node.graph.derived(needs, (...maps) => maps.some((map) => map.has(node))) : node.shared.no;
}

// A node's `dirty`: a field's raw value against its initial one, while it is not disabled nor hidden; a group's
// children; an array's is its own.
function dirtyOf(node: Node): ReadableNode<boolean> {
  const { spec, graph } = node;
  return spec.kind === 'field'
    ? graph.derived(
        [node.start, (node as Field).value, node.off],
        (initial, raw, off) => !off && !((spec.options as FieldOptions<unknown>).equals ?? equal)(initial, raw),
      )
    : graph.derived(
        Object.values(node.children!).map((child) => child.dirty),
        some,
      );
}

/**
 * The form `spec` describes: a node for each field, group, array and item, on one graph, every value and state a node
 * of it that computes when read, and again only once what it reads has changed.
 * @pure
 * @sharing structural
 * @complexity O(n × d + r) (n = fields, groups, arrays, items, their rules, the paths that rules and conditions read,
 *   and the segments of `identity` read in each item, d = depth of the tree, each node holding its path, r = nodes that
 *   the rules read, through every item of a list, those of each rule counted)
 * @throws TypeError when `spec` is not a spec of `field`, `group` or `array`, an initial item does not fit its
 *   element, two initial items of an array with `identity` hold the same key or a blank one, or a condition reads a
 *   path that names no node of the form
 * @throws RangeError when an array starts with more items than its `maxLength`, or the form with more than `maxItems`
 * @throws TypeError when `graph` is not a graph, or `maxItems` not a whole number from 0
 * @throws RangeError when groups are nested deeper than the call stack allows
 * @since 0.3
 * @experimental
 * @example
 * const form = createForm(group({ email: field('', { schema: string({ minLength: 3 }) }) }));
 * form.children.email.set('ada@example.org');
 * form.submit() // { ok: true, value: { email: 'ada@example.org' } }
 */
export function createForm<S extends Spec>(spec: S, options: FormOptions = {}): Form<S> {
  check(isSpec(spec), 'spec is a spec of field, group or array');
  const { graph = createGraph(), maxItems = MAX_ITEMS } = options;
  check(Number.isInteger(maxItems) && maxItems >= 0, 'maxItems is a whole number');
  checkReads(spec, spec, NONE);
  const shared: Shared = {
    graph,
    maxItems,
    submitted: graph.source(false),
    settled: new WeakMap(),
    rows: new WeakMap(),
    no: graph.source(false),
    keys: 0,
  };
  const root = build(spec, [], undefined, shared, initialOf(spec, writesOf(shared)));
  wire(root, shared);
  return Object.assign(root, {
    submit: (): Result<unknown, readonly Issue[]> => {
      graph.batch(() => {
        root.touch();
        shared.submitted.set(true);
      });
      return root.parsed.get();
    },
  }) as unknown as Form<S>;
}
