// The bridge between Yaltaan and Angular Signal Forms (ARCHITECTURE.md §7.12, ADR 0048): a node of the reactive graph
// as an Angular signal, each state of a node of @yaltaan/form as one, and the rules of @yaltaan/rules as validators of
// Signal Forms. It holds no state of its own: a signal follows its node, and Angular holds what a validator computes.
// Nothing runs on import.
//
// Each rule runs once in its own metadata computation, reading through the fields of the form only the paths the
// rule declares, each down to its first index or `anyElement`, the list then read whole: Angular checks it again only
// once one of those values changes, as it checks a validator an application writes. What the rule requires is a
// metadata of the field the rules stand on, computed once for every field it may name, which each such field compares
// with its own path.
import { computed, DestroyRef, inject, Injector, signal, untracked, type Signal } from '@angular/core';
import {
  applyEach,
  createMetadataKey,
  metadata,
  type MetadataKey,
  REQUIRED,
  validateTree,
  type PathKind,
  type ReadonlyFieldTree,
  type SchemaPath,
  type SchemaPathRules,
  validate,
  type ValidationError,
} from '@angular/forms/signals';
import type { Issue, IssueFormatter } from '@yaltaan/core/issue';
import type { KeySegment, Path } from '@yaltaan/core/path';
import type { ReadableNode } from '@yaltaan/core/reactive';
import type { ReadableFormNode } from '@yaltaan/form';
import type { ElementSegment, Rule } from '@yaltaan/rules';

/**
 * The options of `fromNode` and `signalsOf`.
 * @since 0.3
 * @stable
 */
export interface FromNodeOptions {
  /** The injector whose destruction ends the subscriptions; that of the current injection context by default. */
  readonly injector?: Injector;
}

// Inference sees only the last overload. Even a narrower result can be wrong for the call without arguments.
type Same<A, B> = (<U>() => U extends A ? 1 : 2) extends <U>() => U extends B ? 1 : 2 ? true : false;
type Value<G> = G extends (...args: infer A) => infer T
  ? Same<G, (...args: A) => T> extends true
    ? T
    : unknown
  : never;

/**
 * A signal that follows `node`: its value, computed when the signal is read, and what it throws. Subscribed to the node
 * until the current or supplied injector is destroyed. Destruction stops notifications. A pending read can still
 * compute from the current node. An overloaded getter gives `unknown`.
 * @mutates node
 * @sharing structural
 * @complexity O(1) plus the subscription and the cost of the node on a read
 * @throws Error (NG0203) when called outside an injection context without `injector`
 * @throws what the subscription throws, or what the node throws on a signal read
 * @throws Error (NG0205, NG0911) when the injector, or the component, is already destroyed; nothing subscribed
 * @since 0.3
 * @stable
 * @example const total = fromNode(graph.derived([price], (value) => value * 2)); // in a component's field
 */
export function fromNode<N extends ReadableNode<unknown>>(node: N, options?: FromNodeOptions): Signal<Value<N['get']>>;
export function fromNode<T>(node: ReadableNode<T>, options: FromNodeOptions = {}): Signal<T> {
  const version = signal(0);
  // The end first: a destroyed injector refuses it, before anything is subscribed that nothing would end.
  const lifetime = (options.injector ?? inject(Injector)).get(DestroyRef);
  let stop: (() => void) | undefined;
  lifetime.onDestroy(() => stop?.());
  stop = node.subscribe(() => version.update((count) => count + 1));
  if (lifetime.destroyed) stop();
  return computed(() => {
    version();
    return node.get();
  });
}

/** The states of a node of the form that `signalsOf` turns into signals, the items of an array among them. */
const STATES = [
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
  'items',
] as const;

type State = (typeof STATES)[number];

/**
 * Each state of a node of `@yaltaan/form` as a signal, `items` of an array included; `children` of a group, the same
 * for each child except symbol keys, which the form ignores.
 * @since 0.3
 * @stable
 */
export type NodeSignals<N> = {
  readonly [K in Extract<keyof N, State>]: N[K] extends ReadableNode<unknown> ? Signal<Value<N[K]['get']>> : never;
} & (N extends { readonly children: infer C }
  ? { readonly children: { readonly [K in keyof C as K extends symbol ? never : K]: NodeSignals<C[K]> } }
  : unknown);

/**
 * Each state of `node`, a node of `@yaltaan/form`, as a signal that `fromNode` makes on its first read, shown as the
 * form gives it: `dirty` on a read-only node too, where Angular hides it, and nothing hidden on a node left out of the
 * submission. The lazy properties cannot be replaced. A group's children are made on the first read of `children`.
 * An array's `items` signals the item nodes. Call `signalsOf` on each in turn. Each subscription ends with the
 * injector of the call, which is captured then, so that a template may read a state for the first time. Each call
 * subscribes anew, until that injector is destroyed: call it once per node, in a constructor or a field initializer,
 * an item's in the component of its row, so that a row removed takes its subscriptions with it; views made in a
 * `computed` over `items` would pile up the subscriptions of every item ever shown.
 * @mutates node
 * @sharing structural
 * @complexity O(1), and O(c) on the first read of `children` (c = children of the group)
 * @throws what a state subscription or signal read throws, including an injector destroyed before the first read
 * @throws Error (NG0203) when called outside an injection context without `injector`
 * @since 0.3
 * @stable
 * @example const email = signalsOf(form.children.email); // email.issues(), email.dirty() in the template
 */
export function signalsOf<N extends ReadableFormNode>(node: N, options: FromNodeOptions = {}): NodeSignals<N> {
  const context = { injector: options.injector ?? inject(Injector) };
  const view = {};
  const lazy = (name: string, make: () => unknown): void => {
    let value: unknown;
    Object.defineProperty(view, name, { enumerable: true, get: () => (value ??= make()) });
  };
  for (const name of STATES) {
    if (name in node) {
      lazy(name, () => fromNode((node as unknown as Readonly<Record<string, ReadableNode<unknown>>>)[name]!, context));
    }
  }
  if ('children' in node) {
    const children = node.children as Readonly<Record<string, ReadableFormNode>>;
    lazy('children', () =>
      Object.fromEntries(Object.entries(children).map(([key, child]) => [key, signalsOf(child, context)])),
    );
  }
  return view as NodeSignals<N>;
}

/**
 * The options of `validateRules`.
 * @since 0.3
 * @stable
 */
export interface ValidateRulesOptions {
  /**
   * Builds the message of the error of an issue; the issue's code by default, as `refine` of `@yaltaan/rules` does.
   * Called once per retained error, when Angular computes the errors.
   * @supplied
   */
  readonly format?: IssueFormatter;
  /**
   * The current index of the element a `{ key }` names, in the list at `parent`, from the values the rule read: for a
   * rule of the application whose keys come without an `index`, on which an error stops at the list that holds the
   * element otherwise, and a field so named is not marked as required. Called for each `{ key }` of each issue and
   * required path, up to some thousands of times a check on a list a user fills: a search through the list makes the
   * check quadratic, where a map of the keys built once per list does not.
   * @supplied
   */
  readonly resolveKey?: (segment: KeySegment, parent: Path, values: unknown) => number | undefined;
}

// A field of the form, read by key; a path of the schema being defined, of any kind; an issue on its way to a field.
interface Tree {
  (): { value: () => unknown };
  readonly [key: PropertyKey]: unknown;
}
type AnyPath = SchemaPath<unknown, SchemaPathRules.Supported, PathKind>;
type Error = ValidationError.WithOptionalFieldTree;
type Key<T> = MetadataKey<Signal<T | undefined>, T, T | undefined>;
interface Found {
  readonly kind: string;
  readonly message: string;
  readonly keys: readonly PropertyKey[];
}

// The deepest field on the way of `keys`, and how many keys it took: a field is a function, which `length` of a list
// is not. Angular builds no field for a key whose value is `undefined`, nor under a value that is no object; once it
// becomes one, it builds them only where logic stands below, or a field there is asked for.
function walk(tree: Tree, keys: readonly PropertyKey[]): readonly [Tree, number] {
  let taken = 0;
  for (; taken < keys.length; taken += 1) {
    const next = tree[keys[taken]!];
    if (typeof next !== 'function') {
      break;
    }
    tree = next as Tree;
  }
  return [tree, taken];
}

// What a rule reads, from the field it stands on: each declared path down to its first index or `anyElement`, a path
// under another one left to it, so that the values hold only what the rule declares and no value read is written into.
function pointsOf(reads: readonly Path[]): readonly (readonly string[])[] {
  const named = new Map<string, string[]>();
  for (const path of reads) {
    const keys: string[] = [];
    for (const key of path) {
      if (typeof key !== 'string') break;
      keys.push(key);
    }
    named.set(JSON.stringify(keys), keys);
  }
  return [...named.values()].filter(
    (keys) => !keys.some((_, length) => named.has(JSON.stringify(keys.slice(0, length)))),
  );
}

// The values a rule reads at these points: each from the deepest field on its way. Past it, under an object, the value
// is absent, and a field that appears is seen through the children Angular holds, which it builds once one is asked
// for, so that nothing depends on the whole object; under a list, `null` or a primitive, which hold no field Angular
// builds as they change, the value is read, and then its own keys, such as the length of a list.
function reader(points: readonly (readonly string[])[]): (tree: Tree) => unknown {
  return (tree) => {
    const values: Record<string, unknown> = Object.create(null);
    for (const keys of points) {
      const [field, taken] = walk(tree, keys);
      const above = taken < keys.length && untracked(field().value);
      let value = above && typeof above === 'object' && !Array.isArray(above) ? undefined : field().value();
      for (let index = taken; index < keys.length && value !== undefined; index += 1) {
        value =
          value && typeof value === 'object' && Object.hasOwn(value, keys[index]!)
            ? (value as Record<string, unknown>)[keys[index]!]
            : undefined;
      }
      if (!keys.length) {
        return value;
      }
      let parent = values;
      for (let index = 0; index < keys.length - 1; index += 1) {
        parent = (parent[keys[index]!] ??= Object.create(null)) as Record<string, unknown>;
      }
      parent[keys[keys.length - 1]!] = value;
    }
    return values;
  };
}

type Resolve = NonNullable<ValidateRulesOptions['resolveKey']>;

// The keys of `path` in the form, each `{ key }` replaced by the index `resolveKey` gives: stops before one it does not
// resolve.
function keysOf(path: Path, values: unknown, resolveKey: Resolve | undefined): PropertyKey[] {
  const keys: PropertyKey[] = [];
  for (const segment of path) {
    if (typeof segment !== 'object' && typeof segment !== 'function') {
      keys.push(segment);
    } else {
      // Only a resolver needs the prefix copy, whose cost grows with depth.
      const key = resolveKey
        ? resolveKey(segment, path.slice(0, keys.length), values)
        : (segment as Partial<ElementSegment>).index;
      if (key === undefined || key === -1) break;
      if (!Number.isSafeInteger(key) || key < 0) throw new TypeError(`not an index: ${String(key)}`);
      keys.push(key);
    }
  }
  return keys;
}

// A path's keys, every index or element of a list as one: how the keys of a field are matched with a target.
const shapeOf = (keys: readonly unknown[]): string =>
  JSON.stringify(keys.map((key) => (typeof key === 'string' ? key : 0)));

// Applies `apply` to the fields `target` names under `path`, an index or `anyElement` standing for every item.
function onTarget(path: AnyPath, target: Path, from: number, apply: (path: AnyPath) => void): void {
  for (let index = from; index < target.length; index += 1) {
    const segment = target[index];
    if (typeof segment !== 'string') {
      applyEach(path as SchemaPath<readonly unknown[]>, (item) => onTarget(item, target, index + 1, apply));
      return;
    }
    path = (path as unknown as Readonly<Record<string, AnyPath>>)[segment]!;
  }
  apply(path);
}

/**
 * The rules, in the schema function of Signal Forms' `form`, on the value at `path`: their issues but warnings, each an
 * error of kind its code, placed on the field its path names, by a validator of that field when a target of the rule
 * names it, otherwise as a tree error at `path` on the deepest field that exists on the way; the fields that `required`
 * of a rule names marked as required, which adds no error of Angular's (the rule's issue says what is missing), where a
 * target of the rule names them, `anyElement` or an index standing for each item: Angular marks only a field named when
 * the schema is defined, so that a field a rule requires under a target, not at one, is not marked. A rule reads, and
 * is checked again for, only the values its `reads` declare, each down to its first index or `anyElement`, the list
 * then read whole; a field built or removed on the way of one of its issues places it again, without checking. It reads
 * what Angular holds, hidden and disabled fields included, whose errors Angular does not show. Up to 1,000 errors per
 * rule, then `rules.too_many_issues`, as `checkRules` gives. Angular lists the errors of a field's validators in the
 * order the schema function adds them, then the tree errors.
 * @mutates path
 * @sharing none
 * @complexity O(r × d) to define for fixed path depth and key length (r = rules, d = paths per rule). A check costs
 *   that of the rule, a scan of its issue list through the first excess error, O(d) reads and
 *   O(k) (k = segments of its issues and required paths), a call of `resolveKey` for each that is a `{ key }`, with
 *   a copy of the path before it; then a lookup per field a target names, and for each field below `path` a filter
 *   of the issues left as tree errors
 * @throws TypeError when `rules` is not an array of rules
 * @throws RangeError for a rule returning an invalid issue count or over 1,000,000 issues
 * @throws Error when called outside a schema function of Signal Forms
 * @throws what a rule, `format` or `resolveKey` throws, unchanged, when Angular computes the errors or the required
 *   fields; TypeError when `resolveKey` returns something else than an index, -1 or undefined
 * @since 0.3
 * @stable
 * @example form(model, (path) => validateRules(path, [allOrNone([['number'], ['signedOn']])]), { injector })
 */
export function validateRules<TValue, TPathKind extends PathKind = PathKind.Root>(
  path: SchemaPath<TValue, SchemaPathRules.Supported, TPathKind>,
  rules: readonly Rule[],
  options: ValidateRulesOptions = {},
): void {
  if (!Array.isArray(rules)) throw new TypeError('not an array of rules');
  const { format = (issue: Issue) => issue.code, resolveKey } = options;
  const gathered: Key<readonly [Map<string, Map<unknown, ValidationError[]>>, readonly Error[]]>[] = [];
  for (const rule of rules as readonly Rule[]) {
    const { check, required, reads } = rule;
    if (typeof check !== 'function') throw new TypeError('not an array of rules');
    const read = reader(pointsOf(reads));
    // The check in a computation of its own, its errors placed in another: a field built or removed on the way of an
    // issue places it again, and checks nothing.
    const issuesOf = createMetadataKey<readonly Found[]>();
    metadata(path, issuesOf, ({ fieldTree }) => {
      const values = read(fieldTree as unknown as Tree);
      // Each Angular validator asks just one rule. Keep the error limit of checkRules without retaining warnings.
      const list = Reflect.apply(check, rule, [values]);
      const length = list.length;
      if (!Number.isInteger(length) || length < 0 || length > 1_000_000) {
        throw new RangeError(`issues: 0..1000000, got ${typeof length === 'number' ? length : typeof length}`);
      }
      const errors: Issue[] = [];
      for (let i = 0; i < length; i++) {
        const { code, path, params, severity, cause } = list[i]!;
        const issue: { -readonly [K in keyof Issue]: Issue[K] } = { code, path };
        // Planted on `Object.prototype`, a severity says nothing: it would let every error through.
        if (severity !== ({} as Issue).severity) {
          if (severity === 'warning') continue;
          issue.severity = severity!;
        }
        if (errors.length === 1000) {
          errors.push({ code: 'rules.too_many_issues', path: [], params: { maximum: 1000 } });
          break;
        }
        if (params !== undefined) issue.params = params;
        if (cause !== undefined) issue.cause = cause;
        errors.push(issue);
      }
      return errors.map((issue) => ({
        kind: issue.code,
        message: format(issue),
        keys: keysOf(issue.path, values, resolveKey),
      }));
    });
    // The targets of the rule by their shape, each with the errors placed on its fields, by field: a field a target
    // names reads its own in a table built once per check, so that a check costs Angular one lookup per field, not a
    // filter of every error. A target that names an item by a string such as "0" has none: Angular applies no logic
    // of a key to an item, and its errors stay tree errors.
    const paths: Path[] = [];
    const targets = new Map<string, Path>();
    for (const original of rule.targets) {
      const target = [...original];
      paths.push(target);
      if (!target.some((key: unknown) => typeof key === 'string' && String(+key) === key)) {
        targets.set(shapeOf(target), target);
      }
    }
    const errorsOf = createMetadataKey<readonly [Map<string, Map<unknown, ValidationError[]>>, readonly Error[]]>();
    gathered.push(errorsOf);
    metadata(path, errorsOf, ({ fieldTree, state }) => {
      const table = new Map<string, Map<unknown, ValidationError[]>>();
      for (const shape of targets.keys()) table.set(shape, new Map());
      const rest: Error[] = [];
      for (const { kind, message, keys } of state.metadata(issuesOf)?.() ?? []) {
        const [field, taken] = walk(fieldTree as unknown as Tree, keys);
        const fields = table.get(shapeOf(keys));
        // No logic need stand below the field it stops at: its value, read, places the issue again once it changes.
        if (taken < keys.length) {
          field().value();
        } else if (fields) {
          let list = fields.get(field);
          if (!list) {
            fields.set(field, (list = []));
          }
          list.push({ kind, message });
          continue;
        }
        rest.push({ kind, message, fieldTree: field as unknown as ReadonlyFieldTree<unknown> });
      }
      return [table, rest];
    });
    for (const [shape, target] of targets) {
      onTarget(path as unknown as AnyPath, target, 0, (at) =>
        validate(at, ({ fieldTree, stateOf }) => stateOf(path).metadata(errorsOf)?.()?.[0].get(shape)?.get(fieldTree)),
      );
    }
    if (required !== undefined) {
      const named = createMetadataKey<ReadonlySet<string>>();
      metadata(path, named, ({ fieldTree }) => {
        const values = read(fieldTree as unknown as Tree);
        const found = new Set<string>();
        for (const where of Reflect.apply(required, rule, [values])) {
          const keys = keysOf(where, values, resolveKey);
          if (keys.length === where.length) {
            found.add(JSON.stringify(keys.map(String)));
          }
        }
        return found;
      });
      for (const target of paths) {
        onTarget(path as unknown as AnyPath, target, 0, (at) =>
          metadata(at, REQUIRED, ({ pathKeys, stateOf }) => {
            const keys = pathKeys();
            const own = JSON.stringify(keys.slice(keys.length - target.length));
            return stateOf(path).metadata(named)?.()?.has(own) ?? false;
          }),
        );
      }
    }
  }
  validateTree(path, ({ state }) => gathered.flatMap((errorsOf) => state.metadata(errorsOf)?.()?.[1] ?? []));
}

export { bindField, type BindFieldOptions } from './field.ts';
// What the exports give of other packages, named for applications that cannot reach these (ADR 0135).
export type { Issue, IssueFormatter, IssueSeverity } from '@yaltaan/core/issue';
export type { KeySegment, PathSegment } from '@yaltaan/core/path';
export type { Err, Ok, Result } from '@yaltaan/core/result';
