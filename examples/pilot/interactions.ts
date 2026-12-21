// The interaction scenarios of the pilot form, as data: what a user does in the form, one action after another, and
// what the form shows after each, written for any engine that builds the form. An action names a field by its path
// from the root of the values, a list element by the business key its value holds, never by a key an engine gives it;
// what the form shows is read the same way: the step on screen, the issues shown beside their fields, the inputs
// touched, the inputs whose value differs from the one the form opened with, whether the form holds unsaved changes,
// the inputs waiting for the server, and the requests the server received. The screen around the form, which shows the
// steps, checks one when the user presses Next and decides which issues are shown, is the same for every engine
// (replay.ts); so is the server, which answers only when a scenario says so, in the order it says, and so is time,
// which passes only as a scenario says: after each action, the pause after which the server is asked about what was
// typed, or the `lapse` of the action.
//
// Each expected state is whole: every issue shown, every input touched, every request. A category left out of the
// `then` of an action is the one expected after the action before, so that an input touched, an input changed or an
// issue shown that a scenario does not name fails it, wherever it stands in the form. The inputs and the steps come
// from the tables of the catalogue (model.ts), and so does the family that plays every input of the form alone; the
// two sub-forms a step hides while their box says they are not needed are the pilot's screen, written below
// (`shownWhile`). Every number in them is made up, as in scenarios.ts.
//
// What the form shows is what the product requires, not the states of one engine: an engine whose own states differ
// writes the difference by hand, and that code counts in the comparison. Two such requirements: `dirty` and `unsaved`
// compare values with the ones the form opened with, so that a value set back is clean again, as an "unsaved changes"
// warning needs, where an engine may keep a flag set by the first keystroke; and an input touched while its sub-form
// was hidden, by Next or Submit, shows touched once the sub-form is shown, where an engine may skip hidden inputs.
import {
  askingPause,
  fields,
  lengths,
  options,
  pathPattern,
  steps,
  type PilotPath,
  type Segment,
  type Step,
} from './model.ts';
import {
  chairs,
  frenchSupplier,
  germanSupplier,
  otherDocument,
  plainProduct,
  salesContact,
  type ExpectedIssue,
} from './scenarios.ts';

/** What the user, or the server, does. */
export type Action =
  // Types or picks a value in an input: '' for a text, a date or a choice left empty, `null` for an empty number.
  | { readonly do: 'enter'; readonly path: PilotPath; readonly value: unknown }
  // Leaves an input: it loses focus.
  | { readonly do: 'leave'; readonly path: PilotPath }
  // Adds an element to the list at `path`, at `index`, every field of the element given.
  | { readonly do: 'insert'; readonly path: PilotPath; readonly index: number; readonly value: unknown }
  // Removes the list element at `path`.
  | { readonly do: 'remove'; readonly path: PilotPath }
  // Moves the list element at `path` to `index`.
  | { readonly do: 'move'; readonly path: PilotPath; readonly index: number }
  // Goes to a step through the list of steps: nothing is touched or checked.
  | { readonly do: 'go'; readonly step: Step }
  // Presses Next: every input of the step is touched, those of a hidden sub-form included, and the step is checked
  // alone; on to the next step when it holds no issue and waits for no answer. Its issues are shown from then on, until
  // the changes are discarded or saved.
  | { readonly do: 'next' }
  // Presses Submit: every input is touched, hidden ones included, and the form submitted; sent to the server when
  // nothing holds it back. While a submission waits for its answer, the form takes nothing: an entry, a list element
  // added, moved or removed, Next, Submit and Discard change nothing, so that what the server saves is what is shown.
  | { readonly do: 'submit' }
  // Discards the changes: the values the form opened with, nothing touched, checked or submitted, the first step.
  | { readonly do: 'discard' }
  // The server answers its request numbered `request` (from 0), with these issues, paths from the root of the values;
  // an answer to a submission without an issue saves the values, which become the ones the form opened with.
  | { readonly do: 'answer'; readonly request: number; readonly issues: readonly ExpectedIssue[] }
  // The server fails to answer its request numbered `request`, a check while the user types: the request ends in an
  // error.
  | { readonly do: 'fail'; readonly request: number }
  // Does nothing: time passes, as `lapse` says.
  | { readonly do: 'wait' };

/**
 * Where a request stands: `aborted` once the form aborted its signal before the answer came, `answered` once answered
 * before that, whatever happens to its signal afterwards, which no user sees, `failed` once the server failed it.
 */
export type RequestState = 'waiting' | 'answered' | 'aborted' | 'failed';

/**
 * A request the server received: what it was asked, `siren <digits>`, `email <address>` or `submission`, and where it
 * stands.
 */
export interface Request {
  readonly ask: string;
  readonly state: RequestState;
}

/** What the form shows. */
export interface Visible {
  /** The step on screen. */
  readonly step: Step;
  /** Every issue shown: on a node at or above an input touched, or below one, in a step checked, or once submitted. */
  readonly shown: readonly ExpectedIssue[];
  /** Every input touched and shown. */
  readonly touched: readonly PilotPath[];
  /** Every input shown whose value differs from the one its element opened with, or was added with. */
  readonly dirty: readonly PilotPath[];
  /**
   * Whether the values shown differ from the ones the form opened with, a list reordered or resized included: what a
   * sub-form holds while its box hides it is not submitted, and changes nothing.
   */
  readonly unsaved: boolean;
  /** Every input waiting for the server's answer. */
  readonly pending: readonly PilotPath[];
  /** Every request the server received, in order. */
  readonly requests: readonly Request[];
}

/** An action, and the categories of what the form shows that change with it. */
export type Move = Action & {
  readonly then?: Partial<Visible>;
  /**
   * The time, in milliseconds, that passes after the action and before what the form shows is looked at: the pause
   * after which the server is asked (`askingPause`) when left out, so that a scenario that says nothing of time plays
   * a user who stops after each action.
   */
  readonly lapse?: number;
};

export interface Interaction {
  readonly name: string;
  readonly given: string;
  /** The day of the interaction, ISO 8601, which the rules that compare with today read. */
  readonly today: string;
  /** What every field of the form holds when it opens, a draft saved earlier: what `dirty` compares with. */
  readonly opens: Readonly<Record<string, unknown>>;
  /**
   * Whether the server checks the email of each contact while the user types; the interactions without it talk to a
   * server that checks the SIREN alone, and ask nothing about the emails a draft holds.
   */
  readonly checksEmails?: true;
  /** The time that passes once the form is open, before the first look, as the `lapse` of a move. */
  readonly lapse?: number;
  /** What the form shows once open, where it differs from `closed`. */
  readonly opened?: Partial<Visible>;
  readonly moves: readonly Move[];
}

/** What a form shows once open on values that wait for nothing: the first step, nothing shown, touched or changed. */
export const closed: Visible = {
  step: steps[0],
  shown: [],
  touched: [],
  dirty: [],
  unsaved: false,
  pending: [],
  requests: [],
};

// What the tables of the catalogue give: the fields a form holds, its inputs, the steps and the sub-forms they show.

/** Whether the field of `pattern` is held by the form: not an object, a list, a derived value or a list element. */
export function isHeld(pattern: string): boolean {
  const field = fields[pattern];
  return (
    field !== undefined &&
    field.kind !== 'object' &&
    field.kind !== 'list' &&
    field.derived !== true &&
    !pattern.endsWith('[*]')
  );
}

/** Whether the field of `pattern` is an input the user sees: held, and not the key of a list element. */
export const isInput = (pattern: string): boolean => isHeld(pattern) && fields[pattern]?.identity !== true;

/** The patterns of the fields directly inside the object or list element of `pattern`, '' for the root. */
function inside(pattern: string): string[] {
  const prefix = pattern === '' ? '' : `${pattern}.`;
  return Object.keys(fields).filter((candidate) => {
    const rest = candidate.slice(prefix.length);
    return candidate.startsWith(prefix) && rest !== '' && !/[.[]/.test(rest);
  });
}

const nameOf = (pattern: string): string => pattern.slice(pattern.lastIndexOf('.') + 1);

type Values = Readonly<Record<string, unknown>>;

const record = (value: unknown): Values =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Values) : {};

/** What an input holds when nothing is entered in it. */
function emptyOf(pattern: string): unknown {
  switch (fields[pattern]?.kind) {
    case 'number':
    case 'whole-number':
      return null;
    case 'boolean':
      return false;
    case 'choices':
    case 'list':
      return [];
    default:
      return '';
  }
}

/** `values` with every field the form holds and the values leave out empty, the derived ones left out. */
export function complete(values: unknown, pattern = ''): Values {
  const given = record(values);
  return Object.fromEntries(
    inside(pattern).flatMap((child): [string, unknown][] => {
      const field = fields[child]!;
      const name = nameOf(child);
      const value = given[name];
      if (field.kind === 'object') {
        return [[name, complete(value, child)]];
      }
      if (field.kind === 'list') {
        const list = Array.isArray(value) ? value : [];
        return [[name, list.map((element: unknown) => complete(element, `${child}[*]`))]];
      }
      return isHeld(child) ? [[name, value === undefined ? emptyOf(child) : value]] : [];
    }),
  );
}

/** The sub-forms a step shows only while a box says they are needed, and that box, read in the company. */
const shownWhile: Readonly<Record<string, (company: Values) => boolean>> = {
  'company.billingAddress': (company) => company['billingSameAsHeadOffice'] !== true,
  'company.parent': (company) => company['hasParentCompany'] === true,
};

/** Every input `values` hold, in the order of the catalogue, but those of a hidden sub-form: of `step` if given. */
export function inputsOf(values: unknown, step?: Step): PilotPath[] {
  const company = record(record(values)['company']);
  const walk = (value: unknown, pattern: string, path: PilotPath): PilotPath[] =>
    inside(pattern).flatMap((child) => {
      const field = fields[child]!;
      const at = [...path, nameOf(child)];
      if ((step !== undefined && field.step !== step) || shownWhile[child]?.(company) === false) {
        return [];
      }
      const held = record(value)[nameOf(child)];
      if (field.kind === 'object') {
        return walk(held, child, at);
      }
      if (field.kind === 'list') {
        return (Array.isArray(held) ? held : []).flatMap((element: unknown) =>
          walk(element, `${child}[*]`, [...at, { key: String(record(element)['key']) }]),
        );
      }
      return isInput(child) ? [at] : [];
    });
  return walk(values, '', []);
}

/** The parts of the values a step shows, by their paths from the root: its objects and lists at the first level. */
export function partsOf(step: Step): PilotPath[] {
  return inside('')
    .filter((pattern) => fields[pattern]?.step === step)
    .map((pattern) => [pattern]);
}

/** The step a path stands in; `undefined` for the form as a whole. */
export const stepOf = (path: PilotPath): Step | undefined => fields[pathPattern(path)]?.step;

/** `values` with `value` at `path`, a list element named by its key; the values given are not changed. */
export function edit(values: unknown, path: PilotPath, value: unknown): Values {
  const change = (current: unknown, rest: readonly Segment[]): unknown => {
    if (rest.length === 0) {
      return value;
    }
    const [segment, ...after] = rest as [Segment, ...Segment[]];
    if (typeof segment === 'object') {
      const list = Array.isArray(current) ? current : [];
      return list.map((element: unknown) =>
        record(element)['key'] === segment.key ? change(element, after) : element,
      );
    }
    const object = record(current);
    return { ...object, [segment]: change(object[segment], after) };
  };
  return change(values, path) as Values;
}

const key = (name: string): Segment => ({ key: name });
const issue = (rule: string, ...path: PilotPath): ExpectedIssue => ({ rule, path });
const today = '2026-10-23';

const german = complete(germanSupplier);
const french = complete(frenchSupplier);
const product = (value: unknown): Values => complete(value, 'catalogue.products[*]');

// The scenarios written one by one.

const companyStep = ['company'];
const products = ['catalogue', 'products'];
const contacts = ['contacts'];

/** The German supplier without its founding date nor its registration, and an empty catalogue. */
const halfDone = edit(
  edit(edit(german, [...companyStep, 'foundedOn'], ''), [...companyStep, 'foreignRegistration'], ''),
  products,
  [],
);

const workbench = product({
  key: 'p5',
  reference: 'WB-300',
  label: 'Workbench',
  category: 'goods',
  unitPrice: 340,
  taxable: true,
  vatRate: '',
  minimumQuantity: 1,
  volumeDiscounts: [],
});

/** The German supplier with a taxable product without its rate, and two contacts sharing an email but for its case. */
const twoLinesWrong = edit(
  edit(german, products, [product(chairs), workbench, ...(german['catalogue'] as { products: unknown[] }).products]),
  [...contacts, key('c2'), 'email'],
  'Claire.Durand@atelier-durand.example',
);

const threeContacts = edit(german, contacts, [
  ...(german['contacts'] as readonly unknown[]),
  complete(salesContact(3), 'contacts[*]'),
]);

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, at) => from + at);
const fortyNine = edit(
  german,
  products,
  range(1, 49).map((index) => product(plainProduct(index))),
);
const fifty = edit(fortyNine, products, [
  ...(fortyNine['catalogue'] as { products: unknown[] }).products,
  product(plainProduct(50)),
]);
const fiftyOne = edit(fifty, products, [
  product(plainProduct(51)),
  ...(fifty['catalogue'] as { products: unknown[] }).products,
]);
const fiftyOneNamed = edit(fiftyOne, [...products, key('p51'), 'reference'], 'gen-012');
const fiftyLeft = edit(
  fiftyOneNamed,
  products,
  (fiftyOneNamed['catalogue'] as { products: Values[] }).products.filter((product) => product['key'] !== 'p20'),
);

const siren = [...companyStep, 'siren'];

/** The German supplier without any contact, and a contact that is primary and handles billing. */
const noContact = edit(german, contacts, []);
const billingContact = complete({ ...salesContact(4), roles: ['billing'], primary: true }, 'contacts[*]');

/** The German supplier without a parent company: its sub-form empty and hidden. */
const noParent = edit(
  edit(german, [...companyStep, 'hasParentCompany'], false),
  [...companyStep, 'parent'],
  complete({}, 'company.parent'),
);

/** The German supplier with two elements in every list, the discounts of both products under the same keys. */
const twoOfEach = edit(
  edit(german, products, [product(chairs), ...(german['catalogue'] as { products: unknown[] }).products]),
  ['documents'],
  [complete(otherDocument(1), 'documents[*]'), ...(german['documents'] as readonly unknown[])],
);
/** The German supplier without a parent company nor its founding date: a submission it holds back. */
const noParentUndated = edit(noParent, [...companyStep, 'foundedOn'], '');

/** The German supplier whose billing address follows the head office: its sub-form hidden, holding an address. */
const billingFollows = edit(german, [...companyStep, 'billingSameAsHeadOffice'], true);
const legalName = [...companyStep, 'legalName'];
const asked = (digits: string, state: RequestState): Request => ({ ask: `siren ${digits}`, state });
const submission = (state: RequestState): Request => ({ ask: 'submission', state });
const emailAsked = (address: string, state: RequestState): Request => ({ ask: `email ${address}`, state });
const claireEmail = [...contacts, key('c1'), 'email'];
const karimEmail = [...contacts, key('c2'), 'email'];
const [CLAIRE, KARIM] = (german['contacts'] as readonly Values[]).map((contact) => String(contact['email'])) as [
  string,
  string,
];
/** Both emails of the German supplier asked about, and answered. */
const bothAnswered = [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'answered')];
const karimPhone = [...contacts, key('c2'), 'phone'];
const KARIM_TYPED = 'karim.benali@mueller-praezision.example';
const CLAIRE_TYPED = 'claire.durand@mueller-praezision.example';
const KARIM_AGAIN = 'k.benali@mueller-praezision.example';
/** The second contact of the German supplier, its email typed again. */
const karimTyped = { ...(german['contacts'] as readonly Values[])[1]!, email: KARIM_TYPED };

const written: readonly Interaction[] = [
  {
    name: 'a step checked alone',
    given:
      'the German supplier without its founding date nor its registration, and an empty catalogue: Next shows the ' +
      'issues of its step only, and goes on once they are corrected, whatever the other steps hold',
    today,
    opens: halfDone,
    moves: [
      {
        do: 'next',
        then: {
          touched: inputsOf(halfDone, 'company'),
          shown: [
            issue('required-text', ...companyStep, 'foundedOn'),
            issue('foreign-registration-required', ...companyStep, 'foreignRegistration'),
          ],
        },
      },
      {
        do: 'enter',
        path: [...companyStep, 'foundedOn'],
        value: '1998-06-15',
        then: {
          shown: [issue('foreign-registration-required', ...companyStep, 'foreignRegistration')],
          dirty: [[...companyStep, 'foundedOn']],
          unsaved: true,
        },
      },
      {
        do: 'enter',
        path: [...companyStep, 'foreignRegistration'],
        value: 'HRB 123456',
        then: {
          shown: [],
          dirty: [
            [...companyStep, 'foundedOn'],
            [...companyStep, 'foreignRegistration'],
          ],
        },
      },
      { do: 'next', then: { step: 'contacts' } },
      { do: 'go', step: 'catalogue', then: { step: 'catalogue' } },
      {
        do: 'next',
        then: {
          touched: [...inputsOf(halfDone, 'company'), ...inputsOf(halfDone, 'catalogue')],
          shown: [issue('catalogue-not-empty', ...products)],
        },
      },
      { do: 'insert', path: products, index: 0, value: product(chairs), then: { shown: [] } },
      {
        do: 'next',
        then: {
          step: 'documents',
          touched: [...inputsOf(halfDone, 'company'), ...inputsOf(edit(halfDone, products, [chairs]), 'catalogue')],
        },
      },
    ],
  },
  {
    name: 'a rule across two steps',
    given:
      'the German supplier, its documents checked; its country set to France asks the documents for a Kbis extract, ' +
      'shown in that step at once, and set back drops it',
    today,
    opens: german,
    moves: [
      { do: 'go', step: 'documents', then: { step: 'documents' } },
      { do: 'next', then: { touched: inputsOf(german, 'documents') } },
      { do: 'go', step: 'company', then: { step: 'company' } },
      {
        do: 'enter',
        path: [...companyStep, 'country'],
        value: 'FR',
        then: {
          shown: [issue('kbis-for-france', 'documents')],
          dirty: [[...companyStep, 'country']],
          unsaved: true,
        },
      },
      {
        do: 'leave',
        path: [...companyStep, 'country'],
        then: { touched: [...inputsOf(german, 'documents'), [...companyStep, 'country']] },
      },
      {
        do: 'next',
        then: {
          touched: [...inputsOf(german, 'company'), ...inputsOf(german, 'documents')],
          shown: [
            issue('kbis-for-france', 'documents'),
            issue('siren-required', ...siren),
            issue('vat-key', ...companyStep, 'vatNumber'),
          ],
        },
      },
      {
        do: 'enter',
        path: [...companyStep, 'country'],
        value: 'DE',
        then: { shown: [], dirty: [], unsaved: false },
      },
      { do: 'next', then: { step: 'contacts' } },
    ],
  },
  {
    name: 'a line in error moved',
    given:
      'a taxable product without its rate and two contacts sharing an email but for its case: each issue follows its ' +
      'line when the line moves, and goes with the value that caused it',
    today,
    opens: twoLinesWrong,
    moves: [
      {
        do: 'leave',
        path: [...products, key('p5'), 'vatRate'],
        then: {
          touched: [[...products, key('p5'), 'vatRate']],
          shown: [issue('vat-rate-required', ...products, key('p5'), 'vatRate')],
        },
      },
      { do: 'move', path: [...products, key('p5')], index: 0, then: { unsaved: true } },
      {
        do: 'enter',
        path: [...products, key('p5'), 'vatRate'],
        value: 20,
        then: { shown: [], dirty: [[...products, key('p5'), 'vatRate']] },
      },
      { do: 'move', path: [...products, key('p5')], index: 1 },
      {
        do: 'enter',
        path: [...products, key('p5'), 'vatRate'],
        value: '',
        then: {
          shown: [issue('vat-rate-required', ...products, key('p5'), 'vatRate')],
          dirty: [],
          unsaved: false,
        },
      },
      {
        do: 'leave',
        path: [...contacts, key('c2'), 'email'],
        then: {
          touched: [
            [...contacts, key('c2'), 'email'],
            [...products, key('p5'), 'vatRate'],
          ],
          shown: [
            issue('vat-rate-required', ...products, key('p5'), 'vatRate'),
            issue('contact-email-unique', ...contacts, key('c2'), 'email'),
          ],
        },
      },
      { do: 'move', path: [...contacts, key('c2')], index: 0, then: { unsaved: true } },
      {
        do: 'leave',
        path: [...contacts, key('c1'), 'email'],
        then: {
          touched: [
            [...contacts, key('c1'), 'email'],
            [...contacts, key('c2'), 'email'],
            [...products, key('p5'), 'vatRate'],
          ],
          shown: [
            issue('vat-rate-required', ...products, key('p5'), 'vatRate'),
            issue('contact-email-unique', ...contacts, key('c1'), 'email'),
            issue('contact-email-unique', ...contacts, key('c2'), 'email'),
          ],
        },
      },
      {
        do: 'enter',
        path: [...contacts, key('c2'), 'email'],
        value: 'karim.benali@atelier-durand.example',
        then: {
          shown: [issue('vat-rate-required', ...products, key('p5'), 'vatRate')],
          dirty: [[...contacts, key('c2'), 'email']],
        },
      },
      {
        do: 'remove',
        path: [...contacts, key('c1')],
        then: {
          touched: [
            [...contacts, key('c2'), 'email'],
            [...products, key('p5'), 'vatRate'],
          ],
          shown: [
            issue('vat-rate-required', ...products, key('p5'), 'vatRate'),
            issue('one-primary', ...contacts),
            issue('billing-contact', ...contacts),
          ],
        },
      },
    ],
  },
  {
    name: 'a server check whose answer comes too late',
    given:
      'the French supplier, whose SIREN the server is asked about while it is typed: an answer for a SIREN since ' +
      'replaced is ignored, whichever comes first, and a SIREN the form rejects is never asked about',
    today,
    opens: french,
    opened: { pending: [siren], requests: [asked('123456782', 'waiting')] },
    moves: [
      { do: 'answer', request: 0, issues: [], then: { pending: [], requests: [asked('123456782', 'answered')] } },
      {
        do: 'enter',
        path: siren,
        value: '222222226',
        then: {
          pending: [siren],
          dirty: [siren],
          unsaved: true,
          requests: [asked('123456782', 'answered'), asked('222222226', 'waiting')],
        },
      },
      { do: 'leave', path: siren, then: { touched: [siren] } },
      {
        do: 'enter',
        path: siren,
        value: '123456782',
        then: {
          dirty: [],
          unsaved: false,
          requests: [asked('123456782', 'answered'), asked('222222226', 'aborted'), asked('123456782', 'waiting')],
        },
      },
      // The answer for the SIREN replaced, which comes last: nothing changes.
      { do: 'answer', request: 1, issues: [issue('siren-taken', ...siren)] },
      {
        do: 'answer',
        request: 2,
        issues: [],
        then: {
          pending: [],
          requests: [asked('123456782', 'answered'), asked('222222226', 'aborted'), asked('123456782', 'answered')],
        },
      },
      {
        do: 'enter',
        path: siren,
        value: '222222226',
        then: {
          pending: [siren],
          dirty: [siren],
          unsaved: true,
          requests: [
            asked('123456782', 'answered'),
            asked('222222226', 'aborted'),
            asked('123456782', 'answered'),
            asked('222222226', 'waiting'),
          ],
        },
      },
      {
        do: 'enter',
        path: siren,
        value: '123456782',
        then: {
          dirty: [],
          unsaved: false,
          requests: [
            asked('123456782', 'answered'),
            asked('222222226', 'aborted'),
            asked('123456782', 'answered'),
            asked('222222226', 'aborted'),
            asked('123456782', 'waiting'),
          ],
        },
      },
      {
        do: 'answer',
        request: 4,
        issues: [issue('siren-taken', ...siren)],
        then: {
          pending: [],
          shown: [issue('siren-taken', ...siren)],
          requests: [
            asked('123456782', 'answered'),
            asked('222222226', 'aborted'),
            asked('123456782', 'answered'),
            asked('222222226', 'aborted'),
            asked('123456782', 'answered'),
          ],
        },
      },
      // The answer for the SIREN replaced, which comes last: the issue of the SIREN entered stays.
      { do: 'answer', request: 3, issues: [] },
      {
        do: 'enter',
        path: siren,
        value: '123456789',
        then: { shown: [issue('siren-checksum', ...siren)], dirty: [siren], unsaved: true },
      },
    ],
  },
  {
    name: 'a server issue on a contact, gone once its email is typed again',
    given:
      'the German supplier with three contacts, submitted: the server holds the email of the second for another ' +
      'supplier; the issue follows that contact through a move and a removal, and goes once its email changes',
    today,
    opens: threeContacts,
    moves: [
      { do: 'go', step: 'documents', then: { step: 'documents' } },
      {
        do: 'submit',
        then: { touched: inputsOf(threeContacts), requests: [submission('waiting')] },
      },
      {
        do: 'answer',
        request: 0,
        issues: [issue('contact-email-taken', ...contacts, key('c2'), 'email')],
        then: {
          shown: [issue('contact-email-taken', ...contacts, key('c2'), 'email')],
          requests: [submission('answered')],
        },
      },
      { do: 'move', path: [...contacts, key('c2')], index: 2, then: { unsaved: true } },
      {
        do: 'remove',
        path: [...contacts, key('c3')],
        then: { touched: inputsOf(german) },
      },
      {
        do: 'enter',
        path: [...contacts, key('c2'), 'email'],
        value: 'karim.benali@mueller-praezision.example',
        then: { shown: [], dirty: [[...contacts, key('c2'), 'email']] },
      },
      { do: 'submit', then: { requests: [submission('answered'), submission('waiting')] } },
      {
        do: 'answer',
        request: 1,
        issues: [],
        then: {
          touched: [],
          dirty: [],
          unsaved: false,
          requests: [submission('answered'), submission('answered')],
        },
      },
    ],
  },
  {
    name: "a server check of a contact's email, its line moved while it waits",
    given:
      'the German supplier, whose server checks the emails of the contacts while they are typed: the question about ' +
      'an email follows its contact through a move, and so does the answer',
    today,
    opens: german,
    checksEmails: true,
    opened: {
      pending: [claireEmail, karimEmail],
      requests: [emailAsked(CLAIRE, 'waiting'), emailAsked(KARIM, 'waiting')],
    },
    moves: [
      {
        do: 'answer',
        request: 0,
        issues: [],
        then: { pending: [karimEmail], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'waiting')] },
      },
      {
        do: 'answer',
        request: 1,
        issues: [],
        then: { pending: [], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'answered')] },
      },
      {
        do: 'enter',
        path: karimEmail,
        value: KARIM_TYPED,
        then: {
          pending: [karimEmail],
          dirty: [karimEmail],
          unsaved: true,
          requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'answered'), emailAsked(KARIM_TYPED, 'waiting')],
        },
      },
      { do: 'leave', path: karimEmail, then: { touched: [karimEmail] } },
      { do: 'move', path: [...contacts, key('c2')], index: 0 },
      {
        do: 'answer',
        request: 2,
        issues: [issue('contact-email-taken', ...karimEmail)],
        then: {
          pending: [],
          shown: [issue('contact-email-taken', ...karimEmail)],
          requests: [
            emailAsked(CLAIRE, 'answered'),
            emailAsked(KARIM, 'answered'),
            emailAsked(KARIM_TYPED, 'answered'),
          ],
        },
      },
      {
        do: 'enter',
        path: karimEmail,
        value: KARIM,
        then: {
          shown: [],
          pending: [karimEmail],
          dirty: [],
          requests: [
            emailAsked(CLAIRE, 'answered'),
            emailAsked(KARIM, 'answered'),
            emailAsked(KARIM_TYPED, 'answered'),
            emailAsked(KARIM, 'waiting'),
          ],
        },
      },
    ],
  },
  {
    name: "a server check of a contact's email, its line moved then removed while it waits",
    given:
      'the German supplier, whose server checks the emails of the contacts while they are typed: a contact removed ' +
      'drops the question about its email; the same contact added back is asked about again, and the answer to the ' +
      'question dropped, which comes afterwards, is ignored',
    today,
    opens: german,
    checksEmails: true,
    opened: {
      pending: [claireEmail, karimEmail],
      requests: [emailAsked(CLAIRE, 'waiting'), emailAsked(KARIM, 'waiting')],
    },
    moves: [
      {
        do: 'answer',
        request: 0,
        issues: [],
        then: { pending: [karimEmail], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'waiting')] },
      },
      {
        do: 'answer',
        request: 1,
        issues: [],
        then: { pending: [], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'answered')] },
      },
      {
        do: 'enter',
        path: karimEmail,
        value: KARIM_TYPED,
        then: {
          pending: [karimEmail],
          dirty: [karimEmail],
          unsaved: true,
          requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'answered'), emailAsked(KARIM_TYPED, 'waiting')],
        },
      },
      { do: 'move', path: [...contacts, key('c2')], index: 0 },
      {
        do: 'remove',
        path: [...contacts, key('c2')],
        then: {
          pending: [],
          dirty: [],
          requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'answered'), emailAsked(KARIM_TYPED, 'aborted')],
        },
      },
      {
        do: 'insert',
        path: contacts,
        index: 0,
        value: karimTyped,
        then: {
          pending: [karimEmail],
          requests: [
            emailAsked(CLAIRE, 'answered'),
            emailAsked(KARIM, 'answered'),
            emailAsked(KARIM_TYPED, 'aborted'),
            emailAsked(KARIM_TYPED, 'waiting'),
          ],
        },
      },
      // The answer for the contact removed, which comes once the same contact is back with the same email: it is
      // ignored, the contact waits for the answer to its own question.
      { do: 'answer', request: 2, issues: [issue('contact-email-taken', ...karimEmail)] },
      { do: 'leave', path: karimEmail, then: { touched: [karimEmail] } },
      {
        do: 'answer',
        request: 3,
        issues: [],
        then: {
          pending: [],
          requests: [
            emailAsked(CLAIRE, 'answered'),
            emailAsked(KARIM, 'answered'),
            emailAsked(KARIM_TYPED, 'aborted'),
            emailAsked(KARIM_TYPED, 'answered'),
          ],
        },
      },
    ],
  },
  {
    name: "a contact's email replaced while its check waits, then a check that fails",
    given:
      'the German supplier, whose server checks the emails of the contacts while they are typed: the answer for an ' +
      'email since replaced, which comes while the contact is still on the list, is ignored; a check the server ' +
      'fails to answer holds nothing back, and Next goes on',
    today,
    opens: german,
    checksEmails: true,
    opened: {
      pending: [claireEmail, karimEmail],
      requests: [emailAsked(CLAIRE, 'waiting'), emailAsked(KARIM, 'waiting')],
    },
    moves: [
      {
        do: 'answer',
        request: 0,
        issues: [],
        then: { pending: [karimEmail], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'waiting')] },
      },
      {
        do: 'answer',
        request: 1,
        issues: [],
        then: { pending: [], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'answered')] },
      },
      {
        do: 'enter',
        path: karimEmail,
        value: KARIM_TYPED,
        then: {
          pending: [karimEmail],
          dirty: [karimEmail],
          unsaved: true,
          requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'answered'), emailAsked(KARIM_TYPED, 'waiting')],
        },
      },
      { do: 'leave', path: karimEmail, then: { touched: [karimEmail] } },
      {
        do: 'enter',
        path: karimEmail,
        value: KARIM_AGAIN,
        then: {
          requests: [
            emailAsked(CLAIRE, 'answered'),
            emailAsked(KARIM, 'answered'),
            emailAsked(KARIM_TYPED, 'aborted'),
            emailAsked(KARIM_AGAIN, 'waiting'),
          ],
        },
      },
      // The answer for the email replaced, which comes last: nothing changes.
      { do: 'answer', request: 2, issues: [issue('contact-email-taken', ...karimEmail)] },
      { do: 'go', step: 'contacts', then: { step: 'contacts' } },
      {
        do: 'fail',
        request: 3,
        then: {
          pending: [],
          requests: [
            emailAsked(CLAIRE, 'answered'),
            emailAsked(KARIM, 'answered'),
            emailAsked(KARIM_TYPED, 'aborted'),
            emailAsked(KARIM_AGAIN, 'failed'),
          ],
        },
      },
      { do: 'next', then: { step: 'bank', touched: inputsOf(german, 'contacts') } },
    ],
  },
  {
    name: 'two contacts sharing an email, asked about once told apart',
    given:
      'the German supplier, whose server checks the emails of the contacts while they are typed: an email another ' +
      'contact shares is not asked about, and the question answered before is dropped; told apart by a change of the ' +
      'first, both emails are asked about at once, numbered in the order of what they ask',
    today,
    opens: german,
    checksEmails: true,
    opened: {
      pending: [claireEmail, karimEmail],
      requests: [emailAsked(CLAIRE, 'waiting'), emailAsked(KARIM, 'waiting')],
    },
    moves: [
      {
        do: 'answer',
        request: 0,
        issues: [],
        then: { pending: [karimEmail], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'waiting')] },
      },
      {
        do: 'answer',
        request: 1,
        issues: [],
        then: { pending: [], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'answered')] },
      },
      {
        do: 'enter',
        path: karimEmail,
        value: CLAIRE,
        then: { dirty: [karimEmail], unsaved: true },
      },
      {
        do: 'leave',
        path: karimEmail,
        then: { touched: [karimEmail], shown: [issue('contact-email-unique', ...karimEmail)] },
      },
      {
        do: 'enter',
        path: claireEmail,
        value: CLAIRE_TYPED,
        then: {
          shown: [],
          dirty: [claireEmail, karimEmail],
          pending: [claireEmail, karimEmail],
          requests: [
            emailAsked(CLAIRE, 'answered'),
            emailAsked(KARIM, 'answered'),
            emailAsked(CLAIRE, 'waiting'),
            emailAsked(CLAIRE_TYPED, 'waiting'),
          ],
        },
      },
      {
        do: 'answer',
        request: 2,
        issues: [issue('contact-email-taken', ...karimEmail)],
        then: {
          pending: [claireEmail],
          shown: [issue('contact-email-taken', ...karimEmail)],
          requests: [
            emailAsked(CLAIRE, 'answered'),
            emailAsked(KARIM, 'answered'),
            emailAsked(CLAIRE, 'answered'),
            emailAsked(CLAIRE_TYPED, 'waiting'),
          ],
        },
      },
    ],
  },
  {
    name: "a contact's email checked, then the changes discarded",
    given:
      'the German supplier, whose server checks the emails of the contacts while they are typed, holding the email ' +
      'of the second for another supplier: discarding the changes asks again about the email they changed back, ' +
      'and nothing about the one they left as it was, whose answer stays',
    today,
    opens: german,
    checksEmails: true,
    opened: {
      pending: [claireEmail, karimEmail],
      requests: [emailAsked(CLAIRE, 'waiting'), emailAsked(KARIM, 'waiting')],
    },
    moves: [
      {
        do: 'answer',
        request: 0,
        issues: [],
        then: { pending: [karimEmail], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'waiting')] },
      },
      {
        do: 'answer',
        request: 1,
        issues: [issue('contact-email-taken', ...karimEmail)],
        then: { pending: [], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'answered')] },
      },
      {
        do: 'enter',
        path: claireEmail,
        value: CLAIRE_TYPED,
        then: {
          pending: [claireEmail],
          dirty: [claireEmail],
          unsaved: true,
          requests: [
            emailAsked(CLAIRE, 'answered'),
            emailAsked(KARIM, 'answered'),
            emailAsked(CLAIRE_TYPED, 'waiting'),
          ],
        },
      },
      {
        do: 'discard',
        then: {
          dirty: [],
          unsaved: false,
          requests: [
            emailAsked(CLAIRE, 'answered'),
            emailAsked(KARIM, 'answered'),
            emailAsked(CLAIRE_TYPED, 'aborted'),
            emailAsked(CLAIRE, 'waiting'),
          ],
        },
      },
      { do: 'go', step: 'contacts', then: { step: 'contacts' } },
      {
        do: 'next',
        then: { touched: inputsOf(german, 'contacts'), shown: [issue('contact-email-taken', ...karimEmail)] },
      },
    ],
  },
  {
    name: "a contact's email refused on submission, then the changes discarded",
    given:
      'the German supplier, whose server checks the emails of the contacts while they are typed and found nothing: ' +
      'the server refuses the submission for the email of the second; an issue of the server holds no check back, ' +
      'so that discarding the changes, which drops it, asks nothing about the email it left as it was',
    today,
    opens: german,
    checksEmails: true,
    opened: {
      pending: [claireEmail, karimEmail],
      requests: [emailAsked(CLAIRE, 'waiting'), emailAsked(KARIM, 'waiting')],
    },
    moves: [
      {
        do: 'answer',
        request: 0,
        issues: [],
        then: { pending: [karimEmail], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'waiting')] },
      },
      {
        do: 'answer',
        request: 1,
        issues: [],
        then: { pending: [], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'answered')] },
      },
      {
        do: 'submit',
        then: {
          touched: inputsOf(german),
          requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'answered'), submission('waiting')],
        },
      },
      {
        do: 'answer',
        request: 2,
        issues: [issue('contact-email-taken', ...karimEmail)],
        then: {
          shown: [issue('contact-email-taken', ...karimEmail)],
          requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'answered'), submission('answered')],
        },
      },
      { do: 'discard', then: { shown: [], touched: [] } },
    ],
  },
  {
    name: 'an email typed letter by letter, asked about once after a pause',
    given:
      'the German supplier, a draft whose emails the server is asked about once the form has stood open for the ' +
      'pause: an email well formed before its last letter is asked about once, when the typing has stopped for the ' +
      'pause, which typing in another input does not start again; it waits all along',
    today,
    opens: german,
    checksEmails: true,
    lapse: askingPause - 1,
    opened: { pending: [claireEmail, karimEmail] },
    moves: [
      {
        do: 'wait',
        lapse: 1,
        then: { requests: [emailAsked(CLAIRE, 'waiting'), emailAsked(KARIM, 'waiting')] },
      },
      {
        do: 'answer',
        request: 0,
        issues: [],
        then: { pending: [karimEmail], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'waiting')] },
      },
      { do: 'answer', request: 1, issues: [], then: { pending: [], requests: bothAnswered } },
      {
        do: 'enter',
        path: karimEmail,
        value: 'k.benali@mueller.d',
        lapse: 200,
        then: { pending: [karimEmail], dirty: [karimEmail], unsaved: true },
      },
      { do: 'enter', path: karimEmail, value: 'k.benali@mueller.de', lapse: askingPause - 1 },
      { do: 'enter', path: karimEmail, value: 'k.benali@mueller.dev', lapse: 200 },
      {
        do: 'enter',
        path: karimPhone,
        value: '+49 711 555 0199',
        lapse: askingPause - 201,
        then: { dirty: [karimEmail, karimPhone] },
      },
      {
        do: 'wait',
        lapse: 1,
        then: { requests: [...bothAnswered, emailAsked('k.benali@mueller.dev', 'waiting')] },
      },
      {
        do: 'answer',
        request: 2,
        issues: [issue('contact-email-taken', ...karimEmail)],
        then: { pending: [], requests: [...bothAnswered, emailAsked('k.benali@mueller.dev', 'answered')] },
      },
      {
        do: 'leave',
        path: karimEmail,
        then: { touched: [karimEmail], shown: [issue('contact-email-taken', ...karimEmail)] },
      },
    ],
  },
  {
    name: 'Next and Submit pressed, then the SIREN typed again, before the pause ends',
    given:
      'the French supplier: while the pause of the SIREN it opens with runs, the SIREN waits, Next stays and Submit ' +
      'sends nothing; replaced within the pause, it is never asked about, nor is a SIREN the form rejects; typed ' +
      'right again, it stands for a whole pause, and the values go once the server has answered',
    today,
    opens: french,
    lapse: 100,
    opened: { pending: [siren] },
    moves: [
      { do: 'next', lapse: 100, then: { touched: inputsOf(french, 'company') } },
      { do: 'submit', lapse: 100, then: { touched: inputsOf(french) } },
      {
        do: 'enter',
        path: siren,
        value: '222222226',
        lapse: 300,
        then: { dirty: [siren], unsaved: true, shown: [issue('vat-key', ...companyStep, 'vatNumber')] },
      },
      {
        do: 'enter',
        path: siren,
        value: '222222220',
        then: {
          pending: [],
          shown: [issue('siren-checksum', ...siren), issue('vat-key', ...companyStep, 'vatNumber')],
        },
      },
      {
        do: 'enter',
        path: siren,
        value: '123456782',
        lapse: askingPause - 1,
        then: { pending: [siren], shown: [], dirty: [], unsaved: false },
      },
      { do: 'wait', lapse: 1, then: { requests: [asked('123456782', 'waiting')] } },
      { do: 'answer', request: 0, issues: [], then: { pending: [], requests: [asked('123456782', 'answered')] } },
      { do: 'submit', lapse: 0, then: { requests: [asked('123456782', 'answered'), submission('waiting')] } },
    ],
  },
  {
    name: 'a contact moved, then removed, before the pause ends',
    given:
      'the German supplier, whose server checks the emails of the contacts while they are typed: the pause of an ' +
      'email follows its contact through a move, without starting again; a contact removed within the pause is never ' +
      'asked about, and added back stands for a whole pause',
    today,
    opens: german,
    checksEmails: true,
    opened: {
      pending: [claireEmail, karimEmail],
      requests: [emailAsked(CLAIRE, 'waiting'), emailAsked(KARIM, 'waiting')],
    },
    moves: [
      {
        do: 'answer',
        request: 0,
        issues: [],
        then: { pending: [karimEmail], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'waiting')] },
      },
      { do: 'answer', request: 1, issues: [], then: { pending: [], requests: bothAnswered } },
      {
        do: 'enter',
        path: karimEmail,
        value: KARIM_AGAIN,
        lapse: 200,
        then: { pending: [karimEmail], dirty: [karimEmail], unsaved: true },
      },
      { do: 'move', path: [...contacts, key('c2')], index: 0, lapse: askingPause - 201 },
      { do: 'wait', lapse: 1, then: { requests: [...bothAnswered, emailAsked(KARIM_AGAIN, 'waiting')] } },
      {
        do: 'enter',
        path: karimEmail,
        value: KARIM_TYPED,
        lapse: 200,
        then: { requests: [...bothAnswered, emailAsked(KARIM_AGAIN, 'aborted')] },
      },
      { do: 'remove', path: [...contacts, key('c2')], then: { pending: [], dirty: [] } },
      {
        do: 'insert',
        path: contacts,
        index: 1,
        value: karimTyped,
        lapse: askingPause - 1,
        then: { pending: [karimEmail] },
      },
      {
        do: 'wait',
        lapse: 1,
        then: {
          requests: [...bothAnswered, emailAsked(KARIM_AGAIN, 'aborted'), emailAsked(KARIM_TYPED, 'waiting')],
        },
      },
    ],
  },
  {
    name: 'the changes discarded before the pause ends',
    given:
      'the German supplier, whose server checks the emails of the contacts while they are typed: the email typed is ' +
      'never asked about once the changes are discarded, and the one given back stands for a whole pause',
    today,
    opens: german,
    checksEmails: true,
    opened: {
      pending: [claireEmail, karimEmail],
      requests: [emailAsked(CLAIRE, 'waiting'), emailAsked(KARIM, 'waiting')],
    },
    moves: [
      {
        do: 'answer',
        request: 0,
        issues: [],
        then: { pending: [karimEmail], requests: [emailAsked(CLAIRE, 'answered'), emailAsked(KARIM, 'waiting')] },
      },
      { do: 'answer', request: 1, issues: [], then: { pending: [], requests: bothAnswered } },
      {
        do: 'enter',
        path: claireEmail,
        value: CLAIRE_TYPED,
        lapse: 300,
        then: { pending: [claireEmail], dirty: [claireEmail], unsaved: true },
      },
      { do: 'discard', lapse: askingPause - 1, then: { dirty: [], unsaved: false } },
      { do: 'wait', lapse: 1, then: { requests: [...bothAnswered, emailAsked(CLAIRE, 'waiting')] } },
    ],
  },
  {
    name: 'dirty and touched',
    given:
      'the German supplier: a value typed then set back is clean again, a field left stays touched, a sub-form ' +
      'hidden shows neither and gets both back once shown, a line added then removed leaves nothing, and discarding ' +
      'clears all',
    today,
    opens: german,
    moves: [
      {
        do: 'enter',
        path: [...companyStep, 'legalName'],
        value: 'Müller Präzision AG',
        then: { dirty: [[...companyStep, 'legalName']], unsaved: true },
      },
      { do: 'leave', path: [...companyStep, 'legalName'], then: { touched: [[...companyStep, 'legalName']] } },
      {
        do: 'enter',
        path: [...companyStep, 'legalName'],
        value: 'Müller Präzision GmbH',
        then: { dirty: [], unsaved: false },
      },
      {
        do: 'leave',
        path: [...companyStep, 'billingAddress', 'street'],
        then: {
          touched: [
            [...companyStep, 'legalName'],
            [...companyStep, 'billingAddress', 'street'],
          ],
        },
      },
      {
        do: 'enter',
        path: [...companyStep, 'billingAddress', 'street'],
        value: 'Postfach 1121',
        then: { dirty: [[...companyStep, 'billingAddress', 'street']], unsaved: true },
      },
      {
        do: 'enter',
        path: [...companyStep, 'billingSameAsHeadOffice'],
        value: true,
        then: {
          touched: [[...companyStep, 'legalName']],
          dirty: [[...companyStep, 'billingSameAsHeadOffice']],
        },
      },
      {
        do: 'enter',
        path: [...companyStep, 'billingSameAsHeadOffice'],
        value: false,
        then: {
          touched: [
            [...companyStep, 'legalName'],
            [...companyStep, 'billingAddress', 'street'],
          ],
          dirty: [[...companyStep, 'billingAddress', 'street']],
        },
      },
      {
        do: 'enter',
        path: [...companyStep, 'billingAddress', 'street'],
        value: 'Postfach 1120',
        then: { dirty: [], unsaved: false },
      },
      {
        do: 'insert',
        path: ['documents'],
        index: 1,
        value: complete(otherDocument(3), 'documents[*]'),
        then: { unsaved: true },
      },
      {
        do: 'enter',
        path: ['documents', key('d3'), 'fileName'],
        value: 'annexe-3-signee.pdf',
        then: { dirty: [['documents', key('d3'), 'fileName']] },
      },
      { do: 'remove', path: ['documents', key('d3')], then: { dirty: [], unsaved: false } },
      {
        do: 'enter',
        path: [...companyStep, 'legalName'],
        value: 'Müller Präzision AG',
        then: { dirty: [[...companyStep, 'legalName']], unsaved: true },
      },
      { do: 'move', path: [...contacts, key('c2')], index: 0 },
      { do: 'discard', then: { touched: [], dirty: [], unsaved: false } },
    ],
  },
  {
    name: 'a list of fifty products',
    given:
      'the German supplier with 49 products: the fiftieth is taken, a fifty-first is refused until one goes, and a ' +
      'reference shared with the twelfth product is marked on both, wherever the line moves',
    today,
    opens: fortyNine,
    moves: [
      { do: 'insert', path: products, index: 49, value: product(plainProduct(50)), then: { unsaved: true } },
      { do: 'go', step: 'catalogue', then: { step: 'catalogue' } },
      { do: 'next', then: { step: 'documents', touched: inputsOf(fifty, 'catalogue') } },
      { do: 'go', step: 'catalogue', then: { step: 'catalogue' } },
      {
        do: 'insert',
        path: products,
        index: 0,
        value: product(plainProduct(51)),
        then: { shown: [issue('catalogue-max', ...products)] },
      },
      { do: 'next', then: { touched: inputsOf(fiftyOne, 'catalogue') } },
      {
        do: 'enter',
        path: [...products, key('p51'), 'reference'],
        value: 'gen-012',
        then: {
          shown: [
            issue('catalogue-max', ...products),
            issue('product-reference-unique', ...products, key('p51'), 'reference'),
            issue('product-reference-unique', ...products, key('p12'), 'reference'),
          ],
          dirty: [[...products, key('p51'), 'reference']],
        },
      },
      { do: 'move', path: [...products, key('p51')], index: 25 },
      {
        do: 'remove',
        path: [...products, key('p20')],
        then: {
          touched: inputsOf(fiftyLeft, 'catalogue'),
          shown: [
            issue('product-reference-unique', ...products, key('p51'), 'reference'),
            issue('product-reference-unique', ...products, key('p12'), 'reference'),
          ],
        },
      },
      {
        do: 'enter',
        path: [...products, key('p51'), 'reference'],
        value: 'GEN-051',
        then: { shown: [], dirty: [] },
      },
      { do: 'next', then: { step: 'documents' } },
    ],
  },
  {
    name: 'a draft saved, then discarded',
    given:
      'the French supplier: Next waits for the answer about the SIREN, a change is submitted and saved, and ' +
      'discarding a later change gives back the values saved, not the ones the form opened with',
    today,
    opens: french,
    opened: { pending: [siren], requests: [asked('123456782', 'waiting')] },
    moves: [
      { do: 'next', then: { touched: inputsOf(french, 'company') } },
      { do: 'answer', request: 0, issues: [], then: { pending: [], requests: [asked('123456782', 'answered')] } },
      { do: 'next', then: { step: 'contacts' } },
      {
        do: 'enter',
        path: [...contacts, key('c2'), 'phone'],
        value: '+33 1 98 76 54 32',
        then: { dirty: [[...contacts, key('c2'), 'phone']], unsaved: true },
      },
      { do: 'go', step: 'documents', then: { step: 'documents' } },
      {
        do: 'submit',
        then: { touched: inputsOf(french), requests: [asked('123456782', 'answered'), submission('waiting')] },
      },
      {
        do: 'answer',
        request: 1,
        issues: [],
        then: {
          touched: [],
          dirty: [],
          unsaved: false,
          requests: [asked('123456782', 'answered'), submission('answered')],
        },
      },
      {
        do: 'enter',
        path: [...contacts, key('c2'), 'phone'],
        value: '',
        then: { dirty: [[...contacts, key('c2'), 'phone']], unsaved: true },
      },
      { do: 'discard', then: { step: 'company', dirty: [], unsaved: false } },
    ],
  },
  {
    name: 'a step checked, then the values saved',
    given:
      'the German supplier: Next checks the first step, then the values are saved; the legal name erased afterwards ' +
      'shows its issue once left, not before, the step no longer checked nor the form submitted',
    today,
    opens: german,
    moves: [
      { do: 'next', then: { step: 'contacts', touched: inputsOf(german, 'company') } },
      { do: 'submit', then: { touched: inputsOf(german), requests: [submission('waiting')] } },
      { do: 'answer', request: 0, issues: [], then: { touched: [], requests: [submission('answered')] } },
      { do: 'go', step: 'company', then: { step: 'company' } },
      { do: 'enter', path: legalName, value: '', then: { dirty: [legalName], unsaved: true } },
      { do: 'leave', path: legalName, then: { shown: [issue('legal-name', ...legalName)], touched: [legalName] } },
    ],
  },
  {
    name: 'an invalid form submitted, then corrected',
    given:
      'the German supplier without any contact, submitted from the last step: nothing reaches the server, the issues ' +
      'of the empty list of contacts are shown although no input stands under it, and a contact added clears them',
    today,
    opens: noContact,
    moves: [
      { do: 'go', step: 'documents', then: { step: 'documents' } },
      {
        do: 'submit',
        then: {
          touched: inputsOf(noContact),
          shown: [
            issue('contacts-count', ...contacts),
            issue('one-primary', ...contacts),
            issue('billing-contact', ...contacts),
          ],
        },
      },
      { do: 'insert', path: contacts, index: 0, value: billingContact, then: { shown: [], unsaved: true } },
      {
        do: 'submit',
        then: { touched: inputsOf(edit(noContact, contacts, [billingContact])), requests: [submission('waiting')] },
      },
      {
        do: 'answer',
        request: 0,
        issues: [],
        then: { touched: [], unsaved: false, requests: [submission('answered')] },
      },
    ],
  },
  {
    name: 'a sub-form shown after its step was checked',
    given:
      'the German supplier without a parent company: Next touches the hidden sub-form too, so that once its box is ' +
      'checked its inputs show touched, and the issue of the empty sub-form is shown, its step being checked',
    today,
    opens: noParent,
    moves: [
      { do: 'next', then: { step: 'contacts', touched: inputsOf(noParent, 'company') } },
      { do: 'go', step: 'company', then: { step: 'company' } },
      {
        do: 'enter',
        path: [...companyStep, 'hasParentCompany'],
        value: true,
        then: {
          touched: inputsOf(edit(noParent, [...companyStep, 'hasParentCompany'], true), 'company'),
          shown: [issue('parent-required', ...companyStep, 'parent')],
          dirty: [[...companyStep, 'hasParentCompany']],
          unsaved: true,
        },
      },
      {
        do: 'enter',
        path: [...companyStep, 'hasParentCompany'],
        value: false,
        then: { touched: inputsOf(noParent, 'company'), shown: [], dirty: [], unsaved: false },
      },
    ],
  },
  {
    name: 'a parent company started by its name, its address left empty',
    given:
      'the German supplier without a parent company: its box checked and its name typed, every other field of the ' +
      'sub-form is asked for, those of its address included, though nothing is entered in the address itself',
    today,
    opens: noParent,
    moves: [
      {
        do: 'enter',
        path: [...companyStep, 'hasParentCompany'],
        value: true,
        then: { dirty: [[...companyStep, 'hasParentCompany']], unsaved: true },
      },
      {
        do: 'enter',
        path: [...companyStep, 'parent', 'legalName'],
        value: 'Müller Holding',
        then: {
          dirty: [
            [...companyStep, 'hasParentCompany'],
            [...companyStep, 'parent', 'legalName'],
          ],
        },
      },
      {
        do: 'next',
        then: {
          touched: inputsOf(edit(noParent, [...companyStep, 'hasParentCompany'], true), 'company'),
          shown: [
            issue('country-code', ...companyStep, 'parent', 'country'),
            issue('number-entered', ...companyStep, 'parent', 'ownershipPercent'),
            issue('address-fields', ...companyStep, 'parent', 'address', 'street'),
            issue('postal-code', ...companyStep, 'parent', 'address', 'postalCode'),
            issue('address-fields', ...companyStep, 'parent', 'address', 'city'),
            issue('country-code', ...companyStep, 'parent', 'address', 'country'),
          ],
        },
      },
    ],
  },
  {
    name: 'a server issue dropped with the changes discarded',
    given:
      'the German supplier, submitted: the server holds the email of the second contact for another supplier; ' +
      'discarding the changes drops that issue with them, so that the same values, submitted again, reach the server',
    today,
    opens: german,
    moves: [
      { do: 'go', step: 'documents', then: { step: 'documents' } },
      { do: 'submit', then: { touched: inputsOf(german), requests: [submission('waiting')] } },
      {
        do: 'answer',
        request: 0,
        issues: [issue('contact-email-taken', ...contacts, key('c2'), 'email')],
        then: {
          shown: [issue('contact-email-taken', ...contacts, key('c2'), 'email')],
          requests: [submission('answered')],
        },
      },
      { do: 'discard', then: { step: 'company', touched: [], shown: [] } },
      {
        do: 'submit',
        then: { touched: inputsOf(german), requests: [submission('answered'), submission('waiting')] },
      },
      {
        do: 'answer',
        request: 1,
        issues: [],
        then: { touched: [], requests: [submission('answered'), submission('answered')] },
      },
    ],
  },
  {
    name: 'a submission held back while the server checks the SIREN',
    given:
      'the French supplier, submitted while the server is still asked about its SIREN: nothing is sent until it ' +
      'answers, and submitted again once it has, the values go',
    today,
    opens: french,
    opened: { pending: [siren], requests: [asked('123456782', 'waiting')] },
    moves: [
      { do: 'go', step: 'documents', then: { step: 'documents' } },
      { do: 'submit', then: { touched: inputsOf(french) } },
      { do: 'answer', request: 0, issues: [], then: { pending: [], requests: [asked('123456782', 'answered')] } },
      { do: 'submit', then: { requests: [asked('123456782', 'answered'), submission('waiting')] } },
      {
        do: 'answer',
        request: 1,
        issues: [],
        then: { touched: [], requests: [asked('123456782', 'answered'), submission('answered')] },
      },
    ],
  },
  {
    name: 'a sub-form shown after a submission held back, then discarded',
    given:
      'the German supplier without a parent company nor its founding date: Submit touches the hidden sub-form too, ' +
      'so that once its box is checked its inputs show touched and its issue is shown; discarding forgets both',
    today,
    opens: noParentUndated,
    moves: [
      { do: 'go', step: 'documents', then: { step: 'documents' } },
      {
        do: 'submit',
        then: { touched: inputsOf(noParentUndated), shown: [issue('required-text', ...companyStep, 'foundedOn')] },
      },
      {
        do: 'enter',
        path: [...companyStep, 'hasParentCompany'],
        value: true,
        then: {
          touched: inputsOf(edit(noParentUndated, [...companyStep, 'hasParentCompany'], true)),
          shown: [
            issue('required-text', ...companyStep, 'foundedOn'),
            issue('parent-required', ...companyStep, 'parent'),
          ],
          dirty: [[...companyStep, 'hasParentCompany']],
          unsaved: true,
        },
      },
      { do: 'discard', then: { step: 'company', touched: [], shown: [], dirty: [], unsaved: false } },
      {
        do: 'enter',
        path: [...companyStep, 'hasParentCompany'],
        value: true,
        then: { dirty: [[...companyStep, 'hasParentCompany']], unsaved: true },
      },
    ],
  },
  {
    name: 'a hidden sub-form changed, then hidden again',
    given:
      'the German supplier whose billing address follows the head office: the box unchecked, a line of the billing ' +
      'address typed, then the box checked again; what the hidden sub-form holds is not submitted: nothing unsaved',
    today,
    opens: billingFollows,
    moves: [
      {
        do: 'enter',
        path: [...companyStep, 'billingSameAsHeadOffice'],
        value: false,
        then: { dirty: [[...companyStep, 'billingSameAsHeadOffice']], unsaved: true },
      },
      {
        do: 'enter',
        path: [...companyStep, 'billingAddress', 'street'],
        value: 'Postfach 9',
        then: {
          dirty: [
            [...companyStep, 'billingSameAsHeadOffice'],
            [...companyStep, 'billingAddress', 'street'],
          ],
        },
      },
      {
        do: 'enter',
        path: [...companyStep, 'billingSameAsHeadOffice'],
        value: true,
        then: { dirty: [], unsaved: false },
      },
    ],
  },
  {
    name: 'a server out of reach, the same values sent again',
    given:
      'the German supplier, submitted while the server cannot be reached: a warning marks the whole form and holds ' +
      'nothing back; the next answer replaces it, a submission saved drops it, and so does any value typed',
    today,
    opens: german,
    moves: [
      { do: 'go', step: 'documents', then: { step: 'documents' } },
      { do: 'submit', then: { touched: inputsOf(german), requests: [submission('waiting')] } },
      {
        do: 'answer',
        request: 0,
        issues: [issue('server-unavailable')],
        then: { shown: [issue('server-unavailable')], requests: [submission('answered')] },
      },
      { do: 'submit', then: { requests: [submission('answered'), submission('waiting')] } },
      {
        do: 'answer',
        request: 1,
        issues: [issue('server-unavailable')],
        then: { requests: [submission('answered'), submission('answered')] },
      },
      {
        do: 'submit',
        then: { requests: [submission('answered'), submission('answered'), submission('waiting')] },
      },
      {
        do: 'answer',
        request: 2,
        issues: [],
        then: {
          touched: [],
          shown: [],
          requests: [submission('answered'), submission('answered'), submission('answered')],
        },
      },
      { do: 'leave', path: legalName, then: { touched: [legalName] } },
      {
        do: 'submit',
        then: {
          touched: inputsOf(german),
          requests: [...Array.from({ length: 3 }, () => submission('answered')), submission('waiting')],
        },
      },
      {
        do: 'answer',
        request: 3,
        issues: [issue('server-unavailable')],
        then: {
          shown: [issue('server-unavailable')],
          requests: Array.from({ length: 4 }, () => submission('answered')),
        },
      },
      {
        do: 'enter',
        path: legalName,
        value: 'Müller Präzision AG',
        then: { shown: [], dirty: [legalName], unsaved: true },
      },
      { do: 'enter', path: legalName, value: 'Müller Präzision GmbH', then: { dirty: [], unsaved: false } },
    ],
  },
  {
    name: 'a server check of the SIREN that fails',
    given:
      'the French supplier, whose SIREN the server fails to answer about: nothing is shown and nothing held back, ' +
      'since the server checks the SIREN again on submission',
    today,
    opens: french,
    opened: { pending: [siren], requests: [asked('123456782', 'waiting')] },
    moves: [
      { do: 'fail', request: 0, then: { pending: [], requests: [asked('123456782', 'failed')] } },
      { do: 'next', then: { step: 'contacts', touched: inputsOf(french, 'company') } },
    ],
  },
  {
    name: 'Submit pressed again while the submission waits',
    given: 'the German supplier, submitted twice before the server answers: one submission reaches the server',
    today,
    opens: german,
    moves: [
      { do: 'go', step: 'documents', then: { step: 'documents' } },
      { do: 'submit', then: { touched: inputsOf(german), requests: [submission('waiting')] } },
      { do: 'submit' },
      { do: 'answer', request: 0, issues: [], then: { touched: [], requests: [submission('answered')] } },
    ],
  },
  {
    name: 'the form changed, discarded and submitted again while the submission waits',
    given:
      'the German supplier, submitted: until the server answers, an entry, a contact added, moved or removed, Next, ' +
      'Discard and Submit change nothing, so that one submission reaches the server and what it saves is what the ' +
      'form shows; the steps still show, and the form takes entries again once answered',
    today,
    opens: german,
    moves: [
      { do: 'submit', then: { touched: inputsOf(german), requests: [submission('waiting')] } },
      { do: 'enter', path: legalName, value: 'Müller GmbH' },
      { do: 'enter', path: [...companyStep, 'hasParentCompany'], value: false },
      { do: 'go', step: 'contacts', then: { step: 'contacts' } },
      { do: 'insert', path: contacts, index: 0, value: complete(salesContact(3), 'contacts[*]') },
      { do: 'move', path: [...contacts, key('c2')], index: 0 },
      { do: 'remove', path: [...contacts, key('c1')] },
      { do: 'next' },
      { do: 'discard' },
      { do: 'submit' },
      { do: 'answer', request: 0, issues: [], then: { touched: [], requests: [submission('answered')] } },
      { do: 'enter', path: legalName, value: 'Müller GmbH', then: { dirty: [legalName], unsaved: true } },
      { do: 'discard', then: { step: 'company', dirty: [], unsaved: false } },
    ],
  },
  {
    name: 'a line put back in its place, the warning of the server kept',
    given:
      'the German supplier, submitted while the server is out of reach: a contact dropped back in its own place ' +
      'changes no value and keeps the warning; moved below the next one, it changes the values, and the warning goes',
    today,
    opens: german,
    moves: [
      { do: 'submit', then: { touched: inputsOf(german), requests: [submission('waiting')] } },
      {
        do: 'answer',
        request: 0,
        issues: [issue('server-unavailable')],
        then: { shown: [issue('server-unavailable')], requests: [submission('answered')] },
      },
      { do: 'move', path: [...contacts, key('c1')], index: 0 },
      { do: 'move', path: [...contacts, key('c1')], index: 1, then: { shown: [], unsaved: true } },
    ],
  },
  {
    name: 'the SIREN refused on submission, then the changes discarded',
    given:
      'the French supplier, its SIREN checked while typed, then refused by the server on submission: discarding the ' +
      'changes drops that refusal, which held no check back, and the server is not asked about the same SIREN again',
    today,
    opens: french,
    opened: { pending: [siren], requests: [asked('123456782', 'waiting')] },
    moves: [
      { do: 'answer', request: 0, issues: [], then: { pending: [], requests: [asked('123456782', 'answered')] } },
      {
        do: 'submit',
        then: { touched: inputsOf(french), requests: [asked('123456782', 'answered'), submission('waiting')] },
      },
      {
        do: 'answer',
        request: 1,
        issues: [issue('siren-taken', ...siren)],
        then: {
          shown: [issue('siren-taken', ...siren)],
          requests: [asked('123456782', 'answered'), submission('answered')],
        },
      },
      { do: 'discard', then: { touched: [], shown: [] } },
    ],
  },
  {
    name: 'the SIREN refused on submission, then given a foreign registration and discarded',
    given:
      'the French supplier, its SIREN refused by the server on submission, then a foreign registration entered: ' +
      'the SIREN is held by an issue of the form, and asked about again once the changes discarded drop it',
    today,
    opens: french,
    opened: { pending: [siren], requests: [asked('123456782', 'waiting')] },
    moves: [
      { do: 'answer', request: 0, issues: [], then: { pending: [], requests: [asked('123456782', 'answered')] } },
      {
        do: 'submit',
        then: { touched: inputsOf(french), requests: [asked('123456782', 'answered'), submission('waiting')] },
      },
      {
        do: 'answer',
        request: 1,
        issues: [issue('siren-taken', ...siren)],
        then: {
          shown: [issue('siren-taken', ...siren)],
          requests: [asked('123456782', 'answered'), submission('answered')],
        },
      },
      {
        do: 'enter',
        path: [...companyStep, 'foreignRegistration'],
        value: 'HRB 123456',
        then: {
          shown: [
            issue('siren-taken', ...siren),
            issue('one-registration', ...siren),
            issue('one-registration', ...companyStep, 'foreignRegistration'),
          ],
          dirty: [[...companyStep, 'foreignRegistration']],
          unsaved: true,
        },
      },
      {
        do: 'discard',
        then: {
          touched: [],
          shown: [],
          dirty: [],
          unsaved: false,
          pending: [siren],
          requests: [asked('123456782', 'answered'), submission('answered'), asked('123456782', 'waiting')],
        },
      },
    ],
  },
];

// The family that plays every input of the form alone, from the tables of the catalogue: a value typed, then the one
// it held, then the input left, then the changes discarded. Each input must be the only one dirty, then none, then the
// only one touched, then none: an input that shares its state with another, anywhere in the form, fails. The values
// hold two elements in every list, and the same keys under two parents, so that an element found by its key in the
// wrong list fails as well.

/** Another value an input of `pattern` takes, in place of `value`: whether the form accepts it does not matter. */
function otherThan(pattern: string, value: unknown): unknown {
  const field = fields[pattern]!;
  const choices = options[pattern] ?? options[`${pattern}[*]`];
  switch (field.kind) {
    case 'number':
    case 'whole-number':
      return typeof value === 'number' ? value + 1 : 1;
    case 'boolean':
      return value !== true;
    case 'date':
      return value === '2001-02-03' ? '2001-02-04' : '2001-02-03';
    case 'choices':
      return JSON.stringify(value) === JSON.stringify([choices![0]]) ? [choices![1]] : [choices![0]];
    case 'choice':
      return choices ? choices.find((option) => option !== value) : value === 'BE' ? 'NL' : 'BE';
    default:
      // Within the length its input takes: the last character of a text of that length gives way.
      return `${typeof value === 'string' ? value.slice(0, lengths[pattern]! - 1) : ''}x`;
  }
}

function valueAt(values: unknown, path: PilotPath): unknown {
  return path.reduce<unknown>(
    (current, segment) =>
      typeof segment === 'object'
        ? (Array.isArray(current) ? current : []).find((element: unknown) => record(element)['key'] === segment.key)
        : record(current)[segment as string],
    values,
  );
}

const describe = (path: PilotPath): string =>
  path.map((segment) => (typeof segment === 'object' ? `{${segment.key}}` : String(segment))).join('.');

const alone: readonly Interaction[] = inputsOf(twoOfEach).map((path) => {
  const held = valueAt(twoOfEach, path);
  return {
    name: `input alone: ${describe(path)}`,
    given:
      'the German supplier, every sub-form shown, two elements in every list: one input typed in, set back, left, ' +
      'then the changes discarded',
    today,
    opens: twoOfEach,
    moves: [
      { do: 'enter', path, value: otherThan(pathPattern(path), held), then: { dirty: [path], unsaved: true } },
      { do: 'enter', path, value: held, then: { dirty: [], unsaved: false } },
      { do: 'leave', path, then: { touched: [path] } },
      { do: 'discard', then: { touched: [] } },
    ],
  };
});

export const interactions: readonly Interaction[] = [...written, ...alone];

/**
 * The scenarios that judge the pause before the server is asked, those that look at the form before it ends: a form
 * that asks without waiting fails each of them.
 */
export const ofThePause: readonly Interaction[] = interactions.filter(({ lapse, moves }) =>
  [lapse, ...moves.map((move) => move.lapse)].some((ms) => ms !== undefined && ms > 0 && ms < askingPause),
);
