import 'temporal-polyfill/global';

import { addBusinessDays, businessDaysBetween, gaps, isBusinessDay, mergeAll, type Interval } from '@yaltaan/temporal';
import { shuffled, type Scales, type SizedWork, type WorkAt } from '../scale.ts';

const start = Temporal.PlainDate.from('2024-01-01');
const day = (days: number): Temporal.PlainDate => start.add({ days });

/** A calendar of `count` holidays, all before the days a scenario counts, so that they add no day to it. */
const calendarOf = (count: number) => ({
  weekend: [6, 7],
  holidays: Array.from({ length: count }, (_, index) => day(-1 - index)),
});

/** `count` days apart from each other, each an interval of its own, in the order of `ranks`. */
const spans = (ranks: readonly number[]): Interval<Temporal.PlainDate>[] =>
  ranks.map((rank) => ({ start: day(rank * 2), end: day(rank * 2 + 1) }));

const inOrder = (count: number): number[] => Array.from({ length: count }, (_, index) => index);

/** The ranks from 0 to `count`, in no order. */
function inNoOrder(count: number): number[] {
  const drawn = shuffled(count);
  return inOrder(count).sort((a, b) => drawn[a]! - drawn[b]!);
}

/** A date costs thousands of instructions: 32 of them show how a cost grows. */
const fromFew = (at: WorkAt): SizedWork => ({ from: 32, at });

const scales: Scales = {
  specifier: '@yaltaan/temporal',
  works: {
    'addBusinessDays: d of O(d + h)': {
      from: 2000,
      at: (days) => {
        const calendar = calendarOf(4);
        return () => addBusinessDays(start, { ...calendar, days });
      },
    },
    'addBusinessDays: h of O(d + h)': fromFew((h) => {
      const calendar = calendarOf(h);
      return () => addBusinessDays(start, { ...calendar, days: 4 });
    }),
    'businessDaysBetween: d of O(d + h)': {
      from: 2000,
      at: (d) => {
        const [calendar, end] = [calendarOf(4), day(d)];
        return () => businessDaysBetween(start, end, calendar);
      },
    },
    'businessDaysBetween: h of O(d + h)': fromFew((h) => {
      const [calendar, end] = [calendarOf(h), day(4)];
      return () => businessDaysBetween(start, end, calendar);
    }),
    'addBusinessDays: d, h of O(d + h)': fromFew((size) => {
      const calendar = calendarOf(size);
      return () => addBusinessDays(start, { ...calendar, days: size });
    }),
    'businessDaysBetween: d, h of O(d + h)': fromFew((size) => {
      const [calendar, end] = [calendarOf(size), day(size)];
      return () => businessDaysBetween(start, end, calendar);
    }),
    'gaps: n of O(n log n)': fromFew((n) => {
      const intervals = spans(inNoOrder(n));
      return () => gaps(intervals);
    }),
    'gaps: n of O(n)': fromFew((n) => {
      const intervals = spans(inOrder(n));
      return () => gaps(intervals);
    }),
    'isBusinessDay: h of O(h)': fromFew((h) => {
      const calendar = calendarOf(h);
      return () => isBusinessDay(start, calendar);
    }),
    'mergeAll: n of O(n log n)': fromFew((n) => {
      const intervals = spans(inNoOrder(n));
      return () => mergeAll(intervals);
    }),
    'mergeAll: n of O(n)': fromFew((n) => {
      const intervals = spans(inOrder(n));
      return () => mergeAll(intervals);
    }),
  },
};

export default scales;
