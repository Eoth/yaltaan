// What a form of Signal Forms that reads a schema leaves in memory once destroyed, in a component and in an injector of
// its own, and the recipe the guide of the schema gives for the second (docs/guide/en/schema.md, "In a form engine"):
// run as the guide writes it, it leaves nothing, and gives the errors `validateStandardSchema` gives. That Angular
// keeps a form in the second case is judged as well: that test turns red on the release that lets go of it, and the
// warning of the guide goes with it.
//
// Not judged here: how much a form kept weighs, and a schema that answers later, which the recipe refuses.
import '@angular/compiler';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import {
  ApplicationRef,
  Component,
  createComponent,
  createEnvironmentInjector,
  EnvironmentInjector,
  signal,
} from '@angular/core';
import { getTestBed, TestBed } from '@angular/core/testing';
import { form, validateStandardSchema, type FieldTree, type SchemaPath } from '@angular/forms/signals';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { array, number, object, string, type StandardSchema } from '@yaltaan/schema';
import { stop, transform } from 'esbuild-wasm';
import fc from 'fast-check';
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('<!doctype html><html><head></head><body></body></html>');
Object.assign(globalThis, { window, document: window.document, Node: window.Node });
getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());

const root = path.resolve(import.meta.dirname, '../../..');
const cache = path.join(root, 'node_modules/.cache');
mkdirSync(cache, { recursive: true });
const folder = mkdtempSync(path.join(cache, 'yaltaan-angular-recipe-'));
after(async () => {
  rmSync(folder, { recursive: true, force: true });
  await stop();
});

/** The code of the guide of the schema fenced for Angular, in `language`. */
function recipeOf(language: 'en' | 'fr'): string {
  const lines = readFileSync(path.join(root, 'docs/guide', language, 'schema.md'), 'utf8').split('\n');
  const start = lines.indexOf('```ts angular');
  const end = lines.indexOf('```', start + 1);
  assert.ok(start !== -1 && end !== -1, `the guide in ${language} holds the recipe, fenced \`\`\`ts angular`);
  return lines.slice(start + 1, end).join('\n');
}

type Read = <T>(path: SchemaPath<T>, schema: StandardSchema) => void;
const file = path.join(folder, 'recipe.mjs');
writeFileSync(file, (await transform(recipeOf('en'), { loader: 'ts', format: 'esm' })).code);
const { validateBySchema } = (await import(pathToFileURL(file).href)) as { validateBySchema: Read };

const order = object({
  reference: string({ minLength: 2 }),
  buyer: object({ email: string({ minLength: 3 }) }),
  lines: array(object({ quantity: number({ min: 1 }) }), { minLength: 1 }),
});
interface Order {
  readonly reference: string;
  readonly buyer: { readonly email: string };
  readonly lines: readonly { readonly quantity: number }[];
}

const empty: Order = { reference: '', buyer: { email: '' }, lines: [] };

const environment = TestBed.inject(EnvironmentInjector);
const READERS: Readonly<Record<string, (path: SchemaPath<Order>) => void>> = {
  'the recipe of the guide': (path) => validateBySchema(path, order),
  validateStandardSchema: (path) => validateStandardSchema(path as never, order as never),
};

test('the guide gives the same recipe in both languages, comments aside', () => {
  const [en, fr] = (['en', 'fr'] as const).map((language) =>
    recipeOf(language).replace(/^\s*(?:\/\/|\/\*\*).*$/gm, ''),
  );
  assert.equal(fr, en);
});

test('the recipe gives the errors validateStandardSchema gives, on the same fields', () => {
  const orders: fc.Arbitrary<Order> = fc.record({
    reference: fc.string({ maxLength: 4 }),
    buyer: fc.record({ email: fc.string({ maxLength: 5 }) }),
    lines: fc.array(fc.record({ quantity: fc.integer({ min: -2, max: 3 }) }), { maxLength: 3 }),
  });
  fc.assert(
    fc.property(orders, (values) => {
      const [recipe, angular] = Object.values(READERS).map((read) => {
        const injector = createEnvironmentInjector([], environment);
        try {
          const tree = form(signal(values), read, { injector });
          return tree()
            .errorSummary()
            .map((error) => ({
              ...error,
              fieldTree: error
                .fieldTree()
                .name()
                .replace(/^.*?form\d+/, ''),
            }));
        } finally {
          injector.destroy();
        }
      });
      assert.deepEqual(recipe, angular);
      assert.equal(recipe!.length, order['~standard'].validate(values).issues?.length ?? 0);
    }),
  );
});

test('the recipe refuses a schema that answers later', () => {
  const later = { '~standard': { version: 1, vendor: 'test', validate: () => Promise.resolve({ value: 0 }) } } as const;
  const injector = createEnvironmentInjector([], environment);
  const tree = form(signal(empty), (path) => validateBySchema(path, later as never), { injector });
  assert.throws(() => tree().errors(), /answers later/);
  injector.destroy();
});

test('an error of a value the model does not hold is on the last field on the way to it, not on the whole form', () => {
  const values = { ...empty, reference: 'A-1', buyer: {}, lines: [{ quantity: 1 }] } as unknown as Order;
  const seen = Object.values(READERS).map((read) => {
    const injector = createEnvironmentInjector([], environment);
    const tree = form(signal(values), read, { injector });
    const shown = [tree(), tree.buyer()].map((state) => state.errors().map(({ message }) => message));
    injector.destroy();
    return shown;
  });
  // `validateStandardSchema` leaves it on the form.
  assert.deepEqual(seen, [
    [[], ['schema.missing']],
    [['schema.missing'], []],
  ]);
});

setFlagsFromString('--expose_gc');
const collect = runInNewContext('gc') as () => void;
const turn = (): Promise<unknown> => new Promise((resolve) => setImmediate(resolve));
const FORMS = 10;

/** How many of the forms `open` opens and destroys, one after the other, are still in memory afterwards. */
async function kept(open: () => FieldTree<Order>): Promise<number> {
  const forms: WeakRef<object>[] = [];
  for (let count = 0; count < FORMS; count += 1) {
    // The state of the root, which holds the whole form: what a resource left behind keeps.
    forms.push(new WeakRef(open()()));
    await turn();
  }
  for (let round = 0; round < 5; round += 1) {
    TestBed.inject(ApplicationRef).tick();
    await turn();
    collect();
  }
  return forms.filter((each) => each.deref() !== undefined).length;
}

/** A form in an environment injector of its own, as an application's service makes one, both destroyed. */
function inInjector(read: (path: SchemaPath<Order>) => void): FieldTree<Order> {
  const injector = createEnvironmentInjector([], environment);
  const tree = form(signal(empty), read, { injector });
  assert.equal(tree().valid(), false);
  TestBed.inject(ApplicationRef).tick();
  injector.destroy();
  return tree;
}

/** A form in a component that reads it, destroyed. */
function inComponent(read: (path: SchemaPath<Order>) => void): FieldTree<Order> {
  class Host {
    readonly tree = form(signal(empty), read);
  }
  Component({ selector: 'app-host', template: '{{ tree().valid() }}' })(Host);
  const component = createComponent(Host, { environmentInjector: environment });
  TestBed.inject(ApplicationRef).attachView(component.hostView);
  TestBed.inject(ApplicationRef).tick();
  assert.equal((component.location.nativeElement as HTMLElement).textContent, 'false');
  component.destroy();
  return component.instance.tree;
}

for (const [name, read] of Object.entries(READERS)) {
  test(`${name}: a form destroyed with its component leaves the memory`, async () => {
    // The last one may still be held by the frame that made it.
    assert.ok((await kept(() => inComponent(read))) <= 1);
  });
}

test('the recipe of the guide: a form destroyed with an injector of its own leaves the memory', async () => {
  assert.ok((await kept(() => inInjector(READERS['the recipe of the guide']!))) <= 1);
});

test('validateStandardSchema keeps a form destroyed with an injector of its own: the guide warns of it', async () => {
  assert.equal(await kept(() => inInjector(READERS['validateStandardSchema']!)), FORMS);
});
