import assert from 'node:assert/strict';
import { test } from 'node:test';

import { apply } from '@yaltaan/core/diff';
import { fc } from '@yaltaan/testing';

import { cleanPlaylist } from './playlist.ts';

test('playlist cleanup keeps first occurrences and undo restores the exact order and repetitions', () => {
  const track = fc.constantFrom('intro', 'verse', 'chorus', 'outro');
  fc.assert(
    fc.property(fc.array(track), (original) => {
      const expected = original.filter((name, index) => original.indexOf(name) === index);
      const { tracks, undo } = cleanPlaylist(Object.freeze(original));
      assert.deepEqual(tracks, expected);
      assert.ok(undo.ok);
      assert.deepEqual(apply(tracks, undo.value), { ok: true, value: original });
      assert.deepEqual(tracks, expected);
    }),
  );
});
