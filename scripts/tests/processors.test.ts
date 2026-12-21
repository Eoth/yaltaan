// Which processor a measure is pinned to, on lists as Linux writes them, then by the command itself, run where its
// caller allows one processor alone: numbers it by its place on the machine, not by how many are allowed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

import { allowedProcessors, processorToPin, readList } from '../lib/processors.ts';

test('a list of processors is read as Linux writes it', () => {
  assert.deepEqual(readList('0-3,8\n'), [0, 1, 2, 3, 8]);
  assert.deepEqual(readList('\t12-19'), [12, 13, 14, 15, 16, 17, 18, 19]);
  assert.deepEqual(readList('5'), [5]);
  assert.deepEqual(readList('\n'), []);
});

test('a measure goes to the last fast processor allowed, or to the last allowed', () => {
  const fast = readList('0-11');
  assert.equal(processorToPin(fast, readList('0-19')), 11);
  assert.equal(processorToPin(fast, readList('5-19')), 11);
  assert.equal(processorToPin(fast, readList('2-4,12-19')), 4);
  assert.equal(processorToPin(fast, readList('12-19')), 19);
  assert.equal(processorToPin([], readList('0-7')), 7);
  assert.equal(processorToPin(fast, []), undefined);
});

const taskset = spawnSync('taskset', ['-V']).status === 0;

test('the command takes the processor its caller is pinned to, and refuses any other', { skip: !taskset }, () => {
  const last = allowedProcessors().at(-1)!;
  // No scenario has this name: the options are read, and nothing is timed.
  const run = (cpu: number) =>
    spawnSync(
      'taskset',
      ['-c', String(last), process.execPath, 'scripts/perf-time.ts', '--cpu', String(cpu), '^no scenario$'],
      { encoding: 'utf8' },
    );
  assert.doesNotMatch(run(last).stderr, /--cpu needs/);
  assert.match(run(last + 1).stderr, new RegExp(`--cpu needs a logical processor this process may run on: ${last}\\b`));
});
