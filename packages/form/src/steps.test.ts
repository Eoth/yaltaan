// A step covers the union of the subtrees at its paths. For branches that stay in the submission,
// every parsed result is ok exactly when no covered issue blocks and no covered node is pending.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import type { Issue } from '@yaltaan/core/issue';
import { requiredIf } from '@yaltaan/rules';
import { fc } from '@yaltaan/testing';

import { array, createForm, field, group, placeIssues, submitWithSnapshot, type FormNode } from './index.ts';

type Part = Pick<FormNode<unknown, unknown>, 'parsed' | 'pending' | 'touch'>;

const ready = (parts: readonly Part[]) => parts.every((part) => part.parsed.get().ok);

const errors = (parts: readonly Part[]) =>
  parts.flatMap((part) => {
    const result = part.parsed.get();
    return result.ok ? [] : result.error.filter((issue) => issue.severity !== 'warning');
  });

const readyWithOmissions = (parts: readonly Part[]) =>
  !parts.some((part) => part.pending.get()) && errors(parts).length === 0;

test('checking a step agrees with filtering the reply by segment prefix, even after rows move', () => {
  const paths = [
    [],
    ['company'],
    ['company', 'name'],
    ['company.name'],
    ['contacts'],
    ['contacts', { key: 'a' }],
    ['contacts', { key: 'a' }, 'email'],
    ['contacts', { key: 'b' }],
    ['contacts', { key: 'b' }, 'email'],
  ] as const;
  const reply = fc.array(
    fc.record({ path: fc.constantFrom(...paths), severity: fc.constantFrom('error', 'warning', undefined) }),
    { maxLength: 16 },
  );
  const indexes = paths.map((_, index) => index);
  fc.assert(
    fc.property(fc.subarray(indexes), reply, fc.boolean(), (selected, answers, moved) => {
      const form = createForm(
        group({
          company: group({ name: field('') }),
          'company.name': field(''),
          contacts: array(group({ id: field(''), email: field('') }), {
            identity: ['id'],
            initial: [
              { id: 'a', email: '' },
              { id: 'b', email: '' },
            ],
          }),
        }),
      );
      const { company, contacts } = form.children;
      const a = contacts.items.get()[0]!;
      const b = contacts.items.get()[1]!;
      const nodes = [
        form,
        company,
        company.children.name,
        form.children['company.name'],
        contacts,
        a,
        a.children.email,
        b,
        b.children.email,
      ];
      const parts = selected.map((index) => nodes[index]!);
      assert.equal(submitWithSnapshot(form).ok, true);
      if (moved) contacts.move(b, 0);
      const issues = answers.map(({ path, severity }, i): Issue => ({
        code: 'app.issue' + i,
        path,
        ...(severity === undefined ? {} : { severity }),
      }));
      placeIssues(form, issues);

      const expected = issues.filter(({ path, severity }) => {
        // A move changes the submitted list and root, but each row keeps its submitted value.
        if (moved && (!path.length || (path.length === 1 && path[0] === 'contacts'))) return false;
        return (
          severity !== 'warning' &&
          selected.some((index) => {
            const prefix = paths[index]!;
            return isDeepStrictEqual(path.slice(0, prefix.length), prefix);
          })
        );
      });
      const actual = new Set(errors(parts).map((issue) => issue.code));
      assert.deepEqual(actual, new Set(expected.map((issue) => issue.code)));
      assert.equal(ready(parts), expected.length === 0);
      assert.equal(readyWithOmissions(parts), expected.length === 0);
    }),
    { numRuns: 300 },
  );
});

test('Next touches every part, and a later change can invalidate a step through a rule', () => {
  const form = createForm(
    group(
      { country: field('DE'), documents: group({ extract: field('') }), declarations: field('') },
      {
        rules: [requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['documents', 'extract']])],
      },
    ),
  );
  const { country, documents, declarations } = form.children;
  const parts = [documents, declarations];
  form.graph.batch(() => parts.forEach((part) => part.touch()));
  assert.equal(ready(parts), true);
  assert.equal(documents.children.extract.touched.get(), true);
  assert.equal(declarations.touched.get(), true);
  assert.equal(country.touched.get(), false);
  assert.equal(form.submitted.get(), false);
  country.set('FR');
  assert.equal(ready([country]), true);
  assert.equal(ready(parts), false);
  assert.equal(form.submit().ok, false);
  country.set('DE');
  assert.equal(ready(parts), true);
});

test('a pending check blocks its branch and descendants but leaves a sibling free', async () => {
  const form = createForm(
    group({
      company: group({ name: field('') }, { validate: async () => [] }),
      contacts: field(''),
    }),
  );
  const { company, contacts } = form.children;
  assert.equal(ready([company.children.name]), false);
  assert.equal(readyWithOmissions([company.children.name]), false);
  assert.equal(ready([company]), false);
  assert.equal(ready([form]), false);
  assert.equal(ready([contacts]), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ready([company.children.name, contacts]), true);
});

test('an omitted field gives its server issue to its included parent, keeping the original path', () => {
  const form = createForm(
    group({ company: group({ tax: field('', { hidden: { reads: [], when: () => true } }) }), contacts: field('') }),
  );
  const { company, contacts } = form.children;
  assert.equal(ready([company]), true);
  const { tax } = company.children;
  assert.equal(tax.parsed.get().ok, false);
  assert.equal(readyWithOmissions([tax]), true);
  const issue = { code: 'app.tax', path: ['company', 'tax'] };
  placeIssues(form, [issue]);
  assert.deepEqual(company.issues.get(), [issue]);
  assert.equal(readyWithOmissions([tax]), true);
  assert.equal(ready([company]), false);
  assert.equal(ready([contacts]), true);
});
