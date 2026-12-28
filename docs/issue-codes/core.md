# Issue codes of `@yaltaan/core`

Every code that `@yaltaan/core` can put in an `Issue`. A code is part of the package's public contract: an application matches on it to choose a message, so a code is never renamed, and it is removed only in a major version (from 1.0 on). Read [ADR 0019](../adr/0019-issue-and-code-registry.md) for the rules the verification gate applies to this table.

A row is never deleted: a removed code keeps its row, with the version that removed it in `Removed`.

| Code | Parameters | Meaning | Since | Removed |
|---|---|---|---|---|
| `path.syntax` | `index` | The text of a path breaks the grammar at code unit `index`. | 0.1 | |
| `path.too_long` | `length`, `maximum` | The text of a path is `length` code units long, over `maximum`. | 0.1 | |
| `path.too_deep` | `maximum` | The text of a path, or a JSON Pointer, holds more than `maximum` segments. | 0.1 | |
| `path.not_textual` | `index` | The segment at `index` has no text form: a symbol, a `{ key }` segment, a number that is no index. From a patch, `operation` too, the place of its operation. | 0.1 | |
| `path.forbidden_segment` | `index`, `segment` | The segment at `index` is `__proto__`, `constructor` or `prototype`, refused for a write. From a patch, `operation` too. | 0.1 | |
| `path.missing` | `index` | The value holds nothing at the segment at `index` of the path: a field absent, an index at or past the end or on a hole, no element with that key. From a patch, `operation` too. | 0.1 | |
| `path.not_traversable` | `index` | The value at the segment at `index` cannot be walked by it: a primitive, a `Map`, a class instance, a number on a record, a string on an array; or, in a patch, a `move` elsewhere than in an array. From a patch, `operation` too. | 0.1 | |
| `issue.external` | `message` | An issue read from another Standard Schema validator; `message` is its message, `cause` the foreign issue. | 0.1 | |
| `collection.duplicate_key` | `first` | Two elements of a collection have the same key: the issue's path gives the position of the second, `first` that of the first. | 0.1 | |
| `number.syntax` | `index` | The text of a number breaks the grammar at code unit `index`, the first one that no number has there; the length of a text that stops too soon. | 0.1 | |
| `number.too_long` | `length`, `maximum` | The text of a number is `length` code units long, over `maximum`. | 0.1 | |
| `number.out_of_range` | | The value is beyond the largest finite number, or not zero and nearer to zero than the smallest. | 0.1 | |
| `number.inexact` | `digits` | The value has `digits` significant digits, more than the nearest number keeps. | 0.1 | |
| `number.not_integer` | | An integer was required: the number has a fraction, or is `NaN` or infinite. | 0.1 | |
| `diff.conflict` | `index`, `operation` | The value is not the one the operation `operation` of a patch expects at the segment at `index` of its path: the place an `add` takes is held, several elements have the key, or the array is too short for the index asked. | 0.1 | |
| `diff.malformed` | | A patch is no patch; the issue's path is the place in it of what is wrong. | 0.1 | |
| `diff.not_invertible` | | An operation of a patch does not hold what its inverse needs, the field of the patch that the issue's path names. | 0.1 | |
| `diff.not_json` | | A patch brings a value that JSON does not hold, or writes as another one, at the place in the patch that the issue's path names. | 0.1 | |
| `diff.test_failed` | `operation` | The value does not hold what the `test` operation `operation` of a JSON Patch asks. | 0.1 | |
| `diff.too_large` | `maximum`, `operation` | What the `copy` and `move` operations of a JSON Patch bring elsewhere holds more than `maximum` values, from the operation `operation` on. | 0.1 | |
| `json.syntax` | | The native JSON reader refused the text. | 1.0 | |
| `json.too_long` | `length`, `maximum` | The JSON text has `length` UTF-16 code units, over `maximum`. | 1.0 | |
| `url.empty_path` | | No segment was supplied. | 1.0 | |
| `url.invalid_segment` | | The segment at the issue's index is missing, a non-string, empty, a dot or double dot, or contains an unpaired surrogate. | 1.0 | |
| `url.too_long` | `maximum` | The raw path including slashes exceeds `maximum` UTF-16 code units. The reader stops at the limit, so it cannot report the full `length`. | 1.0 | |
