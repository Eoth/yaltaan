// A clock that a test moves, for the functions that take one (`clock`) and, put in the place of the platform's, for
// those that read `setTimeout`, `Date.now` and `performance.now` where they are: a reference library, or ours without
// the option.
//
// Timers run by their time, those of one time in the order they were set, and one that is set as another runs waits
// for its turn, as on the platform. Between two of them, `advance` lets everything that has settled be told, and
// `tick` does not: it is for code that awaits nothing.

/** Lets what has settled be told: the callbacks of every promise, and those that they settle. */
export const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

interface Timer {
  readonly at: number;
  readonly run: () => void;
}

export class TestClock {
  #now = 0;
  #next = 1;
  readonly #reuses: boolean;
  readonly #timers = new Map<number, Timer>();

  /** With `reuses`, the number of a timer that has run or was cleared is the one of the next that is set. */
  constructor({ reuses = false }: { readonly reuses?: boolean } = {}) {
    this.#reuses = reuses;
  }

  readonly setTimeout = (run: () => void, ms = 0): number => {
    let id = this.#reuses ? 1 : this.#next;
    while (this.#timers.has(id)) {
      id += 1;
    }
    this.#next += 1;
    this.#timers.set(id, { at: this.#now + ms, run });
    return id;
  };

  readonly clearTimeout = (id: unknown): void => {
    this.#timers.delete(id as number);
  };

  /** The milliseconds gone by since the clock was made. */
  readonly now = (): number => this.#now;

  readonly performance: { readonly now: () => number } = { now: this.now };

  /** How many timers are set, that have neither run nor been let go. */
  get waiting(): number {
    return this.#timers.size;
  }

  /** Runs the timers of the next `ms` milliseconds, those they set included. */
  tick(ms: number): void {
    const end = this.#now + ms;
    while (this.#runNext(end)) {
      // One more, until none is due.
    }
    this.#now = end;
  }

  /** As `tick`, and lets what settles be told, before the first timer, between two and after the last one. */
  async advance(ms: number): Promise<void> {
    const end = this.#now + ms;
    await turn();
    while (this.#runNext(end)) {
      await turn();
    }
    this.#now = end;
  }

  /**
   * What `run` gives, called while this clock is the one of the platform: `setTimeout`, `Date.now` and
   * `performance.now`.
   */
  async asGlobal<T>(run: () => T): Promise<Awaited<T>> {
    const { setTimeout, clearTimeout } = globalThis;
    const { now } = Date;
    Object.assign(globalThis, { setTimeout: this.setTimeout, clearTimeout: this.clearTimeout });
    Date.now = this.now;
    const { performance } = globalThis;
    // In front of the method of its prototype, which Bun holds in the object itself.
    const own = Object.getOwnPropertyDescriptor(performance, 'now');
    performance.now = this.now;
    try {
      return await run();
    } finally {
      Object.assign(globalThis, { setTimeout, clearTimeout });
      Date.now = now;
      Reflect.deleteProperty(performance, 'now');
      if (own !== undefined) {
        Object.defineProperty(performance, 'now', own);
      }
    }
  }

  #runNext(end: number): boolean {
    let first: readonly [id: number, timer: Timer] | undefined;
    for (const entry of this.#timers) {
      if (entry[1].at <= end && (first === undefined || entry[1].at < first[1].at)) {
        first = entry;
      }
    }
    if (first === undefined) {
      return false;
    }
    const [id, { at, run }] = first;
    this.#timers.delete(id);
    this.#now = at;
    run();
    return true;
  }
}

/** What became of a promise, as far as it has been told. */
export type Outcome =
  | { readonly state: 'pending' }
  | { readonly state: 'answered'; readonly value: unknown }
  | { readonly state: 'failed'; readonly error: unknown };

/** Follows `promise`, whose failure is then never an unhandled one; the function says what became of it so far. */
export function outcomeOfPromise(promise: Promise<unknown>): () => Outcome {
  let outcome: Outcome = { state: 'pending' };
  promise.then(
    (value) => (outcome = { state: 'answered', value }),
    (error: unknown) => (outcome = { state: 'failed', error }),
  );
  return () => outcome;
}
