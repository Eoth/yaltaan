// The acceptance scenarios of the pilot form, as data: the values a user enters, the day of the submission, what the
// server answers, every issue the form must show (by rule and path) and every value it must derive. Written before the
// code that will pass them; the same scenarios become executable once a schema and rules exist to run them. Every
// number in them is made up: the SIRENs 123456782 and 222222226 only satisfy their checksum, the French VAT number is
// computed from the first, the IBANs are the examples of the IBAN registry.
import {
  bounds,
  fields,
  lengths,
  options,
  rules,
  type Address,
  type PilotPath,
  type Product,
  type Segment,
  type SupplierApplication,
} from './model.ts';

/**
 * What the server answers when the form submits valid values; `emailTaken`, the key of a contact whose email the server
 * already holds for another supplier.
 */
export type ServerAnswer =
  'accepted' | 'siren-taken' | 'iban-rejected' | 'unavailable' | { readonly emailTaken: string };

/** An issue the form shows: the rule that raises it (its code is in the catalogue) and the field it marks. */
export interface ExpectedIssue {
  readonly rule: string;
  readonly path: PilotPath;
}

/** A value the form derives; `undefined` means the field is absent from the submitted values. */
export interface ExpectedValue {
  readonly derivation: string;
  readonly path: PilotPath;
  readonly value: unknown;
}

export interface Scenario {
  readonly name: string;
  readonly given: string;
  /** The day of the submission, ISO 8601: the rules that compare with today read it, never the machine's clock. */
  readonly today: string;
  /** The values as entered, derived fields left out; loosely typed where a scenario sends what no form would. */
  readonly values: SupplierApplication | Readonly<Record<string, unknown>>;
  /** Only consulted when the values pass every check of the form. */
  readonly server: ServerAnswer;
  /** Every issue the form shows, in any order; none for a valid application. */
  readonly issues: readonly ExpectedIssue[];
  /** Derived values the form must hold; the ones not listed are not checked by the scenario. */
  readonly derived: readonly ExpectedValue[];
  /**
   * Values only a request built by hand can hold, a key left out or a list element without a key: no form holds them,
   * so they are judged on the schema and the rules alone.
   */
  readonly request?: true;
}

const today = '2026-10-23';

const parisOffice: Address = { street: '12 rue des Artisans', postalCode: '75011', city: 'Paris', country: 'FR' };

export const chairs: Product = {
  key: 'p1',
  reference: 'CH-100',
  label: 'Workshop chair',
  category: 'goods',
  unitPrice: 12.5,
  taxable: true,
  vatRate: 20,
  minimumQuantity: 10,
  volumeDiscounts: [
    { key: 't1', fromQuantity: 50, discountPercent: 5 },
    { key: 't2', fromQuantity: 200, discountPercent: 10 },
  ],
};

const assembly: Product = {
  key: 'p2',
  reference: 'SV-200',
  label: 'On-site assembly, per hour',
  category: 'services',
  unitPrice: 80,
  taxable: false,
  minimumQuantity: 1,
  volumeDiscounts: [],
};

/** A complete and valid application from a French company, as entered: no derived field. */
export const frenchSupplier: SupplierApplication = {
  company: {
    legalName: 'Atelier Durand SAS',
    country: 'FR',
    siren: '123456782',
    vatNumber: 'FR11123456782',
    legalForm: 'SAS',
    foundedOn: '2012-03-01',
    headOffice: parisOffice,
    billingSameAsHeadOffice: true,
    hasParentCompany: false,
  },
  contacts: [
    {
      key: 'c1',
      firstName: 'Claire',
      lastName: 'Durand',
      email: 'claire.durand@atelier-durand.example',
      roles: ['billing', 'sales'],
      primary: true,
    },
    {
      key: 'c2',
      firstName: 'Karim',
      lastName: 'Benali',
      email: 'karim.benali@atelier-durand.example',
      phone: '+33 1 23 45 67 89',
      roles: ['technical'],
      primary: false,
    },
  ],
  bank: { iban: 'FR7630006000011234567890189', accountHolder: 'Atelier Durand SAS' },
  terms: { paymentTerm: 'NET45', validFrom: '2026-11-01', validTo: '2027-10-31' },
  catalogue: { currency: 'EUR', products: [chairs, assembly] },
  documents: [
    { key: 'd1', kind: 'kbis', fileName: 'kbis.pdf', issuedOn: '2026-09-15' },
    { key: 'd2', kind: 'insurance', fileName: 'assurance-rc.pdf', issuedOn: '2026-01-01', expiresOn: '2027-01-01' },
  ],
  declarations: { accuracy: true, dataProcessing: true },
};

/**
 * A complete and valid application from a German company owned by a French one: a foreign registration, a billing
 * address of its own, the parent company sub-form opened and filled, a SEPA account, one software product.
 */
export const germanSupplier: SupplierApplication = {
  ...frenchSupplier,
  company: {
    legalName: 'Müller Präzision GmbH',
    country: 'DE',
    foreignRegistration: 'HRB 123456',
    vatNumber: 'DE123456788',
    legalForm: 'OTHER',
    legalFormOther: 'GmbH',
    foundedOn: '1998-06-15',
    headOffice: { street: 'Industriestraße 4', postalCode: '70565', city: 'Stuttgart', country: 'DE' },
    billingSameAsHeadOffice: false,
    billingAddress: { street: 'Postfach 1120', postalCode: '10115', city: 'Berlin', country: 'DE' },
    hasParentCompany: true,
    parent: {
      legalName: 'Groupe Durand Holding',
      country: 'FR',
      siren: '222222226',
      ownershipPercent: 100,
      address: parisOffice,
    },
  },
  bank: { iban: 'DE89370400440532013000', accountHolder: 'Müller Präzision GmbH' },
  catalogue: {
    currency: 'EUR',
    products: [
      {
        key: 'p3',
        reference: 'SW-CAD',
        label: 'Measuring software, yearly licence',
        category: 'software',
        unitPrice: 199.99,
        taxable: true,
        vatRate: 20,
        minimumQuantity: 1,
        volumeDiscounts: [
          { key: 't1', fromQuantity: 10, discountPercent: 5 },
          { key: 't2', fromQuantity: 50, discountPercent: 12.5 },
        ],
      },
    ],
  },
  documents: [
    { key: 'd2', kind: 'insurance', fileName: 'versicherung.pdf', issuedOn: '2026-01-01', expiresOn: '2027-01-01' },
  ],
};

type Company = SupplierApplication['company'];

/** The French supplier with some company fields replaced and others removed. */
const withCompany = (company: Partial<Company>, drop: readonly (keyof Company)[] = []): SupplierApplication => {
  const merged: Record<string, unknown> = { ...frenchSupplier.company, ...company };
  for (const key of drop) {
    delete merged[key];
  }
  return { ...frenchSupplier, company: merged as unknown as Company };
};

const withTerms = (terms: Partial<SupplierApplication['terms']>): SupplierApplication => ({
  ...frenchSupplier,
  terms: { ...frenchSupplier.terms, ...terms },
});

const withProducts = (products: readonly Product[]): SupplierApplication => ({
  ...frenchSupplier,
  catalogue: { ...frenchSupplier.catalogue, products },
});

const [claire, karim] = frenchSupplier.contacts as readonly [
  SupplierApplication['contacts'][number],
  SupplierApplication['contacts'][number],
];
const [kbis, insurance] = frenchSupplier.documents as readonly [
  SupplierApplication['documents'][number],
  SupplierApplication['documents'][number],
];

const price = (key: string, value: number): ExpectedValue => ({
  derivation: 'price-including-vat',
  path: ['catalogue', 'products', { key }, 'priceIncludingVat'],
  value,
});

const summary = (productCount: number, highestDiscount: number): ExpectedValue[] => [
  { derivation: 'product-count', path: ['catalogue', 'summary', 'productCount'], value: productCount },
  { derivation: 'highest-discount', path: ['catalogue', 'summary', 'highestDiscount'], value: highestDiscount },
];

/** What the French supplier's form derives: the billing address copied, the prices with tax, the summary. */
const frenchDerived: readonly ExpectedValue[] = [
  { derivation: 'billing-copies-head-office', path: ['company', 'billingAddress'], value: parisOffice },
  { derivation: 'parent-dropped-when-unchecked', path: ['company', 'parent'], value: undefined },
  price('p1', 15),
  price('p2', 80),
  ...summary(2, 10),
];

const issue = (rule: string, ...path: PilotPath): ExpectedIssue => ({ rule, path });

/** `value` without the property `key`: an optional field the user left empty. */
function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const copy: Partial<T> = { ...value };
  delete copy[key];
  return copy as Omit<T, K>;
}

const german = germanSupplier.company;
const germanParent = german.parent!;

/** The German supplier with some company fields replaced. */
const withGermanCompany = (company: Partial<Company>): SupplierApplication => ({
  ...germanSupplier,
  company: { ...german, ...company },
});

/** A product of a long catalogue: not taxable, sold by one, without discount. */
export const plainProduct = (index: number): Product => ({
  key: `p${index}`,
  reference: `GEN-${String(index).padStart(3, '0')}`,
  label: `Catalogue item ${index}`,
  category: 'goods',
  unitPrice: index,
  taxable: false,
  minimumQuantity: 1,
  volumeDiscounts: [],
});

/** A contact of a long list: sales only, not primary. */
export const salesContact = (index: number): SupplierApplication['contacts'][number] => ({
  key: `c${index}`,
  firstName: 'Contact',
  lastName: `Number ${index}`,
  email: `contact.${index}@atelier-durand.example`,
  roles: ['sales'],
  primary: false,
});

/** A document of a long list: another kind of document, issued this year. */
export const otherDocument = (index: number): SupplierApplication['documents'][number] => ({
  key: `d${index}`,
  kind: 'other',
  fileName: `annexe-${index}.pdf`,
  issuedOn: '2026-10-01',
});

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, at) => from + at);

// What the generated scenarios share: a field of the catalogue found at its place in some values, and those values with
// a field changed.

type Writable = Record<string | number, unknown>;

const isElementKey = (value: unknown): value is string => typeof value === 'string' && value !== '';

/**
 * Where `pattern` stands in `values`: the path to write, each list element its `at`-th (the first by default), and the
 * path an issue names, an element by its key, or by its index when it has none; `undefined` when a step is missing.
 */
function place(
  values: unknown,
  pattern: string,
  at: readonly number[] = [],
): { readonly write: (string | number)[]; readonly named: Segment[] } | undefined {
  const write: (string | number)[] = [];
  const named: Segment[] = [];
  let current = values;
  let lists = 0;
  for (const part of pattern.split('.')) {
    const name = part.endsWith('[*]') ? part.slice(0, -3) : part;
    if (typeof current !== 'object' || current === null || !Object.hasOwn(current, name)) {
      return undefined;
    }
    current = (current as Writable)[name];
    write.push(name);
    named.push(name);
    if (part.endsWith('[*]')) {
      const index = at[lists++] ?? 0;
      if (!Array.isArray(current) || index >= current.length) {
        return undefined;
      }
      current = current[index];
      const key = (current as { key?: unknown } | null)?.key;
      write.push(index);
      named.push(isElementKey(key) ? { key } : index);
    }
  }
  return { write, named };
}

/** The path an issue at `pattern` names in `values`. */
function named(values: unknown, pattern: string, at: readonly number[] = []): Segment[] {
  const found = place(values, pattern, at);
  if (found === undefined) {
    throw new Error(`no field ${pattern} in these values`);
  }
  return found.named;
}

/** A change of a field: its pattern, its new value, and which element of each list on its way, the first by default. */
type Write = readonly [pattern: string, value: unknown, at?: readonly number[]];

/** `values` with each write done, the objects on the way created when missing. */
function changed(values: unknown, writes: readonly Write[]): Readonly<Record<string, unknown>> {
  const copy = structuredClone(values) as Writable;
  for (const [pattern, value, at = []] of writes) {
    const parts = pattern.split('.');
    const last = parts.pop()!;
    const parent = parts.length === 0 ? { write: [] } : place(copy, parts.join('.'), at);
    if (parent === undefined) {
      throw new Error(`no place for ${pattern}`);
    }
    let target: Writable = copy;
    for (const segment of parent.write) {
      target = target[segment] as Writable;
    }
    target[last] = value;
  }
  return copy;
}

/**
 * The issues of a request that leaves fields out: every field that is neither optional nor derived, absent from an
 * object these values hold, the first element of a list standing for every element.
 */
function missingKeys(values: unknown): ExpectedIssue[] {
  return rules['required-key']!.marks.flatMap((pattern) => {
    const parts = pattern.split('.');
    const last = parts.pop()!.replace('[*]', '');
    const parent = parts.length === 0 ? { write: [], named: [] } : place(values, parts.join('.'));
    if (parent === undefined) {
      return [];
    }
    let holder: unknown = values;
    for (const segment of parent.write) {
      holder = (holder as Writable)[segment];
    }
    const isObject = typeof holder === 'object' && holder !== null && !Array.isArray(holder);
    return isObject && !Object.hasOwn(holder as object, last)
      ? [{ rule: 'required-key', path: [...parent.named, last] }]
      : [];
  });
}

/** A parent company and a product without anything in them, the company kept from being read as French. */
const innerLeftOut: Readonly<Record<string, unknown>> = {
  company: { hasParentCompany: true, parent: {} },
  catalogue: { products: [{}] },
};

/** Every object of an application, empty: the parent company kept by its box, the lists holding one empty element. */
const emptied: Readonly<Record<string, unknown>> = {
  company: { hasParentCompany: true, headOffice: {}, billingAddress: {}, parent: { address: {} } },
  contacts: [{}],
  bank: {},
  terms: {},
  catalogue: { products: [{ volumeDiscounts: [{}] }] },
  documents: [{}],
  declarations: {},
};

/** The scenarios written one by one. */
const written: readonly Scenario[] = [
  {
    name: 'valid French supplier',
    given:
      'every field filled as the rules ask, the billing address left the same as the head office, the server accepts',
    today,
    values: frenchSupplier,
    server: 'accepted',
    issues: [],
    derived: frenchDerived,
  },
  {
    name: 'valid German supplier with a parent company',
    given: 'a foreign registration, its own billing address, the parent company sub-form opened and filled, no Kbis',
    today,
    values: germanSupplier,
    server: 'accepted',
    issues: [],
    derived: [price('p3', 239.99), ...summary(1, 12.5)],
  },
  {
    name: 'French company without SIREN',
    given: 'country FR, the SIREN left empty',
    today,
    values: withCompany({}, ['siren']),
    server: 'accepted',
    issues: [issue('siren-required', 'company', 'siren')],
    derived: [],
  },
  {
    name: 'two registration numbers',
    given: 'a French company that also fills the foreign registration number',
    today,
    values: withCompany({ foreignRegistration: 'HRB 123456' }),
    server: 'accepted',
    issues: [
      issue('one-registration', 'company', 'siren'),
      issue('one-registration', 'company', 'foreignRegistration'),
    ],
    derived: [],
  },
  {
    name: 'German company without registration number',
    given: 'country DE, the foreign registration number left empty',
    today,
    values: {
      ...germanSupplier,
      company: without(germanSupplier.company, 'foreignRegistration'),
    },
    server: 'accepted',
    issues: [issue('foreign-registration-required', 'company', 'foreignRegistration')],
    derived: [],
  },
  {
    name: 'SIREN with a wrong checksum',
    given: 'nine digits whose Luhn checksum fails',
    today,
    values: withCompany({ siren: '123456789', vatNumber: 'FR32123456789' }),
    server: 'accepted',
    issues: [issue('siren-checksum', 'company', 'siren')],
    derived: [],
  },
  {
    name: 'European company without VAT number',
    given: 'country FR, the VAT number left empty',
    today,
    values: withCompany({}, ['vatNumber']),
    server: 'accepted',
    issues: [issue('vat-required', 'company', 'vatNumber')],
    derived: [],
  },
  {
    name: 'legal form OTHER left unexplained',
    given: 'legal form OTHER, its description empty, and a legal name of one character',
    today,
    values: withCompany({ legalForm: 'OTHER', legalName: 'A' }),
    server: 'accepted',
    issues: [issue('legal-form-other', 'company', 'legalFormOther'), issue('legal-name', 'company', 'legalName')],
    derived: [],
  },
  {
    name: 'legal name padded with spaces',
    given: 'one letter between spaces: trimmed, it is too short',
    today,
    values: withCompany({ legalName: '  B  ' }),
    server: 'accepted',
    issues: [issue('legal-name', 'company', 'legalName')],
    derived: [{ derivation: 'legal-name-trimmed', path: ['company', 'legalName'], value: 'B' }],
  },
  {
    name: 'days that do not exist',
    given:
      'terms valid from the 30th of February, a Kbis issued on the 31st of September, insurance to 29 February 2027',
    today,
    values: {
      ...withTerms({ validFrom: '2026-02-30' }),
      documents: [
        { ...kbis, issuedOn: '2026-09-31' },
        { ...insurance, expiresOn: '2027-02-29' },
      ],
    },
    server: 'accepted',
    issues: [
      issue('date-exists', 'terms', 'validFrom'),
      issue('date-exists', 'documents', { key: 'd1' }, 'issuedOn'),
      issue('date-exists', 'documents', { key: 'd2' }, 'expiresOn'),
    ],
    derived: [],
  },
  {
    name: 'company founded tomorrow',
    given: 'a founding date after the day of submission',
    today,
    values: withCompany({ foundedOn: '2026-10-24' }),
    server: 'accepted',
    issues: [issue('founded-in-past', 'company', 'foundedOn')],
    derived: [],
  },
  {
    name: 'billing address unchecked and left empty',
    given: '"billing address same as head office" unchecked: the billing sub-form opens, nothing entered in it',
    today,
    values: withCompany({ billingSameAsHeadOffice: false }),
    server: 'accepted',
    issues: [issue('billing-address-required', 'company', 'billingAddress')],
    derived: [],
  },
  {
    name: 'billing address half filled',
    given: 'the billing sub-form opened, the city empty and a French postal code of four digits',
    today,
    values: withCompany({
      billingSameAsHeadOffice: false,
      billingAddress: { street: '3 quai Est', postalCode: '6900', city: '', country: 'FR' },
    }),
    server: 'accepted',
    issues: [
      issue('address-fields', 'company', 'billingAddress', 'city'),
      issue('postal-code', 'company', 'billingAddress', 'postalCode'),
    ],
    derived: [],
  },
  {
    name: 'head office postal code malformed',
    given: 'a German head office with a postal code of letters',
    today,
    values: {
      ...germanSupplier,
      company: { ...germanSupplier.company, headOffice: { ...germanSupplier.company.headOffice, postalCode: 'STG' } },
    },
    server: 'accepted',
    issues: [issue('postal-code', 'company', 'headOffice', 'postalCode')],
    derived: [],
  },
  {
    name: 'head office postal code malformed, billing address following it',
    given: 'a French head office with a postal code of four digits, copied to the billing address: marked once',
    today,
    values: withCompany({ headOffice: { ...parisOffice, postalCode: '7501' } }),
    server: 'accepted',
    issues: [issue('postal-code', 'company', 'headOffice', 'postalCode')],
    derived: [
      {
        derivation: 'billing-copies-head-office',
        path: ['company', 'billingAddress'],
        value: { ...parisOffice, postalCode: '7501' },
      },
    ],
  },
  {
    name: 'parent company checked and left empty',
    given: '"has a parent company" checked: the parent sub-form opens, nothing entered in it',
    today,
    values: withCompany({ hasParentCompany: true }),
    server: 'accepted',
    issues: [issue('parent-required', 'company', 'parent')],
    derived: [],
  },
  {
    name: 'parent company filled wrongly, four levels deep',
    given: 'a French parent without SIREN, holding 30 %, whose address has a postal code of four digits',
    today,
    values: withCompany({
      hasParentCompany: true,
      parent: {
        legalName: 'Groupe Durand Holding',
        country: 'FR',
        ownershipPercent: 30,
        address: { ...parisOffice, postalCode: '7501' },
      },
    }),
    server: 'accepted',
    issues: [
      issue('parent-siren-required', 'company', 'parent', 'siren'),
      issue('parent-ownership', 'company', 'parent', 'ownershipPercent'),
      issue('postal-code', 'company', 'parent', 'address', 'postalCode'),
    ],
    derived: [],
  },
  {
    name: 'parent company unchecked after being filled',
    given:
      'the parent sub-form filled with a wrong SIREN, then "has a parent company" unchecked: no issue, nothing sent',
    today,
    values: withCompany({
      parent: {
        legalName: 'Groupe Durand Holding',
        country: 'FR',
        siren: '222222227',
        ownershipPercent: 30,
        address: parisOffice,
      },
    }),
    server: 'accepted',
    issues: [],
    derived: [{ derivation: 'parent-dropped-when-unchecked', path: ['company', 'parent'], value: undefined }],
  },
  {
    name: 'parent SIREN with a wrong checksum',
    given: 'the parent sub-form opened, its SIREN failing the Luhn checksum',
    today,
    values: {
      ...germanSupplier,
      company: { ...germanSupplier.company, parent: { ...germanSupplier.company.parent!, siren: '222222227' } },
    },
    server: 'accepted',
    issues: [issue('siren-checksum', 'company', 'parent', 'siren')],
    derived: [],
  },
  {
    name: 'billing address follows the head office',
    given: 'the head office moved to Lyon, the billing address still "same as head office"',
    today,
    values: withCompany({
      headOffice: { street: '8 cours Gambetta', postalCode: '69003', city: 'Lyon', country: 'FR' },
    }),
    server: 'accepted',
    issues: [],
    derived: [
      {
        derivation: 'billing-copies-head-office',
        path: ['company', 'billingAddress'],
        value: { street: '8 cours Gambetta', postalCode: '69003', city: 'Lyon', country: 'FR' },
      },
    ],
  },
  {
    name: 'two contacts with the same email',
    given: 'the second contact copies the first email in upper case; both are marked, by key',
    today,
    values: { ...frenchSupplier, contacts: [claire, { ...karim, email: 'CLAIRE.DURAND@atelier-durand.example' }] },
    server: 'accepted',
    issues: [
      issue('contact-email-unique', 'contacts', { key: 'c1' }, 'email'),
      issue('contact-email-unique', 'contacts', { key: 'c2' }, 'email'),
    ],
    derived: [],
  },
  {
    name: 'duplicate emails after reordering',
    given: 'the same two contacts, the list reordered: the issues stay on the same contacts',
    today,
    values: { ...frenchSupplier, contacts: [{ ...karim, email: 'CLAIRE.DURAND@atelier-durand.example' }, claire] },
    server: 'accepted',
    issues: [
      issue('contact-email-unique', 'contacts', { key: 'c1' }, 'email'),
      issue('contact-email-unique', 'contacts', { key: 'c2' }, 'email'),
    ],
    derived: [],
  },
  {
    name: 'two primary contacts and no billing contact',
    given: 'both contacts primary, neither with the billing role, one email malformed, one contact without role',
    today,
    values: {
      ...frenchSupplier,
      contacts: [
        { ...claire, roles: ['sales'], email: 'claire.durand-at-atelier' },
        { ...karim, primary: true, roles: [] },
      ],
    },
    server: 'accepted',
    issues: [
      issue('one-primary', 'contacts'),
      issue('billing-contact', 'contacts'),
      issue('contact-email', 'contacts', { key: 'c1' }, 'email'),
      issue('contact-roles', 'contacts', { key: 'c2' }, 'roles'),
    ],
    derived: [],
  },
  {
    name: 'no contact at all',
    given: 'the contact list emptied',
    today,
    values: { ...frenchSupplier, contacts: [] },
    server: 'accepted',
    issues: [
      issue('contacts-count', 'contacts'),
      issue('one-primary', 'contacts'),
      issue('billing-contact', 'contacts'),
    ],
    derived: [],
  },
  {
    name: 'IBAN with a wrong checksum',
    given: 'the last digit of the IBAN changed',
    today,
    values: { ...frenchSupplier, bank: { ...frenchSupplier.bank, iban: 'FR7630006000011234567890188' } },
    server: 'accepted',
    issues: [issue('iban-checksum', 'bank', 'iban')],
    derived: [],
  },
  {
    name: 'account outside SEPA without BIC',
    given: 'a Brazilian IBAN, the BIC left empty',
    today,
    values: { ...frenchSupplier, bank: { ...frenchSupplier.bank, iban: 'BR1800360305000010009795493C1' } },
    server: 'accepted',
    issues: [issue('bic-outside-sepa', 'bank', 'bic')],
    derived: [],
  },
  {
    name: 'deposit without percentage',
    given: 'payment by deposit, the percentage left empty',
    today,
    values: withTerms({ paymentTerm: 'DEPOSIT' }),
    server: 'accepted',
    issues: [issue('deposit-percent', 'terms', 'depositPercent')],
    derived: [],
  },
  {
    name: 'deposit above the limit',
    given: 'payment by deposit of 60 %',
    today,
    values: withTerms({ paymentTerm: 'DEPOSIT', depositPercent: 60 }),
    server: 'accepted',
    issues: [issue('deposit-range', 'terms', 'depositPercent')],
    derived: [],
  },
  {
    name: 'contract number without its date',
    given: 'a contract number, no signing date; and terms that end before they start',
    today,
    values: withTerms({ contractNumber: 'CT-2026-0042', validTo: '2026-10-31' }),
    server: 'accepted',
    issues: [issue('contract-pair', 'terms', 'contractSignedOn'), issue('validity-order', 'terms', 'validTo')],
    derived: [],
  },
  {
    name: 'empty catalogue',
    given: 'every product removed',
    today,
    values: withProducts([]),
    server: 'accepted',
    issues: [issue('catalogue-not-empty', 'catalogue', 'products')],
    derived: summary(0, 0),
  },
  {
    name: 'two products with the same reference',
    given: 'the second product takes the first reference in lower case; both are marked, the prices still derived',
    today,
    values: withProducts([chairs, { ...assembly, reference: 'ch-100' }]),
    server: 'accepted',
    issues: [
      issue('product-reference-unique', 'catalogue', 'products', { key: 'p1' }, 'reference'),
      issue('product-reference-unique', 'catalogue', 'products', { key: 'p2' }, 'reference'),
    ],
    derived: [price('p1', 15), price('p2', 80)],
  },
  {
    name: 'taxable product without rate, free of charge',
    given: 'a taxable product with no VAT rate and a unit price of 0',
    today,
    values: withProducts([{ ...without(chairs, 'vatRate'), unitPrice: 0 }, assembly]),
    server: 'accepted',
    issues: [
      issue('vat-rate-required', 'catalogue', 'products', { key: 'p1' }, 'vatRate'),
      issue('unit-price-positive', 'catalogue', 'products', { key: 'p1' }, 'unitPrice'),
    ],
    derived: [],
  },
  {
    name: 'product no longer taxable',
    given: 'the chairs unchecked as taxable, their VAT rate still entered: the price with tax becomes the unit price',
    today,
    values: withProducts([{ ...chairs, taxable: false }, assembly]),
    server: 'accepted',
    issues: [],
    derived: [price('p1', 12.5), price('p2', 80)],
  },
  {
    name: 'reduced VAT rate rounded to the cent',
    given: 'a product at 49.90 with the 5.5 % rate: 52.6445 rounds to 52.64',
    today,
    values: withProducts([{ ...chairs, unitPrice: 49.9, vatRate: 5.5 }, assembly]),
    server: 'accepted',
    issues: [],
    derived: [price('p1', 52.64)],
  },
  {
    name: 'volume discounts out of order, two levels deep',
    given: 'chairs sold from 10: a first discount from 5, a second from 3 with a smaller discount',
    today,
    values: withProducts([
      {
        ...chairs,
        volumeDiscounts: [
          { key: 't1', fromQuantity: 5, discountPercent: 10 },
          { key: 't2', fromQuantity: 3, discountPercent: 5 },
        ],
      },
      assembly,
    ]),
    server: 'accepted',
    issues: [
      issue(
        'first-tier-above-minimum',
        'catalogue',
        'products',
        { key: 'p1' },
        'volumeDiscounts',
        { key: 't1' },
        'fromQuantity',
      ),
      issue(
        'tiers-increasing',
        'catalogue',
        'products',
        { key: 'p1' },
        'volumeDiscounts',
        { key: 't2' },
        'fromQuantity',
      ),
      issue(
        'discounts-increasing',
        'catalogue',
        'products',
        { key: 'p1' },
        'volumeDiscounts',
        { key: 't2' },
        'discountPercent',
      ),
    ],
    derived: [],
  },
  {
    name: 'too many discounts',
    given:
      'four discounts on the chairs, the last one of 60 %: the list is refused whole, and its elements are read once ' +
      'it is short enough again',
    today,
    values: withProducts([
      {
        ...chairs,
        volumeDiscounts: [
          { key: 't1', fromQuantity: 50, discountPercent: 5 },
          { key: 't2', fromQuantity: 100, discountPercent: 10 },
          { key: 't3', fromQuantity: 200, discountPercent: 15 },
          { key: 't4', fromQuantity: 500, discountPercent: 60 },
        ],
      },
      assembly,
    ]),
    server: 'accepted',
    issues: [issue('tiers-count', 'catalogue', 'products', { key: 'p1' }, 'volumeDiscounts')],
    derived: [],
  },
  {
    name: 'discount too large',
    given: 'three discounts on the chairs, the last one of 60 %',
    today,
    values: withProducts([
      {
        ...chairs,
        volumeDiscounts: [
          { key: 't1', fromQuantity: 50, discountPercent: 5 },
          { key: 't2', fromQuantity: 100, discountPercent: 10 },
          { key: 't3', fromQuantity: 200, discountPercent: 60 },
        ],
      },
      assembly,
    ]),
    server: 'accepted',
    issues: [
      issue(
        'discount-range',
        'catalogue',
        'products',
        { key: 'p1' },
        'volumeDiscounts',
        { key: 't3' },
        'discountPercent',
      ),
    ],
    derived: [],
  },
  {
    name: 'products reordered',
    given: 'the two products swapped: every derived price stays with its product',
    today,
    values: withProducts([assembly, chairs]),
    server: 'accepted',
    issues: [],
    derived: [price('p1', 15), price('p2', 80), ...summary(2, 10)],
  },
  {
    name: 'documents out of order',
    given: 'an insurance certificate without expiry, and a Kbis extract that expires before it was issued',
    today,
    values: {
      ...frenchSupplier,
      documents: [
        { ...kbis, expiresOn: '2026-09-01' },
        { key: insurance.key, kind: insurance.kind, fileName: insurance.fileName, issuedOn: insurance.issuedOn },
      ],
    },
    server: 'accepted',
    issues: [
      issue('document-order', 'documents', { key: 'd1' }, 'expiresOn'),
      issue('insurance-expiry', 'documents', { key: 'd2' }, 'expiresOn'),
    ],
    derived: [],
  },
  {
    name: 'French company without a recent Kbis',
    given: 'the only Kbis extract issued 120 days before the submission',
    today,
    values: { ...frenchSupplier, documents: [{ ...kbis, issuedOn: '2026-06-25' }, insurance] },
    server: 'accepted',
    issues: [issue('kbis-recent', 'documents', { key: 'd1' }, 'issuedOn')],
    derived: [],
  },
  {
    name: 'French company without Kbis',
    given: 'only the insurance certificate attached',
    today,
    values: { ...frenchSupplier, documents: [insurance] },
    server: 'accepted',
    issues: [issue('kbis-for-france', 'documents')],
    derived: [],
  },
  {
    name: 'declarations not accepted',
    given: 'the data processing declaration left unchecked',
    today,
    values: { ...frenchSupplier, declarations: { accuracy: true, dataProcessing: false } },
    server: 'accepted',
    issues: [issue('declarations', 'declarations', 'dataProcessing')],
    derived: [],
  },
  {
    name: 'SIREN already registered',
    given: 'valid values; the server already holds a supplier with this SIREN',
    today,
    values: frenchSupplier,
    server: 'siren-taken',
    issues: [issue('siren-taken', 'company', 'siren')],
    derived: [],
  },
  {
    name: 'account refused by the server',
    given: 'valid values; the sanctions screening refuses the account',
    today,
    values: frenchSupplier,
    server: 'iban-rejected',
    issues: [issue('iban-rejected', 'bank', 'iban')],
    derived: [],
  },
  {
    name: 'contact email held by another supplier',
    given: 'valid values; the server already holds the email of the second contact for another supplier',
    today,
    values: frenchSupplier,
    server: { emailTaken: 'c2' },
    issues: [issue('contact-email-taken', 'contacts', { key: 'c2' }, 'email')],
    derived: [],
  },
  {
    name: 'server unreachable',
    given: 'valid values; the server does not answer: the form as a whole is marked, nothing is lost',
    today,
    values: frenchSupplier,
    server: 'unavailable',
    issues: [issue('server-unavailable')],
    derived: [],
  },
  {
    name: 'hostile keys are dropped',
    given: 'valid values plus "__proto__" and "constructor" keys in the company: stripped, no prototype changes',
    today,
    values: {
      ...frenchSupplier,
      company: JSON.parse(
        JSON.stringify(frenchSupplier.company).replace(
          /\}$/,
          ',"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}',
        ),
      ) as Readonly<Record<string, unknown>>,
    },
    server: 'accepted',
    issues: [],
    derived: [],
  },
  {
    name: 'French VAT number with a wrong key',
    given: 'the SIREN 123456782 behind the key 32, where its key is 11',
    today,
    values: withCompany({ vatNumber: 'FR32123456782' }),
    server: 'accepted',
    issues: [issue('vat-key', 'company', 'vatNumber')],
    derived: [],
  },
  {
    name: 'French VAT number of another company',
    given: 'the VAT number of the SIREN 222222226, its key right, on the company whose SIREN is 123456782',
    today,
    values: withCompany({ vatNumber: 'FR46222222226' }),
    server: 'accepted',
    issues: [issue('vat-key', 'company', 'vatNumber')],
    derived: [],
  },
  {
    name: 'French company with a VAT number of another form',
    given: 'the VAT number of the French company written in lower case: read as French, refused',
    today,
    values: withCompany({ vatNumber: 'fr11123456782' }),
    server: 'accepted',
    issues: [issue('vat-key', 'company', 'vatNumber')],
    derived: [],
  },
  {
    name: 'German company with a French VAT number in lower case',
    given: 'a number that starts with fr, whatever the company: read as French, and refused written so',
    today,
    values: withGermanCompany({ vatNumber: 'fr11123456782' }),
    server: 'accepted',
    issues: [issue('vat-key', 'company', 'vatNumber')],
    derived: [],
  },
  {
    name: 'French company with a German VAT number',
    given: 'a French company giving a valid German VAT number: a French company has a French one',
    today,
    values: withCompany({ vatNumber: 'DE123456788' }),
    server: 'accepted',
    issues: [issue('vat-key', 'company', 'vatNumber')],
    derived: [],
  },
  {
    name: 'IBAN in lower case, written in groups',
    given: 'the IBAN typed in lower case, a space before it and between its groups: read as its standard says',
    today,
    values: { ...frenchSupplier, bank: { ...frenchSupplier.bank, iban: ' fr76 3000 6000 0112 3456 7890 189' } },
    server: 'accepted',
    issues: [],
    derived: [],
  },
  {
    name: 'every rule at its limit, on the passing side',
    given:
      'founded today, a Kbis issued 90 days ago, an insurance expiring today, terms of one day, the first discount ' +
      'from the minimum quantity, two discounts alike, a bank letter issued today, expiring the day after',
    today,
    values: {
      ...withCompany({ foundedOn: today }),
      terms: { ...frenchSupplier.terms, validTo: frenchSupplier.terms.validFrom },
      catalogue: {
        ...frenchSupplier.catalogue,
        products: [
          {
            ...chairs,
            volumeDiscounts: [
              { key: 't1', fromQuantity: 10, discountPercent: 5 },
              { key: 't2', fromQuantity: 200, discountPercent: 5 },
            ],
          },
          assembly,
        ],
      },
      documents: [
        { ...kbis, issuedOn: '2026-07-25' },
        { ...insurance, expiresOn: today },
        { key: 'd3', kind: 'bank-letter', fileName: 'rib.pdf', issuedOn: today, expiresOn: '2026-10-24' },
      ],
    },
    server: 'accepted',
    issues: [],
    derived: summary(2, 5),
  },
  {
    name: 'every rule one step past its limit',
    given:
      'a Kbis issued 91 days ago, an insurance expired yesterday, the first discount below the minimum quantity, ' +
      'two discounts from the same quantity, a bank letter expiring the day of its issue, a quote issued tomorrow, a ' +
      'French postal code of six digits, no primary contact',
    today,
    values: {
      ...withCompany({ headOffice: { ...parisOffice, postalCode: '750110' } }),
      contacts: [{ ...claire, primary: false }, karim],
      catalogue: {
        ...frenchSupplier.catalogue,
        products: [
          {
            ...chairs,
            volumeDiscounts: [
              { key: 't1', fromQuantity: 9, discountPercent: 5 },
              { key: 't2', fromQuantity: 9, discountPercent: 5 },
            ],
          },
          assembly,
        ],
      },
      documents: [
        { ...kbis, issuedOn: '2026-07-24' },
        { ...insurance, expiresOn: '2026-10-22' },
        { key: 'd3', kind: 'bank-letter', fileName: 'rib.pdf', issuedOn: '2026-10-01', expiresOn: '2026-10-01' },
        { key: 'd4', kind: 'other', fileName: 'devis.pdf', issuedOn: '2026-10-24' },
      ],
    },
    server: 'accepted',
    issues: [
      issue('kbis-recent', 'documents', { key: 'd1' }, 'issuedOn'),
      issue('insurance-valid', 'documents', { key: 'd2' }, 'expiresOn'),
      issue('document-order', 'documents', { key: 'd3' }, 'expiresOn'),
      issue('document-issued', 'documents', { key: 'd4' }, 'issuedOn'),
      issue(
        'first-tier-above-minimum',
        'catalogue',
        'products',
        { key: 'p1' },
        'volumeDiscounts',
        { key: 't1' },
        'fromQuantity',
      ),
      issue(
        'tiers-increasing',
        'catalogue',
        'products',
        { key: 'p1' },
        'volumeDiscounts',
        { key: 't2' },
        'fromQuantity',
      ),
      issue('postal-code', 'company', 'headOffice', 'postalCode'),
      issue('one-primary', 'contacts'),
    ],
    derived: [],
  },
  {
    name: 'choices left empty or outside their options',
    given:
      'the legal form, the payment term, the category of a product and the kind of a document left on their empty ' +
      'option; a role, a currency and a VAT rate the form does not offer',
    today,
    values: {
      ...frenchSupplier,
      company: { ...frenchSupplier.company, legalForm: '' },
      contacts: [claire, { ...karim, roles: ['technical', 'admin'] }],
      terms: { ...frenchSupplier.terms, paymentTerm: '' },
      catalogue: { currency: 'CHF', products: [{ ...chairs, category: '', vatRate: 7 }, assembly] },
      documents: [kbis, { ...insurance, kind: '' }],
    },
    server: 'accepted',
    issues: [
      issue('choice', 'company', 'legalForm'),
      issue('choice', 'contacts', { key: 'c2' }, 'roles', 1),
      issue('choice', 'terms', 'paymentTerm'),
      issue('choice', 'catalogue', 'currency'),
      issue('choice', 'catalogue', 'products', { key: 'p1' }, 'category'),
      issue('choice', 'catalogue', 'products', { key: 'p1' }, 'vatRate'),
      issue('choice', 'documents', { key: 'd2' }, 'kind'),
    ],
    derived: [],
  },
  {
    name: 'parent company country in lower case',
    given: 'the country of the parent company written "fr": not a country code, so its SIREN is no longer required',
    today,
    values: withGermanCompany({ parent: { ...germanParent, country: 'fr' } }),
    server: 'accepted',
    issues: [issue('country-code', 'company', 'parent', 'country')],
    derived: [],
  },
  {
    name: 'every list at its longest',
    given:
      'five contacts, the first with the three roles; fifty products; twenty documents: valid, every product counted',
    today,
    values: {
      ...frenchSupplier,
      contacts: [{ ...claire, roles: ['billing', 'sales', 'technical'] }, karim, ...range(3, 5).map(salesContact)],
      catalogue: { currency: 'EUR', products: [chairs, assembly, ...range(3, 50).map(plainProduct)] },
      documents: [kbis, insurance, ...range(3, 20).map(otherDocument)],
    },
    server: 'accepted',
    issues: [],
    derived: [price('p50', 50), ...summary(50, 10)],
  },
  {
    name: 'every list one too long',
    given: 'six contacts, fifty-one products, twenty-one documents: each list refused whole',
    today,
    values: {
      ...frenchSupplier,
      contacts: [claire, karim, ...range(3, 6).map(salesContact)],
      catalogue: { currency: 'EUR', products: [chairs, assembly, ...range(3, 51).map(plainProduct)] },
      documents: [kbis, insurance, ...range(3, 21).map(otherDocument)],
    },
    server: 'accepted',
    issues: [
      issue('contacts-max', 'contacts'),
      issue('catalogue-max', 'catalogue', 'products'),
      issue('documents-max', 'documents'),
    ],
    derived: summary(51, 10),
  },
  {
    name: 'a contact with four roles',
    given: 'a request that sends the sales role twice: four roles where the form offers three',
    today,
    values: { ...frenchSupplier, contacts: [{ ...claire, roles: ['billing', 'sales', 'technical', 'sales'] }, karim] },
    server: 'accepted',
    issues: [issue('contact-roles-max', 'contacts', { key: 'c1' }, 'roles')],
    derived: [],
  },
  {
    name: 'accuracy declaration not accepted',
    given: 'the declaration that the information is accurate left unchecked',
    today,
    values: { ...frenchSupplier, declarations: { accuracy: false, dataProcessing: true } },
    server: 'accepted',
    issues: [issue('declarations', 'declarations', 'accuracy')],
    derived: [],
  },
  {
    name: 'a request with two elements of each list sharing a key',
    given: 'two contacts, two products, two discounts and two documents each sent under the key of the one before',
    today,
    values: {
      ...frenchSupplier,
      contacts: [claire, { ...karim, key: 'c1' }],
      catalogue: {
        ...frenchSupplier.catalogue,
        products: [
          { ...chairs, volumeDiscounts: [chairs.volumeDiscounts[0]!, { ...chairs.volumeDiscounts[1]!, key: 't1' }] },
          { ...assembly, key: 'p1' },
        ],
      },
      documents: [kbis, { ...insurance, key: 'd1' }],
    },
    server: 'accepted',
    issues: [
      issue('element-key-unique', 'contacts', 0, 'key'),
      issue('element-key-unique', 'contacts', 1, 'key'),
      issue('element-key-unique', 'catalogue', 'products', 0, 'key'),
      issue('element-key-unique', 'catalogue', 'products', 1, 'key'),
      issue('element-key-unique', 'catalogue', 'products', { key: 'p1' }, 'volumeDiscounts', 0, 'key'),
      issue('element-key-unique', 'catalogue', 'products', { key: 'p1' }, 'volumeDiscounts', 1, 'key'),
      issue('element-key-unique', 'documents', 0, 'key'),
      issue('element-key-unique', 'documents', 1, 'key'),
    ],
    derived: [],
    request: true,
  },
  {
    name: 'a request with nothing in it',
    given: 'an empty object sent in place of an application: every step is missing',
    today,
    values: {},
    server: 'accepted',
    issues: [
      ...missingKeys({}),
      issue('foreign-registration-required', 'company', 'foreignRegistration'),
      issue('one-primary', 'contacts'),
      issue('billing-contact', 'contacts'),
    ],
    derived: [],
    request: true,
  },
  {
    name: 'a request with empty steps',
    given: 'the company and the catalogue sent as empty objects, the other steps left out',
    today,
    values: { company: {}, catalogue: {} },
    server: 'accepted',
    issues: [
      ...missingKeys({ company: {}, catalogue: {} }),
      issue('foreign-registration-required', 'company', 'foreignRegistration'),
      issue('one-primary', 'contacts'),
      issue('billing-contact', 'contacts'),
    ],
    derived: [],
    request: true,
  },
  {
    name: 'a request with the inner objects left out',
    given:
      'a parent company and a product sent as empty objects: the address of one, the discounts of the other missing',
    today,
    values: innerLeftOut,
    server: 'accepted',
    issues: [
      ...missingKeys(innerLeftOut),
      issue('foreign-registration-required', 'company', 'foreignRegistration'),
      issue('one-primary', 'contacts'),
      issue('billing-contact', 'contacts'),
    ],
    derived: [],
    request: true,
  },
  {
    name: 'a request with every object empty',
    given:
      'every object of an application sent empty, down to an address, a contact, a discount and a document: every ' +
      'field they hold is missing, the parent company kept by its box',
    today,
    values: emptied,
    server: 'accepted',
    issues: [
      ...missingKeys(emptied),
      issue('foreign-registration-required', 'company', 'foreignRegistration'),
      issue('postal-code', 'company', 'headOffice', 'postalCode'),
      issue('postal-code', 'company', 'billingAddress', 'postalCode'),
      issue('postal-code', 'company', 'parent', 'address', 'postalCode'),
      issue('one-primary', 'contacts'),
      issue('billing-contact', 'contacts'),
    ],
    derived: [],
    request: true,
  },
];

// Scenarios generated from the tables of the catalogue (model.ts): every text at the length its input allows and one
// character past it, every text the application needs left empty and at its shortest, every choice set to each of its
// options, every optional field left empty, every number at each of its bounds and one step past it, and every number
// left empty. Each changes one field of a supplier where every field is present, and what that field needs to stay
// valid otherwise (a postal code its country, a deposit its payment term), so that a form must hold each of these
// limits field by field.

/** The German supplier with every optional field filled that no rule refuses. */
const complete: SupplierApplication = {
  ...germanSupplier,
  bank: { ...germanSupplier.bank, bic: 'COBADEFFXXX' },
  terms: { ...germanSupplier.terms, contractNumber: 'CT-2026-0042', contractSignedOn: '2026-10-01' },
};

const kindOf = (pattern: string): string => fields[pattern]?.kind ?? 'text';

/** The rule of the catalogue that gives `code` at `pattern`. */
function ruleOf(code: string, pattern: string): string {
  const found = Object.entries(rules).find(([, rule]) => rule.code === code && rule.marks.includes(pattern));
  if (found === undefined) {
    throw new Error(`no rule of the catalogue gives ${code} at ${pattern}`);
  }
  return found[0];
}

/** A scenario where one field changes; `issues` name their rule and the pattern they mark. */
function oneChange(
  name: string,
  given: string,
  base: unknown,
  writes: readonly Write[],
  issues: readonly (readonly [rule: string, pattern: string, at?: readonly number[]])[],
  request?: true,
  derived: readonly ExpectedValue[] = [],
): Scenario {
  const values = changed(base, writes);
  return {
    name,
    given,
    today,
    values,
    server: 'accepted',
    issues: issues.map(([rule, pattern, at]) => ({ rule, path: named(values, pattern, at) })),
    derived,
    ...(request ? { request } : {}),
  };
}

/** The value of `pattern` in `values`, the first element of each list. */
function valueAt(values: unknown, pattern: string): unknown {
  const found = place(values, pattern);
  let current = values;
  for (const segment of found?.write ?? []) {
    current = (current as Writable)[segment];
  }
  return found ? current : undefined;
}

/**
 * An email address of `count` characters as its standard allows: 64 characters before the @, labels of 63 at most.
 */
function emailOf(count: number): string {
  const local = 'e'.repeat(64);
  let left = count - local.length - '@'.length - '.org'.length;
  const labels: string[] = [];
  while (left > 0) {
    // A label of 63 that would leave room for a dot and nothing after it takes one character less.
    const size = left <= 63 ? left : left === 64 ? 62 : 63;
    labels.push('d'.repeat(size));
    left -= size + 1;
  }
  return `${local}@${labels.join('.')}.org`;
}

/** A text of `count` characters for `pattern`, what else it needs, and the issues one past the limit adds. */
function textOf(pattern: string, count: number, base: unknown): { writes: Write[]; past: [string, string][] } {
  const last = pattern.split('.').at(-1)!;
  if (kindOf(pattern) === 'date') {
    const day = valueAt(base, pattern);
    const valid = typeof day === 'string' && day.length === 10 ? day : '2026-10-01';
    return { writes: [[pattern, valid.padEnd(count, '1')]], past: [['date-exists', pattern]] };
  }
  if (last === 'siren') {
    const digits = valueAt(base, pattern) as string;
    const past: [string, string][] = [['siren-checksum', pattern]];
    return {
      writes: [[pattern, digits.padEnd(count, '0')]],
      past: pattern === 'company.siren' ? [...past, ['vat-key', 'company.vatNumber']] : past,
    };
  }
  const text = (letter: string, prefix = ''): string => prefix + letter.repeat(count - prefix.length);
  const plain: Readonly<Record<string, () => Write[]>> = {
    email: () => [[pattern, emailOf(count)]],
    iban: () => [[pattern, 'DE89 3704 0044 0532 0130 00'.padEnd(count, ' ')]],
    country: () => [[pattern, 'GBR'.slice(0, count)]],
    postalCode: () => [
      [pattern, text('A')],
      [pattern.replace(/postalCode$/, 'country'), 'GB'],
    ],
    // A Swiss company, whose register prints its number on 20 characters.
    vatNumber: () => [
      [pattern, 'CHE-123.456.789 MWST'.padEnd(count, '1')],
      ['company.country', 'CH'],
    ],
  };
  return { writes: (plain[last] ?? (() => [[pattern, text(last === 'key' ? 'k' : 'x')]]))(), past: [] };
}

function lengthScenarios(): Scenario[] {
  return Object.entries(lengths).flatMap(([pattern, length]) =>
    [length, length + 1].map((count) => {
      const base = pattern === 'company.siren' ? frenchSupplier : complete;
      const { writes, past } = textOf(pattern, count, base);
      return oneChange(
        `${pattern} of ${count} characters`,
        count > length ? 'one character more than its input allows' : 'as long as its input allows',
        base,
        writes,
        count > length ? [['text-length', pattern], ...past] : [],
      );
    }),
  );
}

/** Every text the application needs: the required texts, the lines of an address and the legal name. */
const neededTexts = [...rules['required-text']!.marks, ...rules['address-fields']!.marks, 'company.legalName'];

function requiredScenarios(): Scenario[] {
  return neededTexts.flatMap((pattern) => {
    const rule = ruleOf('schema.too_short', pattern);
    const shortest = pattern === 'company.legalName' ? 2 : 1;
    const value = kindOf(pattern) === 'date' ? '1' : pattern.endsWith('.key') ? 'k' : 'x'.repeat(shortest);
    const wrongAsWhat =
      kindOf(pattern) === 'date' ? 'date-exists' : pattern === 'bank.iban' ? 'iban-checksum' : undefined;
    const identity = fields[pattern]?.identity === true;
    return [
      oneChange(
        `${pattern} left empty`,
        'its input left empty',
        complete,
        [[pattern, '']],
        [[rule, pattern]],
        identity || undefined,
      ),
      oneChange(
        `${pattern} of ${shortest} character${shortest > 1 ? 's' : ''}`,
        wrongAsWhat ? 'one character: long enough, wrong as what it holds' : 'as short as it may be',
        complete,
        [[pattern, value]],
        wrongAsWhat ? [[wrongAsWhat, pattern]] : [],
      ),
    ];
  });
}

/** What a choice needs beside its option to stay valid. */
function optionWrites(pattern: string, option: string | number): Write[] {
  if (pattern === 'contacts[*].roles[*]') {
    return [['contacts[*].roles', [option], [1]]];
  }
  if (pattern === 'terms.paymentTerm' && option === 'DEPOSIT') {
    return [
      [pattern, option],
      ['terms.depositPercent', 30],
    ];
  }
  if (pattern === 'documents[*].kind') {
    return [
      [pattern, option],
      ['documents[*].issuedOn', '2026-10-01'],
      ['documents[*].expiresOn', '2027-10-01'],
    ];
  }
  return [[pattern, option]];
}

function countryScenarios(): Scenario[] {
  return rules['country-code']!.marks.flatMap((pattern) => [
    oneChange(
      `${pattern} in lower case`,
      'two letters, not a country code',
      complete,
      [[pattern, 'gb']],
      [['country-code', pattern]],
    ),
    oneChange(
      `${pattern} with no country chosen`,
      'empty, which no country code is',
      complete,
      [[pattern, '']],
      [['country-code', pattern]],
    ),
  ]);
}

/** An email left empty is no address; one past its length is too long, and not matched against the format then. */
function emailScenarios(): Scenario[] {
  const pattern = 'contacts[*].email';
  return [
    oneChange(`${pattern} left empty`, 'no address', complete, [[pattern, '']], [['contact-email', pattern]]),
    oneChange(
      `${pattern} of 255 characters, not an address`,
      'one character more than its input allows, and no @',
      complete,
      [[pattern, 'x'.repeat(255)]],
      [['text-length', pattern]],
    ),
  ];
}

function optionScenarios(): Scenario[] {
  return Object.entries(options).flatMap(([pattern, offered]) =>
    offered.map((option) =>
      oneChange(
        `${pattern} set to ${option}`,
        'one of the options of its input',
        complete,
        optionWrites(pattern, option),
        [],
      ),
    ),
  );
}

/** Where an optional field may be left empty with no rule then requiring it, and what that needs. */
const emptyPlaces: Readonly<Record<string, readonly [base: unknown, writes: readonly Write[]]>> = {
  'company.siren': [complete, []],
  'company.foreignRegistration': [frenchSupplier, []],
  'company.vatNumber': [complete, [['company.country', 'CH']]],
  'company.legalFormOther': [frenchSupplier, []],
  'company.parent.siren': [complete, [['company.parent.country', 'GB']]],
  'terms.contractNumber': [complete, [['terms.contractSignedOn', '']]],
  'terms.contractSignedOn': [complete, [['terms.contractNumber', '']]],
  'catalogue.products[*].vatRate': [complete, [['catalogue.products[*].taxable', false]]],
  'documents[*].expiresOn': [complete, [['documents[*].kind', 'other']]],
};

function optionalScenarios(): Scenario[] {
  return Object.entries(fields)
    .filter(([, field]) => field.optional === true && field.kind !== 'object')
    .map(([pattern, field]) => {
      const [base, writes] = emptyPlaces[pattern] ?? [complete, []];
      const empty = field.kind === 'number' || field.kind === 'whole-number' ? null : '';
      return oneChange(
        `${pattern} left empty`,
        'an optional input left empty',
        base,
        [...writes, [pattern, empty]],
        [],
      );
    });
}

/** Where a bound is played: the elements of the lists on the way, and what else it needs. */
function boundWrites(pattern: string, side: 'min' | 'max'): { at: number[]; writes: Write[] } {
  if (pattern === 'terms.depositPercent') {
    return { at: [], writes: [['terms.paymentTerm', 'DEPOSIT']] };
  }
  // A discount at its largest goes on the last tier, which no later tier may undercut.
  return { at: pattern.endsWith('discountPercent') && side === 'max' ? [0, 1] : [], writes: [] };
}

function boundScenarios(): Scenario[] {
  const round = (value: number): number => Math.round(value * 1e6) / 1e6;
  return Object.entries(bounds).flatMap(([pattern, { min, max, whole, step }]) => {
    const found: Scenario[] = [];
    for (const [side, limit, past, code] of [
      ['min', min, min === undefined ? undefined : round(min - step), 'schema.too_small'],
      ['max', max, max === undefined ? undefined : round(max + step), 'schema.too_large'],
    ] as const) {
      if (limit === undefined || past === undefined) {
        continue;
      }
      const { at, writes } = boundWrites(pattern, side);
      // The smallest price, taxed at 20 %, still gives a price with tax: 0.012, rounded to 0.01.
      const derived = pattern.endsWith('unitPrice') ? [price('p3', 0.01)] : [];
      found.push(
        oneChange(
          `${pattern} at ${limit}`,
          `its ${side === 'min' ? 'smallest' : 'largest'} value`,
          complete,
          [...writes, [pattern, limit, at]],
          [],
          undefined,
          derived,
        ),
      );
      // Below its minimum, a discount may also start before the product's minimum quantity.
      const also: [string, string][] =
        pattern.endsWith('fromQuantity') && side === 'min' ? [['first-tier-above-minimum', pattern]] : [];
      found.push(
        oneChange(
          `${pattern} at ${past}`,
          `one step past its ${side === 'min' ? 'smallest' : 'largest'} value`,
          complete,
          [...writes, [pattern, past, at]],
          [[ruleOf(code, pattern), pattern, at], ...also.map(([rule, where]) => [rule, where, at] as const)],
        ),
      );
    }
    if (whole) {
      const { writes } = boundWrites(pattern, 'min');
      const fraction = (min ?? 0) + 0.5;
      found.push(
        oneChange(
          `${pattern} at ${fraction}`,
          'a fraction where a whole number goes',
          complete,
          [...writes, [pattern, fraction]],
          [[ruleOf('schema.not_integer', pattern), pattern]],
        ),
      );
    }
    if (rules['number-entered']!.marks.includes(pattern)) {
      found.push(
        oneChange(
          `${pattern} left empty`,
          'its number input left empty',
          complete,
          [[pattern, null]],
          [[ruleOf('schema.invalid_type', pattern), pattern]],
        ),
      );
    }
    return found;
  });
}

export const scenarios: readonly Scenario[] = [
  ...written,
  ...lengthScenarios(),
  ...requiredScenarios(),
  ...countryScenarios(),
  ...emailScenarios(),
  ...optionScenarios(),
  ...optionalScenarios(),
  ...boundScenarios(),
];
