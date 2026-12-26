# ADR 0075 — Arrays are compared by index, or by key with the fewest moves

- Date: 2026-12-25
- Status: accepted

## Context

A row put first in a list changes the element at every index. What a reader calls the change is one row in; what a comparison by index finds is a change in each. Rows most often have an id, and `get` and `set` take a `keyOf` that names an element by it (`{ key }` in a `Path`). `ARCHITECTURE.md` §7.5 asks for both comparisons, and for `move` operations.

## Options

1. **By index only.** Enough for a list that grows at its end. A patch for a sorted table rewrites it.
2. **A longest common subsequence** of the elements, by equality, without keys: the shortest patch, in time and memory that grow with the product of the two lengths. 10,000 elements ask for 100 million comparisons, on data that may come from outside. Rejected; the elements that both lists end with, the same by `===`, are set aside instead, for the cost of reading them: with those of the same index at the start, that answers for one place edited.
3. **By key when the caller gives one.** The rows of both lists are matched by a `Map`; those that change place are the ones outside a longest increasing subsequence of their old indexes, found in `O(n log n)`. Kept, with 1 where no key is given.
4. **Guess the key** (`id`, `key`, `uuid`): a list whose `id` is not one would be compared in silence by the wrong thing. Rejected.

For `apply`, an operation in the middle of an array moves the elements after it. A balanced tree does each in the logarithm of the length. It was written, a splay tree with its keys, and measured against the array of the platform.

## Measurements

2026-12-25, Node 24.21.0, time of one `apply`, the best of 3 to 15, both in turn on a machine that was busy: the ratios count more than the figures.

| Patch | Rows | Array | Tree |
|---|---:|---:|---:|
| One row taken out by its index | 1,000 | 0.01 ms | 0.7 ms |
| One row taken out by its index | 10,000 | 0.01 ms | 2.9 ms |
| One row taken out by its index | 100,000 | 0.4 ms | 30 ms |
| One row moved by its key | 1,000 | 0.2 ms | 1.3 ms |
| One row moved by its key | 10,000 | 1.3 ms | 6.5 ms |
| One row moved by its key | 100,000 | 19 ms | 74 ms |
| 100 rows moved by their keys | 1,000 | 0.5 ms | 2.0 ms |
| 100 rows moved by their keys | 10,000 | 2.0 ms | 6.9 ms |
| 100 rows moved by their keys | 100,000 | 26 ms | 74 ms |
| A field changed in each row, by its key | 1,000 | 1.1 ms | 1.7 ms |
| A field changed in each row, by its key | 10,000 | 6.6 ms | 16 ms |
| A field changed in each row, by its key | 100,000 | 87 ms | 214 ms |
| As many moves as rows | 1,000 | 0.9 ms | 3.7 ms |
| As many moves as rows | 10,000 | 61 ms | 50 ms |
| As many moves as rows | 100,000 | 6,282 ms | 825 ms |

The tree has to be built before the first element moves, and read back at the end; it wins only where the operations on one list are tens of thousands. It adds some 430 bytes to `apply` alone, 1,684 without it (brotli, esbuild).

## Decision

- `diff(a, b, { keyOf })` compares two arrays by key when every element of both has one and none has it twice; `null`, `undefined` and an element whose key is `undefined` have none. Nor has one whose key is an object or a function: it is the same as itself only, so that two `equal` rows would have two keys, one taken out and the other put in where nothing changed, by a patch that finds no row once it has been JSON. A key is read in what `equal` compares. Any other pair of arrays is compared by index. The choice is made for each pair: a list of rows by key, the tags of each row by index.
- **In an array compared by key, operations name elements by `{ key }`**, so that a patch still finds its row where another copy has it at another index; the position is given aside, `at` for `add`, `to` for `move`. What is added or put under a key must have that key, or the patch is malformed: whoever reads the path knows what the patch brings.
- **Order of the operations**: what changes inside the rows, the rows taken out from the last, the moves, the rows brought from the first. Each is needed, and no fewer moves would do.
- **`move` stays inside one array.** `to` is counted once the element has left, as in RFC 6902. An element that goes to another list is taken out here and added there: `diff` does not search for it.
- **`apply` without `keyOf`** finds no element by a key: an issue, not an exception, since the patch may be the one at fault. Keys are read once, when a patch first asks for one: changing the field a key is made of does not lose the row. A key that two elements have, or have had meanwhile, names neither: `diff.conflict`.
- **An index past the end is refused**, whatever it is: no hole is made. An array that has one is replaced whole by `diff`, and `apply` keeps those it finds.
- **`apply` changes an array of the platform.** A row that a key names is where it was last as long as nothing before it has moved, and is looked for in the whole list otherwise. The cost where a patch moves elements is the product of its operations and of the length, and is published as such.

- **A patch that changes a key, or puts one in twice, is not undone.** `apply` finds a row by the key it had first; `invert`, which has neither the value nor `keyOf`, leaves the same names, and they are looked for in the result, where the row has another key: it is missing, or another row has its key and is changed in its place, without an issue. The same where the patch puts in, by an index, a second row with a key that it uses: the inverse starts from a list where the key names neither, and is refused with `diff.conflict` if it asks for a key before it takes that row out. A law draws patches of all kinds on a list of three rows, and finds none that is not undone but of these two kinds. `diff` writes no such patch, since the two rows it compares have the same key, and since a list where a key is there twice is compared by index. One written by hand must neither change, in a row that it names by its key, what the key is made of, nor put in another row with this key; the contract of `invert` says so. To see it, `invert` would have to take the value and `keyOf`, and do the patch again: not worth it for an operation that an index names as well.

## Consequences

- A patch from outside with as many operations as the list has elements costs their square, at the speed of a copy of memory: see the last rows of the table. The guide says to bound the number of the operations, as that of any list from outside.
- Two rows with the same key turn the comparison of that list to indexes, without a word: the patch is still right, and longer. `indexBy` of `@yaltaan/core/collection` says which key is there twice.

## To undo it

The tree would come back without a change of signature or result: only the published cost names it.

## Review condition

Patches of more than some ten thousand operations on one list, in an application of ours; a use where an element that changes list has to keep its identity.
