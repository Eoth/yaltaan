# ADR 0071 — An element named by its key and by its index

- Date: 2026-12-25
- Status: accepted

## Context

`unique` and `each` name an element of a list by the key that `identity` finds in it, `{ key }`, so that an issue follows the element when the list is reordered ([ADR 0034](0034-rules-package.md)). A form engine reaches an element by its index. `refine` and `validateRules` asked the application for the way from one to the other, `resolveKey`, and stopped the error at the list without it ([ADR 0048](0048-angular-bridge.md)).

So the application searched for what the rule had just read: the rule goes through the list by index, and had the index of each element it named. The search that is written first, `findIndex`, makes the check quadratic, and the guides had to explain a table of the keys kept in a `WeakMap`. It was also easy to get wrong where lists nest, since the path given to `resolveKey` holds the indexes already found and not the keys.

## Options

1. **Do nothing.** The application keeps the search, ten lines for a list, and an error that no element shows when it forgets them.
2. **A search made by the bridge**, from the `identity` of the rule. The rule would have to expose it, and `each` those of the rules it applies at each level: a function `locate(values)` on `Rule` was written and passed the tests. It weighs 214 and 219 bytes in `yaltaan/rules-five`, 26 and 22 in `yaltaan/angular-adapter`, over both budgets, and builds a table of the keys at each check to find again what the check knew.
3. **The index beside the key**, `{ key, index }`: the rule writes what it knows. Kept.
4. **The index alone when the reader is a form engine**, by an option of the rule. Rejected: one rule serves the form and the server, and the issue would no longer say which element it is about.

## Decision

- **`ElementSegment { key, index }`**, exported by `@yaltaan/rules`, extends the `KeySegment` of `core`, which does not change: it is what `unique` and `each` write for an element whose `identity` holds a key. An element without a key is named by its index alone, as before.
- **`index` belongs to the values that the rule read**, and is only read with them. Another list may hold another element there: what keeps an issue longer than its values follows `key`.
- **`refine` and `validateRules` read `index` by default.** `resolveKey` stays, for a rule of the application whose keys come without one; it is called for every `{ key }` as before.
- **`@yaltaan/form` reads `key` alone**, since its items move while an issue stays.

## Measurements

On 2026-12-25, Node 24.21.0.

- **Bytes**, brotli, esbuild then Rollup: `yaltaan/rules-five` from 1,533 and 1,548 to 1,537 and 1,547, under its budget of 1,550; `yaltaan/angular-adapter` from 1,482 and 1,493 to 1,485 and 1,499, under its budget of 1,500.
- **Judge**: the scenarios of the pilot form in Angular Signal Forms, every error on its field, without a `resolveKey`; the errors of two nested lists, each on its element.
- **Growth**: a check whose rule finds a fault in every element takes, for eight times the elements, less than the geometric mean of 8 and 64 times as long, in the tests of `@yaltaan/angular`: proportional, not quadratic.

## Consequences

- A list needs no code of the application in Angular Signal Forms, nor behind `refine`.
- An issue on a list weighs one more property, also where it is sent as JSON; a comparison of paths as text or by `deepEqual` sees it.
- A `{ key, index }` read with other values than the rule's names the wrong element: the type and the guide say so, no check can.

## Review condition

A rule that names elements it does not read by their index; an engine that reaches elements by their key.
