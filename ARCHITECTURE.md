# Architecture

Yaltaan is a TypeScript standard library for applications: native-first, frugal, with zero runtime dependencies. This document is its design reference: the thesis, what is out of scope, the target platform, the contracts every package shares, the packages and their domains, and the rules for types, measurement, quality and the supply chain.

The product is named Yaltaan and its packages are published under the npm scope `@yaltaan` (ADR 0001).

The [reference](docs/reference/README.md) lists the APIs that exist and says which are `@stable`. ROADMAP.md tracks what is built and in which order; this document states the rules the code follows as it lands.

## 1. How to read this document

The document runs from the most stable to the most variable:

1. Thesis and non-goals (§2, §3): what does not move.
2. Target platform and cross-cutting contracts (§4, §5): the backbone every domain shares.
3. Packages and domains (§6, §7): scope, decisions, invariants.
4. Types, measurement, quality, supply chain (§8 to §11).
5. Decisions and contributions (§12), priorities in case of conflict (§13).

Every rule comes with its reason. When a situation is not covered, the answer is reasoned from the reasons rather than from the closest-looking rule. A rule whose reason does not apply to the case at hand is challenged through a decision record (§12); it is never bypassed silently.

This document changes only through a decision record in `docs/adr/`.

## 2. Thesis

### The problem

A modern TypeScript application typically assembles 6 to 10 utility libraries: collections, dates, validation, immutable updates, concurrency, caching, forms. Each has its own error shape, its own path notation, its own mutation convention and its own handling of `null` and `undefined`. The real cost is not the size of each library. It is:

- the glue code between them (turning a validator's errors into form errors, one library's paths into another's…);
- the duplicates in the bundle;
- the code that reimplements what the platform now provides (`groupBy`, `Set` operations, lazy iterators, Temporal…).

### The thesis

The value of the library does not come from the number of its primitives. It comes from three things:

1. One shared set of contracts — `Result`, `Issue`, `Path`, schema, reactive node (§5) — used identically by every domain.
2. Only the code the platform does not provide (§4).
3. Contracts that are written down, checked in CI and measured: mutation, complexity, errors, import cost.

Success is not counted in functions shipped but in the amount of application code, dependencies and bytes the library lets its users delete.

### Positioning

The library does not try to beat es-toolkit on `chunk`, valibot on the size of an object schema, or Temporal on time zones. It wins when the pieces talk to each other: an `Issue` produced by a schema, a date parser, a relational rule or an imported server error has the same shape and the same `Path`; a typed `Path` serves `get`, `set`, `diff`, errors and form fields alike.

The strongest differentiator is probably `@yaltaan/rules` (§7.10): declarative relational rules ("at least N", "all or none", "required if…") that work in any form engine. No library does this well today.

### Relevance test for any new function

1. Does the platform do it within the baseline? Then it is not written, and the native equivalent is documented.
2. Does an existing library do it better, in isolation? Then it is written only if its integration with the cross-cutting contracts brings demonstrable value.
3. Is it a primitive or a composition? A composition goes into the documentation first, as a recipe. It enters the API only if the recipe is used often and is hard to write correctly.

## 3. Non-goals

The authoritative list, with each verdict, is ROADMAP.md §4; a new exclusion needs a decision record. The reasons, one line each:

| Non-goal | Reason |
|---|---|
| Reimplementing time zones, daylight saving time, calendars | Temporal (ES2027) does it with the runtime's time-zone data; reimplementing it would cost tens of kB and permanent maintenance. |
| Cryptography | A home-made implementation is a risk, not a saving; Web Crypto exists. |
| i18n catalogues and natural-language error messages | Messages belong to the application; the core produces stable codes and parameters (§5.2). |
| Aliases of native APIs | A function that is only an alias adds bytes and an API to learn, and brings nothing. |
| General-purpose state manager, HTTP client, request cache | Mature ecosystems, outside the thesis. |
| CommonJS | Every supported Node line can `require()` an ES module; a dual build complicates `exports` and tree-shaking. |
| `Option<T>` | `T \| undefined` is enough in TypeScript; one more type is a cognitive cost with no gain. |
| Rust or WebAssembly | Out of the plan; reopened only by a decision record with figures (§9.4). |
| Runtime decorators, reflection, `new Function`, `eval` | Opaque, incompatible with a strict Content Security Policy, costly at startup. |
| Global registries, self-registering plugins | Incompatible with tree-shaking and determinism. |
| Generic deep clone, immer-style immutability proxies | `structuredClone` exists; the real need is a localized update with structural sharing (§7.1). |
| Arbitrary-precision decimal arithmetic | The domain of a dedicated library; `core/number` refuses any lossy conversion (§7.4). |
| Date and number formatting | `Intl.*` does it; only a locale-resolution recipe is provided. |

## 4. Target platform: native-first

### Baseline

Decided in ADR 0004:

- browsers: "Baseline Widely available" (web-features) at the date of each major release;
- Node: every LTS line that has not reached its end of life at that date (on 2026-10-12: 22, 24 and 26), from the first release that loads ES modules through `require()` by default (22.12, ADR 0006); recent Deno and Bun; workers and edge runtimes that conform to WinterTC, wherever no runtime-specific API is required; the engines that run the tests are named in §10.4;
- Temporal is the exception, treated as a platform peer (§7.8, ADR 0005), because it is Newly available only, since Safari and iOS 27.3 (2026-12-14), and Node 22 and 24 do not ship it.

An API is Widely available when every core browser (Chrome, Edge, Firefox and Safari, on desktop and mobile) has shipped it for at least 30 months. Node, Deno and Bun are outside Baseline, so an API must also exist on every supported Node line before the library relies on it.

### Platform state on 2026-12-26

- Temporal reached Stage 4 at the March 2026 TC39 plenary and belongs to ES2027 (not ES2026). Chrome and Edge 144+, Firefox 139+, and Safari and iOS 27.3+ ship it. Node 22 and 24 do not ship it; Node 26, Deno 2.7 and Bun 1.4 do.
- Node lines: 22 is in maintenance until 2027-04-30; 24 is LTS until 2028-04-30, in maintenance since 2026-10-20; 26 is the active LTS since 2026-10-28 (end of life 2029-04-30).

### Rule

A primitive ships only if it is absent from the baseline. When the native equivalent exists but is newer than the baseline, the library does not polyfill it implicitly: it documents the recommended polyfill and, if needed, provides an isolated ponyfill in `@yaltaan/core/compat/*`, never imported by another function, so that only an application that imports it pays for it.

Consequence: until an API is Widely available at the date of a major release (and present on every supported Node line), the library neither uses it internally nor tells users to rely on it without a polyfill. Lazy iteration helpers, for instance, are written as generators that do not depend on Iterator helpers.

### Native → library table

Made from [docs/native.tsv](docs/native.tsv) and the data of web-features by `node scripts/check-platform.ts --update` ([ADR 0061](docs/adr/0061-platform-baseline-checked.md)). "Widely (date)" means Widely available since that date. "Newly; Widely on (date)" means Newly available (every core browser ships it) and Widely available from that date. "Limited" means at least one core browser lacks it. The lines of Node that miss an API are those the tests find it absent from.

<!-- native:start -->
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
<!-- native:end -->

This table is a living document: each new ECMAScript edition can remove functions from the library (deprecation, then removal in a major release). The statuses move with time and are measured again for each major release.

## 5. Cross-cutting contracts: the backbone

Delivered first, validated end to end by the vertical slice (a real form built through every layer, see ROADMAP.md), then frozen as this section says them ([ADR 0052](docs/adr/0052-contracts-frozen-form-judged-later.md)). Any later change, a member added included, goes through a decision record and, from the first major version, a major version too. The stability tags (§10.5) say nothing of the freeze: a module is promoted on its own criteria.

### 5.1 `Result`

```ts
type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };
```

- A plain object literal, no class, no chained methods: methods cannot be tree-shaken. Free functions instead: `ok`, `err`, `mapResult`, `unwrapOr`…
- Exceptions are reserved for bugs (a violated programmer precondition). Expected failures (invalid input, impossible parse) return a `Result`.
- A throwing variant (`…OrThrow`) exists only where a real need at a boundary is demonstrated.

### 5.2 `Issue`

```ts
interface Issue {
  readonly code: string;            // stable, namespaced: 'schema.too_small', 'temporal.ambiguous_format'
  readonly path: Path;              // empty = root / global
  readonly params?: Readonly<Record<string, unknown>>; // data to build a message from
  readonly severity?: 'error' | 'warning';             // default: 'error'
  readonly cause?: unknown;
}
```

- The same shape everywhere: schemas, parsers, rules, forms, imported server errors.
- The core produces no message. The application provides a formatter `(issue) => string`, and that is where i18n lives. A minimal English formatter is provided as a recipe.
- Codes are a public SemVer contract, listed in a documented registry per package.
- Conversion to the Standard Schema issue format (`message` + `path`) is provided at the boundary, both ways. A `{ key }` segment leaves as the element's current index, given by a caller's `resolveKey`, or the path stops before it; an issue read from another validator gets the code `issue.external` ([ADR 0019](docs/adr/0019-issue-and-code-registry.md)).
- Each package's registry is `docs/issue-codes/<package>.md`; the gate compares it with the published declarations and with every committed version of itself, so a code is never deleted or renamed unseen ([ADR 0019](docs/adr/0019-issue-and-code-registry.md)).

### 5.3 `Path`

```ts
type PathSegment = string | number | symbol | { readonly key: unknown };
type Path = readonly PathSegment[];
```

- The `{ key }` segment designates an array element by stable identity rather than by index. This is what lets errors and form state follow a moved element, and lets server errors survive a reordering.
- The text notation (`'items[3].name'`) exists only at the boundaries (`parsePath`, `formatPath`), with defined escaping rules. Never internally.
- Typed `Path<T>` and `PathValue<T, P>`, with a bounded depth of 6 segments by default, calibrated by measurement, and up to 8 on request ([ADR 0038](docs/adr/0038-typed-paths.md)); beyond it, an explicit and documented degradation to an untyped path.
- A parameter that takes a path is typed by `ValidPath<T, P>`, which checks the path of the call along itself, at a cost that follows its length; `FoundAt` and `TakenAt` say what is found and what may be written there. The functions of `core/object` do ([ADR 0065](docs/adr/0065-check-a-path-along-itself.md)); a path known at run time only is taken as it is, and finds `unknown`.
- On writes, the segments `__proto__`, `constructor` and `prototype` are refused by default, with an explicit error, never silently ignored.

### 5.4 Schema = Standard Schema

- Every schema of `@yaltaan/schema` implements the Standard Schema interface (`~standard`, interface version 1, specification 1.1.0). This gives immediate interoperability with the engines that consume it: TanStack Form reads it natively, react-hook-form through `standardSchemaResolver` from `@hookform/resolvers`, and Angular Signal Forms, stable in Angular 22, through `validateStandardSchema`.
- The interface's types are copied into the library rather than taken as a dependency: the specification allows it, and the zero runtime dependency rule (§11) holds. The specification publishes no test suite: a type test compares the copy with `@standard-schema/spec`, and a table of its requirements reads every schema the tests build ([ADR 0031](docs/adr/0031-judges-of-the-schema.md)).
- Conversely, `@yaltaan/rules` and `@yaltaan/form` accept any Standard Schema schema (zod, valibot, arktype…). No lock-in: Yaltaan's own schema can lose a comparison without breaking the rest of the library.

### 5.5 Reactive node

```ts
interface ReadableNode<T> {
  get(): T;
  subscribe(listener: () => void): () => void;
}
```

- This is exactly the contract of React's `useSyncExternalStore`, and it converts trivially to an Angular signal or a Vue `customRef`.
- Internal implementation: a push-pull graph, lazy and glitch-free, with explicit batching, a node computed after its dependencies and no cycle that can be built. Budget: at most 1 kB minified + brotli, below the reactive libraries measured ([ADR 0010](docs/adr/0010-import-size-budgets.md)).
- No global scheduler: batching is carried by an instance or by an explicit call. A `createGraph()` instance holds the batches, and a derived node names its dependencies when it is built (`graph.derived([a, b], compute)`), so that a cycle of dependencies cannot be built and creation order is a topological order; a listener runs after the writes, once per pass, when what `get` gives differs from what it last saw ([ADR 0041](docs/adr/0041-reactive-node.md)). A computation reads the graph through its arguments only: a read, a subscription or a write of a node of its graph while it runs throws, and listeners that keep writing are stopped after 100 passes ([ADR 0042](docs/adr/0042-reactive-guards.md)). After a pass, whatever its computations and listeners did, a stack that runs out included, every watched node is current or holds its error, and no notification is lost ([ADR 0070](docs/adr/0070-what-a-pass-owes.md)). `rewire(node, deps)` gives a derived node new dependencies as a write does, for a list that changes at run time; a dependency that reaches the node is refused, so the graph stays acyclic, and listeners keep the creation order of their nodes, then no longer always topological ([ADR 0044](docs/adr/0044-form-arrays.md)).
- Why not reuse the framework's signals: the core's semantics (timing, glitches, effects) would then depend on the framework, which contradicts the framework-agnostic principle.
- Why not wait for TC39 Signals: the proposal is still at Stage 1, where it has stood since April 2024. The interface is designed to switch to it the day it is standardized.

### 5.6 Mutation contract and checked metadata

Every public export carries normalized JSDoc tags, checked by the verification gate on the published declarations: an export without its tags, an unknown tag or a `@mutates` that names no parameter fails CI ([ADR 0012](docs/adr/0012-contract-tag-checker.md)). So does each callable member of an export, a method or a property whose value is a function ([ADR 0040](docs/adr/0040-contract-tags-of-members.md)).

```ts
/**
 * Removes `keys` from `target`.
 * @mutates target
 * @sharing identity-preserving
 * @complexity O(k) (k = number of keys)
 * @throws never
 * @since 0.3
 * @experimental
 */
```

An export that runs (a function, a constant that can be called, a class) carries the whole contract: `@pure` or one `@mutates` per mutated parameter, then sharing, complexity, thrown errors, the version that added it, and its stability level, `@experimental` or `@stable` (§10.5). An export that never runs (a constant, an interface, a type alias) carries `@since` and its stability level only. A member of the library carries the contract of a function, where `@mutates this` names the object it is called on; a function the caller supplies and the library calls (the `key` of a sort criterion) carries `@supplied` and a description of when it is called instead; a member inherits `@since` and the stability level of its export unless it states its own. The admitted tags and their values are defined once, in `scripts/lib/contract-tags.ts`, and the [reference documentation](docs/reference/README.md) is generated from the tags. The promise "every function documents its mutation" thus becomes checkable instead of a wish.

A function changes only what its `@mutates` tags name, and most name nothing. A variant that mutates what a function of the library leaves alone exists only if a benchmark shows a significant gain, and it is named explicitly (suffix `InPlace`).

### 5.7 API conventions

- Data-first only. No dual data-first and data-last API: it doubles the surface of types, tests and documentation.
- At most three positional arguments, then an options object. Never a positional boolean. A function the caller supplies takes what the library gives it.
- Strict by default, coercion opt-in.
- Naming: `parse*` returns a `Result`; `*OrThrow` throws; `is*` is a predicate; `create*` builds an instance with state (cache, limiter…).
- No overload whose runtime behaviour changes with the type of an argument.
- Every API with a timer accepts an injectable clock (`clock`), for deterministic tests: an object with the methods it uses of `globalThis`, under their names ([ADR 0072](docs/adr/0072-waiting-for-what-answers-later.md)).

## 6. Packages

```text
@yaltaan/core       data primitives, one subpath per domain:
                   /result /issue /path /object /collection /string /number /equal /diff /async /cache /reactive
@yaltaan/temporal   layer over Temporal (provided by the platform or by a polyfill the application installs)
                   /schema
@yaltaan/schema     schemas and codecs (Standard Schema, interface version 1)
@yaltaan/rules      declarative relational rules, pure, usable without a form
@yaltaan/form       form state on reactive nodes; kept by the trial on two frameworks (ADR 0102)
                   /draft
@yaltaan/angular    Signal Forms bridge (plus Reactive Typed Forms interop)
@yaltaan/react      useSyncExternalStore bridge and /input
@yaltaan/vue        customRef bridge
```

Allowed dependency graph, checked by the verification gate on the manifests, the built modules and the files each build compiles ([ADR 0011](docs/adr/0011-dependency-graph-check.md)):

```text
core ← temporal
core ← schema ← rules ← form ← angular | react | vue
```

Internal packages, never published and outside the graph, imported by test files only ([ADR 0013](docs/adr/0013-adversarial-catalogue-on-fast-check.md)); no package lists one among its `dependencies` or `peerDependencies`, and the checks of published packages (contract tags, package contents, import sizes, production file size) skip them:

```text
testing
```

Nothing points upward. Adapters never depend on one another. A package may depend on every package below it in its chain; each edge is a `dependencies` entry of its package.json, at the exact version of the workspace package, and the code imports nothing its manifest does not declare.

Concerns that get no package of their own:

- codecs, serialization, transformation and mapping → `@yaltaan/schema` (a codec is a bidirectional schema);
- immutable updates, snapshots → `core/object` and `core/diff`;
- configuration → a recipe on `@yaltaan/schema` (no dedicated module);
- localization → out of scope, `Intl` recipes;
- security primitives → spread where they apply: refusal of dangerous keys in `core/path`, `redact` in `core/object`, size limits in the reads of `@yaltaan/schema` (§7.9).

Publishing: `"sideEffects": false`, an explicit `exports` field per subpath, no barrel that re-exports another package but for the names of the types an entry gives ([ADR 0135](docs/adr/0135-name-the-types-a-package-gives.md)), no code executed when a module loads other than declarations.

## 7. Domains

Each domain is described by its scope, its decisions, what it does not do, and its invariants. The common adversarial cases are in the catalogue of §10.1 and are not repeated here.

### 7.1 `core/object` and `core/path`

**Scope**: `pick`, `omit`, `merge` (explicit strategy for arrays), `get`/`set`/`has`/`remove` by `Path`, localized `update` with structural sharing, `mapKeys`, `mapValues`, `defaults`, `redact`.

**Decisions**

- Only plain objects (prototype `Object.prototype` or `null`) and arrays are traversed. `Map`, `Set`, `Date`, Temporal objects, typed arrays and class instances are opaque unless the function declares support for them. Each function publishes its support table.
- Own enumerable string-keyed properties by default; symbols opt-in.
- Getters are read once; an exception thrown by a getter is propagated, never swallowed.
- Fields are selected by a mask shaped like the value (`{ password: true, address: { geo: true } }`): `true` takes a field whole, a nested mask walks into it, a mask on an array applies to each element. One type, `Mask<T>`, checked key by key against `T` at every depth, serves `pick`, `omit`, `redact` and `equal` ([ADR 0021](docs/adr/0021-field-masks.md)).
- `set`/`update` on a missing path: a `Result` error by default; creation is opt-in (`createMissing: 'object' | 'array-if-numeric'`).
- The `InPlace` variants throw an explicit `TypeError` on a frozen, sealed or non-extensible object.

**Does not do**: generic deep clone (`structuredClone` does it), immer-style immutability proxies.

**Invariants**

- `omit(omit(x, k), k)` equals `omit(x, k)`.
- `update(x, p, v => v) === x` (the same reference when nothing changes).
- The branches an `update` does not touch keep their reference.
- After a successful `set(x, p, v)`, `get` at the same path reads `v`, when each `{ key }` still designates the same element.
- No prototype pollution, whatever the keys (fuzzed).

### 7.2 `core/collection`

**Scope**, only what the platform lacks: `partition`, `indexBy`, `countBy`, `uniqueBy`, `minBy`/`maxBy`, `topK` (heap, O(n log k)), `chunks`, `windows`, `zip` (lazy, over iterables, under the names and the rules of the language until every browser has them, [ADR 0064](docs/adr/0064-lazy-groups-and-concurrent-mapping.md)), `intersectionBy`/`differenceBy`, multi-criteria `sortBy`, `paginate`, `mapConcurrent` (async iterable with a concurrency limit, results in the order of the elements).

**Decisions**

- Default equality: SameValueZero (`NaN` equals `NaN`, `-0` equals `0`), documented and configurable.
- Holes in sparse arrays are treated as `undefined`, as the recent native methods do.
- A non-transitive comparator produces an unspecified order, but never an infinite loop or an exception.
- Functions over an `Iterable` consume it once; this is documented.

**Invariants**: `partition` keeps every element and their relative order; `uniqueBy` is idempotent when the key depends on the element alone; `topK(xs, k)` equals `xs.toSorted(cmp).slice(0, k)` (consistency with the platform).

### 7.3 `core/string`

**Scope**: `graphemeLength`, grapheme-aware `truncate` within a bound in graphemes, in code units or both, `slugify` with explicit rules (NFKD normalization, removal of diacritics, the Latin letters of living languages spelt in ASCII, ASCII allowlist), `normalizeWhitespace`, and `findHidden`, the lazy detection of bidirectional controls (Trojan Source attacks), invisible characters and control characters ([ADR 0028](docs/adr/0028-strings.md), [ADR 0069](docs/adr/0069-latin-letters-and-a-lazy-search.md)). At the boundary of an application, `parseJson`, a read of JSON text bounded in length, and `urlPath`, an absolute path whose every raw segment comes back intact, each to a `Result` ([ADR 0138](docs/adr/0138-json-and-url-paths.md)).

**Does not do**: locale-dependent casing beyond the native methods; comparison (`Intl.Collator` does it).

**Invariants**: `slugify` is idempotent, and gives a text composed or decomposed one slug; `truncate` never cuts inside a grapheme; `normalizeWhitespace` is idempotent; what `parseJson` reads is what `JSON.parse` gives; the pathname of a URL built on `urlPath`, split at slashes and decoded once, gives the segments back.

### 7.4 `core/number`

**Scope**: strict `parseNumber` (explicit decimal and grouping separators, sizes of groups and numerals, returns a `Result`), `clamp`, `inRange`, `approxEqual` (explicit absolute and relative tolerances), `round(x, { digits, mode })` with the nine named modes of `Intl.NumberFormat` (`halfEven`, `halfExpand`…), on the shortest decimal of `x`, `number` ↔ `bigint` conversions that are exact or fail ([ADR 0026](docs/adr/0026-numbers.md)).

**Does not do**: arbitrary-precision decimal arithmetic (out of scope; left to a dedicated library).

**Invariants**: no implicit conversion that loses precision; `parseNumber(format(x))` equals `x` for the declared formats: `String`, and `Intl.NumberFormat` at 17 significant digits in every locale and numbering system but Azerbaijani with Arabic numerals, where the locale data write words before the number ([ADR 0066](docs/adr/0066-groups-and-numerals-of-a-locale.md)).

### 7.5 `core/equal` and `core/diff`

**Decisions**

- Configurable deep `equal`: SameValueZero or `Object.is`; the supported special types are listed (`Map`, `Set`, `Date`, typed arrays, Temporal objects through their `equals`, and the native types whose content can be read at once, [ADR 0068](docs/adr/0068-native-objects-compared-by-what-they-hold.md)); cycles are detected.
- `equal` compares only the fields a `pick` mask names, or all but those an `omit` mask names, with the masks of §7.1; its memory of compared pairs is kept per mask.
- The patch format uses `Path` (no JSON Pointer internally). Conversion to and from RFC 6902 is provided at the boundary.
- A patch is a list of `add`, `remove`, `replace` and `move`, done one after the other; `add` refuses a place that is held ([ADR 0074](docs/adr/0074-a-patch-of-path-operations.md)). Its paths have 64 segments at most.
- `diff` and `equal` say the same of the same values: what `equal` does not walk is replaced whole.
- `apply` reads a patch as an input from outside: what it asks that the value cannot give is an issue.
- Array diff by index or by key (a key function), producing `move` operations, as few as can be, inside one array ([ADR 0075](docs/adr/0075-arrays-by-key-and-moves.md)).
- Invertible patches are opt-in (`reversible: true` records the old values).
- Both conversions read the value the patch is for; a `test` of RFC 6902 is done when it is read, and what `copy` brings is bounded.
- `diff` rejects a cycle when its walk enters a record or an array of the first input again. It never searches a value taken whole.

**Invariants**

- `apply(a, diff(a, b))` equals `b` (under the chosen equality).
- `diff(a, a)` is empty.
- `apply(apply(a, p), invert(p))` equals `a`, if `p` does not change a key by which it names an element, and `invert(invert(p))` is `p`.
- Patches of `diff` put end to end do what they do one after the other.
- What `fromJsonPatch` reads and `apply` does is what RFC 6902 says; what `toJsonPatch` writes does, by RFC 6902, on the value as JSON writes it, what `apply` does.
- `apply` never mutates its input and keeps the references of the subtrees it does not touch.

### 7.6 `core/async`

**Scope**: `delay`, `withTimeout`, `retry` (`attempts`, `backoff`, `retryIf`), `createLimiter(concurrency)`, `latest` (each call stops the previous one), `dedupe(task, key)` (one call for all those that ask the same thing while it runs), `debounce` and `throttle` (options `leading`/`trailing`, `cancel`, `flush`).

**Does not do**: a queue, which a limiter, a signal, `Promise.allSettled` and `mapConcurrent` make ([ADR 0076](docs/adr/0076-a-queue-from-a-limiter.md)); a promise for each call of a debounced function, which `latest` around a `delay` gives ([ADR 0073](docs/adr/0073-how-often-a-function-runs.md)).

**Decisions** ([ADR 0072](docs/adr/0072-waiting-for-what-answers-later.md))

- A caller waits for the first of the events that may end its wait, and hears no other: the answer of its task, its failure, a time limit, a later call, its `signal`.
- Everything accepts an `AbortSignal`. An abort rejects at once with `signal.reason`, never with a silent resolution; where there is no promise, it cancels.
- A task is given a signal of its own, aborted, with the reason its callers were given, when nobody waits for it any more and it has not answered.
- A clock is an object with the timers of the platform under their own names, `globalThis` by default, read at each call; a function asks only for what it uses. No global timer: each instance owns and releases its timers.
- A concurrency below 1 throws a `RangeError` at construction. A limit bounds the tasks that run, whether somebody still waits for them or not.
- No default hides a choice: `retry` asks for its number of attempts, and adds neither a wait nor a jitter of its own.

**Invariants**: a stale result is never delivered; never a double resolution; an already-aborted signal rejects immediately without running the task; once a wait has ended, no listener nor timer is left; two runs of a throttled function are its interval apart.

### 7.7 `core/cache`

**Scope**: `createLru({ max, maxWeight?, weigh?, ttl?, clock? })`, `memo(fn, { cache, key? })`, `memoAsync(task, { max, key?, ttl?, staleWhileRevalidate?, failureTtl?, … })` (one task for the calls of a key made while it runs, stale-while-revalidate, failures kept only when asked), `memoWeak(fn, { cache? })` (object keys through a `WeakMap`).

**Does not do**: a time counted from the last use, a time or a weight given with each `set`, a function told of what is evicted ([ADR 0077](docs/adr/0077-a-bounded-cache.md)).

**Decisions** ([ADR 0077](docs/adr/0077-a-bounded-cache.md))

- Always an instance, never a global cache.
- A maximum size is mandatory: no cache is unbounded by default. An unbounded cache is a deferred memory leak.
- Strict, deterministic LRU eviction: one order, the least recent use first, for the number and for the weight. `get` and `set` are uses; `peek`, `has` and an iteration are not.
- An entry lives `ttl` milliseconds from its `set`. Once expired it is gone, as if deleted at that moment, for every method, for the size and for what is evicted: each call first lets go of what has expired, and no timer is set.
- The time is `performance.now()` of the clock, `globalThis` by default, read at each call and only when entries expire.
- `memo` asks for its cache, which its owner invalidates; `memoAsync` holds its own, since an invalidation must reach the calls in flight. A key is the input itself when it is a primitive value, and is asked for otherwise.
- What a function throws is never kept, nor what a task rejects with unless `failureTtl` is given.

**Invariants**: never more than `max` entries, nor more than `maxWeight` in all; a call made after an invalidation never gets, and a cache never keeps, an answer whose work began before it; a use, an eviction and an expiry cost the same whatever the cache holds.

### 7.8 `@yaltaan/temporal`

**Scope**, what Temporal does not provide:

- A typed `Interval<T>`, half-open `[start, end)` by default; operations `overlaps`, `contains`, `intersect`, `union`, `gaps`, `mergeAll`. An inverted interval is an error at construction; the empty interval is an explicit value.
- Parsing of declared formats (`parsePlainDate('01/02/03', { format: 'dd/MM/yy', pivotYear: 1970 })` → `Result`). Without an explicit format, an ambiguous string produces the issue `temporal.ambiguous_format`, never a guess.
- Boundary conversions `fromDate(date, { timeZone })` / `toDate(...)` that require an explicit time zone.
- `startOf`/`endOf` (week with an explicit `firstDayOfWeek`, quarter…), business days with an injected holiday calendar (no data embedded).
- `temporalCodec` in `@yaltaan/temporal/schema` builds a codec for each of the eight Temporal value classes from the functions of `schema` the caller supplies (ADR 0106 and 0133).

**Decisions**

- `globalThis.Temporal` is read at call time, never when the module loads. If it is absent, an explicit error names the recommended polyfill.
- The library embeds no polyfill. The polyfill the documentation recommends (ADR 0005) is `temporal-polyfill` (1.0.9, MIT, 17.5 kB minified + brotli once an application bundler tree-shakes it, ADR 0009, where 1.0.5 weighed 17.9 kB, and 19.3 kB as jsDelivr built 1.0.5; maintained, up to date with the September 2026 specification) rather than `@js-temporal/polyfill` (0.5.1, 38.9 kB as jsDelivr builds it, no release since March 2025). The default entry of `temporal-polyfill` covers the ISO and Gregorian calendars; its full build adds the others.
- Tests run against `temporal-polyfill`, against the native implementation of Node 26 and, for as long as it remains widely installed, against `@js-temporal/polyfill` (5.9 million downloads from npm in the week to 2026-12-24, and 10.1 million for `temporal-polyfill`), all three judged by the Temporal tests of test262 ([ADR 0055](docs/adr/0055-the-design-says-what-the-code-does.md), [ADR 0078](docs/adr/0078-the-second-polyfill-judged.md)). In the matrix of engines (§10.4), the tests of the package run on `temporal-polyfill` everywhere, and as well on the native Temporal of those that ship it (Deno, Bun, Chrome, Firefox), which test262 does not judge here.

**Does not do**: time-zone data, daylight saving computation, formatting (`Intl` does it).

**Invariants**: `parse(format(x, f), f)` equals `x` for every declared format; intersection is commutative and associative; the `union` of disjoint intervals keeps the total measure.

### 7.9 `@yaltaan/schema` (schemas and codecs)

**Scope**: primitives, `literal`, `picklist`, `object`, `record`, `array`, `tuple`, `map`, `set`, `union`, `discriminatedUnion`, `intersect`, `lazy` (recursive and mutually recursive), `optional`, `nullable`, `withDefault`, refinements, transformations, bidirectional codecs, versioning and migrations, `partial`/`deepPartial`/`pick`/`omit`/`extend`.

**Decisions**

- An API of functions, not methods, on the pattern of valibot: it is the condition for tree-shaking. valibot is the size reference to beat or to match.
- An interpreted implementation, without `new Function` (compatibility with a strict Content Security Policy).
- Unknown keys: `'strip' | 'reject' | 'passthrough'`. Default `strip`: a field added on the server must not break deployed clients. `reject` is recommended for untrusted input. Decided in ADR 0008.
- A missing key, `undefined` and `null` are three distinct states; `optional` accepts absence, and the `exactOptional` option hands an explicit `undefined` to the inner schema, which may accept, replace or reject it. An object is a plain object, read by its own keys; a number is finite ([ADR 0032](docs/adr/0032-schema-package.md)).
- `boolean()` checks a checkbox and `picklist(options)` checks a choice of texts or numbers (ADR 0039). `union` keeps the first successful alternative. `intersect` checks all parts on the original input and merges compatible outputs. Only guaranteed parts contribute required fields to an intersection type. An exact optional field reused on its own still admits absence. An outer `withDefault` substitutes for absence and explicit `undefined` before validation (ADR 0090).
- Check structure first, then children, then local `refine` and `transform` callbacks on success. Derive object fields before attaching whole-object checks. Declarations, extensions and selections keep exact types for a single shape with known literal names. Otherwise unguaranteed output fields are unknown and writing requires an explicit codec. `abortEarly` stops at the first committed issue (ADR 0092).
- `parse` and `parseAsync` accept an explicit `context` and inclusive limits. Defaults are 64 path segments and independently 64 active lazy calls, 10,000 keys, 1,000,000 collection entries and 1,000 issues. The first excess issue adds `schema.too_many_issues` at the root. A shared work budget covers slots, merges, failed trials, tags and migrations. An array comparison or merge checks depth first and reserves the larger valid length in either order. Each pattern test costs an extra unit per full 64 UTF-16 code units. A record checks the name before reading the value and skips values under rejected names. Exhaustion gives `schema.too_complex` unless the same step exceeds a local width limit. Throwing input access gives `schema.unreadable` (ADRs 0091 and 0093).
- `decode` aliases `parse`. `encode` checks the round trip. A transformation, recursive definition, intersection or versioned schema needs a whole inverse supplied by `codec` (ADR 0094).
- `versioned` reads an own numeric `version` from 1 through N and checks every migration against the next schema. Unknown tags give `schema.unknown_version`. Failed migrations give `schema.migration_failed` with the destination version (ADR 0095).
- `refineAsync` checks only the complete decoded output. `parseAsync` preserves issue order, accepts a signal, concurrency and a deadline, and runs serially with `abortEarly`. The synchronous `parse` refuses this schema at compile time and throws a `TypeError` on a missing or asynchronous schema at runtime (ADR 0096).
- Validation leaves the input unchanged. Standard Schema uses the defaults and codes as messages. `withMessages` supplies application wording for a synchronous schema (ADR 0032).

**Invariants**: determinism (the same input and the same context give the same result); `decode(encode(x))` equals `x` for a reversible codec; a value-preserving `parse` is idempotent on stable data. Filling defaults, stripping fields and converting values are transformations.

### 7.10 `@yaltaan/rules`: the differentiator

Declarative relational rules over a set of values. Pure and stateless, they return targeted `Issue`s.

```ts
requiredIf(cond, paths)        allOrNone(paths)
atLeast(n, paths)              atMost(n, paths)          exactly(n, paths)
mutuallyExclusive(paths)       unique(arrayPath, atPath) ordered(startPath, endPath)
aggregate(arrayPath, options)  when(discriminantPath, cases)  withContext(context, build)
```

**Decisions**

- Each rule declares its dependencies (the paths it reads) and its targets (the paths where it places issues). This enables targeted invalidation, cycle detection and explanation ("why is this field required?"). In test mode, the actual reads are traced and compared with the declared dependencies.
- Whether a field is required is a derived state (`requiredPaths(rules, values)`), never a mutation of other rules. No rule modifies a rule, so no loop is possible. A field is required when the rule can hold with it filled and cannot with it blank, whatever becomes of the fields still blank; it stays so once filled ([ADR 0128](docs/adr/0128-promote-rules.md)).
- A rule is also usable as a Standard Schema refinement. It therefore works in Angular Signal Forms or TanStack Form without `@yaltaan/form`.

- Every rule above exists, with `each(arrayPath, rules)`, which applies rules to every element of a list, and `refine(schema, rules)`, the refinement; `atLeast` and `exactly` also count the elements of a list; a callback only meets a value that is not blank, typed `unknown`, but for the condition of `requiredIf`, for which absent is an answer; a rule is a plain object an application can write, and `assertDeclaredReads(rule, values)` is the test mode above ([ADR 0034](docs/adr/0034-rules-package.md)).
- An element that `unique` or `each` names is `{ key, index }`: `key` follows it, and `index`, where it stood in the values the rule read, gives its place to a form engine without a search ([ADR 0071](docs/adr/0071-an-element-named-by-its-key-and-its-index.md)).
- A rule declares the reads and the targets of every case of `when`, chosen when it is built, so that a form that listens to them misses none; the elements of a list are the ones it owns, never a hole ([ADR 0097](docs/adr/0097-composing-rules.md)). `explainRequired` gives the values behind each required field, and `ruleCycle` the first cycle among declarations; both are questions of the application, that no check asks ([ADR 0098](docs/adr/0098-explaining-requirements.md)).
- A builder reads its options once, when the rule is built, and calls their functions without a receiver; the rule of an application keeps its own ([ADR 0128](docs/adr/0128-promote-rules.md)).

**Invariants**: determinism; a rule reads only its declared dependencies; `atLeast(n)` is monotonic (filling one more field cannot create an error).

### 7.11 `@yaltaan/form`: conditional

**Structure**: a tree of reactive nodes (`field`, `group`, `array`, `record`), a raw value and a parsed value (through a codec), derived states (`dirty`, `touched`, `pending`, `submitted`, `disabled`, `readonly`, `hidden`), local and server issues.

**Design decisions**

- Arrays: each element has a stable identity (a business key or a generated one). Issues and state are attached to the identity, not to the index, and therefore follow moves.
- Async validation: each run carries a generation token and an `AbortSignal`. A result whose token is no longer current is ignored. Removing a node aborts its validations. `pending` is derived: true while a run of the current generation is in progress.
- Targeted revalidation through the dependency graph of `@yaltaan/rules`, never global by default.
- Server errors: import of `Issue`s with their `Path` (`{ key }` segments included), cleared once the value of their node changes, without a `clearOn` policy ([ADR 0050](docs/adr/0050-what-the-server-answers.md)); categories (validation, business, authorization, transport) carried by the namespace of the code.
- Drafts: a snapshot is the raw value plus the schema version; restoration goes through the schema's migrations, and `parseDraft` of `/draft` checks the whole of it against the form before anything is written ([ADR 0115](docs/adr/0115-form-drafts.md)).
- Multi-step forms: a step is a set of nodes, found by their paths; it holds when each of them parses. No dedicated engine ([ADR 0114](docs/adr/0114-form-steps.md)).
- Types of a node: `set`, `reset` and the callbacks are function properties, checked strictly; `ReadableFormNode` shows any node without writing it, and `AnyFieldNode` is what a component that binds an input asks for ([ADR 0129](docs/adr/0129-promote-form.md)).
- The first step exists: descriptions `field` and `group`, built by `createForm` on one graph, every value and state a node of it; `dirty` compares the raw value with the initial one, `pending` holds a node that a schema of its own, of an ancestor or of a descendant may still mark, a rejected answer is the issue `form.validation_failed`, and an issue goes to the deepest node its path names ([ADR 0043](docs/adr/0043-form-package.md)).
- Arrays exist: `array` builds items that keep the key the form gives them for as long as they live, in their path as `{ key }`; with `identity`, writes and issues find an item by the business key its value holds; an issue's index in the value its schema read names the item and is replaced by its key; one write reads at most `maxItems` items; the states of an array that follow its items are rewired to them (`rewire` of the core's graph); `dirty` and `parsed` are built on their first read ([ADR 0044](docs/adr/0044-form-arrays.md)).
- Validators of the application exist: `validate(raw, { signal, path })` on any node returns issues or a promise of them; a run starts once no schema of the node, of a node below or of an ancestor may still place an issue on it or below, and counts until its raw value or the lives of its items change, a schema places such an issue, or the node leaves the form, a pending schema neither starting nor dropping it; each run has its own `AbortSignal`, aborted on the next microtask when it stops counting before it answered; an answer counts only while its run counts; no delay option, a delay honouring the signal debounces ([ADR 0045](docs/adr/0045-form-validators.md)).
- Rules are read: `rules` on any node takes the rules of `@yaltaan/rules`, their paths from the node, checked against the description when the form is built; each rule is a node of the graph that reads the raw values of its declared paths and nothing else, as `checkRules` would read them (an index or a key segment of an array reads every item, through a view the array rewires with its items), checked again only once one of them changes and only when a state that needs it is read; its issues keep their code, placed as a schema's; `required` of a node says whether a rule of it or of an ancestor requires it; a warning blocks nothing; an issue of a rule holds a validator back as a schema's does ([ADR 0046](docs/adr/0046-rules-in-the-form.md)).
- What is submitted is decided: `disabled`, `hidden` and `readonly` are conditions on raw values, inherited by every node below; a node disabled or hidden, or a group marked `optional` none of whose fields holds a value, is left out of what the form submits (its key holding `undefined`, an item dropped from its list), and asks nothing of its schema, validator and rules, nor do the nodes below it; every other check reads what the form submits, so that the form says what a server checking it says, and no issue is hidden; a read-only node is submitted and checked; none of the three shows `touched`, and `dirty` follows what is submitted ([ADR 0047](docs/adr/0047-what-the-form-submits.md)).
- What a server answers a submission with is placed: `placeIssues(form, issues)`, a function of its own module, puts each issue on the deepest node its path names from the root in what the form submits, an item by its index among the items submitted or by the key its value holds, a node left out giving it to the nearest node submitted above it, in place of every issue a previous call put; it follows its node, holds `parsed` in error unless a warning, holds no validator back, and goes from the first time the node's issues are computed while what the node submits differs from what it submitted then, as Angular's `linkedSignal` clears submission errors, or at a reset of the node or of an ancestor ([ADR 0050](docs/adr/0050-what-the-server-answers.md)). `submitWithSnapshot(form)`, imported apart, remembers what was sent, so that a late answer is read against it: an issue goes to the row that was sent, and to no input changed or removed since ([ADR 0111](docs/adr/0111-submission-snapshot.md)).
- A page that closes aborts the checks under way by its own `AbortSignal`, combined with that of each validator by `AbortSignal.any`: the form has no method for it ([ADR 0112](docs/adr/0112-page-validation.md)).

**Condition for existing**: Angular Signal Forms is stable since Angular 22, and TanStack Form covers React. The form is kept, and `@stable` ([ADR 0129](docs/adr/0129-promote-form.md)), because one form shared by an Angular and a React application takes fewer application lines than the two native engines on the same schema and rules, at no more bytes, on the supplier form of the pilot: `node bench/pilot/cross-framework.ts` checks the four conditions of [ADR 0053](docs/adr/0053-form-proven-on-a-second-framework.md), which passed ([ADR 0102](docs/adr/0102-supplier-form-verdict.md)). If the command fails, or a native engine comes to provide the states the pilot needs, the question opens again; without the form, the product is `schema` + `rules` + bridges to the native engines.

### 7.12 Adapters

**Angular**

- Priority target: Signal Forms, stable in Angular 22, which accepts Standard Schema through `validateStandardSchema`. Reactive Typed Forms as an interop for existing codebases, added when a pilot project needs it (ADR 0006).
- `@yaltaan/rules` is exposed as Signal Forms validators; `@yaltaan/form` nodes are exposed as signals, and `bindField` connects a native control to a field from a directive of the application, with no markup of its own ([ADR 0116](docs/adr/0116-angular-field-binding.md)).
- Supported versions follow the Angular support policy (active and LTS versions); decided in ADR 0006: Angular 22 and later. The bridge starts at 22.2.0, the first version whose Signal Forms read a value without a prototype, and stays within 22.x until the next major version is tried ([ADR 0130](docs/adr/0130-promote-angular.md)). From Angular 22 on, a major version ships every 12 months and is supported for 24 (12 active, 12 LTS).

**React**

- A `useSyncExternalStore` bridge for React 19: `useNode(node, selector?)` and `useField(form, path, selector?)`, whose selector limits re-renders; no context provider ([ADR 0099](docs/adr/0099-react-bridge.md)).
- `useInput(node, options?)`, imported apart from `@yaltaan/react/input`, gives the props that connect a native control to a field, with the event table of `bindField` and no markup of its own ([ADR 0119](docs/adr/0119-react-input-binding.md)).
- Scope decided in ADR 0007: Yaltaan's own hooks only. TanStack Form already reads Standard Schema natively, so a Yaltaan schema or rule works there without a bridge; a dedicated TanStack Form adapter is reconsidered only if the vertical slice measures glue code that users repeat.

**Vue**: `nodeRef` gives a reactive node as a `customRef`, for as long as the effect scope it is called in; server rendering subscribes to nothing ([ADR 0117](docs/adr/0117-vue-bridge.md)).

**Common rule**: an adapter has no state of its own, brings no notion of its framework into the core, and keeps to its budget (§9.1).

## 8. TypeScript

- Reference compiler: TypeScript 7, the native compiler, GA since July 2026 (7.0.2). Supported versions (ADR 0006): TypeScript 6.0 and 7.x, because Angular template tooling stays on TypeScript 6.0. Dropping a version line is a major release.
- TypeScript 7 answers through `typescript/sync`, published since 7.1. The contract-tag check of §5.6 reads it through one adapter ([ADR 0012](docs/adr/0012-contract-tag-checker.md)); the type-cost harness and the type tests also run TypeScript 6.0, from `@typescript/typescript6` installed beside 7 under the command `tsc6` ([ADR 0014](docs/adr/0014-type-cost-harness-and-typescript-6.md)).
- Library settings: `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `isolatedDeclarations` (explicit public return types: a stable API, and declaration files that are fast to produce).
- Also `verbatimModuleSyntax` and `erasableSyntaxOnly`: sources and tests run directly through Node's type stripping, which requires type-only imports to say so, and Node 26 removed the transform of non-erasable syntax (`enum`, runtime `namespace`, parameter properties), so such syntax could never run there.
- Public types are tested in a consumer project with and without `exactOptionalPropertyTypes`.

**Type-cost budget**: an API with perfect types that badly slows down the type check of a large project is defective.

- A reference project, produced by a script (400 files, each of which counts for as many instantiations as in a project of 2,000, [ADR 0063](docs/adr/0063-type-cost-on-small-projects-side-by-side.md)), uses `Path<T>` and schema and form inference intensively.
- Measured by the verification gate through `--extendedDiagnostics`: check time, instantiations, memory, under TypeScript 6.0 and 7, with and without `exactOptionalPropertyTypes` ([ADR 0014](docs/adr/0014-type-cost-harness-and-typescript-6.md)). Instantiation counts are deterministic: they are recorded, and compared with a ceiling per usage (a file of `bench/types/usages/`, which holds the types an application writes together) and per compiler, since the two compilers count differently.
- For each usage, the work it asks of TypeScript 7: the instructions of the compiler for one file with it, counted under valgrind and compared with those of one file without the library, at most its ceiling. Instantiations leave out the relations between types and the overloads of a call, and a check time moves with what else the machine does ([ADR 0058](docs/adr/0058-type-check-work-in-instructions.md)). A real project pays less: 40 schemas in 2,000 files cost +10.5 % of check time ([ADR 0033](docs/adr/0033-type-cost-of-the-schema.md)). A regression blocks.
- Rules: bounded recursion; named interfaces rather than deep intersections; the depth of the generated paths is capped (`Path<T, Depth>`, six segments by default, eight at most), and past it a path takes any segment. Their number is not: a type cannot count the members of a union without building them, and a model of 20 fields per level over 4 levels compiles in 16 s without a word ([ADR 0038](docs/adr/0038-typed-paths.md)). A function that takes a path checks it along itself instead, and pays for its length ([ADR 0065](docs/adr/0065-check-a-path-along-itself.md)).

**Type tests**: type-equality assertions in the style of `expectTypeOf`, and `@ts-expect-error` fixtures. Expected compile errors are tested, and their readability is reviewed.

## 9. Measurement: performance and Green IT

The energy consumed by a JavaScript function cannot be measured reliably. What is measured is the proxies that determine it: bytes transferred and parsed, CPU time, allocations and garbage collection, retained memory. Public communication is about these proxies, never about grams of CO₂.

### 9.1 Import budgets

Every import scenario of `bench/size/` is bundled for real, by esbuild and by Rollup, minified with `"sideEffects"` honoured, then measured raw, gzip and brotli. [docs/size-baseline.tsv](docs/size-baseline.tsv) records each figure, and a byte that moves fails the gate until the baseline is rewritten by a commit that explains the change ([ADR 0009](docs/adr/0009-size-harness-bundlers-and-references.md)). Reference libraries are measured by the same harness: es-toolkit (primitives), valibot (schemas), temporal-polyfill (the polyfill of ADR 0005), `@preact/signals-core` (reactive graph).

The budgets, in bytes minified and brotli-compressed under every bundler, live in one file, [bench/size/budgets.tsv](bench/size/budgets.tsv). Each is the tighter of the design's first hypothesis and one and a half times the reference for the same scenario, but for the ten core primitives, measured at about 2.2 times es-toolkit for the checks their contracts require ([ADR 0027](docs/adr/0027-ten-primitives-budget.md)); the temporal layer gets a tenth of the polyfill it sits on ([ADR 0010](docs/adr/0010-import-size-budgets.md)); the rules, the form, the adapters, `Result` and `Issue`, which no library matches, start from the values of the design, two of them raised since: the rules' to what five rules with the contracts of §7.10 weigh ([ADR 0034](docs/adr/0034-rules-package.md)), the form's to what it weighs once it reads those rules and leaves out what it must not submit ([ADR 0046](docs/adr/0046-rules-in-the-form.md), [ADR 0047](docs/adr/0047-what-the-form-submits.md)). The linked pilot form and each of its six import budgets stay within one and a half times the same form written with Angular Signal Forms alone, without input directives, under each bundler, as a test keeps true; each import is checked separately, since the scenarios share modules. The React adapter keeps the ceiling of the design, and must also fit one and a half times the hooks of TanStack Form, their engines left out, as a test of the package checks ([ADR 0109](docs/adr/0109-budgets-on-the-linked-pilot.md), [ADR 0099](docs/adr/0099-react-bridge.md)).

The bytes do not tell what a module does when it is loaded. For the same scenarios, and each sub-path that none of them imports, `node scripts/check-load.ts` counts the instructions V8 takes to compile the minified bundle, then those of its first run, both in thousandths of what compiling the polyfill of Temporal takes; [docs/load-baseline.tsv](docs/load-baseline.tsv) records them, and a count more than a tenth and two thousandths away fails the gate until a commit that explains it rewrites the record ([ADR 0062](docs/adr/0062-load-counted-in-instructions.md)). Loading a sub-path runs nothing but the declarations of the module: the scenarios of `core`, `temporal` and `angular` run in some 3 thousandths at most; those of `schema`, `rules` and `form` also build the schema, the rules or the form they hold.

A scenario's bundle holds code only from the packages the scenario imports and their declared dependencies, under both bundlers; in particular:

- `omit` pulls in nothing from `temporal`, `schema`, `rules`, `form` or the adapters;
- `@yaltaan/schema` pulls in neither `rules` nor `form`;
- an adapter pulls in no other adapter.

### 9.2 Benchmarks

- Tool: a harness written in the repository, with no dependency: samples of batched calls lasting at least 10 µs each, the empty loop timed in the same run and subtracted ([ADR 0017](docs/adr/0017-timed-benchmark-harness.md)). Runtimes: Node LTS, Bun, Deno; browsers through Playwright for the critical hot paths.
- Mandatory comparison: native / best reference library / Yaltaan.
- Seeded datasets: micro, realistic, pathological (deep, wide, very large).
- Published with: CPU, OS, power source, runtime and version, command, dataset, warmup, iterations, loop floor, dispersion (p50, p99, minimum, maximum, margin of error, spread across passes) ([ADR 0018](docs/adr/0018-allocations-and-passes-of-the-timed-harness.md)).
- Regression detection: shared machines are noisy, hence instruction counting. `scripts/perf-count.sh <A> <B>` counts one call of every scenario of `bench/perf/scenarios/` at both commits under Callgrind, with V8 made deterministic, and calls a change of more than 0.10 % of the instructions per call more or less work ([ADR 0016](docs/adr/0016-instruction-count-for-ab-decisions.md)), from an emptied heap, the names of both commits written first, once eight placements of the same code in memory show it; a native variant that moves makes the count inconclusive ([ADR 0054](docs/adr/0054-count-from-an-emptied-heap-under-placements.md)). More work on a hot path is explained in the message of the commit that brings it, or fixed by a separate commit; above 5 % it blocks, unless a decision record documents it.
- Growth: every cost a `@complexity` tag states is held to a count. `scripts/check-scales.ts`, in the gate, counts the instructions of a work of `bench/perf/scales/` for each size of each expression, at n, 2n and 4n, in the interpreter of Node, and refuses a growth that is not the one stated, or a tag without its work ([ADR 0057](docs/adr/0057-count-growth-in-the-interpreter.md) and [0134](docs/adr/0134-count-the-bridge-to-angular.md)).
- Allocations: bytes allocated per operation on the hot paths: heap growth over windows of calls with no collection (median of five), checked through the collector's accounting ([ADR 0018](docs/adr/0018-allocations-and-passes-of-the-timed-harness.md)).

### 9.3 Levers, in order

1. Not executing: early exit, lazy evaluation, short-circuit, targeted revalidation.
2. Not copying: structural sharing, iteration rather than materialization.
3. Not shipping: native-first, tree-shaking.
4. Bounding: caches, depths, sizes.
5. Only then, micro-optimization, measured before and after.

### 9.4 Rust and WebAssembly

Out of the plan. Reopened only by a decision record with: an optimized JavaScript reference benchmark, the cost of initialization and of memory transfer, the size impact, and a measurement on a real case, not only on a microbenchmark. The only plausible candidates: parsing or validating very large volumes, diffing very large datasets.

## 10. Quality

### 10.1 Shared adversarial catalogue

One catalogue, implemented as shared fast-check generators (`adversarial.*`) in the internal package `@yaltaan/testing` ([ADR 0013](docs/adr/0013-adversarial-catalogue-on-fast-check.md)):

| Category | Examples |
|---|---|
| Boundary values | empty, `null`, `undefined`, `NaN`, `±Infinity`, `-0`, `BigInt`, very large, very small |
| Structures | very deep, very wide, sparse arrays, cycles, aliasing (the same reference in several branches) |
| Hostile objects | frozen, sealed, non-extensible, null prototype, `__proto__` and `constructor` keys, getters that throw, Proxy |
| Unicode | combining characters, ZWJ sequences, right-to-left text, bidirectional controls, lone surrogates, invisible characters |
| Callbacks | that throw, that mutate the input, that mutate the collection during iteration |
| Async | already-aborted signal, abort just before or just after resolution, concurrency 0, 1 or very high, configuration change while running |

Each public export that runs (a function, a constant that can be called, a class) declares, in its test file, each of the six categories: a check run against every named case and against random ones, "N/A" with a reason, or "deferred" while the export is `@experimental`. The verification gate reads the declarations from the events of the test run and fails on an export without one, a declaration that names no export, a check that failed or did not run, and a `@stable` export that defers a category. "Every domain must test its adversarial cases" thus becomes checkable.

### 10.2 Properties

With fast-check, where applicable: idempotence, round trip, inverse, conservation, absence of mutation, determinism, stability, associativity, commutativity, monotonicity, consistency with the platform and between equivalent APIs. The invariants listed in §7 are tests, not intentions. A function with an equivalent in es-toolkit is also run beside it on the same generated inputs, from its first test ([ADR 0022](docs/adr/0022-es-toolkit-as-a-differential-judge.md)): every disagreement is a defect or a difference the module documents, which the judge reads and checks. A schema of `@yaltaan/schema` is judged the same way against valibot, on generated schemas and inputs ([ADR 0031](docs/adr/0031-judges-of-the-schema.md)). The Temporal implementations `@yaltaan/temporal` stands on are judged by the official test262 suite, each result recorded and replayed ([ADR 0035](docs/adr/0035-test262-judge.md)).

The same laws are the targets of the weekly fuzzing campaign, the readers of untrusted texts and values first: each draws many more inputs than on a commit, from seeds never tried (`scripts/fuzz.ts`). What it finds becomes a test that holds the input, and its seed is kept and played again.

### 10.3 Race tests

Clock and scheduling are injectable; async interleavings are explored with fast-check's `fc.scheduler()`. A race that is found becomes a test, replayable from its seed.

### 10.4 Test matrix

| Level | Scope |
|---|---|
| Unit | Every public export |
| Properties and fuzzing | Domains with invariants, parsers, codecs, dates, schemas, paths, diff |
| Types | Inference, expected compile errors |
| Bundle | Import leaks, side effects, budgets |
| Type cost | Reference project |
| Benchmarks | Hot paths |
| Integration | Interactions between packages, vertical slice |
| Adapters | Angular, React and Vue, on real components, under the last version of each and the first its peers allow |
| Engines | The levels above that run without a file, a process or a DOM library, on every engine of §4 |
| Non-regression | A fixed bug comes with a test in the same change |

The engines are Node 22, 24 and 26, Deno, Bun, Chromium, Firefox and WebKit, each at a pinned version ([ADR 0080](docs/adr/0080-the-same-tests-on-every-engine.md)). `scripts/check-engines.ts` bundles the tests once against what the packages publish, plays the same bytes on each engine, twice, under two time zones and two languages of the machine, and refuses an engine that does not give the same tests with the same outcomes as Node. A test that one engine cannot run says why, and the reason is checked on that engine.

### 10.5 Two levels of "done"

Requiring every criterion from a function's first day amounts to shipping nothing. Maximum rigour is required at promotion to stable.

| Criterion | `@experimental` | `@stable` |
|---|---|---|
| API, types, contract tags (§5.6) | yes | yes |
| Nominal and boundary tests | yes | yes |
| Bundle budget met | yes | yes |
| Adversarial categories declared (§10.1) | yes | yes |
| Adversarial categories tested | no | yes |
| Property tests | no | yes, if it has invariants |
| Benchmark | no | yes, if it is a hot path |
| Complete documentation, including "what it does not do" | no | yes |
| Used in a real case (vertical slice or pilot project) | no | yes |
| API review through a promotion decision record | no | yes |

An `@experimental` API can change in a minor version; a `@stable` API follows SemVer strictly. A module is promoted whole, and only once the types it names from others are stable; `node scripts/check-stable.ts` holds each promoted module to its record, its limits in the guide, its use in an example and an import budget ([ADR 0081](docs/adr/0081-promote-result.md)).

## 11. Supply chain and publishing

- Zero third-party runtime dependencies in `core`, `temporal`, `schema`, `rules` and `form`: a package depends only on the packages below it in the graph (§6). The adapters also have peer dependencies on their framework.
- Lockfile under version control; no Git dependency; licence check.
- Known vulnerabilities in the lockfile (osv-scanner) and secrets in the whole history (gitleaks) are looked for at every push and once a week, by scanners that first have to refuse something planted (`scripts/check-supply-chain.sh`); CodeQL reads the code and the workflows. Dependabot proposes newer versions once a month, out for a week at least, merged by hand.
- The repository's `.npmrc` enforces part of this at install time: no dependency lifecycle script runs, versions are saved exactly, nothing is installed from Git, and a version published less than seven days ago is never picked.
- CI checks the manifests and the lockfile before each installation: every archive at the address of its name and version, with one SHA-512 sum. A release is published only if the files that the publishing jobs receive are, to the byte and to the name, those that the building job gave ([ADR 0104](docs/adr/0104-development-inputs.md), [ADR 0105](docs/adr/0105-workflow-authority.md), [review](docs/supply-chain.md)).
- The workflow rehearses each change. For a pushed release tag, the `npm` environment stages all packages through trusted publishing (OIDC) with provenance and no npm token. After a staging failure, reject pending deposits before retrying. Compare the deposits with a local build using `scripts/release-review.sh`, approve them in npm with two factors, then approve `npm-release` once all versions are public. It verifies the public archives before announcing the release with its SBOMs ([ADR 0029](docs/adr/0029-release-workflow.md), [ADR 0136](docs/adr/0136-stage-the-whole-release.md)).
- CI runs `publint` and inspects the actual content of the published tarball: it holds exactly what the targets of `exports` reach, and two builds of the same commit give the same tarball to the byte ([ADR 0029](docs/adr/0029-release-workflow.md)). The published types are compiled by TypeScript 7 and 6.0 from the installed tarball; `arethetypeswrong` is not installed: it judges with a compiler outside the supported versions ([ADR 0030](docs/adr/0030-arethetypeswrong.md)).
- No `postinstall` script, no telemetry, no network call.

## 12. Decisions, contributions and plan

- Decisions are recorded in `docs/adr/`, one record per decision; [docs/adr/README.md](docs/adr/README.md) lists when a record is required (among others: a change to a cross-cutting contract of §5, reopening WebAssembly, §9.4, a promotion to stable, §10.5) and gives its format.
- CONTRIBUTING.md describes how to propose, verify and record a change.
- ROADMAP.md holds the plan: the vertical slice comes first, so that the contracts of §5 are validated end to end on a real form before they are frozen; the domains widen afterwards.

## 13. Priorities in case of conflict

1. Correctness and data integrity.
2. Security.
3. Determinism and clarity of contracts.
4. Compatibility of the public API.
5. Frugality (bytes shipped, CPU, memory).
6. Simplicity of the code.
7. Measured raw performance.
8. Ergonomics of the API.

Simplicity comes before raw performance: a gain of a few percent that makes the code hard to maintain will be lost at the next refactoring. Frugality stays above both, because most of its gains come from structural decisions (native-first, tree-shaking, targeted evaluation), not from micro-optimizations.

An optimization can never make a behaviour ambiguous or incorrect.
