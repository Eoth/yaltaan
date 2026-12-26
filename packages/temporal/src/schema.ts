/// <reference lib="esnext.temporal" preserve="true" />
import { temporal } from './shared.ts';

type Kind = Exclude<keyof typeof Temporal, 'Now'>;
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
 * A string field with the inverse and leaf markers of the supplied codec and the Temporal output selected by kind.
 * @since 0.3
 * @experimental
 */
export type TemporalField<C, V extends Value> = {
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
      const zone = Reflect.get(z, 'timeZoneId', value);
      const calendar = Reflect.get(z, 'calendarId', value);
      return `${z.toInstant.call(value)}[${zone}][u-ca=${calendar}]`;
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
 * A reversible Temporal field. Pass the string, transform, refine and codec functions of the schema package.
 * Reads only the exact strings it writes, up to 256 code units. Partial dates include the reference date, zoned
 * values use UTC with zone and calendar, and durations list their ten fields in constructor order (ADR 0106).
 * @pure
 * @sharing none
 * @complexity O(1) to build and to convert a bounded string, plus platform and schema costs
 * @throws TypeError for a missing Temporal or an unknown class, and whatever the supplied builders throw
 * @since 0.3
 * @experimental
 */
export function temporalCodec<K extends Kind, S, A, C>(
  kind: K,
  schema: Builders<S, A, C>,
): TemporalField<C, InstanceType<(typeof Temporal)[K]>> {
  const T = temporal();
  if (
    typeof kind !== 'string' ||
    kind.length > 'PlainYearMonth'.length ||
    !Object.hasOwn(T, kind) ||
    typeof T[kind] !== 'function'
  )
    throw new TypeError('unknown Temporal type');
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
  return schema.codec(checked, (value) => write(T, kind, value)) as TemporalField<
    C,
    InstanceType<(typeof Temporal)[K]>
  >;
}
