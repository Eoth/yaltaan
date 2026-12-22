// Loaded before a test file judges a fault (scripts/mutate.ts): writes the fault in the one module it is in, as Node
// loads it, so that no file changes; and makes the run the same each time. The inputs fast-check draws come from one
// seed, and the clocks stand still: a test that bounds a time says nothing on a loaded machine, and a fault that makes
// the code far too slow is stopped by the time of processor it may take instead.
import { writeSync } from 'node:fs';
import { registerHooks } from 'node:module';

import fc from 'fast-check';

import { LOADED, OUTSIDE, PLANTED, type Planted } from './mutation.ts';

const planted = JSON.parse(process.env[PLANTED] ?? 'null') as Planted | null;
let loaded = false;

registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (planted === null || url !== planted.url) {
      return result;
    }
    const source = result.source;
    const text = typeof source === 'string' ? source : new TextDecoder().decode(source as Uint8Array);
    if (text.slice(planted.start, planted.end) !== planted.original) {
      throw new Error(`${url} is not the file the fault was read from`);
    }
    loaded = true;
    return { ...result, source: text.slice(0, planted.start) + planted.replacement + text.slice(planted.end) };
  },
});

fc.configureGlobal({ seed: 1 });
performance.now = () => 0;
process.hrtime.bigint = () => 0n;

process.on('exit', (code) => {
  if (planted === null || loaded) {
    const { user, system } = process.cpuUsage();
    writeSync(2, `${LOADED}${(user + system) / 1e6}\n`);
  } else if (code === 0) {
    process.exitCode = OUTSIDE;
  }
});
