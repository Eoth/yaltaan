import type { PerfScenario, PerfVariant } from './scenario.ts';

/** Keep the per-index cost visible even when each entry is only a number. */
export function dense(sides: Record<string, (rows: number[], middle: number) => () => unknown>): PerfScenario {
  const variants: Record<string, PerfVariant> = {};
  for (const [dataset, length] of Object.entries({ micro: 2, realistic: 100, pathological: 10_000 })) {
    for (const [name, prepare] of Object.entries(sides)) {
      variants[`${name}/${dataset}`] = () =>
        prepare(
          Array.from({ length }, (_, i) => i),
          length / 2,
        );
    }
  }
  return { calls: { micro: 5000, realistic: 500, pathological: 20 }, variants };
}
