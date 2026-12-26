// The format of a patch, ARCHITECTURE.md §7.5 and ADR 0074: a list of operations, each on the place that a `Path`
// designates, read one after the other. It is plain data, JSON where its values are: it is stored, sent and read back,
// so that what reads one never takes it at its word.
import type { KeySegment, Path } from '../path/index.ts';

/**
 * One change of a patch, at the place `path` designates once the operations before it are done.
 * - `add`: `value` takes a place that nothing holds: a new field, or an index of an array, the elements from there on
 *   moving up by one. An element named by its key goes to the index `at`.
 * - `remove`: the place no longer is; the elements after it move down by one.
 * - `replace`: `value` takes the place of what is there; an empty path is the whole value.
 * - `move`: the element of an array goes to the index `to` of the same array, counted once it has left its own.
 *
 * `old`, the value that was there, and for an element named by its key the index it had, `at` where it is removed and
 * `from` where it moves, are what `invert` needs: `diff` gives them if `reversible`, and `apply` does not read them.
 * @since 0.1
 * @experimental
 */
export type Operation =
  | { readonly op: 'add'; readonly path: Path; readonly value: unknown; readonly at?: number }
  | { readonly op: 'remove'; readonly path: Path; readonly old?: unknown; readonly at?: number }
  | { readonly op: 'replace'; readonly path: Path; readonly value: unknown; readonly old?: unknown }
  | { readonly op: 'move'; readonly path: Path; readonly to: number; readonly from?: number };

/** The most segments of a path of a patch: as many as `parsePath` reads. */
export const MOST_SEGMENTS = 64;

/** A field of the type only, which no patch has when the code runs. */
declare const between: unique symbol;

/**
 * What changes a `T` into another: operations done in their order, that `diff` found between two values of this type,
 * hence of any wider one. What is written by hand or read from outside says no type: it is a `readonly Operation[]`.
 * @since 0.1
 * @experimental
 */
export interface Patch<T = unknown> extends ReadonlyArray<Operation> {
  readonly [between]: T;
}

/**
 * Why a patch cannot be applied to a value. `operation` is the position of the operation that fails, `path` its path,
 * and `index` the segment where it stopped.
 * - `path.missing`: the value holds nothing there to enter, remove, replace or move, or the index to add at is past
 *   the end; the whole value cannot be removed.
 * - `path.not_traversable`: what is there cannot be entered by that segment, or has no order to move something in.
 * - `path.forbidden_segment`: the segment is `__proto__`, `constructor` or `prototype`.
 * - `diff.conflict`: the value is not the one the operation expects: the place an `add` takes is held already, several
 *   elements have the key, or the array is too short for the index asked.
 * - `diff.malformed`: the patch is no patch; `path` is then the place, in the patch, of what is wrong.
 * @since 0.1
 * @experimental
 */
export type PatchIssue =
  | {
      readonly code: 'path.missing' | 'path.not_traversable' | 'diff.conflict';
      readonly path: Path;
      readonly params: { readonly index: number; readonly operation: number };
    }
  | {
      readonly code: 'path.forbidden_segment';
      readonly path: Path;
      readonly params: { readonly index: number; readonly segment: string; readonly operation: number };
    }
  | { readonly code: 'diff.malformed'; readonly path: Path };

export const isKeySegment = (segment: unknown): segment is KeySegment =>
  typeof segment === 'object' && segment !== null;

export const isIndex = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** Where an operation read from outside is no operation: the field at fault, nothing named for the whole of it. */
export function faultOf(operation: unknown): readonly string[] | undefined {
  if (typeof operation !== 'object' || operation === null) {
    return [];
  }
  const { op, path, at, to } = operation as Readonly<Record<string, unknown>>;
  if (op !== 'add' && op !== 'remove' && op !== 'replace' && op !== 'move') {
    return ['op'];
  }
  if (!Array.isArray(path) || path.length > MOST_SEGMENTS) {
    return ['path'];
  }
  if ((op === 'add' || op === 'replace') && !('value' in operation)) {
    return ['value'];
  }
  if (op === 'add' && isKeySegment(path[path.length - 1]) && !isIndex(at)) {
    return ['at'];
  }
  return op === 'move' && !isIndex(to) ? ['to'] : undefined;
}
