import { findHidden, graphemeLength, normalizeWhitespace, slugify, truncate } from '@yaltaan/core/string';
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
      return () => findHidden(text);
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
    'slugify: n of O(n)': (n) => {
      const text = words(n);
      return () => slugify(text);
    },
    'slugify: n of O(n): nothing to keep': (n) => {
      const text = '- '.repeat(n);
      return () => slugify(text);
    },
    'truncate: m of O(m)': (m) => {
      const text = words(4000);
      return () => truncate(text, { maxGraphemes: m });
    },
    // Read in windows that double in length, which 1,024 characters fill whatever the size.
    'truncate: m of O(m): one character': {
      from: 1024,
      at: (m) => {
        const text = accents(m);
        return () => truncate(text, { maxGraphemes: 1, maxLength: 4 });
      },
    },
  },
};

export default scales;
