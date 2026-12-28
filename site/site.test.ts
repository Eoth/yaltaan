import 'temporal-polyfill/global';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { page, readLanguages } from './build.ts';
import { evaluate, run } from './evaluate.ts';
import { gaps, type Tool, type ToolName } from './language.ts';
import * as library from './library.ts';
import { createSearch } from './search.ts';
import { anchor, groups, modules } from './tools.ts';

// Reading them refuses a language with a sentence missing.
const languages = await readLanguages();
const tools = groups.flatMap((group) => group.tools);

test('the catalogue holds every function of the library once, under the module that exports it', async () => {
  const names = (exported: object) => Object.keys(exported).filter((name) => name !== 'schema' && name !== 'form');
  // A name of the form or of the schemas that another package takes is written with its package.
  const expected = [
    ...names(library),
    ...Object.keys(library.schema)
      .filter(
        (name) => (library as Record<string, unknown>)[name] !== (library.schema as Record<string, unknown>)[name],
      )
      .map((name) => `schema.${name}`),
    ...Object.keys(library.form)
      .filter((name) => (library as Record<string, unknown>)[name] !== (library.form as Record<string, unknown>)[name])
      .map((name) => `form.${name}`),
  ];
  assert.deepEqual([...tools].sort(), expected.sort());
  assert.equal(new Set(tools.map(anchor)).size, tools.length);
  for (const group of groups)
    for (const name of group.tools) {
      const exported = (await import(modules[name] ?? group.module)) as object;
      assert.ok(Object.hasOwn(exported, name.split('.').at(-1) ?? ''), `${name} from ${modules[name] ?? group.module}`);
    }
});

for (const [code, words] of languages) {
  const catalogue: Readonly<Record<ToolName, Tool>> = words.catalogue;
  const entries = tools.map((name) => ({
    item: name,
    name,
    words: catalogue[name].search,
    context: catalogue[name].does,
  }));

  test(`${code}: every example gives a result, and every refusal has its words`, async () => {
    await Promise.all(
      tools.map(async (name) => {
        // The one function whose answer to a mistake is an exception, for the tests of an application.
        if (name === 'assertDeclaredReads')
          return assert.rejects(evaluate(catalogue[name].example), /does not declare/);
        const { text, codes } = await evaluate(catalogue[name].example);
        assert.ok(text !== '' && text !== '{}' && text !== 'undefined', `${name}: ${text}`);
        for (const one of codes) assert.ok(Object.hasOwn(words.codes, one), `${name}: ${one}`);
        return undefined;
      }),
    );
  });

  test(`${code}: what is written by hand beside an example gives something else`, async () => {
    for (const name of tools) {
      const { example, without } = catalogue[name];
      if (without === undefined) continue;
      const byHand = await evaluate(without.code).then(
        ({ text }) => text,
        (error: unknown) => String(error),
      );
      assert.notEqual(byHand, (await evaluate(example)).text, name);
    }
  });

  test(`${code}: the samples of the playground run`, async () => {
    for (const sample of words.playground.samples) await run(`const console = { log() {} };\n${sample.code}`);
  });

  test(`${code}: a tool is the first answer to its own name`, () => {
    const search = createSearch(entries, words.search);
    for (const name of tools) assert.equal(search(name)[0], name);
    assert.deepEqual(search('xyzzy'), []);
  });

  test(`${code}: its page is filled in, and leads to every language`, () => {
    const text = page(code, languages, 36, '1.0.0');
    const shown = text.replace(/<script id="words"[\s\S]*?<\/script>/, '');
    assert.doesNotMatch(shown, /\{\{|\{\w+\}|undefined|<!-- (alternates|languages|catalogue|words)/);
    assert.ok(shown.includes(`<html lang="${code}">`));
    for (const other of languages.keys()) assert.equal(shown.split(`hreflang="${other}"`).length, 3, other);
    for (const name of tools) assert.ok(shown.includes(`<code>${name}</code>`), name);
  });
}

test('a language says which sentences it lacks', () => {
  const model = { a: 'Tools: {count}', b: { c: 'Close' }, d: [{ e: 'x' }] };
  assert.deepEqual(gaps(model, model), []);
  assert.deepEqual(gaps({ a: 'Outils', b: {}, d: [{ e: 'y' }, { e: 'z' }], f: '' }, model), [
    'a lacks {count}',
    'b.c is missing',
    'd.1 is unknown',
    'f is unknown',
  ]);
});
