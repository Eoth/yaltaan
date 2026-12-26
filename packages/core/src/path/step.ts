// What a segment enters in a type, and what it finds there: the step that the types of a path are made of, and those of
// the writes that make what a path misses. Types only. Internal to the package: no sub-path exports it.
import type { KeySegment } from './index.ts';

/**
 * What ends a path: a value with no field a path reads. A method is not a place, so a function ends it too; and an
 * empty tuple has no element.
 */
export type PathLeaf =
  | null
  | undefined
  | string
  | number
  | bigint
  | boolean
  | symbol
  | ((...args: never[]) => unknown)
  | Date
  | RegExp
  | readonly [];

/** The segment that names a key: `'1'` for the key `1` of a record, since a number is an index. */
export type NameOf<Key> = Key extends number ? `${Key}` : Key;

/** What enters `T` and what it finds there, for each member of `T` and each segment that enters it. */
export type Step<T, Segment> = unknown extends T
  ? { at: Segment; is: unknown }
  : T extends PathLeaf | readonly unknown[]
    ? T extends PathLeaf
      ? never
      : Segment extends KeySegment
        ? Each<T, Segment>
        : Segment extends IndexIn<T, Segment>
          ? number extends Segment
            ? Each<T, Segment>
            : { at: Segment; is: Own<T, Segment & keyof T> }
          : never
    : Segment extends keyof T
      ? Segment extends number
        ? never
        : { at: Segment; is: Own<T, Segment> }
      : Segment extends `${infer Key extends number}`
        ? number extends Key
          ? Wide<Segment>
          : Key extends keyof T
            ? { at: Segment; is: Own<T, Key> }
            : never
        : Wide<Segment>;

/** Any of the elements, each apart: joined, one typed `unknown` would hide what the others take. */
type Each<T, Segment> = { [K in keyof T]-?: { at: Segment; is: Own<T, K> } }[number & keyof T];

/** An index, or a name known by its type only: worked out once for a segment, whatever `T` is. */
export type Vague<Segment> = Segment extends KeySegment
  ? never
  : Segment extends number
    ? Segment
    : IsWide<Segment> extends true
      ? Segment
      : never;

/**
 * The places a segment may lead to in `T` that `Step` does not tell, and which a write has to suit as well: those it
 * joins, by a type they are all cases of, and one that takes nothing where a write would break a tuple. `or` is a
 * function of what each takes.
 */
export type Beyond<T, Segment> = unknown extends T
  ? never
  : T extends readonly unknown[]
    ? Segment extends number
      ? PastEnd<T, Segment>
      : never
    : Segment extends keyof T & (string | symbol)
      ? Beside<T, Segment>
      : never;

/** A place that takes nothing, and leads nowhere. */
interface Nowhere {
  or: Taker<never>;
  made: never;
}

/**
 * An index known as `number` only may be the length: a write there makes a tuple longer, as only one whose rest comes
 * last may be. So does the length of a tuple without a rest, an index that another member of a union may have. Where
 * elements follow the rest, no index says which of them it is.
 */
type PastEnd<T extends readonly unknown[], Segment extends number> = number extends T['length']
  ? T extends readonly [...unknown[], unknown]
    ? Nowhere | (`${Segment}` extends keyof T ? never : unknown extends T[number] ? AnyElement<T> : never)
    : never
  : `${Segment}` extends keyof T
    ? never
    : Segment extends T['length']
      ? Nowhere
      : number extends Segment
        ? Nowhere
        : never;

type AnyElement<T> = { [K in keyof T]-?: { or: Taker<Own<T, K>>; made: never } }[number & keyof T];

/**
 * What a name known by its type only may name in a record that types it by an index signature: the signature, and each
 * field listed beside it, in `or`, since what is found is of the type of the signature; `made` where it may be missing.
 * A function of what it holds keeps a field apart from the signature, whose type it is a case of.
 */
type Beside<T, Name extends keyof T> =
  { [K in keyof T as NameOf<K>]-?: { or: Taker<Own<T, K>>; made: Missable<T, K> } } extends Readonly<
    Record<Name, infer Entry>
  >
    ? Entry
    : never;

type Missable<T, Key extends keyof T> = { [K in never]: 1 } extends Pick<T, Key> ? true : never;

type IndexIn<T, Segment> = number extends Segment | T['length' & keyof T]
  ? Segment extends number
    ? 1 extends (number extends Segment ? 1 : Fit<Segment>)
      ? Segment
      : never
    : never
  : Segment extends number
    ? `${Segment}` extends keyof T
      ? Segment
      : never
    : never;

type Wide<Segment> = Segment extends string | symbol
  ? IsWide<Segment> extends true
    ? { at: Segment; is: unknown }
    : never
  : never;

/**
 * `1` for numbers that may all be an index, none negative, nor a fraction, nor written with an exponent: those of which
 * the opposite is written as a `bigint` is.
 */
export type Fit<Segment> = [`-${Segment & number}`] extends [`${bigint}`] ? 1 : 2;

/** Whether a segment is known by its type only: `string`, `number`, a pattern of either, or `symbol`. */
export type IsWide<Segment> = { [K in never]: 1 } extends { [K in Segment & PropertyKey]: 1 } ? true : false;

/** Whether `exactOptionalPropertyTypes` is set, without which an optional field may hold `undefined`. */
type IsExact = { a: undefined } extends { a?: never } ? false : true;

/** What a field or an element holds when it is there: under `exactOptionalPropertyTypes`, no `undefined` of its own. */
export type Own<T, Key extends keyof T> = undefined extends T[Key]
  ? IsExact extends true
    ? { [K in Key]-?: T[K] }[Key]
    : T[Key]
  : T[Key];

/** A place typed `any` takes anything, and leaves what the others take as it is, which `any` would not. */
export type Taker<Value> = (value: unknown extends Value ? unknown : Value) => void;
