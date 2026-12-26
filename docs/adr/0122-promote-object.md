# ADR 0122 — Promote `@yaltaan/core/object` to stable

- Date: 2026-12-26
- Status: accepted

## Context

The module names the stable types of `core/path` and `core/issue` (ADR 0084 and ADR 0085). Before the review required by [ADR 0081](0081-promote-result.md), a keyed lookup could read a matching getter twice and a copy could lack fields its type required. This decision refines the result types of [ADR 0021](0021-field-masks.md) and the keyed step of [ADR 0023](0023-access-and-update-by-path.md). The path types of [ADR 0065](0065-check-a-path-along-itself.md) stand.

## Options

1. **Use native operations.** Destructuring works for fixed fields. Neither destructuring nor `structuredClone` supplies a typed path that can address a moving row.
2. **Make every copy partial.** That loses the evidence of a literal mask and asks for a presence check even where the field is certain.
3. **Track uncertainty at the field and promote the module.** The compiler distributes over the choices of the mask. A keyed search carries the value it compared.

## Measurements

On 2026-12-26 with Node 24.21.0 and es-toolkit 1.53.2, after `bash scripts/build.sh`. Brotli figures give esbuild first and Rollup second. The adversarial verdict uses `judgeAdversarial` from `scripts/check-adversarial.ts` on this subpath and the records of its tests. The skips below are categories with reasons.

| Criterion of §10.5 | Command and result |
|---|---|
| API and contracts | `node scripts/check-contract-tags.ts` covers 28 exports here, 12 callable. `npx tsc -b` and `node node_modules/@typescript/typescript6/bin/tsc6 --noEmit` pass under 7.0.2 and 6.0.3 |
| Nominal and boundary tests | `node --test packages/core/src/object/*.test.ts` gives 892 passed, 21 skipped, 0 failed |
| Bundle budget | `node scripts/size-report.ts` gives `yaltaan/core-object` 1,909 / 1,907 B before the final review and 1,899 / 1,907 B after, budget 2,100 B |
| Adversarial declarations and tests | `YALTAAN_ADVERSARIAL_RECORDS=1 node --test --test-reporter=@yaltaan/testing/reporter packages/core/src/object/*.test.ts` gives 12 × 6 records, 51 tested, 21 inapplicable, 0 deferred |
| Properties and planted faults | The same tests check mask idempotence, path round trips, sharing, associative merges of like shapes and es-toolkit comparisons. `node scripts/mutate.ts --lines core/src/object/` reports 485 faults, 462 caught by a test, 16 by cost, 7 equivalents and 0 missed |
| Benchmark | `node --test --test-name-pattern='access.ts\|omit.ts' bench/perf/scenarios.test.ts` checks three datasets and matching answers for each scenario. `node scripts/check-scales.ts 'core/object '` confirms 29 growths. See the counts below |
| Documentation | `node scripts/check-doc-examples.ts` checks 309 examples and 912 results across both languages. Both pages on selection give the limits |
| Real case | `node --test examples/recipes/packing-slip.test.ts` passes one test. With a planted fault, returning the input exposed customer and cost fields |
| API review | The `judgeStable` check in `scripts/check-stable.ts` accepts 11 of 21 subpaths with this record, those of `core/path` and `core/issue` included |

The whole import has a 2,100 B ceiling. The es-toolkit/compat operations for nested paths, field selection and merging weigh 4,640 / 4,658 B. They include mutable writes and no direct equivalent of `redact`. The existing `omit` budget stays at 600 B, with 562 / 553 B measured both before and after.

Run [Counting a scenario](0120-promote-number.md#counting-a-scenario) with `omit` as the argument. Each call drops two keys per record or a hundred keys on the wide object. The implementation of `omit` is unchanged. A flat key list suffices for these inputs. The mask can also select within each element of a nested array, which this comparison does not exercise.

| Input | N | Object.entries, filter and fromEntries | es-toolkit omit | Mask |
|---|---:|---:|---:|---:|
| One record | 5,000 | 26,152 | 6,148 | 24,779 |
| 100 records | 10 | 2,074,320 | 577,154 | 2,328,231 |
| 1,000 keys | 10 | 4,645,226 to 6,191,109 | 2,946,580 | 2,878,353 |

One call after a single warm-up gave an impossible −9,398,186 instructions for the native wide round trip. Even ten calls after five warm-ups gave the spread shown above. Running only `native/pathological` with 32 warm-ups and N = 100 gave 6,032,914 and 6,197,731. Both repeats support the same choice. For a short list of keys on one level, es-toolkit wins on the small records. On the wide object a mask avoids searching a hundred keys for every entry.

### Comparing types with copies

`node --test tests/types/copies.test.ts` draws orders and masks with fast-check, runs the seven operations on Node and writes the actual own fields into a TypeScript program. Each copy must be assignable to the inferred return type. The program also requires a field selected in every alternative and refuses to treat an uncertain field as certain. Each compiler checks the program with `exactOptionalPropertyTypes` on and off. Node supplies the identities kept by the operations for each native type. The compiler must end a mask there and leave out the base fields when that value replaces a record. A plain record with a buffer, byte offset and byte length still loses its symbol in a copy by default. Both compilers rejected 312 lines of the first table with the old declarations. Further probes found three discrepancies with an index signature and a union of records. A string index signature permits an empty mask. A union may have no common keys at all.

The calls in `tests/types/copy-calls.ts` compile against both the original experimental declarations and the promoted ones under both compilers. The intervening signature failed with TS2558 for two type arguments, TS2344 for an explicit replacement type and TS2578 for an accepted typo. Treating every optional replacement as absent fails the assignment from the actual copy with a replacement of 12.

All 33 instantiation counts from `runTypeCost(process.cwd(), { works: false })` in `scripts/type-cost.ts` are unchanged. The `access` usage adds 28,366 instantiations with TypeScript 7 and 17,534 with 6 under exact optional properties, below 28,500 and 19,300. The earlier measurement of compiler work under TypeScript 7 was 7.75 reference files against a ceiling of 9.8. That usage exercises paths. To measure the copies separately, compile the following as a module with each build and each compiler, keeping all three groups of exports together. Use `tsc --ignoreConfig --skipLibCheck --noEmit --strict --exactOptionalPropertyTypes --noUncheckedIndexedAccess --module nodenext --target es2023 --lib es2023 --extendedDiagnostics` and subtract the count with the export statements removed.

```ts
import { type Mask, pick, omit, redact, merge, defaults, mapKeys, mapValues } from '@yaltaan/core/object';

const tag = Symbol();
interface Row {
  id: number;
  cost: number;
  [tag]: string;
}
interface Order {
  id: number;
  lines: Row[];
  item: Row;
  [tag]: number;
}
declare const value: Order, wide: Mask<Order>;
const literal = { id: true, lines: { id: true }, item: { cost: true } } as const;

export const kept = pick(value, literal).lines[0]?.id;
export const rest = omit(value, literal).item.id;
export const hidden = redact(value, literal).item.cost;

export const chosen = pick(value, wide).id;
export const other = omit(value, wide).id;
export const masked = redact(value, wide).id;

export const a = merge(value, value, { arrays: 'replace' })[tag];
export const b = defaults(value, value)[tag];
export const c = mapKeys(value, k => k)[tag];
export const e = mapValues(value, () => 1)[tag];
```

| Compiler | Full program before → after | Without calls | Difference |
|---|---:|---:|---:|
| TypeScript 7 | 7,624 → 6,648 | 15 → 26 | 7,609 → 6,622 |
| TypeScript 6 | 7,624 → 6,705 | 15 → 51 | 7,609 → 6,654 |

The wider list of native types costs 25 instantiations with TypeScript 6 in the model alone, and looking through arrays 11 with either. Removing the rest tuple from calls to `redact` saves more than that in the full program.

### Reading once

`node --test --test-name-pattern='very element' packages/core/src/object/access.test.ts` failed for all five operations before the change. A getter that fails on a second read detects a repeated search or a repeated read during the copy. A write starts its array copy during the search and reuses the values before the match. The walk now stores the container, key and value together. It needs one stack on writes and no wrapper for each replacement.

The final review compares the version with a separate creation branch against one that looks up each step in an empty record or array once creation starts. The walk stores the slot at its path index. A new container needs only its key. Defining the field directly avoids calling an inherited setter. The test for removal compares the copy with `toSpliced` on the shortened array and a proxy counts two length reads, one to locate the slot and one to copy.

Using `bundleScenario` and `measure` from the size report with the export list restricted to each row gives the following brotli counts in bytes.

| Import | Before | After |
|---|---:|---:|
| get | 570 / 578 | 570 / 578 |
| set | 1,185 / 1,161 | 1,171 / 1,161 |
| All five path operations | 1,288 / 1,287 | 1,278 / 1,277 |

The same `countMarked` method with `node --jitless` and 32 warm-up calls gives the following instructions per call for the two versions of the walk. Each cell takes the smaller of two differences. The first five paths start at `{ lines: [{ id: 1, n: 1 }, { id: 2, n: 3 }] }`, the last two at `[1, 2]` and an array of the integers 0 through 999. Each call receives `{ keyOf: row => row.id }`. The value for `set` is 9 and the callback for `update` is `n => n + 1`.

| Path | N | set | update | remove |
|---|---:|---:|---:|---:|
| `[]` | 200 | 2,915 → 2,915 | 3,420 → 3,420 | 3,533 → 3,533 |
| `['lines']` | 200 | 11,454 → 11,282 | 14,000 → 13,828 | 10,764 → 10,592 |
| `['lines', 1, 'n']` | 200 | 26,201 → 25,819 | 26,070 → 25,688 | 25,410 → 25,028 |
| `['lines', { key: 2 }, 'n']` | 200 | 27,603 → 27,221 | 27,461 → 27,075 | 26,831 → 26,449 |
| `['lines', 3]` | 200 | 9,250 → 9,099 | 8,953 → 8,794 | 8,805 → 8,655 |
| `[1]` on two elements | 200 | 8,635 → 8,519 | 8,489 → 8,373 | 8,412 → 8,292 |
| `[1]` on 1,000 elements | 20 | 491,715 → 491,599 | 491,620 → 491,505 | 491,493 → 491,377 |

### API review

- Keep `pick(value, mask, options?)`, `omit` and `redact` in that order. A literal mask follows each array element. On records an empty mask picks nothing and drops or replaces nothing. Pick visits mask keys, the others visit source keys, with the platform's enumeration order for the output. Preserve holes and unvisited references, and the difference between an omitted replacement (`'***'`) and a supplied `undefined`. A symbol requires opt-in. The [Remeda](https://remedajs.com/docs/#pick) and es-toolkit key lists are easier for a flat record. A mask avoids a list of strings to traverse the rows of an order.
- Keep `merge(base, overrides, { arrays })` explicit about `replace` versus `concat`. [Lodash merge](https://lodash.com/docs/4.18.1#merge) mutates the destination and merges array positions. Remeda offers `mergeDeep` without this choice. `defaults(value, fallback, options?)` fills absent and undefined values, leaving null alone. `mapValues` passes value then key, `mapKeys` key then value. The latter keeps the last collision, so the partial record is deliberate. Empty records give empty maps of fields. No implicit traversal of class instances. Wrong options and invalid masks raise TypeError with the offending option or entry. Preserve thrown getter errors.
- Keep `get(value, path, options?)` and `has` distinct. An empty path finds the root even when it holds undefined. A missing field is a failure of `get`, unlike a fallback read. `set` and `update` put the new value or callback third. Both can replace the root. `remove` on the root fails at index zero and on an array splices the element. Keep the identity on an unchanged write and copy only ancestors. Unlike [lodash set](https://lodash.com/docs/4.18.1#set), adding a last field or appending is distinct from creating intermediate containers. Creation requires `object` or `array-if-numeric`. No holes are created. A keyed step requires `keyOf` and selects the first SameValueZero match.
- Preserve the `AccessIssue` codes `path.missing` and `path.not_traversable`, and the additional `path.forbidden_segment` in `WriteIssue`. The supplied path and failing index carry the detail. Keep error classes and argument names for programmer mistakes. A message such as `TypeError: keyOf: missing` should identify what is missing. Do not branch on its wording. A string path belongs at the parsing boundary. A runtime path still needs a caller to vouch for a write, as does removal of a required field. Tightening `remove` would reopen ADR 0065.

## Decision

Choose 3. All 28 exports of `@yaltaan/core/object` are stable. A copy of plain data must accept every shape produced by the operation. For each own enumerable field present in a record, apply the following table independently at every visited level, through each array element.

| Mask entry | pick | omit | redact |
|---|---|---|---|
| absent or undefined | absent | original | original |
| true | original | absent | replacement |
| nested mask | pick inside | omit inside | redact inside |
| several possibilities | union of the possible values, optional if it can be absent | same | same |

An absent source field stays absent. A copied symbol key is optional even with `symbols: true`, so the type works with any options object. A branch kept whole keeps its type. The same symbol rule applies when merging two records, filling defaults or mapping values. A field optional on both sides of `defaults` can still be absent. Every key returned by `mapKeys` is already optional. On a union of records the callbacks of both mapping functions receive the keys and values of every member, including keys specific to one member.

A keyed step in any of the five path operations uses the first matching element itself. A getter that returns a different element each time cannot change the result after the comparison.

A type may refer to itself. A mask looks through the arrays of a type once each, however they nest, so that a value of the usual recursive JSON type, a list that holds lists of itself included, takes a mask and gives a copy assignable to the same type. Before that, both compilers gave up on such a type (TS2589), and `redact` could not clean a payload typed as JSON. For the same reason a dictionary stays a dictionary in the type of a copy, where its entries became optional: what the compiler says of a key that may be missing is what it says of the dictionary given, by `noUncheckedIndexedAccess`.

Keep the explicit type arguments of all seven copy functions. All overloads of `redact` describe the same call. A required replacement gives its own type. For a union of options, check each alternative for the presence of the field. When the option or its field can be absent, include the default marker too. The compiler checks fresh options for excess keys.

For ES2023 data the closed list of leaves covers functions, dates, regular expressions, maps and sets (including read-only and weak collections), weak references, finalization registries, promises, both array buffers, DataView and every typed array. The prototype decides at run time. A tag or the three fields shared by binary views do not identify a native object.

Validate each new step as a lookup in the corresponding empty container. A keyed step needs a selector even when no element could match. An invalid index fails at that step before the update callback. When a getter shrinks an array, removal splices only if the slot still belongs to the length observed at the start of the copy.

## Consequences

Code that relied on a field selected by a variable mask or on a copied symbol may need a presence check. A literal mask keeps the types of the declared string fields it selects. TypeScript cannot tell an own enumerable field from an inherited or hidden one.

### Limits

An own field named like a method of `Object.prototype` can appear callable after `merge`, `defaults` or masking a dictionary even when the copy holds data there. A symbol index can widen a string field in a merge or fill. A string index can still type a removed field as a possible entry after `omit`. TypeScript uses structural types, so it cannot identify arbitrary class instances or host objects by prototype. A value known only as an `ArrayBufferView` is typed as if it were walked, and a plain object shaped like a `WeakRef` as if it were taken whole. Without `exactOptionalPropertyTypes`, options that declare an optional replacement and hold `undefined` give a field whose type leaves `undefined` out.

Options typed as a dictionary (`Record<string, number>`) are taken: the field may hold any of their values, or the default marker.

## Review condition

A copy of plain data that the inferred result rejects, a keyed search that reads its match twice or a model that exceeds the type budget.
