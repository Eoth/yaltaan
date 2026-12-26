# ADR 0127 — Promote `@yaltaan/schema` to stable

- Date: 2026-12-26
- Status: accepted

## Context

The readers of a stored draft need the same choice of branch, issue paths and refusal limits after an upgrade. Standard Schema v1 fixes the shape of the answer but leaves those choices to the library. A picklist built from getters can accept one set of values and advertise another. An accessor on a discriminator declaration can even change the key between the duplicate check and insertion.

## Options

1. Keep the existing declarations. A consumer must check even the position of an overflow notice and cannot rely on a list of choices matching its diagnostic.
2. Freeze the whole entry point after aligning declarations, snapshots and diagnostics. Keep separate budgets for the final read and comparison of a write.
3. Promote synchronous validation alone. This would leave a stored model with migrations and remote checks on two different compatibility promises in one entry point.

## Measurements

Measured on 2026-12-26 with Node 24.21.0 after a clean build.

| Criterion of §10.5 | Command and result |
|---|---|
| API, types and contracts | `node scripts/check-contract-tags.ts --update` covers 332 exports on 22 entry points, 63 here. `npx tsc -b` and `node node_modules/@typescript/typescript6/bin/tsc6 --noEmit` pass under 7.0.2 and 6.0.3 |
| Nominal and boundary tests | `node --import ./scripts/test-env.ts --test packages/schema/src/*.test.ts` gives 2,504 passed, 56 inapplicable, 0 failed |
| Bundle budget | `node scripts/size-report.ts` gives `yaltaan/schema-package` 8,548 / 8,613 B within 8,700 B and `yaltaan/schema-login` 1,491 / 1,332 B within 1,500 B |
| Adversarial declarations and tests | With `YALTAAN_ADVERSARIAL_RECORDS=1` and `--test-reporter=@yaltaan/testing/reporter` the same tests give 198 records for 33 functions. `judgeAdversarial` on this entry reports 142 tested, 56 inapplicable and 0 deferred |
| Properties and planted faults | The tests compare generated choices to a native Set, reads to Valibot, writes to equality on the supported domain and concurrent schedules to a sequential filter. `node scripts/mutate.ts --lines packages/schema/src/` reports 1,594 faults, 1,561 caught by a test, 8 by cost, 25 equivalent and 0 missed |
| Benchmark | `node --test --test-name-pattern=login.ts bench/perf/scenarios.test.ts` checks three datasets. `node scripts/check-scales.ts '@yaltaan/schema '` confirms 45 growths. The largest ratio for a linear operation is 2.16 on doubling disjoint intersection fields |
| Documentation | `node scripts/check-doc-examples.ts` runs 317 examples and checks 942 results. The [English](../guide/en/schema.md) and [French](../guide/fr/schema.md) limits cover input, callbacks and round trips |
| Real case | `node --test examples/recipes/restore-cart.test.ts` passes three tests. A filter and sum over generated lines check the 99-unit limit per product. A controlled clock checks cancellation after five seconds even if the catalogue never answers |
| API review | `node scripts/check-stable.ts` accepts 14 of 22 entry points including this one. The choices below cover the entire package |

Calling `runTypeCost(process.cwd(), { works: false })` from `scripts/type-cost.ts` on the ten-file fixture gives 15,772 → 15,976 additional instantiations on TypeScript 7 and 12,163 → 12,379 on 6, with and without exact optional properties. Inferring a rest tuple for all calls took 16,580 and 12,980, above the ceilings of 16,000 and 12,700. Keep the two arities and separate the checks for known fields and known key lists. The compiler skips the tuple test on every nested object. Checking the keys of every options branch costs 16 and 34 more instantiations respectively after limiting `Exclude` to settings that can be undefined. In the 400-file reference project with schema usage, the TypeScript 7 total goes from 465,432 to 474,216.

Compare the same imports before and after this record. Use `bash scripts/build.sh`, then `node scripts/size-report.ts`. All sizes below are minified Brotli bytes under esbuild / Rollup.

| Import | Before | After |
|---|---:|---:|
| All schema functions | 8,452 / 8,507 | 8,548 / 8,613 |
| Login | 1,481 / 1,387 | 1,491 / 1,332 |
| Form with an array | 10,083 / 10,052 | 10,097 / 9,994 |
| Realistic form | 8,099 / 8,059 | 8,124 / 7,996 |

The small login import pays for using the same function for the check and the read. It still fits 1,500 bytes. Valibot's login costs 1,285 / 1,254 bytes. The entire entry point includes list snapshots, descriptor protection, checked writes, migrations and remote checks. Set a separate ceiling of 8,700 bytes for that import. No reference import covers all those operations.

The realistic form had one byte left under its ceiling of 8,100. Ninety-nine ways of writing the same checks and messages gave 8,106 bytes at best, and a shorter test for a plain object added nine: the compressor moves by more than what was left. Its ceiling goes to 8,150 bytes. The comparison that calibrates it still holds, since the page of the pilot form stays lighter than the same page written by hand with Signal Forms (`node bench/pilot/cross-framework.ts`).

### Interoperability and cost

On 2026-12-26, Node 24.21.0 ran the order generator and checks from `tests/interop/standard-schema.mjs`, seed 107, restricted to the Standard Schema interface and the local form. With `node --permission` and read access to the build and fixture, 100 orders passed across eight schemas. Each of Valibot 1.5.0, Zod 4.6.7, ArkType 3.0.11 and this package supplied a plain schema and one with cross-field rules. The independent field predicates agreed with validity and the set of affected fields. This comparison checks no ordering between vendors. The type tests compare both directions with `StandardSchemaV1` from the specification.

Run [Counting a scenario](0120-promote-number.md#counting-a-scenario) with `login` and N as below. Each pair gives both Callgrind instruction counts per call under `--jitless`. The micro case reads one valid login. Each other call reads 100 inputs. The local predicate returns a boolean. The libraries build issues as well.

| Inputs | N | Native | Valibot | Before | After |
|---|---:|---:|---:|---:|---:|
| One | 200 | 3,794 / 3,936 | 14,704 / 15,988 | 14,978 / 17,428 | 14,919 / 17,380 |
| Mixed | 4 | 321,703 / 320,761 | 1,776,876 / 1,778,009 | 1,752,428 / 1,752,976 | 1,747,628 / 1,748,176 |
| Hostile | 1 | 84,635,757 / 84,624,403 | 86,626,974 / 86,621,068 | 86,037,816 / 86,036,884 | 86,034,460 / 86,040,686 |

Reading the checked function once saves 4,800 instructions on both mixed batches. The hostile counts overlap. All three validators use the same email pattern. The cost of this pattern on long strings dominates that case.

### API review

- Keep the functional spelling of valibot and the schema first in `parse(schema, input, options?)`. The untrusted argument is always unknown. Its success type is the output of the supplied schema, including the union of possible outputs when the schema itself is conditional. `decode` remains the same function. The three arguments leave room for context and limits without positional flags.
- Compare the order in `tests/interop/orders.mts`. Zod chains checks on fields. Valibot pipes them, including a separate finite check. ArkType uses expressions and a callable schema. Keep finite numbers by default, like Zod, with inclusive bounds in one options object. A text length counts UTF-16 code units. An empty string, array, tuple or object can be valid. A list of choices, intersection parts, versions or remote checks must be nonempty. An empty discriminated union used to promise a choice with no possible value.
- Use `===` on literals and picklists, with non-finite numeric declarations refused. Preserve input signed zero. Construct lists in index order even if an iterator would change that order. Taking a picklist via Set, then checking and copying the source separately allowed an accessor to change the value between steps. Keep the checked list for diagnostics. A repeated discriminator is an error even if the second field could return a different literal on a later access.
- Preserve the outer field policy for absence. A known exact optional field delegates an explicit undefined to the inner schema. A default validates its substitute. `nullable` handles null. TypeScript used to infer only the supplied option when the other branch omitted it. Give `optional` and `object` separate signatures for one and two arguments. The second takes the entire options union, including undefined. Distribute over that union so both an empty options object and an omitted argument contribute the default. Use `satisfies` to check a constant policy without making the setting optional. Keep only the guaranteed fields of uncertain declarations and intersections. In an intersection a branded text or a class with a private field keeps its type whole: a mapped type would make an object of the first and lose the second. Select, extend and patch the declaration before applying conversions.
- Strip extra keys by default for forward compatibility. Read that policy as an own option, as `parse` reads its limits: planted on `Object.prototype`, it would let unknown keys through, where the other settings of a schema can only refuse more. Use reject at a trust boundary. Keep safe own enumerable string names under passthrough. Preserve the order of declared fields, array positions and native map and set entries. Check the key of a record before looking up its value. Fail on collisions. When a record or intersection shadows an inherited name, give the property descriptor a null prototype. Otherwise even a field named `toString` can fail because the descriptor inherits `get` or `set`. A union keeps the first success, an intersection needs agreement. Each attempted branch spends work. A tagged read checks the selected schema independently, so changing a tag after dispatch cannot skip the literal check.
- Keep the inclusive limits of ADR 0093. The four default maxima are 64 levels, 10,000 names, 1,000,000 entries and 1,000 ordinary issues. An overflow adds a single notice even at zero. The reader always places it at the root. Giving that one member a tuple path makes TypeScript infer `never` for the argument of `issue.path.includes` and prevents prefixing a list of issues. A provisional issue belongs to its trial. Work exhaustion crosses branch boundaries. Native enumeration, user code and serialization require application limits.
- A write must decode to an equal value on stable data. Its final read and comparison each have their own budget. A changing getter can invalidate the original value returned by an identity inverse. Trying every inverse of a recursive union can exhaust the budget even after a successful read. Prefer tagged choices. A missing or asynchronous schema passed to `encode` throws before the value is touched. Read the checked function once and use it for the round trip. A throwing inverse gives `schema.unreadable` under ADR 0094. No special treatment depends on the class of an exception.
- Keep version numbers consecutive from one, report an unknown version at the tag and a failed migration at the draft with its destination number. Check every successor. Only after local success can remote predicates run, serially by default. Keep declaration order for failures regardless of completion order. Aborting rejects with the signal reason. Callbacks outside the specific failure boundaries above propagate their exceptions.
- Keep the copied Standard Schema v1 properties and the message boundary. The specification provides no shared issue codes or order. The [registry](../issue-codes/schema.md) defines the parameters behind the default messages. Use `withMessages` for application wording on a synchronous schema. The checked declarations use function properties for callbacks. Only the zero-argument boolean constructor advertises no throws. The package returns no generators and ships no patterns.

## Decision

Choose 2. Keep the Standard Schema interface of ADR 0052 and promote the entire entry point. The separate Temporal adapter has its own entry point.

| Law | Judge |
|---|---|
| A declaration takes each option and field once. A default is kept by reference, as any value given to a schema. Array positions determine the choices in order, even on a subclass. Validation and diagnostics use the same snapshot. A discriminated union needs at least one branch, with a distinct own literal in each. | Indexed JavaScript reads, throwing accessors and a native Set over generated lists |
| Checking a schema and invoking its reader agree on the function. Overflow reports the root. If any member of an issue union can have a path, every member uses `SchemaPath`. Reserve `readonly []` for unions whose members all report the root. | Node checks the actual path. TypeScript 7 and 6 check filtering, finding, grouping and prefixing issues. |
| Every visible option key in every branch must belong to the options of `object` or `optional` respectively. A missing setting contributes its default. | Both TypeScript compilers on literals and conditional arguments |
| The first successful branch wins. Each trial, tag lookup, migration and verification has its own work charge. The selected schema still validates the tag independently. | Native access counts and the laws of ADRs 0090 to 0096 |
| At a synchronous read boundary propagate callback exceptions unchanged. A throwing data access, a failed migration and a failed inverse have their own issue contracts. Ordered asynchronous checks reject with the original reason. | Node identity checks, fast-check schedules and Standard Schema consumers |

## Consequences

[ADR 0086](0086-promote-temporal.md) closes the Temporal issue union because a new function can return its own union. Here `parse` returns the same `SchemaIssue` for every schema. A new field type may need a new name in `schema.invalid_type` or a new code. A minor release may add a code, a name in `params.expected`, a kind of literal or an optional parameter. It may never remove or rename an existing one or change its meaning. Keep a default branch when switching on codes or expected types.

Changing a refusal limit, the order of issues or the treatment of absence requires a major version.

## Review condition

Revisit when a Standard Schema revision changes the validation protocol or a stored format needs a different migration or resource policy.
