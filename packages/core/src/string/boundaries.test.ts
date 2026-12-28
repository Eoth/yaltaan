import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isJSON } from 'es-toolkit';
import * as v from 'valibot';
import { declareAdversarial, fc } from '@yaltaan/testing';

import { liveCodes } from '../../../../scripts/check-issue-codes.ts';
import { parseJson, urlPath, type JsonIssue, type UrlPathIssue } from './index.ts';

const entry = '@yaltaan/core/string';
const text = fc.array(fc.integer({ min: 0, max: 65535 })).map((units) => String.fromCharCode(...units));
const json = v.pipe(v.string(), v.parseJson());

function checkJson(input: string): void {
  const read = parseJson(input);
  if (read.ok) {
    // @ts-expect-error The native result is unknown until checked.
    const unchecked: string = read.value;
    assert.equal(unchecked, read.value);
  }
  const other = v.safeParse(json, input);
  assert.equal(read.ok, other.success);
  assert.equal(read.ok, isJSON(input));
  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    assert.deepEqual(read, { ok: false, error: { code: 'json.syntax', path: [] } });
    return;
  }
  assert.deepEqual(read, { ok: true, value });
  assert.deepEqual(other.output, value);
}

test('read exactly what JSON.parse reads, including repeated keys, the prototype name and rounding', () => {
  for (const input of [
    '',
    '{"a":1',
    '\uFEFF{}',
    'null',
    '-0',
    '1e400',
    '9007199254740993',
    '{"a":1,"a":2}',
    '{"__proto__":{"a":1}}',
    '"\uD800"',
    '["\\udfff"]',
  ]) {
    checkJson(input);
  }
  const input = fc.oneof(
    text,
    fc.json(),
    fc.json().map((source) => source.slice(0, -1)),
  );
  fc.assert(fc.property(input, checkJson), { numRuns: 1000 });
});

test('the inclusive length in code units takes precedence over syntax', () => {
  const source = '"😀"';
  assert.deepEqual(parseJson(source, { maxLength: 4 }), { ok: true, value: '😀' });
  assert.deepEqual(parseJson(source, { maxLength: 3 }), {
    ok: false,
    error: { code: 'json.too_long', path: [], params: { length: 4, maximum: 3 } },
  });
  assert.deepEqual(parseJson('', { maxLength: 0 }), { ok: false, error: { code: 'json.syntax', path: [] } });
  assert.deepEqual(parseJson('0'.padEnd(1_000_000)), { ok: true, value: 0 });
  assert.deepEqual(parseJson('['.repeat(1_000_001)), {
    ok: false,
    error: { code: 'json.too_long', path: [], params: { length: 1_000_001, maximum: 1_000_000 } },
  });
  for (const maxLength of [-1, 1.5, NaN, Infinity, 2 ** 53]) {
    assert.throws(() => parseJson('0', { maxLength }), RangeError);
  }
  assert.deepEqual(parseJson('0', { maxLength: Number.MAX_SAFE_INTEGER }), { ok: true, value: 0 });
});

function checkPath(parts: readonly string[]): void {
  const built = urlPath(parts);
  const bad = parts.findIndex((s) => s === '' || s === '.' || s === '..' || /\p{Surrogate}/u.test(s));
  if (bad >= 0) {
    assert.deepEqual(built, { ok: false, error: { code: 'url.invalid_segment', path: [bad] } });
    return;
  }
  assert.ok(built.ok);
  assert.equal(built.value, '/' + parts.map(encodeURIComponent).join('/'));
  const url = new URL(built.value, 'https://example.org:8443/from/here?q=1#top');
  assert.equal(url.origin, 'https://example.org:8443');
  assert.equal(url.search, '');
  assert.equal(url.hash, '');
  assert.deepEqual(url.pathname.split('/').slice(1).map(decodeURIComponent), parts);
}

test('split the URL pathname before decoding once and get the original segments', () => {
  // @ts-expect-error A string is not an array of segments.
  assert.throws(() => urlPath('id'), TypeError);
  assert.deepEqual(urlPath([]), { ok: false, error: { code: 'url.empty_path', path: [] } });
  const special = ['', '.', '..', '...', '%2E%2E', '.%2e', '/', '\\', '?#', '\0\n', '\uDC00', '\uD800', '😀'];
  for (const id of special) checkPath(['api', 'groups', id, 'services']);
  const segment = fc.oneof(text, fc.string(), fc.constantFrom(...special));
  fc.assert(fc.property(fc.array(segment, { minLength: 1 }), checkPath), { numRuns: 1000 });
});

test('count raw slashes and code units before encoding and stop at the first failure', () => {
  const part = '界'.repeat(8189);
  checkPath(['a', part]);
  const tooLong = { ok: false, error: { code: 'url.too_long', path: [], params: { maximum: 8192 } } };
  assert.deepEqual(urlPath(['ab', part]), tooLong);
  assert.deepEqual(urlPath(['\uD800' + part + 'xx']), tooLong);
  const parts = ['a', '..', 'b'];
  Object.defineProperty(parts, 2, { get: () => assert.fail('past the first refusal') });
  assert.deepEqual(urlPath(parts), { ok: false, error: { code: 'url.invalid_segment', path: [1] } });
});

test('read each own segment once, even on an array with its own methods and inherited indices', () => {
  class Parts extends Array<string> {}
  Object.defineProperty(Parts.prototype, 0, { value: 'inherited' });
  const parts = new Parts(1);
  assert.deepEqual(urlPath(parts), { ok: false, error: { code: 'url.invalid_segment', path: [0] } });
  let calls = 0;
  Object.defineProperty(parts, 0, { get: () => (++calls === 1 ? 'x/y' : '..') });
  Object.defineProperty(parts, Symbol.iterator, { value: null });
  assert.deepEqual(urlPath(Object.freeze(parts)), { ok: true, value: '/x%2Fy' });
  assert.equal(calls, 1);
  for (const length of [-1, 1.5, Infinity, '1']) {
    assert.throws(() => urlPath(new Proxy(['a'], { get: () => length })), TypeError);
  }
});

test('the codes returned on failure are exactly the JSON and URL codes of the registry', () => {
  const results = [
    parseJson(''),
    parseJson('1', { maxLength: 0 }),
    urlPath([]),
    urlPath(['.']),
    urlPath(['a'.repeat(8192)]),
  ];
  const codes: (JsonIssue | UrlPathIssue)['code'][] = results.map((r) => {
    assert.ok(!r.ok);
    return r.error.code;
  });
  const registered = [...liveCodes('core')].filter((s) => s.startsWith('json.') || s.startsWith('url.'));
  assert.deepEqual(codes.toSorted(), registered.toSorted());
});

function checkInput(value: unknown): void {
  if (typeof value === 'string') {
    checkJson(value);
  } else {
    // @ts-expect-error A value with a text representation is still not text.
    assert.throws(() => parseJson(value), TypeError);
  }
}

function checkSegment(value: unknown): void {
  if (typeof value === 'string') {
    if (value.length >= 8192) {
      assert.deepEqual(urlPath([value]), {
        ok: false,
        error: { code: 'url.too_long', path: [], params: { maximum: 8192 } },
      });
    } else {
      checkPath([value]);
    }
  } else {
    // @ts-expect-error No implicit conversion, even of numbers.
    assert.deepEqual(urlPath([value]), { ok: false, error: { code: 'url.invalid_segment', path: [0] } });
  }
}

declareAdversarial(entry, 'parseJson', {
  boundary: checkInput,
  structures: checkInput,
  hostile: checkInput,
  unicode: checkJson,
  callbacks: { na: 'No reviver or other callback' },
  async: { na: 'Synchronous' },
});
declareAdversarial(entry, 'urlPath', {
  boundary: checkSegment,
  structures: checkSegment,
  hostile: checkSegment,
  unicode: checkSegment,
  callbacks: { na: 'No callbacks' },
  async: { na: 'Synchronous' },
});
