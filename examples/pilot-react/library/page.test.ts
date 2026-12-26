// After each action the DOM must show the values, state and issues of the catalogue, at their current keys.
// A submission must send exactly what the schema reads from the live form, including its derived values.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fc } from '@yaltaan/testing';
import { stop } from 'esbuild-wasm';

import { complete, interactions, type Action } from '../../pilot/interactions.ts';
import { liveEngine } from '../../pilot/live.ts';
import { askingPause } from '../../pilot/model.ts';
import { openScreen, passTime, sortedLook, type OpenEngine, type Page } from '../../pilot/replay.ts';
import { frenchSupplier, germanSupplier } from '../../pilot/scenarios.ts';
import { libraryPage, reactBundles } from '../bundle.ts';
import { possible } from '../judge.ts';

after(stop);
// Bundled first: what needs Node is told here on the other engines, before the harness, which no bundle carries.
const bundles = await reactBundles(process.cwd(), libraryPage);
// The DOM driver runs in the browser types of bench/pilot.
const { reactHost, play, accept, comparePages, partialDate } = await import(
  new URL('../pages.mts', import.meta.url).href
);
const { pageEngine } = await import(new URL('../../../bench/pilot/pages.ts', import.meta.url).href);
const left = await reactHost(bundles[0]);
const right = await reactHost(bundles[1]);

for (const item of interactions) test('React library interaction: ' + item.name, () => play(left, item));
let typed = 0;
for (const scenario of possible) {
  test('React library acceptance: ' + scenario.name, async () => {
    if (await accept(right, scenario)) typed++;
  });
}
test('only values outside the inputs need a draft', () => {
  assert.deepEqual([interactions.length, possible.length, typed], [114, 264, 241]);
});
test('text, choices and required controls agree with Angular', () => comparePages(left));

const today = interactions[0]!.today;
test('editing a contact commutes with moving it, even when its key looks like a path', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.oneof(fc.string({ minLength: 1, maxLength: 32 }), fc.constantFrom('__proto__', 'a.b', '[0]', 'constructor')),
      fc.boolean(),
      async (key, moveFirst) => {
        const [first, second] = germanSupplier.contacts;
        const draft = complete({
          ...germanSupplier,
          contacts: [
            { ...first, key },
            { ...second, key: key + '!' },
          ],
        });
        const contact = ['contacts', { key }] as const;
        const path = [...contact, 'email'];
        const change: Action[] = [
          { do: 'enter', path, value: second!.email },
          { do: 'leave', path },
        ];
        const move: Action = { do: 'move', path: contact, index: 1 };
        const driver: { open: OpenEngine<Page>; close(): void } = pageEngine(left);
        try {
          const screen = await openScreen(draft, today, driver.open);
          const model = await openScreen(draft, today, liveEngine);
          for (const action of moveFirst ? [move, ...change] : [...change, move]) await screen.act(action);
          for (const action of [...change, move]) await model.act(action);
          assert.deepEqual(screen.engine.holds(), model.engine.holds());
          assert.deepEqual(sortedLook(screen.look()), sortedLook(model.look()));
        } finally {
          driver.close();
        }
      },
    ),
    { numRuns: 20 },
  );
});

test('a date half typed in a blank input blocks Enter even before an input event', () => partialDate(left));

test('closing a page cancels the checks of its company and contacts before the pause ends', async () => {
  const driver: { open: OpenEngine<Page>; close(): void } = pageEngine(left);
  const asked: string[] = [];
  const ask = async (value: string) => {
    asked.push(value);
    return [];
  };
  try {
    await driver.open(complete(frenchSupplier), today, { siren: ask, email: ask }).settle();
  } finally {
    driver.close();
  }
  await Promise.resolve();
  await passTime(askingPause, []);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(asked, []);
});
