import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import fc from 'fast-check';

import { checkInstall, checkPins } from '../check-install.ts';
import { checkPublishingFields, checkRepositoryManifests } from '../check-manifests.ts';
import { repositoryRoot } from '../lib/workspace.ts';

const read = (file: string) => JSON.parse(readFileSync(`${repositoryRoot}/${file}`, 'utf8'));
const manifest = read('package.json');
const lock = read('package-lock.json');
const workspaces = new Set(checkRepositoryManifests(repositoryRoot).packages);

function problems(name: string, changes: Record<string, unknown>): string[] {
  const key = `node_modules/${name}`;
  const packages = { ...lock.packages, [key]: { ...lock.packages[key], ...changes } };
  return checkPins(packages, workspaces);
}

test('the integrity is exactly one canonical SHA-512 sum', () => {
  fc.assert(
    fc.property(fc.uint8Array(), (bytes) => {
      const digest = createHash('sha512').update(bytes).digest('base64');
      assert.deepEqual(problems('typescript', { integrity: 'sha512-' + digest }), []);
      // A decoder may accept nonzero padding bits and still return the same bytes.
      const padded = digest.slice(0, -3) + 'B==';
      for (const bad of [padded, digest.slice(1), digest.slice(0, -2) + 'AA', digest + ' sha512-' + digest, '']) {
        assert.ok(problems('typescript', { integrity: 'sha512-' + bad }).length > 0);
      }
    }),
  );
});

test('each registry path agrees with the package and version and each direct tool with the manifest', () => {
  assert.deepEqual(checkInstall(repositoryRoot), []);
  const resolved = lock.packages['node_modules/typescript'].resolved;
  assert.ok(problems('prettier', { resolved }).length > 0);
  assert.ok(problems('@yaltaan/core', { resolved: 'packages/form' }).length > 0);
  const misplaced = { ...lock.packages, 'vendor/tool': lock.packages['node_modules/prettier'] };
  assert.ok(checkPins(misplaced, workspaces).length > 0);
  assert.ok(
    problems('typescript', {
      version: '0.0.1',
      resolved: 'https://registry.npmjs.org/typescript/-/typescript-0.0.1.tgz',
    }).length > 0,
  );
  assert.ok(
    problems('prettier', { name: 'typescript', version: manifest.devDependencies.typescript, resolved }).length > 0,
  );
});

test('only an optional Darwin package can claim the install exception', () => {
  for (const change of [{ optional: false }, { os: ['darwin', 'linux'] }, { os: undefined }]) {
    assert.ok(problems('fsevents', change).length > 0);
  }
});

test('publishConfig holds only public access and provenance', () => {
  const core = read('packages/core/package.json');
  assert.deepEqual(checkPublishingFields(core, 'packages/core'), []);
  core.publishConfig.tag = 'next';
  assert.ok(checkPublishingFields(core, 'packages/core').length > 0);
});

test('the project npm configuration pins the install policy', () => {
  const settings = readFileSync(`${repositoryRoot}/.npmrc`, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  assert.deepEqual(settings.sort(), [
    'allow-git=none',
    'engine-strict=true',
    'fund=false',
    'ignore-scripts=true',
    'install-strategy=shallow',
    'min-release-age=7',
    'save-exact=true',
    'update-notifier=false',
  ]);
});
