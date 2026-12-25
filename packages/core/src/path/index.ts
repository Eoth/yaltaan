// The Path contract of ARCHITECTURE.md §5.3: an array of segments inside the library, a text form at its boundaries
// only (a field name, a server error, a message), and the refusal of the keys that reach a prototype on writes.
//
// Text grammar, read by parsePath and written by formatPath:
//   path    = "" | first *rest
//   first   = name | bracket
//   rest    = "." name | bracket
//   name    = [A-Za-z_$] *[A-Za-z0-9_$], an ASCII identifier: a string segment
//   bracket = "[" index "]" | "[" quoted "]"
//   index   = "0" | [1-9] *[0-9], at most Number.MAX_SAFE_INTEGER: a number segment
//   quoted  = a JSON string literal (RFC 8259 §7): a string segment, any key, the empty one included
// One text form per path: formatPath writes a name wherever the key is an identifier and a quoted key elsewhere, so a
// key that looks like an index ("3") stays a string (`["3"]`) and `items.3` is a syntax error, never a guess. Names are
// ASCII so that every runtime reads and writes the same text: which characters are Unicode identifiers changes with
// the Unicode version of each engine.
//
// Each regular expression is anchored where the scanner stands (`y`) and is a sequence of alternatives that no code
// unit can start twice (a name, an index, a quoted key), so none can backtrack more than once per code unit: reading a
// text takes a time linear in its length, which parsePath bounds before it starts.
//
// Differences from es-toolkit 1.53.2, each checked on generated inputs by the judge of the tests:
//   - parsePath: a quoted key is a JSON string, whose escapes (`\n`, `\u0041`) are decoded; es-toolkit only drops their
//     backslash
//   - parsePath: a text outside the grammar is an issue; es-toolkit reads every text, as lodash does
import { err, ok, type Result } from '../result/index.ts';

/**
 * A segment that designates an array element by a stable identity (an id) rather than by its index, so that what is
 * attached to it follows the element when it moves.
 * @since 0.1
 * @experimental
 */
export interface KeySegment {
  readonly key: unknown;
}

/**
 * One step of a `Path`: a property name, an array index, a symbol, or a key segment.
 * @since 0.1
 * @experimental
 */
export type PathSegment = string | number | symbol | KeySegment;

/**
 * Where a value sits in a structure, from its root; the empty path is the root itself. Without a type argument, any
 * path. `Path<T>` is every path `T` holds, down to 6 segments: an array element by its index or a key segment, a tuple
 * element by its own index, an optional or nullable field as what it holds, a numeric key by its text. Beyond 6
 * segments, or under `unknown` and `any`, any segments are accepted: the type says what it knows and stops there, and
 * `PathValue` says `unknown`. A union gives the paths of each of its members. The type lists every path, so its cost
 * follows their number: `Path<T, 3>` stops typing after 3 segments, for a model too wide to list, and `Path<T, 8>` goes
 * further, for a model that needs it. A parameter is better typed by `ValidPath`, which checks one path along itself,
 * and refuses what a list cannot leave out: a negative index, or `'01'` for a numeric key.
 * @since 0.1
 * @experimental
 */
export type Path<T = unknown, Depth extends 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 = 6> = unknown extends T
  ? readonly PathSegment[]
  : readonly [] | PathsOf<T, Fewer[Depth]>;

/**
 * What ends a path: a value with no field a path reads. A method is not a place, so a function ends it too; and an
 * empty tuple has no element.
 */
type PathLeaf =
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

/** Countdown of the segments left after this one, an index being a segment. */
type Fewer = [never, 0, 1, 2, 3, 4, 5, 6, 7];

type PathsOf<T, Depth extends number> = T extends PathLeaf
  ? never
  : unknown extends T
    ? readonly PathSegment[]
    : [Depth] extends [never]
      ? readonly PathSegment[]
      : T extends readonly (infer Element)[]
        ? number extends T['length']
          ? StepPath<number | KeySegment, Element, Fewer[Depth]>
          : | StepPath<KeySegment, Element, Fewer[Depth]>
            | { [K in keyof T]-?: StepPath<IndexOf<K>, T[K], Fewer[Depth]> }[number]
        : { [K in keyof T]-?: StepPath<NameOf<K>, T[K], Fewer[Depth]> }[keyof T];

type StepPath<Segment, Value, Depth extends number> = readonly [Segment, ...(readonly [] | PathsOf<Value, Depth>)];

/** The segment that names a key: `'1'` for the key `1` of a record, since a number is an index. */
type NameOf<Key> = Key extends number ? `${Key}` : Key;

/** The index that a key of a tuple names, `1` for `'1'`. */
type IndexOf<Key> = Key extends `${infer Index extends number}` ? Index : never;

/**
 * The value at this path of `T`: `undefined` is added where a step may hold nothing (an optional or nullable field, a
 * key of an index signature, an array element, a field only some members of a union have); `unknown` for a path `T`
 * does not type.
 * @since 0.3
 * @experimental
 */
export type PathValue<T, P extends Path> = P extends readonly [infer Segment, ...infer Rest extends Path]
  ? PathValue<ValueIn<T, Segment>, Rest>
  : P extends readonly []
    ? T
    : unknown;

/** What `T` holds at a segment, and `undefined` where some value of `T` may hold nothing there. */
type ValueIn<T, Segment> = unknown extends T
  ? unknown
  : T extends PathLeaf
    ? undefined
    : T extends readonly unknown[]
      ? `${Segment extends number ? Segment : ''}` extends infer Index extends keyof T
        ? T[Index]
        : Step<T, Segment>['is'] | undefined
      : Segment extends keyof T
        ? Segment extends number
          ? undefined
          : T[Segment] | Unlisted<T, Segment>
        : Segment extends `${infer Key extends keyof T & number}`
          ? number extends Key
            ? unknown
            : T[Key] | Unlisted<T, Key>
          : Step<T, Segment>['is'] | undefined;

/** `undefined` where `T` types a segment by an index signature only. */
type Unlisted<T, Segment extends PropertyKey> = T extends { [Name in Segment]: unknown }
  ? IsWide<Segment> extends true
    ? undefined
    : never
  : undefined;

/**
 * `P` when each of its segments enters what `T` holds there, and otherwise what was expected in the place of each that
 * does not, which is what the error of the compiler shows. The type of a parameter, `T` and `P` being inferred from the
 * call: `<T, const P extends Path>(value: T, path: ValidPath<T, P>)`. Of a union of models, a segment enters one of
 * them at least; of a union of segments or of paths, each has to enter. A numeric key is entered by its text as
 * JavaScript writes it, `'1'` and not `'01'`. A segment known by its type only, `string` or `symbol`, is accepted where
 * a field may be, and so is any segment under `unknown`: the caller vouches for them, as for what follows a segment
 * whose type is a type parameter, which is compared with little.
 * @since 0.3
 * @experimental
 */
export type ValidPath<T, P extends Path> = Walk<T, P> extends readonly [unknown] ? P : NoInfer<Along<T, P>>;

/** Where `P` leads, `[value]`, or `[never, 0]` when a segment does not enter what the one before holds. */
type Walk<T, P> = P extends readonly [infer Segment, ...infer Rest]
  ? [Segment, Segment] extends [PathSegment, Step<T, Segment>['at']]
    ? Walk<Step<T, Segment>['is'], Rest>
    : [never, 0]
  : P extends readonly []
    ? [T]
    : [unknown];

/** Each segment of `P` where it enters what the one before holds, and what enters it where it does not. */
type Along<T, P> = P extends readonly [infer Segment, ...infer Rest]
  ? readonly [
      [PathSegment] extends [Segment]
        ? Segment
        : [Segment, Segment] extends [PathSegment, Step<T, Segment>['at']]
          ? Segment
          : Expected<T, Segment>,
      ...Along<Step<T, Segment>['is'], Rest>,
    ]
  : P;

/**
 * What a segment had to be to enter `T`: anything after one that enters nothing, so that the error stops at the first.
 * The two `keyof` add nothing for a known `T`: a segment is compared with them where a generic key leads to `T`.
 */
type Expected<T, Segment> = [T] extends [never]
  ? PathSegment
  : Entries<T, Segment> | (keyof Named<T> & `${string}`) | (2 extends Fit<Segment> ? never : keyof Listed<T> & number);

type Entries<T, Segment> = T extends null | undefined
  ? never
  : T extends PathLeaf
    ? EndOfPath
    : T extends readonly unknown[]
      ? KeySegment | (number extends T['length'] ? (2 extends Fit<Segment> ? 0 : number) : IndexOf<keyof T>)
      : unknown extends T
        ? PathSegment
        : { [K in keyof T]-?: number extends K ? Spelt<Segment> : NameOf<K> }[keyof T];

/** The text of any number, which `'01'` is one of for the compiler, and no key. */
type Spelt<Segment> = Segment extends `${number}` ? CanonicalNumber : `${number}`;

type Named<T> = T extends PathLeaf | readonly unknown[]
  ? unknown
  : { [K in keyof T as number extends K ? never : NameOf<K>]: K };
type Listed<T> = T extends readonly unknown[] ? (number extends T['length'] ? T : unknown) : unknown;

/** What the compiler names where a path goes on inside a text, a date or a function: a segment that no value is. */
interface EndOfPath extends KeySegment {
  readonly [end]: never;
}
declare const end: unique symbol;

/** What the compiler names for the key of a number that is not written as JavaScript writes it: `'01'`, `'1.0'`. */
interface CanonicalNumber extends KeySegment {
  readonly [end]: never;
}

/** What enters `T` and what it finds there, for each member of `T` and each segment that enters it. */
type Step<T, Segment> = unknown extends T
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
type Fit<Segment> = [`-${Segment & number}`] extends [`${bigint}`] ? 1 : 2;

/** Whether a segment is known by its type only: `string`, `number`, a pattern of either, or `symbol`. */
type IsWide<Segment> = { [K in never]: 1 } extends { [K in Segment & PropertyKey]: 1 } ? true : false;

/** Whether `exactOptionalPropertyTypes` is set, without which an optional field may hold `undefined`. */
type IsExact = { a: undefined } extends { a?: never } ? false : true;

/** What a field or an element holds when it is there: under `exactOptionalPropertyTypes`, no `undefined` of its own. */
type Own<T, Key extends keyof T> = undefined extends T[Key]
  ? IsExact extends true
    ? { [K in Key]-?: T[K] }[Key]
    : T[Key]
  : T[Key];

/**
 * What `get` finds at this path of `T`, a step that holds nothing being its error and not a value; `unknown` for a path
 * `T` does not type. Of a path that may lead to several places, a union of paths or of segments, what each holds.
 * @since 0.3
 * @experimental
 */
export type FoundAt<T, P extends Path> = Walk<T, P>[0];

/**
 * What a write may leave at this path of `T`, whichever value `T` is and wherever the path leads: what every place it
 * may lead to takes, the root for a path that may be empty. `never` where no value suits them all, and by an index that
 * may lengthen a tuple: one known as `number` only where the tuple has no rest, any where it has elements after its
 * rest. `unknown` for a path `T` does not type.
 * @since 0.3
 * @experimental
 */
export type TakenAt<T, P extends Path> = [Takers<T, P>] extends [never]
  ? never
  : Takers<T, P> extends (value: infer Value) => void
    ? Value
    : never;

/** For each place `P` may lead to, a function of what it takes: inferred together, their parameters intersect. */
type Takers<T, P> = P extends readonly [infer Segment, ...infer Rest]
  ? Rest extends readonly []
    ? unknown extends T
      ? (value: unknown) => void
      : T extends unknown
        ? TakersAt<T, Step<T, Segment>>
        : never
    : TakersBelow<Step<T, Segment>, Rest>
  : P extends readonly []
    ? Taker<T>
    : Taker<unknown>;

type TakersBelow<Entry, Rest> = Entry extends { is: infer Held } ? Takers<Held, Rest> : never;

type TakersAt<T, Entry> = Entry extends { at: infer Segment; is: infer Held }
  ? T extends readonly unknown[]
    ? TakersOfElements<T, Segment, Held>
    : Segment extends keyof T
      ? IsWide<Segment> extends true
        ? TakersOfNames<T, Segment>
        : Taker<Held>
      : Taker<Held>
  : never;

/**
 * A `{ key }` finds any element, and so does an index known as `number` only, which may also be the length: a write
 * there makes a tuple longer, as only one whose rest comes last may be. With elements after its rest, no index says
 * which of them it is.
 */
type TakersOfElements<T extends readonly unknown[], Segment, Held> = Segment extends KeySegment
  ? Taker<Held>
  : number extends Segment | T['length']
    ? number extends T['length']
      ? T extends readonly [...unknown[], unknown]
        ? (value: never) => void
        : Taker<Held>
      : (value: never) => void
    : Taker<Held>;

/** A name known by its type only, in a record that types it by an index signature, may be any field it lists beside. */
type TakersOfNames<T, Name extends keyof T> =
  TakersOfNamed<T> extends Readonly<Record<Name, infer Each>> ? Each : never;

type TakersOfNamed<T> = { [K in keyof T as NameOf<K>]-?: Taker<Own<T, K>> };

/** A place typed `any` takes anything, and leaves what the others take as it is, which `any` would not. */
type Taker<Value> = (value: unknown extends Value ? unknown : Value) => void;

/**
 * Why a path could not be read, written as text, or used for a write. `path` is the path concerned, empty for a text
 * that could not be read; `params` holds the data a message is built from.
 * - `path.syntax`: the text breaks the grammar at code unit `index`, where a bracket or a name that cannot be read
 *   starts, or where a code unit stands that no segment can start with.
 * - `path.too_long`: the text is `length` code units long, over `maximum`.
 * - `path.too_deep`: the text holds more than `maximum` segments.
 * - `path.not_textual`: the segment at `index` has no text form (a symbol, a key segment, a number that is no index).
 * - `path.forbidden_segment`: the segment at `index` is `__proto__`, `constructor` or `prototype`.
 * @since 0.1
 * @experimental
 */
export type PathIssue =
  | { readonly code: 'path.syntax'; readonly path: Path; readonly params: { readonly index: number } }
  | {
      readonly code: 'path.too_long';
      readonly path: Path;
      readonly params: { readonly length: number; readonly maximum: number };
    }
  | { readonly code: 'path.too_deep'; readonly path: Path; readonly params: { readonly maximum: number } }
  | { readonly code: 'path.not_textual'; readonly path: Path; readonly params: { readonly index: number } }
  | {
      readonly code: 'path.forbidden_segment';
      readonly path: Path;
      readonly params: { readonly index: number; readonly segment: string };
    };

/**
 * Limits of `parsePath`. The text is refused before it is read when it is longer than `maxLength`.
 * @since 0.1
 * @experimental
 */
export interface ParsePathOptions {
  /** Most code units of the text; 4,096 by default. */
  readonly maxLength?: number;
  /** Most segments; 64 by default, the depth limit of the schema parsers. */
  readonly maxDepth?: number;
}

const DEFAULT_MAX_LENGTH = 4096;
const DEFAULT_MAX_DEPTH = 64;

const NAME = /[A-Za-z_$][\w$]*/y;
const WHOLE_NAME = /^[A-Za-z_$][\w$]*$/;
// A bracket, from its `[` to its `]`: an index, or a JSON string literal that JSON.parse then decodes.
const BRACKET = /\[(?:(0|[1-9][0-9]*)|("(?:[^"\\\u0000-\u001F]|\\["\\/bfnrt]|\\u[0-9A-Fa-f]{4})*"))\]/y;

function limit(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) {
    return fallback;
  }
  if (!(Number.isInteger(value) && value >= 0) && value !== Number.POSITIVE_INFINITY) {
    throw new RangeError(`${name} must be a non-negative integer or Infinity, not ${String(value)}`);
  }
  return value;
}

function syntax(index: number): Result<never, PathIssue> {
  return err({ code: 'path.syntax', path: [], params: { index } });
}

/**
 * Reads the text form of a path (`items[3].name`, `["a.b"][0]`), by the grammar written in this module. The text is
 * untrusted: its length and its number of segments are bounded, and any departure from the grammar is an issue that
 * names where it is, never a guess.
 * @pure
 * @sharing none
 * @complexity O(n) (n = length of the text)
 * @throws TypeError when `text` is not a string
 * @throws RangeError when `maxLength` or `maxDepth` is neither a non-negative integer nor Infinity
 * @since 0.1
 * @experimental
 * @example parsePath('items[3].name') // { ok: true, value: ['items', 3, 'name'] }
 */
export function parsePath(text: string, options: ParsePathOptions = {}): Result<Path, PathIssue> {
  if (typeof text !== 'string') {
    throw new TypeError(`parsePath reads a string, not ${typeof text}`);
  }
  const maxLength = limit(options.maxLength, DEFAULT_MAX_LENGTH, 'maxLength');
  const maxDepth = limit(options.maxDepth, DEFAULT_MAX_DEPTH, 'maxDepth');
  if (text.length > maxLength) {
    return err({ code: 'path.too_long', path: [], params: { length: text.length, maximum: maxLength } });
  }
  const segments: (string | number)[] = [];
  let index = 0;
  while (index < text.length) {
    if (segments.length === maxDepth) {
      return err({ code: 'path.too_deep', path: [], params: { maximum: maxDepth } });
    }
    const unit = text.charCodeAt(index);
    if (unit === 0x5b) {
      BRACKET.lastIndex = index;
      const bracket = BRACKET.exec(text);
      const segment = bracket === null ? undefined : bracket[1] === undefined ? bracket[2] : Number(bracket[1]);
      if (segment === undefined || (typeof segment === 'number' && !Number.isSafeInteger(segment))) {
        return syntax(index);
      }
      // The literal matched the JSON string grammar: JSON.parse cannot throw on it.
      segments.push(typeof segment === 'number' ? segment : (JSON.parse(segment) as string));
      index = BRACKET.lastIndex;
      continue;
    }
    const start = index === 0 ? 0 : index + 1;
    if (index > 0 && unit !== 0x2e) {
      return syntax(index);
    }
    NAME.lastIndex = start;
    if (!NAME.test(text)) {
      return syntax(start);
    }
    segments.push(text.slice(start, NAME.lastIndex));
    index = NAME.lastIndex;
  }
  return ok(segments);
}

/**
 * Writes the text form of a path, which `parsePath` reads back to the same segments: a string segment as a name where
 * it is an ASCII identifier and as a quoted key elsewhere, an index in brackets. A symbol, a key segment or a number
 * that is no index (negative, fractional, unsafe, NaN) has no text form; `-0` is written as the index 0.
 * @pure
 * @sharing none
 * @complexity O(n) (n = total length of the segments)
 * @throws never
 * @since 0.1
 * @experimental
 * @example formatPath(['items', 3, 'first name']) // { ok: true, value: 'items[3]["first name"]' }
 */
export function formatPath(path: Path): Result<string, PathIssue> {
  let text = '';
  for (let index = 0; index < path.length; index += 1) {
    const segment = path[index];
    if (typeof segment === 'string') {
      if (WHOLE_NAME.test(segment)) {
        text += index === 0 ? segment : `.${segment}`;
      } else {
        text += `[${JSON.stringify(segment)}]`;
      }
    } else if (typeof segment === 'number' && Number.isSafeInteger(segment) && segment >= 0) {
      text += `[${String(segment)}]`;
    } else {
      return err({ code: 'path.not_textual', path, params: { index } });
    }
  }
  return ok(text);
}

/**
 * Checks that a path can be used for a write: none of its string segments is `__proto__`, `constructor` or
 * `prototype`, the keys through which a write reaches a prototype shared by every object. Returns the path itself
 * when it can.
 * @pure
 * @sharing identity-preserving
 * @complexity O(d) (d = number of segments)
 * @throws never
 * @since 0.1
 * @experimental
 * @example checkWritablePath(['user', '__proto__', 'isAdmin']) // an error, code 'path.forbidden_segment', index 1
 */
export function checkWritablePath(path: Path): Result<Path, PathIssue> {
  for (let index = 0; index < path.length; index += 1) {
    const segment = path[index];
    if (segment === '__proto__' || segment === 'constructor' || segment === 'prototype') {
      return err({ code: 'path.forbidden_segment', path, params: { index, segment } });
    }
  }
  return ok(path);
}
