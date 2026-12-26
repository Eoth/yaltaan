# ADR 0107 — Check Standard Schema in both directions on the same orders

- Date: 2026-12-26
- Status: accepted

## Context

The interface frozen in ADR 0052 lets an application replace either the schema or the form. ADR 0031 checks the shape of the interface. An engine can accept that shape and still put an error on the list instead of the field of one item. The examples for Angular and TanStack exercise different inputs.

## Options

1. **Do nothing.** The examples miss a reader that loses a field only when another field fails too.
2. **Make all three validators direct workspace dependencies.** Valibot already is one. This would add ArkType and make the workspace responsible for the version of Zod that Angular currently brings in.
3. **Extend the disposable project of ADR 0060.** Use the published interfaces of the four local tarballs and the real readers. Keep the two existing external form engines. This costs a separate install.

## Measurements

On 2026-12-26 with Node 24.21.0 and npm 11.19.0, in the temporary project of `bash tests/interop/run.sh` before installing the local tarballs, `du -sb node_modules` gave 110,704,853 bytes before and 115,888,269 after `npm install --ignore-scripts --no-audit --no-fund --save-exact --min-release-age=7 zod@4.6.7 arktype@3.0.11 valibot@1.5.0`. The install added two packages. `npm ls zod valibot arktype --all` showed that Angular Forms 22.3.0 already used that Zod. All three validators are MIT and have no runtime dependencies. The workspace manifest and lock file stay unchanged.

On the same machine, `bash tests/interop/run.sh` checked the consumers under TypeScript 7.0.2 and 6.0.2. The four schemas, each with and without rules, agreed on all 100 orders in Angular Signal Forms 22.3.0, TanStack Form 1.33.5 and the local form. With fast-check 4.11.0 and seed 107, 29 orders passed both stages, 11 failed only the refinement and 60 failed the schema.

## Decision

Choose option 3. For each generated order, compare the set of fields in error and the verdict against JavaScript predicates independent of every schema. Check the original schema and its refinement through Standard Schema v1, the form, Angular Signal Forms and TanStack Form. Compare the nodes that actually show errors, including the list, items and root. A missing reader, a misplaced or extra error field and an invalid success all fail the command.

| Input or stage | Fields in error |
|---|---|
| Name and each line's SKU | Each empty string or value of another type |
| Contact | Each of email and phone that is not a string |
| Lines | The list when empty and every quantity that fails `Number.isFinite(qty) && qty >= 1` |
| Refinement after a successful read only | Both contact fields if both are empty, and the SKU of every line sharing it with another line |

These differences in representation must preserve the exact set of fields in error.

| Reader or writer | Difference | Reason |
|---|---|---|
| Valibot | A path segment carries its property in `key` | Standard Schema admits a property or an object naming it. |
| Angular Signal Forms | Supply a function returning the ArkType schema | Angular calls a function as a schema selector. An ArkType schema is itself callable. |
| Angular Signal Forms | Give its signal a structured clone of each order | Angular adds a symbol to each item to track its identity. Other readers must see the original data. |
| TanStack Form | `lines[1].sku` names a field | Its form API addresses array items by bracketed index and properties by name. |
| Yaltaan form | Read issues on the item at its current position | The form replaces an index with the item's stable key (ADR 0044). |
| All readers | Compare sets of fields regardless of wording, order or multiplicity | Standard Schema specifies a message and an optional path. It assigns no common diagnostic code or ordering. |

## Consequences

The comparison covers complete models with bounded arrays, synchronous schemas and simple property names. Angular needs a model node to attach an error to. Missing nodes, keys containing separators, coercion and asynchronous checks are outside this comparison. The check runs separately from the workspace gate, in a job of its own on each push: it installs from the registry, which the gate does not. Its direct packages have exact versions; what they depend on is resolved at each run, under the `.npmrc` of the repository.

## Review condition

Revisit the table when a reader changes its addressing rules or the common model gains another kind of field.
