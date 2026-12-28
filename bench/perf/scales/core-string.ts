import {
  findHidden,
  graphemeLength,
  normalizeWhitespace,
  parseJson,
  slugify,
  truncate,
  urlPath,
} from '@yaltaan/core/string';
import type { Scales } from '../scale.ts';

/** Words with accents, a letter written with a combining one, and spaces of two kinds. */
const words = (count: number): string => 'Été à la\u00A0 plage e\u0301gare\u0301 '.repeat(count / 8);

/** One character a reader sees: a letter under `count` accents. */
const accents = (count: number): string => `e${'\u0301'.repeat(count)}`;

const scales: Scales = {
  specifier: '@yaltaan/core/string',
  works: {
    'findHidden: n of O(n)': (n) => {
      const text = 'a\u200Bb '.repeat(n);
      return () => Array.from(findHidden(text));
    },
    'findHidden: n of O(n): nothing hidden': (n) => {
      const text = words(n);
      return () => Array.from(findHidden(text));
    },
    'graphemeLength: n of O(n)': (n) => {
      const text = words(n);
      return () => graphemeLength(text);
    },
    'graphemeLength: n of O(n): one character': (n) => {
      const text = accents(n);
      return () => graphemeLength(text);
    },
    'normalizeWhitespace: n of O(n)': (n) => {
      const text = words(n);
      return () => normalizeWhitespace(text);
    },
    'normalizeWhitespace: n of O(n): blanks': (n) => {
      const text = ' \u00A0'.repeat(n);
      return () => normalizeWhitespace(text);
    },
    'parseJson: n of O(n)': (n) => {
      const text = JSON.stringify(Array.from({ length: n }, (_, i) => i % 10));
      return () => parseJson(text);
    },
    'urlPath: n of O(n)': (n) => {
      const parts = Array<string>(n).fill('a/b');
      return () => urlPath(parts);
    },
    'urlPath: n of O(n): one segment': (n) => {
      const parts = ['a/b'.repeat(n * 4)];
      return () => urlPath(parts);
    },
    'slugify: n of O(n)': (n) => {
      const text = words(n);
      return () => slugify(text);
    },
    'slugify: n of O(n): letters to spell': (n) => {
      const text = '\u0259\u0253\u01C3 '.repeat(n / 4);
      return () => slugify(text);
    },
    'slugify: n of O(n): nothing to keep': (n) => {
      const text = '- '.repeat(n);
      return () => slugify(text);
    },
    'slugify: n of O(n): marks to sort': (n) => {
      const text = `\u0259${'\u0301\u0323\uFF9E'.repeat(n)}`;
      return () => slugify(text);
    },
    'slugify: n of O(n): a run of marks to sort after another': (n) => {
      const text = `\u0259${'\u0301'.repeat(n)}${'\u0323'.repeat(n)}`;
      return () => slugify(text);
    },
    'truncate: m of O(m + o)': (m) => {
      const text = words(4000);
      return () => truncate(text, { maxGraphemes: m });
    },
    // Read in windows that double in length, which 1,024 characters fill whatever the size.
    'truncate: o of O(m + o)': (o) => {
      const omission = accents(o);
      return () => truncate('a long text', { maxGraphemes: 3, omission });
    },
    'truncate: m, o of O(m + o)': (size) => {
      const [text, omission] = [words(4000), accents(size)];
      return () => truncate(text, { maxGraphemes: size, omission });
    },
    'truncate: m of O(m + o): one character': {
      from: 1024,
      at: (m) => {
        const text = accents(m);
        return () => truncate(text, { maxGraphemes: 1, maxLength: 4 });
      },
    },
  },
};

export default scales;
