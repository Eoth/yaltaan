# Selecting fields: pick, omit and redact by a mask

`import { pick, omit, redact, type Mask } from '@yaltaan/core/object';`

## The problem

An application keeps rewriting the same three functions: keep only some fields of an object (what a screen or an API answer needs), drop some (a password before sending a user to the browser), hide some (a card number before writing a log). The usual versions take a list of key names, one level deep: a nested field takes one call per level, a field inside each element of an array takes a loop, and a field renamed in the model is silently no longer dropped. A secret then leaks into a log, and nothing fails.

## A mask, shaped like the value

A mask names fields the way the value nests them: `true` takes a field whole, a nested mask walks into it, and a mask on an array applies to each of its elements.

```mermaid
flowchart LR
  value["{ name, password, address, lines: [{ sku, price }] }"] -->|"omit, mask { password: true, lines: { price: true } }"| result["{ name, address, lines: [{ sku }] }"]
```

```ts
import { omit, pick, redact } from '@yaltaan/core/object';

const user = {
  name: 'Ada',
  password: 's3cret',
  address: { city: 'Paris', zip: '75001' },
  lines: [{ sku: 'a', price: 3 }],
};
omit(user, { password: true, lines: { price: true } }); // → { name: 'Ada', address: user.address, lines: [{ sku: 'a' }] }
pick(user, { name: true, address: { city: true } }); // → { name: 'Ada', address: { city: 'Paris' } }
redact(user, { password: true }); // → { ...user, password: '***' }
redact(user, { password: true }, { replacement: null }); // → { ...user, password: null }
```

## The compiler checks every field

The keys of a mask are checked against the type of the value, at every depth and inside arrays. Your editor offers the real fields as you type, and a misspelt or renamed field is a compile error, even beside a correct one. The result has the type of what is left: after `omit(user, { password: true })`, reading `.password` does not compile.

```ts
import { omit, pick, type Mask } from '@yaltaan/core/object';

interface User {
  readonly name: string;
  readonly password: string;
  readonly address: { readonly city: string };
}
const ada: User = { name: 'Ada', password: 's3cret', address: { city: 'Paris' } };

const safe = omit(ada, { password: true }); // → { name: 'Ada', address: { city: 'Paris' } }
// @ts-expect-error the password is no longer there
void safe.password;
// @ts-expect-error "passwrd" is no field of User, and the compiler says so
const wrong = (): unknown => omit(ada, { name: true, passwrd: true });
const reusable: Mask<User> = { address: { city: true } };
const chosen = pick(ada, reusable);
chosen.address?.city; // → 'Paris'
chosen.name; // → undefined
```

A literal mask keeps the type of a declared field it selects, even beside an index signature. With a variable of type `Mask<User>`, `pick` and `omit` make fields optional wherever the choice can leave them out. With `redact`, a field that might be hidden can also hold the replacement, including `'***'` if the options might omit `replacement`.

A type may refer to itself, such as a tree or the usual `Json` type of a payload: a mask goes as deep as you write it, and the copy of a `Json` is a `Json`. On a value whose type is `unknown` (data just parsed from JSON), any key goes; the functions still check at run time that the mask is made of `true` and plain objects.

## What is walked, and what is taken whole

| Value | What a mask does |
|---|---|
| Plain objects (and objects from `Object.create(null)`) | Selects among their own enumerable string keys; the copy keeps the prototype, so a dictionary without prototype stays one. |
| Arrays | Applies the mask to each element; holes stay holes. |
| Anything else: `Map`, `Set`, dates, class instances, functions… | Takes the value whole. The compiler only accepts `true` for a date or a `Map`. |

```ts
import { omit } from '@yaltaan/core/object';

const parsed = JSON.parse('{ "__proto__": { "isAdmin": true }, "name": "Ada" }') as unknown;
const copy = omit(parsed, {}); // → JSON.parse('{ "__proto__": { "isAdmin": true }, "name": "Ada" }')
(copy as { isAdmin?: boolean }).isAdmin; // → undefined
```

A `"__proto__"` key in the data stays an ordinary key of the copy: it never becomes its prototype, and nothing reaches `Object.prototype`, whatever the keys of the value or of the mask.

- A getter is read once, and only when its field is kept; what it throws reaches you unchanged.
- Symbol keys are ignored unless you pass `{ symbols: true }`, when selecting fields. A [path](access.md) can name a symbol directly.
- What the mask does not walk into is shared with the value, not copied: `omit(user, { password: true }).address === user.address`.
- A mask may refer to itself, to walk a tree (`mask.children = mask`).

## Comparing only some fields

`equal` takes the same masks, to compare all the fields but some, or only some: see [deep equality](equal.md#comparing-only-some-fields).

## What it costs

The import of `omit` costs 562 bytes with esbuild and 553 with Rollup, minified and compressed with brotli. Each call walks as far as the mask takes it.

## What it does not do

- A mask does not validate the input. Check the shape of an incoming order before picking fields for a packing slip. A class instance or a value from another realm can pass through whole. For plain data, list the fields the printer needs with `pick` so a new private field stays out.
- A masked copy is shallow outside the selected branches. Mutating a shared address changes the original too. Use `structuredClone` when you need separate mutable copies of cloneable data.
- The depth of a walk comes from the data: arrays that nest thousands deep, or a tree under a mask that refers to itself, overflow the call stack (a `RangeError`), and a cycle is not detected. Bound the depth and the size of what comes from outside before you select from it. For [merging](reshape.md), choose explicitly whether arrays replace or extend the old ones.
- The types assume that the record and mask describe their own enumerable fields, and keep copied symbols optional even with `symbols: true`. Keys described only by the same index signature share one union of possible values, so even an untouched key may appear to hold a replacement.
- After `merge`, `defaults` or masking a dictionary, TypeScript can mistake an own field such as `toString` for an inherited method, so check the value before calling it.
- An index signature can widen a field even when their keys cannot overlap in a merge or fill, and can still give a possible value for a key that `omit` removed.
- TypeScript compares shapes, never identities. A value known only as an `ArrayBufferView`, after `ArrayBuffer.isView`, is typed as if it were walked, and a plain object with the members of a `WeakRef` as if it were taken whole. Narrow such a value to its class first.
- `redact` returns the replacement you give, `undefined` included. Without `exactOptionalPropertyTypes`, options typed `RedactOptions<number>` that hold `replacement: undefined` give a field typed `number | '***'`. Leave the option out, or turn that setting on.
