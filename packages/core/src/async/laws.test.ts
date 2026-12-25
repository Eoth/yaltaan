// The laws of the module, each against a model written apart: numbers for what depends on the time, lists for what
// depends on the order of the calls and of the answers. Neither knows of promises, of timers nor of signals.
//
// Not judged here: what stands between two microtasks, but in the last two laws, where the signal is aborted and the
// answers come between any two things that happen.
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';

import { assertCovers, fc, outcomeOfPromise, TestClock, turn, type Outcome } from '@yaltaan/testing';

import {
  createLimiter,
  dedupe,
  delay,
  latest,
  retry,
  withTimeout,
  type AttemptContext,
  type Clock,
  type TaskContext,
} from './index.ts';

const listeners = (signal: AbortSignal): number => getEventListeners(signal, 'abort').length;

/** `clock`, and the timers set through it that are still to run. */
function watched(clock: TestClock): Clock & { readonly left: Set<unknown> } {
  const left = new Set<unknown>();
  return {
    left,
    setTimeout: (run, ms) => {
      const id = clock.setTimeout(() => {
        left.delete(id);
        run();
      }, ms);
      left.add(id);
      return id;
    },
    clearTimeout: (id) => {
      left.delete(id);
      clock.clearTimeout(id);
    },
  };
}

/** How a task ends: at once, by a value or by throwing; later, `after` milliseconds; or never. */
interface Ending {
  readonly way: 'value' | 'throws' | 'resolves' | 'rejects' | 'never';
  readonly after: number;
}

const ending: fc.Arbitrary<Ending> = fc.record({
  way: fc.constantFrom('value', 'throws', 'resolves', 'resolves', 'rejects', 'rejects', 'never'),
  after: fc.nat(6),
});
const fails = ({ way }: Ending): boolean => way === 'throws' || way === 'rejects';
const atOnce = ({ way }: Ending): boolean => way === 'value' || way === 'throws';

function perform({ way, after }: Ending, clock: TestClock, value: unknown): unknown {
  if (way === 'value') {
    return value;
  }
  if (way === 'throws') {
    throw value;
  }
  return new Promise((resolve, reject) => {
    if (way !== 'never') {
      clock.setTimeout(() => (way === 'rejects' ? reject(value) : resolve(value)), after);
    }
  });
}

/** Aborts before the call, `at` milliseconds after it or never; first of what comes at one time, but at the start. */
const aborts = fc.oneof(
  { weight: 3, arbitrary: fc.constant(undefined) },
  { weight: 1, arbitrary: fc.constant(-1) },
  { weight: 6, arbitrary: fc.nat(14) },
);

function abortAt(at: number | undefined, clock: TestClock, reason: unknown): AbortSignal {
  const controller = new AbortController();
  if (at === -1) {
    controller.abort(reason);
  } else if (at !== undefined) {
    clock.setTimeout(() => controller.abort(reason), at);
  }
  return controller.signal;
}

/** What is left of a call as its caller is told: `[timers, listeners]`. */
async function leftOf(promise: Promise<unknown>, timers: ReadonlySet<unknown>, signal: AbortSignal) {
  await promise.catch(() => {});
  return [timers.size, listeners(signal)];
}

test('withTimeout and delay end with the first of the answer, the limit and the abort, and leave nothing', async () => {
  const drawn = fc.record({ task: ending, ms: fc.nat(6), at: aborts });
  const met = { answered: 0, late: 0, aborted: 0 };
  await fc.assert(
    fc.asyncProperty(drawn, async ({ task, ms, at }) => {
      const clock = new TestClock();
      const [reason, value] = [{ why: 'aborted' }, { answer: true }];
      const signal = abortAt(at, clock, reason);
      const timers = watched(clock);
      const given: AbortSignal[] = [];
      const run = (context: TaskContext): unknown => {
        given.push(context.signal);
        return perform(task, clock, value);
      };
      const call = withTimeout(run, ms, { signal, clock: timers });
      const outcome = outcomeOfPromise(call);
      const left = leftOf(call, timers.left, signal);
      const waits = watched(clock);
      const other = abortAt(at, clock, reason);
      const wait = delay(ms, { signal: other, clock: waits });
      const waited = outcomeOfPromise(wait);
      const waitLeft = leftOf(wait, waits.left, other);
      await clock.advance(20);

      // The timers of one time run in the order they were set: that of the abort, of the limit, of the answer.
      const events: (readonly [time: number, what: keyof typeof met])[] = [
        [at ?? 100, 'aborted'],
        [ms, 'late'],
        [atOnce(task) ? -0.5 : task.way === 'never' ? 100 : task.after, 'answered'],
      ];
      const [, first] = events.reduce((one, other) => (other[0] < one[0] ? other : one));
      met[first] += 1;
      const said = outcome();
      if (first === 'answered') {
        const expected = fails(task) ? { state: 'failed', error: value } : { state: 'answered', value };
        assert.deepEqual(said, expected);
      } else if (first === 'aborted') {
        assert.ok(said.state === 'failed' && said.error === reason);
      } else {
        assert.ok(said.state === 'failed' && said.error instanceof DOMException && said.error.name === 'TimeoutError');
      }
      assert.equal(given.length, at === -1 ? 0 : 1);
      for (const own of given) {
        assert.equal(own.aborted, first !== 'answered');
        assert.ok(first === 'answered' || (said.state === 'failed' && own.reason === said.error));
      }
      const stops = at !== undefined && at <= ms;
      assert.deepEqual(waited(), stops ? { state: 'failed', error: reason } : { state: 'answered', value: undefined });
      assert.deepEqual(
        [await left, await waitLeft],
        [
          [0, 0],
          [0, 0],
        ],
      );
    }),
    { numRuns: 1000 },
  );
  for (const [what, share] of Object.entries({ answered: 0.4, late: 0.15, aborted: 0.2 })) {
    assertCovers(what, 1000, met[what as keyof typeof met], share);
  }
});

test('retry starts each attempt when the numbers say, and ends as they say', async () => {
  const drawn = fc.record({
    attempts: fc.integer({ min: 1, max: 5 }),
    tasks: fc.array(
      fc.record({
        way: fc.constantFrom('value', 'throws', 'throws', 'resolves', 'rejects', 'rejects', 'rejects', 'never'),
        after: fc.nat(3),
      }),
      { minLength: 5, maxLength: 5 },
    ),
    waits: fc.option(fc.array(fc.nat(3), { minLength: 4, maxLength: 4 }), { nil: undefined }),
    refused: fc.option(fc.integer({ min: 1, max: 4 }), { nil: undefined }),
    at: aborts,
  });
  const met = { answered: 0, failed: 0, refused: 0, aborted: 0, pending: 0 };
  await fc.assert(
    fc.asyncProperty(drawn, async ({ attempts, tasks, waits, refused, at }) => {
      const clock = new TestClock();
      const reason = { why: 'aborted' };
      const signal = abortAt(at, clock, reason);
      const timers = watched(clock);
      const starts: number[] = [];
      const signals: AbortSignal[] = [];
      const asked: unknown[] = [];
      const run = ({ attempt, signal: own }: AttemptContext): unknown => {
        assert.equal(attempt, starts.length + 1);
        starts.push(clock.now());
        signals.push(own);
        return perform(tasks[attempt - 1]!, clock, attempt);
      };
      const call = retry(run, {
        attempts,
        retryIf: ({ attempt, error }) => {
          asked.push(['if', attempt, error]);
          return attempt !== refused;
        },
        backoff:
          waits &&
          (({ attempt, error }) => {
            asked.push(['wait', attempt, error]);
            return waits[attempt - 1]!;
          }),
        signal,
        clock: timers,
      });
      const outcome = outcomeOfPromise(call);
      const left = leftOf(call, timers.left, signal);
      await clock.advance(100);

      // An abort comes before all that its time holds, but what the first attempt does at once.
      const stopped = (time: number, start = false): boolean => at !== undefined && (start ? at < time : at <= time);
      let how: keyof typeof met = 'aborted';
      const model = { starts: [] as number[], asked: [] as unknown[], outcome: undefined as Outcome | undefined };
      let time = 0;
      for (let attempt = 1; !stopped(time, attempt === 1); attempt += 1) {
        const task = tasks[attempt - 1]!;
        const start = attempt === 1 && atOnce(task);
        model.starts.push(time);
        time += task.way === 'never' ? 1000 : atOnce(task) ? 0 : task.after;
        if (stopped(time, start) || task.way === 'never') {
          how = at === undefined ? 'pending' : 'aborted';
          break;
        }
        if (!fails(task)) {
          model.outcome = { state: 'answered', value: attempt };
          how = 'answered';
          break;
        }
        if (attempt === attempts) {
          model.outcome = { state: 'failed', error: attempt };
          how = 'failed';
          break;
        }
        model.asked.push(['if', attempt, attempt]);
        if (attempt === refused) {
          model.outcome = { state: 'failed', error: attempt };
          how = 'refused';
          break;
        }
        if (waits !== undefined) {
          model.asked.push(['wait', attempt, attempt]);
        }
        time += waits?.[attempt - 1] ?? 0;
      }
      met[how] += 1;
      model.outcome ??= how === 'pending' ? { state: 'pending' } : { state: 'failed', error: reason };
      assert.deepEqual({ starts, asked, outcome: outcome() }, model);
      // Only the attempt that ran as the call stopped is told so.
      const cut = signals.findIndex((own) => own.aborted);
      const running =
        how === 'aborted' && starts.length > 0 && !hasEnded(tasks[starts.length - 1]!, starts.at(-1)!, at!);
      assert.equal(cut, running ? starts.length - 1 : -1);
      if (running) {
        assert.equal(signals[cut]!.reason, reason);
      }
      if (how !== 'pending') {
        assert.deepEqual(await left, [0, 0]);
      }
    }),
    { numRuns: 1500 },
  );
  for (const [what, share] of Object.entries({ answered: 0.3, failed: 0.08, refused: 0.1, aborted: 0.25 })) {
    assertCovers(what, 1500, met[what as keyof typeof met], share);
  }
});

/** Whether a task started at `start` had answered when the abort came, `at` milliseconds after the call. */
function hasEnded(task: Ending, start: number, at: number): boolean {
  return task.way !== 'never' && (atOnce(task) || start + task.after < at);
}

/** What may be done to a function that takes calls: call it, end a task that runs, abort the signal of a call. */
type Op =
  | { readonly does: 'call'; readonly key: number; readonly group: number; readonly way: 'waits' | 'value' | 'throws' }
  | { readonly does: 'end'; readonly place: number; readonly fails: boolean }
  | { readonly does: 'abort'; readonly place: number };

/** The signals, each given to some of the calls. */
const GROUPS = 10;
const op: fc.Arbitrary<Op> = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      does: fc.constant('call' as const),
      key: fc.nat(2),
      // The last group is of calls without a signal.
      group: fc.nat(GROUPS),
      way: fc.constantFrom('waits' as const, 'waits' as const, 'waits' as const, 'value' as const, 'throws' as const),
    }),
  },
  {
    weight: 5,
    arbitrary: fc.record({ does: fc.constant('end' as const), place: fc.nat(3), fails: fc.boolean() }),
  },
  { weight: 2, arbitrary: fc.record({ does: fc.constant('abort' as const), place: fc.nat(5) }) },
);
/** What is done in one go, before anything that has settled is told, then the next go once all is told. */
const program = fc.array(fc.array(op, { minLength: 1, maxLength: 3 }), { minLength: 1, maxLength: 14 });

/** What a model says of the calls: which tasks start, in their order, and what becomes of each caller and each task. */
abstract class Model {
  readonly starts: number[] = [];
  readonly outcomes: string[] = [];
  /** Why the task of a call was told to stop, if it was. */
  readonly stopped = new Map<number, string>();
  /** The tasks that run, by the call that started each. */
  readonly running: number[] = [];
  /** The cases the program has shown. */
  readonly met = new Set<string>();

  /** A call is made, `id`, under `key`. */
  abstract call(id: number, key: number): void;
  /** The caller `id`, which waits, stops waiting. */
  abstract leave(id: number, reason: string): void;
  /** The task of the call `id` has ended, and this is told. */
  protected abstract ended(id: number, outcome: string): void;

  end(id: number, outcome: string): void {
    this.running.splice(this.running.indexOf(id), 1);
    this.ended(id, outcome);
  }

  protected start(id: number): void {
    this.starts.push(id);
    this.running.push(id);
  }

  /** The caller `id` is told `outcome`, unless it was told something before. */
  protected tell(id: number, outcome: string): void {
    if (this.outcomes[id] === 'pending') {
      this.outcomes[id] = outcome;
    }
  }
}

class LimiterModel extends Model {
  readonly #limit: number;
  readonly #line: number[] = [];

  constructor(limit: number) {
    super();
    this.#limit = limit;
  }

  call(id: number): void {
    this.#line.push(id);
    this.#fill();
  }

  leave(id: number, reason: string): void {
    const place = this.#line.indexOf(id);
    if (place === -1) {
      this.met.add('left as its task ran');
      this.stopped.set(id, reason);
    } else {
      this.met.add(this.#line.length > place + 1 ? 'left before others of the line' : 'left the end of the line');
      this.#line.splice(place, 1);
    }
    this.tell(id, reason);
  }

  protected ended(id: number, outcome: string): void {
    if (this.stopped.has(id) && this.#line.length > 0) {
      this.met.add('a place given up by a task nobody waited for');
    }
    this.tell(id, outcome);
    this.#fill();
  }

  #fill(): void {
    while (this.running.length < this.#limit && this.#line.length > 0) {
      this.start(this.#line.shift()!);
    }
  }
}

class LatestModel extends Model {
  call(id: number): void {
    for (let other = 0; other < id; other += 1) {
      if (this.outcomes[other] === 'pending') {
        this.met.add('replaced');
        this.leave(other, 'replaced');
      }
    }
    this.start(id);
  }

  leave(id: number, reason: string): void {
    this.stopped.set(id, reason);
    this.tell(id, reason);
  }

  protected ended(id: number, outcome: string): void {
    this.met.add(this.stopped.has(id) ? 'a late answer' : 'answered');
    this.tell(id, outcome);
  }
}

class DedupeModel extends Model {
  /** For each caller that waits, the call that started the task it waits for, and its key. */
  readonly #waits = new Map<number, { readonly task: number; readonly key: number }>();
  readonly #keys: number[] = [];

  call(id: number, key: number): void {
    const joined = [...this.#waits.values()].find((other) => other.key === key);
    this.#waits.set(id, { task: joined?.task ?? id, key });
    this.#keys[id] = key;
    if (joined !== undefined) {
      this.met.add('joined');
      return;
    }
    if (this.running.some((other) => this.#keys[other] === key)) {
      this.met.add('run again beside a task that nobody waits for');
    }
    this.start(id);
  }

  leave(id: number, reason: string): void {
    const { task } = this.#waits.get(id)!;
    this.#waits.delete(id);
    if ([...this.#waits.values()].some((other) => other.task === task)) {
      this.met.add(id === task ? 'the first left, others wait' : 'one left, others wait');
    } else {
      this.stopped.set(task, reason);
    }
    this.tell(id, reason);
  }

  protected ended(task: number, outcome: string): void {
    for (const [id, waits] of [...this.#waits]) {
      if (waits.task === task) {
        this.#waits.delete(id);
        this.tell(id, outcome);
      }
    }
  }
}

interface Input {
  readonly id: number;
  readonly key: number;
  readonly way: 'waits' | 'value' | 'throws';
}

type Task = (input: Input, context: TaskContext) => unknown;
type Called = (input: Input, options: { readonly signal?: AbortSignal }) => Promise<unknown>;

/** Runs `steps` on the function that `build` makes of a task and on `model`, and compares them after each go. */
async function follow(steps: readonly (readonly Op[])[], build: (task: Task) => Called, model: Model): Promise<void> {
  const controllers = Array.from({ length: GROUPS }, () => new AbortController());
  const groupOf: number[] = [];
  const outcomes: (() => Outcome)[] = [];
  const starts: number[] = [];
  const tasks = new Map<number, { readonly signal: AbortSignal; readonly end: (fails: boolean) => void }>();
  const said = (id: number, failed: boolean): string => `${id} ${failed ? 'failed' : 'answered'}`;
  const called = build(({ id, way }, { signal }) => {
    starts.push(id);
    if (way !== 'waits') {
      tasks.set(id, { signal, end: () => assert.fail('ended at once') });
      if (way === 'throws') {
        throw said(id, true);
      }
      return said(id, false);
    }
    return new Promise((resolve, reject) => {
      tasks.set(id, { signal, end: (failed) => (failed ? reject(said(id, true)) : resolve(said(id, false))) });
    });
  });
  const ways: Input['way'][] = [];
  const textOf = (outcome: Outcome): string => {
    if (outcome.state === 'pending') {
      return 'pending';
    }
    const told = outcome.state === 'answered' ? outcome.value : outcome.error;
    return told instanceof DOMException && told.name === 'AbortError' ? 'replaced' : String(told);
  };
  for (const ops of steps) {
    // What ends is told once the go is over, in the order it ended.
    const ends: (readonly [id: number, outcome: string])[] = [];
    const ended = new Set<number>();
    for (const each of ops) {
      const before = model.starts.length;
      if (each.does === 'call') {
        const { key, group, way } = each;
        const id = groupOf.push(group) - 1;
        ways.push(way);
        const controller = controllers[group];
        const options = controller === undefined ? {} : { signal: controller.signal };
        outcomes.push(outcomeOfPromise(called({ id, key, way }, options)));
        model.outcomes.push('pending');
        if (controller?.signal.aborted === true) {
          model.outcomes[id] = String(controller.signal.reason);
        } else {
          model.call(id, key);
        }
      } else if (each.does === 'abort') {
        const waiting = [...groupOf.keys()].filter((id) => model.outcomes[id] === 'pending' && groupOf[id]! < GROUPS);
        const group = groupOf[waiting[each.place % waiting.length]!];
        if (group !== undefined) {
          const reason = `group ${group}`;
          controllers[group]!.abort(reason);
          waiting.filter((id) => groupOf[id] === group).forEach((id) => model.leave(id, reason));
        }
      } else {
        const waiting = model.running.filter((id) => ways[id] === 'waits' && !ended.has(id));
        const id = waiting[each.place % waiting.length];
        if (id !== undefined) {
          ended.add(id);
          tasks.get(id)!.end(each.fails);
          ends.push([id, said(id, each.fails)]);
        }
      }
      ends.push(...endsAtOnce(model.starts.slice(before), ways, said));
    }
    for (let end = ends.shift(); end !== undefined; end = ends.shift()) {
      const before = model.starts.length;
      model.end(...end);
      ends.push(...endsAtOnce(model.starts.slice(before), ways, said));
    }
    await turn();
    assert.deepEqual(starts, model.starts, 'the tasks that started');
    assert.deepEqual(
      outcomes.map((outcome) => textOf(outcome())),
      model.outcomes,
    );
    for (const [id, { signal }] of tasks) {
      const reason = signal.aborted ? textOf({ state: 'failed', error: signal.reason }) : undefined;
      assert.equal(reason, model.stopped.get(id), `the signal of ${id}`);
    }
    for (const [group, { signal }] of controllers.entries()) {
      const waiting = groupOf.filter((own, id) => own === group && model.outcomes[id] === 'pending');
      assert.equal(listeners(signal), waiting.length, `the listeners of group ${group}`);
    }
  }
}

function endsAtOnce(
  started: readonly number[],
  ways: readonly Input['way'][],
  said: (id: number, failed: boolean) => string,
) {
  return started.filter((id) => ways[id] !== 'waits').map((id) => [id, said(id, ways[id] === 'throws')] as const);
}

const RUNS = 600;

/** Runs programs drawn as `follow` does, and judges how many showed each case of `cases`, by the share expected. */
async function judged(
  numRuns: number,
  build: (task: Task, limit: number) => Called,
  model: (limit: number) => Model,
  cases: Readonly<Record<string, number>>,
): Promise<void> {
  const met = new Map<string, number>();
  await fc.assert(
    fc.asyncProperty(program, fc.integer({ min: 1, max: 4 }), async (steps, limit) => {
      const run = model(limit);
      await follow(steps, (task) => build(task, limit), run);
      run.met.forEach((shown) => met.set(shown, (met.get(shown) ?? 0) + 1));
    }),
    { numRuns },
  );
  for (const [shown, share] of Object.entries(cases)) {
    assertCovers(shown, numRuns, met.get(shown) ?? 0, share);
  }
}

test('createLimiter runs the calls in their order, as many as its limit, as its model does', async () => {
  const build = (task: Task, limit: number): Called => {
    const limited = createLimiter(limit);
    return (input, options) => limited((context) => task(input, context), options);
  };
  await judged(RUNS, build, (limit) => new LimiterModel(limit), {
    'left as its task ran': 0.53,
    'left before others of the line': 0.048,
    'left the end of the line': 0.084,
    'a place given up by a task nobody waited for': 0.1,
  });
});

test('latest answers its last call alone, as its model does', async () => {
  await judged(RUNS, latest, () => new LatestModel(), { replaced: 0.7, 'a late answer': 0.74, answered: 0.82 });
});

test('dedupe runs one task for the calls of a key that wait, as its model does', async () => {
  await judged(
    1500,
    (task) => dedupe(task, ({ key }: Input) => key),
    () => new DedupeModel(),
    {
      joined: 0.5,
      'run again beside a task that nobody waits for': 0.1,
      'the first left, others wait': 0.05,
      'one left, others wait': 0.05,
    },
  );
});

test('signal aborted at any moment, from any code that runs, ends every waiting call, and starts nothing', async () => {
  type Play = (happens: (event: string) => void, signal: AbortSignal, clock: Clock) => readonly Promise<unknown>[];
  const wayOf = fc.constantFrom('value' as const, 'throws' as const, 'resolves' as const, 'rejects' as const);
  const plays: Record<string, (ways: readonly Ending['way'][]) => Play> = {};
  const taskOf = (happens: (event: string) => void, ways: readonly Ending['way'][], clock: Clock) => {
    let runs = 0;
    return (): unknown => {
      happens('task');
      const way = ways[runs % ways.length]!;
      runs += 1;
      if (way === 'value') {
        return way;
      }
      if (way === 'throws') {
        throw way;
      }
      return new Promise((resolve, reject) => {
        clock.setTimeout(() => {
          happens('answer');
          (way === 'resolves' ? resolve : reject)(way);
        }, 2);
      });
    };
  };
  const own = new TestClock();
  plays['withTimeout'] = (ways) => (happens, signal, clock) => {
    const task = taskOf(happens, ways, own);
    return [withTimeout(task, 5, { signal, clock }), withTimeout(task, 1, { signal, clock })];
  };
  plays['retry'] = (ways) => (happens, signal, clock) => {
    const retryIf = (): boolean => (happens('retryIf'), true);
    const backoff = (): number => (happens('backoff'), 1);
    return [retry(taskOf(happens, ways, own), { attempts: 4, retryIf, backoff, signal, clock })];
  };
  plays['createLimiter'] = (ways) => (happens, signal) => {
    const limited = createLimiter(1);
    const task = taskOf(happens, ways, own);
    return [1, 2, 3].map(() => limited(task, { signal }));
  };
  plays['latest'] = (ways) => (happens, signal) => {
    const answers = taskOf(happens, ways, own);
    const last = latest((_: number, context) => {
      context.signal.addEventListener('abort', () => happens('told'));
      return answers();
    });
    return [1, 2, 3].map((input) => last(input, { signal }));
  };
  plays['dedupe'] = (ways) => (happens, signal) => {
    const load = dedupe(taskOf(happens, ways, own), (input: number) => (happens('key'), input % 2));
    return [1, 2, 3].map((input) => load(input, { signal }));
  };
  const met = new Map<string, number>();
  const drawn = fc.record({
    name: fc.constantFrom(...Object.keys(plays)),
    ways: fc.array(wayOf, { minLength: 4, maxLength: 4 }),
    abortsAt: fc.integer({ min: 1, max: 9 }),
  });
  await fc.assert(
    fc.asyncProperty(drawn, async ({ name, ways, abortsAt }) => {
      const controller = new AbortController();
      const { signal } = controller;
      const timers = watched(own);
      const events: string[] = [];
      let waiting = -1;
      let made = 0;
      const happens = (event: string): void => {
        if (events.push(event) === abortsAt) {
          met.set(`${name}: ${event}`, (met.get(`${name}: ${event}`) ?? 0) + 1);
          waiting = listeners(signal);
          controller.abort('why');
          assert.equal(listeners(signal), 0);
        }
      };
      const outcomes = plays[name]!(ways)(happens, signal, timers).map((call) => {
        made += 1;
        return outcomeOfPromise(call);
      });
      await own.advance(40);
      const reasons = outcomes.filter((outcome) => {
        const said = outcome();
        assert.notEqual(said.state, 'pending');
        return said.state === 'failed' && said.error === 'why';
      });
      assert.deepEqual([timers.left.size, listeners(signal)], [0, 0]);
      if (waiting === -1) {
        assert.equal(reasons.length, 0);
        return;
      }
      // Those that waited, and those made since, which start nothing.
      assert.ok(reasons.length >= waiting && reasons.length <= made);
      const after = events.slice(abortsAt);
      assert.deepEqual(
        after.filter((event) => event !== 'answer' && event !== 'told'),
        [],
      );
    }),
    { numRuns: 2000 },
  );
  const shares = {
    'withTimeout: task': 0.053,
    'withTimeout: answer': 0.026,
    'retry: task': 0.044,
    'retry: answer': 0.019,
    'retry: retryIf': 0.02,
    'retry: backoff': 0.017,
    'createLimiter: task': 0.078,
    'createLimiter: answer': 0.029,
    'latest: task': 0.054,
    'latest: answer': 0.023,
    'latest: told': 0.053,
    'dedupe: key': 0.061,
    'dedupe: task': 0.056,
    'dedupe: answer': 0.017,
  };
  assert.deepEqual([...met.keys()].sort(), Object.keys(shares).sort());
  for (const [event, share] of Object.entries(shares)) {
    assertCovers(`aborted at ${event}`, 2000, met.get(event) ?? 0, share);
  }
});

test('in any order of the calls and of the answers, no stale result, no task too many and no answer lost', async () => {
  const drawn = fc.record({
    calls: fc.array(fc.record({ key: fc.nat(1), fails: fc.boolean() }), { minLength: 1, maxLength: 8 }),
    limit: fc.integer({ min: 1, max: 3 }),
    scheduler: fc.scheduler(),
  });
  await fc.assert(
    fc.asyncProperty(drawn, async ({ calls, limit, scheduler }) => {
      const wrong: string[] = [];
      let made = 0;
      const running = { limited: 0, keys: [0, 0] };
      const answer = async (id: number): Promise<number> => {
        await scheduler.schedule(Promise.resolve(), `answer ${id}`);
        if (calls[id]!.fails) {
          throw id;
        }
        return id;
      };
      const last = latest(answer);
      const limited = createLimiter(limit);
      const shared = dedupe(
        async (id: number) => {
          const { key } = calls[id]!;
          running.keys[key]! += 1;
          if (running.keys[key]! > 1) {
            wrong.push(`two tasks of the key ${key}`);
          }
          await scheduler.schedule(Promise.resolve(), `shared ${id}`);
          running.keys[key]! -= 1;
          return key;
        },
        (id) => calls[id]!.key,
      );
      const told: Promise<unknown>[] = [];
      const ended = new Map<number, number>();
      const steps = calls.map(({ key }, id) => async (): Promise<void> => {
        made += 1;
        told.push(
          last(id).then(
            (value) => {
              if (value !== id || id !== made - 1) {
                wrong.push(`${value} for the call ${id}, once ${made} are made`);
              }
            },
            (error: unknown) => {
              if (error instanceof DOMException ? id === calls.length - 1 : error !== id || id !== made - 1) {
                wrong.push(`${String(error)} for the call ${id}, once ${made} are made`);
              }
            },
          ),
          limited(async () => {
            running.limited += 1;
            if (running.limited > limit) {
              wrong.push(`${running.limited} tasks at once`);
            }
            await answer(id).finally(() => (running.limited -= 1));
          }).then(
            () => ended.set(id, (ended.get(id) ?? 0) + 1),
            () => ended.set(id, (ended.get(id) ?? 0) + 1),
          ),
          shared(id).then((value) => value === key || wrong.push(`${value} for the key ${key}`)),
        );
      });
      scheduler.scheduleSequence(steps);
      await scheduler.waitIdle();
      await Promise.all(told);
      assert.deepEqual(wrong, []);
      assert.deepEqual(
        [...ended.values()],
        calls.map(() => 1),
      );
    }),
    { numRuns: 150 },
  );
});
