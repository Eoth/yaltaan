import { equal } from '@yaltaan/core/equal';
import { names, nested, onRecord, record, type Scales } from '../scale.ts';

interface Link {
  next?: Link;
}

/** `length` objects, each naming the next one, the last one the first. */
function ring(length: number): Link {
  const links = Array.from({ length }, (): Link => ({}));
  links.forEach((link, index) => {
    link.next = links[(index + 1) % length]!;
  });
  return links[0]!;
}

const scales: Scales = {
  specifier: '@yaltaan/core/equal',
  works: {
    'equal: n of O(n)': onRecord((n) => {
      const [a, b] = [record(n, 1), record(n, 1)];
      return () => equal(a, b);
    }),
    'equal: n of O(n): a chain': (n) => {
      const [a, b] = [nested(n, 1), nested(n, 1)];
      return () => equal(a, b);
    },
    'equal: n of O(n): a map of sets': (n) => {
      const [a, b] = [0, 1].map(() => new Map(names(n).map((name) => [name, new Set([name])])));
      return () => equal(a, b);
    },
    // Two rings whose lengths have no common divisor: each object of one meets each object of the other.
    'equal: n of O(n × m)': {
      from: 32,
      at: (n) => {
        const [a, b] = [ring(n), ring(9)];
        return () => equal(a, b);
      },
    },
    'equal: m of O(n × m)': {
      from: 32,
      at: (m) => {
        const [a, b] = [ring(9), ring(m)];
        return () => equal(a, b);
      },
    },
  },
};

export default scales;
