// The rules of ARCHITECTURE.md §7.10: declarative rules across fields, pure and stateless, that give issues on the
// fields they target and reach any form engine through Standard Schema. Nothing runs on import, and a bundler drops
// every function nobody calls.
//
// A rule declares what it reads and where it marks. A built-in rule only meets the values of the paths it declares, and
// a callback is only handed a value that is not blank, but for a condition, for which absent is an answer: a row a user
// has just added cannot make a validator throw. A rule an application writes may read anything, and
// `assertDeclaredReads` is the test that says what it read. A value is read through own keys only: a name that
// `Object.prototype` holds is absent, not a function that looks filled.
//
// What an input can make a check hold is bounded, as in `@yaltaan/schema`: `MAX_ISSUES` issues or required paths, and a
// list over `MAX_ELEMENTS` gets one issue, none of its elements read. A list is walked once, its length read once. The
// rest of the work is linear in the elements of a value that shares no list, as JSON cannot, and the depth is that of
// the rules, without recursion on data.
import { toStandardIssue, type Issue, type IssueFormatter, type ToStandardIssueOptions } from '@yaltaan/core/issue';
import type { KeySegment, Path } from '@yaltaan/core/path';
import type { StandardResult, StandardSchema } from '@yaltaan/schema';
import { type Description, type Requirement, overlaps } from './diagnostics.ts';

export { ruleCycle, type Requirement } from './diagnostics.ts';

/**
 * In a path a rule declares, every element of the list before it: `['contacts', anyElement, 'email']`.
 * @since 0.2
 * @experimental
 */
export const anyElement: KeySegment = { key: undefined };

/**
 * How a path of `unique` or `each` names an element whose `identity` holds a key: by that key, which follows it when
 * the list is reordered, and by where it stood in the list the rule read, for a form engine that reaches the elements
 * by their index. Read `index` with those values only: another list may hold another element there.
 * @since 0.3
 * @experimental
 */
export interface ElementSegment extends KeySegment {
  readonly index: number;
}

/**
 * An expected failure of a rule. The codes name the rule; `rules.too_large` and `rules.too_many_issues` are the
 * limits of a check:
 * - `rules.required_if`: the condition holds, and this field is blank;
 * - `rules.all_or_none`: another field of the group is filled, and this one is blank;
 * - `rules.at_least`, `rules.exactly`: `count` of the fields or elements count, under `minimum` or not `expected`;
 * - `rules.at_most`: more fields or elements count than the maximum;
 * - `rules.aggregate`: the folded value fails its check;
 * - `rules.mutually_exclusive`: another field of the group is filled, and so is this one;
 * - `rules.unique`: another element of the list has the same key;
 * - `rules.ordered`: this value comes before the value it must follow, or cannot be compared with it;
 * - `rules.too_large`: the list has more than `maximum` elements, none of them read;
 * - `rules.too_many_issues`: the check stopped at `maximum` errors, the last in the list, at the root.
 * @since 0.2
 * @experimental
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
 * A rule across values: what it reads, where it can mark, and what it says of given values. It holds no state, and an
 * application can write its own: `assertDeclaredReads` then says whether `reads` tells the truth.
 * @since 0.2
 * @experimental
 */
export interface Rule {
  /** Identifier for `explainRequired`. A built-in that can require a field uses its issue code. */
  readonly name?: string;
  /** What the rule reads. A path covers what is under it; `anyElement` stands for every element of a list. */
  readonly reads: readonly Path[];
  /** Where the rule can place an issue, `rules.too_many_issues` aside; `anyElement` as in `reads`. */
  readonly targets: readonly Path[];
  /**
   * The issues of these values, every one on a target; none when the rule holds. A rule of this package reads the
   * values and never writes them, and so must an application's.
   * @pure
   * @sharing structural
   * @complexity O(k) for a rule of this package (k = what its function states), plus the cost of its callbacks
   * @throws what a callback of the rule or a getter of the values throws, unchanged
   */
  readonly check: (values: unknown) => readonly Issue[];
  /**
   * The fields these values require: a blank one among them gets an issue. A rule without it requires none.
   * @pure
   * @sharing structural
   * @complexity O(k) for a rule of this package (k = what its function states), plus the cost of its callbacks
   * @throws what a callback of the rule or a getter of the values throws, unchanged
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
  if (!Array.isArray(paths) || paths.length < fewest) refuse(`${fewest} path(s) or more`);
  return Object.freeze(Array.from(paths, checkPath));
}

function checkRule(rule: Rule): Rule['check'] {
  const { check, required = check, reads, targets } = (rule ?? {}) as Partial<Rule>;
  checkFunction(check);
  checkFunction(required);
  if (!Array.isArray(reads) || !Array.isArray(targets)) refuse('a rule, with its reads and targets');
  return check!;
}

function checkRuleList(rules: readonly Rule[]): readonly Rule[] {
  if (!Array.isArray(rules)) {
    refuse('an array of rules');
  }
  const copy = [...rules];
  for (const rule of copy) checkRule(rule);
  return copy;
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

function size(length: number, left = MAX_ELEMENTS): number {
  if (!Number.isInteger(length) || length < 0 || length > left) throw new RangeError(`issue length outside 0..${left}`);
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
    if (found.issues.length + issues.length > MAX_ISSUES) return issues.every((issue) => add(found, issue));
    found.issues.push(...issues);
    found.errors += errors;
    return true;
  });
  return check;
}

function readIssue({ code, path, params, severity, cause }: Issue): Copy {
  const copy: Copy = { code, path };
  if (params !== undefined) copy.params = params;
  if (severity !== undefined) copy.severity = severity;
  if (cause !== undefined) copy.cause = cause;
  return copy;
}

// What a check holds so far. Errors have a limit, which ends the walk; a warning blocks nothing, so it neither counts
// toward it nor ends a walk, which would hide an error behind it: the first `MAX_ISSUES` are kept, the rest dropped.
interface Found {
  readonly issues: Issue[];
  errors: number;
}

// False once the errors are full, the last issue saying so. The caller stops there.
function add(found: Found, issue: Issue): boolean {
  const { issues, errors } = found;
  if (issue.severity === 'warning') {
    if (issues.length - errors >= MAX_ISSUES) return true;
  } else if (found.errors++ === MAX_ISSUES) {
    issues.push({ code: 'rules.too_many_issues', path: [], params: { maximum: MAX_ISSUES } } satisfies RuleIssue);
    return false;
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

function metadata<T>(value: { readonly [key: symbol]: T | undefined }): T | undefined {
  return detail && Object.hasOwn(value, detail) ? value[detail] : undefined;
}

function description(rule: Rule): Description | undefined {
  return metadata(rule as Rule & { readonly [key: symbol]: Description });
}

type Derivation = ((values: unknown) => readonly Path[]) & {
  [key: symbol]: ((values: unknown, read: typeof readPath) => readonly Path[]) | undefined;
};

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
  derive: (values: unknown, read: typeof readPath) => readonly Path[],
): Rule {
  const required = (values: unknown): readonly Path[] => derive(values, readPath);
  (required as Derivation)[(detail ??= Symbol())] = derive;
  return { name, reads, targets, check, required };
}

// A rule over a group of fields: `marked` says which get an issue, and `required` which the values require.
function overFields(
  paths: readonly Path[],
  code: RuleIssue['code'],
  issueAt: (path: Path, count: number) => RuleIssue,
  marked: (filled: readonly Path[], blank: readonly Path[]) => readonly Path[],
  required: (filled: readonly Path[], blank: readonly Path[]) => readonly Path[],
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
 * @experimental
 */
export interface Condition {
  /** The paths whose values `when` is given. */
  readonly reads: readonly Path[];
  /**
   * Given the value of each path of `reads`, in order, and `undefined` for an absent one; called once per check.
   * @supplied
   */
  readonly when: (...values: readonly unknown[]) => boolean;
}

/**
 * `paths` are required while the condition holds: a blank one gets `rules.required_if`. Blank is `undefined`, `null`,
 * an empty string or an empty array; `0` and `false` are values.
 * @pure
 * @sharing structural
 * @complexity O(k) (k = number of paths and reads, each of its own length), plus the cost of `when`
 * @throws TypeError when `paths` is empty, a path is not an array of names and indexes, or `when` is not a function
 * @throws what `when` or a getter of the values throws, unchanged, when checking
 * @since 0.2
 * @experimental
 * @example
 * const rule = requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['siren']]);
 * rule.check({ country: 'FR' }) // [{ code: 'rules.required_if', path: ['siren'] }]
 */
export function requiredIf(condition: Condition, paths: readonly Path[]): Rule {
  const from = checkPaths(condition.reads);
  const targets = checkPaths(paths);
  checkFunction(condition.when);
  const required = (values: unknown, read = readPath): readonly Path[] =>
    condition.when(...from.map((path) => read(values, path))) ? targets : [];
  return leaf(
    'rules.required_if',
    [...from, ...targets],
    targets,
    (values) =>
      required(values)
        .filter((path) => isBlank(readPath(values, path)))
        .map((path) => ({ code: 'rules.required_if', path }) satisfies RuleIssue),
    required,
  );
}

/**
 * Fields given together or not at all: when some are filled, each blank one gets `rules.all_or_none`, and is required.
 * @pure
 * @sharing structural
 * @complexity O(k) (k = number of paths, each of its own length)
 * @throws TypeError when there are fewer than two paths, or a path is not an array of names and indexes
 * @throws what a getter of the values throws, unchanged, when checking
 * @since 0.2
 * @experimental
 * @example allOrNone([['number'], ['signedOn']]).check({ number: 'C-1' }) // an issue at ['signedOn']
 */
export function allOrNone(paths: readonly Path[]): Rule {
  const needed = (filled: readonly Path[], blank: readonly Path[]): readonly Path[] => (filled.length > 0 ? blank : []);
  return overFields(
    checkPaths(paths, 2),
    'rules.all_or_none',
    (path) => ({ code: 'rules.all_or_none', path }),
    needed,
    needed,
  );
}

/**
 * At most one field of a group is filled: when two or more are, each filled one gets `rules.mutually_exclusive`.
 * @pure
 * @sharing structural
 * @complexity O(k) (k = number of paths, each of its own length)
 * @throws TypeError when there are fewer than two paths, or a path is not an array of names and indexes
 * @throws what a getter of the values throws, unchanged, when checking
 * @since 0.2
 * @experimental
 * @example mutuallyExclusive([['a'], ['b']]).check({ a: 1, b: 2 }) // an issue at ['a'] and one at ['b']
 */
export function mutuallyExclusive(paths: readonly Path[]): Rule {
  return overFields(
    checkPaths(paths, 2),
    'rules.mutually_exclusive',
    (path) => ({ code: 'rules.mutually_exclusive', path }),
    (filled) => (filled.length > 1 ? filled : []),
    () => [],
  );
}

/**
 * The elements of a list that count: those whose value at `at`, the element itself without it, is not blank and passes
 * `where`. A callback never meets a blank value, and the rule declares what it reads.
 * @since 0.2
 * @experimental
 */
export interface ListSource {
  readonly list: Path;
  readonly at?: Path;
  /**
   * Whether this value counts; every value that is not blank without it. Called once per element whose value is not
   * blank.
   * @supplied
   */
  readonly where?: (value: unknown) => boolean;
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
      issueAt,
      (filled, blank) => (holds(filled.length) ? [] : filled.length < n ? blank : filled),
      // A field is required only when the rule cannot hold without it: every blank one is needed.
      (_, blank) => (n === paths.length && !holds(n - 1) ? blank : []),
    );
  }
  const { list, at = [], where } = source as ListSource;
  const path = checkPath(list);
  const field = checkPath(at);
  if (where !== undefined) checkFunction(where);
  return {
    reads: [[...path, anyElement, ...field]],
    targets: [path],
    check: (values) => {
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
  };
}

/**
 * At least `n` of these fields are filled, each blank one getting `rules.at_least`; or at least `n` elements of a list
 * count, the list getting the issue. Monotonic: filling one more field, or adding an element that counts, never creates
 * an issue, but for a list that passes the limit of 1,000,000 elements.
 * @pure
 * @sharing structural
 * @complexity O(k) (k = number of paths, each of its own length), or O(e) (e = number of elements, each read by its own
 *   path) times the cost of `where`
 * @throws TypeError when `n` is not a whole number from 0, is over the number of paths, a path is not an array of names
 *   and indexes, or `where` is not a function
 * @throws what `where` or a getter of the values throws, unchanged, when checking
 * @since 0.2
 * @experimental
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
 * @throws TypeError for an invalid count, path or predicate
 * @throws what a getter or predicate throws, unchanged, when checking
 * @since 0.3
 * @experimental
 * @example atMost(1, [['phone'], ['email']]).check({ phone: '1', email: 'a' })
 */
export function atMost(n: number, source: readonly Path[] | ListSource): Rule {
  return counted(n, source, 'rules.at_most', 'maximum', (count) => count <= n);
}

/**
 * How to fold the nonblank values at a path in a list. The element itself is the default.
 * @since 0.3
 * @experimental
 */
export interface AggregateOptions<T> {
  readonly at?: Path;
  readonly initial: T;
  /**
   * Called in index order for each nonblank value. Leave both arguments unchanged.
   * @supplied
   */
  readonly reduce: (accumulator: T, value: unknown) => T;
  /**
   * Called once, with the initial value if nothing contributed.
   * @supplied
   */
  readonly check: (result: T) => boolean;
}

/**
 * Fold a list from left to right. A failed check gives the list one `rules.aggregate`. A missing list is empty.
 * @pure
 * @sharing structural
 * @complexity O(e) (e = elements, each read by its own path), times the cost of the reducer, plus the final check
 * @throws TypeError for an invalid path, reducer or check
 * @throws what a getter or callback throws, unchanged, when checking
 * @since 0.3
 * @experimental
 * @example
 * aggregate(['parts'], { initial: 0, reduce: (n, x) => typeof x === 'number' ? n + x : NaN, check: n => n === 100 })
 */
export function aggregate<T>(list: Path, options: AggregateOptions<T>): Rule {
  const path = checkPath(list);
  const { at = [], initial, reduce, check } = options;
  const field = checkPath(at);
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
 * @throws RangeError for a selected rule returning over 1,000,000 issues
 * @since 0.3
 * @experimental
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
 * @throws what the builder or rule throws, unchanged
 * @since 0.3
 * @experimental
 * @example withContext({ limit: 3 }, ({ limit }) => atMost(limit, { list: ['contacts'] }))
 */
export function withContext<T>(context: T, build: (context: T) => Rule): Rule {
  const rule = build(context);
  const check = checkRule(rule);
  return described(
    {
      reads: rule.reads,
      targets: rule.targets,
      check: composed?.has(check) ? check : (values) => rule.check(values),
      ...(rule.required && { required: (values: unknown) => rule.required!(values) }),
    },
    { context, rule },
  );
}

/**
 * Exactly `n` of these fields are filled: under it, each blank one gets `rules.exactly`, over it, each filled one; or
 * exactly `n` elements of a list count, the list getting the issue.
 * @pure
 * @sharing structural
 * @complexity O(k) (k = number of paths, each of its own length), or O(e) (e = number of elements, each read by its own
 *   path) times the cost of `where`
 * @throws TypeError when `n` is not a whole number from 0, is over the number of paths, a path is not an array of names
 *   and indexes, or `where` is not a function
 * @throws what `where` or a getter of the values throws, unchanged, when checking
 * @since 0.2
 * @experimental
 * @example exactly(1, { list: ['contacts'], at: ['primary'], where: (primary) => primary === true })
 */
export function exactly(n: number, source: readonly Path[] | ListSource): Rule {
  return counted(n, source, 'rules.exactly', 'expected', (count) => count === n);
}

/**
 * The options of `unique` and `each`: the field of an element that holds its stable key, so that a path names the
 * element by `{ key }` and an issue follows it when the list is reordered; without it, or where it is blank, by index.
 * @since 0.2
 * @experimental
 */
export interface EachOptions {
  readonly identity?: Path;
}

/**
 * The options of `unique`.
 * @since 0.2
 * @experimental
 */
export interface UniqueOptions extends EachOptions {
  /**
   * What is compared, from the value at `at`, which is not blank: `(email) => (typeof email === 'string' ?
   * email.toLowerCase() : email)`. A blank answer is not compared either. Called once per element.
   * @supplied
   */
  readonly by?: (value: unknown) => unknown;
}

/**
 * No two elements of a list have the same value at `at`, the element itself when it is empty, compared by SameValueZero
 * and, for a string, on its first 16,000 code units: every element sharing one gets `rules.unique` at `at`. A blank is
 * not compared, before or after `by`: a field still empty is another rule's.
 * @pure
 * @sharing structural
 * @complexity O(e) (e = number of elements, each read and named by its own path), times the cost of `by`
 * @throws TypeError when `by` is not a function, or a path is not an array of names and indexes
 * @throws what `by` or a getter of the values throws, unchanged, when checking
 * @since 0.2
 * @experimental
 * @example unique(['tags'], []).check({ tags: ['a', 'a'] }) // an issue at ['tags', 0] and one at ['tags', 1]
 */
export function unique(list: Path, at: Path, { by, identity: given }: UniqueOptions = {}): Rule {
  const path = checkPath(list);
  const field = checkPath(at);
  const identity = given === undefined ? undefined : checkPath(given);
  if (by !== undefined) checkFunction(by);
  const element = [...path, anyElement];
  const target = [...element, ...field];
  return {
    reads: identity ? [target, [...element, ...identity]] : [target],
    targets: [path, target],
    check: (values) => {
      const elements = elementsAt(values, path);
      const length = +elements.length;
      if (length > MAX_ELEMENTS) return tooLarge(path);
      const found: Found = { issues: [], errors: 0 };
      const mark = (index: number): boolean =>
        add(found, {
          code: 'rules.unique',
          path: [...path, segmentOf(identity && readPath(own(elements, index), identity), index), ...field],
        } satisfies RuleIssue);
      // The first element of each key, until a second one marks it: -1 from then on.
      const first = new Map<unknown, number>();
      for (let index = 0; index < length; index++) {
        const value = readPath(own(elements, index), field);
        if (isBlank(value)) continue;
        const read = by ? by(value) : value;
        if (isBlank(read)) continue;
        const key = typeof read === 'string' ? read.slice(0, MAX_KEY_LENGTH) : read;
        const seen = first.get(key);
        if (seen === undefined) {
          first.set(key, index);
          continue;
        }
        if ((seen >= 0 && !mark(seen)) || !mark(index)) break;
        first.set(key, -1);
      }
      return found.issues;
    },
  };
}

/**
 * The options of `ordered`.
 * @since 0.2
 * @experimental
 */
export interface OrderedOptions {
  /** Refuses equal values too. */
  readonly strict?: boolean;
  /**
   * Negative when `start` comes first, as for `Array.prototype.sort`; for what `<` cannot order, such as Temporal.
   * Called once per check, with two values that are not blank.
   * @supplied
   */
  readonly compare?: (start: unknown, end: unknown) => number;
}

function naturalOrder(first: unknown, second: unknown): number {
  if (first instanceof Date && second instanceof Date) {
    first = first.getTime();
    second = second.getTime();
  }
  const kind = typeof first;
  if (kind !== typeof second || (kind !== 'number' && kind !== 'string' && kind !== 'bigint')) return NaN;
  return first === second ? 0 : (first as number) < (second as number) ? -1 : 1;
}

/**
 * `start` does not come after `end`: `end` gets `rules.ordered`, and so it does when the two cannot be compared, since
 * a rule that cannot tell must not pass. Numbers and bigints compare by value, dates by time, strings by code unit, the
 * order of ISO 8601 dates; `compare` is for what else there is, such as Temporal. A blank value is another rule's.
 * @pure
 * @sharing structural
 * @complexity O(1) (the two paths, each of its own length), plus the cost of `compare`
 * @throws TypeError when a path is not an array of names and indexes, or `compare` is not a function
 * @throws what `compare` or a getter of the values throws, unchanged, when checking
 * @since 0.2
 * @experimental
 * @example ordered(['from'], ['to']).check({ from: 2, to: 1 }) // [{ code: 'rules.ordered', path: ['to'] }]
 */
export function ordered(start: Path, end: Path, { strict = false, compare = naturalOrder }: OrderedOptions = {}): Rule {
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
 * @throws what a rule or a getter of the values throws, unchanged, when checking
 * @throws RangeError above 1,000,000 issues from one check or 1,000,000 path segments including prefixes
 * @since 0.2
 * @experimental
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
  let left = MAX_ELEMENTS;
  const width = path.length + 1;
  const withinLimit = walk(values, (item, segment) => {
    for (const rule of inner) {
      const { check } = rule;
      const list = Reflect.apply(check, rule, [item]);
      // Each walk belongs to an each check registered by compose, including its diagnostic walk.
      const fresh = composed!.has(check);
      const n = size(list.length);
      for (let i = 0; i < n; i++) {
        const issue = fresh ? (list[i]! as Copy) : readIssue(list[i]!);
        const relative = issue.path;
        const length = size(relative.length, left - width);
        left -= length + width;
        const full = path.length ? [...path, segment] : [segment];
        for (let j = 0; j < length; j++) full.push(relative[j]!);
        issue.path = full;
        if (!add(found, issue)) return false;
      }
    }
    return true;
  });
  if (!withinLimit) add(found, tooLarge(path)[0]!);
  return found;
}

function requireEach({ walk, path }: ListWalk, inner: readonly Rule[], values: unknown): readonly Path[] {
  const required: Path[] = [];
  walk(values, (item, segment) => {
    for (const rule of inner) {
      if (!rule.required) continue;
      for (const relative of rule.required(item)) {
        required.push([...path, segment, ...relative]);
        if (required.length === MAX_ISSUES) return false;
      }
    }
    return true;
  });
  return required;
}

/**
 * The issues of these values, in the order of the rules: up to 1,000 errors and then `rules.too_many_issues`, which
 * ends the check, and the first 1,000 warnings; none when every rule holds. A rule reads the values, and never writes
 * them.
 * @pure
 * @sharing structural
 * @complexity O(r) (r = cost of the rules); memory bounded by 2,001 issues
 * @throws what a rule or a getter of the values throws, unchanged
 * @throws RangeError for a rule returning over 1,000,000 issues
 * @since 0.2
 * @experimental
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
      for (let i = 0; i < n; i++) if (!add(found, readIssue(list[i]!))) return found;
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
 * @experimental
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
 * @experimental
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
      } else if (rule.required) {
        const evidence = [...inputs];
        // Collect the actual condition arguments, including a getter's first answer. Never read a target to explain it.
        const read = (from: unknown, path: Path): unknown => {
          const value = readPath(from, path);
          evidence.push({ path: [...prefix, ...path], value });
          return value;
        };
        const derive = metadata(rule.required as Derivation);
        const paths = derive ? derive(item, read) : rule.required(item);
        for (const path of paths) {
          result.push({ path: [...prefix, ...path], rule: rule.name ?? 'custom', values: evidence, contexts });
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
 * @experimental
 */
export interface RefineOptions<O = unknown> {
  /**
   * Builds the message of an issue; its code by default, as a schema of this library does. Called once per issue.
   * @supplied
   */
  readonly format?: IssueFormatter;
  /**
   * The current index of the element a `{ key }` names, from the value this read gave: for a rule of the application
   * whose keys come without an `index`, on which an issue stops at the list that holds the element otherwise.
   * @supplied
   */
  readonly resolveKey?: (segment: KeySegment, parent: Path, value: O) => number | undefined;
}

/**
 * `schema`, followed by `rules` on the value it gives: a Standard Schema that any engine reads, with no form of ours.
 * The rules only see a value the schema accepted; asynchronous when the schema is. `schema` is any Standard Schema. A
 * `warning` blocks nothing, and the interface has no other kind of issue: it stays out, for `checkRules` to show.
 * @pure
 * @sharing structural
 * @complexity O(1) to build; a read costs that of `schema` and of the rules
 * @throws TypeError when `schema` has no `~standard` interface, `rules` is not an array of rules, or `format` or
 *   `resolveKey` is not a function
 * @throws what a rule, `format` or `schema` throws, unchanged, when reading
 * @since 0.2
 * @experimental
 * @example refine(object({ a: optional(string()), b: optional(string()) }), [allOrNone([['a'], ['b']])])
 */
export function refine<I, O>(
  schema: StandardSchema<I, O>,
  rules: readonly Rule[],
  options: RefineOptions<O> = {},
): StandardSchema<I, O> {
  const base = (schema as Partial<StandardSchema<I, O>> | null | undefined)?.['~standard'];
  if (typeof base?.validate !== 'function') {
    refuse('a Standard Schema');
  }
  const inner = checkRuleList(rules);
  const { format = (issue) => issue.code, resolveKey = ({ index }: Partial<ElementSegment>) => index } = options;
  checkFunction(format);
  checkFunction(resolveKey);
  const finish = (result: StandardResult<O>): StandardResult<O> => {
    if (result.issues !== undefined) {
      return result;
    }
    const { value } = result;
    const blocking = checkRules(inner, value).filter((issue) => issue.severity !== 'warning');
    if (blocking.length === 0) {
      return result;
    }
    // From the value of this read, so that two reads under way at once cannot answer for each other.
    const conversion: ToStandardIssueOptions = {
      format,
      resolveKey: (segment, parent) => resolveKey(segment, parent, value),
    };
    return { issues: blocking.map((issue) => toStandardIssue(issue, conversion)) };
  };
  return {
    '~standard': {
      version: 1,
      vendor: 'yaltaan',
      validate: (value, standardOptions) => {
        const result = base.validate(value, standardOptions);
        return 'then' in result ? Promise.resolve(result).then(finish) : finish(result);
      },
      types: base.types,
    },
  };
}

// A plain assignment reaches `defineProperty` too.
function refuseWrite(): never {
  throw new Error('a rule wrote to the values it reads');
}

type Note = (path: readonly PropertyKey[], whole: boolean) => void;
type Origins = WeakMap<object, { value: object; path: readonly PropertyKey[]; note: Note }>;

// A view of `value` that notes every read: on a blank object, so that a frozen value can still hand out views of what
// it holds, which the invariants of a Proxy refuse on a frozen target. A read gives the same view twice, so that a rule
// comparing what it reads takes the branch it takes on the real values. A Date, a Map or a class instance is handed out
// as it is, its methods needing the real `this`: what it holds is not traced.
function traced(value: unknown, path: readonly PropertyKey[], note: Note, origins: Origins): unknown {
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const isList = Array.isArray(value);
  const prototype: unknown = Object.getPrototypeOf(value);
  if (!isList && prototype !== Object.prototype && prototype !== null) {
    return value;
  }
  const real = value as Record<PropertyKey, unknown>;
  const views = new Map<PropertyKey, unknown>();
  const viewOf = (key: PropertyKey): unknown => {
    if (!views.has(key)) {
      views.set(key, traced(real[key], [...path, key], note, origins));
    }
    return views.get(key);
  };
  const view = new Proxy(isList ? [] : {}, {
    get: (_, key) => {
      // A method of the array itself, or a symbol such as its iterator, is no data of the values.
      if (isList && key in Array.prototype && !Object.hasOwn(real, key)) {
        return real[key];
      }
      note([...path, key], false);
      return viewOf(key);
    },
    has: (_, key) => {
      note([...path, key], false);
      return key in real;
    },
    getOwnPropertyDescriptor: (_, key) => {
      note([...path, key], false);
      const descriptor = Object.getOwnPropertyDescriptor(real, key);
      if (descriptor === undefined) {
        return undefined;
      }
      // What the invariants of a Proxy accept on the blank object, whose own `length` cannot be configured.
      return isList && key === 'length'
        ? { value: real[key], writable: true, enumerable: false, configurable: false }
        : { value: viewOf(key), writable: true, enumerable: descriptor.enumerable ?? false, configurable: true };
    },
    ownKeys: () => {
      note(path, true);
      return Reflect.ownKeys(real);
    },
    getPrototypeOf: () => prototype as object | null,
    defineProperty: refuseWrite,
    deleteProperty: refuseWrite,
    setPrototypeOf: refuseWrite,
    preventExtensions: refuseWrite,
  });
  origins.set(view, { value, path, note });
  return view;
}

/**
 * The test of a rule: runs it on these values, notes each read, and throws if it read a value its `reads` does not
 * declare, or wrote to them. Built-in rules hold by construction; this is for the ones an application writes, on the
 * values of its tests. It checks both walks up to their respective limits, including reads of returned issues and
 * paths by an enclosing rule. Not seen: a branch these values do not take, what a closure reads, the inside of a
 * Date, a Map or a class instance, and a decision on a value a declared path only goes through (`values.a === 5` where
 * `['a', 'b']` is declared). Two paths to one object are two views, so that they compare as different here.
 * @pure
 * @sharing none
 * @complexity O(r × d × l) (r = reads and visits, d = declarations along the active branch, l = longest path length)
 * @throws Error when the rule reads a value it does not declare, or writes to the values
 * @throws what the rule or a getter of the values throws, unchanged
 * @since 0.2
 * @experimental
 * @example assertDeclaredReads({ reads: [], targets: [], check: (values) => [values.b] && [] }, { b: 1 }) // throws
 */
export function assertDeclaredReads(rule: Rule, values: unknown): void {
  const undeclared = new Set<string>();
  const origins: Origins = new WeakMap();
  // A returned issue or path can still read its row when the enclosing rule consumes it. Keep the declaration
  // on the view itself, even after the call returns. Reuse the ordinary walks, including their separate limits.
  const observe = (current: Rule): Rule => {
    const view = (item: unknown) => {
      // Stacking proxies would record the outer proxy's checks for own properties as reads.
      const parent = origins.get(item as object);
      const prefix = parent?.path ?? [];
      return traced(
        parent?.value ?? item,
        prefix,
        (path, whole) => {
          parent?.note(path, whole);
          if (!current.reads.some((read) => overlaps(path, read, whole, prefix.length))) {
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
      reads: current.reads,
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
