// The types of a form, which index.ts exports: the specs `field`, `group` and `array` build, their options, the nodes
// `createForm` builds and what each holds. Nothing here runs: node.ts and array.ts build what these describe.
import type { Issue } from '@yaltaan/core/issue';
import type { Path } from '@yaltaan/core/path';
import type { Graph, ReadableNode } from '@yaltaan/core/reactive';
import type { Result } from '@yaltaan/core/result';
import type { Condition, Rule } from '@yaltaan/rules';
import type { StandardSchema } from '@yaltaan/schema';

// A validator sees the submitted input before parsing. Groups keep an omitted key, arrays drop an omitted row.
export type Sent<S> = Spec extends S
  ? unknown
  : S extends { readonly kind: 'field'; readonly initial: infer R }
    ? R
    : S extends { readonly kind: 'group'; readonly children: infer C extends Children }
      ? SentChildren<C>
      : S extends { readonly kind: 'array'; readonly element: infer E extends Spec }
        ? Sent<E>[]
        : never;

export type SentChildren<C extends Children> = {
  -readonly [K in keyof C]: Sent<C[K]> | (undefined extends OutputOf<C[K]> ? undefined : never);
};

// Distribute over the alternatives before inferring the schema of each one.
type Parsed<O, Default> = 'schema' extends keyof O
  ? [NonNullable<O['schema']>] extends [never]
    ? Default
    : NonNullable<O['schema']> extends StandardSchema<unknown, infer Output>
      ? Output
      : Default
  : Default;

type Missing<O> = O extends { readonly disabled?: undefined; readonly hidden?: undefined; readonly optional?: false }
  ? never
  : keyof O & ('disabled' | 'hidden' | 'optional') extends never
    ? never
    : undefined;

export type Configured<O, Default> = O extends undefined ? Default : Parsed<O, Default> | Missing<O>;

declare global {
  // The signal of the platform, which browsers and Node both give, named empty so that the declarations of the form
  // compile in an application that reads neither the DOM's library nor Node's; either library merges in whole.
  interface AbortSignal {}
}

/**
 * What `createForm` builds a field from: its initial raw value and its options.
 * @since 0.3
 * @stable
 */
export interface FieldSpec<Raw = unknown, Output = Raw> {
  readonly kind: 'field';
  readonly initial: Raw;
  readonly options: FieldOptions<unknown extends Raw ? never : Raw, Output>;
}

/**
 * What `createForm` builds a group from: its children by key, and its options.
 * @since 0.3
 * @stable
 */
export interface GroupSpec<C extends Children = Children, Output = OutputOf<C>> {
  readonly kind: 'group';
  readonly children: C;
  readonly options: GroupOptions<Output, Children extends C ? never : SentChildren<C>>;
}

/**
 * What `createForm` builds an array from: the spec of each item, and its options.
 * @since 0.3
 * @stable
 */
export interface ArraySpec<E extends Spec = Spec, Output = OutputOf<E>[]> {
  readonly kind: 'array';
  readonly element: E;
  readonly options: ArrayOptions<unknown, Output, Spec extends E ? never : Sent<E>>;
}

/**
 * A field, a group or an array, as `field`, `group` and `array` describe it.
 * @since 0.3
 * @stable
 */
export type Spec = FieldSpec<unknown, unknown> | GroupSpec<Children, unknown> | ArraySpec<Spec, unknown>;

/**
 * The children of a group, by key.
 * @since 0.3
 * @stable
 */
export type Children = Readonly<Record<string, Spec>>;

/**
 * The raw value of a spec: a field's own, an object of its children's for a group, a list of its items' for an array.
 * @since 0.3
 * @stable
 */
export type RawOf<S> = S extends { readonly kind: 'field'; readonly initial: infer R }
  ? R
  : S extends { readonly kind: 'group'; readonly children: infer C extends Children }
    ? { -readonly [K in keyof C]: RawOf<C[K]> }
    : S extends { readonly kind: 'array'; readonly element: infer E extends Spec }
      ? RawOf<E>[]
      : S extends Children
        ? { -readonly [K in keyof S]: RawOf<S[K]> }
        : never;

/**
 * The parsed value of a spec, or of the children of a group: what its schema gives, or with none, a field's raw value,
 * an object of its children's parsed values and a list of its items'.
 * @since 0.3
 * @stable
 */
export type OutputOf<S> = S extends {
  readonly kind: Spec['kind'];
  readonly options: { readonly schema?: StandardSchema<unknown, infer O> };
}
  ? O
  : S extends Children
    ? { -readonly [K in keyof S]: OutputOf<S[K]> }
    : never;

/**
 * The node `createForm` builds from a spec.
 * @since 0.3
 * @stable
 */
export type NodeOf<S> =
  S extends FieldSpec<infer R, infer O>
    ? FieldNode<R, O>
    : S extends GroupSpec<infer C, infer O>
      ? GroupNode<C, O>
      : S extends ArraySpec<infer E, infer O>
        ? ArrayNode<E, O>
        : never;

/**
 * An item of an array: the node of its element, and the key it holds for as long as it lives.
 * @since 0.3
 * @stable
 */
export type ItemOf<E> = NodeOf<E> & {
  /** The key the form gave it, at the end of its path: the next integer from 0 in the order the form builds items. */
  readonly key: number;
};

/**
 * What a validator of the application is handed beside the raw value it checks.
 * @since 0.3
 * @stable
 */
export interface Validation {
  /**
   * Aborted when this run stops counting before the form has received its answer: when its node is next read after its
   * raw value changed, when a schema or a rule places an issue on the node or below, or when the node leaves the form,
   * an item removed. Aborted on the next microtask, out of any computation of the graph: what listens to it may read
   * the form.
   */
  readonly signal: AbortSignal;
  /** The path of the node, from the root of the form. */
  readonly path: Path;
}

/**
 * The options a field, a group and an array share.
 * @since 0.3
 * @stable
 */
export interface NodeSpecOptions<Output, Raw = unknown> {
  /**
   * Reads what the node submits, its raw value without what is left out: any Standard Schema, which may answer with a
   * promise; its output is the node's parsed value, and each of its issues goes to the node its path names below this
   * one. Not asked while the node, or an ancestor, is left out of the submission. A rejected promise, or a failure
   * without a readable issue list, places `form.validation_failed` on the node. The same issue and path limits
   * apply as for `validate`. A listener throwing on settlement causes an unhandled rejection.
   */
  readonly schema?: StandardSchema<unknown, Output>;
  /**
   * Disables the node, and every node below it, while `when` holds on the raw values of `reads`: paths from the root
   * of the form, each naming one of its nodes; through an array that holds the node, a `{ key }` segment without a key
   * (`anyElement` of `@yaltaan/rules`) names the item that holds it. A disabled node keeps its raw value and is left
   * out of the submission, as the platform leaves out a disabled control: its group holds `undefined` in its place, its
   * array drops it, and its schema, validator and rules, and those below it, are not asked. It shows neither `dirty`
   * nor `touched`. A rule of an ancestor that still requires it shows its issue on it: nothing is hidden.
   */
  readonly disabled?: Condition;
  /**
   * Hides the node, and every node below it, while `when` holds, read as `disabled` reads its condition: a hidden node
   * is left out of the submission and shows neither `dirty` nor `touched`, as a disabled one, so that a value the user
   * cannot see is neither sent nor checked.
   */
  readonly hidden?: Condition;
  /**
   * Makes the node, and every node below it, read only while `when` holds, read as `disabled` reads its condition: a
   * read-only node is submitted and checked, as the platform submits a read-only control: it shows `dirty` when its
   * value differs from its initial one, and never `touched`.
   */
  readonly readonly?: Condition;
  /**
   * Checks what the node submits, as the application alone can, a server's answer for instance: returns the issues
   * found, their paths from this node, placed as a schema's are, or a promise of them; an empty list when there is
   * none. Called with a signal of its own when a state that needs its answer is read and no run counts, once no schema
   * or rule of this node, of a node below or of an ancestor has placed an issue that is not a warning on it or below,
   * nor a schema has yet to answer, while the node is submitted. A run counts until what the node submits, or the lives
   * of the items that hold the node, change, a schema or a rule places such an issue, or the node leaves the form or
   * the submission; a schema that has yet to answer
   * neither starts nor drops one, so that a write elsewhere asks nothing again, and an item given back by `reset()`
   * asks again. A promise that rejects places
   * `form.validation_failed` on the node, the reason as `cause`, and so does an answer that is not a list of issues, or
   * that throws when read, that answer or the error as `cause`; what it throws at once is thrown by every state that
   * depends on it. A list from a validator or rule can have up to 1,000,000 issues and 1,000,000 path segments in
   * total. Exceeding either limit throws a RangeError on a synchronous read. On a promise it becomes the cause
   * of `form.validation_failed`. A validator must neither read nor write the form's graph.
   * @supplied
   */
  readonly validate?: (raw: Raw, validation: Validation) => readonly Issue[] | PromiseLike<readonly Issue[]>;
  /**
   * Rules across the fields of the node, as `@yaltaan/rules` writes them, their paths from this node, each checked
   * against the description when the form is built: a group's segment names a child, any segment of an array stands
   * for every item, and a path into a field reads the field. Each rule is a node of the graph that reads what the paths
   * it declares submit and nothing else, as `checkRules` would read what the node submits: a node left out is
   * `undefined` there, an item left out is not in its list, and a sub-form left empty is an object unless its group is
   * `optional`. It is checked again only once one of them changes, or the items of an array on its way do, and only
   * when a state that needs it is read; not while its node, or an ancestor, is left out of the submission. Its issues
   * keep their code, placed as a schema's are, after the schema's of the same node, even on a node left out; what
   * `required` gives makes those nodes required. What a rule throws is thrown by every state that depends on it.
   */
  readonly rules?: readonly Rule[];
}

/**
 * The options of a field.
 * @since 0.3
 * @stable
 */
export interface FieldOptions<Raw, Output = Raw> extends NodeSpecOptions<Output, Raw> {
  /**
   * Called with the initial raw value and the raw value, each time either changes while `dirty` is read or watched;
   * true when they are the same, and the field is then not dirty. `equal` of `@yaltaan/core/equal` by default; must be
   * pure, and what it throws is thrown by `dirty`.
   * @supplied
   */
  readonly equals?: (initial: Raw, raw: Raw) => boolean;
}

/**
 * The options of a group.
 * @since 0.3
 * @stable
 */
export interface GroupOptions<Output, Raw = unknown> extends NodeSpecOptions<Output, Raw> {
  /**
   * Leaves the group out of the submission while none of its fields holds anything but a blank (`undefined`, `null`,
   * an empty string or an empty list, as `@yaltaan/rules` reads one), nor any of its arrays an item: a sub-form the
   * user has not started is then absent, as an optional sub-form of a schema, so that a rule finds it blank and its
   * fields are not checked, nor its own rules: a server agrees when it runs them under the same optional node. A field
   * that starts with a value that is not blank, `false` or `0`, keeps it present. Refused on a field or an array.
   */
  readonly optional?: boolean;
}

/**
 * Options that leave a node in the submission whatever its fields hold: neither `disabled` nor `hidden` (nor, for a
 * group, `optional`). Read by `field`, `group` and `array` when their type arguments are written out: these options
 * make the node's read value `Output` in its group's, and any other options, those holding one of them or a variable
 * of a wider type, `Output | undefined`.
 * @since 0.3
 * @stable
 */
export interface Staying {
  readonly disabled?: undefined;
  readonly hidden?: undefined;
}

/**
 * A condition as `field`, `group` and `array` read it when they infer their type arguments: `When`, the type of its
 * `when`, tells them that it was given, so that the node, which may be left out of the submission, reads
 * `Output | undefined` in its group's.
 * @since 0.3
 * @stable
 */
export interface ConditionGiven<When> {
  /** The paths whose values `when` is given. */
  readonly reads: readonly Path[];
  /**
   * Given the value of each path of `reads`, in order, and `undefined` for an absent one.
   * @supplied
   */
  readonly when: When extends Condition['when'] ? When : Condition['when'];
}

/**
 * The options of a field as `field` reads them when it infers its type arguments: `Disabled` and `Hidden` are the
 * types of the `when` of the conditions given, `unknown` for none.
 * @since 0.3
 * @stable
 */
export interface FieldOptionsGiven<Raw, Output, Disabled, Hidden> extends FieldOptions<Raw, Output> {
  /** As `disabled` of `NodeSpecOptions`. */
  readonly disabled?: Condition | ConditionGiven<Disabled>;
  /** As `hidden` of `NodeSpecOptions`. */
  readonly hidden?: Condition | ConditionGiven<Hidden>;
}

/**
 * The options of a group as `group` reads them when it infers its type arguments: `Disabled` and `Hidden` are the
 * types of the `when` of the conditions given, `unknown` for none; `Optional` the type of `optional`, `unknown` when
 * absent.
 * @since 0.3
 * @stable
 */
export interface GroupOptionsGiven<Output, Raw, Disabled, Hidden, Optional> extends GroupOptions<Output, Raw> {
  /** As `disabled` of `NodeSpecOptions`. */
  readonly disabled?: Condition | ConditionGiven<Disabled>;
  /** As `hidden` of `NodeSpecOptions`. */
  readonly hidden?: Condition | ConditionGiven<Hidden>;
  /** As `optional` of `GroupOptions`. */
  readonly optional?: Optional extends boolean ? Optional : boolean;
}

/**
 * The options of an array.
 * @since 0.3
 * @stable
 */
export interface ArrayOptions<Item, Output = Item[], Submitted = Item> extends NodeSpecOptions<Output, Submitted[]> {
  /** The items the array starts with, and gives back on `reset()`, each read as `set` reads one; none by default. */
  readonly initial?: readonly Item[];
  /**
   * The path, in an item's raw value, of its business key, as `each` of `@yaltaan/rules` names it, never blank
   * (`undefined`, `null`, `''` or an empty list) nor the same as another item's: `set` and `reset` keep the item whose
   * value holds the key of each value given, `insert` refuses a key an item holds, and a `{ key }` segment of an issue
   * names the item whose value holds that key, all compared on what the values hold at that time, so that an item
   * whose key field was edited is found by its new key. Keys compare by SameValueZero on their first 16,000 code
   * units, as `@yaltaan/rules` compares them. The key at the end of an item's path stays the form's. Without
   * `identity`, `set` and `reset` keep the items by position, and a `{ key }` segment names an item by the form's key.
   */
  readonly identity?: Path;
  /** The most items the array may hold, 1,000 by default: a write that would hold more throws a `RangeError`. */
  readonly maxLength?: number;
}

/**
 * The options of an array as `array` reads them when it infers its type arguments: `Disabled` and `Hidden` are the
 * types of the `when` of the conditions given, `unknown` for none.
 * @since 0.3
 * @stable
 */
export interface ArrayOptionsGiven<Item, Output, Disabled, Hidden, Submitted = Item> extends ArrayOptions<
  Item,
  Output,
  Submitted
> {
  /** As `disabled` of `NodeSpecOptions`. */
  readonly disabled?: Condition | ConditionGiven<Disabled>;
  /** As `hidden` of `NodeSpecOptions`. */
  readonly hidden?: Condition | ConditionGiven<Hidden>;
}

/**
 * What every node of a form shows: its path, its values and its states, each a node of the form's graph. It writes
 * nothing, so that a node of a text is one of `unknown`: what a component asks for to show any node.
 * @since 0.3
 * @stable
 */
export interface ReadableFormNode<Raw = unknown, Output = unknown> {
  /** The keys from the root of the form to this node, `{ key }` for an item; empty for the root. */
  readonly path: Path;
  /**
   * What the inputs hold: a field's own value, the object of its children's raw values for a group, the list of its
   * items' for an array.
   */
  readonly raw: ReadableNode<Raw>;
  /**
   * The read value: the issues of this node and of its descendants while one of them is not a warning, the node is
   * pending, or it is left out of the submission (with the issues known so far), the parsed value otherwise.
   */
  readonly parsed: ReadableNode<Result<Output, readonly Issue[]>>;
  /**
   * The issues placed on this node by the schemas, validators and rules of the node and of its ancestors, the
   * outermost first, a node's schema or validator before its rules, then those `placeIssues` put on it; none is
   * hidden, on a node left out of the submission either.
   */
  readonly issues: ReadableNode<readonly Issue[]>;
  /** Whether a rule of the node or of an ancestor requires this node, by its `required` on the values it reads. */
  readonly required: ReadableNode<boolean>;
  /**
   * A field compares its raw value with its initial value. A group reports any dirty child. An array compares its
   * length and raw values with its initial list at the same positions, including fields left out of submission.
   * Disabled and hidden nodes never show dirty.
   */
  readonly dirty: ReadableNode<boolean>;
  /**
   * Whether a field was touched since its last reset and is not disabled, hidden or read only; whether a group or an
   * array holds such a field.
   */
  readonly touched: ReadableNode<boolean>;
  /**
   * Whether a schema or validator of this node, an ancestor or a descendant still has to answer.
   */
  readonly pending: ReadableNode<boolean>;
  /** Whether the form was submitted since its last reset: one node, shared by every node of the form. */
  readonly submitted: ReadableNode<boolean>;
  /** Whether the `disabled` condition of this node or of an ancestor holds. */
  readonly disabled: ReadableNode<boolean>;
  /** Whether the `hidden` condition of this node or of an ancestor holds. */
  readonly hidden: ReadableNode<boolean>;
  /** Whether the `readonly` condition of this node or of an ancestor holds. */
  readonly readonly: ReadableNode<boolean>;
}

/**
 * What every node of a form holds: what it shows, and the writes. A write takes the raw values of its own node, so
 * that a node of a text is no node of `unknown`, which a number could be written to.
 * @since 0.3
 * @stable
 */
export interface FormNode<Raw, Output> extends ReadableFormNode<Raw, Output> {
  /**
   * Writes `raw`: a field's raw value; for a group, the own property of `raw` of each child's key, `undefined` when
   * absent; for an array, the elements of `raw`, each to the item that holds its key with `identity`, or by position
   * without, an item built for each other one and the items left removed. Every value is read once, and checked,
   * before any is written, all in one batch.
   * @mutates this
   * @sharing structural
   * @complexity O(n + r + b × d + b × r) (n = nodes at or below this node, and the segments of `identity` read in
   *   each item, r = nodes that the conditions of an item and the rules above it read, those of each rule counted,
   *   walked to refuse a cycle, b = nodes of the items a value builds, d = depth of the tree, each node built holding
   *   its path and following the checks above it), plus the notifications of the graph, in which each ancestor read or
   *   watched composes its raw value again, O(c) each (c = its children).
   *   With `identity`, numeric keys chosen to collide in a `Map` can make key checks quadratic.
   * @throws TypeError when a group, this node or one below, is given anything else than an object, or an array
   *   anything else than an array, or with `identity`, two values the same key or a blank one; nothing written
   * @throws RangeError above an array's `maxLength` or the form's `maxItems` in one input, nothing written
   * @throws what a getter of `raw` throws, nothing written
   * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
   *   the form's graph
   */
  readonly set: (raw: Raw) => void;
  /**
   * Marks every field at or below this node as touched, in one batch.
   * @mutates this
   * @sharing none
   * @complexity O(n) (n = nodes at or below this node), plus the notifications of the graph
   * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
   *   the form's graph
   */
  readonly touch: () => void;
  /**
   * Gives every field at or below this node its initial raw value back and marks it untouched, and every array the
   * items of its last reset, in their order, each given back its own initial value likewise, their raw values then
   * the array's initial list, in one batch; with `raw` other than `undefined`, makes `raw` the initial value first,
   * read as `set` reads it, and the items it leaves the items to give back. On the root, also clears `submitted`.
   * @mutates this
   * @sharing structural
   * @complexity O(n + r + b × d + b × r) (n = nodes at or below this node, and the segments of `identity` read in
   *   each item, r = nodes that the conditions of an item and the rules above it read, those of each rule counted,
   *   walked to refuse a cycle, b = nodes of the items it builds or brings back, d = depth of the tree, each node built
   *   holding its path and following the checks above it), plus O(i × d) (i = nodes of the form that hold issues
   *   `placeIssues` put, each looking for this node above it), plus the notifications of the graph.
   *   With `identity`, numeric keys chosen to collide in a `Map` can make key checks quadratic.
   * @throws TypeError when a group, this node or one below, is given anything else than an object, or an array
   *   anything else than an array, or with `identity`, two values the same key or a blank one; nothing written
   * @throws RangeError above an array's `maxLength` or the form's `maxItems` in one input, nothing written
   * @throws what a getter of `raw` throws, nothing written
   * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
   *   the form's graph
   */
  readonly reset: (raw?: Raw) => void;
}

/**
 * A field of a form.
 * @since 0.3
 * @stable
 */
export interface FieldNode<Raw, Output = Raw> extends FormNode<Raw, Output> {
  readonly kind: 'field';
}

/**
 * A field whatever it holds: what a component that binds an input asks for. The type of the input alone says what it
 * gives, so what it writes is asserted, `as never`, where a `FieldNode` of a known type checks it.
 * @since 0.3
 * @stable
 */
export type AnyFieldNode = ReadableFormNode & Pick<FieldNode<never, unknown>, 'kind' | 'set' | 'touch' | 'reset'>;

/**
 * A group of a form, and its children by key.
 * @since 0.3
 * @stable
 */
export interface GroupNode<C extends Children, Output = OutputOf<C>> extends FormNode<RawOf<C>, Output> {
  readonly kind: 'group';
  readonly children: { readonly [K in keyof C]: NodeOf<C[K]> };
}

/**
 * An array of a form, and its items.
 * @since 0.3
 * @stable
 */
export interface ArrayNode<E extends Spec, Output = OutputOf<E>[]> extends FormNode<RawOf<E>[], Output> {
  readonly kind: 'array';
  /** The items, in order: a new list each time one is inserted, removed or moved, or a write changes them. */
  readonly items: ReadableNode<readonly ItemOf<E>[]>;
  /**
   * Builds an item from `raw`, read as `set` reads it, or, when `raw` is `undefined`, from the initial value of the
   * element, and inserts it at `index`, in one batch: its initial value is that value, so that it is not dirty until it
   * changes.
   * @mutates this
   * @sharing structural
   * @complexity O(n × d + m + r) (n = nodes the item holds, d = depth of the tree, each node holding its path and
   *   following the checks above it, m = items, and the segments of `identity` read in each, r = nodes that the
   *   conditions of the item and the rules above it read, those of each rule counted, walked to refuse a cycle), plus
   *   the notifications of the graph
   * @throws RangeError when `index` is not a whole number from 0 to the number of items, or the array already holds
   *   `maxLength` items; nothing written
   * @throws TypeError when `raw` does not fit the element, as for `set`, or with `identity`, its key is blank or
   *   another item's; nothing written
   * @throws what a getter of `raw` throws, nothing written
   * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
   *   the form's graph
   */
  readonly insert: (index: number, raw?: RawOf<E>) => ItemOf<E>;
  /**
   * Removes `item` from the items, in one batch, and returns whether it was one of them; nothing happens otherwise. The
   * node removed keeps its own states, but no state of the form reads it any longer.
   * @mutates this
   * @sharing structural
   * @complexity O(m + n + r) (m = items, n = nodes the item holds, whose validators stop, r = row projections
   *   reconnected for all rules that read the list), plus the notifications of the graph
   * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
   *   the form's graph
   */
  readonly remove: (item: ItemOf<E>) => boolean;
  /**
   * Moves `item` to `index` among the items, in one batch, and returns whether it was one of them; nothing happens
   * otherwise. Its states, and the issues placed on it, follow it.
   * @mutates this
   * @sharing structural
   * @complexity O(m + r) (m = items, r = row projections reconnected for all rules that read the list), plus the
   *   notifications of the graph
   * @throws RangeError when `index` is not a whole number from 0 to the number of items minus one; nothing written
   * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
   *   the form's graph
   */
  readonly move: (item: ItemOf<E>, index: number) => boolean;
}

/**
 * The root of a form, its graph, and its submission.
 * @since 0.3
 * @stable
 */
export type Form<S extends Spec> = NodeOf<S> & {
  readonly path: readonly [];
  /** The graph of every node of the form: batch writes to it, or build nodes beside them. */
  readonly graph: Graph;
  /**
   * Marks every field as touched and the form as submitted, in one batch, then returns what `parsed` of its root
   * gives. While a check is pending, the result is an error with the issues known so far.
   * Success discards the previous snapshot, as does a root reset. Use `submitWithSnapshot` to take another.
   * @mutates this
   * @sharing structural
   * @complexity O(n) (n = nodes), plus what reading `parsed` computes and the notifications of the graph
   * @throws what reading `parsed` of the root throws
   * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
   *   the form's graph
   */
  readonly submit: () => Result<OutputOf<S>, readonly Issue[]>;
};

/**
 * The options of `createForm`.
 * @since 0.3
 * @stable
 */
export interface FormOptions {
  /** The graph to build the nodes in, so that a batch holds writes to them and to other nodes; a new one by default. */
  readonly graph?: Graph;
  /**
   * The most items one write may read in its value, those of every array counted, nested ones included: 10,000 by
   * default. Past it the write throws a `RangeError`, nothing written, so that a value from outside, a draft or a
   * server answer, cannot build more items than this, whatever the `maxLength` of each array.
   */
  readonly maxItems?: number;
}

/**
 * A failed check before placement. A rejected or unreadable answer carries its reason as `cause`.
 * The relative path is empty. Once placed, the issue has the path of the node that ran the check.
 * @since 0.3
 * @stable
 */
export interface FormIssue extends Issue {
  readonly path: readonly [];
  readonly code: 'form.validation_failed';
}
