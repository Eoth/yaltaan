// Holds every export that runs (a function, a class, a constant) of each published package to two texts a user reads:
// an entry of CHANGELOG.md, and a page of the guide in each language. The other checks run the examples that exist and
// render the reference from the code: neither sees an export nobody wrote about. Refused:
// - an export that no entry of the changelog names, in a code span of its own (`picklist`, `Path<T>`), beside the
//   specifier it is imported from;
// - an export that no page of a language imports, in its first lines or in an example;
// - a line of EXCEPTIONS that excuses nothing: its export is gone, or documented;
// - Markdown that shows nothing of what it holds (scripts/lib/plain-markdown.ts): a name in it would count.
// The five package pages also use every export, types included, in the blocks run by the gate. A value needs
// a value reference, a type a type reference. The check sees the binding, not which branches run.
//
// Not judged: whether what the page says of the export is enough, or true.
//
// Runs after the build: the exports are read from the published declarations.
// Usage: node scripts/check-exports-documented.ts
import fs from 'node:fs';
import path from 'node:path';

import ts from '@typescript/typescript6';

import { checkContractTags, type SubpathSurface } from './check-contract-tags.ts';
import { extractBlocks, GUIDE_DIR, LANGUAGES } from './check-doc-examples.ts';
import { codeOf, unseenIn } from './lib/plain-markdown.ts';
import { repositoryRoot, report } from './lib/workspace.ts';

export const CHANGELOG = 'CHANGELOG.md';

/** An export left out of a text, and why: `<specifier> <name>` to the text (CHANGELOG or a language) and its reason. */
export type Exceptions = Readonly<Record<string, { readonly from: readonly string[]; readonly reason: string }>>;

const EXCEPTIONS: Exceptions = {};

/** The names each specifier is told with in the changelog: the code spans of the entries that name it. */
export function namesInChangelog(markdown: string): ReadonlyMap<string, ReadonlySet<string>> {
  const names = new Map<string, Set<string>>();
  // An entry is a list item, on one line (scripts/check-text-format.sh).
  for (const entry of markdown.split('\n').filter((line) => /^\s*- /.test(line))) {
    const spans = [...entry.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');
    const specifiers = spans.filter((span) => span.startsWith('@'));
    // `Path<T>` and `get(value, path)` name `Path` and `get`.
    const told = spans.flatMap((span) => /^([A-Za-z_$][\w$]*)(?:[<(]|$)/.exec(span)?.[1] ?? []);
    for (const specifier of specifiers) {
      names.set(specifier, new Set([...(names.get(specifier) ?? []), ...told]));
    }
  }
  return names;
}

/** The names a page of the guide imports from each specifier, in its examples or in a code span of its text. */
export function namesImported(markdown: string): ReadonlyMap<string, ReadonlySet<string>> {
  const names = new Map<string, Set<string>>();
  const code = codeOf(markdown).join('\n');
  for (const [, list = '', specifier = ''] of code.matchAll(/import (?:type )?\{([^}]*)\} from '([^']+)'/g)) {
    const imported = list.split(',').map((name) =>
      name
        .trim()
        .replace(/^type /, '')
        .replace(/ as .*$/, ''),
    );
    names.set(specifier, new Set([...(names.get(specifier) ?? []), ...imported]));
  }
  return names;
}

/** The exports no text of `texts` names: `texts` gives, for each text, the names it holds of each specifier. */
export function undocumented(
  surface: readonly SubpathSurface[],
  texts: ReadonlyMap<string, readonly ReadonlyMap<string, ReadonlySet<string>>[]>,
  exceptions: Exceptions = {},
): string[] {
  const problems: string[] = [];
  const used = new Set<string>();
  for (const { specifier, exports } of surface) {
    for (const { name, kind } of exports) {
      if (kind === 'type') {
        continue;
      }
      const key = `${specifier} ${name}`;
      for (const [text, sources] of texts) {
        if (sources.some((names) => names.get(specifier)?.has(name))) {
          continue;
        }
        if (exceptions[key]?.from.includes(text)) {
          used.add(`${key} ${text}`);
        } else {
          problems.push(`${specifier}: \`${name}\` is not in ${text}`);
        }
      }
    }
  }
  for (const [key, { from }] of Object.entries(exceptions)) {
    for (const text of from.filter((each) => !used.has(`${key} ${each}`))) {
      problems.push(`the exception of ${key} for ${text} excuses nothing: remove it`);
    }
  }
  return problems;
}

const PACKAGE_PAGES = new Set(['schema', 'rules', 'form', 'angular', 'temporal']);

/** Named imports used in their own block. The compiler resolves aliases, shadowing and shorthand properties. */
function usedIn(code: string, specifier: string, missing: Map<string, boolean>): void {
  const file = ts.createSourceFile('block.ts', code, ts.ScriptTarget.Latest, true);
  const options = { noResolve: true, noLib: true, types: [] };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (name) => (name === file.fileName ? file : undefined);
  const checker = ts.createProgram([file.fileName], options, host).getTypeChecker();
  const visit = (node: ts.Node, inType: boolean): void => {
    if (ts.isImportDeclaration(node)) {
      return;
    }
    if (ts.isIdentifier(node)) {
      const symbol = ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : checker.getSymbolAtLocation(node);
      const binding = symbol?.declarations?.[0];
      if (binding && ts.isImportSpecifier(binding)) {
        const clause = binding.parent.parent;
        const source = clause.parent.moduleSpecifier;
        const name = (binding.propertyName ?? binding.name).text;
        if (
          ts.isStringLiteral(source) &&
          source.text === specifier &&
          missing.get(name) === inType &&
          (inType || !(binding.isTypeOnly || clause.isTypeOnly))
        ) {
          missing.delete(name);
        }
      }
    }
    ts.forEachChild(node, (child) => visit(child, inType || ts.isTypeNode(child)));
  };
  visit(file, false);
}

/** Every export belongs in an example of its package page. Every TypeScript block needs a runner. */
export function exampleCoverage(
  { specifier, exports }: SubpathSurface,
  markdown: string,
): { missing: string[]; skipped: string[] } {
  const missing = new Map(exports.map(({ name, kind }) => [name, kind === 'type']));
  const skipped: string[] = [];
  const page = `${specifier.split('/')[1]}.md`;
  // guide.test.ts renders the first block of each component. memory.test.ts runs the first schema recipe.
  const rendered = new Set<string>();
  if (page === 'angular.md') {
    for (const name of ['Contract', 'Order', 'Account']) {
      rendered.add(`export class ${name} `);
    }
  } else if (page === 'schema.md') {
    rendered.add('export function validateBySchema');
  }
  for (const { framework, code, where } of extractBlocks(markdown, page)) {
    if (framework !== '') {
      const match = framework === 'angular' && [...rendered].find((snippet) => code.includes(snippet));
      if (!match) {
        skipped.push(where);
        continue;
      }
      rendered.delete(match);
    }
    usedIn(code, specifier, missing);
  }
  return { missing: [...missing.keys()], skipped };
}

export interface DocumentedVerdict {
  readonly problems: readonly string[];
  /** The exports judged. */
  readonly exports: number;
  readonly packages: number;
  /** Exports required in examples of each language, including types. */
  readonly examples: number;
}

export async function checkExportsDocumented(root: string): Promise<DocumentedVerdict> {
  const { surface, packages, problems } = await checkContractTags(root);
  const documentation: string[] = [];
  const covered = surface.filter(({ specifier }) => PACKAGE_PAGES.has(specifier.split('/')[1]!));
  const examples = covered.reduce((total, subpath) => total + subpath.exports.length, 0);
  const read = (file: string): string => {
    const markdown = fs.readFileSync(path.join(root, file), 'utf8');
    documentation.push(...unseenIn(markdown).map((problem) => `${file}: ${problem}`));
    return markdown;
  };
  const texts = new Map([[CHANGELOG, [namesInChangelog(read(CHANGELOG))]]]);
  for (const language of LANGUAGES) {
    const folder = path.join(root, GUIDE_DIR, language);
    const pages = fs.existsSync(folder) ? fs.readdirSync(folder).filter((file) => file.endsWith('.md')) : [];
    const dir = `${GUIDE_DIR}/${language}`;
    const content = new Map(pages.map((file) => [file, read(`${dir}/${file}`)]));
    texts.set(dir, [...content.values()].map(namesImported));
    for (const subpath of covered) {
      const page = `${subpath.specifier.split('/')[1]}.md`;
      const coverage = exampleCoverage(subpath, content.get(page) ?? '');
      for (const where of coverage.skipped) {
        documentation.push(`${dir}/${where}: no test runs this example`);
      }
      for (const missing of coverage.missing) {
        documentation.push(`${dir}/${page}: use \`${missing}\` from ${subpath.specifier} in an example that runs`);
      }
    }
  }
  const exports = surface.flatMap((subpath) => subpath.exports.filter(({ kind }) => kind !== 'type')).length;
  // What the declarations could not be read for is told by the check of the contract tags; here it hides exports.
  return {
    problems: [...problems, ...documentation, ...undocumented(surface, texts, EXCEPTIONS)],
    exports,
    packages,
    examples,
  };
}

if (import.meta.main) {
  const { problems, exports, packages, examples } = await checkExportsDocumented(repositoryRoot);
  report(
    problems,
    `${exports} runtime exports of ${packages} packages in ${CHANGELOG} and both guides. ` +
      `${examples} exports, including types, used in examples per language.`,
  );
}
