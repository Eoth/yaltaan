// Server issues (ADR 0050 and 0111). The form keeps `placeIssues` in a separate module
// so that a form that never calls it ships none of it. Each node an issue lands on reads it through a node of the
// graph that compares what the node submits with what it submitted then, and gives nothing from the first time it
// differs: its issues are rewired to it (`rewire` of the core's graph), and back to their own sources once the issue
// is dropped, by that change (on the next microtask, out of the computation that saw it), a reset at or above it, or
// the next call, so that a node holding no issue any longer computes nothing more for it.
import type { Issue } from '@yaltaan/core/issue';
import type { Result } from '@yaltaan/core/result';
import { rewire } from '@yaltaan/core/reactive';

import { ABSENT, check, locate, Node, now, readIssues, sourcesOf, under } from './node.ts';
import type { Form, Spec } from './types.ts';

type Root<Output> = Pick<Form<Spec>, 'graph' | 'path'> & {
  readonly submit: () => Result<Output, readonly Issue[]>;
};

function save(node: Node, inputs = new Map<Node, unknown>()): Map<Node, unknown> {
  inputs.set(node, now(node));
  for (const child of under(node)) save(child, inputs);
  return inputs;
}

/**
 * Calls `form.submit()` and, on success, remembers the inputs and row order before schema transformations for
 * `placeIssues`. After a pending check, call again and send only a successful result. A failure keeps the last
 * snapshot. A successful ordinary submission or a root reset clears it. Keep field values immutable and ignore
 * replies to older requests.
 * @mutates form
 * @sharing structural
 * @complexity O(n) (n = nodes), plus the computations and notifications of submission
 * @throws TypeError unless `form` is the root of a form
 * @throws what submitting or reading the inputs throws
 * @since 0.3
 * @stable
 * @example
 * const form = createForm(field('Ada'));
 * submitWithSnapshot(form) // { ok: true, value: 'Ada' }
 */
export function submitWithSnapshot<Output>(form: Root<Output>): Result<Output, readonly Issue[]> {
  const root = form as unknown as Node;
  check(root instanceof Node && !root.parent, 'form is the root of a form');
  const result = form.submit();
  if (result.ok) root.shared.snapshot = save(root);
  return result;
}

// Keep the snapshot out of the callbacks, since a warning can outlive the submission.
// An old cleanup may run after a new answer has replaced this one.
function follow(placed: Map<Node, Issue[]>, inputs: Map<Node, unknown>): (node?: Node) => void {
  const none = new Map<Node, Issue[]>();
  function release(at: Node): void {
    if (placed.delete(at)) rewire(at.issues, sourcesOf(at));
  }
  for (const at of placed.keys()) {
    let up: Node | undefined = at;
    while (up && !up.late.out) up = up.parent;
    const heard = inputs.get(at);
    if (up || !Object.is(heard, now(at))) {
      placed.delete(at);
      continue;
    }
    let changed = false;
    rewire(at.issues, [
      ...sourcesOf(at),
      at.graph.derived([at.judged], (value) => {
        if (!changed && !Object.is(value, heard)) {
          changed = true;
          void Promise.resolve().then(() => release(at));
        }
        return changed ? none : placed;
      }),
    ]);
  }
  return (node) => {
    for (const at of placed.keys()) {
      let up: Node | undefined = at;
      while (node && up && up !== node) up = up.parent;
      if (up) release(at);
    }
  };
}

/**
 * Puts `issues`, what a server answered a submission of `form` with, on the nodes their paths name from the root, in
 * place of those a previous call put. With a snapshot from `submitWithSnapshot(form)`, read paths in the saved
 * submission and skip issues whose node has left the form or submits a different value (`Object.is`). Without one,
 * capture the current tree before reading the reply. Each issue goes on the deepest included node its path names,
 * through a child's own key, and an item's index among the items its array submits or its `{ key }`, the key its value
 * holds at `identity` (the form's key without `identity`), replaced by the item's own `{ key }`; of a `{ key, index }`,
 * the index names the item when its value holds the key, or without `identity`; the rest of the path
 * is kept, so that what names a node left out lands on the nearest node submitted above it. An issue then follows its
 * node, an item moved taking it along; it is shown after the other issues of its node, holds `parsed` of its node and
 * of every ancestor in error unless it is a warning, and starts, holds back or aborts no validator. It is dropped for
 * good the first time the issues of its node are computed, read or watched, while the node submits another value than
 * when the issue was put there (`Object.is`, a node left out included): a write set back within one batch, or before
 * anything read them, drops nothing, as a view never sees it. A `reset` of its node or of an ancestor drops it too, and
 * so does the next call: `placeIssues(form, [])` drops them all.
 * @mutates form
 * @sharing structural
 * @complexity O(n + i × d × p + i × r) (n = nodes, whose submitted value it reads, and the segments of `identity`
 *   read in each item, i = issues, those it drops included, d = depth of the form, p = length of a path,
 *   r = nodes that what the node of an issue submits depends on, walked to refuse a cycle), plus the notifications
 *   of the graph
 * @throws TypeError when `form` is not the root of a form, or `issues` not a list of issues, each with a code and a
 *   path; nothing put
 * @throws RangeError above the form's `maxItems` issues (10,000 by default) or 1,000,000 path segments in total.
 *   Neither case changes the issues already placed.
 * @throws what a getter of `issues` throws, each issue read once; nothing put
 * @throws TypeError when called by a computation of the form's graph; nothing put
 * @throws what the graph's `batch` throws: the errors of listeners
 * @since 0.3
 * @stable
 * @example
 * const form = createForm(group({ email: field('ada@example.org') }));
 * submitWithSnapshot(form);
 * placeIssues(form, [{ code: 'app.email_taken', path: ['email'] }]);
 * form.children.email.issues.get() // [{ code: 'app.email_taken', path: ['email'] }]
 */
export function placeIssues(form: Root<unknown>, issues: readonly Issue[]): void {
  const root = form as unknown as Node;
  check(root instanceof Node && !root.parent, 'form is the root of a form');
  const { shared, graph } = root;
  // Refuses a call by a computation, which `now` would take for the error of a condition.
  shared.no.get();
  const inputs = shared.snapshot ?? save(root);
  const given = readIssues(issues, shared.maxItems);
  if (given instanceof RangeError) throw given;
  check(given, 'expected issues with code and path');
  const placed = new Map<Node, Issue[]>();
  locate(root, given, inputs.get(root), placed, undefined, (at) => {
    while (at.parent && inputs.get(at) === ABSENT) {
      at = at.parent;
    }
    return at;
  });
  graph.batch(() => {
    shared.drop?.();
    shared.drop = follow(placed, inputs);
  });
}
