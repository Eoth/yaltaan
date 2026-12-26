// A patch done on a value. The patch may come from anywhere: each operation is read before it is done, and what it asks
// that the value cannot give is an issue, never an exception, a prototype written or an array of the size it names.
import { err, ok, type Result } from '../result/index.ts';
import { Draft } from './draft.ts';
import { faultOf, type Operation, type Patch, type PatchIssue } from './patch.ts';

/**
 * A copy of `value` changed by the operations of `patch`, in their order; the records on their paths are copied, and
 * everything else is shared, with `value` or with the patch. An operation that the value cannot take makes the whole an
 * issue, which says which one. The patch may come from outside: it is read, not trusted, whatever its type says, and
 * what comes out may have lost the shape of `T`: check it by a schema.
 * @pure
 * @sharing structural
 * @complexity O(s + w) (s = operations and segments of their paths, w = fields of the records on these paths)
 * @throws what a getter or a Proxy trap throws, unchanged
 * @since 0.1
 * @experimental
 * @example apply([{ op: 'replace', path: ['age'], value: 37 }], { age: 36 }) // { ok: true, value: { age: 37 } }
 */
export function apply<T>(patch: Patch, value: T): Result<T, PatchIssue> {
  if (!Array.isArray(patch)) {
    return err({ code: 'diff.malformed', path: [] });
  }
  const draft = new Draft(value);
  for (const [index, operation] of patch.entries() as Iterable<[number, Operation]>) {
    const fault = faultOf(operation);
    if (fault !== undefined) {
      return err({ code: 'diff.malformed', path: [index, ...fault] });
    }
    const issue = draft.run(operation, index);
    if (issue !== undefined) {
      return err(issue);
    }
  }
  return ok(draft.root['value'] as T);
}
