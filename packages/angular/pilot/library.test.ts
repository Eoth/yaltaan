import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stop } from 'esbuild-wasm';

import { importPage, openPage } from '../../../bench/pilot/pages.ts';
import { bundleBuilt } from '../../../bench/pilot/report.ts';
import { complete } from '../../../examples/pilot/interactions.ts';
import { askingPause } from '../../../examples/pilot/model.ts';
import { passTime } from '../../../examples/pilot/replay.ts';
import { germanSupplier } from '../../../examples/pilot/scenarios.ts';
import { PackageIndex } from '../../../scripts/lib/packages.ts';

test('a server warning is visible beside the field and only an error marks it invalid', async () => {
  const root = process.cwd();
  const [bundle] = await bundleBuilt(root, 'library-page', new PackageIndex());
  stop();
  const module = await importPage(root, bundle!.code);
  const page = openPage(module, complete(germanSupplier), '2026-10-23', { siren: async () => [] });
  try {
    await passTime(askingPause, [page]);
    const path = ['company', 'legalName'];
    const warning = { code: 'app.warning', path, severity: 'warning' } as const;
    for (const issues of [[warning], [warning, { code: 'app.error', path }]]) {
      assert.ok(page.submit());
      page.place!(issues);
      await page.settle();
      const field = page.field(path);
      assert.deepEqual(
        [...field.querySelectorAll('li')].map((item) => item.textContent),
        issues.map((i) => i.code),
      );
      assert.equal(field.querySelector('input')!.getAttribute('aria-invalid'), String(issues.length === 2));
    }
  } finally {
    page.destroy();
  }
});
