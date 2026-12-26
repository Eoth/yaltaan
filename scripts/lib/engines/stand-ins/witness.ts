// Four tests that depend on the machine, as none may: on its time zone and on its language. The first two hold in the
// first of the two settings each engine is played under and must fail in the other one, the last two the other way
// round: or a setting never reached the engine, or another one did, and it shows nothing of the other tests.
import { equal } from './assert.ts';
import { test } from './runner.ts';

const language = (): string => new Intl.NumberFormat().resolvedOptions().locale;

void test('zone', () => equal(new Date(2026, 6, 1).getTime(), Date.UTC(2026, 6, 1)));
void test('language', () => equal(language(), 'en-US'));
void test('second zone', () => equal(new Date(2026, 6, 1).getTime(), Date.UTC(2026, 6, 1, 2, 30)));
void test('second language', () => equal(language(), 'tr-TR'));
