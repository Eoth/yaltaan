import assert from 'node:assert/strict';
import { test } from 'node:test';

import { annotationsOf } from '../lib/workspace.ts';

const ON = { GITHUB_ACTIONS: 'true' };

test('a problem annotates the file and the line it names first, on GitHub alone', () => {
  const fault = 'no test catches packages/schema/src/async.ts:142:7 condition: source !== undefined → false';
  const engine = 'webkit, UTC, en-US: packages/core/src/string/latin.test.ts: every letter: 50 % of 2\nlines';
  assert.deepEqual(annotationsOf([fault, engine, 'see https://example.org/page.html, 1.2.3'], ON), [
    `::error file=packages/schema/src/async.ts,line=142::${fault}`,
    '::error file=packages/core/src/string/latin.test.ts::' +
      'webkit, UTC, en-US: packages/core/src/string/latin.test.ts: every letter: 50 %25 of 2%0Alines',
    '::error::see https://example.org/page.html, 1.2.3',
  ]);
  assert.deepEqual(annotationsOf([fault], {}), []);
});

test('ten problems at most, each cut, and read in time whatever they hold', () => {
  const long = annotationsOf(
    Array.from({ length: 12 }, () => 'a/'.repeat(1_000_000)),
    ON,
  );
  assert.deepEqual(
    long.map((line) => line.length),
    Array.from({ length: 10 }, () => 1009),
  );
});
