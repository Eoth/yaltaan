// The pages of the pilot side by side: the same fields, the same choices, the same words and the same issues tied to
// their inputs, whichever form they show, so that none is lighter or shorter by showing less. Where they differ, by
// table: the bounds an input gives the browser and the inputs marked as required, and what each shows of an entry the
// browser cannot read. And what no scenario plays: an item added by its button, a number typed key by key, a choice of
// a draft that is no option, the legal name sent by the Enter key, an error of the server on the whole form, a page
// closed before the server is asked.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';

import '@angular/compiler';
import { stop } from 'esbuild-wasm';

import { complete, edit, inputsOf } from '../../examples/pilot/interactions.ts';
import {
  askingPause,
  fields,
  options,
  pathPattern,
  type FieldKind,
  type PilotPath,
} from '../../examples/pilot/model.ts';
import { passTime } from '../../examples/pilot/replay.ts';
import { frenchSupplier, germanSupplier } from '../../examples/pilot/scenarios.ts';
import { PackageIndex } from '../../scripts/lib/packages.ts';
import { importPage, NAMES, openPage, type OpenPage, type PageModule } from './pages.ts';
import { bundleBuilt } from './report.ts';

const root = process.cwd();
const packages = new PackageIndex();
const modules: [string, PageModule][] = [];
for (const [name, byHand] of [
  ['library-page', false],
  ['signal-forms-page', false],
  ['signal-forms-page', true],
  ['signal-forms-schema-rules-page', false],
  ['signal-forms-schema-rules-page', true],
] as const) {
  const [bundle] = await bundleBuilt(root, name, packages, { byHand });
  modules.push([byHand ? `${name}, without [formField]` : name, await importPage(root, bundle!.code)]);
}
after(stop);

/** The day of the drafts, whose documents are recent enough. */
const TODAY = '2026-10-23';

/** What is entered in an input of each kind, other than what it holds while it is empty; a choice takes an option. */
const OTHER: Partial<Record<FieldKind, unknown>> = {
  text: 'x',
  number: 7,
  'whole-number': 7,
  boolean: true,
  choices: ['sales'],
  date: '2026-10-05',
};

const at = (values: unknown, path: PilotPath): unknown =>
  path.reduce<unknown>(
    (value, segment) =>
      typeof segment === 'object'
        ? (value as readonly { readonly key: string }[]).find((each) => each.key === segment.key)
        : (value as Readonly<Record<string, unknown>>)[segment],
    values,
  );
const agrees = { siren: () => Promise.resolve([]) };

/**
 * What `element` holds, one line per element or text: its name, what it says to assistive technology, its texts. What
 * the pages say apart, `required` and the bounds of an input, is in `NATIVE`.
 */
function outline(element: Element, depth = 0): string[] {
  const attributes = [
    'type',
    'role',
    'aria-label',
    'aria-invalid',
    'aria-current',
    'step',
    'disabled',
    'hidden',
    'value',
  ]
    .filter((name) => element.hasAttribute(name))
    .map((name) => ` ${name}=${element.getAttribute(name)}`);
  const described = element.hasAttribute('aria-describedby') ? ' described' : '';
  const line = `${'  '.repeat(depth)}${element.localName}${attributes.join('')}${described}`;
  // The issues of one field in one order: the catalogue gives them none.
  const children = [...element.childNodes];
  if (element.localName === 'ul') {
    children.sort((one, other) => (one.textContent! < other.textContent! ? -1 : 1));
  }
  const below = children.flatMap((child) =>
    child.nodeType === 1
      ? // The style that tells `[formField]` a date half typed was cleared: nothing the user sees.
        (child as Element).localName === 'style'
        ? []
        : outline(child as Element, depth + 1)
      : child.nodeType === 3 && child.textContent!.trim() !== ''
        ? [`${'  '.repeat(depth + 1)}"${child.textContent!.trim()}"`]
        : [],
  );
  return [line, ...below];
}

/** Opens each page on `opens`, or empty, plays `on` on it, then closes it: what `on` gives, page by page. */
async function each<T>(opens: Readonly<Record<string, unknown>> | undefined, on: (page: OpenPage) => Promise<T>) {
  const given: [string, T][] = [];
  for (const [name, module] of modules) {
    const page = openPage(module, opens, TODAY, agrees);
    try {
      // The server has answered about the SIREN: no check starts from then on, whatever the time a test takes.
      await passTime(askingPause, [page]);
      given.push([name, await on(page)]);
    } finally {
      page.destroy();
    }
  }
  return given;
}

test('the pages name every field, group and list of the catalogue the user sees, and no other', () => {
  const seen = Object.entries(fields).filter(
    ([pattern, { step, kind, identity, derived }]) =>
      !identity && !derived && !(kind === 'object' && pattern === step) && !pattern.endsWith('.roles[*]'),
  );
  assert.deepEqual(Object.keys(NAMES).sort(), seen.map(([pattern]) => pattern).sort());
});

for (const [draft, opens] of [
  ['an empty form', undefined],
  ['a whole draft', complete(frenchSupplier)],
] as const) {
  test(`the pages show the same on ${draft}, opened then submitted`, async () => {
    const [first, ...others] = await each(opens, async (page) => {
      const opened = outline(page.host);
      page.submit();
      await page.settle();
      return { opened, submitted: outline(page.host) };
    });
    for (const [name, shown] of others) {
      assert.deepEqual(shown, first![1], name);
    }
  });
}

/** The attributes by which an input tells the browser, and assistive technology, what it takes: how many on a page. */
const NATIVE: Readonly<Record<string, Readonly<Record<'required' | 'maxlength' | 'min' | 'max', number>>>> = {
  'library-page': { required: 4, maxlength: 0, min: 0, max: 0 },
  'signal-forms-page': { required: 35, maxlength: 34, min: 9, max: 3 },
  'signal-forms-page, without [formField]': { required: 35, maxlength: 0, min: 0, max: 0 },
  'signal-forms-schema-rules-page': { required: 4, maxlength: 0, min: 0, max: 0 },
  'signal-forms-schema-rules-page, without [formField]': { required: 4, maxlength: 0, min: 0, max: 0 },
};

test('each page marks as required, and bounds, as many inputs as the table says', async () => {
  const seen = await each(complete(frenchSupplier), (page) => {
    const inputs = [...page.host.querySelectorAll('input, select')];
    const count = (name: string): number => inputs.filter((input) => input.hasAttribute(name)).length;
    const [required, maxlength, min, max] = ['required', 'maxlength', 'min', 'max'].map(count);
    return Promise.resolve({ required, maxlength, min, max });
  });
  assert.deepEqual(Object.fromEntries(seen), NATIVE);
});

const LISTS: readonly PilotPath[] = [
  ['contacts'],
  ['catalogue', 'products'],
  ['catalogue', 'products', { key: 'p1' }, 'volumeDiscounts'],
  ['documents'],
];

test('Add gives an empty item on every page, unchanged until something is entered in it, and once erased', async () => {
  const [first, ...others] = await each(complete(frenchSupplier), async (page) => {
    const shown: unknown[] = [];
    for (const list of LISTS) {
      page.press('Add', list);
      await page.settle();
      const { key } = (at(page.held(), list) as readonly { readonly key: string }[]).at(-1)!;
      const item = [...list, { key }];
      const inputs = inputsOf(page.held()).filter(
        (path) => JSON.stringify(path.slice(0, item.length)) === JSON.stringify(item),
      );
      assert.ok(inputs.length > 1, `${JSON.stringify(list)}: ${inputs.length} inputs`);
      const empty = JSON.stringify(at(page.held(), item));
      const changed = (): string[] => page.look().dirty.map((path) => JSON.stringify(path));
      assert.ok(page.look().unsaved, 'an item added is an unsaved change');
      assert.deepEqual(changed(), [], `${JSON.stringify(list)}: an item just added`);
      for (const path of inputs) {
        const before = at(page.held(), path);
        page.enter(path, OTHER[fields[pathPattern(path)]!.kind] ?? options[pathPattern(path)]![0]);
        await page.settle();
        assert.deepEqual(changed(), [JSON.stringify(path)], 'the input entered in');
        page.enter(path, before);
        await page.settle();
        assert.deepEqual(changed(), [], `${JSON.stringify(path)} erased`);
      }
      assert.equal(JSON.stringify(at(page.held(), item)), empty, 'the values of an item erased');
      // Signal Forms marks each item with a symbol, which a copy leaves out.
      shown.push({ ...structuredClone(at(page.held(), item) as object), key: '' }, outline(page.host));
    }
    return shown;
  });
  for (const [name, shown] of others) {
    assert.deepEqual(shown, first![1], name);
  }
});

/** Tells `input` that the browser found its entry unreadable, or readable again, as `[formField]` listens to it. */
function restyled(input: HTMLInputElement, animationName: 'ng-valid' | 'ng-invalid'): void {
  const { Event } = input.ownerDocument.defaultView!;
  input.dispatchEvent(Object.assign(new Event('animationstart', { bubbles: true }), { animationName }));
}

/**
 * Types in the input of `path`, which keeps the focus, an entry the browser cannot read, as `1e` in a number: its
 * value is ''. The browser tells of it by an `input` event when the value `was` another one; else by the style of an
 * invalid input alone, whose animation `[formField]` listens to, and which jsdom does not play: from the next frame on,
 * the input `drawn` again.
 */
function typeUnread(page: OpenPage, path: PilotPath, was: boolean, drawn = true): HTMLInputElement {
  const input = page.field(path).querySelector('input')!;
  const { Event } = input.ownerDocument.defaultView!;
  assert.equal(input.value !== '', was, 'the input holds a value before, or none');
  Object.defineProperty(input, 'validity', { configurable: true, value: { badInput: true, valid: false } });
  input.value = '';
  if (was) {
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  if (drawn) {
    restyled(input, 'ng-invalid');
  }
  return input;
}

const UNREAD = [
  ['a number half typed', ['company', 'parent', 'ownershipPercent'], 75, true],
  ['a date half erased', ['company', 'foundedOn'], '2001-04-05', true],
  ['a date half typed in an empty input', ['terms', 'validTo'], '2027-06-01', false],
] as const;

/** The codes of the issues shown beside the input of `path`, in the order of the alphabet. */
const beside = (page: OpenPage, path: PilotPath): string[] =>
  page
    .look()
    .shown.filter((issue) => JSON.stringify(issue.path) === JSON.stringify(path))
    .map((issue) => issue.rule)
    .sort();

const PARSE = UNREAD.map(() => [['parse'], false] as const);
const BY_HAND = [
  [['schema.invalid_type'], true],
  [['pilot.invalid_date'], true],
  [['pilot.invalid_date'], true],
] as const;

/**
 * What each page shows of the entries of `UNREAD`, in their order: the codes beside the input, then whether the input
 * shows changed. `[formField]` keeps the value the field held and says the entry is no value; the pages that connect
 * their inputs by hand hold a value no check takes, which the schema, a validator or a rule refuses by its own code.
 */
const SHOWN: Readonly<Record<string, readonly (readonly [codes: readonly string[], changed: boolean])[]>> = {
  'library-page': [
    [['schema.invalid_type'], true],
    [['schema.invalid_type'], true],
    [['rules.ordered', 'schema.invalid_type'], true],
  ],
  'signal-forms-page': PARSE,
  'signal-forms-page, without [formField]': BY_HAND,
  'signal-forms-schema-rules-page': PARSE,
  'signal-forms-schema-rules-page, without [formField]': BY_HAND,
};

UNREAD.forEach(([entry, path, right, was], index) => {
  test(`${entry} is an issue beside its input, and holds the submission back until it is typed whole`, async () => {
    const opens = was ? complete(germanSupplier) : edit(complete(germanSupplier), path, '');
    const seen = await each(opens, async (page) => {
      const input = typeUnread(page, path, was);
      // By the Enter key first, the focus kept, then by the button, once the input is left.
      const enter = page.sendFrom(path);
      await page.settle();
      const atOnce = beside(page, path);
      page.leave(path);
      await page.settle();
      const codes = beside(page, path);
      const changed = page.look().dirty.length > 0;
      const held = !enter && !page.submit();
      assert.deepEqual(atOnce, codes, 'the same issues, the input left or not');
      Reflect.deleteProperty(input, 'validity');
      page.enter(path, right);
      await page.settle();
      return { shown: [codes, changed], held, after: beside(page, path), sent: page.submit() };
    });
    for (const [name, each] of seen) {
      assert.deepEqual(each, { shown: SHOWN[name]![index], held: true, after: [], sent: true }, name);
    }
  });
});

test('a date half typed, then sent before the input is drawn again, is held back, but by `[formField]`', async () => {
  const validTo = ['terms', 'validTo'];
  const seen = await each(edit(complete(germanSupplier), validTo, ''), async (page) => {
    typeUnread(page, validTo, false, false);
    return Promise.resolve([page.sendFrom(validTo), page.sent.map((values) => at(values, validTo))]);
  });
  for (const [name, sent] of seen) {
    // `[formField]` hears of the entry by the style of the input: the form is sent as if nothing were typed.
    assert.deepEqual(sent, SHOWN[name] === PARSE ? [true, ['']] : [false, []], name);
  }
});

test('a number the browser cannot read is derived from as none, or as the one the form still holds', async () => {
  const product = ['catalogue', 'products', { key: 'p1' }];
  const [first] = at(complete(frenchSupplier), [...product, 'volumeDiscounts']) as readonly { readonly key: string }[];
  const seen = await each(complete(frenchSupplier), async (page) => {
    const shown = (): string[] => [...page.outputs(product), ...page.outputs()];
    const before = shown();
    typeUnread(page, [...product, 'unitPrice'], true);
    page.leave([...product, 'unitPrice']);
    typeUnread(page, [...product, 'volumeDiscounts', { key: first!.key }, 'discountPercent'], true);
    await page.settle();
    return { before, after: shown() };
  });
  for (const [name, { before, after }] of seen) {
    const [price, ...summary] = before;
    assert.match(price!, /^\d+(?:\.\d+)?$/, name);
    // `[formField]` keeps the price read last, and the price with tax with it.
    assert.deepEqual(after, [SHOWN[name] === PARSE ? price : '', ...summary], name);
  }
});

test('a number typed one key after the other is held as typed, and shown as typed', async () => {
  const path = ['catalogue', 'products', { key: 'p3' }, 'unitPrice'];
  const typed = ['1.05', '0.05', '10.50', '-3', '1200'];
  const seen = await each(complete(germanSupplier), async (page) => {
    const given: unknown[] = [];
    for (const text of typed) {
      page.enter(path, null);
      await page.settle();
      const shown = page.typeNumber(path, text);
      await page.settle();
      given.push([shown, at(page.held(), path)]);
    }
    return given;
  });
  for (const [name, given] of seen) {
    assert.deepEqual(
      given,
      typed.map((text) => [text, Number(text)]),
      name,
    );
  }
});

test('a choice a draft holds beyond the options is shown, and stays until another one is picked', async () => {
  const country = ['company', 'headOffice', 'country'];
  const roles = ['contacts', { key: 'c2' }, 'roles'];
  const draft = edit(edit(complete(germanSupplier), country, 'CA'), roles, ['sales', 'legal']);
  const seen = await each(draft, async (page) => {
    const opened = page.holds();
    page.enter(country, 'DE');
    await page.settle();
    const picked = [...page.field(country).querySelectorAll('option')].map((option) => option.value);
    const [box] = [...page.field(roles).querySelectorAll('label')].filter((label) => label.textContent === 'legal');
    box!.querySelector('input')!.click();
    await page.settle();
    return { opened, offered: picked.includes('CA'), roles: at(page.held(), roles) };
  });
  for (const [name, each] of seen) {
    assert.deepEqual(each, { opened: draft, offered: false, roles: ['sales'] }, name);
  }
});

test('a text is shown as the draft holds it, whatever it says', async () => {
  const drafts = ['unread', 'NaN', 'null'].map((text) =>
    edit(complete(germanSupplier), ['company', 'legalName'], text),
  );
  for (const draft of drafts) {
    for (const [name, shown] of await each(draft, (page) => Promise.resolve(page.holds()))) {
      assert.deepEqual(shown, draft, name);
    }
  }
});

test('the legal name is trimmed once left, and before it is sent by a user who has not left it', async () => {
  const legalName = ['company', 'legalName'];
  const seen = await each(complete(germanSupplier), async (page) => {
    page.enter(legalName, '  Müller  ');
    page.leave(legalName);
    await page.settle();
    const left = at(page.held(), legalName);
    page.enter(legalName, '   ');
    const blank = page.sendFrom(legalName);
    await page.settle();
    const shown = beside(page, legalName);
    page.enter(legalName, '  Müller GmbH ');
    return { left, blank, shown, sent: page.submit(), name: at(page.sent[0], legalName) };
  });
  for (const [name, each] of seen) {
    const expected = { left: 'Müller', blank: false, shown: ['schema.too_short'], sent: true, name: 'Müller GmbH' };
    assert.deepEqual(each, expected, name);
  }
});

test('a value set back before the page is drawn again is shown, but by `[formField]`', async () => {
  const legalName = ['company', 'legalName'];
  const { legalName: held } = germanSupplier.company;
  const seen = await each(complete(germanSupplier), async (page) => {
    const shown = (): string => page.field(legalName).querySelector('input')!.value;
    const given: string[] = [];
    for (const then of [() => page.leave(legalName), () => page.submit()]) {
      page.enter(legalName, `${held} `);
      then();
      await page.settle();
      assert.equal(at(page.held(), legalName), held);
      given.push(shown());
    }
    return given;
  });
  for (const [name, given] of seen) {
    // `[formField]` writes a value that differs from the one it wrote last, whatever was typed meanwhile.
    const expected = SHOWN[name] === PARSE ? `${held} ` : held;
    assert.deepEqual(given, [expected, expected], name);
  }
});

test('Submit pressed twice before the page is drawn again sends the values once', async () => {
  const seen = await each(complete(germanSupplier), (page) =>
    Promise.resolve([page.submit(), page.submit(), page.sent.length]),
  );
  for (const [name, sent] of seen) {
    assert.deepEqual(sent, [true, false, 1], name);
  }
});

test('an error of the server on the whole form is shown above it', async () => {
  const seen = await each(complete(germanSupplier), async (page) => {
    page.submit();
    page.place!([{ code: 'pilot.closed', path: [] }]);
    await page.settle();
    return page.look().shown;
  });
  for (const [name, shown] of seen) {
    assert.deepEqual(shown, [{ rule: 'pilot.closed', path: [] }], name);
  }
});

test('a page closed asks the server nothing more, and lets go of what it was asked', async () => {
  const contacts = complete(frenchSupplier)['contacts'] as readonly { readonly key: string }[];
  for (const [name, module] of modules) {
    const asked: [string, AbortSignal][] = [];
    const ask = (what: string, signal: AbortSignal): Promise<readonly never[]> => {
      asked.push([what, signal]);
      return new Promise(() => {});
    };
    const page = openPage(module, complete(frenchSupplier), TODAY, { siren: ask, email: ask });
    await passTime(askingPause, [page]);
    const all = contacts.length + 1;
    assert.equal(asked.length, all, `${name}: the SIREN and the email of each contact asked about`);
    page.enter(['contacts', { key: contacts[0]!.key }, 'email'], 'other@atelier-durand.example');
    page.enter(['company', 'siren'], '732829320');
    await page.settle();
    page.destroy();
    await passTime(askingPause, [{ settle: () => new Promise((resolve) => setImmediate(resolve)) }]);
    assert.equal(asked.length, all, `${name}: nothing asked once closed`);
    assert.ok(
      asked.every(([, signal]) => signal.aborted),
      `${name}: every question let go`,
    );
  }
});

test('a date half typed in an empty input, then erased, leaves no issue: the browser tells of no entry', async () => {
  const [, path] = UNREAD[2];
  const seen = await each(edit(complete(germanSupplier), path, ''), async (page) => {
    const input = typeUnread(page, path, false);
    page.leave(path);
    await page.settle();
    const shown = beside(page, path).length > 0;
    Reflect.deleteProperty(input, 'validity');
    restyled(input, 'ng-valid');
    page.leave(path);
    await page.settle();
    return { shown, after: beside(page, path), sent: page.submit() };
  });
  for (const [name, each] of seen) {
    assert.deepEqual(each, { shown: true, after: [], sent: true }, name);
  }
});
