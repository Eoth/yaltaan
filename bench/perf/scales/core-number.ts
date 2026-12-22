import { parseNumber } from '@yaltaan/core/number';
import type { Scales } from '../scale.ts';

const scales: Scales = {
  specifier: '@yaltaan/core/number',
  works: {
    'parseNumber: n of O(n)': (n) => {
      const text = `0.${'7'.repeat(n)}`;
      return () => parseNumber(text, { maxLength: Number.POSITIVE_INFINITY });
    },
    'parseNumber: n of O(n): zeros': (n) => {
      const text = `${'0'.repeat(n)}.${'0'.repeat(n)}1`;
      return () => parseNumber(text, { maxLength: Number.POSITIVE_INFINITY });
    },
  },
};

export default scales;
