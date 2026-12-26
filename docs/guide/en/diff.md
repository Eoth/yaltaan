# Differences and patches: what changed, as data

`import { apply, diff, type DiffOptions, type Patch } from '@yaltaan/core/diff';`

## The problem

A form is loaded, edited, and sent back whole: the server overwrites what another user changed meanwhile in fields this one never touched. A history keeps a full copy of the document at each step. An audit log says "the order was modified", not what in it. All three need the same thing: what changed between two values, as data that can be stored, sent, read, and done again on another copy.

## diff and apply

`diff(a, b)` gives the patch that makes `b` of `a`: a list of operations, each at a [path](path.md). `apply(patch, value)` does them on a value and returns a [Result](result.md).

```ts
import { apply, diff } from '@yaltaan/core/diff';

const loaded = { name: 'Ada', address: { city: 'Lyon', zip: '69001' }, note: 'vip' };
const edited = { name: 'Ada', address: { city: 'Paris', zip: '69001' }, phone: '0102' };
const patch = diff(loaded, edited);
patch; // → [{ op: 'replace', path: ['address', 'city'], value: 'Paris' }, { op: 'remove', path: ['note'] }, { op: 'add', path: ['phone'], value: '0102' }]
apply(patch, loaded); // → { ok: true, value: edited }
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

- A patch is plain data: `JSON.stringify` writes it if the values in it are JSON.
- Operations are done one after the other, each on what those before it have left.
- Nothing is changed in place. What no operation goes through keeps its reference: a component that compares references draws again only what changed.
- `apply` is strict: `add` wants the place free, `remove` and `replace` want something there. A patch made for another value stops at the first contradiction.

## What is compared, and how

Two objects are compared field by field. Whatever else differs is replaced whole: an array, a date, a `Map`, a class instance, an object by an array. [`equal`](equal.md) says what differs, with the same options `equality` and `symbols`, so a patch is empty exactly when `equal` says the two values are.

| Case | What `diff` does |
|---|---|
| A field that holds `undefined`, against no field | They differ: `remove` or `add`. |
| A value that contains itself | A `TypeError`, as `JSON.stringify` throws. |
| An object with a field named `__proto__`, `constructor` or `prototype` | Replaced whole: no path writes to these names. |
| Beyond 64 levels | Replaced whole, so that no path is longer than those `parsePath` reads. |

## A patch from outside

A patch that a browser sends is input like any other. `apply` never trusts it: an operation that is none, a place that does not exist, a path through `__proto__` give an issue that names the operation and the segment, never an exception nor half of the changes.

```ts
import { apply, type Patch } from '@yaltaan/core/diff';

const order = { total: 12, lines: [{ sku: 'a' }] };
const sent = JSON.parse('[{ "op": "replace", "path": ["totl"], "value": 0 }]') as Patch;
apply(sent, order); // → { ok: false, error: { code: 'path.missing', path: ['totl'], params: { index: 0, operation: 0 } } }
const hostile = JSON.parse('[{ "op": "add", "path": ["__proto__", "isAdmin"], "value": true }]') as Patch;
const refused = apply(hostile, order);
refused.ok ? '' : refused.error.code; // → 'path.forbidden_segment'
```

The patch may still ask for what the user has no right to change, and give a field another type. Check who may write each path, bound the number of the operations, and read the result with a [schema](schema.md) before you store it.

## What it costs

`diff` and `apply` together weigh about 2.5 kB minified and compressed with brotli, the deep equality included. `diff` reads each value once. `apply` copies each object on its way once, however many fields change.
