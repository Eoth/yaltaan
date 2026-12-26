import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stop } from 'esbuild-wasm';
import { BUNDLERS } from '../../scripts/lib/bundle.ts';
import { build, catalogue, entries, play } from './expenses.ts';

// Register both pages together. A test registered before the next build can finish the run while that build waits.
const pages = [];
try {
  for (const entry of entries) {
    const bundles = await build(entry);
    assert.deepEqual(
      bundles.map(({ bundler }) => bundler),
      BUNDLERS,
    );
    for (const { Page, bundler } of bundles) pages.push({ entry, Page, bundler });
  }
} finally {
  await stop();
}

for (const { entry, Page, bundler } of pages) {
  for (const scenario of catalogue) test(entry + ' ' + bundler + ' ' + scenario.name, () => play(Page, scenario));
}
