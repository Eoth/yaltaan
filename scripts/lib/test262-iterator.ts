// The functions of @yaltaan/core/collection that follow methods of the language, installed under their names in the
// realm of a test, so that test262 judges them: `Iterator.prototype.chunks`, `Iterator.prototype.windows` and
// `Iterator.zip` (ADR 0064).
//
// An iterator without `Symbol.iterator`, which the tests write by hand and the methods take, is wrapped into an
// iterable, which is what the functions take: nothing else stands between a test and them.
import path from 'node:path';

import { build } from 'esbuild-wasm';

export const ITERATOR_TESTS: readonly string[] = [
  'built-ins/Iterator/prototype/chunks',
  'built-ins/Iterator/prototype/windows',
  'built-ins/Iterator/zip',
];

const both = (...tests: readonly string[]): string[] =>
  ['chunks', 'windows'].flatMap((name) => tests.map((test) => `built-ins/Iterator/prototype/${name}/${test}`));
const ofZip = (...tests: readonly string[]): string[] => tests.map((test) => `built-ins/Iterator/zip/${test}`);

/** The tests that do not pass, by what is decided otherwise (ADR 0064): each has its reason, and no other fails. */
export const DIFFERENCES: Readonly<Record<string, readonly string[]>> = {
  'a source is opened at the first step, not at the call: one that nobody reads is neither opened nor closed': [
    ...both(
      'argument-effect-order',
      'get-next-method-throws',
      'iterator-return-method-throws',
      'return-is-forwarded-to-underlying-iterator',
      'return-is-not-forwarded-after-exhaustion',
    ),
    ...ofZip('iterables-iteration', 'suspended-start-iterator-close-calls-next'),
    ...ofZip('suspended-start-iterator-close-calls-return'),
  ],
  'no source is open yet, and none is to close, when an argument is refused or the reading of one throws': [
    ...both('argument-validation-failure-close-throws', 'argument-validation-failure-closes-underlying'),
    ...ofZip('iterables-iteration-get-iterator-flattenable-abrupt-completion'),
    ...ofZip('iterables-iteration-iterator-step-value-abrupt-completion'),
    ...ofZip('padding-iteration-get-iterator-abrupt-completion'),
    ...ofZip('padding-iteration-iterator-close-abrupt-completion'),
    ...ofZip('padding-iteration-iterator-step-value-abrupt-completion'),
  ],
  '`padding` is not read when there is no source to fill the place of': ofZip('padding-iteration'),
  'options that are no object are read as options without a mode, as everywhere in the library': ofZip('options'),
  'the sequence is a generator, not an object with the prototype of the helpers': ofZip('result-is-iterator'),
};

/** What `DIFFERENCES` says and the run does not: a test that fails without a reason, or passes with one. */
export function unexplained(failed: readonly string[]): string[] {
  const explained = Object.values(DIFFERENCES).flat();
  return [
    ...failed.filter((test) => !explained.includes(test)).map((test) => `${test} fails, and has no reason`),
    ...explained.filter((test) => !failed.includes(test)).map((test) => `${test} passes, and has a reason not to`),
    ...explained.filter((test, index) => explained.indexOf(test) !== index).map((test) => `${test} has two reasons`),
  ];
}

const INSTALL = `import { chunks, windows, zip } from './packages/core/src/collection/lazy.ts';
const define = (target, methods) => {
  for (const [name, value] of Object.entries(methods)) {
    Object.defineProperty(target, name, { value, writable: true, configurable: true });
  }
};
const isBare = (source) => source !== null && typeof source === 'object' && source[Symbol.iterator] === undefined;
const iterable = (source) => (isBare(source) ? { [Symbol.iterator]: () => source } : source);
const each = (sources) => ({
  *[Symbol.iterator]() {
    for (const source of sources) {
      yield iterable(source);
    }
  },
});
define(Iterator, {
  zip(iterables) {
    return zip(Object(iterables) === iterables ? each(iterables) : iterables, arguments[1]);
  },
});
define(Iterator.prototype, {
  chunks(chunkSize) {
    return chunks(iterable(this), chunkSize);
  },
  windows(windowSize) {
    return windows(iterable(this), windowSize, { undersized: arguments[1] });
  },
});`;

/** The script that installs them in a realm. */
export async function iteratorScript(repository: string): Promise<string> {
  const { outputFiles } = await build({
    stdin: { contents: INSTALL, resolveDir: path.resolve(repository), loader: 'js' },
    bundle: true,
    write: false,
    format: 'iife',
    // The code of a module is strict, and a method called on `null` or on `0` receives it as it is.
    banner: { js: '"use strict";' },
  });
  return outputFiles[0]!.text;
}
