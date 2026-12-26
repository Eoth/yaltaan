// The cost of each export of the bridge grows as its `@complexity` says: the works of bench/scales.ts, which
// scripts/check-scales.ts holds to the tags, one for each size of each expression, all linear in it.
import { test } from 'node:test';

import { assertScales } from '@yaltaan/testing';

import { FROM } from '../../../bench/perf/scale.ts';
import scales from '../bench/scales.ts';

// A quarter of the sizes the check counts at. From 128 to 1,024, what a run leaves no longer dies young under Node 22:
// the time its collector takes brings the ratio of a linear cost to 16, and to 7 at these sizes.
const SMALL = FROM / 4;

for (const [growth, work] of Object.entries(scales.works)) {
  test(growth, () => {
    assertScales(growth, work(SMALL), work(8 * SMALL), { expected: 8, refused: 64 });
  });
}
