import type { Issue } from '@yaltaan/core/issue';
import type { Path, PathSegment } from '@yaltaan/core/path';
import type { Graph } from '@yaltaan/core/reactive';
import type { Result } from '@yaltaan/core/result';
import { nullable, parse, type Schema } from '@yaltaan/schema';

import { bounded, keyAt, MAX_LENGTH } from './array.ts';
import { check, isBlank, isObject, MAX_ITEMS, Node, own } from './node.ts';
import type { FormNode, Spec } from './types.ts';

// What the exports give of other packages, named for applications that cannot reach these (ADR 0135).
export type { Issue, IssueSeverity } from '@yaltaan/core/issue';
export type { KeySegment, PathSegment } from '@yaltaan/core/path';
export type { Err, Ok, Result } from '@yaltaan/core/result';

const MAX_ISSUES = 1000;
const MAX_DEPTH = 64;

/**
 * Reads a stored draft without writing to the form. Use a versioned schema whose latest output holds the complete
 * raw value, including omitted fields. Pass a success to `form.reset` unchanged. Use stable data and pure callbacks.
 * After parsing, check the form's array limits and identities, up to 10,000 items in total. Every repeated key gets
 * rules.unique at its numeric position and identity path under raw. A blank key or undefined root gets
 * schema.refinement. Stop after 1,000 issues and an overflow notice. A throwing callback gives schema.unreadable.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = slots and identity segments visited), plus schema costs and copying issue paths.
 *   With `identity`, numeric keys chosen to collide in a `Map` can make key checks quadratic.
 * @throws TypeError unless `form` is a form root and `schema` is a synchronous schema from `@yaltaan/schema`
 * @since 0.3
 * @stable
 */
export function parseDraft<Raw>(
  form: FormNode<Raw, unknown> & { readonly graph: Graph },
  schema: Schema<unknown, { readonly version: number; readonly raw: NoInfer<Raw> }>,
  input: unknown,
): Result<Raw, readonly Issue[]> {
  const root = form as unknown as Node;
  check(root instanceof Node && !root.parent, 'form');
  let left = Math.min(MAX_ITEMS, root.shared.maxItems);
  let work = 1_000_000;
  const path: PathSegment[] = [];
  const issues: Issue[] = [];

  function report(issue: Issue): void {
    if (issues.length === MAX_ISSUES) {
      issues.push({ code: 'schema.too_many_issues', path: [], params: { maximum: MAX_ISSUES } });
    } else if (issues.length < MAX_ISSUES) issues.push(issue);
  }

  function checkKey(first: Map<unknown, number>, identity: Path, row: unknown, index: number): void {
    const key = bounded(keyAt(row, identity));
    if (isBlank(key)) return report({ code: 'schema.refinement', path: path.concat(identity) });
    const seen = first.get(key);
    if (seen === undefined) {
      first.set(key, index);
      return;
    }
    // A negative index means the first row has already received its issue.
    if (seen >= 0) {
      const earlier = path.concat(identity);
      earlier[path.length - 1] = seen;
      report({ code: 'rules.unique', path: earlier });
      first.set(key, -1);
    }
    report({ code: 'rules.unique', path: path.concat(identity) });
  }

  function visit(spec: Spec, value: unknown): void {
    if (spec.kind === 'field') return;
    if (path.length >= MAX_DEPTH) {
      return report({ code: 'schema.too_deep', path: path.slice(), params: { maximum: MAX_DEPTH } });
    }
    if (spec.kind === 'group') {
      if (!isObject(value)) {
        return report({ code: 'schema.invalid_type', path: path.slice(), params: { expected: 'object' } });
      }
      const keys = Object.keys(spec.children);
      if ((work -= keys.length) < 0) return report({ code: 'schema.too_complex', path: path.slice() });
      for (const key of keys) {
        path.push(key);
        visit(spec.children[key]!, own(value, key));
        path.pop();
        if (work < 0 || issues.length > MAX_ISSUES) return;
      }
      return;
    }
    if (!Array.isArray(value)) {
      return report({ code: 'schema.invalid_type', path: path.slice(), params: { expected: 'array' } });
    }
    const { identity, maxLength = MAX_LENGTH } = spec.options;
    const maximum = Math.min(left, maxLength);
    const { length } = value;
    if (!Number.isInteger(length) || length < 0) return report({ code: 'schema.unreadable', path: path.slice() });
    if (length > maximum) return report({ code: 'schema.too_large', path: path.slice(), params: { maximum } });
    left -= length;
    if ((work -= length * (1 + (identity?.length ?? 0))) < 0) {
      return report({ code: 'schema.too_complex', path: path.slice() });
    }
    const first = identity && new Map<unknown, number>();
    for (let i = 0; i < length; i++) {
      path.push(i);
      const row = own(value, i);
      if (first) checkKey(first, identity!, row, i);
      if (issues.length > MAX_ISSUES) return;
      visit(spec.element, row);
      path.pop();
      if (work < 0 || issues.length > MAX_ISSUES) return;
    }
  }

  try {
    const read = parse(schema, input);
    if (!read.ok) return read;
    path.push('raw');
    const { raw } = read.value;
    if (raw === undefined) report({ code: 'schema.refinement', path });
    else visit(root.spec, raw);
    if (!issues.length) return { ok: true, value: raw };
  } catch {
    // Reuse parse's schema check without running the input or a throwing callback a second time.
    nullable(schema);
    report({ code: 'schema.unreadable', path });
  }
  return { ok: false, error: issues };
}
