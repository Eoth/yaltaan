// What a test does that no engine but Node can: read a file, start a process, load a package written for Node. The use
// of it stops the test there, which counts as skipped with what it needed as its reason, on Node as elsewhere, so that
// every engine is asked for the same tests. While a file loads, outside any test, it stops the file whole.
//
// The use is what counts, not the import: a file of forty tests, one of which starts a process, runs thirty-nine.

/** Thrown where the need is met: a test that catches every error is still skipped, by what `stop` wrote down. */
class Stopped extends Error {
  override readonly name = 'Stopped';
}

interface Needing {
  /** Why it is stopped: `needs node:fs`, or `no process.cpuUsage here`. */
  stopped?: string | undefined;
}

const file: Needing = {};
let running: Needing | undefined;

/** What stopped the file as it loaded. */
export const stoppedLoading = (): string | undefined => file.stopped;

/** Says which test runs, for `stop` to write down why it did not go on; gives the one that ran before. */
export function setRunning(next: Needing | undefined): Needing | undefined {
  const before = running;
  running = next;
  return before;
}

function stop(reason: string): never {
  (running ?? file).stopped ??= reason;
  throw new Stopped(reason);
}

/** Stops the test: Node alone has `what`. */
export const needs = (what: string): never => stop(`needs ${what}`);

/** Stops the test: this engine lacks `global`, which others than Node have. */
export const lacks = (global: string): never => stop(`no ${global} here`);

/**
 * The module `name` as a test imports it: what `given` stands in for, and beyond it a use of anything needs Node. The
 * import of a name asks for it when the name is used, and the loader asks for `__esModule` alone. A module whose
 * default export is a function, as `node:test`, is that function.
 */
export function offer<T extends object>(name: string, given: T & { readonly default?: unknown }): T {
  const beyond = new Proxy(Object.create(null) as object, {
    get: (_, key) => (typeof key === 'symbol' || key === '__esModule' ? undefined : needs(name)),
  });
  const { __esModule: _, default: whole, ...parts } = Object.getOwnPropertyDescriptors(given) as PropertyDescriptorMap;
  const module: unknown = whole === undefined ? undefined : given.default;
  const base = typeof module === 'function' ? Object.setPrototypeOf(module, beyond) : Object.create(beyond);
  return Object.defineProperties(base as object, parts) as T;
}
