# ADR 0129 — Promote `@yaltaan/form` to stable · Promote `@yaltaan/form/draft` to stable

- Date: 2026-12-26
- Status: accepted

## Context

[ADR 0053](0053-form-proven-on-a-second-framework.md) requires the same form to earn its place on two frameworks. [ADR 0102](0102-supplier-form-verdict.md) kept it for the supplier editor. A draft belongs to that editor even when the editor cannot submit. Reading it has a separate import and a separate failure contract under [ADR 0115](0115-form-drafts.md).

## Options

1. **Use native forms.** Use HTML constraints and FormData for simple controls. For a single framework, start with its own field bindings. A shared editor would have to implement row identity and the lifecycle of remote issues twice.
2. **Freeze the existing types and keep the options live.** An accessor can pass validation and give a different value when the form uses it. Method parameters let a callback refuse a value the form can give it.
3. **Capture the description and check callback parameters strictly.** Pay for reading the description at construction. Keep the existing submission, cancellation and draft protocols.

## Measurements

Node 24.21.0 on 2026-12-26. Bundle counts are brotli bytes, esbuild then Rollup. Build with `bash scripts/build.sh` before reading the packages.

| Criterion of §10.5 | Command and result |
|---|---|
| API and contracts | `node scripts/check-contract-tags.ts` covers 30 exports on the main path and one on the draft path. TypeScript 7.0.2 and 6.0.3 accept the form tests, the examples, the pilots and the bridges |
| Nominal and boundary tests | `node --import ./scripts/test-env.ts --test packages/form/src/*.test.ts` gives 742 passed, 11 inapplicable, 0 failed |
| Bundle budget | `node scripts/size-report.ts` gives `form-realistic` 8,127 / 8,007 B (limit 8,150), `form-array` 10,065 / 9,971 B (limit 10,100) and the separate `form-draft` restore action 4,653 / 4,494 B (limit 4,800) |
| Type cost | `node scripts/type-cost.ts` keeps the four ceilings of instantiations of [ADR 0043](0043-form-package.md) and [ADR 0044](0044-form-arrays.md). A file with an array of lines costs 7.40 to 7.50 files of the reference project, for 6.73 before. See the ceiling below |
| Adversarial declarations and tests | `YALTAAN_ADVERSARIAL_RECORDS=1 node --test --test-reporter=@yaltaan/testing/reporter packages/form/src/*.test.ts` gives 42 records, 31 tested, 11 inapplicable and none deferred |
| Properties and planted faults | A separate tree model checks every state after each generated operation. Proxy traps check reads and Node checks exception identity. `node scripts/mutate.ts --lines form/src/` plants 1,666 faults: 1,648 caught by a test, 15 by cost, 3 equivalent and 0 missed |
| Benchmark | `node --test --test-name-pattern=keyed-list.ts bench/perf/scenarios.test.ts` passes three checks including matching answers. `node scripts/check-scales.ts '@yaltaan/form(/draft)? '` |
| Documentation | `node scripts/check-doc-examples.ts` |
| Real case | `node --test examples/recipes/invite-guests.test.ts` restores a versioned guest list, refuses duplicate identities and places the reply after a move. With the snapshot discarded, the error expected on the moved row disappeared |
| API review | `node scripts/check-stable.ts` accepts both entry points |

### Work per edit

Follow [Counting a scenario](0120-promote-number.md#counting-a-scenario) with `keyed-list`, one warmup, N and 2N twice. Instructions per call, both counts.

| Rows | N | Native | Form |
|---|---:|---:|---:|
| 3 | 2,000 | 12,801 / 12,841 | 471,361 / 471,612 |
| 50 | 200 | 163,413 / 163,409 | 3,535,013 / 3,533,892 |
| 1,000 | 10 | 3,181,930 / 3,181,863 | 64,982,944 / 64,975,389 |

Native updates are much cheaper. The application pays for persistent row state and reactive checks. Share the submitted list and rule projection wiring. Keep each projection with its row. In the same marked loop, N = 4, move the first item to the last position in eight rows with one rule reading `[0, ...Array(depth).fill('x')]` through nested groups to a field. At depth 16 the two counts fell from 579,005 / 579,157 to 202,119 / 202,737. At depth 64 they fell from 1,736,500 / 1,736,959 to 202,837 / 203,293. Growing the depth alone no longer exercises more work on a move or removal. Vary the number of rules through a path eight levels deep to count the projections reconnected.

### API review

- Keep values first, options last. `field(initial)` takes one raw value. A group takes children in own enumerable string key order. An array takes one description and starts empty unless given `initial`. Empty groups and lists submit `{}` and `[]`. An optional blank group is omitted. `createForm(spec, options?)` builds an independent tree on a fresh graph by default.
- [Signal Forms](https://angular.dev/guide/forms/signals/field-state-management) separates visibility, availability and interaction. Keep `hidden` and `disabled` out of submission, and `readonly` in it. Conditions see the raw tree. Checks see submitted inputs, before schema transformations. A group keeps the key of a missing child with value `undefined`. A list drops the row. A parent can still require an omitted child. Pending or omitted roots cannot succeed.
- [Formik](https://formik.org/docs/api/formik) compares with initial values. Keep reversible `dirty`, including raw positions for lists under ADR 0113. [Felte](https://felte.dev/docs/svelte/helper-functions) can mark a write as touched. Here `set(raw)` preserves touch history. Use `touch()` for a blur. Submission touches all fields. A read-only field hides that state. [TanStack Form](https://tanstack.com/form/latest/docs/reference/classes/FormApi) allows keeping defaults on reset. Use `set` for that case here. `reset()` restores the baseline and `reset(raw)` replaces it. An explicit `undefined` also restores it.
- [React Hook Form](https://react-hook-form.com/docs/usefieldarray) supplies row IDs and moves by index. Keep `insert(index, raw?)`, `move(item, index)` and `remove(item)`. The item is the handle a row already has when the list changes. Its generated key lasts for its lifetime. Business identity matches incoming rows. Absent handles return false for a valid destination.
- [Conform](https://conform.guide/api/react/useForm) accepts the server's last result. Here `submit()` returns the current result synchronously. `submitWithSnapshot(form)` also saves the input and order on success. `placeIssues(form, issues)` replaces server issues, including clearing them with an empty list. Only a matching input on a surviving node receives an issue. The application rejects obsolete replies.
- Keep issue order by node, parent before descendants, children in form order. Within a node keep outer checks before inner checks and server issues last. A warning alone allows success. A synchronous check throws through the read. A rejected check or unreadable answer gives `form.validation_failed` with the reason as `cause` when available. Its relative path and the form root's path are empty tuples. Placement gives the issue a full path. Standard Schema messages become `issue.external` with `params.message`. Local schemas retain their codes and parameters.
- `parseDraft(form, schema, input)` checks the versioned format before checking whether the tree can accept its raw values. Preserve the numeric paths under `raw`, `rules.unique` on each repeated identity including its first occurrence, `schema.refinement` for blank keys and the existing schema limits. A throwing callback here gives `schema.unreadable` under ADR 0115. A failed read leaves the editor alone.

### What a second reading found

The reader wrote its own model of a form and ran 1,600 random forms through 107,000 states, 4,500 runs with late answers and 90,000 hostile drafts against it, without a difference. What it found is at the edges. Each has a test that failed before.

| Found | Now |
|---|---|
| A schema given under a condition was typed as always there, so that a field of texts promised a number and gave its text | The output holds the raw value as well |
| `placeIssues` called by a computation of the form put nothing and said nothing | It throws a TypeError, as every write there |
| An `out` planted on `Object.prototype` took every node out of the form, a `severity` turned every error into a warning, and a `value` answered for a schema that had failed | None of the three is taken from there |
| A write passed on its own, `node.touch`, loses its node and throws, where its type lets it be passed | The description says to pass `() => node.touch()`. Binding every write of every node would cost three functions a node, and can still come in a minor version |

Written type arguments, as `field<string, number>('')`, remain an assertion of the caller: they name an output that no schema was given for.

## Decision

Choose 3 for both entry points. Read the named options of a description and the own enumerable string children of a group once when building the description. Validate and use those values. An inherited option counts. An unrelated property need never run. Use immutable values and stable schemas, rules, conditions and paths. Treat a repeated use of a description as a fresh node. The same description must produce the same initial submission. A validator or comparison has to accept every input in its declared domain. TypeScript judges assignability, ECMAScript property access and Node's strict assertions judge reads and submissions.

## Consequences

Use function properties for callbacks and node operations. A type that can write `unknown` is too wide for a string field. A validator must allow a missing child wherever the submitted value can omit it, including in an array of groups. Infer output separately for each alternative in a union of options. Follow the `then` of a foreign answer only once with the original receiver.

A component that takes any node says which it needs. `ReadableFormNode` shows the values, the issues and the states, and accepts every node. `AnyFieldNode` adds the three writes of a field for a component that binds an input. The input alone knows what it gives, so the component asserts the value that it writes. The bridges and the examples of this repository use both.

The row `work` of `form-array` in `bench/types/ceilings.tsv` goes from 7.4 to 8.3, a tenth over the measure as [ADR 0058](0058-type-check-work-in-instructions.md) sets it. Taking out any one of the new types gives back less than 2 % of the work: the increase is the price of checking writes, callbacks and options strictly. Repeated type arguments and four types that only an unused signature named went first.

Set up the options before calling a constructor. A later assignment to the original options object cannot turn a required output into an omitted one.

## Review condition

Reopen on a failed two-framework comparison, a native engine covering the missing states, or a second shared form that needs a different submission or draft protocol.
