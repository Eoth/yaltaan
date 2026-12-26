// The questions asked of the engine, judged by what it does and by the name it gives itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isStackOverflow, isV8 } from './engine.ts';

test('the error of a stack that runs out is told from the others', () => {
  const endless = (): number => endless() + 1;
  assert.throws(endless, isStackOverflow);
  for (const other of [new Error('InternalError'), new TypeError('x'), { name: 'InternalError' }, undefined]) {
    assert.equal(isStackOverflow(other), false);
  }
});

test('V8 is told as the engine names itself', () => {
  assert.equal(isV8, /Node\.js|Deno|Chrome/.test(navigator.userAgent), navigator.userAgent);
});
