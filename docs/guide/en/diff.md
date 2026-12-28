# Differences and patches: what changed, as data

`import { apply, diff, fromJsonPatch, invert, toJsonPatch, type DiffOptions, type Patch } from '@yaltaan/core/diff';`

## The problem

A form is loaded, edited, and sent back whole: the server overwrites what another user changed meanwhile in fields this one never touched. A history keeps a full copy of the document at each step. An audit log says "the order was modified", not what in it. All three need the same thing: what changed between two values, as data that can be stored, sent, read, and done again on another copy.

## diff and apply

`diff(a, b)` gives the patch that makes `b` of `a`: a list of operations, each at a [path](path.md). `apply(value, patch)` does them on a value and returns a [Result](result.md).

```ts
import { apply, diff } from '@yaltaan/core/diff';

interface Contact {
  readonly name: string;
  readonly address: { readonly city: string; readonly zip: string };
  readonly note?: string;
  readonly phone?: string;
}
const loaded: Contact = { name: 'Ada', address: { city: 'Lyon', zip: '69001' }, note: 'vip' };
const edited: Contact = { name: 'Ada', address: { city: 'Paris', zip: '69001' }, phone: '0102' };
const patch = diff(loaded, edited);
patch; // → [{ op: 'replace', path: ['address', 'city'], value: 'Paris' }, { op: 'remove', path: ['note'] }, { op: 'add', path: ['phone'], value: '0102' }]
apply(loaded, patch); // → { ok: true, value: edited }
diff(edited, edited); // → []
```

```mermaid
flowchart LR
  a["a"] --> d["diff"]
  b["b"] --> d
  d -->|"patch: plain data"| p["apply"]
  c["a, or another copy of it"] --> p
  p -->|"Result"| r["b, sharing what did not change"]
```

- To store the patch as JSON, its values, keys and path segments must all survive a JSON round trip.
- Operations are done one after the other, each on what those before it have left.
- Nothing is changed in place. What no operation goes through keeps its reference: a component that compares references draws again only what changed.
- `apply` is strict: `add` wants the place free, `remove` and `replace` want something there. A patch made for another value stops at the first contradiction.
- `diff` compares two values of one type, and its patch says which: a `Patch<Contact>`, applied to a contact, gives a contact. `diff<unknown>(a, b)` compares any two, and `apply` then gives an `unknown`. On another contact than the one `diff` read, a type that is a union asks for care: a patch made for one of its cases may give another one a field of the first. So does a tuple with optional places: what a patch adds at one of them pushes along those that another tuple had filled.
- The type says no more than what `diff` sees. A copied array has its elements only: a match of `exec` that a patch goes through has no `index` any more. A symbol is not compared unless `symbols` asks for it, and stays as it was.

## What is compared, and how

Two objects are compared field by field, two arrays element by element. Whatever else differs is replaced whole: a date, a `Map`, a class instance, an object by an array. [`equal`](equal.md) says what differs, with the same options `equality` and `symbols`, so a patch is empty exactly when `equal` says the two values are.

| Case | What `diff` does |
|---|---|
| A field that holds `undefined`, against no field | They differ: `remove` or `add`. |
| A cycle encountered while walking the first value | A `TypeError`. Identical references and values taken whole are not searched for cycles. |
| An object with a field named `__proto__`, `constructor` or `prototype` | Replaced whole: no path writes to these names. |
| An array with a hole | Replaced whole. |
| Beyond 64 levels | Replaced whole, so that no path is longer than those `parsePath` reads. |

## A patch from outside

A patch that a browser sends is input like any other. `apply` never trusts it: an operation that is none, a place that does not exist, an index of a billion, a path through `__proto__` or of more than 64 segments give an issue that names the operation and the segment, never an exception nor half of the changes.

```ts
import { apply, type Operation } from '@yaltaan/core/diff';
import { parseJson } from '@yaltaan/core/string';

const order = { total: 12, lines: [{ sku: 'a' }] };
function receive(text: string) {
  const sent = parseJson(text, { maxLength: 4096 });
  if (!sent.ok) return sent;
  return apply(order, sent.value as Operation[]);
}

receive('['); // → { ok: false, error: { code: 'json.syntax', path: [] } }
const typo = receive('[{ "op": "replace", "path": ["totl"], "value": 0 }]');
typo; // → { ok: false, error: { code: 'path.missing', path: ['totl'], params: { index: 0, operation: 0 } } }
const refused = receive('[{ "op": "add", "path": ["__proto__", "isAdmin"], "value": true }]');
refused.ok ? '' : refused.error.code; // → 'path.forbidden_segment'
```

The patch may still ask for what the user has no right to change, and give a field another type: what it gives is `unknown` for the compiler. Check who may write each path, bound the number of the operations, and read the result with a [schema](schema.md) before you store it. An operation is data, as JSON gives it: `apply` may read a field of it more than once, so an object whose getters answer differently each time is not one.

## Lists: by index, or by key

Without a key, elements are compared by index. The ones both lists end with, the same texts or numbers or the very same objects, are set aside first: one element put in the middle of a list that shares the others is one operation. A list in another order is a change at every index. With `keyOf`, rows are matched by their key: one that changes place is moved, one that changes inside is changed there, whatever its index has become.

```ts
import { apply, diff } from '@yaltaan/core/diff';

const before = [{ id: 'a', qty: 1 }, { id: 'b', qty: 2 }, { id: 'c', qty: 3 }];
const after = [{ id: 'c', qty: 3 }, { id: 'a', qty: 5 }, { id: 'd', qty: 1 }];
const keyOf = (row: unknown) => (row as { id: string }).id;
const patch = diff(before, after, { keyOf });
patch; // → [{ op: 'replace', path: [{ key: 'a' }, 'qty'], value: 5 }, { op: 'remove', path: [{ key: 'b' }] }, { op: 'move', path: [{ key: 'c' }], to: 0 }, { op: 'add', path: [{ key: 'd' }], value: { id: 'd', qty: 1 }, at: 2 }]
apply(before, patch, { keyOf }); // → { ok: true, value: after }
```

- `apply` needs the same `keyOf`, the one [`get` and `set`](access.md) take.
- A key names the row that has it when its operation comes: patches of `diff` put end to end do what they do one after the other. Within one patch, operations that follow each other in a row named by its key keep to this row, even if one of them changes its key.
- As few rows as possible are moved. A key can still find a row after a reorder, but a destination index may now mean a different place.
- A list where a row has no key, or two rows the same, is compared by index: `keyOf` is asked about every list of the value, and answers `undefined` for the elements that have no key. An object or a function is no key either: it is the same as itself only, and a copy of the row would have another one.
- The issue `diff.conflict` says that a key is there already, that two rows have it, or that the list is too short for the index asked.

## Undoing

With `reversible`, the patch also holds what it takes out, and from where. `invert` turns it round.

```ts
import { apply, diff, invert } from '@yaltaan/core/diff';

const draft = { title: 'Offer', tags: ['new'] };
const saved = { title: 'Offer 2', tags: [] };
const done = diff(draft, saved, { reversible: true });
done; // → [{ op: 'replace', path: ['title'], value: 'Offer 2', old: 'Offer' }, { op: 'remove', path: ['tags', 0], old: 'new' }]
const undo = invert(done);
undo.ok ? apply(saved, undo.value) : undo; // → { ok: true, value: draft }
invert(diff(draft, saved)); // → { ok: false, error: { code: 'diff.not_invertible', path: [0, 'old'] } }
```

Such a patch is larger, and shows what was there: send the plain one where the old values must not go.

A patch written by hand is turned round as well, if its operations say as much. One thing `invert` cannot see: which field `keyOf` reads. Where an operation names a row by its key, `[{ key: 1 }, 'id']`, and changes that very field, the row has another key in the end, and the inverse looks for the old one: it finds no row, or another row that has taken this key, without an issue. In such a patch, name the row by its index, everywhere. `diff` never writes one.

## JSON Patch (RFC 6902)

A server may speak JSON Patch, whose places are texts: `/lines/0/qty`. `toJsonPatch` writes ours for it, `fromJsonPatch` reads one. Both take the value the patch is for: `/lines/0` does not say whether `0` is an element or a field, and an element named by its key has an index only in a given list.

```ts
import { apply, diff, fromJsonPatch, toJsonPatch } from '@yaltaan/core/diff';

interface Stock {
  readonly lines: readonly { readonly id: number; readonly qty: number }[];
  readonly 'a/b'?: number;
}
const stock: Stock = { lines: [{ id: 7, qty: 1 }], 'a/b': 1 };
const patch = diff(stock, { lines: [{ id: 7, qty: 2 }] });
toJsonPatch(patch, stock); // → { ok: true, value: [{ op: 'replace', path: '/lines/0/qty', value: 2 }, { op: 'remove', path: '/a~1b' }] }
const read = fromJsonPatch([{ op: 'test', path: '/lines/0/id', value: 7 }, { op: 'add', path: '/lines/-', value: { id: 8 } }], stock);
read; // → { ok: true, value: [{ op: 'add', path: ['lines', 1], value: { id: 8 } }] }
read.ok ? apply({ ...stock, lines: [{ id: 7 }] }, read.value) : read; // → { ok: true, value: { lines: [{ id: 7 }, { id: 8 }], 'a/b': 1 } }
```

| JSON Patch | Ours |
|---|---|
| `add` on a field that is there | `replace` |
| `test` | Done by `fromJsonPatch`: a failure is the issue `diff.test_failed`, a success leaves nothing in the patch. |
| `copy`, and `move` from one place to another | The value is copied into the patch, a list by its elements only. All together they bring 100,000 values at most, `maxCopied` to change it: thirty `copy` can ask for a billion. |
| `move` inside one list | `move` |
| `remove` of the whole document | Refused. |
| A pointer of more than 64 parts | Refused, `path.too_deep`: no path of ours is longer. |

The other way, a symbol in a path (`path.not_textual`) and a value that JSON does not hold, such as `undefined`, `NaN` or a date (`diff.not_json`), have no JSON Patch. Nor has an object with a `toJSON` method, whatever it gives, brought by the patch or changed inside: the server has something else in its place. A field that holds `undefined` or a function is one the server does not have: replaced here, it is an `add` there. What `invert` needs is left out.

## What it costs

`diff` and `apply` together weigh about 4 kB minified and compressed with brotli, the deep equality included. `diff` counts a shared value at each place it visits. After 10,000 repeated visits it compares and replaces whole everything that is left, shared or not. With `keyOf` it adds a sort's worth of work. `apply` copies each object and list on its way once, however many fields change; an operation that puts an element into a list, takes one out or moves one shifts those after it, as `splice` does.

## What it does not do

- It does not merge concurrent edits. A replacement can succeed on a different revision and overwrite a later edit. Check the revision before applying the patch. A JSON Patch `test` runs during conversion only.
- It does not freeze the old values in a reversible patch. Treat both snapshots as immutable until you have finished undoing changes.
- It sets no limit on the number of operations. Bound the document size and the operation count at the boundary. Many insertions, removals or moves in one long list take quadratic work. `maxCopied` only bounds the values brought in by copies and moves between places.
