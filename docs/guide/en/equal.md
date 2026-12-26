# Deep equality: do two values hold the same data?

`import { equal, type EqualOptions, type EqualMasks } from '@yaltaan/core/equal';`

## The problem

`===` tells whether two objects are the same object, not whether they hold the same data: the form's initial values and its current values are two objects even when the user changed nothing. `JSON.stringify(a) === JSON.stringify(b)` depends on the order of the keys, loses dates, `Map`, `Set`, `undefined` and `NaN`, and throws on a cycle. Node's `util.isDeepStrictEqual` does not exist in the browser.

## Comparing two values

```ts
import { equal } from '@yaltaan/core/equal';

const saved = { name: 'Ada', tags: ['admin'], since: new Date(0) };
const current = { since: new Date(0), tags: ['admin'], name: 'Ada' };
equal(saved, current); // → true
equal(saved, { ...current, tags: ['admin', 'audit'] }); // → false
equal({ total: Number.NaN }, { total: Number.NaN }); // → true
```

Record keys may come in any order. Array elements must come in the same order.

## What is compared, and how

| Value | Equal when |
|---|---|
| Primitives | They are the same by SameValueZero: `NaN` equals `NaN`, `0` equals `-0` (see below to tell zeros apart). |
| Plain objects (and objects from `Object.create(null)`) | They have the same own enumerable string keys, holding equal values. A key holding `undefined` is still a key. |
| Arrays | Same length, equal elements at each index. A hole differs from `undefined`. |
| `Map` | Same size, the same keys (as `has` finds them), equal values. |
| `Set` | Same size, the same elements (as `has` finds them). |
| `Date` | Same time value; two invalid dates are equal. |
| Typed arrays (`Uint8Array`…) | Same type, same length, equal numbers. |
| Temporal objects | Their own `equals` says so; a `Temporal.Duration`, which has none, has the same ten fields. |
| `ArrayBuffer`, `SharedArrayBuffer`, `DataView` | They give access to the same bytes, wherever these are in their buffer. A buffer whose bytes were transferred holds none. |
| `RegExp` | Same source, same flags. `lastIndex`, the place where a search stopped, does not count. |
| `Error` and its native subclasses, `DOMException` | Same type, name, message, `cause`, `errors` and own fields (`code`…), compared deeply. The stack does not count. |
| `URL`, `URLSearchParams`, `Intl.Locale` | Same text. The order of the parameters counts: call `sort()` first if it means nothing to you. |
| `Headers`, `FormData` | The same entries, in the same order (`Headers` sorts its own). A `File` equals itself only. |
| Wrapper objects (`Object(1)`) | They hold the same primitive. None equals the primitive itself. |
| Anything else: class instances, functions, `Promise`, `Blob`, `WeakMap`… | They are the same object. |

A `Set` holds objects by identity, so two sets of objects are equal only if they hold the same objects: this is what `Set` itself means by "the same element".

```ts
import { equal } from '@yaltaan/core/equal';

equal(new Map([['fr', { label: 'Français' }]]), new Map([['fr', { label: 'Français' }]])); // → true
equal(new Set(['a', 'b']), new Set(['b', 'a'])); // → true
equal(new Set([{ id: 1 }]), new Set([{ id: 1 }])); // → false
equal({ draft: undefined }, {}); // → false
```

An ordinary class instance is compared by identity because only its class knows what makes two instances the same: call its own method, or compare the data it holds. The class of your own errors is one: `class NotFound extends Error {}` gives objects that equal themselves only.

```ts
import { equal } from '@yaltaan/core/equal';

const failed = (status: number) => new Error('Not saved', { cause: { status } });
equal(failed(409), failed(409)); // → true
equal(failed(409), failed(500)); // → false
equal(/a+/g, /a+/g); // → true
equal(new Uint8Array([1, 2]).buffer, new Uint8Array([1, 2]).buffer); // → true
```

A native object equals only itself when its content cannot be read at once (`Promise`, `Blob`, `File`, `Response`), cannot be listed (`WeakMap`, `WeakRef`), when it does something rather than holds something (`AbortController`, `Intl.NumberFormat`, a stream), or when some browsers do not have it yet (`URLPattern`, `SuppressedError`).

An object is read by the methods of its type: a `toString` or a `valueOf` written on one of them changes no answer. Maps and sets use their own size, methods and iteration. Typed arrays use their own length. An override can hide elements or make the comparison run indefinitely. Borrowing a native prototype can cause a `TypeError`. A record borrowing an array or typed array prototype differs from a genuine array of that type. Reading a `DataView` after its buffer was transferred or shrunk out of reach throws a `TypeError`. Borrowing the prototype of an error is enough to be one: an error is what its fields say.

```ts
import { equal } from '@yaltaan/core/equal';

const disguised = Object.assign(/secret/, { toString: () => '/public/' });
equal(disguised, /public/); // → false
equal(disguised, /secret/); // → true
equal(Object.create(TypeError.prototype), new TypeError()); // → true
```

## Options

```ts
import { equal } from '@yaltaan/core/equal';

equal(0, -0); // → true
equal(0, -0, { equality: 'SameValue' }); // → false
const id = Symbol('id');
equal({ [id]: 1 }, { [id]: 2 }); // → true
equal({ [id]: 1 }, { [id]: 2 }, { symbols: true }); // → false
```

- `equality: 'SameValue'` compares primitives as `Object.is` does, so `0` and `-0` differ (useful for a value that is divided by later).
- `symbols: true` compares the own enumerable symbol keys of plain objects too; by default they are ignored, as by every object function of Yaltaan.

## Comparing only some fields

A form's value often differs from its saved copy only in fields nobody edits: an id the server assigns, an `updatedAt` stamp. `omit` names the fields never compared, `pick` the only ones compared, with the masks of [`@yaltaan/core/object`](object.md): `true` for a field, a nested mask to walk into it, and a mask on an array applies to each element.

```ts
import { equal } from '@yaltaan/core/equal';

const saved = { id: 1, updatedAt: '2026-10-01', name: 'Ada', lines: [{ id: 7, sku: 'a' }] };
const current = { id: 1, updatedAt: '2026-10-25', name: 'Ada', lines: [{ id: 8, sku: 'a' }] };
equal(saved, current); // → false
equal(saved, current, { omit: { updatedAt: true, lines: { id: true } } }); // → true
equal(saved, current, { pick: { name: true, lines: { sku: true } } }); // → true
```

The compiler checks each field of the mask against the type of the first value, at every depth, in the call as in a constant written before it: `{ omit: { updatedat: true } }` does not compile, and your editor offers the real fields as you type. For a value that may be missing, or is of one type among several, the mask names the fields of any of them. Under `pick`, a field that both values lack is equal, and one that only one value has differs. The type accepts at most one mask. Passing both from JavaScript throws a `TypeError`, even for identical inputs. A mask walks into plain objects and arrays only: under a `Map`, a date or a class instance, it compares the value whole.

## Structures that contain themselves

Two values are equal when walking them side by side never finds a difference. A structure that refers to itself is therefore compared without looping forever, and the walk remembers pairs after the first 64, separately for each mask.

```mermaid
flowchart LR
  a["a: { name: 'n', self: a }"] -->|"self"| a
  b["b: { name: 'n', self: b }"] -->|"self"| b
```

```ts
import { equal } from '@yaltaan/core/equal';

const a: Record<string, unknown> = { name: 'n' };
a['self'] = a;
const b: Record<string, unknown> = { name: 'n' };
b['self'] = b;
equal(a, b); // → true
```

Very deep structures (tens of thousands of levels) are compared without overflowing the call stack.

## What it costs

`equal` alone weighs about 1.6 kB minified and compressed with brotli, masks included. Comparing two small values (a form's worth of data) allocates no memory table; a table of the pairs already compared appears only past a few dozen objects, where it starts saving time.

## What it does not do

- It cannot detect an edit made in place when both arguments still point to the same object. Save a separate snapshot before editing.
- It does not check the shape of the data. With `pick: {}`, any two plain records compare equal. Validate incoming data before using it.
- It compares array positions, including those of two instances of the same array subclass. It ignores extra fields on arrays. For an unordered list of objects, compare sets of their unique ids if only membership matters.
- It does not isolate a comparison from code in getters or proxies. Reads can throw, and a getter that returns a fresh object at each step can defeat cycle detection.
