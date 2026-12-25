# ADR 0067 — A key of a collection costs what it costs a `Map`

- Date: 2026-12-25
- Status: accepted

## Context

`uniqueBy`, `intersectionBy`, `differenceBy`, `indexBy` and `countBy` ([ADR 0024](0024-collections-by-key.md)) put the key of each element in a `Map` or a `Set`, and state a linear cost. ECMAScript asks of a `Map` a time that is sublinear on average, and promises nothing for a given list of keys. V8 hashes a text of more than 16,383 code units by its length alone, a bigint by its low 64 bits, and an integer by a function without a seed that anyone can compute: keys chosen so that their hashes agree are compared one with another, and the time grows with the square of their number.

The keys of a list may come from outside. The question is whether the library answers for them.

## Options

1. **Native, or do nothing.** The cost of a key is that of the `Map` of the platform; the contract says so, and says what to bound. Kept.
2. **Read a long text by pieces**, along a tree of maps. It was written and measured: 2,000 texts of 17,000 units went from 2.4 s to 0.06 s, for 75 to 115 bytes in each function. Rejected: it answers for one family out of three. Bigints and integers stay quadratic, and the contract would promise what it does not hold.
3. **A hash of the library's own, with a seed**, for every key: some 300 bytes and several times the time of each lookup for all, against lists that few applications receive; and `indexBy` and `countBy` give a `Map` of the platform, which holds the keys whatever the library does.
4. **A tree of keys in order**, `O(n log n)` whatever the keys: numbers, bigints and texts have an order, objects and symbols have none, and each lookup costs ten times that of a `Map`.
5. **Cut a text key at 16,000 units**, as `unique` of `@yaltaan/rules` does ([ADR 0034](0034-rules-package.md)). Two different keys would be one: allowed to a validator that says so, not to a function that drops elements.

## Measurements

2026-12-25, Node 24.21.0, processor time of one call; Node 26.12.1 gives the same growth.

| Keys | Count | Time | In a row, or of 100 units |
|---|---:|---:|---:|
| texts of 17,000 units that differ by their end | 500, 1,000, 2,000 | 99, 437, 2,417 ms | under 1 ms |
| integers chosen for the low 16 bits of their hash | 8,000, 16,000, 32,000 | 63, 252, 1,002 ms | 2 ms at most |

The 32,000 integers hold in 335 kB of JSON; the 2,000 texts take 34 MB. Bigints equal in their low 64 bits: 13 times the instructions for four times the keys. `new Set(keys)` takes the same time as `uniqueBy`, to a few per cent. Texts under 16,383 units have a hash with a seed drawn at the start of the process: no family of them was found, nor looked for beyond a minute.

## Decision

- The five functions use the `Map` and the `Set` of the platform as they are. Each element costs two lookups at most, whatever its key: a law of the tests counts them.
- `@complexity` counts a lookup as a constant, as the documentation of any `Map` does. The guide says when it is not, and what to do: **bound the number of the elements that come from outside, and the length of their text keys**, before anything else reads them.
- `@yaltaan/rules` keeps its limit on the length of the keys of `unique`: a validator is where such a bound belongs.

## Consequences

- A list from outside is bounded by the application, by the size of the request or by a schema. At 10,000 elements, the integers above take a tenth of a second.
- The functions hold nothing that a `Map` would not have held, and weigh less than with the pieces: `uniqueBy` 252 bytes and not 327 (brotli, esbuild).

## To undo it

Nothing in a signature or a result depends on it: a function that answers for its keys can come later under the same name.

## Review condition

A `Map` of the platform whose hash has a seed for every kind of key; a use where a list from outside cannot be bounded.
