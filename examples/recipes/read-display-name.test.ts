import assert from 'node:assert/strict';
import { test } from 'node:test';

import { graphemeLength } from '@yaltaan/core/string';
import { fc } from '@yaltaan/testing';

import { profileAddress, readDisplayName, shortName } from './read-display-name.ts';

const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';

test('a name is one line, and keeps its accents, its emoji and its scripts', () => {
  for (const [typed, name] of [
    ['  Zoé \n Müller\u00A0', 'Zoé Müller'],
    [`Ana ${family}`, `Ana ${family}`],
    ['\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645', '\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645'],
    [family.repeat(40), family.repeat(40)],
  ] as const) {
    assert.deepEqual(readDisplayName(typed), { ok: true, value: name });
  }
});

test('a name that hides something, is empty or is too long gets an issue on its field', () => {
  for (const [typed, code, params] of [
    ['admin\u200B', 'account.name_hidden_character', { codePoint: 0x200b, kind: 'invisible' }],
    ['user\u202Egnp.exe', 'account.name_hidden_character', { codePoint: 0x202e, kind: 'bidi' }],
    [' \t ', 'account.name_missing', undefined],
    [family.repeat(41), 'account.name_too_long', { max: 40 }],
    [' '.repeat(1025), 'account.name_too_long', { max: 40 }],
  ] as const) {
    const read = readDisplayName(typed);
    assert.ok(!read.ok);
    assert.equal(read.error.code, code);
    assert.deepEqual(read.error.path, ['name']);
    assert.deepEqual(read.error.params, params);
  }
});

test('the short name and the address of a profile', () => {
  assert.equal(shortName('Zoé Müller'), 'Zoé Müller');
  assert.equal(shortName(`Maximilien ${family}${family}`), `Maximilien …`);
  assert.equal(profileAddress('Zoé Müller', 7), '/people/7-zoe-muller');
  assert.equal(profileAddress('Анна', 8), '/people/8');
});

test('a name read is read again as itself, short enough, and gives an address in ASCII', () => {
  const typed = fc.string({
    unit: fc.oneof(fc.constantFrom(' ', '\n', family, '\u200B', 'é'), fc.string({ maxLength: 1 })),
  });
  fc.assert(
    fc.property(typed, fc.nat(), (text, id) => {
      const read = readDisplayName(text);
      if (read.ok) {
        assert.deepEqual(readDisplayName(read.value), read);
        assert.ok(graphemeLength(shortName(read.value)) <= 12);
        assert.match(profileAddress(read.value, id), /^\/people\/[a-z0-9-]+$/);
      }
    }),
  );
});
