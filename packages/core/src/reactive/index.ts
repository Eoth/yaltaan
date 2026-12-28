// The reactive node of ARCHITECTURE.md §5.5 and ADR 0041: sources, and derived nodes whose dependencies are given when
// they are built, in a lazy push-pull graph that a `createGraph` instance holds. No state lives in the module: the
// batch, the queue of notifications and the counter of writes belong to a graph, so two graphs never wait for each
// other, and nothing runs but a call of the caller (no timer, no microtask, no global scheduler).
//
// Invariants, which the laws of the tests check against a naive evaluation of the whole graph:
//   - A graph counts the writes that changed a value (its epoch). A derived node validated in the current epoch is
//     current, so that reading it again, or reaching it twice through a diamond, costs O(1).
//   - A node is watched when it has listeners or a watched dependent. Its dependencies then hold it among their
//     observers, and a write marks it stale (epoch STALE): a watched node not marked is current, whatever the epoch.
//     An unwatched node is held by no dependency, so a write costs it nothing and the garbage collector reclaims it
//     with its last reference.
//   - A stale node's watched dependents are all stale, so marking stops at a node already marked.
//   - Validating a node refreshes its dependencies first (a topological order, depth first), then compares their
//     values with the arguments of its last computation by `Object.is`: compute runs only when an argument changed,
//     and always on values of the same state of the sources, which is what keeps it free of glitches.
//   - An error thrown by compute is held as the node's value, rethrown by `get`, and passed on to its dependents
//     without calling their compute.
//   - After the writes (the write itself, or the end of the outermost batch), the watched nodes with listeners that a
//     write reached are refreshed in the order of their ids, given at construction, which is a topological order since
//     a node's dependencies exist before it, unless `rewire` gave it some created after: each node refreshes its
//     dependencies first, so the values are the same, only the order of listeners is no longer topological; each
//     listener whose last seen value differs is called, once, in the order of subscription, unless it is unsubscribed
//     by then, a computation of its node included. What a listener writes is notified in a next pass of the same loop,
//     up to 100 passes.
//   - A stale node with listeners is in the queue or in `left`, the nodes of a pass until it ends: a stale node is
//     never marked again, so out of both its listeners would never be told.
//   - The stack may run out at any call, one of a method of `Set` or `Array` included, as an array grows, or where a
//     loop starts again, never at an assignment to a variable or a field: what walks the graph (marking, refreshing)
//     throws before the value, the arguments or the epoch it is about to change, and these change together; a pass that
//     stops only assigns. Where a loop starts again, V8 may go on in compiled code that needs more room, and what it
//     throws then skips the `catch` of the function that holds the loop: only a caller can catch it.
//   - `rewire` replaces the dependencies of a derived node as a write: the node stale and computed again, whatever its
//     arguments; its watched dependents marked; the nodes a watched node starts to hold marked too, computing nothing,
//     since a batch may still be writing; refused when a new dependency reaches the node, so the graph stays acyclic,
//     and the walk that checks it stops at the old dependencies, which cannot reach it.
//   - A computation receives the values of its dependencies as arguments: while a compute, or the `equals` of a derived
//     node, runs, a read, a subscription or a write of a node of the same graph throws, and the node computing holds
//     that error unless its compute catches it. A read there would go unfollowed, of the node itself would see a value
//     it is replacing, and a write would change the sources under the computation. A batch opened there notifies
//     nothing; creating nodes and unsubscribing are not refused.
//
// Differences from @preact/signals-core 1.15.0, each found on its inputs by the judge, our side judged by the laws:
//   - createGraph: values compare by `Object.is`, so a source set to `NaN` again keeps it and notifies nobody, and `-0`
//     replaces `0`; preact compares with `!==`
//   - createGraph: a listener is called only when what `get` gives, a value or a thrown error, differs from what it
//     gave last; preact runs the effect again when a node throws again, or was read in a batch and set back before
//     its end

/**
 * A value that can be read and watched: exactly the contract of React's `useSyncExternalStore` (`subscribe`, then
 * `get` as the snapshot), which converts as directly to an Angular signal or a Vue `customRef`. `get` and `subscribe`
 * are methods: pass `(listener) => node.subscribe(listener)` and `() => node.get()` where a function is expected.
 * @since 0.3
 * @stable
 */
export interface ReadableNode<T> {
  /**
   * The current value. A derived node computes it on its first read, then again only once a dependency's value has
   * changed; an error its compute or its `equals` threw, or that a dependency holds, is thrown again, until a
   * dependency changes.
   * @pure
   * @sharing none
   * @complexity O(1) for a source, for a watched node when nothing it depends on was written since, and for any node
   *   when nothing in the graph was; otherwise O(n) (n = nodes and edges it depends on), plus one compute per node
   *   whose arguments changed
   * @throws what the compute or the `equals` of this node, or of a node it depends on, threw (the same value)
   * @throws RangeError when the nodes it depends on are nested deeper than the call stack allows (about 4,600 levels
   *   on a first read with Node's default stack): the next read tries again; or when a compute runs out of stack,
   *   given more values than it holds (about 125,000 with the same stack) or called from too deep: its node holds that
   *   error as any other
   * @throws TypeError when called by a compute or an `equals` of a derived node of the same graph, this node's own
   *   included: that node then holds the error, unless its compute catches it
   */
  get(): T;
  /**
   * Calls `listener`, without arguments, once a write, or the batch that holds it, has changed what `get` gives
   * (a value or a thrown error, by `Object.is`) from what this listener saw last; never during a batch, and never
   * after the returned function has been called, by a listener or a computation of the same pass included.
   * Subscribing computes a derived node: the listener has seen that.
   * @mutates this
   * @sharing none
   * @complexity O(n) for the first listener (n = nodes and edges it depends on, which it watches from then on), O(1)
   *   for another
   * @throws TypeError when `listener` is not a function; nothing is then computed or subscribed
   * @throws RangeError when the nodes it depends on are nested deeper than the call stack allows; nothing is then
   *   subscribed
   * @throws TypeError when called by a compute or an `equals` of a derived node of the same graph; nothing is then
   *   subscribed
   */
  subscribe(listener: () => void): () => void;
}

/**
 * A node whose value is written by the caller. `set` is called on its node as `get` is: pass
 * `(value) => node.set(value)` where a function is expected.
 * @since 0.3
 * @stable
 */
export interface SourceNode<T> extends ReadableNode<T> {
  /**
   * Replaces the value, unless `equals` finds it the same. Outside a batch, notifies the listeners of every node whose
   * value changed before returning; inside one, at its end.
   * @mutates this
   * @sharing none
   * @complexity O(w) (w = watched nodes the write reaches, and the edges between them), plus the sort of those
   *   that have a listener, their computes and their listeners, for each of at most 100 passes
   * @throws what `equals` throws, the value unchanged
   * @throws what a listener throws, once every listener has run: the error itself, or an `AggregateError` of all
   * @throws TypeError when called by a compute or an `equals` of a derived node of the same graph, the value unchanged
   * @throws RangeError when the call stack ends before the watched nodes it reaches are marked, the value unchanged
   * @throws RangeError when listeners write in each of 100 passes of notifications, the hundredth reaching a watched
   *   node, or when the call stack ends in a pass, the value written, after the errors of listeners (all in an
   *   `AggregateError`); the notifications left wait for the next write that changes a value, or batch
   */
  readonly set: (value: T) => void;
}

/**
 * Options of a source or a derived node.
 * @since 0.3
 * @stable
 */
export interface NodeOptions<T> {
  /**
   * Called with the current value and a new one, when a source is set or a derived node has computed a value after
   * another; true keeps the current value and notifies nobody. `Object.is` by default; must be pure. On a derived
   * node, what it throws is held as the node's error, and a node of the graph read or written there throws.
   * @supplied
   */
  readonly equals?: (current: T, next: T) => boolean;
}

/**
 * The values of a list of nodes, in its order: what the compute of a derived node receives.
 * @since 0.3
 * @stable
 */
export type NodeValues<D extends readonly ReadableNode<unknown>[]> = {
  -readonly [K in keyof D]: D[K] extends ReadableNode<infer V> ? V : never;
};

/**
 * Builds and batches the nodes of one graph. Nodes of different graphs never depend on each other.
 * @since 0.3
 * @stable
 */
export interface Graph {
  /**
   * A node holding `initial` until it is set.
   * @pure
   * @sharing structural
   * @complexity O(1)
   * @throws never
   * @example createGraph().source(1).get() // 1
   */
  source<T>(initial: T, options?: NodeOptions<NoInfer<T>>): SourceNode<T>;
  /**
   * A node whose value is `compute` applied to the values of `deps`, in their order. Computes nothing until it is
   * read or subscribed to; `compute` must be pure, and read other nodes through its arguments only: a node of this
   * graph read, subscribed to or written while it runs throws a `TypeError`, which the node holds as its error.
   * @pure
   * @sharing structural
   * @complexity O(d) (d = number of dependencies)
   * @throws TypeError when a dependency is not a node of this graph
   * @example
   * const graph = createGraph();
   * const price = graph.source(10);
   * graph.derived([price], (value) => value * 2).get() // 20
   */
  derived<const D extends readonly ReadableNode<unknown>[], T>(
    deps: D,
    compute: (...values: NodeValues<D>) => T,
    options?: NodeOptions<NoInfer<T>>,
  ): ReadableNode<T>;
  /**
   * Calls `run` and returns what it returns, holding the notifications of what it writes until it ends, nested
   * batches included: each listener then runs once, on the values `run` left, and again only for what a listener
   * writes. Reads inside see the writes already made.
   * @pure
   * @sharing none
   * @complexity O(1), plus `run`, plus the notification passes over the watched nodes its writes reached (at most 100)
   * @throws what `run` throws, once its writes are notified; with errors of listeners, all in an `AggregateError`
   * @throws what a listener throws, once every listener has run: the error itself, or an `AggregateError` of all
   * @throws RangeError when listeners write in each of 100 passes of notifications, the hundredth reaching a watched
   *   node, or when the call stack ends in a pass, after the other errors (all in an `AggregateError`); the
   *   notifications left wait for the next write that changes a value, or batch
   */
  batch<R>(run: () => R): R;
}

type Listener = () => void;
type Compute = (...values: unknown[]) => unknown;

// One per call of `subscribe`, with the value and the failure its listener last saw: the same listener subscribed twice
// is two subscriptions, each removed by its own function, and one subscribed in the middle of a batch is told only of
// what changes after.
interface Subscription {
  /** None once unsubscribed: a pass that has just taken the subscription calls nothing. */
  listener: Listener | undefined;
  value: unknown;
  failed: boolean | undefined;
}

// The epoch of a watched node that a write may have changed, and of a node never validated: falsy, so that an epoch
// tests as "not stale", the epochs of a graph counting from 1.
const STALE = 0;

// What a node without dependencies or observers walks, allocated once.
const NONE: readonly never[] = [];

/** A copy of `deps`, made before they are looked at: the caller may change the list, or give one read two ways. */
function nodesOf(graph: Graph, deps: readonly ReadableNode<unknown>[]): GraphNode<unknown>[] {
  const nodes = [...deps] as GraphNode<unknown>[];
  for (const dep of nodes) {
    if (!(dep instanceof GraphNode) || dep.graph !== graph) {
      throw new TypeError('a dependency is not a node of this graph');
    }
  }
  return nodes;
}

const THREW = 'listeners of this graph threw';

class ReactiveGraph implements Graph {
  epoch = 1;
  depth = 0;
  ids = 0;
  /** Computes and `equals` of derived nodes running: a read or a write then throws. */
  computing = 0;
  queue = new Set<GraphNode<unknown>>();
  /** The nodes of the pass under way, or of one that stopped, for the next to take. */
  left: readonly GraphNode<unknown>[] = NONE;
  /** The errors of the listeners told by the flush under way. */
  report: AggregateError | undefined;

  source<T>(initial: T, options?: NodeOptions<NoInfer<T>>): SourceNode<T> {
    return new Source(this, initial, options);
  }

  derived<const D extends readonly ReadableNode<unknown>[], T>(
    deps: D,
    compute: (...values: NodeValues<D>) => T,
    options?: NodeOptions<NoInfer<T>>,
  ): ReadableNode<T> {
    return new GraphNode<T>(this, undefined, options, nodesOf(this, deps), compute as Compute);
  }

  batch<R>(run: () => R): R {
    let errors: unknown[] | undefined;
    this.depth++;
    try {
      return run();
    } catch (error) {
      errors = [error];
      throw error;
    } finally {
      // The outermost batch notifies, and what flush throws replaces what run threw or returned: the error of run
      // comes first among its errors.
      if (!--this.depth) {
        flush(this, errors);
      }
    }
  }
}

// Every field exists from the constructor on, in one order, so that every node has the same shape: the fields set by
// the constructor are only declared, the others defined as `undefined` by their declaration.
class GraphNode<T> implements ReadableNode<T> {
  declare readonly graph: ReactiveGraph;
  declare readonly id: number;
  declare readonly equals: (current: unknown, next: unknown) => boolean;
  declare readonly deps: readonly GraphNode<unknown>[] | undefined;
  declare readonly compute: Compute | undefined;
  /** The value, or the error held when `failed`. */
  declare value: unknown;
  /** `undefined` on a source, and until a derived node has computed. */
  failed: boolean | undefined;
  /** The arguments of the last computation; `undefined` when there is none to compare with. */
  args: unknown[] | undefined;
  epoch = STALE;
  observers: Set<GraphNode<unknown>> | undefined;
  listeners: Set<Subscription> | undefined;

  constructor(
    graph: ReactiveGraph,
    value: unknown,
    options: NodeOptions<T> | undefined,
    deps?: readonly GraphNode<unknown>[],
    compute?: Compute,
  ) {
    this.graph = graph;
    this.id = graph.ids++;
    this.equals = (options?.equals ?? Object.is) as (current: unknown, next: unknown) => boolean;
    this.deps = deps;
    this.compute = compute;
    this.value = value;
  }

  get(): T {
    refresh(this);
    if (this.failed) {
      throw this.value;
    }
    return this.value as T;
  }

  subscribe(listener: Listener): () => void {
    // Calls nothing, and throws a TypeError when `listener` is not a function (ECMA-262 §23.1.3.15, step 3).
    NONE.forEach(listener);
    // Computed before anything holds the node: a chain too deep for the stack throws here, and nothing is subscribed.
    refresh(this);
    observe(this);
    const subscription: Subscription = { listener, value: this.value, failed: this.failed };
    (this.listeners ??= new Set()).add(subscription);
    return () => {
      if (this.listeners!.delete(subscription)) {
        subscription.listener = undefined;
        unobserve(this);
      }
    };
  }
}

class Source<T> extends GraphNode<T> implements SourceNode<T> {
  set(value: T): void {
    const { graph, equals } = this;
    // Refused while a computation runs: refresh checks it, and has nothing else to do on a source.
    refresh(this);
    if (equals(this.value, value)) {
      return;
    }
    // Before the value: a stack that runs out there leaves it as it was.
    mark(this);
    this.value = value;
    graph.epoch++;
    if (!graph.depth) {
      flush(graph);
    }
  }
}

function watched(node: GraphNode<unknown>): number | undefined {
  return node.listeners?.size || node.observers?.size;
}

// Makes an unwatched node held by its dependencies, and them by theirs. Called once the node has been refreshed: it
// and every node it starts watching are current, so marking finds them unmarked at the next write.
function observe(node: GraphNode<unknown>): void {
  if (!watched(node)) {
    for (const dep of node.deps ?? NONE) {
      observe(dep);
      (dep.observers ??= new Set()).add(node);
    }
  }
}

// Lets go of a node no longer watched, and of its dependencies that it alone watched. Here and in `observe`, a stack
// that runs out half-way leaves nodes watched for nobody: held by their dependencies, never computed for that.
function unobserve(node: GraphNode<unknown>): void {
  if (!watched(node)) {
    for (const dep of node.deps ?? NONE) {
      // Only on the first delete: a dependency named twice would otherwise be left twice, and a chain of them in
      // exponential time.
      if (dep.observers!.delete(node)) {
        unobserve(dep);
      }
    }
  }
}

// Queues a node and marks its watched dependents, the furthest first: when the stack runs out half-way, no node is
// stale without its own dependents being so, and those marked for nothing refresh to the value they had.
function mark(node: GraphNode<unknown>): void {
  if (node.listeners?.size) {
    node.graph.queue.add(node);
  }
  for (const observer of node.observers ?? NONE) {
    if (observer.epoch) {
      mark(observer);
      observer.epoch = STALE;
    }
  }
}

function refresh(node: GraphNode<unknown>): void {
  const { graph, deps, compute, equals } = node;
  if (graph.computing) {
    throw new TypeError('a computation reads or writes a node of this graph');
  }
  if (deps && node.epoch !== graph.epoch && !(node.epoch && watched(node))) {
    const previous = node.args;
    let same: unknown = previous;
    let failure: GraphNode<unknown> | undefined;
    for (let index = 0; index < deps.length; index++) {
      const dep = deps[index]!;
      refresh(dep);
      if (dep.failed) {
        failure ??= dep;
        same = undefined;
      }
      same &&= Object.is(dep.value, previous![index]);
    }
    if (!same) {
      let value: unknown;
      let failed = true;
      let args: unknown[] | undefined;
      if (failure) {
        value = failure.value;
      } else {
        // Built only to compute: a validation that finds the same arguments allocates nothing.
        args = deps.map((dep) => dep.value);
        graph.computing++;
        try {
          value = compute!(...args);
          if (node.failed === false && equals(node.value, value)) {
            value = node.value;
          }
          failed = false;
        } catch (error) {
          value = error;
        }
        graph.computing--;
      }
      node.args = args;
      node.value = value;
      node.failed = failed;
    }
    node.epoch = graph.epoch;
  }
}

// Called outside any batch, at depth 0: depth then counts the passes, so that what listeners write waits for the next
// pass. Two things stop them, a listener that writes in every pass, after the hundredth, and a stack that runs out: the
// nodes of the pass then stay in `left`, those already told included, which have nothing more to hear.
function flush(graph: ReactiveGraph, errors: readonly unknown[] = NONE): void {
  let stopped: unknown;
  try {
    tell(graph, errors);
  } catch (error) {
    stopped = error;
  }
  let { report } = graph;
  graph.depth = 0;
  graph.report = undefined;
  if (stopped) {
    report ??= new AggregateError(errors, THREW);
    report.errors.push(stopped);
  }
  if (report) {
    throw report.errors.length > 1 ? report : report.errors[0];
  }
}

// The passes. A batch that a computation opens and closes leaves the queue: refreshing a node there would throw.
function tell(graph: ReactiveGraph, errors: readonly unknown[]): void {
  const { queue } = graph;
  while ((queue.size || graph.left.length) && !graph.computing) {
    if (++graph.depth > 100) {
      throw new RangeError('listeners of this graph still write after 100 passes');
    }
    graph.left.forEach(queue.add, queue);
    const nodes = (graph.left = [...queue].sort((a, b) => a.id - b.id));
    queue.clear();
    for (const node of nodes) {
      // Iterated live: a subscription removed during the pass is skipped, one added has seen the current value, and the
      // node is refreshed for each, as a listener before may have written.
      for (const subscription of node.listeners!) {
        refresh(node);
        const { value, failed } = node;
        if (!Object.is(value, subscription.value) || failed !== subscription.failed) {
          const { listener } = subscription;
          try {
            listener?.();
          } catch (error) {
            (graph.report ??= new AggregateError(errors, THREW)).errors.push(error);
          }
          // Once its error is kept: a listener whose error found no room is called again by the next pass.
          subscription.value = value;
          subscription.failed = failed;
        }
      }
    }
    graph.left = NONE;
  }
}

/**
 * Replaces the dependencies of `node`, a derived node, by `deps`, nodes of its graph, as a write does: from then on
 * its own compute receives the values of `deps`, in their order, and runs again on the next read, whatever they are;
 * the types do not check that it accepts them, so a compute meant for rewiring takes any number of values.
 * Every dependent read after it, or watched, is told as of a write, in the same batch, and the listeners of each that
 * changed are called after the writes. For a list that changes at run time, such as the rows of a form: each node
 * still names what it reads, so that no computation reads the graph, and no cycle can be built: a dependency that
 * depends on `node` is refused. A node rewired may depend on nodes created after it, so that listeners, called by
 * creation order of their nodes, are no longer always called in a topological order.
 * @mutates node
 * @sharing structural
 * @complexity O(d + r) (d = number of dependencies, old and new; r = nodes and edges the new dependencies depend on,
 *   walked to refuse a cycle, and those that only the old ones made watched), plus the notifications of the graph; it
 *   computes nothing itself
 * @throws TypeError when `node` is not a derived node, a dependency is not a node of its graph, or depends on `node`
 *   or is `node`; when called by a computation of the graph; nothing changed
 * @throws RangeError when the call stack ends before the new dependencies are walked and the watched nodes that depend
 *   on `node` marked, nothing changed
 * @throws what a listener throws, or a `RangeError`, as `set` throws them, `node` rewired
 * @since 0.3
 * @stable
 * @example
 * const graph = createGraph();
 * const [a, b] = [graph.source(1), graph.source(2)];
 * const total = graph.derived([a], (...values: number[]) => values.reduce((sum, value) => sum + value, 0));
 * rewire(total, [a, b]);
 * total.get() // 3
 */
export function rewire(node: ReadableNode<unknown>, deps: readonly ReadableNode<unknown>[]): void {
  const target = node as GraphNode<unknown>;
  if (!(node instanceof GraphNode) || !target.deps) {
    throw new TypeError('only a derived node is rewired');
  }
  const { graph } = target;
  if (graph.computing) {
    throw new TypeError('a computation reads or writes a node of this graph');
  }
  const next = nodesOf(graph, deps);
  // The old dependencies cannot reach the node, the graph being acyclic: the walk stops there.
  const seen = new Set(target.deps);
  const walk = (at: GraphNode<unknown>): void => {
    if (at === target) {
      throw new TypeError('a dependency depends on the node it would feed');
    }
    if (!seen.has(at)) {
      seen.add(at);
      at.deps?.forEach(walk);
    }
  };
  next.forEach(walk);
  const held = watched(target);
  const kept = new Set(next);
  if (held) {
    mark(target);
    // Held without being computed, as a batch may still be writing: a node that starts being watched is stale, so that
    // the next read, or the notification, refreshes it.
    const hold = (node: GraphNode<unknown>): void => {
      if (!watched(node)) {
        node.epoch = STALE;
        for (const dep of node.deps ?? NONE) {
          hold(dep);
          (dep.observers ??= new Set()).add(node);
        }
      }
    };
    kept.forEach(hold);
  }
  // A stack that runs out has thrown by now, or lets go below of a part of the old dependencies only: the node changes
  // whole, or not at all.
  const old = target.deps;
  Object.assign(target, { deps: next, args: undefined, epoch: STALE });
  graph.epoch++;
  // Even when nothing watches the node: a stack that ran out as it was to be watched may have left it observed.
  for (const dep of old) {
    dep.observers?.delete(target);
  }
  if (held) {
    for (const dep of kept) {
      (dep.observers ??= new Set()).add(target);
    }
    old.forEach(unobserve);
  }
  if (!graph.depth) {
    flush(graph);
  }
}

/**
 * A new graph, empty, holding its own batches: a write in one never waits for a batch of another.
 * @pure
 * @sharing none
 * @complexity O(1)
 * @throws never
 * @since 0.3
 * @stable
 * @example
 * const graph = createGraph();
 * const first = graph.source('Ada');
 * const last = graph.source('Lovelace');
 * const full = graph.derived([first, last], (a, b) => `${a} ${b}`);
 * full.get() // 'Ada Lovelace'
 */
export function createGraph(): Graph {
  return new ReactiveGraph();
}
