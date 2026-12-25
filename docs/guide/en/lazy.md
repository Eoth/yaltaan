# Collections a part at a time: groups, windows, rows, and calls a few at once

`import { chunks, windows, zip, mapConcurrent } from '@yaltaan/core/collection';`

## The problem

Send a thousand identifiers fifty at a time, compare each measure with the one before, read two columns side by side: three loops with an index, written again in every project, each with its own mistake on the last group. The language has settled the names and the rules of the three (`Iterator.prototype.chunks`, `Iterator.prototype.windows`, `Iterator.zip`), and browsers do not all have them yet. The fourth loop is harder: call a server for each element, a few calls at once. `Promise.all` starts them all, and a loop that awaits starts one.

## Groups, windows and rows

```ts
import { chunks, windows, zip } from '@yaltaan/core/collection';

[...chunks(['a', 'b', 'c', 'd', 'e'], 2)]; // → [['a', 'b'], ['c', 'd'], ['e']]
[...windows([3, 5, 4], 2)]; // → [[3, 5], [5, 4]]
[...zip([['a', 'b'], [1, 2]])]; // → [['a', 1], ['b', 2]]
```

`chunks` leaves the last group shorter. `windows` gives nothing of a source shorter than a window, or that source whole with `undersized: 'allow-partial'`:

```ts
import { windows, zip } from '@yaltaan/core/collection';

[...windows([3, 5], 3)]; // → []
[...windows([3, 5], 3, { undersized: 'allow-partial' })]; // → [[3, 5]]

[...zip([['a', 'b', 'c'], [1]])]; // → [['a', 1]]
[...zip([['a', 'b', 'c'], [1]], { mode: 'longest', padding: ['', 0] })]; // → [['a', 1], ['b', 0], ['c', 0]]
```

`zip` stops with the shortest source. With `mode: 'longest'`, it goes on to the end of the longest; with `mode: 'strict'`, sources of different lengths are a `TypeError`.

The three are generators: they read their source as they are read, and close it when the reader stops. A file of a million lines goes through `chunks` without being held.

## Calls a few at once

```ts
import { mapConcurrent } from '@yaltaan/core/collection';

const load = async (id: number): Promise<string> => `item ${id}`;

const names: string[] = [];
for await (const name of mapConcurrent([7, 8, 9], load, { concurrency: 2 })) {
  names.push(name);
}
names; // → ['item 7', 'item 8', 'item 9']
```

The results come in the order of the elements, whatever the order of the answers. Calls start while a result is asked for, and the calls that run and the results not read yet are at most `concurrency` together: a reader that is slow holds the calls back.

A failure is thrown at its place, after the results before it, and no call starts once it is known. When the loop stops early, by a failure, a `break` or the `signal` given in the options, the signal of each call that has not answered is aborted: pass it on, `(url, { signal }) => fetch(url, { signal })`.

## Good to know

- Each source is any iterable, an array, a `Set`, a generator; `mapConcurrent` takes an asynchronous one too. `zip` takes its sources in an array, and refuses a text as one, as the language does.
- A source is opened at the first step: a sequence that nobody reads has opened nothing.
- To get an array, spread the first three; for `mapConcurrent`, fill one in the loop, or call `Array.fromAsync` where it exists.
- `signal` in the options is what stops a wait: `return()` on the sequence first waits for the result being read, as with every asynchronous generator. For the same reason, a function that waits for a later result of its own sequence waits forever.
- To go on after a failed call, have the function answer it: `(id) => load(id).then(ok, err)` gives a [`Result`](result.md) for each element.
