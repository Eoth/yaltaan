import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fc } from '@yaltaan/testing';
import { complete, interactions } from '../pilot/interactions.ts';
import { liveEngine } from '../pilot/live.ts';
import { askingPause, type PilotPath } from '../pilot/model.ts';
import { openScreen, passTime, replay, sortedLook } from '../pilot/replay.ts';
import { frenchSupplier, germanSupplier } from '../pilot/scenarios.ts';
import { derive, type Supplier } from './application.ts';
import { engine } from './engine.ts';
import { answer, judge, possible } from './judge.ts';

for (const item of interactions)
  test('interaction on TanStack: ' + item.name, async () => {
    let form: ReturnType<typeof engine> | undefined;
    try {
      assert.deepEqual(await replay(item, (...args) => (form = engine(...args))), []);
    } finally {
      form?.close();
    }
  });

function at(values: unknown, path: PilotPath): unknown {
  return path.reduce<unknown>(
    (current, key) =>
      typeof key === 'object'
        ? (current as { key: string }[]).find((item) => item.key === key.key)
        : (current as Record<string, unknown>)[key],
    values,
  );
}

for (const scenario of possible)
  test('acceptance on TanStack: ' + scenario.name, async () => {
    const form = engine(complete(scenario.values), scenario.today, { siren: async () => [] });
    try {
      await passTime(askingPause, [form]);
      const sent: unknown[] = [];
      if (form.submit((value) => sent.push(value))) form.place!(answer(scenario));
      judge(scenario, form.issues(), sent);
      const derived = derive(form.holds() as Supplier);
      for (const { path, value, derivation } of scenario.derived)
        assert.deepEqual(at(derived, path), value, derivation);
    } finally {
      form.close();
    }
  });

test('closing cancels both a pause and a request, even if the server still answers', async () => {
  const signals: AbortSignal[] = [];
  let answer!: () => void;
  const response = new Promise<never[]>((resolve) => {
    answer = () => resolve([]);
  });
  const open = () =>
    engine(complete(frenchSupplier), interactions[0]!.today, {
      siren(_, signal) {
        signals.push(signal);
        return response;
      },
    });
  const early = open();
  early.close();
  await passTime(askingPause, [early]);
  assert.equal(signals.length, 0);
  const waiting = open();
  await passTime(askingPause, [waiting]);
  assert.equal(signals.length, 1);
  assert.equal(signals[0]!.aborted, false);
  waiting.close();
  assert.equal(signals[0]!.aborted, true);
  answer();
  await waiting.settle();
});

test('a contact keeps its state by key, including a key that looks like a field name', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.oneof(fc.string({ minLength: 1, maxLength: 32 }), fc.constantFrom('__proto__', 'a.b', '[0]', 'constructor')),
      fc.array(fc.constantFrom('move', 'leave', 'change', 'reset', 'submit', 'discard'), {
        minLength: 2,
        maxLength: 15,
      }),
      async (key, actions) => {
        const draft = complete(germanSupplier) as unknown as Supplier;
        const first = { ...draft.contacts[0]!, key };
        const contacts = [first, { ...first, key: key + '!', email: 'second@example.org', primary: false }];
        const email: PilotPath = ['contacts', { key }, 'email'];
        const values = { ...draft, contacts };
        const today = interactions[0]!.today;
        const reference = await openScreen(values, today, liveEngine);
        const native = await openScreen(values, today, engine);
        try {
          for (const action of actions) {
            const move =
              action === 'move'
                ? ({
                    do: action,
                    path: email.slice(0, -1),
                    index: (native.values() as Supplier).contacts[0]!.key === key ? 1 : 0,
                  } as const)
                : action === 'change' || action === 'reset'
                  ? ({
                      do: 'enter',
                      path: email,
                      value: action === 'reset' ? first.email : 'second@example.org',
                    } as const)
                  : action === 'leave'
                    ? ({ do: action, path: email } as const)
                    : ({ do: action } as const);
            await reference.act(move);
            await native.act(move);
            assert.deepEqual(native.engine.holds(), reference.engine.holds());
            assert.deepEqual(sortedLook(native.look()), sortedLook(reference.look()));
          }
        } finally {
          native.engine.close();
        }
      },
    ),
    { numRuns: 60 },
  );
});
