// The laws of the module, each against a model written apart, that keeps plain lists and looks through them whole at
// each step: what has expired is taken out before anything else is done.
//
// Not judged here: what the caller's code does while the cache calls it, but for `weigh` calling the cache, and what a
// key is, which a `Map` judges beside the others (judge.test.ts).
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';

import { assertCovers, fc, outcomeOfPromise, TestClock, turn, type Outcome } from '@yaltaan/testing';

import { createLru, memoAsync } from './index.ts';

/** An entry of the model. */
interface Held<V> {
  readonly key: unknown;
  readonly value: V;
  readonly weight: number;
  /** When it was written. */
  readonly at: number;
}

const same = (a: unknown, b: unknown): boolean => a === b || (a !== a && b !== b);

/** The entries in a list, the one used least recently first. */
class LruModel<V> {
  held: Held<V>[] = [];
  /** The cases the program has shown. */
  readonly met: Set<string>;
  readonly #limits: { readonly max: number; readonly maxWeight: number; readonly ttl: number };
  readonly #now: () => number;

  constructor(
    limits: { readonly max: number; readonly maxWeight?: number | undefined; readonly ttl?: number | undefined },
    now: () => number,
    met = new Set<string>(),
  ) {
    this.#limits = { max: limits.max, maxWeight: limits.maxWeight ?? Infinity, ttl: limits.ttl ?? Infinity };
    this.#now = now;
    this.met = met;
  }

  #expire(): void {
    const isOver = ({ at }: Held<V>): boolean => this.#now() - at >= this.#limits.ttl;
    if (this.held.some((entry, index) => isOver(entry) && this.held.slice(0, index).some((other) => !isOver(other)))) {
      this.met.add('expired after a later use than one that lives');
    }
    this.held = this.held.filter((entry) => !isOver(entry));
  }

  find(key: unknown): Held<V> | undefined {
    this.#expire();
    return this.held.find((entry) => same(entry.key, key));
  }

  delete(key: unknown): boolean {
    const entry = this.find(key);
    this.held = this.held.filter((other) => other !== entry);
    return entry !== undefined;
  }

  get(key: unknown): Held<V> | undefined {
    const entry = this.find(key);
    if (entry !== undefined) {
      this.held = [...this.held.filter((other) => other !== entry), entry];
    }
    return entry;
  }

  get weight(): number {
    this.#expire();
    return this.held.reduce((sum, { weight }) => sum + weight, 0);
  }

  set(key: unknown, value: V, weight: number): boolean {
    const { max, maxWeight } = this.#limits;
    if (this.delete(key)) {
      this.met.add('replaced');
    }
    if (weight > maxWeight) {
      this.met.add('too heavy');
      return false;
    }
    let evicted = 0;
    while (this.held.length + 1 > max || this.weight + weight > maxWeight) {
      this.met.add(this.held.length + 1 > max ? 'evicted for the number' : 'evicted for the weight');
      this.held.shift();
      evicted += 1;
    }
    if (evicted > 1) {
      this.met.add('several evicted at once');
    }
    this.held.push({ key, value, weight, at: this.#now() });
    return true;
  }
}

/** Judges how many of `runs` programs showed each case of `cases`, by the share expected. */
function judge(met: ReadonlyMap<string, number>, runs: number, cases: Readonly<Record<string, number>>): void {
  for (const [shown, share] of Object.entries(cases)) {
    assertCovers(shown, runs, met.get(shown) ?? 0, share);
  }
}

/** Keys that a `Map` tells apart, or does not. A program uses a few of them, so that it finds what it has set. */
const KEYS = [Number.NaN, 0, -0, '0', undefined, { an: 'object' }, 'a', 'b'];
const pool = fc.shuffledSubarray(KEYS, { minLength: 3, maxLength: 8 });

type Step =
  | { readonly does: 'get' | 'peek' | 'has' | 'delete'; readonly key: number }
  | { readonly does: 'set'; readonly key: number; readonly weight: number; readonly inside: Step | undefined }
  | { readonly does: 'clear' }
  | { readonly does: 'look' }
  | { readonly does: 'tick'; readonly ms: number };

/** One step, where a `set` holds what `weigh` does to the cache as it is called. */
const stepWith = (inside: fc.Arbitrary<Step | undefined>): fc.Arbitrary<Step> =>
  fc.oneof(
    {
      weight: 18,
      arbitrary: fc.record({ does: fc.constant('set' as const), key: fc.nat(59), weight: fc.nat(6), inside }),
    },
    { weight: 15, arbitrary: fc.record({ does: fc.constant('get' as const), key: fc.nat(59) }) },
    { weight: 9, arbitrary: fc.record({ does: fc.constant('tick' as const), ms: fc.integer({ min: 1, max: 4 }) }) },
    {
      weight: 6,
      arbitrary: fc.record({
        does: fc.constantFrom('peek' as const, 'has' as const, 'delete' as const),
        key: fc.nat(59),
      }),
    },
    { weight: 3, arbitrary: fc.record({ does: fc.constant('look' as const) }) },
    { weight: 1, arbitrary: fc.record({ does: fc.constant('clear' as const) }) },
  );
const nothing = fc.constant(undefined);
const step = stepWith(fc.oneof({ weight: 4, arbitrary: nothing }, { weight: 1, arbitrary: stepWith(nothing) }));

const limits = fc.record({
  max: fc.integer({ min: 1, max: 6 }),
  maxWeight: fc.option(fc.integer({ min: 1, max: 15 }), { nil: undefined, freq: 2 }),
  ttl: fc.option(fc.integer({ min: 1, max: 12 }), { nil: undefined }),
});

// Without the bias of fast-check to the first values, which would leave most keys out.
const drawn = fc.noBias(
  fc.record({ limits, keys: pool, steps: fc.array(step, { minLength: 5, maxLength: 40, size: 'max' }) }),
);

test('createLru holds the entries that its model holds, in the same order, whatever is done to it', async () => {
  const met = new Map<string, number>();
  await fc.assert(
    fc.property(drawn, ({ limits: { max, maxWeight, ttl }, keys, steps }) => {
      const clock = new TestClock();
      let value = 0;
      let weight = 0;
      let within = (): void => {};
      const weighing =
        maxWeight === undefined
          ? {}
          : {
              maxWeight,
              weigh: (given: unknown, _: unknown): number => {
                const [own, run] = [weight, within];
                assert.equal(given, value % 5 === 0 ? undefined : value);
                within = () => {};
                run();
                return own;
              },
            };
      const cache = createLru<unknown, unknown>({ max, ttl, clock, ...weighing });
      const model = new LruModel<unknown>({ max, maxWeight, ttl }, clock.now);
      const look = (): void => {
        const { held, weight } = { weight: model.weight, held: model.held };
        assert.deepEqual(
          { size: cache.size, weight: cache.weight, entries: [...cache] },
          {
            size: held.length,
            weight: maxWeight === undefined ? 0 : weight,
            entries: held.map(({ key, value }) => [Object.is(key, -0) ? 0 : key, value]),
          },
        );
        assert.ok(held.length <= max && weight <= (maxWeight ?? Infinity));
      };
      const keyOf = ({ key }: { readonly key: number }): unknown => keys[key % keys.length];
      const run = (each: Step): void => {
        if (each.does === 'tick') {
          clock.tick(each.ms);
        } else if (each.does === 'look') {
          look();
        } else if (each.does === 'clear') {
          cache.clear();
          model.held = [];
        } else if (each.does === 'set') {
          const { inside } = each;
          const key = keyOf(each);
          value += 1;
          const own = value % 5 === 0 ? undefined : value;
          weight = maxWeight === undefined ? 0 : each.weight;
          let expected: boolean | undefined;
          within = () => {
            if (inside !== undefined) {
              model.met.add(`${inside.does} inside a set`);
              run(inside);
            }
            expected = model.set(key, own, maxWeight === undefined ? 0 : each.weight);
          };
          if (maxWeight === undefined) {
            within();
          }
          assert.equal(cache.set(key, own), expected);
        } else if (each.does === 'delete') {
          assert.equal(cache.delete(keyOf(each)), model.delete(keyOf(each)));
        } else if (each.does === 'has') {
          assert.equal(cache.has(keyOf(each)), model.find(keyOf(each)) !== undefined);
        } else {
          const found = model[each.does === 'get' ? 'get' : 'find'](keyOf(each));
          assert.equal(cache[each.does](keyOf(each)), found?.value);
        }
      };
      steps.forEach(run);
      look();
      model.met.forEach((shown) => met.set(shown, (met.get(shown) ?? 0) + 1));
    }),
    { numRuns: 3000 },
  );
  judge(met, 3000, {
    'expired after a later use than one that lives': 0.02,
    'evicted for the number': 0.33,
    'evicted for the weight': 0.19,
    'several evicted at once': 0.068,
    'too heavy': 0.14,
    replaced: 0.76,
    'set inside a set': 0.4,
    'delete inside a set': 0.057,
    'clear inside a set': 0.033,
    'tick inside a set': 0.23,
  });
});

/** What becomes of a task: it answers or throws at once, or waits to be told to. */
type Way = 'waits' | 'value' | 'throws';

type Op =
  | { readonly does: 'call'; readonly key: number; readonly group: number; readonly way: Way }
  | { readonly does: 'end'; readonly place: number; readonly fails: boolean }
  | { readonly does: 'abort'; readonly place: number }
  | { readonly does: 'delete'; readonly key: number }
  | { readonly does: 'clear' };

/** The signals, each given to some of the calls; the group after the last one is of calls without a signal. */
const GROUPS = 8;
/** Most calls ask for the first key, so that many come while something is held for it. */
const key = fc.constantFrom(0, 0, 0, 0, 1, 2);
const op: fc.Arbitrary<Op> = fc.oneof(
  {
    weight: 12,
    arbitrary: fc.record({
      does: fc.constant('call' as const),
      key,
      group: fc.nat(GROUPS),
      way: fc.constantFrom<Way>('waits', 'waits', 'waits', 'value', 'throws'),
    }),
  },
  { weight: 8, arbitrary: fc.record({ does: fc.constant('end' as const), place: fc.nat(3), fails: fc.boolean() }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant('abort' as const), place: fc.nat(5) }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant('delete' as const), key }) },
  { weight: 1, arbitrary: fc.record({ does: fc.constant('clear' as const) }) },
);

/** What is done in one go, after some time, and before anything that has settled is told. */
interface Go {
  readonly after: number;
  readonly ops: readonly Op[];
}

const times = fc.record({
  max: fc.integer({ min: 1, max: 3 }),
  maxWeight: fc.option(fc.integer({ min: 2, max: 8 }), { nil: undefined, freq: 2 }),
  age: fc.option(fc.record({ ttl: fc.integer({ min: 1, max: 4 }), stale: fc.nat(12) }), { nil: undefined }),
  failureTtl: fc.option(fc.integer({ min: 1, max: 6 }), { nil: undefined, freq: 2 }),
});
type Times = typeof times extends fc.Arbitrary<infer T> ? T : never;

/** What an answer weighs, by the call that started its task; one in eleven is no weight. */
const weightOf = (id: number): number => (id % 11 === 10 ? Number.NaN : id % 4);

interface Task {
  readonly id: number;
  readonly key: number;
  readonly callers: Set<number>;
  /** Whether it is the task of its key: its answer is then kept, and the calls join it. */
  current: boolean;
}

/** What is said of the calls: which tasks start, in their order, and what becomes of each caller and each task. */
class LaterModel {
  readonly starts: number[] = [];
  readonly outcomes: string[] = [];
  /** Why the task of a call was told to stop, if it was. */
  readonly stopped = new Map<number, string>();
  readonly met = new Set<string>();
  readonly #tasks = new Map<number, Task>();
  readonly #answers: LruModel<{ readonly said: string; readonly at: number }>;
  readonly #failures: LruModel<string> | undefined;
  readonly #times: Times;
  readonly #now: () => number;

  constructor(times: Times, now: () => number) {
    const { max, maxWeight, age, failureTtl } = times;
    this.#answers = new LruModel({ max, maxWeight, ttl: age && age.ttl + age.stale }, now, this.met);
    this.#failures = failureTtl === undefined ? undefined : new LruModel({ max, ttl: failureTtl }, now);
    this.#times = times;
    this.#now = now;
  }

  #taskOf(key: number): Task | undefined {
    return [...this.#tasks.values()].find((task) => task.current && task.key === key);
  }

  #start(id: number, key: number, callers: readonly number[]): void {
    this.starts.push(id);
    this.#tasks.set(id, { id, key, callers: new Set(callers), current: true });
  }

  call(id: number, key: number): void {
    const answer = this.#answers.get(key);
    const task = this.#taskOf(key);
    if (answer !== undefined) {
      const { age } = this.#times;
      const isStale = age !== undefined && this.#now() - answer.value.at >= age.ttl;
      this.outcomes[id] = answer.value.said;
      this.met.add(isStale ? 'a stale answer' : 'a fresh answer');
      if (isStale && task === undefined) {
        if (this.#failures?.find(key) !== undefined) {
          this.met.add('a stale answer, no attempt since a failure is held');
          return;
        }
        this.#start(id, key, []);
      }
      return;
    }
    const failure = this.#failures?.get(key);
    if (failure !== undefined) {
      this.outcomes[id] = failure.value;
      this.met.add('a failure given again');
      return;
    }
    this.outcomes[id] = 'pending';
    if (task !== undefined) {
      this.met.add(task.callers.size === 0 ? 'joined a revalidation' : 'joined');
      task.callers.add(id);
      return;
    }
    if ([...this.#tasks.values()].some((other) => other.key === key && other.callers.size > 0)) {
      this.met.add('run again beside a task invalidated');
    }
    this.#start(id, key, [id]);
  }

  /** The caller `id`, which waits, stops waiting. */
  leave(id: number, reason: string): void {
    const task = [...this.#tasks.values()].find(({ callers }) => callers.has(id))!;
    task.callers.delete(id);
    this.outcomes[id] = reason;
    if (task.callers.size > 0) {
      this.met.add('left the others to wait');
    } else {
      task.current = false;
      this.stopped.set(task.id, reason);
    }
  }

  delete(key: number): void {
    this.#answers.delete(key);
    this.#failures?.delete(key);
    const task = this.#taskOf(key);
    if (task !== undefined) {
      task.current = false;
      if (task.callers.size === 0) {
        this.met.add('a revalidation invalidated');
        this.stopped.set(task.id, 'invalidated');
      }
    }
  }

  /** The task of the call `id` has ended, and this is told. */
  end(id: number, failed: boolean, said: string): void {
    const { key, callers, current } = this.#tasks.get(id)!;
    this.#tasks.delete(id);
    let told = said;
    if (current && failed) {
      this.#failures?.set(key, said, 0);
      if (callers.size === 0) {
        this.met.add('a revalidation failed');
      }
    } else if (current && this.#times.maxWeight !== undefined && Number.isNaN(weightOf(id))) {
      this.met.add('a wrong weight');
      told = 'weight: NaN';
    } else if (current) {
      const weight = this.#times.maxWeight === undefined ? 0 : weightOf(id);
      this.#answers.set(key, { said, at: this.#now() }, weight);
    } else if (callers.size > 0) {
      this.met.add('an answer invalidated, and told');
    }
    callers.forEach((caller) => (this.outcomes[caller] = told));
  }
}

const listeners = (signal: AbortSignal): number => getEventListeners(signal, 'abort').length;
const saidBy = (id: number, failed: boolean): string => `${id} ${failed ? 'failed' : 'answered'}`;

function textOf(outcome: Outcome): string {
  if (outcome.state === 'pending') {
    return 'pending';
  }
  const told = outcome.state === 'answered' ? outcome.value : outcome.error;
  return told instanceof RangeError ? told.message : String(told);
}

/** Runs `goes` on a function of `memoAsync` and on its model, and compares them after each; gives the cases met. */
async function follow(times: Times, goes: readonly Go[]): Promise<ReadonlySet<string>> {
  const clock = new TestClock();
  const model = new LaterModel(times, clock.now);
  const controllers = Array.from({ length: GROUPS }, () => new AbortController());
  const groupOf: number[] = [];
  const outcomes: (() => Outcome)[] = [];
  const starts: number[] = [];
  /** The tasks that wait to be told to end. */
  const waiting = new Map<number, (fails: boolean) => void>();
  const signals = new Map<number, AbortSignal>();
  const { max, maxWeight, age, failureTtl } = times;
  const load = memoAsync(
    ({ id, way }: { readonly id: number; readonly key: number; readonly way: Way }, { signal }) => {
      starts.push(id);
      signals.set(id, signal);
      if (way === 'throws') {
        throw saidBy(id, true);
      }
      if (way === 'value') {
        return saidBy(id, false);
      }
      return new Promise<string>((resolve, reject) => {
        waiting.set(id, (fails) => (fails ? reject(saidBy(id, true)) : resolve(saidBy(id, false))));
      });
    },
    {
      max,
      key: ({ key }) => key,
      ttl: age?.ttl,
      staleWhileRevalidate: age?.stale,
      failureTtl,
      clock,
      ...(maxWeight === undefined ? {} : { maxWeight, weigh: (said: string) => weightOf(Number.parseInt(said, 10)) }),
    },
  );
  for (const { after, ops } of goes) {
    clock.tick(after);
    // What has ended is told once the go is over, in its order.
    const ends: (readonly [id: number, failed: boolean])[] = [];
    for (const each of ops) {
      if (each.does === 'call') {
        const { key, group, way } = each;
        const id = groupOf.push(group) - 1;
        const signal = controllers[group]?.signal;
        const before = model.starts.length;
        outcomes.push(outcomeOfPromise(load({ id, key, way }, { signal })));
        if (signal?.aborted === true) {
          model.outcomes[id] = String(signal.reason);
        } else {
          model.call(id, key);
        }
        if (model.starts.length > before && way !== 'waits') {
          ends.push([id, way === 'throws']);
        }
      } else if (each.does === 'end') {
        const [id, end] = [...waiting][each.place % waiting.size] ?? [];
        if (id !== undefined) {
          waiting.delete(id);
          end!(each.fails);
          ends.push([id, each.fails]);
        }
      } else if (each.does === 'abort') {
        const callers = [...groupOf.keys()].filter((id) => model.outcomes[id] === 'pending' && groupOf[id]! < GROUPS);
        const group = groupOf[callers[each.place % callers.length]!];
        if (group !== undefined) {
          controllers[group]!.abort(`group ${group}`);
          callers.filter((id) => groupOf[id] === group).forEach((id) => model.leave(id, `group ${group}`));
        }
      } else if (each.does === 'delete') {
        load.delete(each.key);
        model.delete(each.key);
      } else {
        load.clear();
        [0, 1, 2].forEach((key) => model.delete(key));
      }
    }
    ends.forEach(([id, failed]) => model.end(id, failed, saidBy(id, failed)));
    await turn();
    assert.deepEqual(starts, model.starts, 'the tasks that started');
    assert.deepEqual(
      outcomes.map((outcome) => textOf(outcome())),
      model.outcomes,
    );
    for (const [id, { aborted, reason }] of signals) {
      const why = reason instanceof DOMException && reason.name === 'AbortError' ? 'invalidated' : reason;
      assert.equal(aborted ? why : undefined, model.stopped.get(id), `the signal of ${id}`);
    }
    for (const [group, { signal }] of controllers.entries()) {
      const callers = groupOf.filter((own, id) => own === group && model.outcomes[id] === 'pending');
      assert.equal(listeners(signal), Math.min(1, callers.length), `the listeners of group ${group}`);
    }
  }
  return model.met;
}

test('memoAsync keeps, gives again, shares and forgets what its model does', async () => {
  const met = new Map<string, number>();
  const goes = fc.array(fc.record({ after: fc.nat(3), ops: fc.array(op, { minLength: 1, maxLength: 3 }) }), {
    minLength: 5,
    maxLength: 25,
    size: 'max',
  });
  await fc.assert(
    fc.asyncProperty(fc.noBias(fc.record({ times, goes })), async (program) => {
      const shown = await follow(program.times, program.goes);
      shown.forEach((each) => met.set(each, (met.get(each) ?? 0) + 1));
    }),
    { numRuns: 1500 },
  );
  judge(met, 1500, {
    'a fresh answer': 0.46,
    'a stale answer': 0.4,
    'a stale answer, no attempt since a failure is held': 0.027,
    'a failure given again': 0.22,
    joined: 0.82,
    'joined a revalidation': 0.037,
    'left the others to wait': 0.32,
    'run again beside a task invalidated': 0.26,
    'an answer invalidated, and told': 0.47,
    'a revalidation failed': 0.19,
    'a revalidation invalidated': 0.11,
    'a wrong weight': 0.057,
    'evicted for the number': 0.15,
    'too heavy': 0.024,
  });
});

/** What a call asked for: the version of the data as it was made, and what became of it. */
interface Asked {
  readonly version: number;
  readonly outcome: () => Outcome;
}

/** Whether every call that is told of a version is told of one that is no older than the data as it was made. */
function assertNoOlder(asked: readonly Asked[]): void {
  for (const { version, outcome } of asked) {
    const said = outcome();
    const told = said.state === 'answered' ? said.value : said.state === 'failed' ? said.error : undefined;
    assert.ok(typeof told !== 'number' || told >= version, `asked at ${version}, told of ${String(told)}`);
  }
}

test('an invalidation or an abort made by any code that is called counts from then on, whatever is next', async () => {
  const drawn = fc.record({
    ways: fc.array(fc.constantFrom('value', 'throws', 'resolves', 'rejects'), { minLength: 3, maxLength: 3 }),
    calls: fc.array(fc.record({ signalled: fc.constantFrom(true, true, false), after: fc.nat(3) }), {
      minLength: 2,
      maxLength: 6,
    }),
    does: fc.constantFrom('delete', 'clear', 'abort', 'abort'),
    at: fc.integer({ min: 1, max: 18 }),
    /** What the code that does it does next. */
    next: fc.constantFrom('goes on', 'throws'),
    /** What a listener of the signal that was there first does. */
    first: fc.constantFrom('nothing', 'calls', 'calls with the signal', 'keeps the event'),
    times: fc.record({
      ttl: fc.integer({ min: 1, max: 4 }),
      stale: fc.nat(4),
      failureTtl: fc.integer({ min: 1, max: 4 }),
    }),
  });
  const runs = 4000;
  const met = new Map<string, number>();
  const meet = (shown: string): void => void met.set(shown, (met.get(shown) ?? 0) + 1);
  await fc.assert(
    fc.asyncProperty(fc.noBias(drawn), async ({ ways, calls, does, at, next, first, times }) => {
      const { ttl, stale, failureTtl } = times;
      const clock = new TestClock();
      const controller = new AbortController();
      const { signal } = controller;
      const asked: (Asked & { readonly signalled: boolean })[] = [];
      const wrong: string[] = [];
      let [events, version, starts, waiting] = [0, 0, 0, 0];
      const happens = (event: string): void => {
        events += 1;
        if (events !== at) {
          return;
        }
        meet(`${does === 'abort' ? does : 'forget'} at ${event}, ${next}`);
        if (does === 'abort') {
          meet(`first ${first}`);
          waiting = listeners(signal) - 1;
          controller.abort('why');
        } else {
          version += 1;
          if (does === 'delete') {
            load.delete('key');
          } else {
            load.clear();
          }
        }
        if (next === 'throws') {
          throw new Error('thrown');
        }
      };
      const task = (id: number): unknown => {
        if (signal.aborted && asked[id]!.signalled) {
          wrong.push(`the task runs for the call ${id}, whose signal is aborted`);
        }
        const read = version;
        const way = ways[starts % ways.length]!;
        starts += 1;
        happens('task');
        if (way === 'throws') {
          throw read;
        }
        const answers = (resolve: (value: unknown) => void, reject: (error: unknown) => void): void => {
          try {
            happens('answer');
            (way === 'resolves' ? resolve : reject)(read);
          } catch (error) {
            reject(error);
          }
        };
        return way === 'value'
          ? read
          : new Promise((resolve, reject) => void clock.setTimeout(() => answers(resolve, reject), 2));
      };
      const load = memoAsync(task, {
        max: 1,
        maxWeight: 1,
        weigh: () => (happens('weigh'), 1),
        key: () => (happens('key'), 'key'),
        ttl,
        staleWhileRevalidate: stale,
        failureTtl,
        clock: { performance: { now: () => (happens('clock'), clock.now()) } },
      });
      const ask = (signalled: boolean): void => {
        const id = asked.push({ version, signalled, outcome: () => ({ state: 'pending' }) }) - 1;
        const options = {
          get signal() {
            happens('signal');
            return signalled ? signal : undefined;
          },
        };
        // Never an exception, whatever is thrown meanwhile.
        asked[id] = { ...asked[id]!, outcome: outcomeOfPromise(load(id, options)) };
      };
      signal.addEventListener('abort', (event) => {
        if (first === 'keeps the event') {
          event.stopImmediatePropagation();
        } else if (first !== 'nothing') {
          ask(first === 'calls with the signal');
        }
      });
      for (const { signalled, after } of calls) {
        ask(signalled);
        await clock.advance(after);
      }
      await clock.advance(20);
      const ended = asked.filter(({ signalled, outcome }) => {
        const said = outcome();
        assert.notEqual(said.state, 'pending');
        const isReason = said.state === 'failed' && said.error === 'why';
        assert.ok(signalled || !isReason, 'the reason of a signal that is not its own');
        return isReason;
      });
      assert.ok(ended.length >= waiting, `${ended.length} calls ended by the reason, ${waiting} waited`);
      // What is kept is no older than the last invalidation, nor kept after its time.
      ask(false);
      await clock.advance(20);
      assertNoOlder(asked);
      assert.deepEqual([wrong, listeners(signal), clock.waiting], [[], 1, 0]);
    }),
    { numRuns: runs },
  );
  for (const what of ['abort', 'forget']) {
    for (const then of ['goes on', 'throws']) {
      judge(met, runs, {
        [`${what} at signal, ${then}`]: 0.043,
        [`${what} at key, ${then}`]: 0.046,
        [`${what} at clock, ${then}`]: 0.07,
        [`${what} at task, ${then}`]: 0.025,
        [`${what} at answer, ${then}`]: 0.0095,
        [`${what} at weigh, ${then}`]: 0.0098,
      });
    }
  }
  for (const what of ['nothing', 'calls', 'calls with the signal', 'keeps the event']) {
    judge(met, runs, { [`first ${what}`]: 0.11 });
  }
});

test('an answer is kept if somebody still waits for it, whoever has heard the abort of the others', async () => {
  const drawn = fc.record({
    calls: fc.array(fc.record({ signalled: fc.constantFrom(true, true, true, false), after: fc.nat(2) }), {
      minLength: 1,
      maxLength: 4,
    }),
    abortsAt: fc.nat(9),
    fails: fc.boolean(),
    keepsTheEvent: fc.boolean(),
  });
  const runs = 2000;
  const met = new Map<string, number>();
  await fc.assert(
    fc.asyncProperty(fc.noBias(drawn), async ({ calls, abortsAt, fails, keepsTheEvent }) => {
      const clock = new TestClock();
      const controller = new AbortController();
      const { signal } = controller;
      signal.addEventListener('abort', (event) => keepsTheEvent && event.stopImmediatePropagation());
      clock.setTimeout(() => controller.abort('why'), abortsAt);
      /** For each time the task has run, when it answers. */
      const answersAt: number[] = [];
      const load = memoAsync(
        () => {
          answersAt.push(clock.now() + 4);
          return new Promise((resolve, reject) => clock.setTimeout(() => (fails ? reject : resolve)('said'), 4));
        },
        { max: 1, failureTtl: 1000, clock },
      );
      const waited: { readonly signalled: boolean; readonly run: number }[] = [];
      for (const { signalled, after } of calls) {
        load(undefined, signalled ? { signal } : {}).catch(() => undefined);
        waited.push({ signalled, run: answersAt.length - 1 });
        await clock.advance(after);
      }
      await clock.advance(20);
      // The runs whose answer is kept: one that answers before the abort, or that a call without the signal waits for.
      const isKept = (run: number): boolean =>
        answersAt[run]! < abortsAt || waited.some((each) => each.run === run && !each.signalled);
      const last = answersAt.length - 1;
      const before = answersAt.length;
      load().catch(() => undefined);
      await clock.advance(20);
      if (before > 0 && answersAt[last] !== abortsAt) {
        assert.equal(answersAt.length, before + (isKept(last) ? 0 : 1));
        const shown = `${isKept(last) ? 'kept' : 'not kept'}, ${keepsTheEvent ? 'unheard' : 'heard'}`;
        met.set(shown, (met.get(shown) ?? 0) + 1);
      }
    }),
    { numRuns: runs },
  );
  judge(met, runs, { 'kept, unheard': 0.1, 'kept, heard': 0.1, 'not kept, unheard': 0.1, 'not kept, heard': 0.1 });
});

test('in any order of the calls, the answers and the invalidations, no call gets what was read before', async () => {
  const drawn = fc.record({
    steps: fc.array(
      fc.oneof(
        {
          weight: 3,
          arbitrary: fc.record({ does: fc.constant('call' as const), key: fc.nat(1), fails: fc.boolean() }),
        },
        { weight: 1, arbitrary: fc.record({ does: fc.constant('write' as const), key: fc.nat(1) }) },
        { weight: 1, arbitrary: fc.record({ does: fc.constant('tick' as const) }) },
      ),
      { minLength: 2, maxLength: 12 },
    ),
    scheduler: fc.scheduler(),
  });
  let kept = 0;
  await fc.assert(
    fc.asyncProperty(drawn, async ({ steps, scheduler }) => {
      const clock = new TestClock();
      const versions = [0, 0];
      const running = [new Set<number>(), new Set<number>()];
      const asked: Asked[] = [];
      let starts = 0;
      const load = memoAsync(
        async ({ key, fails }: { readonly key: number; readonly fails: boolean }) => {
          const read = versions[key]!;
          starts += 1;
          assert.ok(!running[key]!.has(read), 'two tasks for one version of the data');
          running[key]!.add(read);
          await scheduler.schedule(Promise.resolve(), `answer of ${key}`);
          running[key]!.delete(read);
          if (fails) {
            throw new Error('failed');
          }
          return read;
        },
        { max: 2, key: ({ key }) => key, ttl: 2, staleWhileRevalidate: 2, clock },
      );
      scheduler.scheduleSequence(
        steps.map((step) => async (): Promise<void> => {
          if (step.does === 'tick') {
            clock.tick(1);
          } else if (step.does === 'write') {
            versions[step.key]! += 1;
            load.delete(step.key);
          } else {
            asked.push({ version: versions[step.key]!, outcome: outcomeOfPromise(load(step)) });
          }
        }),
      );
      await scheduler.waitIdle();
      await turn();
      assertNoOlder(asked);
      assert.ok(asked.every(({ outcome }) => outcome().state !== 'pending'));
      kept += starts < asked.length ? 1 : 0;
    }),
    { numRuns: 500 },
  );
  assertCovers('fewer tasks than calls', 500, kept, 0.3);
});
