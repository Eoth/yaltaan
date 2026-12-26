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
  type AsyncCase,
  type Callback,
  type Declaration,
  type Equal,
} from '@yaltaan/testing';

import { createLimiter, dedupe, delay, latest, retry, withTimeout, type Clock, type TaskContext } from './index.ts';

const SUBPATH = '@yaltaan/core/async';

const listeners = (signal: AbortSignal): number => getEventListeners(signal, 'abort').length;

/** Tasks that end when told to, and what each was given. */
function tasks() {
  const started: { readonly signal: AbortSignal; answer(value: unknown): void; fail(error: unknown): void }[] = [];
  const task = (...given: readonly unknown[]): Promise<unknown> =>
    new Promise((answer, fail) => {
      const { signal } = given.at(-1) as TaskContext;
      started.push({ signal, answer, fail });
    });
  return { started, task };
}

test('the clock of a function is the one of the platform, or any object with its two methods', async () => {
  const platform: Clock = globalThis;
  await delay(0, { clock: platform });
  const clock = new TestClock();
  await clock.asGlobal(async () => {
    const outcome = outcomeOfPromise(delay(5));
    await clock.advance(4);
    assert.deepEqual(outcome(), { state: 'pending' });
    await clock.advance(1);
    assert.deepEqual(outcome(), { state: 'answered', value: undefined });
  });
  // Called on the clock, as methods: those of a class read what they hold.
  class Counted implements Clock {
    set = 0;
    let = 0;
    setTimeout(run: () => void): unknown {
      this.set += 1;
      queueMicrotask(run);
      return this;
    }
    clearTimeout(timer: unknown): void {
      assert.equal(timer, this);
      this.let += 1;
    }
  }
  const counted = new Counted();
  await delay(1000, { clock: counted });
  await assert.rejects(
    withTimeout(() => new Promise(() => {}), 1000, { clock: counted }),
    { name: 'TimeoutError' },
  );
  assert.deepEqual(await withTimeout(() => 'done', 1000, { clock: globalThis }), 'done');
  assert.equal(counted.set, 2);
});

test('withTimeout rejects as AbortSignal.timeout does, and tells its task the same', async () => {
  const { started, task } = tasks();
  const native = AbortSignal.timeout(0);
  const ours = withTimeout(task, 0);
  const error: unknown = await ours.catch((reason: unknown) => reason);
  while (!native.aborted) {
    await turn();
  }
  assert.ok(error instanceof DOMException && native.reason instanceof DOMException);
  assert.deepEqual([error.name, error.code], [native.reason.name, native.reason.code]);
  assert.equal(error.message, 'no answer in 0 ms');
  assert.equal(started[0]!.signal.reason, error);
});

test('calls that share a signal have one listener, and none misses the abort when a clock throws', async () => {
  // Called here: what a listener throws goes to the platform, and would end the test.
  const heard: ((this: unknown) => void)[] = [];
  const signal = {
    aborted: false,
    reason: 'why',
    throwIfAborted: () => {},
    addEventListener: (_: string, listener: () => void) => heard.includes(listener) || heard.push(listener),
    removeEventListener: (_: string, listener: () => void) => heard.splice(heard.indexOf(listener), 1),
  };
  const clearTimeout = (): void => {
    throw new Error('clock');
  };
  const options = { signal: signal as unknown as AbortSignal, clock: { setTimeout: () => 0, clearTimeout } };
  const calls = [1, 2, 3].map((ms) => delay(ms, options));
  assert.equal(heard.length, 1);
  signal.aborted = true;
  assert.throws(() => heard[0]!.call(signal), /clock/);
  assert.equal(heard.length, 0);
  assert.deepEqual(
    await Promise.allSettled(calls),
    calls.map(() => ({ status: 'rejected', reason: 'why' })),
  );
});

test('an abort another listener hides ends the wait at its next event, or at once by AbortSignal.any', async () => {
  const controller = new AbortController();
  controller.signal.addEventListener('abort', (event) => event.stopImmediatePropagation());
  let resolve!: (answer: string) => void;
  const promise = new Promise<string>((settle) => (resolve = settle));
  const ended: string[] = [];
  const said = (name: string) => (reason: unknown) => ended.push(`${name}: ${String(reason)}`);
  const hidden = withTimeout(() => promise, 60_000, { signal: controller.signal }).catch(said('hidden'));
  const heard = withTimeout(() => promise, 60_000, { signal: AbortSignal.any([controller.signal]) }).catch(said('any'));
  controller.abort('left');
  await heard;
  assert.deepEqual(ended, ['any: left']);
  resolve('late');
  await hidden;
  assert.deepEqual(ended, ['any: left', 'hidden: left']);
});

test('what await reads of an answer is read: a value, a promise, anything with a then', async () => {
  const answers = [
    1,
    Promise.resolve(2),
    { then: (tell: (value: unknown) => void) => tell(Promise.resolve(3)) },
    { then: 'no function' },
    // A promise with a `then` of its own, which `await` does not ask.
    Object.assign(Promise.resolve(4), { then: () => assert.fail('then') }),
  ];
  const limit = createLimiter(2);
  const last = latest((answer: unknown) => answer);
  const shared = dedupe(
    (answer: unknown) => answer,
    (answer) => answer,
  );
  for (const answer of answers) {
    const expected = await answer;
    assert.equal(await withTimeout(() => answer, 1000), expected);
    assert.equal(await retry(() => answer, { attempts: 1 }), expected);
    assert.equal(await limit(() => answer), expected);
    assert.equal(await last(answer), expected);
    assert.equal(await shared(answer), expected);
  }
});

test('retry waits by the clock before each attempt, even for no time: a signal is heard between two', async () => {
  const controller = new AbortController();
  const reason = new Error('left');
  let runs = 0;
  const calls = retry(
    () => {
      runs += 1;
      if (runs === 2) {
        setImmediate(() => controller.abort(reason));
      }
      throw new Error('again');
    },
    { attempts: 1000, signal: controller.signal },
  );
  await assert.rejects(calls, reason);
  assert.ok(runs >= 2 && runs < 1000);
});

test('a signal that backoff aborts leaves no timer', async () => {
  const controller = new AbortController();
  const clock = new TestClock();
  const backoff = (): number => (controller.abort('left'), 1000);
  const fails = (): never => assert.fail('task');
  const outcome = outcomeOfPromise(retry(fails, { attempts: 2, backoff, signal: controller.signal, clock }));
  await turn();
  assert.deepEqual([outcome(), clock.waiting], [{ state: 'failed', error: 'left' }, 0]);
});

test('a timer is let go once: a clock may give its number to another one since', async () => {
  const cleared: unknown[] = [];
  const clock: Clock = {
    setTimeout: (run) => (queueMicrotask(run), 'timer'),
    clearTimeout: (timer) => cleared.push(timer),
  };
  const late = withTimeout(() => turn(), 5, { clock });
  await assert.rejects(late, { name: 'TimeoutError' });
  await turn();
  await turn();
  assert.deepEqual(cleared, ['timer']);
});

test('latest says why the call before was stopped', async () => {
  const last = latest(() => turn());
  const first = last();
  await Promise.all([assert.rejects(first, { name: 'AbortError', message: 'a later call was made' }), last()]);
});

test('retry refuses what is no wait, and gives what the functions of the caller throw', async () => {
  const fails = (): never => assert.fail('task');
  const thrown = new Error('thrown');
  const throws = (): never => {
    throw thrown;
  };
  for (const wait of [-1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31, '1', undefined]) {
    await assert.rejects(retry(fails, { attempts: 2, backoff: () => wait as number }), {
      name: 'RangeError',
      message: `backoff: ${wait}`,
    });
  }
  await assert.rejects(retry(fails, { attempts: 2, backoff: throws }), thrown);
  await assert.rejects(retry(fails, { attempts: 2, retryIf: throws }), thrown);
});

test('createLimiter: a task that never ends holds none of the calls after it, nor those aborted', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  const [limit, full] = [createLimiter(2), createLimiter(1)];
  const kept: unknown[] = [];
  const refs: WeakRef<object>[] = [];
  const never = () => ({ then: (tell: unknown) => kept.push(tell) });
  void limit(never);
  void full(never);
  const controller = new AbortController();
  const { signal } = controller;
  const others = Array.from({ length: 5 }, async () => {
    const value = {};
    refs.push(new WeakRef(value));
    const task = async (): Promise<object> => {
      await turn();
      return value;
    };
    await limit(task);
    await full(task, { signal }).catch(() => {});
  });
  await turn();
  await turn();
  await turn();
  controller.abort();
  await Promise.all(others);
  await turn();
  collect();
  assert.deepEqual(
    refs.map((ref) => ref.deref()),
    refs.map(() => undefined),
  );
  assert.equal(kept.length, 2);
});

test('createLimiter: a call that waits takes its place, and gives it up, in the time it takes alone', () => {
  const work = (count: number) => (): void => {
    const limit = createLimiter(1);
    void limit(() => new Promise(() => {}));
    const controllers = Array.from({ length: count }, () => new AbortController());
    for (const { signal } of controllers) {
      limit(() => assert.fail('a call aborted as it waited'), { signal }).catch(() => {});
    }
    controllers.reverse().forEach((controller) => controller.abort());
  };
  assertScales('calls that wait, then leave', work(500), work(4000), { expected: 8, refused: 64 });
});

test('latest: a call made as another one is told it was replaced takes its place too', async () => {
  const started: string[] = [];
  let inner: Promise<string> | undefined;
  const last = latest(async (input: string, { signal }) => {
    started.push(input);
    signal.addEventListener('abort', () => (inner ??= last('inner')));
    await turn();
    return input;
  });
  const first = last('first');
  const second = last('second');
  await assert.rejects(first, { name: 'AbortError' });
  await assert.rejects(second, { name: 'AbortError' });
  assert.equal(await inner, 'inner');
  assert.deepEqual(started, ['first', 'inner'], 'the second one was replaced before it started');
});

test('latest and dedupe hold no answer once it is given', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  const refs: WeakRef<object>[] = [];
  const made = async (): Promise<object> => {
    const value = {};
    refs.push(new WeakRef(value));
    return value;
  };
  const functions = [latest(made), dedupe(made, () => 'key')];
  await (async () => {
    for (const load of functions) {
      await load();
    }
  })();
  await turn();
  collect();
  assert.deepEqual(
    refs.map((ref) => ref.deref()),
    [undefined, undefined],
  );
  assert.equal(functions.length, 2);
});

test('dedupe: the task is given the first input, its callers the same answer, a later call another one', async () => {
  const { started, task } = tasks();
  const inputs: unknown[] = [];
  const load = dedupe(
    (input: { id: number; from: string }, context) => {
      inputs.push(input.from);
      return task(context);
    },
    ({ id }) => id,
  );
  const calls = [load({ id: 1, from: 'a' }), load({ id: 1, from: 'b' }), load({ id: 2, from: 'c' })];
  assert.deepEqual(inputs, ['a', 'c']);
  const answer = {};
  started[0]!.answer(answer);
  started[1]!.answer('other');
  const [one, two, other] = await Promise.all(calls);
  assert.ok(one === answer && two === answer);
  assert.equal(other, 'other');
  void load({ id: 1, from: 'd' });
  assert.deepEqual(inputs, ['a', 'c', 'd']);
  // SameValueZero, as a `Map` compares its keys.
  const keys: unknown[] = [];
  const byKey = dedupe(
    (key: unknown, context) => (keys.push(key), task(context)),
    (key) => key,
  );
  [Number.NaN, Number.NaN, 0, -0, '0'].forEach((key) => void byKey(key));
  assert.deepEqual(keys, [Number.NaN, 0, '0']);
});

test('dedupe: what the key throws is a failure of the call, that starts nothing and leaves nothing', async () => {
  const { signal } = new AbortController();
  const error = new Error('key');
  const load = dedupe(
    () => assert.fail('task'),
    () => {
      throw error;
    },
  );
  await assert.rejects(load(undefined, { signal }), error);
  assert.equal(listeners(signal), 0);
});

test('a task that asks for itself: dedupe gives it its own answer to wait for, and does not run it again', async () => {
  let runs = 0;
  const load: () => Promise<string> = dedupe(
    async () => {
      runs += 1;
      const inner = load();
      return Promise.race([inner, turn().then(() => 'the inner call waits')]);
    },
    () => 'key',
  );
  assert.equal(await load(), 'the inner call waits');
  assert.equal(runs, 1);
});

test('an argument that is not what is asked is refused by its name, by a rejection for a promise', async () => {
  const task = (): number => 1;
  const notFunction = (name: string) => ({ name: 'TypeError', message: `${name}: not a function` });
  for (const ms of [-1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31, '1', undefined] as number[]) {
    await assert.rejects(delay(ms), { name: 'RangeError', message: `ms: ${ms}` });
    await assert.rejects(withTimeout(task, ms), { name: 'RangeError', message: `ms: ${ms}` });
  }
  for (const count of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '1', undefined] as number[]) {
    assert.throws(() => createLimiter(count), { name: 'RangeError', message: `concurrency: ${count}` });
    await assert.rejects(retry(task, { attempts: count }), { name: 'RangeError', message: `attempts: ${count}` });
  }
  await assert.rejects(withTimeout(1 as never, 1), notFunction('task'));
  await assert.rejects(retry(1 as never, { attempts: 1 }), notFunction('task'));
  await assert.rejects(retry(task, { attempts: 1, backoff: 5 as never }), notFunction('backoff'));
  await assert.rejects(retry(task, { attempts: 1, retryIf: true as never }), notFunction('retryIf'));
  await assert.rejects(createLimiter(1)(1 as never), notFunction('task'));
  assert.throws(() => latest(1 as never), notFunction('task'));
  assert.throws(() => dedupe(1 as never, task), notFunction('task'));
  assert.throws(() => dedupe(task, 1 as never), notFunction('key'));
  for (const signal of [null, 1, {}, new AbortController()] as never[]) {
    const refused = { name: 'TypeError', message: 'signal: not an AbortSignal' };
    await assert.rejects(delay(1, { signal }), refused);
    await assert.rejects(withTimeout(task, 1, { signal }), refused);
    await assert.rejects(retry(task, { attempts: 1, signal }), refused);
    await assert.rejects(createLimiter(1)(task, { signal }), refused);
    await assert.rejects(latest(task)(undefined, { signal }), refused);
    await assert.rejects(dedupe(task, task)(undefined, { signal }), refused);
  }
  // The longest wait of a timer is one.
  const clock = new TestClock();
  void delay(2 ** 31 - 1, { clock });
  await turn();
  assert.equal(clock.waiting, 1);
});

test('a limiter goes on after a call refused, and after one that failed', async () => {
  const limit = createLimiter(1);
  await assert.rejects(limit(1 as never), TypeError);
  await assert.rejects(
    limit(() => {
      throw new RangeError('failed');
    }),
    RangeError,
  );
  assert.equal(await limit(() => 1), 1);
});

test('the types: the answer is awaited, the input of a task without one is left out', async () => {
  const [one, two] = [withTimeout(async () => 1, 1), retry(({ attempt }) => attempt, { attempts: 1 })];
  assertType<Equal<typeof one, Promise<number>>>();
  assertType<Equal<typeof two, Promise<number>>>();
  const limit = createLimiter(1);
  const limited = limit(async () => 'a');
  assertType<Equal<typeof limited, Promise<string>>>();
  const refresh = latest(async () => 1);
  const load = dedupe(
    async (id: string) => id.length,
    (id) => id,
  );
  // Each has the shape of a task: one goes in the other.
  const both = latest(load);
  assert.deepEqual(await Promise.all([one, two, limited, refresh(), load('abc'), both('ab')]), [1, 1, 'a', 1, 3, 2]);
  const check = (): void => {
    // @ts-expect-error -- the input is asked for
    void load();
    // @ts-expect-error -- the input is a string
    void both(1);
    // @ts-expect-error -- the number of attempts has no default
    void retry(() => 1);
  };
  assert.equal(typeof check, 'function');
});

/** Whether `error` is one that the adversarial values throw, or that refuses them. */
const isTheirs = (error: unknown): boolean =>
  error instanceof HostileError ||
  error instanceof CallbackError ||
  error instanceof TypeError ||
  typeof error === 'string';

async function survives(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    assert.ok(isTheirs(error), String(error));
  }
}

/** The declaration of a function that runs a task: `call` runs it once, `limits` when a concurrency is its own. */
function declared(
  call: (task: () => unknown, options: { readonly signal?: AbortSignal }) => Promise<unknown>,
  limits: (value: AsyncCase) => boolean = () => true,
): Declaration {
  // Held in an array, so that what it is does not count: the value reaches the caller as it is.
  const gives = async (value: unknown): Promise<void> => {
    const [given] = (await call(() => [value], {})) as unknown[];
    assert.ok(Object.is(given, value));
    await survives(() => call(() => value, {}));
  };
  return {
    boundary: gives,
    structures: gives,
    hostile: gives,
    unicode: gives,
    callbacks: (callback: Callback) => survives(() => call(callback, {})),
    async: async (value) => {
      const { signal } = value;
      if (!limits(value)) {
        return;
      }
      let ran = 0;
      const task = async (): Promise<string> => {
        ran += 1;
        await turn();
        return 'answer';
      };
      const before = signal.aborted;
      try {
        assert.equal(await call(task, { signal }), 'answer');
      } catch (error) {
        assert.ok(signal.aborted && error === signal.reason, String(error));
      }
      assert.equal(ran, before ? 0 : 1);
      assert.equal(listeners(signal), 0);
    },
  };
}

declareAdversarial(
  SUBPATH,
  'withTimeout',
  declared((task, options) => withTimeout(task, 60_000, options)),
);
declareAdversarial(
  SUBPATH,
  'retry',
  declared((task, options) => retry(task, { attempts: 1, ...options })),
);
declareAdversarial(
  SUBPATH,
  'latest',
  declared((task, options) => latest(task)(undefined, options)),
);
declareAdversarial(
  SUBPATH,
  'dedupe',
  declared((task, options) => dedupe(task, () => 'key')(undefined, options)),
);
declareAdversarial(SUBPATH, 'createLimiter', {
  ...declared((task, options) => createLimiter(1)(task, options)),
  async: async ({ signal, concurrency }) => {
    const running = { now: 0, most: 0 };
    const task = async (): Promise<void> => {
      running.now += 1;
      running.most = Math.max(running.most, running.now);
      await turn();
      running.now -= 1;
    };
    try {
      const limit = createLimiter(concurrency);
      const calls = [1, 2, 3].map(() => limit(task, { signal }));
      const settled = await Promise.allSettled(calls);
      const reasons = settled.flatMap((each) => (each.status === 'rejected' ? [each.reason as unknown] : []));
      assert.ok(reasons.every((reason) => signal.aborted && reason === signal.reason));
      assert.ok(reasons.length > 0 || running.most === Math.min(3, concurrency));
    } catch (error) {
      assert.ok(error instanceof RangeError && !(Number.isSafeInteger(concurrency) && concurrency > 0), String(error));
    }
  },
});
declareAdversarial(SUBPATH, 'delay', {
  boundary: async (value) => {
    // A wait that a timer takes, and that this test waits for, is a small one.
    const waits = typeof value === 'number' && value >= 0 && value <= 2 ** 31 - 1;
    const clock = new TestClock();
    const outcome = outcomeOfPromise(delay(value as number, { clock }));
    await clock.advance(2 ** 31);
    const said = outcome();
    assert.ok(waits ? said.state === 'answered' : said.state === 'failed' && said.error instanceof RangeError);
  },
  structures: { na: 'delay takes a number and no structure' },
  hostile: { na: 'delay takes a number and no object but its options' },
  unicode: { na: 'delay takes no string' },
  callbacks: { na: 'delay takes no callback' },
  async: async ({ signal }) => {
    try {
      await delay(1, { signal });
    } catch (error) {
      assert.ok(signal.aborted && error === signal.reason);
    }
    assert.equal(listeners(signal), 0);
  },
});
