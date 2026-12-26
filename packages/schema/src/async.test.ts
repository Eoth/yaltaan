import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';

import type { StandardSchemaV1 } from '@standard-schema/spec';
import { assertType, declareAdversarial, fc, TestClock, turn, type Equal } from '@yaltaan/testing';
import { readStandard, standardValidate } from '@yaltaan/testing/schema-judge';
import * as v from 'valibot';

import * as s from './index.ts';

const accepted = async () => true;
const refused = async () => false;
const issue = (...path: (string | number)[]): s.SchemaIssue => ({ code: 'schema.refinement', path });
const same = (reason: unknown) => (error: unknown) => Object.is(error, reason);

test('the synchronous walk shares one context even through trials and reentrant reads', () => {
  const seen: unknown[] = [];
  const child = s.refine(s.string(), (value, context) => {
    seen.push(context);
    return value === context;
  });
  const outer = s.refine(s.array(s.union([child, s.number()])), (_, context) => {
    assert.ok(s.parse(child, 'inner', { context: 'inner' }).ok);
    seen.push(context);
    return true;
  });
  let reads = 0;
  const result = s.parse(outer, ['outer', 'outer'], {
    get context() {
      reads++;
      return 'outer';
    },
  });
  assert.deepEqual(result, { ok: true, value: ['outer', 'outer'] });
  assert.equal(reads, 1);
  assert.deepEqual(s.parse(child, 'outer'), { ok: false, error: [issue()] });
  assert.deepEqual(seen, ['outer', 'outer', 'inner', 'outer', undefined]);
  assert.ok(!(outer['~standard'].validate([]) instanceof Promise));
});

test('only the asynchronous reader takes the final schema and preserves both inferred types', async () => {
  const schema = s.refineAsync(
    s.transform(s.string(), (text) => text.length),
    async (length) => length > 0,
  );
  assertType<Equal<s.InferInput<typeof schema>, string>>();
  assertType<Equal<s.InferOutput<typeof schema>, number>>();
  const standard: StandardSchemaV1<string, number> = schema;
  assert.equal(await standardValidate(standard, 'abc'), 3);
  assert.deepEqual(await s.parseAsync(schema, 'abc'), { ok: true, value: 3 });
  const wrong = () => {
    // @ts-expect-error An asynchronous schema has no synchronous reader.
    s.parse(schema, 'input');
    // @ts-expect-error A synchronous container cannot hold an asynchronous child.
    s.array(schema);
    // @ts-expect-error An asynchronous predicate cannot enter the synchronous walk.
    s.refine(s.number(), accepted);
    // @ts-expect-error A predicate checks the output type.
    s.refineAsync(s.number(), async (text: string) => text.length > 0);
  };
  assert.throws(wrong, TypeError);
});

test('local failures keep their issues and never reach a remote check', async () => {
  const local = s.object({ a: s.string(), b: s.refine(s.number(), () => false) });
  let calls = 0;
  const schema = s.refineAsync(local, async () => ++calls > 0);
  for (const abortEarly of [false, true]) {
    const input = Object.freeze({ a: 2, b: 3 });
    assert.deepEqual(await s.parseAsync(schema, input, { abortEarly }), s.parse(local, input, { abortEarly }));
  }
  assert.equal(calls, 0);
});

test('the awaited Standard Schema answer agrees with a valibot pipeline', async () => {
  const check = async (value: string) => value.length > 1;
  const ours = s.refineAsync(s.string(), check);
  const theirs = v.pipeAsync(v.string(), v.checkAsync(check));
  await fc.assert(
    fc.asyncProperty(fc.oneof(fc.string(), fc.integer()), async (input) => {
      const actual = ours['~standard'].validate(input);
      assert.ok(actual instanceof Promise);
      const result = await actual;
      const expected = await theirs['~standard'].validate(input);
      const verdict = (schema: StandardSchemaV1, result: StandardSchemaV1.Result<unknown>) =>
        readStandard({ '~standard': { ...schema['~standard'], validate: () => result } }, input);
      assert.deepEqual(verdict(ours, result), verdict(theirs, expected));
      assert.deepEqual(await ours['~standard'].validate(input, { libraryOptions: {} }), result);
      if (result.issues) {
        const message = typeof input === 'string' ? 'schema.refinement' : 'schema.invalid_type';
        assert.deepEqual(result.issues, [{ message }]);
      }
    }),
  );
});

test('every schedule gives the sequential filter of failures in declaration order', async () => {
  const answers = fc.array(fc.boolean(), { minLength: 1, maxLength: 12 });
  await fc.assert(
    fc.asyncProperty(fc.scheduler(), answers, fc.integer({ min: 1, max: 8 }), async (scheduler, flags, limit) => {
      for (const abortEarly of [false, true]) {
        const starts: number[] = [];
        let active = 0;
        let peak = 0;
        const checks = flags.map((ok, index) => ({
          path: ['items', index],
          test: async () => {
            starts.push(index);
            peak = Math.max(peak, ++active);
            await scheduler.schedule(Promise.resolve(), String(index));
            active--;
            return ok;
          },
        }));
        const schema = s.refineAsync(s.string(), checks);
        const pending = s.parseAsync(schema, '', { concurrency: limit, abortEarly });
        await scheduler.waitIdle();
        const failures = flags.flatMap((ok, i) => (ok ? [] : [issue('items', i)]));
        const error = abortEarly ? failures.slice(0, 1) : failures;
        assert.deepEqual(await pending, error.length ? { ok: false, error } : { ok: true, value: '' });
        const count = abortEarly && failures.length ? flags.indexOf(false) + 1 : flags.length;
        assert.deepEqual(
          starts,
          Array.from({ length: count }, (_, i) => i),
        );
        assert.equal(peak, abortEarly ? 1 : Math.min(flags.length, limit));
        assert.equal(active, 0);
      }
    }),
  );
});

test('overlapping reads each send their own context and the same decoded output to every check', async () => {
  const seen: unknown[] = [];
  const local = s.object({ id: s.refine(s.string(), (id, context) => id === context) });
  const schema = s.refineAsync(local, [
    {
      test: async (value) => {
        seen.push(value);
        await turn();
        return true;
      },
    },
    { test: async (value, { context }) => seen.includes(value) && value.id === context },
  ]);
  await Promise.all(
    ['a', 'b'].map(async (id) => {
      let calls = 0;
      const result = await s.parseAsync(
        schema,
        { id, ignored: true },
        {
          get context() {
            calls++;
            return id;
          },
        },
      );
      assert.deepEqual(result, { ok: true, value: { id } });
      assert.equal(calls, 1);
    }),
  );
});

// Only own options count. A read with an omitted option must behave as if its default had been supplied.
test('Standard Schema and empty options never borrow a context from Object.prototype', async () => {
  const local = s.refine(s.string(), (_, context) => context === 'admin');
  const remote = s.refineAsync(s.string(), async (_, { context }) => context === 'admin');
  const previous = Object.getOwnPropertyDescriptor(Object.prototype, 'context');
  Object.defineProperty(Object.prototype, 'context', { value: 'admin', configurable: true });
  let result, standard;
  try {
    result = s.parse(local, 'x', {});
    standard = remote['~standard'].validate('x');
  } finally {
    if (previous) Object.defineProperty(Object.prototype, 'context', previous);
    else Reflect.deleteProperty(Object.prototype, 'context');
  }
  assert.deepEqual(await standard, { issues: [{ message: 'schema.refinement' }] });
  assert.deepEqual(result, { ok: false, error: [issue()] });
});

const readOptions = [
  'maxKeys',
  'maxIssues',
  'maxDepth',
  'maxElements',
  'abortEarly',
  'context',
  'signal',
  'timeout',
  'clock',
  'concurrency',
] as const;
assertType<Equal<(typeof readOptions)[number], keyof s.ParseAsyncOptions>>();

test('each read ignores every inherited option, including accessors', async () => {
  const local = s.array(s.number());
  const check = { test: refused };
  Object.setPrototypeOf(check, { path: ['inherited'] });
  const remote = s.refineAsync(s.string(), [check]);
  for (const key of readOptions) {
    const prototype = Object.defineProperty({}, key, { get: () => assert.fail(key) });
    const options = Object.create(prototype) as s.ParseAsyncOptions;
    assert.deepEqual(s.parse(local, ['', ''], options), s.parse(local, ['', '']));
    if (key === 'clock') Object.defineProperty(options, 'timeout', { value: 5 });
    await new TestClock().asGlobal(async () => {
      assert.deepEqual(await s.parseAsync(remote, '', options), { ok: false, error: [issue()] });
    });
  }
});

test('omitting each option preserves the other limits and defaults to one outstanding check', async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 2, max: 6 }), fc.boolean(), async (width, early) => {
      for (const omit of [undefined, ...readOptions]) {
        const clock = new TestClock();
        const controller = new AbortController();
        const context = {};
        const { signal } = controller;
        const options = {
          maxKeys: 1,
          maxDepth: 1,
          maxElements: 1,
          maxIssues: 1,
          clock,
          signal,
          concurrency: width,
          timeout: 5,
          context,
          abortEarly: early,
        };
        if (omit) Reflect.deleteProperty(options, omit);
        const running: AbortSignal[] = [];
        const checks = Array.from({ length: width }, () => ({
          test: (_: string, task: { signal: AbortSignal; context: unknown }) => {
            assert.equal(task.context, omit === 'context' ? undefined : context);
            running.push(task.signal);
            return new Promise<boolean>(() => {});
          },
        }));
        const run = async () => {
          const pending = s.parseAsync(s.refineAsync(s.string(), checks), '', options);
          assert.equal(running.length, omit === 'concurrency' || (early && omit !== 'abortEarly') ? 1 : width);
          assert.equal(clock.waiting, omit === 'timeout' ? 0 : 1);
          clock.tick(5);
          if (omit === 'timeout') {
            assert.ok(running.every((signal) => !signal.aborted));
            controller.abort('stop');
          }
          const reason = running[0]!.reason;
          if (omit === 'timeout') assert.equal(reason, 'stop');
          else assert.ok(reason instanceof DOMException && reason.name === 'TimeoutError');
          assert.ok(running.every((signal) => signal.aborted && signal.reason === reason));
          await assert.rejects(Promise.race([pending, turn()]), same(reason));
          assert.equal(clock.waiting, 0);
        };
        if (omit === 'clock') await clock.asGlobal(run);
        else await run();
      }
    }),
  );
});

test('dispatching an abort event cannot change a verdict', async () => {
  const schema = s.refineAsync(s.string(), refused);
  for (const deadline of [{}, { timeout: 5, clock: new TestClock() }]) {
    const { signal } = new AbortController();
    const result = s.parseAsync(schema, 'x', { ...deadline, signal });
    signal.dispatchEvent(new Event('abort'));
    assert.equal(signal.aborted, false);
    assert.deepEqual(await result, { ok: false, error: [issue()] });
  }
});

test('an earlier listener cannot keep a pending check or its timer alive', async () => {
  for (const timed of [false, true]) {
    const clock = new TestClock();
    const controller = new AbortController();
    const { signal } = controller;
    signal.addEventListener('abort', (event) => event.stopImmediatePropagation());
    const given: AbortSignal[] = [];
    const schema = s.refineAsync(s.string(), (_, task) => {
      given.push(task.signal);
      return new Promise<boolean>(() => {});
    });
    const result = s.parseAsync(schema, 'x', timed ? { signal, timeout: 5, clock } : { signal });
    controller.abort('stop');
    await assert.rejects(Promise.race([result, turn()]), same('stop'));
    assert.equal(given[0]?.reason, 'stop');
    assert.equal(clock.waiting, 0);
  }
});

test('only an AbortSignal can supply an abort reason', async (t) => {
  const schema = s.refineAsync(s.string(), accepted);
  for (const signal of [
    { aborted: true, reason: 'x' },
    { aborted: true },
    { aborted: false, throwIfAborted() {} },
    {
      get aborted() {
        return assert.fail('read before validation');
      },
    },
  ]) {
    await assert.rejects(s.parseAsync(schema, 'x', { signal: signal as never }), TypeError);
  }
  // Node 24.22 refuses a lookalike in `any` itself, Node 22 takes it.
  t.mock.method(AbortSignal, 'any', () => new AbortController().signal);
  await assert.rejects(s.parseAsync(schema, 'x', { signal: { aborted: false } as never }), TypeError);
});

// An unexpired deadline cannot change which event wins. Its timer records when the answer was accepted.
test('aborting at each microtask gives the same answer with and without a deadline', async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 0, max: 3 }), async (waits) => {
      for (const kind of ['local', 'accepted', 'refused', 'rejected']) {
        const schema = s.refineAsync(s.string(), async () => {
          for (let i = 0; i < waits; i++) await Promise.resolve();
          if (kind === 'rejected') throw 'failure';
          return kind === 'accepted';
        });
        const input = kind === 'local' ? 1 : 'x';
        for (let at = -1; ; at++) {
          assert.ok(at < 64, 'the read must settle');
          const controller = new AbortController();
          const { signal } = controller;
          if (at < 0) controller.abort('stop');
          const clock = new TestClock();
          const answers = Promise.allSettled([
            s.parseAsync(schema, input),
            s.parseAsync(schema, input, { timeout: 5, clock: new TestClock() }),
            s.parseAsync(schema, input, { signal }),
            s.parseAsync(schema, input, { signal, timeout: 5, clock }),
          ]);
          for (let i = 0; i < at; i++) await Promise.resolve();
          if (at === 0) assert.equal(clock.waiting, 1);
          const pending = clock.waiting === 1;
          controller.abort('stop');
          const [plain, timed, stopped, both] = await answers;
          assert.deepEqual(timed, plain);
          const expected = at < 0 || pending ? { status: 'rejected', reason: 'stop' } : plain;
          assert.deepEqual(stopped, expected, `${kind} at ${at}`);
          assert.deepEqual(both, expected);
          assert.equal(clock.waiting, 0);
          if (at >= 0 && !pending) break;
        }
      }
    }),
    { numRuns: 8 },
  );
});

test('abort before, during or after a check stops pending work and starts nothing else', async () => {
  for (const at of ['before', 'local', 'inside', 'waiting', 'resolved']) {
    const controller = new AbortController();
    const reason = { at };
    const stop = () => controller.abort(reason);
    const signals: AbortSignal[] = [];
    let reads = 0;
    let resolve!: (value: boolean) => void;
    let reject!: (error: unknown) => void;
    const pending = new Promise<boolean>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    const check = {
      test: (_: string, { signal }: { signal: AbortSignal }) => {
        signals.push(signal);
        if (at === 'inside') stop();
        return pending;
      },
    };
    const schema = s.refineAsync(
      s.refine(s.string(), () => {
        reads++;
        if (at === 'local') stop();
        return true;
      }),
      [check, check, check],
    );
    if (at === 'before') stop();
    const result = s.parseAsync(schema, '', { signal: controller.signal, concurrency: 2 });
    if (at === 'resolved') resolve(true);
    stop();
    await assert.rejects(result, same(reason));
    assert.equal(reads, at === 'before' ? 0 : 1);
    assert.equal(signals.length, at === 'before' || at === 'local' ? 0 : at === 'inside' ? 1 : 2);
    assert.equal(new Set(signals).size, signals.length);
    for (const signal of signals) {
      assert.ok(signal.aborted);
      assert.equal(signal.reason, reason);
    }
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
    if (signals.length) reject('late');
  }
  const controller = new AbortController();
  const given: AbortSignal[] = [];
  const schema = s.refineAsync(s.string(), async (_, { signal }) => {
    given.push(signal);
    return true;
  });
  await s.parseAsync(schema, '', { signal: controller.signal });
  controller.abort();
  assert.equal(given[0]?.aborted, false);
});

test('an abort from application code takes precedence over its return or throw', async () => {
  for (const at of ['timeout', 'context', 'local']) {
    const controller = new AbortController();
    const interrupt = (): never => {
      controller.abort(at);
      throw new Error('later');
    };
    const schema = s.refineAsync(s.refine(s.string(), interrupt), accepted);
    await assert.rejects(
      s.parseAsync(schema, 'x', {
        signal: controller.signal,
        get timeout() {
          return at === 'timeout' ? interrupt() : 5;
        },
        clock: new TestClock(),
        get context() {
          return at === 'context' ? interrupt() : undefined;
        },
      }),
      same(at),
    );
  }
});

test('a rejection or throw escapes unchanged at its position and cancels outstanding checks', async () => {
  for (const reason of [null, new Error(), false]) {
    for (const test of [
      () => Promise.reject(reason),
      () => {
        throw reason;
      },
    ]) {
      const schema = s.refineAsync(s.string(), test);
      await assert.rejects(s.parseAsync(schema, ''), same(reason));
      await assert.rejects(schema['~standard'].validate(''), same(reason));
    }
  }
  const given: AbortSignal[] = [];
  let started = 0;
  const schema = s.refineAsync(s.number(), [
    {
      test: async () => {
        await turn();
        throw 1;
      },
    },
    {
      test: async () => {
        throw 2;
      },
    },
    {
      test: (_, { signal }) => {
        given.push(signal);
        return new Promise<boolean>(() => {});
      },
    },
    {
      test: async () => {
        started++;
        return true;
      },
    },
  ]);
  await assert.rejects(s.parseAsync(schema, 0, { concurrency: 3 }), same(1));
  assert.equal(given[0]?.reason, 1);
  assert.equal(started, 0);
});

test('a deadline covers the entire read and releases its timer on earlier completion', async () => {
  const clock = new TestClock();
  const given: AbortSignal[] = [];
  const schema = s.refineAsync(s.number(), [
    {
      test: async () => {
        clock.tick(3);
        return true;
      },
    },
    {
      test: (_, { signal }) => {
        given.push(signal);
        return new Promise<boolean>(() => {});
      },
    },
  ]);
  const result = s.parseAsync(schema, 1, { timeout: 5, clock });
  await turn();
  assert.equal(clock.waiting, 1);
  clock.tick(2);
  await assert.rejects(result, (error) => error === given[0]?.reason && given[0]?.reason.name === 'TimeoutError');
  assert.equal(clock.waiting, 0);
  await s.parseAsync(s.refineAsync(s.string(), accepted), '', { timeout: 5, clock });
  assert.equal(clock.waiting, 0);
});

test('the declaration snapshots its paths and functions and refuses invalid or oversized lists', async () => {
  const path = ['x'];
  const checks = [{ test: refused, path }];
  const schema = s.refineAsync(s.string(), checks);
  checks[0]!.test = accepted;
  checks.push({ test: refused, path });
  path.push('y');
  assert.deepEqual(await s.parseAsync(schema, ''), { ok: false, error: [issue('x')] });
  assert.deepEqual(await schema['~standard'].validate(''), { issues: [{ message: 'schema.refinement', path: ['x'] }] });
  for (const bad of [
    null,
    [],
    [{}],
    [null],
    Array(1),
    [{ test: accepted, path: [true] }],
    [{ test: refused, path: 0 }],
  ])
    assert.throws(() => s.refineAsync(s.string(), bad as never), TypeError);
  const many = Array.from({ length: 1000 }, () => ({ test: refused }));
  const full = await s.parseAsync(s.refineAsync(s.string(), many), '');
  assert.ok(!full.ok && full.error.length === 1000);
  assert.throws(() => s.refineAsync(s.string(), [...many, ...many.slice(0, 1)]), RangeError);
  assert.throws(() => s.refineAsync(null as never, accepted), TypeError);
  await assert.rejects(
    s.parseAsync(
      s.refineAsync(s.string(), async () => 1 as never),
      '',
    ),
    TypeError,
  );
  for (const abortEarly of [false, true])
    await assert.rejects(s.parseAsync(schema, '', { abortEarly, concurrency: 0 }), RangeError);
  await assert.rejects(s.parseAsync(schema, '', { timeout: -1 }), RangeError);
  await assert.rejects(s.parseAsync(schema, '', { signal: {} as never }), TypeError);
  await assert.rejects(s.parseAsync(schema, null, { signal: {} as never }), TypeError);
  for (const length of [-1, NaN, 0.5]) {
    const broken = new Proxy(checks, { get: (target, key) => (key === 'length' ? length : Reflect.get(target, key)) });
    assert.throws(() => s.refineAsync(s.string(), broken), TypeError);
    const parts = new Proxy(path, { get: (target, key) => (key === 'length' ? length : Reflect.get(target, key)) });
    assert.throws(() => s.refineAsync(s.string(), [{ test: refused, path: parts }]), TypeError);
  }
});

for (const name of ['refineAsync', 'parseAsync']) {
  const given = async (context: unknown) => {
    const schema = s.refineAsync(s.number(), async (_, options) => Object.is(context, options.context));
    assert.deepEqual(await s.parseAsync(schema, 0, { context }), { ok: true, value: 0 });
  };
  declareAdversarial('@yaltaan/schema', name, {
    boundary: given,
    unicode: given,
    structures: given,
    hostile: given,
    callbacks: async (callback) => {
      let calls = 0;
      let threw: { reason: unknown } | undefined;
      const schema = s.refineAsync(s.number(), async () => {
        calls++;
        try {
          callback(0, 0, []);
        } catch (reason) {
          threw = { reason };
          throw reason;
        }
        return true;
      });
      const [result] = await Promise.allSettled([s.parseAsync(schema, 0)]);
      assert.equal(calls, 1);
      if (threw) assert.ok(result.status === 'rejected' && result.reason === threw.reason);
      else assert.deepEqual(result, { status: 'fulfilled', value: { ok: true, value: 0 } });
    },
    async: async ({ signal, concurrency }) => {
      const schema = s.refineAsync(s.string(), accepted);
      const result = s.parseAsync(schema, '', { signal, concurrency });
      if (signal.aborted) await assert.rejects(result, same(signal.reason));
      else if (!Number.isSafeInteger(concurrency) || concurrency < 1) await assert.rejects(result, RangeError);
      else {
        try {
          assert.deepEqual(await result, { ok: true, value: '' });
        } catch (error) {
          assert.ok(signal.aborted && error === signal.reason);
        }
      }
      assert.equal(getEventListeners(signal, 'abort').length, 0);
    },
  });
}

test('remote failures use the same inclusive issue limit as a local walk', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.boolean(), { minLength: 1, maxLength: 12 }),
      fc.nat(6),
      fc.boolean(),
      fc.integer({ min: 1, max: 4 }),
      async (answers, maxIssues, abortEarly, concurrency) => {
        const starts: number[] = [];
        const schema = s.refineAsync(
          s.string(),
          answers.map((answer, i) => ({
            path: [i],
            test: async () => {
              starts.push(i);
              return answer;
            },
          })),
        );
        const failures = answers.flatMap((ok, i) => (ok ? [] : [i]));
        const firstExcess = failures[abortEarly ? 0 : maxIssues];
        const error: s.SchemaIssue[] = failures
          .slice(0, abortEarly ? Math.min(1, maxIssues) : maxIssues)
          .map((i) => issue(i));
        if (firstExcess !== undefined && (!abortEarly || !maxIssues)) {
          error.push({ code: 'schema.too_many_issues', path: [], params: { maximum: maxIssues } });
        }
        const result = await s.parseAsync(schema, '', { maxIssues, abortEarly, concurrency });
        assert.deepEqual(result, error.length ? { ok: false, error } : { ok: true, value: '' });
        if (concurrency === 1 || abortEarly || maxIssues === 0) {
          assert.equal(starts.length, firstExcess === undefined ? answers.length : firstExcess + 1);
        }
      },
    ),
  );
});

test('local defaults and migrations share limits and context before any remote check', async () => {
  const first = s.object({ version: s.literal(1), name: s.withDefault(s.string(), 'Ada') });
  const last = s.object({ version: s.literal(2), names: s.withDefault(s.array(s.string()), ['Ada']) });
  const draft = s.versioned(
    {
      1: s.refine(first, ({ name }, context) => name === context),
      2: s.refine(last, ({ names }, context) => names[0] === context),
    },
    { 1: () => ({ version: 2 }) },
  );
  const local = s.object({ draft: s.withDefault(draft, { version: 1 }) });
  let calls = 0;
  const remote = s.refineAsync(local, async ({ draft }, { context }) => {
    calls++;
    return draft.names[0] === context;
  });
  const context = 'Ada';
  for (const input of [{}, { draft: undefined }, { draft: { version: 1, name: undefined } }]) {
    assert.deepEqual(await s.parseAsync(remote, input, { context }), {
      ok: true,
      value: { draft: { version: 2, names: [context] } },
    });
  }
  for (const limits of [{ maxDepth: 1 }, { maxKeys: 1 }, { maxElements: 0 }, { maxIssues: 0, context: null }]) {
    const options = { context, ...limits };
    const expected = s.parse(local, {}, options);
    assert.ok(!expected.ok);
    assert.deepEqual(await s.parseAsync(remote, {}, options), expected);
  }
  const input = Object.defineProperty({}, 'draft', {
    get() {
      throw null;
    },
  });
  assert.deepEqual(await s.parseAsync(remote, input), s.parse(local, input));
  assert.deepEqual(await remote['~standard'].validate(input), local['~standard'].validate(input));
  for (const key of ['maxDepth', 'maxKeys', 'maxElements', 'maxIssues']) {
    await assert.rejects(s.parseAsync(remote, {}, { [key]: -1 }), TypeError);
  }
  assert.equal(calls, 3);
});

test('the first excess cancels unfinished checks without waiting for them', async () => {
  const running: AbortSignal[] = [];
  const schema = s.refineAsync(s.string(), [
    { test: refused, path: ['a'] },
    { test: refused, path: ['b'] },
    {
      test: (_, { signal }) => {
        running.push(signal);
        return new Promise<boolean>(() => {});
      },
    },
  ]);
  const result = s.parseAsync(schema, 'x', { maxIssues: 1, concurrency: 3 });
  assert.deepEqual(await Promise.race([result, turn()]), {
    ok: false,
    error: [issue('a'), { code: 'schema.too_many_issues', path: [], params: { maximum: 1 } }],
  });
  assert.equal(running.length, 1);
  assert.ok(running[0]!.aborted);
});

test('defaults on either side of a migration obey the same element limit before remote checks', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(fc.integer(), { maxLength: 12 }), fc.nat(12), async (items, maxElements) => {
      const field = s.withDefault(s.array(s.number()), items);
      const old = s.object({ version: s.literal(1), items: field });
      const current = s.object({ version: s.literal(2), values: field });
      const draft = s.versioned({ 1: old, 2: current }, { 1: ({ items }) => ({ version: 2, values: items }) });
      const judge = v.object({ values: v.optional(v.array(v.number()), items) });
      const output = v.parse(judge, {});
      let calls = 0;
      const remote = s.refineAsync(draft, async (value) => {
        calls++;
        assert.deepEqual(value, { version: 2, ...output });
        return true;
      });
      for (const [version, name] of [
        [1, 'items'],
        [2, 'values'],
      ] as const) {
        const expected =
          items.length <= maxElements
            ? { ok: true, value: { version: 2, ...output } }
            : { ok: false, error: [{ code: 'schema.too_large', path: [name], params: { maximum: maxElements } }] };
        for (const input of [{ version }, { version, [name]: undefined }, { version, [name]: items }]) {
          assert.deepEqual(s.parse(draft, input, { maxElements }), expected);
          assert.deepEqual(await s.parseAsync(remote, input, { maxElements }), expected);
        }
      }
      assert.equal(calls, items.length <= maxElements ? 6 : 0);
    }),
  );
});
