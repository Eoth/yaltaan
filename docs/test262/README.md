# Temporal under test262

Written by `bash scripts/test262.sh --write`, compared by the gate. Each `.tsv` file of this folder lists the tests that did not pass on one implementation, with their error; [ADR 0035](../adr/0035-test262-judge.md) says how they are run and what they mean for `@yaltaan/temporal`. `polyfill` is `temporal-polyfill`, the one to install; `js-temporal` is `@js-temporal/polyfill`, whose table [ADR 0078](../adr/0078-the-second-polyfill-judged.md) explains, and [the README of the package](../../packages/temporal/README.md#with-js-temporalpolyfill) says what an application that has it must know. `iterator.tsv` is not of Temporal: it judges `chunks`, `windows` and `zip` of `@yaltaan/core/collection`, under the names of the language ([ADR 0064](../adr/0064-lazy-groups-and-concurrent-mapping.md)).

test262 commit `0b4e0812022b18236b5276d2804948fdd9f71603`; node 26.12.1, v8 14.6.202.34-node.40, icu 78.3, tz 2026e.

| Area | Tests | native: not passed | polyfill: not passed | polyfill-full: not passed | js-temporal: not passed |
|---|---:|---:|---:|---:|---:|
| built-ins/Temporal/Duration | 540 | 2 | 3 | 3 | 10 |
| built-ins/Temporal/Instant | 467 | 0 | 1 | 1 | 4 |
| built-ins/Temporal/Now | 66 | 0 | 0 | 0 | 0 |
| built-ins/Temporal/PlainDate | 652 | 2 | 1 | 1 | 2 |
| built-ins/Temporal/PlainDateTime | 773 | 2 | 1 | 1 | 1 |
| built-ins/Temporal/PlainMonthDay | 199 | 0 | 0 | 0 | 1 |
| built-ins/Temporal/PlainTime | 493 | 0 | 0 | 0 | 5 |
| built-ins/Temporal/PlainYearMonth | 509 | 2 | 2 | 2 | 11 |
| built-ins/Temporal/ZonedDateTime | 901 | 2 | 0 | 0 | 3 |
| built-ins/Temporal/getOwnPropertyNames | 1 | 0 | 0 | 0 | 0 |
| built-ins/Temporal/keys | 1 | 0 | 0 | 0 | 0 |
| built-ins/Temporal/prop-desc | 1 | 0 | 0 | 0 | 0 |
| built-ins/Temporal/toStringTag | 2 | 0 | 0 | 0 | 0 |
| intl402/Temporal/Duration | 21 | 0 | 0 | 0 | 5 |
| intl402/Temporal/Instant | 17 | 4 | 0 | 0 | 2 |
| intl402/Temporal/Now | 3 | 0 | 0 | 0 | 0 |
| intl402/Temporal/PlainDate | 493 | 3 | 415 | 3 | 325 |
| intl402/Temporal/PlainDateTime | 483 | 4 | 400 | 3 | 316 |
| intl402/Temporal/PlainMonthDay | 90 | 0 | 40 | 1 | 30 |
| intl402/Temporal/PlainTime | 12 | 1 | 0 | 0 | 2 |
| intl402/Temporal/PlainYearMonth | 327 | 1 | 265 | 3 | 193 |
| intl402/Temporal/ZonedDateTime | 583 | 4 | 407 | 4 | 329 |

Tests that fail on all 4 implementations: 0.

## The methods of iterators

Why each test of `iterator.tsv` does not pass; one without a reason fails the gate.

| What is decided otherwise | Tests |
|---|---|
| a source is opened at the first step, not at the call: one that nobody reads is neither opened nor closed | `chunks/argument-effect-order`, `chunks/get-next-method-throws`, `chunks/iterator-return-method-throws`, `chunks/return-is-forwarded-to-underlying-iterator`, `chunks/return-is-not-forwarded-after-exhaustion`, `windows/argument-effect-order`, `windows/get-next-method-throws`, `windows/iterator-return-method-throws`, `windows/return-is-forwarded-to-underlying-iterator`, `windows/return-is-not-forwarded-after-exhaustion`, `zip/iterables-iteration`, `zip/suspended-start-iterator-close-calls-next`, `zip/suspended-start-iterator-close-calls-return` |
| no source is open yet, and none is to close, when an argument is refused or the reading of one throws | `chunks/argument-validation-failure-close-throws`, `chunks/argument-validation-failure-closes-underlying`, `windows/argument-validation-failure-close-throws`, `windows/argument-validation-failure-closes-underlying`, `zip/iterables-iteration-get-iterator-flattenable-abrupt-completion`, `zip/iterables-iteration-iterator-step-value-abrupt-completion`, `zip/padding-iteration-get-iterator-abrupt-completion`, `zip/padding-iteration-iterator-close-abrupt-completion`, `zip/padding-iteration-iterator-step-value-abrupt-completion` |
| `padding` is not read when there is no source to fill the place of | `zip/padding-iteration` |
| options that are no object are read as options without a mode, as everywhere in the library | `zip/options` |
| the sequence is a generator, not an object with the prototype of the helpers | `zip/result-is-iterator` |
