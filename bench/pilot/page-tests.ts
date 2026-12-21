// The tests every page of the pilot passes, on the bundles report.ts weighs. The interaction scenarios
// (examples/pilot/interactions.ts) on the bundle of esbuild, played through the page and its own screen: what it shows
// after each action, whole. The acceptance scenarios (examples/pilot/scenarios.ts) on that of Rollup, their values
// typed one input after the other in a page opened empty, list items added by its buttons, then submitted: every issue
// beside its field, the derived values, and what the server receives, compared with what the form of the library sends.
// A value no input of a page can hold, a choice that is no option or a text its input cuts, is in a draft the page
// opens on instead.
import '@angular/compiler';
import { after, mock, test } from 'node:test';
import assert from 'node:assert/strict';

import { stop } from 'esbuild-wasm';

import { applicationSchema } from '../../examples/pilot/form.ts';
import { complete, edit, inputsOf, interactions } from '../../examples/pilot/interactions.ts';
import { submitLive } from '../../examples/pilot/live.ts';
import {
  askingPause,
  fields,
  lengths,
  options,
  pathPattern,
  rules,
  type PilotPath,
} from '../../examples/pilot/model.ts';
import { passTime, replay, type Placed } from '../../examples/pilot/replay.ts';
import { scenarios, type Scenario } from '../../examples/pilot/scenarios.ts';
import { serverIssue } from '../../packages/angular/pilot/form.ts';
import { CHOICES } from '../../packages/angular/pilot/pages/application.ts';
import { PackageIndex } from '../../scripts/lib/packages.ts';
import { parse } from '@yaltaan/schema';
import { importPage, NotHeld, openPage, pageEngine, type OpenPage, type PageModule } from './pages.ts';
import { bundleBuilt, type PAGES } from './report.ts';

type Values = Readonly<Record<string, unknown>>;
type Expected = Scenario['issues'][number];

/**
 * Where a page shows an issue: beside the boxes of a list of choices for one of its choices; nowhere for the key of a
 * list item, which the page gives and no user sees.
 */
function shownAt({ path }: Expected): PilotPath | undefined {
  if (fields[pathPattern(path)]?.identity === true) {
    return undefined;
  }
  return fields[pathPattern(path.slice(0, -1))]?.kind === 'choices' ? path.slice(0, -1) : path;
}

const keyOf = (code: string, path: unknown): string => `${code} ${JSON.stringify(path)}`;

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

const at = (values: unknown, path: PilotPath): unknown =>
  path.reduce<unknown>(
    (value, segment) =>
      typeof segment === 'object'
        ? (value as readonly Values[]).find((each) => each['key'] === segment.key)
        : (value as Values)[segment],
    values,
  );

/** The lists of `values`, each before the lists its items hold. */
function listsOf(values: unknown, path: PilotPath = []): PilotPath[] {
  if (Array.isArray(values)) {
    const items = values as readonly Values[];
    return typeof items[0] === 'object' || path.at(-1) !== 'roles'
      ? [path, ...items.flatMap((item) => listsOf(item, [...path, { key: item['key'] as string }]))]
      : [];
  }
  return typeof values === 'object' && values !== null
    ? Object.entries(values).flatMap(([name, value]) => listsOf(value, [...path, name]))
    : [];
}

const BOXES: readonly PilotPath[] = [
  ['company', 'billingSameAsHeadOffice'],
  ['company', 'hasParentCompany'],
];

/** Types `values` in `page`, opened empty: the boxes that show a sub-form first, so that its inputs are there. */
export async function typed(page: OpenPage, values: Values): Promise<void> {
  const shown = edit(edit(values, BOXES[0]!, false), BOXES[1]!, true);
  BOXES.forEach((box) => page.enter(box, at(shown, box)));
  await page.settle();
  for (const list of listsOf(values)) {
    for (const { key } of at(values, list) as readonly { readonly key: string }[]) {
      const random = mock.method(crypto, 'randomUUID', () => key as ReturnType<typeof crypto.randomUUID>);
      page.press('Add', list);
      random.mock.restore();
    }
    await page.settle();
  }
  page.enterAll(
    inputsOf(shown)
      .filter((path) => !BOXES.includes(path))
      .map((path) => [path, at(shown, path)]),
  );
  BOXES.forEach((box) => page.enter(box, at(values, box)));
  await page.settle();
}

/** The derived values a page shows, by their patterns: where, and among how many beside it. */
const DERIVED: Readonly<Record<string, readonly [at: 'item' | 'page', index: number, of: number]>> = {
  'catalogue.products[*].priceIncludingVat': ['item', 0, 1],
  'catalogue.summary.productCount': ['page', 0, 2],
  'catalogue.summary.highestDiscount': ['page', 1, 2],
};

/** The text of the derived value at `path`, which the page must hold; `undefined` for one it shows in an input. */
function derivedShown(page: OpenPage, path: PilotPath): string | undefined {
  const place = DERIVED[pathPattern(path)];
  if (place === undefined) {
    return undefined;
  }
  const [where, index, of] = place;
  const texts = where === 'item' ? page.outputs(path.slice(0, -1)) : page.outputs();
  assert.equal(texts.length, of, `${pathPattern(path)}: the derived values shown there`);
  return texts[index]!;
}

const offered = (pattern: string): readonly (string | number)[] =>
  pattern.endsWith('.country') ? CHOICES.countries : options[pattern]!;

/** Whether `text` is a day of the calendar. */
function isDay(text: string): boolean {
  const day = new Date(`${text}T00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text) && text.length === 10;
}

const SUB_FORM = /^company\.(?:billingAddress|parent)\./;

/**
 * Whether an input holds `value`: a choice among those its field offers, each once, a day of the calendar, and with
 * `cut`, on a page whose inputs have a `maxlength`, a text of the length the catalogue gives; but in a sub-form where
 * nothing is entered yet, which nothing checks.
 */
function held(path: PilotPath, value: unknown, cut: boolean): boolean {
  const pattern = pathPattern(path);
  if (value === '' || value === null) {
    return true;
  }
  switch (fields[pattern]!.kind) {
    case 'choice':
      return offered(pattern).includes(value as string | number);
    case 'choices':
      return (value as readonly string[]).every(
        (each, index, all) => offered(`${pattern}[*]`).includes(each) && all.indexOf(each) === index,
      );
    case 'date':
      return isDay(value as string);
    case 'text':
      return !cut || SUB_FORM.test(pattern) || (value as string).length <= lengths[pattern]!;
    default:
      return true;
  }
}

/** A server that finds nothing wrong while the user types. */
const agrees = { siren: () => Promise.resolve([]) };

async function accepted(module: PageModule, scenario: Scenario): Promise<boolean> {
  const values = complete(scenario.values);
  let page = openPage(module, undefined, scenario.today, agrees);
  let byHand = true;
  try {
    try {
      await typed(page, values);
    } catch (error) {
      if (!(error instanceof NotHeld)) {
        throw error;
      }
      page.destroy();
      byHand = false;
      page = openPage(module, values, scenario.today, agrees);
    }
    // The server answers about the SIREN before the submission, which waits for it.
    await passTime(askingPause, [page]);
    const sent = page.submit();
    await page.settle();
    if (sent && scenario.server !== 'accepted') {
      page.place!([serverIssue(scenario.server) as Placed]);
      await page.settle();
    }
    const expected = scenario.issues.flatMap((issue) => {
      const where = shownAt(issue);
      return where === undefined ? [] : [keyOf(rules[issue.rule]!.code, where)];
    });
    const { shown } = page.look();
    assert.deepEqual(shown.map((issue) => keyOf(issue.rule, issue.path)).sort(), expected.sort());
    const ofTheForm = scenario.issues.filter((issue) => rules[issue.rule]!.source !== 'server');
    assert.equal(sent, ofTheForm.length === 0, 'the values are sent once nothing holds them back');
    for (const { derivation, path, value } of scenario.derived) {
      const text = derivedShown(page, path);
      if (text !== undefined) {
        assert.equal(text, String(value ?? ''), derivation);
      }
    }
    if (sent) {
      const read = parse(applicationSchema, page.sent[0]);
      assert.ok(read.ok, `the server reads what it receives: ${JSON.stringify(read.ok || read.error)}`);
      const library = submitLive(scenario.values as Values, () => 'accepted', scenario.today);
      assert.deepEqual(entered(read.value), entered(library.sent), 'what the form of the library sends');
    }
    return byHand;
  } finally {
    page.destroy();
  }
}

/** Registers the tests of `name`, an entry of entries/, `[formField]` written by hand in its place with `byHand`. */
export async function testPage(name: (typeof PAGES)[number], byHand = false): Promise<void> {
  const root = process.cwd();
  const bundles = await bundleBuilt(root, name, new PackageIndex(), { byHand });
  after(stop);
  const [esbuild, rollup] = await Promise.all(bundles.map((bundle) => importPage(root, bundle.code)));
  const form = byHand ? `${name}, without [formField]` : name;

  for (const interaction of interactions) {
    test(`interaction on ${form}: ${interaction.name}`, async () => {
      const { open, close } = pageEngine(esbuild!);
      try {
        assert.deepEqual(await replay(interaction, open), []);
      } finally {
        close();
      }
    });
  }

  const typedByHand: string[] = [];
  const possible = scenarios.filter((scenario) => scenario.request !== true);
  for (const scenario of possible) {
    test(`scenario typed in ${form}: ${scenario.name}`, async () => {
      if (await accepted(rollup!, scenario)) {
        typedByHand.push(scenario.name);
      }
    });
  }

  test(`${form}: the scenarios opened as a draft are those with a value no input holds`, () => {
    // Of the pages, that of Signal Forms alone gives its inputs a `maxlength`, through `[formField]`.
    const cut = name === 'signal-forms-page' && !byHand;
    const holdable = possible.filter(({ values }) => {
      const whole = complete(values);
      return inputsOf(whole).every((path) => held(path, at(whole, path), cut));
    });
    assert.deepEqual(
      typedByHand,
      holdable.map((scenario) => scenario.name),
    );
    assert.deepEqual([holdable.length, possible.length], [cut ? 221 : 241, 264]);
  });
}
