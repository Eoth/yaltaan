# ADR 0115 — Check the whole draft before resetting a form

- Date: 2026-12-26
- Status: accepted

## Context

A claim keeps the receipt when its line changes to kilometres. Submission omits it. A saved claim may outlive the schema and anyone who can edit storage can repeat a line key. A direct reset rejects a repeated key with an exception and gives no positions.

## Options

1. **Native storage and a recipe alone.** JSON can carry the version and most controls. Each caller would have to reproduce the identity comparison and both array limits, including for nested lists.
2. **Read before resetting.** Use the current codec for writing and a versioned schema for reading. One separately imported function checks the result against the form description. The application decides when to replace current edits.
3. **Add saving and loading to every form.** This charges every editor for storage policy. Catching an exception around reset would also confuse a listener failing after the write with a rejected draft.

## Measurements

On 2026-12-26 with Node 24.21.0, after `bash scripts/build.sh` with the schema of ADR 0095, `node scripts/size-report.ts` measured 10,024 / 10,003 B for form-array and 8,013 / 7,989 B for form-realistic, minified and Brotli compressed by esbuild / Rollup. The same command gave the same sizes after adding the reader. Re-exporting the reader from the main entry changed the minified output of esbuild for form-realistic and raised gzip from 8,741 to 8,742 B. A separate entry keeps both outputs unchanged.

Run `bundleScenario` from `scripts/lib/bundle.ts` on those entries with no externals. The source hook that removes the new internal exports yields identical hashes for both bundlers. Appending `export { parseDraft } from '@yaltaan/form/draft';` to each scenario in memory adds 501 / 479 B to form-array and 556 / 573 B to form-realistic. These figures isolate the reader. The application's choice of storage schema and migrations costs extra.

On the same build, `node scripts/check-load.ts` measured 143.9 for compilation and 2.1 for execution of the whole new entry, in thousandths of the instructions to compile the Temporal polyfill. `node bench/pilot/cross-framework.ts` passed ADR 0053 with 1,363 lines against 1,603 and 114 interactions and 264 acceptance scenarios on each of five pages.

On 2026-12-26, `node scripts/check-scales.ts --table '@yaltaan/form(/draft)? '` counted 933,698, 1,846,796 and 3,676,523 instructions to read 128, 256 and 512 distinct keys respectively. The second increase is 2.00 times the first. Run `node --test packages/form/src/draft.test.ts` for the expense migration, generated round trips, rejected drafts and limits.

## Decision

Choose option 2. Add a second entry to the package of ADR 0043, `@yaltaan/form/draft`. Store the value returned on successful encoding of `{ version, raw: form.raw.get() }` with the current schema. Read with `parseDraft(form, schema, input)` and pass only a success to `form.reset`. The last schema must produce that envelope with the complete raw type. Use stable data, stripping objects, bounded collections and strings, and pure synchronous conversions. Bound the stored bytes before decoding.

| Step | Result |
|---|---|
| Read and migrate | Use ADR 0093 and 0095. Keep their issues and paths. An escaping callback exception gives `schema.unreadable` at the root. |
| Check the current raw tree | Follow every group and list, including omitted branches. An undefined root cannot be reset to undefined. Reject it at `raw`. |
| Count items | Respect each `maxLength` and the form's `maxItems` across lists. Cap drafts at 10,000 items even if the form allows more. Refuse an excessive list before checking its rows. |
| Check identity within each list | A blank key fails. Compare the rest by SameValueZero after truncating strings to 16,000 UTF-16 code units. Give every member of a repeated class, including the first, one `rules.unique` at its numeric row and identity path under `raw`. These paths name the migrated value. |
| Return | With any issue, return only issues. Otherwise return the raw value. In both cases the form is untouched. |

Conversions can expand a short input. Give the check of the final tree its own limits. As in ADR 0093, stop before entering a container at depth 64, counting `raw`. Reserve at most a million group slots, items and identity segments altogether. At issue 1,001 stop with `schema.too_many_issues` at the root. Use the same defaults as a fresh form to limit item construction, even when the editor accepts longer lists from a trusted source.

For a representable raw tree with valid identities and within the limits, encoding, storing, reading and resetting gives the same raw tree. Node's strict deep comparison judges the round trip. The first and last indices of each string and the `unique` rule independently identify repeated keys. Reset judges whether a read value can be written.

## Consequences

The application owns the storage format, retention and handling of sensitive fields. Hidden and disabled inputs survive. Touched flags, generated item keys, submission state, replies and pending checks are absent. Reset sets a clean baseline and clears server issues. Existing validation follows the normal rules for unchanged and changed inputs. An incomplete text can be saved. A failed encoding, including a non-finite number, must leave the previous draft intact. Use a reversible field for a Temporal date (ADR 0106). A JSON round trip also requires JSON-safe encoded values.

## Review condition

Revisit if another storage format needs different semantics, if reset rejects a successful read of stable data, or if an editor that never reads drafts pays for the reader.
