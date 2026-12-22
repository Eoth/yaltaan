import { findHidden, graphemeLength, normalizeWhitespace, slugify, truncate } from '@yaltaan/core/string';
import type { Scales } from '../scale.ts';

/** Words with accents, a letter written with a combining one, and spaces of two kinds. */
const words = (count: number): string => 'Été à la\u00A0 plage e\u0301gare\u0301 '.repeat(count / 8);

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
    'normalizeWhitespace: n of O(n)': (n) => {
      const text = words(n);
      return () => normalizeWhitespace(text);
    },
    'slugify: n of O(n)': (n) => {
      const text = words(n);
      return () => slugify(text);
    },
    'truncate: m of O(m)': (m) => {
      const text = words(4000);
      return () => truncate(text, { maxGraphemes: m });
    },
  },
};

export default scales;
