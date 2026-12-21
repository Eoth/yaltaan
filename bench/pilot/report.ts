// The measures of the pilot form, the form of the library against the same form written with Angular Signal Forms
// alone, then on the schema and the rules of the library, and the form of these two alone beside them: the bytes each
// ships, the lines an application writes, what its types cost the type check, and the views each draws again after an
// action. Every figure is deterministic; the times, which are not, are taken apart, alone on the machine (time.ts).
//
// Bytes: each entry of entries/ bundled as an application build for production bundles it (scripts/lib/bundle.ts,
// esbuild and Rollup, minified, brotli, Angular's constants of development set to false), its components compiled and
// the directives of `@angular/forms` linked as Angular's build does both (angular-build.ts), Angular's core and what it
// needs left out; then the same entry with every package left out, which leaves the application's own code. A form is
// weighed alone, then in the page that shows it. The form of the library
// ships no directive that connects an input to a node: its page writes one (`NodeControl`). That of Signal Forms
// (`[formField]`) is weighed with the form alone, and by the page without it, a directive written by hand in its place
// (packages/angular/pilot/pages/form-field-by-hand.ts).
//
// Leaving Angular's core out weighs a page in an application that already ships all of the core the page uses. A
// bundler keeps of the core what the application uses, and the pages do not use the same: Signal Forms runs on
// `resource` and `linkedSignal`, `[formField]` on instructions of its own. So each page is weighed as well as the whole
// of an application, Angular included, over the same application whose page shows nothing: an application that uses
// those parts already pays less. Neither figure is a bound: a page added to an application is compressed with the rest
// of it, and shares its words. They tell the pages apart, in the two applications that differ most.
//
// Last, Signal Forms as ADR 0051 took it for the basis of the
// budgets, a bound from below without Angular's linker: the directives of the classic forms and of Signal Forms kept,
// used or not, the classic module (FormGroup, Validators, the value accessors) left out.
//
// Usage: node bench/pilot/report.ts
import { stop } from 'esbuild-wasm';
import path from 'node:path';

import { BUNDLERS, bundleScenario, type Bundle, type BundleRequest } from '../../scripts/lib/bundle.ts';
import { PackageIndex } from '../../scripts/lib/packages.ts';
import { measure } from '../../scripts/size-report.ts';
import { angularBuild } from './angular-build.ts';
import { wiredByHand } from './by-hand.ts';
import { countLines, countPageLines } from './lines.ts';
import { countRenders } from './renders.ts';
import { measureTypes } from './types.ts';

/** The forms of entries/, as the tables name them. */
export const ENTRIES = [
  'library',
  'schema-rules',
  'signal-forms',
  'signal-forms-directive',
  'signal-forms-schema-rules',
] as const;

/** The pages of entries/, each the form of its name in a page (packages/angular/pilot/pages). */
export const PAGES = ['library-page', 'signal-forms-page', 'signal-forms-schema-rules-page'] as const;

/** The application that shows a page of entries/, whole, and the one whose page shows nothing. */
const APPLICATIONS = {
  'library-page': 'library-application',
  'signal-forms-page': 'signal-forms-application',
  'signal-forms-schema-rules-page': 'signal-forms-schema-rules-application',
} as const;
const EMPTY = 'empty-application';

/** An entry of entries/, by its name. */
type Entry =
  (typeof ENTRIES)[number] | (typeof PAGES)[number] | (typeof APPLICATIONS)[(typeof PAGES)[number]] | typeof EMPTY;

/** What Angular and the packages it needs give an application, whatever forms it shows. */
export const FRAMEWORK = ['@angular/core', '@angular/common', '@angular/platform-browser', 'rxjs'];

/** The constants an Angular build for production sets, so that the code meant for development leaves the bundle. */
const ANGULAR_PRODUCTION = {
  ngDevMode: 'false',
  ngJitMode: 'false',
  ngI18nClosureMode: 'false',
  ngServerMode: 'false',
};

/** The classic module of `@angular/forms`, which Signal Forms imports from: left out, Signal Forms' least. */
const CLASSIC_FORMS = '@angular/forms';

/** What a form ships, in bytes minified and brotli-compressed, under each bundler of `BUNDLERS`, in that order. */
export interface Bytes {
  readonly form: string;
  /** The whole entry, Angular's core left out. */
  readonly whole: readonly number[];
  /** Of a page, its application whole, Angular included, over the one whose page shows nothing. */
  readonly overEmpty?: readonly number[];
  /** The files of the repository alone, every package left out; not measured again for the basis of the budgets. */
  readonly own?: readonly number[];
}

/** What a bundle leaves out, Angular's core when not said, and what is made of a module before it is bundled. */
type Bundling = Partial<Pick<BundleRequest, 'external' | 'externalExact' | 'source'>>;

/** One entry of entries/ bundled for production, under each bundler of `BUNDLERS`; one call at a time. */
export function bundleEntry(
  root: string,
  entry: Entry,
  packages: PackageIndex,
  bundling: Bundling = {},
): Promise<Bundle[]> {
  const file = path.join(root, 'bench/pilot/entries', `${entry}.ts`);
  return bundleScenario({ root, entry: file, external: FRAMEWORK, packages, define: ANGULAR_PRODUCTION, ...bundling });
}

/** An entry as Angular's build ships it; with `byHand`, a page of Signal Forms without its `[formField]`. */
export function bundleBuilt(
  root: string,
  entry: Entry,
  packages: PackageIndex,
  { byHand = false, external = FRAMEWORK }: { readonly byHand?: boolean; readonly external?: readonly string[] } = {},
): Promise<Bundle[]> {
  return bundleEntry(root, entry, packages, { external, source: angularBuild(root, byHand ? wiredByHand : undefined) });
}

/** Signal Forms at its least: an entry of Signal Forms with the classic module of `@angular/forms` left out. */
export function bundleSignalFormsLeast(
  root: string,
  packages: PackageIndex,
  form: (typeof ENTRIES)[number] = 'signal-forms',
): Promise<Bundle[]> {
  return bundleEntry(root, form, packages, { externalExact: [CLASSIC_FORMS] });
}

const brotli = (bundles: readonly Bundle[]): number[] => bundles.map((bundle) => measure(bundle.code).brotli);

/** The bytes of each form and of each page, then of Signal Forms as the basis of the budgets takes it. */
export async function measureBytes(root: string): Promise<Bytes[]> {
  const packages = new PackageIndex();
  const rows: Bytes[] = [];
  const empty = brotli(await bundleBuilt(root, EMPTY, packages, { external: [] }));
  const overEmpty = async (application: Entry, byHand: boolean): Promise<number[]> => {
    const bundles = await bundleBuilt(root, application, packages, { byHand, external: [] });
    return brotli(bundles).map((bytes, at) => bytes - empty[at]!);
  };
  const weigh = async (entry: Entry, byHand = false): Promise<void> => {
    const form = byHand ? `${entry}, without [formField]` : entry;
    const whole = await bundleBuilt(root, entry, packages, { byHand });
    const own = await bundleBuilt(root, entry, packages, {
      byHand,
      external: ['@angular', '@yaltaan', ...FRAMEWORK],
    });
    const outside = own.flatMap((bundle) => bundle.modules).filter((module) => module.startsWith('node_modules/'));
    if (outside.length > 0) {
      throw new Error(`${form}: its own code holds ${outside.join(', ')}`);
    }
    const application = (APPLICATIONS as Readonly<Record<string, Entry>>)[entry];
    const over = application === undefined ? {} : { overEmpty: await overEmpty(application, byHand) };
    rows.push({ form, whole: brotli(whole), ...over, own: brotli(own) });
  };
  for (const entry of [...ENTRIES, ...PAGES]) {
    await weigh(entry);
    if (entry.startsWith('signal-forms') && entry.endsWith('-page')) {
      await weigh(entry, true);
    }
  }
  for (const form of ['signal-forms', 'signal-forms-schema-rules'] as const) {
    const least = await bundleSignalFormsLeast(root, packages, form);
    const classic = least.flatMap((bundle) => bundle.modules).filter((module) => module.endsWith('/forms.mjs'));
    if (classic.length > 0) {
      throw new Error(`${form} at its least still holds ${classic.join(', ')}`);
    }
    rows.push({ form: `${form}, basis of the budgets: not linked, ${CLASSIC_FORMS} left out`, whole: brotli(least) });
  }
  return rows;
}

const table = (rows: readonly object[]): string => {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const at = (row: object, column: string): unknown => (row as Readonly<Record<string, unknown>>)[column];
  const cell = (value: unknown): string => (value === undefined ? '' : String(value));
  return [
    `| ${columns.join(' | ')} |`,
    `|${columns.map(() => '---').join('|')}|`,
    ...rows.map((row) => `| ${columns.map((column) => cell(at(row, column))).join(' | ')} |`),
  ].join('\n');
};

if (import.meta.main) {
  const root = process.cwd();
  try {
    const cells = (bytes: readonly number[]): string =>
      bytes.map((each, at) => `${each} (${BUNDLERS[at]})`).join(' / ');
    const rows = (await measureBytes(root)).map(({ form, whole, overEmpty, own }) => ({
      form,
      "Angular's core left out": cells(whole),
      'its application over an empty one': overEmpty === undefined ? '' : cells(overEmpty),
      own: own === undefined ? '' : cells(own),
    }));
    console.log(`## Bytes (minified, brotli)\n\n${table(rows)}\n`);
  } finally {
    await stop();
  }
  console.log(`## Lines of code\n\n${table(countLines(root))}\n`);
  console.log(`## Lines of code of the pages\n\n${table(countPageLines(root))}\n`);
  console.log(`## Type cost (instantiations)\n\n${table(measureTypes(root))}\n`);
  console.log(`## Views drawn again\n\n${table(countRenders())}`);
}
