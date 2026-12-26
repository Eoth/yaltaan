// The types a schema gives, and the copied interface judged by the specification's own, both ways (ADR 0031). Nothing
// here runs but the empty test that keeps the file a test: the compiler is the judge.
import { test } from 'node:test';

import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { StandardIssue } from '@yaltaan/core/issue';
import { assertType, type Equal } from '@yaltaan/testing';

import * as s from './index.ts';
import {
  array,
  boolean as booleanSchema,
  withDefault,
  discriminatedUnion,
  intersect,
  lazy,
  literal,
  map,
  nullable,
  number,
  object,
  optional,
  record,
  set,
  string,
  tuple,
  union as choice,
  withMessages,
  type InferInput,
  type InferOutput,
  type Schema,
  type StandardOptions,
  type StandardProps,
  type StandardResult,
  type StandardSchema,
  type StandardTypes,
} from './index.ts';

// Assignable in both directions: the specification states readonly members and optional ones, which `Equal` would
// tell apart from the same members written through a named alias.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

assertType<Same<StandardSchema<string, number>, StandardSchemaV1<string, number>>>();
assertType<Same<StandardProps<string, number>, StandardSchemaV1.Props<string, number>>>();
assertType<Same<StandardResult<number>, StandardSchemaV1.Result<number>>>();
assertType<Same<StandardOptions, StandardSchemaV1.Options>>();
assertType<Same<StandardTypes<string, number>, StandardSchemaV1.Types<string, number>>>();
assertType<Same<StandardIssue, StandardSchemaV1.Issue>>();

const login = object({
  email: string(),
  age: optional(number()),
  nick: optional(string(), { exactOptional: true }),
  plan: nullable(literal('free')),
  tags: array(string()),
  inner: object({ deep: optional(nullable(number())) }),
});

interface Login {
  email: string;
  age?: number | undefined;
  nick?: string;
  plan: 'free' | null;
  tags: string[];
  inner: { deep?: number | null | undefined };
}

assertType<Equal<InferOutput<typeof login>, Login>>();
assertType<Equal<InferInput<typeof login>, Login>>();
assertType<Equal<StandardSchemaV1.InferOutput<typeof login>, Login>>();
assertType<Equal<StandardSchemaV1.InferInput<typeof login>, Login>>();

// What any library that accepts a Standard Schema writes in its signature, and what Angular's validator asks.
const accepted: StandardSchemaV1<Login, Login> = login;
assertType<Equal<typeof accepted, StandardSchemaV1<Login, Login>>>();

const stringSchema = string();
assertType<Equal<InferOutput<typeof stringSchema>, string>>();
const numberSchema = number();
assertType<Equal<InferOutput<typeof numberSchema>, number>>();
const literalString = literal('a');
assertType<Equal<InferOutput<typeof literalString>, 'a'>>();
const literalNull = literal(null);
assertType<Equal<InferOutput<typeof literalNull>, null>>();
const nullableOptional = object({ a: nullable(optional(string())) });
// `nullable` over `optional` still requires the key: the type says what a read does.
assertType<Equal<InferOutput<typeof nullableOptional>, { a: string | null | undefined }>>();

const loose = object({ a: string() }, { unknownKeys: 'passthrough' });
const looseValue = {} as InferOutput<typeof loose>;
assertType<Equal<typeof looseValue.a, string>>();
assertType<Equal<(typeof looseValue)['anything'], unknown>>();

const strict = object({ a: string() }, { unknownKeys: 'reject' });
assertType<Equal<InferOutput<typeof strict>, { a: string }>>();

const union = discriminatedUnion('by', [
  object({ by: literal('card'), pan: string() }),
  object({ by: literal('cash'), rounded: optional(number()) }),
]);
assertType<
  Equal<InferOutput<typeof union>, { by: 'card'; pan: string } | { by: 'cash'; rounded?: number | undefined }>
>();

const worded = withMessages(login, (issue) => issue.code);
assertType<Equal<typeof worded, typeof login>>();

const composed = object({
  id: withDefault(number(), 0),
  pair: tuple([literal('tag'), withDefault(string(), 'x')]),
  tags: map(string(), set(choice([number(), booleanSchema()]))),
  prices: record(literal('EUR'), number()),
});
interface Composed {
  id: number;
  pair: ['tag', string];
  tags: Map<string, Set<number | boolean>>;
  prices: { EUR?: number };
}
assertType<Equal<InferOutput<typeof composed>, Composed>>();
assertType<
  Same<
    InferInput<typeof composed>,
    Omit<Composed, 'id' | 'pair'> & {
      id?: number | undefined;
      pair: ['tag', string | undefined];
    }
  >
>();
const both = intersect([object({ key: choice([literal(1), literal(2)]) }), object({ n: withDefault(number(), 1) })]);
assertType<Same<InferOutput<typeof both>, { key: 1 | 2; n: number }>>();
assertType<Same<InferInput<typeof both>, { key: 1 | 2; n?: number | undefined }>>();
const deferred = lazy(() => composed);
assertType<Equal<InferOutput<typeof deferred>, Composed>>();
interface Tree {
  children: Tree[];
}
const tree: Schema<Tree> = lazy(() => object({ children: array(tree) }));
assertType<Equal<StandardSchemaV1.InferInput<typeof tree>, Tree>>();

const length = s.transform(string(), (text) => text.length);
const positive = s.refine(length, (size) => size > 0);
const label = s.transform(positive, (n) => ({ count: n }));
assertType<Equal<InferInput<typeof length>, string>>();
assertType<Equal<InferOutput<typeof length>, number>>();
assertType<Equal<InferInput<typeof positive>, string>>();
assertType<Equal<InferOutput<typeof positive>, number>>();
assertType<Equal<StandardSchemaV1.InferInput<typeof label>, string>>();
assertType<Equal<StandardSchemaV1.InferOutput<typeof label>, { count: number }>>();
const base = object({ a: length, b: withDefault(length, 'x'), c: optional(length, { exactOptional: true }) });
const patch = s.partial(base);
assertType<Equal<InferInput<typeof patch>, { a?: string | undefined; b?: string | undefined; c?: string }>>();
assertType<Equal<InferOutput<typeof patch>, { a?: number | undefined; b?: number | undefined; c?: number }>>();
const selected = s.pick(base, ['b']);
assertType<Equal<InferInput<typeof selected>, { b?: string | undefined }>>();
assertType<Equal<InferOutput<typeof selected>, { b: number }>>();
const rest = s.omit(base, ['a', 'c']);
assertType<Equal<InferInput<typeof rest>, InferInput<typeof selected>>>();
assertType<Equal<InferOutput<typeof rest>, InferOutput<typeof selected>>>();
const extended = s.extend(selected, { b: label, d: length });
assertType<Equal<InferInput<typeof extended>, { b: string; d: string }>>();
assertType<Equal<InferOutput<typeof extended>, { b: { count: number }; d: number }>>();
const child = object({ x: length });
const deep = s.deepPartial(
  object({
    list: optional(nullable(array(child)), { exactOptional: true }),
    row: tuple([child]),
    groups: map(length, set(child)),
    keys: record(
      s.transform(literal('x'), () => 'y' as const),
      child,
    ),
    derived: s.transform(child, (val) => val.x),
  }),
);
type Patch<T> = { x?: T | undefined };
type Deep<I, T> = {
  list?: Patch<I>[] | null;
  row?: [Patch<I>] | undefined;
  groups?: Map<I, Set<Patch<I>>> | undefined;
  keys?: Partial<Record<T & string, Patch<I>>> | undefined;
  derived?: (I extends string ? { x: I } : I) | undefined;
};
assertType<Equal<InferInput<typeof deep>, Deep<string, 'x'>>>();
assertType<Equal<InferOutput<typeof deep>, Deep<number, 'y'>>>();
const keep = s.pick(loose, ['a']);
assertType<Equal<InferOutput<typeof keep>['other'], unknown>>();

// Never called: each line states a compile error, and would throw if it ran.
export function refusedByTheCompiler(): Schema[] {
  return [
    // @ts-expect-error a conversion sees the previous output
    s.transform(length, (value: string) => value),
    // @ts-expect-error a synchronous predicate returns a boolean
    s.refine(length, async () => true),
    // @ts-expect-error a conversion must return synchronously
    s.transform(length, async (n) => n),
    // @ts-expect-error never drop a whole-object check to change its fields
    s.partial(s.refine(base, () => true)),
    // @ts-expect-error select declared fields only
    s.pick(base, ['other']),
    // @ts-expect-error omit declared fields only
    s.omit(base, ['other']),
    // @ts-expect-error a record must produce string keys
    record(length, string()),
    // @ts-expect-error the default is an input of the inner schema
    withDefault(literal('USD'), 'EUR'),
    // @ts-expect-error a record reads string keys
    record(number(), string()),
    // @ts-expect-error each slot needs a schema
    tuple([number(), 1]),
    // @ts-expect-error a union needs at least one branch
    choice([]),
    // @ts-expect-error an intersection needs at least one branch
    intersect([]),
    // @ts-expect-error the factory must be synchronous
    lazy(async () => string()),
    // @ts-expect-error a number has no pattern
    number({ pattern: /a/ }),
    // @ts-expect-error a pattern needs maxLength
    string({ pattern: /a/ }),
    // @ts-expect-error a literal is no bigint: no schema of numbers reads one, and JSON cannot carry one
    literal(1n),
    // @ts-expect-error a string has no min
    string({ min: 1 }),
    // @ts-expect-error unknownKeys names one of three modes
    object({}, { unknownKeys: 'keep' }),
    // @ts-expect-error an entry is a schema
    object({ a: 1 }),
    // @ts-expect-error a literal is a primitive
    literal({}),
    // @ts-expect-error an option needs a literal under the key
    discriminatedUnion('by', [object({ by: string() })]),
    // @ts-expect-error an option needs the key
    discriminatedUnion('by', [object({ other: literal(1) })]),
    // @ts-expect-error optional holds a schema
    optional('a'),
  ];
}

test('the types of a schema are checked by the compiler', () => {});

const different = intersect([object({ x: optional(string()) }), object({ x: withDefault(number(), 2) })]);
assertType<Equal<InferOutput<typeof different>['x'], number>>();
const replaceNumber = s.extend(object({ 1: number() }), { '1': string() });
const replaceString = s.extend(object({ '1': number() }), { 1: string() });
assertType<Same<InferOutput<typeof replaceNumber>, { 1: string }>>();
assertType<Same<InferInput<typeof replaceString>, { 1: string }>>();
const mutable = [number()];
const fixed = tuple(mutable);
assertType<Equal<typeof fixed.items, Readonly<typeof mutable>>>();

export function uncertain(key: 'a' | 'b', many: ('a' | 'b')[], inner: Schema<{ x: string }>): void {
  const fields = object({ a: string(), b: string() });
  const part = s.deepPartial(object({ inner, nested: array(inner) }));
  const result = s.parse(part, {});
  if (result.ok) {
    // @ts-expect-error erased child metadata cannot guarantee a required field
    result.value.inner?.x.toUpperCase();
    // @ts-expect-error the same uncertainty travels through containers
    result.value.nested?.[0]?.x.toUpperCase();
  }
  const chosen = s.pick(fields, [key]);
  const removed = s.omit(fields, [key]);
  const some = s.pick(fields, many);
  type Possible = Record<string, unknown>;
  assertType<Same<InferOutput<typeof chosen>, Possible>>();
  assertType<Same<InferOutput<typeof some>, Possible>>();
  assertType<Equal<{} extends InferInput<typeof removed> ? true : false, false>>();
  const symbol = Symbol();
  // @ts-expect-error symbols have no field name
  object({ [symbol]: string() });
  // @ts-expect-error extensions use the same domain
  s.extend(fields, { [symbol]: string() });
}

// Generate every ordered pair of keys. A single choice between two distinct keys cannot guarantee either one.
type Fields = { a: Schema<string>; b: Schema<number>; c: Schema<boolean>; 1: Schema<'one'> };
type Names = keyof Fields;
type Selected<K extends Names> = ReturnType<typeof s.pick<Fields, 'strip', readonly [K]>>;
type Removed<K extends Names> = ReturnType<typeof s.omit<Fields, 'strip', readonly [K]>>;
type Values = s.ObjectOutput<Fields>;
type SelectionLaw = {
  [A in Names]: {
    [B in Names]: A extends B
      ? [Same<InferOutput<Selected<A>>, Pick<Values, A>>, Same<InferInput<Removed<A>>, Omit<Values, A>>]
      : [Same<InferOutput<Selected<A | B>>, Record<string, unknown>>, Same<InferInput<Removed<A | B>>, never>];
  }[Names];
}[Names];
assertType<Equal<SelectionLaw, [true, true]>>();

const numeric = s.pick(object({ 1: string(), two: number() }), ['1']);
const textual = s.omit(object({ '1': string(), two: number() }), [1]);
assertType<Same<InferOutput<typeof numeric>, { 1: string }>>();
assertType<Same<InferOutput<typeof textual>, { two: number }>>();

export function inverseTypes(erased: Schema<string>, flag: boolean): void {
  const size = s.codec(length, (n) => 'x'.repeat(n));
  const order = object({ qty: withDefault(size, '1'), other: optional(array(size)) });
  const result = s.encode(order, { qty: 1 });
  if (result.ok) assertType<Equal<typeof result.value, { qty?: string | undefined; other?: string[] | undefined }>>();
  assertType<Equal<InferOutput<typeof order>, { qty: number; other?: number[] | undefined }>>();
  const upper = s.transform(string(), (x) => x.toUpperCase());
  // @ts-expect-error a transformation needs an inverse even with the same input and output types
  s.encode(upper, '');
  // @ts-expect-error a refinement cannot make a transformation reversible
  s.encode(positive, 1);
  // @ts-expect-error a missing inverse travels through every layer
  s.encode(array(object({ x: optional(withDefault(choice([upper, string()]), '')) })), []);
  // @ts-expect-error uncertainty cannot certify an inverse
  s.encode(flag ? string() : upper, '');
  // @ts-expect-error an erased schema has lost its evidence
  s.encode(erased, '');
  // @ts-expect-error record keys need inverses too
  s.encode(record(upper, string()), {});
  // @ts-expect-error a partial field can still be present
  s.encode(s.deepPartial(base), {});
  // @ts-expect-error the inverse takes the decoded type
  s.codec(length, (text: string) => text);
  // @ts-expect-error the inverse returns the original input
  s.codec(length, (n) => n);
  // @ts-expect-error encoding is synchronous
  s.codec(length, async (n) => String(n));
  s.encode(s.omit(object({ a: size, b: upper }), ['b']), { a: 1 });
  s.encode(
    s.withMessages(order, () => ''),
    null,
  );
}

export function writeGeneric<S extends s.Codec>(schema: S, value: unknown): void {
  s.encode(schema, value);
  s.encode(array(schema), [value]);
  // @ts-expect-error a dynamic declaration accepts no statically known input
  const broad: s.ObjectSchema<s.Entries> = login;
  const erased: s.ObjectSchema<{ key: Schema<string> }> = object({ key: string() });
  s.parse(broad, value);
  // @ts-expect-error a wider annotation can hide a one-way transformation
  s.encode(erased, value);
}

export function uncertainInverse(flag: boolean, key: string): void {
  const a = { a: s.transform(string(), (x) => x.toUpperCase()) };
  const b = { b: string() };
  // @ts-expect-error a field of either declaration can need an inverse
  s.encode(object(flag ? a : b), { a: 'A' });
  // @ts-expect-error a computed key may leave the transformation in place
  s.encode(s.extend(object(a), { [key]: string() }), { a: 'A', b: 'B' });
  const result = s.parse(s.extend(object({ a: number() }), { [key]: string() }), {});
  if (result.ok) {
    // @ts-expect-error the original number can survive
    result.value['a']?.toUpperCase();
  }
  s.encode(s.extend(object(a), { a: string() }), {});
  // @ts-expect-error a union cannot certify an inverse even with reversible children
  s.encode(object(flag ? { a: number() } : b), {});
}

// Object spread replaces a field only if every possible declaration writes its name.
type Entry<K extends FieldName, V> = { [P in K]: V };
type FieldName = string | number;
type At<T, K> = T[K & keyof T];
type Invertible<T> = [T] extends [s.Codec] ? true : false;
type Spread<A extends FieldName, F extends s.Entries> = ReturnType<
  typeof s.extend<Entry<A, s.Leaf<number, number>>, 'strip', F>
>;
type Replacement<K extends FieldName> = Entry<K, s.Codec<string>>;
type ExtensionLaw = {
  [A in Names]: {
    [B in Names]: [
      Invertible<s.ObjectSchema<Entry<A, s.Leaf<number, number>> | Replacement<B>>>,
      Same<Invertible<Spread<A, Replacement<B>>>, `${A}` extends `${B}` ? true : false>,
      Invertible<Spread<A, Replacement<B> | Replacement<'other'>>>,
      Invertible<Spread<A, Replacement<string>>>,
      Same<At<InferOutput<Spread<A, Replacement<string>>>, A>, unknown>,
      Same<InferInput<Spread<A, Replacement<string>>>, never>,
    ];
  }[Names];
}[Names];
assertType<Equal<ExtensionLaw, [false, true, false, false, true, true]>>();
assertType<Invertible<Spread<1, Replacement<'1'>>>>();
assertType<Invertible<Spread<'1', Replacement<1>>>>();

export function survivingFields(flag: boolean, key: string): void {
  const branch = { id: string(), a: length };
  const alternative = { id: string(), b: number() };
  const shape = object(flag ? branch : alternative);
  // @ts-expect-error omitting the common field still leaves a possible transformation
  s.encode(s.omit(shape, ['id']), {});
  // @ts-expect-error extending a declaration cannot forget its other fields
  s.encode(s.extend(shape, { c: string() }), {});
  const optionalBranch = { a: optional(string(), { exactOptional: true }) };
  const either = object(flag ? optionalBranch : alternative);
  assertType<Equal<InferOutput<typeof either>['a'], unknown>>();
  const dynamic = s.extend(object(optionalBranch), { [key]: number() });
  const result = s.parse(dynamic, {});
  if (result.ok) {
    // @ts-expect-error the optional field can still be absent
    result.value['a'].toString();
  }
}

export function dynamicSelection(key: string): void {
  const shape = s.extend(object({ a: length }), { [key]: string() });
  // @ts-expect-error a selected field can still carry the transformation
  s.encode(s.pick(shape, ['a']), { a: 1 });
  const written = s.extend(object({ a: number() }), { [key]: string() });
  // @ts-expect-error an index signature cannot certify an inverse
  s.encode(written, { a: 1 });
  s.encode(
    s.codec(written, (value) => value),
    { a: 1 },
  );
  const certain = s.extend(object({ a: length }), { [key]: string(), a: string() });
  assertType<Equal<InferOutput<typeof certain>['a'], string>>();
  // @ts-expect-error the other names are still uncertain
  s.encode(certain, { a: 'A' });
}

export function uncertainPresence(flag: boolean, extra: Schema<{ b: string }>[]): void {
  const exact = optional(string(), { exactOptional: true });
  // @ts-expect-error a field that accepts absence cannot promise a present string after widening
  const required: Schema<string> = exact;
  void required;
  const nick = flag ? string() : exact;
  const byField = s.parse(object({ nick }), {});
  // @ts-expect-error the selected field may accept absence
  if (byField.ok) byField.value.nick.toUpperCase();
  const byShape = s.parse(object(flag ? { nick: exact } : { nick: string() }), {});
  // @ts-expect-error the selected declaration may leave nick absent
  if (byShape.ok) byShape.value.nick.toUpperCase();
  const combined = intersect([object({ a: number() }), ...extra]);
  assertType<Same<InferInput<typeof combined>, { a: number }>>();
  assertType<Same<InferOutput<typeof combined>, { a: number }>>();
  const result = s.parse(combined, { a: 1 });
  // @ts-expect-error the spread can be empty
  if (result.ok) result.value.b.toUpperCase();
  const prefix = intersect([object({ a: number() }), object({ c: string() }), ...extra]);
  assertType<Same<InferOutput<typeof prefix>, { a: number; c: string }>>();
}

const merged = intersect([
  object({
    tags: map(string(), number()),
    seen: set(string()),
    when: s.transform(number(), (value) => new Date(value)),
    read: s.transform(string(), (value) => () => value),
    prices: record(string(), number()),
  }),
  object({ id: number() }),
]);
type Merged = InferOutput<typeof merged>;
assertType<Equal<Merged['tags'], Map<string, number>>>();
assertType<Equal<Merged['seen'], Set<string>>>();
assertType<Equal<Merged['when'], Date>>();
assertType<Equal<Merged['read'], () => string>>();
assertType<Equal<keyof Merged['prices'], never>>();

type Email = string & { readonly __brand: 'Email' };
class Money {
  readonly #cents = 100;
  currency?: string;
  get cents() {
    return this.#cents;
  }
}
const branded = intersect([
  object({
    email: s.transform(string(), (value) => value as Email),
    size: s.transform(string(), (value) => value as 'small' | (string & {})),
    emails: array(s.transform(string(), (value) => value as Email)),
    price: s.transform(number(), () => new Money()),
    note: optional(string()),
  }),
  object({ id: number() }),
]);
type Branded = InferOutput<typeof branded>;
assertType<Equal<Branded['email'], Email>>();
assertType<Equal<Branded['size'], 'small' | (string & {})>>();
assertType<Equal<Branded['emails'], Email[]>>();
assertType<Equal<Branded['price'], Money>>();
assertType<Equal<keyof Branded, 'email' | 'size' | 'emails' | 'price' | 'id'>>();

export function exactPatch(flag: boolean) {
  const shape = object({ name: optional(string(), { exactOptional: true }) });
  const field = s.deepPartial(shape).entries.name;
  // @ts-expect-error a reused field of a deep patch can still go missing
  const required: Schema<string> = field;
  void required;
  const value = s.parse(object({ name: flag ? string() : field }), {});
  // @ts-expect-error the patch still permits absence
  if (value.ok) value.value.name.toUpperCase();
}

export function computed(flag: boolean, key: string, name: `a${string}`): void {
  const passthrough = s.extend(object({}, { unknownKeys: 'passthrough' }), { [key]: string() });
  assertType<Equal<InferOutput<typeof passthrough>['c'], unknown>>();
  const x: Record<`x${string}`, s.Codec<number>> = { xy: number() };
  const y: Record<`${string}y`, s.Codec<string>> = { xy: string() };
  const extended = s.extend(object(x), y);
  assertType<Equal<InferOutput<typeof extended>['xy'], unknown>>();
  const fields: Record<`a${string}`, typeof length> = { ax: length, ay: length };
  // @ts-expect-error a pattern can leave a transformation behind
  s.encode(s.omit(object(fields), [name]), { ay: 1 });
  const alternatives = object(flag ? { a: string() } : { b: number() });
  const output: InferOutput<typeof alternatives> = { a: 'x' };
  const changed = s.extend(object({ a: string() }), flag ? { a: number() } : {});
  // @ts-expect-error neither branch accepts a boolean
  const input: InferInput<typeof changed> = { a: true };
  const a = { id: string() };
  const b = { id: string(), x: length };
  // @ts-expect-error the explicit union keeps the branch with the transformation
  s.encode(object<typeof a | typeof b>(flag ? b : a), { id: 'id', x: 1 });
  void [input, output];
}

export function report(errors: readonly s.SchemaIssue[]) {
  const email = errors.filter((issue) => issue.path.includes('email'));
  const first = errors.find((issue) => issue.path.indexOf('email') === 0);
  const byField = new Map<string | number | undefined, s.SchemaIssue[]>();
  for (const issue of errors) {
    const field = issue.path[0];
    const group = byField.get(field);
    if (group) group.push(issue);
    else byField.set(field, [issue]);
  }
  const nested: s.SchemaIssue[] = errors.map((issue) => ({ ...issue, path: ['user', ...issue.path] }));
  return { email, first, byField, nested };
}

export function unknownOptions(flag: boolean) {
  // @ts-expect-error a valid policy does not excuse a second unknown option
  object({}, { unknownKeys: 'reject', foo: 1 });
  // @ts-expect-error the misspelled branch would silently strip unknown keys
  object({}, flag ? { unknownKeys: 'reject' } : { unknownKey: 'strip' });
  // @ts-expect-error an omitted branch cannot hide an extra key
  object({}, flag ? { unknownKeys: 'reject', foo: 1 } : undefined);
  // @ts-expect-error only exactOptional is supported
  optional(string(), { exactOptional: true, foo: 1 });
  // @ts-expect-error both branches must name valid options
  optional(string(), flag ? { exactOptional: true } : { exactOption: false });
}

export function optionUnions(flag: boolean) {
  const name = optional(string(), flag ? { exactOptional: true } : {});
  const fields = object({ name }, flag ? { unknownKeys: 'reject' } : {});
  assertType<Equal<typeof name.exact, boolean>>();
  assertType<Equal<typeof fields.unknownKeys, 'strip' | 'reject'>>();
  assertType<Equal<InferOutput<typeof fields>, { name?: string | undefined }>>();
}

export function maybeOptions(flag: boolean) {
  const name = optional(string(), flag ? { exactOptional: true } : undefined);
  const fields = object({ name }, flag ? { unknownKeys: 'reject' } : undefined);
  assertType<Equal<typeof name.exact, boolean>>();
  assertType<Equal<typeof fields.unknownKeys, 'strip' | 'reject'>>();
}
