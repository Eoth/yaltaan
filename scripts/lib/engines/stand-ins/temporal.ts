// The laws of Temporal on an engine that has none of its own: they run on the polyfill, and the ones for the native
// implementation are skipped by name, for each engine to be asked for the same tests.
import * as given from '../../../../packages/testing/src/temporal.ts';
import { test } from './runner.ts';

export const { IMPLEMENTATIONS, OTHER_IMPLEMENTATION } = given;

export function testOnEach(name: string, check: Parameters<typeof given.testOnEach>[1]): void {
  given.testOnEach(name, check);
  if (!IMPLEMENTATIONS.some(([implementation]) => implementation === 'native')) {
    void test(`${name} (native)`, { skip: 'no Temporal here' });
  }
}
