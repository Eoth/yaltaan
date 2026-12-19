// The lines of each form of the pilot that an application writes: lines that hold code, comments and blank lines left
// out, read from the syntax tree of TypeScript 6.0 (its compiler API), so that a comment at the end of a line of code
// leaves the line counted and a text spread over lines counts each of them.
//
// What is counted, and what is not, is a table: every declaration at the top of a file of the library's forms is named
// below (`PLACES`), the application's or the harness's, the code the tests drive the form with, so that a declaration
// added to one of those files stops the count until it is placed. The form of Signal Forms alone keeps its harness in
// a file of its own (engine.ts): its form.ts is counted whole. The checks of one field that no schema states
// (examples/pilot/checks.ts), which both forms import, are counted on neither side, and given on a line of their own.
// Within the form of Signal Forms, counted apart: the part that writes what the product requires and Signal Forms does
// not give (`FIRST_BY_HAND`), and the lines of each statement or member that a comment starting with "Requirement" or
// "Workaround" leads, the second what goes around a defect of Signal Forms.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import type * as TypeScript from '@typescript/typescript6';

const ts = createRequire(import.meta.url)('@typescript/typescript6') as typeof TypeScript;

export const SIGNAL_FORMS = 'packages/angular/pilot/form.ts';
export const LIVE = 'examples/pilot/live.ts';
export const FORM = 'examples/pilot/form.ts';
export const CHECKS = 'examples/pilot/checks.ts';

/** Where a declaration of the library's forms belongs. */
export type Place = 'application' | 'submission' | 'harness';

/**
 * Each declaration at the top of the files of the library's forms: the application's; the submission of the form of
 * the schema and the rules, which the form of live.ts does without; or the harness's, what the tests drive and read the
 * form with, which Signal Forms has in examples/pilot/interactions.ts and engine.ts.
 */
export const PLACES: Readonly<Record<string, Readonly<Record<string, Place>>>> = {
  [LIVE]: {
    import: 'application',
    AnySchema: 'application',
    input: 'application',
    PAUSE_MS: 'application',
    pause: 'application',
    SIREN: 'application',
    sirenInput: 'application',
    CONTACT_EMAIL_DEPTH: 'application',
    emailInput: 'application',
    fieldsOf: 'application',
    subForm: 'application',
    readAsOne: 'application',
    entries: 'application',
    company: 'application',
    keyed: 'application',
    liveSpec: 'application',
    // The submission, with what it reads to report the issues and its check of what the server reads: counted whole.
    submitLive: 'application',
    // What a form of the library opens and resets with, from the values of the business: an application needs it.
    holding: 'application',
    LiveNode: 'harness',
    LiveForm: 'harness',
    byBusinessKey: 'harness',
    issuesOn: 'harness',
    DrivenNode: 'harness',
    DrivenForm: 'harness',
    businessKey: 'harness',
    liveEngine: 'harness',
  },
  [FORM]: {
    import: 'application',
    Values: 'application',
    isRecord: 'application',
    at: 'application',
    listAt: 'application',
    isFilled: 'application',
    // The schema built from the constructors it is given, so that the tests change one constraint: counted.
    SchemaLibrary: 'application',
    schemasOf: 'application',
    'applicationSchema, parent': 'application',
    vatKey: 'application',
    fieldCheck: 'application',
    elementCheck: 'application',
    ADDRESSES: 'application',
    postalCode: 'application',
    DATES: 'application',
    isValue: 'application',
    keyed: 'application',
    lowerCase: 'application',
    increasing: 'application',
    firstTierAboveMinimum: 'application',
    onlyInFrance: 'application',
    KBIS_DAYS: 'application',
    pilotRules: 'application',
    Derivation: 'application',
    withCompany: 'application',
    withProducts: 'application',
    withSummary: 'application',
    finite: 'application',
    derivations: 'application',
    SERVER_ISSUES: 'application',
    serverIssue: 'application',
    Submission: 'submission',
    keyedPath: 'submission',
    submitApplication: 'submission',
    PilotParts: 'harness',
    pilotParts: 'harness',
    "export from './checks.ts'": 'harness',
  },
};

/** The names a statement at the top of a file declares. */
export function namesOf(statement: TypeScript.Statement): string[] {
  if (ts.isImportDeclaration(statement)) {
    return ['import'];
  }
  if (ts.isExportDeclaration(statement)) {
    const from = statement.moduleSpecifier;
    return [from && ts.isStringLiteral(from) ? `export from '${from.text}'` : 'export'];
  }
  if (ts.isVariableStatement(statement)) {
    const names: string[] = [];
    const bind = (name: TypeScript.BindingName): void => {
      if (ts.isIdentifier(name)) {
        names.push(name.text);
      } else {
        name.elements.forEach((element) => !ts.isOmittedExpression(element) && bind(element.name));
      }
    };
    statement.declarationList.declarations.forEach((declaration) => bind(declaration.name));
    return names;
  }
  const named = statement as { readonly name?: TypeScript.Node };
  if (named.name !== undefined && ts.isIdentifier(named.name)) {
    return [named.name.text];
  }
  throw new Error(`a statement without a name: ${statement.getText().slice(0, 80)}`);
}

/** The lines (from 0) that hold code from `start` to `end` in `source`: a token, never a comment or a blank. */
function codeLines(source: TypeScript.SourceFile, node: TypeScript.Node, into: Set<number>): Set<number> {
  const visit = (each: TypeScript.Node): void => {
    if (ts.isJSDoc(each)) {
      return;
    }
    const children = each.getChildren(source);
    if (children.length === 0) {
      const from = source.getLineAndCharacterOfPosition(each.getStart(source)).line;
      const to = source.getLineAndCharacterOfPosition(each.getEnd()).line;
      for (let line = from; line <= to; line += 1) {
        into.add(line);
      }
      return;
    }
    children.forEach(visit);
  };
  visit(node);
  return into;
}

function parse(root: string, file: string): TypeScript.SourceFile {
  const text = readFileSync(path.join(root, file), 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

/** The lines of code of `file`, by the names of its top-level declarations. */
export function declarations(root: string, file: string): Map<string, number> {
  const source = parse(root, file);
  const counted = new Map<string, number>();
  for (const statement of source.statements) {
    const lines = codeLines(source, statement, new Set()).size;
    const name = namesOf(statement).join(', ');
    counted.set(name, (counted.get(name) ?? 0) + lines);
  }
  return counted;
}

/** The lines of code of `file` led by a comment starting with `word`, each statement or member counted once. */
export function ledBy(root: string, file: string, word: 'Requirement' | 'Workaround'): number {
  const source = parse(root, file);
  const text = source.getFullText();
  const lines = new Set<number>();
  const visit = (node: TypeScript.Node): void => {
    const comments = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [];
    const led = comments.some((range) => /^\/\/\s*(\S+)/.exec(text.slice(range.pos, range.end))?.[1] === `${word}:`);
    if (led && node.kind !== ts.SyntaxKind.SyntaxList && node.getStart(source) !== node.getFullStart()) {
      codeLines(source, node, lines);
      return;
    }
    node.getChildren(source).forEach(visit);
  };
  visit(source);
  return lines.size;
}

/** The lines of code of `file` whole. */
export function linesOf(root: string, file: string): number {
  return [...declarations(root, file).values()].reduce((sum, lines) => sum + lines, 0);
}

/** The declarations of `file` the table places nowhere, and those it places that `file` does not declare. */
export function unplaced(root: string, file: string): { readonly missing: string[]; readonly unknown: string[] } {
  const names = [...declarations(root, file).keys()];
  const placed = Object.keys(PLACES[file] ?? {});
  return {
    missing: names.filter((name) => !placed.includes(name)),
    unknown: placed.filter((name) => !names.includes(name)),
  };
}

export interface LineCount {
  readonly form: string;
  readonly lines: number;
  /** Of the form of Signal Forms, the states and actions it writes by hand, from `FIRST_BY_HAND` to the end. */
  readonly byHand?: number;
  readonly requirement?: number;
  readonly workaround?: number;
}

/**
 * The first declaration of the part of the form of Signal Forms that writes what the product requires and Signal
 * Forms does not give (`PilotForm` and its helpers), every declaration after it in that part: the lines of the
 * statements a "Requirement" comment leads are fewer, since a comment leads one statement, never the members and the
 * helpers that serve the same requirement.
 */
export const FIRST_BY_HAND = 'Segment';

/** The lines of `file` from its declaration `first` to its end. */
function fromDeclaration(root: string, file: string, first: string): number {
  const counted = [...declarations(root, file)];
  const index = counted.findIndex(([name]) => name === first);
  if (index === -1) {
    throw new Error(`${file} declares no ${first}`);
  }
  return counted.slice(index).reduce((sum, [, lines]) => sum + lines, 0);
}

/** The lines of `file` in the places `kept`; a declaration the table does not place stops the count. */
function placed(root: string, file: string, kept: readonly Place[]): number {
  const { missing, unknown } = unplaced(root, file);
  if (missing.length > 0 || unknown.length > 0) {
    throw new Error(`${file}: place ${JSON.stringify(missing)} in PLACES, and remove ${JSON.stringify(unknown)}`);
  }
  return [...declarations(root, file)]
    .filter(([name]) => kept.includes(PLACES[file]![name]!))
    .reduce((sum, [, lines]) => sum + lines, 0);
}

/** The lines of each form of the pilot, and of the checks both import. */
export function countLines(root: string): LineCount[] {
  return [
    {
      form: 'library: form, schema and rules',
      lines: placed(root, LIVE, ['application']) + placed(root, FORM, ['application']),
    },
    { form: 'library: schema and rules alone', lines: placed(root, FORM, ['application', 'submission']) },
    {
      form: 'Signal Forms alone',
      lines: linesOf(root, SIGNAL_FORMS),
      byHand: fromDeclaration(root, SIGNAL_FORMS, FIRST_BY_HAND),
      requirement: ledBy(root, SIGNAL_FORMS, 'Requirement'),
      workaround: ledBy(root, SIGNAL_FORMS, 'Workaround'),
    },
    { form: 'checks both import, on neither side', lines: linesOf(root, CHECKS) },
  ];
}
