import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

import { apart, enter, leave, type Place } from './line.ts';

interface Named extends Place<Named> {
  readonly name: number;
}

const NAMES = 6;

/** The names from one end of the line to the other, no more of them than there are. */
function read(end: Named, next: 'before' | 'after'): number[] {
  const names: number[] = [];
  for (let place = end[next]; place !== end && names.length <= NAMES; place = place[next]) {
    names.push(place.name);
  }
  return names;
}

test('a line holds those who entered and have not left, in their order, from either end', () => {
  fc.assert(
    fc.property(fc.array(fc.nat(NAMES - 1), { size: 'max', maxLength: 30 }), (moves) => {
      const end = apart({ name: -1 } as Named);
      const places = Array.from({ length: NAMES }, (_, name) => apart({ name } as Named));
      let held: number[] = [];
      for (const name of moves) {
        const place = places[name]!;
        if (held.includes(name)) {
          leave(place);
          assert.ok(place.before === place && place.after === place, 'a place that is left holds no other one');
          held = held.filter((other) => other !== name);
        } else {
          enter(end, place);
          held.push(name);
        }
        assert.deepEqual(read(end, 'after'), held);
        assert.deepEqual(read(end, 'before'), held.toReversed());
      }
    }),
  );
});
