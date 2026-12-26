import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { SubpathSurface } from '../check-contract-tags.ts';
import { judgeStable, typesNamed, type Evidence } from '../check-stable.ts';
import type { PublicExport } from '../lib/contract-tags.ts';

const entry = (name: string, level: 'stable' | 'experimental', declaration: string): PublicExport =>
  ({ name, tags: [{ name: level }], declarations: [declaration] }) as unknown as PublicExport;

const RESULT = '@yaltaan/core/result';
const PATH = '@yaltaan/core/path';
const surface: SubpathSurface[] = [
  { specifier: PATH, exports: [entry('Path', 'experimental', 'export type Path = readonly string[];')] },
  {
    specifier: RESULT,
    exports: [
      entry('Ok', 'stable', 'export interface Ok<T> { readonly value: T }'),
      entry('ok', 'stable', 'export declare function ok<Path>(value: Path): Ok<Path>;'),
    ],
  },
];
const page = (limits: string) => `\`import { ok } from '${RESULT}';\`\n\n## ${limits}\n\n- It waits for nothing.\n`;
const evidence: Evidence = {
  records: [`# ADR 0081 — Promote \`${RESULT}\` to stable\n\n- Status: accepted\n`],
  pages: new Map([
    ['en', [page('What it does not do')]],
    ['fr', [page("Ce qu'il ne fait pas")]],
  ]),
  examples: [`import { ok } from '${RESULT}';`],
  scenarios: [`export { ok } from '${RESULT}';`],
};

test('a declaration names its types, but not its type parameters, its values or its keys', () => {
  const text = 'export declare function f<T extends A>(path: B<T>, Issue: typeof C): T | D;';
  assert.deepEqual([...typesNamed(text)].sort(), ['A', 'B', 'C', 'D']);
  assert.deepEqual([...typesNamed('export interface F extends G { Path: string }')], ['G']);
});

test('a module with its record, limits, example and budget passes, and one with no stable export not judged', () => {
  assert.deepEqual(judgeStable(surface, evidence), []);
  assert.deepEqual(
    judgeStable(surface.slice(0, 1), { records: [], pages: new Map(), examples: [], scenarios: [] }),
    [],
  );
});

test('each criterion that is missing is named', () => {
  const [path, result] = surface as [SubpathSurface, SubpathSurface];
  const judge = (change: Partial<Evidence>, exports = result.exports): string[] =>
    judgeStable([path, { specifier: RESULT, exports }], { ...evidence, ...change });
  const record = `${RESULT}: no accepted record titled "Promote \`${RESULT}\` to stable"`;
  const proposed = evidence.records.map((text) => text.replace('accepted', 'proposed'));
  assert.deepEqual(judge({ records: proposed }), [record]);
  // A record that speaks of the promotion of another module, in its text or its title.
  assert.deepEqual(judge({ records: evidence.records.map((text) => text.replace(RESULT, PATH) + RESULT) }), [record]);
  const pages = new Map([...evidence.pages, ['fr', [page('Bon à savoir')]] as const]);
  assert.deepEqual(judge({ pages }), [`${RESULT}: no page of the guide (fr) imports it and says what it does not do`]);
  assert.deepEqual(judge({ examples: [`import '${PATH}';`] }), [`${RESULT}: no example uses it`]);
  assert.deepEqual(judge({ scenarios: [`export {} from '${PATH}';`] }), [
    `${RESULT}: no import scenario holds it to a budget`,
  ]);
  const half = entry('err', 'experimental', 'export declare function err(): void;');
  assert.deepEqual(judge({}, [...result.exports, half]), [
    `${RESULT}: \`err\` is not @stable, and others are: promote the module whole`,
  ]);
  const at = entry('at', 'stable', 'export declare function at(path: Path): void;');
  assert.deepEqual(judge({}, [...result.exports, at]), [`${RESULT}: \`at\` names \`Path\` of ${PATH}, not @stable`]);
});
