// The lazy functions of collections against their es-toolkit equivalents (`chunk`, `windowed`, `zip`) on generated
// arrays, each read to its end. Their rules, for any iterable and for what stops half-way, are those of the language,
// judged by test262 (scripts/test262.sh, docs/test262/iterator.tsv).
// Blind spots: only arrays without holes are drawn, `undersized` and the modes of `zip` but `longest` have no
// equivalent, and sizes that both refuse are refused with errors of different names: none is drawn here.
import { chunk, windowed, zip as theirZip } from 'es-toolkit';

import { createJudge, fc } from '@yaltaan/testing';

import { chunks, windows, zip } from './index.ts';

const judge = createJudge(new URL('./lazy.ts', import.meta.url), 'es-toolkit');
const items = fc.array(fc.constantFrom<unknown>(0, 1, 'a', undefined, null), { maxLength: 12 });
const sized = fc.record({ items, size: fc.integer({ min: 1, max: 14 }) });

judge.compare('chunks', {
  input: sized,
  ours: ({ items, size }) => [...chunks(items, size)],
  theirs: ({ items, size }) => chunk(items, size),
});

judge.compare('windows', {
  input: sized,
  ours: ({ items, size }) => [...windows(items, size)],
  theirs: ({ items, size }) => windowed(items, size),
});

judge.compare('zip', {
  input: fc.array(items, { maxLength: 5 }),
  ours: (sources) => [...zip(sources)],
  theirs: (sources) => theirZip(...sources),
  differences: [
    {
      text:
        'the rows stop with the shortest source unless `mode` says otherwise; es-toolkit goes on to the end of the ' +
        'longest, `undefined` in the place of what is missing',
      applies: (sources) => new Set(sources.map((source) => source.length)).size > 1,
      expected: (rows, sources) => (rows as unknown[][]).slice(0, Math.min(...sources.map((source) => source.length))),
    },
  ],
});
