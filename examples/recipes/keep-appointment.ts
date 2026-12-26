// An appointment keeps the hour that the clock of its place will show. Zones change their rules: a saved text that they
// no longer give is not read, and the person chooses, where the instant alone would have moved the hour in silence.
import { codec, decode, encode, type InferOutput, object, refine, string, transform } from '@yaltaan/schema';
import { temporalCodec } from '@yaltaan/temporal/schema';

const builders = { string, transform, refine, codec };

// Built by each call, once the application has installed Temporal.
const appointment = () =>
  object(
    {
      patient: string({ minLength: 1, maxLength: 80 }),
      at: temporalCodec('ZonedDateTime', builders),
      lasts: temporalCodec('Duration', builders),
    },
    { unknownKeys: 'reject' },
  );

export type Appointment = InferOutput<ReturnType<typeof appointment>>;

/** What to store, as JSON or in columns of text. */
export const saveAppointment = (kept: Appointment) => encode(appointment(), kept);

export const readAppointment = (saved: unknown) => decode(appointment(), saved);

/** What to offer for the time of an appointment that is no longer read: its hour on the clock, or its instant. */
export function timesOf(at: string): {
  readonly clock: Temporal.ZonedDateTime;
  readonly instant: Temporal.ZonedDateTime;
} {
  return {
    clock: Temporal.ZonedDateTime.from(at, { offset: 'ignore' }),
    instant: Temporal.ZonedDateTime.from(at, { offset: 'use' }),
  };
}
