// Run after the build with the Chromium and Playwright installations used by scripts/check-engines.ts.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import type { ApplicationRef } from '@angular/core';
import { stop } from 'esbuild-wasm';

import { bundleBuilt } from '../../../bench/pilot/report.ts';
import { complete, edit } from '../../../examples/pilot/interactions.ts';
import { germanSupplier } from '../../../examples/pilot/scenarios.ts';
import { located } from '../../../scripts/lib/engines/pins.ts';
import { PackageIndex } from '../../../scripts/lib/packages.ts';

const playwright = located('playwright');
const executablePath = located('chromium');
assert.ok(playwright && executablePath, 'Install the pinned Playwright and Chromium first');
const { chromium } = await import(pathToFileURL(playwright).href);
const browser = await chromium.launch({ executablePath });
try {
  const [bundle] = await bundleBuilt(process.cwd(), 'library-application', new PackageIndex(), { external: [] });
  const opens = edit(complete(germanSupplier), ['terms', 'validTo'], '');
  const failures: string[] = [];
  for (const key of ['control', 'Enter', 'Shift+Enter', 'Control+Enter']) {
    const page = await browser.newPage({ locale: 'en-US' });
    page.on('pageerror', (error: Error) => failures.push(error.message));
    await page.setContent('<pilot-page></pilot-page>');
    const application = await page.evaluateHandle(
      async ({ code, draft }: { code: string; draft: unknown }) => {
        const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        const { start } = await import(url);
        const app = await start({
          opens: draft,
          today: '2026-10-23',
          server: {
            siren: async () => [],
            send: async () => {
              document.body.dataset['sent'] = 'yes';
              return [];
            },
          },
        });
        app.components[0].instance.step.set('terms');
        await app.whenStable();
        return app;
      },
      { code: bundle!.code, draft: opens },
    );
    const date = page.locator('#terms-validTo');
    if (key !== 'control') {
      await date.press('1');
      assert.equal(await date.evaluate((input: HTMLInputElement) => input.validity.badInput), true);
    }
    await date.press(key === 'control' ? 'Enter' : key);
    const called = await application.evaluate(async (app: ApplicationRef) => {
      await app.whenStable();
      return document.body.dataset['sent'] === 'yes';
    });
    const codes: string[] = await page.locator('#terms-validTo-issues li').allTextContents();
    console.log(browser.version(), key, { called, codes });
    if (key === 'control') assert.ok(called, 'the empty date is optional');
    else if (called || codes.sort().join() !== 'rules.ordered,schema.invalid_type') failures.push(key);
    await page.close();
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
  stop();
}
