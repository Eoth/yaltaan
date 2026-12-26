import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { stop } from 'esbuild-wasm';
import { interactions } from '../pilot/interactions.ts';
import { nativePage, reactBundles } from './bundle.ts';
import { possible } from './judge.ts';

after(stop);
// Bundled first: what needs Node is told here on the other engines, before the harness, which no bundle carries.
const [esbuild, rollup] = await reactBundles(process.cwd(), nativePage);
// The DOM harness is type checked with bench/pilot. The workspace's Node tests have no browser globals.
const { reactHost, play, accept, comparePages, partialDate } = await import(
  new URL('./pages.mts', import.meta.url).href
);
const left = await reactHost(esbuild);
const right = await reactHost(rollup);
for (const item of interactions) test('interaction on React: ' + item.name, () => play(left, item));
let typed = 0;
for (const scenario of possible)
  test('acceptance on React: ' + scenario.name, async () => {
    if (await accept(right, scenario)) typed++;
  });
test('React opens only the drafts the inputs cannot give', () =>
  assert.deepEqual([typed, possible.length], [241, 264]));

test('React offers the same words, choices and controls as the Angular page', () => comparePages(left));

test('a date half typed in a blank input blocks Enter even before an input event', () => partialDate(left));
