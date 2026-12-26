import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

/** The names of the implementations, and what a law finds in `globalThis`, in a process of its own. */
function seen(environment: Readonly<Record<string, string>>): string {
  const code = `
    import { IMPLEMENTATIONS, OTHER_IMPLEMENTATION, testOnEach } from '@yaltaan/testing/temporal';
    const native = globalThis.Temporal;
    const seen = [];
    testOnEach('a law', (temporal) => seen.push([temporal === globalThis.Temporal, temporal?.mark ?? typeof temporal]));
    process.on('exit', () => {
      const names = IMPLEMENTATIONS.map(([name]) => name);
      const [one, other] = OTHER_IMPLEMENTATION ?? [native, IMPLEMENTATIONS[0][1]];
      console.error(JSON.stringify([names, seen[0], one === native && other === IMPLEMENTATIONS[0][1]]));
    });`;
  const { NODE_TEST_CONTEXT: _, ...inherited } = process.env;
  const { stderr } = spawnSync(process.execPath, ['--input-type=module', '--eval', code], {
    cwd: import.meta.dirname,
    encoding: 'utf8',
    env: { ...inherited, ...environment },
  });
  return stderr.trim();
}

test('a law runs on the polyfill, and on the module that YALTAAN_TEMPORAL names in its place, alone', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'temporal-'));
  const file = path.join(folder, 'other.mjs');
  const both = 'Temporal' in globalThis ? ['polyfill', 'native'] : ['polyfill'];
  assert.equal(seen({}), JSON.stringify([both, [true, 'object'], true]));
  fs.writeFileSync(file, `export const Temporal = { mark: 'other' };`);
  assert.equal(seen({ YALTAAN_TEMPORAL: file }), JSON.stringify([['given'], [true, 'other'], true]));
  // A module without Temporal is judged as it is, never replaced by the polyfill without a word.
  fs.writeFileSync(file, `export const Other = {};`);
  assert.equal(seen({ YALTAAN_TEMPORAL: file }), JSON.stringify([['given'], [true, 'undefined'], true]));
  fs.rmSync(folder, { recursive: true });
});
