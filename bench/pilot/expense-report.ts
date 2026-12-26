import { createRequire } from 'node:module';
import type * as TypeScript from '@typescript/typescript6';
import { stop } from 'esbuild-wasm';
import { acceptances, interactions } from '../../examples/second-pilot/scenarios.ts';
import { measure } from '../../scripts/size-report.ts';
import { build, catalogue, entries, mount, play } from './expenses.ts';
import { declarations, namesOf, usedBy } from './lines.ts';

const ts = createRequire(import.meta.url)('@typescript/typescript6') as typeof TypeScript;

function count(entry: string): number {
  const root = process.cwd();
  let total = 0;
  for (const [file, statements] of usedBy(root, entry)) {
    const lines = declarations(root, file);
    let own = 0;
    for (const statement of statements) {
      if (
        ts.isImportDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement)
      )
        continue;
      own += lines.get(namesOf(statement).join(', '))!;
    }
    console.log(file, own);
    total += own;
  }
  return total;
}

type Built = Awaited<ReturnType<typeof build>>[number];

function times(pages: Built[]): void {
  const costs = new Map(pages.map((page) => [page, [] as number[]]));
  const lines = Array.from({ length: 20 }, (_, i) => ({
    key: String(i),
    unit: 'USD' as const,
    quantity: '10',
    receipt: 'R' + i,
  }));
  for (let pass = 0; pass < 9; pass++) {
    for (const page of pass % 2 ? pages.toReversed() : pages) {
      const view = mount(page.Page, { lines });
      try {
        globalThis.gc?.();
        const start = performance.now();
        for (let turn = 0; turn < 40; turn++) {
          view.act({ row: 9, field: 'quantity', value: turn % 2 ? '10' : '10.05' });
        }
        costs.get(page)!.push((performance.now() - start) / 40);
        view.check({ lines, stage: 'Editing' });
      } finally {
        view.close();
      }
    }
  }
  for (const [page, samples] of costs) {
    samples.sort((a, b) => a - b);
    console.log(entries[pages.indexOf(page)], 'esbuild, ms/edit, best and median', samples[0], samples[4]);
  }
}

try {
  const pages = [];
  for (const entry of entries) {
    const built = await build(entry);
    for (const { Page } of built) for (const scenario of catalogue) play(Page, scenario);
    console.log(
      entry,
      count(entry),
      'lines, esbuild / Rollup B',
      built.map(({ code }) => measure(code).brotli),
    );
    pages.push(built[0]!);
  }
  console.log(acceptances.length, 'acceptances and', interactions.length, 'interactions per bundle');
  if (process.argv.includes('--time')) times(pages);
} finally {
  await stop();
}
