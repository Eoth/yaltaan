// What Temporal does not provide, on whichever Temporal the platform has (ARCHITECTURE.md §7.8). Nothing runs on
// import, and a bundler drops every function nobody calls.
export {
  addBusinessDays,
  businessDaysBetween,
  endOf,
  fromDate,
  isBusinessDay,
  startOf,
  toDate,
  type BusinessCalendar,
  type CalendarUnit,
  type DatedValue,
  type WeekOptions,
} from './calendar.ts';
export {
  contains,
  emptyInterval,
  gaps,
  intersect,
  interval,
  mergeAll,
  overlaps,
  union,
  type EmptyInterval,
  type Interval,
  type IntervalBound,
  type Span,
} from './interval.ts';
export {
  parsePlainDate,
  parsePlainDateTime,
  parsePlainTime,
  parseZonedDateTime,
  type ParseOptions,
  type ParseZonedOptions,
} from './parse.ts';
export type { Disambiguation, TemporalIssue } from './shared.ts';
// What the exports give of other packages, named for applications that cannot reach these (ADR 0135).
export type { Err, Ok, Result } from '@yaltaan/core/result';
