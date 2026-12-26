import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import {
  assertScales,
  assertType,
  CallbackError,
  declareAdversarial,
  HostileError,
  outcomeOfPromise,
  TestClock,
  turn,
  type Callback,
  type Equal,
} from '@yaltaan/testing';

import type { TaskContext } from '../async/index.ts';
import { createLru, memo, memoAsync, memoWeak, type CacheClock, type Lru } from './index.ts';

const SUBPATH = '@yaltaan/core/cache';

/** Tasks that end when told to, and what each was given. */
function tasks() {
  const started: { readonly signal: AbortSignal; answer(value: unknown): void; fail(error: unknown): void }[] = [];
  const task = (_: unknown, { signal }: TaskContext): Promise<unknown> =>
    new Promise((answer, fail) => started.push({ signal, answer, fail }));
  return { started, task };
}

function collector(): () => void {
  setFlagsFromString('--expose-gc');
  return runInNewContext('gc') as () => void;
}

test('the clock of a cache is the one of the platform, or any object with its performance.now', async () => {
  const platform: CacheClock = globalThis;
  assert.equal(createLru({ max: 1, ttl: 60_000, clock: platform }).set('a', 1), true);
  const clock = new TestClock();
  await clock.asGlobal(async () => {
    const cache = createLru<string, number>({ max: 1, ttl: 5 });
    const load = memoAsync(async () => clock.now(), { max: 1, ttl: 2, staleWhileRevalidate: 2, failureTtl: 1 });
    cache.set('a', 1);
    assert.equal(await load(), 0);
    clock.tick(4);
    assert.equal(cache.peek('a'), 1);
    assert.equal(await load(), 4);
    clock.tick(1);
    assert.equal(cache.peek('a'), undefined);
  });
  // Called on the object, as a method, and never by a cache that keeps its entries for ever.
  class Counted {
    reads = 0;
    readonly performance = this;
    now(): number {
      return (this.reads += 1);
    }
  }
  const counted = new Counted();
  const cache = createLru({ max: 2, ttl: 1.5, clock: counted });
  cache.set('a', 1);
  assert.deepEqual([cache.has('a'), cache.has('a'), counted.reads], [true, false, 3]);
  for (const ttl of [undefined, Infinity]) {
    const kept = createLru({ max: 2, ttl, clock: counted });
    kept.set('a', 1);
    assert.equal(kept.get('a'), 1);
    const load = memoAsync(() => 1, { max: 1, ttl, clock: counted });
    assert.deepEqual([await load(), await load()], [1, 1]);
  }
  assert.equal(counted.reads, 3);
});

test('an entry is there until its time, and gone at it', () => {
  const clock = new TestClock();
  const cache = createLru<string, number>({ max: 3, ttl: 10, clock });
  cache.set('a', 1);
  clock.tick(5);
  cache.set('b', 2);
  // A use does not lengthen its life.
  assert.equal(cache.get('a'), 1);
  clock.tick(4.5);
  assert.deepEqual([cache.get('a'), cache.size], [1, 2]);
  clock.tick(0.5);
  assert.deepEqual([cache.get('a'), cache.size, [...cache]], [undefined, 1, [['b', 2]]]);
  assert.equal(cache.delete('a'), false);
});

test('whatever is asked first, of a cache whose entries have expired, is told that they are gone', () => {
  const asks: Record<string, [ask: (cache: Lru<string, number>) => unknown, answer: unknown]> = {
    size: [(cache) => cache.size, 0],
    weight: [(cache) => cache.weight, 0],
    get: [(cache) => cache.get('a'), undefined],
    peek: [(cache) => cache.peek('a'), undefined],
    has: [(cache) => cache.has('a'), false],
    delete: [(cache) => cache.delete('a'), false],
    iteration: [(cache) => [...cache], []],
  };
  for (const [name, [ask, answer]] of Object.entries(asks)) {
    const clock = new TestClock();
    const cache = createLru<string, number>({ max: 3, ttl: 10, clock, maxWeight: 10, weigh: (weight) => weight });
    cache.set('a', 1);
    cache.set('b', 2);
    clock.tick(10);
    assert.deepEqual(ask(cache), answer, name);
  }
});

test('what has expired leaves its place to what lives, though it was used later', () => {
  const clock = new TestClock();
  const cache = createLru<string, number>({ max: 2, ttl: 10, clock, maxWeight: 10, weigh: (weight) => weight });
  cache.set('old', 5);
  clock.tick(5);
  cache.set('lives', 5);
  cache.get('old');
  clock.tick(5);
  cache.set('new', 5);
  assert.deepEqual(
    [...cache],
    [
      ['lives', 5],
      ['new', 5],
    ],
  );
  assert.equal(cache.weight, 10);
});

test('a weight that is none, or a weigh that throws, changes nothing', () => {
  const thrown = new Error('thrown');
  let weight: unknown = 1;
  const weigh = (): number => {
    if (weight === thrown) {
      throw thrown;
    }
    return weight as number;
  };
  const cache = createLru<string, number>({ max: 2, maxWeight: 5, weigh });
  cache.set('a', 1);
  cache.set('b', 2);
  for (weight of [Number.NaN, -1, 1.5, Infinity, 2 ** 53, '1', undefined, 1n]) {
    assert.throws(() => cache.set('a', 3), { name: 'RangeError', message: `weight: ${String(weight)}` });
  }
  weight = thrown;
  assert.throws(() => cache.set('a', 3), thrown);
  assert.deepEqual([[...cache].join(), cache.weight], ['a,1,b,2', 2]);
  // The largest sum is exact: no entry is counted by a sum past the safe numbers.
  const large = Number.MAX_SAFE_INTEGER;
  const wide = createLru<string, number>({ max: 3, maxWeight: large, weigh: (value) => value });
  wide.set('a', large);
  wide.set('b', large - 1);
  wide.set('c', 1);
  assert.deepEqual([wide.weight, wide.size], [large, 2]);
  wide.set('d', 0);
  assert.deepEqual([wide.weight, wide.size], [large, 3]);
});

test('what the clock throws goes through every method that reads it, and changes nothing', () => {
  const thrown = new Error('clock');
  let broken = false;
  const now = (): number => {
    if (broken) {
      throw thrown;
    }
    return 0;
  };
  const cache = createLru<string, number>({ max: 2, ttl: 10, clock: { performance: { now } } });
  cache.set('a', 1);
  broken = true;
  const calls: readonly (() => unknown)[] = [
    () => cache.get('a'),
    () => cache.peek('a'),
    () => cache.has('a'),
    () => cache.set('b', 2),
    () => cache.delete('a'),
    () => cache.size,
    () => cache.weight,
    () => cache[Symbol.iterator](),
  ];
  for (const call of calls) {
    assert.throws(call, thrown);
  }
  broken = false;
  assert.deepEqual([...cache], [['a', 1]]);
});

test('weigh is given the value and the key, once for each set', () => {
  const given: unknown[] = [];
  const cache = createLru({
    max: 2,
    maxWeight: 9,
    weigh: (value: string, key: number) => (given.push([value, key]), value.length),
  });
  assert.equal(cache.set(1, 'one'), true);
  assert.equal(cache.set(2, 'a long one'), false);
  assert.deepEqual(given, [
    ['one', 1],
    ['a long one', 2],
  ]);
});

test('an iteration goes over the entries as they were, whatever is done to the cache meanwhile', () => {
  const cache = createLru<string, number>({ max: 5 });
  ['user/1', 'page/1', 'user/2'].forEach((key, index) => cache.set(key, index));
  const seen: string[] = [];
  for (const [key] of cache) {
    seen.push(key);
    cache.get(key);
    if (key.startsWith('user/')) {
      cache.delete(key);
    }
    cache.set('new', 1);
  }
  assert.deepEqual(seen, ['user/1', 'page/1', 'user/2']);
  // Set again in this order, the entries make the same cache.
  assert.deepEqual(new Map(cache), new Map([['page/1', 1] as const, ['new', 1] as const]));
  assert.deepEqual(
    [...cache].map(([key]) => key),
    ['page/1', 'new'],
  );
  const iterator = cache[Symbol.iterator]();
  assert.equal(iterator[Symbol.iterator](), iterator);
});

test('memo calls its function again for what is no longer in the cache, and hands it the input alone', () => {
  const given: unknown[] = [];
  const cache = createLru<string, number>({ max: 1 });
  const length = memo((...args: [string]) => (given.push(args), args[0].length), { cache });
  assert.deepEqual(['ab', 'ab', 'abc', 'ab'].map(length), [2, 2, 3, 2]);
  cache.delete('ab');
  assert.equal(length('ab'), 2);
  assert.deepEqual(given, [['ab'], ['abc'], ['ab'], ['ab']]);
  const user = memo(({ name }: { id: number; name: string }) => name, {
    cache: createLru({ max: 10 }),
    key: ({ id }) => id,
  });
  assert.deepEqual([user({ id: 1, name: 'Ada' }), user({ id: 1, name: 'Grace' })], ['Ada', 'Ada']);
});

test('memo gives what it has found, whose time may pass while it is given', () => {
  let time = 0;
  const cache = createLru<string, number>({ max: 1, ttl: 2, clock: { performance: { now: () => (time += 1) } } });
  let runs = 0;
  const length = memo((text: string) => ((runs += 1), text.length), { cache });
  assert.deepEqual([length('ab'), length('ab'), runs], [2, 2, 1]);
  assert.equal(cache.has('ab'), false);
});

test('memo gives what its function gave, when the clock of the cache calls it for the same key meanwhile', () => {
  // The time stands still, or the entry expires at the next look.
  for (const [nth, step] of [1, 2, 3, 4, 5, 6, 7].flatMap((nth) => [0, 1].map((step) => [nth, step] as const))) {
    let [looks, runs] = [0, 0];
    const now = (): number => {
      looks += 1;
      const time = looks * step;
      if (looks === nth) {
        assert.equal(seven('key'), 7);
      }
      return time;
    };
    const cache = createLru<string, number>({ max: 1, ttl: 1, clock: { performance: { now } } });
    const seven = memo((_: string): number => ((runs += 1), 7), { cache });
    assert.equal(seven('key'), 7, `the look ${nth} at the clock, ${step} ms between two`);
    assert.ok(runs <= 2);
  }
});

test('memo gives an answer that is too heavy to be kept', () => {
  const cache = createLru({ max: 10, maxWeight: 3, weigh: (text: string) => text.length });
  let runs = 0;
  const twice = memo((text: string) => ((runs += 1), text + text), { cache });
  assert.deepEqual([twice('ab'), twice('ab'), runs, cache.size], ['abab', 'abab', 2, 0]);
});

test('memoWeak keeps its answers in the WeakMap given, which forgets one on demand', () => {
  const cache = new WeakMap<object, number>();
  let runs = 0;
  const count = memoWeak((keys: object) => ((runs += 1), Object.keys(keys).length), { cache });
  const record: Record<string, number> = { a: 1 };
  assert.deepEqual([count(record), count(record), cache.get(record), runs], [1, 1, 1, 1]);
  record['b'] = 2;
  assert.equal(count(record), 1);
  cache.delete(record);
  assert.deepEqual([count(record), runs], [2, 2]);
  assert.throws(() => count(1 as never), TypeError);
});

test('memoAsync: each table line of a key, from its first call to the end of its time', async () => {
  const clock = new TestClock();
  const { started, task } = tasks();
  const load = memoAsync(task, { max: 2, ttl: 10, staleWhileRevalidate: 10, failureTtl: 3, clock });
  const [first, joined] = [load(), load()];
  assert.equal(started.length, 1);
  const answer = {};
  started[0]!.answer(answer);
  assert.ok((await first) === answer && (await joined) === answer);
  clock.tick(9);
  assert.equal(await load(), answer);
  assert.equal(started.length, 1);
  clock.tick(1);
  // Stale: given at once, and asked for again, once.
  assert.deepEqual([await load(), await load(), started.length], [answer, answer, 2]);
  started[1]!.fail('down');
  await turn();
  // The failure is told to nobody, and holds the next attempt back for its time.
  assert.deepEqual([await load(), started.length], [answer, 2]);
  clock.tick(3);
  assert.deepEqual([await load(), started.length], [answer, 3]);
  started[2]!.answer('next');
  await turn();
  assert.equal(await load(), 'next');
  clock.tick(20);
  const last = load();
  started[3]!.fail('down again');
  await assert.rejects(last, (error) => error === 'down again');
  await assert.rejects(load(), (error) => error === 'down again');
  clock.tick(3);
  void load();
  assert.equal(started.length, 5);
  assert.ok(started.every(({ signal }) => !signal.aborted));
});

test('memoAsync: an answer of a time of 0 is asked for again at each call, and given meanwhile', async () => {
  const { started, task } = tasks();
  const load = memoAsync(task, { max: 1, ttl: 0, staleWhileRevalidate: Infinity, clock: new TestClock() });
  const first = load();
  started[0]!.answer('one');
  assert.equal(await first, 'one');
  assert.equal(await load(), 'one');
  started[1]!.answer('two');
  await turn();
  assert.equal(await load(), 'two');
  assert.equal(started.length, 3);
});

test('memoAsync: an invalidation reaches the task that runs; those who wait for it still get its answer', async () => {
  for (const forget of ['delete', 'clear'] as const) {
    const { started, task } = tasks();
    const load = memoAsync(task, { max: 2, key: (key: string) => key });
    const before = load('a');
    load[forget]('a');
    const after = load('a');
    assert.equal(started.length, 2);
    started[1]!.answer('new');
    started[0]!.answer('old');
    assert.deepEqual([await before, await after, await load('a')], ['old', 'new', 'new']);
    assert.ok(started.every(({ signal }) => !signal.aborted));
    // The one that was replaced is told once nobody waits for it, and leaves the other alone.
    load[forget]('a');
    const controller = new AbortController();
    const left = load('a', { signal: controller.signal });
    load[forget]('a');
    const stays = load('a');
    controller.abort('left');
    await assert.rejects(left, (error) => error === 'left');
    assert.deepEqual([started[2]!.signal.reason, started[3]!.signal.aborted], ['left', false]);
    started[2]!.answer('left');
    await turn();
    void load('a');
    assert.equal(started.length, 4);
    started[3]!.answer('kept');
    assert.deepEqual([await stays, await load('a')], ['kept', 'kept']);
  }
});

test('memoAsync: a revalidation that is invalidated is told so, and may be asked for again from there', async () => {
  const clock = new TestClock();
  const { started, task } = tasks();
  const load = memoAsync(task, { max: 1, ttl: 1, staleWhileRevalidate: 9, clock });
  const first = load();
  started[0]!.answer('old');
  await first;
  clock.tick(1);
  assert.equal(await load(), 'old');
  let again: Promise<unknown> | undefined;
  const { signal } = started[1]!;
  signal.addEventListener('abort', () => (again = load()));
  load.delete();
  const { name, message } = signal.reason as DOMException;
  assert.deepEqual([name, message], ['AbortError', 'its answer was invalidated']);
  started[1]!.answer('stopped');
  started[2]!.answer('new');
  assert.deepEqual([await again, await load(), started.length], ['new', 'new', 3]);
});

test('memoAsync: a task that invalidates its own key is not kept', async () => {
  let runs = 0;
  const load = memoAsync(
    async () => {
      load.delete();
      return (runs += 1);
    },
    { max: 1 },
  ) as { (): Promise<number>; delete(): void };
  assert.deepEqual([await load(), await load()], [1, 2]);
});

test('memoAsync: what the key or the weight throws is a failure of the call, that keeps nothing', async () => {
  const error = new Error('thrown');
  const throws = (): never => {
    throw error;
  };
  const { signal } = new AbortController();
  const unnamed = memoAsync(() => assert.fail('task'), { max: 1, key: throws });
  await assert.rejects(unnamed(undefined, { signal }), error);
  let runs = 0;
  const task = (): number => (runs += 1);
  const unweighed = memoAsync(task, { max: 1, maxWeight: 1, weigh: throws, failureTtl: 9 });
  await assert.rejects(unweighed(undefined, { signal }), error);
  await assert.rejects(unweighed(undefined, { signal }), error);
  assert.equal(runs, 2);
  // An answer that is not to be kept is not weighed.
  const told = unweighed();
  unweighed.delete();
  assert.equal(await told, 3);
  const wrong = memoAsync(task, { max: 1, maxWeight: 1, weigh: () => -1 });
  await assert.rejects(wrong(), { name: 'RangeError', message: 'weight: -1' });
  assert.equal(getEventListeners(signal, 'abort').length, 0);
});

test('memoAsync: weigh is given the answer and its key, and one too heavy is given and not kept', async () => {
  const given: unknown[] = [];
  const load = memoAsync(async (id: number) => 'x'.repeat(id), {
    max: 9,
    maxWeight: 3,
    weigh: (answer, key) => (given.push([answer, key]), answer.length),
  });
  assert.deepEqual([await load(2), await load(4), await load(4), await load(2)], ['xx', 'xxxx', 'xxxx', 'xx']);
  assert.deepEqual(given, [
    ['xx', 2],
    ['xxxx', 4],
    ['xxxx', 4],
  ]);
});

test('memoAsync: failures are held apart from the answers, as many of them', async () => {
  let runs = 0;
  const load = memoAsync(
    async (id: number) => {
      runs += 1;
      if (id > 0) {
        throw new Error(`no ${id}`);
      }
      return 'answer';
    },
    { max: 2, failureTtl: 1000 },
  );
  await load(0);
  for (const id of [1, 2, 3, 3, 2, 0]) {
    await load(id).catch(() => {});
  }
  assert.equal(runs, 4);
  await assert.rejects(load(1), { message: 'no 1' });
  assert.equal(runs, 5);
});

test('memoAsync: the task is given the first input; a call aborted already neither runs it nor counts', async () => {
  const inputs: string[] = [];
  const load = memoAsync(async ({ from }: { id: number; from: string }) => (inputs.push(from), from), {
    max: 1,
    key: ({ id }) => id,
  });
  const signal = AbortSignal.abort('why');
  await assert.rejects(load({ id: 1, from: 'aborted' }, { signal }), (error) => error === 'why');
  assert.deepEqual(await Promise.all(['a', 'b'].map((from) => load({ id: 1, from }))), ['a', 'a']);
  assert.deepEqual(inputs, ['a']);
  load.delete(1);
  assert.equal(await load({ id: 1, from: 'c' }), 'c');
  // Aborted by its own key: the task is not run either.
  const controller = new AbortController();
  let runs = 0;
  const stops = memoAsync(() => (runs += 1), { max: 1, key: () => controller.abort('by the key') });
  await assert.rejects(stops(undefined, { signal: controller.signal }), (error) => error === 'by the key');
  assert.equal(runs, 0);
});

test('what leaves a cache is let go: evicted, replaced, deleted, cleared, or expired once it is called', async () => {
  const collect = collector();
  const clock = new TestClock();
  const refs = new Map<string, WeakRef<object>>();
  const made = (name: string): object => {
    const value = {};
    refs.set(name, new WeakRef(value));
    return value;
  };
  const cacheFor = (ttl?: number): Lru<string, object> => createLru({ max: 2, ttl, clock });
  const [bounded, cleared, expiring] = [cacheFor(), cacheFor(5), cacheFor(5)];
  const weak = memoWeak(() => made('about an object'));
  const deleted = memoAsync(async () => made('answer deleted'), { max: 1 });
  let runs = 0;
  const next = (what: string): object => made(`${what} ${(runs += 1)}`);
  const expired = memoAsync(async () => next('answer'), { max: 1, ttl: 5, clock });
  const failed = memoAsync(() => Promise.reject(next('failure')), { max: 1, failureTtl: 5, clock });
  const left = memoAsync(() => new Promise(() => {}), { max: 1, key: (input: object) => input });
  // In a function of its own, whose variables are gone once it has returned.
  await (async () => {
    ['evicted', 'deleted', 'replaced', 'kept'].forEach((name) => {
      bounded.set(name, made(name));
      bounded.delete('deleted');
    });
    bounded.set('replaced', made('in its place'));
    cleared.set('a', made('cleared'));
    cleared.clear();
    expiring.set('a', made('expired'));
    weak({});
    await deleted();
    deleted.delete();
    await Promise.allSettled([expired(), failed()]);
    clock.tick(4);
    expiring.set('b', made('not expired'));
    clock.tick(1);
    // Any call does.
    expiring.has('another');
    // The task that nobody waits for any more never ends: its key is let go all the same.
    const controller = new AbortController();
    const call = left(made('key of a task left'), { signal: controller.signal });
    controller.abort();
    await call.catch(() => {});
  })();
  void expired();
  void failed().catch(() => {});
  await turn();
  collect();
  assert.deepEqual(
    [...refs].filter(([, ref]) => ref.deref() !== undefined).map(([name]) => name),
    ['kept', 'in its place', 'not expired', 'answer 3', 'failure 4'],
  );
  // Held until here: what they hold is what counts.
  assert.deepEqual([bounded.size, cleared.size, expiring.size], [2, 0, 1]);
  assert.equal([deleted, expired, failed, left, weak].length, 5);
});

test('a set past the maximum, an expiry and a use take the time they take alone, whatever the cache holds', () => {
  const work = (max: number) => (): void => {
    const clock = new TestClock();
    const cache = createLru<number, number>({ max, ttl: max, clock });
    for (let key = 0; key < 3 * max; key += 1) {
      cache.set(key, key);
      cache.get(key - (max >> 1));
      clock.tick(key % 3);
    }
  };
  assertScales('sets that evict, uses and expiries', work(1000), work(8000), { expected: 8, refused: 64 });
});

test('an option that is not what is asked is refused by its name', () => {
  const [fn, cache] = [(): number => 1, createLru<unknown, number>({ max: 1 })];
  const notFunction = (name: string) => ({ name: 'TypeError', message: `${name}: not a function` });
  const outOfRange = (name: string, value: unknown) => ({ name: 'RangeError', message: `${name}: ${String(value)}` });
  for (const count of [0, -1, 1.5, Number.NaN, Infinity, 2 ** 53, '1', null, undefined] as number[]) {
    assert.throws(() => createLru({ max: count }), outOfRange('max', count));
    assert.throws(() => memoAsync(fn, { max: count }), outOfRange('max', count));
    assert.throws(() => createLru({ max: 1, maxWeight: count, weigh: fn }), outOfRange('maxWeight', count));
    assert.throws(() => memoAsync(fn, { max: 1, maxWeight: count, weigh: fn }), outOfRange('maxWeight', count));
  }
  for (const ms of [-1, Number.NaN, '1', null, 1n] as number[]) {
    assert.throws(() => createLru({ max: 1, ttl: ms }), outOfRange('ttl', ms));
    assert.throws(() => memoAsync(fn, { max: 1, ttl: ms }), outOfRange('ttl', ms));
    assert.throws(() => memoAsync(fn, { max: 1, ttl: ms, staleWhileRevalidate: 5 }), outOfRange('ttl', ms));
    assert.throws(() => memoAsync(fn, { max: 1, failureTtl: ms }), outOfRange('failureTtl', ms));
    const refused = outOfRange('staleWhileRevalidate', ms);
    assert.throws(() => memoAsync(fn, { max: 1, ttl: 5, staleWhileRevalidate: ms }), refused);
  }
  // Nothing would be kept, or for how long is not said.
  assert.throws(() => createLru({ max: 1, ttl: 0 }), outOfRange('ttl', 0));
  assert.throws(() => memoAsync(fn, { max: 1, ttl: 0 }), outOfRange('ttl', 0));
  assert.throws(() => memoAsync(fn, { max: 1, failureTtl: 0 }), outOfRange('failureTtl', 0));
  for (const staleWhileRevalidate of [Number.MIN_VALUE, 1, Infinity]) {
    assert.throws(() => memoAsync(fn, { max: 1, staleWhileRevalidate }), outOfRange('ttl', undefined));
  }
  memoAsync(fn, { max: 1, staleWhileRevalidate: 0 });
  for (const no of [1, null, {}] as never[]) {
    assert.throws(() => createLru({ max: 1, maxWeight: 5, weigh: no }), notFunction('weigh'));
    assert.throws(() => memoAsync(fn, { max: 1, maxWeight: 5, weigh: no }), notFunction('weigh'));
    assert.throws(() => memoAsync(fn, { max: 1, key: no }), notFunction('key'));
    assert.throws(() => memoAsync(no, { max: 1 }), notFunction('task'));
    assert.throws(() => memo(no, { cache }), notFunction('fn'));
    assert.throws(() => memo(fn, { cache, key: no }), notFunction('key'));
    assert.throws(() => memo(fn, { cache: no }), notFunction('cache.get'));
    assert.throws(() => memoWeak(no), notFunction('fn'));
    assert.throws(() => memoWeak(fn, { cache: no }), notFunction('cache.get'));
  }
  assert.throws(() => memo(fn, {} as never), notFunction('cache.get'));
  assert.throws(() => createLru({ max: 1, maxWeight: 5 } as never), notFunction('weigh'));
  assert.throws(() => memoAsync(fn, { max: 1, maxWeight: 5 } as never), notFunction('weigh'));
  assert.throws(() => createLru({ max: 1, weigh: fn } as never), outOfRange('maxWeight', undefined));
  // The least and the most of what is accepted.
  createLru({ max: 1, maxWeight: 1, weigh: fn, ttl: Number.MIN_VALUE });
  createLru({ max: Number.MAX_SAFE_INTEGER, maxWeight: Number.MAX_SAFE_INTEGER, weigh: fn, ttl: Infinity });
});

test('the types: a key is asked for when the input is none, a limit on the weight takes both options', async () => {
  const length = memo((text: string) => text.length, { cache: createLru({ max: 9 }) });
  assertType<Equal<typeof length, (input: string) => number>>();
  const config = memo(() => ({ dark: true }), { cache: createLru({ max: 1, ttl: 60_000 }) });
  assertType<Equal<ReturnType<typeof config>, { dark: boolean }>>();
  const unit = memo((unit: 'ms' | 's') => unit.length, { cache: createLru<string, number>({ max: 2 }) });
  const byId = memo((user: { id: string }) => user.id.length, { cache: createLru({ max: 9 }), key: ({ id }) => id });
  assert.deepEqual([length('abc'), config(), unit('ms'), byId({ id: 'a' })], [3, { dark: true }, 2, 1]);
  const load = memoAsync(async (id: string, { signal }) => (signal.aborted ? 0 : id.length), { max: 9 });
  const answer = load('ab');
  assertType<Equal<typeof answer, Promise<number>>>();
  assert.equal(await answer, 2);
  const pages = createLru({ max: 9, maxWeight: 9, weigh: (html: string, key: number) => html.length + key });
  assertType<Equal<typeof pages, Lru<number, string>>>();
  const check = (): void => {
    // @ts-expect-error -- an object is no key by itself
    memo((user: { id: string }) => user.id, { cache: createLru({ max: 9 }) });
    // @ts-expect-error -- the same
    memoAsync(async (user: { id: string }) => user.id, { max: 9 });
    // @ts-expect-error -- the cache is asked for
    memo((id: string) => id);
    // @ts-expect-error -- a `Map` has no maximum
    memo((id: string) => id, { cache: new Map<string, string>() });
    // @ts-expect-error -- the keys of the cache are not those of the function
    memo((id: string) => id, { cache: createLru<number, string>({ max: 9 }) });
    // @ts-expect-error -- nor all of them
    memo((id: string) => id, { cache: createLru<'a', string>({ max: 9 }) });
    // @ts-expect-error -- the function gives values that the cache does not hold
    memo((id: string) => id, { cache: createLru<string, 'a'>({ max: 9 }) });
    // @ts-expect-error -- the same, with a key
    memo((id: string) => id, { cache: createLru<number, 'a'>({ max: 9 }), key: Number });
    // @ts-expect-error -- the same, for a `WeakMap`
    memoWeak((user: { id: string }) => user.id, { cache: new WeakMap<{ id: string }, 'a'>() });
    // Those that hold more.
    memo((id: string) => id, { cache: createLru<string | number, string | null>({ max: 9 }) });
    memoWeak((user: { id: string }) => user.id, { cache: new WeakMap<object, string | null>() });
    // @ts-expect-error -- a cache is no cache of more values, which would be put in it
    const wider: Lru<string, number | string> = createLru<string, number>({ max: 1 });
    void wider;
    // @ts-expect-error -- the maximum is asked for
    createLru({});
    // @ts-expect-error -- a limit without what weighs
    createLru({ max: 9, maxWeight: 9 });
    // @ts-expect-error -- the same
    memoAsync(async (id: string) => id, { max: 9, maxWeight: 9 });
    // @ts-expect-error -- the keys of a `WeakMap` are objects
    memoWeak((id: string) => id);
    // @ts-expect-error -- the input is asked for
    void load();
    // @ts-expect-error -- the key is a text
    load.delete(1);
  };
  assert.equal(typeof check, 'function');
});

/** Whether `error` is one that the adversarial values throw, or that refuses them. */
const isTheirs = (error: unknown): boolean =>
  error instanceof HostileError ||
  error instanceof CallbackError ||
  error instanceof TypeError ||
  error instanceof RangeError ||
  typeof error === 'string';

/** `value` as a key and as a value: found again, once, as it is. */
function holds(value: unknown): void {
  const cache = createLru<unknown, unknown>({ max: 2 });
  assert.equal(cache.set(value, value), true);
  assert.ok(Object.is(cache.get(value), value) && cache.has(value) && cache.size === 1);
  assert.equal([...cache].length, 1);
  assert.equal(cache.delete(value), true);
}

declareAdversarial(SUBPATH, 'createLru', {
  boundary: (value) => {
    holds(value);
    const isCount = Number.isSafeInteger(value) && (value as number) > 0;
    try {
      assert.equal(createLru({ max: value as number }).size, 0);
      assert.ok(isCount);
    } catch (error) {
      assert.ok(error instanceof RangeError && !isCount, String(error));
    }
  },
  structures: holds,
  hostile: holds,
  unicode: holds,
  callbacks: (callback: Callback) => {
    const cache = createLru<string, unknown>({ max: 2, maxWeight: 2, weigh: callback as () => number });
    try {
      assert.equal(typeof cache.set('a', [1]), 'boolean');
    } catch (error) {
      assert.ok(isTheirs(error), String(error));
      assert.deepEqual([cache.size, cache.weight], [0, 0]);
    }
  },
  async: { na: 'createLru is synchronous' },
});

/** `value` as the input and as the answer of a function that remembers: the function is called once for it. */
function remembers(value: unknown): void {
  let runs = 0;
  const same = memo((input: unknown) => ((runs += 1), input), { cache: createLru({ max: 2 }), key: (input) => input });
  assert.ok(Object.is(same(value), value) && Object.is(same(value), value));
  assert.equal(runs, 1);
}

declareAdversarial(SUBPATH, 'memo', {
  boundary: remembers,
  structures: remembers,
  hostile: remembers,
  unicode: remembers,
  callbacks: (callback: Callback) => {
    const cache = createLru<string, unknown>({ max: 2 });
    const called = memo(callback as (input: string) => unknown, { cache });
    try {
      const answer = called('a');
      assert.ok(Object.is(called('a'), answer) && cache.size === 1);
    } catch (error) {
      assert.ok(isTheirs(error) && cache.size === 0, String(error));
    }
  },
  async: { na: 'memo is synchronous' },
});

/** The same for an object; what is none is refused, as a `WeakMap` does. */
function remembersWeakly(value: unknown): void {
  let runs = 0;
  const same = memoWeak((input: object) => ((runs += 1), input));
  if (Object(value) === value) {
    assert.ok(same(value as object) === value && same(value as object) === value);
    assert.equal(runs, 1);
  } else {
    assert.throws(() => same(value as object), TypeError);
  }
}

declareAdversarial(SUBPATH, 'memoWeak', {
  boundary: remembersWeakly,
  structures: remembersWeakly,
  hostile: remembersWeakly,
  unicode: remembersWeakly,
  callbacks: (callback: Callback) => {
    const called = memoWeak(callback as (input: object) => unknown);
    const input = {};
    try {
      assert.ok(Object.is(called(input), called(input)));
    } catch (error) {
      assert.ok(isTheirs(error), String(error));
    }
  },
  async: { na: 'memoWeak is synchronous' },
});

/** `value` as the input and as the answer, held in an array: read by `await` as it is, it may be anything else. */
async function remembersLater(value: unknown): Promise<void> {
  let runs = 0;
  const load = memoAsync((input: unknown) => ((runs += 1), [input]), { max: 2, key: (input) => input });
  const [one, two] = [await load(value), await load(value)];
  assert.ok(one === two && Object.is(one[0], value) && runs === 1);
}

declareAdversarial(SUBPATH, 'memoAsync', {
  boundary: remembersLater,
  structures: remembersLater,
  hostile: remembersLater,
  unicode: remembersLater,
  callbacks: async (callback: Callback) => {
    const load = memoAsync(callback as (input: string) => unknown, { max: 1, failureTtl: 1000 });
    const [one, two] = [outcomeOfPromise(load('a')), outcomeOfPromise(load('a'))];
    await turn();
    const again = outcomeOfPromise(load('a'));
    await turn();
    const said = one();
    assert.ok(said.state !== 'failed' || isTheirs(said.error));
    assert.deepEqual([two(), again()], [said, said]);
  },
  async: async ({ signal }) => {
    let runs = 0;
    const load = memoAsync(
      async () => {
        runs += 1;
        await turn();
        return 'answer';
      },
      { max: 1 },
    );
    const before = signal.aborted;
    try {
      assert.equal(await load(undefined, { signal }), 'answer');
      assert.equal(await load(), 'answer');
      assert.equal(runs, 1);
    } catch (error) {
      assert.ok(signal.aborted && error === signal.reason, String(error));
      assert.equal(runs, before ? 0 : 1);
    }
    assert.equal(getEventListeners(signal, 'abort').length, 0);
  },
});
