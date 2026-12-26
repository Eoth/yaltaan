import assert from 'node:assert/strict';
import { test } from 'node:test';

import { guestEditor } from './invite-guests.ts';

test('resume an invitation list and correct the address the server saw, even after sorting', async () => {
  const ada = { id: 'a', email: 'ada@example.org' };
  const bob = { id: 'b', email: '' };
  const ready = { ...bob, email: 'bob@example.org' };
  let sent = 0;
  const { form, resume, invite } = guestEditor(async (guests) => {
    sent++;
    assert.deepEqual(guests, [ada, ready]);
    return [{ code: 'guest.unreachable', path: [1, 'email'] }];
  });
  assert.ok(resume({ version: 1, raw: [ada, bob] }).ok);
  await invite();
  assert.equal(sent, 0);
  const guest = form.items.get()[1]!;
  guest.set(ready);
  assert.equal(resume({ version: 1, raw: [ada, ada] }).ok, false);
  assert.deepEqual(form.raw.get(), [ada, ready]);
  const pending = invite();
  form.move(guest, 0);
  await pending;
  assert.equal(sent, 1);
  const email = form.items.get()[0]!.children.email;
  assert.deepEqual(email.issues.get(), [{ code: 'guest.unreachable', path: [{ key: guest.key }, 'email'] }]);
  email.set('new@example.org');
  assert.ok(form.parsed.get().ok);
});
