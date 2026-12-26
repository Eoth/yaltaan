# ADR 0082 — Promote `@yaltaan/core/string` to stable, with an import budget

- Date: 2026-12-26
- Status: accepted

## Context

The rules of `core/string` are written in [ADR 0028](0028-strings.md) and [ADR 0069](0069-latin-letters-and-a-lazy-search.md). It names no type of another module, so nothing holds its promotion back under [ADR 0081](0081-promote-result.md).

Going through the criteria of ARCHITECTURE.md §10.5 showed two that nothing covered. No import scenario read the module: its bytes could grow unseen, and `scripts/check-stable.ts` did not ask for one. And no benchmark said what `truncate`, which a list calls once a row, costs beside the platform.

## Options

1. **Promote it on what is there.** The module has its tests, its judge and its pages; the two criteria would stay a sentence.
2. **Give it a budget and a benchmark, and have the gate ask every promoted module for a budget.**
3. **Wait for a cut between words or slugs in other scripts.** Each can come as an option of these functions, in a minor version, so waiting protects nothing.

## Measurements

On 2026-12-26, Node 24.21.0, es-toolkit 1.53.2, after `bash scripts/build.sh`.

| Criterion of §10.5 | Proof for `core/string` |
|---|---|
| Contract tags | `node scripts/check-contract-tags.ts`: eight exports, five of them functions |
| Bundle budget | `node scripts/size-report.ts`: the whole module, 1,309 / 1,340 B brotli, esbuild / Rollup. `deburr`, `kebabCase` and `truncate` of es-toolkit: 1,001 / 1,016 B |
| Adversarial categories tested | `node scripts/check-adversarial.ts` on the records of the test run: five functions, none deferred |
| Property tests | `node --test packages/core/src/string/*.test.ts`: the laws of `packages/core/src/string`, `Intl.Segmenter` and the tables of Unicode as judges, es-toolkit on 1,000 drawn inputs |
| Planted faults | `node scripts/mutate.ts core/src/string`: 288 faults, 248 caught by a test, 27 by their cost, 13 equivalent, none missed |
| Benchmark | Below |
| Complete documentation | [English](../guide/en/string.md) and [French](../guide/fr/string.md), with what it does not do |
| Real case | `examples/recipes/read-display-name.ts`: reads the name of an account, refuses what it hides, gives its short form and its address |

`scripts/perf-count.sh --repeat --worktree 2 truncate`, instructions of one call, on texts the three sides cut at the same place:

| Text cut | `Intl.Segmenter` in a loop | es-toolkit, by code point | `truncate` before | `truncate` now |
|---|---:|---:|---:|---:|
| One title in French, at 30 | 48,697 | 1,755 | 13,439 | 7,702 |
| 200 titles, at 30 | 9,150,490 | 260,525 | 2,059,531 | 1,176,313 |
| An article in Chinese, at 100 | 217,923 | 203,590 | 327,898 | 184,114 |

es-toolkit is the cheapest because it does not look for graphemes. Our own walk handed each one over through a generator, which only `truncate` read: a function called for each end does the same work without it, 11 bytes lighter with esbuild and 2 with Rollup.

The review of the API weighed what an addition would change later. An option added to `truncate`, a second argument of `slugify` and a function of its own are minor versions. Three things are not: a new `HiddenKind`, since a caller may handle each of them; the spelling of a letter, since a slug is stored in addresses; and a letter added to the 68, for the same reason. What the runtime's version of Unicode decides, a grapheme, whitespace, a mark or a character drawn as nothing, is not ours to freeze, and the guide says so.

## Decision

Option 2. `core/string` is `@stable`, all eight exports. Its budget, `yaltaan/core-string`, is 1,500 B brotli, one and a half times what es-toolkit's three functions weigh, as [ADR 0010](0010-import-size-budgets.md) sets one. `scripts/check-stable.ts` also refuses a promoted module that no scenario of `bench/size/yaltaan/` reads. `bench/perf/scenarios/truncate.ts` keeps the comparison above.

## Consequences

From the first major version, a change of these eight exports, or of the slug of a text, is a major version. Until then nothing is published, and the tag can be taken back by a record.

A slug can still change with the runtime, where a later Unicode decomposes a character that an older one did not know. The check reads which module a scenario imports, not which functions: one left out of the scenario would go unweighed.

## Review condition

A use that cannot be written without an addition, a letter of a living language that is missing from the 68, or `Intl.Segmenter` fast enough for the walk by code unit to earn nothing.
