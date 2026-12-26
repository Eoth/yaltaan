// Examples of what a server answers a submission with, put on the form by `placeIssues` (ADR 0050): the node each path
// names from the root, an item by the key its value holds, by the form's key or by its index among the items submitted;
// what the issues hold back and what they leave alone; when they go; and what the laws of properties.test.ts leave to
// examples: a write and a write back in one batch or before a read, which a view never sees, a read that comes late, a
// validator beside them, a removed item, malformed answers, and the order beside the issues of schemas and rules.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Issue } from '@yaltaan/core/issue';
import { assertScales, declareAdversarial, HostileError } from '@yaltaan/testing';
import { requiredIf } from '@yaltaan/rules';
import { object, string } from '@yaltaan/schema';

import { array, createForm, field, group, placeIssues, type FormNode } from './index.ts';

const codes = (node: FormNode<unknown, unknown>): string[] => node.issues.get().map((issue) => issue.code);

const taken = (path: Issue['path']): Issue => ({ code: 'app.taken', path });

/** A supplier: a name, an address, contacts kept by their key, one of them hidden while `hideSecond` is set. */
function supplier() {
  return createForm(
    group({
      name: field('Acme'),
      hideSecond: field(false),
      address: group({ city: field('Paris'), zip: field('75001') }),
      contacts: array(
        group(
          { key: field(''), email: field('') },
          {
            hidden: {
              reads: [['hideSecond'], ['contacts', { key: undefined }, 'key']],
              when: (hide, key) => hide === true && key === 'c2',
            },
          },
        ),
        {
          identity: ['key'],
          initial: [
            { key: 'c1', email: 'ada@example.org' },
            { key: 'c2', email: 'grace@example.org' },
            { key: 'c3', email: 'alan@example.org' },
          ],
        },
      ),
    }),
  );
}

test('an issue goes to the node its path names from the root, an item by the key its value holds', () => {
  const form = supplier();
  const [, second] = form.children.contacts.items.get();
  placeIssues(form, [
    taken(['contacts', { key: 'c2' }, 'email']),
    { code: 'app.city', path: ['address', 'city'] },
    { code: 'app.refused', path: [] },
  ]);
  assert.deepEqual(second!.children.email.issues.get(), [
    { code: 'app.taken', path: ['contacts', { key: second!.key }, 'email'] },
  ]);
  assert.deepEqual(codes(form.children.address.children.city), ['app.city']);
  assert.deepEqual(codes(form), ['app.refused']);
  assert.deepEqual(codes(form.children.name), []);
});

test('an index names an item among those the array submits; without identity, a key is the form key', () => {
  const form = supplier();
  const [first, second, third] = form.children.contacts.items.get();
  form.children.hideSecond.set(true);
  placeIssues(form, [taken(['contacts', 1, 'email'])]);
  assert.deepEqual(codes(third!.children.email), ['app.taken'], 'the second item submitted is the third: c2 is hidden');
  assert.deepEqual(codes(second!.children.email), []);
  const tags = createForm(group({ tags: array(field(''), { initial: ['a', 'b'] }) }));
  const [, b] = tags.children.tags.items.get();
  placeIssues(tags, [taken(['tags', { key: b!.key }])]);
  assert.deepEqual(b!.issues.get(), [{ code: 'app.taken', path: ['tags', { key: b!.key }] }]);
  assert.deepEqual(codes(first!), []);
});

test('a key beside an index, as a rule gives both, wins where the array knows it, the index without identity', () => {
  const where = (identity: { identity?: string[] }, segment: { key: unknown; index: number }): number[] => {
    const rows = array(group({ id: field(0) }), { ...identity, initial: [{ id: 2 }, { id: 1 }, { id: 0 }] });
    const form = createForm(group({ rows }));
    placeIssues(form, [{ code: 'app.taken', path: ['rows', segment] }]);
    return form.children.rows.items.get().map((item) => item.issues.get().length);
  };
  // The server read the elements in this order, or in another one since the user moved them.
  assert.deepEqual(where({ identity: ['id'] }, { key: 2, index: 0 }), [1, 0, 0]);
  assert.deepEqual(where({ identity: ['id'] }, { key: 2, index: 1 }), [1, 0, 0]);
  assert.deepEqual(where({ identity: ['id'] }, { key: 2, index: 9 }), [1, 0, 0]);
  // The keys the form gives are its own: here 0, 1 and 2, which name nothing in what a server read.
  assert.deepEqual(where({}, { key: 2, index: 0 }), [1, 0, 0]);
  assert.deepEqual(where({}, { key: 'x', index: 2 }), [0, 0, 1]);
});

test('a path that names no node puts its issue on the deepest node it names, the rest of the path kept', () => {
  const form = supplier();
  const { contacts, address } = form.children;
  const [first] = contacts.items.get();
  placeIssues(form, [
    taken(['contacts', { key: 'nobody' }, 'email']),
    taken(['contacts', 9]),
    taken(['address', 'street']),
    taken(['address', 'city', 'line', 2]),
    taken(['__proto__', 'polluted']),
    taken(['contacts', { key: 'c1' }, 'email', 0]),
  ]);
  assert.deepEqual(
    contacts.issues.get().map((issue) => issue.path),
    [
      ['contacts', { key: 'nobody' }, 'email'],
      ['contacts', 9],
    ],
  );
  assert.deepEqual(
    address.issues.get().map((issue) => issue.path),
    [['address', 'street']],
  );
  assert.deepEqual(
    address.children.city.issues.get().map((issue) => issue.path),
    [['address', 'city', 'line', 2]],
  );
  assert.deepEqual(
    form.issues.get().map((issue) => issue.path),
    [['__proto__', 'polluted']],
  );
  assert.deepEqual(
    first!.children.email.issues.get().map((issue) => issue.path),
    [['contacts', { key: first!.key }, 'email', 0]],
  );
  assert.equal(({} as { polluted?: unknown }).polluted, undefined);
});

test('an item left out is named by no key, nor is any item of an array left out', () => {
  const form = supplier();
  const { contacts, hideSecond } = form.children;
  hideSecond.set(true);
  placeIssues(form, [taken(['contacts', { key: 'c2' }, 'email'])]);
  assert.deepEqual(codes(contacts), ['app.taken']);
  const keyed = createForm(
    group({
      hide: field(true),
      rows: array(group({ id: field(''), note: field('') }), {
        identity: ['id'],
        initial: [{ id: 'r1', note: '' }],
        hidden: { reads: [['hide']], when: (hide) => hide === true },
      }),
    }),
  );
  placeIssues(keyed, [taken(['rows', { key: 'r1' }, 'note']), taken(['rows', 0])]);
  assert.deepEqual(codes(keyed.children.rows), [], 'the array, left out, gives them to the root');
  assert.deepEqual(
    keyed.issues.get().map((issue) => issue.path),
    [
      ['rows', { key: 'r1' }, 'note'],
      ['rows', 0],
    ],
  );
});

test('an issue that names a node left out lands on the nearest node submitted above it, which keeps the path', () => {
  const form = createForm(
    group({
      company: group({
        hasParent: field(false),
        parent: group(
          { name: field(''), siren: field('') },
          { optional: true, hidden: { reads: [['company', 'hasParent']], when: (has) => has !== true } },
        ),
      }),
    }),
  );
  const { company } = form.children;
  placeIssues(form, [taken(['company', 'parent', 'siren']), taken(['company', 'hasParent'])]);
  assert.deepEqual(codes(company.children.parent.children.siren), []);
  assert.deepEqual(codes(company.children.parent), []);
  assert.deepEqual(company.issues.get(), [taken(['company', 'parent', 'siren'])]);
  assert.deepEqual(codes(company.children.hasParent), ['app.taken']);
  assert.equal(form.submit().ok, false);
  company.children.hasParent.set(true);
  assert.deepEqual([codes(company), codes(company.children.hasParent)], [[], []]);
});

test('an issue follows its item when it moves, and holds the read value of its node and its ancestors', () => {
  const form = supplier();
  const { contacts } = form.children;
  const [, second] = contacts.items.get();
  placeIssues(form, [taken(['contacts', { key: 'c2' }, 'email'])]);
  contacts.move(second!, 2);
  contacts.remove(contacts.items.get()[0]!);
  assert.deepEqual(codes(second!.children.email), ['app.taken']);
  assert.equal(second!.children.email.parsed.get().ok, false);
  assert.equal(second!.parsed.get().ok, false);
  assert.deepEqual(form.submit(), { ok: false, error: [taken(['contacts', { key: second!.key }, 'email'])] });
  assert.equal(form.children.address.parsed.get().ok, true);
});

test('the read value keeps the result submit() returned until something changes: a stale answer is told apart', () => {
  const form = supplier();
  const sent = form.submit();
  form.children.name.touch();
  form.children.hideSecond.set(false);
  assert.equal(form.parsed.get(), sent, 'nothing changed: the answer may be placed');
  form.children.contacts.items.get()[0]!.children.email.set('ada@example.com');
  assert.notEqual(form.parsed.get(), sent, 'the user edited while the server answered');
});

test('a warning is shown and holds nothing back', () => {
  const form = supplier();
  placeIssues(form, [{ code: 'app.unusual', path: ['name'], severity: 'warning' }]);
  assert.deepEqual(codes(form.children.name), ['app.unusual']);
  assert.equal(form.submit().ok, true);
});

test('an issue stays while its node submits the same value: writes elsewhere, the same value, a submission', () => {
  const form = supplier();
  const { name, address, contacts } = form.children;
  placeIssues(form, [taken(['name']), taken(['address', 'city'])]);
  address.children.zip.set('75002');
  contacts.insert(0, { key: 'c4', email: '' });
  contacts.move(contacts.items.get()[0]!, 3);
  name.set('Acme');
  name.touch();
  form.submit();
  form.children.hideSecond.set(true);
  assert.deepEqual(codes(name), ['app.taken']);
  assert.deepEqual(codes(address.children.city), ['app.taken']);
});

test('an issue goes for good at the first change of what its node submits, and never comes back', () => {
  const form = supplier();
  const { name, address, contacts, hideSecond } = form.children;
  const [, second] = contacts.items.get();
  placeIssues(form, [
    taken(['name']),
    taken(['address']),
    taken(['contacts']),
    taken(['contacts', { key: 'c2' }]),
    { code: 'app.city', path: ['address', 'city'] },
  ]);
  name.set('Acme Inc.');
  assert.deepEqual(codes(name), []);
  name.set('Acme');
  assert.deepEqual(codes(name), [], 'the value set back brings nothing back');
  address.children.zip.set('75002');
  assert.deepEqual(codes(address), [], 'a group goes at a change below it');
  assert.deepEqual(codes(address.children.city), ['app.city'], 'a field below that kept its value keeps its issue');
  contacts.move(contacts.items.get()[2]!, 0);
  assert.deepEqual(codes(contacts), [], 'an array goes when its items move');
  hideSecond.set(true);
  assert.deepEqual(codes(second!), [], 'a node left out goes');
  hideSecond.set(false);
  assert.deepEqual(codes(second!), []);
  placeIssues(form, [taken(['contacts', { key: 'c2' }, 'email'])]);
  hideSecond.set(true);
  assert.deepEqual(codes(second!.children.email), [], 'a node under one left out goes, its own value unchanged');
  hideSecond.set(false);
  assert.deepEqual(codes(second!.children.email), []);
});

test('an issue on a blank field goes once its optional sub-form is left empty, its own value unchanged', () => {
  const form = createForm(group({ parent: group({ name: field(''), siren: field('123') }, { optional: true }) }));
  const { name, siren } = form.children.parent.children;
  placeIssues(form, [{ code: 'app.required', path: ['parent', 'name'] }]);
  assert.deepEqual(codes(name), ['app.required']);
  siren.set('');
  assert.deepEqual(codes(name), [], 'the sub-form is absent: what the field submits changed');
  siren.set('123');
  assert.deepEqual(codes(name), []);
});

test('an issue goes at a reset of its node or of an ancestor, not of a node below it, and at the next place', () => {
  const form = supplier();
  const { name, address } = form.children;
  placeIssues(form, [taken(['address']), taken(['address', 'city']), taken(['name'])]);
  address.children.zip.reset();
  assert.deepEqual(codes(address), ['app.taken'], 'a reset below that changes no value leaves the group its issue');
  assert.deepEqual(codes(address.children.city), ['app.taken']);
  address.children.city.reset();
  assert.deepEqual(codes(address.children.city), []);
  assert.deepEqual(codes(address), ['app.taken']);
  form.reset(form.raw.get());
  assert.deepEqual([codes(address), codes(name)], [[], []]);
  placeIssues(form, [taken(['name'])]);
  placeIssues(form, [taken(['address'])]);
  assert.deepEqual([codes(address), codes(name)], [['app.taken'], []]);
  placeIssues(form, []);
  assert.deepEqual(codes(address), []);
});

test('a write and a write back in one batch, or before any read, change nothing a view sees: the issue stays', () => {
  const form = supplier();
  const { name } = form.children;
  placeIssues(form, [taken(['name'])]);
  let told = 0;
  const stop = name.issues.subscribe(() => told++);
  form.graph.batch(() => {
    name.set('Other');
    name.set('Acme');
  });
  assert.deepEqual(codes(name), ['app.taken']);
  assert.equal(told, 0);
  stop();
  // Read only when a state that needs it is read, as Angular's linkedSignal: a value changed and set back before.
  name.set('Other');
  name.set('Acme');
  assert.deepEqual(codes(name), ['app.taken']);
  name.set('Other');
  assert.deepEqual(codes(name), []);
});

test('scale: once an issue of the root goes, a write costs the same in a list of 250 rows as of 4,000', async () => {
  const writes = async (n: number): Promise<() => void> => {
    const form = createForm(
      group({
        rows: array(group({ key: field(''), email: field('') }), {
          identity: ['key'],
          maxLength: n,
          initial: Array.from({ length: n }, (_, i) => ({ key: `r${i}`, email: '' })),
        }),
      }),
      { maxItems: n },
    );
    const emails = form.children.rows.items.get().map((row) => row.children.email);
    form.issues.subscribe(() => undefined);
    emails[0]!.issues.subscribe(() => undefined);
    placeIssues(form, [{ code: 'app.refused', path: [] }]);
    emails[0]!.set('changed');
    assert.deepEqual(codes(form), []);
    await Promise.resolve();
    let value = 0;
    return () => {
      for (let i = 0; i < 200; i++) {
        emails[0]!.set(String((value += 1)));
      }
    };
  };
  assertScales('200 writes, sixteen times the rows', await writes(250), await writes(4_000), {
    expected: 1,
    refused: 16,
  });
});

test('an issue put again on a node whose issue just went, before the next microtask, stays', async () => {
  const form = supplier();
  const { name } = form.children;
  placeIssues(form, [taken(['name'])]);
  name.set('Acme Inc.');
  assert.deepEqual(codes(name), []);
  placeIssues(form, [{ code: 'app.refused', path: ['name'] }]);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(codes(name), ['app.refused']);
  name.set('Acme');
  assert.deepEqual(codes(name), []);
});

test('a listener of the issues, or of the read value, is told once when an issue goes', () => {
  const form = supplier();
  const { name } = form.children;
  placeIssues(form, [taken(['name'])]);
  const told = { issues: 0, parsed: 0, root: 0 };
  name.issues.subscribe(() => told.issues++);
  name.parsed.subscribe(() => told.parsed++);
  form.parsed.subscribe(() => told.root++);
  name.set('Acme Inc.');
  assert.deepEqual(told, { issues: 1, parsed: 1, root: 1 });
  assert.equal(form.parsed.get().ok, true);
});

test('issues come after those of schemas and rules, and a validator runs beside them, neither held nor aborted', () => {
  const asked: string[] = [];
  const form = createForm(
    group(
      {
        siren: field('12', {
          schema: string({ minLength: 3 }),
          validate: (siren) => (asked.push(siren), siren === '123' ? [{ code: 'app.registered', path: [] }] : []),
        }),
        parent: field(''),
      },
      {
        schema: object({ siren: string({ maxLength: 1 }), parent: string() }),
        rules: [requiredIf({ reads: [['siren']], when: () => true }, [['parent']])],
      },
    ),
  );
  const { siren, parent } = form.children;
  placeIssues(form, [taken(['siren']), taken(['parent'])]);
  assert.deepEqual(codes(siren), ['schema.too_long', 'schema.too_short', 'app.taken']);
  assert.deepEqual(codes(parent), ['rules.required_if', 'app.taken']);
  placeIssues(form, []);
  siren.set('123');
  placeIssues(form, [taken(['siren'])]);
  assert.deepEqual(codes(siren), ['schema.too_long', 'app.taken']);
  const relaxed = createForm(
    group({
      siren: field('123', {
        validate: (value) => (asked.push(value), [{ code: 'app.registered', path: [] }]),
      }),
    }),
  );
  placeIssues(relaxed, [taken(['siren'])]);
  assert.deepEqual(codes(relaxed.children.siren), ['app.registered', 'app.taken']);
  assert.deepEqual(asked, ['123']);
});

test('a removed item keeps its issue, which no state of the form reads; a reset that gives it back drops it', () => {
  const form = supplier();
  const { contacts } = form.children;
  const [, second] = contacts.items.get();
  placeIssues(form, [taken(['contacts', { key: 'c2' }, 'email'])]);
  contacts.remove(second!);
  assert.deepEqual(codes(second!.children.email), ['app.taken']);
  assert.equal(form.submit().ok, true);
  form.reset();
  assert.ok(contacts.items.get().includes(second!));
  assert.deepEqual(codes(second!.children.email), []);
});

test('a condition that throws breaks only the states that read it, the issue put beside it held', () => {
  const form = createForm(
    group({
      boom: field(false),
      name: field('Acme'),
      note: field('', {
        hidden: {
          reads: [['boom']],
          when: (boom) => {
            if (boom === true) {
              throw new RangeError('broken condition');
            }
            return false;
          },
        },
      }),
    }),
  );
  const { boom, name, note } = form.children;
  boom.set(true);
  assert.throws(() => form.raw.get() && form.parsed.get(), RangeError);
  placeIssues(form, [taken(['name']), taken(['note'])]);
  assert.deepEqual(codes(name), ['app.taken']);
  assert.throws(() => note.issues.get(), RangeError);
  boom.set(false);
  assert.deepEqual(codes(note), [], 'what the node submits changed from the error to its value');
  assert.deepEqual(codes(name), ['app.taken']);
});

test('an answer that is not a list of issues throws a TypeError and puts nothing', () => {
  const form = supplier();
  placeIssues(form, [taken(['name'])]);
  for (const answer of [
    undefined,
    'refused',
    [{ path: ['name'] }],
    [{ code: 'app.taken', path: 'name' }],
    [null],
    { length: 1, 0: taken(['name']) },
  ]) {
    assert.throws(() => placeIssues(form, answer as unknown as Issue[]), TypeError, JSON.stringify(answer));
  }
  const throwing = {
    code: 'app.taken',
    get path(): never {
      throw new RangeError('unreadable');
    },
  };
  assert.throws(() => placeIssues(form, [throwing as unknown as Issue]), RangeError);
  assert.deepEqual(codes(form.children.name), ['app.taken'], 'the issues put before are kept');
  let reads = 0;
  const shifting = {
    code: 'app.shifting',
    get path(): unknown {
      return reads++ === 0 ? ['name'] : 'name';
    },
  };
  placeIssues(form, [shifting as unknown as Issue]);
  assert.deepEqual(form.children.name.issues.get(), [{ code: 'app.shifting', path: ['name'] }], 'each issue read once');
});

test('an answer holds no more issues than the form may read items in one write, its maxItems', () => {
  const form = createForm(group({ name: field('') }), { maxItems: 3 });
  placeIssues(form, [taken(['name'])]);
  assert.throws(
    () =>
      placeIssues(
        form,
        Array.from({ length: 4 }, () => taken(['name'])),
      ),
    RangeError,
  );
  assert.deepEqual(codes(form.children.name), ['app.taken'], 'nothing put');
  placeIssues(
    form,
    Array.from({ length: 3 }, () => taken(['name'])),
  );
  assert.equal(form.children.name.issues.get().length, 3);
});

test('the issue keeps its code, parameters and cause, its path only rewritten for items', () => {
  const form = supplier();
  const cause = new Error('held by supplier 42');
  const given: Issue = { code: 'app.taken', path: ['name'], params: { by: 42 }, cause, severity: 'error' };
  placeIssues(form, [given]);
  assert.deepEqual(form.children.name.issues.get(), [given]);
  assert.equal(form.children.name.issues.get()[0]!.cause, cause);
  const [first] = form.children.contacts.items.get();
  placeIssues(form, [{ ...given, path: ['contacts', { key: 'c1' }] }]);
  assert.deepEqual(first!.issues.get(), [{ ...given, path: ['contacts', { key: first!.key }] }]);
});

test('placeIssues takes the root of a form and a list of issues', () => {
  const form = supplier();
  const answer: readonly Issue[] = [];
  placeIssues(form, answer);
  // @ts-expect-error: a node below the root is not a form
  assert.throws(() => placeIssues(form.children.address, answer), TypeError);
  assert.throws(() => placeIssues({} as typeof form, answer), TypeError);
  // @ts-expect-error: an answer is a list of issues
  assert.throws(() => placeIssues(form, [{ path: [] }]), TypeError);
});

// Adversarial declarations.

/** Only the hostile value's own error comes out, or what placeIssues throws of a malformed answer. */
function ownErrorOnly(run: () => void): void {
  try {
    run();
  } catch (error) {
    assert.ok(
      error instanceof HostileError || error instanceof TypeError || error instanceof RangeError,
      String(error),
    );
  }
}

declareAdversarial('@yaltaan/form', 'placeIssues', {
  boundary: (value) => {
    const form = createForm(group({ value: field(value) }));
    placeIssues(form, [{ code: 'app.taken', path: ['value'], params: { value } }]);
    form.children.value.set(value);
    assert.ok(Object.is(form.children.value.issues.get()[0]!.params!['value'], value));
  },
  structures: (value) =>
    ownErrorOnly(() => {
      const form = supplier();
      placeIssues(form, [
        taken(['contacts', value as never, 'email']),
        taken(['contacts', { key: value }]),
        { code: 'app.taken', path: ['name'], cause: value },
      ]);
      assert.equal(form.children.name.issues.get().length, 1);
    }),
  hostile: (value) =>
    ownErrorOnly(() => {
      const form = supplier();
      placeIssues(form, value as never);
      placeIssues(form, [value] as never);
      placeIssues(form, [{ code: 'app.taken', path: value }] as never);
      placeIssues(form, [taken(['contacts', value as never])]);
    }),
  unicode: (text) => {
    const form = supplier();
    const [first] = form.children.contacts.items.get();
    first!.children.key.set(text === '' ? 'blank' : text);
    placeIssues(form, [{ code: text || 'app.taken', path: ['contacts', { key: text === '' ? 'blank' : text }] }]);
    assert.deepEqual(codes(first!), [text || 'app.taken']);
  },
  callbacks: { na: 'placeIssues calls nothing the caller gives: the conditions it reads run in the form' },
  async: { na: 'placeIssues is synchronous and takes no signal' },
});
