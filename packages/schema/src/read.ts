import type { IssueFormatter, StandardIssue } from '@yaltaan/core/issue';
import type { Result } from '@yaltaan/core/result';

/**
 * Where an issue of a schema is: property names and indexes, from the root of the value read.
 * @since 0.2
 * @stable
 */
export type SchemaPath = readonly (string | number)[];

/**
 * A value a literal schema can hold.
 * @since 0.2
 * @stable
 */
export type SchemaLiteral = string | number | boolean | null;

/**
 * An expected failure of a read. A minor release may add a code, a name in `params.expected` or an optional
 * parameter. Existing names and meanings stay the same. Keep a default branch when switching on them.
 * - `schema.invalid_type`: the value is outside the expected type of primitive or container;
 * - `schema.unknown_version`: no own numeric version selects a schema;
 * - `schema.migration_failed`: migration to `version` threw or gave invalid input;
 * - `schema.refinement`: a predicate refused the output at this path;
 * - `schema.no_match`: no option of a union accepted the input;
 * - `schema.conflict`: intersected outputs disagree, or a record, map or set would lose an entry;
 * - `schema.too_deep`: the container depth or active lazy calls exceed `maxDepth`;
 * - `schema.too_complex`: the read exhausted its shared work budget at this path;
 * - `schema.unreadable`: input access threw or an array reported an invalid length;
 * - `schema.invalid_value`: the value is none of the literals or options of `expected`;
 * - `schema.missing`: the object has no own key here, and its schema requires the key;
 * - `schema.unknown_key`: the object has a key its schema rejects;
 * - `schema.too_short`, `schema.too_long`: the text has `length` code units, outside `minimum` or `maximum`;
 * - `schema.too_small`, `schema.too_large`: a number or size is outside `minimum` or `maximum`;
 * - `schema.not_integer`: the number has a fraction;
 * - `schema.invalid_format`: the text does not match `pattern`, the source of the regular expression;
 * - `schema.too_many_issues`: the read stopped at `maximum` issues, the last in the list, at the root.
 * @since 0.2
 * @stable
 */
export type SchemaIssue =
  | { readonly code: 'schema.unknown_version'; readonly path: SchemaPath }
  | {
      readonly code: 'schema.migration_failed';
      readonly path: SchemaPath;
      readonly params: { readonly version: number };
    }
  | { readonly code: 'schema.too_complex'; readonly path: SchemaPath }
  | { readonly code: 'schema.unreadable'; readonly path: SchemaPath }
  | { readonly code: 'schema.refinement'; readonly path: SchemaPath }
  | { readonly code: 'schema.no_match'; readonly path: SchemaPath }
  | { readonly code: 'schema.conflict'; readonly path: SchemaPath }
  | { readonly code: 'schema.too_deep'; readonly path: SchemaPath; readonly params: { readonly maximum: number } }
  | {
      readonly code: 'schema.invalid_type';
      readonly path: SchemaPath;
      readonly params: { readonly expected: 'string' | 'number' | 'boolean' | 'array' | 'object' | 'map' | 'set' };
    }
  | {
      readonly code: 'schema.invalid_value';
      readonly path: SchemaPath;
      readonly params: { readonly expected: readonly SchemaLiteral[] };
    }
  | { readonly code: 'schema.missing'; readonly path: SchemaPath }
  | { readonly code: 'schema.unknown_key'; readonly path: SchemaPath }
  | {
      readonly code: 'schema.too_short';
      readonly path: SchemaPath;
      readonly params: { readonly length: number; readonly minimum: number };
    }
  | {
      readonly code: 'schema.too_long';
      readonly path: SchemaPath;
      readonly params: { readonly length: number; readonly maximum: number };
    }
  | { readonly code: 'schema.too_small'; readonly path: SchemaPath; readonly params: { readonly minimum: number } }
  | { readonly code: 'schema.too_large'; readonly path: SchemaPath; readonly params: { readonly maximum: number } }
  | { readonly code: 'schema.not_integer'; readonly path: SchemaPath }
  | {
      readonly code: 'schema.too_many_issues';
      readonly path: SchemaPath;
      readonly params: { readonly maximum: number };
    }
  | {
      readonly code: 'schema.invalid_format';
      readonly path: SchemaPath;
      readonly params: { readonly pattern: string };
    };

// The types of the Standard Schema interface, version 1, copied as the specification allows (ARCHITECTURE.md §5.4).

/**
 * The options of `validate` in the Standard Schema interface. Schemas of this package read none of them.
 * @since 0.2
 * @stable
 */
export interface StandardOptions {
  readonly libraryOptions?: Record<string, unknown> | undefined;
}

/**
 * The inferred types a Standard Schema advertises to a consumer.
 * @since 0.2
 * @stable
 */
export interface StandardTypes<Input = unknown, Output = Input> {
  readonly input: Input;
  readonly output: Output;
}

/**
 * The result of `validate` in the Standard Schema interface: a value, or issues.
 * @since 0.2
 * @stable
 */
export type StandardResult<Output> =
  { readonly value: Output; readonly issues?: undefined } | { readonly issues: readonly StandardIssue[] };

/**
 * The properties of the Standard Schema interface, version 1.
 * @since 0.2
 * @stable
 */
export interface StandardProps<Input = unknown, Output = Input> {
  readonly version: 1;
  readonly vendor: string;
  /**
   * Reads `value` into a value or issues. An asynchronous schema answers with a promise.
   * @pure
   * @sharing structural
   * @complexity O(n + i × d) (n = slots visited across all trials and merges, i = all issues including failed trials,
   *   d = segments of their paths), plus callback costs
   * @throws what a callback throws, unchanged
   */
  readonly validate: (
    value: unknown,
    options?: StandardOptions | undefined,
  ) => StandardResult<Output> | Promise<StandardResult<Output>>;
  readonly types?: StandardTypes<Input, Output> | undefined;
}

/**
 * The Standard Schema interface, version 1: what any engine that accepts a schema reads.
 * @since 0.2
 * @stable
 */
export interface StandardSchema<Input = unknown, Output = Input> {
  readonly '~standard': StandardProps<Input, Output>;
}

let writeKey: symbol | undefined;

export function writing(): symbol {
  return (writeKey ??= Symbol());
}

export interface Reading extends Required<Omit<ParseOptions, 'abortEarly'>> {
  readonly path: (string | number)[];
  readonly issues: SchemaIssue[];
  callback?: boolean;
  [key: symbol]: ((run: Schema['~run'], input: unknown, output: unknown, reading: Reading) => void) | undefined;
  limit: number;
  maxIssues: number;
  depth: number;
  remaining: number;
}

/**
 * A schema: it reads an unknown value into an `Output`, and is the type of a value of its own `Input`. Its `validate`
 * is synchronous, and its issues carry the code as their message until `withMessages` gives them words.
 * @since 0.2
 * @stable
 */
export interface Schema<Input = unknown, Output = Input> extends StandardSchema<Input, Output> {
  // Written out: an application that exports what it infers could not name an interface that no entry exports.
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    /**
     * Reads `value`, synchronously, as `parse` does: the value, or the issues, their messages built by the formatter.
     * @pure
     * @sharing structural
     * @complexity O(n + i × d) (n = slots visited across all trials and merges, i = all issues including failed trials,
     *   d = segments of their paths), plus callback costs
     * @throws what a callback throws, unchanged
     */
    readonly validate: (value: unknown, options?: StandardOptions | undefined) => StandardResult<Output>;
    readonly types?: StandardTypes<Input, Output> | undefined;
  };
  /**
   * The read itself, for the schemas that hold this one: adds its issues to `reading`. Not part of the contract: call
   * `parse`.
   * @mutates reading
   * @sharing structural
   * @complexity O(n) (n = slots visited), plus callback costs and the copy of a path for each issue
   * @throws what a getter, Proxy trap or callback throws, unchanged
   */
  readonly '~run': (input: unknown, reading: Reading) => Output;
}

/**
 * The type of a value a schema takes.
 * @since 0.2
 * @stable
 */
export type InferInput<S extends StandardSchema> = NonNullable<S['~standard']['types']>['input'];

/**
 * The type of the value a schema gives.
 * @since 0.2
 * @stable
 */
export type InferOutput<S extends StandardSchema> = NonNullable<S['~standard']['types']>['output'];

// A missing optional field places no constraint on the value another branch contributes. What would lose more than its
// optional fields is kept whole: a branded text, which is an object to a mapped type, or a class with a private field.
export type RequiredOutput<T> = T extends
  ReadonlyMap<unknown, unknown> | ReadonlySet<unknown> | Date | ((...args: never[]) => unknown)
  ? T
  : T extends readonly unknown[]
    ? { [K in keyof T]: RequiredOutput<T[K]> }
    : T extends object
      ? { [K in keyof T as {} extends Pick<T, K> ? never : K]: RequiredOutput<T[K]> } extends infer Kept
        ? Kept extends T
          ? Kept
          : T
        : never
      : T;

export function standardIssue(issue: SchemaIssue): StandardIssue {
  const { code: message, path } = issue;
  return path.length ? { message, path } : { message };
}

export function make<S>(run: Schema['~run'], extra?: object, convert: typeof standardIssue = standardIssue): S {
  return {
    ...extra,
    '~run': run,
    '~standard': {
      version: 1,
      vendor: 'yaltaan',
      validate: (value) => {
        const result = readResult(run, value);
        return result.ok ? { value: result.value } : { issues: result.error.map(convert) };
      },
    },
  } satisfies Schema as S;
}

export function fail(reading: Reading, code: SchemaIssue['code'], params?: object): void {
  const { issues, maxIssues } = reading;
  if (issues.length > reading.limit) return;
  if (issues.length === maxIssues) {
    issues.push({ code: 'schema.too_many_issues', path: [], params: { maximum: maxIssues } });
  } else {
    const path = reading.path.slice();
    issues.push((params ? { code, path, params } : { code, path }) as SchemaIssue);
  }
}

export function checkedRun<O>(schema: Schema<unknown, O>): Schema<unknown, O>['~run'] {
  const run = schema?.['~run'];
  if (typeof run !== 'function') throw new TypeError('expected schema');
  return run;
}

/**
 * Options for one synchronous read. Only own properties count.
 * @since 0.2
 * @stable
 */
export interface ParseOptions {
  /** Shared by reference with the refinements of this read only. */
  readonly context?: unknown;
  /** Stop at the first reported issue. A union still completes each provisional trial. */
  readonly abortEarly?: boolean;
  /** Path segments to a leaf and active lazy calls, separately. Default 64, at most 256. */
  readonly maxDepth?: number;
  /** Declared fields or own keys per enumeration. Default 10,000. */
  readonly maxKeys?: number;
  /** Entries per array, tuple, map or set. Default 1,000,000. */
  readonly maxElements?: number;
  /** Issues before one final notice at the root. Default 1,000. */
  readonly maxIssues?: number;
}

/**
 * Reads `input` by `schema`: a `Result` of the output, or of every issue found, in the order of the schema, up to
 * `maxIssues` and then `schema.too_many_issues`. A throwing input access gives `schema.unreadable`. Without
 * transformations such as stripping keys, substituting defaults or converting values, stable data reads the same
 * again. With `abortEarly` only the first issue is reported. A callback runs after the node succeeds.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = slots visited), plus callback costs and the copy of a path for each issue
 * @throws TypeError for a missing or asynchronous schema or an invalid limit
 * @throws what option access or a callback throws
 * @since 0.2
 * @stable
 * @example parse(number(), '1') // an error at path [], code 'schema.invalid_type'
 */
export function parse<S extends Schema>(
  schema: S,
  input: unknown,
  options?: ParseOptions,
): Result<InferOutput<S>, readonly SchemaIssue[]> {
  return readResult(checkedRun<InferOutput<S>>(schema), input, options && configure(options));
}

export function readResult<O>(
  run: Schema<unknown, O>['~run'],
  input: unknown,
  reading: Reading = startRead(),
): Result<O, readonly SchemaIssue[]> {
  try {
    const value = run(input, reading);
    if (!reading.issues.length) return { ok: true, value };
  } catch (error) {
    // The path still names the failing access. Never inspect a value thrown by the input.
    if (reading.callback) throw error;
    fail(reading, 'schema.unreadable');
  }
  return { ok: false, error: reading.issues };
}

export const MAX_ISSUES = 1000;

export function option<T extends object, K extends keyof T>(options: T | undefined, key: K): T[K] | undefined {
  return options && Object.hasOwn(options, key) ? options[key] : undefined;
}

// Standard Schema needs only the defaults. Keep option handling out of a synchronous engine's import.
export function startRead(
  maxDepth: number = 64,
  maxKeys: number = 10_000,
  maxElements: number = 1_000_000,
  maxIssues: number = MAX_ISSUES,
  context?: unknown,
  abortEarly?: boolean,
): Reading {
  return {
    path: [],
    issues: [],
    context,
    callback: false,
    limit: abortEarly === true ? 0 : maxIssues,
    depth: 0,
    maxDepth,
    maxKeys,
    maxElements,
    maxIssues,
    remaining: Math.max(1_000_000, maxElements, maxKeys),
  };
}

export function configure(options: ParseOptions): Reading {
  const depth = bound(option(options, 'maxDepth'));
  if ((depth as number) > 256) throw new TypeError('maxDepth > 256');
  return startRead(
    depth,
    bound(option(options, 'maxKeys')),
    bound(option(options, 'maxElements')),
    bound(option(options, 'maxIssues')),
    option(options, 'context'),
    option(options, 'abortEarly'),
  );
}

export function isLength(bound: number): boolean {
  return Number.isSafeInteger(bound) && bound >= 0;
}

/**
 * `schema` with the application's words: the issues its `~standard` interface gives carry what `format` builds, where
 * they would carry their code. Call it on the one schema an engine reads; the schemas it holds need nothing. The
 * schema is not changed, and `parse` gives the same issues as before.
 * @pure
 * @sharing structural
 * @complexity O(1), plus one call of `format` per issue of a read through `~standard`
 * @throws TypeError when `schema` is not a schema
 * @throws TypeError when `format` is not a function, or returns something else than a string, at the read
 * @since 0.2
 * @stable
 * @example withMessages(number(), (issue) => `Invalid: ${issue.code}`)
 */
export function withMessages<S extends Schema<unknown, unknown>>(schema: S, format: IssueFormatter): S {
  const copy = { ...schema };
  return make(checkedRun(copy), copy, (issue) => {
    const message = format(issue);
    if (typeof message !== 'string') throw new TypeError('expected a string');
    return issue.path.length ? { message, path: issue.path } : { message };
  });
}

export function overBudget(
  reading: Reading,
  count: number,
  maximum: number = reading.maxKeys,
  depth: number = reading.path.length,
): boolean {
  const { maxDepth } = reading;
  if (depth >= maxDepth) {
    fail(reading, 'schema.too_deep', { maximum: maxDepth });
  } else {
    // Enumerating keys has already cost work even when their count alone rules out the object.
    reading.remaining -= count;
    if (count > maximum) fail(reading, 'schema.too_large', { maximum });
    else if (reading.remaining < 0) fail(reading, 'schema.too_complex');
    else return false;
    if (reading.remaining < 0) reading.limit = -1;
  }
  return true;
}

declare const leaf: unique symbol;

/**
 * A schema whose output stays whole under a deep patch.
 * @since 0.2
 * @stable
 */
export interface Leaf<I, O> extends Schema<I, O> {
  readonly [leaf]: true;
}

// A parent proves the same property for every child. Widening the child type can forget this proof.
declare const provideAnInverseWithCodec: unique symbol;

interface Reversible {
  readonly [provideAnInverseWithCodec]: true;
}

type InverseOf<S> = (S & { readonly [provideAnInverseWithCodec]?: unknown })[typeof provideAnInverseWithCodec];

/**
 * Evidence of an inverse inherited from every child schema.
 * @since 0.2
 * @stable
 */
export interface Through<Children> {
  readonly [provideAnInverseWithCodec]: InverseOf<Children>;
}

/**
 * A schema with an inverse, either supplied by the caller or inherited from all its children.
 * @since 0.2
 * @stable
 */
export interface Codec<Input = unknown, Output = Input> extends Schema<Input, Output>, Reversible {}

export function checkCallback(schema: Schema, callback: unknown): void {
  checkedRun(schema);
  if (typeof callback !== 'function') throw new TypeError('expected a function');
}

/**
 * Tests the successful output with the read's context. False gives `schema.refinement` at the node.
 * @pure
 * @sharing structural
 * @complexity O(1) plus the inner read and the predicate
 * @throws TypeError for an invalid schema, predicate or non-boolean answer, and whatever the read or predicate throws
 * @since 0.2
 * @stable
 */
export function refine<S extends Schema>(
  schema: S,
  test: (value: InferOutput<S>, context: unknown) => boolean,
): Leaf<InferInput<S>, InferOutput<S>> & Through<S> {
  checkCallback(schema, test);
  return make((input, reading) => {
    const start = reading.issues.length;
    const value = schema['~run'](input, reading);
    if (reading.issues.length === start && !reading[writing()]) {
      reading.callback = true;
      const accepted = test(value as InferOutput<S>, reading.context);
      if (typeof accepted !== 'boolean') throw new TypeError('expected a boolean');
      reading.callback = false;
      if (!accepted) fail(reading, 'schema.refinement');
    }
    return value;
  });
}

/**
 * Converts a successful output once. Use a pure synchronous function. The input type stays the same.
 * @pure
 * @sharing structural
 * @complexity O(1) plus the inner read and the conversion
 * @throws TypeError for an invalid schema or conversion, and whatever the read or conversion throws
 * @since 0.2
 * @stable
 */
export function transform<I, O, T>(
  schema: Schema<I, O>,
  convert: (value: NoInfer<O>) => T & ([Extract<T, PromiseLike<unknown>>] extends [never] ? unknown : never),
): Leaf<I, T> {
  checkCallback(schema, convert);
  return make((input, reading) => {
    if (reading[writing()]) return fail(reading, 'schema.conflict');
    const start = reading.issues.length;
    const value = schema['~run'](input, reading);
    if (reading.issues.length !== start) return value;
    reading.callback = true;
    const output = convert(value);
    reading.callback = false;
    return output;
  });
}

// The three segments refused by checkWritablePath, tested here without allocating a path and a Result per name.
export const unsafe: string[] = ['__proto__', 'constructor', 'prototype'];

// A data property where the prototype holds the name, never a write through it: a read-only or a setter planted on
// Object.prototype, which a hardened application may have frozen, would throw or take the value.
export function put(output: Record<string, unknown>, key: string, value: unknown): void {
  if (key in output) {
    const descriptor = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
    Object.defineProperty(output, key, descriptor);
  } else {
    output[key] = value;
  }
}

// A Date, a Map or a class instance would pass `typeof` and lose its content. An array can lose its prototype
// without losing its array identity. An object of another realm is refused too.
export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === null || prototype === Object.prototype;
}

export function enumerable(input: object, key: PropertyKey): key is string {
  return typeof key === 'string' && Object.prototype.propertyIsEnumerable.call(input, key);
}

// A proxy can report a non-number or run user code on each comparison.
function announced(input: unknown[]): number {
  const size = input.length;
  return isLength(size) && size < 2 ** 32 ? size : -1;
}

// A tuple supplies an upper bound. A merge or comparison supplies another array and pays for the wider one.
export function lengthOf(
  input: unknown[],
  reading: Reading,
  other: number | unknown[],
  depth: number = reading.path.length,
): number {
  const { maxElements } = reading;
  if (overBudget(reading, 0, maxElements, depth)) return -1;
  let left = -1;
  let right = -1;
  let exceeded;
  // Either getter can throw. Account for both lengths before the exception leaves the trial.
  try {
    try {
      left = announced(input);
    } finally {
      right = typeof other === 'number' ? left : announced(other);
    }
  } finally {
    const maximum = typeof other === 'number' ? Math.min(other, maxElements) : maxElements;
    exceeded = overBudget(reading, Math.max(0, left, right), maximum, depth);
  }
  if (exceeded) return -1;
  if (left < 0 || right < 0) fail(reading, 'schema.unreadable');
  else if (left !== right) fail(reading, 'schema.conflict');
  else return left;
  return -1;
}

function conflict(reading: Reading, name?: string | number): void {
  if (name !== undefined) reading.path.push(name);
  fail(reading, 'schema.conflict');
  if (name !== undefined) reading.path.pop();
}

function dense(input: unknown[], size: number, reading: Reading): boolean {
  const keys = Reflect.ownKeys(input);
  if (overBudget(reading, keys.length - 1, Infinity)) return false;
  if (keys.length === size + 1 && keys.every((key, i) => (i === size ? key === 'length' : key === String(i))))
    return true;
  conflict(reading);
  return false;
}

export function merge(a: unknown, b: unknown, reading: Reading, owned: WeakSet<object>): unknown {
  if (Object.is(a, b)) return a;
  const { path, issues } = reading;
  const start = issues.length;
  if (Array.isArray(a) && Array.isArray(b)) {
    const size = lengthOf(a, reading, b);
    if (size < 0) return;
    if (!dense(a, size, reading) || !dense(b, size, reading)) return;
    const result = [];
    for (let i = 0; i < size && issues.length === start; i++) {
      const key = String(i);
      if (!enumerable(a, key)) return conflict(reading, i);
      path.push(i);
      const left = a[i];
      if (!enumerable(b, key)) fail(reading, 'schema.conflict');
      else result.push(merge(left, b[i], reading, owned));
      path.pop();
    }
    return result;
  }
  if (!isRecord(a) || !isRecord(b)) return conflict(reading);
  if (overBudget(reading, 0)) return;
  // Only private accumulators can be reused. Even a nested value can belong to a caller.
  const reuse = owned.has(a);
  const result: Record<string, unknown> = reuse ? a : {};
  if (!reuse) owned.add(result);
  for (let side = reuse ? 1 : 0; side < 2; side++) {
    const source = side ? b : a;
    const keys = Reflect.ownKeys(source);
    if (overBudget(reading, keys.length)) return;
    for (const key of keys) {
      if (!enumerable(source, key)) return conflict(reading);
      if (unsafe.includes(key)) return conflict(reading, key);
      path.push(key);
      const value = source[key];
      put(result, key, Object.hasOwn(result, key) ? merge(result[key], value, reading, owned) : value);
      path.pop();
      if (issues.length !== start) return;
    }
  }
  return result;
}

export function bound(value: number | undefined): number | undefined {
  if (value !== undefined && !isLength(value)) throw new TypeError('expected integer >= 0');
  return value;
}
