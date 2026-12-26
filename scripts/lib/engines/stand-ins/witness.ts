// Four tests that depend on the machine, as none may: on its time zone and on its language. The first two hold in the
// first of the two settings each engine is played under and must fail in the other one, the last two the other way
// round: or a setting never reached the engine, or another one did, and it shows nothing of the other tests.
import { equal } from './assert.ts';
import { test } from './runner.ts';

const language = (): string => new Intl.NumberFormat().resolvedOptions().locale;
/** The name of the zone, and the minutes it is behind UTC in winter and in summer: a `Date` could have another one. */
const zone = (): string =>
  [
    new Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...[0, 6].map((month) => new Date(2026, month, 1).getTimezoneOffset()),
  ].join();

void test('zone', () => equal(zone(), 'UTC,0,0'));
void test('language', () => equal(language(), 'en-US'));
void test('second zone', () => equal(zone(), 'America/St_Johns,210,150'));
void test('second language', () => equal(language(), 'tr-TR'));
