/// <reference lib="esnext.temporal" preserve="true" />
import { temporal } from './shared.ts';

// Named one by one: the types of an application may know a class that this version cannot write.
const kinds = [
  'Instant',
  'ZonedDateTime',
  'PlainDate',
  'PlainTime',
  'PlainDateTime',
  'PlainYearMonth',
  'PlainMonthDay',
  'Duration',
] as const;
type Kind = (typeof kinds)[number];
type Value = InstanceType<(typeof Temporal)[Kind]>;

interface Builders<S, A, C> {
  string(options: { maxLength: number }): S;
  transform(schema: S, convert: (text: unknown) => unknown): A;
  refine(schema: A, test: (value: unknown) => boolean): A;
  codec(schema: A, encode: (value: unknown) => string): C;
}

// Keep the caller's leaf and inverse evidence, argument lists and issue type. The generic builders infer unknown
// for the two types that this particular conversion fixes.
type Validation<F, V> = F extends (...args: infer P) => infer R
  ? (...args: P) => Extract<R, { readonly issues: unknown }> | { readonly value: V; readonly issues?: undefined }
  : never;

type Standard<S, V> = {
  [K in keyof S]: K extends 'types'
    ? { readonly input: string; readonly output: V } | undefined
    : K extends 'validate'
      ? Validation<S[K], V>
      : S[K];
};

/**
 * What `temporalCodec` gives: the codec `C` of strings that the functions of `@yaltaan/schema` build, its output the
 * Temporal value `V`.
 * @since 0.3
 * @stable
 */
export type TemporalCodec<C, V extends Value> = {
  [K in keyof C]: K extends '~run'
    ? C[K] extends (...args: infer P) => unknown
      ? (...args: P) => V
      : never
    : K extends '~standard'
      ? Standard<C[K], V>
      : C[K];
};

const units = [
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
const always = { calendarName: 'always' } as const;

function write(T: typeof Temporal, kind: Kind, value: unknown): string {
  const prototype = T[kind].prototype;
  if (Reflect.getPrototypeOf(value as object) !== prototype)
    throw new TypeError('expected the matching Temporal prototype');
  switch (kind) {
    case 'PlainYearMonth':
    case 'PlainMonthDay':
      return T[kind].prototype.toString.call(value, always);
    case 'Duration': {
      let text = '';
      for (const unit of units) {
        if (text) text += ',';
        text += Reflect.get(T.Duration.prototype, unit, value);
      }
      return text;
    }
    case 'ZonedDateTime': {
      const z = T.ZonedDateTime.prototype;
      const text = z.toString.call(value, always);
      try {
        if (z.equals.call(T.ZonedDateTime.from(text), value as Temporal.ZonedDateTime)) return text;
      } catch {
        // No time of this zone has the offset written, or its clock is past the range of Temporal.
      }
      // An old offset has seconds, which the text rounds to a minute, enough to name another instant near a change.
      return `${z.toInstant.call(value)}${text.slice(text.indexOf('['))}`;
    }
    case 'Instant':
    case 'PlainDate':
    case 'PlainTime':
    case 'PlainDateTime':
      // The same text as toJSON, which leaves out the calendar of a PlainDateTime in Bun 1.5.0.
      return prototype.toString.call(value);
  }
}

function read(T: typeof Temporal, kind: Kind, text: string): Value {
  switch (kind) {
    case 'PlainYearMonth':
    case 'PlainMonthDay': {
      // Even from(fullDate) replaces the reference day or year. The year has four digits or a sign and six.
      const end = text.indexOf('[');
      const year = Number(text.slice(0, end - 6));
      const month = Number(text.slice(end - 5, end - 3));
      const day = Number(text.slice(end - 2, end));
      const calendar = text.slice(end + 6, -1);
      return kind === 'PlainYearMonth'
        ? new T.PlainYearMonth(year, month, calendar, day)
        : new T.PlainMonthDay(month, day, calendar, year);
    }
    case 'Duration':
      return new T.Duration(...text.split(',', units.length).map(Number));
    case 'Instant':
    case 'PlainDate':
    case 'PlainTime':
    case 'PlainDateTime':
    case 'ZonedDateTime':
      return T[kind].from(text);
  }
}

/**
 * A codec between a string and a Temporal value. Pass the `string`, `transform`, `refine` and `codec` of
 * `@yaltaan/schema`. It reads only the exact strings that it writes, up to 256 code units: the text of Temporal, with
 * the reference date of a partial date, the offset, zone and calendar of a zoned one, and the ten fields of a duration
 * in constructor order (ADR 0106 and 0133). A zoned text that its zone no longer gives, its rules changed since, is
 * refused as any other.
 * @pure
 * @sharing none
 * @complexity O(1) to build and to convert a bounded string, plus platform and schema costs
 * @throws TypeError without Temporal, or when `kind` is not the name of one of its eight value classes
 * @throws what the functions supplied throw
 * @since 0.3
 * @stable
 */
export function temporalCodec<K extends Kind, S, A, C>(
  kind: K,
  schema: Builders<S, A, C>,
): TemporalCodec<C, InstanceType<(typeof Temporal)[K]>> {
  const T = temporal();
  if (!kinds.includes(kind)) throw new TypeError('unknown Temporal type');
  const parsed = schema.transform(schema.string({ maxLength: 256 }), (text) => {
    try {
      const value = read(T, kind, text as string);
      if (write(T, kind, value) === text) return value;
    } catch {
      // An unreadable spelling fails the same refinement as a noncanonical one.
    }
    return undefined;
  });
  const checked = schema.refine(parsed, (value) => value !== undefined);
  return schema.codec(checked, (value) => write(T, kind, value)) as TemporalCodec<
    C,
    InstanceType<(typeof Temporal)[K]>
  >;
}
