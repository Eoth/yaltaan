// Bundles one import scenario as an application build would, once with esbuild and once with Rollup, and lists the
// files that put code into each output. Both bundlers run as WebAssembly: the same bytes run on every machine, so the
// output does not depend on the operating system.
//
// Rollup's output is minified by esbuild with the settings of the esbuild bundle: the Rollup column measures Rollup's
// tree-shaking, not a second minifier.
import { rollup, type Plugin } from '@rollup/wasm-node';
import { build, transform, type Plugin as EsbuildPlugin } from 'esbuild-wasm';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { PackageIndex, relativePosix } from './packages.ts';

export type BundlerName = 'esbuild' | 'rollup';

export const BUNDLERS: readonly BundlerName[] = ['esbuild', 'rollup'];

export interface Bundle {
  readonly bundler: BundlerName;
  /** The minified output. */
  readonly code: string;
  /** Files whose code ends up in the output, from the root, with forward slashes, sorted. */
  readonly modules: readonly string[];
  /** Every file the bundler read, in the same form: a file read but shaken out is not in `modules`. */
  readonly loaded: readonly string[];
}

export interface BundleRequest {
  /** Folder that paths are reported from, and where esbuild runs. */
  readonly root: string;
  /** Absolute path of the scenario's entry file. */
  readonly entry: string;
  /** Packages left out of the bundle, as an application leaves out its framework: imports of them stay imports. */
  readonly external: readonly string[];
  /**
   * Specifiers left out as written, their subpaths still bundled: the classic module of `@angular/forms`, which
   * `@angular/forms/signals` imports, so as to measure the second without the first. The scenarios leave none out so.
   */
  readonly externalExact?: readonly string[];
  readonly packages: PackageIndex;
  /**
   * Global names replaced by a constant before shaking, as an application's production build replaces them (Angular's
   * `ngDevMode`, for one): code that only runs in development then leaves the bundle. The scenarios set none.
   */
  readonly define?: Readonly<Record<string, string>>;
  /**
   * What an application's build makes of a module before the bundler reads it, `file` from the root with forward
   * slashes, as Angular's compiles templates; `undefined` leaves the module as it is. The scenarios change none.
   */
  readonly source?: (file: string, text: string) => string | undefined;
}

// Output settings shared by both bundlers. Each is written out, defaults included, so that a new esbuild release that
// changes a default changes no measurement.
const OUTPUT = { format: 'esm', target: 'esnext', minify: true, legalComments: 'eof', charset: 'ascii' } as const;

/**
 * Bundles the request with each bundler of `BUNDLERS`, in that order. Callers make one call at a time: esbuild-wasm
 * fails the calls that start while its first one is still running (it then reports an absolute working directory as
 * not absolute).
 */
export async function bundleScenario(request: BundleRequest): Promise<Bundle[]> {
  const esbuildBundle = await bundleWithEsbuild(request);
  return [esbuildBundle, await bundleWithRollup(request)];
}

/** The bare specifiers the entry file imports, each once, in the order of first appearance. */
export async function directImports(root: string, entry: string): Promise<string[]> {
  const result = await build({
    absWorkingDir: root,
    entryPoints: [entry],
    bundle: true,
    packages: 'external',
    write: false,
    metafile: true,
    logLevel: 'silent',
  });
  const input = result.metafile.inputs[relativePosix(root, entry)];
  if (input === undefined) {
    throw new Error(`esbuild did not report the imports of ${entry}`);
  }
  const local = input.imports.filter((item) => item.external !== true);
  if (local.length > 0) {
    throw new Error(`a scenario imports packages only, not ${local.map((item) => item.path).join(', ')}`);
  }
  return [...new Set(input.imports.map((item) => item.original ?? item.path))];
}

export async function bundleWithEsbuild(request: BundleRequest): Promise<Bundle> {
  const result = await build({
    ...OUTPUT,
    absWorkingDir: request.root,
    entryPoints: [request.entry],
    outfile: 'bundle.js',
    bundle: true,
    platform: 'browser',
    treeShaking: true,
    ...(request.define === undefined ? {} : { define: request.define }),
    external: request.external.flatMap((name) => [name, `${name}/*`]),
    plugins: [
      ...(request.externalExact === undefined ? [] : [leaveOutExactly(request.externalExact)]),
      ...(request.source === undefined ? [] : [changeSources(request.root, request.source)]),
    ],
    write: false,
    metafile: true,
    logLevel: 'silent',
  });
  const [file, ...others] = result.outputFiles;
  const outputs = Object.values(result.metafile.outputs);
  if (file === undefined || others.length > 0 || outputs.length !== 1 || outputs[0] === undefined) {
    throw new Error(`esbuild wrote ${result.outputFiles.length} files: a scenario is measured as one file`);
  }
  return {
    bundler: 'esbuild',
    code: file.text,
    modules: Object.entries(outputs[0].inputs)
      .filter(([, input]) => input.bytesInOutput > 0)
      .map(([input]) => input)
      .sort(),
    loaded: Object.keys(result.metafile.inputs).sort(),
  };
}

async function bundleWithRollup(request: BundleRequest): Promise<Bundle> {
  const { root, entry, external, externalExact = [], packages, define, source } = request;
  const unresolved: string[] = [];
  const bundle = await rollup({
    input: entry,
    external: (id) => externalExact.includes(id) || external.some((name) => id === name || id.startsWith(`${name}/`)),
    plugins: [
      resolvePackages(packages),
      ...(source === undefined
        ? []
        : [
            {
              name: 'size-report-source',
              transform: (text: string, id: string) => {
                const code = source(relativePosix(root, id), text);
                return code === undefined ? null : { code, map: null };
              },
            },
          ]),
      stripTypes(define),
    ],
    treeshake: { moduleSideEffects: (id, isExternal) => isExternal || packages.hasSideEffects(id) },
    // Rollup keeps an import it cannot resolve as an external one, with a mere warning: the bundle would look smaller.
    onLog: (_level, log) => {
      if (log.code === 'UNRESOLVED_IMPORT') {
        unresolved.push(log.message);
      }
    },
  });
  try {
    if (unresolved.length > 0) {
      throw new Error(`Rollup could not resolve: ${unresolved.join('; ')}`);
    }
    const { output } = await bundle.generate({ format: 'es' });
    const [chunk, ...others] = output;
    if (chunk === undefined || others.length > 0) {
      throw new Error(`Rollup wrote ${output.length} files: a scenario is measured as one file`);
    }
    const minified = await transform(chunk.code, { ...OUTPUT, loader: 'js' });
    const fromRoot = (id: string): string => relativePosix(root, path.resolve(id));
    return {
      bundler: 'rollup',
      code: minified.code,
      modules: Object.entries(chunk.modules)
        .filter(([, module]) => module.renderedLength > 0)
        .map(([id]) => fromRoot(id))
        .sort(),
      loaded: bundle.watchFiles.map(fromRoot).sort(),
    };
  } finally {
    await bundle.close();
  }
}

// Rollup reads JavaScript only: a TypeScript file of the repository, an application of examples/ measured whole, has
// its types taken out by esbuild first, as esbuild takes them out when it bundles the same file. With constants to
// define, every module goes through esbuild, which replaces them and folds the branches they decide, as esbuild does
// when it bundles: Rollup then shakes the same dead code out.
function stripTypes(define: BundleRequest['define']): Plugin {
  return {
    name: 'size-report-strip-types',
    async transform(code, id) {
      const typed = id.endsWith('.ts');
      if (!typed && define === undefined) {
        return null;
      }
      const options = define === undefined ? {} : { define, minifySyntax: true };
      return { code: (await transform(code, { loader: typed ? 'ts' : 'js', ...options })).code, map: null };
    },
  };
}

// esbuild leaves a package's subpaths out with the package: the specifiers to leave out alone are matched whole.
function leaveOutExactly(specifiers: readonly string[]): EsbuildPlugin {
  return {
    name: 'size-report-external-exact',
    setup(build) {
      const escaped = specifiers.map((specifier) => specifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      build.onResolve({ filter: new RegExp(`^(?:${escaped.join('|')})$`) }, ({ path: specifier }) => ({
        path: specifier,
        external: true,
      }));
    },
  };
}

// Gives esbuild each module as an application's build makes it, the modules it leaves alone read by esbuild itself.
function changeSources(root: string, source: NonNullable<BundleRequest['source']>): EsbuildPlugin {
  return {
    name: 'size-report-source',
    setup(build) {
      build.onLoad({ filter: /\.(?:ts|m?js)$/ }, async ({ path: file }) => {
        const contents = source(relativePosix(root, file), await readFile(file, 'utf8'));
        return contents === undefined ? null : { contents, loader: file.endsWith('.ts') ? 'ts' : 'js' };
      });
    },
  };
}

// Rollup resolves relative imports by itself; bare ones are resolved here, as esbuild would for a browser build.
function resolvePackages(packages: PackageIndex): Plugin {
  return {
    name: 'size-report-resolve',
    resolveId(source, importer) {
      if (importer === undefined || source.startsWith('\0') || source.startsWith('.') || path.isAbsolute(source)) {
        return null;
      }
      return packages.resolve(source, importer);
    },
  };
}
