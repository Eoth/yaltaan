// Holds every export that runs (a function, a class, a constant) of each published package to two texts a user reads:
// an entry of CHANGELOG.md, and a page of the guide in each language. The other checks run the examples that exist and
// render the reference from the code: neither sees an export nobody wrote about. Refused:
// - an export that no entry of the changelog names, in a code span of its own (`picklist`, `Path<T>`), beside the
//   specifier it is imported from;
// - an export that no page of a language imports, in its first lines or in an example;
// - a line of EXCEPTIONS that excuses nothing: its export is gone, or documented;
// - Markdown that shows nothing of what it holds (scripts/lib/plain-markdown.ts): a name in it would count.
// Types are left out: an option or a node type is told with the function that takes it, and the reference lists it.
//
// Not judged: whether what the page says of the export is enough, or true.
//
// Runs after the build: the exports are read from the published declarations.
// Usage: node scripts/check-exports-documented.ts
import fs from 'node:fs';
import path from 'node:path';

import { checkContractTags, type SubpathSurface } from './check-contract-tags.ts';
import { GUIDE_DIR, LANGUAGES } from './check-doc-examples.ts';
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

export interface DocumentedVerdict {
  readonly problems: readonly string[];
  /** The exports judged. */
  readonly exports: number;
  readonly packages: number;
}

export async function checkExportsDocumented(root: string): Promise<DocumentedVerdict> {
  const { surface, packages, problems } = await checkContractTags(root);
  const hidden: string[] = [];
  const read = (file: string): string => {
    const markdown = fs.readFileSync(path.join(root, file), 'utf8');
    hidden.push(...unseenIn(markdown).map((problem) => `${file}: ${problem}`));
    return markdown;
  };
  const texts = new Map([[CHANGELOG, [namesInChangelog(read(CHANGELOG))]]]);
  for (const language of LANGUAGES) {
    const folder = path.join(root, GUIDE_DIR, language);
    const pages = fs.existsSync(folder) ? fs.readdirSync(folder).filter((file) => file.endsWith('.md')) : [];
    texts.set(
      `${GUIDE_DIR}/${language}`,
      pages.map((file) => namesImported(read(`${GUIDE_DIR}/${language}/${file}`))),
    );
  }
  const exports = surface.flatMap((subpath) => subpath.exports.filter(({ kind }) => kind !== 'type')).length;
  // What the declarations could not be read for is told by the check of the contract tags; here it hides exports.
  return { problems: [...problems, ...hidden, ...undocumented(surface, texts, EXCEPTIONS)], exports, packages };
}

if (import.meta.main) {
  const { problems, exports, packages } = await checkExportsDocumented(repositoryRoot);
  report(
    problems,
    `${exports} export(s) that run, of ${packages} package(s), are in ${CHANGELOG} and in the guide of each language.`,
  );
}
