// The tests of the packages, bundled to run on any engine: each test file alone, its imports of Node's modules turned
// to the stand-ins beside this file, and the packages read from what they publish under dist/, whichever way a test
// imports them. The same bytes are then played by every engine, Node included.
//
// Nothing here lists a file. A test file is any `*.test.ts` of the folders whose code is for every engine (`FOLDERS`);
// what of it only Node can run is told when it runs, by the module of Node or the package it uses (stand-ins/needs.ts).
// A third-party package that imports a module of Node itself, as esbuild and jsdom do, is not bundled at all: a use of
// it needs Node.
import { build, type OnLoadResult, type OnResolveArgs, type Plugin } from 'esbuild-wasm';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isJsonObject, readRootManifest } from '../workspace.ts';

/** The code of the other folders, the tools of the repository, runs on Node alone. */
const FOLDERS = ['packages', 'examples', 'tests'];

const STAND_INS = fileURLToPath(new URL('stand-ins/', import.meta.url));
const MODULES: Readonly<Record<string, string>> = {
  'node:test': 'runner.ts',
  'node:assert/strict': 'assert.ts',
  'node:util': 'equality.ts',
  'node:events': 'events.ts',
  'node:fs': 'files.ts',
  'node:module': 'files.ts',
  'node:path': 'files.ts',
  'node:url': 'files.ts',
};
/** Where the files a test names are said to be: the folder of this copy of the repository would be in the bundles. */
const ROOT = '/yaltaan/';

/** The tests that show an engine takes the zone and the language it is given, played with the others. */
export const WITNESS = 'scripts/lib/engines/stand-ins/witness.ts';

const slashed = (file: string): string => file.split(path.sep).join('/');

/** The test files of `root` that are for every engine, in order. */
export function testFiles(root: string): readonly string[] {
  const args = ['ls-files', '--cached', '--others', '--exclude-standard', '--', ...FOLDERS];
  const listed = execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split('\n');
  return [...new Set(listed)].filter((file) => file.endsWith('.test.ts') && existsSync(path.join(root, file))).sort();
}

/** The statement that carries `text` in a bundle, as the file `name` of the repository (stand-ins/files.ts). */
const carrying = (name: string, text: string): string =>
  `carry(${JSON.stringify(ROOT + name)}, ${JSON.stringify(text)});`;

const isThirdParty = (file: string): boolean => /[\\/]node_modules[\\/]/.test(file);
const packageOf = (specifier: string): string => /^(?:@[^/]+\/)?[^/]+/.exec(specifier)![0];
const isOfNode = (each: { readonly path: string; readonly external?: boolean }): boolean =>
  each.external === true && isBuiltin(each.path);

/** The third-party packages `files` import that import a module of Node themselves, as Node would load them. */
async function packagesForNode(root: string, files: readonly string[]): Promise<ReadonlySet<string>> {
  const common = { absWorkingDir: root, bundle: true, format: 'esm', write: false, metafile: true } as const;
  const outdir = path.join(root, 'none');
  const named = await build({ ...common, logLevel: 'silent', entryPoints: [...files], outdir, packages: 'external' });
  const imports = Object.values(named.metafile.inputs).flatMap((input) => input.imports);
  const found = new Set(imports.filter(({ external }) => external).map((each) => each.path));
  const bare = [...found].filter((name) => !isBuiltin(name) && !name.startsWith('@yaltaan/'));
  const loaded = await build({ ...common, logLevel: 'silent', entryPoints: bare, outdir, platform: 'node' });
  const { inputs } = loaded.metafile;
  // A package that brings such a package in, as the one TypeScript 6.0 is wrapped in, is for Node as well.
  const forNode = new Set(Object.keys(inputs).filter((file) => inputs[file]!.imports.some(isOfNode)));
  for (let before = -1; before < forNode.size;) {
    before = forNode.size;
    for (const [file, { imports }] of Object.entries(inputs)) {
      if (imports.some((each) => forNode.has(each.path))) {
        forNode.add(file);
      }
    }
  }
  const packages = new Set([...forNode].map((file) => packageOf(file.split('node_modules/').at(-1)!)));
  return new Set(bare.map(packageOf).filter((name) => packages.has(name)));
}

/** The published module that `file`, a source of a package, is built to, if it is. */
function builtFrom(root: string, file: string): string | undefined {
  const relative = slashed(path.relative(root, file));
  const [, folder, module] = /^(packages\/[^/]+)\/src\/(.+)\.ts$/.exec(relative) ?? [];
  if (folder === undefined || module === undefined || module.endsWith('.test')) {
    return undefined;
  }
  const built = path.join(root, folder, 'dist', `${module}.js`);
  return existsSync(built) ? built : undefined;
}

/** The versions installed of what the root depends on: the judges name them. */
function manifests(root: string): string {
  const manifest = readRootManifest(root);
  const dependencies = manifest.ok && isJsonObject(manifest.value) ? manifest.value['devDependencies'] : undefined;
  return Object.keys(isJsonObject(dependencies) ? dependencies : {})
    .map((name) => {
      const { version } = JSON.parse(readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')) as {
        version: string;
      };
      return carrying(`node_modules/${name}/package.json`, JSON.stringify({ version }));
    })
    .join('\n');
}

/**
 * A source of the repository as every engine can load it: where it is, said the same on every machine; the files it
 * names, carried with it; and the globals only Node has, from their stand-ins. All on its first line, which leaves the
 * others where they are.
 */
function portable(root: string, file: string): OnLoadResult {
  const text = readFileSync(file, 'utf8');
  const url = `file://${ROOT}${slashed(path.relative(root, file))}`;
  const carried = [...text.matchAll(/new URL\(\s*'([^']+)',\s*import\.meta\.url\s*\)/g)]
    .map(([, relative]) => path.join(path.dirname(file), relative!))
    .filter((each) => existsSync(each) && statSync(each).isFile())
    .map((each) => carrying(slashed(path.relative(root, each)), readFileSync(each, 'utf8')));
  const globals = ['process', 'setImmediate'].filter((name) => new RegExp(`(?<![\\w.'"/])${name}\\b`).test(text));
  const from = (name: string): string => JSON.stringify(path.join(STAND_INS, name));
  const contents = [
    ...(carried.length === 0 ? [] : [`import { carry } from ${from('files.ts')}; ${carried.join(' ')}`]),
    ...(globals.length === 0 ? [] : [`import { ${globals.join(', ')} } from ${from('process.ts')};`]),
    text
      .replaceAll('import.meta.main', 'false')
      .replaceAll('import.meta.url', JSON.stringify(url))
      .replaceAll('import.meta.dirname', JSON.stringify(path.posix.dirname(url).slice('file://'.length))),
  ].join(' ');
  return { contents, loader: 'ts', resolveDir: path.dirname(file) };
}

function standIns(root: string, forNode: ReadonlySet<string>): Plugin {
  const carriedManifests = manifests(root);
  const isOurs = ({ importer }: OnResolveArgs): boolean => !isThirdParty(importer);
  const isStandIn = (file: string): boolean => file.startsWith(STAND_INS);
  return {
    name: 'stand-ins',
    setup({ onLoad, onResolve }) {
      onResolve({ filter: /^play:/ }, ({ path: name }) => ({ path: name.slice('play:'.length), namespace: 'play' }));
      onLoad({ filter: /./, namespace: 'play' }, ({ path: file }) => ({
        // The listeners are written down from the first one on, and the runner is there even if the file cannot load.
        contents: [
          ...['events.ts', 'runner.ts'].map((name) => `import ${JSON.stringify(path.join(STAND_INS, name))};`),
          `import 'manifests:';`,
          `import ${JSON.stringify(path.join(root, file))};`,
        ].join('\n'),
        resolveDir: root,
      }));
      onResolve({ filter: /^manifests:$/ }, ({ path: name }) => ({ path: name, namespace: 'manifests' }));
      onLoad({ filter: /./, namespace: 'manifests' }, () => ({
        contents: `import { carry } from ${JSON.stringify(path.join(STAND_INS, 'files.ts'))};\n${carriedManifests}`,
        resolveDir: root,
      }));
      onResolve({ filter: /^[^.]/ }, (args) => {
        if (args.kind === 'entry-point' || !isOurs(args) || path.isAbsolute(args.path) || args.path === 'manifests:') {
          return undefined;
        }
        if (args.path === '@yaltaan/testing/temporal') {
          return { path: path.join(STAND_INS, 'temporal.ts') };
        }
        return isBuiltin(args.path) || forNode.has(packageOf(args.path))
          ? { path: args.path, namespace: 'for-node' }
          : undefined;
      });
      onLoad({ filter: /./, namespace: 'for-node' }, ({ path: name }) => {
        const standIn = MODULES[name];
        const given = standIn === undefined ? '{}' : `require(${JSON.stringify(path.join(STAND_INS, standIn))})`;
        const needs = JSON.stringify(path.join(STAND_INS, 'needs.ts'));
        return {
          contents: `module.exports = require(${needs}).offer(${JSON.stringify(name)}, ${given});`,
          resolveDir: root,
        };
      });
      onResolve({ filter: /^\.{1,2}\// }, (args) => {
        const built = isOurs(args) ? builtFrom(root, path.join(args.resolveDir, args.path)) : undefined;
        return built === undefined ? undefined : { path: built };
      });
      onLoad({ filter: /\.ts$/ }, ({ path: file }) =>
        isThirdParty(file) || isStandIn(file) ? undefined : portable(root, file),
      );
    },
  };
}

/** Bundles each of `files` into `out`, under its own name with `.mjs` in place of `.ts`. */
export async function bundleTests(root: string, files: readonly string[], out: string): Promise<void> {
  await build({
    absWorkingDir: root,
    entryPoints: files.map((file) => ({ in: `play:${file}`, out: file.replace(/\.ts$/, '') })),
    outdir: out,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    format: 'esm',
    target: 'esnext',
    // As the sources write them: the parser of Deno refuses '\\uD800\\u{1F3FD}', half a pair and an escaped character.
    charset: 'utf8',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    // A module is loaded for what it does as well, as Node loads it: a test file gives its package nothing to import.
    ignoreAnnotations: true,
    // What React asks of the environment, which Deno does not let it read and a page does not have.
    define: { 'process.env.NODE_ENV': '"development"' },
    logLevel: 'silent',
    plugins: [standIns(root, await packagesForNode(root, files))],
  });
}
