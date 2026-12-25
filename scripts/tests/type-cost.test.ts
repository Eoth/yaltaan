import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { valgrindVersion } from '../lib/perf-count.ts';
import { generateProject } from '../lib/type-project.ts';
import { repositoryRoot } from '../lib/workspace.ts';
import {
  BASELINE_FILE,
  CEILING_FILE,
  COMPILERS,
  FIXTURE_FILES,
  MODEL_FILE,
  OPTION_SETS,
  USAGE_DIR,
  WORK_DIR,
  checkCeilings,
  checkWithTs6,
  checkWorks,
  configOf,
  describeChanges,
  findCompilers,
  formatBaseline,
  parseBaseline,
  parseCeilings,
  parseDiagnostics,
  runTypeCost,
  workOf,
  writeProject,
  type CountRow,
  type TypeCostReport,
  COUNTED_FILES,
} from '../type-cost.ts';

const temporaryRoots: string[] = [];
after(() => {
  for (const root of temporaryRoots) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const CEILING_HEADER = '# ceilings\nusage\tmeasure\tceiling\tbasis\n';

/** A fixture root holding the repository's shared model and the given files. */
function fixtureRoot(files: Readonly<Record<string, string>>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-type-cost-'));
  temporaryRoots.push(root);
  const all = { [MODEL_FILE]: fs.readFileSync(path.join(repositoryRoot, MODEL_FILE), 'utf8'), ...files };
  for (const [relative, content] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    fs.writeFileSync(path.join(root, relative), content);
  }
  return root;
}

// A type of paths through a model, recursive to the depth given: the shape of `Path<T>`.
function pathsUsage(prefix: string, depth: number | undefined): string {
  const bounded = depth !== undefined;
  const recurse = (type: string): string => `${prefix}Paths<${type}${bounded ? `, ${prefix}Prev[D]` : ''}>`;
  return [
    "import type { Model } from '../model.ts';",
    '',
    `type ${prefix}Prev = [never, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];`,
    `type ${prefix}Paths<T${bounded ? `, D extends number = ${depth}` : ''}> = ` +
      `${bounded ? '[D] extends [never] ? never : ' : ''}` +
      `T extends readonly (infer E)[] ? \`\${number}\` | \`\${number}.\${${recurse('E')}}\` : T extends object ` +
      `? { [K in keyof T & string]-?: K | \`\${K}.\${${recurse('NonNullable<T[K]>')}}\` }[keyof T & string] : never;`,
    `export const ${prefix.toLowerCase()}: readonly ${prefix}Paths<Model>[] = ` +
      "['customer.address.city', 'lines.0.sku'];",
    '',
  ].join('\n');
}

test('the figures of an --extendedDiagnostics output are read from both compilers', () => {
  const ts7 = 'Files:             2076\nInstantiations: 1779120\nMemory used:    315145K\nCheck time:     0.419s\n';
  const ts6 =
    'Instantiations:            1596054\nMemory used:               595425K\nCheck time:                  2.49s\n';
  assert.deepEqual(parseDiagnostics(ts7), { instantiations: 1779120, checkTime: 0.419, memory: 315145 });
  assert.deepEqual(parseDiagnostics(ts6), { instantiations: 1596054, checkTime: 2.49, memory: 595425 });
  assert.equal(parseDiagnostics('Instantiations: 12\nCheck time: 0.1s\n'), undefined);
});

test('the work of a file is what two sizes of a project differ by, judged by the ceiling of its usage', () => {
  // A fixed part, however large, stays out of it.
  assert.equal(workOf([1_000_300, 1_000_900], [10, 30]), 30);
  for (const counts of [
    [0, 0],
    [0, 600],
    [900, 900],
    [900, 300],
  ] as const) {
    assert.throws(() => workOf(counts, [10, 30]), /the compiler was not counted/, counts.join());
  }
  const works = [
    { usage: 'path', instructions: 12e6, files: 7.83 },
    { usage: 'form', instructions: 9e6, files: 6.04 },
  ];
  const ceilings = new Map([
    ['path work', 7.8],
    ['form work', 6.1],
    ['path ts7', 1],
  ]);
  assert.deepEqual(checkWorks(ceilings, works), [
    'a file with path costs ts7 7.83 files of the reference project, over its ceiling of 7.8',
  ]);
  assert.deepEqual(checkWorks(new Map([['path work', 8]]), works), [
    `usage form has no ceiling of work in ${CEILING_FILE}`,
  ]);
});

test('the baseline is written in a fixed order, read back, and compared row by row', () => {
  const rows: CountRow[] = [
    { subject: 'reference', compiler: 'ts7', options: 'exact', instantiations: 100 },
    { subject: 'reference', compiler: 'ts6', options: 'loose', instantiations: 90 },
  ];
  const text = formatBaseline(rows);
  assert.ok(
    text.endsWith(
      'subject\tcompiler\toptions\tinstantiations\nreference\tts7\texact\t100\nreference\tts6\tloose\t90\n',
    ),
  );
  const recorded = parseBaseline(text);
  assert.deepEqual(
    [...recorded],
    [
      ['reference ts7 exact', 100],
      ['reference ts6 loose', 90],
    ],
  );
  assert.deepEqual(describeChanges(recorded, rows), []);
  const moved = [
    { ...rows[0]!, instantiations: 120 },
    { ...rows[1]!, subject: 'fixture' },
  ];
  assert.deepEqual(describeChanges(recorded, moved), [
    'reference ts7 exact: 100 -> 120 (+20)',
    'fixture ts6 loose: new, 90 instantiations',
    'reference ts6 loose: removed',
  ]);
});

test('ceilings are one per usage and measure, with a basis', () => {
  const parsed = parseCeilings(
    `${CEILING_HEADER}path\tts7\t5000\tmeasured\npath\tts6\t4800\tmeasured\npath\twork\t8.7\tmeasured\n`,
  );
  assert.deepEqual(parsed, {
    ceilings: new Map([
      ['path ts7', 5000],
      ['path ts6', 4800],
      ['path work', 8.7],
    ]),
    problems: [],
  });
  for (const line of [
    'path\tts5\t1\tx',
    'path\tts7\t0\tx',
    'path\tts7\t1.5\tx',
    'path\twork\t8\tx',
    'path\tts7\t10',
    'path\tts7\t10\tx\textra',
  ]) {
    assert.equal(parseCeilings(`${CEILING_HEADER}${line}\n`).problems.length, 1, line);
  }
  const twice = parseCeilings(`${CEILING_HEADER}path\tts7\t1\tx\npath\tts7\t2\tx\n`);
  assert.deepEqual(twice.problems, [`${CEILING_FILE}:4: a second ceiling for path ts7`]);
});

test('a usage is judged by what it adds to the fixture, under every compiler and option set', () => {
  const rows: CountRow[] = [];
  for (const compiler of ['ts7', 'ts6'] as const) {
    for (const options of ['exact', 'loose'] as const) {
      rows.push({ subject: 'fixture', compiler, options, instantiations: 100 });
      rows.push({ subject: 'usage/path', compiler, options, instantiations: options === 'loose' ? 700 : 600 });
    }
  }
  const ceilings = new Map([
    ['path ts7', 600],
    ['path ts6', 500],
    ['schema ts7', 10],
  ]);
  const verdict = checkCeilings(ceilings, ['path'], rows);
  assert.deepEqual(verdict.problems, ['usage path adds 600 instantiations under ts6 (loose), over its ceiling of 500']);
  assert.deepEqual(verdict.awaiting, ['schema']);
  assert.deepEqual(checkCeilings(new Map(), ['path'], rows).problems, [
    `usage path has no ceiling under ts7 in ${CEILING_FILE}`,
    `usage path has no ceiling under ts6 in ${CEILING_FILE}`,
  ]);
});

test('the two compilers are TypeScript 7 and 6.0, found from the repository', () => {
  const compilers = findCompilers();
  assert.deepEqual(
    compilers.map((compiler) => [compiler.name, compiler.version.split('.')[0]]),
    [
      ['ts7', '7'],
      ['ts6', '6'],
    ],
  );
});

test('one TypeScript 6.0 for several projects counts what tsc6 counts for each alone', async () => {
  const work = path.join(repositoryRoot, WORK_DIR);
  fs.mkdirSync(work, { recursive: true });
  const dir = fs.mkdtempSync(path.join(work, 'alone-'));
  temporaryRoots.push(dir);
  const model = fs.readFileSync(path.join(repositoryRoot, MODEL_FILE), 'utf8');
  const usage = (name: string): { name: string; source: string } => ({
    name,
    source: fs.readFileSync(path.join(repositoryRoot, USAGE_DIR, `${name}.ts`), 'utf8'),
  });
  const configs = [[], [usage('path')], [usage('form-array')]].map((usages, index) => {
    const project = path.join(dir, String(index));
    writeProject(project, generateProject(3, model, usages));
    return configOf(project, 'exact');
  });
  const { bin } = findCompilers().find((compiler) => compiler.name === 'ts6')!;
  const alone = configs.map((config) => {
    const { stdout } = spawnSync(process.execPath, [bin, '-p', config, '--extendedDiagnostics'], { encoding: 'utf8' });
    return parseDiagnostics(stdout)?.instantiations;
  });
  const together = await checkWithTs6(configs);
  assert.deepEqual(
    together.map((checked) => (typeof checked === 'string' ? checked : checked.instantiations)),
    alone,
  );
  assert.ok(alone[0]! > 0 && alone[1]! > alone[0]! && alone[2]! > alone[1]!, String(alone));
});

test('a cost that shows on the fourth model above only is counted, in the smallest project of a work', async () => {
  const work = path.join(repositoryRoot, WORK_DIR);
  fs.mkdirSync(work, { recursive: true });
  const dir = fs.mkdtempSync(path.join(work, 'above-'));
  temporaryRoots.push(dir);
  const model = fs.readFileSync(path.join(repositoryRoot, MODEL_FILE), 'utf8');
  const usage = (depth: number) => ({
    name: 'above',
    source: [
      "import type { Model } from '../model.ts';",
      'type Above<M> = M extends { readonly parent?: infer P } ? NonNullable<P> : never;',
      "type Kind = Above<Above<Above<Above<Model>>>>['kind'];",
      'type Times<K, N, T extends unknown[] = []> =',
      "  [K] extends [never] ? 0 : T['length'] extends N ? 1 : Times<K, N, [...T, K]>;",
      `export const above = (given: Times<Kind, ${depth}>): 0 | 1 => given;`,
    ].join('\n'),
  });
  const [, largest] = COUNTED_FILES.usage;
  const configs = [1, 40].map((depth) => {
    const project = path.join(dir, String(depth));
    writeProject(project, generateProject(largest, model, [usage(depth)]));
    return configOf(project, 'exact');
  });
  const [shallow, deep] = (await checkWithTs6(configs)).map((checked) => {
    assert.ok(typeof checked !== 'string', String(checked));
    return checked.instantiations;
  });
  assert.ok(deep! > shallow! + 24 * 39, `${shallow} to ${deep}: 24 files have a fourth model above`);
});

test('too deep a recursion fails its ceiling, an unbounded one fails the check, under both compilers', async () => {
  const root = fixtureRoot({
    [`${USAGE_DIR}/bounded.ts`]: pathsUsage('Bounded', 4),
    [`${USAGE_DIR}/deep.ts`]: pathsUsage('Deep', 9),
    [`${USAGE_DIR}/unbounded.ts`]: pathsUsage('Unbounded', undefined),
    [CEILING_FILE]: `${CEILING_HEADER}${['bounded', 'deep', 'unbounded']
      .flatMap((usage) => ['ts7', 'ts6'].map((compiler) => `${usage}\t${compiler}\t6000\ttest`))
      .join('\n')}\n`,
  });
  const report = await runTypeCost(root, { referenceFiles: 10, fixtureFiles: 3, works: false });
  const problems = report.problems.join('\n');
  for (const compiler of ['ts7', 'ts6']) {
    for (const options of ['exact', 'loose']) {
      assert.match(
        problems,
        new RegExp(
          `usage deep adds [0-9]+ instantiations under ${compiler} \\(${options}\\), over its ceiling of 6000`,
        ),
      );
      assert.match(
        problems,
        new RegExp(
          `usage/unbounded under ${compiler} [0-9.]+ \\(${options}\\): the compiler exited with [12]: ` +
            'm0\\.ts\\([0-9]+,[0-9]+\\): error TS2615',
        ),
      );
    }
  }
  assert.ok(!problems.includes('usage bounded adds'), problems);
  assert.match(problems, /docs\/type-cost-baseline\.tsv differs from this measurement/);
  assert.ok(
    report.changes.includes(
      'usage/bounded ts6 loose: new, ' +
        String(
          report.rows.find(
            (row) => row.subject === 'usage/bounded' && row.compiler === 'ts6' && row.options === 'loose',
          )?.instantiations,
        ) +
        ' instantiations',
    ),
  );
  assert.equal(report.written, false);
  assert.deepEqual(fs.readdirSync(path.join(root, WORK_DIR)), [], 'the projects are removed');
});

// A fixture root where the schemas resolve to the declarations this build published, changed by `change`.
function schemaRoot(change: (declarations: string) => string): string {
  const published = path.join(repositoryRoot, 'packages', 'schema', 'dist', 'index.d.ts');
  const original = fs.readFileSync(published, 'utf8');
  const changed = change(original);
  const root = fixtureRoot({
    [`${USAGE_DIR}/schema-object.ts`]: fs.readFileSync(
      path.join(repositoryRoot, USAGE_DIR, 'schema-object.ts'),
      'utf8',
    ),
    [CEILING_FILE]: fs.readFileSync(path.join(repositoryRoot, CEILING_FILE), 'utf8'),
    'node_modules/@yaltaan/schema/package.json': JSON.stringify({
      name: '@yaltaan/schema',
      type: 'module',
      exports: { '.': { types: './index.d.ts' } },
    }),
    'node_modules/@yaltaan/schema/index.d.ts': changed,
  });
  fs.symlinkSync(path.join(repositoryRoot, 'packages', 'core'), path.join(root, 'node_modules', '@yaltaan', 'core'));
  return root;
}

const schemaOptions = { referenceFiles: 10, fixtureFiles: FIXTURE_FILES, works: false };

function usageCount(report: TypeCostReport, compiler: string): number | undefined {
  const count = (subject: string): number | undefined =>
    report.rows.find((row) => row.subject === subject && row.compiler === compiler && row.options === 'exact')
      ?.instantiations;
  const used = count('usage/schema-object');
  const base = count('fixture');
  return used === undefined || base === undefined ? undefined : used - base;
}

test('the schema usage moves a count when its inference loses a type, and passes its ceiling when deep', async () => {
  const recorded = parseBaseline(fs.readFileSync(path.join(repositoryRoot, BASELINE_FILE), 'utf8'));
  const intact = await runTypeCost(
    schemaRoot((text) => text),
    schemaOptions,
  );
  assert.deepEqual(
    intact.problems.filter((problem) => problem.startsWith('usage') || problem.includes('exited')),
    [],
  );
  for (const compiler of COMPILERS) {
    for (const options of OPTION_SETS) {
      const row = intact.rows.find(
        (entry) => entry.subject === 'usage/schema-object' && entry.compiler === compiler && entry.options === options,
      );
      assert.equal(row?.instantiations, recorded.get(`usage/schema-object ${compiler} ${options}`), 'as recorded');
    }
  }

  const flat = 'type Flatten<T> = {\n    [K in keyof T]: T[K];\n} & {};';
  const withoutFlatten = await runTypeCost(
    schemaRoot((text) => {
      assert.ok(text.includes(flat), 'the declaration to change is still there');
      return text.replace(flat, 'type Flatten<T> = T;');
    }),
    schemaOptions,
  );
  const inference =
    "export type InferOutput<S extends StandardSchema> = NonNullable<S['~standard']['types']>['output'];";
  const recursive = await runTypeCost(
    schemaRoot((text) => {
      assert.ok(text.includes(inference), 'the declaration to change is still there');
      return text.replace(
        inference,
        'type Deep<T, D extends number = 6> = D extends 0 ? T : T extends object ' +
          '? { [K in keyof T]: Deep<T[K], [0, 0, 1, 2, 3, 4, 5][D]> } : T;\n' +
          "export type InferOutput<S extends StandardSchema> = Deep<NonNullable<S['~standard']['types']>['output']>;",
      );
    }),
    schemaOptions,
  );
  for (const compiler of COMPILERS) {
    const count = usageCount(intact, compiler);
    assert.ok(count !== undefined);
    assert.ok((usageCount(withoutFlatten, compiler) ?? count) < count, `${compiler}: fewer without Flatten`);
    assert.match(recursive.problems.join('\n'), new RegExp(`usage schema-object adds [0-9]+ .* under ${compiler} `));
  }
  // The schema an engine reads: a usage that left out `withMessages` stayed green when its type grew.
  const signature =
    'export declare function withMessages<S extends Schema<unknown, unknown>>(schema: S, format: IssueFormatter): S;';
  const worded = await runTypeCost(
    schemaRoot((text) => {
      assert.ok(text.includes(signature), 'the declaration to change is still there');
      return text.replace(
        signature,
        'type Wrapped<T> = { readonly [K in keyof T]: T[K] };\n' +
          signature.replace('format: IssueFormatter): S;', 'format: IssueFormatter): Wrapped<S> & S;'),
      );
    }),
    schemaOptions,
  );
  for (const compiler of COMPILERS) {
    assert.notEqual(usageCount(worded, compiler), usageCount(intact, compiler), `${compiler}: withMessages is counted`);
  }
  const moved = describeChanges(recorded, withoutFlatten.rows);
  for (const compiler of COMPILERS) {
    assert.ok(
      moved.some((change) => new RegExp(`^usage/schema-object ${compiler} exact: [0-9]+ -> [0-9]+ \\(-`).test(change)),
      `the baseline sees the count move under ${compiler}`,
    );
  }
});

test('two runs count the same instantiations: the first records them, the second finds nothing changed', async () => {
  const root = fixtureRoot({ [CEILING_FILE]: CEILING_HEADER });
  const first = await runTypeCost(root, { referenceFiles: 10, compilers: ['ts7'], update: true, works: false });
  assert.deepEqual(first.problems, []);
  assert.equal(first.written, true);
  assert.deepEqual(
    first.rows.map((row) => `${row.subject} ${row.compiler} ${row.options}`),
    ['reference ts7 exact', 'reference ts7 loose'],
  );
  const second = await runTypeCost(root, { referenceFiles: 10, compilers: ['ts7'], works: false });
  assert.deepEqual(second.problems, []);
  assert.deepEqual(second.rows, first.rows);
  assert.deepEqual(second.changes, []);
});

const withoutValgrind = valgrindVersion() === undefined ? 'valgrind is not installed' : false;

test(
  'eighty overloads move no instantiation count, and take the work over its ceiling',
  { skip: withoutValgrind },
  async () => {
    const signature = 'export declare function string(options?: StringOptions): Schema<string>;';
    const measured = async (overloads: number): Promise<TypeCostReport> =>
      await runTypeCost(
        schemaRoot((text) => {
          assert.ok(text.includes(signature), 'the declaration to change is still there');
          const added = Array.from(
            { length: overloads },
            (_, index) =>
              `export declare function string(options: { readonly only${index}: ${index} }): Schema<string>;`,
          );
          return text.replace(signature, [...added, signature].join('\n'));
        }),
        { referenceFiles: 10, compilers: ['ts7'] },
      );
    const [intact, slower] = [await measured(0), await measured(80)];
    assert.equal(usageCount(slower, 'ts7'), usageCount(intact, 'ts7'));
    const ofWork = ({ problems }: TypeCostReport): string[] =>
      problems.filter((problem) => problem.includes('costs ts7'));
    assert.deepEqual(ofWork(intact), []);
    assert.match(
      ofWork(slower).join('\n'),
      /^a file with schema-object costs ts7 [0-9.]+ files of the reference project/,
    );
    // A project with a usage in every file is checked once, for its instantiations.
    assert.deepEqual(
      intact.rows.filter((row) => row.subject === 'reference+schema-object').map((row) => row.options),
      ['exact'],
    );
  },
);
