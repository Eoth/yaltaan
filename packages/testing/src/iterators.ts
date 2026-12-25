// Iterators that keep the protocol of the language, bend it or break it, drawn step by step, and a log of all that is
// done to them. What a function must do of one is what `for…of` or `for await` does: the loop of the language is the
// judge, on the same draw.
import fc from 'fast-check';

import { HostileError } from './hostile.ts';

/** One answer of `next`: an element, the end, or what an iterator should not do. */
type Step =
  | { readonly kind: 'gives' | 'ends'; readonly done: unknown }
  | { readonly kind: 'is no object'; readonly answer: unknown }
  | { readonly kind: 'next throws' | 'done throws' | 'value throws' | 'rejects' };

type Close = 'answers' | 'answers no object' | 'throws' | 'rejects' | 'absent' | 'null' | 'no function';

export interface DrawnIterator {
  readonly opens: 'an object' | 'a function' | 'no object' | 'without next' | 'throws';
  readonly steps: readonly Step[];
  readonly close: Close;
}

const gives = fc.constantFrom<unknown>(false, false, false, 0, '', null, undefined).map((done) => ({
  kind: 'gives' as const,
  done,
}));
const ends = fc.constantFrom<unknown>(true, true, 1, 'yes', {}).map((done) => ({ kind: 'ends' as const, done }));
const wrong: fc.Arbitrary<Step> = fc.oneof(
  fc.constantFrom<unknown>(undefined, null, 1, 'text', true).map((answer) => ({
    kind: 'is no object' as const,
    answer,
  })),
  fc
    .constantFrom('next throws' as const, 'done throws' as const, 'value throws' as const, 'rejects' as const)
    .map((kind) => ({ kind })),
);

/** A drawn iterator: a few elements, then its end or a fault. */
export const drawnIterator: fc.Arbitrary<DrawnIterator> = fc.record({
  opens: fc.oneof(
    { weight: 12, arbitrary: fc.constant('an object' as const) },
    { weight: 1, arbitrary: fc.constantFrom('a function', 'no object', 'without next', 'throws') },
  ),
  steps: fc
    .tuple(fc.array(gives, { maxLength: 5 }), fc.oneof(ends, wrong))
    .map(([elements, last]): readonly Step[] => [...elements, last]),
  close: fc.constantFrom<Close>(
    'answers',
    'answers',
    'answers no object',
    'throws',
    'rejects',
    'absent',
    'null',
    'no function',
  ),
});

/**
 * The source of `drawn`, opened as many times as asked, that writes each operation in `log`: `next` is read, `next` is
 * called, `done` is read… Asynchronous, each answer comes in a promise, which `rejects` rejects.
 */
export function sourceOf(
  { opens, steps, close }: DrawnIterator,
  log: string[],
  asynchronous = false,
): Iterable<unknown> & AsyncIterable<unknown> {
  const told = <T>(operation: string, answer: T): T => (log.push(operation), answer);
  const fail = (operation: string): never => {
    log.push(operation);
    throw new HostileError(operation);
  };
  const later = (answer: unknown): unknown => (asynchronous ? Promise.resolve(answer) : answer);
  const refused = (what: string): unknown => (asynchronous ? Promise.reject(new HostileError(what)) : fail(what));
  const open = (): unknown => {
    let index = 0;
    const next = (): unknown => {
      const place = index++;
      const step = steps[place] ?? { kind: 'ends', done: true };
      log.push(`next ${place}`);
      switch (step.kind) {
        case 'next throws':
          return fail('next throws');
        case 'rejects':
          return refused('next rejects');
        case 'is no object':
          return later(step.answer);
        default:
          return later({
            get done() {
              return step.kind === 'done throws' ? fail('done throws') : told('done', 'done' in step && step.done);
            },
            get value() {
              return step.kind === 'value throws' ? fail('value throws') : told('value', place);
            },
          });
      }
    };
    const closing = (): unknown => {
      log.push('close');
      switch (close) {
        case 'throws':
          return fail('close throws');
        case 'rejects':
          return refused('close rejects');
        case 'answers no object':
          return later(1);
        default:
          return later({});
      }
    };
    const iterator = opens === 'a function' ? (): void => {} : {};
    Object.defineProperties(iterator, {
      next: { get: () => told('read next', opens === 'without next' ? undefined : next) },
      return: {
        get: () =>
          told(
            'read return',
            close === 'absent' ? undefined : close === 'null' ? null : close === 'no function' ? 1 : closing,
          ),
      },
    });
    log.push('open');
    return opens === 'throws' ? fail('open throws') : opens === 'no object' ? 1 : iterator;
  };
  return { [asynchronous ? Symbol.asyncIterator : Symbol.iterator]: open } as unknown as Iterable<unknown> &
    AsyncIterable<unknown>;
}

/** What came out of a reading: the results, then how it ended. An error of the engine counts by its name alone. */
export function outcomeOf(read: readonly unknown[], end: unknown): readonly unknown[] {
  return [...read, end instanceof Error && !(end instanceof HostileError) ? end.name : end];
}
