// What a server answers a submission with, put on the nodes of a form (ADR 0050): `placeIssues`, in a module of its own
// so that a form that never calls it ships none of it. Each node an issue lands on reads it through a node of the
// graph that compares what the node submits with what it submitted then, and gives nothing from the first time it
// differs: its issues are rewired to it (`rewire` of the core's graph), and back to their own sources once the issue
// is dropped, by that change (on the next microtask, out of the computation that saw it), a reset at or above it, or
// the next call, so that a node holding no issue any longer computes nothing more for it.
import type { Issue } from '@yaltaan/core/issue';
import { rewire } from '@yaltaan/core/reactive';

import { ABSENT, check, isIssues, isObject, locate, Node, now, sourcesOf, type Shared } from './node.ts';
import type { Form, Spec } from './types.ts';

// Drops the issues `placeIssues` put on `at`: its issues read their own sources again.
function release(shared: Shared, at: Node): void {
  rewire(at.issues, sourcesOf(at));
  shared.posted!.delete(at);
}

// Drops the issues `placeIssues` put at or below `node`, or every one without it.
function drop(shared: Shared, node?: Node): void {
  for (const at of shared.posted!.keys()) {
    let up: Node | undefined = at;
    while (node && up && up !== node) {
      up = up.parent;
    }
    if (up) {
      release(shared, at);
    }
  }
}

/**
 * Puts `issues`, what a server answered a submission of `form` with, on the nodes their paths name from the root, in
 * place of those a previous call put: each on the deepest node its path names among those the form submits now,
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
 *   read in each item, i = issues, those it drops included, d = depth of the form, p = length of a path, copied at each
 *   item it names, r = nodes that what the node of an issue submits depends on, walked to refuse a cycle), plus the
 *   notifications of the graph
 * @throws TypeError when `form` is not the root of a form, or `issues` not a list of issues, each with a code and a
 *   path; nothing put
 * @throws RangeError when `issues` holds more issues than the form's `maxItems`, 10,000 by default; nothing put
 * @throws what a getter of `issues` throws, each issue read once; nothing put
 * @throws what the graph's `batch` throws: the errors of listeners, or a `TypeError` when called by a computation of
 *   the form's graph
 * @since 0.3
 * @experimental
 * @example
 * const form = createForm(group({ email: field('ada@example.org') }));
 * placeIssues(form, [{ code: 'app.email_taken', path: ['email'] }]);
 * form.children.email.issues.get() // [{ code: 'app.email_taken', path: ['email'] }]
 */
export function placeIssues<S extends Spec>(form: Form<S>, issues: readonly Issue[]): void {
  const root = form as unknown as Node;
  check(root instanceof Node && !root.parent, 'form is the root of a form');
  const { shared, graph } = root;
  check(Array.isArray(issues), 'issues are a list of issues: code and path');
  if (issues.length > shared.maxItems) {
    throw new RangeError("an answer holds no more issues than its form's maxItems");
  }
  // Each issue read once, so that what is checked is what is put.
  const given = issues.map((issue: unknown) => (isObject(issue) ? { ...issue } : issue));
  check(isIssues(given), 'issues are a list of issues: code and path');
  const value = now(root);
  const placed = new Map<Node, Issue[]>();
  for (const issue of given) {
    const named = new Map<Node, Issue[]>();
    locate(root, [issue], value, named);
    let [[at, [put]]] = named as unknown as [[Node, [Issue]]];
    // A node left out, which the server did not receive, gives its issues to the nearest node submitted above it.
    while (at.parent && now(at) === ABSENT) {
      at = at.parent;
    }
    const list = placed.get(at);
    if (list) {
      list.push(put);
    } else {
      placed.set(at, [put]);
    }
  }
  const none = new Map<Node, Issue[]>();
  graph.batch(() => {
    if (shared.posted) {
      drop(shared);
    }
    shared.drop = drop;
    // Each node's issues read its own as long as what it submits is the value it submitted now, and never again.
    placed.forEach((list, at) => {
      const heard = now(at);
      const own = new Map([[at, list]]);
      let changed = false;
      rewire(at.issues, [
        ...sourcesOf(at),
        graph.derived([at.judged], (value) => {
          if (!changed && !Object.is(value, heard)) {
            changed = true;
            void Promise.resolve().then(() => shared.posted!.get(at) === list && release(shared, at));
          }
          return changed ? none : own;
        }),
      ]);
    });
    shared.posted = placed;
  });
}
