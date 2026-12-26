import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

import {
  CHANGELOG,
  exampleCoverage,
  namesImported,
  namesInChangelog,
  undocumented,
} from '../check-exports-documented.ts';
import type { PublicExport } from '../lib/contract-tags.ts';
import { repositoryRoot } from '../lib/workspace.ts';

const entry = (name: string, kind: PublicExport['kind'] = 'callable'): PublicExport =>
  ({ name, kind, tags: [], members: [] }) as unknown as PublicExport;
const surface = [
  { specifier: '@yaltaan/schema', exports: [entry('picklist'), entry('string'), entry('Schema', 'type')] },
];
const read = (file: string): string => fs.readFileSync(path.join(repositoryRoot, file), 'utf8');

test('an entry of the changelog names what its code spans hold, beside the specifier it gives', () => {
  const names = namesInChangelog(
    [
      '- `@yaltaan/core/path`: `Path<T>`, `get(value, path)` and a word, format; `{ key: 1 }` (`@experimental`).',
      '- Registry of `codes`, under no specifier.',
      'A line that is no entry: `@yaltaan/core/path`, `other`.',
    ].join('\n'),
  );
  assert.deepEqual([...names.get('@yaltaan/core/path')!], ['Path', 'get']);
});

test('a page imports the names its first line and its examples do, renamed or not', () => {
  const names = namesImported(
    [
      "`import { array, type Schema } from '@yaltaan/schema';`",
      '```ts',
      'import {',
      '  string as text,',
      '  object,',
      "} from '@yaltaan/schema';",
      "import type { Path } from '@yaltaan/core/path';",
      '```',
    ].join('\n'),
  );
  assert.deepEqual([...names.get('@yaltaan/schema')!].filter(Boolean), ['array', 'Schema', 'string', 'object']);
  assert.deepEqual([...names.get('@yaltaan/core/path')!], ['Path']);
});

test('an export that runs is asked of each text, a type of none; an exception that excuses nothing is refused', () => {
  const texts = new Map([
    ['CHANGELOG.md', [new Map([['@yaltaan/schema', new Set(['picklist', 'string'])]])]],
    // `string` is imported from another package on the second page.
    ['fr', [new Map([['@yaltaan/schema', new Set(['picklist'])]]), new Map([['other', new Set(['string'])]])]],
  ]);
  assert.deepEqual(undocumented(surface, texts), ['@yaltaan/schema: `string` is not in fr']);
  const excused = { '@yaltaan/schema string': { from: ['fr'], reason: 'told with `object`' } };
  assert.deepEqual(undocumented(surface, texts, excused), []);
  const stale = { '@yaltaan/schema string': { from: ['fr', 'CHANGELOG.md'], reason: 'told with `object`' } };
  assert.equal(undocumented(surface, texts, stale).length, 1);
  const gone = { ...excused, '@yaltaan/schema tuple': { from: ['fr'], reason: 'removed since' } };
  assert.equal(undocumented(surface, texts, gone).length, 1);
});

test('without its name in the changelog or in the French guide, `picklist` is told missing', () => {
  const guide = read('docs/guide/fr/schema.md');
  const texts = (changelog: string, page: string): string[] =>
    undocumented(
      [{ specifier: '@yaltaan/schema', exports: [entry('picklist')] }],
      new Map([
        [CHANGELOG, [namesInChangelog(changelog)]],
        ['fr', [namesImported(page)]],
      ]),
    );
  assert.deepEqual(texts(read(CHANGELOG), guide), []);
  assert.equal(texts(read(CHANGELOG).replaceAll('picklist', 'oneOf'), guide).length, 1);
  assert.equal(texts(read(CHANGELOG), guide.replaceAll('picklist', 'oneOf')).length, 1);
});

const example = (code: string, fence = 'ts'): string => ['```' + fence, code, '```'].join('\n');

test('only a binding used in an example that runs covers its export, including types', () => {
  const code = "import { picklist, string, type Schema } from '@yaltaan/schema';";
  const page = [
    '`' + code + '`',
    example(code + '\nconst text: Schema = string();', 'ts vue'),
    example(code + '\npicklist(["x"]);', 'ts angular'),
    example(`// ${code}\nconst printed = "${code}";`),
    example(code + '\nfunction f(string: () => void) { string(); }\ntype Make = typeof picklist;'),
    example("import { string } from 'other';\nstring();"),
    example("import type { picklist } from '@yaltaan/schema';\ntype Make = typeof picklist;"),
  ].join('\n');
  assert.deepEqual(exampleCoverage(surface[0]!, page).missing, ['picklist', 'string', 'Schema']);
});

test('renaming a binding keeps exactly the public names used across the blocks', () => {
  fc.assert(
    fc.property(fc.nat(), fc.boolean(), fc.boolean(), fc.boolean(), (suffix, list, text, type) => {
      const first = example(
        [
          'import {',
          `  picklist as choose${suffix}, type Schema as Shape,`,
          '} from "@yaltaan/schema";',
          list ? `choose${suffix}(["a"]);` : '',
          type ? 'const value: Shape | undefined = undefined;' : '',
        ].join('\n'),
      );
      const second = example("import { string as word } from '@yaltaan/schema';" + (text ? '\nword();' : ''));
      const expected = ['picklist', 'string', 'Schema'].filter((_, index) => ![list, text, type][index]);
      assert.deepEqual(exampleCoverage(surface[0]!, first + '\n' + second).missing, expected);
    }),
  );
});

test('only a component rendered by the Angular tests covers a bridge export', () => {
  const bridge = { specifier: '@yaltaan/angular', exports: [entry('signalsOf'), entry('fromNode')] };
  const component = (name: string, call: string): string =>
    example(
      `import { ${call} } from '@yaltaan/angular';\nexport class ${name} { value = ${call}(node); }`,
      'ts angular',
    );
  const page = [
    component('Account', 'signalsOf'),
    component('Unused', 'fromNode'),
    component('Account', 'fromNode'),
  ].join('\n');
  assert.deepEqual(exampleCoverage(bridge, page).missing, ['fromNode']);
});

test('every block must have a runner even when all exports have examples', () => {
  const page = [
    example("import { string } from '@yaltaan/schema'; string();"),
    example('export function validateBySchema() {}', 'ts angular'),
    example('export function validateBySchema() {}', 'ts angular'),
    example('const ignored = 1;', 'ts vue'),
  ].join('\n');
  const schema = { specifier: '@yaltaan/schema', exports: [entry('string')] };
  assert.deepEqual(exampleCoverage(schema, page), { missing: [], skipped: ['schema.md:7', 'schema.md:10'] });
});
