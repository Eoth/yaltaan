// A patch turned round: its operations from the last to the first, each made into the one that undoes it.
import type { PathSegment } from '../path/index.ts';
import { err, ok, type Result } from '../result/index.ts';
import { copyOf } from './list.ts';
import { faultOf, isIndex, isKeySegment, type Operation, type Patch } from './patch.ts';

/**
 * Why a patch cannot be turned round; `path` is the place, in the patch, of what is wrong.
 * - `diff.not_invertible`: the operation does not say what it takes out or from where, in `old`, `at` or `from`.
 * - `diff.malformed`: the patch is no patch.
 * @since 0.1
 * @experimental
 */
export interface InvertIssue {
  readonly code: 'diff.not_invertible' | 'diff.malformed';
  readonly path: readonly (string | number)[];
}

/**
 * The patch that undoes `patch`: once `patch` has made `b` of `a`, it makes of `b` a value `equal` to `a`. The patch
 * is one that `diff` gives if `reversible`, or whose operations hold as much; it may come from outside, and one that
 * does not say what it takes out is an issue. Turned round twice, it is itself.
 *
 * It does not see what a key is made of. A patch that names an element by its key may not be undone if it changes this
 * key, or puts in, by an index, another element that has it: the inverse is then refused, or changes another element
 * without an issue. `diff` writes none.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = operations and segments of their paths)
 * @throws what a getter or a Proxy trap throws, unchanged
 * @since 0.1
 * @experimental
 * @example invert([{ op: 'add', path: ['a'], value: 1 }]) // an ok, [{ op: 'remove', path: ['a'], old: 1 }]
 */
export function invert<T>(patch: Patch<T>): Result<Patch<T>, InvertIssue>;
export function invert(patch: readonly Operation[]): Result<Patch, InvertIssue>;
export function invert(patch: readonly Operation[]): Result<Patch, InvertIssue> {
  if (!Array.isArray(patch)) {
    return err({ code: 'diff.malformed', path: [] });
  }
  const inverse: Operation[] = [];
  for (let index = 0; index < patch.length; index += 1) {
    const operation = patch[index] as Operation;
    const fault = faultOf(operation);
    if (fault !== undefined) {
      return err({ code: 'diff.malformed', path: [index, ...fault] });
    }
    const undone = undo(operation);
    if (typeof undone === 'string') {
      return err({ code: undone === 'path' ? 'diff.malformed' : 'diff.not_invertible', path: [index, undone] });
    }
    inverse.push(undone);
  }
  return ok(inverse.reverse() as readonly Operation[] as Patch);
}

/** What undoes an operation, or the field that it lacks. */
function undo(operation: Operation): Operation | 'old' | 'at' | 'from' | 'path' {
  const { op, path } = operation;
  const last = path[path.length - 1];
  const named = isKeySegment(last);
  if (op === 'add') {
    return { op: 'remove', path, old: operation.value, ...(named && { at: operation.at! }) };
  }
  if (op === 'move') {
    const { from, to } = operation;
    if (named) {
      return isIndex(from) ? { op, path, to: from, from: to } : 'from';
    }
    if (!isIndex(last)) {
      return 'path';
    }
    const there = copyOf(path) as PathSegment[];
    there[there.length - 1] = to;
    return { op, path: there, to: last };
  }
  if (!('old' in operation)) {
    return 'old';
  }
  const { old } = operation;
  if (op === 'replace') {
    return { op, path, value: old, old: operation.value };
  }
  if (!named) {
    return { op: 'add', path, value: old };
  }
  return isIndex(operation.at) ? { op: 'add', path, value: old, at: operation.at } : 'at';
}
