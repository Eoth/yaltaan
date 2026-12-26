/// <reference lib="esnext.temporal" preserve="true" />
// The Temporal implementations a law of `@yaltaan/temporal` runs on: the polyfill always, through its implementation
// entry, as its main entry hands back the native Temporal where there is one; the native one where the runtime has it.
// A separate subpath, so that a test of another package does not load the polyfill.
import { Temporal as Polyfill } from 'temporal-polyfill/implementation';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const native = (globalThis as { Temporal?: typeof Temporal }).Temporal;

/** The module, if any, whose Temporal is judged alone: a polyfill that no lockfile holds. */
const file = process.env['YALTAAN_TEMPORAL'];
const given = file === undefined ? undefined : ((await import(pathToFileURL(file).href)) as { Temporal: unknown });
const polyfill = (given === undefined ? Polyfill : given.Temporal) as typeof Temporal;

/** The implementations of this runtime, by name; one alone, `given`, when `YALTAAN_TEMPORAL` names its module. */
export const IMPLEMENTATIONS: readonly (readonly [string, typeof Temporal])[] = [
  [given === undefined ? 'polyfill' : 'given', polyfill],
  ...(native === undefined || given !== undefined ? [] : [['native', native] as const]),
];

/** Declares a test per implementation, with `globalThis.Temporal` set to it: what the package reads when called. */
export function testOnEach(name: string, check: (temporal: typeof Temporal) => void): void {
  for (const [implementation, temporal] of IMPLEMENTATIONS) {
    test(`${name} (${implementation})`, () => {
      (globalThis as { Temporal?: typeof Temporal }).Temporal = temporal;
      check(temporal);
    });
  }
}

/** The other implementation of this runtime, for a test of mixing them; undefined under a Node without Temporal. */
export const OTHER_IMPLEMENTATION: readonly [typeof Temporal, typeof Temporal] | undefined =
  native === undefined ? undefined : [native, polyfill];
