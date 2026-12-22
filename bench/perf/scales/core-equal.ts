import { equal } from '@yaltaan/core/equal';
import { names, nested, onRecord, record, type Scales } from '../scale.ts';

type Link = Record<string, unknown>;

/** `length` objects, each naming the `ahead` ones after it, the last one going back to the first. */
function ring(length: number, ahead = 1): Link {
  const links = Array.from({ length }, (): Link => ({}));
  links.forEach((link, index) => {
    for (let step = 1; step <= ahead; step += 1) {
      link[`next${step}`] = links[(index + step) % length];
    }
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
    'equal: n of O(n × m): each object naming three': {
      from: 32,
      at: (n) => {
        const [a, b] = [ring(n, 3), ring(9, 3)];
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
