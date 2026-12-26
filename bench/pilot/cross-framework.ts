// ADR 0053. The native Angular page uses [formField] for lines and its application directive for bytes.
// Both pages must pass. Every measurement includes the states in the bundle and leaves them out of application lines.
import { fork } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type * as TypeScript from '@typescript/typescript6';
import { stop } from 'esbuild-wasm';
import { interactions } from '../../examples/pilot/interactions.ts';
import { nativePage, libraryPage, reactBundles } from '../../examples/pilot-react/bundle.ts';
import { possible } from '../../examples/pilot-react/judge.ts';
import { pages, verdict, type PageName, type Trial } from '../../examples/pilot-react/verdict.ts';
import type { Bundle } from '../../scripts/lib/bundle.ts';
import { PackageIndex } from '../../scripts/lib/packages.ts';
import { BUDGET_FILE, measure, parseBudgets, runSizeReport } from '../../scripts/size-report.ts';
import { countPageLines, namesOf, SIGNAL_FORMS, usedBy } from './lines.ts';

const ts = createRequire(import.meta.url)('@typescript/typescript6') as typeof TypeScript;
const angularLibrary = 'bench/pilot/entries/library-page.ts';
const angularNative = 'bench/pilot/entries/signal-forms-schema-rules-page.ts';
const states = 'examples/pilot-react/states.ts';

// Signal Forms still keeps the reusable states inside the supplier form. Leave the supplier's own questions,
// visibility and submission in the count, as well as construction and the call into the validators.
const helpers = new Set(['valueAt', 'fieldAt', 'fieldsBelow', 'plain', 'isObject', 'kept', 'withElement']);
const generic = new Set([
  'opening',
  'baseline',
  'touchedHidden',
  'submitted',
  'answered',
  'alive',
  'finish',
  'touch',
  'changeList',
  'cleared',
]);

function signalStates(statement: TypeScript.Statement, skip: Set<number>): void {
  if (helpers.has(namesOf(statement)[0]!)) mark(statement, skip);
  if (!ts.isFunctionDeclaration(statement) || statement.name?.text !== 'openPilotForm') return;
  const keep = new Set<number>();
  function visit(node: TypeScript.Node): void {
    if (ts.isCallExpression(node)) {
      if (node.expression.getText() === 'validateTree') mark(node, skip);
      if (node.expression.getText() === 'toServer') mark(node, keep);
    }
    ts.forEachChild(node, visit);
  }
  for (const part of statement.body!.statements) {
    if (ts.isReturnStatement(part) && part.expression && ts.isObjectLiteralExpression(part.expression)) {
      for (const member of part.expression.properties) mark(member, skip);
    } else if (generic.has(namesOf(part)[0]!)) mark(part, skip);
    visit(part);
  }
  if (!keep.size) throw new Error('Review the attribution of the supplier submission');
  for (const line of keep) skip.delete(line);
}

/** One set of token-bearing lines per source file, even across entries parsed in different syntax trees. */
function mark(node: TypeScript.Node, lines: Set<number>): void {
  const source = node.getSourceFile();
  function visit(each: TypeScript.Node): void {
    if (ts.isJSDoc(each)) return;
    const children = each.getChildren(source);
    if (children.length) children.forEach(visit);
    else {
      const start = source.getLineAndCharacterOfPosition(each.getStart(source)).line;
      const end = source.getLineAndCharacterOfPosition(each.getEnd()).line;
      for (let i = start; i <= end; i++) lines.add(i);
    }
  }
  visit(node);
}

export function applicationLines(root: string, native: boolean, react?: string) {
  const angular = native ? angularNative : angularLibrary;
  const page = countPageLines(root).find(
    (row) => row.page === (native ? 'Signal Forms on the schema and rules' : 'library'),
  )!;
  const counted = new Map<string, Set<number>>();
  const omitted = new Map<string, Set<number>>();
  function add(entry: string): number {
    let extra = 0;
    for (const [file, statements] of usedBy(root, entry)) {
      const lines = counted.get(file) ?? new Set<number>();
      const skip = omitted.get(file) ?? new Set<number>();
      const before = lines.size;
      for (const statement of statements) {
        if (
          ts.isImportDeclaration(statement) ||
          ts.isInterfaceDeclaration(statement) ||
          ts.isTypeAliasDeclaration(statement)
        )
          continue;
        mark(statement, lines);
        if (native && file === states) mark(statement, skip);
        if (native && file === SIGNAL_FORMS) signalStates(statement, skip);
      }
      counted.set(file, lines);
      omitted.set(file, skip);
      extra += lines.size - before;
    }
    return extra;
  }
  const whole = add(angular) + page.templates;
  if (whole !== page.application - page.imports - page.types) throw new Error('Angular line counters disagree');
  const angularStates = omitted.get(SIGNAL_FORMS)?.size ?? 0;
  const added = react ? add(react) : 0;
  const reactStates = omitted.get(states)?.size ?? 0;
  const total = whole - angularStates + added - reactStates;
  return { angular: whole - angularStates, angularStates, additionalReact: added - reactStates, reactStates, total };
}

interface Result {
  ok: boolean;
  bytes: number[];
}

async function checkPage(root: string, name: PageName): Promise<Result> {
  await import('@angular/compiler');
  const { enableProdMode } = await import('@angular/core');
  enableProdMode();
  const { accept, play, reactHost } = await import('../../examples/pilot-react/pages.mts');
  const { importPage } = await import('./pages.ts');
  const { bundleBuilt } = await import('./report.ts');
  const packages = new PackageIndex();
  const react = name === 'TanStack' || name === 'React library';
  const bundles = react
    ? await reactBundles(root, name === 'TanStack' ? nativePage : libraryPage)
    : await bundleBuilt(
        root,
        name === 'Angular library' ? 'library-page' : 'signal-forms-schema-rules-page',
        packages,
        {
          byHand: name === 'Signal Forms by hand',
        },
      );
  const bytes = bundles.map((bundle) => measure(bundle.code).brotli);
  const load = (bundle: Bundle) => (react ? reactHost(bundle) : importPage(root, bundle.code));
  const left = await load(bundles[0]!);
  const right = await load(bundles[1]!);
  let typed = 0;
  try {
    for (const item of interactions) await play(left, item);
    for (const item of possible) if (await accept(right, item)) typed++;
    console.log(
      `${name}  ${interactions.length} interactions  ${possible.length} acceptances (${typed} typed)  ` +
        `${bytes.join(' / ')} B`,
    );
    return { ok: interactions.length === 114 && possible.length === 264 && typed === 241, bytes };
  } catch (error) {
    console.error(name, error);
    return { ok: false, bytes };
  }
}

// Release the DOM and both compiled modules before building the next page.
function isolated(name: PageName): Promise<Result> {
  return new Promise((resolve, reject) => {
    const child = fork(import.meta.filename, [name]);
    let result: Result | undefined;
    child.on('message', (message: Result) => {
      result = message;
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0 && result) resolve(result);
      else reject(new Error(`${name} failed (${signal ?? code})`));
    });
  });
}

async function checkPages(present: boolean): Promise<Pick<Trial, 'scenarios' | 'bytes'>> {
  const scenarios: Partial<Record<PageName, boolean>> = {};
  const bytes: Partial<Record<PageName, number[]>> = {};
  for (const name of pages) {
    if (name === 'React library' && !present) continue;
    const result = await isolated(name);
    scenarios[name] = result.ok;
    bytes[name] = result.bytes;
  }
  return { scenarios, bytes };
}

async function compare(root: string, present: boolean): Promise<void> {
  try {
    const native = applicationLines(root, true, nativePage);
    const library = applicationLines(root, false, present ? libraryPage : undefined);
    console.log('Application lines, shared declarations counted once', { native, library });
    console.log('Page sizes in brotli bytes, esbuild / Rollup');
    const measured = await checkPages(present);
    const { budgets, problems } = parseBudgets(readFileSync(path.join(root, BUDGET_FILE), 'utf8'));
    const { rows } = await runSizeReport(root);
    const failures = [
      ...problems,
      ...verdict({ ...measured, lines: { native: native.total, library: library.total }, budgets, sizes: rows }),
    ];
    for (const failure of failures) console.error(failure);
    if (failures.length) process.exitCode = 1;
    else console.log('ADR 0053 passes');
  } finally {
    await stop();
  }
}

if (import.meta.main) {
  const root = process.cwd();
  const name = pages.find((page) => page === process.argv[2]);
  if (name && process.send) {
    try {
      process.send(await checkPage(root, name));
    } finally {
      await stop();
    }
  } else {
    const present = existsSync(path.join(root, libraryPage));
    if (!present) {
      console.error('Missing React library page (' + libraryPage + ')');
      process.exitCode = 1;
    }
    if (present || process.argv.includes('--available')) await compare(root, present);
  }
}
