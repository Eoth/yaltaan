// The thread the code of the page runs in, so that a loop without end never blocks the page, which stops the thread.
import { evaluate, run, show, type Outcome } from './evaluate.ts';

/** What the page sends: examples, each under its name, or the code of the playground. */
export type Order =
  { readonly examples: readonly (readonly [name: string, code: string])[] } | { readonly code: string };
/** What an example or the code of the playground gives. */
export type Answer =
  | ({ readonly kind: 'result'; readonly name: string } & Outcome)
  | { readonly kind: 'error'; readonly text: string; readonly name?: string }
  | { readonly kind: 'line'; readonly text: string };
/** What the page receives: `ready` first, then the answers, and `end` last. */
export type Message = Answer | { readonly kind: 'ready' } | { readonly kind: 'end' };

interface Scope {
  postMessage(message: Message): void;
  importScripts(address: string): void;
  onmessage: ((event: { readonly data: Order }) => void) | null;
  onerror: ((message: string) => boolean) | null;
}
const thread = globalThis as unknown as Scope;
const send = (message: Message) => thread.postMessage(message);

// Loading the library does not read Temporal: only a call does.
if (typeof Temporal === 'undefined') thread.importScripts('temporal.js');

const LINES = 500;
let lines = 0;
function print(kind: 'line' | 'error', values: readonly unknown[]): void {
  lines += 1;
  if (lines <= LINES) send({ kind, text: values.map((value) => show(value)).join(' ') });
}
console.log = console.info = (...values: unknown[]) => print('line', values);
console.warn = console.error = (...values: unknown[]) => print('error', values);

// An error thrown after the code returned, by a timer for instance.
thread.onerror = (message) => {
  send({ kind: 'error', text: message.replace(/^Uncaught /, '') });
  send({ kind: 'end' });
  return true;
};
thread.onmessage = async ({ data }) => {
  if ('code' in data) {
    await run(data.code).catch((error: unknown) => print('error', [error]));
  } else {
    const all = data.examples.map(async ([name, code]) => {
      try {
        send({ kind: 'result', name, ...(await evaluate(code)) });
      } catch (error) {
        send({ kind: 'error', name, text: String(error) });
      }
    });
    await Promise.all(all);
  }
  send({ kind: 'end' });
};
send({ kind: 'ready' });
