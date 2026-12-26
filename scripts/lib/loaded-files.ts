// The files of the repository that some others load: what a result remembered for them depends on (scripts/mutate.ts).
//
// Read from the imports as the parser finds them, followed from file to file: relative ones, and those of a package of
// the workspace, whose built module stands for the source it is built from. A type is followed as a value is.
//
// Not seen: a file opened by its path, a specifier that is computed, and a package installed from elsewhere, which the
// lockfile tells.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import ts from '@typescript/typescript6';

import { relativePosix, splitBareSpecifier } from './packages.ts';

const SCOPE = '@yaltaan/';

const read = new Map<string, readonly string[]>();

/** The specifiers that a module imports, re-exports or loads as it runs. */
function specifiersOf(source: string): readonly string[] {
  const known = read.get(source);
  if (known !== undefined) {
    return known;
  }
  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    const from =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
          ? node.arguments[0]
          : undefined;
    if (from !== undefined && ts.isStringLiteralLike(from)) {
      found.add(from.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('module.ts', source, ts.ScriptTarget.ESNext, false, ts.ScriptKind.TS));
  read.set(source, [...found]);
  return [...found];
}

type Exports = Readonly<Record<string, string | { readonly default: string } | undefined>>;

/** The source behind a specifier of a package of the workspace: `src/x.ts` where it exports `dist/x.js`. */
function sourceOf(root: string, specifier: string): string {
  const { name, subpath } = splitBareSpecifier(specifier)!;
  const folder = path.join(root, 'packages', name.slice(SCOPE.length));
  const manifest = path.join(folder, 'package.json');
  const entries = existsSync(manifest) ? (JSON.parse(readFileSync(manifest, 'utf8')) as { exports?: Exports }) : {};
  const entry = entries.exports?.[subpath];
  const target = typeof entry === 'object' ? entry.default : entry;
  if (target === undefined) {
    throw new Error(`${specifier}: no package of the workspace exports it`);
  }
  return path.join(folder, target.replace(/^\.\/dist\/(.*)\.js$/, './src/$1.ts'));
}

/** `files` and every file of the repository they load, from one to the next; paths from the root, sorted. */
export function loadedFiles(root: string, files: readonly string[]): readonly string[] {
  const loaded = new Set<string>();
  const visit = (file: string): void => {
    if (loaded.has(file)) {
      return;
    }
    loaded.add(file);
    const full = path.join(root, file);
    if (!file.endsWith('.ts') || !existsSync(full)) {
      return;
    }
    for (const specifier of specifiersOf(readFileSync(full, 'utf8'))) {
      if (specifier.startsWith('.')) {
        visit(relativePosix(root, path.resolve(path.dirname(full), specifier)));
      } else if (specifier.startsWith(SCOPE)) {
        visit(relativePosix(root, sourceOf(root, specifier)));
      }
    }
  };
  files.forEach(visit);
  return [...loaded].sort();
}
