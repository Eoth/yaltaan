# ADR 0093 — Limit one schema read

- Date: 2026-12-26
- Status: accepted

## Context

The schema knows a field's constraints. Only its caller knows the resources available to read a request. Even a shallow schema can copy a shared list many times. A proxy can return something other than a number for an array length. A getter can throw any value, including another proxy.

## Options

1. **Native, or do nothing.** Leave the constants in ADRs 0032, 0090 and 0091. A schema can override the array safety limit and repeated work outside lazy schemas and alternatives has no bound.
2. **Read past a field's maximum up to a separate safety limit.** On four discounts with a maximum of three, valibot 1.5.0 reports both the first discount of 60 over 50 and the extra item. Even one item over the maximum could require visiting a million items. This would also run getters and callbacks that callers expect to skip.
3. **Keep the structural refusal and give each read its own limits.** The field's bound and the read's bound both apply. Bound repeated work across the whole read.

## Measurements

On 2026-12-26, Node 24.21.0 x64, before and after the change. With `node --expose-gc --input-type=module`, warm each read twice, collect, then subtract `process.memoryUsage().heapUsed` just before the read from the same counter just after. The input and schema are already built. These are heap deltas including temporary storage, sensitive to collection. With Callgrind 3.26.0 use `countMarked` from `scripts/lib/marked-count.ts` with the interpreter flags of `node scripts/check-scales.ts --table schema`, two warmups and the least of three counts of one parse. Count smaller samples of the two widest successes.

| Read | Heap delta in bytes, before → after | Instructions, before → after | Counted size |
|---|---:|---:|---:|
| 63 objects with one next field around null, 64 active lazy calls | 10,600 → 31,512 | 549,918 → 693,898 | 64 |
| Record of 10,000 integers under k0 through k9999 | 1,388,352 → 1,579,064 | 12,261,465 → 11,887,432 | 2,000 |
| Array of one million ones | 32,119,528 → 32,771,816 | 4,735,340 → 4,680,657 | 2,000 |
| Array of strings given 1,001 numbers | 381,088 → 197,248 | 3,900,264 → 4,263,882 | 1,001 |

Reading a valid email and password with the login pattern took 12,506 → 17,514 instructions. The per-read checks and building objects without inherited setters cost most in proportion on short reads. With `node scripts/size-report.ts`, Brotli bytes for the login were 1,406 → 1,365 with esbuild and 1,403 → 1,325 with Rollup. Schema paths already consist solely of strings and indexes and can go straight into Standard Schema issues. Keeping that path and checking the formatter only when one is supplied saves code.

With `node --input-type=module`, read a cyclic object whose next field uses the same lazy object schema. Trying powers of two as the depth bound reached the limit up to 2,048. At 4,096 the engine ran out of stack after 4,037 levels. Cap configuration at 256 for headroom even with additional wrappers.

Keep these defaults. The key ceiling already permits over a megabyte of allocation. A million dense numbers cost tens of megabytes, so a field bound must never lift the safety limit. The issue ceiling bounds the number of paths. A single segment or a list of expected values can still be arbitrarily large. The depth ceiling leaves headroom for recursion (ADR 0091).

On 2026-12-26 under Node 24.21.0, `node --test packages/schema/src/work.test.ts packages/schema/src/limits.test.ts` checks a read of 600,000 numbers through an array of a string-or-number union. Reserving 600,000 slots leaves 400,000 trials. The first refused trial gives exactly one `schema.too_complex` at index 200,000. The generated checks reserve a known prefix in a failed trial and count observed visits independently with proxies and wrapped readers.

On 2026-12-26 with Node 24.21.0, compare the three Yaltaan variants of `bench/perf/scenarios/login.ts` with the runner of `node scripts/perf-count.ts`, using prepared trees. Adding a parallel array of schemas alone to the previous reader saved 3.43%, 3.40% and 0.15% of instructions per call, with the same direction in all eight placements. With the new checks, looking up each name in a frozen table without a prototype cost 1.82% and 1.77% more on the first two variants at the first placement. The interpreter alone had predicted a saving.

An intermediate implementation used one list of name and schema pairs and derived the frozen public fields from it. With `node scripts/size-report.ts`, that took 1,401 and 1,363 Brotli bytes for the login and 9,985 and 9,990 for the array form, in esbuild and Rollup order. The parallel arrays with the same checks took 1,421 and 1,386, then 10,007 and 10,017 bytes. Both form bundles exceeded their 10,000-byte budget.

The pairs at the first placement gave 5,637.6 → 5,569.5 instructions per call on the small login, 563,471.8 → 556,088.0 on the realistic batch and 22,476,566.8 → 22,451,802.8 on the pathological one. The last difference is close to the 0.1% threshold. A single placement cannot establish its direction across layouts.

The current reader walks the declared names and looks up each schema in the frozen field table. For a stripping object with at most eight fields it starts from a spread of that table. Otherwise it fills a fresh object with a null prototype before giving it the ordinary prototype. Both paths avoid inherited setters.

On 2026-12-26 under Node 24.21.0, `node scripts/size-report.ts` measured 1,410 and 1,335 Brotli bytes for the login, 10,000 and 9,983 for the array form and 7,988 and 7,960 for the realistic form. With Callgrind 3.26.0, compare the reader before the pattern debit and schema check with this one using `node scripts/perf-count.ts` on prepared trees filtered to `^login yaltaan/`. The schema check runs on each parse and the work check runs even for a short match. The field loop also changed. The combined changes cost 1.084% and 2.207% more instructions for the small login and the realistic batch. The hostile batch took 0.219% fewer. All eight placements agreed on each direction.

On 2026-12-26 under Node 24.21.0, run `node --input-type=module` with a RegExp subclass counting calls and code units passed to `test`. Give two alternatives different literal tags, an optional recursive child and an optional text. Nest 16 wrong tags above a final wrong tag and 10,000 letters. Without a debit for matching, a 10,291-byte request made 111,106 calls on 1,111,060,000 code units. Charging one unit per full block of 64 reduced this to 6,060 calls on 60,600,000 code units.

On 2026-12-26 with Node 24.21.0, `node --test packages/schema/src/{codec,limits,work}.test.ts` checks both orders of reported lengths. Merging two dense arrays of length two returned by transformations spends eight units including the two parts, up from six. A comparison at depth 64 reads neither length. A failed trial with one million places opposite an invalid length exhausts the default budget in both orders.

## Decision

Option 3. These inclusive limits belong to `parse`. Standard Schema uses the defaults. Node checks the counts against property access and native collection sizes. The differential tests use valibot on the common domain.

| Option | Default | What is counted | On excess |
|---|---:|---|---|
| `maxDepth` | 64 | Path segments before entering a container, and separately active lazy calls, even at one path. Merging uses the same path. | `schema.too_deep` |
| `maxKeys` | 10,000 | Declared fields and each list of own keys, separately. A stripping object never enumerates the input. | `schema.too_large` |
| `maxElements` | 1,000,000 | Each array, tuple, map or set, including arrays during merging. A pair counts once. | `schema.too_large` |
| `maxIssues` | 1,000 | Reported issues. Provisional failures are discarded with their trial. | Append `schema.too_many_issues` once at the root and stop. |

Limits are non-negative safe integers with depth capped at 256. A nonempty map needs two path segments per entry. Invalid configuration is a TypeError. Zero issues still permits the overflow notice. With `abortEarly` stop at the first report. An array over either maximum gets the tighter maximum and no element is read, even for an excess of one. A tuple also requires exact arity.

A missing or asynchronous schema passed to the synchronous reader is a programming error. Throw TypeError before reading input.

Reserve every batch before visiting its slots. Include the discriminator, every declared field, each collection entry, lazy call, union trial, intersection part and merge slot. Before each pattern test charge one extra unit per complete block of 64 UTF-16 code units. Shorter remainders are covered by the visit itself. This bounds repeated scans without charging another slot for a short field. A skipped test costs nothing. Native enumeration is indivisible. Debit every own name as soon as the list is available, even hidden, symbolic or excessive names, before inspecting any descriptor or value. Count all of these against one work budget, at least one million and raised with either width limit. Never refund a failed trial. Exhaustion stops the read with one `schema.too_complex` at the attempted step, through all unions. Discard provisional failures and keep earlier committed issues, subject to the issue limit. An array spends its announced length even if it exceeds the field limit. If width and work fail together, report the local maximum. Input access that throws stops the read with `schema.unreadable` without inspecting the exception. Application callbacks still propagate their own exceptions.

For two distinct arrays in a comparison or merge, check depth before consulting either length. Reserve the larger valid length once, even on a mismatch or when only one length is valid. The order of the arrays cannot affect the charge. A merge also pays for the actual key lists it inspects to establish density. Node judges both orders against the number of slots left for a later alternative.

## Consequences

Bound incoming bytes and outgoing messages separately. A path segment or a list of options shared in memory is repeated for every issue on the wire. The application still controls the cost of each match, callback and schema construction. In particular a failed alternative can run the same refinement or transformation many times. JavaScript cannot interrupt a getter or proxy trap. Native enumeration can materialize all names before the reader knows their number. The key limit bounds the values read and copied, and cannot bound that first enumeration. Use plain data at a trust boundary.

## Review condition

A real form needs more than these limits, an engine cannot sustain this recursion depth, or user testing shows that reporting both discount issues warrants an explicit alternative to structural refusal.
