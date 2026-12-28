# ADR 0140 — Catch what stops a pass from outside its loop

- Date: 2026-12-28
- Status: accepted

## Context

ADR 0070 rests on one fact: the stack runs out where a function is called, never in a method of `Set` or `Array` that calls no function. Its review condition was an engine where that is false. The CI met it in version 1.0.0: one of the random programs of `passes.test.ts` left a listener behind for good.

The fact is false in V8, in three ways, each seen in a trace:

- `push`, `values` and the making of an `AggregateError` throw a `RangeError` when little room is left. `flush` called them in its `catch`: the graph then stayed at a depth of 1, as inside a batch that never ends, and told no listener any more, whatever was written after;
- so does the start of a new turn of a loop, where V8 counts the turns;
- when V8 goes on with a loop in compiled code, which takes a larger frame, the `RangeError` skips the `catch` of the function that holds the loop. Only its caller can catch it.

It takes a write made with less than about 1,200 bytes of stack left, whose error the application catches. The guide promises that such a write loses nothing.

## Options

1. **Native, or do nothing.** The platform has no reactive graph. Documenting the case would mean telling an application that its screen may stop following its data, with no way to see it.
2. **A `finally` that resets the depth.** Tried in the same function: the third way skips it.
3. **Put the nodes back in the queue with fewer calls.** Tried: storing an error in an array element still throws, as the array grows.
4. **Only assign once a pass has stopped, in a function without a loop (kept).** `flush` catches and assigns; `tell` holds the loops.

## Measurements

On 2026-12-28, Node 24.21.0 and 26.12.1, the test "a step run where the stack is about to end" alone, 1,000 programs in each new process, each process with its own seed.

| Version | Processes | Processes with a listener left behind |
|---|---|---|
| 1.0.0 | 1,200 | 29 |
| Option 3 | 225 | 2 |
| Option 2 | 541 | 5 |
| Option 4 | 2,300 | 0 |

Sizes, brotli, esbuild / Rollup: `core-reactive` 1,003 / 1,014 B → 1,081 / 1,090 B; `form-array` 10,071 / 9,959 → 10,143 / 10,033 B; `form-realistic` 8,140 / 8,010 → 8,208 / 8,082 B.

Instructions of a call, 1.0.0 → option 4 (`scripts/perf-count.sh`, Node 24.21.0, Valgrind 3.26.0, eight placements): one value watched through two, 7,432 → 7,777 (+4.6 %); an order of twenty lines, 240,492 → 242,870 (+1.0 %); five hundred nodes side by side and five hundred in a chain, the same.

## Decision

Option 4.

- `flush` catches what stops the passes, then only assigns: the depth, then the report of the errors.
- The nodes of a pass stay in `left` until it ends, and the next one takes them with the queue. Nothing is put back.
- What a listener has seen is written after its error is kept. A listener whose error found no room is called again by the next pass, once more with the same value.
- The budgets become 1,100 B for `core-reactive`, 10,150 B for `form-array` and 8,220 B for `form-realistic`.
- `passes.test.ts` runs four small programs under every room 8 bytes apart, where the sweep of ADR 0070 took 16 and larger programs. It is red on 1.0.0.

## Consequences

The rule of ADR 0070 holds as it is written for users: a stack that runs out loses nothing. Only the fact it rested on changes, and with it one line of its option 4.

The new sweep does not see the third way, which depends on when V8 compiles a loop. The random programs see it, about once in a hundred processes.

No signature changes, and no error that a listener throws is told otherwise.

## To undo it

Revert the commit: `flush`, its budgets and its test go together.

## Review condition

A new red of the random programs of `passes.test.ts`.
