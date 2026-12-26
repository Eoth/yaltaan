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
import type { Beyond, Fit, IsWide, NameOf, PathLeaf, Step, Taker, Vague } from './step.ts';

/**
 * A segment that designates an array element by a stable identity (an id) rather than by its index, so that what is
 * attached to it follows the element when it moves.
 * @since 0.1
 * @stable
 */
export interface KeySegment {
  readonly key: unknown;
}

/**
 * One step of a `Path`: a property name, an array index, a symbol, or a key segment.
 * @since 0.1
 * @stable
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
 * @stable
 */
export type Path<T = unknown, Depth extends 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 = 6> = unknown extends T
  ? readonly PathSegment[]
  : readonly [] | PathsOf<T, Fewer[Depth]>;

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

/** The index that a key of a tuple names, `1` for `'1'`. */
type IndexOf<Key> = Key extends `${infer Index extends number}` ? Index : never;

/**
 * The value at this path of `T`: `undefined` is added where a step may hold nothing (an optional or nullable field, a
 * key of an index signature, an array element, a field only some members of a union have), and is all there is for a
 * field that `T` does not have; `unknown` under `unknown` or `any`, and for a path whose length its type does not say.
 * @since 0.3
 * @stable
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
 * @stable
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

/**
 * What `get` finds at this path of `T`, a step that holds nothing being its error and not a value: `never` for a field
 * that `T` does not have; `unknown` under `unknown` or `any`, and for a path whose length its type does not say. Of a
 * path that may lead to several places, a union of paths or of segments, what each holds.
 * @since 0.3
 * @stable
 */
export type FoundAt<T, P extends Path> = Walk<T, P>[0];

/**
 * What a write may leave at this path of `T`, whichever value `T` is and wherever the path leads: what every place it
 * may lead to takes, the root for a path that may be empty. `never` where no value suits them all, and by an index that
 * may lengthen a tuple: one known as `number` only, or the length of the tuple where another member of a union has an
 * element there, if the tuple has no rest; any if it has elements after its rest. `never` as well for a field that
 * `T` does not have; `unknown` under `unknown` or `any`, and for a path whose length its type does not say.
 * @since 0.3
 * @stable
 */
export type TakenAt<T, P extends Path> =
  Takers<T, P> extends never ? never : Takers<T, P> extends (value: infer Value) => void ? Value : never;

/** For each place `P` may lead to, a function of what it takes: inferred together, their parameters intersect. */
type Takers<T, P> = P extends readonly [infer Segment, ...infer Rest]
  ? Vague<Segment> extends never
    ? TakersBelow<Step<T, Segment>, Rest>
    : TakersBelow<Step<T, Segment>, Rest> | TakersBeyond<Beyond<T, Vague<Segment>>, Rest>
  : P extends readonly []
    ? Taker<T>
    : Taker<unknown>;

type TakersBelow<Entry, Rest> = Entry extends { is: infer Held } ? Takers<Held, Rest> : never;
type TakersBeyond<Entry, Rest> = Entry extends { or: (value: infer Held) => void } ? Takers<Held, Rest> : never;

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
 * @stable
 */
export type PathIssue =
  | { readonly code: 'path.syntax'; readonly path: readonly []; readonly params: { readonly index: number } }
  | {
      readonly code: 'path.too_long';
      readonly path: readonly [];
      readonly params: { readonly length: number; readonly maximum: number };
    }
  | { readonly code: 'path.too_deep'; readonly path: readonly []; readonly params: { readonly maximum: number } }
  | { readonly code: 'path.not_textual'; readonly path: Path; readonly params: { readonly index: number } }
  | {
      readonly code: 'path.forbidden_segment';
      readonly path: Path;
      readonly params: { readonly index: number; readonly segment: string };
    };

/**
 * Limits of `parsePath`. The text is refused before it is read when it is longer than `maxLength`.
 * @since 0.1
 * @stable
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
 * @stable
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
 * @stable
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
 * @stable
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
