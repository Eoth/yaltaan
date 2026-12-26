# ADR 0090 — Collections, alternatives and defaults

- Date: 2026-12-26
- Status: accepted

## Context

A form can have a dictionary of prices, coordinates, a set of tags and several shapes of payment. A field with a default has different input and output types. The rules for own properties, issues and fresh containers in ADR 0032 still apply.

## Options

1. **Native, or do nothing.** Loops and predicates can check each entry. They leave the caller to keep paths, inferred types and the Standard Schema answer in step.
2. **Follow valibot throughout.** Its string keys can disappear silently. Its map paths can retain arbitrary input and set paths lose the location.
3. **Keep the functions and specify each disagreement.** Use positions where a key has no representation in a schema path. Leave a discriminated union to callers who need the issues of a particular branch.

## Measurements

On 2026-12-26, Node 24.21.0, `node --input-type=module` with `v.safeParse` from valibot 1.5.0. A record of numbers read from JSON with the three reserved keys returned zero keys. A map of strings on both sides of the pair [3, 4] gave paths [3] twice, a set of numbers holding one string gave [null]. Intersecting two optional strings with defaults 'a' and 'b' on undefined gave one issue at the root. A dictionary of 10,000 integers under k0 through k9999 took 127,781 bytes of JSON (`Buffer.byteLength(JSON.stringify(input))`). This already allows a six-figure body of small fields. Keep the proposed key limit.

On 2026-12-26 under Node 24.21.0, `node --test packages/schema/src/evaluation.test.ts` checks two intersections on an empty object. Both supply the number 2. A second read fails in both cases, once on the optional string and once on the unknown key. `npx tsc -b` checks that the first output requires a number.

On 2026-12-26 under Node 24.21.0, use `node --input-type=module` to parse a record of arrays of numbers with a maximum key length of 50. One key of 100,000 ASCII letters with 1,000 empty strings takes 103,006 bytes of JSON. Checking the values too gave 1,001 issues and 100,077,962 bytes for `JSON.stringify(result.error)`. With a 600,000-letter key the same operation threw a RangeError. Skipping the value leaves one issue in each case, taking 100,080 and 600,080 bytes respectively.

## Decision

Option 3. Read structure before children, children in order, and keep the existing issue cap. Node checks outputs and paths, fast-check draws both valid and invalid data, and the differential tests compare both Standard Schema answers. The table names intentional differences from valibot 1.5.0.

| Function | Rule | Difference |
|---|---|---|
| `record(key, value)` | Own enumerable string keys of a plain object, at most 10,000. Reject each forbidden write name with `schema.unknown_key` before reading its value. Check the name first. Only a successful, safe and distinct output name permits a value read at the original name. A finite set of names requires none of them. | valibot skips the three names, accepts other object kinds and has no key limit. |
| `tuple(items)` | Exactly the declared length, including zero. A mismatch gives one size issue on the tuple. Read a hole as an array would. | `strictTuple` checks children even then and points to an index. |
| `map(key, value)`, `set(value)` | Native entries in insertion order, including subclasses, ignoring overridden iterators. At most one million entries, no more steps than the original size. Use [index, 0] and [index, 1] for a pair and [index] for a member. Reject a duplicate output with `schema.conflict`. | valibot uses the key or null, iterates through overrides and coalesces duplicates. |
| `union(options)` | First success on the original input. Discard failed trials including their issue counts. If all alternatives fail, give one `schema.no_match` at the union. Running out of work stops the entire read. | valibot can expose the only typed branch's child issues. |
| `intersect(options)` | Check all options on the original input. Combine successful outputs recursively by own name or equal-length array position. Identical values agree. Any other overlap, including two distinct maps or sets, gives `schema.conflict` at the first disagreement. | valibot reports the conflict at the intersection. |
| `withDefault(schema, value)` | As the outer field schema, accept absence. Substitute on absence and on explicit undefined, then validate the substitute as input. Pass null through to the inner schema. The output field is required. | Compare with `optional(schema, value)` for defined substitutes. An undefined substitute here still goes through the schema. |

Both lists of options must be nonempty. The named export `withDefault` survives a star re-export. Only the outermost field wrapper decides absence. A factory for a recursive schema belongs to ADR 0091.

## Consequences

Each branch can read the same getter. On stable data with pure callbacks, reads are deterministic. Idempotence requires a value-preserving walk. Filling defaults, stripping fields, converting values and changing identity observed by predicates are transformations. A default supplied on one side of an intersection can violate an absent optional field or a rejection policy on another. Keep the single pass on the original input. Running a conversion twice can itself change the result. Only required fields constrain the type of a merged object across branches. An index signature guarantees no individual name. Keep callable values, maps, sets and dates intact. A variable list of parts can guarantee only its fixed members. Two rejecting objects with different required fields cannot accept each other's keys. Extend a single rejecting declaration instead. An intersection can keep a field checked by just one side. Prefer disjoint fields to combining unchecked passthrough data.

## Review condition

An engine needs the failed branches, a caller needs to merge maps by key, or measured data exceeds the collection limits.
