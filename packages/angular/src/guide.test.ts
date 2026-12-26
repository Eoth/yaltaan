// The components of the guide of the bridge (docs/guide/en/angular.md), as an application writes them, with decorators:
// compiled by esbuild with the decorators Angular reads, into a folder of the workspace, where Node finds Angular and
// the packages, then rendered by TestBed over jsdom, and used. Each does what the page says of it.
//
// Not judged here: the types of the examples, and that the translations hold the same code, both judged by
// scripts/check-doc-examples.ts.
import '@angular/compiler';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';

import type { WritableSignal } from '@angular/core';
import { getTestBed, TestBed, type ComponentFixture } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { stop, transform } from 'esbuild-wasm';
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('<!doctype html><html><head></head><body></body></html>');
Object.assign(globalThis, { window, document: window.document, Node: window.Node });
getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());

const root = path.resolve(import.meta.dirname, '../../..');
const cache = path.join(root, 'node_modules/.cache');
mkdirSync(cache, { recursive: true });
const folder = mkdtempSync(path.join(cache, 'yaltaan-angular-guide-'));
after(async () => {
  rmSync(folder, { recursive: true, force: true });
  await stop();
});

/** The component `name` of the guide, rendered. */
async function rendered(name: string): Promise<ComponentFixture<unknown>> {
  const page = readFileSync(path.join(root, 'docs/guide/en/angular.md'), 'utf8');
  const block = [...page.matchAll(/^```ts angular\n(.*?)^```$/gms)].find(([, code]) =>
    code!.includes(`export class ${name} `),
  );
  assert.ok(block, `the guide holds the component ${name}`);
  const { code } = await transform(block[1]!, {
    loader: 'ts',
    format: 'esm',
    tsconfigRaw: { compilerOptions: { experimentalDecorators: true } },
  });
  const file = path.join(folder, `${name}.mjs`);
  writeFileSync(file, code);
  const module = (await import(pathToFileURL(file).href)) as Readonly<Record<string, new () => unknown>>;
  const fixture = TestBed.createComponent(module[name]!);
  await fixture.whenStable();
  return fixture;
}

const pageOf = (fixture: ComponentFixture<unknown>): HTMLElement => fixture.nativeElement as HTMLElement;
const texts = (within: Element, selector: string): (string | undefined)[] =>
  [...within.querySelectorAll(selector)].map((element) => element.textContent?.trim());

function enter(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

async function type(fixture: ComponentFixture<unknown>, input: HTMLInputElement, value: string): Promise<void> {
  enter(input, value);
  await fixture.whenStable();
}

test("the rules beside the schema, in the application's words, checked again as it is typed", async () => {
  const fixture = await rendered('Contract');
  const page = pageOf(fixture);
  const siren = page.querySelector<HTMLInputElement>('#siren')!;
  assert.deepEqual(texts(page, '#siren-errors li'), ['Needed for a French company.']);
  assert.equal(siren.hasAttribute('required'), true);
  assert.equal(siren.getAttribute('aria-invalid'), 'true');
  type Errors = () => { readonly errors: () => readonly { readonly kind: string; readonly message?: string }[] };
  const { contract } = fixture.componentInstance as { readonly contract: Readonly<Record<string, Errors>> };
  const ends = contract['to']!()
    .errors()
    .map(({ kind, message }) => [kind, message]);
  assert.deepEqual(ends, [['rules.ordered', 'The end comes before the start.']]);
  await type(fixture, siren, '732829320');
  assert.deepEqual(texts(page, '#siren-errors li'), []);
  assert.equal(siren.getAttribute('aria-invalid'), 'false');
  fixture.destroy();
});

test('a rule on a list marks each element at fault, and follows it when the list moves', async () => {
  const fixture = await rendered('Order');
  const page = pageOf(fixture);
  const errors = (): unknown[] => [...page.querySelectorAll('ul')].map((list) => texts(list, 'li'));
  assert.deepEqual(errors(), [['rules.unique'], [], ['rules.unique']]);
  const { model } = fixture.componentInstance as { model: WritableSignal<{ products: readonly unknown[] }> };
  model.update(({ products: [first, second, third] }) => ({ products: [second, first, third] }));
  await fixture.whenStable();
  assert.deepEqual(errors(), [[], ['rules.unique'], ['rules.unique']]);
  await type(fixture, page.querySelectorAll('input')[2]!, 'C');
  assert.deepEqual(errors(), [[], [], []]);
  fixture.destroy();
});

test('a form of the library shows its states, and writes go through its nodes', async () => {
  const fixture = await rendered('Account');
  const page = pageOf(fixture);
  const [email, undo] = [page.querySelector<HTMLInputElement>('#email')!, page.querySelector('button')!];
  assert.deepEqual([texts(page, 'li'), undo.disabled], [[], true]);
  await type(fixture, email, 'ab');
  assert.deepEqual([texts(page, 'li'), undo.disabled], [[], false], 'nothing shown before the field is left');
  email.dispatchEvent(new window.Event('blur'));
  await fixture.whenStable();
  assert.deepEqual(texts(page, 'li'), ['schema.too_short']);
  assert.equal(email.getAttribute('aria-invalid'), 'true');
  undo.click();
  await fixture.whenStable();
  assert.deepEqual([texts(page, 'li'), undo.disabled, email.value], [[], true, '']);
  fixture.destroy();
});

test('the email check ends with its page, before or after fetch starts', async (t) => {
  const sent: AbortSignal[] = [];
  t.mock.method(globalThis, 'fetch', (_url: string, { signal }: { signal: AbortSignal }) => {
    sent.push(signal);
    return new Promise(() => {});
  });
  const first = await rendered('Account');
  const second = await rendered('Account');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  enter(pageOf(first).querySelector('input')!, 'ada@example.org');
  enter(pageOf(second).querySelector('input')!, 'emmy@example.org');
  first.destroy();
  t.mock.timers.tick(300);
  await Promise.resolve();
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.aborted, false);
  enter(pageOf(second).querySelector('input')!, 'grace@example.org');
  await Promise.resolve();
  assert.equal(sent[0]!.aborted, true);
  t.mock.timers.tick(300);
  await Promise.resolve();
  assert.equal(sent.length, 2);
  assert.equal(sent[1]!.aborted, false);
  second.destroy();
  assert.equal(sent[1]!.aborted, true);
});
