// The functions of the module that give their results one at a time: `chunks`, `windows` and `zip`, under the names and
// the rules of the language, `Iterator.prototype.chunks`, `Iterator.prototype.windows` and `Iterator.zip` (ECMAScript
// proposals at stage 4), whose own tests judge them. Each is a generator: it reads its source when it is iterated, one
// step at a time, and closes it when the iteration stops before the end.
//
// Differences from the language, each with its tests in docs/test262/README.md:
//   - they take an iterable, and open it at the first step, not at the call: what is never read is neither opened nor
//     closed, and an argument refused closes nothing
//   - an iterator without `Symbol.iterator` is refused, a text is a source of `chunks` and `windows`; that method is
//     read once more than by the language, to refuse at the call what is not iterable
//   - `zip` does not read `padding` when it has no source, and takes for no options what is not an object
//
// Differences from es-toolkit 1.53.2 (`chunk`, `windowed`, `zip`), checked on arrays by the judge of the tests:
//   - zip: the rows stop with the shortest source unless `mode` says otherwise; es-toolkit goes on to the end of the
//     longest, `undefined` in the place of what is missing
import { checkObject } from './check.ts';

/** The largest size the language takes, 2 ** 32 - 1: a bundler keeps an operation, whose result it does not know. */
const LARGEST = 4_294_967_295;

function checkSize(value: unknown): void {
  if (!Number.isInteger(value)) {
    throw new TypeError('size: not an integer');
  }
  if ((value as number) < 1 || (value as number) > LARGEST) {
    throw new RangeError(`size: ${String(value)}`);
  }
}

function checkIterable(value: unknown): void {
  if (typeof (value as Iterable<unknown> | null | undefined)?.[Symbol.iterator] !== 'function') {
    throw new TypeError('items: not iterable');
  }
}

function* chunksOf<T>(items: Iterable<T>, size: number): Generator<T[], undefined, undefined> {
  let chunk: T[] = [];
  for (const item of items) {
    chunk.push(item);
    if (chunk.length === size) {
      yield chunk;
      chunk = [];
    }
  }
  if (chunk.length > 0) {
    yield chunk;
  }
}

/**
 * The elements by groups of `size`, in order; the last group holds what is left. Lazy: the elements are read as the
 * groups are asked for, and the source is closed when the iteration stops early.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = elements read)
 * @throws TypeError when `size` is not an integer, or `items` is not iterable
 * @throws RangeError when `size` is not from 1 to 4,294,967,295
 * @throws what the iteration throws, unchanged, at the group that needs the element
 * @since 0.1
 * @experimental
 * @example [...chunks([1, 2, 3, 4, 5], 2)] // [[1, 2], [3, 4], [5]]
 */
export function chunks<T>(items: Iterable<T>, size: number): Generator<T[], undefined, undefined> {
  checkIterable(items);
  checkSize(size);
  return chunksOf(items, size);
}

/**
 * What `windows` gives of a source shorter than a window.
 * @since 0.1
 * @experimental
 */
export interface WindowsOptions {
  /** Nothing (`'only-full'`, the default), or one window of all its elements (`'allow-partial'`). */
  readonly undersized?: 'only-full' | 'allow-partial' | undefined;
}

function* windowsOf<T>(items: Iterable<T>, size: number, partial: boolean): Generator<T[], undefined, undefined> {
  const window: T[] = [];
  for (const item of items) {
    if (window.length === size) {
      window.shift();
    }
    window.push(item);
    if (window.length === size) {
      yield window.slice();
    }
  }
  if (partial && window.length > 0 && window.length < size) {
    yield window;
  }
}

/**
 * Each run of `size` neighbours, in order, the next starting one element further. Lazy, as `chunks` is.
 * @pure
 * @sharing structural
 * @complexity O(n × s) (n = elements read, s = `size`)
 * @throws TypeError when `size` is not an integer, `undersized` is unknown, or `items` is not iterable
 * @throws RangeError when `size` is not from 1 to 4,294,967,295
 * @throws what the iteration throws, unchanged, at the window that needs the element
 * @since 0.1
 * @experimental
 * @example [...windows([1, 2, 3, 4], 2)] // [[1, 2], [2, 3], [3, 4]]
 */
export function windows<T>(
  items: Iterable<T>,
  size: number,
  options: WindowsOptions = {},
): Generator<T[], undefined, undefined> {
  checkIterable(items);
  checkSize(size);
  const { undersized = 'only-full' } = options;
  if (undersized !== 'only-full' && undersized !== 'allow-partial') {
    throw new TypeError('undersized: neither only-full nor allow-partial');
  }
  return windowsOf(items, size, undersized === 'allow-partial');
}

/** What can be read beside others: an iterable object, not a text, as the language refuses it. */
type Source = Iterable<unknown> & object;

/**
 * Where `zip` stops: with the shortest source, the others closed (the default), or where all end at once, any other
 * length a `TypeError`.
 * @since 0.1
 * @experimental
 */
export interface ZipOptions {
  readonly mode?: 'shortest' | 'strict' | undefined;
}

/**
 * `zip` goes on to the end of the longest source, and puts in the place of each that has ended the element of `padding`
 * at its position, or `undefined`.
 * @since 0.1
 * @experimental
 */
export interface ZipLongestOptions<P extends readonly unknown[] = readonly []> {
  readonly mode: 'longest';
  readonly padding?: Readonly<P> | undefined;
}

/** The padding of the options, that of each member of a union: the keys of a union are those its members share. */
type PaddingOf<O> = O extends unknown ? ('padding' extends keyof O ? O['padding'] : undefined) : never;

/** Refuses a text as well, whose characters are seldom meant. */
function checkSource(name: string, value: unknown): void {
  if (Object(value) !== value || typeof (value as Source)[Symbol.iterator] !== 'function') {
    throw new TypeError(`${name}: not an iterable object`);
  }
}

type ElementOf<S> = S extends Iterable<infer E> ? E : never;

/**
 * What takes the place of the element of the source at `K` once it has ended: the element of the padding there. Where
 * the type of either says no position, an array of unknown length, any element of the padding or none; none as well
 * where the options may hold no padding.
 */
type PaddingAt<P, K> = P extends readonly unknown[]
  ? number extends K
    ? P[number] | undefined
    : K extends keyof P
      ? P[K]
      : number extends P['length']
        ? P[number] | undefined
        : undefined
  : undefined;

/** An iterator that is read, its `next` read once, as the language does. */
interface Reading {
  readonly iterator: Iterator<unknown>;
  readonly next: () => unknown;
}

/** Closes sources from the last to the first; the first error is thrown, unless `failure` came before. */
function closeAll(sources: readonly (Reading | undefined)[], failure: { error: unknown } | undefined): void {
  let first = failure;
  for (const source of sources.toReversed()) {
    try {
      const close = source?.iterator.return ?? undefined;
      if (close !== undefined) {
        checkObject('iterables', close.call(source!.iterator));
      }
    } catch (error) {
      first ??= { error };
    }
  }
  if (first !== undefined) {
    throw first.error;
  }
}

function* rowsOf(
  iterables: readonly Source[],
  mode: 'shortest' | 'strict' | 'longest',
  padding: readonly unknown[],
): Generator<unknown[], undefined, undefined> {
  // A source that ended or threw leaves its place: it is not to be closed.
  const sources: (Reading | undefined)[] = [];
  let open = iterables.length;
  let failure: { error: unknown } | undefined;
  /** Whether the source at `index` gives an element more, put at the end of `row` when there is one. */
  const reads = (index: number, row?: unknown[]): boolean => {
    const source = sources[index];
    sources[index] = undefined;
    if (source === undefined) {
      return false;
    }
    const result = source.next.call(source.iterator);
    checkObject('iterables', result);
    if ((result as IteratorResult<unknown>).done) {
      open -= 1;
      return false;
    }
    row?.push((result as IteratorResult<unknown>).value);
    sources[index] = source;
    return true;
  };
  try {
    for (const iterable of iterables) {
      const iterator = iterable[Symbol.iterator]();
      checkObject('iterables', iterator);
      sources.push({ iterator, next: iterator.next });
    }
    while (open > 0) {
      const row: unknown[] = [];
      for (let index = 0; index < sources.length; index++) {
        if (!reads(index, row)) {
          if (mode === 'strict' && (index > 0 || sources.some((_, other) => reads(other)))) {
            throw new TypeError('iterables: not all of one length');
          }
          if (mode !== 'longest' || open === 0) {
            return;
          }
          row.push(padding[index]);
        }
      }
      yield row;
    }
  } catch (error) {
    failure = { error };
  } finally {
    closeAll(sources, failure);
  }
}

/**
 * The first elements of each source together, then the second ones, and so on: an array for each position, in the order
 * of the sources. Lazy: the sources are read side by side, and those left open are closed when one ends or the
 * iteration stops.
 * @pure
 * @sharing structural
 * @complexity O(n × k) (n = arrays given, k = sources)
 * @throws TypeError when `iterables` or one of its elements is not an iterable object, or `mode` is unknown
 * @throws TypeError in strict mode, when a source ends before another
 * @throws what an iteration throws, unchanged, the other sources closed
 * @since 0.1
 * @experimental
 * @example [...zip([['a', 'b'], [1, 2]])] // [['a', 1], ['b', 2]]
 */
export function zip<S extends readonly Source[] | readonly []>(
  iterables: S,
  options?: ZipOptions,
): Generator<{ -readonly [K in keyof S]: ElementOf<S[K]> }, undefined, undefined>;
export function zip<
  S extends readonly Source[] | readonly [],
  O extends ZipLongestOptions<readonly unknown[] | readonly []>,
>(
  iterables: S,
  options: O,
): Generator<{ -readonly [K in keyof S]: ElementOf<S[K]> | PaddingAt<PaddingOf<O>, K> }, undefined, undefined>;
export function zip(
  iterables: readonly Source[],
  options: ZipOptions | ZipLongestOptions<readonly unknown[]> = {},
): Generator<unknown[], undefined, undefined> {
  checkSource('iterables', iterables);
  const { mode = 'shortest' } = options;
  if (mode !== 'shortest' && mode !== 'strict' && mode !== 'longest') {
    throw new TypeError('mode: not shortest, strict nor longest');
  }
  const given = mode === 'longest' ? (options as ZipLongestOptions<readonly unknown[]>).padding : undefined;
  if (given !== undefined) {
    checkSource('padding', given);
  }
  const sources: Source[] = [];
  for (const source of iterables) {
    checkSource('iterables', source);
    sources.push(source);
  }
  let padding: unknown[] = [];
  if (given !== undefined && sources.length > 0) {
    // One element for each source, and no more is read.
    for (padding of chunksOf(given, sources.length)) {
      break;
    }
  }
  return rowsOf(sources, mode, padding);
}
