import assert from 'node:assert/strict';

import { interval } from '@yaltaan/temporal';
import { fc } from '@yaltaan/testing';
import { testOnEach } from '@yaltaan/testing/temporal';

import { freeNights, isFree, paymentDue, readStay, type Stay } from './book-room.ts';

const day = (text: string): Temporal.PlainDate => Temporal.PlainDate.from(text);

function stay(arrival: string, departure: string): Stay {
  const read = readStay({ arrival, departure });
  assert.ok(read.ok);
  return read.value;
}

testOnEach('a stay is read from its two fields, each issue on the one to correct', () => {
  const nights = stay('30/12/2026', '02/01/2027');
  assert.deepEqual([String(nights.start), String(nights.end)], ['2026-12-30', '2027-01-02']);
  for (const [arrival, departure, ...issues] of [
    ['30/02/2027', '2027-03-04', 'arrival temporal.invalid_date', 'departure temporal.format_mismatch'],
    ['04/03/2027', '', 'departure temporal.format_mismatch'],
    ['04/03/2027', '04/03/2027', 'departure booking.no_night'],
    ['05/03/2027', '04/03/2027', 'departure booking.no_night'],
  ] as const) {
    const read = readStay({ arrival, departure });
    assert.ok(!read.ok);
    assert.deepEqual(
      read.error.map(({ code, path }) => `${String(path[0])} ${code}`),
      issues,
    );
  }
});

testOnEach('a guest arrives on the day another leaves, and pays five working days before', () => {
  const taken = [stay('01/07/2027', '08/07/2027'), stay('12/07/2027', '15/07/2027')];
  assert.ok(isFree(stay('08/07/2027', '12/07/2027'), taken));
  assert.ok(!isFree(stay('07/07/2027', '09/07/2027'), taken));
  const season = interval(day('2027-07-01'), day('2027-08-01'));
  assert.ok(season.ok);
  const free = freeNights(season.value, taken);
  assert.ok(free.ok);
  assert.deepEqual(
    free.value.map(({ start, end }) => `${String(start)} ${String(end)}`),
    ['2027-07-08 2027-07-12', '2027-07-15 2027-08-01'],
  );
  // The 14 July is a Wednesday, off for the bank: from Monday 19, back over 16, 15, 13, 12 and 9.
  const due = paymentDue(stay('19/07/2027', '20/07/2027'), { weekend: [6, 7], holidays: [day('2027-07-14')] });
  assert.equal(due.ok && String(due.value), '2027-07-09');
});

testOnEach('the free nights and the nights taken fill the season, and never share one', () => {
  const nights = fc.tuple(fc.nat(59), fc.integer({ min: 1, max: 9 }));
  const first = day('2027-06-01');
  fc.assert(
    fc.property(fc.array(nights, { maxLength: 8 }), (drawn) => {
      const taken = drawn.map(([from, count]) => ({
        start: first.add({ days: from }),
        end: first.add({ days: from + count }),
      }));
      const season = { start: first, end: first.add({ days: 60 }) };
      const free = freeNights(season, taken);
      assert.ok(free.ok);
      for (let night = 0; night < 60; night += 1) {
        const one = { start: first.add({ days: night }), end: first.add({ days: night + 1 }) };
        assert.equal(isFree(one, taken), !isFree(one, free.value));
      }
    }),
    { numRuns: 30 },
  );
});
