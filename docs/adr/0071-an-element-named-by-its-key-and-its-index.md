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
- **`@yaltaan/form` puts an issue on the item at `index`** of the list the rule read, then names it by the item's own key, which follows it when it moves. The first version read `key` alone. Without `identity` on the array it then took the key of the rule for one of the form's own, small integers: with elements of `id` 2, 1 and 0, the error of the first showed on the third. Two elements with the same key both gave their errors to the first of them.
- **An issue placed later**, by `placeIssues`, is read in the values of that moment: with `identity` the item at `index` counts only when it holds the key, which is looked for otherwise; without, `index` alone names an item, since no key outside the form is one of its own.

## Measurements

On 2026-12-25, Node 24.21.0.

- **Bytes**, brotli, esbuild then Rollup: `yaltaan/rules-five` from 1,533 and 1,548 to 1,537 and 1,547, under its budget of 1,550; `yaltaan/angular-adapter` from 1,482 and 1,493 to 1,485 and 1,499, under its budget of 1,500.
- **Bytes of the form**: `yaltaan/form-array` from 9,920 and 9,992 to 9,968 and 10,041, over its budget of 10,000 under Rollup; `yaltaan/form-realistic` from 7,954 and 8,000 to 7,960 and 8,022. The error on the wrong row is worth these 49 bytes: the budget goes to 10,100.
- **Judge**: the scenarios of the pilot form in Angular Signal Forms, every error on its field, without a `resolveKey`; the errors of two nested lists, each on its element.
- **Growth**: a check whose rule finds a fault in every element takes, for eight times the elements, less than the geometric mean of 8 and 64 times as long, in the tests of `@yaltaan/angular`: proportional, not quadratic.
- **Judge of the form**: its laws draw rules, and answers of a server, that name an item by its index, its key, a wrong key, or both. The first version breaks six of the eight families; the index used only where the item holds the key, five; the index used always, one.

## Consequences

- A list needs no code of the application in Angular Signal Forms, nor behind `refine`.
- An issue on a list weighs one more property, also where it is sent as JSON; a comparison of paths as text or by `deepEqual` sees it.
- A `{ key, index }` read with other values than the rule's names the wrong element: the type and the guide say so, no check can.

## Review condition

A rule that names elements it does not read by their index; an engine that reaches elements by their key.
