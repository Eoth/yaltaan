import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { drawingFiles, parseSeeds, play } from '../fuzz.ts';
import { repositoryRoot } from './run-script.ts';

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-test-'));
after(() => fs.rmSync(folder, { recursive: true, force: true }));

function fileOf(name: string, body: string): string {
  const file = path.join(folder, `${name}.test.ts`);
  fs.writeFileSync(file, `import { test } from 'node:test';\nimport fc from 'fast-check';\n${body}\n`);
  return file;
}

/** The input a failed run gives, once fast-check has shrunk it. */
const foundIn = (text: string | undefined): string | undefined => /Counterexample: (.*)/.exec(text ?? '')?.[1];

test('a campaign finds what a commit draws too few inputs to meet, and the seed plays it again', async () => {
  // One input in 2,000, and a seed that the test asks for, under which its hundred draws never meet it.
  const law = `fc.property(fc.nat(1999), (n) => n !== 1234), { seed: 3, numRuns: 100 }`;
  const file = fileOf('rare', `test('rare', () => fc.assert(${law}));`);
  assert.equal(await play({ file, seed: 1, factor: 1 }), undefined);
  const runs = [1, 2, 3].map((seed) => ({ file, seed, factor: 200 }));
  const texts = await Promise.all(runs.map((run) => play(run)));
  assert.deepEqual(texts.map(foundIn), ['[1234]', '[1234]', '[1234]']);
  const seedIn = (text: string | undefined): string | undefined =>
    /seed: (-?\d+), path: "[\d:]+"/.exec(text ?? '')?.[0];
  assert.equal(new Set(texts.map(seedIn)).size, 3);
  assert.equal(seedIn(await play(runs[0]!)), seedIn(texts[0]));
});

test('two properties of a file draw apart, and what a test names is drawn too', async () => {
  const drawn = `const all: number[][] = [[], []];
for (const numbers of all) {
  test('draws', () => fc.assert(fc.property(fc.nat(), (n) => void numbers.push(n)), { examples: [[7]] }));
}
test('apart', () => {
  if (all[0]!.length !== 200 || all[0]![0] !== 7 || all[0]!.slice(1).join() === all[1]!.slice(1).join()) {
    throw new Error(all[0]!.join());
  }
});`;
  assert.equal(await play({ file: fileOf('apart', drawn), seed: 9, factor: 2 }), undefined);
});

test('a sample asked by its seed is drawn from the one of the campaign, as many as asked', async () => {
  const drawn = `test('sample', () => {
  const asked = fc.sample(fc.nat(), { seed: 1, numRuns: 5 });
  throw new Error('drawn ' + asked.length + ' ' + asked.join());
});`;
  const file = fileOf('sample', drawn);
  const texts = await Promise.all([1, 2, 1].map((seed) => play({ file, seed, factor: 4 })));
  const [first, second, again] = texts.map((text) => /drawn 5 [\d,]+/.exec(text ?? '')?.[0]);
  assert.ok(first !== undefined && second !== undefined && first !== second);
  assert.equal(first, again);
});

test('a run that an input holds is stopped, and says so', async () => {
  const file = fileOf('endless', `test('endless', () => { for (;;); });`);
  assert.match(
    (await play({ file, seed: 1, factor: 1 }, 2)) ?? '',
    /^stopped by SIG(?:KILL|XCPU), after 2 s of computing/,
  );
});

test('a run that computes little is not stopped, however long it takes', async () => {
  const file = fileOf('slow', `test('slow', () => new Promise((resolve) => { setTimeout(resolve, 4000); }));`);
  assert.equal(await play({ file, seed: 1, factor: 1 }, 3), undefined);
});

test('every test file that draws is played, the readers first', () => {
  const files = drawingFiles(repositoryRoot);
  assert.ok(files.length > 30);
  assert.ok(files.includes('tests/types/paths.test.ts'));
  assert.equal(files[0], 'packages/core/src/number/index.test.ts');
  const readers = ['core/src/path/index', 'core/src/number/parse', 'temporal/src/parse', 'schema/src/judge'];
  const last = Math.max(...readers.map((reader) => files.findIndex((file) => file.includes(reader))));
  assert.ok(readers.every((reader) => files.some((file) => file.includes(reader))));
  assert.ok(last < files.findIndex((file) => file.includes('packages/form/')));
});

test('a seed kept is a file that draws, a seed, a factor and what it found', () => {
  const kept = fs.readFileSync(path.join(repositoryRoot, 'tests', 'fuzz', 'seeds.tsv'), 'utf8');
  const files = drawingFiles(repositoryRoot);
  parseSeeds(kept).forEach(({ file }) => assert.ok(files.includes(file), file));
  assert.deepEqual(parseSeeds('# why\nfile\tseed\tfactor\tfound\na.test.ts\t5\t20\ta lone surrogate\n'), [
    { file: 'a.test.ts', seed: 5, factor: 20 },
  ]);
  for (const line of ['a.test.ts', 'a.test.ts\t1.5\t20\twhy', 'a.test.ts\t5\t0\twhy', 'a.test.ts\t5\t20\t']) {
    assert.throws(() => parseSeeds(line), /not a file, a seed, a factor and what it found/);
  }
});
