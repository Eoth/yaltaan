// Look up product codes on a page. Every side starts empty, keeps the same number of answers, and reports the
// number of misses too. es-toolkit takes a cache from its caller, so it uses the same LRU as memo.
import { createLru, memo } from '@yaltaan/core/cache';
import { memoize } from 'es-toolkit';
import { seededRandom, type PerfScenario, type PerfVariant } from '../scenario.ts';

type Lookup = (code: number) => number;
type Remember = (lookup: Lookup, max: number) => Lookup;

const native: Remember = (lookup, max) => {
  const values = new Map<number, number>();
  return (key) => {
    let value = values.get(key);
    if (value === undefined) {
      value = lookup(key);
      if (values.size === max) {
        values.delete(values.keys().next().value!);
      }
    } else {
      values.delete(key);
    }
    values.set(key, value);
    return value;
  };
};

const sides: Record<string, Remember> = {
  native,
  'es-toolkit': (lookup, max) => memoize(lookup, { cache: createLru<number, number>({ max }) }),
  yaltaan: (lookup, max) => memo(lookup, { cache: createLru({ max }) }),
};

function page(size: number, distinct: number): number[] {
  const random = seededRandom(size);
  return Array.from({ length: size }, () => Math.floor(random() * distinct));
}

const datasets = {
  micro: { codes: [1, 2, 1, 3, 1], max: 2 },
  realistic: { codes: page(100, 30), max: 20 },
  pathological: { codes: page(2000, 10000), max: 500 },
};

const variants: Record<string, PerfVariant> = {};
for (const [side, remember] of Object.entries(sides)) {
  for (const [dataset, { codes, max }] of Object.entries(datasets)) {
    variants[`${side}/${dataset}`] = () => () => {
      let misses = 0;
      const price = remember((code) => {
        misses += 1;
        return code + 1;
      }, max);
      let total = 0;
      for (const code of codes) {
        total += price(code);
      }
      return { total, misses };
    };
  }
}

const scenario: PerfScenario = {
  calls: { micro: 5000, realistic: 250, pathological: 10 },
  variants,
};

export default scenario;
