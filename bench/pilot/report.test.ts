// What the measures of the pilot rest on: every declaration of the library's forms placed in the table of the line
// count, and a page counted with what it uses of its form, no more; the forms measured showing the same issues after
// every action measured, so that neither is faster by doing less; a view that renders again when what it reads changes;
// Signal Forms weighed without a directive left in it that Angular's build takes out, and with `[formField]` only where
// the table says so. And what the budgets calibrated on the pilot rest on (ADR 0051): the pilot ships every module of
// the library their scenarios ship, and the rule of ADR 0010 holds on them together, against the least the same form
// written with Signal Forms alone ships.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { stop } from 'esbuild-wasm';

import { signal } from '@angular/core';

import { bundleScenario } from '../../scripts/lib/bundle.ts';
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
import { bundleBuilt, bundleEntry, bundleSignalFormsLeast, FRAMEWORK } from './report.ts';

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

test("Signal Forms is weighed as Angular's build ships it, `[formField]` only in the bundles that say so", async () => {
  const packages = new PackageIndex();
  // What a directive leaves in a minified bundle: the attribute its selector matches. `[formField]` brings the value
  // accessors and the checkbox validator of the classic forms with it, under Angular's own build as well.
  const directives = (code: string): string[] => ['formField', 'formRoot'].filter((name) => code.includes(`"${name}"`));
  try {
    for (const [entry, byHand, expected] of [
      ['signal-forms', false, []],
      ['signal-forms-directive', false, ['formField']],
      ['signal-forms-page', false, ['formField']],
      ['signal-forms-page', true, []],
    ] as const) {
      for (const { bundler, code, modules } of await bundleBuilt(root, entry, packages, { byHand })) {
        assert.ok(!code.includes('ngDeclare'), `${entry} under ${bundler}: a declaration not linked`);
        assert.deepEqual(directives(code), expected, `${entry} under ${bundler}`);
        const own = modules.filter((module) => module.endsWith('/form-field-by-hand.ts'));
        assert.equal(own.length, byHand ? 1 : 0, `${entry} under ${bundler}: the directive written by hand`);
      }
    }
  } finally {
    await stop();
  }
});

test('the pilot ships what its budgets bound, and they stay under 1.5 times the least of Signal Forms', async () => {
  const { budgets, problems } = parseBudgets(readFileSync(path.join(root, BUDGET_FILE), 'utf8'));
  assert.deepEqual(problems, []);
  const calibrated = [...budgets.values()].filter((budget) => budget.basis === PILOT);
  assert.ok(calibrated.length > 0, `no budget of ${BUDGET_FILE} says ${PILOT}`);
  const packages = new PackageIndex();
  try {
    const library = await bundleEntry(root, 'library', packages);
    for (const { scenario } of calibrated) {
      const entry = path.join(root, SCENARIO_DIR, `${scenario}.js`);
      const bundles = await bundleScenario({ root, entry, external: [...FRAMEWORK, '@angular/forms'], packages });
      bundles.forEach((bundle, at) => {
        const own = bundle.modules.filter((module) => module.startsWith('packages/'));
        assert.ok(own.length > 0, `${scenario} ships no module of the library under ${bundle.bundler}`);
        const shipped = library[at]!.modules;
        const missing = own.filter((module) => !shipped.includes(module));
        assert.deepEqual(missing, [], `${scenario}: modules the pilot does not ship under ${bundle.bundler}`);
      });
    }
    const together = calibrated.reduce((sum, budget) => sum + budget.brotli, 0);
    for (const bundle of await bundleSignalFormsLeast(root, packages)) {
      const least = measure(bundle.code).brotli;
      assert.ok(
        together <= 1.5 * least,
        `${together} B of budgets, Signal Forms at ${least} B under ${bundle.bundler}`,
      );
    }
  } finally {
    await stop();
  }
});
