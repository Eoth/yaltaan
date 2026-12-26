import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fc } from '@yaltaan/testing';
import {
  defaults,
  mapKeys,
  mapValues,
  merge,
  omit,
  pick,
  redact,
  type Mask,
} from '../../packages/core/src/object/index.ts';
import { findCompilers } from '../../scripts/type-cost.ts';
import { repositoryRoot } from '../../scripts/lib/workspace.ts';

const tag = Symbol();
const row = fc.record({ id: fc.integer(), cost: fc.integer() }).map((item) => ({ ...item, [tag]: item.id }));
const orders = fc.tuple(row, fc.array(row, { minLength: 1, maxLength: 3 })).map(([item, lines]) => ({
  ...item,
  item,
  lines,
}));
type Order = typeof orders extends fc.Arbitrary<infer T> ? T : never;

// Render the actual own fields, including symbols, without consulting the mask or the return type.
function literal(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(literal).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  return (
    '{' +
    Reflect.ownKeys(value)
      .map((key) => {
        const name = key === tag ? '[tag]' : String(key);
        return `${name}:${literal(Reflect.get(value, key))}`;
      })
      .join(',') +
    '}'
  );
}

function program(): string {
  const source = path.join(repositoryRoot, 'packages/core/src/object/index.ts').replaceAll('\\', '/');
  const lines = [
    `import { pick, omit, redact, defaults, merge, mapKeys, mapValues } from '${source}';`,
    `import type { Mask, RedactOptions } from '${source}';`,
    'const tag = Symbol();',
    'const weakMap: Mask<WeakMap<symbol, number>> extends never ? true : false = true;',
    'const weakSet: Mask<WeakSet<symbol>> extends never ? true : false = true;',
  ];
  // Each real copy must fit the declared result, even if the mask type leaves the choice to the caller.
  const check = (call: string, actual: unknown): void => {
    lines.push(
      `{ const copy = ${call}; const observed = ${literal(actual)} as const; const result: typeof copy = observed; }`,
    );
  };
  // Compare Mask's leaves with the values that the running operations actually keep by identity.
  const buffer = new ArrayBuffer(4);
  const views = [
    Int8Array,
    Uint8Array,
    Uint8ClampedArray,
    Int16Array,
    Uint16Array,
    Int32Array,
    Uint32Array,
    Float32Array,
    Float64Array,
    BigInt64Array,
    BigUint64Array,
  ];
  for (const value of [
    new Date(),
    /x/,
    () => 1,
    new Map(),
    new Set(),
    new WeakMap(),
    new WeakSet(),
    new WeakRef({}),
    new FinalizationRegistry(() => {}),
    Promise.resolve(),
    buffer,
    new SharedArrayBuffer(4),
    new DataView(buffer),
    ...views.map((View) => new View(1)),
  ]) {
    const leaf = redact({ value } as unknown, { value: {} }) as { value: unknown };
    assert.equal(leaf.value, value);
    assert.equal(merge({}, value, { arrays: 'replace' }), value);
    assert.equal(defaults(value, {}), value);
    const type = typeof value === 'function' ? '() => number' : `InstanceType<typeof ${value.constructor.name}>`;
    lines.push(
      `{ const v = null! as ${type};`,
      `const whole: [Mask<typeof v>] extends [never] ? true : false = ${leaf.value === value};`,
      "const combined = merge({ extra: 1 }, v, { arrays: 'replace' });",
      '// @ts-expect-error a native replacement keeps no fields of the base',
      'void combined.extra; }',
    );
  }
  const view = { buffer, byteOffset: 0, byteLength: 4, [tag]: 1 };
  assert.equal(Object.hasOwn(merge({}, view, { arrays: 'replace' }), tag), false);
  assert.equal(Object.hasOwn(defaults(view, {}), tag), false);
  lines.push(
    '{ const view = { buffer: new ArrayBuffer(4), byteOffset: 0, byteLength: 4, [tag]: 1 };',
    'const result = merge({}, view, { arrays: "replace" });',
    '// @ts-expect-error a merge also copies the record',
    'const merged: number = result[tag];',
    'const filled = defaults(view, {});',
    '// @ts-expect-error a plain record can lose a symbol when copied',
    'const present: number = filled[tag]; }',
  );
  const draws = fc.sample(fc.tuple(orders, fc.boolean(), fc.boolean()), { seed: 31, numRuns: 6 });
  for (const [value, whole, include] of draws) {
    lines.push(`{ const value = ${literal(value)} as const;`);
    const nested = { id: true, [tag]: true } as const;
    const masks: Mask<Order>[] = [
      {},
      { id: true, [tag]: true },
      { item: nested, lines: nested },
      { item: whole ? true : nested, ...(include ? { lines: nested } : {}) },
    ];
    for (const symbols of [false, true]) {
      const options = { symbols };
      const arg = symbols ? ', { symbols: true }' : '';
      for (const [at, mask] of masks.entries()) {
        const types = ['Mask<typeof value>'];
        if (at >= 2) {
          types.push('{ item: true | { id: true, [tag]: true }, lines?: { id: true, [tag]: true } }');
          types.push('{ item: true } | { item: { id: true, [tag]: true }, lines?: { id: true, [tag]: true } }');
        }
        lines.push(`{ const literal = ${literal(mask)} as const;`);
        for (const type of ['typeof literal', ...types]) {
          lines.push(`{ const mask: ${type} = literal; function run(mask: ${type}) {`);
          check(`pick(value, mask${arg})`, pick(value, mask, options));
          check(`omit(value, mask${arg})`, omit(value, mask, options));
          check(`redact(value, mask${arg})`, redact(value, mask, options));
          lines.push('} run(mask); }');
        }
        lines.push('}');
      }
      const other = { item: { cost: 0, [tag]: 0 }, [tag]: 0 };
      lines.push(`{ const other = ${literal(other)};`);
      check(
        `merge(value, other, { arrays: 'replace', symbols: ${symbols} })`,
        merge(value, other, { arrays: 'replace', symbols }),
      );
      check(`defaults(value, other${arg})`, defaults(value, other, options));
      check(
        `mapValues(value, () => 1${arg})`,
        mapValues(value, () => 1, options),
      );
      check(
        `mapKeys(value, key => key${arg})`,
        mapKeys(value, (key) => key, options),
      );
      lines.push('}');
    }
    lines.push('}');
  }
  lines.push(
    'declare const indexed: Record<string, true>;',
    'const row = { id: 1 };',
    'declare const union: { [tag]: number } | { id: string };',
    'const empty: { id?: number } = {};',
  );
  check('pick(row, indexed)', pick({ id: 1 }, {}));
  check('omit(row, indexed)', omit({ id: 1 }, {}));
  check('redact(row, indexed)', redact({ id: 1 }, {}));
  check(
    "mapKeys(union, () => 'id' as const, { symbols: true })",
    mapKeys({ [tag]: 1 }, () => 'id', { symbols: true }),
  );
  check('defaults(empty, empty)', defaults({}, {}));
  // A declared field keeps its type beside an index. Else the index must admit every field that Node
  // actually copied, with and without a matching entry. A number reaches the copy under its string name.
  for (const [kind, name, key] of [
    ['string', 'x', 'x'],
    ['number', '1', 1],
    ['symbol', '[tag]', tag],
  ] as const) {
    const nested = { [key]: { a: 1, b: 2 } };
    const mask = { [key]: { a: true } } as const;
    const value = { [key]: 1 };
    const whole = { [key]: true } as const;
    const other = { [key]: { b: 2 } };
    const symbols = { symbols: true };
    const options = { arrays: 'replace', symbols: true } as const;
    lines.push(
      '{',
      `const nested: Record<${kind}, { a: number, b: number }> = ${literal(nested)};`,
      `const value: Record<${kind}, number> = ${literal(value)};`,
      `const missing: Record<${kind}, { a: number }> = {};`,
      `const other = ${literal(other)};`,
      `const whole = { ${name}: true } as const;`,
      `const mask = { ${name}: { a: true } } as const;`,
    );
    check('omit(nested, mask, { symbols: true })', omit(nested, mask, symbols));
    check('pick(nested, mask, { symbols: true })', pick(nested, mask, symbols));
    check('redact(value, whole, { symbols: true })', redact(value, whole, symbols));
    check("merge(missing, other, { arrays: 'replace', symbols: true })", merge({}, other, options));
    check('defaults(missing, other, { symbols: true })', defaults({}, other, symbols));
    check("merge(other, missing, { arrays: 'replace', symbols: true })", merge(other, {}, options));
    check('defaults(other, missing, { symbols: true })', defaults(other, {}, symbols));
    lines.push(`interface Indexed { [key: ${kind}]: number; ${name}: 1 }`, `const fixed: Indexed = { ${name}: 1 };`);
    const access = key === tag ? '[tag]' : `['${name}']`;
    const absent = key === tag ? ' | undefined' : '';
    lines.push(
      `const picked: { a: number } | undefined = pick(nested, mask)${access};`,
      'const hidden = redact(value, whole, { symbols: true });',
      `const masked: number | "***" | undefined = hidden${access};`,
      // What the compiler says of a key that may not be there is what it says of the dictionary given: a copy goes
      // where the dictionary went. A copied symbol is optional, as everywhere.
      ...(key === tag
        ? [`const absent: typeof hidden[${kind}] = undefined;`]
        : [
            `const shown: Record<${kind}, number | "***"> = hidden;`,
            `const less: Record<${kind}, number> = omit(value, whole);`,
          ]),
      '// @ts-expect-error a dictionary entry may have been redacted',
      `const clear: number | undefined = hidden${access};`,
    );
    for (const [call, type] of [
      ['omit(fixed, {})', '1'],
      ['redact(fixed, {})', '1'],
      ['pick(fixed, whole)', '1'],
      ['redact(fixed, whole)', '"***"'],
      ['mapValues(fixed, () => 1 as const)', '1'],
      ["merge(fixed, {}, { arrays: 'replace' })", '1'],
      ['defaults(fixed, {})', '1'],
    ]) {
      lines.push(`{ const exact: ${type}${absent} = ${call}${access}; }`);
    }
    lines.push('}');
  }
  lines.push('declare const base: { items: unknown };', 'const numeric = { 1: 42 };');
  check(
    "merge(base, { items: [1] }, { arrays: 'concat' })",
    merge({ items: [true] }, { items: [1] }, { arrays: 'concat' }),
  );
  check('omit(numeric, indexed)', omit({ 1: 42 }, { 1: true }));
  check('redact(numeric, indexed)', redact({ 1: 42 }, { 1: true }));
  lines.push(
    'const tagged = { [Symbol.toStringTag]: "X", v: 1 };',
    'const options: RedactOptions<number> = {};',
    'const supplied: RedactOptions<number> = { replacement: 12 };',
    'declare const either: { replacement: null } | { symbols: true };',
    'declare const optional: { replacement: number } | undefined;',
    'declare const mixed: { replacement: number } | { replacement: string };',
    'const both: string | number = redact(row, { id: true }, mixed).id;',
    'const marker = redact(row, { id: true }, supplied).id;',
    'const loose: typeof marker = null! as ({ x: undefined } extends { x?: number } ? undefined : never);',
    'const explicit: undefined = redact(row, { id: true }, { replacement: undefined }).id;',
    'const alias: "***" = redact(numeric, { "1": true })[1];',
    'const reverse: "***" = redact({ "1": 42 }, { 1: true })[1];',
    'declare const numbers: Record<number, true>;',
    'const text = { "1": 42 };',
  );
  check('omit(text, numbers)', omit({ '1': 42 }, { '1': true }));
  check('redact(text, numbers)', redact({ '1': 42 }, { '1': true }));
  check('redact(row, { id: true }, optional)', redact({ id: 1 }, { id: true }));
  const tagged = { [Symbol.toStringTag]: 'X', v: 1 };
  check("merge({}, tagged, { arrays: 'replace' })", merge({}, tagged, { arrays: 'replace' }));
  check('defaults(tagged, {})', defaults(tagged, {}));
  check('redact(row, { id: true }, supplied)', redact({ id: 1 }, { id: true }, { replacement: 12 }));
  check('redact(row, { id: true }, options)', redact({ id: 1 }, { id: true }));
  lines.push('const dictionary: Record<string, number> = { replacement: 12 };');
  check('redact(row, { id: true }, dictionary)', redact({ id: 1 }, { id: true }, { replacement: 12 }));
  check('redact(row, { id: true }, either)', redact({ id: 1 }, { id: true }));
  check('redact(row, { id: true }, either)', redact({ id: 1 }, { id: true }, { replacement: null }));
  // Check both directions inside each callback. A parameter inferred as never fits every type in one direction.
  for (const [call, args] of [
    ['mapValues', 'v, k'],
    ['mapKeys', 'k, v'],
  ]) {
    lines.push(
      `${call}(union, (${args}) => {`,
      '  const key: "id" | typeof tag = k, value: string | number = v;',
      '  const keys: (typeof k)[] = ["id", tag], values: (typeof v)[] = [1, "x"];',
      '  return k;',
      '}, { symbols: true });',
    );
  }
  // A result widened to unknown or to a partial record would also accept the samples.
  lines.push(
    'declare const choice: { item: true | { id: true }, cost?: true };',
    'const order = { item: row, cost: 1 };',
    'const kept: number = pick(order, choice).item.id;',
    'const maybe: number | undefined = omit(order, choice).cost;',
    'const hidden: number | "***" = redact(order, choice).cost;',
    '// @ts-expect-error the mask can leave cost out',
    'const cost: number = pick(order, choice).cost;',
    '// @ts-expect-error the whole item can be omitted',
    'const item: object = omit(order, choice).item;',
    '// @ts-expect-error the cost can be replaced',
    'const visible: number = redact(order, choice).cost;',
  );
  return lines.join('\n');
}

for (const { name, bin } of findCompilers()) {
  test(`${name} accepts the own fields Node copied with literal and wider masks and both symbol settings`, () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'copies-'));
    try {
      const file = path.join(dir, 'copies.mts');
      const code = program();
      writeFileSync(file, code);
      for (const exact of ['true', 'false']) {
        const result = spawnSync(
          process.execPath,
          [
            bin,
            '--ignoreConfig',
            '--strict',
            '--noEmit',
            '--noUncheckedIndexedAccess',
            '--allowImportingTsExtensions',
            '--target',
            'es2023',
            '--module',
            'nodenext',
            '--exactOptionalPropertyTypes',
            exact,
            file,
            path.join(import.meta.dirname, 'copy-calls.ts'),
          ],
          { encoding: 'utf8', maxBuffer: 2 ** 24 },
        );
        const errors = result.stdout.split('\n').filter((line) => line.includes('error TS'));
        assert.equal(result.status, 0, [result.error, result.stderr, errors.length, ...errors.slice(0, 4)].join('\n'));
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
