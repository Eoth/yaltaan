# Yaltaan guide

Yaltaan gives an application the few building blocks the platform lacks, all speaking the same language: an operation that can fail returns a `Result`, a failure is an `Issue` with a stable code, and every issue says where it is with a `Path`. A parser, a schema, a business rule and a server answer then fail the same way, and one piece of code shows all their errors.

```mermaid
flowchart LR
  producers["parsePath, schemas, rules, server answers"] -->|"Issue: code, path, params"| app["Your application"]
  foreign["zod, valibot, arktype"] -->|"fromStandardIssue"| app
  app -->|"your formatter: your words, your language"| screen["Message next to the field"]
  app -->|"toStandardIssue"| engines["Angular Signal Forms, TanStack Form, react-hook-form"]
```

## Before you import

- Check [native equivalents](native.md) for browser and Node support and what Yaltaan adds.
- [Application recipes](recipes.md) cover choosing a locale and reading an untrusted JSON configuration. Use the [issue formatter](issue.md) to put failures into your own words.

## Available today in `@yaltaan/core`

| Page | Import | What you get | Instead of |
|---|---|---|---|
| [Results](result.md) | `@yaltaan/core/result` | Return an expected failure as a value, never as an exception. | `try`/`catch` around code that fails on bad input, `null` that hides why. |
| [Paths](path.md) | `@yaltaan/core/path` | Name a place in a structure, with a type that knows every path the structure holds, read and write its text form safely, refuse paths that would pollute a prototype. | Splitting `'a.b[0]'` by hand, `lodash.toPath`. |
| [Deep equality](equal.md) | `@yaltaan/core/equal` | Tell whether two values hold the same data: objects, arrays, `Map`, `Set`, dates, buffers, errors, URLs, Temporal objects, cycles included. | `JSON.stringify(a) === JSON.stringify(b)`, `lodash.isEqual`, `util.isDeepStrictEqual` outside Node. |
| [Differences and patches](diff.md) | `@yaltaan/core/diff` | Get what changed between two values as data, by index or by key in the lists, do it on another copy, undo it, and speak JSON Patch with a server. | Sending the whole form back, a full copy per step of a history, `fast-json-patch`, `microdiff`. |
| [Collections by key](collection.md) | `@yaltaan/core/collection` | Split a list by a predicate, index it by a unique key, count, deduplicate, or keep the elements whose key appears in another list. | `new Map(list.map(…))` that drops a duplicate unseen, `lodash.keyBy` and `uniqBy`, a loop per project. |
| [Collections by order](order.md) | `@yaltaan/core/collection` | Find the smallest or the largest element by a key, the first k of a sort without holding the whole list, sort by several keys with missing values last, and cut a page. | `toSorted(…)[0]`, a comparator chain of `||` that gets `NaN` wrong, `lodash.orderBy`, `slice` and page arithmetic per project. |
| [Collections a part at a time](lazy.md) | `@yaltaan/core/collection` | Read a list by groups or by neighbours, several side by side, and call a function for each element a few calls at once, results in order. | A loop with an index and its last group, `Promise.all` that starts every call, `p-map`. |
| [Numbers](number.md) | `@yaltaan/core/number` | Read a number from text strictly, with the separators of a locale, bound it, compare it within a tolerance, round it by a named mode, and convert it to and from `bigint` without losing a digit. | `parseFloat` that reads `12abc`, `Math.round(x * 100) / 100` that rounds 1.005 to 1, `Number(bigint)` that rounds in silence. |
| [Strings](string.md) | `@yaltaan/core/string` | Count and cut text by what a reader sees, turn a title into an ASCII slug by written rules, collapse whitespace, and name the invisible and bidirectional characters of a field. | `length` that counts an emoji as 8, `slice` that cuts it in half, a slug regular expression per project, a user name that hides a right-to-left override. |
| [Waiting](async.md) | `@yaltaan/core/async` | A time limit, several attempts, a few tasks at once, the latest answer only, one call for all those that ask the same thing, a function that runs less often than it is called, each stopped by an `AbortSignal`. | `Promise.race` with a timer that nobody clears, `p-retry`, `p-limit`, a counter to tell an old answer, `lodash.debounce`. |
| [Remembering](cache.md) | `@yaltaan/core/cache` | A cache with a maximum, by number, weight and time, and functions that keep their answers: by a key, by an object, or later, with one request for all those who ask and nothing kept from before an invalidation. | A `Map` that grows for ever, `lodash.memoize`, `lru-cache`, a promise that failed and stays in the cache. |
| [Selecting fields](object.md) | `@yaltaan/core/object` | Keep, drop or hide fields of an object by a mask the compiler checks, nested records and arrays included, without polluting a prototype. | `lodash.pick`/`omit` with text paths, a loop per array, a log line that leaks a renamed secret. |
| [Merging and reshaping](reshape.md) | `@yaltaan/core/object` | Lay settings over defaults at every depth, fill missing options, map the values or the keys of a record, with the types kept. | A spread that merges one level, `lodash.merge` that changes its argument, `Object.fromEntries(Object.entries(x).map(…))` that loses the types. |
| [Reading and writing by path](access.md) | `@yaltaan/core/object` | Read a place of a value by a `Path`, or get a copy with that place changed, removed or created, sharing the rest and telling a missing field from an `undefined` one. | `a?.b?.[i]` written in the code, a spread per level, `lodash.get`/`set` that change their argument and leave holes. |
| [Issues](issue.md) | `@yaltaan/core/issue` | One error shape for everything, your own messages in your own languages, and the bridge to Standard Schema form engines. | One error format per library, and the glue code between them. |
| [Reactive values](reactive.md) | `@yaltaan/core/reactive` | Values derived from others, computed only when read, never seen half-updated, batched explicitly, behind the contract of React's `useSyncExternalStore`. | Recomputing by hand after each change, an event per field, a framework's signals in business logic. |

## Available in `@yaltaan/temporal`

| Page | Import | What you get | Instead of |
|---|---|---|---|
| [Dates](temporal.md) | `@yaltaan/temporal` | Intervals, reading a declared format, the boundary with `Date`, start and end of a unit, business days, on the Temporal of the platform. | dayjs and its plugins; intervals and date readers written by hand. |

## Available in `@yaltaan/schema`

| Page | Import | What you get | Instead of |
|---|---|---|---|
| [Schemas](schema.md) | `@yaltaan/schema` | Read what comes from outside into a typed value or every issue found, with a schema any Standard Schema form engine takes as it is. | A test per field and a cast, a validation library with its own error format. |

## Available in `@yaltaan/rules`

| Page | Import | What you get | Instead of |
|---|---|---|---|
| [Rules](rules.md) | `@yaltaan/rules` | State what holds across fields, derive what is required, and hand it to any form engine, whatever the schema. | `if` statements after the schema, one set per engine. |

## Available in `@yaltaan/form`

| Page | Import | What you get | Instead of |
|---|---|---|---|
| [Forms](form.md) | `@yaltaan/form` | Fields, groups and lists whose raw value, parsed value, issues and states (`dirty`, `touched`, `pending`, `submitted`, `disabled`, `hidden`, `readonly`, `required`) are nodes you read and watch, all but `touched` and `submitted` derived from values, each issue on its field, on the row it names even once the row has moved; rules across fields, each checked again only once a value it reads changes, and checks only the server can make, whose answer for a value since replaced is never shown. | Flags updated by hand after each change, an error left on the old position of a row, a stale answer of a server check shown for the wrong value. |

## Available in `@yaltaan/angular`

| Page | Import | What you get | Instead of |
|---|---|---|---|
| [Angular](angular.md) | `@yaltaan/angular` | Your rules in Signal Forms, their errors on the right field and the required ones marked; a form or a node of the library read as signals. | Validators that read several fields, an error sent to each by hand, a `required` written twice. |

## Available in `@yaltaan/react`

| Page | Import | What you get | Instead of |
|---|---|---|---|
| [React](react.md) | `@yaltaan/react` | Read a field value or form state on the server and in the browser. | Managing subscriptions by hand and copying each value into local state. |

## Available in `@yaltaan/vue`

| Page | Import | What you get | Instead of |
|---|---|---|---|
| [Vue](vue.md) | `@yaltaan/vue` | Follow a node in a ref and write through to a source. | Managing the subscription and its disposal by hand. |

The [shared contracts](../../adr/0052-contracts-frozen-form-judged-later.md) are frozen, and three modules are `@stable`: once published, only a major release changes [`@yaltaan/core/result`](result.md), [`@yaltaan/core/string`](string.md) and [`@yaltaan/core/reactive`](reactive.md). Other parts of an `@experimental` API can change in a minor release. Check the [changelog](../../../CHANGELOG.md) before upgrading.

## Try it before the first release

Nothing is published yet. With Node 24.15 or later in the 24 series, run `npm ci` and `bash scripts/build.sh` at the root of the repository, save the first example of a page there as `try.mts`, and run `node try.mts`. A line that ends with `// →` says what its expression gives: print it with `console.log`.

In another project, pack what you need and what it stands on, then install the archives together:

- run `npm pack -w @yaltaan/core -w @yaltaan/schema` at the root of the repository, with `-w @yaltaan/rules` for the rules, those three and `-w @yaltaan/form` for a form, all of them and `-w @yaltaan/angular` for Angular or `-w @yaltaan/react` for React, `-w @yaltaan/core -w @yaltaan/vue` for Vue, or `-w @yaltaan/core -w @yaltaan/temporal` for dates;
- copy the archives into an empty folder `local-packages` of the project;
- run `npm install ./local-packages/yaltaan-*.tgz` there, in a shell that expands `*`.

## Principles you can rely on

- **Nothing runs on import.** Each sub-path is imported on its own, and an application ships only the functions it uses.
- **No exception for an expected failure.** An exception means a bug in the calling code (a wrong argument type, an impossible option).
- **Bounded on untrusted input.** Functions that read text from outside limit its length and depth by default, and say where it breaks.
- **No message in the library.** Codes and data only: the words belong to the application, in every language it speaks.
