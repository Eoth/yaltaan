import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import ts from '@typescript/typescript6';

import { checkTable, movedNeeds } from '../check-platform.ts';
import {
  assignedPatterns,
  describeStatus,
  isPresent,
  judgeUses,
  nativeTable,
  parseNatives,
  readPlatform,
  usesIn,
  type Platform,
} from '../lib/platform.ts';
import { repositoryRoot } from '../lib/workspace.ts';

const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'yaltaan-platform-'));
after(() => {
  fs.rmSync(root, { recursive: true });
});

const platform = readPlatform();
const data = fs.readFileSync(path.join(repositoryRoot, 'docs/native.tsv'), 'utf8');

/** What the check says of files, each planted in a package. */
function judge(files: Readonly<Record<string, string>>): readonly string[] {
  for (const [file, source] of Object.entries(files)) {
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), source);
  }
  return judgeUses(usesIn(root, Object.keys(files)), platform);
}

test('an interface out of the baseline is refused, wherever it comes from', () => {
  const refused = [
    ['global.IteratorObject.map', 'export const twice = (list: number[]) => list.values().map((value) => value * 2);'],
    ['RegExpConstructor.escape', 'export const { escape: escaped } = RegExp;'],
    ['Temporal.Now', 'export const now = () => Temporal.Now;'],
    ['Uint8Array.toBase64', "export const text = (bytes: Uint8Array) => bytes['toBase64']();"],
    ['PromiseConstructor.try', 'export const run = async () => Promise.try(() => 1);'],
    ['Document.startViewTransition', 'export const show = () => document.startViewTransition(() => {});'],
    ['Float16Array', 'export const host = { Float16Array };'],
    // The array has had it for long, and the first of the declarations is its own.
    ['global.IteratorObject.some', 'export const some = (list: number[] | IteratorObject<number>) => list.some;'],
  ] as const;
  const file = (index: number): string => `packages/core/src/planted-${index}.ts`;
  const problems = judge(Object.fromEntries(refused.map(([, source], index) => [file(index), source])));
  for (const [index, [name]] of refused.entries()) {
    const said = problems.filter((problem) => problem.startsWith(`${file(index)}:1: `)).join('\n');
    assert.ok(said.includes(`: ${name} is not in the baseline: `), `${name}: ${said}`);
  }
});

test('a name read by its type is refused as one written is, and so is each name it can be', () => {
  const key = "const key = 'startViewTransition';";
  for (const [index, source] of [
    'export const show = (page: Document) => page[`startViewTransition`](() => {});',
    `${key} export const show = (page: Document) => page[key](() => {});`,
    `${key} export const show = ({ [key]: found }: Document) => found;`,
    "export const show = (page: Document, name: 'title' | 'startViewTransition') => page[name];",
    "export const show = (page: Document | undefined) => page?.['startViewTransition'];",
    "export const show = <K extends 'startViewTransition'>(page: Document, name: K) => page[name];",
    "export const show = <P extends Document>(page: P) => page['startViewTransition'];",
    "export const show = (pages: Document[]) => { for (const { ['startViewTransition']: it } of pages) { it; } };",
  ].entries()) {
    const [problem = '', ...others] = judge({ [`packages/core/src/named-${index}.ts`]: source });
    assert.match(problem, /: Document\.startViewTransition is not in the baseline: /, source);
    assert.deepEqual(others, []);
  }
});

/** How a pattern holds another: what is written, and the type of what it takes apart. */
type Around = readonly [pattern: (inner: string) => string, type: (inner: string) => string];

const AROUND: readonly Around[] = [
  [(inner) => `{ of: ${inner} }`, (type) => `{ of: ${type} }`],
  [(inner) => `{ ['of']: ${inner} }`, (type) => `{ of: ${type} }`],
  [(inner) => `{ [of]: ${inner} }`, (type) => `{ of: ${type} }`],
  [(inner) => `{ of: ${inner} = null! }`, (type) => `{ of?: ${type} }`],
  [(inner) => `[${inner}]`, (type) => `readonly (${type})[]`],
  [(inner) => `[, ${inner}]`, (type) => `[number, ${type}]`],
  [(inner) => `[, ${inner} = null!]`, (type) => `[number, (${type})?]`],
  [(inner) => `[${inner}]`, (type) => `Set<${type}>`],
  [(inner) => `[${inner}]`, (type) => `Iterable<${type}>`],
  [(inner) => `[${inner}]`, (type) => `Generator<${type}, string>`],
  [(inner) => `[...[${inner}]]`, (type) => `Iterable<${type}>`],
  [(inner) => `[, ...[${inner}]]`, (type) => `[number, ${type}]`],
  [(inner) => `{ 0: ${inner} }`, (type) => `{ 0: ${type} }`],
  [(inner) => `[${inner}]`, (type) => `Iterable<${type}> & { readonly [at: number]: number }`],
];

/** Where a pattern is written: each reads `from`, of the type it takes apart. */
const DECLARED: readonly ((pattern: string, type: string) => string)[] = [
  (pattern, type) => `(from: ${type}) => { const ${pattern} = from; return found; }`,
  (pattern, type) => `(from: Iterable<${type}>) => { for (const ${pattern} of from) return found; }`,
  (pattern, type) => `async (from: AsyncIterable<${type}>) => { for await (const ${pattern} of from) return found; }`,
  (pattern, type) => `async (from: Promise<${type}>[]) => { for await (const ${pattern} of from) return found; }`,
  (pattern, type) => `(${pattern}: ${type}) => found`,
];
const ASSIGNED: typeof DECLARED = [
  (pattern, type) => `(from: ${type}) => { let found; (${pattern} = from); return found; }`,
  (pattern, type) => `(from: ${type}) => { let found; ((${pattern}) = from); return found; }`,
  (pattern, type) => `(from: ${type}) => { let found, other; other = ${pattern} = from; return found; }`,
  (pattern, type) => `(from: Iterable<${type}>) => { let found; for (${pattern} of from); return found; }`,
  (pattern, type) => `async (from: Promise<${type}>[]) => { let found; for await (${pattern} of from); return found; }`,
];

test('a pattern is followed wherever it is declared, through whatever holds it, and refused in an assignment', () => {
  const file = 'packages/core/src/patterns.ts';
  const leaf = '{ startViewTransition: found }';
  // What is read alone, one of two types at the same place, and at the same place of one of two types.
  const read = [
    [leaf, 'Document'],
    [leaf, '{ startViewTransition: 0 } | Document'],
    [`{ of: ${leaf} }`, '{ of: { startViewTransition: 0 } } | { of: Document }'],
  ] as const;
  const held = (inside: readonly (readonly [string, string])[]): readonly (readonly [string, string])[] =>
    AROUND.flatMap(([pattern, type]) => inside.map((one) => [pattern(one[0]), type(one[1])] as const));
  const patterns = [...read, ...held(read), ...held(held(read))];
  const written = (places: typeof DECLARED): readonly string[] => [
    "const of = 'of';",
    ...patterns
      .flatMap(([pattern, type]) => places.map((place) => place(pattern, type)))
      .map((show, index) => `export const show${index} = ${show};`),
  ];
  const missed = (source: readonly string[], seen: readonly number[]): readonly string[] =>
    source.filter((_, index) => index > 0 && !seen.includes(index + 1));
  const declared = written(DECLARED);
  judge({ [file]: declared.join('\n') });
  const uses = usesIn(root, [file]).filter(({ name }) => name === 'Document.startViewTransition');
  const lines = uses.map(({ line }) => line);
  assert.deepEqual(missed(declared, lines), []);
  const assigned = written(ASSIGNED);
  const linesOf = (text: string): readonly number[] =>
    assignedPatterns(ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, true));
  assert.deepEqual(missed(assigned, linesOf(assigned.join('\n'))), []);
  assert.throws(
    () => judge({ [file]: assigned.join('\n') }),
    /patterns\.ts:2: what a pattern reads is judged in a decl/,
  );
  // Places given a list, and objects that are values, read no property.
  const plain = [
    '[a, b.c, d[0], , ...e] = list;',
    'a = b = { c };',
    'b.c = [{ d: 1 }];',
    'for (a of list);',
    'a += { b };',
  ];
  assert.deepEqual(linesOf(plain.join('\n')), []);
});

test('what a class extends is judged, and what it implements is not', () => {
  const temporal = (source: string): readonly string[] => judge({ 'packages/core/src/heritage.ts': source });
  assert.match(temporal('export class Day extends Temporal.PlainDate {}').join(), /: Temporal\.PlainDate is not in/);
  assert.match(temporal('export const day = Temporal.Instant<never>;').join(), /: Temporal\.Instant is not in/);
  assert.deepEqual(temporal('export abstract class Day implements Temporal.PlainDate {}'), []);
  assert.deepEqual(temporal('export interface Day extends Temporal.PlainDate {}'), []);
});

test('what is Widely available, the types, and the fields of what the platform gives are accepted', () => {
  const accepted = [
    'export const sorted = (list: readonly number[]) => list.toSorted().at(0);',
    'export const copy = (value: Date) => structuredClone(value).getTime();',
    'export const type = (value: Temporal.PlainDate | undefined) => value === undefined;',
    "export const first = (text: string) => [...new Intl.Segmenter('en').segment(text)][0]?.segment;",
    'export const own = (value: { map: () => number }) => value.map();',
    'export const isPattern = (value: object) => Object.getPrototypeOf(value) === RegExp.prototype;',
    'export const signal = () => AbortSignal.any([AbortSignal.timeout(1)]);',
    "export const own = { ['startViewTransition']: 1, 'try': 2 };",
    'export const step = (from: Iterator<number>) => (from.return?.(), from.next().done);',
    'export const later = async (from: AsyncIterator<number>) => (await from.next()).value;',
    "export const hear = (signal: AbortSignal, end: () => void) => signal.addEventListener('abort', end);",
  ];
  const files = Object.fromEntries(accepted.map((source, index) => [`packages/core/src/plain-${index}.ts`, source]));
  const peer = { 'packages/temporal/src/planted.ts': 'export const today = () => Temporal.Now.plainDateISO();' };
  assert.deepEqual(judge({ ...files, ...peer }), []);
});

test('an import that is not found is refused, for what it gives would not be judged', () => {
  const source =
    "import { list } from '@yaltaan/absent';\nexport const twice = list.values().map((value) => value * 2);";
  assert.throws(() => judge({ 'packages/core/src/unbuilt.ts': source }), /'@yaltaan\/absent' is not found: build/);
});

test('the table is the same at each writing, and a data that moves is named', () => {
  const { natives, problems } = parseNatives(data);
  assert.deepEqual(problems, []);
  const table = nativeTable(natives, platform);
  assert.equal(nativeTable(parseNatives(data).natives, readPlatform()), table);

  const document = `before\n<!-- native:start -->\n${table}\n<!-- native:end -->\nafter\n`;
  assert.deepEqual(checkTable(document, data, platform), { problems: [], moved: [], updated: document });

  const key = 'javascript.builtins.RegExp.escape';
  const statuses = new Map(platform.statuses).set(key, { baseline: 'high', baseline_high_date: '2027-11-01' });
  const later: Platform = { version: platform.version, statuses };
  const moved = checkTable(document, data, later);
  assert.equal(moved.problems.length, 1);
  assert.match(moved.moved.join(), /^Regular expression escaping \| .* \| Widely \(2027-11-01\)/);
  assert.deepEqual(checkTable(moved.updated, data, later).problems, []);
  assert.deepEqual(movedNeeds(table, table), []);
});

test('a key the data does not hold, a line without its library and a document without its marks are refused', () => {
  const table = '<!-- native:start -->\n\n<!-- native:end -->';
  const header = 'need\tnative\tkeys\tlibrary\n';
  assert.match(
    checkTable(table, `${header}a\tb\tapi.fetches\tc\n`, platform).problems.join(),
    /api\.fetches is not a key/,
  );
  assert.match(parseNatives(`${header}a\tb\tapi.fetch\n`).problems.join(), /expected: a\tb/);
  assert.match(checkTable('', data, platform).problems.join(), /has no <!-- native:start -->/);
});

test('a date moves by thirty months, to the last day of a shorter month', () => {
  const on = (baseline_low_date: string): string => describeStatus({ baseline: 'low', baseline_low_date });
  assert.equal(on('2025-03-31'), 'Newly; Widely on 2027-09-30');
  assert.equal(on('2025-08-31'), 'Newly; Widely on 2028-02-29');
  assert.equal(on('≤2024-12-15'), 'Newly; Widely on 2027-06-15');
  assert.equal(describeStatus({ baseline: false }), 'Limited');
});

test('each native is in this line of Node, or written as missing from it', (t) => {
  const [line = ''] = process.versions.node.split('.');
  if (!['22', '24', '26'].includes(line)) {
    t.skip(`Node ${line} is not a supported line`);
    return;
  }
  for (const { keys, missing } of parseNatives(data).natives) {
    for (const key of keys) {
      assert.equal(isPresent(key), !missing.get(key)!.includes(line), `${key} in Node ${line}`);
    }
  }
});
