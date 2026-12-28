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

test('a place is taken, and left from anywhere, in as many steps however long the line', () => {
  type Counted = Place<Counted>;
  const steps = (length: number): number[] => {
    let read = 0;
    /** A place that counts how often a neighbour is read from it: a walk along the line reads one for each place. */
    const counted = (): Counted => {
      const held = {} as Counted;
      return apart<Counted>({
        get before() {
          read += 1;
          return held.before;
        },
        set before(place) {
          held.before = place;
        },
        get after() {
          read += 1;
          return held.after;
        },
        set after(place) {
          held.after = place;
        },
      });
    };
    const taken = (move: () => void): number => {
      read = 0;
      move();
      return read;
    };
    const end = counted();
    const places = Array.from({ length }, counted);
    for (const place of places) {
      enter(end, place);
    }
    const late = counted();
    const [first, middle] = [places[0]!, places[length >> 1]!];
    return [() => enter(end, late), () => leave(middle), () => leave(first), () => leave(late)].map(taken);
  };
  assert.deepEqual(steps(4000), steps(4));
});
