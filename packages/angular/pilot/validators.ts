// The pilot form written with Angular Signal Forms alone: form.ts, every field checked by a validator written by hand
// here, with the code the catalogue gives. No check comes from Yaltaan.
import {
  applyEach,
  applyWhen,
  hidden,
  maxLength,
  min,
  max,
  minLength,
  pattern,
  required,
  validate,
  validateTree,
  type SchemaPath,
  type SchemaPathTree,
  type ValidationError,
} from '@angular/forms/signals';

import { dayNumber, euCountries, frenchVatKey, isIban, isSiren, outsideSepa } from '../../../examples/pilot/checks.ts';
import {
  EMAIL,
  error,
  isFilled,
  openPilotForm,
  sharedIgnoringCase,
  started,
  type Address,
  type CreatePilotForm,
  type Supplier,
} from './form.ts';

// The validators. The key of a list element is given by the application when it adds the element, never entered: a
// form holds no key shared by two elements, which only a request built by hand holds and the server refuses, so that no
// validator looks for one; its length is checked as any text's.

const TOO_SHORT = error('schema.too_short');
const TOO_LONG = error('schema.too_long');
const TOO_SMALL = error('schema.too_small');
const TOO_LARGE = error('schema.too_large');
const NOT_INTEGER = error('schema.not_integer');
const NOT_A_NUMBER = error('schema.invalid_type');
const NOT_AN_OPTION = error('schema.invalid_value');
const BAD_FORMAT = error('schema.invalid_format');
const REQUIRED_IF = error('rules.required_if');
const UNIQUE = error('rules.unique');
const ORDERED = error('rules.ordered');
const INVALID_DATE = error('pilot.invalid_date');

/** Blank, as a rule reads a field of text, date or number: nothing entered. `0` and `false` are values. */
const isBlank = (value: unknown): boolean => value === undefined || value === null || value === '';
/** A text of `length` code units at most. */
function text(path: SchemaPath<string>, length: number): void {
  maxLength(path, length, { error: TOO_LONG });
}

/** A text the user must fill, of `length` code units at most. */
function filled(path: SchemaPath<string>, length: number): void {
  required(path, { error: TOO_SHORT });
  text(path, length);
}

/** One of `options`; left empty, none. */
function choice(path: SchemaPath<unknown>, options: readonly unknown[]): void {
  validate(path, ({ value }) => (options.includes(value()) ? undefined : NOT_AN_OPTION));
}

/** Two capital letters, ISO 3166-1 alpha-2. */
function country(path: SchemaPath<string>): void {
  required(path, { error: BAD_FORMAT });
  text(path, 2);
  pattern(path, /^[A-Z]{2}$/, { error: BAD_FORMAT, when: ({ value }) => value().length <= 2 });
}

/** A number the user must enter, within these bounds, whole if asked. */
function number(path: SchemaPath<number | null>, bounds: { min?: number; max?: number; whole?: true }): void {
  required(path, { error: NOT_A_NUMBER });
  if (bounds.min !== undefined) {
    min(path, bounds.min, { error: TOO_SMALL });
  }
  if (bounds.max !== undefined) {
    max(path, bounds.max, { error: TOO_LARGE });
  }
  if (bounds.whole) {
    validate(path, ({ value }) => {
      const entered = value();
      return typeof entered === 'number' && !Number.isInteger(entered) ? NOT_INTEGER : undefined;
    });
  }
}

/** A day of the calendar, written YYYY-MM-DD, when something is entered. */
function date(path: SchemaPath<string>): void {
  text(path, 10);
  validate(path, ({ value }) => (isFilled(value()) && dayNumber(value()) === undefined ? INVALID_DATE : undefined));
}

/** Every line of an address, and its postal code by the format of its country. */
function address(path: SchemaPathTree<Address>): void {
  filled(path.street, 120);
  text(path.postalCode, 12);
  filled(path.city, 80);
  country(path.country);
  validate(path.postalCode, ({ value, valueOf }) => {
    const inCountry = valueOf(path.country);
    const valid = inCountry === 'FR' || inCountry === 'DE' ? /^\d{5}$/.test(value()) : value() !== '';
    return valid ? undefined : error('pilot.postal_code_format');
  });
}

/** A SIREN, nine digits whose Luhn checksum holds, when one is entered. */
function siren(path: SchemaPath<string>): void {
  text(path, 9);
  validate(path, ({ value }) => (isFilled(value()) && !isSiren(value()) ? error('pilot.siren_checksum') : undefined));
}

/** A list of `length` elements at most: past it, the elements are not checked one by one, as a schema reads it. */
function upTo<T>(path: SchemaPath<T[]>, length: number, element: (item: SchemaPathTree<T>) => void): void {
  maxLength(path, length, { error: TOO_LARGE });
  applyWhen(
    path,
    ({ value }) => value().length <= length,
    (list) => applyEach(list as SchemaPath<T[]>, element as never),
  );
}

/** The validators of the pilot form on the day `today` (YYYY-MM-DD): every constraint of the catalogue. */
export function pilotSchema(today: string): (p: SchemaPathTree<Supplier>) => void {
  const day = dayNumber(today);
  if (day === undefined) {
    throw new TypeError(`not a day of the calendar: ${today}`);
  }
  return (p) => {
    const company = p.company;
    // The company.
    required(company.legalName, { error: TOO_SHORT });
    minLength(company.legalName, 2, { error: TOO_SHORT });
    text(company.legalName, 120);
    country(company.country);
    siren(company.siren);
    required(company.siren, { error: REQUIRED_IF, when: ({ valueOf }) => valueOf(company.country) === 'FR' });
    text(company.foreignRegistration, 40);
    required(company.foreignRegistration, {
      error: REQUIRED_IF,
      when: ({ valueOf }) => valueOf(company.country) !== 'FR',
    });
    for (const one of [company.siren, company.foreignRegistration]) {
      validate(one, ({ valueOf }) =>
        isFilled(valueOf(company.siren)) && isFilled(valueOf(company.foreignRegistration))
          ? error('rules.mutually_exclusive')
          : undefined,
      );
    }
    text(company.vatNumber, 20);
    required(company.vatNumber, {
      error: REQUIRED_IF,
      when: ({ valueOf }) => euCountries.has(valueOf(company.country)),
    });
    validate(company.vatNumber, ({ value, valueOf }) => {
      const vat = value();
      if (!isFilled(vat) || (valueOf(company.country) !== 'FR' && !vat.toUpperCase().startsWith('FR'))) {
        return undefined;
      }
      const sirenGiven = valueOf(company.siren);
      const digits = vat.slice(4);
      const valid =
        /^FR\d{11}$/.test(vat) &&
        vat.slice(2, 4) === frenchVatKey(digits) &&
        (!isFilled(sirenGiven) || sirenGiven === digits);
      return valid ? undefined : error('pilot.vat_key');
    });
    choice(company.legalForm, ['SAS', 'SARL', 'SA', 'EI', 'OTHER']);
    text(company.legalFormOther, 60);
    required(company.legalFormOther, {
      error: REQUIRED_IF,
      when: ({ valueOf }) => valueOf(company.legalForm) === 'OTHER',
    });
    required(company.foundedOn, { error: TOO_SHORT });
    date(company.foundedOn);
    validate(company.foundedOn, ({ value }) =>
      isFilled(value()) && (dayNumber(value()) ?? -Infinity) > day ? error('pilot.founded_in_future') : undefined,
    );
    address(company.headOffice);
    // The billing address and the parent company: sub-forms shown while their box says they are needed, each
    // required then, its fields checked once started (Requirement: an optional sub-form left empty is absent).
    hidden(company.billingAddress, { when: ({ valueOf }) => valueOf(company.billingSameAsHeadOffice) === true });
    validate(company.billingAddress, ({ value }) => (started(value()) ? undefined : REQUIRED_IF));
    applyWhen(company.billingAddress, ({ value }) => started(value()), address);
    hidden(company.parent, { when: ({ valueOf }) => valueOf(company.hasParentCompany) !== true });
    validate(company.parent, ({ value }) => (started(value()) ? undefined : REQUIRED_IF));
    applyWhen(
      company.parent,
      ({ value }) => started(value()),
      (parent) => {
        filled(parent.legalName, 120);
        country(parent.country);
        siren(parent.siren);
        required(parent.siren, { error: REQUIRED_IF, when: ({ valueOf }) => valueOf(parent.country) === 'FR' });
        text(parent.foreignRegistration, 40);
        number(parent.ownershipPercent, { min: 50, max: 100 });
        address(parent.address);
      },
    );
    // The contacts.
    validate(p.contacts, ({ value }) => (value().length < 1 ? TOO_SMALL : undefined));
    upTo(p.contacts, 5, (contact) => {
      filled(contact.key, 64);
      filled(contact.firstName, 60);
      filled(contact.lastName, 60);
      text(contact.email, 254);
      required(contact.email, { error: BAD_FORMAT });
      pattern(contact.email, EMAIL, {
        error: BAD_FORMAT,
        when: ({ value }) => value().length <= 254,
      });
      text(contact.phone, 30);
      validate(contact.roles, ({ value }) => (value().length < 1 ? TOO_SMALL : undefined));
      upTo(contact.roles, 3, (role) => choice(role, ['billing', 'sales', 'technical']));
    });
    applyEach(p.contacts, (contact) => {
      validate(contact.email, ({ value, valueOf }) =>
        sharedIgnoringCase(valueOf(p.contacts), (each) => each.email, value()) ? UNIQUE : undefined,
      );
    });
    validate(p.contacts, ({ value }) =>
      value().filter((contact) => contact.primary === true).length === 1 ? undefined : error('rules.exactly'),
    );
    validate(p.contacts, ({ value }) =>
      value().some((contact) => Array.isArray(contact.roles) && contact.roles.includes('billing'))
        ? undefined
        : error('rules.at_least'),
    );

    // The bank account.
    filled(p.bank.iban, 42);
    validate(p.bank.iban, ({ value }) =>
      isFilled(value()) && !isIban(value()) ? error('pilot.iban_checksum') : undefined,
    );
    text(p.bank.bic, 11);
    required(p.bank.bic, { error: REQUIRED_IF, when: ({ valueOf }) => outsideSepa(valueOf(p.bank.iban)) });
    filled(p.bank.accountHolder, 120);

    // The terms.
    const terms = p.terms;
    choice(terms.paymentTerm, ['NET30', 'NET45', 'NET60', 'DEPOSIT']);
    min(terms.depositPercent, 1, { error: TOO_SMALL });
    max(terms.depositPercent, 50, { error: TOO_LARGE });
    validate(terms.depositPercent, ({ value }) => {
      const entered = value();
      return typeof entered === 'number' && !Number.isInteger(entered) ? NOT_INTEGER : undefined;
    });
    required(terms.depositPercent, {
      error: REQUIRED_IF,
      when: ({ valueOf }) => valueOf(terms.paymentTerm) === 'DEPOSIT',
    });
    text(terms.contractNumber, 40);
    date(terms.contractSignedOn);
    for (const one of [terms.contractNumber, terms.contractSignedOn]) {
      validate(one, ({ value, valueOf }) =>
        isBlank(value()) && (isFilled(valueOf(terms.contractNumber)) || isFilled(valueOf(terms.contractSignedOn)))
          ? error('rules.all_or_none')
          : undefined,
      );
    }
    required(terms.validFrom, { error: TOO_SHORT });
    date(terms.validFrom);
    date(terms.validTo);
    validate(terms.validTo, ({ value, valueOf }) =>
      isFilled(value()) && isFilled(valueOf(terms.validFrom)) && value() < valueOf(terms.validFrom)
        ? ORDERED
        : undefined,
    );

    // The catalogue.
    const products = p.catalogue.products;
    choice(p.catalogue.currency, ['EUR', 'USD', 'GBP']);
    validate(products, ({ value }) => (value().length < 1 ? TOO_SMALL : undefined));
    upTo(products, 50, (product) => {
      filled(product.key, 64);
      filled(product.reference, 40);
      filled(product.label, 120);
      choice(product.category, ['goods', 'services', 'software']);
      number(product.unitPrice, { min: 0.01 });
      choice(product.vatRate, [5.5, 10, 20, '']);
      number(product.minimumQuantity, { min: 1, whole: true });
      upTo(product.volumeDiscounts, 3, (tier) => {
        filled(tier.key, 64);
        number(tier.fromQuantity, { min: 1, whole: true });
        number(tier.discountPercent, { min: 0.01, max: 50 });
      });
    });
    applyEach(products, (product) => {
      validate(product.reference, ({ value, valueOf }) =>
        sharedIgnoringCase(valueOf(products), (each) => each.reference, value()) ? UNIQUE : undefined,
      );
      required(product.vatRate, { error: REQUIRED_IF, when: ({ valueOf }) => valueOf(product.taxable) === true });
      // Each discount against the one before it, the later one marked; the first against the minimum quantity.
      validateTree(product, ({ value, fieldTreeOf }) => {
        const tiers = value().volumeDiscounts;
        const tree = fieldTreeOf(product.volumeDiscounts);
        const found: ValidationError.WithFieldTree[] = [];
        const first = tiers[0]?.fromQuantity;
        const minimum = value().minimumQuantity;
        if (typeof first === 'number' && typeof minimum === 'number' && first < minimum) {
          found.push({ ...ORDERED, fieldTree: tree[0]!.fromQuantity });
        }
        tiers.forEach((tier, index) => {
          const before = tiers[index - 1];
          if (before === undefined) {
            return;
          }
          if (typeof before.fromQuantity === 'number' && typeof tier.fromQuantity === 'number') {
            if (tier.fromQuantity <= before.fromQuantity) {
              found.push({ ...ORDERED, fieldTree: tree[index]!.fromQuantity });
            }
          }
          if (typeof before.discountPercent === 'number' && typeof tier.discountPercent === 'number') {
            if (tier.discountPercent < before.discountPercent) {
              found.push({ ...ORDERED, fieldTree: tree[index]!.discountPercent });
            }
          }
        });
        return found;
      });
    });

    // The documents.
    upTo(p.documents, 20, (document) => {
      filled(document.key, 64);
      choice(document.kind, ['kbis', 'insurance', 'bank-letter', 'other']);
      filled(document.fileName, 255);
      required(document.issuedOn, { error: TOO_SHORT });
      text(document.issuedOn, 10);
      text(document.expiresOn, 10);
    });
    applyEach(p.documents, (document) => {
      for (const one of [document.issuedOn, document.expiresOn]) {
        validate(one, ({ value }) =>
          isFilled(value()) && dayNumber(value()) === undefined ? INVALID_DATE : undefined,
        );
      }
      required(document.expiresOn, {
        error: REQUIRED_IF,
        when: ({ valueOf }) => valueOf(document.kind) === 'insurance',
      });
      validate(document.expiresOn, ({ value, valueOf }) =>
        isFilled(value()) && isFilled(valueOf(document.issuedOn)) && !(valueOf(document.issuedOn) < value())
          ? ORDERED
          : undefined,
      );
      validate(document.issuedOn, ({ value, valueOf }) => {
        const issued = dayNumber(value());
        return valueOf(document.kind) === 'kbis' && issued !== undefined && day - issued > 90
          ? error('pilot.document_too_old')
          : undefined;
      });
      validate(document.issuedOn, ({ value }) =>
        isFilled(value()) && (dayNumber(value()) ?? -Infinity) > day ? error('pilot.issued_in_future') : undefined,
      );
      validate(document.expiresOn, ({ value, valueOf }) => {
        const expires = dayNumber(value());
        return valueOf(document.kind) === 'insurance' && expires !== undefined && expires < day
          ? error('pilot.document_expired')
          : undefined;
      });
    });
    validate(p.documents, ({ value, valueOf }) =>
      valueOf(company.country) === 'FR' && !value().some((document) => document.kind === 'kbis')
        ? error('rules.at_least')
        : undefined,
    );

    // The declarations.
    for (const one of [p.declarations.accuracy, p.declarations.dataProcessing]) {
      validate(one, ({ value }) => (value() === true ? undefined : NOT_AN_OPTION));
    }
  };
}

/**
 * Builds the pilot form of Signal Forms alone on `opens` in `injector`, the rules of `today`, the SIREN asked about
 * through `askSiren`, the email of each contact through `askEmail`.
 */
export const createPilotForm: CreatePilotForm = (opens, today, ...server) =>
  openPilotForm(opens, pilotSchema(today), ...server);
