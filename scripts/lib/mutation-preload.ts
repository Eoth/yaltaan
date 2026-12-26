// Loaded before a test file judges a fault (scripts/mutate.ts): writes the fault in the one module it is in, as Node
// loads it, so that no file changes; and makes the run the same each time. The inputs fast-check draws come from one
// seed, and the clocks stand still: a test that bounds a time says nothing on a loaded machine, and a fault that makes
// the code far too slow is stopped by the time of processor it may take instead.
//
// A fault can also leave a test waiting for what never comes, which takes no processor, and Node's runner then waits
// with it for ever. Such a run ends itself, and is caught, once nothing can wake it: the loop of the process has
// emptied, and holds since then nothing but the timer by which the runner stays, nor a timer that was let go. A run
// that waits for something, however long, is left to it; past `PATIENCE` it ends as well, and says that it does not
// know. Not seen: what wakes a process without holding it, but a timer that `unref` let go: a socket, a child process,
// a timer made with `ref: false` by `node:timers/promises`.
import { writeSync } from 'node:fs';
import { registerHooks } from 'node:module';

import fc from 'fast-check';

import { FAILED, LOADED, OUTSIDE, PLANTED, WAITING, type Planted } from './mutation.ts';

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

const processor = (): number => {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1e6;
};

/** Seconds that a run may wait, without work, for something that may still come. */
const PATIENCE = 60;
/** Between two looks, in milliseconds, and how many in a row have to see that nothing is left. */
const LOOK = 100;
const LOOKS = 5;
/** What a look at the run takes itself, in seconds of processor, and more. */
const IDLE = 0.005;

/** The timers let go and not over, which hold no process and may still wake this one. */
const letGo = new Set<NodeJS.Timeout>();
const timer = setInterval(look, LOOK);
const { unref } = Object.getPrototypeOf(timer) as NodeJS.Timeout;
(Object.getPrototypeOf(timer) as NodeJS.Timeout).unref = function (this: NodeJS.Timeout) {
  letGo.add(this);
  return unref.call(this);
};
unref.call(timer);

// Node says so when nothing holds its loop any more. What is still listed then, the pipes of its outputs, holds
// nothing; the runner, a test not over, adds a timer of its own.
const listed = (more: readonly string[] = []): string =>
  [...process.getActiveResourcesInfo(), ...more].sort().join(' ');
let emptied: string | undefined;
process.on('beforeExit', () => {
  emptied = listed(['Timeout']);
});

const isOver = (one: NodeJS.Timeout): boolean => (one as unknown as { readonly _destroyed: boolean })._destroyed;
let nothing = 0;
let taken = processor();
let quiet = 0;

function look(): void {
  for (const one of letGo) {
    if (isOver(one) || one.hasRef()) {
      letGo.delete(one);
    }
  }
  const held = listed();
  nothing = held === emptied && letGo.size === 0 ? nothing + 1 : 0;
  if (nothing === LOOKS) {
    writeSync(1, `${FAILED}a test that waits for what never comes\n`);
    process.exit(1);
  }
  const now = processor();
  quiet = now - taken < IDLE ? quiet + 1 : 0;
  taken = now;
  if (quiet * LOOK === PATIENCE * 1000) {
    writeSync(1, `${WAITING}${PATIENCE} s, for ${held || 'a timer let go'}\n`);
    process.exit(1);
  }
}

process.on('exit', (code) => {
  if (planted === null || loaded) {
    writeSync(2, `${LOADED}${processor()}\n`);
  } else if (code === 0) {
    process.exitCode = OUTSIDE;
  }
});
