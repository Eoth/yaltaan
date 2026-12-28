import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

import { formatConfigIssue, readConfig } from './read-config.ts';

const valid = '{"theme":"light","pageSize":10}';

test('the length limit precedes JSON syntax, and both errors belong to the whole file', () => {
  assert.deepEqual(readConfig(valid.padEnd(4096)), { ok: true, value: JSON.parse(valid) });
  for (const [text, code, message] of [
    ['{', 'json.syntax', 'The file must contain valid JSON.'],
    ['😀'.repeat(2048) + ' ', 'json.too_long', 'The file exceeds 4096 UTF-16 code units.'],
  ] as const) {
    const read = readConfig(text);
    assert.ok(!read.ok);
    const issue =
      code === 'json.syntax' ? { code, path: [] } : { code, path: [], params: { length: 4097, maximum: 4096 } };
    assert.deepEqual(read.error, [issue]);
    assert.deepEqual(read.error.map(formatConfigIssue), [message]);
  }
});

test('keep issue paths, but show only known names and never echo the input in a message', () => {
  const read = readConfig('{"pageSize":"10","__proto__":{},"bad\\nkey":true}');
  assert.ok(!read.ok);
  assert.deepEqual(
    read.error.map(({ code, path }) => [code, path]),
    [
      ['schema.missing', ['theme']],
      ['schema.invalid_type', ['pageSize']],
      ['schema.unknown_key', ['__proto__']],
      ['schema.unknown_key', ['bad\nkey']],
    ],
  );
  assert.deepEqual(read.error.map(formatConfigIssue), [
    'theme: This is required.',
    'pageSize: This must be a number.',
    'This field is not expected.',
    'This field is not expected.',
  ]);
  const bad = readConfig('{"theme":"blue","pageSize":101}');
  assert.ok(!bad.ok);
  assert.deepEqual(bad.error.map(formatConfigIssue), [
    'theme: This value is not one of the choices.',
    'pageSize: This is too large: at most 100.',
  ]);
});

test('accept exactly the JSON objects with both settings in range, unchanged', () => {
  for (const pageSize of [0, 1, 1.5, 100, 101]) {
    const read = readConfig(JSON.stringify({ theme: 'dark', pageSize }));
    assert.equal(read.ok, pageSize === 1 || pageSize === 100);
  }
  const settings = fc.record({
    theme: fc.oneof(fc.constantFrom('dark', 'light'), fc.jsonValue()),
    pageSize: fc.oneof(fc.integer({ min: 0, max: 101 }), fc.double(), fc.jsonValue()),
  });
  const extra = fc.tuple(settings, fc.string()).map(([value, key]) => ({ ...value, [key]: true }));
  fc.assert(
    fc.property(fc.oneof(settings, extra, fc.jsonValue()), (input) => {
      const text = JSON.stringify(input);
      const value = JSON.parse(text);
      const expected =
        text.length <= 4096 &&
        value !== null &&
        typeof value === 'object' &&
        Object.keys(value).length === 2 &&
        (value.theme === 'dark' || value.theme === 'light') &&
        Number.isInteger(value.pageSize) &&
        value.pageSize >= 1 &&
        value.pageSize <= 100;
      const read = readConfig(text);
      assert.equal(read.ok, expected);
      if (read.ok) {
        assert.deepEqual(read.value, value);
      }
    }),
  );
});
