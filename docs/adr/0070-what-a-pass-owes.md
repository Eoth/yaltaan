# ADR 0070 — What a pass of the reactive graph owes when a listener, a computation or the stack gives out

- Date: 2026-12-25
- Status: accepted (`@experimental` until the module is promoted)

## Context

ADR 0041 says when a listener is called, ADR 0042 what a computation may not do and how passes are bounded. Four cases stayed outside both, each known by its cost under a budget of 1,000 B with 8 B left:

- `subscribe` took any value as a listener; the next write threw the `TypeError`, far from the call that was wrong;
- a computation that ended a subscription to its own node, while a pass refreshed that node, saw its listener called once more;
- a node of very many dependencies held a `RangeError`, from a number nobody had measured;
- a stack that ran out during a pass emptied the queue first: the nodes left were stale, a stale node is never queued again, and their listeners were never told.

The fourth was only the part that had been seen. A write run with every amount of stack left, 32 bytes apart, showed three more, all silent, the write or the read having thrown its `RangeError` but the graph giving wrong values from then on:

- a stack that ran out while a write marked the nodes it reaches left some of them unmarked, and a watched node not marked is current: `get` gave its old value for good;
- one that ran out between the epoch of a node and its value left the node current without one: `get` gave `undefined`, and the nodes above it `NaN`;
- `rewire` changed its node, then ran out before telling those that read it.

So the question is not four cases but one rule: what holds after a pass, whatever ran in it.

## Options

1. **Native, or do nothing.** The platform has no reactive graph; the documentation could list the cases. A value wrong for good, after an error the application may well have caught, is not a limit one can write down.
2. **Refuse what is rare**: a depth or a number of dependencies past which the graph throws. The stack left depends on the caller, on the engine and on whether it has compiled the function; any number would refuse graphs that work, or let through some that do not.
3. **Walk the graph without recursion**, so that the stack never runs out in it. Written and measured for the marking and the two walks of subscriptions: 1,007 and 1,025 B, over the budget, with an array for each write. It would not close the question: the computations and the listeners run on the same stack.
4. **Change nothing before the last call that can throw (kept).** The stack runs out where a function is called, never at an assignment, nor in a method of `Set` or `Array` that calls no function. What walks the graph then comes first, and what it decides is written after it, all together.

Within option 4:

- **The marking** goes to the furthest dependents first, and before the value is written. A stack that runs out leaves the value as it was; the nodes already marked refresh to the value they had.
- **A computation** writes the value, the arguments and the epoch of its node after the last call. A node refreshed half-way is refreshed again by the next read.
- **A pass that stops** puts its nodes back in the queue, those already told included: they have nothing more to hear. It is what the bound of 100 passes already did, now by the same lines: the error comes after those of the listeners, and the next write that changes a value, or batch, resumes.
- **What was half observed is let go** by the next `rewire`: a stack that runs out while a node starts or stops being watched may leave it observed by its dependencies, which costs a marking for nothing. A node takes itself out of its old dependencies whether it is watched or not: kept, that observation closed a circle once the dependencies were turned round, and no write could mark it any more.
- **The error of a computation without room** stays the error of its node, until a dependency changes. The graph cannot tell the stack it lacked from a compute that calls itself without end, and an error held is an error seen.
- **A listener without room for its own call** has been called: the write throws the `RangeError` of that call, as it throws whatever a listener throws.
- **A subscription ended** gives up its listener, so that a pass which has just taken it calls nothing. Asking the set of listeners again before each call weighs 7 or 8 B more under Rollup, where 2 are left, and costs a lookup a call.
- **A listener that is not a function** is refused by the platform: `forEach` on an empty array checks its argument, throws a `TypeError` and calls nothing.
- **A compute or an `equals` that is not a function** keeps showing at its first call, as the error of the node or of `set`. Refusing the first at construction weighs 7 B more under Rollup, both 9 B, where 2 are left; the types refuse them. A compute that was `undefined` made a node whose value was `undefined`: a derived node is now told by its dependencies, and that compute is a `TypeError` too, for no byte.
- **The number of dependencies** is the stack's: a compute receives its values as arguments, 8 bytes each. Passing them as one list would lift it and change the signature of every compute, for graphs nobody has: a node of 1,000 nodes that each read 100 costs less at each write than one of 100,000.

## Measurements

- **Sizes**, brotli, esbuild / Rollup: `core-reactive` 985 / 992 B → 996 / 998 B, of 1,000; `form-array` 9,920 / 9,981 → 9,903 / 9,963 B, of 10,000; `form-realistic` 7,927 / 7,974 → 7,943 / 7,994 B, of 8,100. The same rules weigh 988 / 992 B written shorter, for up to 3.4 % more instructions a call than before: the bytes went there.
- **Instructions** of a call, before → after (`scripts/perf-count.sh`, Node 24.21.0, Callgrind 3.26, eight placements), on `bench/perf/scenarios/reactive.ts`: one value watched through two, 7,508 → 7,431 (-1.0 %); an order of twenty lines, 240,130 → 240,580 (+0.2 %); five hundred nodes side by side and five hundred in a chain, 2,958,544 → 2,977,758 (+0.6 %), where preact takes 4,094, 347,406 and 2,661,507. Alone: a subscription and its end, 5,007 → 5,034 (+0.6 %, the check of the listener); a batch of three writes, 4,341 → 4,372 (+0.7 %); an error passed on, -1.2 %; a chain read after a write, -0.8 %; `rewire`, -4.3 %; a node created, a current one read, a source watched or not written: the same.
- **Limits**, on Node's default stack, in a fresh process: 125,530 dependencies under Node 24.21.0 and 125,561 under Node 26.12.1, the values in a rest parameter; as many fewer as the caller has used of the stack. A chain read for the first time: 4,630 levels under both, where it was 4,813 under Node 24: the function that refreshes a node now also writes what it computed, and its frame is a few words longer; a helper for that weighed 1,003 / 1,017 B. Node 22 was not measured.
- **Judges.** `passes.test.ts` holds a second graph, written from the rules alone: everything computed again at each look, no epoch, no marking, the nodes a write reaches found by walking them all. Random programs write, read, subscribe, unsubscribe, rewire, open batches, create nodes, throw and exhaust the stack from steps, listeners and computations; both graphs must do the same things in the same order. 20,000 programs agree (394,483 computations, 643,959 calls of listeners, 101,430 reads or writes refused, 1,623 stops at 100 passes); the former code differs within the first hundred.
- **The stack.** One step runs with any amount of it left, from nothing to 2,400 B past what it takes to start, and the law is checked with the whole stack: seven steps under every room 16 B apart, and 20,000 random programs, 5,328 of which ran out. The former code fails within the first thirty. A computation that lacked the room is told by its error, not by a judge.
- **`@preact/signals-core` 1.14.5** agrees on the subscription ended by a computation: in a quarter of the programs of `judge.test.ts`, computations end subscriptions of their node or of those above it, and its effects are not run again. It refuses the former code within the first hundred.
- **Planted faults** (`scripts/mutate.ts`): 278, 270 seen by a test, 6 by their cost, 2 equivalent, both written before.

## Decision

Option 4. After a pass, whatever computations and listeners do (throw, write, subscribe, unsubscribe, rewire, batch, exhaust the stack):

- every watched node is current, or holds the error its computation threw;
- each listener still subscribed has been called, once a pass, if what its node gives differs from what it saw, and no other;
- a listener is never called after its unsubscription, by a computation included;
- a stack that runs out before a write is made leaves everything as it was; after it, the notifications left wait for the next write that changes a value, or batch. The call throws a `RangeError` either way, and `get` tells which.

`subscribe` throws a `TypeError` for a listener that is not a function, before it computes anything.

## Consequences

- The `RangeError` of `set`, `batch` and `rewire` has one more cause, and one contract with the bound of 100 passes.
- `rewire` changes its node whole or not at all; it told, before, "unless only the nodes that start being watched are that deep".
- A subscription or an unsubscription that runs out half-way can leave nodes held by their dependencies for nobody: memory until those dependencies go, never a wrong value nor a call.
- A read may go 4 % less deep than before.

## To undo it

The refusal of `subscribe` is one line. The order of the writes in the module is internal: nothing in a signature depends on it.

## Review condition

A real graph whose nodes have tens of thousands of dependencies; an engine whose built-in methods throw when the stack runs out inside them, which the sweep of every room would show.
