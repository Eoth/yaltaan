# ADR 0087 — What a second reading of the stable modules changed

- Date: 2026-12-26
- Status: accepted
- Amends: the budgets of [ADR 0083](0083-promote-reactive.md), [ADR 0124](0124-promote-cache.md) and [ADR 0125](0125-promote-async.md); the issues of [ADR 0084](0084-promote-path.md) and [ADR 0086](0086-promote-temporal.md)

## Context

Eleven modules are `@stable` and none is published. A second reader went through nine of them, all but `core/result`, promoted first, and `core/object`, read again with its own promotion. One question: what would only a major version repair? The tests, the laws and the planted faults were green on every point below, because each checks the contract as it was written, and the contract was wrong or silent there.

## Options

1. **Take the tag back** from each module with a finding, and promote it again later. The findings are small, and the records of promotion stay true for the rest.
2. **Correct before the first version**, each correction with a test that fails without it, and say here what was left as it is.
3. **Leave them for later.** Each is a change of type, of error or of issue: later is a major version.

## Measurements

On 2026-12-26, Node 24.21.0, one core.

20,000 calls that share one signal, `withTimeout` around a task that answers at once:

| Calls | One listener a call | One listener a signal |
|---:|---:|---:|
| 2,000 | 175 ms | 56 ms |
| 4,000 | 350 ms | 97 ms |
| 8,000 | 1,578 ms | 168 ms |
| 20,000 | 6,956 ms | 245 ms |

`addEventListener` looks for the same listener among those already there, so the cost was the square of the calls: a server that gives every task the signal of its shutdown pays it.

Bytes, brotli, by esbuild and Rollup:

| Scenario | Before | After | Budget before | Budget |
|---|---:|---:|---:|---:|
| `yaltaan/core-async` | 1,232 / 1,249 | 1,327 / 1,345 | 1,250 | 1,350 |
| `yaltaan/core-cache` | 1,797 / 1,814 | 1,889 / 1,899 | 1,815 | 1,900 |
| `yaltaan/core-reactive` | 997 / 998 | 1,003 / 1,014 | 1,000 | 1,020 |

## Decision

Option 2.

**Cost.** `core/async` and `memoAsync` put one listener on a signal, whatever the number of calls that wait on it, and take it away with the last. An error thrown while one call hears the abort keeps none of the others from hearing it.

**Types that let a wrong program compile.** `set` of a `SourceNode` and of an `Lru` is a property, no longer a method: a method's parameters are compared both ways, so a source of numbers passed for a source of numbers or texts, and received a text.

**Errors.**

- `slugify` ended the call stack on a run of more than four million marks. It takes them one at a time.
- `truncate` and `derived` read what they are given once: what they check is what they use.
- `addBusinessDays` throws a `RangeError` when `days` is not a whole number, where it said `temporal.too_large`. A weekend with a day out of 1 to 7 is a `RangeError`, as `firstDayOfWeek` already was; it is checked where no error of the caller can be taken for a limit of Temporal.
- A `pivotYear` out of 0 to 9900 is refused whatever the format, not only by one that has `yy`.
- What the clock of a cache throws was said to be `never`. It is said, and tested, method by method.

**Issues.** `temporal.format_mismatch` gives `index`, as `path.syntax` and `number.syntax` do, and `temporal.too_long` gives `length` beside `maximum`, as those of paths and numbers do. Where every issue of a type is about a whole text, as in `@yaltaan/temporal` and `core/number`, its `path` is typed `readonly []`. `PathIssue` keeps `Path` for all: beside the path of a segment refused, the type of an empty list would leave a union on which `includes` takes nothing.

**Types that promised too much, or refused too much.** `chunks`, `windows`, `zip`, `findHidden` and `mapConcurrent` return an `IteratorObject` or an `AsyncIteratorObject`, not a generator: the helpers of the language return those, and can then take their place in a minor version. `startOf` and `endOf` take a unit known only as `CalendarUnit`, with the day a week starts on.

**Left as it is**, each of these widening later or being a matter of taste:

- `compare` of a sort key is a method on purpose, so that a comparator of texts is taken for a key that is a text. The guide says that the compiler does not check the two together.
- The type parameters of `latest<T, I>` and `memo<I, K, V>` are not in one order. They are inferred, and almost never written.
- Some options take an explicit `undefined` and some do not. Taking it is a minor version.
- `union` and `intersect` name one thing in `@yaltaan/temporal` and another in `@yaltaan/schema`: two entry points, never one import.
- `startOf` of an object whose class extends one of Temporal gives an object of Temporal, as Temporal itself does. The type says the class it was given, and the documentation says it.

## Consequences

Three budgets grow by 20 to 100 B. A program that names the return type of `chunks` as a `Generator`, or calls its `return` without asking whether it is there, no longer compiles. Nobody has one: nothing is published.

A second reading now comes with each promotion, before its record is accepted, since the planted faults cannot find a contract that is wrong.

## Review condition

A module read again that shows a point only a major version repairs: the list of what to look for then grows, here, by that point.
