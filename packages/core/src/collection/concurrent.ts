// `mapConcurrent`: an asynchronous mapping, several calls at a time, its results in the order of the elements.
//
// The language has no such function: the helpers of asynchronous iterators are a proposal at stage 2, whose `map` runs
// as many calls at once as its reader asks for results ahead. The rules here:
//   - the source is read and calls start only while a result is asked for, and the calls running are at most
//     `concurrency` with the results not read yet: a slow reader holds the calls back, the memory does not follow the
//     number of elements, and a reader that stops at the first result has started `concurrency` calls at most
//   - a failure is thrown at its place, after the results before it; once it is known, no other call starts
//   - an iteration that stops early closes the source and aborts the signal of each call that has not answered; no
//     answer is waited for
//
// `mapAsync` of es-toolkit, which the tests compare with it where no call fails, reads an array, gives an array once
// every call has answered, and lets the calls that wait start after a failure.
import { checkCount, checkFunction, checkObject } from './check.ts';

/**
 * The `AbortSignal` of the library the application reads, the DOM's or Node's; in one that reads neither, where nothing
 * makes a signal, what is read of any, so that these declarations compile. Nothing is declared for all: an application,
 * or another package, that names `AbortSignal` without its library is still told so.
 */
type Signal = typeof globalThis extends { readonly AbortSignal: { readonly prototype: infer S } }
  ? S
  : { readonly aborted: boolean; readonly reason: unknown };

/**
 * What the mapper is given beside the element.
 * @since 0.1
 * @experimental
 */
export interface MapContext {
  /** The place of the element, from 0. */
  readonly index: number;
  /** An `AbortSignal`, aborted when the iteration stops before this call has answered; made when read, for it alone. */
  readonly signal: Signal;
}

/**
 * How many calls run at once, and what stops them.
 * @since 0.1
 * @experimental
 */
export interface MapConcurrentOptions {
  /** The most calls that run at once, a whole number from 1. */
  readonly concurrency: number;
  /** An `AbortSignal`: aborted, it ends the iteration at once with its `reason`, whatever runs then. */
  readonly signal?: Signal | undefined;
}

/** What the signal of a call needs, shared by its context and the iteration. */
interface Stopping {
  controller?: AbortController;
  /** Why the iteration stopped before the call had answered. */
  left?: { readonly reason: unknown };
}

// Made here, and not where the call starts: the context would hold what is around it there, the call and those after.
function contextOf(index: number, stopping: Stopping): MapContext {
  return {
    index,
    get signal() {
      if (stopping.controller === undefined) {
        stopping.controller = new AbortController();
        if (stopping.left !== undefined) {
          stopping.controller.abort(stopping.left.reason);
        }
      }
      return stopping.controller.signal;
    },
  };
}

interface Answer {
  readonly failed: boolean;
  readonly value: unknown;
}

/** A call, then the one after it: the results wait in a chain, in the order of the elements. */
interface Call {
  answer: Answer | undefined;
  readonly stopping: Stopping;
  next: Call | undefined;
}

type Mapper = (item: unknown, context: MapContext) => unknown;

const ignore = (): void => {};

/**
 * The calls of one iteration, and the source they read. The code of the caller runs in the source, the mapper and the
 * listeners of each signal, and may stop the iteration from there: what it may have changed is read again after it.
 */
class Calls {
  readonly #open: () => unknown;
  readonly #asynchronous: boolean;
  readonly #mapper: Mapper;
  readonly #concurrency: number;
  readonly #signal: Signal | undefined;
  #source: { readonly iterator: { return?: unknown }; readonly next: () => unknown } | undefined;
  /** The calls whose results are not read yet, the next to read first. */
  #first: Call | undefined;
  #last: Call | undefined;
  #held = 0;
  #position = 0;
  /** An element read while no result was asked for: its call waits for the next request. */
  #element: { readonly value: unknown } | undefined;
  /** Whether an element more may be read: not once the source has ended, a failure is known or the iteration stops. */
  #reads = true;
  #stopped = false;
  /** Whether the source is to be closed: once it is open, until it ends, throws or is asked to close. */
  #unclosed: boolean | undefined;
  /** Whether the code of the source runs: an iterator is not asked to close from within itself. */
  #inside: boolean | undefined;
  /** Whether an asynchronous source owes an element, and whether it was asked to close and has not said it has. */
  #owes = false;
  #closing = false;
  /** What the source threw as it closed. */
  #thrown: { readonly error: unknown } | undefined;
  #asked: boolean | undefined;
  #wake: () => void = ignore;

  constructor(
    open: () => unknown,
    asynchronous: boolean,
    mapper: Mapper,
    concurrency: number,
    signal: Signal | undefined,
  ) {
    this.#open = open;
    this.#asynchronous = asynchronous;
    this.#mapper = mapper;
    this.#concurrency = concurrency;
    this.#signal = signal;
  }

  /** The answer of the next call; `undefined` after the last one. Throws the reason of the signal, once aborted. */
  async next(): Promise<Answer | undefined> {
    this.#asked = true;
    this.#fill();
    while (this.#waits()) {
      await this.#turn();
    }
    this.#asked = false;
    this.#signal?.throwIfAborted();
    const call = this.#first;
    if (call !== undefined) {
      this.#first = call.next;
      this.#held -= 1;
    }
    return call?.answer;
  }

  /** Starts no other call, aborts those that run, and asks the source to close; again, it only ends a wait. */
  stop(reason: unknown): void {
    this.#stopped = true;
    this.#reads = false;
    for (let call = this.#first; call !== undefined; call = call.next) {
      if (call.answer === undefined) {
        call.stopping.left = { reason };
        call.stopping.controller?.abort(reason);
      }
    }
    this.#first = undefined;
    this.#close();
    this.#wake();
  }

  /**
   * What the source threw as it closed, once it has: it is waited for unless it owes an element, which it may never
   * give, or the signal of the iteration is aborted, then or meanwhile.
   */
  async closed(): Promise<{ readonly error: unknown } | undefined> {
    while (this.#closing && !this.#owes && this.#signal?.aborted !== true) {
      await this.#turn();
    }
    return this.#thrown;
  }

  #turn(): Promise<void> {
    return new Promise((resolve) => (this.#wake = resolve));
  }

  /** Whether the reader waits for a result that is not there yet. */
  #waits(): boolean | undefined {
    return this.#asked && (this.#first === undefined ? this.#reads : this.#first.answer === undefined);
  }

  /** Starts calls up to the limit, as long as the source gives an element at once. */
  #fill(): void {
    while (this.#reads && !this.#owes && this.#held < this.#concurrency && this.#signal?.aborted !== true) {
      if (this.#element === undefined) {
        this.#run(() => this.#read());
      } else {
        const { value } = this.#element;
        this.#element = undefined;
        void this.#start(value);
      }
    }
  }

  /** Runs the code of the source: what it throws is a failure in the place of the element it had to give. */
  #run(step: () => void): void {
    this.#inside = true;
    try {
      step();
    } catch (error) {
      this.#unclosed = false;
      this.#settle(this.#add(), { failed: true, value: error });
    }
    this.#inside = false;
    if (this.#stopped) {
      this.#close();
    }
  }

  #read(): void {
    if (this.#source === undefined) {
      const iterator = this.#open();
      checkObject('items', iterator);
      this.#source = { iterator, next: (iterator as Iterator<unknown>).next };
      this.#unclosed = true;
      // What opens the source may stop the iteration: whether it goes on is read again before the first element.
      return;
    }
    const { iterator, next } = this.#source;
    const given = next.call(iterator);
    if (this.#asynchronous) {
      void this.#receive(given);
    } else {
      this.#take(given);
    }
  }

  /** What an asynchronous source gives, or throws, once it does. */
  async #receive(given: unknown): Promise<void> {
    let step: () => void;
    this.#owes = true;
    try {
      const result = await given;
      step = () => this.#take(result);
    } catch (error) {
      step = () => {
        throw error;
      };
    }
    this.#owes = false;
    if (this.#stopped) {
      return;
    }
    this.#run(step);
    if (this.#waits()) {
      this.#fill();
    }
    this.#wake();
  }

  #take(result: unknown): void {
    checkObject('items', result);
    const { done } = result as IteratorResult<unknown>;
    if (done) {
      this.#reads = false;
      this.#unclosed = false;
    } else if (this.#reads) {
      this.#element = { value: (result as IteratorResult<unknown>).value };
    }
  }

  async #start(item: unknown): Promise<void> {
    const index = this.#position;
    const call = this.#add();
    let answer: Answer;
    try {
      answer = { failed: false, value: await this.#mapper(item, contextOf(index, call.stopping)) };
    } catch (error) {
      answer = { failed: true, value: error };
    }
    this.#settle(call, answer);
  }

  #add(): Call {
    const call: Call = { answer: undefined, stopping: {}, next: undefined };
    this.#position += 1;
    this.#held += 1;
    if (this.#first === undefined) {
      this.#first = call;
    } else {
      this.#last!.next = call;
    }
    this.#last = call;
    return call;
  }

  #settle(call: Call, answer: Answer): void {
    call.answer = answer;
    if (answer.failed) {
      this.#reads = false;
    }
    this.#wake();
  }

  /** Asks the source to close, once; from within its own code, when that returns. */
  #close(): void {
    if (this.#inside || !this.#unclosed) {
      return;
    }
    this.#unclosed = false;
    const { iterator } = this.#source!;
    try {
      const close = iterator.return as (() => unknown) | null | undefined;
      if (close === undefined || close === null) {
        return;
      }
      const said = close.call(iterator);
      if (this.#asynchronous) {
        void this.#leave(said);
      } else {
        checkObject('items', said);
      }
    } catch (error) {
      this.#thrown = { error };
    }
  }

  /** Waits for an asynchronous source to say that it has closed. */
  async #leave(said: unknown): Promise<void> {
    this.#closing = true;
    try {
      checkObject('items', await said);
    } catch (error) {
      this.#thrown = { error };
    }
    this.#closing = false;
    this.#wake();
  }
}

async function* resultsOf(calls: Calls, signal: Signal | undefined): AsyncGenerator<unknown, undefined, undefined> {
  signal?.throwIfAborted();
  const stop = (): void => calls.stop(signal!.reason);
  signal?.addEventListener('abort', stop);
  let failure: { readonly error: unknown } | undefined;
  try {
    for (let answer = await calls.next(); answer !== undefined; answer = await calls.next()) {
      if (answer.failed) {
        throw answer.value;
      }
      yield answer.value;
    }
  } catch (error) {
    failure = { error };
  } finally {
    calls.stop(failure?.error);
    const thrown = await calls.closed();
    signal?.removeEventListener('abort', stop);
    // What the source throws as it closes would hide the failure. Here, since nothing runs after it for a reader that
    // stops.
    failure ??= thrown;
    if (failure !== undefined) {
      throw failure.error;
    }
  }
}

/**
 * What `mapper` answers for each element, in the order of the elements, with at most `concurrency` calls at a time.
 * Lazy: the source is read and calls start while a result is asked for, and nothing before the first one is. An
 * iteration that stops before the end, by its reader, a failure or `signal`, aborts the signal of the calls that run
 * and closes the source. `signal` is what stops a wait: a reader that asks to stop while a result is awaited gets that
 * result first, as from every asynchronous generator.
 * @pure
 * @sharing none
 * @complexity O(n) (n = elements read), and O(c) memory (c = `concurrency`)
 * @throws TypeError when `items` is not iterable, `mapper` is not a function or `signal` is not an `AbortSignal`
 * @throws RangeError when `concurrency` is not a whole number from 1
 * @throws what the source or `mapper` throws or rejects with, unchanged, when the result is asked for
 * @throws the reason of `signal`, once it is aborted
 * @since 0.1
 * @experimental
 * @example for await (const page of mapConcurrent(urls, (url) => fetch(url), { concurrency: 4 })) {}
 */
export function mapConcurrent<T, U>(
  items: Iterable<T> | AsyncIterable<T>,
  mapper: (item: T, context: MapContext) => U,
  options: MapConcurrentOptions,
): AsyncGenerator<Awaited<U>, undefined, undefined> {
  const { concurrency, signal } = options;
  checkFunction('mapper', mapper);
  checkCount('concurrency', concurrency, 1);
  if (signal !== undefined && typeof (signal as Signal | null)?.throwIfAborted !== 'function') {
    throw new TypeError('signal: not an AbortSignal');
  }
  const source = items as Partial<Iterable<T> & AsyncIterable<T>> | null | undefined;
  const later = source?.[Symbol.asyncIterator] ?? undefined;
  const open: unknown = later ?? source?.[Symbol.iterator];
  if (typeof open !== 'function') {
    throw new TypeError('items: not iterable');
  }
  const calls = new Calls(() => open.call(items), later !== undefined, mapper as Mapper, concurrency, signal);
  return resultsOf(calls, signal) as AsyncGenerator<Awaited<U>, undefined, undefined>;
}
