// The lines of each form of the pilot that an application writes: lines that hold code, comments and blank lines left
// out, read from the syntax tree of TypeScript 6.0 (its compiler API), so that a comment at the end of a line of code
// leaves the line counted and a text spread over lines counts each of them.
//
// What is counted, and what is not, is a table: every declaration at the top of a file of the library's forms is named
// below (`PLACES`), the application's or the harness's, the code the tests drive the form with, so that a declaration
// added to one of those files stops the count until it is placed. The forms of Signal Forms keep their harness in a
// file of its own (engine.ts): the file both share (form.ts) is counted whole, with the validators of the one written
// by hand, or the bridge of the other and the schema and the rules it reads. The checks of one field that no schema
// states (examples/pilot/checks.ts), which every form imports, are counted on no side, and given on a line of their
// own. Within the forms of Signal Forms, counted apart: the part that writes what the product requires and Signal Forms
// does not give (`FIRST_BY_HAND`), and the lines of each statement or member that a comment starting with "Requirement"
// or "Workaround" leads, the second what goes around a defect of Signal Forms.
//
// A page is counted with the form it shows in another way, without a table: every declaration its entry uses, found
// from one to the next through the names each reads (`usedBy`), its templates with it. What the files of a form hold
// for their tests, or for a form without a page, is then counted on no side, and what a page takes from a file written
// for another is counted on its own. An import declaration is counted whole, a name in it that a page does without too.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import type * as TypeScript from '@typescript/typescript6';

import { wiredByHand } from './by-hand.ts';

const ts = createRequire(import.meta.url)('@typescript/typescript6') as typeof TypeScript;

export const SIGNAL_FORMS = 'packages/angular/pilot/form.ts';
export const VALIDATORS = 'packages/angular/pilot/validators.ts';
export const BRIDGE = 'packages/angular/pilot/bridge.ts';
export const LIVE = 'examples/pilot/live.ts';
export const FORM = 'examples/pilot/form.ts';
export const CHECKS = 'examples/pilot/checks.ts';

/** Where a declaration of the library's forms belongs. */
export type Place = 'application' | 'derived' | 'submission' | 'harness';

/**
 * Each declaration at the top of the files of the library's forms: the application's; its derived values and the
 * answers of the server, which the forms of Signal Forms write their own way; the submission of the form of the schema
 * and the rules, which the form of live.ts does without; or the harness's, what the tests drive and read the
 * form with, which Signal Forms has in examples/pilot/interactions.ts and engine.ts.
 */
export const PLACES: Readonly<Record<string, Readonly<Record<string, Place>>>> = {
  [LIVE]: {
    import: 'application',
    AnySchema: 'application',
    Empty: 'application',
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
    schemaLibrary: 'application',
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
    Derivation: 'derived',
    withCompany: 'derived',
    withProducts: 'derived',
    withSummary: 'derived',
    finite: 'derived',
    derivations: 'derived',
    SERVER_ISSUES: 'derived',
    serverIssue: 'derived',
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
  /** Of `lines`, those of the import declarations, which grow with the files a form is cut into. */
  readonly imports: number;
  /**
   * Of `lines`, those of the declarations of types: the forms of Signal Forms hold typed values, the forms of the
   * library read `unknown`, so that the lines less these and the imports compare what runs.
   */
  readonly types: number;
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

/** The lines of the import declarations of `files`. */
const importsOf = (root: string, ...files: readonly string[]): number =>
  files.reduce((sum, file) => sum + (declarations(root, file).get('import') ?? 0), 0);

/** The lines of the types `files` declare, those of a file of the library's forms in the places `kept`. */
function typesOf(root: string, kept: readonly Place[], ...files: readonly string[]): number {
  let lines = 0;
  for (const file of files) {
    const source = parse(root, file);
    for (const statement of source.statements) {
      const typed = ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement);
      const places = PLACES[file];
      if (typed && (places === undefined || kept.includes(places[statement.name.text]!))) {
        lines += codeLines(source, statement, new Set()).size;
      }
    }
  }
  return lines;
}

/** The lines of each form of the pilot, and of the checks every form imports. */
export function countLines(root: string): LineCount[] {
  return [
    {
      form: 'library: form, schema and rules',
      lines: placed(root, LIVE, ['application']) + placed(root, FORM, ['application', 'derived']),
      imports: importsOf(root, LIVE, FORM),
      types: typesOf(root, ['application', 'derived'], LIVE, FORM),
    },
    {
      form: 'library: schema and rules alone',
      lines: placed(root, FORM, ['application', 'derived', 'submission']),
      imports: importsOf(root, FORM),
      types: typesOf(root, ['application', 'derived', 'submission'], FORM),
    },
    {
      form: 'Signal Forms alone',
      lines: linesOf(root, SIGNAL_FORMS) + linesOf(root, VALIDATORS),
      imports: importsOf(root, SIGNAL_FORMS, VALIDATORS),
      types: typesOf(root, [], SIGNAL_FORMS, VALIDATORS),
      byHand: fromDeclaration(root, SIGNAL_FORMS, FIRST_BY_HAND),
      requirement: ledBy(root, SIGNAL_FORMS, 'Requirement'),
      workaround: ledBy(root, SIGNAL_FORMS, 'Workaround'),
    },
    {
      form: 'Signal Forms on the schema and rules',
      lines: linesOf(root, SIGNAL_FORMS) + linesOf(root, BRIDGE) + placed(root, FORM, ['application']),
      imports: importsOf(root, SIGNAL_FORMS, BRIDGE, FORM),
      types: typesOf(root, ['application'], SIGNAL_FORMS, BRIDGE, FORM),
      byHand: fromDeclaration(root, SIGNAL_FORMS, FIRST_BY_HAND),
      requirement: ledBy(root, SIGNAL_FORMS, 'Requirement'),
      workaround: ledBy(root, SIGNAL_FORMS, 'Workaround') + ledBy(root, BRIDGE, 'Workaround'),
    },
    { form: 'checks every form imports, on no side', lines: linesOf(root, CHECKS), imports: 0, types: 0 },
  ];
}

/** Where the pages of the pilot are written. */
export const PAGES_DIR = 'packages/angular/pilot/pages';

export interface PageLineCount {
  readonly page: string;
  /** The lines of the page, its classes and its templates, and what every page shares. */
  readonly lines: number;
  /** Of `lines`, those of the templates: neither blank nor a comment. */
  readonly templates: number;
  /** The lines of the application whole: the page, and what it uses of the form it shows. */
  readonly application: number;
  /** Of `application`, those of the import declarations, and those of the declarations of types. */
  readonly imports: number;
  readonly types: number;
}

/** The lines of a template that hold more than a comment. */
function templateLines(root: string, file: string, change?: Change): number {
  const source = readFileSync(path.join(root, file), 'utf8');
  const template = change ? change(file, source) : source;
  const text = template.replace(/<!--[^]*?-->/g, (comment) => comment.replace(/[^\n]/g, ''));
  return text.split('\n').filter((line) => line.trim() !== '').length;
}

/** A file read once: its text, and its declarations by the names they give. */
interface Source {
  readonly source: TypeScript.SourceFile;
  /** The statement that declares each name at the top of the file, imports left out. */
  readonly own: ReadonlyMap<string, TypeScript.Statement>;
  /** Each name imported, or exported from another file: the statement, the module, and the name it has there. */
  readonly from: ReadonlyMap<string, readonly [statement: TypeScript.Statement, module: string, name: string]>;
}

function read(source: TypeScript.SourceFile): Source {
  const own = new Map<string, TypeScript.Statement>();
  const from = new Map<string, readonly [TypeScript.Statement, string, string]>();
  // What a file runs as it loads declares nothing: only the harness of the scenarios does.
  for (const statement of source.statements.filter((each) => !ts.isExpressionStatement(each))) {
    const given = ts.isImportDeclaration(statement)
      ? statement.importClause?.namedBindings
      : ts.isExportDeclaration(statement)
        ? statement.exportClause
        : undefined;
    if (given === undefined) {
      namesOf(statement).forEach((name) => own.set(name, statement));
    } else {
      const { moduleSpecifier } = statement as TypeScript.ImportDeclaration;
      const module = (moduleSpecifier as TypeScript.StringLiteral).text;
      if (ts.isNamespaceImport(given) && !module.startsWith('.')) {
        from.set(given.name.text, [statement, module, '*']);
        continue;
      }
      if (!ts.isNamedImports(given) && !ts.isNamedExports(given)) {
        throw new Error(`${source.fileName}: ${statement.getText().slice(0, 80)} names nothing one by one`);
      }
      for (const { name, propertyName } of given.elements) {
        from.set(name.text, [statement, module, (propertyName ?? name).text]);
      }
    }
  }
  return { source, own, from };
}

/** Whether `name` only names a part of `node`, a property or what it declares, and reads nothing. */
const isLabel = (node: TypeScript.Node, name: TypeScript.Identifier): boolean => {
  const parts = node as { readonly name?: TypeScript.Node; readonly propertyName?: TypeScript.Node };
  return ts.isQualifiedName(node)
    ? node.right === name
    : !ts.isShorthandPropertyAssignment(node) && (parts.name === name || parts.propertyName === name);
};

/** The names `node` reads. A local name is taken for the one of the file it hides: none does in the pilot's. */
function readsOf(node: TypeScript.Node, into: Set<string> = new Set()): Set<string> {
  ts.forEachChild(node, (child) => {
    if (!ts.isIdentifier(child)) {
      readsOf(child, into);
    } else if (!isLabel(node, child)) {
      into.add(child.text);
    }
  });
  return into;
}

/** What `change` makes of a file before it is read: a page of Signal Forms with its inputs connected by hand. */
type Change = (file: string, text: string) => string;

/**
 * Every declaration of the repository the module `entry` uses, by file, from one to the next through what each reads:
 * the application whole, and nothing of the files it is written in that it does without, the harness of the tests or
 * the submission of a form without a page. The checks every form imports stay out, as in `countLines`.
 */
export function usedBy(
  root: string,
  entry: string,
  change: Change = (_, text) => text,
): Map<string, Set<TypeScript.Statement>> {
  const files = new Map<string, Source>();
  const used = new Map<string, Set<TypeScript.Statement>>();
  const open = (file: string): Source => {
    const known = files.get(file);
    const text = (): string => change(file, readFileSync(path.join(root, file), 'utf8'));
    const opened = known ?? read(ts.createSourceFile(file, text(), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS));
    files.set(file, opened);
    return opened;
  };
  const use = (file: string, name: string): void => {
    const { own, from } = open(file);
    const imported = from.get(name);
    const statement = own.get(name) ?? imported?.[0];
    if (statement === undefined) {
      return;
    }
    const seen = used.get(file) ?? new Set();
    used.set(file, seen);
    if (imported !== undefined && own.get(name) === undefined) {
      const [, module, given] = imported;
      const target = path.posix.join(path.posix.dirname(file), module);
      const counted = !module.startsWith('.') || target !== CHECKS;
      if (counted) {
        seen.add(statement);
      }
      if (module.startsWith('.') && counted) {
        use(target, given);
      }
      return;
    }
    if (!seen.has(statement)) {
      seen.add(statement);
      readsOf(statement).forEach((each) => use(file, each));
    }
  };
  [...open(entry).from.keys()].forEach((name) => use(entry, name));
  used.delete(entry);
  return used;
}

/** The templates the components among `statements` name, from the root. */
function templatesOf(file: string, statements: Iterable<TypeScript.Statement>): string[] {
  return [...statements].flatMap((statement) =>
    [...statement.getText().matchAll(/^ {2}templateUrl: '\.\/([\w.-]+)',$/gm)].map(
      ([, name]) => `${path.posix.dirname(file)}/${name}`,
    ),
  );
}

/** The lines of the application each page makes with its form, whichever of its files hold them. */
export function countPageLines(root: string): PageLineCount[] {
  const row = (page: string, entry: string, change?: Change): PageLineCount => {
    const used = [...usedBy(root, `bench/pilot/entries/${entry}.ts`, change)];
    const sum = (kept: (file: string, statement: TypeScript.Statement) => boolean): number =>
      used.reduce((total, [file, statements]) => {
        const lines = new Set<number>();
        const own = [...statements].filter((statement) => kept(file, statement));
        own.forEach((statement) => codeLines(statement.getSourceFile(), statement, lines));
        return total + lines.size;
      }, 0);
    const templates = used
      .flatMap(([file, statements]) => templatesOf(file, statements))
      .reduce((total, file) => total + templateLines(root, file, change), 0);
    const ofPage = sum((file) => file.startsWith(PAGES_DIR));
    return {
      page,
      lines: ofPage + templates,
      templates,
      application: sum(() => true) + templates,
      imports: sum((_, statement) => ts.isImportDeclaration(statement)),
      types: sum((_, statement) => ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)),
    };
  };
  return [
    row('library', 'library-page'),
    row('Signal Forms alone', 'signal-forms-page'),
    row('Signal Forms alone, without [formField]', 'signal-forms-page', wiredByHand),
    row('Signal Forms on the schema and rules', 'signal-forms-schema-rules-page'),
    row('Signal Forms on the schema and rules, without [formField]', 'signal-forms-schema-rules-page', wiredByHand),
  ];
}
