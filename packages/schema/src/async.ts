import { withTimeout, type DelayOptions, type TaskContext } from '@yaltaan/core/async';
import { mapConcurrent } from '@yaltaan/core/collection';
import { err, type Result } from '@yaltaan/core/result';

import {
  checkedRun,
  configure,
  fail,
  MAX_ISSUES,
  option,
  readResult,
  standardIssue,
  startRead,
  type ParseOptions,
  type Schema,
  type SchemaIssue,
  type SchemaPath,
  type StandardOptions,
  type StandardResult,
  type StandardSchema,
  type StandardTypes,
} from './read.ts';

type Predicate<O> = (value: O, options: TaskContext & { readonly context: unknown }) => PromiseLike<boolean>;

interface Check<O> {
  readonly test: Predicate<O>;
  readonly path?: SchemaPath;
}

/**
 * A completed schema with independent asynchronous checks. Read it with `parseAsync` or Standard Schema.
 * @since 0.2
 * @stable
 */
export interface AsyncSchema<I = unknown, O = I> extends StandardSchema<I, O> {
  // Written out, as in `Schema`.
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    /**
     * Reads the whole value with default options and uses issue codes as messages.
     * @pure
     * @sharing structural
     * @complexity O(n) (n = checks), plus the local read, predicates and conversion of issue paths
     * @throws what the read or a check throws or rejects with, as a rejection
     */
    readonly validate: (input: unknown, options?: StandardOptions) => Promise<StandardResult<O>>;
    readonly types?: StandardTypes<I, O> | undefined;
  };
  readonly '~base': Schema<I, O>;
  readonly '~checks': readonly Required<Check<O>>[];
}

/**
 * Options for one asynchronous read. Only own properties count. The signal and deadline cover all checks together.
 * @since 0.2
 * @stable
 */
export interface ParseAsyncOptions extends ParseOptions, DelayOptions {
  /** A positive safe integer. One by default, with `abortEarly` or with a zero issue limit. */
  readonly concurrency?: number;
  /** Milliseconds from the start of the read. No deadline by default. */
  readonly timeout?: number;
}

function copyPath(path?: SchemaPath): SchemaPath {
  if (path === undefined) return Object.freeze([]);
  if (!Array.isArray(path)) throw new TypeError('expected a path');
  const copy: (string | number)[] = [];
  const length = path.length;
  if (!Number.isSafeInteger(length) || length < 0) throw new TypeError('invalid path length');
  for (let i = 0; i < length; i++) {
    const key: unknown = path[i];
    if (typeof key !== 'string' && typeof key !== 'number') throw new TypeError('invalid path segment');
    copy.push(key);
  }
  return Object.freeze(copy);
}

/**
 * Checks the decoded output, once per predicate, only after the whole synchronous schema succeeds.
 * Supply one predicate or a nonempty list of `{ test, path? }`. False reports `schema.refinement` at that path.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = checks and declared path segments)
 * @throws TypeError for an invalid schema, empty list, invalid predicate or path
 * @throws RangeError for more than 1,000 checks
 * @since 0.2
 * @stable
 */
export function refineAsync<I, O>(
  schema: Schema<I, O>,
  checks: Predicate<NoInfer<O>> | readonly Check<NoInfer<O>>[],
): AsyncSchema<I, O> {
  checkedRun(schema);
  const list = typeof checks === 'function' ? [{ test: checks }] : checks;
  if (!Array.isArray(list)) throw new TypeError('expected a list of checks');
  const count = list.length;
  if (!Number.isSafeInteger(count) || count < 1) throw new TypeError('expected a nonempty list of checks');
  if (count > MAX_ISSUES) throw new RangeError('too many checks');
  const copy: Required<Check<O>>[] = [];
  for (let index = 0; index < count; index++) {
    const check = option(list, index) as Check<O>;
    const { test } = check;
    if (typeof test !== 'function') throw new TypeError('expected a predicate');
    copy.push(Object.freeze({ test, path: copyPath(option(check, 'path')) }));
  }
  const refined: AsyncSchema<I, O> = {
    '~base': schema,
    '~checks': Object.freeze(copy),
    '~standard': {
      version: 1,
      vendor: 'yaltaan',
      validate: async (input) => {
        const result = await parseAsync(refined, input);
        return result.ok ? { value: result.value } : { issues: result.error.map(standardIssue) };
      },
    },
  };
  return refined;
}

type Answer<O> = Result<O, readonly SchemaIssue[]>;

/**
 * Reads locally, then checks the output in declaration order. Pass the supplied signal on to the operation.
 * A rejection is delivered at its position, after earlier answers. An abort ends the wait immediately.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = checks), plus the local read and predicates, O(c) memory for c outstanding checks
 * @throws RangeError for invalid concurrency or timeout, TypeError for invalid limits, signal or answer
 * @throws option access and callback errors, the abort reason or a TimeoutError, as rejections
 * @since 0.2
 * @stable
 */
export async function parseAsync<I, O>(
  schema: AsyncSchema<I, O>,
  input: unknown,
  options?: ParseAsyncOptions,
): Promise<Answer<O>> {
  const source = option(options, 'signal');
  // Node 22 accepts lookalikes in any(). Check the receiver before composing a private signal for the listeners.
  if (source !== undefined) AbortSignal.prototype.throwIfAborted.call(source);
  const signal = source === undefined ? undefined : AbortSignal.any([source]);
  try {
    const timeout = option(options, 'timeout');
    if (timeout === undefined) {
      const result = await read(schema, input, options, signal);
      signal?.throwIfAborted();
      return result;
    }
    return withTimeout(({ signal }) => read(schema, input, options, signal), timeout, {
      signal,
      clock: option(options, 'clock'),
    });
  } catch (error) {
    throw signal?.aborted ? signal.reason : error;
  }
}

async function read<I, O>(
  schema: AsyncSchema<I, O>,
  input: unknown,
  options: ParseAsyncOptions | undefined,
  signal: DelayOptions['signal'],
): Promise<Answer<O>> {
  if (signal?.aborted) throw signal.reason;
  const reading = options ? configure(options) : startRead();
  const { context, issues } = reading;
  const abortEarly = reading.limit === 0;
  const requested = option(options, 'concurrency');
  const concurrency = requested === undefined ? 1 : requested;
  const checks = schema['~checks'];
  // Opening the window checks its options. The first request for an answer starts the work.
  const answers = mapConcurrent(checks, ({ test }, { signal }) => test(value, { context, signal }), {
    concurrency: abortEarly && Number.isSafeInteger(concurrency) && concurrency > 1 ? 1 : concurrency,
    signal,
  });
  if (signal?.aborted) throw signal.reason;
  const local = readResult(schema['~base']['~run'], input, reading);
  if (signal?.aborted) throw signal.reason;
  if (!local.ok) return local;
  const { value } = local;
  let index = 0;
  for await (const answer of answers) {
    if (typeof answer !== 'boolean') throw new TypeError('expected a boolean');
    if (!answer) {
      if (issues.length === reading.maxIssues) {
        fail(reading, 'schema.refinement');
        break;
      }
      issues.push({ code: 'schema.refinement', path: checks[index]!.path });
      if (abortEarly) break;
    }
    index++;
  }
  return issues.length ? err(issues) : local;
}
