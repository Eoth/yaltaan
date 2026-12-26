import 'temporal-polyfill/global';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readAppointment, saveAppointment, timesOf } from './keep-appointment.ts';

const kept = {
  patient: 'Ada',
  at: Temporal.ZonedDateTime.from('2025-11-05T09:00:00-06:00[America/Winnipeg]'),
  lasts: Temporal.Duration.from({ minutes: 90 }),
};

test('an appointment comes back from storage with its hour, its zone and the length written', () => {
  const saved = saveAppointment(kept);
  assert.deepEqual(saved, {
    ok: true,
    value: {
      patient: 'Ada',
      at: '2025-11-05T09:00:00-06:00[America/Winnipeg][u-ca=iso8601]',
      lasts: '0,0,0,0,0,90,0,0,0,0',
    },
  });
  const read = readAppointment(saved.ok && JSON.parse(JSON.stringify(saved.value)));
  assert.ok(read.ok && read.value.at.equals(kept.at) && read.value.lasts.minutes === 90);
});

test('once the rules of its zone have changed, the hour is asked and not moved', () => {
  // What a machine whose rules kept summer time that day would have saved.
  const at = '2025-11-05T09:00:00-05:00[America/Winnipeg][u-ca=iso8601]';
  assert.deepEqual(readAppointment({ patient: 'Ada', at, lasts: '0,0,0,0,0,90,0,0,0,0' }), {
    ok: false,
    error: [{ code: 'schema.refinement', path: ['at'] }],
  });
  const { clock, instant } = timesOf(at);
  assert.equal(clock.toString(), '2025-11-05T09:00:00-06:00[America/Winnipeg]');
  assert.equal(instant.toString(), '2025-11-05T08:00:00-06:00[America/Winnipeg]');
  assert.ok(saveAppointment({ ...kept, at: clock }).ok);
});
