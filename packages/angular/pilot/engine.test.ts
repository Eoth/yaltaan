// The pilot form written with Angular Signal Forms (form.ts), its validators written by hand (validators.ts) or the
// schema and the rules of the library (bridge.ts), each judged by the scenarios that judge the form of the library. The
// interaction scenarios (examples/pilot/interactions.ts), through the screen and the server of
// examples/pilot/replay.ts, as examples/pilot/interactions.test.ts plays them: every category of what the form shows
// compared after each action. And the acceptance scenarios (examples/pilot/scenarios.ts) that a form can hold, as
// examples/pilot/live.test.ts submits them: every issue, by code and path, the server asked only when nothing holds the
// values back; the validators written by hand stand or fall on them, where the interactions reach only a few. With
// them, the values the form derives, and what the server receives, read by the server's schema and compared with what
// the form of the library sends for the same values, an input left empty as nothing entered. Under Node without a DOM,
// each form in an injector of its own, destroyed once its scenario is played.
import '@angular/compiler';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import fc from 'fast-check';

import {
  ApplicationRef,
  createEnvironmentInjector,
  EnvironmentInjector,
  RendererFactory2,
  TransferState,
} from '@angular/core';
import { getTestBed, TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { parse } from '@yaltaan/schema';

import { applicationSchema, derivations } from '../../../examples/pilot/form.ts';
import { complete, interactions, ofThePause } from '../../../examples/pilot/interactions.ts';
import { submitLive } from '../../../examples/pilot/live.ts';
import { rules } from '../../../examples/pilot/model.ts';
import { replay, type OpenEngine } from '../../../examples/pilot/replay.ts';
import { scenarios } from '../../../examples/pilot/scenarios.ts';
import { issuesOf, signalFormsEngine } from './engine.ts';
import { createBridgeForm } from './bridge.ts';
import {
  emptySupplier,
  serverIssue,
  toServer,
  trimmed,
  type CreatePilotForm,
  type PilotForm,
  type Product,
  type Sent,
  type Supplier,
} from './form.ts';
import { createPilotForm } from './validators.ts';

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
async function played(
  name: string,
  open: (injector: EnvironmentInjector) => OpenEngine,
  options?: Parameters<typeof replay>[2],
): Promise<string[]> {
  const injector = createEnvironmentInjector([], environment);
  try {
    return await replay(
      interactions.find((each) => each.name === name)!,
      open(injector),
      options,
    );
  } finally {
    injector.destroy();
  }
}

/** The two forms of Signal Forms: its validators written by hand, or the schema and the rules of the library. */
const FORMS: Readonly<Record<string, CreatePilotForm>> = {
  'Signal Forms': createPilotForm,
  'Signal Forms on the schema and the rules': createBridgeForm,
};

for (const [form, create] of Object.entries(FORMS)) {
  for (const interaction of interactions) {
    test(`interaction on ${form}: ${interaction.name}`, async () => {
      const open = (injector: EnvironmentInjector): OpenEngine => signalFormsEngine(injector, 'product', create);
      assert.deepEqual(await played(interaction.name, open), []);
    });
  }
}

for (const [form, create] of Object.entries(FORMS)) {
  test(`${form}, asking the server without waiting for the pause, fails every scenario of the pause`, async () => {
    assert.ok(ofThePause.length > 0);
    const open = (injector: EnvironmentInjector): OpenEngine => signalFormsEngine(injector, 'product', create);
    for (const { name } of ofThePause) {
      const wrong = await played(name, open, { asksAtOnce: true });
      assert.ok(
        wrong.some((line) => line.includes(': requests ')),
        `${name}: ${wrong.join('; ')}`,
      );
    }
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

const absent = Symbol('absent');

/** What `values` hold at `path`, a list element found by its `key`; `absent` once anything on the way is missing. */
function valueAt(values: unknown, path: readonly unknown[]): unknown {
  let current = values;
  for (const segment of path) {
    if (typeof segment === 'object' && segment !== null) {
      const { key } = segment as { readonly key: unknown };
      current = Array.isArray(current) ? current.find((element: { key?: unknown }) => element?.key === key) : absent;
    } else {
      const object = current as Readonly<Record<string, unknown>> | null;
      const held = typeof object === 'object' && object !== null && Object.hasOwn(object, segment as string);
      current = held ? object[segment as string] : absent;
    }
    if (current === absent || current === undefined) {
      return absent;
    }
  }
  return current;
}

/** `value` without the inputs left empty, '' or `null`, which the server reads as nothing entered. */
function entered(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(entered);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, each]) => each !== '' && each !== null && each !== undefined)
      .map(([key, each]) => [key, entered(each)]),
  );
}

// A request built by hand holds what no form holds, a key left out or an element without a key: judged on the schema
// and the rules alone (examples/pilot/form.test.ts).
for (const [form, create] of Object.entries(FORMS)) {
  for (const scenario of scenarios.filter((each) => each.request !== true)) {
    test(`scenario on ${form}: ${scenario.name}`, () => {
      const injector = createEnvironmentInjector([], environment);
      try {
        // Every input of the form given, an empty one as its input holds it; the legal name trimmed, as its input does
        // when it loses focus.
        const values = trimmed(complete(scenario.values) as unknown as Supplier);
        const pilot = create(values, scenario.today, undefined, injector);
        const received: Sent[] = [];
        const sent = pilot.submit((value) => received.push(value));
        if (sent && scenario.server !== 'accepted') {
          pilot.answer([serverIssue(scenario.server)]);
        }
        const expected = scenario.issues.map((issue) => keyOf({ code: rules[issue.rule]!.code, path: issue.path }));
        assert.deepEqual(issuesOf(pilot).map(keyOf).sort(), expected.sort());
        const formIssues = scenario.issues.filter((issue) => rules[issue.rule]!.source !== 'server');
        assert.equal(sent, formIssues.length === 0, 'the values are sent once nothing holds them back');
        assert.equal(received.length, sent ? 1 : 0, 'the server receives the values once sent');
        const derived = toServer(pilot.tree().value());
        for (const { derivation, path, value } of scenario.derived) {
          const held = valueAt(derived, path);
          const shown = held === absent ? 'absent' : JSON.stringify(held);
          assert.ok(value === undefined ? held === absent : isDeepStrictEqual(held, value), `${derivation}: ${shown}`);
        }
        if (sent) {
          const read = parse(applicationSchema, received[0]);
          assert.ok(read.ok, `the server reads what it receives: ${JSON.stringify(read.ok || read.error)}`);
          const library = submitLive(
            scenario.values as Readonly<Record<string, unknown>>,
            () => 'accepted',
            scenario.today,
          );
          assert.deepEqual(entered(read.value), entered(library.sent), 'what the form of the library sends');
        }
      } finally {
        injector.destroy();
      }
    });
  }
}

test('the prices with tax and the summary of the catalogue are those the form of the library derives', () => {
  // Any number an input holds, one whose price with tax no number holds included, and a price of a thousandth, so that
  // the halves are reached.
  const amount = fc.oneof(
    fc.double({ noDefaultInfinity: true, noNaN: true }),
    fc.constantFrom(Number.MAX_VALUE, 1.7e308),
    fc.integer({ min: -1e9, max: 1e9 }).map((thousandths) => thousandths / 1000),
  );
  const product = fc.record({
    unitPrice: fc.option(amount),
    taxable: fc.boolean(),
    vatRate: fc.constantFrom<Product['vatRate']>(5.5, 10, 20, ''),
    volumeDiscounts: fc.array(fc.record({ discountPercent: fc.option(amount) }), { maxLength: 3 }),
  });
  // What a draft holds of the values derived before it was saved.
  const saved = fc.record({ priceIncludingVat: amount }, { requiredKeys: [] });
  fc.assert(
    fc.property(fc.array(fc.tuple(product, saved), { maxLength: 4 }), (drawn) => {
      const products = drawn.map(([each, derived], index): Product => ({
        ...derived,
        key: `p${index}`,
        reference: '',
        label: '',
        category: '',
        minimumQuantity: null,
        ...each,
        volumeDiscounts: each.volumeDiscounts.map((tier, at) => ({ key: `t${at}`, fromQuantity: null, ...tier })),
      }));
      const values = { ...emptySupplier(), catalogue: { currency: 'EUR', products } };
      const library = Object.values(derivations).reduce(
        (current, derive) => derive(current),
        values as unknown as Readonly<Record<string, unknown>>,
      );
      assert.deepEqual(toServer(values).catalogue, library['catalogue']);
    }),
  );
});

/** Runs `check` on the pilot form `create` opens on `values` in an injector of its own, destroyed afterwards. */
async function onForm(
  create: CreatePilotForm,
  values: Supplier,
  today: string,
  check: (pilot: PilotForm) => Promise<void> | void,
): Promise<void> {
  const injector = createEnvironmentInjector([], environment);
  try {
    await check(create(values, today, undefined, injector));
  } finally {
    injector.destroy();
  }
}

/** A turn of the event loop: a submission ends once its action has answered, one turn later. */
const turn = (): Promise<unknown> => new Promise((resolve) => setImmediate(resolve));

const unreachable = scenarios.find((each) => each.server === 'unavailable')!;
const warning = keyOf({ code: rules['server-unavailable']!.code, path: [] });

setFlagsFromString('--expose_gc');
const collect = runInNewContext('gc') as () => void;

for (const [form, create] of Object.entries(FORMS)) {
  test(`${form}: a warning of the server holds nothing back: the same values are sent again`, async () => {
    await onForm(create, complete(unreachable.values) as unknown as Supplier, unreachable.today, async (pilot) => {
      assert.ok(pilot.submit());
      pilot.answer([serverIssue('unavailable')]);
      await turn();
      assert.deepEqual(issuesOf(pilot).map(keyOf), [warning]);
      assert.ok(pilot.submit(), 'the form sends the same values again');
    });
  });

  test(`${form}: a warning of the server goes with a value changed, a discard, or the next answer`, async () => {
    const values = complete(unreachable.values) as unknown as Supplier;
    const warned = async (pilot: PilotForm): Promise<void> => {
      pilot.submit();
      pilot.answer([serverIssue('unavailable')]);
      await turn();
      assert.deepEqual(issuesOf(pilot).map(keyOf), [warning]);
    };
    await onForm(create, values, unreachable.today, async (pilot) => {
      await warned(pilot);
      const legalName = pilot.tree.company.legalName().value;
      legalName.set(`${legalName()} `);
      assert.deepEqual(issuesOf(pilot), [], 'a value typed');
      legalName.set(legalName().trimEnd());
      assert.deepEqual(issuesOf(pilot), [], 'and set back');
    });
    await onForm(create, values, unreachable.today, async (pilot) => {
      await warned(pilot);
      pilot.discard();
      assert.deepEqual(issuesOf(pilot), [], 'a discard');
    });
    await onForm(create, values, unreachable.today, async (pilot) => {
      await warned(pilot);
      pilot.submit();
      pilot.answer([serverIssue('iban-rejected')]);
      assert.deepEqual(issuesOf(pilot).map(keyOf), [keyOf(serverIssue('iban-rejected'))], 'the next answer');
    });
  });

  test(`${form}: the billing box is checked when the form opens empty, as the catalogue says`, async () => {
    await onForm(create, emptySupplier(), unreachable.today, (pilot) => {
      assert.equal(pilot.tree.company.billingSameAsHeadOffice().value(), true);
      assert.equal(pilot.tree.company.billingAddress().hidden(), true);
      assert.equal(pilot.unsaved(), false);
    });
  });

  test(`${form}: a form whose injector is destroyed leaves the memory`, async () => {
    // The state of the root, which holds the whole form: what a resource left behind keeps.
    const forms: WeakRef<object>[] = [];
    for (let count = 0; count < 10; count += 1) {
      await onForm(create, complete(unreachable.values) as unknown as Supplier, unreachable.today, (pilot) => {
        issuesOf(pilot);
        forms.push(new WeakRef(pilot.tree()));
      });
    }
    for (let round = 0; round < 5; round += 1) {
      TestBed.inject(ApplicationRef).tick();
      await turn();
      collect();
    }
    // The last one may still be held by the frame that made it.
    assert.ok(forms.filter((form) => form.deref() !== undefined).length <= 1);
  });
}
