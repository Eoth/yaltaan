# ADR 0123 — Promote `@yaltaan/core/equal` to stable

- Date: 2026-12-26
- Status: accepted
- Amends: the misspelt fields of `equal` in [ADR 0021](0021-field-masks.md)

## Context

A form needs a boolean even when its two snapshots have different types. [ADR 0020](0020-deep-equality.md) defines equality by a walk, [ADR 0068](0068-native-objects-compared-by-what-they-hold.md) by what each native type holds and [ADR 0021](0021-field-masks.md) by the fields selected. The last rule rejects two masks together, yet a typed call can pass both. It checks the fields of a mask written in the call and lets through a misspelt one in a mask written before it, where `pick` and `omit` refuse both. And it refuses every mask on a value that may be missing.

## Options

1. **Keep the interface.** It lets code build two independent optional fields and discover the mistake only on a user action.
2. **Describe the legal combinations.** Either mask can be absent, and choosing one rules out the other. TypeScript can check a variable as well as a literal. JavaScript still needs the run-time check.
3. **Use a type guard**, as [Remeda](https://remedajs.com/docs/#isDeepEqual) does. Even two different record types can agree under an empty selection. Narrowing would be unsound.

For the fields of a mask, the third option of ADR 0021, a parameter without inference, saved a type parameter. It costs the check that a constant needs. The second, the one of `pick`, checks each key of the mask given.

## Measurements

On 2026-12-26, Node 24.21.0, es-toolkit 1.53.2, after `bash scripts/build.sh`. Sizes are minified brotli bytes, esbuild then Rollup.

| Criterion of §10.5 | Proof for `core/equal` |
|---|---|
| API, types and contract tags | `npx tsc -b` and `npx tsc6 --noEmit -p tsconfig.json` exit 0. `node scripts/check-contract-tags.ts` finds 3 exports here among 331. |
| Nominal and boundary tests | `node --import ./scripts/test-env.ts --test packages/core/src/equal/*.test.ts` gives 117 passes, 2 skips, no failures. |
| Bundle budget | `node scripts/size-report.ts` gives 1,626 / 1,637 B for `core-equal`, ceiling 1,750 B. es-toolkit `isEqual` weighs 1,183 / 1,176 B. The ceiling is at most 1.49 times either figure. |
| Adversarial declarations and tests | `YALTAAN_ADVERSARIAL_RECORDS=1 node --import ./scripts/test-env.ts --test --test-reporter=@yaltaan/testing/reporter packages/core/src/equal/*.test.ts` gives 4 tested, 2 inapplicable and none deferred under `judgeAdversarial` of `scripts/check-adversarial.ts` on this subpath. |
| Properties and mutations | The same tests check SameValueZero, Object.is, cycles and masks. Of 4,000 pairs each, 2,464 comparable with es-toolkit and 2,956 with Node, all remaining pairs explained by the support table. `node scripts/mutate.ts --lines core/src/equal/` reports 390 faults, 361 caught by a test, 20 by their cost, 9 equivalent, 0 missed. |
| Benchmark | `node scripts/check-scales.ts --table 'core/equal '` confirms 10 growths, 2,801,280 / 5,734,500 / 11,642,535 instructions on records at n, 2n and 4n. |
| Documentation | [English](../guide/en/equal.md) and [French](../guide/fr/equal.md) include limits. `node scripts/check-doc-examples.ts` checks 309 examples and 912 results across the documentation. |
| Real case | `node --test examples/recipes/shipping-quote.test.ts` passes one property against a JSON manifest of the destination, product codes and quantities. A price change alone leaves the quote valid. It fails with a fault planted by ignoring the pick mask. |
| API review | `node scripts/check-stable.ts` accepts 13 of 21 subpaths, this one included. `Mask`, which `EqualMasks` names, is stable since [ADR 0122](0122-promote-object.md). |

On the former type, `npx tsc -b` reports TS2578 for the call with both masks. The two form imports stay at 9,999 / 10,072 B for `form-array` and 7,983 / 8,033 B for `form-realistic`.

One entry of `tests/mutation/core-equal.tsv` said that an extra read at the length of a typed array changes nothing. [ADR 0068](0068-native-objects-compared-by-what-they-hold.md) lets a typed array supply its own length, and the following comparison is true with the loop as it is, false with `<=` planted in `typedArray`. The entry is gone, a test holds this case.

```js
import { equal } from '@yaltaan/core/equal';

const view = (last) => Object.defineProperty(Uint8Array.of(1, last), 'length', { value: 1 });
equal(view(2), view(3));
```

### Instructions per call

Callgrind via `countMarked` in `scripts/lib/marked-count.ts`, with the interpreter flags of `scripts/check-scales.ts` and the scenarios stripped by `toJavaScript` in `scripts/lib/perf-count.ts`. For each variant, build once, call twice, then take the median of three calls, each preceded by two minor collections outside the count.

The inputs of `bench/perf/scenarios/equal.ts` are JSON records built twice from the same seed. The keys have the same order, so comparing the two serializations works here. `node --test --test-name-pattern 'equal.ts:' bench/perf/scenarios.test.ts` checks that all three variants agree.

| Records compared | Two JSON serializations | es-toolkit `isEqual` | `equal` |
|---|---:|---:|---:|
| One | 19,389 | 71,105 | 42,791 |
| 100 | 1,414,749 | 7,014,529 | 4,275,002 |
| 1,000 | 14,710,373 | 69,923,395 | 43,319,262 |

## Decision

Choose 2. The three exports of `@yaltaan/core/equal` are stable. Keep `equal(a, b, options?)` and its boolean answer. The type of `a` alone says which fields a mask may name.

- A mask is checked key by key, as those of `pick`, `omit` and `redact` are, whether it is written in the call or before it. On a value that may be `undefined` or `null`, or is of one type among several, it names the fields of any of them. A mask declared as `Mask<T>` is taken as it is, and a type that refers to itself is not unrolled.
- Keep `EqualOptions` apart from the selection. The two settings of `equality` are SameValueZero by default and SameValue for callers who need signed zeros. Both equate NaNs. Map keys and Set members always follow native membership. Node's `isDeepStrictEqual` also matches distinct object keys by content. es-toolkit and [Lodash](https://lodash.com/docs/4.17.15#isEqual) match sets of equivalent records, which would make an element compare present even when `has` cannot find it.
- Records ignore key order and include enumerable symbol keys only with `symbols: true`. Arrays compare positions and distinguish holes from undefined. An empty array differs from an empty record. Class instances with application prototypes generally compare by identity, but arrays, typed arrays and Temporal subclasses sharing a prototype can compare by content. Adding a new native type to the content table can turn a difference into equality and change the patches a caller stores.
- An empty pick compares no record fields. An empty omit compares all of them. Nested masks apply to each array element. Pair memory is per mask. Equal cycles need no one-to-one pairing and equality promises no shared references.
- Invalid options give a `TypeError` with the option and value (`symbols: yes`), or `pick and omit exclude each other`. Validate nested entries when reached (`a: not a plain object`). Identical inputs can skip those reads. Preserve exceptions from getters, proxies and native methods.

## Consequences

A caller with two optional masks must choose a side before calling. A type that extended the interface can intersect with the union instead. With `exactOptionalPropertyTypes`, an unused mask must be omitted as before. No mask code changes at run time. A constant with a misspelt field, compared without a word until now, no longer compiles.

## Review condition

A comparison where two different answers follow from the same supported data.
