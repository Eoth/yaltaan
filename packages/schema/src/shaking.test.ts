import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';

import { bundleScenario } from '../../../scripts/lib/bundle.ts';
import { PackageIndex } from '../../../scripts/lib/packages.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const login = 'bench/size/yaltaan/schema-login.js';
const functions = [
  'record',
  'tuple',
  'map',
  'set',
  'union',
  'intersect',
  'lazy',
  'withDefault',
  'partial',
  'deepPartial',
  'pick',
  'omit',
  'extend',
];
const callbacks = ['refine', 'transform'];
const modules: Record<string, string[]> = {
  'packages/schema/dist/index.js': functions,
  'packages/schema/dist/read.js': callbacks,
  'packages/schema/dist/codec.js': ['codec', 'encode'],
  'packages/schema/dist/versioned.js': ['versioned'],
  'packages/schema/dist/async.js': ['refineAsync', 'parseAsync'],
};

// Mark the published bodies in memory. Keeping all exports is the control for the same marks on the login import.
test('esbuild and Rollup drop each unused combinator', async () => {
  for (const keep of [true, false]) {
    const bundles = await bundleScenario({
      root,
      entry: path.join(root, login),
      packages: new PackageIndex(),
      external: [],
      source(file, text) {
        if (file === login && keep) return "export * as schemas from '@yaltaan/schema';";
        const names = modules[file];
        if (!names) return;
        for (const name of names) {
          const start = text.indexOf(`function ${name}(`);
          assert.ok(start >= 0, name);
          const body = text.indexOf(') {', start) + 3;
          assert.ok(body > start, name);
          text = text.slice(0, body) + `globalThis.__mark_${name}();` + text.slice(body);
        }
        return text;
      },
    });
    for (const { code, bundler, modules: included } of bundles) {
      if (!keep) {
        assert.ok(!included.some((file) => file.includes('/async/') || file.endsWith('/async.js')), bundler);
        assert.ok(!code.includes('Promise'), bundler);
      }
      for (const name of Object.values(modules).flat()) {
        assert.equal(code.includes(`__mark_${name}`), keep, `${bundler} ${name}`);
      }
    }
  }
});

test('a synchronous Standard Schema consumer drops per-call configuration', async () => {
  const bundles = await bundleScenario({
    root,
    entry: path.join(root, login),
    packages: new PackageIndex(),
    external: [],
    source(file, text) {
      if (file === login) return "import { string } from '@yaltaan/schema'; export const field = string();";
      if (file === 'packages/schema/dist/read.js') {
        const signature = 'function configure(options) {';
        assert.ok(text.includes(signature));
        return text.replace(signature, signature + 'globalThis.__mark_options();');
      }
      return undefined;
    },
  });
  for (const { code, bundler } of bundles) {
    assert.ok(code.includes('~standard'), bundler);
    assert.ok(!code.includes('__mark_options'), bundler);
  }
});
