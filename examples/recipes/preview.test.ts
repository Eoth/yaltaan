import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

import { createPreview } from './preview.ts';

test('when several files are selected together only the last preview appears, in any read order', async () => {
  await fc.assert(
    fc.asyncProperty(fc.scheduler(), fc.array(fc.string(), { minLength: 2, maxLength: 10 }), async (order, files) => {
      const shown: string[] = [];
      const preview = createPreview(
        (file) => order.schedule(Promise.resolve(file)),
        (text) => shown.push(text),
      );
      const done = Promise.allSettled(files.map((file) => preview(file)));
      await order.waitAll();
      const results = await done;
      assert.deepEqual(shown, files.slice(-1));
      assert.equal(results.at(-1)?.status, 'fulfilled');
      for (const result of results.slice(0, -1)) {
        assert.ok(result.status === 'rejected' && result.reason.name === 'AbortError');
      }
    }),
  );
});
