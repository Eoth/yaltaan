// Holds each module promoted to `@stable` to the criteria of ARCHITECTURE.md §10.5 a program can read. The adversarial
// categories tested are judged by check-adversarial.ts, the budgets by size-report.ts, the growths by check-scales.ts,
// the examples of the guide by check-doc-examples.ts. Refused here, for a subpath with one `@stable` export:
// - another export of it that is `@experimental`: a module is promoted whole, so that its users read one promise;
// - an export whose declaration names a type that another subpath still exports as `@experimental`: a promise cannot
//   rest on a type that may change in a minor version;
// - no accepted record whose title promotes it, "Promote `@yaltaan/core/result` to stable";
// - a page of the guide that imports none of it, or without the section that says what it does not do, in a language;
// - no file of examples/, tests left out, that imports it: nothing but its own tests ever used it;
// - no import scenario of bench/size/yaltaan/ that reads it, whose budget size-report.ts holds: its bytes are free.
//
// Not judged: whether the section says what matters, the review of the API a record holds, the need of a benchmark, and
// a type that no subpath exports, whose own types are not followed, and a function that its import scenario leaves out.
//
// Runs after the build: the exports are read from the published declarations. Usage: node scripts/check-stable.ts
import fs from 'node:fs';
import path from 'node:path';

import ts from '@typescript/typescript6';

import { checkContractTags, type SubpathSurface } from './check-contract-tags.ts';
import { GUIDE_DIR } from './check-doc-examples.ts';
import { namesImported } from './check-exports-documented.ts';
import type { PublicExport } from './lib/contract-tags.ts';
import { repositoryRoot, report } from './lib/workspace.ts';
import { OWN, SCENARIO_DIR } from './size-report.ts';

/** The heading of the section that says what a module does not do, by language. */
export const LIMITS: Readonly<Record<string, RegExp>> = {
  en: /^## What it does not do$/m,
  fr: /^## Ce qu'il ne fait pas$/m,
};

const isStable = (entry: PublicExport): boolean => entry.tags.some(({ name }) => name === 'stable');

/** The types that a declaration names, its own type parameters left out. */
export function typesNamed(declaration: string): Set<string> {
  const names = new Set<string>();
  const own = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isTypeParameterDeclaration(node)) {
      own.add(node.name.text);
    } else if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
      names.add(node.typeName.text);
    } else if (ts.isExpressionWithTypeArguments(node) && ts.isIdentifier(node.expression)) {
      names.add(node.expression.text);
    } else if (ts.isTypeQueryNode(node) && ts.isIdentifier(node.exprName)) {
      names.add(node.exprName.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('declaration.d.ts', declaration, ts.ScriptTarget.Latest));
  return new Set([...names].filter((name) => !own.has(name)));
}

/** What the criteria are read in. */
export interface Evidence {
  /** The text of each decision record. */
  readonly records: readonly string[];
  /** The pages of the guide of each language. */
  readonly pages: ReadonlyMap<string, readonly string[]>;
  /** The files of examples/ that are not tests. */
  readonly examples: readonly string[];
  /** The import scenarios of the library, each held to a budget. */
  readonly scenarios: readonly string[];
}

export function judgeStable(surface: readonly SubpathSurface[], evidence: Evidence): string[] {
  const problems: string[] = [];
  const all = surface.flatMap(({ specifier, exports }) => exports.map((entry) => ({ specifier, entry })));
  for (const { specifier, exports } of surface.filter(({ exports }) => exports.some(isStable))) {
    for (const entry of exports) {
      if (!isStable(entry)) {
        problems.push(`${specifier}: \`${entry.name}\` is not @stable, and others are: promote the module whole`);
      }
      for (const name of new Set(entry.declarations.flatMap((text) => [...typesNamed(text)]))) {
        const homes = all.filter((each) => each.entry.name === name);
        if (homes.length > 0 && !homes.some((each) => isStable(each.entry))) {
          problems.push(`${specifier}: \`${entry.name}\` names \`${name}\` of ${homes[0]!.specifier}, not @stable`);
        }
      }
    }
    const title = `Promote \`${specifier}\``;
    const promotes = (text: string): boolean =>
      text.slice(0, text.indexOf('\n')).includes(title) && /^- Status: accepted\b/m.test(text);
    if (!evidence.records.some(promotes)) {
      problems.push(`${specifier}: no accepted record titled "${title} to stable"`);
    }
    for (const [language, pages] of evidence.pages) {
      if (!pages.some((page) => LIMITS[language]!.test(page) && namesImported(page).has(specifier))) {
        problems.push(`${specifier}: no page of the guide (${language}) imports it and says what it does not do`);
      }
    }
    const reads = (text: string): boolean => text.includes(`'${specifier}'`);
    if (!evidence.examples.some(reads)) {
      problems.push(`${specifier}: no example uses it`);
    }
    if (!evidence.scenarios.some(reads)) {
      problems.push(`${specifier}: no import scenario holds it to a budget`);
    }
  }
  return problems;
}

function textsIn(folder: string, keep: (file: string) => boolean): string[] {
  return fs
    .readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter(keep)
    .map((file) => fs.readFileSync(path.join(folder, file), 'utf8'));
}

if (import.meta.main) {
  const { surface, problems } = await checkContractTags(repositoryRoot);
  const inRoot = (folder: string): string => path.join(repositoryRoot, folder);
  const markdown = (file: string): boolean => file.endsWith('.md');
  const languages = Object.keys(LIMITS).map(
    (each) => [each, textsIn(inRoot(`${GUIDE_DIR}/${each}`), markdown)] as const,
  );
  const evidence = {
    records: textsIn(inRoot('docs/adr'), markdown),
    pages: new Map(languages),
    examples: textsIn(inRoot('examples'), (file) => file.endsWith('.ts') && !file.endsWith('.test.ts')),
    scenarios: textsIn(inRoot(`${SCENARIO_DIR}/${OWN}`), (file) => file.endsWith('.js')),
  };
  const promoted = surface.filter(({ exports }) => exports.some(isStable));
  report(
    [...problems, ...judgeStable(surface, evidence)],
    `${promoted.length} of ${surface.length} subpaths are @stable, with a record, limits, an example and a budget.`,
  );
}
