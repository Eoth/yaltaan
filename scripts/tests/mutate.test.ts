import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { REGISTRY_DIR } from '../check-issue-codes.ts';
import { LOADED, OUTSIDE, secondsOf, verdictOf, WAITING, type Ending, type Verdict } from '../lib/mutation.ts';
import {
  changedSince,
  contentOf,
  EQUIVALENTS,
  judgeAll,
  keysOf,
  parseEquivalents,
  type Equivalents,
  type Fault,
  type Judged,
  type Judging,
} from '../mutate.ts';

const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'yaltaan-mutate-'));
after(() => {
  fs.rmSync(root, { recursive: true });
});

/** A module and its tests, in a package of its own. */
function write(name: string, files: Record<string, string>): string {
  const dir = path.join(root, name, 'src/module');
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, source] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), source);
  }
  return name;
}

const none: Equivalents = { reasons: new Map(), problems: [] };

/** What is judged, and the modules told green meanwhile. */
async function judgeWithGreens(judging: Omit<Judging, 'green'>): Promise<Judged & { greens: readonly string[] }> {
  const greens: string[] = [];
  const judged = await judgeAll(root, { ...judging, green: (dir) => void greens.push(dir) });
  return { ...judged, greens };
}
const INDEX = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isIndex } from './index.ts';
`;
const isIndex = 'export const isIndex = (value: number): boolean => value >= 0;\n';
const law = (body: string): string => `${INDEX}test('a law', () => {\n  ${body}\n});\n`;
const at = 'src/module/index.ts:1:52';

test('a fault that no test sees is missed, and caught once a test sees it', async () => {
  const judged = async (name: string, body: string): Promise<readonly string[]> => {
    const packages = [write(name, { 'index.ts': isIndex, 'index.test.ts': law(body) })];
    const { faults, problems } = await judgeAll(root, { packages, equivalents: none });
    assert.equal(faults, 4);
    return problems.map((problem) => problem.replace(/^no test catches /, ''));
  };
  const line = (name: string, rest: string): string => `${name}/${at} ${rest}`;
  assert.deepEqual(await judged('whole', 'assert.deepEqual([-1, 0, 1].map(isIndex), [false, true, true]);'), []);
  assert.deepEqual(await judged('without-zero', 'assert.deepEqual([-2, 2].map(isIndex), [false, true]);'), [
    'without-zero/src/module/index.ts:1:58 bound: >= → >',
    'without-zero/src/module/index.ts:1:61 number: 0 → 1',
  ]);
  assert.deepEqual(await judged('without-negative', 'assert.deepEqual([0, 1].map(isIndex), [true, true]);'), [
    line('without-negative', 'condition: value >= 0 → true'),
  ]);
});

test('an equivalent fault is written with its reason; one caught, or gone from the code, is refused', async () => {
  const packages = [
    write('equivalent', { 'index.ts': isIndex, 'index.test.ts': law('assert.equal(isIndex(2), true);') }),
  ];
  const { problems } = await judgeAll(root, { packages, equivalents: none });
  assert.equal(problems.length, 3);
  const file = 'equivalent/src/module/index.ts';
  const key = (marked: string, planted: string): string =>
    `${file}\tisIndex\texport const isIndex = (value: number): boolean => ${marked};\t${planted}`;
  const equivalents = parseEquivalents([
    [
      '# a comment',
      'file\tfunction\tline\tplanted\treason',
      `${key('«value >= 0»', 'true')}\tno reason, for the test`,
      `${key('value «>=» 0', '>')}\tno reason, for the test`,
      `${key('value >= «0»', '1')}\tno reason, for the test`,
    ].join('\n'),
  ]);
  assert.deepEqual(await judgeWithGreens({ packages, equivalents }), {
    modules: ['equivalent/src/module: 4 faults, 1 caught by a test, 0 by their cost, 3 equivalent, 0 missed'],
    greens: ['equivalent/src/module'],
    faults: 4,
    problems: [],
  });
  const wrong = new Map([
    ...equivalents.reasons,
    [key('«value >= 0»', 'false'), 'a'],
    [key('«value > 0»', 'true'), 'b'],
  ]);
  const refused = await judgeWithGreens({ packages, equivalents: { reasons: wrong, problems: [] } });
  assert.deepEqual(refused.greens, []);
  // A line too many is enough, though each fault is caught or excused.
  const more = new Map([...equivalents.reasons, [key('«value > 0»', 'true'), 'b']]);
  assert.deepEqual((await judgeWithGreens({ packages, equivalents: { reasons: more, problems: [] } })).greens, []);
  // A part of the faults says nothing of the module.
  assert.deepEqual((await judgeWithGreens({ packages, equivalents, wanted: /:1:/ })).greens, []);
  assert.deepEqual(refused.problems, [
    `${EQUIVALENTS} says that no test can catch it, and a law does: equivalent/${at} condition: value >= 0 → false`,
    `${EQUIVALENTS}: no longer in the code: ${key('«value > 0»', 'true').replaceAll('\t', ' | ')}`,
  ]);
});

test('a fault that never ends is stopped, one that breaks the file is caught, a file without it passed', async () => {
  const packages = [
    write('ways', {
      'index.ts': `export function down(from: number): number {
  let at = from;
  while (at > 0) {
    at -= 1;
  }
  return at;
}
export const three = down(3);
`,
      'index.test.ts': `import { test } from 'node:test';
import { three } from './index.ts';
if (three !== 0) throw new Error('not zero');
test('nothing', () => {});
`,
      'other.test.ts': "import { test } from 'node:test';\ntest('nothing', () => {});\n",
    }),
  ];
  const verdicts = new Map<string, string>();
  await judgeAll(root, {
    packages,
    equivalents: none,
    wanted: /:(3|4)$/,
    tell: (fault, verdict) =>
      verdicts.set(fault.replace(/^.*index\.ts:/, ''), 'by' in verdict ? verdict.by : verdict.kind),
  });
  assert.deepEqual(Object.fromEntries([...verdicts].sort()), {
    '3:10 condition: at > 0 → false': 'the file, which no longer runs',
    '3:10 condition: at > 0 → true': 'the processor',
    '3:13 bound: > → >=': 'the file, which no longer runs',
    '3:15 number: 0 → 1': 'the file, which no longer runs',
    '4:5 block: at -= 1; → ': 'the processor',
    '4:8 arithmetic: -= → +=': 'the processor',
    '4:11 number: 1 → 2': 'the file, which no longer runs',
  });
});

test('a fault that fills the memory is stopped before the machine has none left', async () => {
  const packages = [
    write('memory', {
      'index.ts': `export function blocks(count: number): number {
  const kept: Uint8Array[] = [];
  for (let left = count; left > 0; left -= 1) {
    kept.push(new Uint8Array(2 ** 25).fill(1));
  }
  return kept.length;
}
`,
      // Long enough for the memory to run out before the time a run may take.
      'index.test.ts': `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocks } from './index.ts';
let turns = 0;
while (process.cpuUsage().user < 1.5e6) turns += 1;
test('blocks', () => assert.equal(blocks(turns > 0 ? 3 : 0), 3));
`,
    }),
  ];
  const verdicts: string[] = [];
  await judgeAll(root, {
    packages,
    equivalents: none,
    wanted: /:3$/,
    tell: (fault, verdict) => fault.includes('→ true') && verdicts.push(JSON.stringify(verdict)),
  });
  assert.deepEqual(verdicts, ['{"kind":"caught","by":"blocks"}']);
});

// The runner of Node 22 ends such a test itself, once nothing holds the process. The faults are judged on Node 24.
const waits =
  Number.parseInt(process.versions.node, 10) >= 24 ? {} : { skip: 'n/a: the runner of Node 22 never waits' };
test('a fault that leaves a test waiting is caught when nothing can wake it, not a long wait', waits, async () => {
  const packages = [
    write('waits', {
      'index.ts': `export const later = (tell: () => void): void => {
  queueMicrotask(tell);
};
export const wait = (tell: () => void, slow = false): void => {
  setTimeout(tell, slow ? 1500 : 0);
};
export const signal = (tell: () => void, slow = false): void => {
  AbortSignal.timeout(slow ? 1500 : 1).addEventListener('abort', tell);
};
`,
      'index.test.ts': `import { test } from 'node:test';
import { later, signal, wait } from './index.ts';
test('told', () => new Promise<void>((resolve) => later(resolve)));
test('told by a timer', () => new Promise<void>((resolve) => wait(resolve)));
test('told by a timer that holds nothing', () => new Promise<void>((resolve) => signal(resolve)));
`,
    }),
  ];
  const verdicts: string[] = [];
  const tell = (fault: string, verdict: Verdict): void => {
    verdicts.push(`${fault.replace(/^.*?: /, '')} ${verdict.kind}${'by' in verdict ? ` by ${verdict.by}` : ''}`);
  };
  await judgeAll(root, { packages, equivalents: none, tell });
  const never = 'caught by a test that waits for what never comes';
  assert.deepEqual(verdicts.toSorted(), [
    `'abort' → '' ${never}`,
    '0 → 1 missed',
    '1 → 2 missed',
    '1500 → 1501 missed',
    '1500 → 1501 missed',
    `AbortSignal.timeout(slow ? 1500 : 1).addEventListener('abort', tell); →  ${never}`,
    'false → true missed',
    'false → true missed',
    `queueMicrotask(tell); →  ${never}`,
    `setTimeout(tell, slow ? 1500 : 0); →  ${never}`,
    'slow → false missed',
    'slow → false missed',
    'slow → true missed',
    'slow → true missed',
  ]);
});

test('a run that ends itself while something may still come says nothing of the fault', () => {
  const ending = { status: 1, signal: null, stdout: `${WAITING}60 s, for Timeout\n`, stderr: `${LOADED}0.1\n` };
  assert.deepEqual(verdictOf(ending, 1), { kind: 'broken', why: `${WAITING}60 s, for Timeout` });
});

test('a test file that fails without a fault is refused, and only what changed is judged', async () => {
  const red = [write('red', { 'index.ts': isIndex, 'index.test.ts': law('assert.fail();') })];
  await assert.rejects(judgeAll(root, { packages: red, equivalents: none }), /index\.test\.ts does not pass without/);
  for (const over of [
    { changed: ['red/src/other/index.ts', 'red/package.json', 'tests/mutation/red-other.tsv'] },
    { known: (dir: string) => dir === 'red/src/module' },
  ]) {
    const { faults, greens } = await judgeWithGreens({ packages: red, equivalents: none, ...over });
    assert.deepEqual([faults, greens], [0, []]);
  }
  for (const file of ['red/src/module/index.test.ts', 'tests/mutation/red-module.tsv']) {
    await assert.rejects(
      judgeAll(root, { packages: red, equivalents: none, changed: [file] }),
      /does not pass without/,
    );
  }
});

test('a file in a folder of the module is judged, one without a test refused, a reason without one too', async () => {
  const inner = write('inner', {
    'index.ts': "export { isIndex } from './deep/is-index.ts';\n",
    'deep/is-index.ts': isIndex,
    'index.test.ts': law('assert.equal(isIndex(2), true);'),
  });
  const { faults, problems } = await judgeAll(root, { packages: [inner], equivalents: none });
  assert.equal(faults, 4);
  assert.match(problems[0]!, /^no test catches inner\/src\/module\/deep\/is-index\.ts:1:52 /);

  const alone = write('alone', { 'index.ts': isIndex });
  const untested = await judgeWithGreens({ packages: [alone], equivalents: none });
  assert.deepEqual([untested.problems[0], untested.greens], ['alone/src/module: no test beside it', []]);

  const reasons = new Map([['inner/src/gone/index.ts\tf\t«a»;\t', 'why']]);
  const gone = await judgeAll(root, { packages: [inner], equivalents: { reasons, problems: [] }, changed: [] });
  assert.deepEqual(gone.problems, [`${EQUIVALENTS}: no longer in the code: inner/src/gone/index.ts | f | «a»; | `]);
});

test('a package that no folder divides is a module by itself, and its list of equivalents has its name', async () => {
  const src = path.join(root, 'flat/src');
  fs.mkdirSync(src, { recursive: true });
  fs.writeFileSync(path.join(src, 'index.ts'), isIndex);
  fs.writeFileSync(path.join(src, 'index.test.ts'), law('assert.deepEqual([-1, 1].map(isIndex), [false, true]);'));
  const { faults, problems } = await judgeAll(root, { packages: ['flat'], equivalents: none });
  assert.equal(faults, 4);
  assert.deepEqual(problems, [
    'no test catches flat/src/index.ts:1:58 bound: >= → >',
    'no test catches flat/src/index.ts:1:61 number: 0 → 1',
  ]);
  const before = contentOf(root, 'flat/src');
  fs.mkdirSync(path.join(root, EQUIVALENTS), { recursive: true });
  fs.writeFileSync(path.join(root, EQUIVALENTS, 'flat.tsv'), 'more');
  assert.notEqual(contentOf(root, 'flat/src'), before);
});

test('a fault in a file that no test loads is refused, whatever its reason', async () => {
  const unread = write('unread', {
    'index.ts': isIndex,
    'other.ts': 'export const isFirst = (value: number): boolean => value === 0;\n',
    'index.test.ts': law('assert.deepEqual([-1, 0, 1].map(isIndex), [false, true, true]);'),
  });
  const keys: string[] = [];
  const tell = (_fault: string, _verdict: unknown, key: string): void => void keys.push(key);
  const { problems, greens } = await judgeWithGreens({ packages: [unread], equivalents: none, tell });
  assert.match(problems[0]!, /^unread\/src\/module\/other\.ts:1:52 .*: no test beside it loads the file$/);
  const reasons = new Map(keys.filter((key) => key.includes('other.ts')).map((key) => [key, 'why']));
  const excused = await judgeWithGreens({ packages: [unread], equivalents: { reasons, problems: [] } });
  assert.deepEqual([excused.problems, greens, excused.greens], [problems, [], []]);
});

test('a module is told green as soon as its last fault is judged, before those of the next', async () => {
  const body = 'assert.deepEqual([-1, 0, 1].map(isIndex), [false, true, true]);';
  // More faults in the second one than there are processors to judge them at once.
  const copies = Math.ceil(os.availableParallelism() / 4) + 1;
  const many = Array.from({ length: copies }, (_, index) => isIndex.replace('isIndex', `isIndex${index}`)).join('');
  const packages = [
    write('first', { 'index.ts': isIndex, 'index.test.ts': law(body) }),
    write('second', { 'index.ts': isIndex + many, 'index.test.ts': law(body) }),
  ];
  const told: string[] = [];
  await judgeAll(root, {
    packages,
    equivalents: none,
    tell: (fault) => void told.push(fault.split('/')[0]!),
    green: (dir) => void told.push(`green ${dir}`),
  });
  const at = told.indexOf('green first/src/module');
  assert.deepEqual(
    [told.slice(0, at).filter((name) => name === 'first').length, told.slice(at).includes('first')],
    [4, false],
  );
  assert.ok(told.slice(at).includes('second'));
  assert.equal(told.includes('green second/src/module'), false);
});

test('a name outside ASCII is among what changed since a commit, untracked or not', () => {
  const repository = path.join(root, 'repository');
  const git = (...args: readonly string[]): string =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repository, encoding: 'utf8' });
  fs.mkdirSync(repository);
  git('init', '--quiet');
  fs.writeFileSync(path.join(repository, 'été.ts'), '');
  git('add', '.');
  git('commit', '--quiet', '--no-gpg-sign', '--message', 'one');
  fs.writeFileSync(path.join(repository, 'été.ts'), '1;');
  fs.writeFileSync(path.join(repository, 'a "quoted"\nname.ts'), '');
  assert.deepEqual(changedSince(repository, 'HEAD'), ['été.ts', 'a "quoted"\nname.ts']);
  assert.throws(() => changedSince(repository, 'nowhere'), /git cannot compare with nowhere/);

  // Moved, a file changes the folder it leaves too: its module has lost a test.
  git('add', '.');
  git('commit', '--quiet', '--no-gpg-sign', '--message', 'two');
  fs.mkdirSync(path.join(repository, 'elsewhere'));
  git('mv', 'été.ts', 'elsewhere/été.ts');
  assert.deepEqual(changedSince(repository, 'HEAD'), ['elsewhere/été.ts', 'été.ts']);
});

test('what a module is remembered by changes with each file its tests can read, and no other', () => {
  const name = write('read', {
    'index.ts': "import { one } from '../step.ts';\nexport const two = one + one;\n",
    'index.test.ts':
      "import '@yaltaan/testing/told';\nawait import(`./deep/${'x'}.ts`);\nawait import('./deep/late.ts');\n",
    'deep/late.ts': "export * from '../../after.ts';\n",
    'deep/table.tsv': 'a',
  });
  const dir = `${name}/src/module`;
  const elsewhere = {
    [`${name}/src/step.ts`]: "import type { Told } from './told.ts';\nexport const one: Told = 1;\n",
    [`${name}/src/told.ts`]: "import { one } from './step.ts';\nexport type Told = typeof one | number;\n",
    [`${name}/src/after.ts`]: 'export {};\n',
    [`${name}/src/beside.ts`]: 'export {};\n',
    'packages/testing/package.json': JSON.stringify({ exports: { './told': { default: './dist/deep/told.js' } } }),
    'packages/testing/src/deep/told.ts': "import 'node:fs';\nimport 'fast-check';\n",
    'packages/testing/src/other.ts': 'export {};\n',
  };
  for (const [file, source] of Object.entries(elsewhere)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), source);
  }
  let last = contentOf(root, dir);
  assert.equal(contentOf(root, dir), last);
  const moves = (file: string): boolean => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.appendFileSync(path.join(root, file), '\n//');
    const before = last;
    last = contentOf(root, dir);
    return last !== before;
  };
  for (const file of [
    `${dir}/deep/table.tsv`,
    `${dir}/index.test.ts`,
    `${name}/src/step.ts`,
    `${name}/src/told.ts`,
    `${name}/src/after.ts`,
    'packages/testing/src/deep/told.ts',
    `${REGISTRY_DIR}/core.md`,
    `${EQUIVALENTS}/read-module.tsv`,
  ]) {
    assert.equal(moves(file), true, file);
  }
  for (const file of [`${name}/src/beside.ts`, 'packages/testing/src/other.ts']) {
    assert.equal(moves(file), false, file);
  }
  fs.writeFileSync(path.join(root, 'packages/testing/package.json'), '{}');
  assert.throws(() => contentOf(root, dir), /@yaltaan\/testing\/told: no package of the workspace exports it/);
});

test('a run that says nothing of the fault is neither caught nor missed', () => {
  const ended = (ending: Partial<Ending>): Ending => ({ status: 0, signal: null, stdout: '', stderr: '', ...ending });
  const loaded = `${LOADED}0.5\n`;
  const kinds = (
    [
      { stdout: 'mutation: passed 3\n', stderr: loaded },
      { stdout: 'mutation: passed 2\n', stderr: loaded },
      { status: 0, stderr: loaded },
      { status: 1, stdout: 'mutation: failed a law\n', stderr: loaded },
      { status: 1, stderr: `Error: no\n${loaded}` },
      { status: 1, stderr: 'Error: a module not found' },
      { status: OUTSIDE },
      { status: null, signal: 'SIGXCPU' },
      { status: null, signal: 'SIGKILL', stderr: loaded },
      { status: null, signal: 'SIGSEGV', stderr: loaded },
      { status: null, signal: 'SIGABRT', stderr: 'FATAL ERROR: Reached heap limit' },
      { status: null, signal: 'SIGABRT', stderr: "terminate called after throwing an instance of 'std::bad_alloc'" },
      { status: null, signal: 'SIGTRAP', stderr: '# Fatal process out of memory: Worklist::Segment::Create' },
      { status: 134, stderr: 'FATAL ERROR: Reached heap limit' },
      { status: 133, stderr: '# Fatal process out of memory: Zone' },
      { status: null, signal: 'SIGABRT', stderr: 'free(): invalid pointer' },
      { status: null, signal: 'SIGTRAP', stderr: '# Check failed: heap->Contains(object)' },
    ] satisfies Partial<Ending>[]
  ).map((ending) => verdictOf(ended(ending), 3).kind);
  assert.deepEqual(kinds, [
    'missed',
    'broken',
    'broken',
    'caught',
    'caught',
    'broken',
    'outside',
    'slow',
    'broken',
    'slow',
    'slow',
    'slow',
    'slow',
    'slow',
    'slow',
    'broken',
    'broken',
  ]);
  assert.equal(secondsOf(`a\n${loaded}`), 0.5);
  assert.ok(Number.isNaN(secondsOf('a')));
});

test('the same line twice in a function is told by its rank, and a line of tests/mutation/ has all its parts', () => {
  const fault = (within: string, marked: string): Fault => ({
    file: 'a.ts',
    within,
    marked,
    replacement: '\n  ',
    start: 0,
    end: 0,
    original: '',
    operator: '',
    line: 1,
    column: 1,
  });
  const faults = [fault('f', '«a»;'), fault('f', '«a»;'), fault('g', '«a»;'), fault('f', '«b»;')];
  assert.deepEqual(
    [...keysOf(faults).values()],
    ['a.ts\tf\t«a»;\t ', 'a.ts\tf#2\t«a»;\t ', 'a.ts\tg\t«a»;\t ', 'a.ts\tf\t«b»;\t '],
  );
  const { reasons, problems } = parseEquivalents([
    'head\na\tb\tc\td\twhy\na\tb\tc\td\tagain\n',
    'head\na\tb\tc\td\n\na\tb\tc\te\t \n',
  ]);
  assert.equal(reasons.size, 2);
  assert.deepEqual(
    problems.map((problem) => problem.replace(/^[^:]+: /, '')),
    [
      'written twice: a\tb\tc\td',
      'four fields and a reason expected: a\tb\tc\td',
      'four fields and a reason expected: a\tb\tc\te\t ',
    ],
  );
});
