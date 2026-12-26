# Reading and writing by path: get, has, set, update, remove

`import { get, has, set, update, remove } from '@yaltaan/core/object';`

## The problem

A path often arrives as data: the field of a server error, the control of a form, a line of an import report. Reading it with `a?.b?.[0]` needs the path written in the code; writing it means one spread per level, by hand. The usual helpers answer `undefined` both for a missing field and for a field that holds `undefined`, change the object they are given, and create holes in arrays when an index lies past the end.

## get and has: read, and know why nothing is there

`get` returns a `Result`: the value, or an issue that says where the walk stopped. A field holding `undefined` is a value; a missing one is not.

```ts
import { get, has } from '@yaltaan/core/object';
import type { Path } from '@yaltaan/core/path';

const order = { lines: [{ sku: 'A1', qty: 2 }], note: undefined };
get(order, ['lines', 0, 'qty']); // → { ok: true, value: 2 }
get(order, ['note']); // → { ok: true, value: undefined }
get(order, ['lines', 3, 'qty']); // → { ok: false, error: { code: 'path.missing', path: ['lines', 3, 'qty'], params: { index: 1 } } }
const fromServer: Path = ['lines', 0, 'qty', 'unit'];
get(order, fromServer); // → { ok: false, error: { code: 'path.not_traversable', path: fromServer, params: { index: 3 } } }
has(order, ['note']); // → true
```

`path.missing` means the container is there but holds nothing at that segment; `path.not_traversable` means the value at that point cannot be walked by it. `index` is the segment where the walk stopped.

## set, update, remove: a copy with one place changed

A write copies the objects and arrays along the path and shares everything else. Nothing is ever changed in place, so frozen data works, and a write that changes nothing gives back the value itself.

```ts
import { remove, set, update } from '@yaltaan/core/object';

const form = { user: { name: 'Ada' }, tags: ['a', 'b', 'c'] };
set(form, ['user', 'name'], 'Grace'); // → { ok: true, value: { user: { name: 'Grace' }, tags: ['a', 'b', 'c'] } }
set(form, ['tags', 3], 'd'); // → { ok: true, value: { user: { name: 'Ada' }, tags: ['a', 'b', 'c', 'd'] } }
update(form, ['tags'], (tags) => tags.slice(1)); // → { ok: true, value: { user: { name: 'Ada' }, tags: ['b', 'c'] } }
remove(form, ['tags', 1]); // → { ok: true, value: { user: { name: 'Ada' }, tags: ['a', 'c'] } }
```

`set` may add the last segment: a new field, or the index equal to the length of an array (an append). Any other missing segment fails, unless you ask for it to be created: `createMissing: 'object'` creates objects, `'array-if-numeric'` an array where the next segment is a number. No write ever creates a hole: an index past the end fails.

```ts
import { set, update } from '@yaltaan/core/object';

interface Draft {
  readonly address?: { readonly city: string };
  readonly lines?: readonly { readonly qty: number }[];
  readonly visits?: number;
}

const draft: Draft = {};
set(draft, ['address', 'city'], 'Lyon'); // → { ok: false, error: { code: 'path.missing', path: ['address', 'city'], params: { index: 0 } } }
set(draft, ['address', 'city'], 'Lyon', { createMissing: 'object' }); // → { ok: true, value: { address: { city: 'Lyon' } } }
set(draft, ['lines', 0, 'qty'], 1, { createMissing: 'array-if-numeric' }); // → { ok: true, value: { lines: [{ qty: 1 }] } }
update(draft, ['visits'], (n) => (n ?? 0) + 1, { createMissing: 'object' }); // → { ok: true, value: { visits: 1 } }
```

## Elements by identity: the { key } segment

An index changes when a list is sorted or an element is removed. A `{ key }` segment designates the element whose key, read by your `keyOf`, is that key. The first match wins. The walk uses the element passed to `keyOf` without reading that slot again, even if a getter supplies it.

```ts
import { get, remove, set } from '@yaltaan/core/object';

const cart = { lines: [{ id: 'x', qty: 2 }, { id: 'y', qty: 5 }] };
const keyOf = (line: unknown) => (line as { id: string }).id;
get(cart, ['lines', { key: 'y' }, 'qty'], { keyOf }); // → { ok: true, value: 5 }
remove(cart, ['lines', { key: 'x' }], { keyOf }); // → { ok: true, value: { lines: [{ id: 'y', qty: 5 }] } }
const path = ['lines', { key: 'y' }, 'id'] as const;
const changed = set(cart, path, 'z', { keyOf });
changed.ok; // → true
changed.ok && get(changed.value, path, { keyOf }).ok; // → false
```

## What a segment designates

- A string or a symbol names an own enumerable field of a plain object (`Object.create(null)` included): never an inherited one such as `toString`.
- A number is an index of a plain array; `'0'` on an array, or `0` on an object, designates nothing. A path read by `parsePath` has one form per segment, so this only matters for a path built by hand.
- `Map`, `Set`, dates, class instances and primitives are not walked.
- `__proto__`, `constructor` and `prototype` are refused for a write, with the issue `path.forbidden_segment`. Each call reads the segments once in order and stops at the first failure, even when creating missing containers.
- Removing an array element splices it out: the elements after it move down one index.

## The compiler follows the path

A path written in the call is checked against the type of the value, one segment after the other: a misspelt field does not compile, the error names the fields that exist, and the editor completes each segment. What is found has the type of its place, and a write takes only what its place takes.

```ts
import { get, set, update } from '@yaltaan/core/object';

interface Invoice {
  readonly customer: { readonly name: string; readonly email?: string };
  readonly lines: readonly { readonly sku: string; readonly qty: number }[];
}

const invoice: Invoice = { customer: { name: 'Ada' }, lines: [{ sku: 'A1', qty: 2 }] };
const qty = get(invoice, ['lines', 0, 'qty']);
const doubled: number = qty.ok ? qty.value * 2 : 0;
doubled; // → 4
update(invoice, ['lines', 0, 'qty'], (n) => n + 1).ok; // → true
// @ts-expect-error "nmae" is not "name" or "email", and the compiler says so
get(invoice, ['customer', 'nmae']);
// @ts-expect-error a quantity is a number
set(invoice, ['lines', 0, 'qty'], 'three');
```

A path may lead to several places: a segment that is one field or another, or a path chosen before the call. What is found is then what any of them holds, and a write takes only what suits them all. And `createMissing` makes a container that holds nothing but what the path names: the compiler refuses it where the type of that container asks for more.

```ts
import { set, update } from '@yaltaan/core/object';

interface Box {
  readonly width: number;
  readonly height: number;
  readonly unit: 'cm' | 'in';
  readonly label?: { readonly text: string; readonly color: string };
}

const box: Box = { width: 1, height: 2, unit: 'cm' };
const side = (vertical: boolean) => (vertical ? 'height' : 'width');
// Both sides are numbers.
set(box, [side(true)], 3); // → { ok: true, value: { width: 1, height: 3, unit: 'cm' } }
// @ts-expect-error the path may lead to the unit, which takes no number
set(box, [side(true) as 'height' | 'unit'], 3);
// @ts-expect-error a label made with its text only would have no color: "incomplete", says the compiler
set(box, ['label', 'text'], 'fragile', { createMissing: 'object' });
update(box, ['label'], (label) => ({ color: 'red', ...label, text: 'fragile' }), { createMissing: 'object' }).ok; // → true
```

- An optional or nullable field is walked as what it holds, since `get` says by an issue that nothing is there.
- A path known at run time only, of type `Path` or with a segment of type `string`, is accepted as it is, and what it finds is `unknown`: check it with a schema. So is any path of an `unknown` value.
- In a function of your own whose field is a type parameter, the compiler cannot say yet what the place takes, and refuses the write. Give the path as a `Path`, and let the signature of your function check the value:

```ts
import type { Path } from '@yaltaan/core/path';
import { set } from '@yaltaan/core/object';

const form = { name: 'Ada', age: 36 };
const setField = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => set(form, [key] as Path, value);
setField('age', 37); // → { ok: true, value: { name: 'Ada', age: 37 } }
// @ts-expect-error an age is a number
setField('age', 'Ada');
```

- A numeric key of a record is written as JavaScript writes it: `['42']`, not `['042']` nor `[42]`, a number being an index.
- The compiler does not see everything: an index past the end, or a field of a class instance, which these functions do not walk, is an issue at run time. And `remove` gives back the type it was given: you vouch that the value can do without that field.

To take such a path in a function of your own, see [`ValidPath`](path.md#a-function-that-takes-a-path).

## Laws they keep

These laws assume stable inputs and a deterministic `keyOf`. The tests check generated cases against es-toolkit's lodash-compatible functions where the two agree.

- After a successful `set(x, p, v, options)`, reading the same path with the same options gives `v` if each `{ key }` still selects the same element. Changing the identifier can break that condition, as in the cart above. Every branch outside the path keeps its identity.
- When `get(x, p)` succeeds, `update(x, p, (v) => v)` and `set(x, p, get(x, p).value)` give `x` itself on a writable path.
- `has(x, p)` is `get(x, p).ok`; when it fails, the path up to `index` is there and the next segment is not.
- No call changes what it is given.

## What it costs

Minified and compressed with brotli: `get` alone about 580 bytes (es-toolkit's lodash-compatible `get`, 780), `set` alone about 1,190 (es-toolkit's `set`, 1,174, which changes its argument), all five about 1,290 (es-toolkit's five, 1,483).
