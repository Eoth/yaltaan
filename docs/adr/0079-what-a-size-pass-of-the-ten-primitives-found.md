# ADR 0079 — What a size pass of the ten primitives found, and their budget at its measure

- Date: 2026-12-25
- Status: accepted
- Amends: the figure of [ADR 0027](0027-ten-primitives-budget.md), whose option and reasons stand

## Context

ADR 0027 set the budget of `yaltaan/core-ten-primitives` to what was measured, 1,480 B, and asked for a pass that looks for bytes no decided behaviour requires, before the first stable version. Since then the scenario went from 1,472 and 1,466 B to 1,431 and 1,430 by esbuild and Rollup: `indexBy` looks its key up once, and the copies of a record are written in one place.

## Options

1. **Shorter code with the same behaviour.** Tried below: two bytes, for code that is harder to read. Rejected.
2. **Shorter messages.** `min 3, max 2` in place of `min 3 must be at most max 2` saves 6 B, and says less to who reads it. Rejected: ADR 0027 already counted 76 B for all the messages cut to one character.
3. **Fewer checks.** Each of them is a decided behaviour, listed in ADR 0027. Not reopened.
4. **The code as it is, the budget at its measure.** Kept.

## Measurements

Bytes of the bundle by esbuild, brotli, each change alone, on 2026-12-25; the last three also change what the code does:

| Change | Bytes |
|---|---:|
| one function for the four calls of `propertyIsEnumerable` | +6 |
| the same, the method taken once from `Object.prototype` | +16 |
| one function that writes `name: value` for the errors | +15 |
| one function that throws them | +18 |
| one function for the four calls of `Object.getPrototypeOf` | +3 |
| `merge` without its local variable | +6 |
| `pick` and `omit` without theirs | +3 |
| `omit` with one write in place of two | +1 |
| the symbols of a record filtered from `Reflect.ownKeys` | -1 |
| the entry of a mask read by one expression | -1, and +3 for `omit` alone |
| the option `equality` compared once | -2 |
| `++` for `+= 1` in the loop over an array | -2 |
| `paginate` by `Array.prototype.slice`, which keeps the holes of an array and asks a subclass how to build | -5 |
| the shorter message of `clamp` | -6 |
| the copy of a field in a function and not in a class, which loses it in a script that is not strict | -15 |

Brotli writes a repeated expression for two or three bytes: a function that gathers it costs its own declaration. What is left is said once already.

## Decision

The budget of `yaltaan/core-ten-primitives` is 1,440 B, the larger figure rounded up to ten bytes. Nothing of the code changes.

## Consequences

- 40 B less to grow by: a change that passes the line takes them back elsewhere, as ADR 0027 asks.
- The scenario stays at 2.2 times es-toolkit's, for the behaviours ADR 0027 lists.

## Review condition

That of ADR 0027: a `chunk` of the library in place of `paginate`, or a wish to hold one and a half times es-toolkit in public.
