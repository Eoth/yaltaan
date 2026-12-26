// Alarm readings from a sensor with a decimal point. All three datasets contain valid finite decimals within
// the precision of Number, so the baseline need not recognize syntax or check whether a digit was lost.
import { approxEqual, inRange, parseNumber } from '@yaltaan/core/number';
import { seededRandom, type PerfScenario, type PerfVariant } from '../scenario.ts';

type Accept = (text: string) => boolean;
const bounds = { min: 0, max: 100, exclusive: 'max' } as const;
const tolerance = { absolute: 0.1, relative: 0.02 };

const sides: Readonly<Record<string, Accept>> = {
  native: (text) => {
    const x = Number(text);
    return x >= 0 && x < 100 && Math.abs(x - 20) <= Math.max(0.1, 0.02 * Math.max(Math.abs(x), 20));
  },
  yaltaan: (text) => {
    const result = parseNumber(text);
    return result.ok && inRange(result.value, bounds) && approxEqual(result.value, 20, tolerance);
  },
};

const datasets: Readonly<Record<string, (accept: Accept) => PerfVariant>> = {
  micro: (accept) => () => () => accept('20.1'),
  realistic: (accept) => () => {
    const random = seededRandom(12);
    const readings = Array.from({ length: 100 }, () => (19 + 2 * random()).toFixed(3));
    return () => readings.map(accept);
  },
  pathological: (accept) => () => {
    const text = '20.' + '0'.repeat(997);
    return () => accept(text);
  },
};

const scenario: PerfScenario = {
  calls: { micro: 20000, realistic: 200, pathological: 200 },
  variants: Object.fromEntries(
    Object.entries(datasets).flatMap(([dataset, build]) =>
      Object.entries(sides).map(([side, accept]) => [`${side}/${dataset}`, build(accept)] as const),
    ),
  ),
};

export default scenario;
