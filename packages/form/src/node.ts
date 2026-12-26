// The nodes of a form (index.ts tells what each state means, types.ts what each holds): the specs of fields and groups,
// how a node is built and wired on the graph, how a write is planned and made. What only arrays do is in array.ts,
// reached through the spec `array` builds, so that a form without an array ships none of it.
import { equal } from '@yaltaan/core/equal';
import type { Issue } from '@yaltaan/core/issue';
import type { Path } from '@yaltaan/core/path';
import { createGraph, type Graph, type ReadableNode, type SourceNode } from '@yaltaan/core/reactive';
import { err, ok, type Result } from '@yaltaan/core/result';
import type { Condition, Rule } from '@yaltaan/rules';
import { parse, type Schema, type StandardSchema } from '@yaltaan/schema';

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

export type Finder = 'rule' | 'schema';

// What a schema or a validator answered: its value, or its issues, their paths from the node, and the raw
// value it read, through which an index names an item.
interface Answer {
  readonly value?: unknown;
  readonly issues: readonly Issue[];
  readonly read?: unknown;
}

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
export const MAX_ITEMS = 10_000;
export const INITIAL = {};

export function check(holds: unknown, message: string): asserts holds {
  if (!holds) throw new TypeError(message);
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

const callable = (value: unknown): boolean => typeof value === 'function';

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return isObject(value) && !Array.isArray(value) && callable(value['then']);
}

// An array's spec carries the class of its node, so that a form without an array ships no code of arrays.
export const isSpec = (spec: unknown): spec is Spec => {
  const kind = (spec as Partial<Spec> | null)?.kind;
  return (
    kind === 'field' ||
    kind === 'group' ||
    (kind === 'array' && (spec as ArrayInternal).type?.prototype instanceof Node)
  );
};

// The own property `key` of `value`, `undefined` when it has none.
export const own = (value: unknown, key: PropertyKey): unknown =>
  isObject(value) && Object.hasOwn(value, key) ? value[key as string] : undefined;

// A blank, as @yaltaan/rules reads one: `undefined`, `null`, an empty string or an empty list.
export const isBlank = (value: unknown): boolean =>
  value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

// Whether `value`, what a node of `spec` submits, holds nothing: a blank, or a group whose children all hold nothing.
const empty = (spec: Spec, value: unknown): boolean =>
  isBlank(value) ||
  (spec.kind === 'group' && Object.keys(spec.children).every((key) => empty(spec.children[key]!, own(value, key))));

export function checkOptions(options: unknown, kind?: Spec['kind']): void {
  check(isObject(options), 'options: not an object');
  const { schema, equals, validate, rules, optional } = options as NodeSpecOptions<unknown> & {
    optional?: unknown;
    equals?: unknown;
  };
  if (schema !== undefined) check(callable(schema?.['~standard']?.validate), 'expected Standard Schema');
  for (const name of CONDITIONS) {
    const condition = options[name] as Partial<Condition> | null | undefined;
    if (condition !== undefined)
      check(Array.isArray(condition?.reads) && callable(condition.when), `${name}: not a condition`);
  }
  if (optional !== undefined)
    check(kind === 'group' && typeof optional === 'boolean', 'optional: not a boolean of a group');
  if (equals !== undefined) check(callable(equals), 'equals: not a function');
  if (validate !== undefined) check(callable(validate), 'validate: not a function');
  if (rules !== undefined) {
    check(Array.isArray(rules), 'rules: not a list');
    for (const rule of rules) {
      check(
        Array.isArray(rule?.reads) && callable(rule.check) && (rule.required === undefined || callable(rule.required)),
        'rules: not a rule',
      );
    }
  }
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
  check(isObject(children), 'children: not an object');
  for (const key of Object.keys(children)) {
    check(isSpec(children[key]), `${key}: not a spec`);
    check(!DANGEROUS.includes(key), `${key} cannot name a child`);
  }
  checkOptions(options, 'group');
  return { kind: 'group', children, options };
}

export function natural(value: unknown): boolean {
  return Number.isInteger(value) && (value as number) >= 0;
}

function outside(size: number, max: number, name: string): RangeError {
  const got = typeof size === 'number' ? size : typeof size;
  return new RangeError(`${name}: ${max < 0 ? 'empty list' : '0..' + max}, got ${got}`);
}

export function limit(size: number, max: number, name: string): void {
  if (!natural(size) || size > max) throw outside(size, max, name);
}

const KEY_TYPES = ['number', 'string', 'symbol'];

// Read each foreign member once. Copy even the suffix that does not name a node.
export function readIssues(
  list: unknown,
  maxItems?: number,
  standard = false,
): readonly Issue[] | RangeError | undefined {
  if (!Array.isArray(list)) return;
  const { length } = list;
  const max = maxItems ?? 1_000_000;
  if (!natural(length) || length > max)
    return outside(length, max, maxItems === undefined ? 'issues' : 'maxItems issues');
  if (!length) return NONE;
  const issues: Issue[] = [];
  let segments = 0;
  for (let i = 0; i < length; i++) {
    const source = list[i] as Issue & { message: string };
    if (!source) return;
    const { path = standard ? NONE : undefined } = source;
    if (!Array.isArray(path)) return;
    const size = path.length;
    if (!natural(size)) return outside(size, 1_000_000, 'path segments');
    segments += size;
    if (segments > 1_000_000) return outside(segments, 1_000_000, 'path segments');
    const full: Path[number][] = [];
    for (let j = 0; j < size; j++) {
      let part = path[j];
      if (isObject(part)) {
        const { key } = part;
        const index = standard ? undefined : part['index'];
        part = standard ? key : index === undefined ? { key } : { key, index };
      }
      if (standard) check(KEY_TYPES.includes(typeof part), 'invalid issue key');
      full.push(part);
    }
    if (standard) {
      const { message } = source;
      check(typeof message === 'string', 'invalid issue message');
      issues.push({ code: 'issue.external', path: full, params: { message }, cause: source });
    } else {
      const { code, params, severity, cause } = source;
      if (typeof code !== 'string') return;
      const issue: Writable<Issue> = { code, path: full };
      if (params !== undefined) issue.params = params;
      if (severity !== undefined) issue.severity = severity;
      if (cause !== undefined) issue.cause = cause;
      issues.push(issue);
    }
  }
  return issues;
}

const failed = (cause?: unknown): Answer => {
  const issue: Writable<FormIssue> = { code: 'form.validation_failed', path: NONE };
  if (cause !== undefined) issue.cause = cause;
  return { issues: [issue] };
};

function judge(schema: StandardSchema, value: unknown): Answer | Promise<Answer> {
  const props = schema['~standard'];
  if (props.vendor === 'yaltaan' && callable((schema as Partial<Schema>)['~run'])) {
    const result = parse(schema as Schema, value);
    return result.ok ? { value: result.value, issues: NONE } : heard(result.error, value);
  }
  return answer(props.validate(value), value, true);
}

function answer(result: unknown, value: unknown, standard = false): Answer | Promise<Answer> {
  if (!isThenable(result)) return heard(result, value, standard);
  return Promise.resolve(result)
    .then((list) => heard(list, value, standard))
    .catch(failed);
}

function heard(list: unknown, read: unknown, standard = false): Answer {
  let issues;
  try {
    if (standard) {
      if (!isObject(list)) return failed(list);
      const problems = list['issues'];
      if (!problems) return 'value' in list ? { value: list['value'], issues: NONE } : failed(list);
      list = problems;
    }
    issues = readIssues(list, undefined, standard);
  } catch (error) {
    return failed(error);
  }
  if (issues instanceof RangeError) throw issues;
  return issues ? (issues.length ? { issues, read } : standard ? failed() : CLEAR) : failed(list);
}

// The object of `values` by `keys`, a value left out holding `undefined`.
export const compose = (keys: readonly string[], values: readonly unknown[]): unknown =>
  Object.fromEntries(keys.map((key, index) => [key, values[index] === ABSENT ? undefined : values[index]]));

export const some = (...values: unknown[]): boolean => values.some((value) => value === true || value === PENDING);

// Whether an issue blocks: any but a warning, which is shown and holds nothing back.
const blocks = (issue: Issue): boolean => issue.severity !== 'warning';

// Identity first, so equal stops at every cause without inspecting it.
function sameIssues(a: readonly Issue[], b: readonly Issue[]): boolean {
  return a.length === b.length && a.every((x, i) => Object.is(x.cause, b[i]!.cause)) && equal(a, b);
}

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
  declare readonly names: readonly string[] | undefined;
  declare readonly parts: readonly Node[] | undefined;
  declare readonly children: Readonly<Record<string, Node>> | undefined;
  /** An array's items. */
  declare readonly items: SourceNode<readonly Node[]> | undefined;
  /** A field's initial raw value; an array's, the list of its items' at its last reset. */
  declare readonly start: SourceNode<unknown>;
  declare readonly raw: ReadableNode<unknown>;
  declare readonly marked: SourceNode<boolean> | undefined;
  declare touched: ReadableNode<boolean>;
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
    if (this.late.required) return this.late.required;
    const needs = sourcesOf(this, true);
    return (this.late.required = needs.length
      ? this.graph.derived(needs, (...maps) => maps.some((map) => map.has(this)))
      : this.shared.no);
  }

  get dirty(): ReadableNode<boolean> {
    return (this.late.dirty ??= this.marked
      ? this.graph.derived(
          [this.start, this.raw, this.off],
          (initial, raw, off) => !off && !((this.spec.options as FieldOptions<unknown>).equals ?? equal)(initial, raw),
        )
      : this.graph.derived(states(under(this), 'dirty'), some));
  }

  get issues(): ReadableNode<readonly Issue[]> {
    return (this.late.issues ??= this.graph.derived(
      sourcesOf(this),
      (...placed) => placed.flatMap((map): readonly Issue[] => map.get(this) ?? NONE),
      { equals: sameIssues },
    ));
  }

  /** The issues placed on this node and below it, this node's first. */
  get all(): ReadableNode<readonly Issue[]> {
    return (this.late.all ??=
      this.items || under(this).length
        ? this.graph.derived([this.issues, ...states(under(this), 'all')], (...lists) => lists.flat(), {
            equals: sameIssues,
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
    this.graph.batch(() => visit(this));
  }

  reset(raw?: unknown): void {
    write(this, raw, raw === undefined ? 'restore' : 'reset');
  }
}

interface Field extends Node {
  readonly raw: SourceNode<unknown>;
  readonly marked: SourceNode<boolean>;
}

export function states<K extends keyof Node>(nodes: readonly Node[], key: K): Node[K][] {
  return nodes.map((node) => node[key]);
}

export type Writable<T> = { -readonly [K in keyof T]: T[K] };

export interface Shared {
  readonly graph: Graph;
  readonly maxItems: number;
  readonly submitted: SourceNode<boolean>;
  /** The items of each raw value of an array, as its node composed it: an index of an issue names one of them. */
  readonly rows: WeakMap<object, readonly Node[]>;
  readonly no: ReadableNode<boolean>;
  /** Specs that can omit a value, even in a row still to be inserted. */
  readonly loose: Set<Spec>;
  /** Submitted inputs by node, including ABSENT where a group value alone would show undefined. */
  snapshot?: Map<Node, unknown> | undefined;
  /** Drops the issues `placeIssues` put at or below `node`, or every one without it: set by its first call. */
  drop?: (node?: Node) => void;
  /** The next key the form gives an item. */
  keys: number;
}

// The children or the items of a node.
export const under = (node: Node): readonly Node[] => node.items?.get() ?? node.parts ?? NONE;

function visit(node: Node): void {
  if (node.marked) node.marked.set(true);
  else under(node).forEach(visit);
}

// `set` writes raw values; `reset`, initial values too; `restore`, a reset without a value, gives each field its own
// initial value back, and each array the items of its last reset, each restored, their raw values its initial list.
export type Mode = 'set' | 'reset' | 'restore';

// What a write gives each field, and each array: its new items, an item kept or the raw value of one to build, and the
// list of their raw values.
export interface Writes {
  readonly fields: [Field, unknown][];
  readonly arrays: [List, readonly (Node | undefined)[], unknown[]][];
  readonly maxItems: number;
  count: number;
}

// What a write of the form starts from: nothing noted, its budget of items whole.
export const writesOf = (shared: Shared): Writes => ({ fields: [], arrays: [], maxItems: shared.maxItems, count: 0 });

// Reads `raw` for `spec`, once, checking it, and returns it as the form holds it, groups and lists built anew; with
// `node`, notes in `writes` what writing it there does: an item is kept by its key with `identity`, otherwise by
// position. Reuse the values read along the identity path in the fields below.
// `restore` reads no input and gives each field its own initial value.
export function plan(
  spec: Spec,
  node: Node | undefined,
  raw: unknown,
  mode: Mode,
  writes: Writes,
  read: typeof own = own,
): unknown {
  if (spec.kind === 'field') {
    if (mode === 'restore') raw = node!.start.get();
    if (node) writes.fields.push([node as Field, raw]);
    return raw === INITIAL ? spec.initial : raw;
  }
  if (spec.kind === 'group') {
    check(mode === 'restore' || isObject(raw), 'group: not an object');
    const result: Record<string, unknown> = {};
    for (const key of node?.names ?? Object.keys(spec.children)) {
      const value = raw === INITIAL ? raw : read(raw, key);
      result[key] = plan(spec.children[key]!, node?.children?.[key], value, mode, writes, read);
    }
    return result;
  }
  return (spec as ArrayInternal).type.plan(spec, node as List | undefined, raw, mode, writes, read);
}

// Writes what `plan` noted, in one batch: the items of arrays first, then the fields.
function write(node: Node, raw: unknown, mode: Mode): void {
  const { shared, graph } = node;
  const writes = writesOf(shared);
  plan(node.spec, node, raw, mode, writes);
  graph.batch(() => {
    for (const [array, entries, values] of writes.arrays) {
      array.commit(entries, values, mode);
    }
    for (const [field, value] of writes.fields) {
      if (mode === 'reset') {
        field.start.set(value);
      }
      field.raw.set(value);
      if (mode !== 'set') {
        field.marked.set(false);
      }
    }
    if (mode !== 'set') {
      shared.drop?.(node);
      if (!node.parent) {
        shared.snapshot = undefined;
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
  const node = new (spec.kind === 'array' ? (spec as ArrayInternal).type : Node)() as Writable<Node & List>;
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
    node.raw = graph.source(value);
    node.start = graph.source(value);
    node.marked = graph.source(false);
  } else if (spec.kind === 'group') {
    const keys = (node.names = Object.keys(spec.children));
    const children = (node.parts = keys.map((key) =>
      build(spec.children[key]!, [...path, key], node, shared, own(value, key)),
    ));
    node.children = compose(keys, children) as Record<string, Node>;
    node.raw = graph.derived(states(children, 'raw'), (...values) => compose(keys, values));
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
function checkReads(spec: Spec, root: Spec, place: readonly (string | undefined)[], shared: Shared): boolean {
  const options = spec.options as GroupOptions<unknown>;
  for (const read of CONDITIONS.flatMap((name) => options[name]?.reads ?? NONE)) {
    check(Array.isArray(read), 'reads: not a path');
    let at = root;
    let above = true;
    for (const [index, key] of read.entries()) {
      if (at.kind === 'array') {
        check(
          above && index < place.length && isObject(key) && key['key'] === undefined,
          'reads: no node of this form',
        );
        at = at.element;
      } else {
        at = childSpec(at, key);
        above &&= key === place[index];
      }
    }
  }
  for (const rule of options.rules ?? NONE) {
    readsOf(spec, rule.reads);
  }
  let loose = !!(options.disabled || options.hidden || options.optional);
  if (spec.kind === 'array') {
    loose = checkReads(spec.element, root, [...place, undefined], shared) || loose;
  } else if (spec.kind === 'group') {
    for (const [key, child] of Object.entries(spec.children)) {
      loose = checkReads(child, root, [...place, key], shared) || loose;
    }
  }
  if (loose) shared.loose.add(spec);
  return loose;
}

/**
 * What a rule reads below a node: all of it (`true`), or by the key of each child it reads below, an array by `0` for
 * every item.
 */
export type Reads = true | Map<unknown, Reads>;

function childSpec(spec: Spec, key: unknown): Spec {
  const child = spec.kind === 'group' && childAt(spec.children, key);
  check(child, 'reads: no node of this form');
  return child;
}

// What `paths` read below a node of `spec`, checked against the description: a group's segment names a child, any
// segment of an array stands for every item, and a path that reaches a field reads it whole.
function readsOf(spec: Spec, paths: readonly Path[]): Reads {
  const top = new Map<unknown, Reads>();
  for (const path of paths) {
    check(Array.isArray(path), 'reads: not a path');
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
        at = childSpec(at, segment);
        key = segment;
      }
    }
    map.set(key, true);
  }
  return top.get('') ?? top;
}

/**
 * Notes in `deps` the nodes whose submitted values `reads` names at and below `node`, and returns what builds, from
 * their values, the values a rule reads: what it does not read left out, through an array the list of what it reads of
 * each item submitted, a node the array rewires with its items, nothing for a rule that reads nothing, and `ABSENT`
 * once `node` is left out of the submission. What a node that may be left out gives is a node of its own, which keeps
 * `ABSENT` while it is out, so that nothing below it reaches the rule then.
 */
export function resolve(node: Node, reads: Reads, deps: ReadableNode<unknown>[]): (values: unknown[]) => unknown {
  if (reads === true) return depend(deps, node.judged);
  if (node.gone === node.shared.no) return partsOf(node, reads, deps);
  const cache = (node.late.reading ??= new Map());
  let read = cache.get(reads);
  if (!read) {
    const inner: ReadableNode<unknown>[] = [];
    const make = partsOf(node, reads, inner);
    read = node.graph.derived([node.gone, ...inner], (gone, ...values) => (gone ? ABSENT : make(values)));
    cache.set(reads, read);
  }
  return depend(deps, read);
}

function depend(deps: ReadableNode<unknown>[], node: ReadableNode<unknown>): (values: unknown[]) => unknown {
  const at = deps.push(node) - 1;
  return (values) => values[at];
}

function partsOf(
  node: Node,
  reads: Map<unknown, Reads>,
  deps: ReadableNode<unknown>[],
): (values: unknown[]) => unknown {
  if (!reads.size) return () => undefined;
  if (node.items) return depend(deps, (node as List).view(reads.get(0)!));
  const keys = [...reads.keys()] as string[];
  const parts = keys.map((key) => resolve(node.children![key]!, reads.get(key)!, deps));
  return (values) =>
    compose(
      keys,
      parts.map((part) => part(values)),
    );
}

// The node `path` names from the root, as `checkReads` checked it: through group keys and, for an array, the item
// that holds the node which reads it, the first of `above`, the nodes from it up to the root.
function find(path: Path, above: readonly Node[]): Node {
  let node = above.at(-1)!;
  for (let i = 0; i < path.length; i++) {
    node = node.items ? above.at(-2 - i)! : node.children![path[i] as string]!;
  }
  return node;
}

function childAt<T>(children: Readonly<Record<string, T>> | undefined, segment: unknown): T | undefined {
  return typeof segment === 'string' ? (own(children, segment) as T | undefined) : undefined;
}

// What a schema or a validator answers for the values of `deps`: what `call` gives, or once the promise it gives has
// settled, what it settled to, as long as it is still the last one asked; a promise given again is followed once.
function answerOf(
  graph: Graph,
  deps: readonly ReadableNode<unknown>[],
  call: (...values: unknown[]) => Answer | Promise<Answer>,
): ReadableNode<Answer> {
  const last = graph.source(0);
  let version = 0;
  let current: Promise<Answer> | undefined;
  let result = PENDING;
  const asked = graph.derived(deps, (...values) => {
    const answer = call(...values);
    if (isThenable(answer) && answer !== current) {
      current = answer;
      result = PENDING;
      void answer.then((settled) => {
        if (current === answer) {
          result = settled;
          last.set(++version);
        }
      });
    }
    return answer;
  });
  return graph.derived([asked, last], (answer) => (isThenable(answer) ? result : answer));
}

// Each of `issues`, its path from this node, put on the deepest node its path names below `node`, read in `value`, the
// value of `node` that named it: through a child's own key, and an item's index or `{ key }` in that value, replaced by
// the item's own `{ key }`; added to `placed`, by node. `by` who found them in `value` itself: a rule, which knows no
// key of the form, or a schema or a validator, which may have been given one.
export function locate(
  node: Node,
  issues: readonly Issue[],
  value: unknown,
  placed: Map<Node, Issue[]>,
  by?: Finder,
  include?: (node: Node) => Node,
): void {
  for (let issue of issues) {
    let target = node;
    let read = value;
    const path = issue.path;
    for (const segment of path) {
      if (target.items) {
        const next = (target as List).named(segment, read, by);
        if (!next) break;
        [target, read] = next;
      } else {
        const child = childAt(target.children, segment);
        if (!child) break;
        target = child;
        read = own(read, segment as string);
      }
    }
    if (target.path.length) {
      issue = { ...issue, path: target.path.concat(path.slice(target.path.length - node.path.length)) };
    }
    const at = include?.(target) ?? target;
    const here = placed.get(at);
    if (here) here.push(issue);
    else placed.set(at, [issue]);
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
export function sourcesOf(node: Node, required = false): ReadableNode<Map<Node, Issue[]>>[] {
  const sources: ReadableNode<Map<Node, Issue[]>>[] = [];
  for (let at: Node | undefined = node; at; at = at.parent) {
    const rules = required ? at.mandated : at.ruled;
    if (rules) sources.push(rules);
    if (!required && at.placed) {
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
  for (const child of under(node)) deps.push(child.doubt!);
  return deps;
};

// A node's whole state, its own and that of every node below: its conditions and what it submits (`prepare`), what
// schemas and validators answer (`ask`), then what follows from it (`connect`), so that a validator may wait for the
// schemas below it.
export function wire(node: Node): Node {
  prepare(node);
  settle(node);
  ask(node);
  connect(node);
  return node;
}

// Either of two states, without a node when one of them never holds.
const either = (shared: Shared, a: ReadableNode<boolean>, b: ReadableNode<boolean>): ReadableNode<boolean> =>
  a === shared.no ? b : b === shared.no ? a : shared.graph.derived([a, b], some);

// Builds the conditions of a node from the root down, each holding on the raw values it reads or on its parent, then
// from the leaves up, what touches it and what it submits: nothing while it is disabled or hidden, nor, for an
// optional group, while it holds nothing; otherwise its raw value, a child left out holding `undefined`, an item left
// out dropped from its array.
function prepare(node: Node): void {
  const { spec, parent, shared } = node;
  const { graph, no } = shared;
  const options = spec.options as GroupOptions<unknown>;
  let above: Node[] | undefined;
  for (const name of CONDITIONS) {
    const condition = options[name];
    const inherited = parent?.[name] ?? no;
    if (condition) {
      if (!above) {
        above = [];
        for (let at: Node | undefined = node; at; at = at.parent) above.push(at);
      }
      const holds = graph.derived(
        condition.reads.map((read) => find(read, above!).raw),
        (...values) => !!condition.when(...values),
      );
      node[name] = either(shared, inherited, holds);
    } else node[name] = inherited;
  }
  node.off = above ? either(shared, node.disabled, node.hidden) : (parent?.off ?? no);
  node.idle = above ? either(shared, node.off, node.readonly) : (parent?.idle ?? no);
  const children = under(node);
  children.forEach(prepare);
  node.touched = !node.marked
    ? graph.derived(states(children, 'touched'), some)
    : node.idle === no
      ? node.marked
      : graph.derived([node.marked, node.idle], (marked, idle) => marked && !idle);
  // Nothing at or below the node may be left out: it submits its raw value.
  if (node.off === no && !shared.loose.has(spec)) {
    node.sent = node.raw;
  } else if (spec.kind === 'field') {
    node.sent = graph.derived([node.off, node.raw], (off, raw) => (off ? ABSENT : raw));
  } else if (spec.kind === 'group') {
    node.sent = graph.derived([node.off, ...states(children, 'sent')], (off, ...values) => {
      if (off) {
        return ABSENT;
      }
      const value = compose(node.names!, values);
      return options.optional && empty(spec, value) ? ABSENT : value;
    });
  } else {
    (node as List).ship();
  }
}

// From the root down, whether each node is left out, by an ancestor or by itself: an optional group by what it
// submits, any other node by a condition of its own, so that a write elsewhere never reaches it; and what its schema,
// validator and rules read: what it submits, `ABSENT` once it is left out.
function settle(node: Node): void {
  const { spec, parent, shared } = node;
  const { graph, no } = shared;
  const self = (spec.options as GroupOptions<unknown>).optional
    ? graph.derived([node.sent], (sent) => sent === ABSENT)
    : node.off === (parent?.off ?? no)
      ? no
      : node.off;
  node.gone = either(shared, parent?.gone ?? no, self);
  node.judged =
    node.gone === no ? node.sent : graph.derived([node.gone, node.sent], (gone, sent) => (gone ? ABSENT : sent));
  under(node).forEach(settle);
}

// Builds what the schema of a node answers, from the root down; then, from the leaves up, for a node at or below a
// validator, whether a schema places an issue on it or may still, and what its validator answers: a run starts once no
// schema may, and counts until its raw value or the lives of its items change, or a schema places an issue; a schema
// that has not answered yet neither starts nor aborts one.
function ask(node: Node): void {
  const { graph, spec, parent, path } = node;
  const { schema, validate, rules } = spec.options as NodeSpecOptions<unknown>;
  if (schema) {
    node.own = node.answer = answerOf(graph, [node.judged], (value) =>
      value === ABSENT ? GONE : judge(schema, value),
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
      const run = (check: Rule['check']) =>
        graph.derived(deps, (...values) => {
          const read = make(values);
          return read === ABSENT ? CLEAR : heard(check(read), read);
        });
      said.push(run(check));
      if (required) needed.push(run((read) => required(read).map((path) => ({ code: '', path }))));
    }
    node.ruled = placedOf(node, said, 'rule');
    node.mandated = placedOf(node, needed, 'rule');
  }
  if (validate || parent?.checked) node.checked = true;
  under(node).forEach(ask);
  if (node.checked) {
    node.doubt = graph.derived(doubtsOf(node), (...values) => {
      let pending = 0;
      for (const value of values) {
        if (value === 2 || (value instanceof Map && value.get(node)?.some(blocks))) return 2;
        if (value === 1 || value === PENDING) pending = 1;
      }
      return pending;
    });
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
    let run:
      | { readonly raw: unknown; readonly alive: readonly unknown[]; readonly answer: Answer | Promise<Answer> }
      | undefined;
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
    const verdict = answerOf(graph, [node.judged, node.doubt!, ...lives], (raw, shut, ...alive) => {
      if (run && (shut === 2 || !Object.is(run.raw, raw) || alive.some((life, index) => life !== run!.alive[index]))) {
        stop();
        run = undefined;
      }
      if (!run && shut === 0 && raw !== ABSENT && !alive.includes(null)) {
        const controller = new AbortController();
        let result = answer(validate(raw, { signal: controller.signal, path }), raw);
        if (isThenable(result)) {
          flight = controller;
          result = result.then((value) => {
            if (flight === controller) flight = undefined;
            return value;
          });
        }
        run = { raw, alive, answer: result };
      }
      return run?.answer ?? CLEAR;
    });
    node.answer = own
      ? graph.derived([own, verdict], (first, then) => (then === PENDING || then.issues.length ? then : first))
      : verdict;
    node.placed = placedOf(node, [node.answer], 'schema');
  }
}

// Builds the states that read other nodes than its children, from the root down, then those that follow its
// children or items, from the leaves up: a node's dependencies always exist before it.
function connect(node: Node): void {
  const { graph, shared, parent, own, answer } = node;
  node.above = parent?.answer ? graph.derived([parent.above, parent.answer], some) : (parent?.above ?? shared.no);
  const children = under(node);
  children.forEach(connect);
  const below: ReadableNode<unknown>[] = states(children, 'below');
  if (answer) below.unshift(answer);
  node.below = below.length || node.items ? graph.derived(below, some) : shared.no;
  node.pending = either(shared, node.above, node.below);
  node.output = own
    ? graph.derived([own], (answer) => answer.value)
    : node.marked
      ? node.judged
      : graph.derived(
          [node.gone, ...states(children, 'output')],
          node.items ? (node as List).kept : (gone, ...values) => (gone ? ABSENT : compose(node.names!, values)),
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
  check(isSpec(spec), 'spec: not a spec');
  const { graph = createGraph(), maxItems = MAX_ITEMS } = options;
  check(natural(maxItems), 'maxItems: not an integer >= 0');
  const shared: Shared = {
    graph,
    maxItems,
    submitted: graph.source(false),
    loose: new Set(),
    rows: new WeakMap(),
    no: graph.source(false),
    keys: 0,
  };
  checkReads(spec, spec, NONE, shared);
  const root = build(spec, [], undefined, shared, plan(spec, undefined, INITIAL, 'set', writesOf(shared)));
  wire(root);
  return Object.assign(root, {
    submit: (): Result<unknown, readonly Issue[]> => {
      graph.batch(() => {
        visit(root);
        shared.submitted.set(true);
      });
      const result = root.parsed.get();
      if (result.ok) shared.snapshot = undefined;
      return result;
    },
  }) as unknown as Form<S>;
}
