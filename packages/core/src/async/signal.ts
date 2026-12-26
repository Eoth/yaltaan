// The signal that the asynchronous functions of the package take and give.

/**
 * The `AbortSignal` of the library the application reads, the DOM's or Node's; in one that reads neither, where nothing
 * makes a signal, what is read of any, so that these declarations compile. Nothing is declared for all: an application,
 * or another package, that names `AbortSignal` without its library is still told so.
 */
export type Signal = typeof globalThis extends { readonly AbortSignal: { readonly prototype: infer S } }
  ? S
  : { readonly aborted: boolean; readonly reason: unknown };

/**
 * What stops a call.
 * @since 0.1
 * @stable
 */
export interface CallOptions {
  /**
   * An `AbortSignal`: aborted, it rejects the call at once with its `reason`; aborted already, nothing starts. It is
   * heard by a listener of its own, which one added before may keep the event from (`stopImmediatePropagation`): the
   * call then rejects at the next event of its wait, if there is one.
   */
  readonly signal?: Signal | undefined;
}

export function checkSignal(signal: unknown): void {
  if (signal !== undefined && typeof (signal as Signal | null)?.throwIfAborted !== 'function') {
    throw new TypeError('signal: not an AbortSignal');
  }
}

// What waits for each signal. A target reads through its listeners to add one or remove one, and thousands of calls may
// be given the same signal: one listener tells them all.
let waiting: WeakMap<Signal, Set<() => void>> | undefined;

/** Tells all, each letting go of itself: what one of them throws keeps none of the others from hearing. */
function tell(this: Signal): void {
  const waits = waiting!.get(this)!;
  try {
    waits.forEach((end) => end());
  } finally {
    if (waits.size) {
      tell.call(this);
    }
  }
}

/** Has `end` called when `signal` is aborted, after those already held, and gives what lets go of it. */
export function hear(signal: Signal, end: () => void): () => void {
  waiting ??= new WeakMap();
  const waits = waiting.get(signal) ?? new Set();
  waiting.set(signal, waits.add(end));
  // The same listener is added once, however many times it is.
  signal.addEventListener('abort', tell);
  return () => {
    waits.delete(end);
    if (!waits.size) {
      signal.removeEventListener('abort', tell);
    }
  };
}
