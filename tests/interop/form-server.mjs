// What a server answers a submission with, put on @yaltaan/form by `placeIssues`, beside the submission errors of
// Angular Signal Forms (`submit` and its action), the reference of its behaviour (ADR 0050): the same steps on both
// engines, each asserted on each, where they agree (the error on the field the answer names, following its row when the
// rows move; kept by a value changed and set back before anything read it; dropped once a read sees another value, and
// not brought back by the value set back; the form held invalid meanwhile) and where the form departs on purpose (a new
// answer replaces every error of the previous one, where Angular keeps those of the fields it does not name; a reset
// drops them, where Angular keeps them; a field hidden drops them, where Angular hides them and shows them again), so
// that a reference that changes its behaviour is seen here. Run by tests/interop/run.sh, from the tarballs an
// application would install.
import '@angular/compiler';
import assert from 'node:assert/strict';

import { Injector, signal } from '@angular/core';
import { applyEach, form, hidden, submit } from '@angular/forms/signals';
import { array, createForm, field, group, placeIssues } from '@yaltaan/form';
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('<!doctype html><html><head></head><body></body></html>');
Object.assign(globalThis, { window, document: window.document });
const { getTestBed, TestBed } = await import('@angular/core/testing');
const { BrowserTestingModule, platformBrowserTesting } = await import('@angular/platform-browser/testing');
getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
const injector = TestBed.inject(Injector);

const initial = () => ({
  hide: false,
  name: 'Acme',
  contacts: [
    { key: 'c1', email: 'ada@example.org' },
    { key: 'c2', email: 'grace@example.org' },
  ],
});

// Angular: a model signal, the second contact's email hidden while `hide` holds; the action answers what `answer` says.
const model = signal(initial());
const angular = form(
  model,
  (path) => {
    applyEach(path.contacts, (contact) => {
      hidden(contact.email, ({ valueOf }) => valueOf(path.hide) === true && valueOf(contact.key) === 'c2');
    });
  },
  { injector },
);
const answerAngular = (errors) => submit(angular, { action: () => errors(angular), ignoreValidators: 'all' });
const angularContact = (key) => angular.contacts[model().contacts.findIndex((contact) => contact.key === key)];
const kinds = (fieldTree) =>
  fieldTree()
    .errors()
    .map((error) => error.kind);
// Each change keeps the objects it does not change, as an application's would: Angular follows a row by its object.
const update = (change) => model.update(change);

// Yaltaan: the same description, the contacts kept by their key.
const yaltaan = createForm(
  group({
    hide: field(false),
    name: field('Acme'),
    contacts: array(
      group(
        { key: field(''), email: field('') },
        {
          hidden: {
            reads: [['hide'], ['contacts', { key: undefined }, 'key']],
            when: (hide, key) => hide === true && key === 'c2',
          },
        },
      ),
      { identity: ['key'], initial: initial().contacts },
    ),
  }),
);
const yaltaanContact = (key) =>
  yaltaan.children.contacts.items.get().find((item) => item.children.key.raw.get() === key);
const codes = (node) => node.issues.get().map((issue) => issue.code);

// The server answers that the second contact's email belongs to another supplier.
await answerAngular((tree) => [{ kind: 'taken', fieldTree: tree.contacts[1].email }]);
placeIssues(yaltaan, [{ code: 'taken', path: ['contacts', { key: 'c2' }, 'email'] }]);
assert.deepEqual(kinds(angularContact('c2').email), ['taken']);
assert.deepEqual(codes(yaltaanContact('c2').children.email), ['taken']);
assert.equal(angular().valid(), false);
assert.equal(yaltaan.parsed.get().ok, false);

// Agreement: the error follows its row when the rows move.
update((value) => ({ ...value, contacts: value.contacts.toReversed() }));
yaltaan.children.contacts.move(yaltaanContact('c2'), 0);
assert.deepEqual(kinds(angularContact('c2').email), ['taken']);
assert.deepEqual(kinds(angularContact('c1').email), []);
assert.deepEqual(codes(yaltaanContact('c2').children.email), ['taken']);
assert.deepEqual(codes(yaltaanContact('c1').children.email), []);

// Agreement: a value changed and set back before anything read the errors keeps them.
const setEmail = (email) => {
  update((value) => ({
    ...value,
    contacts: value.contacts.map((contact) => (contact.key === 'c2' ? { ...contact, email } : contact)),
  }));
  yaltaanContact('c2').children.email.set(email);
};
setEmail('grace@example.com');
setEmail('grace@example.org');
assert.deepEqual(kinds(angularContact('c2').email), ['taken']);
assert.deepEqual(codes(yaltaanContact('c2').children.email), ['taken']);

// Agreement: a read that sees another value drops them for good.
setEmail('grace@example.com');
assert.deepEqual(kinds(angularContact('c2').email), []);
assert.deepEqual(codes(yaltaanContact('c2').children.email), []);
setEmail('grace@example.org');
assert.deepEqual(kinds(angularContact('c2').email), []);
assert.deepEqual(codes(yaltaanContact('c2').children.email), []);
assert.equal(angular().valid(), true);
assert.equal(yaltaan.parsed.get().ok, true);

// Departure: a new answer replaces every error of the previous one; Angular keeps those of the fields it does not name.
await answerAngular((tree) => [{ kind: 'taken', fieldTree: angularContact('c2').email }]);
await answerAngular((tree) => [{ kind: 'refused', fieldTree: tree.name }]);
placeIssues(yaltaan, [{ code: 'taken', path: ['contacts', { key: 'c2' }, 'email'] }]);
placeIssues(yaltaan, [{ code: 'refused', path: ['name'] }]);
assert.deepEqual(kinds(angularContact('c2').email), ['taken']);
assert.deepEqual(kinds(angular.name), ['refused']);
assert.deepEqual(codes(yaltaanContact('c2').children.email), []);
assert.deepEqual(codes(yaltaan.children.name), ['refused']);

// Departure: a reset drops them; Angular keeps them while the values stay.
angular().reset();
yaltaan.reset(yaltaan.raw.get());
assert.deepEqual(kinds(angular.name), ['refused']);
assert.deepEqual(codes(yaltaan.children.name), []);

// Departure: a field hidden drops them for good; Angular hides them and shows them again.
placeIssues(yaltaan, [{ code: 'taken', path: ['contacts', { key: 'c2' }, 'email'] }]);
update((value) => ({ ...value, hide: true }));
yaltaan.children.hide.set(true);
assert.deepEqual(kinds(angularContact('c2').email), []);
assert.deepEqual(codes(yaltaanContact('c2').children.email), []);
update((value) => ({ ...value, hide: false }));
yaltaan.children.hide.set(false);
assert.deepEqual(kinds(angularContact('c2').email), ['taken']);
assert.deepEqual(codes(yaltaanContact('c2').children.email), []);

console.log('ok: the errors of a submission agree with Angular Signal Forms, and depart where ADR 0050 says');
