import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { frenchTable } from '../../docs/guide/fr/native.ts';
import { GUIDE_DIR } from '../../scripts/check-doc-examples.ts';
import { nativeTable, parseNatives, readPlatform } from '../../scripts/lib/platform.ts';
import { repositoryRoot } from '../../scripts/lib/workspace.ts';

const { natives, problems } = parseNatives(readFileSync(path.join(repositoryRoot, 'docs/native.tsv'), 'utf8'));
const platform = readPlatform();

for (const [language, render] of [
  ['en', nativeTable],
  ['fr', frenchTable],
] as const) {
  test(`native equivalents in ${language} follow docs/native.tsv and web-features`, () => {
    assert.deepEqual(problems, []);
    assert.ok(natives.length > 0);
    const file = path.join(repositoryRoot, GUIDE_DIR, language, 'native.md');
    const page = readFileSync(file, 'utf8');
    const lines = page.split('\n');
    const start = lines.findIndex((line) => line.startsWith('|'));
    assert.ok(start >= 0, 'missing table');
    const end = lines.findIndex((line, index) => index > start && !line.startsWith('|'));
    assert.ok(end > start && !lines.slice(end).some((line) => line.startsWith('|')), 'expected one table');
    const expected = render(natives, platform);
    if (process.argv.includes('--update')) {
      lines.splice(start, end - start, expected);
      writeFileSync(file, lines.join('\n'));
    } else {
      assert.equal(lines.slice(start, end).join('\n'), expected, 'run node examples/recipes/native.test.ts --update');
    }
  });
}
