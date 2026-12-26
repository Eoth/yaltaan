# ADR 0094 — Check the inverse of a schema

- Date: 2026-12-26
- Status: accepted

## Context

A transformation can have the same input and output types and lose information. A form needs to write decoded values, including defaults and alternative shapes. Its values can also have been edited since the read.

## Options

1. **Native, or do nothing.** Write a conversion next to every call to `parse`. The conversion has to reproduce the container walk, paths and limits.
2. **Trust the first inverse that returns.** Even `String` accepts a great many values outside the output of a numeric transformation. A different branch can also claim its result on the next read.
3. **Run the walk backwards and check the candidate forwards.** Pay for validation when writing. Keep the existing forward reader and the Standard Schema interface.

## Measurements

On 2026-12-26 under Node 24.21.0, after `bash scripts/build.sh`, run with `node --input-type=module`. Both reads succeed. Writing the output of the second through an identity function would give the first input and change the value from `one` to `!one`.

```js
import * as s from '@yaltaan/schema';
const a = s.transform(s.string(), (text) => '!' + text);
const b = s.transform(s.literal(1), () => 'one');
const u = s.union([a, b]);
console.log(['one', 1].map((x) => s.parse(u, x)));
```

On 2026-12-26 under Node 24.21.0 with Callgrind 3.26.0, `node scripts/check-scales.ts --table schema` counted 8,073,169, 16,131,478 and 32,241,259 instructions to encode 128, 256 and 512 objects with a boolean or a converted number. For 16, 32 and 64 nested objects around one conversion the counts were 378,984, 747,792 and 1,484,912. Both ratios of successive increases round to 2.00. The number of visits includes replaying earlier alternatives.

On the same day, `node --test packages/schema/src/codec.test.ts` checks 1,000 compositions against valibot and 1,000 candidate outputs against the round-trip law. In the shared budget test an unsuccessful branch reserves 600,000 array slots. One value can still use the next branch, but the second value cannot repeat the reservation.

## Decision

Option 3. For stable data and pure synchronous callbacks, each successful `encode(s, x)` gives an input `i` for which `decode(s, i)` succeeds and `equal(decoded.value, x)` holds. A reversible schema supplies such a candidate for each output within the limits. There is no promise to recover an original spelling or a stripped key. Core equality judges the law, Node checks the wire value and valibot checks forward reads on their common domain. TypeScript judges whether an inverse is available.

| Operation | Rule |
|---|---|
| `decode` | Another name for `parse`, including its callback and limit rules. |
| `codec(schema, encode)` | An opaque field like a transformation. Keep the decoder. The callback takes the whole output and returns the original input type. It can meet any value at run time. |
| Primitives, containers, fields, refinements | Carry evidence of an inverse through every child including keys. Run predicates on the checked forward result. Preserve absence and explicit undefined separately. Write the decoded default through its child. |
| Union | In declaration order try the inverse of each option. Read the candidate through the entire union and compare with the requested value. Discard failed trials. A discriminator still chooses by literal. |
| Transformation, erased schema, lazy definition or intersection | Require an explicit whole inverse. Neither a type annotation, a recursive reference nor merging outputs proves how to recover an input. |
| Failure | Return issues. A value changed by the round trip gives `schema.conflict`, exhausted alternatives give `schema.no_match`, and an exception during encoding gives `schema.unreadable`. Never inspect a thrown value. |

Use the default read bounds of ADR 0093. Charge provisional reads and comparisons to the reverse walk, even on failure. Give the final forward read and comparison their own allowances. Compare plain data within these bounds, including dense arrays, dates, Temporal values and native maps and sets with identity keys or members. Treat shared values as equal immediately. Application functions and native enumeration have the same limits as during parsing.

## Consequences

The type checker proves the presence of a conversion. Its inverse law remains a runtime obligation. Ambiguous formats can need a whole inverse to choose another representation. A fresh object used as a set member or map key loses identity. No search over combinations of spellings, omitted fields or merged alternatives is attempted. Keep application conversions in recipes until two uses need the same one.

## Review condition

A real payload requires another output kind, a recursive inverse or a configurable write budget, or the cost of checking overlapping alternatives dominates a form submission.
