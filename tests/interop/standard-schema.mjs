// The same order through each writer and reader of ADR 0107. Read the fields themselves, since a form can reject
// an order and still show an error on the wrong line.
import '@angular/compiler';
import assert from 'node:assert/strict';

import { Injector, signal } from '@angular/core';
import { form, validateStandardSchema } from '@angular/forms/signals';
import { FieldApi, FormApi } from '@tanstack/form-core';
import fc from 'fast-check';
import { JSDOM } from 'jsdom';

import { orderForm, orders } from './orders.mts';

const { window } = new JSDOM('<!doctype html>');
Object.assign(globalThis, { window, document: window.document });
const { getTestBed, TestBed } = await import('@angular/core/testing');
const { BrowserTestingModule, platformBrowserTesting } = await import('@angular/platform-browser/testing');
getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
const injector = TestBed.inject(Injector);

function expectedFields({ name, contact, lines }, refined) {
  const fields = new Set();
  const nonempty = (value) => typeof value === 'string' && value.length > 0;
  if (!nonempty(name)) fields.add('name');
  if (typeof contact.email !== 'string') fields.add('contact.email');
  if (typeof contact.phone !== 'string') fields.add('contact.phone');
  if (lines.length === 0) fields.add('lines');
  for (const [i, { sku, qty }] of lines.entries()) {
    if (!nonempty(sku)) fields.add(`lines[${i}].sku`);
    if (!Number.isFinite(qty) || qty < 1) fields.add(`lines[${i}].qty`);
  }
  if (refined && fields.size === 0) {
    if (!contact.email && !contact.phone) {
      fields.add('contact.email');
      fields.add('contact.phone');
    }
    const skus = lines.map((line) => line.sku);
    for (const [i, sku] of skus.entries()) {
      if (skus.indexOf(sku) !== skus.lastIndexOf(sku)) fields.add(`lines[${i}].sku`);
    }
  }
  return fields;
}

function fieldName(path) {
  let name = '';
  for (const segment of path) {
    const key = typeof segment === 'object' ? segment.key : segment;
    if (typeof key === 'number') name += `[${key}]`;
    else name += name ? `.${key}` : key;
  }
  return name;
}

function tanstackFields(input, schema, names, check) {
  const tree = new FormApi({ defaultValues: input, validators: { onChange: schema } });
  const unmount = tree.mount();
  const cleanups = names.map((name) => new FieldApi({ form: tree, name }).mount());
  try {
    tree.validateSync('change');
    check(
      'TanStack Form',
      tree.state.isValid,
      names.filter((name) => tree.getFieldMeta(name).errors.length),
    );
    check('TanStack Form error map', tree.state.isValid, Object.keys(tree.state.errorMap.onChange ?? {}));
  } finally {
    for (const cleanup of cleanups) cleanup();
    unmount();
  }
}

function compare(input) {
  const paths = [[], ['name'], ['contact'], ['contact', 'email'], ['contact', 'phone'], ['lines']];
  for (const i of input.lines.keys()) paths.push(['lines', i], ['lines', i, 'sku'], ['lines', i, 'qty']);
  const names = paths.slice(1).map(fieldName);
  const original = structuredClone(input);
  const basic = expectedFields(input, false);
  const withRules = expectedFields(input, true);

  for (const { vendor, schema, refined } of orders) {
    const source = refined ? `refine(${vendor})` : vendor;
    const expected = refined ? withRules : basic;
    const check = (reader, valid, fields) => {
      const actual = { reader, source, fields: new Set(fields), valid };
      assert.deepEqual(actual, { reader, source, fields: expected, valid: expected.size === 0 });
    };

    const standard = schema['~standard'];
    assert.equal(standard.version, 1, source);
    assert.equal(standard.vendor, refined ? 'yaltaan' : vendor, source);
    const result = standard.validate(input);
    check(
      'Standard Schema',
      result.issues === undefined,
      (result.issues ?? []).map((issue) => fieldName(issue.path ?? [])),
    );
    if (!result.issues) assert.deepEqual(result.value, original, source);

    const root = orderForm(schema);
    root.set(input);
    const parsed = root.parsed.get();
    const nodeAt = (node, key) => (typeof key === 'number' ? node.items.get()[key] : node.children[key]);
    check(
      'Yaltaan form',
      parsed.ok,
      paths.filter((path) => path.reduce(nodeAt, root).issues.get().length).map(fieldName),
    );
    if (parsed.ok) assert.deepEqual(parsed.value, original, source);

    // Angular treats a callable schema as a selector. ArkType needs one more function around it.
    const validator = typeof schema === 'function' ? () => schema : schema;
    const model = signal(structuredClone(input));
    const angular = form(model, (path) => validateStandardSchema(path, validator), { injector });
    const fieldAt = (path) => path.reduce((node, key) => node[key], angular);
    const marked = paths.filter((path) => fieldAt(path)().errors().length);
    check('Angular Signal Forms', angular().valid(), marked.map(fieldName));

    tanstackFields(input, schema, names, check);
    assert.deepEqual(input, original, source);
  }
}

const word = fc.string({ minLength: 1, maxLength: 12 });
const text = fc.oneof(word, fc.constantFrom('', 'A', 'B', '👩\u200d🔬', 'e\u0301'));
const raw = fc.oneof(text, fc.constantFrom(null, 0, false));
const qty = fc.oneof(fc.integer({ min: -2, max: 5 }), fc.constantFrom(NaN, Infinity, -0, 1.5, '1', null));
const record = (fields) => fc.record(fields, { noNullPrototype: true });
const order = (name, value, sku, quantity) =>
  record({
    name,
    contact: record({ email: value, phone: value }),
    lines: fc.array(record({ sku, qty: quantity }), { maxLength: 5 }),
  });
const sku = fc.oneof(word, fc.constantFrom('A', 'B'));
const generated = fc.oneof(order(word, text, sku, fc.integer({ min: 1, max: 10 })), order(raw, raw, raw, qty));
const blank = { email: '', phone: '' };
const line = { sku: 'A', qty: 1 };
const examples = [
  { name: 'Ada', contact: { ...blank, email: 'a' }, lines: [line] },
  { name: 'Ada', contact: blank, lines: [line] },
  { name: 'Ada', contact: blank, lines: [] },
  { name: 'Ada', contact: blank, lines: [line, { sku: 'B', qty: 1 }, { ...line }] },
  { name: '', contact: blank, lines: [line, { sku: '', qty: 0 }, { ...line }] },
  { name: null, contact: { email: false, phone: 0 }, lines: [{ sku: 1, qty: Infinity }] },
];
const numRuns = 100;
assert.equal(orders.length, 8, 'four schemas, each with and without rules');
fc.assert(fc.property(generated, compare), { seed: 107, numRuns, examples: examples.map((input) => [input]) });
console.log(`ok: Standard Schema, ${numRuns} orders × ${orders.length} schemas in Yaltaan, Angular and TanStack Form`);
