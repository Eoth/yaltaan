// Set SVELTE_ROOT to an application with Svelte installed to render the example without adding a peer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { build } from 'esbuild-wasm';
import { GUIDE_DIR } from '../check-doc-examples.ts';
import { repositoryRoot } from '../lib/workspace.ts';

function component(language: string): string {
  const page = readFileSync(path.join(repositoryRoot, GUIDE_DIR, language, 'form.md'), 'utf8');
  const code = page.split('```svelte\n')[1]?.split('\n```')[0];
  assert.ok(code);
  return code;
}

test('the same Svelte example watches submission and correction in both languages', async (t) => {
  const source = component('en');
  assert.equal(component('fr'), source);
  const root = process.env['SVELTE_ROOT'];
  if (!root) return t.skip('set SVELTE_ROOT to an application with Svelte 5');
  const require = createRequire(import.meta.url);
  const { compile } = require(require.resolve('svelte/compiler', { paths: [root] }));
  const { JSDOM } = require('jsdom');
  const result = await build({
    stdin: {
      contents:
        compile(source, { filename: 'Name.svelte' }).js.code + "\nexport { mount, unmount, tick } from 'svelte';",
      resolveDir: repositoryRoot,
    },
    nodePaths: [path.resolve(root, 'node_modules')],
    globalName: 'example',
    bundle: true,
    write: false,
  });
  const { window } = new JSDOM('<!doctype html>', { runScripts: 'outside-only' });
  try {
    window.eval(result.outputFiles[0]!.text);
    const { mount, unmount, tick, default: Name } = window.example;
    const instance = mount(Name, { target: window.document.body });
    const find = (tag: string) => window.document.querySelector(tag);
    assert.equal(find('span').textContent, '');
    find('button').click();
    await tick();
    assert.equal(find('span').textContent, 'Enter at least two characters');
    find('input').value = 'Ada';
    find('input').dispatchEvent(new window.Event('input', { bubbles: true }));
    await tick();
    assert.equal(find('span').textContent, '');
    await unmount(instance);
  } finally {
    window.close();
  }
});
