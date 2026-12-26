# ADR 0132 — Promote `@yaltaan/vue` to stable

- Date: 2026-12-26
- Status: accepted

## Context

The [scope table of ADR 0117](0117-vue-bridge.md#decision) gives the graph authority over equality and Vue authority over disposal. Vue 3.5.44 is both the first peer version and the version whose declarations and runtime are installed. Vue's server renderer does not unmount the application after rendering.

## Options

1. **Use Vue alone.** A shallow ref works for state created by Vue. Copying an external node into one also needs an initial read, an error policy, a subscription and a cleanup.
2. **Keep one custom ref per node and scope.** Give the user a direct read including intermediate batch values and thrown errors. Use the same disposal rules in a component and in an explicit effect scope.

## Measurements

On 2026-12-26 with Node 24.21.0 and Vue 3.5.44, after `bash scripts/build.sh`. Brotli bytes give esbuild first and Rollup second. For the adversarial counts, run the tests below with `YALTAAN_ADVERSARIAL_RECORDS=1` and `--test-reporter=@yaltaan/testing/reporter`, then apply `judgeAdversarial` from `scripts/check-adversarial.ts` to this package's exports and records. The skips are categories with reasons. `scripts/mutate.ts` covers the packages without a framework. Each manual fault below was run separately with the corresponding test.

| Criterion of §10.5 | Command and result |
|---|---|
| API and contracts | `node scripts/check-contract-tags.ts --update` covers 1 export here. `npx tsc -p packages/vue/tsconfig.json` and `node_modules/.bin/tsc6 -p packages/vue/tsconfig.json` pass under 7.0.2 and 6.0.3 |
| Nominal and boundary tests | `node --test packages/vue/src/*.test.ts` gives 89 passed, 1 skipped, 0 failed on the lowest supported version |
| Bundle budget | `node scripts/size-report.ts` gives `yaltaan/vue-adapter` 245 / 246 → 280 / 280 B, budget 400 B |
| Adversarial declarations and tests | 6 records, 5 tested, 1 inapplicable, 0 deferred |
| Properties and planted faults | fast-check compares notifications with Vue's shallowRef for plain and reactive sources, including NaN and signed zero. The tests reject missing disposal, missing writes, a server subscription and missing tracking |
| Benchmark | `node scripts/check-scales.ts --table '@yaltaan/vue '` gives two linear growths. For 128, 256 and 512 dependencies, the deep graph costs 311,198 / 606,663 / 1,197,255 instructions, the wide one 308,681 / 601,289 / 1,186,505. Each costs 2,021 more instructions at every size with the read-only wrapper |
| Documentation | `node scripts/check-doc-examples.ts` checks 317 examples across both languages with 960 results and compiles 11 Angular examples. [English](../guide/en/vue.md) and [French](../guide/fr/vue.md) cover limits |
| Real case | `node --test packages/vue/src/departure-board.test.ts` passes. Without track in the built getter, fast-check reduces the lost update to one batch assigning platform 1 |
| API review | `node scripts/check-stable.ts` reports no problem for this package. The decision below covers its only export |

Before the read-only wrapper, `node scripts/check-engines.ts --only 'packages/vue/src/index.test.ts' chromium` gives the same results as Node in en-US with UTC and tr-TR with America/St_Johns. Chromium 161.0.8219.4 passes 84 tests with one inapplicable category in each environment.

With `countMarked` and the interpreter flags of `scripts/check-scales.ts`, read .value on a node returning 42 with a no-op subscription, outside an effect. After four warmups, take the minimum of three reads. A bare custom ref costs 1,955 instructions but gives false for isReadonly. A shallowReadonly proxy costs 4,516 and warns on assignment. A getter ref from toRef costs 2,517, reports true and keeps the TypeError on assignment in strict mode. Removing the scope guard loses the diagnostic. Injecting unconditionally warns in a standalone scope. Both changes fail the tests.

## Decision

Choose 2. Keep the one argument and the name nodeRef. For a source using Object.is and a synchronous observer outside the batch, the law is the sequence of notifications obtained by writing the last value of each graph batch to a Vue shallow ref. An empty batch sends nothing. A custom source comparator belongs to the graph. Every direct read tracks before calling get. It returns the same reference or throws the same value. Every assignment calls set, even when the value compares equal. A setter must accept every possible read value to expose a writable ref. Keep the conservative unknown result for overloaded getters. A node without a setter gives a read-only getter ref through toRef. Vue's isReadonly must agree with a read-only computed ref and a read must preserve the identity of the value.

Creation outside an active scope fails with TypeError. In server setup open no subscription. Otherwise open one and release it on disposal, even when the scope stops during subscription. Vue's own rules apply if an earlier cleanup throws. The bridge produces no issues, paths or collections of results.

## Consequences

Changing the node requires a new binding. A direct read after disposal still reads the source. Reading in a batch can leave a cached computation stale. Server and client need distinct applications. A change to these rules or to writability would require a major version after publication.

## Review condition

Reconsider if Vue changes custom ref tracking, server context or scope cleanup, or a changing source requires a different lifetime.
