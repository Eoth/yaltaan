# Issue codes of `@yaltaan/schema`

Every code that `@yaltaan/schema` can put in an `Issue`. A code is part of the package's public contract: an application matches on it to choose a message, so a code is never renamed, and it is removed only in a major version (from 1.0 on). Read [ADR 0019](../adr/0019-issue-and-code-registry.md) for the rules the verification gate applies to this table.

A row is never deleted: a removed code keeps its row, with the version that removed it in `Removed`.

| Code | Parameters | Meaning | Since | Removed |
|---|---|---|---|---|
| `schema.invalid_type` | `expected` | The value is not what `expected` names: a `string`, a finite `number`, a `boolean`, an `array`, a plain `object`, a `map` or a `set`. | 0.2 | |
| `schema.invalid_value` | `expected` | The value is none of the literals or options `expected` lists. | 0.2 | |
| `schema.missing` | | The object has no own key here, and the schema of the key is not optional. | 0.2 | |
| `schema.unknown_key` | | An object rejects this undeclared field or a record refuses this source or converted name. | 0.2 | |
| `schema.too_short` | `length`, `minimum` | The text has `length` UTF-16 code units, under `minimum`. | 0.2 | |
| `schema.too_long` | `length`, `maximum` | The text has `length` UTF-16 code units, over `maximum`. | 0.2 | |
| `schema.too_small` | `minimum` | The number or collection size is under `minimum`. | 0.2 | |
| `schema.too_large` | `maximum` | The number, key count or collection size is over `maximum`. | 0.2 | |
| `schema.not_integer` | | A whole number was required, and this one has a fraction. | 0.2 | |
| `schema.invalid_format` | `pattern` | The text does not match the regular expression whose source is `pattern`. | 0.2 | |
| `schema.too_many_issues` | `maximum` | The read stopped after `maximum` issues; this one comes last, at the root. | 0.2 | |
| `schema.refinement` | | A predicate refused the value at this path. | 0.2 | |
| `schema.no_match` | | No option of this union accepted the input. | 0.2 | |
| `schema.conflict` | | Outputs disagree, entries collide or an inverse fails to round trip. | 0.2 | |
| `schema.too_deep` | `maximum` | The path or active lazy depth reached the limit. | 0.2 | |
| `schema.too_complex` | | The read ran out of work units at this path. | 0.2 | |
| `schema.unreadable` | | Input access or encoding threw, or an array reported an invalid length. | 0.2 | |
| `schema.unknown_version` | | No own numeric version selects a declared schema. | 0.2 | |
| `schema.migration_failed` | `version` | Migration to this version threw or produced invalid data. | 0.2 | |
