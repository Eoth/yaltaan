import type { Issue } from '@yaltaan/core/issue';
import { err, ok, type Result } from '@yaltaan/core/result';
import {
  addBusinessDays,
  gaps,
  interval,
  overlaps,
  parsePlainDate,
  type BusinessCalendar,
  type Interval,
  type Span,
} from '@yaltaan/temporal';

/** The nights of a guest: the day of arrival is one of them, the day of departure is not. */
export type Stay = Span<Temporal.PlainDate>;

const format = 'dd/MM/yyyy';

/** Reads the two dates of a booking form. Each issue is on the field to correct, and both dates are read at once. */
export function readStay(typed: {
  readonly arrival: string;
  readonly departure: string;
}): Result<Stay, readonly Issue[]> {
  const arrival = parsePlainDate(typed.arrival, { format });
  const departure = parsePlainDate(typed.departure, { format });
  if (!arrival.ok || !departure.ok) {
    return err([
      ...(arrival.ok ? [] : [{ ...arrival.error, path: ['arrival'] }]),
      ...(departure.ok ? [] : [{ ...departure.error, path: ['departure'] }]),
    ]);
  }
  const nights = interval(arrival.value, departure.value);
  // The start after the end is an issue; the same day twice is an interval that holds nothing.
  if (!nights.ok || nights.value.start === undefined) {
    return err([{ code: 'booking.no_night', path: ['departure'] }]);
  }
  return ok(nights.value);
}

/** Whether the room is free all these nights. A guest may arrive on the day another one leaves. */
export function isFree(stay: Stay, taken: readonly Stay[]): boolean {
  return !taken.some((other) => overlaps(other, stay));
}

/** The nights still free in a season, a row of nights each: what to offer when the room is taken. */
export function freeNights(season: Interval<Temporal.PlainDate>, taken: readonly Stay[]) {
  return gaps(taken, { within: season });
}

/** The last day to pay: five working days before the arrival, the days off of the hotel's bank left out. */
export function paymentDue(stay: Stay, bank: BusinessCalendar) {
  return addBusinessDays(stay.start, { ...bank, days: -5 });
}
