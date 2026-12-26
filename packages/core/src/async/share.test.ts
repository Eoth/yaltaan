// What `share` does beyond `dedupe`, whose tests judge the rest: a task taken out of those that run, and one that runs
// for nobody.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { turn } from '@yaltaan/testing';

import { share, type Shared } from './share.ts';
import { wait, type TaskContext } from './wait.ts';

/** Asks under the name `a` for tasks that end when told to. */
function asked() {
  const running = new Map<unknown, Shared>();
  const started: { readonly signal: AbortSignal; answer(value: unknown): void; fail(error: unknown): void }[] = [];
  const task = ({ signal }: TaskContext): Promise<unknown> =>
    new Promise((answer, fail) => started.push({ signal, answer, fail }));
  const ask = (signal?: AbortSignal): Promise<unknown> =>
    wait({ signal }, (caller) => share(running, 'a', task, caller));
  return { running, started, ask, askForNobody: (): void => share(running, 'a', task) };
}

test('a task taken out of those that run answers its callers and leaves the one that took its name alone', async () => {
  const { running, started, ask } = asked();
  const before = ask();
  running.delete('a');
  const after = ask();
  const second = running.get('a');
  started[0]!.answer('old');
  assert.equal(await before, 'old');
  assert.equal(running.get('a'), second);
  // One that is left, too.
  running.delete('a');
  const controller = new AbortController();
  const left = ask(controller.signal);
  running.delete('a');
  void ask();
  const last = running.get('a');
  controller.abort('left');
  await assert.rejects(left, (error) => error === 'left');
  assert.equal(started[2]!.signal.reason, 'left');
  assert.equal(running.get('a'), last);
  started[1]!.fail('late');
  await assert.rejects(after, (error) => error === 'late');
  started[3]!.answer('new');
  await turn();
  assert.equal(running.size, 0);
});

test('a task that runs for nobody is joined, and its failure is not an unhandled one', async () => {
  const { running, started, ask, askForNobody } = asked();
  askForNobody();
  askForNobody();
  const joined = ask();
  assert.equal(started.length, 1);
  started[0]!.answer('one');
  assert.equal(await joined, 'one');
  askForNobody();
  started[1]!.fail('told to nobody');
  await turn();
  assert.deepEqual([running.size, started.map(({ signal }) => signal.aborted)], [0, [false, false]]);
});
