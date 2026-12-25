import { retry } from '@yaltaan/core/async';
import type { Scales } from '../scale.ts';

/** A clock whose time passes at once: a wait costs what setting it does. */
const clock = { setTimeout: (run: () => void) => queueMicrotask(run), clearTimeout: () => {} };
const fails = (): never => {
  throw 'failed';
};

const scales: Scales = {
  specifier: '@yaltaan/core/async',
  works: {
    'retry: a of O(a)': (a) => () => retry(fails, { attempts: a, backoff: () => 1, clock }).catch(() => {}),
  },
};

export default scales;
