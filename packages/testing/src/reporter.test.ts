// The annotations of the reporter: written as GitHub's own toolkit writes a workflow command, whose rule of escape is
// undone here to read them back, and by a real run of a file that holds each kind of failure.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type { TestEvent } from 'node:test/reporters';

import { fc } from './index.ts';
import { annotationOf } from './reporter.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const folder = mkdtempSync(path.join(realpathSync(tmpdir()), 'yaltaan-reporter-'));
after(() => rmSync(folder, { recursive: true, force: true }));

/** What a runner reads of a workflow command: one line, its properties split, then each value decoded once. */
function read(command: string): { readonly properties: Readonly<Record<string, string>>; readonly message: string } {
  const [, properties, message] = /^::error ([^\r\n]*?)::([^\r\n]*)$/.exec(command)!;
  const decoded = (text: string): string =>
    text.replace(/%(25|0D|0A|3A|2C)/g, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
  return {
    properties: Object.fromEntries(
      properties!.split(',').map((each) => {
        const at = each.indexOf('=');
        return [each.slice(0, at), decoded(each.slice(at + 1))];
      }),
    ),
    message: decoded(message!),
  };
}

test('an annotation reads back as the test that failed, whatever its name and its message hold', () => {
  const text = fc.string({ unit: fc.constantFrom('a', ':', '::', ',', '=', '%', '%0A', '\r', '\n', ' ', 'é', '😀') });
  fc.assert(
    fc.property(text, text, fc.nat(), (name, message, line) => {
      const data = { name, file: path.join(root, 'packages/a, b/c.test.ts'), line, details: { error: { message } } };
      const command = annotationOf({ type: 'test:fail', data } as unknown as TestEvent, root)!;
      assert.deepEqual(read(command), {
        properties: { file: 'packages/a, b/c.test.ts', line: String(line), title: name },
        message,
      });
    }),
  );
});

/** The annotations a run of `code` writes, a test file of its own, in an environment where `GITHUB_ACTIONS` is `on`. */
function annotationsOf(code: string, on: string | undefined): string[] {
  const file = path.join(folder, 'failing.mjs');
  writeFileSync(file, `import { describe, test } from 'node:test';\n${code}`);
  const { NODE_TEST_CONTEXT: _, GITHUB_ACTIONS: __, ...env } = process.env;
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=@yaltaan/testing/reporter', file], {
    cwd: root,
    encoding: 'utf8',
    env: { ...env, ...(on === undefined ? {} : { GITHUB_ACTIONS: on }) },
  });
  assert.equal(run.status, 1, run.stderr);
  return run.stdout.split('\n').filter((line) => line.startsWith('::'));
}

const FAILING = `describe('a suite', () => { test('red: one', () => { throw new Error('first\\nsecond'); }); });
test('to do', { todo: true }, () => { throw new Error('later'); });
test('outer', async (t) => { await t.test('inner', () => { throw new Error('x'.repeat(5000)); }); });
test('green', () => {});`;

test('a run on GitHub Actions annotates each test that fails, once, and no other', () => {
  const seen = annotationsOf(FAILING, 'true').map(read);
  const file = path.relative(root, path.join(folder, 'failing.mjs')).split(path.sep).join('/');
  assert.deepEqual(seen, [
    { properties: { file, line: '2', title: 'red: one' }, message: 'first\nsecond' },
    { properties: { file, line: '4', title: 'inner' }, message: 'x'.repeat(1000) },
  ]);
});

test('a run anywhere else writes no annotation', () => {
  assert.deepEqual(annotationsOf(FAILING, undefined), []);
});
