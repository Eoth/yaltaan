import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { checkDocExamples, checkParity, extractBlocks, toRunnable } from '../check-doc-examples.ts';
import { repositoryRoot } from '../lib/workspace.ts';

const FENCE = '```';

test('only ts blocks are read, with the line of their first code line and their framework', () => {
  const block = (fence: string, code: string): string[] => [`${FENCE}${fence}`, code, FENCE, ''];
  const markdown = [
    '# Title',
    '',
    ...block('ts', 'const a = 1;'),
    ...block('text', 'not code'),
    ...block('tsx', 'not read'),
    ...block('ts angular', 'const b = 1;'),
  ].join('\n');
  assert.deepEqual(extractBlocks(markdown, 'a.md'), [
    { where: 'a.md:3', line: 4, code: 'const a = 1;', framework: '' },
    { where: 'a.md:15', line: 16, code: 'const b = 1;', framework: 'angular' },
  ]);
});

test('an arrow comment becomes an assertion, a declaration keeps its binding', () => {
  const code = 'f(1); // → 2\nconst b = g(); // → { ok: true }\nh(); // a remark';
  const block = { where: 'a.md:1', line: 2, code, framework: '' };
  const lines = toRunnable(block, 'a.md').split('\n');
  assert.equal(lines.length, 4);
  assert.equal(lines[1], '__expectExample(f(1), 2, "a.md:2");');
  assert.equal(lines[2], 'const b = g(); __expectExample(b, { ok: true }, "a.md:3");');
  assert.equal(lines[3], 'h(); // a remark');
});

test('a translation holds the same pages and the same code, comment lines aside', () => {
  const en = `# Result\n\n${FENCE}ts\n// Builds a success.\nok(1); // → 1\n${FENCE}\n`;
  const fr = `# Result\n\n${FENCE}ts\n// Construit un succès.\nok(1); // → 1\n${FENCE}\n`;
  assert.deepEqual(
    checkParity(
      new Map([
        ['en', new Map([['result.md', en]])],
        ['fr', new Map([['result.md', fr]])],
      ]),
    ),
    [],
  );
  // A block of a framework is held to its translation too, and a comment on one line may be translated.
  const component = (comment: string, code: string): Map<string, string> =>
    new Map([['a.md', `# A\n\n${FENCE}ts angular\n/** ${comment} */\n${code}\n${FENCE}\n`]]);
  const translated = (code: string): string[] =>
    checkParity(
      new Map([
        ['en', component('The place.', 'f(1);')],
        ['fr', component('La place.', code)],
      ]),
    );
  assert.deepEqual(translated('f(1);'), []);
  assert.equal(translated('f(2);').length, 1);
  const drifted = fr.replace('ok(1)', 'ok(2)');
  const problems = checkParity(
    new Map([
      [
        'en',
        new Map([
          ['result.md', en],
          ['path.md', en],
        ]),
      ],
      [
        'fr',
        new Map([
          ['result.md', drifted],
          ['extra.md', en],
        ]),
      ],
    ]),
  );
  assert.equal(problems.length, 3, problems.join('\n'));
});

// A repository with a guide page per case, sharing the real repository's dependencies and built packages.
async function verdictOf(pages: Readonly<Record<string, string>>, framework = ''): Promise<readonly string[]> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-doc-test-'));
  try {
    fs.copyFileSync(path.join(repositoryRoot, 'tsconfig.base.json'), path.join(root, 'tsconfig.base.json'));
    fs.writeFileSync(path.join(root, 'package.json'), '{ "private": true }\n');
    fs.symlinkSync(path.join(repositoryRoot, 'node_modules'), path.join(root, 'node_modules'), 'junction');
    for (const language of ['en', 'fr']) {
      fs.mkdirSync(path.join(root, 'docs', 'guide', language), { recursive: true });
      for (const [name, code] of Object.entries(pages)) {
        fs.writeFileSync(
          path.join(root, 'docs', 'guide', language, name),
          `# Page\n\n${FENCE}ts${framework}\n${code}\n${FENCE}\n`,
        );
      }
    }
    return (await checkDocExamples(root)).problems;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('an example that compiles, runs and gives what it claims passes; any other fails at its line', async () => {
  const ok = "import { ok } from '@yaltaan/core/result';\nok(1); // → { ok: true, value: 1 }";
  assert.deepEqual(await verdictOf({ 'a.md': ok }), []);
  const wrong = await verdictOf({ 'a.md': ok.replace('value: 1', 'value: 2') });
  assert.equal(wrong.length, 2, wrong.join('\n'));
  assert.match(wrong[0] ?? '', /docs\/guide\/en\/a\.md:3: the example fails: docs\/guide\/en\/a\.md:5: gives/);
  const untyped = await verdictOf({ 'a.md': "import { ok } from '@yaltaan/core/result';\nconst n: string = ok(1);" });
  assert.ok(
    untyped.some((problem) => /docs\/guide\/en\/a\.md:5: error TS2322/.test(problem)),
    untyped.join('\n'),
  );
  const throwing = await verdictOf({ 'a.md': "throw new Error('broken');" });
  assert.match(throwing.join('\n'), /the example fails: broken/);
});

const renders: Readonly<Record<string, readonly string[]>> = {
  react: [
    "import { createElement } from 'react';",
    "import { renderToString } from 'react-dom/server';",
    "renderToString(createElement('b', null, 'Ada')); // → '<b>Emmy</b>'",
  ],
  vue: [
    "import { createSSRApp, h } from 'vue';",
    "import { renderToString } from 'vue/server-renderer';",
    "await renderToString(createSSRApp(() => h('b', 'Ada'))); // → '<b>Emmy</b>'",
  ],
};

for (const [framework, code] of Object.entries(renders)) {
  test(`${framework}: an example runs, and a wrong server render fails at its line in both languages`, async () => {
    const right = code.join('\n').replace('Emmy', 'Ada');
    assert.deepEqual(await verdictOf({ 'a.md': right }, ` ${framework}`), []);
    const problems = await verdictOf({ 'a.md': code.join('\n') }, ` ${framework}`);
    assert.equal(problems.length, 2, problems.join('\n'));
    for (const language of ['en', 'fr']) {
      const file = `docs/guide/${language}/a.md`;
      assert.ok(problems.some((line) => line.startsWith(`${file}:3: the example fails: ${file}:6: gives`)));
    }
  });
}

test('an example for Angular is compiled with its decorators, and never run', async () => {
  const component = [
    "import { Component, signal } from '@angular/core';",
    "@Component({ selector: 'app-a', template: '{{ count() }}' })",
    'export class A {',
    '  readonly count = signal(0);',
    '  readonly width = document.body.clientWidth;',
    '}',
    "throw new Error('run');",
  ].join('\n');
  assert.deepEqual(await verdictOf({ 'a.md': component }, ' angular'), []);
  const wrong = await verdictOf({ 'a.md': component.replace('signal(0)', 'signal(0).nothing') }, ' angular');
  assert.match(wrong.join('\n'), /docs\/guide\/en\/a\.md:7: error TS2339/);
});
