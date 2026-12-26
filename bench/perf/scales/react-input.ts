import type { Scales } from '../scale.ts';

// Count the scan independently of the browser's implementation of an options collection.
const select = new URL('./select.js', import.meta.resolve('@yaltaan/react/input'));
const { numericChoice } = (await import(select.href)) as typeof import('../../../packages/react/src/select.ts');

export default {
  specifier: '@yaltaan/react/input',
  works: {
    'useInput: n of O(n)': (n) => {
      const options = Array.from({ length: n }, (_, index) => ({ value: index + '.00' }));
      return () => numericChoice(options, n - 1);
    },
  },
} satisfies Scales;
