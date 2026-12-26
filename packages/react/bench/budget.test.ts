import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { stop } from 'esbuild-wasm';

import { bundleScenario } from '../../../scripts/lib/bundle.ts';
import { PackageIndex } from '../../../scripts/lib/packages.ts';
import { repositoryRoot as root } from '../../../scripts/lib/workspace.ts';
import { BUDGET_FILE, measure, parseBudgets } from '../../../scripts/size-report.ts';

test('the reading hooks fit the design ceiling and the smaller reference bundle times one and a half', async (t) => {
  t.after(() => stop());
  const name = 'yaltaan/react-adapter';
  const { budgets } = parseBudgets(readFileSync(path.join(root, BUDGET_FILE), 'utf8'));
  const budget = budgets.get(name)!.brotli;
  const packages = new PackageIndex();
  const sizes = async (entry: string, external: string[]) =>
    (await bundleScenario({ root, packages, entry, external })).map(({ code }) => measure(code).brotli);
  const reference = await sizes(path.join(import.meta.dirname, 'tanstack.js'), [
    'react',
    '@tanstack/form-core',
    '@tanstack/store',
    'use-sync-external-store',
  ]);
  const bridge = await sizes(path.join(root, 'bench/size', name + '.js'), ['react']);
  t.diagnostic(`B brotli, esbuild / Rollup: TanStack ${reference.join(' / ')}, bridge ${bridge.join(' / ')}`);
  const input = await sizes(path.join(import.meta.dirname, 'input.js'), ['react']);
  const all = await sizes(path.join(import.meta.dirname, 'all.js'), ['react']);
  t.diagnostic(`B brotli, esbuild / Rollup: input ${input.join(' / ')}, all three hooks ${all.join(' / ')}`);
  assert.ok(Math.max(...input, ...all) <= budget);
  const ceiling = (bytes: number) => 10 * Math.ceil((1.5 * bytes) / 10);
  assert.equal(budget, Math.min(1500, ceiling(Math.max(...reference))));
  assert.ok(Math.max(...bridge) <= Math.min(budget, ceiling(Math.min(...reference))));
});
