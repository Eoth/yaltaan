import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import {
  assertCovers,
  assertType,
  CallbackError,
  declareAdversarial,
  drawnIterator,
  fc,
  HostileError,
  outcomeOf,
  sourceOf,
  type Callback,
  type Equal,
} from '@yaltaan/testing';
import { mapAsync } from 'es-toolkit';

import { mapConcurrent, type MapContext } from './index.ts';

const SUBPATH = '@yaltaan/core/collection';

/** Every result, in the order they come. */
async function all<T>(results: AsyncIterable<T>): Promise<T[]> {
  const read: T[] = [];
  for await (const result of results) {
    read.push(result);
  }
  return read;
}

/** Calls that answer when told to, and what each was given. */
function calls() {
  const started: (Deferred<string> & { readonly item: unknown; readonly context: MapContext })[] = [];
  const mapper = (item: unknown, context: MapContext): Promise<string> => {
    const call = { ...deferred<string>(), item, context };
    started.push(call);
    return call.promise;
  };
  return { started, mapper };
}

/** A turn of the event loop: every answer given is delivered. */
const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason: unknown) => void;
}

/** A promise settled from outside: `Promise.withResolvers` is not in the baseline yet. */
function deferred<T>(): Deferred<T> {
  let settle: Omit<Deferred<T>, 'promise'>;
  const promise = new Promise<T>((resolve, reject) => (settle = { resolve, reject }));
  return { promise, ...settle! };
}

/** A source that writes in `log` what is done to it. */
function told<T>(items: readonly T[], log: string[], asynchronous = false) {
  let index = 0;
  const source = {
    next: () => {
      log.push(`next ${index}`);
      const result = index < items.length ? { done: false, value: items[index++]! } : { done: true, value: undefined };
      return asynchronous ? Promise.resolve(result) : result;
    },
    return: () => {
      log.push('closed');
      return asynchronous ? Promise.resolve({ done: true }) : { done: true };
    },
  };
  return { [asynchronous ? Symbol.asyncIterator : Symbol.iterator]: () => source } as unknown as Iterable<T>;
}

test('the results come in the order of the elements, whatever the order of the answers', async () => {
  const { started, mapper } = calls();
  const results = all(mapConcurrent('abc', mapper, { concurrency: 3 }));
  await turn();
  assert.deepEqual(
    started.map(({ item, context }) => [item, context.index]),
    [
      ['a', 0],
      ['b', 1],
      ['c', 2],
    ],
  );
  started[2]!.resolve('C');
  started[0]!.resolve('A');
  await turn();
  started[1]!.resolve('B');
  assert.deepEqual(await results, ['A', 'B', 'C']);
});

test('any source is read: synchronous or not; the answers are values or promises', async () => {
  async function* later(): AsyncGenerator<number, void, undefined> {
    yield 1;
    yield 2;
  }
  const results = mapConcurrent(later(), async (item) => String(item), { concurrency: 2 });
  assertType<Equal<typeof results, AsyncGenerator<string, undefined, undefined>>>();
  assert.deepEqual(await all(results), ['1', '2']);
  const plain = mapConcurrent(new Set([1, 2]), (item, { index }) => item * 10 + index, { concurrency: 1 });
  assertType<Equal<typeof plain, AsyncGenerator<number, undefined, undefined>>>();
  assert.deepEqual(await all(plain), [10, 21]);
  assert.deepEqual(await all(mapConcurrent([], () => 1, { concurrency: 1 })), []);
});

test('an answer is awaited as await does it, whatever answers to then', async () => {
  const thrower = { then: () => assert.fail('then') };
  const answers = [
    // A promise with a `then` of its own, which tells another promise, as no native one does.
    Object.assign(Promise.resolve(0), { then: (told: (value: unknown) => void) => told(Promise.resolve(1)) }),
    Promise.resolve(2),
    { then: (told: (value: unknown) => void) => told(Promise.resolve(3)) },
    { then: 'no function' },
    Object.assign(() => 4, { then: (told: (value: unknown) => void) => (told(5), told(6), assert.fail('later')) }),
  ];
  const results = await all(mapConcurrent(answers, (answer) => answer as unknown, { concurrency: 2 }));
  const awaited: unknown[] = [];
  for (const answer of answers) {
    awaited.push(await answer);
  }
  assert.deepEqual(results, awaited);
  let reads = 0;
  const counted = {
    get then() {
      reads += 1;
      return (tell: (value: unknown) => void) => tell(7);
    },
  };
  assert.deepEqual(await all(mapConcurrent([1], () => counted, { concurrency: 1 })), [7]);
  assert.equal(reads, 1);
  await assert.rejects(mapConcurrent([1], () => thrower, { concurrency: 1 }).next(), /then/);
  await assert.rejects(
    mapConcurrent([1], () => Object.create(Promise.prototype) as unknown, { concurrency: 1 }).next(),
    {
      name: 'TypeError',
    },
  );
});

test('a source whose Symbol.asyncIterator is null is synchronous, one without return is not closed', async () => {
  const source = {
    [Symbol.asyncIterator]: null,
    // A promise is an object that holds neither `done` nor `value`: a synchronous source is not waited for.
    [Symbol.iterator]: () => ({ next: () => Promise.resolve({ done: true }) }),
  };
  const results = mapConcurrent(source as unknown as Iterable<number>, (item) => item, { concurrency: 1 });
  assert.deepEqual(await results.next(), { done: false, value: undefined });
  assert.deepEqual(await results.return(undefined), { done: true, value: undefined });
});

test('an iterator that gives no object is named, where the engine would name what it has read of it', async () => {
  const message = 'items: an iterator gives no object';
  const next = (): unknown => ({ done: false, value: 1 });
  for (const name of [Symbol.iterator, Symbol.asyncIterator]) {
    for (const iterator of [1, { next: () => 1 }, { next, return: () => 1 }]) {
      const source = { [name]: () => iterator } as unknown as Iterable<number>;
      const read = async (): Promise<void> => {
        for await (const _ of mapConcurrent(source, (item) => item, { concurrency: 1 })) {
          break;
        }
      };
      await assert.rejects(read, { name: 'TypeError', message });
    }
  }
});

test('nothing is read nor called before a result is asked for, then as far as concurrency', async () => {
  const { started, mapper } = calls();
  const log: string[] = [];
  const results = mapConcurrent(told([1, 2, 3, 4, 5], log), mapper, { concurrency: 2 });
  await turn();
  assert.deepEqual([log, started.length], [[], 0]);
  const first = results.next();
  await turn();
  assert.deepEqual([log, started.length], [['next 0', 'next 1'], 2]);
  started[0]!.resolve('A');
  assert.deepEqual(await first, { done: false, value: 'A' });
  await turn();
  assert.equal(started.length, 2, 'a call starts while a result is asked for, and not before');
  const second = results.next();
  await turn();
  assert.equal(started.length, 3);
  started[2]!.resolve('C');
  await turn();
  assert.equal(started.length, 3, 'a result that waits to be read holds its place');
  started[1]!.resolve('B');
  assert.deepEqual(await second, { done: false, value: 'B' });
  assert.deepEqual(await results.next(), { done: false, value: 'C' });
  await results.return(undefined);
});

test('a source that answers later holds back neither a result that is there nor the end', async () => {
  const { started, mapper } = calls();
  const reads: Deferred<IteratorResult<number, undefined>>[] = [];
  const next = (): Promise<IteratorResult<number, undefined>> => {
    const read = deferred<IteratorResult<number, undefined>>();
    reads.push(read);
    return read.promise;
  };
  const results = mapConcurrent({ [Symbol.asyncIterator]: () => ({ next }) }, mapper, { concurrency: 3 });
  const first = results.next();
  reads[0]!.resolve({ done: false, value: 1 });
  await turn();
  assert.deepEqual([reads.length, started.length], [2, 1], 'one element asked for at a time');
  started[0]!.resolve('A');
  assert.deepEqual(await first, { done: false, value: 'A' });
  reads[1]!.resolve({ done: false, value: 2 });
  await turn();
  assert.deepEqual([reads.length, started.length], [2, 1], 'no result is asked for: the element waits');
  const second = results.next();
  assert.deepEqual([reads.length, started.length], [3, 2]);
  started[1]!.resolve('B');
  assert.deepEqual(await second, { done: false, value: 'B' });
  const end = results.next();
  reads[2]!.resolve({ done: true, value: undefined });
  assert.deepEqual(await end, { done: true, value: undefined });
});

test('a failure comes at its place, after the results before it; it stops the calls after it', async () => {
  for (const asynchronous of [false, true]) {
    const { started, mapper } = calls();
    const log: string[] = [];
    const results = mapConcurrent(told([1, 2, 3, 4, 5], log, asynchronous), mapper, { concurrency: 3 });
    const first = results.next();
    await turn();
    const signals = started.map(({ context }) => context.signal);
    const error = new Error('second');
    started[1]!.reject(error);
    await turn();
    assert.deepEqual(
      signals.map((signal) => signal.aborted),
      [false, false, false],
    );
    started[0]!.resolve('A');
    assert.deepEqual(await first, { done: false, value: 'A' });
    await assert.rejects(results.next(), error);
    assert.equal(started.length, 3, 'no call starts once the failure is known');
    assert.deepEqual(
      signals.map((signal) => signal.aborted),
      [false, false, true],
    );
    assert.equal(signals[2]!.reason, error);
    assert.deepEqual(log, ['next 0', 'next 1', 'next 2', 'closed']);
    started[2]!.reject(new Error('nobody reads it'));
    assert.deepEqual(await results.next(), { done: true, value: undefined });
  }
});

test('a signal read after a failure says why, and what the source says as it closes stays unsaid', async () => {
  const error = new Error('first');
  const throws = (): never => assert.fail('close');
  const rejects = (): Promise<never> => Promise.reject(new Error('close'));
  for (const [symbol, ...ways] of [
    [Symbol.iterator, throws] as const,
    [Symbol.asyncIterator, throws, rejects] as const,
  ]) {
    for (const closes of ways) {
      const { started, mapper } = calls();
      const source = { next: () => ({ done: false, value: 1 }), return: closes };
      const results = mapConcurrent({ [symbol]: () => source } as unknown as Iterable<number>, mapper, {
        concurrency: 2,
      });
      const first = results.next();
      await turn();
      started[0]!.reject(error);
      await assert.rejects(first, error);
      const { signal } = started[1]!.context;
      assert.deepEqual([signal.aborted, signal.reason], [true, error]);
    }
  }
});

test('the mapper is called alone, and learns nothing of the iteration', async () => {
  const seen: unknown[] = [];
  const mapper = function (this: unknown): number {
    return seen.push(this);
  };
  for await (const _ of mapConcurrent([1, 2], mapper, { concurrency: 2 })) {
    // Read to the end.
  }
  assert.deepEqual(seen, [undefined, undefined]);
});

test('what the mapper and the source throw are failures too, and a source that threw is not closed', async () => {
  const error = new Error('thrown');
  const thrown = mapConcurrent(
    [1, 2],
    (item) => {
      if (item === 2) {
        throw error;
      }
      return item;
    },
    { concurrency: 2 },
  );
  assert.deepEqual(await thrown.next(), { done: false, value: 1 });
  await assert.rejects(thrown.next(), error);
  const closed: string[] = [];
  for (const symbol of [Symbol.iterator, Symbol.asyncIterator]) {
    let asked = 0;
    const source = {
      next: () => {
        asked += 1;
        if (asked === 2) {
          throw error;
        }
        return { done: false, value: asked };
      },
      return: () => closed.push('closed'),
    };
    const results = mapConcurrent({ [symbol]: () => source } as unknown as Iterable<number>, (item) => item, {
      concurrency: 5,
    });
    assert.deepEqual(await results.next(), { done: false, value: 1 });
    await assert.rejects(results.next(), error);
  }
  assert.deepEqual(closed, []);
});

test('a reader that stops closes the source and aborts the calls that have not answered', async () => {
  const { started, mapper } = calls();
  const log: string[] = [];
  const results = mapConcurrent(told([1, 2, 3, 4], log), mapper, { concurrency: 3 });
  const first = results.next();
  const [, second, third] = [0, 1, 2].map((index) => started[index]!.context);
  const signal = second!.signal;
  started[0]!.resolve('A');
  await first;
  await results.return(undefined);
  assert.deepEqual([signal.aborted, (signal.reason as Error).name], [true, 'AbortError']);
  assert.deepEqual([third!.signal.aborted, third!.signal === third!.signal], [true, true], 'read after the end');
  assert.equal(started[0]!.context.signal.aborted, false, 'it has answered');
  assert.equal(log.at(-1), 'closed');
});

/** An asynchronous source that closes when `closing` settles. */
const closes = (closing: Promise<unknown>, next: () => unknown = () => ({ done: false, value: 1 })) =>
  ({ [Symbol.asyncIterator]: () => ({ next, return: () => closing }) }) as unknown as AsyncIterable<number>;

/** Whether `promise` is still pending once every answer given is delivered. */
async function waits(promise: Promise<unknown>): Promise<boolean> {
  let settled = false;
  const settle = (): void => void (settled = true);
  promise.then(settle, settle);
  await turn();
  return !settled;
}

test('the source is waited for as it closes, whether the reader stops or a call fails', async () => {
  for (const options of [{ concurrency: 1 }, { concurrency: 1, signal: new AbortController().signal }]) {
    const closing = deferred<unknown>();
    const results = mapConcurrent(closes(closing.promise), (item) => item, options);
    await results.next();
    const end = results.return(undefined);
    assert.equal(await waits(end), true);
    const error = new Error('close');
    closing.reject(error);
    await assert.rejects(end, error, 'what it says is not hidden');

    const slow = deferred<unknown>();
    const failure = new Error('call');
    const failed = mapConcurrent(closes(slow.promise), () => Promise.reject(failure), options).next();
    assert.equal(await waits(failed), true);
    slow.resolve(undefined);
    await assert.rejects(failed, failure);
  }
});

test('a synchronous source is not waited for as it closes, whatever it answers', async () => {
  const items = { [Symbol.iterator]: () => ({ next: () => ({ value: 1 }), return: () => new Promise(() => {}) }) };
  const results = mapConcurrent(items as unknown as Iterable<number>, (item) => item, { concurrency: 1 });
  await results.next();
  assert.equal(await waits(results.return(undefined)), false);
});

test('a source that owes an element is not waited for, and what it gives later reaches no call', async () => {
  const owed = deferred<unknown>();
  const closing = deferred<unknown>();
  let asked = 0;
  const next = () => ((asked += 1) === 1 ? { done: false, value: 1 } : owed.promise);
  const seen: number[] = [];
  const results = mapConcurrent(closes(closing.promise, next), (item) => seen.push(item), { concurrency: 2 });
  await results.next();
  assert.deepEqual(await results.return(undefined), { done: true, value: undefined });
  owed.resolve({ done: false, value: 2 });
  closing.reject(new Error('nobody waits for it'));
  await turn();
  assert.deepEqual([asked, seen], [2, [1]]);
});

test('once signal is aborted, the source is closed and not waited for', async () => {
  const closing = deferred<unknown>();
  for (const stop of ['next', 'return'] as const) {
    const controller = new AbortController();
    const { started, mapper } = calls();
    const results = mapConcurrent(closes(closing.promise), mapper, { concurrency: 1, signal: controller.signal });
    const first = results.next();
    await turn();
    started[0]!.resolve('A');
    await first;
    controller.abort('left');
    if (stop === 'next') {
      await assert.rejects(results.next(), (reason) => reason === 'left');
    } else {
      assert.deepEqual(await results.return(undefined), { done: true, value: undefined });
    }
  }
  closing.reject(new Error('nobody waits for it'));
  await turn();
});

test('signal ends a wait at once with its reason, and the calls with it', async () => {
  const { started, mapper } = calls();
  const log: string[] = [];
  const controller = new AbortController();
  const { signal } = controller;
  const results = mapConcurrent(told([1, 2, 3], log), mapper, { concurrency: 2, signal });
  const first = results.next();
  await turn();
  const inner = started.map(({ context }) => context.signal);
  controller.abort('enough');
  await assert.rejects(first, (reason) => reason === 'enough');
  assert.deepEqual(
    inner.map(({ aborted, reason }) => [aborted, reason as unknown]),
    [
      [true, 'enough'],
      [true, 'enough'],
    ],
  );
  assert.deepEqual(log, ['next 0', 'next 1', 'closed']);
});

test('an abort event that comes from no abort ends nothing, and the abort after it is still heard', async () => {
  const { started, mapper } = calls();
  const controller = new AbortController();
  const { signal } = controller;
  const results = mapConcurrent(['a', 'b'], mapper, { concurrency: 1, signal });
  const first = results.next();
  await turn();
  signal.dispatchEvent(new Event('abort'));
  assert.equal(started[0]!.context.signal.aborted, false);
  started[0]!.resolve('A');
  assert.deepEqual(await first, { done: false, value: 'A' });
  const second = results.next();
  await turn();
  signal.dispatchEvent(new Event('abort'));
  controller.abort('enough');
  await assert.rejects(second, (reason) => reason === 'enough');
});

test('signal aborted between two results aborts the calls at once, and is thrown at the next one', async () => {
  const { started, mapper } = calls();
  const controller = new AbortController();
  const results = mapConcurrent([1, 2, 3], mapper, { concurrency: 2, signal: controller.signal });
  const first = results.next();
  started[0]!.resolve('A');
  await first;
  const { signal } = started[1]!.context;
  const reason = new Error('left');
  controller.abort(reason);
  assert.equal(signal.reason, reason);
  await assert.rejects(results.next(), reason);
  assert.equal(started.length, 2);
});

test('a result asked for as signal aborts, before the iteration has heard of it, starts nothing', async () => {
  const controller = new AbortController();
  const log: string[] = [];
  let asked: Promise<unknown> | undefined;
  // Without giving the promise back: Node throws for all what a listener gives that rejects.
  controller.signal.addEventListener('abort', () => {
    asked = results.next();
  });
  const mapper = (item: number): number => (log.push(`call ${item}`), item);
  const results = mapConcurrent(told([1, 2, 3], log), mapper, { concurrency: 1, signal: controller.signal });
  assert.deepEqual(await results.next(), { done: false, value: 1 });
  const before = [...log];
  controller.abort('why');
  await assert.rejects(asked!, (error) => error === 'why');
  assert.deepEqual(log, [...before, 'closed']);
});

test('a promise that keeps its handlers holds none of the results after its own, but the last', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  const kept: unknown[] = [];
  const keeping = {
    then: (tell: (value: unknown) => void) => {
      kept.push(tell);
      tell('first');
    },
  };
  const refs: WeakRef<object>[] = [];
  const made = (): object => {
    const value = {};
    refs.push(new WeakRef(value));
    return value;
  };
  const answers = [() => keeping, made, made, made, () => 'last'];
  const results = mapConcurrent(answers, (answer) => answer(), { concurrency: 2 });
  await (async () => {
    for (let read = 0; read < answers.length; read += 1) {
      await results.next();
    }
  })();
  // A WeakRef keeps its target until the end of the job that read it.
  await turn();
  collect();
  assert.deepEqual(
    refs.map((ref) => ref.deref()),
    [undefined, undefined, undefined],
  );
  assert.equal(kept.length, 1);
});

test('a signal aborted at the start reads nothing, and one that outlives the iteration keeps nothing', async () => {
  const log: string[] = [];
  const aborted = mapConcurrent(told([1], log), (item) => item, { concurrency: 1, signal: AbortSignal.abort('no') });
  await assert.rejects(aborted.next(), (reason) => reason === 'no');
  assert.deepEqual(log, []);
  const listeners = new Map<string, unknown>();
  const { signal } = new AbortController();
  const add = signal.addEventListener.bind(signal);
  const remove = signal.removeEventListener.bind(signal);
  signal.addEventListener = (type: string, listener: () => void) => (
    listeners.set(type, listener),
    add(type, listener)
  );
  signal.removeEventListener = (type: string, listener: () => void) => (listeners.delete(type), remove(type, listener));
  const results = mapConcurrent([1, 2], (item) => item, { concurrency: 1, signal });
  await results.next();
  assert.equal(listeners.size, 1);
  assert.deepEqual(await all(results), [2]);
  assert.equal(listeners.size, 0);
});

test('one call at a time, a source is opened, asked and closed as the loops of the language do it', async () => {
  const mapper = (item: unknown): unknown => {
    if (item === 3) {
      throw new HostileError('mapper');
    }
    return item === 1 ? Promise.resolve([item]) : [item];
  };
  async function* native(source: Iterable<unknown> & AsyncIterable<unknown>, asynchronous: boolean) {
    const thrown: unknown[] = [];
    const result = (item: unknown): unknown => {
      try {
        return mapper(item);
      } catch (error) {
        thrown.push(error);
        throw error;
      }
    };
    try {
      if (asynchronous) {
        for await (const item of source as AsyncIterable<unknown>) {
          yield await result(item);
        }
      } else {
        for (const item of source) {
          yield await result(item);
        }
      }
    } catch (error) {
      // What the body throws ends the loop, whatever closing the source does: Firefox gives the error of a close that
      // rejects instead.
      throw thrown.length > 0 ? thrown[0] : error;
    }
  }
  const read = async (results: AsyncIterable<unknown>, count: number): Promise<readonly unknown[]> => {
    const given: unknown[] = [];
    try {
      for await (const result of results) {
        if (given.push(result) === count) {
          return outcomeOf(given, 'stopped');
        }
      }
      return outcomeOf(given, 'ended');
    } catch (error) {
      return outcomeOf(given, error);
    }
  };
  const drawn = fc.record({
    iterator: drawnIterator,
    asynchronous: fc.boolean(),
    count: fc.integer({ min: 1, max: 7 }),
  });
  await fc.assert(
    fc.asyncProperty(drawn, async ({ iterator, asynchronous, count }) => {
      const [log, seen]: string[][] = [[], []];
      const expected = await read(native(sourceOf(iterator, log!, asynchronous), asynchronous), count);
      const source = sourceOf(iterator, seen!, asynchronous);
      const { signal } = new AbortController();
      assert.deepEqual(await read(mapConcurrent(source, mapper, { concurrency: 1, signal }), count), expected);
      assert.deepEqual(seen, log);
      assert.equal(getEventListeners(signal, 'abort').length, 0);
    }),
    { numRuns: 2000 },
  );
});

test('signal aborted at any moment, from any code that runs, ends the iteration there', async () => {
  const items = fc.array(
    fc.record({
      ends: fc.constantFrom('answers', 'answers', 'answers', 'answers', 'throws', 'rejects', 'never'),
      waits: fc.boolean(),
      reads: fc.boolean(),
    }),
    { maxLength: 7 },
  );
  const drawn = fc.record({
    items,
    concurrency: fc.integer({ min: 1, max: 4 }),
    // Whether the source gives each element in a promise, that is settled at once or waits.
    source: fc.constantFrom('synchronous', 'asynchronous', 'waits'),
    closes: fc.constantFrom('at once', 'waits', 'never'),
    // What happens is counted, whatever it is: the signal is aborted when this many things have.
    abortsAt: fc.nat(25),
    stopsAfter: fc.option(fc.nat(6), { nil: Number.POSITIVE_INFINITY }),
    order: fc.array(fc.nat(9), { minLength: 1, maxLength: 12 }),
  });
  const met = new Map<string, number>();
  await fc.assert(
    fc.asyncProperty(drawn, async ({ items, concurrency, source, closes, abortsAt, stopsAfter, order }) => {
      const controller = new AbortController();
      const { signal } = controller;
      const reason = new Error('aborted');
      const events: string[] = [];
      let aborted: string | undefined;
      let before = 0;
      const abort = (at: string): void => {
        aborted = at;
        before = events.length;
        controller.abort(reason);
      };
      const happens = (event: string): void => {
        if (events.push(event) === abortsAt && aborted === undefined) {
          abort(event);
        }
      };
      // What waits, let go one at a time in the order drawn.
      const waiting: (() => void)[] = [];
      const wait = (): Promise<void> => new Promise((resolve) => waiting.push(resolve));
      const answers = async <T>(way: string, answer: T): Promise<T> => {
        await (way === 'never' ? new Promise(() => {}) : way === 'waits' ? wait() : undefined);
        return answer;
      };
      let place = 0;
      const iterator = {
        next: () => {
          const index = place++;
          happens('next');
          const result = {
            get done() {
              happens(index < items.length ? 'more' : 'end');
              return index >= items.length;
            },
            get value() {
              happens('value');
              return items[index];
            },
          };
          return source === 'synchronous' ? result : answers(source, result);
        },
        return: () => {
          happens('close');
          return source === 'synchronous' ? {} : answers(closes, {});
        },
      };
      const opens = () => (happens('open'), iterator);
      const given = { [source === 'synchronous' ? Symbol.iterator : Symbol.asyncIterator]: opens };
      const contexts: MapContext[] = [];
      const signals: (AbortSignal | undefined)[] = [];
      const settled = new Set<number>();
      let failure = Number.POSITIVE_INFINITY;
      const fails = (index: number): never => {
        settled.add(index);
        failure = Math.min(failure, index);
        throw index;
      };
      const mapper = (item: (typeof items)[number], context: MapContext): number | Promise<number> => {
        const { index } = context;
        contexts.push(context);
        // Read as the call starts by some, and by the others once all has ended.
        signals.push(item.reads ? context.signal : undefined);
        happens('call');
        if (item.ends === 'throws') {
          return fails(index);
        }
        if (item.ends === 'answers' && !item.waits) {
          settled.add(index);
          return index;
        }
        return (async () => {
          await (item.ends === 'never' ? new Promise(() => {}) : item.waits ? wait() : undefined);
          happens('answer');
          settled.add(index);
          return item.ends === 'rejects' ? fails(index) : index;
        })();
      };
      const read: number[] = [];
      const results = mapConcurrent(given as unknown as Iterable<(typeof items)[number]>, mapper, {
        concurrency,
        signal,
      });
      let outcome: unknown;
      const reading = (async () => {
        for await (const result of results) {
          read.push(result);
          happens('read');
          if (read.length > stopsAfter) {
            return 'stopped';
          }
        }
        return 'ended';
      })()
        .catch((error: unknown) => error)
        .then((end) => (outcome = end));
      let running: Set<number> | undefined;
      signal.addEventListener('abort', () => {
        running = new Set(contexts.keys());
        settled.forEach((index) => running!.delete(index));
      });
      for (let step = 0; outcome === undefined; step++) {
        await turn();
        if (outcome === undefined && waiting.length > 0) {
          waiting.splice(order[step % order.length]! % waiting.length, 1)[0]!();
        } else if (outcome === undefined) {
          // Nothing is left to come: only the signal ends this wait, and it ends any.
          assert.equal(aborted, undefined, `nothing ends the wait after ${aborted}`);
          abort('nothing');
        }
      }
      await reading;

      const after = aborted === undefined ? [] : events.slice(before);
      const count = (event: string, list = events): number => list.filter((each) => each === event).length;
      met.set(aborted ?? 'never', (met.get(aborted ?? 'never') ?? 0) + 1);
      // What the reader had is the start of the results, and what stopped it the first of the causes.
      assert.deepEqual(read, [...read.keys()]);
      const causes = { stopped: read.length > stopsAfter, ended: read.length === items.length };
      if (outcome === 'stopped' || outcome === 'ended') {
        assert.ok(causes[outcome], outcome);
      } else if (outcome !== reason) {
        assert.equal(outcome, read.length, 'the failure at its place');
      }
      const closing = events.slice(0, before).includes('close');
      if (closing) {
        assert.notEqual(outcome, reason, 'the source was closing for another cause');
      } else if (aborted !== undefined && aborted !== 'answer') {
        // A reader may be on its way to stop, with a result given before. An answer may come once the end is decided.
        assert.ok(outcome === reason || (outcome === 'stopped' && events.slice(before - 1).includes('read')), aborted);
      }
      // Nothing starts once the signal is aborted; what an iterator had said is read, to know whether it is to close.
      assert.deepEqual(
        after.filter((event) => ['open', 'next', 'value', 'call'].includes(event)),
        [],
      );
      // Closed once, at once, unless it has ended.
      const closed = count('close');
      if (count('end') > 0 || count('open') === 0) {
        assert.equal(closed, 0);
      } else {
        assert.equal(closed, 1);
      }
      if (aborted !== undefined && outcome === reason && closed === 1) {
        assert.ok(
          !after.slice(0, after.indexOf('close')).some((event) => event === 'answer' || event === 'read'),
          'late',
        );
      }
      // The calls that ran are told why; those that had answered are not.
      for (const [index, context] of contexts.entries()) {
        const { signal: own } = context;
        assert.equal(own, signals[index] ?? own);
        if (index < read.length) {
          assert.equal(own.aborted, false, `the signal of ${index}, whose result was read`);
        } else if (running?.has(index) === true && outcome === reason) {
          assert.ok(own.aborted && own.reason === reason, `the signal of ${index}`);
        }
      }
      assert.equal(getEventListeners(signal, 'abort').length, 1, 'the listener of this test alone');
    }),
    { numRuns: 3000 },
  );
  for (const [moment, share] of Object.entries({
    open: 0.05,
    next: 0.09,
    more: 0.07,
    end: 0.013,
    value: 0.07,
    call: 0.05,
    answer: 0.02,
    read: 0.024,
    close: 0.014,
    nothing: 0.15,
  })) {
    assertCovers(`aborted at: ${moment}`, 3000, met.get(moment) ?? 0, share);
  }
});

test('an argument that is not what is asked is refused at the call, by its name', () => {
  const mapper = (item: unknown): unknown => item;
  for (const concurrency of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '1', undefined] as number[]) {
    assert.throws(() => mapConcurrent([], mapper, { concurrency }), {
      name: 'RangeError',
      message: `concurrency: ${concurrency}`,
    });
  }
  const concurrency = 1;
  assert.throws(() => mapConcurrent([], 1 as never, { concurrency }), /^TypeError: mapper: not a function$/);
  for (const items of [undefined, null, 1, {}, { [Symbol.iterator]: 1 }]) {
    const message = 'items: not iterable';
    assert.throws(() => mapConcurrent(items as never, mapper, { concurrency }), { name: 'TypeError', message });
  }
  for (const signal of [null, 1, {}, new AbortController()]) {
    assert.throws(() => mapConcurrent([], mapper, { concurrency, signal: signal as never }), {
      name: 'TypeError',
      message: 'signal: not an AbortSignal',
    });
  }
  assert.throws(() => mapConcurrent([], mapper, undefined as never), TypeError);
});

test('in any order of the answers: the results before the first failure, and never more calls than asked', async () => {
  const drawn = fc.record({
    items: fc.array(
      fc.record({
        ends: fc.nat(11).map((digit) => (digit === 0 ? 'rejects' : digit === 1 ? 'throws' : 'answers')),
        waits: fc.boolean(),
      }),
      { maxLength: 12 },
    ),
    concurrency: fc.integer({ min: 1, max: 14 }),
    asynchronous: fc.boolean(),
    stopsAfter: fc.option(fc.nat(8), { nil: Number.POSITIVE_INFINITY }),
    scheduler: fc.scheduler(),
  });
  await fc.assert(
    fc.asyncProperty(drawn, async ({ items, concurrency, asynchronous, stopsAfter, scheduler }) => {
      const log: string[] = [];
      const signals: AbortSignal[] = [];
      // The calls that have ended, and those whose end has reached the iteration, a few microtasks later.
      const settled = new Set<number>();
      const known = new Set<number>();
      const settle = async (index: number, fails: boolean): Promise<void> => {
        settled.add(index);
        for (let step = 0; step < 4; step++) {
          await undefined;
        }
        known.add(index);
        failed ||= fails;
      };
      // Kept aside, since what a mapper throws is a failure of the iteration.
      const wrong: string[] = [];
      let running = 0;
      let failed = false;
      const read: number[] = [];
      const answer = async (item: (typeof items)[number], index: number): Promise<number> => {
        if (item.waits) {
          await scheduler.schedule(Promise.resolve());
        }
        running -= 1;
        void settle(index, item.ends === 'rejects');
        if (item.ends === 'rejects') {
          throw index;
        }
        return index;
      };
      const mapper = (item: (typeof items)[number], { index, signal }: MapContext): Promise<number> => {
        signals.push(signal);
        signal.addEventListener('abort', () => known.has(index) && wrong.push(`${index} aborted after its answer`));
        running += 1;
        if (running > concurrency || signals.length - read.length > concurrency) {
          wrong.push(`${running} calls at once, ${signals.length - read.length} not read`);
        }
        if (failed || index !== signals.length - 1) {
          wrong.push(`call ${index}, ${failed ? 'after a failure' : 'out of its place'}`);
        }
        if (item.ends === 'throws') {
          failed = true;
          settled.add(index);
          throw index;
        }
        return answer(item, index);
      };
      const results = mapConcurrent(told(items, log, asynchronous), mapper, { concurrency });
      const reading = (async () => {
        for await (const result of results) {
          read.push(result);
          if (read.length > stopsAfter) {
            return 'stopped';
          }
        }
        return 'ended';
      })().catch((error: unknown) => error);
      const outcome = await scheduler.waitFor(reading);
      assert.deepEqual(wrong, []);
      const failure = items.findIndex(({ ends }) => ends !== 'answers');
      const good = failure === -1 ? items.length : failure;
      const stops = good > stopsAfter;
      assert.equal(outcome, stops ? 'stopped' : failure === -1 ? 'ended' : failure);
      assert.deepEqual(read, items.map((_, index) => index).slice(0, stops ? (stopsAfter as number) + 1 : good));
      const closed = log.filter((line) => line === 'closed').length;
      if (asynchronous && outcome !== 'ended' && log.includes(`next ${items.length}`)) {
        assert.ok(closed <= 1, 'it may not have said yet that it has ended');
      } else {
        assert.equal(closed, log.includes(`next ${items.length}`) ? 0 : 1);
      }
      for (const [index, signal] of signals.entries()) {
        assert.ok(signal.aborted || settled.has(index), `the signal of ${index}`);
      }
      await scheduler.waitIdle();
      assert.deepEqual(wrong, []);
    }),
    { numRuns: 1000 },
  );
});

test('the results are those of mapAsync of es-toolkit, and the failure one of those it may give', async () => {
  const input = fc.record({
    items: fc.array(fc.nat(9), { maxLength: 10 }),
    concurrency: fc.integer({ min: 1, max: 12 }),
  });
  await fc.assert(
    fc.asyncProperty(input, async ({ items, concurrency }) => {
      const mapper = async (item: number, index: number): Promise<number[]> => [item, index];
      const ours = await all(mapConcurrent(items, (item, { index }) => mapper(item, index), { concurrency }));
      assert.deepEqual(ours, await mapAsync(items, mapper, { concurrency }));
    }),
  );
});

// Adversarial values reach it as the source, as an element and as an answer; what may come out is a result, a
// TypeError (not iterable), or the error of the hostile value.
async function survives(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    assert.ok(error instanceof HostileError || error instanceof TypeError, String(error));
  }
}

const handles = async (value: unknown): Promise<void> => {
  const options = { concurrency: 2 };
  await survives(async () => await all(mapConcurrent(value as Iterable<unknown>, (item) => [item], options)));
  await survives(async () => await all(mapConcurrent([1, 2, 3], () => value, options)));
  // Held in an array, so that what it is does not count: the element reaches the call as it is.
  const [first] = await all(mapConcurrent([value], (item) => [item], options));
  assert.ok(Object.is(first![0], value));
};

declareAdversarial(SUBPATH, 'mapConcurrent', {
  boundary: handles,
  structures: handles,
  hostile: handles,
  unicode: async (text) => {
    const options = { concurrency: 3 };
    assert.equal((await all(mapConcurrent(text, (point) => point, options))).join(''), text);
  },
  callbacks: async (callback: Callback) => {
    const items = [1, 2, 3];
    try {
      const results = await all(
        mapConcurrent(items, (item, { index }) => callback(item, index, items), { concurrency: 2 }),
      );
      assert.ok(results.length <= 8);
    } catch (error) {
      assert.ok(error instanceof CallbackError || typeof error === 'string', String(error));
    }
  },
  async: async ({ signal, concurrency }) => {
    const running = { now: 0, most: 0 };
    const mapper = async (item: number): Promise<number> => {
      running.now += 1;
      running.most = Math.max(running.most, running.now);
      await turn();
      running.now -= 1;
      return item;
    };
    try {
      assert.deepEqual(await all(mapConcurrent([1, 2, 3], mapper, { concurrency, signal })), [1, 2, 3]);
      assert.ok(running.most === Math.min(3, concurrency));
    } catch (error) {
      const valid = Number.isSafeInteger(concurrency) && concurrency > 0;
      assert.ok(valid ? signal.aborted && error === signal.reason : error instanceof RangeError, String(error));
    }
  },
});
