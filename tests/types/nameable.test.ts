// Whether an application can export what a package gives it, its type inferred, from a project that emits declarations:
// `export const readOrder = (input: unknown) => decode(order, input);`. The compiler must then write the type down by
// a name the project can import. A package manager that lays out only what a project declares, as pnpm does, leaves the
// packages behind it out of reach: each entry names itself what its own functions give (ADR 0135).
//
// Each entry is probed alone from a project laid out so, where its package alone is declared, by both compilers: the
// result of every function, then, of these results and of every type the entry exports, each member and each
// alternative of a union, which a test such as `result.ok` leaves. The probes come from the declarations, not from a
// list, and what they ask an entry to name is a type it exports, hence probed in its turn. Not seen: what a type
// argument other than `any` would name; the members behind `~`, which are of no contract but `~standard`.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  cpSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type { PublicExport } from '../../scripts/lib/contract-tags.ts';
import { readDeclarations } from '../../scripts/lib/declarations.ts';
import { repositoryRoot } from '../../scripts/lib/workspace.ts';
import { findCompilers } from '../../scripts/type-cost.ts';

interface Manifest {
  readonly name: string;
  readonly exports: Readonly<Record<string, { readonly types: string } | string>>;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
}

const OPTIONS = '--ignoreConfig --strict --skipLibCheck --module nodenext --target es2023 --lib es2023,dom'.split(' ');

/** A member the compiler wrote, a key a line: a name, or a quoted key but those behind `~`, `~standard` aside. */
const MEMBER = /^ {4}(?:readonly )?(\w+|["'](?:~standard|[^~"'][^"']*)["'])\??: /gm;

/** Gives the alternatives of a union one by one, which the compiler must then name, whatever names the union. */
const EACH = 'declare const each: <T>(one: T) => T extends unknown ? [T] : never;\n';

function link(target: string, at: string): void {
  mkdirSync(path.dirname(at), { recursive: true });
  symlinkSync(target, at, 'junction');
}

/** How many type parameters a declaration asks for: the commas at the first level of its list. */
function arity(declaration: string): number {
  const list = /^export (?:declare )?(?:interface|type|class) \w+</.exec(declaration);
  if (list === null) {
    return 0;
  }
  let [depth, count] = [1, 1];
  for (const token of declaration.slice(list[0].length).matchAll(/=>|[<>(){}[\],]/g)) {
    depth += '<({['.includes(token[0]) ? 1 : '>)}]'.includes(token[0]) ? -1 : 0;
    if (depth === 0) {
      break;
    }
    count += depth === 1 && token[0] === ',' ? 1 : 0;
  }
  return count;
}

/** The errors of a compiler that writes the declarations of `files` to the folder `out` of `project`. */
function compile(bin: string, project: string, out: string, files: readonly string[]): Promise<readonly string[]> {
  const args = [bin, ...OPTIONS, '--declaration', '--emitDeclarationOnly', '--outDir', out, ...files];
  return new Promise((resolve) => {
    execFile(process.execPath, args, { cwd: project, maxBuffer: 2 ** 28 }, (error, stdout, stderr) => {
      const errors = stdout.split('\n').filter((line) => line.includes('error TS'));
      const stopped = (error === null) !== (errors.length === 0);
      resolve(stopped ? [`the compiler did not run to its end\n${stdout}${stderr}`] : errors);
    });
  });
}

/** What is probed of one entry: the types, by a name of their own, and the functions that give some of them. */
interface Probe {
  readonly file: string;
  /** The import of the entry, then an alias for each type. */
  readonly head: string;
  /** The folder of its declarations: each entry is compiled alone, another could lend it a name. */
  readonly out: string;
  readonly subjects: readonly string[];
  readonly functions: readonly string[];
}

/** The probe of the entry `specifier`, read in its declarations. */
function probeOf(specifier: string, given: readonly PublicExport[]): Probe {
  const functions = given.filter(({ kind }) => kind === 'callable').map((one) => one.name);
  const aliases = [
    ...functions.map((one) => [`${one}_`, `Awaited<ReturnType<typeof it.${one}>>`] as const),
    ...given
      .filter(({ value }) => !value)
      .map(({ name, declarations }) => [name, arity(declarations[0] ?? '')] as const)
      .map(([name, count]) => [name, `it.${name}${count === 0 ? '' : `<${Array(count).fill('any')}>`}`] as const),
  ];
  const out = specifier.replaceAll('/', '-').slice(1);
  return {
    file: `${out}.mts`,
    out,
    head: `import * as it from '${specifier}';\n${aliases.map(([one, type]) => `type ${one} = ${type};\n`).join('')}`,
    subjects: aliases.map(([one]) => one),
    functions,
  };
}

/** The members of the subjects of each probe, `[subject, member]`: the compiler writes a mapped type a key a line. */
async function membersOf(
  bin: string,
  project: string,
  probes: readonly Probe[],
): Promise<(readonly [string, string])[][]> {
  const keys = `type Keys<T> = [T] extends [object]
  ? [T] extends [readonly unknown[] | ((...a: never) => unknown)] ? never : Extract<keyof T, string>
  : never;\n`;
  for (const { file, head, subjects } of probes) {
    const asked = subjects.map((one) => `export const ${one}$ = (x: { [K in Keys<${one}>]: 0 }) => ({ ...x });\n`);
    writeFileSync(path.join(project, `keys-${file}`), head + keys + asked.join(''));
  }
  const files = probes.map(({ file }) => `keys-${file}`);
  assert.deepEqual(await compile(bin, project, '.', files), []);
  return files.map((file) => {
    const written = readFileSync(path.join(project, file.replace('.mts', '.d.mts')), 'utf8');
    return [...written.matchAll(/^export declare const (\w+)\$: .*=> \{\n([^}]*)\};/gm)].flatMap(([, one, body]) =>
      [...body!.matchAll(MEMBER)].map(([, key]) => [one!, key!] as const),
    );
  });
}

test('an application names what each entry gives it, the package of this entry alone declared', async () => {
  const compilers = findCompilers();
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaltaan-nameable-')));
  try {
    const installed = (name: string): string => realpathSync(path.join(repositoryRoot, 'node_modules', name));
    const placed = (name: string): string =>
      path.join(work, 'node_modules/.pnpm', name.replace('/', '+'), 'node_modules', name);
    const packages = globSync('packages/*/package.json', { cwd: repositoryRoot })
      .map((file) => path.join(repositoryRoot, path.dirname(file)))
      .map((folder) => ({
        folder,
        ...(JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8')) as Manifest),
      }))
      // The package of the tests is not published: its entries are sources.
      .filter((one) => Object.values(one.exports).some((target) => typeof target !== 'string'));
    for (const { folder, name, dependencies, peerDependencies } of packages) {
      cpSync(path.join(folder, 'dist'), path.join(placed(name), 'dist'), { recursive: true });
      cpSync(path.join(folder, 'package.json'), path.join(placed(name), 'package.json'));
      const beside = path.join(placed(name), '../..');
      Object.keys(dependencies ?? {}).forEach((own) => link(placed(own), path.join(beside, own)));
      Object.keys(peerDependencies ?? {}).forEach((peer) => link(installed(peer), path.join(beside, peer)));
    }
    const judged = await Promise.all(
      packages.map(async ({ folder, name, exports, peerDependencies = {} }) => {
        const project = path.join(work, 'projects', name);
        link(placed(name), path.join(project, 'node_modules', name));
        Object.keys(peerDependencies).forEach((peer) =>
          link(installed(peer), path.join(project, 'node_modules', peer)),
        );
        const dependencies = { [name]: '*', ...peerDependencies };
        writeFileSync(path.join(project, 'package.json'), JSON.stringify({ type: 'module', dependencies }));
        const entries = Object.entries(exports).flatMap(([subpath, target]) =>
          typeof target === 'string' ? [] : [[name + subpath.slice(1), path.join(folder, target.types)] as const],
        );
        const read = readDeclarations(entries.map(([, file]) => file));
        assert.ok(read.ok, read.ok ? '' : read.problem);
        const probes = entries.map(([specifier, file]) => probeOf(specifier, read.modules.get(file)!));
        const members = await membersOf(compilers[0]!.bin, project, probes);
        for (const [index, probe] of probes.entries()) {
          const calls = probe.functions.map((one) => [one, `(...a: Parameters<typeof it.${one}>) => it.${one}(...a)`]);
          const opened = probe.subjects.map((one) => [`${one}_each`, `(x: ${one}) => each(x)`]);
          const reads = members[index]!.map(([one, key]) => [
            `${one}_${key.replaceAll(/\W/g, '')}`,
            `(x: ${one}) => x${/^\w/.test(key) ? `.${key}` : `[${key}]`}`,
          ]);
          const constants = [...calls, ...opened, ...reads].map(([one, code]) => `export const ${one}$ = ${code};\n`);
          writeFileSync(path.join(project, probe.file), probe.head + EACH + constants.join(''));
        }
        const errors = await Promise.all(
          compilers.flatMap(({ bin, name: on }) =>
            probes.map(({ file, out }) => compile(bin, project, `${on}/${out}`, [file])),
          ),
        );
        return { count: members.flat().length, errors: errors.flat() };
      }),
    );
    assert.deepEqual(
      judged.flatMap(({ errors }) => errors),
      [],
    );
    const count = judged.reduce((sum, one) => sum + one.count, 0);
    assert.ok(count > 400, `${count} members were read: the compiler no longer writes them as they are looked for`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
