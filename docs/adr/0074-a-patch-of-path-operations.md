# ADR 0074 — A patch is a list of operations on paths, read and never trusted

- Date: 2026-12-25
- Status: accepted

## Context

An application that saves what changed in a form, keeps a history or sends its edits to a server needs the difference between two values, as data, and a way to do it on another copy. `ARCHITECTURE.md` §7.5 fixes that a patch uses `Path`, not JSON Pointer; that `diff` refuses cycles; that `apply` never changes what it is given. It leaves open what the operations are, what is not compared field by field, and what `apply` does of a patch that anyone may have written.

## Options

1. **Native, or do nothing.** The platform has no difference of two values: `structuredClone` copies, `Object.assign` lays fields over others. Kept for what they do: a whole value sent back needs no patch.
2. **JSON Patch (RFC 6902) inside.** A standard, with libraries on every server. Its places are texts, which `core/path` keeps at the boundary: `/list/0` is an element or a field according to the value, an element cannot be named by its key, `undefined` and symbols do not exist. Rejected inside, provided at the boundary.
3. **A tree shaped like the value**, as the changesets of json-diff-ts. Shorter where many neighbours change; no order between the operations, so no element that moves, and a field of the data may bear the name of a marker. Rejected.
4. **A list of operations on `Path`**, with the names of RFC 6902, done one after the other. Kept.

## Measurements

2026-12-25, esbuild 0.28 minified, brotli 11, one diff and its application:

| Library | Exports | Bytes |
|---|---|---:|
| just-diff 6.0.2, just-diff-apply 5.5.0 | `diff`, `diffApply` | 1,112 |
| json-diff-ts 5.1.2 | `diff`, `applyChangeset`, `revertChangeset` | 2,188 |
| rfc6902 6.0.0 | `createPatch`, `applyPatch` | 3,150 |
| fast-json-patch 3.2.0 | `compare`, `applyPatch` | 3,383 |
| `@yaltaan/core/diff` | `diff`, `apply` | 3,971 |

Ours counts the keys and the moves of [ADR 0075](0075-arrays-by-key-and-moves.md), and `equal`, 1,595 of these bytes: `diff` and `equal` say the same of the same values, dates, maps and native objects included.

## Decision

- **Operations**: `add`, `remove` and `replace` at a `path`; `move` comes with arrays ([ADR 0075](0075-arrays-by-key-and-moves.md)). Each applies to what those before it have left. An empty path is the whole value. The patch is plain data: JSON where the values are.
- **`add` is strict**: a field that is there already is an issue, `diff.conflict`, as a missing one is for `remove` and `replace`, `path.missing`. A patch made for another value is refused at its first contradiction, and an operation has one that undoes it. RFC 6902 lets `add` replace: the conversion turns it into `replace`.
- **`diff` returns the patch itself**, not a `Result`: every pair of values has one. A cycle in what it walks is a mistake of the caller: a `TypeError`, as `JSON.stringify` throws. What is taken whole is not searched for one.
- **What is walked** is what `get` and `set` walk: records of prototype `Object.prototype` or `null`, and arrays. Anything else that `equal` finds different is replaced whole, by reference: a class instance, a `Map`, a date, a function. A record with a field named `__proto__`, `constructor` or `prototype` is replaced whole as well, since no path writes there: the law holds for every value, and `apply` keeps refusing these names.
- **Bounds of `diff`**: a path has 64 segments at most, as those `parsePath` reads; what is deeper is replaced whole. So is what is met again once 10,000 records or arrays have been met at more than one place. The first holds wherever a patch is read, too: a longer path makes it malformed, and a longer pointer of a JSON Patch is `path.too_deep`. Without the first, a value 10,000 levels deep that changes at each of them gives paths of 50 million segments in all; without the second, thirty records that each hold the next one twice give a billion places.
- **`apply(patch, value)` reads the patch and trusts nothing of it**: an operation that is none, a name that would reach a prototype, a place that is not there, an index past the end are issues that say which operation and which segment. Nothing that it holds is called, nor anything of the value: arrays, paths and the patch are read by their indexes, since an array may have a `slice` of its own that gives the array itself, which `apply` would then change, and even the `slice` of the platform asks the array for the constructor of its copy. No exception, no array of the size a patch names. The first issue ends it: nothing is half done, since the value never changes.
- **A record or an array is copied once**, when an operation first enters it, and changed in place from then on; the rest is shared. Wide records that change in each field cost their width, not its square. Of an array, the copy holds the elements and the holes, and no other field. Read by index, 10,000 elements are copied with one taken out in 0.013 ms, against 0.006 by `slice` (Node 24.21.0, 2026-12-26).
- **A patch says the type of the values it is between**: `diff` of two `T` gives a `Patch<T>`, which `invert` keeps, and `apply` gives a `T` for no other. The type has a field that no code can write, so that an array of operations, written by hand or read from outside, is no `Patch<T>`: what `apply` makes of it is `unknown`, and asks for a schema. Values of two types are compared by `diff<unknown>`.
  - The field is required. If it were optional, any array of operations would be a patch of whatever type the place that takes it expects.
  - The field is covariant: two values of a type are also two values of any wider one, so a `Patch<Contact>` is a `Patch<{ name: string }>` and a `Patch`, never the reverse. An invariant one would refuse `const patch: Patch<Contact> = diff(…)` for two literals, whose type is narrower. What it would refuse with reason, a patch between two values of one case taken for one of the whole union, `diff` of two values of the union gives as well: it is the limit below.
  - Known limit: `T` is certain of what `diff` sees. It does not see the fields of an array beside its elements, and a copy has none: the `index` and the `input` of a match of `exec` are typed, and missing once the match has been copied. Nor does it see symbols, unless asked: where a symbol says which case of a union a record is, the copy keeps the symbol of the first value beside the fields of the second. The first is what no JSON holds either; the second is cured by `symbols: true`.
  - Known limit: `T` is certain for the value that `diff` read, or one equal to it. Another value of a type that is a union may be of another case than the two compared, and a field that both cases have takes the type it has in the first. No type of a patch can say this, short of `unknown` for all.
- **Turning a patch round** asks for what it took out. `diff` writes it if told `reversible`, in fields that `apply` does not read: `old`, and for an element named by its key the index it had, `at` where it is removed and `from` where it moves. `invert` reads nothing but the patch; an operation that lacks one of them is an issue. It does not have `keyOf`, hence the limit of [ADR 0075](0075-arrays-by-key-and-moves.md) on a patch that changes a key. Off by default: a patch that is sent should not show what was there.
- **JSON Patch (RFC 6902)** is converted, not applied. `fromJsonPatch(document, value)` gives a patch of ours, `toJsonPatch(patch, value)` a document; both need the value, since `/list/0` is an element or a field according to it, and an element named by its key has an index only there.
  - `test` is done when the document is read, and leaves nothing in the patch: a failure is an issue. Keeping it would give our format an operation that `diff` never writes.
  - `copy`, and `move` from one place to another, become an `add` of a copy of what is there. Thirty `copy` of a field into itself ask for a billion values: all together they bring 100,000 at most, `maxCopied` to change it. What is copied of a value that JSON holds is what JSON writes of it: the elements of an array whether an enumeration gives them or not, none of its other fields, and each place apart where one object is at several. All that is copied is therefore counted.
  - `add` on a field that is there, or on the whole document, is a `replace`; `remove` of the whole document is refused, since nothing would be left to give back.
  - What JSON does not hold is an issue, not a silent `null`: `undefined`, `NaN`, a date, a symbol key, a value inside itself. So is what `JSON.stringify` writes as something else: a record or an array with a `toJSON`, of its own or inherited, and a text from `JSON.rawJSON`. The same holds of the value the patch is for, which the server has as JSON writes it: a patch that goes inside an object with a `toJSON` is an issue, since the server has no such place; a field that holds `undefined` or a function is not there, so that it is added where the patch replaces it, and nothing is written where the patch takes it out. The document, once sent, gives what the patch gives here, or it is not written. `-0` is written `0`, which `equal` takes for the same.
- **Budget**: 4,200 bytes for `diff` and `apply` together, `yaltaan/core-diff` in `bench/size/budgets.tsv`: 1.24 times fast-json-patch, the closest in what it does, under the one and a half times that `ARCHITECTURE.md` §9.1 allows.

Judges: `util.isDeepStrictEqual` for what `diff` finds; a model that changes a deep copy in place for what `apply` does; for JSON Patch, its 112 conformance tests ([tests/json-patch](../../tests/json-patch/README.md)), a model written from the text of the RFC, and `JSON` itself for what is copied and what is written; for the calls, the same data with a trap under each name of the prototypes of arrays and objects.

## Consequences

- Two applications of the same patch give equal values; a patch does not say which version it was made for. An application that wants to refuse a stale one compares a version of its own.
- The names `op`, `path` and `value` are those a reader of RFC 6902 knows; `path` is not a text.

## To undo it

Before 1.0, a change of format is a minor version. After it, a patch that an application has stored is a contract: another format would come beside this one.

## Review condition

A native difference of two values; a use that needs more than 64 levels; a store of patches whose size shows the tree of option 3 to be worth it.
