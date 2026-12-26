// `node:test` as the tests use it, on any engine: tests one after the other, each with those inside it, skipped or to
// do with a reason, hooks at the end of the file, methods watched, and `setTimeout` moved by hand. Node's own runner
// judges it: the same files give the same tests with the same outcomes (scripts/check-engines.ts, engine `node`).
//
// What is not written here is refused rather than passed over: an option nobody reads would change what a test says.
import { needs, setRunning, stoppedLoading } from './needs.ts';

export type Outcome = 'passed' | 'failed' | 'skipped' | 'todo';

/** A test that ran, its name after those of the tests around it. */
export interface Ran {
  readonly name: string;
  readonly outcome: Outcome;
  /** Why it was skipped, or left to do; the error of one that failed. */
  readonly reason?: string;
}

/** What a file gave: its tests, or why it could not load. */
export interface Played {
  /** Whether the engine has a Temporal of its own. */
  readonly temporal: boolean;
  readonly tests: readonly Ran[];
  /** What stopped it as it loaded: `needs node:fs`. */
  readonly stopped?: string;
  /** The error it failed to load with, or that no test answers for. */
  readonly error?: string;
}

type Test = (context: Context) => unknown;

interface Options {
  readonly skip?: boolean | string;
  readonly todo?: boolean | string;
  /** The milliseconds it may last. */
  readonly timeout?: number;
}

const OPTIONS: ReadonlySet<string> = new Set<keyof Options>(['skip', 'todo', 'timeout']);

interface Registered {
  readonly name: string;
  readonly options: Options;
  readonly run: Test | undefined;
}

export const SEPARATOR = ' > ';
/**
 * A skip for what the engine has or lacks, which is looked for before it is believed: `no Temporal here`, `document
 * here`, `no V8 here`.
 */
const OF_ENGINE = /^(no )?([\w.]+) here$/;

// Taken before any test: the laws of dates put an implementation of Temporal in place of the engine's.
const globalsAtFirst = new Set(Object.getOwnPropertyNames(globalThis));

function isHere(path: string): boolean {
  if (path === 'V8') {
    // No global is its own: the engines built on it name themselves.
    return /Node\.js|Deno|Chrome/.test(navigator.userAgent);
  }
  const [first = '', ...rest] = path.split('.');
  let value: unknown = (globalThis as Record<string, unknown>)[first];
  for (const name of rest) {
    value = (value as Record<string, unknown> | undefined)?.[name];
  }
  return globalsAtFirst.has(first) && value !== undefined;
}

const LONGEST = 2000;

function told(error: unknown): string {
  if (!(error instanceof Error)) {
    return `thrown: ${String(error)}`;
  }
  const stack = (error.stack ?? '').split('\n').filter((line) => /^\s+at |@/.test(line));
  const cause = error.cause === undefined ? [] : [`cause: ${told(error.cause)}`];
  return [`${error.name}: ${error.message.slice(0, LONGEST)}`, ...cause, ...stack.slice(0, 6)].join('\n');
}

const registered: Registered[] = [];
const hooks: (() => unknown)[] = [];
const ran: Ran[] = [];
/** Errors that no promise awaited: they fail the test that runs when they are told, as with Node's runner. */
let astray: unknown[] = [];
let playing = false;

function read(args: readonly unknown[]): Registered {
  const rest = [...args];
  const name = typeof rest[0] === 'string' ? (rest.shift() as string) : undefined;
  const options = typeof rest[0] === 'object' && rest[0] !== null ? (rest.shift() as Options) : {};
  const run = rest.shift() as Test | undefined;
  const unknown = Object.keys(options).filter((key) => !OPTIONS.has(key));
  if (name === undefined || rest.length > 0 || (run !== undefined && typeof run !== 'function')) {
    throw new TypeError('a test is given as (name, function) or (name, options, function)');
  }
  if (unknown.length > 0) {
    throw new TypeError(`${name}: the option ${unknown.join(', ')} has no stand-in`);
  }
  return { name, options, run };
}

type Instead = (this: unknown, ...args: never[]) => unknown;

interface Watched {
  (...args: never[]): unknown;
  readonly mock: {
    readonly calls: { readonly this: unknown; readonly arguments: readonly unknown[]; readonly result: unknown }[];
    callCount(): number;
    resetCalls(): void;
  };
}

/**
 * Watches the method `object[name]`, or its getter, which goes on doing what it did, or does what `instead` does;
 * `restore` puts it back.
 */
function watch(
  object: object,
  name: PropertyKey,
  part: 'value' | 'get' = 'value',
  instead?: Instead,
): { readonly watched: Watched; readonly restore: () => void } {
  let holder: object | null = object;
  while (holder !== null && !Object.hasOwn(holder, name)) {
    holder = Object.getPrototypeOf(holder) as object | null;
  }
  const own = Object.getOwnPropertyDescriptor(object, name);
  const found = holder === null ? undefined : Object.getOwnPropertyDescriptor(holder, name)!;
  const original = found?.[part] as unknown;
  if (found === undefined || typeof original !== 'function') {
    throw new TypeError(`${String(name)} is not a ${part === 'get' ? 'getter' : 'method'}`);
  }
  if (instead !== undefined && typeof instead !== 'function') {
    throw new TypeError('the options of a mock have no stand-in');
  }
  const calls: { this: unknown; arguments: readonly unknown[]; result: unknown }[] = [];
  const mock = {
    calls,
    callCount: () => calls.length,
    resetCalls: () => void calls.splice(0),
  };
  const kept = (receiver: unknown, args: readonly unknown[], call: () => unknown): unknown => {
    const entry = { this: receiver, arguments: args, result: undefined as unknown };
    // Written down when it ends, as Node does, a call that throws included.
    try {
      entry.result = call();
      return entry.result;
    } finally {
      calls.push(entry);
    }
  };
  const watched = new Proxy(instead ?? (original as Instead), {
    apply: (target, receiver, args: unknown[]) =>
      kept(receiver, args, () => Reflect.apply(target, receiver, args) as unknown),
    construct: (target, args: unknown[], newTarget) =>
      kept(undefined, args, () => Reflect.construct(target, args, newTarget) as unknown) as object,
    get: (target, key, receiver) => (key === 'mock' ? mock : (Reflect.get(target, key, receiver) as unknown)),
  }) as unknown as Watched;
  const replaced = part === 'get' ? { get: watched as () => unknown } : { value: watched, writable: true };
  Object.defineProperty(object, name, { ...found, ...replaced, configurable: true });
  const restore = (): void => {
    if (own === undefined) {
      Reflect.deleteProperty(object, name);
    } else {
      Object.defineProperty(object, name, own);
    }
  };
  return { watched, restore };
}

/** What a test is given: tests inside it, hooks for its end, what it watches until then, a word nobody reads here. */
class Context {
  readonly #path: string;
  readonly #inside: Promise<void>[] = [];
  readonly #restore: (() => void)[] = [];
  readonly #after: (() => unknown)[] = [];
  #last: Promise<void> = Promise.resolve();
  failures = 0;

  constructor(path: string) {
    this.#path = path;
  }

  readonly mock = {
    method: (object: object, name: PropertyKey, instead?: Instead): Watched =>
      this.#watch(object, name, 'value', instead),
    getter: (object: object, name: PropertyKey, instead?: Instead): Watched =>
      this.#watch(object, name, 'get', instead),
  };

  #watch(object: object, name: PropertyKey, part: 'value' | 'get', instead: Instead | undefined): Watched {
    const { watched, restore } = watch(object, name, part, instead);
    this.#restore.push(restore);
    return watched;
  }

  diagnostic(_message: string): void {}

  /** A hook at the end of this test, those inside it included. */
  after(run: () => unknown): void {
    this.#after.push(run);
  }

  test(...args: unknown[]): Promise<void> {
    const inner = read(args);
    this.#last = this.#last.then(async () => {
      this.failures += (await play(inner, `${this.#path}${SEPARATOR}`)) ? 0 : 1;
    });
    this.#inside.push(this.#last);
    return this.#last;
  }

  async end(): Promise<void> {
    // A test may start others while the last ones run.
    for (let index = 0; index < this.#inside.length; index += 1) {
      await this.#inside[index];
    }
    for (const run of this.#after) {
      await run();
    }
    this.#restore.reverse().forEach((restore) => restore());
  }
}

const { setTimeout: wait, clearTimeout: stopWaiting } = globalThis;

/** What `run` gives, or an error once `timeout` milliseconds have gone by, those spent without a pause included. */
async function within(run: () => unknown, timeout: number | undefined): Promise<void> {
  if (timeout === undefined) {
    await run();
    return;
  }
  const started = performance.now();
  const late = (): Error => new Error(`longer than ${timeout} ms`);
  let timer: ReturnType<typeof wait> | undefined;
  const cut = new Promise<never>((_, reject) => {
    timer = wait(() => reject(late()), timeout);
  });
  try {
    await Promise.race([run(), cut]);
  } finally {
    stopWaiting(timer);
  }
  if (performance.now() - started > timeout) {
    throw late();
  }
}

/** Runs a test, writes down what it gave after what those inside it gave, and tells whether it holds. */
async function play({ name, options, run }: Registered, before: string): Promise<boolean> {
  const path = `${before}${name}`;
  const say = (outcome: Outcome, reason?: string): boolean => {
    ran.push(reason === undefined ? { name: path, outcome } : { name: path, outcome, reason });
    return outcome !== 'failed';
  };
  const { skip = false, todo = false } = options;
  const skipped = (reason: string): boolean => {
    const [, no, what] = OF_ENGINE.exec(reason) ?? [];
    return what !== undefined && isHere(what) === (no !== undefined)
      ? say('failed', `skipped for "${reason}", which is not so`)
      : say('skipped', reason);
  };
  if (skip !== false) {
    return skipped(skip === true ? '' : skip);
  }
  if (todo !== false) {
    if (run !== undefined) {
      return say('failed', 'a test to do that runs has no stand-in');
    }
    return say('todo', todo === true ? '' : todo);
  }
  const running: { stopped?: string } = {};
  const context = new Context(path);
  let failure: { readonly error: unknown } | undefined;
  const around = setRunning(running);
  try {
    await within(() => run?.(context), options.timeout);
  } catch (error) {
    failure = { error };
  }
  try {
    await context.end();
  } catch (error) {
    failure ??= { error };
  }
  // An unhandled rejection is told once the jobs of the promises are done.
  await afterJobs();
  setRunning(around);
  const strays = astray;
  astray = [];
  if (running.stopped !== undefined) {
    return skipped(running.stopped);
  }
  if (failure !== undefined) {
    return say('failed', told(failure.error));
  }
  if (strays.length > 0) {
    return say('failed', `not awaited: ${strays.map(told).join('\n')}`);
  }
  return context.failures > 0 ? say('failed', `${context.failures} inside it failed`) : say('passed');
}

/** A port of messages, by the names that browsers and Node share. */
interface Port {
  onmessage: (() => void) | null;
  postMessage(message: unknown): void;
  close(): void;
}

/** Resolves once what is waiting to run has run: a message goes round the event loop, at no cost of a timer. */
export function afterJobs(): Promise<void> {
  return new Promise((resolve) => later(() => resolve()));
}

/** `setImmediate`, which browsers lack: `run` is called on the next turn of the event loop. */
export function later(run: (...args: unknown[]) => void, ...args: unknown[]): void {
  const { port1, port2 } = new MessageChannel() as unknown as Record<'port1' | 'port2', Port>;
  port1.onmessage = () => {
    port1.close();
    run(...args);
  };
  port2.postMessage(undefined);
}

export function test(...args: unknown[]): Promise<void> {
  if (playing) {
    throw new Error('a test was declared after the file had loaded');
  }
  registered.push(read(args));
  return Promise.resolve();
}

export default test;

/** A hook at the end of the file. */
export function after(run: () => unknown): void {
  hooks.push(run);
}

interface Due {
  readonly at: number;
  readonly run: () => void;
}

const timers = ((): object => {
  const due = new Map<number, Due>();
  let now = 0;
  let last = 0;
  let before: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'> | undefined;
  return {
    enable({ apis }: { readonly apis: readonly string[] }): void {
      if (apis.join() !== 'setTimeout') {
        needs('node:test, to stop the clock');
      }
      before = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
      const set = (run: (...args: unknown[]) => void, delay = 0, ...args: unknown[]): number => {
        last += 1;
        due.set(last, { at: now + delay, run: () => run(...args) });
        return last;
      };
      Object.assign(globalThis, { setTimeout: set, clearTimeout: (id: number) => void due.delete(id) });
    },
    tick(ms = 1): void {
      now += ms;
      for (;;) {
        const [first] = [...due].filter(([, { at }]) => at <= now).sort(([, a], [, b]) => a.at - b.at);
        if (first === undefined) {
          return;
        }
        due.delete(first[0]);
        first[1].run();
      }
    },
    reset(): void {
      due.clear();
      Object.assign(globalThis, before);
    },
  };
})();

export const mock = {
  timers,
  method: (object: object, name: PropertyKey, instead?: Instead): Watched =>
    watch(object, name, 'value', instead).watched,
  getter: (object: object, name: PropertyKey, instead?: Instead): Watched =>
    watch(object, name, 'get', instead).watched,
};

type Told = { readonly reason?: unknown; readonly error?: unknown; preventDefault?(): void };
type Listens = (type: string, listener: (event: Told) => void) => void;

/** Has the engine tell the errors that nothing awaited, whichever way it does. */
function hearErrors(): void {
  const hear = (event: Told): void => {
    event.preventDefault?.();
    astray.push(event.reason ?? event.error);
  };
  const { process: node, addEventListener: listen } = globalThis as {
    readonly process?: { on?(event: string, listener: (error: unknown) => void): void };
    readonly addEventListener?: Listens;
  };
  if (listen !== undefined) {
    listen.call(globalThis, 'unhandledrejection', hear);
    listen.call(globalThis, 'error', hear);
  }
  node?.on?.('unhandledRejection', (error) => astray.push(error));
  node?.on?.('uncaughtException', (error) => astray.push(error));
}

/** Runs what the file declared, once it has loaded or failed to with `failure`. */
async function playFile(failure?: { readonly error: unknown }): Promise<Played> {
  const temporal = globalsAtFirst.has('Temporal');
  const stopped = stoppedLoading();
  if (stopped !== undefined) {
    return { temporal, tests: [], stopped };
  }
  if (failure !== undefined) {
    return { temporal, tests: [], error: told(failure.error) };
  }
  playing = true;
  const errors: string[] = [];
  for (const each of registered) {
    await play(each, '');
  }
  for (const hook of hooks) {
    try {
      await hook();
    } catch (error) {
      errors.push(`after the tests: ${told(error)}`);
    }
  }
  await afterJobs();
  errors.push(...astray.map((error) => `not awaited: ${told(error)}`));
  return errors.length > 0 ? { temporal, tests: ran, error: errors.join('\n') } : { temporal, tests: ran };
}

hearErrors();
(globalThis as { playFile?: typeof playFile }).playFile = playFile;
