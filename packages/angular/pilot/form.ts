// The pilot form written with Angular Signal Forms, but for what checks its fields, which each of its two versions
// gives: every constraint of the catalogue (examples/pilot/model.ts) a validator written by hand, without Yaltaan
// (validators.ts), or the schema and the rules of the pilot through the bridge (bridge.ts). Each raises the codes the
// catalogue gives, so that the scenarios judge it as they judge the form of the library.
//
// Here, what both share: the values in a model signal, the checks of the server while the user types, what the server
// receives (`toServer`, the derived values with it); and, counted apart, what the product requires that Signal Forms
// does not give (`PilotForm` below), each requirement under a comment that starts with "Requirement".
import { computed, linkedSignal, resource, signal, type Injector, type Signal } from '@angular/core';
import {
  applyEach,
  form,
  submit,
  validateAsync,
  validateTree,
  type FieldState,
  type FieldTree,
  type ReadonlyFieldTree,
  type SchemaPathTree,
  type ValidationError,
} from '@angular/forms/signals';

import { isSiren } from '../../../examples/pilot/checks.ts';

// The values, every field held whether entered or not: '' in an empty text, date or choice, `null` in an empty number.

export interface Address {
  street: string;
  postalCode: string;
  city: string;
  country: string;
}
export interface ParentCompany {
  legalName: string;
  country: string;
  siren: string;
  foreignRegistration: string;
  ownershipPercent: number | null;
  address: Address;
}
export interface Contact {
  key: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  roles: string[];
  primary: boolean;
}
export interface Tier {
  key: string;
  fromQuantity: number | null;
  discountPercent: number | null;
}
export interface Product {
  key: string;
  reference: string;
  label: string;
  category: string;
  unitPrice: number | null;
  taxable: boolean;
  vatRate: number | '';
  minimumQuantity: number | null;
  volumeDiscounts: Tier[];
}
export interface SupportingDocument {
  key: string;
  kind: string;
  fileName: string;
  issuedOn: string;
  expiresOn: string;
}
export interface Supplier {
  company: {
    legalName: string;
    country: string;
    siren: string;
    foreignRegistration: string;
    vatNumber: string;
    legalForm: string;
    legalFormOther: string;
    foundedOn: string;
    headOffice: Address;
    billingSameAsHeadOffice: boolean;
    billingAddress: Address;
    hasParentCompany: boolean;
    parent: ParentCompany;
  };
  contacts: Contact[];
  bank: { iban: string; bic: string; accountHolder: string };
  terms: {
    paymentTerm: string;
    depositPercent: number | null;
    contractNumber: string;
    contractSignedOn: string;
    validFrom: string;
    validTo: string;
  };
  catalogue: { currency: string; products: Product[] };
  documents: SupportingDocument[];
  declarations: { accuracy: boolean; dataProcessing: boolean };
}

/** An issue of the server: its code, and the path of its field from the root, list elements named by their `key`. */
export interface ServerIssue {
  readonly code: string;
  readonly path: readonly (string | number | { readonly key: string })[];
  /** A warning holds nothing back: the same values may be sent again. */
  readonly severity?: 'warning';
}

/** What the server tells of a SIREN while the user types it. */
export type AskSiren = (siren: string, signal: AbortSignal) => Promise<readonly ServerIssue[]>;

/** What the server tells of the email of a contact while the user types it. */
export type AskEmail = (email: string, signal: AbortSignal) => Promise<readonly ServerIssue[]>;

// What any form of the pilot does beside its checks: open empty, trim the legal name, read the server's answers.

const emptyAddress = (): Address => ({ street: '', postalCode: '', city: '', country: '' });

/** The values of a form opened empty: the billing address follows the head office, as the catalogue says. */
export function emptySupplier(): Supplier {
  return {
    company: {
      legalName: '',
      country: '',
      siren: '',
      foreignRegistration: '',
      vatNumber: '',
      legalForm: '',
      legalFormOther: '',
      foundedOn: '',
      headOffice: emptyAddress(),
      billingSameAsHeadOffice: true,
      billingAddress: emptyAddress(),
      hasParentCompany: false,
      parent: {
        legalName: '',
        country: '',
        siren: '',
        foreignRegistration: '',
        ownershipPercent: null,
        address: emptyAddress(),
      },
    },
    contacts: [],
    bank: { iban: '', bic: '', accountHolder: '' },
    terms: {
      paymentTerm: '',
      depositPercent: null,
      contractNumber: '',
      contractSignedOn: '',
      validFrom: '',
      validTo: '',
    },
    catalogue: { currency: '', products: [] },
    documents: [],
    declarations: { accuracy: false, dataProcessing: false },
  };
}

/** `values` with the legal name trimmed, as its input does when it loses focus. */
export function trimmed(values: Supplier): Supplier {
  return { ...values, company: { ...values.company, legalName: values.company.legalName.trim() } };
}

/** What the server answers a submission with, `emailTaken` the key of a contact whose email it holds elsewhere. */
export type ServerAnswer =
  'accepted' | 'siren-taken' | 'iban-rejected' | 'unavailable' | { readonly emailTaken: string };

/** The issue the server answers with, on the field it concerns; not reached, a warning on the whole form. */
export function serverIssue(answer: Exclude<ServerAnswer, 'accepted'>): ServerIssue {
  if (typeof answer === 'object') {
    return { code: 'pilot.email_taken', path: ['contacts', { key: answer.emailTaken }, 'email'] };
  }
  switch (answer) {
    case 'siren-taken':
      return { code: 'pilot.siren_taken', path: ['company', 'siren'] };
    case 'iban-rejected':
      return { code: 'pilot.iban_rejected', path: ['bank', 'iban'] };
    case 'unavailable':
      return { code: 'pilot.server_unavailable', path: [], severity: 'warning' };
  }
}

/** An error of Signal Forms of the code of an issue. */
export const error = (kind: string): ValidationError => ({ kind });
export const isFilled = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** Whether a sub-form holds anything but blanks: one the user has not started is absent, its fields not checked. */
export const started = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.values(value).some(started)
    : value !== undefined && value !== null && value !== '';

/** An email address: one @ and a dotted domain, each part without the separators, so that a failing match is linear. */
export const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

/** Whether `value`, lowercased, is shared by another element of `list` at `field`. */
export function sharedIgnoringCase<T>(list: readonly T[], field: (element: T) => unknown, value: unknown): boolean {
  if (!isFilled(value)) {
    return false;
  }
  const lower = value.toLowerCase();
  return list.filter((element) => String(field(element) ?? '').toLowerCase() === lower).length > 1;
}

/** How long, in milliseconds, a value stands before the server is asked about it. */
const PAUSE_MS = 500;

/**
 * Waits for the pause; throws once `signal` aborted meanwhile, the value replaced or removed: nothing is asked. The
 * `debounce` of `validateAsync` waits on the parameters Signal Forms gives, which `sirenAsked` and `emailAsked` stand
 * in for, and lets the first value, the one a draft opens with, through at once.
 */
async function pause(signal: AbortSignal): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  signal.throwIfAborted();
}

/**
 * The checks of the server while the user types, whatever else validates the form: the SIREN asked about through
 * `askSiren`, the email of each contact through `askEmail`, the form destroyed with `injector`; `sirenAsked` gives the
 * SIREN the server is asked about, `undefined` while none is, and `emailAsked` the email of the contact of a key.
 */
function serverChecks(
  p: SchemaPathTree<Supplier>,
  injector: Injector,
  askSiren: AskSiren | undefined,
  sirenAsked: () => string | undefined,
  askEmail: AskEmail | undefined,
  emailAsked: (key: string) => string | undefined,
): void {
  if (askSiren !== undefined) {
    // Asked once nothing else is wrong with the SIREN: Signal Forms waits for the field's own validators to pass.
    validateAsync(p.company.siren, {
      params: ({ value }) => (isFilled(value()) ? value() : undefined),
      // Requirement: an issue of the server about the SIREN holds no check back; Signal Forms asks only while no
      // other error holds the field, the server's refusal of a submission included, so that it asked again once
      // that refusal went, the SIREN unchanged (a discard): the SIREN asked is given by `sirenAsked`.
      // Workaround: Signal Forms (22.3) creates the resource in an injector of its own, destroyed only when the
      // field goes, so that a form destroyed kept its check alive, and in memory: it is given the form's injector.
      factory: () =>
        resource({
          params: sirenAsked,
          loader: async ({ params: asked, abortSignal }) => {
            await pause(abortSignal);
            return askSiren(asked, abortSignal);
          },
          injector,
        }),
      onSuccess: (issues) => issues.map((issue) => error(issue.code)),
      // A check the server fails to answer holds nothing back: the server checks the SIREN again on submission.
      onError: () => undefined,
    });
  }
  if (askEmail !== undefined) {
    applyEach(p.contacts, (contact) => {
      // Asked once nothing else is wrong with the email, as the SIREN is, and for the same reasons given by
      // `emailAsked`, the contact named by its key, kept from the last time Signal Forms asked (Requirement), and
      // given the form's injector (Workaround), where the resource of a contact removed stays until the form goes. A
      // contact removed drops its question: the parameters of its field, read again, throw (an orphan field), which
      // ends the resource and aborts the request.
      validateAsync(contact.email, {
        params: ({ value, valueOf }) => (isFilled(value()) ? { key: valueOf(contact.key), email: value() } : undefined),
        factory: (params) => {
          let key: string | undefined;
          return resource({
            params: () => {
              const given = params();
              key = given?.key ?? key;
              return key === undefined ? undefined : emailAsked(key);
            },
            loader: async ({ params: asked, abortSignal }) => {
              await pause(abortSignal);
              return askEmail(asked, abortSignal);
            },
            injector,
          });
        },
        onSuccess: (issues) => issues.map((issue) => error(issue.code)),
        // A check the server fails to answer holds nothing back: the server checks every email again on submission.
        onError: () => undefined,
      });
    });
  }
}

// What the server receives: the values as entered, the sub-forms a box hides as the catalogue derives them, and the
// values derived from the rest. An input left empty holds '' or `null`, which the server reads as nothing entered.

/** The values the server receives: the parent company only while its box is checked, and the derived values. */
export type Sent = Omit<Supplier, 'company' | 'catalogue'> & {
  readonly company: Omit<Supplier['company'], 'parent'> & { readonly parent?: ParentCompany };
  readonly catalogue: {
    readonly currency: string;
    readonly products: readonly (Product & { readonly priceIncludingVat?: number })[];
    readonly summary: { readonly productCount: number; readonly highestDiscount: number };
  };
};

/** Two digits after the point, half away from zero, on the number as written: 1.005 gives 1.01, not 1. */
const cents = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 2,
  roundingMode: 'halfExpand',
  useGrouping: false,
});

/** The price with tax of `product`, rounded to the cent; its unit price when it is not taxable; none without a rate. */
export function priceIncludingVat({ unitPrice, taxable, vatRate }: Product): number | undefined {
  if (unitPrice === null || !taxable) {
    return unitPrice ?? undefined;
  }
  return vatRate === '' ? undefined : Number(cents.format(unitPrice * (1 + vatRate / 100)));
}

/** What the server receives of `values`. */
export function toServer(values: Supplier): Sent {
  const { parent, ...company } = values.company;
  const { products } = values.catalogue;
  const discounts = products.flatMap((product) => product.volumeDiscounts.map((tier) => tier.discountPercent ?? 0));
  return {
    ...values,
    company: {
      ...company,
      billingAddress: company.billingSameAsHeadOffice ? { ...company.headOffice } : company.billingAddress,
      ...(company.hasParentCompany ? { parent } : {}),
    },
    catalogue: {
      ...values.catalogue,
      products: products.map((product) => {
        const price = priceIncludingVat(product);
        return price === undefined ? product : { ...product, priceIncludingVat: price };
      }),
      summary: { productCount: products.length, highestDiscount: Math.max(0, ...discounts) },
    },
  };
}

// What the product requires that Signal Forms does not give.

type Segment = ServerIssue['path'][number];
type Tree = FieldTree<unknown> & { readonly [key: PropertyKey]: Tree };

/** What `values` hold at `path`, a list element found by its `key`; `undefined` once anything on the way is gone. */
export function valueAt(values: unknown, path: readonly Segment[]): unknown {
  let current = values;
  for (const segment of path) {
    if (typeof segment === 'object') {
      current = Array.isArray(current) ? current.find((element) => element?.key === segment.key) : undefined;
    } else {
      current =
        typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[segment] : undefined;
    }
  }
  return current;
}

/** The field of `root` at `path`, a list element found by its `key` in `values`; `undefined` once it is gone. */
export function fieldAt(
  root: FieldTree<unknown> | ReadonlyFieldTree<unknown>,
  values: unknown,
  path: readonly Segment[],
): Tree | undefined {
  let tree: Tree | undefined = root as unknown as Tree;
  let current = values;
  for (const segment of path) {
    if (typeof segment === 'object') {
      const index: number = Array.isArray(current) ? current.findIndex((element) => element?.key === segment.key) : -1;
      current = index === -1 ? undefined : (current as unknown[])[index];
      tree = index === -1 ? undefined : tree?.[index];
    } else {
      current = (current as Record<PropertyKey, unknown> | undefined)?.[segment];
      tree = current === undefined ? undefined : tree?.[segment];
    }
  }
  return tree;
}

/** The fields at and below `tree`, whatever hides them: a list of plain values is one field. */
function fieldsBelow(tree: Tree, value: unknown, into: FieldState<unknown>[] = []): FieldState<unknown>[] {
  const nested =
    typeof value === 'object' &&
    value !== null &&
    (!Array.isArray(value) || value.some((element) => typeof element === 'object' && element !== null));
  if (!nested) {
    into.push(tree());
    return into;
  }
  for (const key of Object.keys(value)) {
    fieldsBelow(tree[key]!, (value as Record<string, unknown>)[key], into);
  }
  return into;
}

/** A plain copy of the values: Signal Forms marks each list element it tracks with a property of its own. */
const plain = <T>(values: T): T => structuredClone(values);

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * `given`, each list element that `current` holds under the same key written into a copy of the object Signal Forms
 * tracks it by, the property that marks it copied: its field, and the check of its email, stay.
 */
function kept(current: unknown, given: unknown): unknown {
  if (Array.isArray(given)) {
    const list: unknown[] = Array.isArray(current) ? current : [];
    return given.map((element: unknown) => {
      const key = isObject(element) ? element['key'] : undefined;
      const same = key === undefined ? undefined : list.find((each) => isObject(each) && each['key'] === key);
      return same === undefined ? element : kept(same, element);
    });
  }
  if (!isObject(given)) {
    return given;
  }
  const object = isObject(current) ? current : {};
  return {
    ...object,
    ...Object.fromEntries(Object.entries(given).map(([name, value]) => [name, kept(object[name], value)])),
  };
}

/** The pilot form, and what its screen reads beside the states of Signal Forms. */
export interface PilotForm {
  readonly tree: FieldTree<Supplier>;
  /**
   * Whether `field`, at `path`, is shown and holds another value than its element opened with, or was added with; it
   * reads that field's value alone, so that a template reading it follows no other field.
   */
  dirty(field: FieldState<unknown>, path: readonly Segment[]): boolean;
  /** Whether the values shown differ from the ones the form opened with, a list reordered or resized included. */
  unsaved(): boolean;
  /** Whether a field shows touched, touched while a box hid it included. */
  touched(field: FieldState<unknown>): boolean;
  /** Whether the form was submitted since it opened or was saved or discarded. */
  readonly submitted: Signal<boolean>;
  /** The warnings of the server's last answer, each until the value of its field changes. */
  readonly warnings: Signal<readonly ServerIssue[]>;
  /** Touches every field at or below `tree`, those a box hides included. */
  touch(tree: FieldTree<unknown>): void;
  /** Adds `element` to the list at `path`, at `index`: what its fields compare with. */
  insert(path: readonly Segment[], index: number, element: { readonly key: string }): void;
  /** Removes the list element at `path`. */
  remove(path: readonly Segment[]): void;
  /** Moves the list element at `path` to `index`. */
  move(path: readonly Segment[], index: number): void;
  /** Touches every field and submits; whether the values are sent, nothing holding them back, to `send` if given. */
  submit(send?: (values: Sent) => void): boolean;
  /** Puts what the server answered the submission with on the fields its paths name, in place of any earlier answer. */
  answer(issues: readonly ServerIssue[]): void;
  /** The server saved the values: they become the ones the form opened with. */
  saved(): void;
  /** Gives back the values the form opened with, nothing touched or submitted. */
  discard(): void;
}

/** A list element at `path` in `values`, `element` put in place of the one of the same key, or added. */
function withElement(values: unknown, path: readonly Segment[], element: { readonly key: string }): unknown {
  if (path.length === 0) {
    const list = Array.isArray(values) ? values : [];
    return [...list.filter((each) => each?.key !== element.key), element];
  }
  const [segment, ...rest] = path as [Segment, ...Segment[]];
  if (typeof segment === 'object') {
    return (values as { key?: string }[]).map((each) =>
      each?.key === segment.key ? withElement(each, rest, element) : each,
    );
  }
  const object = values as Record<string, unknown>;
  return { ...object, [segment]: withElement(object[segment], rest, element) };
}

/** The sub-forms a box hides, by their path in the company. */
export const SUB_FORMS = ['billingAddress', 'parent'] as const;

/** What builds a pilot form: the values it opens on, the day of its rules, the server asked while the user types. */
export type CreatePilotForm = (
  opens: Supplier,
  today: string,
  askSiren: AskSiren | undefined,
  injector: Injector,
  askEmail?: AskEmail,
) => PilotForm;

/**
 * Opens the pilot form on `opens` in `injector`, its fields checked by `validators`, the SIREN asked about through
 * `askSiren`, the email of each contact through `askEmail`.
 */
export function openPilotForm(
  opens: Supplier,
  validators: (p: SchemaPathTree<Supplier>) => void,
  askSiren: AskSiren | undefined,
  injector: Injector,
  askEmail?: AskEmail,
): PilotForm {
  // The values the form opened with, or the server saved last: a signal, so that a template reading `unsaved` follows.
  const opening = signal(plain(opens));
  const model = signal(plain(opening()));
  // Requirement: `dirty` compares values with the ones the form opened with, so that a value set back is clean again;
  // Signal Forms' is a flag the first keystroke sets. A list element compares with the value it was added with.
  const baseline = signal<unknown>(opening());
  // Requirement: unsaved changes are values shown that differ from the ones the form opened with, a list reordered or
  // resized included, a sub-form a box hides left out; Signal Forms' `dirty` of the form is the same flag, raised by
  // any keystroke below it.
  // Requirement: a field touched while a box hid it, by Next or Submit, shows touched once shown; Signal Forms skips a
  // hidden field.
  const touchedHidden = signal<ReadonlySet<FieldState<unknown>>>(new Set());
  // Requirement: the screen shows every issue once the form is submitted; Signal Forms has no such state.
  const submitted = signal(false);
  // Requirement: what the server answers a submission with is put on the fields its paths name, until their value
  // changes, as Signal Forms' submission errors do, but a reset drops it, where Signal Forms keeps them while the
  // values stay; nothing public clears them, so that the whole is written here. Each answer replaces the last, where
  // Signal Forms merges them field by field: no submission of this form tells the two apart, since an error holds the
  // values back until its field changes, which drops it.
  // Requirement: a warning of the server holds nothing back; Signal Forms knows only errors, which hold a form invalid.
  const answered = signal<readonly { readonly issue: ServerIssue; readonly gone: Signal<boolean> }[]>([]);
  const alive = computed(() => answered().filter(({ gone }) => !gone()));
  let finish: (() => void) | undefined;
  // The SIREN the server is asked about: filled, and held by none of its own checks, read again from the values since
  // Signal Forms tells no error the server raised from the field's own (the checksum, a foreign registration given).
  const sirenAsked = computed(() => {
    const { siren, foreignRegistration } = model().company;
    return isFilled(siren) && isSiren(siren) && !isFilled(foreignRegistration) ? siren : undefined;
  });

  // The email the server is asked about for the contact of `key`: entered, and held by none of the form's checks, read
  // again from the values as the SIREN is; past five contacts, the form checks none of them one by one.
  const emailAsked = (key: string): string | undefined => {
    const { contacts } = model();
    const email = contacts.find((contact) => contact.key === key)?.email;
    const wellFormed = contacts.length > 5 || (email !== undefined && email.length <= 254 && EMAIL.test(email));
    return isFilled(email) && wellFormed && !sharedIgnoringCase(contacts, (each) => each.email, email)
      ? email
      : undefined;
  };

  const tree = form(
    model,
    (p) => {
      validators(p);
      serverChecks(p, injector, askSiren, sirenAsked, askEmail, emailAsked);
      validateTree(p, ({ fieldTree }) =>
        alive()
          .filter(({ issue }) => issue.severity !== 'warning')
          .flatMap(({ issue }) => {
            const field = fieldAt(fieldTree, model(), issue.path);
            return field === undefined ? [] : [{ kind: issue.code, fieldTree: field }];
          }),
      );
    },
    { injector },
  );

  function touch(at: FieldTree<unknown>): void {
    const below = fieldsBelow(at as Tree, at().value());
    const hiddenNow = below.filter((field) => field.hidden());
    if (hiddenNow.length > 0) {
      touchedHidden.update((touched) => new Set([...touched, ...hiddenNow]));
    }
    at().markAsTouched();
  }

  /** `values` without the sub-forms a box hides now. */
  function shown(values: Supplier): unknown {
    const company: Partial<Supplier['company']> = { ...values.company };
    for (const name of SUB_FORMS) {
      if (tree.company[name]().hidden()) {
        delete company[name];
      }
    }
    return { ...values, company };
  }

  /** Changes the list at `path`, its elements kept as they are, so that Signal Forms follows each by its object. */
  function changeList(path: readonly Segment[], change: (list: readonly { key: string }[]) => { key: string }[]): void {
    const list = fieldAt(tree, model(), path)!() as FieldState<{ key: string }[]>;
    list.value.set(change(list.value()));
  }

  function cleared(): void {
    finish?.();
    finish = undefined;
    touchedHidden.set(new Set());
    submitted.set(false);
    answered.set([]);
    baseline.set(opening());
  }

  return {
    tree,
    dirty: (field, path) =>
      !field.hidden() && JSON.stringify(field.value()) !== JSON.stringify(valueAt(baseline(), path)),
    unsaved: () => JSON.stringify(shown(model())) !== JSON.stringify(shown(opening())),
    touched: (field) => field.touched() || (touchedHidden().has(field) && !field.hidden()),
    submitted,
    warnings: computed(() =>
      alive()
        .filter(({ issue }) => issue.severity === 'warning')
        .map(({ issue }) => issue),
    ),
    touch,
    insert: (path, index, element) => {
      changeList(path, (list) => list.toSpliced(index, 0, element));
      baseline.update((values) => withElement(values, path, plain(element)));
    },
    remove: (path) => {
      const { key } = path.at(-1) as { readonly key: string };
      changeList(path.slice(0, -1), (list) => list.filter((element) => element.key !== key));
    },
    move: (path, index) => {
      const { key } = path.at(-1) as { readonly key: string };
      changeList(path.slice(0, -1), (list) => {
        const item = list.find((element) => element.key === key)!;
        return list.filter((element) => element !== item).toSpliced(index, 0, item);
      });
    },
    submit: (send) => {
      submitted.set(true);
      touch(tree);
      let sending = false;
      void submit(tree, {
        ignoreValidators: 'none',
        action: (values) => {
          sending = true;
          send?.(toServer(values().value()));
          return new Promise<undefined>((resolve) => (finish = () => resolve(undefined)));
        },
      });
      return sending;
    },
    answer: (issues) => {
      finish?.();
      finish = undefined;
      answered.set(
        issues.map((issue) => ({
          issue,
          // Gone for good once a read sees another value at its path, the field removed included; at the root of the
          // values, a warning on the whole form, once any value changes. Values compared as values: a list element put
          // back in its own place gives a new list that holds the same values, and changes nothing.
          gone: linkedSignal({
            source: computed(() => valueAt(model(), issue.path), {
              equal: (one, other) => JSON.stringify(one) === JSON.stringify(other),
            }),
            computation: (_, before) => before !== undefined,
          }),
        })),
      );
    },
    saved: () => {
      opening.set(plain(model()));
      cleared();
      tree().reset();
    },
    discard: () => {
      cleared();
      // Requirement: discarding the changes asks the server nothing about an email they left as it was; Signal Forms
      // follows a list element by its object, and new objects would be new fields, each asking again.
      tree().reset(kept(model(), plain(opening())) as Supplier);
    },
  };
}
