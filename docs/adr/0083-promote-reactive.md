# ADR 0083 — Promote `@yaltaan/core/reactive` to stable

- Date: 2026-12-26
- Status: accepted

## Context

The reactive graph is decided by [ADR 0041](0041-reactive-node.md), [ADR 0042](0042-reactive-guards.md), [ADR 0044](0044-form-arrays.md) for `rewire`, and [ADR 0070](0070-what-a-pass-owes.md). [ADR 0052](0052-contracts-frozen-form-judged-later.md) froze `ReadableNode`. The module names no type of another one, and the form and the bridges to Angular and React stand on it: they cannot be promoted before it.

## Options

1. **Promote `ReadableNode` alone**, since the packages above name it more than the rest. A module is promoted whole ([ADR 0081](0081-promote-result.md)): its users would otherwise read two promises.
2. **Wait for TC39 Signals.** Still at stage 1. A graph built on it would have to keep these functions, or be another module.
3. **Promote the module as it is.**

## Measurements

On 2026-12-26, Node 24.21.0, `@preact/signals-core` 1.14.5, after `bash scripts/build.sh`.

| Criterion of §10.5 | Proof for `core/reactive` |
|---|---|
| Contract tags | `node scripts/check-contract-tags.ts`: seven exports |
| Bundle budget | `node scripts/size-report.ts`: 997 / 998 B brotli, esbuild / Rollup, budget 1,000 B |
| Adversarial categories tested | `node scripts/check-adversarial.ts` on the records of the test run: `createGraph` and `rewire`, none deferred |
| Property tests | `node --test packages/core/src/reactive/*.test.ts`: 2,000 random programs against a naive evaluation of the whole graph, 1,000 more against a second graph written to be read, and preact on 1,000 others, 788 of them comparable |
| Planted faults | `node scripts/mutate.ts core/src/reactive`: 274 faults, 266 caught by a test, 6 by their cost, 2 equivalent, none missed |
| Benchmark | Below |
| Complete documentation | [English](../guide/en/reactive.md) and [French](../guide/fr/reactive.md), with what it does not do |
| Real case | `examples/recipes/live-order.ts`: an order whose lines come and go. `@yaltaan/form` and both bridges, and the pilot forms through them |

`scripts/perf-count.sh --repeat --worktree 2 reactive`, instructions of one call:

| Values followed by a screen | Everything computed again | preact | `createGraph` |
|---|---:|---:|---:|
| One value and the one derived from it | 4,649 | 4,094 | 7,432 |
| An order of 20 lines and its total | 161,209 | 347,369 | 240,428 |
| 500 values derived from one, beside a chain of 500 | 909,997 | 2,659,751 | 2,976,264 |

On a graph this small, computing everything again by hand is the cheapest: what the graph brings is that no caller has to know what depends on what, and that a listener runs only when its value changed. Against preact it does 31 % less work on the order, 12 % more on the widest graph and 82 % more on the smallest.

The review of the API weighed what an addition would change later. `createGraph` alone builds a `Graph` and a `SourceNode`: a method added to either, or an option to `NodeOptions`, is a minor version. `ReadableNode` is what others implement and pass around: any member added to it is a major one, as ADR 0052 says. The order in which listeners run, the 100 passes, and the moment a listener runs, before `set` returns, are part of the contract.

## Decision

Option 3. `core/reactive` is `@stable`, all seven exports.

## Consequences

From the first major version, a change of these seven exports, or of the order and the moment of notifications, is a major version. Until then nothing is published, and the tag can be taken back by a record.

The budget leaves 2 B: a method added to `Graph` will need a record of its own. The number of values derived one from the other, about 4,600 on a first read, is the runtime's to change, not ours to promise.

## Review condition

TC39 Signals at stage 3; a use that needs a listener to run later than `set`; a module promoted under this record that has to break its contract within a minor version.
