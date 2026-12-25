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

/** `length` errors, each the cause of the one before it. */
function causes(length: number): Error {
  let error = new Error('last');
  for (let index = 1; index < length; index += 1) {
    error = new TypeError('failed', { cause: error });
  }
  return error;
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
    'equal: n of O(n): the bytes of a buffer': (n) => {
      const [a, b] = [new ArrayBuffer(n), new ArrayBuffer(n)];
      return () => equal(a, b);
    },
    'equal: n of O(n): a chain of errors': (n) => {
      const [a, b] = [causes(n), causes(n)];
      return () => equal(a, b);
    },
    // The platform writes the text in a few instructions a parameter, beside some thousands for the call.
    'equal: n of O(n): the parameters of a search': {
      from: 8192,
      at: (n) => {
        const [a, b] = [0, 1].map(() => new URLSearchParams(names(n).map((name): [string, string] => [name, name])));
        return () => equal(a, b);
      },
    },
    'equal: n of O(n): headers': (n) => {
      const [a, b] = [0, 1].map(() => new Headers(names(n).map((name): [string, string] => [name, name])));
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
