# ADR 0055 — The design document says what the code does

- Date: 2026-12-22
- Status: accepted (technical choice)

## Context

ARCHITECTURE.md is the reference for the design, and only a decision record changes it. A reading against the code found eight sentences that the code contradicts. Three belong to the shared contracts of §5 (cycles, mutations, positional arguments) and are corrected by [ADR 0052](0052-contracts-frozen-form-judged-later.md), proposed, which freezes those contracts. The five others describe a module, a test or a measure that has since been decided otherwise, or is not there yet:

| Where | What it said | What the code does | Checked by |
|---|---|---|---|
| §6 | `core` has ten subpaths, without `/issue` | `@yaltaan/core/issue` is exported since [ADR 0019](0019-issue-and-code-registry.md) | `exports` of `packages/core/package.json` |
| §7.8 | tests run on the native Temporal of five engines and on both polyfills | one pinned Node 26 and `temporal-polyfill` | `scripts/test262.sh`, step "test262" of the gate |
| §7.9, §6 | the limits of a read are options of `parse`: depth, keys, elements, issues | `parse(schema, input)` takes no option; two limits exist, constants: 1,000,000 elements and 1,000 issues | `packages/schema/src/index.ts`, [ADR 0032](0032-schema-package.md) |
| §8 | a ceiling of instantiations per public type; the number of generated paths is capped | a ceiling per usage of `bench/types/usages/`; the depth alone is capped | `bench/types/ceilings.tsv`, [ADR 0038](0038-typed-paths.md) |
| §9.1 | the form keeps the size of the design's hypothesis | raised from 7,000 to 8,100 B, and with lists from 8,200 to 9,300 then 10,000 B | [ADR 0046](0046-rules-in-the-form.md), [ADR 0047](0047-what-the-form-submits.md) |

## Options

1. **Do nothing.** The document is where a reader looks before the code: a promise of five engines or of a limit of depth reads as a guarantee. Rejected.
2. **Bring the code to the sentences now.** Limits of depth and of keys for schemas that are not recursive bound nothing; the runtimes and the second polyfill are work of their own, planned. Rejected here.
3. **Say what the code does, and name what is to come as such.** Kept.

## Decision

The five passages are rewritten. What is planned stays in the document, said to be so: the other engines come with the matrix of runtimes, `@js-temporal/polyfill` with its own run of test262, the limits of depth and of keys with the schemas that need them, and the four limits as options of a read.

One of the five can be held by the gate, and is: `scripts/check-dependency-graph.ts` refuses a subpath that a package exports and that the list of packages of §6 does not name. A subpath named before it exists passes, since the document may be ahead of the code. The check fails on the document as it stood, on `/issue`.

## Measurements

None: no code of a package changes.

## Consequences

- The design no longer promises more than what is tested.
- The other four sentences have no guard: a figure or a promise that changes in the code still asks its author to read the section it touches.

## Review condition

A sixth sentence found false: the reading is then done again on the whole document, not on the sentence.
