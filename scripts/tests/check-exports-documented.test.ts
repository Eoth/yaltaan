import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { CHANGELOG, namesImported, namesInChangelog, undocumented } from '../check-exports-documented.ts';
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
