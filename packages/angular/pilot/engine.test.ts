// The pilot form written with Angular Signal Forms alone (form.ts), judged by the scenarios that judge the form of the
// library. The interaction scenarios (examples/pilot/interactions.ts), through the screen and the server of
// examples/pilot/replay.ts, as examples/pilot/interactions.test.ts plays them: every category of what the form shows
// compared after each action. And the acceptance scenarios (examples/pilot/scenarios.ts) that a form can hold, as
// examples/pilot/live.test.ts submits them: every issue, by code and path, the server asked only when nothing holds the
// values back; the validators written by hand stand or fall on them, where the interactions reach only a few. Not
// judged here: the values the form derives (the price with tax, the summary of the catalogue), read by no validator.
// Under Node without a DOM, each form in an injector of its own, destroyed once its scenario is played.
import '@angular/compiler';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createEnvironmentInjector, EnvironmentInjector, RendererFactory2, TransferState } from '@angular/core';
import { getTestBed, TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';

import { complete, interactions } from '../../../examples/pilot/interactions.ts';
import { rules } from '../../../examples/pilot/model.ts';
import { replay, type OpenEngine } from '../../../examples/pilot/replay.ts';
import { scenarios } from '../../../examples/pilot/scenarios.ts';
import { issuesOf, signalFormsEngine } from './engine.ts';
import { createPilotForm, emptySupplier, serverIssue, trimmed, type PilotForm, type Supplier } from './form.ts';

getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
// Without a DOM: no renderer, and no state carried over from a server render, which a resource looks for.
TestBed.configureTestingModule({
  providers: [
    { provide: RendererFactory2, useValue: null },
    { provide: TransferState, useValue: null },
  ],
});
const environment = TestBed.inject(EnvironmentInjector);

/** Plays `interaction` on the engine `open` builds in an injector of its own, destroyed afterwards. */
async function played(name: string, open: (injector: EnvironmentInjector) => OpenEngine): Promise<string[]> {
  const injector = createEnvironmentInjector([], environment);
  try {
    return await replay(
      interactions.find((each) => each.name === name)!,
      open(injector),
    );
  } finally {
    injector.destroy();
  }
}

for (const interaction of interactions) {
  test(`interaction on Signal Forms: ${interaction.name}`, async () => {
    assert.deepEqual(await played(interaction.name, signalFormsEngine), []);
  });
}

test("Signal Forms' own dirty and touched fail what needs them by value, and through a hidden sub-form", async () => {
  const failed: string[] = [];
  for (const interaction of interactions) {
    const wrong = await played(interaction.name, (injector) => signalFormsEngine(injector, 'signal-forms'));
    assert.ok(
      wrong.every((line) => / (dirty|touched|unsaved) /.test(line)),
      `${interaction.name}: ${wrong.find((line) => !/ (dirty|touched|unsaved) /.test(line))}`,
    );
    if (wrong.length > 0) {
      failed.push(interaction.name);
    }
  }
  // A value set back stays dirty: every input played alone fails, and so do the scenarios that set one back.
  const alone = interactions.filter((interaction) => interaction.name.startsWith('input alone: '));
  assert.deepEqual(
    alone.filter((interaction) => !failed.includes(interaction.name)).map((interaction) => interaction.name),
    [],
  );
  for (const name of ['dirty and touched', 'a sub-form shown after its step was checked']) {
    assert.ok(failed.includes(name), name);
  }
});

const keyOf = (issue: { readonly code: string; readonly path: unknown }): string =>
  `${issue.code} ${JSON.stringify(issue.path)}`;

// A request built by hand holds what no form holds, a key left out or an element without a key: judged on the schema
// and the rules alone (examples/pilot/form.test.ts).
for (const scenario of scenarios.filter((each) => each.request !== true)) {
  test(`scenario on Signal Forms: ${scenario.name}`, () => {
    const injector = createEnvironmentInjector([], environment);
    try {
      // Every input of the form given, an empty one as its input holds it; the legal name trimmed, as its input does
      // when it loses focus.
      const values = trimmed(complete(scenario.values) as unknown as Supplier);
      const pilot = createPilotForm(values, scenario.today, undefined, injector);
      const sent = pilot.submit();
      if (sent && scenario.server !== 'accepted') {
        pilot.answer([serverIssue(scenario.server)]);
      }
      const expected = scenario.issues.map((issue) => keyOf({ code: rules[issue.rule]!.code, path: issue.path }));
      assert.deepEqual(issuesOf(pilot).map(keyOf).sort(), expected.sort());
      const formIssues = scenario.issues.filter((issue) => rules[issue.rule]!.source !== 'server');
      assert.equal(sent, formIssues.length === 0, 'the values are sent once nothing holds them back');
    } finally {
      injector.destroy();
    }
  });
}

/** Runs `check` on a pilot form opened on `values` in an injector of its own, destroyed afterwards. */
async function onForm(
  values: Supplier,
  today: string,
  check: (pilot: PilotForm) => Promise<void> | void,
): Promise<void> {
  const injector = createEnvironmentInjector([], environment);
  try {
    await check(createPilotForm(values, today, undefined, injector));
  } finally {
    injector.destroy();
  }
}

/** A turn of the event loop: a submission ends once its action has answered, one turn later. */
const turn = (): Promise<unknown> => new Promise((resolve) => setImmediate(resolve));

const unreachable = scenarios.find((each) => each.server === 'unavailable')!;
const warning = keyOf({ code: rules['server-unavailable']!.code, path: [] });

test('a warning of the server holds nothing back: the same values are sent again', async () => {
  await onForm(complete(unreachable.values) as unknown as Supplier, unreachable.today, async (pilot) => {
    assert.ok(pilot.submit());
    pilot.answer([serverIssue('unavailable')]);
    await turn();
    assert.deepEqual(issuesOf(pilot).map(keyOf), [warning]);
    assert.ok(pilot.submit(), 'the form sends the same values again');
  });
});

test('a warning of the server goes once a value changes, with a discard, or with the next answer', async () => {
  const values = complete(unreachable.values) as unknown as Supplier;
  const warned = async (pilot: PilotForm): Promise<void> => {
    pilot.submit();
    pilot.answer([serverIssue('unavailable')]);
    await turn();
    assert.deepEqual(issuesOf(pilot).map(keyOf), [warning]);
  };
  await onForm(values, unreachable.today, async (pilot) => {
    await warned(pilot);
    const legalName = pilot.tree.company.legalName().value;
    legalName.set(`${legalName()} `);
    assert.deepEqual(issuesOf(pilot), [], 'a value typed');
    legalName.set(legalName().trimEnd());
    assert.deepEqual(issuesOf(pilot), [], 'and set back');
  });
  await onForm(values, unreachable.today, async (pilot) => {
    await warned(pilot);
    pilot.discard();
    assert.deepEqual(issuesOf(pilot), [], 'a discard');
  });
  await onForm(values, unreachable.today, async (pilot) => {
    await warned(pilot);
    pilot.submit();
    pilot.answer([serverIssue('iban-rejected')]);
    assert.deepEqual(issuesOf(pilot).map(keyOf), [keyOf(serverIssue('iban-rejected'))], 'the next answer');
  });
});

test('the billing box is checked when the form opens empty, as the catalogue says', async () => {
  await onForm(emptySupplier(), unreachable.today, (pilot) => {
    assert.equal(pilot.tree.company.billingSameAsHeadOffice().value(), true);
    assert.equal(pilot.tree.company.billingAddress().hidden(), true);
    assert.equal(pilot.unsaved(), false);
  });
});
