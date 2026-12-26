# ADR 0095 — Read a saved value through each version

- Date: 2026-12-26
- Status: accepted

## Context

A draft can outlive several changes of shape. The schema of its original version must check it before any conversion. Even a well-typed conversion can produce a number outside a bound. A later conversion must never consume that number.

## Options

1. **Native, or do nothing.** A switch and a series of calls to `parse` leave the application to prove that every step exists and to carry paths and limits across reads.
2. **Dispatch again after each conversion.** A bad tag could skip a check or select an earlier step forever.
3. **Choose the start once and walk a fixed sequence.** Consecutive positive integers give each version one successor up to the last. TypeScript can require the complete set of conversions.

## Measurements

On 2026-12-26, Node 24.21.0, `node --input-type=module` with valibot 1.5.0. Only the last of six inputs passed. A thrown value escaped `safeParse`. The migration boundary therefore needs its own handling of exceptions.

```js
import * as v from 'valibot';
const tag = v.object({ version: v.literal(2) });
for (const version of [undefined, -1, 1.5, '2', 3, 2]) console.log(v.safeParse(tag, { version }).success);
const fail = v.pipe(v.object({ version: v.literal(1) }), v.transform(() => { throw 1; }));
try { v.safeParse(fail, { version: 1 }); } catch (error) { console.log(error); }
```

## Decision

Option 3. Take a snapshot of two tables at construction. The first has exactly the own keys 1 through N, N at least one. Each schema takes a plain object with its own matching numeric `version` literal. Its output can be transformed. The second has exactly the keys 1 through N − 1. Function i takes output i and returns input i + 1. Use pure, synchronous, bounded functions. A malformed table is a programming error. TypeScript checks the links, including missing functions, on literal tables.

| Input or step | Result |
|---|---|
| Outside plain objects | `schema.invalid_type` at the object |
| Absent or inherited tag, any non-number including a numeric string, non-finite, negative, zero, fractional or future number | `schema.unknown_version` at `version`, without coercion |
| Own integer i in 1 through N | Read schema i on the original object. Keep its issues on failure. |
| Successful read below N | Apply the corresponding migration once. Require the next tag and read the next schema on the result. Repeat only on success. |
| Migration throws or the result fails the tag or schema check | Stop with one `schema.migration_failed` at the saved object. `params.version` names the destination in both cases. |
| Successful read at N | Return its output. |

The law is the composition of the suffix of checks and conversions starting at i. A valibot pipeline for each suffix judges the result through Standard Schema. Node checks the order, tags, paths and failure boundary. The same read carries the issue, work and recursion limits throughout. Each attempted migration spends one work unit. A getter or proxy trap that throws during a read gives `schema.unreadable` at the failing input path or, for generated data, at the draft (ADR 0093). Exceptions from schema callbacks outside the migration propagate (ADR 0092).

## Consequences

The position of a rejected generated field may have no counterpart in the saved object. Report the failed destination there without retaining generated data or a thrown value. As with a discriminated union, a tag may be read again by its schema. Use stable data. This format has no gaps, downgrades or alternative tag names.

## Review condition

An existing storage format needs sparse versions or a separate envelope, or an application needs field-level diagnostics for generated data.
