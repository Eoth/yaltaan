// What scripts/mutate.ts and the process that runs a test file on a fault say to each other, and how the end of this
// process is read.

/** The environment variable that carries the fault; without it, the code runs as it is. */
export const PLANTED = 'YALTAAN_PLANTED';
/** What the process writes at its end when the module with the fault was loaded, then its seconds of processor. */
export const LOADED = 'mutation: loaded ';
/** The exit status of a test file that never loaded the module with the fault. */
export const OUTSIDE = 97;
export const FAILED = 'mutation: failed ';
export const PASSED = 'mutation: passed ';
/** What a run writes that ends itself while it waits for what may still come: it says nothing of the fault. */
export const WAITING = 'mutation: still waiting after ';

/** A fault, and the module it is in. */
export interface Planted {
  readonly url: string;
  readonly start: number;
  readonly end: number;
  readonly original: string;
  readonly replacement: string;
}

/** How a test file ended: its exit status, or the signal that stopped it. */
export interface Ending {
  readonly status: number | null;
  readonly signal: string | null;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * What a test file says of a fault: `caught`, by the test it names or because the file no longer runs; `slow`, stopped
 * past its time of processor or out of memory; `missed`, every test passes; `outside`, the module was not loaded; or
 * `broken`, a run that says nothing of the fault.
 */
export type Verdict =
  | { readonly kind: 'caught' | 'slow'; readonly by: string }
  | { readonly kind: 'missed' | 'outside' }
  | { readonly kind: 'broken'; readonly why: string };

/**
 * How Node ends when its heap is full or the system has no more to give, by a signal or by its number: it aborts, or
 * V8 stops on a trap where it cannot even say which heap.
 */
const ABORTED: readonly unknown[] = ['SIGABRT', 134, 'SIGTRAP', 133];

export function verdictOf(ending: Ending, passing: number): Verdict {
  const { status, signal, stdout, stderr } = ending;
  // The limit ends a run by this signal alone: any other says that something else did.
  if (signal === 'SIGXCPU') {
    return { kind: 'slow', by: 'the processor' };
  }
  if (status === OUTSIDE) {
    return { kind: 'outside' };
  }
  // Native code that is refused memory may fall over instead of saying so. A crash of the engine itself would show on
  // the run without a fault, which comes first.
  if (
    signal === 'SIGSEGV' ||
    (ABORTED.includes(signal ?? status) && /heap limit|out of memory|bad_alloc/.test(stderr))
  ) {
    return { kind: 'slow', by: 'the memory' };
  }
  if (!stderr.includes(LOADED) || status === null) {
    return { kind: 'broken', why: `${signal ?? `exit ${String(status)}`}: ${stderr.slice(0, 500)}` };
  }
  const failed = stdout.split('\n').find((line) => line.startsWith(FAILED));
  if (failed !== undefined) {
    return { kind: 'caught', by: failed.slice(FAILED.length) };
  }
  const waiting = stdout.split('\n').find((line) => line.startsWith(WAITING));
  if (waiting !== undefined) {
    return { kind: 'broken', why: waiting };
  }
  if (status !== 0) {
    return { kind: 'caught', by: 'the file, which no longer runs' };
  }
  const passed = stdout.split('\n').find((line) => line.startsWith(PASSED));
  const count = passed === undefined ? Number.NaN : Number(passed.slice(PASSED.length));
  if (count === passing) {
    return { kind: 'missed' };
  }
  return { kind: 'broken', why: `${count} tests passed, where ${passing} pass without the fault` };
}

/** The seconds of processor a test file took, as it said at its end. */
export function secondsOf(stderr: string): number {
  const said = stderr.split('\n').find((line) => line.startsWith(LOADED));
  return said === undefined ? Number.NaN : Number(said.slice(LOADED.length));
}
