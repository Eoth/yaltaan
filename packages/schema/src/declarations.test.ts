import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import * as schema from '@yaltaan/schema';
import { fc } from '@yaltaan/testing';
import { findCompilers } from '../../../scripts/type-cost.ts';

// Every constructor must let a consumer publish its inferred type. Only the four readers and writers return results.
const readers = ['parse', 'decode', 'encode', 'parseAsync'];
const constructors = Object.keys(schema).filter((name) => !readers.includes(name));
const calls: Record<string, string> = {
  string: '',
  number: '',
  boolean: '',
  literal: '1',
  picklist: "['x']",
  object: '{ a: text }',
  array: 'text',
  optional: 'text',
  nullable: 'text',
  withDefault: "text, ''",
  discriminatedUnion: "'version', [first, second]",
  union: '[text, first]',
  tuple: '[text, first]',
  record: 'text, first',
  map: 'text, first',
  set: 'text',
  lazy: '() => first',
  intersect: '[first, first]',
  transform: 'text, Number',
  refine: 'text, () => true',
  codec: 's.transform(text, Number), String',
  withMessages: "first, () => ''",
  pick: "first, ['version']",
  omit: "first, ['version']",
  extend: 'first, { a: text }',
  partial: 'first',
  deepPartial: 'first',
  versioned: '{ 1: first, 2: second }, { 1: () => ({ version: 2 }) }',
  refineAsync: 'first, async () => true',
};

// Feed actual outputs back to the compiler. A refused input or a missing inverse must not type-check.
function declarations(): string[] {
  const fields = {
    text: schema.string(),
    count: schema.number(),
    length: schema.transform(schema.string(), (x) => x.length),
  };
  const entry = fc.record({
    name: fc.constantFrom('xy', 'xx', 'zy'),
    field: fc.constantFrom('text', 'count', 'length'),
    kind: fc.constantFrom('literal', 'string', 'pattern', 'union', 'conditional'),
    present: fc.boolean(),
  });
  const pairs = fc.tuple(entry, entry, fc.constantFrom('strip', 'passthrough'));
  const lines = [
    'declare const flag: boolean;',
    'const count = s.number(), length = s.transform(text, x => x.length);',
  ];
  for (const [left, right, unknownKeys] of fc.sample(pairs, { seed: 8721, numRuns: 80 })) {
    lines.push('{');
    function declaration({ name, field, kind, present }: typeof left, id: string) {
      const literal = `{ ${name}: ${field} }`;
      const pattern = name.endsWith('y') && id === 'b' ? '`${string}y`' : '`' + name[0] + '${string}`';
      const optional = kind === 'union' || kind === 'conditional';
      const value = optional ? `${present ? 'flag' : '!flag'} ? ${literal} : { other: text }` : literal;
      if (kind === 'conditional') {
        lines.push(`const ${id} = ${value};`);
      } else {
        const key = kind === 'literal' || optional ? `'${name}'` : kind === 'string' ? 'string' : pattern;
        const type = `Record<${key}, typeof ${field}>` + (optional ? ' | { other: typeof text }' : '');
        lines.push(`const ${id}: ${type} = ${value};`);
      }
      return optional && !present ? { other: fields.text } : { [name]: fields[field] };
    }
    const a = declaration(left, 'a');
    const b = declaration(right, 'b');
    const shape = schema.extend(schema.object(a, { unknownKeys }), b);
    lines.push(`const shape = s.extend(s.object(a, {unknownKeys: '${unknownKeys}'}), b);`);
    const input = Object.fromEntries(Object.entries({ ...a, ...b }).map(([k, f]) => [k, f === fields.count ? 1 : 'x']));
    const read = schema.parse(shape, { ...input, extra: true });
    assert.ok(read.ok);
    lines.push(`const actual = ${JSON.stringify(read.value)};`, 'const output: s.InferOutput<typeof shape> = actual;');
    if (!schema.encode(shape as schema.Codec, read.value).ok) {
      lines.push('// @ts-expect-error no inverse', 's.encode(shape, actual);');
    }
    const invalid = Object.fromEntries(Object.keys(input).map((k) => [k, true]));
    assert.ok(!schema.parse(shape, invalid).ok);
    lines.push(`const bad = ${JSON.stringify(invalid)};`, '// @ts-expect-error rejected input');
    lines.push('const input: s.InferInput<typeof shape> = bad;', '}');
  }
  return lines;
}

for (const { bin, version } of findCompilers()) {
  test(`TypeScript ${version} emits declarations for every inferred schema`, () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'schema-types-'));
    try {
      symlinkSync(
        path.resolve(import.meta.dirname, '../../../node_modules'),
        path.join(dir, 'node_modules'),
        'junction',
      );
      const source = [
        "import * as s from '@yaltaan/schema';",
        'const text = s.string();',
        'const first = s.object({version: s.literal(1)});',
        'const second = s.object({version: s.literal(2)});',
        ...declarations(),
        ...constructors.map((name) => `export const use_${name} = s.${name}(${calls[name] ?? ''});`),
      ];
      writeFileSync(path.join(dir, 'index.mts'), source.join('\n'));
      const args = [
        '--ignoreConfig',
        '--strict',
        '--exactOptionalPropertyTypes',
        '--module',
        'nodenext',
        '--declaration',
        '--emitDeclarationOnly',
      ];
      const result = spawnSync(process.execPath, [bin, ...args, 'index.mts'], { cwd: dir, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      const emitted = readFileSync(path.join(dir, 'index.d.mts'), 'utf8');
      for (const name of constructors) assert.ok(emitted.includes(`use_${name}:`), name);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
