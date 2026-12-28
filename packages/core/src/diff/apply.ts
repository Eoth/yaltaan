// A patch done on a value. The patch may come from anywhere: each operation is read before it is done, and what it asks
// that the value cannot give is an issue, never an exception, a prototype written or an array of the size it names.
//
// Support table:
//   records (prototype Object.prototype or null)  walked by string and symbol segments, as `get` and `set` do
//   arrays (prototype Array.prototype)             by number segments, and by `{ key }` ones where `keyOf` is given;
//                                                  the holes of a copy stay holes
//   anything else                                  not walked; replaced whole
import type { AccessOptions } from '../object/index.ts';
import { err, ok, type Result } from '../result/index.ts';
import { Draft, elementBy } from './draft.ts';
import { checkKeyOf } from './list.ts';
import { faultOf, type Operation, type Patch, type PatchIssue } from './patch.ts';

/**
 * A copy of `value` changed by the operations of `patch`, in their order; the records and the arrays on their paths are
 * copied, and everything else is shared, with `value` or with the patch. An operation that the value cannot take makes
 * the whole an issue, which says which one. The patch may come from outside: it is read, not trusted, and what comes
 * out is then `unknown`, for a schema to check. A patch that `diff` found between two `T` makes a `T` of the first one;
 * of another `T`, it may mix two cases of a union, or two lengths of a tuple. This is so of what `diff` sees: a copied
 * array has its elements and no other field, such as the `index` of a match of `exec`, and a symbol that was not
 * compared stays as it was.
 * @pure
 * @sharing structural
 * @complexity O(s + w) (s = operations and segments of their paths, w = fields and elements of the records and the
 *   arrays on these paths), O(s × w) where the operations put in, take out or move elements of an array
 * @throws TypeError when `keyOf` is not a function
 * @throws what a getter, a Proxy trap or `keyOf` throws, unchanged; `keyOf` never gets `null` nor `undefined`
 * @since 0.1
 * @stable
 * @example apply({ age: 36 }, [{ op: 'replace', path: ['age'], value: 37 }]) // { ok: true, value: { age: 37 } }
 */
export function apply<T, V extends T = T>(value: V, patch: Patch<T>, options?: AccessOptions): Result<T, PatchIssue>;
export function apply(
  value: unknown,
  patch: readonly Operation[],
  options?: AccessOptions,
): Result<unknown, PatchIssue>;
export function apply(
  value: unknown,
  patch: readonly Operation[],
  options: AccessOptions = {},
): Result<unknown, PatchIssue> {
  const { keyOf } = options;
  checkKeyOf(keyOf);
  if (!Array.isArray(patch)) {
    return err({ code: 'diff.malformed', path: [] });
  }
  const draft = new Draft(value, elementBy(keyOf), keyOf);
  for (let index = 0; index < patch.length; index += 1) {
    const operation = (Object.hasOwn(patch, index) ? patch[index] : undefined) as Operation;
    const fault = faultOf(operation);
    if (fault !== undefined) {
      return err({ code: 'diff.malformed', path: [index, ...fault] });
    }
    const issue = draft.run(operation, index);
    if (issue !== undefined) {
      return err(issue);
    }
  }
  return ok(draft.whole());
}
