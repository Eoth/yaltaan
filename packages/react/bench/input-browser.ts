// Run with the Playwright and Chromium installations used by scripts/check-engines.ts.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { build, stop } from 'esbuild-wasm';

import { complete, edit } from '../../../examples/pilot/interactions.ts';
import { germanSupplier } from '../../../examples/pilot/scenarios.ts';
import { located } from '../../../scripts/lib/engines/pins.ts';

const playwright = located('playwright');
const executablePath = located('chromium');
assert.ok(playwright && executablePath, 'Install the pinned Playwright and Chromium first');
const { chromium } = await import(pathToFileURL(playwright).href);
const browser = await chromium.launch({ executablePath });
try {
  const opens = edit(complete(germanSupplier), ['terms', 'validTo'], '');
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        import { createElement as h, StrictMode } from 'react';
        import { createRoot } from 'react-dom/client';
        import { create, Page } from './examples/pilot-react/library-page.ts';
        const server = { siren: async () => [], send: async () => { document.body.dataset.sent = 'yes'; return []; } };
        const pilot = create({ opens: ${JSON.stringify(opens)}, today: '2026-10-23', server });
        createRoot(document.body).render(h(StrictMode, null, h(Page, { pilot, server })));
      `,
    },
    bundle: true,
    write: false,
  });
  const errors: string[] = [];
  const controls = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        import { createElement as h, Suspense } from 'react';
        import { createRoot } from 'react-dom/client';
        import { flushSync } from 'react-dom';
        import { createForm, field } from '@yaltaan/form';
        import { useInput } from '@yaltaan/react/input';

        const name = createForm(field('Ada'));
        const date = createForm(field(''));
        const choice = createForm(field('A'));
        const rate = createForm(field(5.5));
        const first = createForm(field('A'));
        const second = createForm(field('A'));
        const seen = [];
        choice.raw.subscribe(() => {
          seen.push(choice.raw.get());
          if (seen.length === 1) choice.set('A');
        });
        let release;
        const gate = new Promise(resolve => { release = resolve; });
        let ready = false;
        function Child({ props }) {
          if (!ready) throw gate;
          return h('input', { ...props, id: 'name' });
        }
        const option = value => h('option', { key: value }, value);
        function Controls({ field }) {
          const props = useInput(name);
          return [
            h(Suspense, { key: 'name' }, h(Child, { props })),
            h('input', { ...useInput(date), key: 'date', type: 'date' }),
            h('select', { ...useInput(choice), key: 'choice', id: 'choice' }, ['A', 'B'].map(option)),
            h('select', { ...useInput(field), key: 'swap', id: 'swap' }, ['A', 'B'].map(option)),
            h('select', { ...useInput(rate, { numeric: true }), key: 'rate', id: 'rate' },
              ['5.50', '5.500'].map(option)),
          ];
        }
        const root = createRoot(document.body);
        const draw = field => flushSync(() => root.render(h(Controls, { field })));
        draw(first);
        document.addEventListener('swap', () => {
          const select = document.querySelector('#swap');
          const change = value => { select.value = value; select.dispatchEvent(new Event('change')); };
          draw(second);
          change('B');
          root.unmount();
          change('A');
          document.body.dataset.swap = first.raw.get() + second.raw.get();
        });
        ready = true;
        release();
        document.addEventListener('rename', () => flushSync(() => name.set('Bea')));
        document.addEventListener('reset', () => flushSync(() => { date.reset(''); date.set(NaN); }));
        document.addEventListener('read', () => {
          document.body.dataset.writes = seen.join(',');
          document.body.dataset.raw = String(date.raw.get());
        });
      `,
    },
    bundle: true,
    write: false,
  });
  const trial = await browser.newPage({ locale: 'en-US' });
  trial.on('pageerror', (error: Error) => errors.push(error.message));
  await trial.addScriptTag({ content: controls.outputFiles[0]!.text });
  const name = trial.locator('#name');
  const initial = await name.inputValue();
  await trial.evaluate(() => document.dispatchEvent(new Event('rename')));
  const renamed = await name.inputValue();
  const date = trial.locator('input[type=date]');
  await date.press('1');
  await date.press('Enter');
  assert.ok(await date.evaluate((input: HTMLInputElement) => input.validity.badInput));
  await trial.evaluate(() => document.dispatchEvent(new Event('reset')));
  const bad = await date.evaluate((input: HTMLInputElement) => input.validity.badInput);
  await date.press('Backspace');
  await date.press('Enter');
  await trial.locator('#choice').selectOption('B');
  await trial.evaluate(() => document.dispatchEvent(new Event('read')));
  const { writes, raw } = await trial.evaluate(() => ({ ...document.body.dataset }));
  const index = await trial.locator('#rate').evaluate((select: HTMLSelectElement) => select.selectedIndex);
  console.log(browser.version(), { initial, renamed, bad, raw, writes, index });
  assert.deepEqual([initial, renamed, bad, raw, writes, index], ['Ada', 'Bea', false, 'NaN', 'B,A', 0]);
  await trial.evaluate(() => document.dispatchEvent(new Event('swap')));
  assert.equal(await trial.locator('body').getAttribute('data-swap'), 'AB');
  await trial.close();
  for (const key of ['blank', 'Enter', 'Shift+Enter', 'Control+Enter']) {
    const page = await browser.newPage({ locale: 'en-US' });
    page.on('pageerror', (error: Error) => errors.push(error.message));
    await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
    await page.getByRole('button', { name: 'Terms' }).click();
    const date = page.getByLabel('Valid to');
    if (key !== 'blank') {
      await date.press('1');
      assert.ok(await date.evaluate((input: HTMLInputElement) => input.validity.badInput));
    }
    await date.press(key === 'blank' ? 'Enter' : key);
    const sent = await page.locator('body').getAttribute('data-sent');
    const codes = await page.locator('pilot-field').filter({ has: date }).locator('li').allTextContents();
    console.log(browser.version(), key, { sent, codes });
    assert.equal(sent, key === 'blank' ? 'yes' : null);
    assert.deepEqual(codes.sort(), key === 'blank' ? [] : ['rules.ordered', 'schema.invalid_type']);
    await page.getByRole('button', { name: 'Catalogue' }).click();
    const price = page.getByLabel('Unit price').first();
    await price.fill('');
    await price.pressSequentially('1.05');
    assert.equal(await price.inputValue(), '1.05');
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  stop();
}
