// A built-in rule reads its declared paths through own keys. Conditions see blanks, field predicates do not.
// Each list walk captures its length once. Recursion follows the rules, never the shape of the input.
import { toStandardIssue, type Issue, type ToStandardIssueOptions } from '@yaltaan/core/issue';
import type { KeySegment, Path } from '@yaltaan/core/path';
import type { StandardResult, StandardSchema } from '@yaltaan/schema';
import { type Description, type Requirement, overlaps } from './diagnostics.ts';
import { traced, type Origins } from './traced.ts';

export { ruleCycle, type Requirement } from './diagnostics.ts';
// What the exports give of other packages, named for applications that cannot reach these (ADR 0135).
export type { Issue, IssueSeverity, StandardIssue, StandardPathSegment } from '@yaltaan/core/issue';
export type { KeySegment, PathSegment } from '@yaltaan/core/path';
export type { StandardOptions, StandardProps, StandardResult, StandardSchema, StandardTypes } from '@yaltaan/schema';

/**
 * In a path a rule declares, every element of the list before it: `['contacts', anyElement, 'email']`.
 * @since 0.2
 * @stable
 */
export const anyElement: KeySegment = { key: undefined };

/**
 * How a path of `unique` or `each` names an element whose `identity` holds a key: by that key, which follows it when
 * the list is reordered, and by where it stood in the list the rule read, for a form engine that reaches the elements
 * by their index. Read `index` with those values only: another list may hold another element there.
 * @since 0.3
 * @stable
 */
export interface ElementSegment extends KeySegment {
  readonly index: number;
}

/**
 * A failure reported by a built-in rule. Two codes signal that a check reached its limit.
 * A minor release may add a code or an optional parameter. It cannot remove or rename an existing code or
 * parameter or change its meaning. Handle new codes with a default branch.
 *
 * - `rules.required_if`: the condition holds, and this field is blank;
 * - `rules.all_or_none`: another field of the group is filled, and this one is blank;
 * - `rules.at_least`, `rules.exactly`: `count` of the fields or elements count, under `minimum` or not `expected`;
 * - `rules.at_most`: more fields or elements count than the maximum;
 * - `rules.aggregate`: the folded value fails its check;
 * - `rules.mutually_exclusive`: another field of the group is filled, and so is this one;
 * - `rules.unique`: another element of the list has the same key;
 * - `rules.ordered`: the end comes first, ties in strict mode or cannot be compared with the start;
 * - `rules.too_large`: the list has more than `maximum` elements, none of them read;
 * - `rules.too_many_issues`: the next error after `maximum` becomes this final marker at the root.
 * @since 0.2
 * @stable
 */
export type RuleIssue =
  | { readonly code: 'rules.required_if'; readonly path: Path }
  | { readonly code: 'rules.all_or_none'; readonly path: Path }
  | { readonly code: 'rules.aggregate'; readonly path: Path }
  | {
      readonly code: 'rules.at_most';
      readonly path: Path;
      readonly params: { readonly maximum: number; readonly count: number };
    }
  | {
      readonly code: 'rules.at_least';
      readonly path: Path;
      readonly params: { readonly minimum: number; readonly count: number };
    }
  | {
      readonly code: 'rules.exactly';
      readonly path: Path;
      readonly params: { readonly expected: number; readonly count: number };
    }
  | { readonly code: 'rules.mutually_exclusive'; readonly path: Path }
  | { readonly code: 'rules.unique'; readonly path: Path }
  | { readonly code: 'rules.ordered'; readonly path: Path }
  | { readonly code: 'rules.too_large'; readonly path: Path; readonly params: { readonly maximum: number } }
  | { readonly code: 'rules.too_many_issues'; readonly path: Path; readonly params: { readonly maximum: number } };

/**
 * A stateless check across fields, its declared reads and its targets. Test an application rule with
 * `assertDeclaredReads` on inputs that exercise each branch.
 * @since 0.2
 * @stable
 */
export interface Rule {
  /** Identifier for `explainRequired`. A built-in that can require a field uses its issue code. */
  readonly name?: string;
  /** What the rule reads. A path covers what is under it; `anyElement` stands for every element of a list. */
  readonly reads: readonly Path[];
  /** Where the rule can place an issue, `rules.too_many_issues` aside; `anyElement` as in `reads`. */
  readonly targets: readonly Path[];
  /**
   * Report issues on declared targets, except for the overflow marker at the root. Return an empty list when
   * the rule holds. Leave the values unchanged.
   * @pure
   * @sharing structural
   * @complexity O(k) for a rule of this package (k = what its function states), plus the cost of its callbacks
   * @throws what a callback or getter throws, unchanged
   * @throws RangeError for an invalid issue count or path length in a composition
   */
  readonly check: (values: unknown) => readonly Issue[];
  /**
   * The fields the rule needs, filled or not: it can hold with this one filled, and cannot with it blank, whatever
   * becomes of the fields still blank. A blank one gets an issue unless a limit ends the check. Omit to require none.
   * @pure
   * @sharing structural
   * @complexity O(k) for a rule of this package (k = what its function states), plus the cost of its callbacks
   * @throws what a callback or getter throws, unchanged
   */
  readonly required?: (values: unknown) => readonly Path[];
}

// Enough for any form a person fills in, as in `@yaltaan/schema`; a body built to fail costs a few hundred kilobytes.
const MAX_ISSUES = 1000;
const MAX_ELEMENTS = 1_000_000;
// V8 hashes a longer string by its length alone: same-length keys would all collide in a Map, and 34 MB of JSON would
// take seconds. Two keys that share this many code units are the same key.
const MAX_KEY_LENGTH = 16_000;

// A bad argument is a bug in the calling code, seen when the rule is built, never when a user fills in the form.
function refuse(what: string): never {
  throw new TypeError(`not ${what}`);
}

function checkFunction(value: unknown): void {
  if (typeof value !== 'function') {
    refuse('a function');
  }
}

// A path of names and indexes, kept whole: a later write to the array given changes nothing, and an issue can share it.
function checkPath(path: Path): Path {
  const copy: unknown[] = Array.isArray(path) ? [...path] : [undefined];
  if (copy.some((key) => typeof key !== 'number' && typeof key !== 'symbol' && typeof key !== 'string')) {
    refuse('a path of names and indexes');
  }
  return Object.freeze(copy as Path);
}

function checkPaths(paths: readonly Path[], fewest = 1): readonly Path[] {
  const copy = Array.isArray(paths) ? Array.from(paths, checkPath) : [];
  if (copy.length < fewest) refuse(`${fewest} path(s) or more`);
  return Object.freeze(copy);
}

// Capture the members checked at construction. Preserve the receiver of application methods and the metadata of
// the functions whose checks and derivations we own.
function checkRule(rule: Rule): Rule {
  const { check, required, reads, targets, name } = rule ?? {};
  checkFunction(check);
  if (required !== undefined) checkFunction(required);
  if (!Array.isArray(reads) || !Array.isArray(targets)) refuse('a rule, with its reads and targets');
  const bind = <T extends (values: unknown) => unknown>(fn: T): T => Function.prototype.call.bind(fn, rule) as T;
  const copy: Rule = {
    reads,
    targets,
    check: composed?.has(check) ? check : bind(check),
    ...(required && { required: derivations?.has(required) ? required : bind(required) }),
    ...(name !== undefined && { name }),
  };
  const info = description(rule);
  return info ? described(copy, info) : copy;
}

function checkRuleList(rules: readonly Rule[]): readonly Rule[] {
  if (!Array.isArray(rules)) refuse('an array of rules');
  return Array.from(rules, checkRule);
}

function own(value: unknown, key: PropertyKey): unknown {
  return typeof value === 'object' && value && Object.hasOwn(value, key)
    ? (value as Record<PropertyKey, unknown>)[key]
    : undefined;
}

function readPath(values: unknown, path: Path): unknown {
  for (let i = 0; i < path.length; i++) values = own(values, path[i] as PropertyKey);
  return values;
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
}

function size(length: number, unit = 'issues'): number {
  if (!Number.isInteger(length) || length < 0 || length > MAX_ELEMENTS) {
    throw new RangeError(`${unit} 0..${MAX_ELEMENTS}, received ${typeof length === 'number' ? length : typeof length}`);
  }
  return length;
}

type Copy = { -readonly [K in keyof Issue]: Issue[K] };

// Key by the check itself. A replacement on the same rule must still cross the application boundary.
type Merge = (values: unknown, found: Found) => boolean;
let composed: WeakMap<Rule['check'], Merge> | undefined;

function compose(run: (values: unknown) => Found): Rule['check'] {
  const check: Rule['check'] = (values) => run(values).issues;
  (composed ??= new WeakMap()).set(check, (values, found) => {
    const { issues, errors } = run(values);
    // Keep the limits local to each check. Only replay the issues when a limit can cut the list short.
    if (found.issues.length + issues.length > MAX_ISSUES) return issues.every((issue) => add(found, issue, true));
    found.issues.push(...issues);
    found.errors += errors;
    return true;
  });
  return check;
}

// What a check holds so far. Errors have a limit, which ends the walk; a warning blocks nothing, so it neither counts
// toward it nor ends a walk, which would hide an error behind it: the first `MAX_ISSUES` are kept, the rest dropped.
interface Found {
  readonly issues: Issue[];
  errors: number;
}

function overflow(issues: Issue[]): false {
  issues.push({ code: 'rules.too_many_issues', path: [], params: { maximum: MAX_ISSUES } } satisfies RuleIssue);
  return false;
}

// What `source` says of itself. The same value planted on `Object.prototype` is not its word: a severity would turn
// every error into a warning, and an `at` would count another field than the element.
function said<T extends object, K extends keyof T>(source: T, key: K): T[K] | undefined {
  const value = source[key];
  return value === ({} as T)[key] ? undefined : value;
}

// The field of an element that a source reads, the element itself without one.
function fieldOf(source: { readonly at?: Path }): Path {
  const at = said(source, 'at');
  return at === undefined ? [] : checkPath(at);
}

// False once the errors are full, the last issue saying so. The caller stops there.
function add(found: Found, issue: Copy, fresh?: boolean): boolean {
  const { issues } = found;
  const { code, path, params, cause } = issue;
  const severity = said(issue, 'severity');
  if (severity === 'warning') {
    if (issues.length - found.errors >= MAX_ISSUES) return true;
  } else if (found.errors++ === MAX_ISSUES) {
    return overflow(issues);
  }
  if (!fresh) {
    issue = { code, path };
    if (params !== undefined) issue.params = params;
    if (severity !== undefined) issue.severity = severity;
    if (cause !== undefined) issue.cause = cause;
  }
  issues.push(issue);
  return true;
}

// A non-array has no elements. Each walk takes the numeric length once, even if a proxy gives a coercible object.
function elementsAt(values: unknown, path: Path): readonly unknown[] {
  const list = readPath(values, path);
  return Array.isArray(list) ? list : [];
}

function tooLarge(path: Path): readonly RuleIssue[] {
  return [{ code: 'rules.too_large', path, params: { maximum: MAX_ELEMENTS } }];
}

// The segment of an element in a path: its stable key when it has one, so that an issue follows it when the list is
// reordered, with its index, and otherwise its index alone.
function segmentOf(key: unknown, index: number): number | ElementSegment {
  return isBlank(key) ? index : { key, index };
}

let detail: symbol | undefined;

function description(rule: Rule): Description | undefined {
  return detail && Object.hasOwn(rule, detail) ? (rule as Rule & Record<symbol, Description>)[detail] : undefined;
}

type Derivation = (values: unknown, read: typeof readPath) => readonly Path[];
let derivations: WeakMap<NonNullable<Rule['required']>, Derivation> | undefined;

// A copy with a different check must not inherit the original walk through a spread.
function described(rule: Rule, value: Description): Rule {
  return Object.defineProperty(rule, (detail ??= Symbol()), { value });
}

// Attach the derivation to the function it explains. Only the diagnostic supplies a reader that records evidence.
function leaf(
  name: string,
  reads: readonly Path[],
  targets: readonly Path[],
  check: Rule['check'],
  derive: Derivation,
): Rule {
  const required = (values: unknown): readonly Path[] => derive(values, readPath);
  (derivations ??= new WeakMap()).set(required, derive);
  return { name, reads, targets, check, required };
}

// A rule over a group of fields: `marked` says which get an issue, and `required` which the values require.
function overFields(
  paths: readonly Path[],
  code: RuleIssue['code'],
  marked: (filled: readonly Path[], blank: readonly Path[]) => readonly Path[],
  required: (filled: readonly Path[], blank: readonly Path[]) => readonly Path[],
  issueAt: (path: Path, count: number) => RuleIssue = (path) => ({ code, path }) as RuleIssue,
): Rule {
  const split = <T>(values: unknown, read: typeof readPath, decide: (filled: Path[], blank: Path[]) => T): T => {
    const filled: Path[] = [];
    const blank: Path[] = [];
    for (const path of paths) (isBlank(read(values, path)) ? blank : filled).push(path);
    return decide(filled, blank);
  };
  const issues = (filled: Path[], blank: Path[]): RuleIssue[] =>
    marked(filled, blank).map((path) => issueAt(path, filled.length));
  return leaf(
    code,
    paths,
    paths,
    (values) => split(values, readPath, issues),
    (values, read) => split(values, read, required),
  );
}

/**
 * What a rule's condition reads, and what it says of those values.
 * @since 0.2
 * @stable
 */
export interface Condition {
  /** The paths whose values `when` is given. */
  readonly reads: readonly Path[];
  /**
   * Given the value of each path of `reads`, in order, and `undefined` for an absent one; called once per check.
   * @supplied
   */
  readonly when: (this: void, ...values: readonly unknown[]) => boolean;
}

/**
 * `paths` are required while the condition holds: a blank one gets `rules.required_if`. Blank is `undefined`, `null`,
 * an empty string or an empty array; `0` and `false` are values.
 * @pure
 * @sharing structural
 * @complexity O(k) (k = number of paths and reads, each of its own length), plus the cost of `when`
 * @throws TypeError for empty reads or targets, an invalid path or a missing or non-callable condition
 * @throws what `when` or a getter throws, unchanged
 * @since 0.2
 * @stable
 * @example
 * const rule = requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['siren']]);
 * rule.check({ country: 'FR' }) // [{ code: 'rules.required_if', path: ['siren'] }]
 */
export function requiredIf(condition: Condition, paths: readonly Path[]): Rule {
  const { reads, when } = condition;
  const from = checkPaths(reads);
  const targets = checkPaths(paths);
  checkFunction(when);
  const required = (values: unknown, read = readPath): readonly Path[] =>
    when(...from.map((path) => read(values, path))) ? targets : [];
  return leaf(
    'rules.required_if',
    [...from, ...targets],
    targets,
    (values) => {
      const issues: RuleIssue[] = [];
      for (const path of required(values)) {
        if (isBlank(readPath(values, path))) issues.push({ code: 'rules.required_if', path });
      }
      return issues;
    },
    required,
  );
}

/**
 * Fields given together or not at all: when some are filled, each blank one gets `rules.all_or_none`. A field is
 * required once another one is filled, and stays so when it is filled too.
 * @pure
 * @sharing structural
 * @complexity O(k) (k = number of paths, each of its own length)
 * @throws TypeError when there are fewer than two paths, or a path is not an array of names and indexes
 * @throws what a getter or iterator throws, unchanged
 * @since 0.2
 * @stable
 * @example allOrNone([['number'], ['signedOn']]).check({ number: 'C-1' }) // an issue at ['signedOn']
 */
export function allOrNone(paths: readonly Path[]): Rule {
  const group = checkPaths(paths, 2);
  const missing = (filled: readonly Path[], blank: readonly Path[]): readonly Path[] => (filled.length ? blank : []);
  // The only one filled can still be cleared: each other one is needed, and it too once another is filled.
  return overFields(group, 'rules.all_or_none', missing, (filled, blank) =>
    filled.length > 1 ? group : missing(filled, blank),
  );
}

/**
 * At most one field of a group is filled: when two or more are, each filled one gets `rules.mutually_exclusive`.
 * @pure
 * @sharing structural
 * @complexity O(k) (k = number of paths, each of its own length)
 * @throws TypeError when there are fewer than two paths, or a path is not an array of names and indexes
 * @throws what a getter or iterator throws, unchanged
 * @since 0.2
 * @stable
 * @example mutuallyExclusive([['a'], ['b']]).check({ a: 1, b: 2 }) // an issue at ['a'] and one at ['b']
 */
export function mutuallyExclusive(paths: readonly Path[]): Rule {
  return overFields(
    checkPaths(paths, 2),
    'rules.mutually_exclusive',
    (filled) => (filled.length > 1 ? filled : []),
    () => [],
  );
}

/**
 * The elements of a list that count: those whose value at `at`, the element itself without it, is not blank and passes
 * `where`. A callback never meets a blank value, and the rule declares what it reads.
 * @since 0.2
 * @stable
 */
export interface ListSource {
  readonly list: Path;
  readonly at?: Path;
  /**
   * Whether this value counts; every value that is not blank without it. Called once per element whose value is not
   * blank.
   * @supplied
   */
  readonly where?: (this: void, value: unknown) => boolean;
}

// A count reports the bound and what it counted.
function counted(
  n: number,
  source: readonly Path[] | ListSource,
  code: 'rules.at_least' | 'rules.exactly' | 'rules.at_most',
  param: 'minimum' | 'expected' | 'maximum',
  holds: (count: number) => boolean,
): Rule {
  if (!Number.isSafeInteger(n) || n < 0) {
    refuse('a whole number from 0');
  }
  const issueAt = (path: Path, count: number): RuleIssue =>
    ({ code, path, params: { [param]: n, count } }) as RuleIssue;
  if (Array.isArray(source)) {
    const paths = checkPaths(source as readonly Path[], n || 1);
    return overFields(
      paths,
      code,
      (filled, blank) => (holds(filled.length) ? [] : filled.length < n ? blank : filled),
      () => (n === paths.length && !holds(n - 1) ? paths : []),
      issueAt,
    );
  }
  const { list, where } = source as ListSource;
  const path = checkPath(list);
  const field = fieldOf(source as ListSource);
  if (where !== undefined) checkFunction(where);
  return leaf(
    code,
    [[...path, anyElement, ...field]],
    [path],
    (values) => {
      const elements = elementsAt(values, path);
      const length = +elements.length;
      if (length > MAX_ELEMENTS) return tooLarge(path);
      let count = 0;
      for (let index = 0; index < length; index++) {
        const value = readPath(own(elements, index), field);
        if (!isBlank(value) && (!where || where(value))) count++;
      }
      return holds(count) ? [] : [issueAt(path, count)];
    },
    () => (holds(0) ? [] : [path]),
  );
}

/**
 * At least `n` of these fields are filled, each blank one getting `rules.at_least`; or at least `n` elements of a list
 * count, the list getting the issue. Every field is required when `n` is their number, and the list from 1 on.
 * Monotonic: filling one more field, or adding an element that counts, never creates an issue, but for a list that
 * passes the limit of 1,000,000 elements.
 * @pure
 * @sharing structural
 * @complexity O(k) (k = number of paths, each of its own length), or O(e) (e = number of elements, each read by its own
 *   path) times the cost of `where`
 * @throws TypeError unless `n` is a nonnegative safe integer, a field group has at least one and at least `n` paths,
 *   paths contain only names and indexes, and any supplied predicate is callable
 * @throws what `where` or a getter throws, unchanged
 * @since 0.2
 * @stable
 * @example atLeast(1, [['phone'], ['email']]).check({}) // an issue at ['phone'] and one at ['email']
 */
export function atLeast(n: number, source: readonly Path[] | ListSource): Rule {
  return counted(n, source, 'rules.at_least', 'minimum', (count) => count >= n);
}

/**
 * At most `n` fields or list elements count. Over the limit every filled field or the list gets `rules.at_most`.
 * @pure
 * @sharing structural
 * @complexity O(k) (k = paths, each of its own length), or O(e) (e = elements) times the cost of the path and predicate
 * @throws TypeError unless `n` is a nonnegative safe integer, a field group has at least one and at least `n` paths,
 *   paths contain only names and indexes, and any supplied predicate is callable
 * @throws what a getter or predicate throws, unchanged
 * @since 0.3
 * @stable
 * @example atMost(1, [['phone'], ['email']]).check({ phone: '1', email: 'a' })
 */
export function atMost(n: number, source: readonly Path[] | ListSource): Rule {
  return counted(n, source, 'rules.at_most', 'maximum', (count) => count <= n);
}

/**
 * How to fold the nonblank values at a path in a list. The element itself is the default.
 * @since 0.3
 * @stable
 */
export interface AggregateOptions<T> {
  readonly at?: Path;
  readonly initial: T;
  /**
   * Called in index order for each nonblank value. Leave both arguments unchanged.
   * @supplied
   */
  readonly reduce: (this: void, accumulator: T, value: unknown) => T;
  /**
   * Called once after the fold, with the initial value if nothing contributed. Skipped on an oversized list.
   * @supplied
   */
  readonly check: (this: void, result: T) => boolean;
}

/**
 * Fold a list from left to right. A failed check gives the list one `rules.aggregate`. A missing list is empty.
 * @pure
 * @sharing structural
 * @complexity O(e) (e = elements, each read by its own path), times the cost of the reducer, plus the final check
 * @throws TypeError for an invalid path, reducer or check
 * @throws what a getter or callback throws, unchanged
 * @since 0.3
 * @stable
 * @example
 * aggregate(['parts'], { initial: 0, reduce: (n, x) => typeof x === 'number' ? n + x : NaN, check: n => n === 100 })
 */
export function aggregate<T>(list: Path, options: AggregateOptions<T>): Rule {
  const path = checkPath(list);
  const { initial, reduce, check } = options;
  const field = fieldOf(options);
  checkFunction(reduce);
  checkFunction(check);
  return {
    reads: [[...path, anyElement, ...field]],
    targets: [path],
    check: (values) => {
      const elements = elementsAt(values, path);
      const length = +elements.length;
      if (length > MAX_ELEMENTS) return tooLarge(path);
      let result = initial;
      for (let index = 0; index < length; index++) {
        const value = readPath(own(elements, index), field);
        if (!isBlank(value)) result = reduce(result, value);
      }
      return check(result) ? [] : [{ code: 'rules.aggregate', path } satisfies RuleIssue];
    },
  };
}

type CaseKey = string | number | boolean | bigint | symbol | null | undefined;

/**
 * Check just the case matching the discriminant by SameValueZero, none if absent from the map. All cases declare
 * their reads and targets up front. An absent field selects the undefined key.
 * @pure
 * @sharing structural
 * @complexity O(k) (k = cases, rules and their declarations) to build, plus the path and selected rules on a check
 * @throws TypeError for an invalid path, nonprimitive case key or invalid list of rules
 * @throws what a getter or rule throws, unchanged
 * @throws RangeError for an invalid issue count or path length in a composition
 * @since 0.3
 * @stable
 * @example when(['country'], new Map([['FR', [atLeast(1, [['siren']])]]]))
 */
export function when(discriminant: Path, cases: ReadonlyMap<CaseKey, readonly Rule[]>): Rule {
  const path = checkPath(discriminant);
  const branches = new Map<unknown, readonly Rule[]>();
  const reads = [path];
  const targets: Path[] = [];
  for (const [key, rules] of cases) {
    if ((typeof key === 'object' && key !== null) || typeof key === 'function') refuse('a primitive key');
    const branch = checkRuleList(rules);
    branches.set(key, branch);
    for (const rule of branch) {
      for (const read of rule.reads) reads.push(read);
      for (const target of rule.targets) targets.push(target);
    }
  }
  return described(
    {
      reads,
      targets,
      check: compose((values) => {
        const branch = branches.get(readPath(values, path));
        return collect(branch ?? [], values);
      }),
      required: (values) => {
        const branch = branches.get(readPath(values, path));
        return branch ? requiredPaths(branch, values) : [];
      },
    },
    { path, cases: branches },
  );
}

/**
 * Bind immutable application context at construction. Build again for a new context. The result declares exactly
 * what the built rule reads and targets.
 * @pure
 * @sharing structural
 * @complexity O(1) plus the cost of the builder and, on a check, the built rule
 * @throws TypeError for an invalid rule
 * @throws what the builder, a getter or the rule throws, unchanged
 * @since 0.3
 * @stable
 * @example withContext({ limit: 3 }, ({ limit }) => atMost(limit, { list: ['contacts'] }))
 */
export function withContext<T>(context: T, build: (context: T) => Rule): Rule {
  const rule = checkRule(build(context));
  return described({ ...rule }, { context, rule });
}

/**
 * Exactly `n` of these fields are filled: under it, each blank one gets `rules.exactly`, over it, each filled one; or
 * exactly `n` elements of a list count, the list getting the issue. What it requires is as for `atLeast`.
 * @pure
 * @sharing structural
 * @complexity O(k) (k = number of paths, each of its own length), or O(e) (e = number of elements, each read by its own
 *   path) times the cost of `where`
 * @throws TypeError unless `n` is a nonnegative safe integer, a field group has at least one and at least `n` paths,
 *   paths contain only names and indexes, and any supplied predicate is callable
 * @throws what `where` or a getter throws, unchanged
 * @since 0.2
 * @stable
 * @example exactly(1, { list: ['contacts'], at: ['primary'], where: (primary) => primary === true })
 */
export function exactly(n: number, source: readonly Path[] | ListSource): Rule {
  return counted(n, source, 'rules.exactly', 'expected', (count) => count === n);
}

/**
 * The options of `unique` and `each`: the field of an element that holds its stable key, so that a path names the
 * element by `{ key, index }`, or just by index for a blank or absent key.
 * @since 0.2
 * @stable
 */
export interface EachOptions {
  readonly identity?: Path;
}

/**
 * The options of `unique`.
 * @since 0.2
 * @stable
 */
export interface UniqueOptions extends EachOptions {
  /**
   * What is compared, from the value at `at`, which is not blank: `(email) => (typeof email === 'string' ?
   * email.toLowerCase() : email)`. A blank answer is not compared either. Called once per nonblank value visited.
   * @supplied
   */
  readonly by?: (this: void, value: unknown) => unknown;
}

/**
 * No two elements of a list have the same value at `at`, the element itself when it is empty, compared by SameValueZero
 * and, for strings, on the first 16,000 code units. Skip blanks before and after `by`. Mark the first two matches
 * together, then each repeat, until the error limit.
 * @pure
 * @sharing structural
 * @complexity O(e) (e = number of elements, each read and named by its own path), times the cost of `by`
 * @throws TypeError when `by` is not a function, or a path is not an array of names and indexes
 * @throws what `by` or a getter throws, unchanged
 * @since 0.2
 * @stable
 * @example unique(['tags'], []).check({ tags: ['a', 'a'] }) // an issue at ['tags', 0] and one at ['tags', 1]
 */
export function unique(list: Path, at: Path, { by, identity: given }: UniqueOptions = {}): Rule {
  const path = checkPath(list);
  const field = checkPath(at);
  const identity = given === undefined ? undefined : checkPath(given);
  if (by !== undefined) checkFunction(by);
  const target = [...path, anyElement, ...field];
  return {
    reads: identity ? [target, [...path, anyElement, ...identity]] : [target],
    targets: [path, target],
    check: (values) => {
      const elements = elementsAt(values, path);
      const length = +elements.length;
      if (length > MAX_ELEMENTS) return tooLarge(path);
      const issues: RuleIssue[] = [];
      const rows: unknown[] | undefined = identity && [];
      const mark = (index: number): number | false => {
        if (issues.length === MAX_ISSUES) return overflow(issues);
        return issues.push({
          code: 'rules.unique',
          path: [...path, segmentOf(rows && readPath(rows[index], identity!), index), ...field],
        });
      };
      // The first element of each key, until a second one marks it: -1 from then on.
      const first = new Map<unknown, number>();
      for (let index = 0; index < length; index++) {
        const row = own(elements, index);
        let key = readPath(row, field);
        if (isBlank(key)) continue;
        if (by) {
          key = by(key);
          if (isBlank(key)) continue;
        }
        // Behind the name of its kind: engines place a number in a Map, and some a text that writes one, by its value
        // alone, so that values chosen for it would all meet in one place.
        if (typeof key === 'string' || typeof key === 'number') key = typeof key + String(key).slice(0, MAX_KEY_LENGTH);
        if (rows) rows[index] = row;
        const seen = first.get(key);
        if (seen === undefined) {
          first.set(key, index);
          continue;
        }
        if ((seen >= 0 && !mark(seen)) || !mark(index)) break;
        first.set(key, -1);
      }
      return issues;
    },
  };
}

/**
 * The options of `ordered`.
 * @since 0.2
 * @stable
 */
export interface OrderedOptions {
  /** Refuses equal values too. */
  readonly strict?: boolean;
  /**
   * Negative when `start` comes first, as for `Array.prototype.sort`; for what `<` cannot order, such as Temporal.
   * Called once if both values are present and nonblank.
   * @supplied
   */
  readonly compare?: (this: void, start: unknown, end: unknown) => number;
}

function naturalOrder(first: unknown, second: unknown): number {
  const kind = typeof first;
  if (kind !== typeof second) return NaN;
  if (kind === 'number' || kind === 'string' || kind === 'bigint') {
    return first === second ? 0 : (first as number) < (second as number) ? -1 : 1;
  }
  // The intrinsic checks the internal slot across realms without calling either object's methods.
  try {
    const time = Date.prototype.getTime;
    return time.call(first) - time.call(second);
  } catch {
    return NaN;
  }
}

/**
 * `start` does not come after `end`: `end` gets `rules.ordered`, and so it does when the two cannot be compared, since
 * a rule that cannot tell must not pass. Numbers and bigints compare by value, dates by time, strings by code unit, the
 * order of fixed-width YYYY-MM-DD dates. Supply `compare` for other types. Either blank skips the comparison.
 * @pure
 * @sharing structural
 * @complexity O(1) (the two paths, each of its own length), plus the cost of `compare`
 * @throws TypeError when a path is not an array of names and indexes, or `compare` is not a function
 * @throws what `compare` or a getter throws, unchanged
 * @since 0.2
 * @stable
 * @example ordered(['from'], ['to']).check({ from: 2, to: 1 }) // [{ code: 'rules.ordered', path: ['to'] }]
 */
export function ordered(start: Path, end: Path, { strict, compare = naturalOrder }: OrderedOptions = {}): Rule {
  const from = checkPath(start);
  const to = checkPath(end);
  checkFunction(compare);
  return {
    reads: [from, to],
    targets: [to],
    check: (values) => {
      const first = readPath(values, from);
      const second = readPath(values, to);
      if (isBlank(first) || isBlank(second)) return [];
      const order = compare(first, second);
      return order < 0 || (!strict && order === 0) ? [] : [{ code: 'rules.ordered', path: to } satisfies RuleIssue];
    },
  };
}

/**
 * Applies `rules` to every element of a list, as if each element were the values: their paths are relative to it, and
 * an issue or a required path comes back with the path of the element in front. A path that holds no array has no
 * element. Holes are skipped. An own `undefined` is an element. Lists nest.
 * @pure
 * @sharing structural
 * @complexity O(e × r) (e = number of elements, r = cost of the rules on one, and the length of its path)
 * @throws TypeError when `rules` is not an array of rules, or a path is not an array of names and indexes
 * @throws what a rule or a getter throws, unchanged
 * @throws RangeError for invalid lengths, over 1,000,000 issues from one check or over 1,000,000 path segments
 *   across the issues retained by this check, including prefixes
 * @since 0.2
 * @stable
 * @example
 * const taxed = requiredIf({ reads: [['taxable']], when: (taxable) => taxable === true }, [['rate']]);
 * each(['products'], [taxed]).check({ products: [{ taxable: true }] }) // an issue at ['products', 0, 'rate']
 */
export function each(list: Path, rules: readonly Rule[], options: EachOptions = {}): Rule {
  const path = checkPath(list);
  const inner = checkRuleList(rules);
  const { identity: given } = options;
  const identity = given === undefined ? undefined : checkPath(given);
  const element = [...path, anyElement];
  const under = (paths: readonly Path[]): Path[] => paths.map((relative) => [...element, ...relative]);
  const walk = (values: unknown, visit: (item: unknown, segment: number | ElementSegment) => boolean): boolean => {
    const elements = elementsAt(values, path);
    const length = +elements.length;
    if (length > MAX_ELEMENTS) return false;
    for (let index = 0; index < length; index++) {
      if (!Object.hasOwn(elements, index)) continue;
      const item = elements[index];
      if (!visit(item, segmentOf(identity && readPath(item, identity), index))) break;
    }
    return true;
  };
  const reads = under(inner.flatMap((rule) => rule.reads));
  if (identity !== undefined) {
    reads.unshift([...element, ...identity]);
  }
  const info = { path, rules: inner, walk };
  return described(
    {
      // Walking the list reads its elements, even for rules that declare nothing.
      reads: reads.length === 0 ? [element] : reads,
      targets: [path, ...under(inner.flatMap((rule) => rule.targets))],
      check: compose((values) => checkEach(info, inner, values)),
      required: (values) => requireEach(info, inner, values),
    },
    info,
  );
}

type ListWalk = Extract<Description, { walk: unknown }>;

function checkEach({ walk, path }: ListWalk, inner: readonly Rule[], values: unknown): Found {
  const found: Found = { issues: [], errors: 0 };
  let segments = 0;
  const width = path.length + 1;
  const withinLimit = walk(values, (item, segment) => {
    for (const rule of inner) {
      const { check } = rule;
      const list = check(item);
      // Each walk belongs to an each check registered by compose, including its diagnostic walk.
      const fresh = composed!.has(check);
      const n = size(list.length);
      for (let i = 0; i < n; i++) {
        const index = found.issues.length;
        if (!add(found, own(list, i) as Issue, fresh)) return false;
        if (found.issues.length === index) continue;
        const issue = found.issues[index]! as Copy;
        const relative = issue.path;
        const length = size(relative.length, 'path length');
        segments = size(segments + length + width, 'path segments');
        const full = path.length ? [...path, segment] : [segment];
        for (let j = 0; j < length; j++) full.push(relative[j]!);
        issue.path = full;
      }
    }
    return true;
  });
  if (!withinLimit) add(found, tooLarge(path)[0]!, true);
  return found;
}

function requireEach({ walk, path }: ListWalk, inner: readonly Rule[], values: unknown): readonly Path[] {
  const required: Path[] = [];
  walk(values, (item, segment) => {
    for (const rule of inner) {
      const { required: derive } = rule;
      if (!derive) continue;
      for (const relative of derive(item)) {
        required.push([...path, segment, ...relative]);
        if (required.length === MAX_ISSUES) return false;
      }
    }
    return true;
  });
  return required;
}

/**
 * In rule order, keep the first 1,000 warnings and 1,000 errors. The next error becomes a final
 * `rules.too_many_issues` at the root and ends the check.
 * @pure
 * @sharing structural
 * @complexity O(r) (r = cost of the rules); memory bounded by 2,001 issues
 * @throws what a rule or a getter of the values throws, unchanged
 * @throws RangeError for an invalid issue count or path length in a composition
 * @since 0.2
 * @stable
 * @example checkRules([atLeast(1, [['a']])], { a: 1 }) // []
 */
export function checkRules(rules: readonly Rule[], values: unknown): readonly Issue[] {
  return collect(rules, values).issues;
}

function collect(rules: readonly Rule[], values: unknown): Found {
  const found: Found = { issues: [], errors: 0 };
  for (const rule of rules) {
    const { check } = rule;
    const merge = composed?.get(check);
    if (merge) {
      if (!merge(values, found)) break;
    } else {
      const list = Reflect.apply(check, rule, [values]);
      const n = size(list.length);
      for (let i = 0; i < n; i++) if (!add(found, own(list, i) as Issue)) return found;
    }
  }
  return found;
}

/**
 * The fields these values require, derived from the rules and never written into them: what a form marks as required.
 * In the order of the rules, up to 1,000: a field two rules require comes twice. It shows, and `checkRules` decides.
 * @pure
 * @sharing structural
 * @complexity O(r) (r = cost of the rules); memory bounded by 1,000 paths
 * @throws what a rule or a getter of the values throws, unchanged
 * @since 0.2
 * @stable
 * @example requiredPaths([allOrNone([['a'], ['b']])], { a: 1 }) // [['b']]
 */
export function requiredPaths(rules: readonly Rule[], values: unknown): readonly Path[] {
  const required: Path[] = [];
  for (const rule of rules) {
    for (const path of rule.required?.(values) ?? []) {
      required.push(path);
      if (required.length === MAX_ISSUES) {
        return required;
      }
    }
  }
  return required;
}

/**
 * The same fields as `requiredPaths`, including duplicates, with the rule, the inputs that decided and any bound
 * contexts. A custom rule contributes its name (or "custom") and the enclosing conditions. No issue is needed.
 * @pure
 * @sharing structural
 * @complexity O(r) (r = work of deriving the requirements and copying their evidence, including path prefixes)
 * @throws what a rule or getter throws, unchanged
 * @since 0.3
 * @stable
 * @example explainRequired([allOrNone([['a'], ['b']])], { a: 1 })
 */
export function explainRequired(rules: readonly Rule[], values: unknown): readonly Requirement[] {
  const result: Requirement[] = [];
  const visit = (
    inner: readonly Rule[],
    item: unknown,
    prefix: Path,
    inputs: Requirement['values'],
    contexts: readonly unknown[],
  ): boolean => {
    for (const rule of inner) {
      const info = description(rule);
      if (info) {
        if ('walk' in info) {
          info.walk(item, (child, segment) =>
            visit(info.rules, child, [...prefix, ...info.path, segment], inputs, contexts),
          );
        } else if ('cases' in info) {
          const value = readPath(item, info.path);
          const branch = info.cases.get(value);
          if (branch) visit(branch, item, prefix, [...inputs, { path: [...prefix, ...info.path], value }], contexts);
        } else {
          visit([info.rule], item, prefix, inputs, [...contexts, info.context]);
        }
        if (result.length === MAX_ISSUES) return false;
      } else {
        const { required } = rule;
        if (!required) continue;
        const evidence = [...inputs];
        // Collect the actual condition arguments, including a getter's first answer. Never read a target to explain it.
        const read = (from: unknown, path: Path): unknown => {
          const value = readPath(from, path);
          evidence.push({ path: [...prefix, ...path], value });
          return value;
        };
        const derive = derivations?.get(required);
        const paths = derive ? derive(item, read) : Reflect.apply(required, rule, [item]);
        const name = rule.name ?? 'custom';
        for (const path of paths) {
          result.push({ path: [...prefix, ...path], rule: name, values: evidence, contexts });
          if (result.length === MAX_ISSUES) return false;
        }
      }
    }
    return true;
  };
  visit(rules, values, [], [], []);
  return result;
}

/**
 * The options of `refine`.
 * @since 0.2
 * @stable
 */
export interface RefineOptions<O = unknown> {
  /**
   * Called once per blocking rule issue to build its message. Defaults to the issue code.
   * @supplied
   */
  readonly format?: (this: void, issue: Issue) => string;
  /**
   * Called for every keyed segment reached, including one with an index. Defaults to that index. Returning -1 or
   * undefined stops the path at the list. The third argument is the accepted value of this validation.
   * @supplied
   */
  readonly resolveKey?: (this: void, segment: KeySegment, parent: Path, value: O) => number | undefined;
}

// Wrapping a native promise in another thenable would assimilate its settled value a second time.
const finishPromise = async <T>(result: T | Promise<T>, finish: (value: T) => T): Promise<T> => finish(await result);

/**
 * Run rules on the output of a successful Standard Schema v1 validation. The returned schema validates
 * asynchronously when the underlying schema does. Only errors become Standard Schema issues.
 * Use `checkRules` to see warnings.
 * @pure
 * @sharing structural
 * @complexity O(r) to build (r = number of rules), plus schema, rules and issue conversion on each validation
 * @throws TypeError when `schema` has no `~standard` interface, `rules` is not an array of rules, or `format` or
 *   `resolveKey` is not a function, or returns an invalid result
 * @throws what a rule, getter, `format`, `resolveKey` or `schema` throws, unchanged
 * @throws RangeError for an invalid issue count or path length in a composition
 * @since 0.2
 * @stable
 * @example refine(object({ a: optional(string()), b: optional(string()) }), [allOrNone([['a'], ['b']])])
 */
export function refine<I, O>(
  schema: StandardSchema<I, O>,
  rules: readonly Rule[],
  options: RefineOptions<NoInfer<O>> = {},
): StandardSchema<I, O> {
  const base = (schema as Partial<StandardSchema<I, O>> | null | undefined)?.['~standard'];
  const validate = base?.validate;
  if (typeof validate !== 'function') refuse('a Standard Schema');
  const inner = checkRuleList(rules);
  const { format = (issue) => issue.code, resolveKey = ({ index }: Partial<ElementSegment>) => index } = options;
  checkFunction(format);
  checkFunction(resolveKey);
  const finish = (result: StandardResult<O>): StandardResult<O> => {
    const { issues } = result;
    if (issues) return { issues };
    const { value } = result;
    const blocking = checkRules(inner, value).filter((issue) => said(issue, 'severity') !== 'warning');
    if (blocking.length === 0) return { value };
    // From the value of this read, so that two reads under way at once cannot answer for each other.
    const conversion: ToStandardIssueOptions = {
      format: (issue) => format(issue),
      resolveKey: (segment, parent) => resolveKey(segment, parent, value),
    };
    return { issues: blocking.map((issue) => toStandardIssue(issue, conversion)) };
  };
  return {
    '~standard': {
      version: 1,
      vendor: 'yaltaan',
      validate: (value, standardOptions) => {
        const result = Reflect.apply(validate, base, [value, standardOptions]);
        const then = (result as Partial<Promise<StandardResult<O>>>).then;
        if (typeof then !== 'function') return finish(result as StandardResult<O>);
        if (Object.getPrototypeOf(result) === Promise.prototype) return finishPromise(result, finish);
        // Let the promise job call the captured method without asking the result for it again.
        return Promise.resolve<StandardResult<O>>({
          then: (resolve, reject) => Reflect.apply(then, result, [resolve, reject]),
        }).then(finish);
      },
      types: base!.types,
    },
  };
}

/**
 * Runs a rule on views of plain records and arrays. Throws for undeclared reads or writes on those views.
 * It checks both walks up to their respective limits, including reads of returned issues and
 * paths by an enclosing rule. Not seen: a branch these values do not take, what a closure reads, the inside of a
 * Date, a Map or a class instance, and a decision on a value a declared path only goes through (`values.a === 5` where
 * `['a', 'b']` is declared). Two paths to one object are two views, so that they compare as different here.
 * @pure
 * @sharing none
 * @complexity O(r × d × l) (r = reads and visits, d = declarations along the active branch, l = longest path length)
 * @throws Error for an undeclared read or a write through a tracked view
 * @throws what the rule or a getter throws, unchanged
 * @since 0.2
 * @stable
 * @example assertDeclaredReads({ ...ordered(['a'], ['b']), reads: [] }, { a: 1, b: 2 }) // throws
 */
export function assertDeclaredReads(rule: Rule, values: unknown): void {
  const undeclared = new Set<string>();
  const origins: Origins = new WeakMap();
  // A returned issue or path can still read its row when the enclosing rule consumes it. Keep the declaration
  // on the view itself, even after the call returns. Reuse the ordinary walks, including their separate limits.
  const observe = (current: Rule): Rule => {
    const { reads } = current;
    const view = (item: unknown) => {
      // Stacking proxies would record the outer proxy's checks for own properties as reads.
      const parent = origins.get(item as object);
      const prefix = parent?.path ?? [];
      return traced(
        parent?.value ?? item,
        prefix,
        (path, whole) => {
          parent?.note(path, whole);
          if (!reads.some((read) => overlaps(path, read, whole, prefix.length))) {
            undeclared.add(path.map(String).join('.'));
          }
        },
        origins,
      );
    };
    const info = description(current);
    let run: Pick<Rule, 'check' | 'required'> = current;
    if (info && 'walk' in info) {
      const inner = info.rules.map(observe);
      run = {
        check: (item) => checkEach(info, inner, item).issues,
        required: (item) => requireEach(info, inner, item),
      };
    } else if (info && 'cases' in info) {
      const branch = (item: unknown) => info.cases.get(readPath(item, info.path))?.map(observe) ?? [];
      run = {
        check: (item) => checkRules(branch(item), item),
        required: (item) => requiredPaths(branch(item), item),
      };
    } else if (info) {
      run = observe(info.rule);
    }
    return {
      reads,
      targets: current.targets,
      check: (item) => run.check(view(item)),
      required: (item) => run.required?.(view(item)) ?? [],
    };
  };
  const observed = observe(rule);
  observed.check(values);
  observed.required!(values);
  if (undeclared.size > 0) {
    throw new Error(`the rule reads what it does not declare: ${[...undeclared].join(', ')}`);
  }
}
