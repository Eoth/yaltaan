import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGraph } from '@yaltaan/core/reactive';
import { fc } from '@yaltaan/testing';
import { effectScope } from 'vue';
import { departureBoard } from '../../../examples/recipes/departure-board.ts';

test('a board shows the final platform once per change until the train departs', () => {
  fc.assert(
    fc.property(fc.array(fc.array(fc.integer({ min: 0, max: 12 }))), (batches) => {
      const graph = createGraph();
      const platform = graph.source(0);
      const shown: string[] = [];
      const board = effectScope();
      board.run(() => departureBoard(platform, (label) => shown.push(label)));
      let previous = 0;
      const expected = ['Awaiting platform'];
      for (const writes of batches) {
        graph.batch(() => {
          for (const value of writes) platform.set(value);
        });
        const last = writes.at(-1) ?? previous;
        if (last !== previous) expected.push(last ? `Platform ${last}` : 'Awaiting platform');
        previous = last;
      }
      board.stop();
      platform.set(13);
      assert.deepEqual(shown, expected);
    }),
    { examples: [[[[1, 2], [], [3, 2], [0]]]] },
  );
});
