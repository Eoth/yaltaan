// The cost of each export of the bridge grows as its `@complexity` says: the works of bench/scales.ts, which
// scripts/check-scales.ts holds to the tags, one for each size of each expression, all linear in it.
import { test } from 'node:test';

import { assertScales } from '@yaltaan/testing';

import scales from '../bench/scales.ts';

const FROM = 128;

for (const [growth, work] of Object.entries(scales.works)) {
  test(growth, () => {
    assertScales(growth, work(FROM), work(8 * FROM), { expected: 8, refused: 64 });
  });
}
