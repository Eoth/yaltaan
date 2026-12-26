# Waiting: a time limit, attempts, the latest answer, and how often a function runs

`import { delay, withTimeout, retry, createLimiter, latest, dedupe, debounce, throttle } from '@yaltaan/core/async';`

## The problem

A server that never answers, a request that fails once in a hundred, an answer to the letter typed before last that lands after the right one, the same user asked for by three components at once: each is a few lines with a timer and a promise, and each version forgets something. The timer that nobody clears, the request that goes on once nobody reads it, the listener left on a signal that lives as long as the page.

One rule holds for all the functions here: **a caller waits for the first event that ends its wait, and hears no other**. The answer, the failure, the end of the time, a later call, or its own `signal`. Once the wait has ended, no timer and no listener is left.

## A time limit

```ts
import { withTimeout } from '@yaltaan/core/async';

await withTimeout(async () => 'answered', 1000); // → 'answered'

const never = (): Promise<string> => new Promise(() => {});
await withTimeout(never, 5).catch((error: Error) => error.name); // → 'TimeoutError'
```

The task is given a `signal`, aborted when nobody waits for it any more. Pass it on, and read the body inside the task, so that the time covers it too:

`withTimeout(({ signal }) => fetch(url, { signal }).then((response) => response.json()), 5000)`

For a single `fetch`, the platform is enough: `fetch(url, { signal: AbortSignal.timeout(5000) })`. `withTimeout` is for a task that does not hear a signal, for several steps under one limit, or for a test with its own clock.

## Attempts

```ts
import { retry } from '@yaltaan/core/async';

const seen: number[] = [];
const load = async ({ attempt }: { attempt: number }): Promise<string> => {
  seen.push(attempt);
  if (attempt < 3) {
    throw new Error('503');
  }
  return 'loaded';
};

await retry(load, { attempts: 4, backoff: ({ attempt }) => 2 ** attempt }); // → 'loaded'
seen; // → [1, 2, 3]
```

`attempts` counts the first one, and has no default: how many times to call a server is a choice. `backoff` gives the wait before the next attempt, in milliseconds. When many clients fail at once, spread them: `backoff: ({ attempt }) => Math.random() * 250 * 2 ** attempt`.

`retryIf` says whether another attempt may succeed. A refused form will be refused again:

`retry(send, { attempts: 4, retryIf: ({ error }) => !(error instanceof RefusedError) })`

The last failure is given as it is. To bound each attempt, put the limit inside; to bound them all, put it around, and pass the signal on:

`retry(({ signal }) => withTimeout(load, 2000, { signal }), { attempts: 3 })`

`withTimeout(({ signal }) => retry(load, { attempts: 3, signal }), 5000)`

## A few at a time

```ts
import { createLimiter } from '@yaltaan/core/async';

const limit = createLimiter(2);
let running = 0;
let most = 0;
const load = async (id: number): Promise<string> => {
  running += 1;
  most = Math.max(most, running);
  await Promise.resolve();
  running -= 1;
  return `item ${id}`;
};

await Promise.all([7, 8, 9].map((id) => limit(() => load(id)))); // → ['item 7', 'item 8', 'item 9']
most; // → 2
```

One limiter is shared by all the code that calls the same server, wherever the calls come from. For the elements of one list, [`mapConcurrent`](lazy.md) gives the results in order and holds the calls back when they are read slowly.

A call aborted while it waits never runs. One aborted while it runs rejects at once, and keeps its place until its task has answered: the limit counts what runs, not what is waited for.

## The latest answer

```ts
import { delay, latest } from '@yaltaan/core/async';

const asked: string[] = [];
const search = latest(async (text: string, { signal }) => {
  await delay(5, { signal });
  asked.push(text);
  return `results of ${text}`;
});

const first = search('cof').catch((error: Error) => error.name);
const second = search('coffee');
await first; // → 'AbortError'
await second; // → 'results of coffee'
asked; // → ['coffee']
```

Each call stops the one before, which rejects with an `AbortError`: an old answer never replaces a new one on the screen. The `delay` in front waits for the end of typing, and the call that is replaced during it sends nothing.

## One call for all those that ask the same thing

```ts
import { dedupe } from '@yaltaan/core/async';

let calls = 0;
const loadUser = dedupe(
  async (id: string) => {
    calls += 1;
    return { id };
  },
  (id) => id,
);

const [one, two] = await Promise.all([loadUser('ada'), loadUser('ada')]);
one === two; // → true
calls; // → 1
await loadUser('ada');
calls; // → 2
```

The second function gives the key: two calls of one key share the task that runs. Whoever stops waiting leaves the others to their answer; the signal of the task is aborted when the last one has left. Nothing is kept once the task has answered: this is not a cache.

All those who ask get the same object: whoever changes it changes it for the others.

## How often a function runs

For what is drawn, `requestAnimationFrame` is enough; `change` and `scrollend` already say that a gesture is over. The rest needs a timer:

```ts
import { debounce, delay, throttle } from '@yaltaan/core/async';

const saved: string[] = [];
const save = debounce((draft: string) => saved.push(draft), 20);
save('a');
save('ab');
save('abc');
saved; // → []
await delay(60);
saved; // → ['abc']

const drawn: number[] = [];
const draw = throttle((position: number) => drawn.push(position), 20);
draw(1);
draw(2);
draw(3);
drawn; // → [1]
await delay(60);
drawn; // → [1, 3]
```

`debounce` runs once the calls have stopped for a while: the end of what someone types. `throttle` runs at once, then once in each interval as long as calls go on, the last one included: a position, a progress. `leading` and `trailing` choose the edges.

`flush()` runs at once the call that waits, when a page closes; `cancel()` forgets it, when a component goes. With a `signal` in the options, an abort cancels, and every later call does nothing.

Neither gives an answer back. To wait for one, use `latest` with a `delay`, as above.

## A queue

A queue is made of what is above:

- one task at a time, in order: `createLimiter(1)`;
- empty it: give its calls one `signal`, and abort it;
- wait until all is done: `await Promise.allSettled(calls)`;
- hold back whoever fills it: [`mapConcurrent`](lazy.md), which reads its source only as fast as its results are read.

```ts
import { createLimiter, delay } from '@yaltaan/core/async';

const oneAtATime = createLimiter(1);
const sent: string[] = [];
const send = (text: string, ms: number): Promise<void> =>
  oneAtATime(async () => {
    await delay(ms);
    sent.push(text);
  });

const calls = [send('slow', 10), send('quick', 1)];
await Promise.allSettled(calls);
sent; // → ['slow', 'quick']
```

## Test without waiting

Each function that waits takes a `clock`, an object with the `setTimeout` and `clearTimeout` of the platform. By default it is `globalThis`, read at each call, so the fake timers of Vitest, Jest or `node:test` work with nothing to do. To pass one by hand:

```ts
import { withTimeout, type Clock } from '@yaltaan/core/async';

let ring = (): void => {};
const clock: Clock = {
  setTimeout: (run) => {
    ring = run;
    return 1;
  },
  clearTimeout: () => {},
};

const call = withTimeout(() => new Promise<never>(() => {}), 60_000, { clock });
ring();
await call.catch((error: Error) => error.message); // → 'no answer in 60000 ms'
```

## Good to know

- An abort rejects at once with the reason of the signal, even when the task does not hear it. The task then goes on for nobody, and its failure is not reported as unhandled.
- A signal aborted already starts nothing.
- An abort is heard by a listener. If another one, added before on the same signal, calls `stopImmediatePropagation()`, ours never runs, and the wait ends at its next event only. The platform's own `fetch` does not depend on it; `AbortSignal.any([signal])` gives a signal that does not either, at the cost of one object per wait.
- A wait is a number of milliseconds from 0 to 2³¹ − 1, about 24 days. The platform would turn a longer one into 1 ms without a word; here it is a `RangeError`.
- These failures are exceptions, as with `fetch`. For a [`Result`](result.md), turn them at the edge: `withTimeout(load, 5000).then(ok, err)`.

## What it does not do

- An abort cannot undo a write already sent. Use `latest` for reads such as a file preview. For saves that must reach the server in order, use one limiter with one slot.
- A limiter bounds running tasks only. A task that waits for another place on its own full limiter can block forever. For a long input, use `mapConcurrent` to avoid queuing every item.
- `dedupe` keeps no result for later. For reuse after a request finishes, see [`memoAsync`](cache.md).
- There is no maximum wait for `debounce`. Choose `throttle` if work must continue during a gesture. An explicit `flush()` can run a pending call early. It restarts the throttle interval and leaves the debounce timer alone. Neither wrapper passes a receiver to the function.
