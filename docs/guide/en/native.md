# Native equivalents

When you need groups of rows, use `Map.groupBy`. When each key must identify a single row, [`indexBy`](collection.md) tells you where a duplicate occurred. The last column shows what you gain by taking a dependency.

The table comes from [the list of native APIs](../../native.tsv). **Widely** gives the date an API reached 30 months of support across the core browsers. **Newly** gives the date it is due to reach that mark. A row can still say Newly after that date until the next update of web-features. **Limited** means at least one core browser lacks the API.

Check Node separately, even for an API marked Widely. The table lists the supported Node lines that lack each API.

The section numbers refer to the [architecture](../../../ARCHITECTURE.md). See also [updating one field](access.md), [dates and the Temporal polyfill](temporal.md) and [choosing a locale](recipes.md).

| Need | Native | Baseline, by web-features 3.51.0 | What the library adds |
|---|---|---|---|
| Grouping | `Object.groupBy`, `Map.groupBy` | Widely (2026-09-05) | `indexBy` (unique key, a collision is an explicit error), `countBy` |
| Non-mutating sort and edit | `toSorted`, `toReversed`, `toSpliced`, `with`, `findLast` | `toSorted`, `toReversed`, `toSpliced`, `with`: Widely (2026-01-04). `findLast`: Widely (2025-02-23) | Multi-criteria `sortBy` (built on the stable native sort) |
| Set operations | `Set.prototype.union`, `intersection`, `difference`, `set.symmetricDifference(new Set([item]))` to toggle one item | Widely (2026-12-11) | Key-based variants on arrays (`intersectionBy`, `differenceBy`) |
| Lazy iteration | Iterator helpers (`map`, `filter`, `take`, `drop`, `flatMap`, `toArray`, …), `Iterator.from` | Newly; Widely on 2027-09-30 | What browsers do not all have yet, under the names of the language: `chunks`, `windows`, `zip`. `mapConcurrent`, which it lacks |
| Deep clone | `structuredClone` | Widely (2024-09-14) | Nothing. The real need is a localized update with structural sharing (§7.1). |
| Graphemes | `Intl.Segmenter` | Widely (2026-10-16) | `graphemeLength`, grapheme-aware `truncate` |
| Ill-formed Unicode | `isWellFormed`, `toWellFormed` | Widely (2026-04-24) | Nothing |
| Regular expression escaping | `RegExp.escape` | Newly; Widely on 2027-11-01; absent from Node 22 | Nothing |
| Cancellation | `AbortSignal.timeout`, `AbortSignal.any` | `AbortSignal.timeout`: Widely (2026-10-18). `AbortSignal.any`: Widely (2026-09-19) | Nothing: every async API accepts a signal |
| Promises | `Promise.withResolvers`, `Promise.try` | `Promise.withResolvers`: Widely (2026-09-05). `Promise.try`: Newly; Widely on 2027-07-07; absent from Node 22 | Nothing |
| Exact floating-point sum | `Math.sumPrecise` | Newly; Widely on 2028-10-10; absent from Node 22, 24 and 26 | Nothing: statistics rely on it, so they wait for it to enter the baseline |
| Binary Base64 | `Uint8Array.fromBase64`, `toBase64` | Newly; Widely on 2028-03-05; absent from Node 22 and 24 | Nothing |
| Hexadecimal | `Uint8Array.fromHex`, `toHex` | Newly; Widely on 2028-03-05; absent from Node 22 and 24 | Nothing |
| Dates and durations | Temporal | Newly; Widely on 2029-06-14; absent from Node 22 and 24 | Intervals, parsing of declared formats, `Date` ↔ Temporal guard rails (§7.8) |
| Formatting | `Intl.*` (DateTimeFormat, NumberFormat, PluralRules, ListFormat, RelativeTimeFormat, DurationFormat, Collator) | `Intl.DateTimeFormat`, `Intl.NumberFormat`, `Intl.Collator`: Widely (2020-03-28). `Intl.PluralRules`: Widely (2022-03-19). `Intl.ListFormat`: Widely (2023-10-26). `Intl.RelativeTimeFormat`: Widely (2023-03-16). `Intl.DurationFormat`: Newly; Widely on 2027-09-04; absent from Node 22 | Nothing beyond a locale-resolution recipe |
| Equality | `Object.is` | Widely (2018-03-30) | Configurable deep equality (absent from the platform) |
