import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import { namesIn } from '../../scripts/lib/names.ts';
import { parseVariant, perfDatasets, placements, v8Flags } from '../../scripts/lib/perf-count.ts';
import type { PerfScenario } from './scenario.ts';

const folder = fileURLToPath(new URL('scenarios/', import.meta.url));
const runner = fileURLToPath(new URL('../../scripts/lib/perf-runner.ts', import.meta.url));
const files = fs
  .readdirSync(folder)
  .filter((name) => name.endsWith('.ts'))
  .sort();

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-perf-runner-'));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));
/** A list of names written before the modules load, with none. */
const empty = path.join(scratch, 'none.txt');
fs.writeFileSync(empty, '');

async function load(name: string): Promise<PerfScenario> {
  return ((await import(new URL(`scenarios/${name}`, import.meta.url).href)) as { default: PerfScenario }).default;
}

test('the scenarios folder holds scenarios', () => {
  assert.ok(files.length >= 2, files.join(', '));
});

for (const name of files) {
  test(`${name}: every dataset has a call count, and native and another side`, async () => {
    const scenario = await load(name);
    for (const dataset of perfDatasets) {
      const calls = scenario.calls[dataset as keyof PerfScenario['calls']];
      assert.ok(Number.isInteger(calls) && calls > 0, `${dataset}: ${calls}`);
      const sides = Object.keys(scenario.variants)
        .map(parseVariant)
        .filter((parsed) => parsed?.dataset === dataset)
        .map((parsed) => parsed?.side);
      assert.ok(sides.includes('native') && sides.length >= 2, `${dataset}: ${sides.join(', ')}`);
    }
    for (const variant of Object.keys(scenario.variants)) {
      assert.notEqual(parseVariant(variant), undefined, `${variant} is not <side>/<dataset>`);
    }
  });

  test(`${name}: every side of a dataset returns the same value, on every call`, async () => {
    const scenario = await load(name);
    for (const dataset of perfDatasets) {
      const results = Object.entries(scenario.variants)
        .filter(([variant]) => parseVariant(variant)?.dataset === dataset)
        .map(([variant, prepare]) => {
          const call = prepare();
          const first = call();
          assert.ok(isDeepStrictEqual(call(), first), `${variant}: a second call returns another value`);
          return [variant, first] as const;
        });
      const [reference] = results;
      for (const [variant, value] of results) {
        assert.ok(isDeepStrictEqual(value, reference?.[1]), `${variant} differs from ${reference?.[0]}`);
      }
    }
  });

  test(`${name}: builds the same input on every run, from its seeds`, async () => {
    const scenario = await load(name);
    for (const [variant, prepare] of Object.entries(scenario.variants)) {
      assert.ok(isDeepStrictEqual(prepare()(), prepare()()), variant);
    }
  });
}

test('the runner lists the variants with their calls, makes the calls, and refuses an unknown variant', () => {
  const file = path.join(folder, 'omit.ts');
  const listed = spawnSync(process.execPath, [runner, '--list', file], { encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  const variants = JSON.parse(listed.stdout) as { name: string; calls: number }[];
  assert.ok(
    variants.some((variant) => variant.name === 'native/micro' && variant.calls > 0),
    listed.stdout,
  );
  const ran = spawnSync(process.execPath, ['--expose-gc', runner, file, 'native/micro', '3', '0', empty], {
    encoding: 'utf8',
  });
  assert.equal(ran.status, 0, ran.stderr);
  const unknown = spawnSync(process.execPath, [runner, file, 'native/huge', '3', '0', empty], { encoding: 'utf8' });
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /no variant native\/huge/);
  const notEmptied = spawnSync(process.execPath, [runner, file, 'native/micro', '3', '0', empty], { encoding: 'utf8' });
  assert.notEqual(notEmptied.status, 0);
  assert.match(notEmptied.stderr, /needs --expose-gc/);
});

test('the counted calls collect as often whatever was allocated before them, up to a whole young generation', () => {
  const file = path.join(folder, 'omit.ts');
  const collections = [0, 1, 2, 3, 4, 5, 6, 7].map((step) => {
    // An array of 127 numbers weighs 1 KB: each step fills 2 MB more of the 16 MB of the young generation.
    const fill = `for (let i = 0; i < ${step * 2000}; i++) globalThis.kept = new Array(127).fill(i);`;
    const ran = spawnSync(
      process.execPath,
      [
        ...v8Flags(0),
        '--trace-gc',
        '--import',
        `data:text/javascript,${encodeURIComponent(fill)}`,
        runner,
        file,
        'native/pathological',
        '100',
        '0',
        empty,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(ran.status, 0, ran.stderr);
    const afterEmptying = ran.stdout.slice(Math.max(0, ran.stdout.lastIndexOf('Mark-Compact')));
    return afterEmptying.match(/Scavenge/g)?.length ?? 0;
  });
  assert.ok((collections[0] ?? 0) > 0, 'the window is long enough for the young generation to fill');
  assert.deepEqual(collections, new Array<number>(collections.length).fill(collections[0] ?? 0));
});

test('each name has one address whatever a commit declares, and each placement draws the distances again', () => {
  // The names of a module between two others hold them 1,024 bytes apart, one turn of the 64 slots of 16 bytes:
  // wherever the module lands, both share a slot. One more name, never read, parts them.
  const between = Array.from({ length: 31 }, (_, index) => `unread${String(index).padStart(2, '0')}: 0`);
  const sources = [between, [...between, 'unreadAndLonger: 0']].map(
    (declared) => `export const unread = { firstName: 0, ${declared.join(', ')}, lastName: 0 };
      export default {
        calls: { micro: 1 },
        variants: {
          'native/micro': () => {
            for (const name of Object.keys({ firstName: 1, lastName: 1 })) {
              %DebugPrint(name);
            }
            return () => 0;
          },
        },
      };`,
  );
  const shared = path.join(scratch, 'both.txt');
  fs.writeFileSync(shared, [...new Set(sources.flatMap(namesIn))].sort().join('\0'));
  const slotsOf = (source: string, side: number, placement: number, namesFile: string): readonly number[] => {
    const file = path.join(scratch, `scenario${String(side)}.js`);
    fs.writeFileSync(file, source);
    const flags = [...v8Flags(placement), '--allow-natives-syntax'];
    const args = [...flags, runner, file, 'native/micro', '1', String(placement), namesFile];
    const ran = spawnSync(process.execPath, args, { encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    const addresses = [...ran.stdout.matchAll(/^DebugPrint: (0x[0-9a-f]+)/gm)].map((match) => BigInt(match[1] ?? ''));
    assert.equal(addresses.length, 2, `the engine prints the address of each name: ${ran.stdout}`);
    // JSON.stringify remembers 64 names, each in the slot that bits 4 to 9 of its address choose.
    return addresses.map((address) => Number((address >> 4n) & 63n));
  };
  const drawn = Array.from({ length: placements }, (_, placement) => {
    const [one, other] = sources.map((source, side) => slotsOf(source, side, placement, shared));
    assert.deepEqual(one, other, `placement ${String(placement)}`);
    return one ?? [];
  });
  const distances = drawn.map(([first = 0, last = 0]) => (last - first + 64) % 64);
  // Drawn, two may well be the same, and where the names start is up to the release of Node: 24.22.3 gives five first
  // slots to the eight placements.
  assert.ok(new Set(distances).size >= placements / 2, `distances ${distances.join(', ')}`);
  assert.ok(new Set(drawn.map(([first]) => first)).size >= placements / 2, `slots ${drawn.join(' | ')}`);
  // Without the names of both, the module alone decides: what the list is for.
  const [alone, longer] = sources.map((source, side) => slotsOf(source, side, 0, empty));
  assert.notDeepEqual(alone, longer);
});
