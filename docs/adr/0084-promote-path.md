# ADR 0084 — Promote `@yaltaan/core/path` to stable, its typed paths as the table says them

- Date: 2026-12-26
- Status: accepted

## Context

`Issue`, the functions of `core/object`, patches, rules and forms all name `Path`: none can be promoted before it ([ADR 0081](0081-promote-result.md)). Its values and its text form have not changed since [ADR 0052](0052-contracts-frozen-form-judged-later.md) froze them. The types that check a path came last ([ADR 0038](0038-typed-paths.md), [ADR 0065](0065-check-a-path-along-itself.md)), and one question was left: may a minor version let `Path<T>` list more paths, the day a function enters a container it does not enter today, a `Map` for instance?

## Options

1. **A minor version may accept more, never less.** Leaves the library free to grow. But a list of paths is read as much as it is written: a `Record<…>` or a `switch` over the paths of a model that was complete no longer compiles, and an `@ts-expect-error` over a refused path becomes an error. It would also say less than ADR 0052, which makes any change of a shared contract a major version.
2. **The table of ADR 0065 is the contract, both ways.** What a segment enters, what is found there and what may be written there change in a major version only.
3. **Promote the values and leave the types experimental.** Half a module, which ADR 0081 refuses: `parsePath` returns a `Path`.

## Measurements

On 2026-12-26, Node 24.21.0, TypeScript 7.0.2 and 6.0.3, after `bash scripts/build.sh`.

| Criterion of §10.5 | Proof for `core/path` |
|---|---|
| Contract tags | `node scripts/check-contract-tags.ts`: twelve exports, three of them functions |
| Bundle budget | `node scripts/size-report.ts`: `parsePath`, 639 / 637 B brotli, esbuild / Rollup, budget 750 B |
| Cost of the types | `node scripts/type-cost.ts`: the usages `path` and `access` under their ceilings, with both compilers |
| Adversarial categories tested | `node scripts/check-adversarial.ts` on the records of the test run: three functions, none deferred |
| Property tests | `node --test packages/core/src/path/*.test.ts`: any path written is read back the same, any text is read or refused with its place, es-toolkit on drawn texts. `tests/types/paths.ts`: 3,690 cases of the table, against the functions and both compilers |
| Planted faults | `node scripts/mutate.ts core/src/path`: 159 faults, 146 caught by a test, 10 by their cost, 3 equivalent, none missed |
| Benchmark | Below |
| Complete documentation | [English](../guide/en/path.md) and [French](../guide/fr/path.md), with what it does not do |
| Real case | The pilot form (`examples/pilot/live.ts`), and `useField` of `@yaltaan/react`, which takes a `ValidPath` |

`scripts/perf-count.sh --repeat --worktree 2 parse-path`, instructions of one call:

| Text read | A regular expression | es-toolkit | `parsePath` |
|---|---:|---:|---:|
| `lines[2].price.amount` | 3,369 | 4,646 | 4,955 |
| 200 names of fields | 601,063 | 835,894 | 922,104 |
| 64 segments, the default limit | 37,816 | 76,499 | 87,828 |

Bounding the text, refusing what the grammar does not hold and telling an index from a key costs 7 to 15 % more than es-toolkit, which does none of the three, and 1.5 to 2.3 times a regular expression that takes any text: 1,600 instructions for one name.

## Decision

Option 2. `core/path` is `@stable`, all its exports.

- The grammar of the text form, its two limits by default, the codes and their parameters are part of the contract.
- So is the table of ADR 0065. Where the types and the functions disagree on a value, that is a fault, and a patch corrects it: the function says what is right, unless the table does.
- `Path<T>` keeps its depth of 6 by default. The names that TypeScript prints in an error (`EndOfPath`, `incomplete`) and the count of its instantiations are not part of the contract.

## Consequences

A function that enters a new container before a major version does it under another name, or for a path that is not typed, which is taken as it is. Loosening this rule later costs nothing; tightening the other one would have broken users.

The types that check a path along itself are recent: the judge that draws models and paths stands for the years they do not have. Until the first major version nothing is published, and the tag can be taken back by a record.

## Review condition

A container of the platform that applications keep in their models and that no path enters, asked for by a real use; a case where the types and the functions disagree, found outside the judge.
