import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { countMarked } from '../lib/marked-count.ts';
import { valgrindVersion } from '../lib/perf-count.ts';

/** Two counts of a loop that sleeps halfway, when `beside` is true while another thread is at work. */
const counted = (beside: boolean): string => `
  import os from 'node:os';
  import { Worker } from 'node:worker_threads';
  const cell = new Int32Array(new SharedArrayBuffer(4));
  // At work in short turns: valgrind runs one thread at a time, and one that never stops starves the other.
  const turns = \`
    const cell = new Int32Array(new SharedArrayBuffer(4));
    for (;;) { for (let i = 0; i < 5000; i++) Math.random(); Atomics.wait(cell, 0, 0, 20); }
  \`;
  const busy = ${beside} ? new Worker(turns, { eval: true }) : undefined;
  if (busy !== undefined) await new Promise((resolve) => busy.once('online', resolve));
  const loop = () => { for (let i = 0; i < 10000; i++) if (i === 5000) Atomics.wait(cell, 0, 0, 200); };
  loop();
  for (let round = 0; round < 2; round++) { os.getPriority(); loop(); os.getPriority(); }
  process.stdout.write('done');
  process.exit(0);
`;

test('a count holds the thread of its marks alone', { skip: valgrindVersion() === undefined }, async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-marked-test-'));
  try {
    const run = async (beside: boolean): Promise<readonly number[]> => {
      const file = path.join(folder, `${beside ? 'beside' : 'alone'}.mjs`);
      fs.writeFileSync(file, counted(beside));
      const { stdout, counts } = await countMarked(folder, ['--no-opt', '--no-maglev', '--no-sparkplug', file]);
      assert.equal(stdout, 'done');
      assert.equal(counts.length, 2);
      return counts;
    };
    const [alone, beside] = [await run(false), await run(true)];
    const [least, most] = [Math.min(...alone, ...beside), Math.max(...alone, ...beside)];
    assert.ok(least > 10_000, `${least} instructions for 10,000 turns`);
    assert.ok(most < least * 1.05, `alone ${alone.join(' and ')}, beside a thread ${beside.join(' and ')}`);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
