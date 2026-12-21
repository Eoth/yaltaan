// The test reporter of the repository: Node's `spec` report, plus one record per adversarial category test that the
// run finished, for the verification gate. A record is read from the event of the test itself, so that a declaration
// in a file the runner never loaded leaves none. Records are written only when the gate asks for them, so that a run
// by hand shows the usual report alone.
//
// On a runner of GitHub Actions, each test that fails is an annotation of its job as well: the log of a job asks for a
// token, its annotations do not, so that anyone reads which test failed and why. GitHub keeps ten a step.
//
// One reporter rather than two: two reporters each need a destination flag, and the test command would no longer fit
// on one line of package.json.
import path from 'node:path';
import { Transform, type TransformCallback } from 'node:stream';
import { spec, type TestEvent } from 'node:test/reporters';

import { DEFERRED_PREFIX, NOT_APPLICABLE_PREFIX, parseTestName, RECORD_PREFIX, RECORDS_VARIABLE } from './record.ts';
import type { AdversarialRecord, Outcome } from './record.ts';

function outcomeOf(passed: boolean, skip: unknown, todo: unknown): Outcome {
  if (typeof todo === 'string' && todo.startsWith(DEFERRED_PREFIX)) {
    return 'deferred';
  }
  if (skip !== undefined && skip !== false) {
    return typeof skip === 'string' && skip.startsWith(NOT_APPLICABLE_PREFIX) ? 'n/a' : 'skipped';
  }
  if (todo !== undefined && todo !== false) {
    return 'skipped';
  }
  return passed ? 'tested' : 'failed';
}

/** The record of one finished test, or `undefined` for a test that is not an adversarial category. */
export function recordOf(event: TestEvent): AdversarialRecord | undefined {
  if (event.type !== 'test:pass' && event.type !== 'test:fail') {
    return undefined;
  }
  const identity = parseTestName(event.data.name);
  if (identity === undefined) {
    return undefined;
  }
  const { skip, todo } = event.data;
  return { ...identity, outcome: outcomeOf(event.type === 'test:pass', skip, todo) };
}

/** The longest message of an annotation, in UTF-16 code units: the values compared can be as long as they like. */
const LONGEST = 1000;

const escaped = (text: string): string => text.replace(/[%\r\n]/g, (character) => encodeURIComponent(character));

/**
 * The workflow command that annotates a job with a test that failed, its file from `root`; `undefined` for any other
 * event, a test still to do, and one that fails by a test inside it alone, which has its own.
 */
export function annotationOf(event: TestEvent, root: string): string | undefined {
  if (event.type !== 'test:fail' || (event.data.todo !== undefined && event.data.todo !== false)) {
    return undefined;
  }
  const { name, file, line, details } = event.data;
  const error = details.error as Error & { readonly failureType?: string };
  if (error.failureType === 'subtestsFailed') {
    return undefined;
  }
  const properties = [
    ...(file === undefined ? [] : [['file', path.relative(root, file).split(path.sep).join('/')] as const]),
    ...(line === undefined ? [] : [['line', String(line)] as const]),
    ['title', name] as const,
  ].map(([key, value]) => `${key}=${escaped(value).replace(/[:,]/g, encodeURIComponent)}`);
  return `::error ${properties.join(',')}::${escaped(error.message.slice(0, LONGEST))}`;
}

export default class Reporter extends Transform {
  readonly #human: Transform = new spec();
  readonly #records: boolean = process.env[RECORDS_VARIABLE] === '1';
  readonly #annotates: boolean = process.env['GITHUB_ACTIONS'] === 'true';

  constructor() {
    super({ writableObjectMode: true });
    this.#human.on('data', (chunk: string | Buffer) => this.push(chunk));
  }

  override _transform(event: TestEvent, _encoding: BufferEncoding, callback: TransformCallback): void {
    const record = this.#records ? recordOf(event) : undefined;
    if (record !== undefined) {
      this.push(`${RECORD_PREFIX}${JSON.stringify(record)}\n`);
    }
    const annotation = this.#annotates ? annotationOf(event, process.cwd()) : undefined;
    if (annotation !== undefined) {
      this.push(`${annotation}\n`);
    }
    this.#human.write(event, (error) => callback(error ?? null));
  }

  // The spec report prints its summary when it ends: this stream ends after it.
  override _flush(callback: TransformCallback): void {
    this.#human.once('end', () => callback());
    this.#human.end();
  }
}
