// The pages of the pilot (packages/angular/pilot/pages), rendered in an Angular application over jsdom and driven by
// what a user sees: a field found by the text of its label inside the groups and the list items that hold it, a value
// picked in its input or typed whole, as pasted (`typeNumber` types a number key by key), a button pressed by its name.
// What an input or a button refuses, the driver refuses: a text past the `maxlength` of its input, anything in a form
// that is `inert`. What a page shows is read the same way: the issues of a
// field in the element its input is described by, the step the list of steps marks, the inputs shown touched, changed
// or being checked. The scenarios of examples/pilot/ then judge a page whole, its bindings and its screen included
// (pages.test.ts), on the very bundle whose bytes report.ts gives.
//
// jsdom lays nothing out and paints nothing: whether a step is hidden is read from the `hidden` attribute, and nothing
// here says how a page looks. Three things go around the page. An element inserted by a scenario arrives with its
// values and its key, which no button gives: it goes through the form of the page, and `Add` is judged by its own test.
// The key of a list item, which a page does not show, is read from the values the form holds, and so are the values
// of a sub-form no input shows. The focus itself is not played, only its loss,
// told to the input: the scenarios act on fields of steps that are not on screen, which take no focus.
import '@angular/compiler';
import { createComponent, createEnvironmentInjector, ErrorHandler, type Type } from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { JSDOM } from 'jsdom';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { fields, pathPattern, steps, type PilotPath } from '../../examples/pilot/model.ts';
import type { FieldState, OpenEngine, Page, Placed } from '../../examples/pilot/replay.ts';
import type { PILOT, PilotServer } from '../../packages/angular/pilot/pages/application.ts';
import type { LibraryPage } from '../../packages/angular/pilot/pages/library.ts';
import type { SignalFormsPage } from '../../packages/angular/pilot/pages/signal-forms.ts';
import type { CreatePilotForm } from '../../packages/angular/pilot/form.ts';

type Values = Readonly<Record<string, unknown>>;

/** The names a page gives the fields, the groups and the lists of the form, by their patterns in the catalogue. */
export const NAMES: Readonly<Record<string, string>> = {
  'company.legalName': 'Legal name',
  'company.country': 'Country',
  'company.siren': 'SIREN',
  'company.foreignRegistration': 'Foreign registration',
  'company.vatNumber': 'VAT number',
  'company.legalForm': 'Legal form',
  'company.legalFormOther': 'Other legal form',
  'company.foundedOn': 'Founded on',
  ...address('company.headOffice', 'Head office'),
  'company.billingSameAsHeadOffice': 'Billing address same as head office',
  ...address('company.billingAddress', 'Billing address'),
  'company.hasParentCompany': 'Has a parent company',
  'company.parent': 'Parent company',
  'company.parent.legalName': 'Legal name',
  'company.parent.country': 'Country',
  'company.parent.siren': 'SIREN',
  'company.parent.foreignRegistration': 'Foreign registration',
  'company.parent.ownershipPercent': 'Ownership (%)',
  ...address('company.parent.address', 'Address'),
  contacts: 'Contacts',
  'contacts[*].firstName': 'First name',
  'contacts[*].lastName': 'Last name',
  'contacts[*].email': 'Email',
  'contacts[*].phone': 'Phone',
  'contacts[*].roles': 'Roles',
  'contacts[*].primary': 'Primary contact',
  'bank.iban': 'IBAN',
  'bank.bic': 'BIC',
  'bank.accountHolder': 'Account holder',
  'terms.paymentTerm': 'Payment term',
  'terms.depositPercent': 'Deposit (%)',
  'terms.contractNumber': 'Contract number',
  'terms.contractSignedOn': 'Contract signed on',
  'terms.validFrom': 'Valid from',
  'terms.validTo': 'Valid to',
  'catalogue.currency': 'Currency',
  'catalogue.products': 'Products',
  'catalogue.products[*].reference': 'Reference',
  'catalogue.products[*].label': 'Label',
  'catalogue.products[*].category': 'Category',
  'catalogue.products[*].unitPrice': 'Unit price',
  'catalogue.products[*].taxable': 'Taxable',
  'catalogue.products[*].vatRate': 'VAT rate (%)',
  'catalogue.products[*].minimumQuantity': 'Minimum quantity',
  'catalogue.products[*].volumeDiscounts': 'Volume discounts',
  'catalogue.products[*].volumeDiscounts[*].fromQuantity': 'From quantity',
  'catalogue.products[*].volumeDiscounts[*].discountPercent': 'Discount (%)',
  documents: 'Documents',
  'documents[*].kind': 'Kind',
  'documents[*].fileName': 'File name',
  'documents[*].issuedOn': 'Issued on',
  'documents[*].expiresOn': 'Expires on',
  declarations: 'Declarations',
  'declarations.accuracy': 'The information is accurate',
  'declarations.dataProcessing': 'Data processing accepted',
};

function address(at: string, legend: string): Record<string, string> {
  return {
    [at]: legend,
    [`${at}.street`]: 'Street',
    [`${at}.postalCode`]: 'Postal code',
    [`${at}.city`]: 'City',
    [`${at}.country`]: 'Country',
  };
}

/** The object of the values a step fills, where no group names it: the last step shows two parts, each named. */
const WITHIN: Readonly<Record<string, string>> = {
  company: 'company',
  bank: 'bank',
  terms: 'terms',
  catalogue: 'catalogue',
};

/** The segment of the values a page calls `name` inside `pattern`, '' at the root of the values. */
function segmentNamed(name: string, pattern: string): string {
  const prefix = pattern === '' ? '' : `${pattern}.`;
  const found = Object.keys(NAMES).filter(
    (each) => NAMES[each] === name && each.startsWith(prefix) && /^\w+$/.test(each.slice(prefix.length)),
  );
  if (found.length !== 1) {
    throw new Error(`${found.length} fields named "${name}" inside "${pattern}"`);
  }
  return found[0]!.slice(prefix.length);
}

// The document every page is rendered in, and what Angular reads from the browser.
const { window } = new JSDOM('<!doctype html><html><head></head><body></body></html>');
const { document } = window;
Object.assign(globalThis, {
  window,
  document,
  Node: window.Node,
  Comment: window.Comment,
  MutationObserver: window.MutationObserver,
  HTMLOptionElement: window.HTMLOptionElement,
});

/** What a bundle of an entry of entries/ whose name ends in `-page` exports. */
export interface PageModule {
  readonly Page: Type<LibraryPage | SignalFormsPage>;
  readonly PILOT: typeof PILOT;
  readonly create?: CreatePilotForm;
}

/** Imports the page of a bundle, what an Angular application already ships resolved from the repository's packages. */
export async function importPage(root: string, code: string): Promise<PageModule> {
  const cache = path.join(root, 'node_modules/.cache');
  mkdirSync(cache, { recursive: true });
  const directory = mkdtempSync(path.join(cache, 'pilot-page-'));
  try {
    const file = path.join(directory, 'page.mjs');
    writeFileSync(file, code);
    return (await import(pathToFileURL(file).href)) as PageModule;
  } finally {
    rmSync(directory, { recursive: true });
  }
}

/** The errors Angular caught, which it would only log: a page that throws fails what drives it. */
const errors: unknown[] = [];
const application = await createApplication({
  providers: [{ provide: ErrorHandler, useValue: { handleError: (error: unknown) => errors.push(error) } }],
});

function rendered(): void {
  application.tick();
  if (errors.length > 0) {
    throw errors.splice(0)[0];
  }
}

const settled = async (): Promise<void> => {
  for (let round = 0; round < 3; round += 1) {
    rendered();
    await new Promise((resolve) => setImmediate(resolve));
  }
  rendered();
};

const textOf = (element: Element | null | undefined): string => (element?.textContent ?? '').trim();

/** Presses a key in `input`, focus kept: Enter sends the form, once the page has heard of the key. */
function pressKey(input: Element, key: string): void {
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
}

/** The one element of `found`; what is looked for, `what`, says what is missing. */
function only<E>(found: readonly E[], what: string): E {
  if (found.length !== 1) {
    throw new Error(`${found.length} × ${what} on the page`);
  }
  return found[0]!;
}

/** A field, a group, a list or a list item found on the page, at its path in the values. */
interface Found {
  readonly path: PilotPath;
  readonly kind: 'field' | 'group' | 'item';
  readonly element: HTMLElement;
}

type Input = HTMLInputElement | HTMLSelectElement;
const isBox = (input: Input): input is HTMLInputElement => input.type === 'checkbox';
const isNumber = (input: Input): boolean => input.getAttribute('type') === 'number';

const inputsIn = (field: HTMLElement): Input[] => [...field.querySelectorAll<Input>('input, select')];

/** The value the inputs of a field show: `null` for an empty number, the texts of the boxes checked of a list. */
function valueShown(field: HTMLElement, pattern: string): unknown {
  const inputs = inputsIn(field);
  if (fields[pattern]?.kind === 'choices') {
    return inputs.filter((box) => isBox(box) && box.checked).map((box) => textOf(box.closest('label')));
  }
  const input = only(inputs, `input of ${pattern}`);
  if (isBox(input)) {
    return input.checked;
  }
  const number = isNumber(input) || pattern.endsWith('.vatRate');
  return number && input.value !== '' ? Number(input.value) : isNumber(input) ? null : input.value;
}

/** Tells the page an input changed, as a browser does for an entry of the user. */
function told(input: Input): void {
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
}

/** What no input of a page can hold: a choice that is no option, a day out of the calendar, a text past its length. */
export class NotHeld extends Error {}

/** Whether `element` takes nothing from the user, itself or something around it being `inert`: jsdom does not say. */
function isInert(element: Element): boolean {
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    if ((at as { readonly inert?: boolean }).inert === true) {
      return true;
    }
  }
  return false;
}

/** Enters `value` in the inputs of a field, as a user does: a box pressed when it changes, a text typed whole. */
function enterIn(field: HTMLElement, value: unknown): void {
  if (isInert(field)) {
    return;
  }
  const inputs = inputsIn(field);
  if (Array.isArray(value)) {
    const boxes = inputs.filter(isBox);
    const texts = boxes.map((box) => textOf(box.closest('label')));
    // The boxes give each of their options once at most, in their order.
    if (JSON.stringify(texts.filter((text) => value.includes(text))) !== JSON.stringify(value)) {
      throw new NotHeld(`the boxes ${texts.join(', ')} cannot give ${JSON.stringify(value)}`);
    }
    boxes.forEach((box, index) => box.checked !== value.includes(texts[index]) && box.click());
    return;
  }
  const input = only(inputs, `input of "${textOf(field.querySelector('label'))}"`);
  if (isBox(input)) {
    if (input.checked !== value) {
      input.click();
    }
    return;
  }
  const text = value === null ? '' : String(value);
  const { maxLength = -1 } = input as Partial<HTMLInputElement>;
  if (maxLength >= 0 && text.length > maxLength) {
    throw new NotHeld(`"${textOf(field.querySelector('label'))}" takes ${maxLength} characters, not ${text.length}`);
  }
  input.value = text;
  if (input.value !== text) {
    throw new NotHeld(`"${textOf(field.querySelector('label'))}" cannot hold ${JSON.stringify(value)}`);
  }
  told(input);
}

const NUMBER = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/;
const VALUE = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!;

/**
 * Types `text` in `input`, a number, one key after the other, `drawn` after each: what the input shows in the end. As
 * in Chrome, a text that is no number yet, `1.`, gives the value '' and `badInput`; and a value the page writes
 * meanwhile takes the place of what the user has typed, which the next key follows.
 */
function typeKeys(input: HTMLInputElement, text: string, drawn: () => void): string {
  let shown = '';
  Object.defineProperty(input, 'value', {
    configurable: true,
    get: () => VALUE.get!.call(input) as string,
    set: (value: string) => {
      VALUE.set!.call(input, value);
      shown = VALUE.get!.call(input) as string;
    },
  });
  try {
    for (const key of text) {
      shown += key;
      const read = NUMBER.test(shown);
      VALUE.set!.call(input, read ? shown : '');
      Object.defineProperty(input, 'validity', { configurable: true, value: { badInput: !read, valid: read } });
      told(input);
      drawn();
    }
    return shown;
  } finally {
    Reflect.deleteProperty(input, 'value');
    Reflect.deleteProperty(input, 'validity');
  }
}

/** An open page, with what its own tests press and read beside the scenarios. */
export interface OpenPage extends Page {
  readonly host: HTMLElement;
  /** Presses the button `name` of the page, or of the list or the list item at `path`. */
  press(name: string, path?: PilotPath): void;
  /** Enters each value at its path, one after the other, the page drawn again only by the next `settle`. */
  enterAll(entries: readonly (readonly [PilotPath, unknown])[]): void;
  /** Presses Enter in the input at `path`, which keeps the focus; whether that sends the values. */
  sendFrom(path: PilotPath): boolean;
  /** Types a number one key after the other, the page drawn again after each: what its input then shows. */
  typeNumber(path: PilotPath, text: string): string;
  /** The element that holds the input of the field at `path`. */
  field(path: PilotPath): HTMLElement;
  /** The values the form itself holds. */
  held(): Values;
  /** The values each submission sent. */
  readonly sent: readonly unknown[];
  /** The texts of the derived values: those of the list item at `path`, or those outside every group and list. */
  outputs(path?: PilotPath): string[];
  destroy(): void;
}

/** Opens `page` on `opens`, on an empty form without them. */
export function openPage(
  { Page: component, PILOT: token, create }: PageModule,
  opens: Values | undefined,
  today: string,
  server: Pick<PilotServer, 'siren' | 'email'>,
): OpenPage {
  const sent: unknown[] = [];
  let answer: ((issues: readonly Placed[]) => void) | undefined;
  const send = (values: unknown): Promise<readonly Placed[]> => {
    sent.push(structuredClone(values));
    return new Promise((resolve) => (answer = resolve));
  };
  const options = { today, server: { ...server, send }, create, ...(opens === undefined ? {} : { opens }) };
  const injector = createEnvironmentInjector(
    [{ provide: token, useValue: options }],
    application.injector as Parameters<typeof createEnvironmentInjector>[1],
  );
  const host = document.body.appendChild(document.createElement('pilot-page'));
  const reference = createComponent(component, { environmentInjector: injector, hostElement: host });
  const page = reference.instance;
  application.attachView(reference.hostView);
  rendered();

  const held = (): Values => ('form' in page ? page.form.raw.get() : page.pilot.tree().value()) as Values;

  /** The items of the list at `path` in the values held: each named by its key when no other holds it. */
  function keysAt(path: PilotPath): PilotPath {
    const list = path.reduce<unknown>(
      (at, segment) =>
        typeof segment === 'object'
          ? (at as readonly Values[]).find((each) => each['key'] === segment.key)
          : (at as Values)[segment],
      held(),
    ) as readonly Values[];
    const keys = list.map((each) => each['key']);
    return keys.map((key, index) =>
      typeof key === 'string' && key !== '' && keys.indexOf(key) === keys.lastIndexOf(key) ? { key } : index,
    );
  }

  /** Every field, group and list item below `element`, whose path is `at`, in the order of the page. */
  function read(element: Element, at: PilotPath, into: Found[]): Found[] {
    for (const child of element.children) {
      if (child.localName === 'pilot-field') {
        const name = textOf(child.querySelector('label'));
        const path = [...at, segmentNamed(name, pathPattern(at))];
        into.push({ path, kind: 'field', element: child as HTMLElement });
      } else if (child.localName === 'fieldset') {
        const name = textOf(child.querySelector(':scope > legend'));
        const path = /^\d+$/.test(name)
          ? [...at, keysAt(at)[Number(name) - 1]!]
          : [...at, segmentNamed(name, pathPattern(at))];
        into.push({ path, kind: /^\d+$/.test(name) ? 'item' : 'group', element: child as HTMLElement });
        read(child, path, into);
      } else {
        read(child, at, into);
      }
    }
    return into;
  }

  const sections = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('section')];
  const all = (): Found[] =>
    sections().flatMap((section, index) => {
      const within = WITHIN[steps[index]!];
      return read(section, within === undefined ? [] : [within], []);
    });

  function at(path: PilotPath): Found {
    const wanted = JSON.stringify(path);
    return only(
      all().filter((each) => JSON.stringify(each.path) === wanted),
      wanted,
    );
  }

  const inputsAt = (path: PilotPath): Input[] => inputsIn(at(path).element);

  function press(name: string, path?: PilotPath): void {
    const element = path === undefined ? host : at(path).element;
    // The buttons of the page or of the element itself, not those of the lists and the items inside it.
    const buttons = [...element.querySelectorAll('button')].filter(
      (button) => textOf(button) === name && button.closest('fieldset') === (path === undefined ? null : element),
    );
    const button = only(buttons, `button "${name}"`);
    if (!isInert(button)) {
      button.click();
    }
  }

  /**
   * Every element of the page by its id: two of the same id fail the page, as does an element that is there but hidden,
   * for what is read of a page is what a user sees; a step alone is hidden, whole.
   */
  function byId(): Map<string, Element> {
    const found = new Map<string, Element>();
    for (const element of host.getElementsByTagName('*')) {
      const { id } = element;
      if (element.hasAttribute('hidden') && element.localName !== 'section') {
        throw new Error(`a ${element.localName} is hidden: "${textOf(element)}"`);
      }
      if (id !== '') {
        if (found.has(id)) {
          throw new Error(`two elements of the id "${id}"`);
        }
        found.set(id, element);
      }
    }
    return found;
  }

  /** The texts of the issues a field or a group is described by, the label of a field naming its input. */
  function issuesBeside(kind: Found['kind'], element: HTMLElement, ids: ReadonlyMap<string, Element>): string[] {
    const label = kind === 'field' ? element.querySelector('label') : null;
    const described = label === null ? element : ids.get(label.htmlFor);
    const list = ids.get(described?.getAttribute('aria-describedby') ?? '');
    if (described === undefined || !element.contains(described) || list === undefined || !element.contains(list)) {
      throw new Error(`"${textOf(label ?? element.firstElementChild)}" names no input, or its input no issues`);
    }
    const texts = [...list.children].map(textOf);
    const invalid = described.getAttribute('aria-invalid');
    if (invalid !== null && invalid !== String(texts.length > 0)) {
      throw new Error(`aria-invalid is ${invalid} beside ${texts.length} issues`);
    }
    return texts;
  }

  function states(found: readonly Found[]): FieldState[] {
    return found
      .filter(({ kind }) => kind === 'field')
      .map(({ path, element }) => ({
        path,
        touched: element.classList.contains('touched'),
        dirty: element.classList.contains('changed'),
        pending: element.querySelector('[role=status]') !== null,
      }));
  }

  /** The step the page marks as the current one, the only one on screen. */
  function stepShown(): (typeof steps)[number] {
    const buttons = [...host.querySelectorAll('nav button')];
    const current = buttons.findIndex((button) => button.getAttribute('aria-current') === 'step');
    const shown = sections().flatMap((section, index) => (section.hidden ? [] : [index]));
    if (buttons.length !== steps.length || shown.length !== 1 || shown[0] !== current) {
      throw new Error(`the step marked is ${current}, those on screen ${shown.join(', ')}`);
    }
    return steps[current]!;
  }

  function look(): ReturnType<Page['look']> {
    const found = all();
    const ids = byId();
    const beside = found
      .filter(({ kind }) => kind !== 'item')
      .flatMap(({ path, kind, element }) => issuesBeside(kind, element, ids).map((rule) => ({ rule, path })));
    const alert = only([...host.querySelectorAll('[role=alert]')], 'alert');
    const ofTheForm = [...alert.querySelectorAll('li')].map((item) => ({ rule: textOf(item), path: [] }));
    const seen = states(found);
    const paths = (state: 'touched' | 'dirty' | 'pending'): PilotPath[] =>
      seen.filter((each) => each[state]).map((each) => each.path);
    const unsaved = [...host.querySelectorAll('form > [role=status]')].some(
      (status) => textOf(status) === 'Unsaved changes',
    );
    return {
      step: stepShown(),
      shown: [...ofTheForm, ...beside],
      touched: paths('touched'),
      dirty: paths('dirty'),
      pending: paths('pending'),
      unsaved,
    };
  }

  /** The values held, each one an input shows replaced by what the input shows. */
  function holds(): unknown {
    const shown = structuredClone(held()) as Record<string, unknown>;
    for (const { path, kind, element } of all()) {
      if (kind === 'field') {
        const parent = path
          .slice(0, -1)
          .reduce<unknown>(
            (value, segment) =>
              typeof segment === 'object'
                ? (value as readonly Values[]).find((each) => each['key'] === segment.key)
                : (value as Values)[segment],
            shown,
          );
        (parent as Record<string, unknown>)[path.at(-1) as string] = valueShown(element, pathPattern(path));
      }
    }
    return shown;
  }

  function submit(): boolean {
    const before = sent.length;
    press('Submit');
    return sent.length > before;
  }

  return {
    host,
    sent,
    held,
    press,
    field: (path) => at(path).element,
    outputs: (path) =>
      [...(path === undefined ? host : at(path).element).querySelectorAll('output')]
        .filter((output) => output.closest('fieldset') === (path === undefined ? null : at(path).element))
        .map(textOf),
    enter: (path, value) => enterIn(at(path).element, value),
    enterAll: (entries) => {
      const found = new Map(all().map(({ path, element }) => [JSON.stringify(path), element]));
      for (const [path, value] of entries) {
        const field = found.get(JSON.stringify(path));
        if (field === undefined) {
          throw new Error(`no field at ${JSON.stringify(path)}`);
        }
        enterIn(field, value);
      }
    },
    typeNumber: (path, text) => typeKeys(only(inputsAt(path), 'input') as HTMLInputElement, text, rendered),
    leave: (path) => {
      const input = inputsAt(path).at(-1)!;
      if (isInert(input)) {
        return;
      }
      input.dispatchEvent(new window.FocusEvent('blur'));
      input.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
    },
    insert: (path, index, value) => {
      if (isInert(at(path).element)) {
        return;
      }
      if ('form' in page) {
        const list = path.reduce<unknown>(
          (node, segment) =>
            typeof segment === 'object'
              ? (node as { items: { get(): { raw: { get(): Values } }[] } }).items
                  .get()
                  .find((item) => item.raw.get()['key'] === segment.key)
              : (node as { children: Values }).children[segment],
          page.form,
        );
        (list as { insert(at: number, raw: unknown): void }).insert(index, value);
      } else {
        page.pilot.insert(path, index, value as { readonly key: string });
      }
    },
    remove: (path) => press('Remove', path),
    move: (path, index) => {
      const list = path.slice(0, -1);
      const place = (): number =>
        keysAt(list).findIndex((segment) => JSON.stringify(segment) === JSON.stringify(path.at(-1)));
      if (isInert(at(path).element)) {
        return;
      }
      for (let from = place(); from !== index;) {
        press(from > index ? 'Move up' : 'Move down', path);
        rendered();
        const to = place();
        if (Math.abs(to - from) !== 1) {
          throw new Error(`${JSON.stringify(path)} went from ${from} to ${to}`);
        }
        from = to;
      }
    },
    go: (step) => {
      only(
        [...host.querySelectorAll('nav button')].filter((_, index) => steps[index] === step),
        step,
      ).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    },
    next: () => press('Next'),
    submit,
    sendFrom: (path) => {
      pressKey(only(inputsAt(path), 'input'), 'Enter');
      return submit();
    },
    place: (issues) => answer!(issues),
    saved: () => answer!([]),
    discard: () => press('Discard'),
    settle: settled,
    holds,
    look,
    destroy: () => {
      application.detachView(reference.hostView);
      reference.destroy();
      injector.destroy();
      host.remove();
    },
  };
}

/** Opens the pages of `module` as the replay of the scenarios asks, each destroyed by `close`. */
export function pageEngine(module: PageModule): { readonly open: OpenEngine<OpenPage>; readonly close: () => void } {
  const opened: OpenPage[] = [];
  return {
    open: (opens, today, server) => {
      const page = openPage(module, opens, today, server);
      opened.push(page);
      return page;
    },
    close: () => opened.splice(0).forEach((page) => page.destroy()),
  };
}
