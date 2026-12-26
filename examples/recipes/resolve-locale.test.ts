import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

import { resolveLocale } from './resolve-locale.ts';

test('the first language we translate wins, even before an exact match for another language', () => {
  assert.equal(resolveLocale(['de', 'fr-BE', 'en-US']), 'fr-FR');
  assert.equal(resolveLocale(['en-GB', 'fr-CA']), 'en-US');
  assert.equal(resolveLocale(['fr-Latn-ca-u-nu-arab']), 'fr-CA');
  assert.equal(resolveLocale(['fr-x-ca']), 'fr-FR');
  assert.equal(resolveLocale([]), 'en-US');
});

test('bad preferences are skipped, with at most 16 slots and 128 UTF-16 code units per tag', () => {
  const tag = 'fr-x-' + 'abcdefg-'.repeat(15) + 'abc';
  assert.equal(tag.length, 128);
  assert.equal(resolveLocale([null, 'en_US', { toString: assert.fail }, tag]), 'fr-FR');
  assert.equal(resolveLocale([tag + 'd']), 'en-US');
  assert.equal(resolveLocale([...Array(15), 'fr']), 'fr-FR');
  const list = Array(16).fill('de');
  Object.defineProperty(list, 16, { get: () => assert.fail('read past the limit') });
  assert.equal(resolveLocale(list), 'en-US');
});

test('canonical tags in preference order give the same locale, and a resolved locale resolves to itself', () => {
  const tag = fc.oneof(
    fc.constantFrom('fr', 'fr-fr', 'FR-CA', 'fra', 'fr-BE', 'en', 'eng', 'de', 'fr_CA', 'fr-Latn-CA-u-nu-latn'),
    fc.constant('fr-x-' + 'abcdefg-'.repeat(16) + 'abc'),
    fc.string({ unit: 'binary' }),
  );
  fc.assert(
    fc.property(fc.array(tag, { maxLength: 25 }), (preferences) => {
      const bounded = preferences.slice(0, 16).filter((value) => value.length <= 128);
      const canonical = bounded.flatMap((value) => {
        try {
          return Intl.getCanonicalLocales(value);
        } catch (error) {
          assert.ok(error instanceof RangeError);
          return [];
        }
      });
      const first = canonical
        .map((value) => value.split('-'))
        .find(([language]) => language === 'fr' || language === 'en');
      const expected = first?.[0] === 'fr' ? (first.includes('CA') ? 'fr-CA' : 'fr-FR') : 'en-US';
      const chosen = resolveLocale(preferences);
      assert.equal(chosen, expected);
      assert.equal(resolveLocale([chosen]), chosen);
    }),
  );
});
