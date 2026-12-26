import assert from 'node:assert/strict';
import test from 'node:test';
import * as s from '@yaltaan/schema';
import { assertType, type Callback, declareAdversarial, type Equal, fc } from '@yaltaan/testing';
import { IMPLEMENTATIONS, testOnEach } from '@yaltaan/testing/temporal';
import { Temporal as EveryCalendar } from 'temporal-polyfill/full/implementation';
import { temporalCodec } from './schema.ts';

const fields = [
  'years',
  'months',
  'weeks',
  'days',
  'hours',
  'minutes',
  'seconds',
  'milliseconds',
  'microseconds',
  'nanoseconds',
] as const;

function roundTrip<T>(schema: s.Codec<string, T>, value: T, wire: string, same: (other: T) => boolean): void {
  const write = s.encode(schema, value);
  assert.deepEqual(write, { ok: true, value: wire });
  assert.ok(write.ok);
  const read = s.decode(schema, JSON.parse(JSON.stringify(write.value)));
  assert.ok(read.ok && same(read.value), wire);
  const standard = schema['~standard'].validate(wire);
  assert.ok(!standard.issues && same(standard.value));
  assert.deepEqual(s.encode(schema, read.value), write);
}

/** The text of a zoned time that starts with its instant. */
const utcOf = (z: Temporal.ZonedDateTime): string => `${z.toInstant().toJSON()}[${z.timeZoneId}][u-ca=${z.calendarId}]`;

/** The time that a text tells, none when Temporal refuses it. */
function tellsOf(T: typeof Temporal, text: string): Temporal.ZonedDateTime | undefined {
  try {
    return T.ZonedDateTime.from(text);
  } catch {
    return undefined;
  }
}

testOnEach('the full range of instants and both clocks of an overlap keep their nanoseconds and zone', (T) => {
  const instant = temporalCodec('Instant', s);
  const zoned = temporalCodec('ZonedDateTime', s);
  const limit = 8640000000000000000000n;
  function check(ns: bigint, zone: string, calendar: string): void {
    const x = T.Instant.fromEpochNanoseconds(ns);
    roundTrip(instant, x, x.toJSON(), (y) => x.equals(y));
    for (const text of [x.toJSON().toLowerCase(), x.toJSON().replace('Z', '+00:00')]) {
      assert.deepEqual(s.decode(instant, text), { ok: false, error: [{ code: 'schema.refinement', path: [] }] });
    }
    const z = new T.ZonedDateTime(ns, zone, calendar);
    // The clock of a zone can be past the range of Temporal, by hours, where the instant is within it.
    const local = z.toString({ calendarName: 'always' });
    const text = tellsOf(T, local) ? local : utcOf(z);
    assert.ok(text === local || Math.abs(Number(ns)) > 8.6399e21);
    roundTrip(zoned, z, text, (y) => z.equals(y) && y.timeZoneId === z.timeZoneId);
  }
  for (const n of [-limit, -1n, 0n, limit]) check(n, 'UTC', 'iso8601');
  for (const hour of ['00', '01'])
    check(T.Instant.from(`2024-10-27T${hour}:30Z`).epochNanoseconds, 'Europe/Paris', 'gregory');
  fc.assert(
    fc.property(
      fc.bigInt({ min: -limit, max: limit }),
      fc.constantFrom('Europe/Paris', '-03:30', 'UTC', 'US/Eastern'),
      (ns, zone) => check(ns, zone, 'iso8601'),
    ),
  );
});

testOnEach('a time that its offset, rounded to a minute, would tell wrong is written from UTC', (T) => {
  const zoned = temporalCodec('ZonedDateTime', s);
  const written = { local: 0, utc: 0 };
  // Four of the eighteen zones whose clock left an offset of seconds by less than its rounding, the last in 1952.
  for (const zone of ['Africa/Ndjamena', 'America/Denver', 'Asia/Baghdad', 'Pacific/Niue', 'Europe/Paris']) {
    let at: Temporal.ZonedDateTime | null = T.Instant.from('1800-01-01T00:00Z').toZonedDateTimeISO(zone);
    while ((at = at.getTimeZoneTransition('next')) && at.year < 1980) {
      for (const seconds of [-3600, -1800, -60, -20, -1, 0, 1, 20, 60, 1800, 3599]) {
        const z = at.add({ seconds });
        const local = z.toString({ calendarName: 'always' });
        const told = tellsOf(T, local);
        const isTold = told?.equals(z) === true;
        written[isTold ? 'local' : 'utc'] += 1;
        roundTrip(zoned, z, isTold ? local : utcOf(z), (y) => z.equals(y));
        // One text a value: the one from UTC is refused where it is not needed, and the other one names another time.
        const other = s.decode(zoned, isTold ? utcOf(z) : local);
        assert.ok(isTold ? !other.ok : !other.ok || !z.equals(other.value));
      }
    }
  }
  assert.ok(Math.min(written.local, written.utc) > 0, JSON.stringify(written));
});

testOnEach('a zoned text that the rules of its zone no longer give is refused, and never told at another hour', (T) => {
  const zoned = temporalCodec('ZonedDateTime', s);
  // Winnipeg is at -06:00 on that day: the two other texts are what other rules of its clock would have written.
  const texts = ['-06:00', '-05:00', '-07:00'].map(
    (offset) => `2025-11-05T09:00:00${offset}[America/Winnipeg][u-ca=iso8601]`,
  );
  const answers = texts.map((text) => s.decode(zoned, text));
  assert.deepEqual(
    answers.map((answer) => (answer.ok ? answer.value.hour : answer.error[0]!.code)),
    [9, 'schema.refinement', 'schema.refinement'],
  );
  // The text still has both: the hour on the clock, and the instant.
  const kept = (offset: 'ignore' | 'use') => T.ZonedDateTime.from(texts[1]!, { offset }).toString();
  assert.equal(kept('ignore'), '2025-11-05T09:00:00-06:00[America/Winnipeg]');
  assert.equal(kept('use'), '2025-11-05T08:00:00-06:00[America/Winnipeg]');
});

test('every calendar that the platform names keeps its value in the five classes that carry one', () => {
  const globals = globalThis as { Temporal?: typeof Temporal };
  const held = globals.Temporal;
  const native = IMPLEMENTATIONS.filter(([name]) => name === 'native').map(([, T]) => T);
  for (const T of [EveryCalendar as typeof Temporal, ...native]) {
    globals.Temporal = T;
    const read: string[] = [];
    for (const calendar of Intl.supportedValuesOf('calendar')) {
      let day: Temporal.PlainDateTime;
      try {
        day = T.PlainDateTime.from('2024-02-29T23:59:59.000000001').withCalendar(calendar);
      } catch {
        // Named by Intl, and unknown to this Temporal.
        continue;
      }
      read.push(calendar);
      const [year, month, date] = [2024, 2, 29];
      const check = <V>(codec: s.Codec<string, V>, value: V & { equals(other: V): boolean }) => {
        const wire = s.encode(codec, value);
        assert.ok(wire.ok && wire.value.endsWith(`[u-ca=${calendar}]`) === (calendar !== 'iso8601' || !plain(value)));
        roundTrip(codec, value, wire.value, (other) => value.equals(other));
      };
      // These two leave out the calendar of the platform.
      const plain = (value: unknown) => value instanceof T.PlainDate || value instanceof T.PlainDateTime;
      check(temporalCodec('PlainDateTime', s), day);
      check(temporalCodec('PlainDate', s), day.toPlainDate());
      check(temporalCodec('ZonedDateTime', s), day.toZonedDateTime('Asia/Tokyo'));
      check(temporalCodec('PlainYearMonth', s), new T.PlainYearMonth(year, month, calendar, date));
      check(temporalCodec('PlainMonthDay', s), new T.PlainMonthDay(month, date, calendar, year));
    }
    assert.ok(read.length > 10 && read.includes('hebrew'), read.join());
  }
  if (held) globals.Temporal = held;
  else delete globals.Temporal;
});

testOnEach('plain fields keep the calendar, signed year and subsecond digits of the native text', (T) => {
  const date = temporalCodec('PlainDate', s);
  const time = temporalCodec('PlainTime', s);
  const wall = temporalCodec('PlainDateTime', s);
  fc.assert(
    fc.property(
      fc.bigInt({ min: -8640000000000000000000n, max: 8640000000000000000000n }),
      fc.constantFrom('gregory', 'iso8601'),
      (ns, cal) => {
        const dt = T.Instant.fromEpochNanoseconds(ns).toZonedDateTimeISO('UTC').toPlainDateTime().withCalendar(cal);
        const d = dt.toPlainDate();
        const t = dt.toPlainTime();
        roundTrip(wall, dt, dt.toString(), (y) => dt.equals(y));
        roundTrip(date, d, d.toString(), (y) => d.equals(y));
        roundTrip(time, t, t.toString(), (y) => t.equals(y));
      },
    ),
  );
});

testOnEach('the reference day and year survive even when from would replace them', (T) => {
  const month = temporalCodec('PlainYearMonth', s);
  const day = temporalCodec('PlainMonthDay', s);
  function check(year: number, m: number, d: number, calendar: string): void {
    const a = new T.PlainYearMonth(year, m, calendar, d);
    const b = new T.PlainMonthDay(m, d, calendar, year);
    const wire = a.toString({ calendarName: 'always' });
    roundTrip(month, a, wire, (y) => a.equals(y));
    roundTrip(day, b, wire, (y) => b.equals(y));
  }
  check(2000, 2, 29, 'iso8601');
  check(-12, 10, 31, 'gregory');
  fc.assert(
    fc.property(
      fc.integer({ min: -271820, max: 275759 }),
      fc.integer({ min: 1, max: 12 }),
      fc.integer({ min: 1, max: 28 }),
      fc.constantFrom('gregory', 'iso8601'),
      check,
    ),
  );
  const edge = new T.PlainYearMonth(-271821, 4);
  roundTrip(month, edge, edge.toString({ calendarName: 'always' }), (y) => edge.equals(y));
});

testOnEach('duration equality counts all ten constructor fields before any carrying', (T) => {
  const duration = temporalCodec('Duration', s);
  function check(parts: number[]): void {
    const x = new T.Duration(...parts);
    roundTrip(duration, x, parts.join(','), (y) => fields.every((field) => y[field] === x[field]));
  }
  check([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  check([1, 2, 3, 4, 5, 6, 7, 8000, 9000, 10000]);
  check([4294967295, 0, 0, 0, 0, 0, Number.MAX_SAFE_INTEGER, 0, 0, 0]);
  for (const bad of ['PT1S', '1,0,0,0,0,0,0,0,0', '1,0,0,0,0,0,0,0,0,0,0', '1,-1,0,0,0,0,0,0,0,0']) {
    assert.ok(!s.decode(duration, bad).ok);
  }
  fc.assert(
    fc.property(
      fc.array(fc.nat(100_000), { minLength: 10, maxLength: 10 }),
      fc.constantFrom(1, 1e12, 1e18, 1e21),
      fc.boolean(),
      (parts, scale, negative) => {
        check(parts.map((n, i) => (negative ? -1 : 1) * (i === 9 ? (n % 1000) * scale : n)));
      },
    ),
  );
});

testOnEach('a forged duration cannot supply fields or run an accessor', (T) => {
  const duration = temporalCodec('Duration', s);
  const fake = Object.create(T.Duration.prototype);
  let reads = 0;
  for (const field of fields)
    Object.defineProperty(fake, field, {
      get() {
        reads++;
        return 3;
      },
    });
  assert.ok(!s.encode(duration, fake).ok);
  assert.equal(reads, 0);
});

testOnEach('only exact native date spellings pass, including inside a form', (T) => {
  const { string, transform, refine, codec } = s;
  const day = temporalCodec('PlainDate', { string, transform, refine, codec });
  const form = s.object({ days: s.array(day) });
  assertType<Equal<s.InferInput<typeof form>, { days: string[] }>>();
  assertType<Equal<s.InferOutput<typeof form>, { days: Temporal.PlainDate[] }>>();
  const x = new T.PlainDate(2024, 2, 29);
  assert.deepEqual(s.encode(form, { days: [x] }), { ok: true, value: { days: ['2024-02-29'] } });
  for (const bad of ['2024-02-30', '20240229', '2024-02-29T12:00', '2024-02-29[u-ca=iso8601]']) {
    assert.deepEqual(s.decode(form, { days: [x.toJSON(), bad] }), {
      ok: false,
      error: [{ code: 'schema.refinement', path: ['days', 1] }],
    });
  }
  fc.assert(
    fc.property(fc.oneof(fc.string(), fc.stringMatching(/^[0-9-]{8,12}$/)), (text) => {
      let expected;
      try {
        expected = T.PlainDate.from(text);
      } catch {
        expected = undefined;
      }
      const result = s.decode(day, text);
      assert.equal(result.ok, expected?.toJSON() === text);
      if (result.ok) assert.ok(expected?.equals(result.value));
    }),
  );
  assert.deepEqual(s.encode(form, { days: [x, x.toPlainDateTime()] }), {
    ok: false,
    error: [{ code: 'schema.unreadable', path: ['days', 1] }],
  });
  assert.ok(!s.encode(day, Object.create(T.PlainDate.prototype)).ok);
  class Child extends T.PlainDate {}
  assert.deepEqual(s.encode(day, new Child(2020, 1, 1)), {
    ok: false,
    error: [{ code: 'schema.unreadable', path: [] }],
  });
});

testOnEach('each kind rejects malformed strings and only reads its own spelling', (T) => {
  for (const kind of [
    'Instant',
    'ZonedDateTime',
    'PlainYearMonth',
    'PlainMonthDay',
    'PlainDateTime',
    'PlainDate',
    'PlainTime',
    'Duration',
  ] as const) {
    const field = temporalCodec(kind, s);
    for (const text of ['', 'not a date', '0'.repeat(256), '[u-ca=iso8601]']) {
      assert.deepEqual(s.decode(field, text), { ok: false, error: [{ code: 'schema.refinement', path: [] }] });
    }
    fc.assert(
      fc.property(fc.string({ maxLength: 256 }), (text) => {
        const result = s.decode(field, text);
        if (result.ok) {
          assert.equal(Object.getPrototypeOf(result.value), T[kind].prototype);
          assert.deepEqual(s.encode(field, result.value), { ok: true, value: text });
        } else {
          assert.equal(result.error[0]?.code, 'schema.refinement');
        }
      }),
    );
  }
});

testOnEach('a length or type failure never reaches Temporal', (T) => {
  const day = temporalCodec('PlainDate', s);
  for (const length of [257, 16_000_000]) {
    assert.deepEqual(s.decode(day, '1'.repeat(length)), {
      ok: false,
      error: [{ code: 'schema.too_long', path: [], params: { length, maximum: 256 } }],
    });
  }
  assert.deepEqual(s.decode(day, '1'.repeat(256)), { ok: false, error: [{ code: 'schema.refinement', path: [] }] });
  let calls = 0;
  const hostile = {
    get toString() {
      calls++;
      throw Error();
    },
  };
  assert.ok(!s.decode(day, hostile).ok);
  assert.ok(!s.encode(day, hostile).ok);
  assert.equal(calls, 0);
  assert.deepEqual(s.decode(day, new T.PlainDate(2023, 1, 1)), {
    ok: false,
    error: [{ code: 'schema.invalid_type', path: [], params: { expected: 'string' } }],
  });
});

test('construction needs Temporal and a value class', () => {
  const globals = globalThis as { Temporal?: typeof Temporal };
  const saved = globals.Temporal;
  try {
    globals.Temporal = IMPLEMENTATIONS[0]![1];
    // @ts-expect-error Now is not a class
    assert.throws(() => temporalCodec('Now', s), TypeError);
    // @ts-expect-error inherited names are not classes
    assert.throws(() => temporalCodec('constructor', s), TypeError);
    // A class of a later Temporal has no text here.
    const later: object = Object.assign(Object.create(globals.Temporal) as object, { Interval: class {} });
    globals.Temporal = later as typeof Temporal;
    for (const kind of [['PlainDate'], 'x'.repeat(15), 'Interval', { toString: () => 'PlainDate' }, undefined]) {
      // @ts-expect-error only the eight names are read
      assert.throws(() => temporalCodec(kind, s), TypeError);
    }
    assert.ok(temporalCodec('PlainDate', s));
    delete globals.Temporal;
    assert.throws(() => temporalCodec('Instant', s), /temporal-polyfill/);
  } finally {
    if (saved) globals.Temporal = saved;
    else delete globals.Temporal;
  }
});

function checkInput(input: unknown): void {
  const globals = globalThis as { Temporal?: typeof Temporal };
  globals.Temporal ??= IMPLEMENTATIONS[0]![1];
  const field = temporalCodec('PlainDate', s);
  const result = s.decode(field, input);
  if (result.ok) assert.equal(result.value.toJSON(), input);
  else assert.ok(result.error.length > 0);
  assert.ok(!s.encode(field, input).ok);
}

function checkBuilder(callback: Callback): void {
  const globals = globalThis as { Temporal?: typeof Temporal };
  globals.Temporal ??= IMPLEMENTATIONS[0]![1];
  const failures: unknown[] = [];
  const calling = <A extends unknown[], R>(build: (...args: A) => R): ((...args: A) => R) => {
    return (...args) => {
      try {
        callback(args[0], 0, [...args]);
      } catch (error) {
        failures.push(error);
        throw error;
      }
      return build(...args);
    };
  };
  const { string, transform, refine, codec } = s;
  let day;
  try {
    day = temporalCodec('PlainDate', {
      string: calling(string),
      transform: calling(transform),
      refine: calling(refine),
      codec: calling(codec),
    } as unknown as typeof s);
  } catch (error) {
    // What a function supplied throws is thrown on as it is, and stops there.
    assert.deepEqual(failures, [error]);
    return;
  }
  assert.deepEqual(failures, []);
  assert.ok(s.decode(day, '2024-02-29').ok);
}

declareAdversarial('@yaltaan/temporal/schema', 'temporalCodec', {
  boundary: checkInput,
  structures: checkInput,
  hostile: checkInput,
  unicode: checkInput,
  callbacks: checkBuilder,
  async: { na: 'the codec is synchronous' },
});
