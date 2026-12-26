// Three independent writes to the same array. The mutable reference needs a fresh input for each one.
import { remove, set, update } from '@yaltaan/core/object';
import { set as assign, update as change } from 'es-toolkit/compat';
import type { PerfScenario, PerfVariant } from '../scenario.ts';

const path = [1] as const;
const increment = (value: number): number => value + 1;

const sides: Record<string, (rows: number[]) => () => unknown> = {
  native: (rows) => () => [rows.with(1, -1), rows.with(1, increment(rows[1]!)), rows.toSpliced(1, 1)],
  'es-toolkit': (rows) => () => {
    const shorter = rows.slice();
    shorter.splice(1, 1);
    return [assign(rows.slice(), path, -1), change(rows.slice(), path, increment), shorter];
  },
  yaltaan: (rows) => () => {
    const a = set(rows, path, -1);
    const b = update(rows, path, increment);
    const c = remove(rows, path);
    if (!a.ok || !b.ok || !c.ok) throw new Error('missing array element');
    return [a.value, b.value, c.value];
  },
};

const variants: Record<string, PerfVariant> = {};
for (const [dataset, length] of Object.entries({ micro: 2, realistic: 50, pathological: 1000 })) {
  for (const [name, prepare] of Object.entries(sides)) {
    variants[`${name}/${dataset}`] = () => prepare(Array.from({ length }, (_, i) => i));
  }
}
const scenario: PerfScenario = { calls: { micro: 1000, realistic: 100, pathological: 10 }, variants };
export default scenario;
