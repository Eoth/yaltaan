# ADR 0126 — Promote `@yaltaan/core/diff` to stable

- Date: 2026-12-26
- Status: accepted
- Amends: the order of the arguments of `apply` in [ADR 0074](0074-a-patch-of-path-operations.md); when `apply` reads the key of an element in [ADR 0075](0075-arrays-by-key-and-moves.md)

## Context

A patch saved today may be replayed after an upgrade. Field names, operation order and the meaning of an index then matter as much as the TypeScript signatures. [ADR 0074](0074-a-patch-of-path-operations.md) defines the format and the JSON boundary. [ADR 0075](0075-arrays-by-key-and-moves.md) defines array identity and moves.

A second reading before the promotion found two points that only a major version would repair later:

- `apply` read the key of each row once for a whole patch. Two patches put end to end, the first replacing row 1 by a row 2 at the same place, then gave another list than one after the other, without an issue. An application that sends in one request the patches it has kept does exactly that.
- `apply(patch, value)` takes the value last, against the rule of the library (§5.7) and against fast-json-patch, jsondiffpatch and Immer, whose `applyPatch`, `patch` and `applyPatches` take it first. The compiler sees the two exchanged, unless one of them is `any`, as what `JSON.parse` gives is.

## Options

1. **Keep snapshots.** For a small value `structuredClone` and an undo stack may be enough. They cannot isolate the edits for a server. Array differences in [es-toolkit](https://es-toolkit.dev/reference/array/difference.html), [Lodash](https://lodash.com/docs/4.17.15#difference) and [Remeda](https://remedajs.com/docs/#difference) can find missing members. A permutation can change every position without losing one member.
2. **Use RFC 6902 everywhere.** The server can read it, but a pointer cannot keep naming a row after a reorder. A successful test on one version says nothing about another.
3. **Keep the ordered operations on paths.** Resolve keys to indexes only when crossing the JSON boundary. Use the same key selector in both directions.

## Measurements

On 2026-12-26, Node 24.21.0, es-toolkit 1.53.2, after `bash scripts/build.sh`. Sizes are minified brotli bytes, esbuild then Rollup.

| Criterion of §10.5 | Proof for `core/diff` |
|---|---|
| API, types and contract tags | `npx tsc -b` and `npx tsc6 --noEmit -p tsconfig.json` exit 0. `node scripts/check-contract-tags.ts` finds 13 exports here among 331. |
| Nominal and boundary tests | `node --import ./scripts/test-env.ts --test packages/core/src/diff/*.test.ts` gives 417 passes, 7 skips, no failures. |
| Bundle budget | `node scripts/size-report.ts` gives 4,133 / 4,157 B for `core-diff` (diff and apply), ceiling 4,200 B. The reference below weighs 3,455 / 3,386 B. Ceiling within 1.25 times either figure. |
| Adversarial declarations and tests | `YALTAAN_ADVERSARIAL_RECORDS=1 node --import ./scripts/test-env.ts --test --test-reporter=@yaltaan/testing/reporter packages/core/src/diff/*.test.ts` gives 23 tested, 7 inapplicable and none deferred under `judgeAdversarial` of `scripts/check-adversarial.ts` on this subpath. |
| Properties and mutations | The same tests check round trip, empty patch, structural sharing, inverse twice, fewest moves, a separate RFC model and the JSON Patch conformance cases. `node scripts/mutate.ts --lines core/src/diff/` reports 1,308 faults, 1,259 caught by a test, 43 by their cost, 6 equivalent, 0 missed. |
| Benchmark | `node scripts/check-scales.ts --table 'core/diff '` confirms 19 growths. With keyed lists, `diff` takes 7,292,120 / 14,937,223 / 30,662,701 instructions at n, 2n and 4n. |
| Documentation | [English](../guide/en/diff.md) and [French](../guide/fr/diff.md) include limits. `node scripts/check-doc-examples.ts` checks 309 examples and 912 results across the documentation. |
| Real case | `node --test examples/recipes/playlist.test.ts` passes one property. It removes repeated tracks, then restores every occurrence in order. It fails with a fault planted by omitting the reversal of the inverse operations. |
| API review | `node scripts/check-stable.ts` accepts 13 of 21 subpaths, this one included. `Path`, `AccessOptions` and `EqualOptions`, which its types name, are stable (ADR 0084, 0122 and 0123). |

The 4,200 B ceiling applies to `diff` and `apply` together. It excludes inversion and JSON conversion. The table still labels the ceiling a hypothesis. As in ADR 0074 the comparison is fast-json-patch 3.2.0. With its verified npm archive unpacked under `$ref`, the following measures the pair without installing or running it.

```sh
printf "export { compare, applyPatch } from './package/index.mjs';\n" > "$ref/entry.mjs"
node --input-type=module - "$ref/entry.mjs" <<'EOF'
import { bundleScenario } from './scripts/lib/bundle.ts';
import { PackageIndex } from './scripts/lib/packages.ts';
import { measure } from './scripts/size-report.ts';
const request = { root: process.cwd(), entry: process.argv[2], external: [], packages: new PackageIndex() };
for (const { bundler, code } of await bundleScenario(request)) console.log(bundler, measure(code).brotli);
EOF
```

## Decision

Choose 3. The 13 exports of `@yaltaan/core/diff` are stable, with these contracts.

- `diff(a, b, options?)` gives a branded, covariant `Patch<T>` between two values of one type. It defaults to SameValueZero, string keys, comparison by index, no history. SameValue and enumerable symbols are opt-ins. No difference means an empty list. A cycle encountered on the active walk of the first input throws `TypeError` (`a value holds itself`). Identity and whole replacements can stop the walk earlier.
- Keep the `op` union of add, remove, replace and move, each with a path. Empty path replaces the root. Visit existing record keys in enumeration order, symbols last when requested, then additions in target order. By index, skip a common suffix, compare the overlap, remove backwards and add forwards. With unique usable keys, edit retained rows in source order, remove backwards, make a minimum number of moves in target order, then insert forwards. The destination index is measured after removal. Do not promise which of several equally short move sequences wins.
- `apply(value, patch, options?)` takes the value it changes first, as `set` and `update` do. `invert`, `toJsonPatch` and `fromJsonPatch` give a patch, and take first the one they turn. An empty patch leaves the same reference. A typed patch returns a Result of T for its source. Ordinary operation lists give unknown. The first fault ends the attempt without partial writes. Keep the `PatchIssue` codes for missing, forbidden and non-traversable paths, conflict and malformed input. Malformed input points into the patch. Traversal errors name the value path, operation and segment.
- A key names the row that has it when its operation comes. The row that an operation enters by its key keeps this name until an operation goes elsewhere: a key made of two fields is another one between their two changes, which `diff` writes one after the other. Patches of `diff` put end to end do what they do one after the other, which a law checks by index and by key, inverses included. It costs 117 bytes, and one more reading of the key of each row changed inside.
- An operation is data. `apply` reads its fields more than once, and an object whose getters answer differently each time is outside the contract. Of another value of the type than the one `diff` read, a union may receive a field of another of its cases, and a tuple with optional places may have them pushed along.
- `reversible: true` records removed or replaced values in `old` and keyed positions in `at` or `from`. Omitting them by default avoids disclosing old data. `invert(patch)` reverses operation order and preserves the brand, including for an empty patch. Missing history gives `diff.not_invertible`, malformed input `diff.malformed`. Neither is an exception.
- `fromJsonPatch(document, value, options?)` checks tests immediately and counts copies and cross-list moves against `maxCopied` (100,000 values by default, zero allowed, Infinity disables the bound). `toJsonPatch(patch, value, options?)` drops history. Empty converts to empty both ways. Keep `JsonPatchIssue` extending the application failures with `path.too_deep`, `path.not_textual`, `diff.too_large`, `diff.not_json` and `diff.test_failed`. Invalid options throw, including `TypeError` (`keyOf: 1`) and `RangeError` (`maxCopied must be a non-negative integer or Infinity, not -1`). Caller exceptions pass through.

## Consequences

A fifth operation or a new issue code would break exhaustive switches. The source version matters even for a typed patch. A discriminator ignored by equality or a change to the key used to name a row can make a replay unsafe. Keep version checks outside the format.

## Review condition

A stored patch that needs to survive a change of identity.
