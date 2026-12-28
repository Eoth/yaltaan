# @yaltaan/core

The shared contracts and data primitives of Yaltaan. The other packages build on them, and they depend on nothing.

The [reference](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/reference/README.md#packages) lists its `@stable` modules; every other export is `@experimental`, and may change in a minor version.

It holds one sub-path per domain, each imported on its own (`@yaltaan/core/result`), so that an application ships only what it imports:

| Sub-path | Holds |
|---|---|
| `result` | `Result<T, E>`, a read-only object discriminated by `ok`, and free functions over it. |
| `issue` | `Issue`, the one shape of every expected failure: a stable namespaced code, a `Path` and parameters, never a message. |
| `path` | `Path` and its segments, including a key segment that follows an array element when it moves; a text form at the boundaries only. |
| `object` | Picking, omitting and redacting fields by a mask the compiler checks; deep merging, defaults, mapping values and keys; reading and writing by `Path` with structural sharing. |
| `collection` | What arrays and iterators lack natively: splitting, indexing by a unique key, counting, deduplicating and comparing by a key; smallest and largest by a key, top-k, multi-key sorting and pages; groups, windows and rows read as they are asked for, and asynchronous calls a few at once. |
| `string` | Length and truncation by grapheme, slugs by written rules, whitespace collapsed, detection of invisible, bidirectional and control characters. |
| `number` | Strict parsing to a `Result` with explicit separators, bounds, comparison within explicit tolerances, rounding by the named modes of `Intl.NumberFormat`, exact conversions between `number` and `bigint`. |
| `equal` | Configurable deep equality, on all fields or on those a mask selects. |
| `diff` | What changed between two values as a list of operations on `Path`, by index or by key in arrays; applying it with structural sharing, undoing it, and JSON Patch (RFC 6902) at the boundary. |
| `async` | Waits, time limits, attempts, concurrency limits, the latest of several calls, one call shared by all those that ask the same thing, debouncing and throttling, each stopped by an `AbortSignal`, with an injectable clock. |
| `cache` | A cache of the entries used last, whose maximum size is mandatory, bounded by weight and by time as well; functions that keep their answers, by a key, by an object, or once they come. |
| `reactive` | Reactive nodes: sources and derived values in a graph instance, lazy, glitch-free and batched explicitly, behind the `get` and `subscribe` contract of React's `useSyncExternalStore`. |

Zero runtime dependencies. ESM only, `"sideEffects": false`.

## `result`

An expected failure is a value, not an exception: a function that can fail returns a `Result`, and `ok` tells the two sides apart.

```ts
import { err, mapResult, ok, unwrapOr, type Result } from '@yaltaan/core/result';

const parseAge = (text: string): Result<number, 'not_a_number'> => {
  const age = Number(text);
  return Number.isInteger(age) ? ok(age) : err('not_a_number');
};

mapResult(parseAge('41'), (age) => age + 1); // → { ok: true, value: 42 }
unwrapOr(parseAge('forty'), 0); // → 0
```

## `path`

Inside the library a path is an array of segments: property names, array indexes, symbols, and `{ key }` segments that follow an array element by its id when it moves. Text exists only at the boundaries, to read a field name or a server error and to write one back.

```ts
import { checkWritablePath, formatPath, parsePath } from '@yaltaan/core/path';

parsePath('lines[2]["unit price"]'); // → { ok: true, value: ['lines', 2, 'unit price'] }
formatPath(['lines', 2, 'unit price']); // → { ok: true, value: 'lines[2]["unit price"]' }
checkWritablePath(['__proto__', 'isAdmin']).ok; // → false
```

The text form has one spelling per path: a name where the key is an ASCII identifier, an index in brackets, any other key as a JSON string in brackets (`["a.b"]`, `["3"]`, `["prénom"]`, `[""]`), so that every runtime reads and writes the same text whatever its Unicode version. `parsePath` reads untrusted text: 4,096 code units and 64 segments at most by default, a time linear in the length, and an issue that says where the text breaks the grammar, never a guess. A symbol or a `{ key }` segment has no text form: `formatPath` returns the issue `path.not_textual`. Before writing through a path that came from outside, `checkWritablePath` refuses `__proto__`, `constructor` and `prototype`.

`Path<T>` is every path a type holds, down to 6 segments unless told otherwise, and `PathValue<T, P>` the value at a path: a typo in a field name is a compile error. `ValidPath<T, P>` checks one path along itself, at a cost that does not follow the size of the model: the type of a parameter.

## `issue`

Every expected failure of the library is an `Issue`: a stable code, a `Path` and parameters, never a message. The application formats it, and converts it at the Standard Schema boundary, in both directions.

```ts
import { fromStandardIssue, toStandardIssue } from '@yaltaan/core/issue';

const issue = fromStandardIssue({ message: 'Too short', path: [{ key: 'name' }] });
issue.path; // → ['name']
toStandardIssue(issue, { format: (held) => `${held.code}` }); // → { message: 'issue.external', path: ['name'] }
```

The codes the package produces are listed in its [registry](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/issue-codes/core.md).

## `equal`

Deep equality, by SameValueZero (or `Object.is` with `equality: 'SameValue'`): plain objects by their own enumerable string keys in any order, arrays, `Map`, `Set`, `Date`, buffers and the views of them, regular expressions, errors, URLs, `Headers`, `FormData`, `Intl.Locale`, wrapper objects, and Temporal objects through their `equals`; anything else, class instances included, by identity.

```ts
import { equal } from '@yaltaan/core/equal';

equal({ tags: ['a'], at: new Date(0) }, { at: new Date(0), tags: ['a'] }); // → true
equal(new Set([{ id: 1 }]), new Set([{ id: 1 }])); // → false
equal({ id: 1, name: 'Ada' }, { id: 2, name: 'Ada' }, { omit: { id: true } }); // → true
```

`Map` keys and `Set` elements are matched as `has` matches them, by SameValueZero. A hole in an array differs from `undefined`, as a missing key differs from one that holds `undefined`. The walk keeps its own stack and the pairs it has met: cycles end, a branch shared by several places is compared once, and depth costs no call stack.

## `diff`

`diff` gives what changes a value into another, as data; `apply` does it on a copy that shares what does not change, and answers a patch that does not fit by an issue. With `keyOf`, the rows of a list are named by their key, and moved when they change place.

```ts
import { apply, diff } from '@yaltaan/core/diff';

const before = { name: 'Ada', rows: [{ id: 1 }, { id: 2 }] };
const patch = diff(before, { name: 'Grace', rows: [{ id: 2 }, { id: 1 }] }, { keyOf: (row) => (row as { id: number }).id });
patch; // → [{ op: 'replace', path: ['name'], value: 'Grace' }, { op: 'move', path: ['rows', { key: 2 }], to: 0 }]
apply(before, [{ op: 'remove', path: ['age'] }]).ok; // → false
```

A patch may come from outside: it is read and never trusted, and no path of it reaches a prototype. `invert` turns round a patch made with `reversible: true`; `toJsonPatch` and `fromJsonPatch` convert to and from JSON Patch (RFC 6902).

## `object`

A mask names fields the way the value nests them: `true` takes a field whole, a nested mask walks into it, a mask on an array applies to each element. The compiler checks each key against the type of the value, at every depth, and types the result.

```ts
import { omit, pick, redact } from '@yaltaan/core/object';

const user = { name: 'Ada', password: 's3cret', lines: [{ sku: 'a', price: 3 }] };
omit(user, { password: true, lines: { price: true } }); // → { name: 'Ada', lines: [{ sku: 'a' }] }
pick(user, { name: true }); // → { name: 'Ada' }
redact(user, { password: true }); // → { name: 'Ada', password: '***', lines: [{ sku: 'a', price: 3 }] }
```

`merge` lays overrides over a base at every depth, with an explicit strategy for arrays; `defaults` fills what a value lacks; `mapValues` and `mapKeys` map one record into another, types kept.

```ts
import { defaults, mapValues, merge } from '@yaltaan/core/object';

merge({ retry: { count: 3, delay: 100 } }, { retry: { delay: 500 } }, { arrays: 'replace' }); // → { retry: { count: 3, delay: 500 } }
defaults({ retry: { count: 5 } }, { retry: { count: 3, delay: 100 } }); // → { retry: { count: 5, delay: 100 } }
mapValues({ apples: 3, pears: 5 }, (count) => count * 2); // → { apples: 6, pears: 10 }
```

`get` reads a place of a value by a `Path`, telling a missing field from an `undefined` one; `set`, `update` and `remove` return a copy with that place changed, sharing the rest. A path written in the call is checked by the compiler, which types what is found and what may be written.

```ts
import { get, set } from '@yaltaan/core/object';

get({ lines: [{ qty: 2 }] }, ['lines', 0, 'qty']); // → { ok: true, value: 2 }
set({ user: { name: 'Ada' } }, ['user', 'name'], 'Grace'); // → { ok: true, value: { user: { name: 'Grace' } } }
```

Only plain objects and arrays are walked; anything else is taken whole. A copy keeps the prototype of its record (`Object.prototype` or `null`), a `"__proto__"` key stays a key, a getter is read once and only when its field is kept, and symbol keys count only with `{ symbols: true }`.

## `collection`

Split, index, count, deduplicate and compare any iterable by a key. Keys are any value, compared by SameValueZero and held in a `Map`; a repeated key in `indexBy` is a `Result` error, never a lost element. Find, sort and page it by an order: `minBy`, `maxBy`, `topK`, `sortBy` and `paginate` share one order on keys, missing keys last. Read it a part at a time with `chunks`, `windows` and `zip`, which follow the names and the rules of the language, and call a function for each element, a few calls at once, with `mapConcurrent`.

```ts
import { chunks, countBy, indexBy, topK, uniqueBy } from '@yaltaan/core/collection';

indexBy([{ id: 1 }, { id: 1 }], (item) => item.id).ok; // → false
countBy([1, '1', 1], (item) => item).get(1); // → 2
uniqueBy([1.2, 1.7, 2.1], Math.floor); // → [1.2, 2.1]
topK([12, 87, 45, 99], 2, (a, b) => b - a); // → [99, 87]
[...chunks([1, 2, 3, 4, 5], 2)]; // → [[1, 2], [3, 4], [5]]
```

## `number`

Read a number from text without guessing: explicit separators, the whole text or an issue that says where it breaks, and a refusal of any text the number read cannot hold. Bound and compare numbers with named options, round them by the modes of `Intl.NumberFormat`, and convert to and from `bigint` exactly.

```ts
import { bigIntToNumber, clamp, parseNumber, round } from '@yaltaan/core/number';

parseNumber('1 234,5', { decimal: ',', grouping: ' ' }); // → { ok: true, value: 1234.5 }
parseNumber('12abc').ok; // → false
clamp(12, { min: 0, max: 10 }); // → 10
round(1.005, { digits: 2, mode: 'halfExpand' }); // → 1.01
bigIntToNumber(2n ** 53n + 1n).ok; // → false
```

## `string`

Count and cut text by grapheme, the character a reader sees, never half an emoji or an accent without its letter. Turn a title into an ASCII slug by written rules, collapse whitespace, and name the characters a reader cannot see or that reorder the text, before they reach a page or a log.

```ts
import { findHidden, graphemeLength, normalizeWhitespace, slugify, truncate } from '@yaltaan/core/string';

graphemeLength('noe\u0308l'); // → 4
truncate('Crème brûlée', { maxGraphemes: 8 }); // → 'Crème b…'
slugify('Crème brûlée : 2 œufs'); // → 'creme-brulee-2-oeufs'
normalizeWhitespace('  Jean \t\n Dupont '); // → 'Jean Dupont'
[...findHidden('user\u202Egnp.exe')]; // → [{ index: 4, codePoint: 0x202e, kind: 'bidi' }]
```

## `async`

Wait with a time limit, try again, run a few tasks at once, keep only the latest answer, share one call among all those that ask the same thing, and run a function less often than it is called. An abort rejects at once with the reason of the signal, each task is told when nobody waits for it any more, and no timer or listener is left.

```ts
import { dedupe, retry, withTimeout } from '@yaltaan/core/async';

const fetchUser = async (id: string, attempt: number): Promise<{ id: string }> => {
  if (attempt === 1) {
    throw new Error('503');
  }
  return { id };
};

const loadUser = dedupe(
  (id: string, { signal }) =>
    retry((context) => withTimeout(() => fetchUser(id, context.attempt), 2000, { signal: context.signal }), {
      attempts: 3,
      signal,
    }),
  (id) => id,
);

await Promise.all([loadUser('ada'), loadUser('ada')]); // → [{ id: 'ada' }, { id: 'ada' }]
```

## `cache`

Keep what was computed or fetched, never without a maximum. `createLru` holds the entries used last, by number, by weight and by time; `memo` and `memoWeak` keep the answers of a function; `memoAsync` keeps those that come later, shares the request that runs, and never keeps an answer asked for before its key was invalidated.

```ts
import { createLru, memo, memoAsync } from '@yaltaan/core/cache';

const initials = memo((name: string) => name.replace(/[^A-Z]/g, ''), { cache: createLru({ max: 1000 }) });
initials('Ada Lovelace'); // → 'AL'

let version = 1;
const load = memoAsync(async (id: string) => `${id}, version ${version}`, { max: 500, ttl: 60_000 });
const before = load('page');
version = 2;
load.delete('page');
await load('page'); // → 'page, version 2'
await before; // → 'page, version 1'
```

How to use each sub-path, in English and in French: the [guide](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/guide/README.md). The contract of each export is in the [reference](https://github.com/Eoth/yaltaan/blob/v1.0.0/docs/reference/core.md).

## `reactive`

A graph holds sources and values derived from the nodes they name. A derived value computes only when read or watched, never on values of two states of the sources, and each listener runs once per pass, after the write or the batch, when the value it last saw has changed.

```ts
import { createGraph } from '@yaltaan/core/reactive';

const graph = createGraph();
const quantity = graph.source(2);
const unitPrice = graph.source(15);
const total = graph.derived([quantity, unitPrice], (count, price) => count * price);

const seen: number[] = [];
total.subscribe(() => seen.push(total.get()));
graph.batch(() => {
  quantity.set(3);
  unitPrice.set(20);
});
seen; // → [60]
```

The graph instance holds its batches, so nothing lives in the module and nothing runs but a call of the caller: no timer, no microtask. An error thrown by a computation is kept and thrown again by `get` until a dependency changes; a listener that throws stops no other. A computation reads the graph through its arguments only: a read or a write of a node inside it throws, and listeners that keep writing are stopped after 100 passes. `rewire` gives a derived node new dependencies, as a write does, for a list that changes at run time; a cycle is refused. `createGraph` weighs under 1,000 bytes minified and compressed with brotli, and `rewire` about 250 more where it is imported.

## License

MIT, see [LICENSE](https://github.com/Eoth/yaltaan/blob/v1.0.0/LICENSE).
