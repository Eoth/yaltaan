// What the measures of the pilot rest on: every declaration of the library's forms placed in the table of the line
// count, and a page counted with what it uses of its form, no more; the forms measured showing the same issues after
// every action measured, so that neither is faster by doing less; a view that renders again when what it reads changes;
// Signal Forms weighed without a directive left in it that Angular's build takes out, and with `[formField]` only where
// the table says so. The pilot budgets cover overlapping imports. Only the linked form counts their shared code
// once (ADR 0109).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { stop } from 'esbuild-wasm';

import { signal } from '@angular/core';
import { fc } from '@yaltaan/testing';

import { BUNDLERS, bundleScenario, type Bundle } from '../../scripts/lib/bundle.ts';
import { PackageIndex } from '../../scripts/lib/packages.ts';
import { BUDGET_FILE, measure, parseBudgets, PILOT, SCENARIO_DIR } from '../../scripts/size-report.ts';
import { FORMS, LEFT, supplierWith, TURNS, viewOf, WORKLOADS } from './forms.ts';
import { wiredByHand } from './by-hand.ts';
import {
  CHECKS,
  countPageLines,
  FORM,
  LIVE,
  ledBy,
  namesOf,
  PAGES_DIR,
  PLACES,
  SIGNAL_FORMS,
  unplaced,
  usedBy,
} from './lines.ts';
import { countRenders } from './renders.ts';
import { bundleBuilt, FRAMEWORK, pilotLimit, PILOT_REFERENCE } from './report.ts';

const root = process.cwd();

test('every declaration of the forms of the library is placed in the table of the line count', () => {
  for (const file of [LIVE, FORM]) {
    assert.deepEqual(unplaced(root, file), { missing: [], unknown: [] }, file);
  }
});

test('a page is counted with all it uses of its form, and nothing it does without', () => {
  const files = readdirSync(path.join(root, PAGES_DIR)).filter((file) => file.endsWith('.ts'));
  const counted = new Set<string>();
  for (const [entry, used, unused] of [
    ['library-page', ['liveSpec', 'holding', 'applicationSchema, parent', 'pilotRules', 'derivations'], ['Supplier']],
    ['signal-forms-page', ['openPilotForm', 'createPilotForm', 'Supplier', 'toServer'], ['applicationSchema, parent']],
    ['signal-forms-schema-rules-page', ['openPilotForm', 'createBridgeForm', 'pilotRules'], ['derivations']],
  ] as const) {
    const byHand = entry === 'signal-forms-page' ? wiredByHand : undefined;
    const declared = [...usedBy(root, `bench/pilot/entries/${entry}.ts`, byHand)];
    declared.forEach(([file]) => counted.add(file));
    const names = declared.flatMap(([, statements]) => [...statements].map((each) => namesOf(each).join(', ')));
    used.forEach((name) => assert.ok(names.includes(name), `${entry} uses ${name}`));
    // What only the tests, or a form without a page, use of the same files.
    for (const name of [...unused, 'submitLive', 'serverIssue', 'trimmed', 'liveEngine', 'submitApplication']) {
      assert.ok(!names.includes(name), `${entry} does without ${name}`);
    }
    // By another way: what the table of the forms of the library says of the same declarations.
    for (const file of [LIVE, FORM]) {
      for (const statement of declared.find(([each]) => each === file)?.[1] ?? []) {
        const name = namesOf(statement).join(', ');
        assert.match(PLACES[file]![name]!, /^(?:application|derived)$/, `${entry}: ${name}`);
      }
    }
    assert.ok(!declared.some(([file]) => file === CHECKS), `${entry}: the checks every form imports`);
  }
  assert.deepEqual(
    files.filter((file) => !counted.has(`${PAGES_DIR}/${file}`)),
    [],
    'every file of the pages is counted for one of them',
  );
  for (const { page, lines, templates, application } of countPageLines(root)) {
    assert.ok(templates > 0 && templates < lines && lines < application, page);
  }
});

test('the lines a comment leads are found in the form of Signal Forms', () => {
  assert.ok(ledBy(root, SIGNAL_FORMS, 'Requirement') > 0);
  assert.ok(ledBy(root, SIGNAL_FORMS, 'Workaround') > 0);
});

test('a view is drawn again when a value it reads changes, and only then', () => {
  const read = signal(1);
  const other = signal('a');
  const view = viewOf([read, other]);
  assert.equal(view.read(), 1, 'drawn once');
  assert.equal(view.read(), 1, 'nothing changed');
  read.set(1);
  assert.equal(view.read(), 1, 'the same value written again');
  read.set(2);
  assert.equal(view.read(), 2, 'a value changed');
  other.set('b');
  read.set(3);
  assert.equal(view.read(), 3, 'two values changed, drawn once');
});

test('the forms measured show the same issues after each action measured, a value changed then set back', () => {
  assert.ok(LEFT.length >= TURNS, 'a pass leaves each field once');
  for (const workload of WORKLOADS) {
    const values = supplierWith(workload.products);
    const shown = Object.entries(FORMS).map(([name, open]) => {
      const form = open(values);
      try {
        const issues: string[][] = [form.issues()];
        for (let turn = 0; turn < TURNS; turn += 1) {
          workload.act(form, turn);
          issues.push(form.issues());
        }
        return { name, issues };
      } finally {
        form.destroy();
      }
    });
    for (const { name, issues } of shown.slice(1)) {
      assert.deepEqual(issues, shown[0]!.issues, `${workload.name}: ${name}`);
    }
  }
});

test('the form of the library draws again no more views than Signal Forms after any action measured', () => {
  const renders = countRenders();
  for (const workload of WORKLOADS) {
    const of = (form: string) => renders.find((row) => row.workload === workload.name && row.form === form)!;
    const library = of('library');
    const signalForms = of('signal-forms');
    assert.equal(library.views, signalForms.views, `${workload.name}: the same views`);
    assert.ok(library.changed > 0, `${workload.name}: something drawn again`);
    assert.ok(library.changed <= signalForms.changed && library.setBack <= signalForms.setBack, workload.name);
  }
});

function checkBundlers(bundles: readonly Bundle[]): void {
  const names = bundles.map((bundle) => bundle.bundler);
  assert.deepEqual(names, BUNDLERS);
}

// A directive leaves the attribute its selector matches in the minified bundle.
function checkBindings(bundle: Bundle, expected: readonly string[], byHand: boolean): void {
  const { bundler, code, modules } = bundle;
  assert.ok(!code.includes('ngDeclare'), `${bundler}: a declaration was not linked`);
  const directives = ['formField', 'formRoot'].filter((name) => code.includes(`"${name}"`));
  assert.deepEqual(directives, expected, bundler);
  const own = modules.filter((module) => module.endsWith('/form-field-by-hand.ts'));
  assert.equal(own.length, byHand ? 1 : 0, `${bundler}: the directive written by hand`);
}

test("Signal Forms is weighed as Angular's build ships it, `[formField]` only in the bundles that say so", async () => {
  const packages = new PackageIndex();
  try {
    for (const [entry, byHand, expected] of [
      ['signal-forms-directive', false, ['formField']],
      ['signal-forms-page', false, ['formField']],
      ['signal-forms-page', true, []],
    ] as const) {
      for (const bundle of await bundleBuilt(root, entry, packages, { byHand })) {
        checkBindings(bundle, expected, byHand);
      }
    }
  } finally {
    await stop();
  }
});

test('the pilot limit is the last whole byte within one and a half times the reference', () => {
  fc.assert(
    fc.property(fc.nat(), (bytes) => {
      const limit = pilotLimit(bytes);
      assert.ok(Number.isInteger(limit));
      assert.ok(2 * limit <= 3 * bytes);
      assert.ok(2 * (limit + 1) > 3 * bytes);
    }),
  );
});

test('the linked pilot fits its limit and ships the modules of all six imports within their budgets', async () => {
  const { budgets, problems } = parseBudgets(readFileSync(path.join(root, BUDGET_FILE), 'utf8'));
  assert.deepEqual(problems, []);
  const calibrated = [...budgets.values()].filter((budget) => budget.basis === PILOT);
  assert.deepEqual(calibrated.map(({ scenario }) => scenario).sort(), [
    'yaltaan/angular-adapter',
    'yaltaan/core-issue',
    'yaltaan/core-result',
    'yaltaan/form-array',
    'yaltaan/form-realistic',
    'yaltaan/rules-five',
  ]);
  const packages = new PackageIndex();
  try {
    const reference = await bundleBuilt(root, PILOT_REFERENCE, packages);
    const library = await bundleBuilt(root, 'library', packages);
    checkBundlers(reference);
    checkBundlers(library);
    const limits = reference.map((bundle, at) => {
      checkBindings(bundle, [], false);
      checkBindings(library[at]!, [], false);
      const { bundler, modules, code } = bundle;
      assert.ok(
        modules.some((file) => file.startsWith('node_modules/@angular/forms/')),
        `${bundler}: forms missing`,
      );
      assert.ok(modules.includes('packages/angular/pilot/validators.ts'), `${bundler}: missing validators`);
      const imports = modules.filter((file) => file.startsWith('packages/') && file.includes('/dist/'));
      assert.deepEqual(imports, [], `${bundler}: Signal Forms imports the library`);
      const limit = pilotLimit(measure(code).brotli);
      const whole = measure(library[at]!.code).brotli;
      assert.ok(whole <= limit, `${bundler}: the library ships ${whole} B for a pilot limit of ${limit} B`);
      return limit;
    });
    for (const { scenario, brotli } of calibrated) {
      const entry = path.join(root, SCENARIO_DIR, `${scenario}.js`);
      const bundles = await bundleScenario({ root, entry, external: [...FRAMEWORK, '@angular/forms'], packages });
      checkBundlers(bundles);
      bundles.forEach((bundle, at) => {
        const where = `${scenario} under ${bundle.bundler}`;
        const own = bundle.modules.filter((module) => module.startsWith('packages/'));
        assert.ok(own.length > 0, `${where} ships no module of the library`);
        const missing = own.filter((module) => !library[at]!.modules.includes(module));
        assert.deepEqual(missing, [], `${where}: modules the pilot does not ship`);
        const bytes = measure(bundle.code).brotli;
        assert.ok(bytes <= brotli, `${where}: ${bytes} B for a budget of ${brotli} B`);
        assert.ok(brotli <= limits[at]!, `${where}: budget of ${brotli} B over the pilot limit of ${limits[at]} B`);
      });
    }
  } finally {
    await stop();
  }
});
