// Two tests that depend on the machine, as none may: the first on its time zone, the second on its language. Both
// hold in the first of the two settings each engine is played under and must fail in the other one, or that setting
// never reached the engine and shows nothing of the other tests.
import { equal } from './assert.ts';
import { test } from './runner.ts';

void test('zone', () => equal(new Date(2026, 6, 1).getTime(), Date.UTC(2026, 6, 1)));
void test('language', () => equal((1234.5).toLocaleString(), '1,234.5'));
