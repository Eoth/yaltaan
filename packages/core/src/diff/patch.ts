// The format of a patch, ARCHITECTURE.md §7.5 and ADR 0074: a list of operations, each on the place that a `Path`
// designates, read one after the other. It is plain data, JSON where its values are: it is stored, sent and read back,
// so that what reads one never takes it at its word.
import type { Path } from '../path/index.ts';

/**
 * One change of a patch, at the place `path` designates once the operations before it are done.
 * - `add`: `value` takes a place that nothing holds, a field.
 * - `remove`: the place no longer is.
 * - `replace`: `value` takes the place of what is there; an empty path is the whole value.
 * @since 0.1
 * @experimental
 */
export type Operation =
  | { readonly op: 'add'; readonly path: Path; readonly value: unknown }
  | { readonly op: 'remove'; readonly path: Path }
  | { readonly op: 'replace'; readonly path: Path; readonly value: unknown };

/**
 * What changes a value into another: operations done in their order.
 * @since 0.1
 * @experimental
 */
export type Patch = readonly Operation[];

/**
 * Why a patch cannot be applied to a value. `operation` is the position of the operation that fails, `path` its path,
 * and `index` the segment where it stopped.
 * - `path.missing`: the value holds nothing there to enter, remove or replace; the whole value cannot be removed.
 * - `path.not_traversable`: what is there cannot be entered by that segment.
 * - `path.forbidden_segment`: the segment is `__proto__`, `constructor` or `prototype`.
 * - `diff.conflict`: the place an `add` takes is held already.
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

/** Where an operation read from outside is no operation: the field at fault, nothing named for the whole of it. */
export function faultOf(operation: unknown): readonly string[] | undefined {
  if (typeof operation !== 'object' || operation === null) {
    return [];
  }
  const { op, path } = operation as Readonly<Record<string, unknown>>;
  if (op !== 'add' && op !== 'remove' && op !== 'replace') {
    return ['op'];
  }
  if (!Array.isArray(path)) {
    return ['path'];
  }
  return op !== 'remove' && !('value' in operation) ? ['value'] : undefined;
}
