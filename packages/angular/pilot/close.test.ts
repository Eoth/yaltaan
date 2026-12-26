import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import { fc } from '@yaltaan/testing';
import { stop } from 'esbuild-wasm';

import { importPage, openPage } from '../../../bench/pilot/pages.ts';
import { bundleBuilt } from '../../../bench/pilot/report.ts';
import { complete, interactions } from '../../../examples/pilot/interactions.ts';
import { askingPause } from '../../../examples/pilot/model.ts';
import { passTime } from '../../../examples/pilot/replay.ts';
import { frenchSupplier } from '../../../examples/pilot/scenarios.ts';
import { PackageIndex } from '../../../scripts/lib/packages.ts';

after(stop);
const root = process.cwd();
const [bundle] = await bundleBuilt(root, 'library-page', new PackageIndex());
const library = await importPage(root, bundle!.code);

// Node releases a timer and its promise continuations separately. Destruction between them still wins.
test('only checks dispatched before destruction reach the server, with the draft left intact', async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 0, max: 2 * askingPause }), fc.boolean(), async (elapsed, resume) => {
      const asked: AbortSignal[] = [];
      function ask(_: string, signal: AbortSignal): Promise<never> {
        asked.push(signal);
        return new Promise(() => {});
      }
      const page = openPage(library, complete(frenchSupplier), interactions[0]!.today, { siren: ask, email: ask });
      const draft = page.held();
      try {
        mock.timers.tick(elapsed);
        if (resume) await page.settle();
        assert.equal(asked.length, resume && elapsed >= askingPause ? frenchSupplier.contacts.length + 1 : 0);
        assert.ok(asked.every((signal) => !signal.aborted));
      } finally {
        page.destroy();
      }
      assert.equal(page.held(), draft);
      for (const signal of asked) assert.throws(() => signal.throwIfAborted(), { name: 'AbortError' });
      const count = asked.length;
      await passTime(askingPause, []);
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(asked.length, count);
    }),
    {
      numRuns: 20,
      examples: [
        [0, false],
        [askingPause, true],
        [askingPause, false],
      ],
    },
  );
});
