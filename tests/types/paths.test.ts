import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test, { after } from 'node:test';
import { fc } from '@yaltaan/testing';
import { COMPILERS, findCompilers, type CompilerName } from '../../scripts/type-cost.ts';
import { repositoryRoot } from '../../scripts/lib/workspace.ts';
import { drawn, table } from './path-cases.ts';
import { disagreements, pathType, typeOf, writeProgram, type Case, type Options, type Program } from './paths.ts';

// The seed of the cases drawn: another one looks elsewhere, `PATHS_SEED=7 node --test tests/types/paths.test.ts`.
const seed = Number(process.env['PATHS_SEED'] ?? 1);
const DRAWN = 150;
const OPTIONS: readonly Options[] = ['exact', 'loose'];

const cases: readonly Case[] = table();
const more: readonly Case[] = fc.sample(drawn, { seed, numRuns: DRAWN });

const CACHE = path.join(repositoryRoot, 'node_modules', '.cache');
mkdirSync(CACHE, { recursive: true });
const work = mkdtempSync(path.join(CACHE, 'yaltaan-paths-'));
after(() => rmSync(work, { recursive: true, force: true }));

const { compilerOptions } = JSON.parse(readFileSync(path.join(repositoryRoot, 'tsconfig.base.json'), 'utf8')) as {
  readonly compilerOptions: object;
};

/** The errors of a compiler on a program, each with the line it is on. */
async function compile(
  name: string,
  compiler: CompilerName,
  options: Options,
  text: string,
): Promise<readonly { readonly line: number; readonly message: string }[]> {
  const folder = path.join(work, `${name}-${compiler}-${options}`);
  mkdirSync(folder);
  writeFileSync(path.join(folder, 'program.ts'), text);
  writeFileSync(
    path.join(folder, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        ...compilerOptions,
        exactOptionalPropertyTypes: options === 'exact',
        noUnusedLocals: false,
        noUnusedParameters: false,
        noEmit: true,
        allowImportingTsExtensions: true,
        rewriteRelativeImportExtensions: false,
      },
      files: ['program.ts', path.join(repositoryRoot, 'packages/core/platform.d.ts')],
    }),
  );
  const { bin } = findCompilers().find((one) => one.name === compiler)!;
  const [output, ended] = await new Promise<[string, boolean]>((resolve) => {
    execFile(
      process.execPath,
      [bin, '-p', folder, '--pretty', 'false'],
      { maxBuffer: 2 ** 28 },
      (error, stdout, stderr) => resolve([stdout + stderr, error === null]),
    );
  });
  const errors = output
    .split('\n')
    .filter((line) => line.includes('error TS'))
    .map((message) => ({ line: Number(/program\.ts\((\d+),/.exec(message)?.[1] ?? 0), message }));
  // It fails with an error on a line, or it passes: a compiler that did neither has checked nothing.
  assert.equal(ended, errors.length === 0, `${compiler}, ${options}: the compiler did not run to its end\n${output}`);
  return errors;
}

function report(errors: Awaited<ReturnType<typeof compile>>, { text, about }: Program): string {
  const lines = text.split('\n');
  return errors
    .slice(0, 5)
    .map(({ line, message }) => `${about.get(line) ?? 'not a case'}\n  ${lines[line - 1]?.slice(0, 400)}\n  ${message}`)
    .join('\n');
}

for (const options of OPTIONS) {
  test(`the rule says what get, has, set and update do, ${options}`, () => {
    for (const one of [...cases, ...more]) {
      const found = disagreements(one, options);
      assert.deepEqual(found.slice(0, 3), [], `${pathType(one.path)} in ${typeOf(one.model)}`);
    }
  });
}

// TypeScript 7 checks the whole table under both options; 6.0, three times slower, one half of it under each.
const SHARES = [
  { compiler: 'ts7', options: 'exact', of: () => true },
  { compiler: 'ts7', options: 'loose', of: () => true },
  { compiler: 'ts6', options: 'exact', of: (at: number) => at % 2 === 0 },
  { compiler: 'ts6', options: 'loose', of: (at: number) => at % 2 === 1 },
] as const;

test('the types say what the rule says', { concurrency: true }, async (context) => {
  await Promise.all(
    SHARES.map(({ compiler, options, of }) =>
      context.test(`${compiler}, ${options}`, async (inner) => {
        const program = writeProgram(
          [...cases.filter((_, at) => of(at)), ...more],
          options,
          path.join(repositoryRoot, 'packages/core/src'),
        );
        const { accepted, refused } = program.probes;
        assert.ok(accepted > 1000 && refused > 500, `${accepted} lines to accept, ${refused} to refuse`);
        inner.diagnostic(`${accepted} lines accepted, ${refused} refused`);
        const errors = await compile('whole', compiler, options, program.text);
        assert.equal(errors.length, 0, report(errors, program));
      }),
    ),
  );
});

test('a program that says the contrary of the rule has an error on each of its lines', async () => {
  const program = writeProgram(
    cases.filter((_, at) => at % 97 === 0),
    'exact',
    path.join(repositoryRoot, 'packages/core/src'),
  );
  const expected = new Set<number>();
  const contrary: string[] = [];
  for (const [at, code] of program.text.split('\n').entries()) {
    if (code === '// @ts-expect-error') {
      // What the rule refuses is then an error by itself.
      expected.add(contrary.length + 1);
      continue;
    }
    if (program.about.has(at + 1) && !expected.has(contrary.length + 1)) {
      if (code.startsWith('taking<[')) {
        // One answer of the line at a time, the last one here.
        expected.add(contrary.length + 1);
        contrary.push(code.replace(/(true|false)\]\);$/, (_, answer: string) => `${answer !== 'true'}]);`));
        continue;
      }
      if (/^(get|has|remove|set|update|taking|export)\b/.test(code)) {
        contrary.push('// @ts-expect-error');
        expected.add(contrary.length);
      }
    }
    contrary.push(code);
  }
  assert.ok(expected.size > 40, `${expected.size} lines`);
  const seen = new Set((await compile('contrary', COMPILERS[0], 'exact', contrary.join('\n'))).map(({ line }) => line));
  assert.deepEqual(
    [...expected].filter((line) => !seen.has(line)).map((line) => contrary[line - 1]),
    [],
  );
});
