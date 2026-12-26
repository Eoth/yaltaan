// A reporter of Node's own runner that writes down each test as the stand-in of the runner does (stand-ins/runner.ts):
// its name after those of the tests around it, its outcome and its reason. Node tells a test after those inside it.
import type { TestEvent } from 'node:test/reporters';

import type { Outcome, Played, Ran } from './stand-ins/runner.ts';

export const MARK = '\u0001played ';

export default async function* report(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  // By depth, the tests told whose test around them is still to come.
  const waiting: Ran[][] = [];
  for await (const { type, data } of events) {
    if (type !== 'test:pass' && type !== 'test:fail') {
      continue;
    }
    const { name, nesting, skip, todo } = data;
    const told = skip ?? todo;
    const reason = typeof told === 'string' ? told : undefined;
    const ended = type === 'test:pass' ? 'passed' : 'failed';
    const outcome: Outcome = skip !== undefined ? 'skipped' : todo !== undefined ? 'todo' : ended;
    const inside = (waiting[nesting + 1] ?? []).map((test) => ({ ...test, name: `${name} > ${test.name}` }));
    waiting[nesting + 1] = [];
    (waiting[nesting] ??= []).push(...inside, reason === undefined ? { name, outcome } : { name, outcome, reason });
  }
  const played: Played = { temporal: 'Temporal' in globalThis, tests: waiting[0] ?? [] };
  yield `\n${MARK}${JSON.stringify(played)}\n`;
}
