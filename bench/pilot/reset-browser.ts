// Pass the path to Zone.js's browser bundle as the first argument.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { build, stop } from 'esbuild-wasm';

import { located } from '../../scripts/lib/engines/pins.ts';
import { expected, trials, type mount, type Trial } from './field-reset.ts';

type Page = Awaited<ReturnType<typeof mount>>;
const playwright = located('playwright');
const executablePath = located('chromium');
const zone = process.argv[2];
assert.ok(playwright && executablePath && zone);
const { chromium } = await import(pathToFileURL(playwright).href);
const browser = await chromium.launch({ executablePath });
try {
  const bundle = await build({
    entryPoints: ['bench/pilot/field-reset.ts'],
    globalName: 'table',
    bundle: true,
    write: false,
  });
  const errors: string[] = [];
  for (const mode of ['angular', 'zone', 'react', 'strict'] as const) {
    const page = await browser.newPage({ locale: 'en-US' });
    page.on('pageerror', (e: Error) => errors.push(e.message));
    if (mode === 'zone') await page.addScriptTag({ path: zone });
    await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
    let count = 0;
    for (const trial of trials(mode)) {
      let baseline = 0;
      for (const bound of [false, true]) {
        const fixture = await page.evaluateHandle(
          ([trial, bound]: [Trial, boolean]) => {
            const { table } = window as unknown as { table: { mount: typeof mount } };
            return table.mount(trial, bound);
          },
          [trial, bound],
        );
        await page.locator('#i1').press('-');
        await page.locator('#i2').press('1');

        await fixture.evaluate(async (p: Page) => {
          p.focus();
          await p.stable();
          await new Promise(requestAnimationFrame);
          p.start();
        });
        if (trial.trigger === 'button') await page.locator('button').click();
        else await fixture.evaluate((p: Page) => p.trigger());
        await page.waitForFunction((p: Page) => p.done(), fixture);
        const result = await fixture.evaluate(async (p: Page) => {
          await new Promise((resolve) => setTimeout(resolve));
          await p.stable();
          return p.result();
        });
        if (trial.trigger === 'button') {
          assert.equal(await fixture.evaluate((p: Page) => p.microtask()), 'draft');
        }
        await fixture.evaluate((p: Page) => p.destroy());
        await fixture.dispose();
        if (!bound) baseline = result.renders;
        else {
          const want = expected(trial, baseline);
          if (!isDeepStrictEqual(result, want)) {
            errors.push(JSON.stringify({ trial, result, want }));
          }
          count++;
        }
      }
    }
    console.log(browser.version(), mode, count, errors.length);
    await page.close();
  }
  for (const error of errors) console.error(error);
  assert.equal(errors.length, 0);
} finally {
  await browser.close();
  stop();
}
