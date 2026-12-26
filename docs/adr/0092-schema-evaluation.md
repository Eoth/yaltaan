# ADR 0092 — Evaluate a schema before its callbacks

- Date: 2026-12-26
- Status: accepted

## Context

A predicate or conversion can assume the output type only after the whole node succeeds. An earlier sibling can already have failed. A union can discard a branch's issues while keeping its work charge (ADR 0091).

## Options

1. **Native, or do nothing.** Check and convert after parsing. This loses the position of a nested failure and requires a second walk.
2. **Follow valibot's checks.** A typed child can fail a check and still feed a parent check. This can expose a partially converted value.
3. **Wrap a successful read.** Compare the issue count on entry and exit. Reuse the walk and its paths. Derive fields before wrapping the object so a changed shape never inherits a callback that expects the original.

## Measurements

On 2026-12-26, Node 24.21.0, valibot 1.5.0, run with `node --input-type=module`. Both predicates rejected. The complete read called both and gave two issues. With `abortEarly` it called only the child and gave one.

```js
import * as v from 'valibot';
const fail = v.check(() => false);
const schema = v.pipe(v.object({ a: v.pipe(v.string(), fail), b: v.number() }), fail);
for (const abortEarly of [false, true]) {
  console.log(v.safeParse(schema, { a: '', b: 1 }, { abortEarly }).issues.length);
}
```

On 2026-12-26 under Node 24.21.0, `node --input-type=module` with a counter on the key listing primitive during `parse` alone. Intersect one stripping object per field of the input. Counting names returned by `Object.keys` before and `Reflect.ownKeys` after gives 5,049 → 100 names at 100 fields and 20,099 → 200 at 200. At 1,412 fields the old walk stopped after listing 997,576 names. The new walk succeeds with 1,412, including a private copy of the first field. The growth check is `node scripts/check-scales.ts --table schema`.

On 2026-12-26 under Node 24.21.0, after `bash scripts/build.sh`, the ten files of the `schema-object` fixture in `scripts/type-cost.ts` add 15,334 → 15,772 instantiations with TypeScript 7.0.2 and 12,181 → 12,163 with 6.0.3. Both settings of `exactOptionalPropertyTypes` give the same deltas. One pass collects optional names for both sides. The check in `node --test packages/schema/src/declarations.test.ts` compares 80 generated pairs with both compilers.

## Decision

Option 3. For stable input and pure synchronous callbacks the following laws hold. Node checks traces against JavaScript evaluation order. TypeScript checks both sides of each schema. Compare results through Standard Schema against valibot on the common domain.

| Operation | Rule |
|---|---|
| Read | Check structure first (kind, upper size limit, tuple length, discriminator). Visit children depth first in field, index or insertion order, key before value. Keep the final array minimum and unknown keys after declared children (ADR 0032). |
| `refine(schema, test)` | Run once on local success only. True keeps the value. False gives `schema.refinement` at this node. An enclosing callback needs this success too. Relational rules on declared paths belong to `@yaltaan/rules`. |
| `transform(schema, convert)` | Same precondition. Keep the input type and replace the output with the callback result. Neither wrapper passes on field absence. Use an outer optional or default. Callback exceptions propagate. |
| `parse(schema, input, { abortEarly: true })` | Same success or just the first issue. Stop at that issue. Union trials ignore early stopping because their issues are provisional. The issue cap still bounds each trial. A lower cap can shorten a failed trial and leave more work for the next one. Standard Schema keeps the full read. |
| `pick`, `omit`, `extend` | Work on object declarations. Keep field order and unknown key policy. Refuse undeclared selections. New entries replace like a spread. The names in `@yaltaan/core/object` operate on values. |
| `partial`, `deepPartial` | Let each field be absent, keeping existing optional fields and their exactness. New optional fields accept explicit undefined and skip defaults. Descend only in the deep form, through objects, optional and nullable wrappers, arrays, tuple positions, record and map values and set members. Keep keys, lengths and collection membership required. Other schemas are leaves, including callbacks, defaults, alternatives and lazy factories. |

Use one key domain for declaring, copying and merging fields. Accept own enumerable string names safe to write, with numeric spellings compared as JavaScript strings. Refuse symbol and hidden fields before copying a declaration. TypeScript can reject symbol keys but cannot see enumerability. Merging rejects unrepresentable keys and arrays with extra properties instead of dropping them. Copy an overlapping object into private storage once, even below a shared parent. A subsequent part pays only for its own fields. Node's own keys and property descriptors judge this rule.

TypeScript preserves a declaration or extension exactly when it sees one shape with only required literal names. A selection also needs a fixed tuple of single literal names. Apply the same test to each operand. An index signature, including a template pattern, describes possible keys without requiring even one. Two patterns can meet without either including the other. Do not compute overlaps.

For an uncertain operation, infer no safe input (`never`), expose unguaranteed output fields as `unknown` even under `passthrough`, and require a whole `codec` before writing. This gives up useful information even for disjoint patterns or alternatives with only reversible children. It prevents a possible replacement from inventing a required field, a field type or an inverse. TypeScript can erase a branch before a call. Name the union explicitly when that happens. Check the compiler's promises against Node on generated pairs of declarations. An erased child cannot promise its original fields after a deep patch. Tuple metadata is read-only.

A converted record name must be a safe string and distinct from earlier output names. A successful record or map key reserves its place even if its value fails. Report a reserved name or a collision at the original key. A merge must never write through a callback's return value.

## Consequences

The reader can skip a later getter. A discarded trial can still run callbacks. Supply pure, bounded functions. A transformed value may share storage and need not parse again. Build patches before attaching whole-object checks. Keep discriminators and recursive boundaries intact.

## Review condition

A patch needs to cross a recursive schema or to replace the discriminator, or full trials dominate the cost of stopping at the first issue.
