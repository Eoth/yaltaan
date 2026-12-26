import { BUNDLERS } from '../../scripts/lib/bundle.ts';
import type { Budget, SizeRow } from '../../scripts/size-report.ts';

export const pages = ['Angular library', 'Signal Forms', 'Signal Forms by hand', 'React library', 'TanStack'] as const;
export type PageName = (typeof pages)[number];
export interface Trial {
  readonly scenarios: Partial<Record<PageName, boolean>>;
  readonly lines: { library: number; native: number };
  readonly bytes: Partial<Record<PageName, readonly number[]>>;
  readonly budgets: ReadonlyMap<string, Budget>;
  readonly sizes: readonly SizeRow[];
}

export function verdict({ scenarios, lines, bytes, budgets, sizes }: Trial): string[] {
  const failures: string[] = [];
  for (const name of pages) if (!scenarios[name]) failures.push('1. Scenarios incomplete or failed on ' + name);
  if (!(lines.library < lines.native)) failures.push('2. The library must take fewer application lines');
  for (const [library, native] of [
    ['Angular library', 'Signal Forms by hand'],
    ['React library', 'TanStack'],
  ] as const) {
    for (const [i, bundler] of BUNDLERS.entries()) {
      const left = bytes[library]?.[i];
      const right = bytes[native]?.[i];
      if (!(left && right && left <= right))
        failures.push(`3. Missing or heavier page for ${library} under ${bundler}`);
    }
  }
  const names = new Set([
    'yaltaan/form-realistic',
    'yaltaan/form-array',
    'yaltaan/angular-adapter',
    'yaltaan/react-adapter',
  ]);
  for (const name of budgets.keys()) if (name.startsWith('yaltaan/form-')) names.add(name);
  for (const name of names) {
    const budget = budgets.get(name);
    for (const bundler of BUNDLERS) {
      const measured = sizes.find((row) => row.scenario === name && row.bundler === bundler);
      if (!budget || !measured || measured.brotli > budget.brotli) {
        failures.push(
          `4. ${name} (${bundler}) ${measured?.brotli ?? 'unknown'} B, budget ${budget?.brotli ?? 'missing'} B`,
        );
      }
    }
  }
  return failures;
}
