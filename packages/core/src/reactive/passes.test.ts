// What a pass of notifications owes, whatever computations and listeners do while it runs:
//   - every node that a listener watches ends current, or holds the error its computation threw;
//   - each listener still subscribed has been called, once a pass, if what its node gives differs from what it saw;
//   - no listener is called after its unsubscription, a computation that ends it while the pass refreshes its node
//     included;
//   - a stack that runs out loses nothing: what throws before the write leaves everything as it was, what throws after
//     leaves the notifications to the next write or batch.
//
// Two judges. The first is a second graph, written here to be read rather than to be fast: it computes everything from
// the sources at each look, keeps no epoch, marks nothing and queues what a write reaches by walking every node.
// Random programs run on both, their gestures (write, read, subscribe, unsubscribe, rewire, batch, throw, exhaust the
// stack) placed in the computations and in the listeners as well as between them, and the two must do the same things
// in the same order: every computation with its arguments, every call of a listener with what it reads, every error.
// The second runs one step with little of the stack left, any amount of it, then checks the law with the whole stack.
//
// Blind spots: what a rare order of gestures needs more steps than a program has; a computation called where the stack
// has no room for it holds that error, which the second judge accepts without telling who lacked the room; the frames
// measured are those of the engine that runs the tests.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fc, isStackOverflow, isV8 } from '@yaltaan/testing';

import { createGraph, rewire, type ReadableNode, type SourceNode } from './index.ts';
import { apply, ComputeError, KINDS, reaches, type Kind } from './programs.test.ts';

/** What a step, a listener or a computation does. Nodes are named by id, sources first. */
type Act =
  | { readonly kind: 'write'; readonly source: number; readonly value: number }
  /** Adds one to a source: a listener that does it to what its node reads never ends. */
  | { readonly kind: 'bump'; readonly source: number }
  | { readonly kind: 'read'; readonly node: number }
  /** Subscribes a listener that notes what it reads, then does `acts`. */
  | { readonly kind: 'subscribe'; readonly node: number; readonly acts: readonly Act[] }
  /** Ends subscription `pick` modulo their number, perhaps the one being called, perhaps a second time. */
  | { readonly kind: 'unsubscribe'; readonly pick: number }
  | { readonly kind: 'rewire'; readonly node: number; readonly deps: readonly number[] }
  | { readonly kind: 'batch'; readonly acts: readonly Act[] }
  /** Creates a node, which takes an id between those of the others. */
  | { readonly kind: 'create' }
  | { readonly kind: 'throw' }
  /** Calls itself until the stack runs out. */
  | { readonly kind: 'exhaust' };

interface Computed {
  readonly deps: readonly number[];
  readonly kind: Kind;
  /** Keeps its value while the parity stays the same. */
  readonly byParity: boolean;
  /** Done before computing, when the sum of the arguments is odd. */
  readonly acts: readonly Act[];
  /** Whether it catches what its acts throw. */
  readonly catches: boolean;
}

interface Program {
  readonly sources: readonly number[];
  readonly derived: readonly Computed[];
  readonly steps: readonly Act[];
}

/** What a program needs of a graph: the module's, or the one written here. */
interface Engine {
  source(initial: number): SourceNode<number>;
  derived(
    deps: readonly ReadableNode<number>[],
    compute: (...values: number[]) => number,
    options: { readonly equals?: (current: number, next: number) => boolean },
  ): ReadableNode<number>;
  batch(run: () => void): void;
  rewire(node: ReadableNode<number>, deps: readonly ReadableNode<number>[]): void;
}

const ours = (): Engine => {
  const graph = createGraph();
  return {
    source: (initial) => graph.source(initial),
    derived: (deps, compute, options) => graph.derived(deps, compute, options),
    batch: (run) => graph.batch(run),
    rewire,
  };
};

interface Outcome {
  readonly failed: boolean;
  readonly value: unknown;
}

const sameOutcome = (a: Outcome, b: Outcome): boolean => a.failed === b.failed && Object.is(a.value, b.value);

interface NaiveSubscription {
  readonly listener: () => void;
  seen: Outcome;
  active: boolean;
}

interface NaiveNode extends SourceNode<number> {
  deps: readonly NaiveNode[];
  readonly compute: ((...values: number[]) => number) | undefined;
  readonly equals: (current: number, next: number) => boolean;
  outcome: Outcome | undefined;
  /** The arguments of the last computation, none once a dependency failed. */
  args: readonly unknown[] | undefined;
  /** Whether it was evaluated since a write last reached it. */
  fresh: boolean;
  readonly subscriptions: NaiveSubscription[];
}

/** The rules of the graph, each written once, in the plainest way. */
function naive(): Engine {
  const nodes: NaiveNode[] = [];
  let due = new Set<NaiveNode>();
  let computing = 0;
  let batches = 0;
  let passing = false;

  const guard = (): void => {
    if (computing > 0) {
      throw new TypeError('a computation reads or writes a node of this graph');
    }
  };

  const evaluate = (node: NaiveNode, seen = new Set<NaiveNode>()): Outcome => {
    if (seen.has(node) || node.compute === undefined) {
      return node.outcome!;
    }
    seen.add(node);
    const found = node.deps.map((dep) => evaluate(dep, seen));
    const args = found.map(({ value }) => value);
    const failure = found.find(({ failed }) => failed);
    if (failure !== undefined) {
      node.outcome = failure;
      node.args = undefined;
    } else if (node.args === undefined || args.some((value, index) => !Object.is(value, node.args![index]))) {
      computing += 1;
      try {
        const value = node.compute(...(args as number[]));
        const { outcome } = node;
        if (outcome === undefined || outcome.failed || !node.equals(outcome.value as number, value)) {
          node.outcome = { failed: false, value };
        }
      } catch (error) {
        node.outcome = { failed: true, value: error };
      }
      computing -= 1;
      node.args = args;
    }
    node.fresh = true;
    return node.outcome!;
  };

  const dependsOn = (node: NaiveNode, on: NaiveNode): boolean =>
    node === on || node.deps.some((dep) => dependsOn(dep, on));

  // The listeners of the node that changed are due, and those of each node depending on it, unless they still are from
  // a write before.
  const reach = (changed: NaiveNode): void => {
    for (const node of nodes) {
      if (node === changed || (node.fresh && dependsOn(node, changed))) {
        node.fresh = false;
        if (node.subscriptions.some(({ active }) => active)) {
          due.add(node);
        }
      }
    }
  };

  const pass = (errors: unknown[]): void => {
    const now = nodes.filter((node) => due.has(node));
    due = new Set();
    for (const node of now) {
      for (const subscription of node.subscriptions) {
        if (subscription.active) {
          const outcome = evaluate(node);
          if (subscription.active && !sameOutcome(outcome, subscription.seen)) {
            subscription.seen = outcome;
            try {
              subscription.listener();
            } catch (error) {
              errors.push(error);
            }
          }
        }
      }
    }
  };

  const notify = (errors: unknown[]): void => {
    if (batches === 0 && computing === 0 && !passing) {
      passing = true;
      for (let count = 0; due.size > 0; count += 1) {
        if (count === 100) {
          errors.push(new RangeError('listeners of this graph still write after 100 passes'));
          break;
        }
        pass(errors);
      }
      passing = false;
    }
    if (errors.length > 0) {
      throw errors.length === 1 ? errors[0] : new AggregateError(errors);
    }
  };

  const create = (
    outcome: Outcome | undefined,
    deps: readonly NaiveNode[],
    compute: NaiveNode['compute'],
    equals: NaiveNode['equals'],
  ): NaiveNode => {
    const node: NaiveNode = {
      deps,
      compute,
      equals,
      outcome,
      args: undefined,
      fresh: false,
      subscriptions: [],
      get() {
        guard();
        const { failed, value } = evaluate(node);
        if (failed) {
          throw value;
        }
        return value as number;
      },
      subscribe(listener) {
        guard();
        const subscription = { listener, seen: evaluate(node), active: true };
        node.subscriptions.push(subscription);
        return () => {
          subscription.active = false;
        };
      },
      set(value) {
        guard();
        if (!Object.is(node.outcome!.value, value)) {
          node.outcome = { failed: false, value };
          reach(node);
          notify([]);
        }
      },
    };
    nodes.push(node);
    return node;
  };

  return {
    source: (initial) => create({ failed: false, value: initial }, [], undefined, Object.is),
    derived: (deps, compute, { equals = Object.is }) =>
      create(undefined, deps as readonly NaiveNode[], compute, equals),
    batch: (run) => {
      const errors: unknown[] = [];
      batches += 1;
      try {
        run();
      } catch (error) {
        errors.push(error);
      }
      batches -= 1;
      notify(errors);
    },
    rewire: (given, list) => {
      const node = given as NaiveNode;
      const deps = list as readonly NaiveNode[];
      guard();
      if (deps.some((dep) => dependsOn(dep, node))) {
        throw new TypeError('a dependency depends on the node it would feed');
      }
      node.deps = deps;
      node.args = undefined;
      reach(node);
      notify([]);
    },
  };
}

const show = (value: unknown): string => (Object.is(value, -0) ? '-0' : String(value));

function describe(error: unknown): string {
  return error instanceof AggregateError ? `[${error.errors.map(describe).join(', ')}]` : String(error);
}

function outcomeOf(run: () => unknown): string {
  try {
    return show(run());
  } catch (error) {
    return `throws ${describe(error)}`;
  }
}

function exhaust(): number {
  return 1 + exhaust();
}

/** A listener that subscribes another at each of a hundred passes would leave more than a program needs. */
const MOST_SUBSCRIPTIONS = 40;
/** Past them a program does nothing more: forty listeners that act at each of a hundred passes take seconds. */
const MOST_ACTS = 1_000;

/** Everything `program` does on `graph`, in order. */
function traceOf(program: Program, graph: Engine): string[] {
  const trace: string[] = [];
  const stops: (() => void)[] = [];
  const nodes: ReadableNode<number>[] = program.sources.map((value) => graph.source(value));
  let left = MOST_ACTS;
  const perform = (act: Act): void => {
    if (left === 0) {
      return;
    }
    left -= 1;
    switch (act.kind) {
      case 'write':
        (nodes[act.source] as SourceNode<number>).set(act.value);
        break;
      case 'bump':
        (nodes[act.source] as SourceNode<number>).set(nodes[act.source]!.get() + 1);
        break;
      case 'read':
        trace.push(`read ${act.node}: ${outcomeOf(() => nodes[act.node]!.get())}`);
        break;
      case 'subscribe':
        if (stops.length < MOST_SUBSCRIPTIONS) {
          const node = nodes[act.node]!;
          const stop = node.subscribe(() => {
            trace.push(`listener ${index} of ${act.node}: ${outcomeOf(() => node.get())}`);
            act.acts.forEach(perform);
          });
          const index = stops.push(stop) - 1;
        }
        break;
      case 'unsubscribe':
        stops[act.pick % Math.max(1, stops.length)]?.();
        break;
      case 'rewire':
        graph.rewire(
          nodes[act.node]!,
          act.deps.map((dep) => nodes[dep]!),
        );
        break;
      case 'batch':
        graph.batch(() => act.acts.forEach(perform));
        break;
      case 'create':
        graph.source(0);
        break;
      case 'throw':
        throw new Error('thrown by an act');
      case 'exhaust':
        exhaust();
        break;
      default: {
        const never: never = act;
        throw new Error(`unknown act ${String(never)}`);
      }
    }
  };
  for (const { deps, kind, byParity, acts, catches } of program.derived) {
    const id = nodes.length;
    const error = new ComputeError(`node ${id}`);
    const compute = (...values: number[]): number => {
      trace.push(`compute ${id} of ${values.map(show).join()}`);
      if (Math.abs(values.reduce((sum, value) => sum + value, 0) % 2) === 1) {
        try {
          acts.forEach(perform);
        } catch (thrown) {
          if (!catches) {
            throw thrown;
          }
          trace.push(`caught ${describe(thrown)}`);
        }
      }
      return apply(kind, values, error);
    };
    const equals = (current: number, next: number): boolean => Math.abs(current % 2) === Math.abs(next % 2);
    nodes.push(
      graph.derived(
        deps.map((dep) => nodes[dep]!),
        compute,
        byParity ? { equals } : {},
      ),
    );
  }
  for (const step of program.steps) {
    trace.push(`${step.kind} ${outcomeOf(() => perform(step))}`);
  }
  nodes.forEach((node, id) => trace.push(`${id} ends ${outcomeOf(() => node.get())}`));
  return trace;
}

const VALUES = fc.oneof(
  { arbitrary: fc.integer({ min: -2, max: 3 }), weight: 20 },
  { arbitrary: fc.constantFrom(Number.NaN, -0), weight: 1 },
);

function programs(): fc.Arbitrary<Program> {
  return fc.tuple(fc.integer({ min: 1, max: 3 }), fc.integer({ min: 1, max: 6 })).chain(([sources, derived]) => {
    const total = sources + derived;
    const node = fc.nat({ max: total - 1 });
    const source = fc.nat({ max: sources - 1 });
    const write = fc.record({ kind: fc.constant('write' as const), source, value: VALUES });
    const bump = fc.record({ kind: fc.constant('bump' as const), source });
    const read = fc.record({ kind: fc.constant('read' as const), node });
    const unsubscribe = fc.record({ kind: fc.constant('unsubscribe' as const), pick: fc.nat({ max: 7 }) });
    const rewiring = fc.record({
      kind: fc.constant('rewire' as const),
      node: fc.integer({ min: sources, max: total - 1 }),
      deps: fc.array(node, { maxLength: 3 }),
    });
    const failing = fc.constantFrom<Act>({ kind: 'throw' }, { kind: 'throw' }, { kind: 'exhaust' }, { kind: 'create' });
    const actsOf = (act: fc.Arbitrary<Act>): fc.Arbitrary<readonly Act[]> => fc.array(act, { maxLength: 3 });
    const simple: fc.Arbitrary<Act> = fc.oneof(
      { arbitrary: write, weight: 8 },
      { arbitrary: bump, weight: 1 },
      { arbitrary: read, weight: 2 },
      { arbitrary: unsubscribe, weight: 4 },
      { arbitrary: rewiring, weight: 2 },
      { arbitrary: failing, weight: 2 },
    );
    const nested: fc.Arbitrary<Act> = fc.oneof(
      { arbitrary: simple, weight: 6 },
      { arbitrary: fc.record({ kind: fc.constant('batch' as const), acts: actsOf(simple) }), weight: 1 },
      { arbitrary: fc.record({ kind: fc.constant('subscribe' as const), node, acts: actsOf(simple) }), weight: 1 },
    );
    const subscribe = fc.record({ kind: fc.constant('subscribe' as const), node, acts: actsOf(nested) });
    const step: fc.Arbitrary<Act> = fc.oneof(
      { arbitrary: write, weight: 5 },
      { arbitrary: subscribe, weight: 3 },
      { arbitrary: nested, weight: 3 },
      {
        arbitrary: fc.record({ kind: fc.constant('batch' as const), acts: fc.array(nested, { maxLength: 5 }) }),
        weight: 2,
      },
    );
    return fc.record({
      sources: fc.array(VALUES, { minLength: sources, maxLength: sources }),
      derived: fc.tuple(
        ...Array.from({ length: derived }, (_, index) =>
          fc.record({
            deps: fc.array(fc.nat({ max: sources + index - 1 }), { minLength: 1, maxLength: 3 }),
            kind: fc.constantFrom(...KINDS),
            byParity: fc.boolean(),
            acts: fc.oneof({ arbitrary: fc.constant([]), weight: 1 }, { arbitrary: actsOf(nested), weight: 1 }),
            catches: fc.boolean(),
          }),
        ),
      ),
      steps: fc.array(step, { minLength: 4, maxLength: 24, size: 'medium' }),
    });
  });
}

// JavaScriptCore bounds the arguments of a call and Firefox holds them all: only in V8 do they fill the stack.
const SWEEP = { skip: !isV8 && 'no V8 here' };

/** More arguments than the stack of V8 holds. */
const FILLER: readonly number[] = new Array<number>(400_000).fill(0);

function enter(this: () => void): void {
  this();
}

/** Calls `run` under a call of `count` arguments, 8 bytes of the stack each. */
function under(count: number, run: () => void): void {
  Reflect.apply(enter, run, FILLER.slice(0, count));
}

/** The most arguments under which a function that does nothing still runs. */
function mostArguments(): number {
  let [fits, most] = [0, FILLER.length];
  while (most - fits > 1) {
    const middle = Math.floor((fits + most) / 2);
    try {
      under(middle, () => {});
      fits = middle;
    } catch {
      most = middle;
    }
  }
  return fits;
}

/** The stack left to the step, in bytes, past the least with which it starts: from nothing to what every step needs. */
const ROOMS = { step: 16, most: 2_400 };
/** That least, past what an empty function takes: found as steps fail to start. */
let least = 0;

interface Watch {
  readonly node: number;
  /** None when the read that would tell it lacked the room: then only that it was called is known. */
  seen: Outcome | undefined;
  active: boolean;
  /** Its unsubscription was called, and may have lacked the room to run. */
  stopping: boolean;
  stop: () => void;
}

const ranOut = (error: unknown): boolean =>
  isStackOverflow(error) && !(error as Error).message.includes('after 100 passes');

/** What `run` threw, one by one. */
function thrownBy(run: () => void): readonly unknown[] {
  try {
    run();
    return [];
  } catch (error) {
    return error instanceof AggregateError ? error.errors : [error];
  }
}

/**
 * Runs `program`, its last step with `room` bytes of stack left, then checks with the whole stack that nothing was
 * lost. Its listeners write, unsubscribe and throw, its computations unsubscribe. Tells how the last step ended.
 */
function runShort(program: Program, count: number, room: number): 'done' | 'ran out' | 'endless' {
  const graph = createGraph();
  const nodes: ReadableNode<number>[] = program.sources.map((value) => graph.source(value));
  const sources = nodes.slice() as SourceNode<number>[];
  const errors = program.derived.map((_, index) => new ComputeError(`node ${sources.length + index}`));
  // The dependencies of each node by id, or both answers while a rewire that ran out leaves the question open.
  let possible: (readonly (readonly number[])[])[] = [
    [...sources.map(() => []), ...program.derived.map((node) => node.deps)],
  ];
  const watches: Watch[] = [];
  const broken: string[] = [];
  /** Calls of a listener on what it had seen: only one whose call before lacked the room may have one. */
  let repeated = 0;
  /** What reads threw that a node holds: an error of the short step, thrown again until an argument changes. */
  const held = new Set<unknown>();

  const outcomeAt = (id: number): Outcome => {
    try {
      return { failed: false, value: nodes[id]!.get() };
    } catch (error) {
      return { failed: true, value: error };
    }
  };
  // The value of a node from those the sources hold, whatever happened before, with the dependencies `named`.
  const expected = (id: number, named: readonly (readonly number[])[]): Outcome => {
    if (id < sources.length) {
      return outcomeAt(id);
    }
    const found = named[id]!.map((dep) => expected(dep, named));
    const values = found.map(({ value }) => value as number);
    const index = id - sources.length;
    try {
      const failure = found.find(({ failed }) => failed);
      return failure ?? { failed: false, value: apply(program.derived[index]!.kind, values, errors[index]!) };
    } catch (error) {
      return { failed: true, value: error };
    }
  };

  const perform = (act: Act): void => {
    switch (act.kind) {
      case 'write':
        sources[act.source]!.set(act.value);
        break;
      case 'bump':
        sources[act.source]!.set(sources[act.source]!.get() + 1);
        break;
      case 'read': {
        const { failed, value } = outcomeAt(act.node);
        if (failed) {
          if (outcomeAt(act.node).value === value) {
            held.add(value);
          }
          throw value;
        }
        break;
      }
      case 'subscribe': {
        if (watches.length === MOST_SUBSCRIPTIONS) {
          break;
        }
        const watch: Watch = {
          node: act.node,
          seen: undefined,
          active: false,
          stopping: false,
          stop: () => {},
        };
        watch.stop = nodes[act.node]!.subscribe(() => {
          if (!watch.active) {
            broken.push(`a listener of node ${act.node} called after its unsubscription`);
          }
          const now = outcomeAt(act.node);
          if (watch.seen !== undefined && sameOutcome(now, watch.seen)) {
            repeated += 1;
          }
          watch.seen = ranOut(now.value) ? undefined : now;
          act.acts.forEach(perform);
        });
        watch.active = true;
        watches.push(watch);
        const now = outcomeAt(act.node);
        watch.seen = ranOut(now.value) ? undefined : now;
        break;
      }
      case 'unsubscribe': {
        const watch = watches[act.pick % Math.max(1, watches.length)];
        if (watch !== undefined) {
          watch.stopping = true;
          watch.stop();
          watch.active = false;
        }
        break;
      }
      case 'batch':
        graph.batch(() => act.acts.forEach(perform));
        break;
      // A rewire is a step of its own here, below.
      case 'rewire':
      case 'create':
      case 'exhaust':
        break;
      case 'throw':
        throw new Error('thrown by an act');
      default: {
        const never: never = act;
        throw new Error(`unknown act ${String(never)}`);
      }
    }
  };
  /** Runs a step, given how to run it; tells the errors it threw, one by one. */
  const take = (step: Act, how: (run: () => void) => void = (run) => run()): readonly unknown[] => {
    const rewiring = step.kind === 'rewire' && !reaches(possible[0]!, step.deps, step.node) ? step : undefined;
    const list = rewiring?.deps.map((dep) => nodes[dep]!) ?? [];
    const thrown = thrownBy(() =>
      how(rewiring === undefined ? () => perform(step) : () => rewire(nodes[rewiring.node]!, list)),
    );
    if (rewiring !== undefined) {
      const after = possible[0]!.with(rewiring.node, rewiring.deps);
      possible = thrown.some(ranOut) ? [after, possible[0]!] : [after];
    }
    return thrown;
  };

  for (const { deps: named, kind, acts } of program.derived) {
    const error = errors[nodes.length - sources.length]!;
    const compute = (...values: number[]): number => {
      for (const act of acts) {
        if (act.kind === 'unsubscribe') {
          perform(act);
        }
      }
      return apply(kind, values, error);
    };
    nodes.push(
      graph.derived(
        named.map((dep) => nodes[dep]!),
        compute,
      ),
    );
  }
  program.steps.slice(0, -1).forEach((step) => take(step));
  let started = false;
  const thrown = take(program.steps.at(-1)!, (run) => {
    while (!started) {
      try {
        under(Math.max(0, count - Math.ceil((least + room) / 8)), () => {
          started = true;
          run();
        });
      } catch (error) {
        if (started) {
          throw error;
        }
        least += 32;
      }
    }
  });
  const short = thrown.filter(ranOut).length;

  // What is due is told now, unless listeners write without end.
  for (const watch of watches) {
    if (watch.active && watch.stopping) {
      watch.stop();
      watch.active = false;
    }
  }
  const told = thrownBy(() => graph.batch(() => {}));
  const lacksRoom = (error: unknown): boolean => ranOut(error) && !held.has(error);
  assert.ok(!told.some(lacksRoom), 'the whole stack is enough');
  assert.deepEqual(broken, []);
  // A node whose computation lacked the room holds that error, until an argument changes. A rewire that ran out changed
  // nothing, or left its notifications to the next write: one of the two holds from here on.
  const check = (when: string): void => {
    const outcomes = nodes.map((_, id) => outcomeAt(id));
    const wrong = (named: readonly (readonly number[])[]): number =>
      outcomes.findIndex((outcome, id) => !ranOut(outcome.value) && !sameOutcome(outcome, expected(id, named)));
    const found = possible.map(wrong);
    possible = possible.filter((_, index) => found[index] === -1);
    assert.ok(possible.length > 0, `${when}, node ${found[0]} gives ${show(outcomes[found[0]!]?.value)}`);
  };
  const isBehind = ({ active, node, seen }: Watch): boolean =>
    active && seen !== undefined && !sameOutcome(seen, outcomeAt(node));
  // Listeners that write without end are stopped, some of them not told yet: which ones is left to the first judge.
  const endless = (errors: readonly unknown[]): boolean =>
    errors.some((error) => error instanceof RangeError && !ranOut(error));
  check('told of the step');
  if (endless(told)) {
    return 'endless';
  }
  // A listener whose own call lacked the room was called: the write threw the error of each.
  const behind = watches.filter(isBehind);
  const lost = behind.length + repeated;
  assert.ok(lost <= short, `${behind.length} listeners behind, ${repeated} told twice, ${short} errors of the stack`);
  watches.forEach((watch) => (watch.seen = outcomeAt(watch.node)));

  // The graph goes on: every source written, every node is right, and every listener told.
  const after = sources.flatMap((source) => thrownBy(() => source.set(source.get() + 7)));
  assert.ok(!after.some(lacksRoom), 'the whole stack is enough again');
  check('written again');
  assert.ok(endless(after) || !watches.some(isBehind), 'a listener is behind once its source is written again');
  assert.equal(behind.length + repeated, lost, 'a listener called on what it had seen');
  assert.deepEqual(broken, []);

  // Each node made from the next one, the last from the first source: an observation left by the stack that ran out
  // would close a circle, which no write could mark.
  const turned = possible[0]!.map((named, id) => (id < sources.length ? named : [id + 1 < nodes.length ? id + 1 : 0]));
  const turning = turned
    .flatMap((named, id) => (id < sources.length ? [] : [() => rewire(nodes[id]!, [nodes[named[0]!]!])]))
    .reverse()
    .flatMap(thrownBy);
  possible = [turned];
  // The first of them watched, and by it all of the others.
  turning.push(...thrownBy(() => nodes[sources.length]!.subscribe(() => {})));
  const last = sources.flatMap((source) => thrownBy(() => source.set(source.get() + 7)));
  assert.ok(![...turning, ...last].some(lacksRoom), 'the whole stack is enough for a graph turned round');
  check('turned round');
  return short > 0 ? 'ran out' : 'done';
}

const COMPUTED: Computed = { deps: [0], kind: 'sum', byParity: false, acts: [], catches: false };
const watch = (node: number, acts: readonly Act[] = []): Act => ({ kind: 'subscribe', node, acts });
const write = (source: number, value: number): Act => ({ kind: 'write', source, value });

// Before every other test: once they have run, V8 has compiled the graph for speed, the end of the stack falls
// elsewhere, and a pass that loses its listeners goes unseen.
test('every room in turn, 8 bytes apart: a pass that stops as it keeps an error still tells everyone', SWEEP, () => {
  const most = mostArguments();
  const programs: Readonly<Record<string, Program>> = {
    'one listener': { sources: [0], derived: [], steps: [watch(0), write(0, 1)] },
    'two listeners of a node': { sources: [0], derived: [], steps: [watch(0), watch(0), write(0, 1)] },
    'the listeners of two nodes': { sources: [0], derived: [COMPUTED], steps: [watch(0), watch(1), write(0, 1)] },
    'a batch that throws': {
      sources: [0],
      derived: [COMPUTED],
      steps: [watch(0), watch(0), watch(1), { kind: 'batch', acts: [write(0, 1), { kind: 'throw' }] }],
    },
  };
  for (const [name, program] of Object.entries(programs)) {
    const ends = new Set<string>();
    // Found again for each program: one may take less than the one before.
    least = 0;
    for (let room = 0; room <= ROOMS.most; room += 8) {
      runShort(program, most, 8 * most);
      ends.add(runShort(program, most, room));
    }
    assert.deepEqual([...ends].sort(), ['done', 'ran out'], name);
  }
});

test('programs whose computations and listeners do anything run as on a graph written to be read', (t) => {
  const count = { computes: 0, calls: 0, refused: 0, stopped: 0 };
  fc.assert(
    fc.property(programs(), (program) => {
      const trace = traceOf(program, ours());
      assert.deepEqual(trace, traceOf(program, naive()));
      for (const line of trace) {
        count.computes += line.startsWith('compute') ? 1 : 0;
        count.calls += line.startsWith('listener') ? 1 : 0;
        count.refused += line.includes('a computation reads or writes') ? 1 : 0;
        count.stopped += line.includes('after 100 passes') ? 1 : 0;
      }
    }),
    { numRuns: 1000 },
  );
  t.diagnostic(JSON.stringify(count));
  assert.ok(Math.min(...Object.values(count)) > 0, 'every gesture was drawn');
});

test('every room in turn: a write, a read, a subscription and a rewire lose nothing', SWEEP, () => {
  const most = mostArguments();
  const chain = Array.from({ length: 6 }, (_, index) => ({ ...COMPUTED, deps: [index === 0 ? 0 : index + 1] }));
  const fan = Array.from({ length: 5 }, () => COMPUTED);
  const steps: Readonly<Record<string, readonly Act[]>> = {
    // Three, so that a pass which stops there and forgets them loses more listeners than it throws errors.
    'a write, the end of a chain watched three times': [watch(7), watch(7), watch(7), write(0, 5)],
    'a write, each node of a chain watched': [2, 3, 4, 5, 6, 7].map((node) => watch(node)).concat(write(0, 5)),
    'a read': [{ kind: 'read', node: 7 }],
    'a subscription': [{ kind: 'read', node: 7 }, watch(7)],
    'a rewire to the end of a chain': [watch(8), { kind: 'rewire', node: 8, deps: [7, 1] }],
    'a rewire away from it, by a batch': [
      { kind: 'rewire', node: 8, deps: [7] },
      watch(8),
      { kind: 'rewire', node: 8, deps: [1] },
    ],
    'writes in a batch, a listener writing back': [
      watch(8, [write(0, 1)]),
      watch(9),
      watch(12),
      { kind: 'batch', acts: [write(0, 4), write(1, 3)] },
    ],
  };
  for (const [name, acts] of Object.entries(steps)) {
    const program = { sources: [0, 0], derived: [...chain, ...fan], steps: acts };
    const ends = new Set<string>();
    runShort(program, most, 8 * most);
    for (let room = 0; room <= ROOMS.most; room += ROOMS.step) {
      ends.add(runShort(program, most, room));
    }
    assert.deepEqual([...ends].sort(), ['done', 'ran out'], name);
  }
});

test('a step run where the stack is about to end loses nothing, whatever the room left', SWEEP, (t) => {
  const most = mostArguments();
  const ends = { done: 0, 'ran out': 0, endless: 0 };
  fc.assert(
    fc.property(programs(), fc.nat({ max: ROOMS.most / ROOMS.step }), (program, room) => {
      // Once with the whole stack: an engine compiles a function on its first call, which takes more room than a frame.
      runShort(program, most, 8 * most);
      ends[runShort(program, most, room * ROOMS.step)] += 1;
    }),
    { numRuns: 1000 },
  );
  t.diagnostic(JSON.stringify(ends));
  assert.ok(ends['ran out'] > 100 && ends.done > 100, JSON.stringify(ends));
});
