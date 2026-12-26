# ADR 0081 — Promote `@yaltaan/core/result` to stable, and judge each promotion

- Date: 2026-12-26
- Status: accepted

## Context

ARCHITECTURE.md §10.5 asks more of a `@stable` export than of an `@experimental` one, and the first major version holds stable modules only. [ADR 0052](0052-contracts-frozen-form-judged-later.md) froze the shape of `Result` without promoting it. The gate already refuses a stable export that defers an adversarial category. Nothing read the other criteria: a tag could change alone.

Every other module names a type of another one, `Path` or `Issue` first. `core/result` names its own three types only, so it can come first.

## Options

1. **Change the tags as each record is accepted.** Costs nothing, and the next promotion may forget a page, or half of a module.
2. **Promote every frozen contract at once.** `Issue` holds a `Path`, and which paths `Path<T>` lists is not frozen: one tag cannot say half of a type.
3. **A check in the gate, then one module at a time**, those that others name first.

## Measurements

On 2026-12-26, Node 24.21.0, after `bash scripts/build.sh`.

| Criterion of §10.5 | Proof for `core/result` |
|---|---|
| Contract tags | `node scripts/check-contract-tags.ts`: seven exports |
| Bundle budget | `node scripts/size-report.ts`: 122 / 121 B brotli, esbuild / Rollup, budget 150 B |
| Adversarial categories tested | `node scripts/check-adversarial.ts` on the records of the test run: four functions, none deferred |
| Property tests | `node --test packages/core/src/result/index.test.ts`: six laws, on any value fast-check draws; `node scripts/mutate.ts core/src/result` leaves no planted fault unseen |
| Benchmark | None: each function tests a boolean and builds one object of two fields at most, in O(1) |
| Complete documentation | [English](../guide/en/result.md) and [French](../guide/fr/result.md), with what it does not do |
| Real case | The pilot form (`examples/pilot/live.ts`), a recipe, and `temporal`, `schema` and `form`, which return it |

The review of the API weighed what an addition would change later. `andThen`, `mapErr` or `match` can be added in a minor version, since they are functions of their own. A name, the key `ok`, or a fallback that would be called rather than returned can only change in a major one: `mapResult` and `unwrapOr` keep the order value first, `fallback` is returned as it is, and a failure goes through `mapResult` without a copy.

## Decision

Option 3. `core/result` is `@stable`, all seven exports. `scripts/check-stable.ts` holds each module that has one stable export to this: every export of it stable; no type of an experimental subpath named by a declaration; an accepted record whose title promotes it; a page of the guide in each language that imports it and says what it does not do; an example that uses it, tests left out. The categories, the budgets, the growths and the examples keep their own checks.

The next ones follow the graph of what they name: `path`, then `issue`, then the modules that return them.

## Consequences

From the first major version, a change of these seven exports is a major version. Until then nothing is published, and the tag can be taken back by a record.

The check reads names: it does not judge whether the section on limits says what matters, nor follow a type that no subpath exports.

## Review condition

A use that cannot be written without an addition, or a module promoted under this check that has to break its contract within a minor version.
