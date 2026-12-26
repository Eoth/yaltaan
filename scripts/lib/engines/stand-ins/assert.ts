// `node:assert/strict` as the tests use it, on any engine. Node's own judges it on drawn values
// (scripts/tests/engine-stand-ins.test.ts); an assertion that has no stand-in here fails to load.
import { isDeepStrictEqual } from './equality.ts';

export { isDeepStrictEqual };

export class AssertionError extends Error {
  override readonly name = 'AssertionError';
  readonly code = 'ERR_ASSERTION';
  readonly actual: unknown;
  readonly expected: unknown;

  constructor(message: string, actual?: unknown, expected?: unknown) {
    super(message);
    this.actual = actual;
    this.expected = expected;
  }
}

const LONGEST = 400;

function shown(value: unknown, depth = 3): string {
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'function') {
    return `[function ${value.name}]`;
  }
  if (typeof value !== 'object' || value === null) {
    return Object.is(value, -0) ? '-0' : String(value);
  }
  if (depth === 0) {
    return '…';
  }
  try {
    if (value instanceof Error) {
      return `[${value.name}: ${value.message}]`;
    }
    if (Array.isArray(value)) {
      return `[${value.map((item) => shown(item, depth - 1)).join(', ')}]`;
    }
    const name = Object.prototype.toString.call(value).slice(8, -1);
    const entries =
      value instanceof Map || value instanceof Set
        ? [...value].map((entry) => shown(entry, depth - 1))
        : Object.entries(value).map(([key, item]) => `${key}: ${shown(item, depth - 1)}`);
    return `${name === 'Object' ? '' : `${name} `}{ ${entries.join(', ')} }`;
  } catch {
    return '[an object that cannot be read]';
  }
}

type Message = string | Error | undefined;

function refuse(message: Message, otherwise: string, actual?: unknown, expected?: unknown): never {
  if (message instanceof Error) {
    throw message;
  }
  const values = arguments.length < 3 ? '' : `\n  actual: ${short(actual)}\n  expected: ${short(expected)}`;
  throw new AssertionError(`${message ?? otherwise}${values}`, actual, expected);
}

function short(value: unknown): string {
  const text = shown(value);
  return text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text;
}

export function ok(value: unknown, message?: Message): asserts value {
  if (!value) {
    refuse(message, 'a true value was expected', value, true);
  }
}

export function equal(actual: unknown, expected: unknown, message?: Message): void {
  if (!Object.is(actual, expected)) {
    refuse(message, 'not the same value', actual, expected);
  }
}

export function notEqual(actual: unknown, expected: unknown, message?: Message): void {
  if (Object.is(actual, expected)) {
    refuse(message, 'the same value', actual, expected);
  }
}

export function deepEqual(actual: unknown, expected: unknown, message?: Message): void {
  if (!isDeepStrictEqual(actual, expected)) {
    refuse(message, 'not deeply equal', actual, expected);
  }
}

export function notDeepEqual(actual: unknown, expected: unknown, message?: Message): void {
  if (isDeepStrictEqual(actual, expected)) {
    refuse(message, 'deeply equal', actual, expected);
  }
}

export const strictEqual = equal;
export const deepStrictEqual = deepEqual;
export const notStrictEqual = notEqual;
export const notDeepStrictEqual = notDeepEqual;

export function match(text: string, pattern: RegExp, message?: Message): void {
  if (typeof text !== 'string' || !pattern.test(text)) {
    refuse(message, `no match of ${pattern}`, text, pattern);
  }
}

export function doesNotMatch(text: string, pattern: RegExp, message?: Message): void {
  if (typeof text !== 'string' || pattern.test(text)) {
    refuse(message, `a match of ${pattern}`, text, pattern);
  }
}

export function fail(message: Message = 'Failed'): never {
  return refuse(message, 'Failed');
}

/** What an error is held against: its class, a pattern of its text, a function that says true, or its fields. */
type Expected = RegExp | object | ((error: unknown) => boolean);

function checkThrown(error: unknown, expected: Expected | undefined, message: Message): void {
  if (expected === undefined) {
    return;
  }
  if (expected instanceof RegExp) {
    if (!expected.test(String(error))) {
      refuse(message, `an error that ${expected} does not match`, error, expected);
    }
    return;
  }
  if (typeof expected === 'function') {
    const { prototype } = expected as { readonly prototype?: object };
    if (prototype !== undefined && error instanceof (expected as unknown as new () => object)) {
      return;
    }
    const isClass = Object.prototype.isPrototypeOf.call(Error, expected) || (expected as unknown) === Error;
    if (isClass || (expected as (error: unknown) => unknown).call({}, error) !== true) {
      refuse(message, `not an error that ${expected.name || 'the function'} accepts`, error, expected);
    }
    return;
  }
  const fields = expected instanceof Error ? ['name', 'message', ...Object.keys(expected)] : Object.keys(expected);
  if (fields.length === 0) {
    throw new TypeError('an error is held against at least one field');
  }
  for (const field of fields) {
    const wanted = (expected as Record<string, unknown>)[field];
    const held = (error as Record<string, unknown> | null | undefined)?.[field];
    const isMatch = wanted instanceof RegExp && typeof held === 'string';
    const isHeld = Object(error) === error && field in (error as object);
    if (!isHeld || !(isMatch ? wanted.test(held) : isDeepStrictEqual(held, wanted))) {
      refuse(message, `an error with another ${field}`, held, wanted);
    }
  }
}

/** The second argument is a message when it is text, as for Node. */
function readExpected(expected: unknown, message: Message): readonly [Expected | undefined, Message] {
  return typeof expected === 'string' ? [undefined, expected] : [expected as Expected | undefined, message];
}

export function throws(run: () => unknown, expected?: Expected | string, message?: Message): void {
  const [wanted, said] = readExpected(expected, message);
  let thrown: { readonly error: unknown } | undefined;
  try {
    run();
  } catch (error) {
    thrown = { error };
  }
  if (thrown === undefined) {
    refuse(said, 'nothing was thrown');
  }
  checkThrown(thrown.error, wanted, said);
}

export function doesNotThrow(run: () => unknown, message?: Message): void {
  try {
    run();
  } catch (error) {
    refuse(message, 'an error was thrown', error, undefined);
  }
}

export async function rejects(
  promise: PromiseLike<unknown> | (() => PromiseLike<unknown>),
  expected?: Expected | string,
  message?: Message,
): Promise<void> {
  const [wanted, said] = readExpected(expected, message);
  const promised = typeof promise === 'function' ? promise() : promise;
  if (typeof (promised as Partial<PromiseLike<unknown>> | null)?.then !== 'function') {
    throw new TypeError('a promise was expected');
  }
  let rejected: { readonly error: unknown } | undefined;
  try {
    await promised;
  } catch (error) {
    rejected = { error };
  }
  if (rejected === undefined) {
    refuse(said, 'the promise was not rejected');
  }
  checkThrown(rejected.error, wanted, said);
}
