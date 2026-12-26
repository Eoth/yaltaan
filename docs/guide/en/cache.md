# Remembering: a bounded cache, and functions that keep their answers

`import { createLru, memo, memoAsync, memoWeak } from '@yaltaan/core/cache';`

## The problem

A `Map` in a module is the cache everyone writes first. It grows as long as the page is open or the server runs, and the leak shows weeks later. The version with a maximum often deletes the first key of the `Map` when it is full, which gets slower as the cache gets larger. The version that keeps promises also keeps the one that failed. And after a save, the answer to a request sent before it comes back into the cache.

Here a cache is always an object you create, always with a maximum. Two rules hold everywhere: **an entry whose time has passed is gone**, as if it had been deleted at that moment, and **an answer asked for before an invalidation is never kept after it**.

## A cache

```ts
import { createLru } from '@yaltaan/core/cache';

const colours = createLru<string, string>({ max: 2 });
colours.set('sky', 'blue');
colours.set('grass', 'green');
colours.get('sky'); // → 'blue'
colours.set('sun', 'yellow');
colours.has('grass'); // → false
[...colours]; // → [['sky', 'blue'], ['sun', 'yellow']]
```

When it is full, the entry used least recently leaves. `get` and `set` count as a use; `peek`, `has` and going over the entries do not. The entries come in the order in which they would leave.

`ttl` gives each entry a time to live, in milliseconds since it was set. Reading it does not make it live longer: a value that is read often would otherwise never be asked for again.

`createLru<string, Rates>({ max: 100, ttl: 60_000 })`

`maxWeight` bounds what the entries weigh together, when they are of very different sizes. `weigh` gives the weight of one, a whole number: a number of characters, of bytes, of lines.

```ts
import { createLru } from '@yaltaan/core/cache';

const pages = createLru<string, string>({ max: 1000, maxWeight: 10, weigh: (html) => html.length });
pages.set('/a', '12345'); // → true
pages.set('/b', '123'); // → true
pages.set('/c', 'far too long'); // → false
pages.weight; // → 8
```

An entry heavier than the whole limit is not kept, and `set` says so; the others stay.

`get` gives `undefined` for a missing key, and for a value that is `undefined`. To tell them apart, ask `has` after `get`, not before: between the two, the entry may expire.

## A function that remembers

```ts
import { createLru, memo } from '@yaltaan/core/cache';

let runs = 0;
const square = memo((side: number) => (runs += 1, side * side), { cache: createLru({ max: 500 }) });
square(12); // → 144
square(12); // → 144
runs; // → 1
```

The cache is yours: it says how much is kept, and `cache.delete(12)` or `cache.clear()` make the function run again. Give each function its own.

A text, a number or any other primitive value is its own key. An object asks for one, which the compiler requires: an object written in the call is a new one each time, and would never be found again.

```ts
import { createLru, memo } from '@yaltaan/core/cache';

const label = memo((user: { id: number; name: string }) => user.name.toUpperCase(), {
  cache: createLru({ max: 500 }),
  key: ({ id, name }) => `${id} ${name}`,
});
label({ id: 1, name: 'Ada' }); // → 'ADA'
```

What the function throws is not kept. A promise is kept like any value, even one that will fail: for those, use `memoAsync`.

## Answers about an object

```ts
import { memoWeak } from '@yaltaan/core/cache';

let runs = 0;
const total = memoWeak((prices: readonly number[]) => {
  runs += 1;
  return prices.reduce((sum, price) => sum + price, 0);
});
const prices = [3, 4, 5];
total(prices); // → 12
total(prices); // → 12
runs; // → 1
```

An answer is kept as long as its object, and no longer: no maximum to choose, nothing to clear. It suits objects that are replaced rather than changed. If one does change, give a `WeakMap` of your own, `memoWeak(total, { cache })`, and call `cache.delete(prices)`.

## Answers that come later

```ts
import { memoAsync } from '@yaltaan/core/cache';

let requests = 0;
const loadUser = memoAsync(
  async (id: string) => {
    requests += 1;
    return { id };
  },
  { max: 500, ttl: 60_000 },
);

const [one, two] = await Promise.all([loadUser('ada'), loadUser('ada')]);
one === two; // → true
await loadUser('ada');
requests; // → 1
loadUser.delete('ada');
await loadUser('ada');
requests; // → 2
```

The calls of one key made while the request runs share it. Pass the `signal` that the task is given on to `fetch`: it is aborted when the last of those who wait has left, with their own `signal`.

`loadUser(id, { signal })`

A failure goes to those who wait, and the next call tries again.

**After a save, call `delete(key)`**, or `clear()`. A request that was sent before no longer counts: those who wait for it get its answer, which is not kept, and the next call sends another one.

### Give the old answer while the new one comes

`staleWhileRevalidate` keeps giving an answer for some time after its `ttl`, at once, while the task runs again for the next calls. It is the directive of that name in `Cache-Control`, in milliseconds.

`memoAsync(loadRates, { max: 50, ttl: 60_000, staleWhileRevalidate: 600_000 })`

If the task fails then, the old answer stays until the end of its time, and the next call tries again. Nobody waits for this failure, so nobody hears of it: log it in the task if you want to know.

### Keep a failure for a while

`failureTtl` gives a failure again for that many milliseconds instead of calling a server that is down at each click. No failure is kept without it. A failure you expect, a user who does not exist, is better given as an answer, a [`Result`](result.md): it is then kept like the others.

## Test without waiting

A cache reads the time from `performance.now()`, at each call, and sets no timer. To move it by hand, pass a `clock`:

```ts
import { createLru } from '@yaltaan/core/cache';

let time = 0;
const clock = { performance: { now: () => time } };
const cache = createLru<string, number>({ max: 10, ttl: 1000, clock });
cache.set('a', 1);
time = 999;
cache.get('a'); // → 1
time = 1000;
cache.get('a'); // → undefined
```

## Good to know

- Without a timer, what has expired leaves memory at the next call of the cache, whatever its key. Never more than `max` entries stay meanwhile.
- `performance.now()` never goes back, and may stand still while a computer sleeps. For a time by the clock on the wall, pass `{ performance: { now: Date.now } }`.
- Keys are compared as a `Map` does: `NaN` is found, `1` and `'1'` are two keys.
- Everyone gets the same object: whoever changes it changes it for the others.
- What a cache holds is not saved, nor shared between tabs or servers. For HTTP answers, the browser has a cache already: `Cache-Control` may be enough.
