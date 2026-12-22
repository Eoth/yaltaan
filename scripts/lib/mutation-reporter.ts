// The report of a test file that judges a fault (scripts/mutate.ts): how many tests passed, or the first one that
// fails, where the run stops, since one is enough.
import { writeSync } from 'node:fs';
import type { TestEvent } from 'node:test/reporters';

import { FAILED, PASSED } from './mutation.ts';

export default async function* report(source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  let passed = 0;
  for await (const event of source) {
    if (event.type === 'test:pass') {
      passed += 1;
    } else if (event.type === 'test:fail' && (event.data.todo === undefined || event.data.todo === false)) {
      writeSync(1, `${FAILED}${event.data.name}\n`);
      process.exit(1);
    }
  }
  yield `${PASSED}${passed}\n`;
}
