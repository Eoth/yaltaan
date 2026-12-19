// The measures of the pilot form, the form of the library against the same form written with Angular Signal Forms
// alone, then on the schema and the rules of the library, and the form of these two alone beside them: the bytes each
// ships, the lines an application writes, what its types cost the type check, and the views each draws again after an
// action. Every figure is deterministic; the times, which are not, are taken apart, alone on the machine (time.ts).
//
// Bytes: each entry of entries/ bundled as an application build for production bundles it (scripts/lib/bundle.ts,
// esbuild and Rollup, minified, brotli, Angular's constants of development set to false), Angular's core and what it
// needs left out, as an Angular application already ships them; then the same entry with every package left out,
// which leaves the application's own code. Angular's build also runs its linker, which these bundlers do not: the
// directives of `@angular/forms`, declared for it, stay whether used or not, the classic forms' among them, so that
// the whole of Signal Forms is a bound from above. Its bound from below leaves out the classic module, which Signal
// Forms imports (FormGroup, FormArray, Validators, the value accessors): a build for production ships between the two.
// The form of the library ships no directive; one of Signal Forms (`[formField]`) is in both bounds.
//
// Usage: node bench/pilot/report.ts
import { stop } from 'esbuild-wasm';
import path from 'node:path';

import { BUNDLERS, bundleScenario, type Bundle } from '../../scripts/lib/bundle.ts';
import { PackageIndex } from '../../scripts/lib/packages.ts';
import { measure } from '../../scripts/size-report.ts';
import { countLines } from './lines.ts';
import { countRenders } from './renders.ts';
import { measureTypes } from './types.ts';

/** The entries of entries/, as the forms are named in the tables. */
export const ENTRIES = ['library', 'schema-rules', 'signal-forms', 'signal-forms-schema-rules'] as const;

/** What every Angular application ships already. */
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
  /** The files of the repository alone, every package left out; not measured again for a bound from below. */
  readonly own?: readonly number[];
}

/** One entry of entries/ bundled for production, under each bundler of `BUNDLERS`; one call at a time. */
export function bundleEntry(
  root: string,
  form: (typeof ENTRIES)[number],
  packages: PackageIndex,
  leftOut: { readonly external?: readonly string[]; readonly externalExact?: readonly string[] } = {},
): Promise<Bundle[]> {
  const { external = FRAMEWORK, externalExact } = leftOut;
  const entry = path.join(root, 'bench/pilot/entries', `${form}.ts`);
  const request = { root, entry, external, packages, define: ANGULAR_PRODUCTION };
  return bundleScenario(externalExact === undefined ? request : { ...request, externalExact });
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

/** The bytes of each entry of entries/, and of Signal Forms at its least. */
export async function measureBytes(root: string): Promise<Bytes[]> {
  const packages = new PackageIndex();
  const rows: Bytes[] = [];
  for (const form of ENTRIES) {
    const whole = await bundleEntry(root, form, packages);
    const own = await bundleEntry(root, form, packages, { external: ['@angular', '@yaltaan', ...FRAMEWORK] });
    const outside = own.flatMap((bundle) => bundle.modules).filter((module) => module.startsWith('node_modules/'));
    if (outside.length > 0) {
      throw new Error(`${form}: its own code holds ${outside.join(', ')}`);
    }
    rows.push({ form, whole: brotli(whole), own: brotli(own) });
  }
  for (const form of ['signal-forms', 'signal-forms-schema-rules'] as const) {
    const least = await bundleSignalFormsLeast(root, packages, form);
    const classic = least.flatMap((bundle) => bundle.modules).filter((module) => module.endsWith('/forms.mjs'));
    if (classic.length > 0) {
      throw new Error(`${form} at its least still holds ${classic.join(', ')}`);
    }
    rows.push({ form: `${form}, ${CLASSIC_FORMS} left out`, whole: brotli(least) });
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
    const rows = (await measureBytes(root)).map(({ form, whole, own }) => ({
      form,
      whole: cells(whole),
      own: own === undefined ? '' : cells(own),
    }));
    console.log(`## Bytes (minified, brotli)\n\n${table(rows)}\n`);
  } finally {
    await stop();
  }
  console.log(`## Lines of code\n\n${table(countLines(root))}\n`);
  console.log(`## Type cost (instantiations)\n\n${table(measureTypes(root))}\n`);
  console.log(`## Views drawn again\n\n${table(countRenders())}`);
}
