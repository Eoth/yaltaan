# ADR 0085 — Promote `@yaltaan/core/issue` to stable

- Date: 2026-12-26
- Status: accepted

## Context

Schemas, rules, dates, patches and forms answer an expected failure by an `Issue`. [ADR 0019](0019-issue-and-code-registry.md) decided its shape and the registry of its codes, and [ADR 0052](0052-contracts-frozen-form-judged-later.md) froze the shape. It names `Path` and `KeySegment`, stable since [ADR 0084](0084-promote-path.md), so nothing holds it back.

## Options

1. **Promote the type `Issue` alone**, which the rest names. A module is promoted whole ([ADR 0081](0081-promote-result.md)).
2. **Wait for a second version of Standard Schema.** `StandardIssue` describes version 1, which stays as it is: another version would be another type.
3. **Promote the module as it is.**

## Measurements

On 2026-12-26, Node 24.21.0, after `bash scripts/build.sh`.

| Criterion of §10.5 | Proof for `core/issue` |
|---|---|
| Contract tags | `node scripts/check-contract-tags.ts`: nine exports, two of them functions |
| Bundle budget | `node scripts/size-report.ts`: both conversions, 487 / 498 B brotli, esbuild / Rollup, budget 550 B |
| Adversarial categories tested | `node scripts/check-adversarial.ts` on the records of the test run: two functions, none deferred |
| Property tests | `node --test packages/core/src/issue/*.test.ts`: laws on drawn paths and issues. `tests/interop/standard-schema.mjs`: the fields that `@yaltaan/form`, Angular Signal Forms and TanStack Form put in error from the issues of eight schemas ([ADR 0107](0107-standard-schema-in-form-engines.md)) |
| Planted faults | `node scripts/mutate.ts core/src/issue`: 101 faults, 99 caught by a test, 2 by their cost, none missed |
| Benchmark | None: a conversion runs once for each error shown, and `scripts/check-scales.ts` counts its growth |
| Complete documentation | [English](../guide/en/issue.md) and [French](../guide/fr/issue.md), with what it does not do, and a [registry of codes](../issue-codes/core.md) |
| Real case | Both pilot forms, a formatter of every code to copy, and every other package |

The review of the API weighed what an addition would change later. A member added to `Issue` is a major version, as ADR 0052 says, since a caller may build one. An option of `toStandardIssue` or a function of its own is a minor one. A code can be added by a minor version of the package that gives it; none is renamed nor removed without a major one, and the registry holds that. A third severity would be a major version: a form reads `warning` as what does not block, and anything else as what does.

## Decision

Option 3. `core/issue` is `@stable`, all nine exports.

## Consequences

From the first major version, a change of these nine exports is a major version. An application that lists every code, as the formatter of the recipes does, learns of a new one by its own test, not by the compiler: `code` is a `string`. Until the first publication, the tag can be taken back by a record.

## Review condition

A version of Standard Schema that changes its issue; an engine that needs more of an issue than its message and its path.
