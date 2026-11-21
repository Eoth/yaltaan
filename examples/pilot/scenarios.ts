// The acceptance scenarios of the pilot form, as data: the values a user enters, the day of the submission, what the
// server answers, every issue the form must show (by rule and path) and every value it must derive. Written before the
// code that will pass them; the same scenarios become executable once a schema and rules exist to run them. Every
// number in them is made up: the SIRENs 123456782 and 222222226 only satisfy their checksum, the French VAT number is
// computed from the first, the IBANs are the examples of the IBAN registry.
import { lengths, type Address, type PilotPath, type Product, type SupplierApplication } from './model.ts';

/** What the server answers when the form submits valid values. */
export type ServerAnswer = 'accepted' | 'siren-taken' | 'iban-rejected' | 'unavailable';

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
}

const today = '2026-10-23';

const parisOffice: Address = { street: '12 rue des Artisans', postalCode: '75011', city: 'Paris', country: 'FR' };

const chairs: Product = {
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
    vatNumber: 'DE123456789',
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

/** A text of `count` UTF-16 code units, `letter` repeated: the length of an input at its limit, or past it. */
const chars = (count: number, letter = 'x'): string => letter.repeat(count);

/** The limit of a text field (`lengths`), and one past it. */
const longest = (pattern: string): number => lengths[pattern]!;
const past = (pattern: string): number => longest(pattern) + 1;

/** An email address of `count` characters. */
const emailOf = (count: number): string => `${chars(count - '@example.org'.length, 'e')}@example.org`;

/** A valid IBAN, written in groups of four and padded with spaces to `count` characters. */
const ibanOf = (count: number): string => 'FR76 3000 6000 0112 3456 7890 189'.padEnd(count, ' ');

const german = germanSupplier.company;
const germanParent = german.parent!;
const [software] = germanSupplier.catalogue.products as readonly [Product];
const [tierFrom10, tierFrom50] = software.volumeDiscounts as readonly [
  Product['volumeDiscounts'][number],
  Product['volumeDiscounts'][number],
];

/** The German supplier with some company fields replaced. */
const withGermanCompany = (company: Partial<Company>): SupplierApplication => ({
  ...germanSupplier,
  company: { ...german, ...company },
});

const withGermanProduct = (product: Partial<Product>): SupplierApplication => ({
  ...germanSupplier,
  catalogue: { ...germanSupplier.catalogue, products: [{ ...software, ...product }] },
});

/** A product of a long catalogue: not taxable, sold by one, without discount. */
const plainProduct = (index: number): Product => ({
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
const salesContact = (index: number): SupplierApplication['contacts'][number] => ({
  key: `c${index}`,
  firstName: 'Contact',
  lastName: `Number ${index}`,
  email: `contact.${index}@atelier-durand.example`,
  roles: ['sales'],
  primary: false,
});

/** A document of a long list: another kind of document, issued this year. */
const otherDocument = (index: number): SupplierApplication['documents'][number] => ({
  key: `d${index}`,
  kind: 'other',
  fileName: `annexe-${index}.pdf`,
  issuedOn: '2026-10-01',
});

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, at) => from + at);

const textTooLong = (...path: PilotPath): ExpectedIssue => issue('text-length', ...path);

const contactKey = chars(longest('contacts[*].key'), 'k');
const productKey = chars(longest('catalogue.products[*].key'), 'p');
const tierKey = chars(longest('catalogue.products[*].volumeDiscounts[*].key'), 't');
const documentKey = chars(longest('documents[*].key'), 'd');
const pastContactKey = chars(past('contacts[*].key'), 'k');
const pastProductKey = chars(past('catalogue.products[*].key'), 'p');
const pastTierKey = chars(past('catalogue.products[*].volumeDiscounts[*].key'), 't');
const pastDocumentKey = chars(past('documents[*].key'), 'd');

export const scenarios: readonly Scenario[] = [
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
    name: 'every rule at its limit, on the passing side',
    given:
      'founded today, a Kbis issued 90 days ago, an insurance expiring today, terms of one day, the first discount ' +
      'from the minimum quantity, two discounts alike, a bank letter expiring the day after its issue',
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
        { key: 'd3', kind: 'bank-letter', fileName: 'rib.pdf', issuedOn: '2026-10-01', expiresOn: '2026-10-02' },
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
      'two discounts from the same quantity, a bank letter expiring the day of its issue, a French postal code of ' +
      'six digits, no primary contact',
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
      ],
    },
    server: 'accepted',
    issues: [
      issue('kbis-recent', 'documents', { key: 'd1' }, 'issuedOn'),
      issue('insurance-valid', 'documents', { key: 'd2' }, 'expiresOn'),
      issue('document-order', 'documents', { key: 'd3' }, 'expiresOn'),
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
    name: 'required texts left empty',
    given:
      'the founding date, a first name, a last name, the IBAN, its holder, the first day of the terms, a reference, ' +
      'a label, a file name and an issue date left empty: each is marked, and asks for nothing else',
    today,
    values: {
      ...withCompany({ foundedOn: '' }),
      contacts: [
        { ...claire, firstName: '' },
        { ...karim, lastName: '' },
      ],
      bank: { iban: '', accountHolder: '' },
      terms: { ...frenchSupplier.terms, validFrom: '' },
      catalogue: {
        ...frenchSupplier.catalogue,
        products: [
          { ...chairs, reference: '' },
          { ...assembly, label: '' },
        ],
      },
      documents: [kbis, { ...insurance, fileName: '', issuedOn: '' }],
    },
    server: 'accepted',
    issues: [
      issue('required-text', 'company', 'foundedOn'),
      issue('required-text', 'contacts', { key: 'c1' }, 'firstName'),
      issue('required-text', 'contacts', { key: 'c2' }, 'lastName'),
      issue('required-text', 'bank', 'iban'),
      issue('required-text', 'bank', 'accountHolder'),
      issue('required-text', 'terms', 'validFrom'),
      issue('required-text', 'catalogue', 'products', { key: 'p1' }, 'reference'),
      issue('required-text', 'catalogue', 'products', { key: 'p2' }, 'label'),
      issue('required-text', 'documents', { key: 'd2' }, 'fileName'),
      issue('required-text', 'documents', { key: 'd2' }, 'issuedOn'),
    ],
    derived: [],
  },
  {
    name: 'parent company and billing address emptied field by field',
    given: 'both sub-forms opened and filled, then the name of the parent and the street of the billing address erased',
    today,
    values: withGermanCompany({
      parent: { ...germanParent, legalName: '' },
      billingAddress: { ...german.billingAddress!, street: '' },
    }),
    server: 'accepted',
    issues: [
      issue('required-text', 'company', 'parent', 'legalName'),
      issue('address-fields', 'company', 'billingAddress', 'street'),
    ],
    derived: [],
  },
  {
    name: 'every required text at its shortest',
    given:
      'a legal name of two characters; one character in the name of the parent, a street, a city, the names of a ' +
      'contact, the holder of the account, a reference, a label and a file name',
    today,
    values: {
      ...withGermanCompany({
        legalName: 'Mü',
        headOffice: { ...german.headOffice, street: 'S', city: 'C' },
        parent: { ...germanParent, legalName: 'P' },
      }),
      contacts: [{ ...claire, firstName: 'C', lastName: 'D' }, karim],
      bank: { ...germanSupplier.bank, accountHolder: 'M' },
      catalogue: { ...germanSupplier.catalogue, products: [{ ...software, reference: 'R', label: 'L' }] },
      documents: [{ ...germanSupplier.documents[0]!, fileName: 'v' }],
    },
    server: 'accepted',
    issues: [],
    derived: [{ derivation: 'legal-name-trimmed', path: ['company', 'legalName'], value: 'Mü' }],
  },
  {
    name: 'one character in the IBAN and the founding date',
    given: 'an IBAN of one letter and a founding date of one digit: wrong as an IBAN and as a day, not as a length',
    today,
    values: { ...withCompany({ foundedOn: '2' }), bank: { ...frenchSupplier.bank, iban: 'F' } },
    server: 'accepted',
    issues: [issue('iban-checksum', 'bank', 'iban'), issue('date-exists', 'company', 'foundedOn')],
    derived: [],
  },
  {
    name: 'every text at its longest',
    given:
      'the German supplier, its parent company in the United Kingdom: every text of the company, a contact, the ' +
      'bank, the terms, a product, a discount and a document as long as its input allows',
    today,
    values: {
      ...withGermanCompany({
        legalName: chars(longest('company.legalName'), 'M'),
        foreignRegistration: chars(longest('company.foreignRegistration'), 'R'),
        vatNumber: `DE${chars(longest('company.vatNumber') - 2, '1')}`,
        legalFormOther: chars(longest('company.legalFormOther'), 'G'),
        headOffice: {
          ...german.headOffice,
          street: chars(longest('company.headOffice.street'), 's'),
          city: chars(longest('company.headOffice.city'), 'c'),
        },
        parent: {
          ...germanParent,
          legalName: chars(longest('company.parent.legalName'), 'P'),
          foreignRegistration: chars(longest('company.parent.foreignRegistration'), 'F'),
          address: {
            street: '1 Fleet Street',
            postalCode: chars(longest('company.parent.address.postalCode'), 'A'),
            city: 'London',
            country: 'GB',
          },
        },
      }),
      contacts: [
        {
          key: contactKey,
          firstName: chars(longest('contacts[*].firstName'), 'f'),
          lastName: chars(longest('contacts[*].lastName'), 'l'),
          email: emailOf(longest('contacts[*].email')),
          phone: chars(longest('contacts[*].phone'), '0'),
          roles: ['billing', 'sales', 'technical'],
          primary: true,
        },
        karim,
      ],
      bank: {
        iban: ibanOf(longest('bank.iban')),
        bic: chars(longest('bank.bic'), 'B'),
        accountHolder: chars(longest('bank.accountHolder'), 'h'),
      },
      terms: {
        ...frenchSupplier.terms,
        contractNumber: chars(longest('terms.contractNumber'), 'C'),
        contractSignedOn: '2026-10-01',
      },
      catalogue: {
        ...germanSupplier.catalogue,
        products: [
          {
            ...software,
            key: productKey,
            reference: chars(longest('catalogue.products[*].reference'), 'r'),
            label: chars(longest('catalogue.products[*].label'), 'b'),
            volumeDiscounts: [{ ...tierFrom10, key: tierKey }, tierFrom50],
          },
        ],
      },
      documents: [
        { ...germanSupplier.documents[0]!, key: documentKey, fileName: chars(longest('documents[*].fileName'), 'n') },
      ],
    },
    server: 'accepted',
    issues: [],
    derived: [price(productKey, 239.99), ...summary(1, 12.5)],
  },
  {
    name: 'company texts one character past their limits',
    given:
      'the German supplier and its parent company: each text of the company one character longer than its input ' +
      'allows, a founding date of eleven characters, and a parent SIREN of ten digits, wrong as a SIREN too',
    today,
    values: withGermanCompany({
      legalName: chars(past('company.legalName'), 'M'),
      foreignRegistration: chars(past('company.foreignRegistration'), 'R'),
      vatNumber: `DE${chars(past('company.vatNumber') - 2, '1')}`,
      legalFormOther: chars(past('company.legalFormOther'), 'G'),
      foundedOn: '1998-06-155',
      headOffice: {
        ...german.headOffice,
        street: chars(past('company.headOffice.street'), 's'),
        city: chars(past('company.headOffice.city'), 'c'),
      },
      parent: {
        ...germanParent,
        legalName: chars(past('company.parent.legalName'), 'P'),
        siren: '2222222260',
        foreignRegistration: chars(past('company.parent.foreignRegistration'), 'F'),
        address: {
          street: '1 Fleet Street',
          postalCode: chars(past('company.parent.address.postalCode'), 'A'),
          city: 'London',
          country: 'GBR',
        },
      },
    }),
    server: 'accepted',
    issues: [
      textTooLong('company', 'legalName'),
      textTooLong('company', 'foreignRegistration'),
      textTooLong('company', 'vatNumber'),
      textTooLong('company', 'legalFormOther'),
      textTooLong('company', 'foundedOn'),
      issue('date-exists', 'company', 'foundedOn'),
      textTooLong('company', 'headOffice', 'street'),
      textTooLong('company', 'headOffice', 'city'),
      textTooLong('company', 'parent', 'legalName'),
      textTooLong('company', 'parent', 'siren'),
      issue('siren-checksum', 'company', 'parent', 'siren'),
      textTooLong('company', 'parent', 'foreignRegistration'),
      textTooLong('company', 'parent', 'address', 'postalCode'),
      textTooLong('company', 'parent', 'address', 'country'),
    ],
    derived: [],
  },
  {
    name: 'other texts one character past their limits',
    given:
      'the French supplier: each text of a contact, the bank, the terms, a product, a discount and a document one ' +
      'character longer than its input allows, the IBAN padded with spaces, a signing date of eleven characters',
    today,
    values: {
      ...frenchSupplier,
      contacts: [
        {
          ...claire,
          key: pastContactKey,
          firstName: chars(past('contacts[*].firstName'), 'f'),
          lastName: chars(past('contacts[*].lastName'), 'l'),
          email: emailOf(past('contacts[*].email')),
          phone: chars(past('contacts[*].phone'), '0'),
        },
        karim,
      ],
      bank: {
        iban: ibanOf(past('bank.iban')),
        bic: chars(past('bank.bic'), 'B'),
        accountHolder: chars(past('bank.accountHolder'), 'h'),
      },
      terms: {
        ...frenchSupplier.terms,
        contractNumber: chars(past('terms.contractNumber'), 'C'),
        contractSignedOn: '2026-10-011',
      },
      catalogue: {
        ...frenchSupplier.catalogue,
        products: [
          {
            ...chairs,
            key: pastProductKey,
            reference: chars(past('catalogue.products[*].reference'), 'r'),
            label: chars(past('catalogue.products[*].label'), 'b'),
            volumeDiscounts: [{ ...chairs.volumeDiscounts[0]!, key: pastTierKey }, chairs.volumeDiscounts[1]!],
          },
          assembly,
        ],
      },
      documents: [{ ...kbis, key: pastDocumentKey, fileName: chars(past('documents[*].fileName'), 'n') }, insurance],
    },
    server: 'accepted',
    issues: [
      textTooLong('contacts', { key: pastContactKey }, 'key'),
      textTooLong('contacts', { key: pastContactKey }, 'firstName'),
      textTooLong('contacts', { key: pastContactKey }, 'lastName'),
      textTooLong('contacts', { key: pastContactKey }, 'email'),
      textTooLong('contacts', { key: pastContactKey }, 'phone'),
      textTooLong('bank', 'iban'),
      textTooLong('bank', 'bic'),
      textTooLong('bank', 'accountHolder'),
      textTooLong('terms', 'contractNumber'),
      textTooLong('terms', 'contractSignedOn'),
      issue('date-exists', 'terms', 'contractSignedOn'),
      textTooLong('catalogue', 'products', { key: pastProductKey }, 'key'),
      textTooLong('catalogue', 'products', { key: pastProductKey }, 'reference'),
      textTooLong('catalogue', 'products', { key: pastProductKey }, 'label'),
      textTooLong('catalogue', 'products', { key: pastProductKey }, 'volumeDiscounts', { key: pastTierKey }, 'key'),
      textTooLong('documents', { key: pastDocumentKey }, 'key'),
      textTooLong('documents', { key: pastDocumentKey }, 'fileName'),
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
    name: 'numbers left empty',
    given:
      'the ownership of the parent company, the unit price and the minimum quantity of a product, the starting ' +
      'quantity of a discount and the rate of another left empty: no price with tax is derived',
    today,
    values: {
      ...withGermanCompany({ parent: { ...germanParent, ownershipPercent: null as unknown as number } }),
      catalogue: withGermanProduct({
        unitPrice: null as unknown as number,
        minimumQuantity: null as unknown as number,
        volumeDiscounts: [
          { ...tierFrom10, fromQuantity: null as unknown as number },
          { ...tierFrom50, discountPercent: null as unknown as number },
        ],
      }).catalogue,
    },
    server: 'accepted',
    issues: [
      issue('number-entered', 'company', 'parent', 'ownershipPercent'),
      issue('number-entered', 'catalogue', 'products', { key: 'p3' }, 'unitPrice'),
      issue('number-entered', 'catalogue', 'products', { key: 'p3' }, 'minimumQuantity'),
      issue('number-entered', 'catalogue', 'products', { key: 'p3' }, 'volumeDiscounts', { key: 't1' }, 'fromQuantity'),
      issue(
        'number-entered',
        'catalogue',
        'products',
        { key: 'p3' },
        'volumeDiscounts',
        { key: 't2' },
        'discountPercent',
      ),
    ],
    derived: [
      {
        derivation: 'price-including-vat',
        path: ['catalogue', 'products', { key: 'p3' }, 'priceIncludingVat'],
        value: undefined,
      },
    ],
  },
  {
    name: 'fractions where whole numbers go',
    given: 'a deposit of 1.5 %, chairs sold from 2.5, a discount from 50.5 chairs',
    today,
    values: {
      ...withTerms({ paymentTerm: 'DEPOSIT', depositPercent: 1.5 }),
      catalogue: {
        ...frenchSupplier.catalogue,
        products: [
          {
            ...chairs,
            minimumQuantity: 2.5,
            volumeDiscounts: [{ ...chairs.volumeDiscounts[0]!, fromQuantity: 50.5 }, chairs.volumeDiscounts[1]!],
          },
          assembly,
        ],
      },
    },
    server: 'accepted',
    issues: [
      issue('whole-number', 'terms', 'depositPercent'),
      issue('whole-number', 'catalogue', 'products', { key: 'p1' }, 'minimumQuantity'),
      issue('whole-number', 'catalogue', 'products', { key: 'p1' }, 'volumeDiscounts', { key: 't1' }, 'fromQuantity'),
    ],
    derived: [],
  },
  {
    name: 'every lower bound on its passing side',
    given:
      'one contact, a deposit of 1 %, one product at one cent, sold by one, with a discount of 0.01 % from one; a ' +
      'parent company holding half of the supplier',
    today,
    values: {
      ...withTerms({ paymentTerm: 'DEPOSIT', depositPercent: 1 }),
      company: { ...german, parent: { ...germanParent, ownershipPercent: 50 } },
      contacts: [claire],
      catalogue: {
        currency: 'EUR',
        products: [
          {
            ...assembly,
            unitPrice: 0.01,
            minimumQuantity: 1,
            volumeDiscounts: [{ key: 't1', fromQuantity: 1, discountPercent: 0.01 }],
          },
        ],
      },
      documents: germanSupplier.documents,
    },
    server: 'accepted',
    issues: [],
    derived: [price('p2', 0.01), ...summary(1, 0.01)],
  },
  {
    name: 'every lower bound one step past',
    given: 'a deposit of 0 %, chairs sold from 0, a discount of 0 % from 0 chairs',
    today,
    values: {
      ...withTerms({ paymentTerm: 'DEPOSIT', depositPercent: 0 }),
      catalogue: {
        ...frenchSupplier.catalogue,
        products: [
          {
            ...chairs,
            minimumQuantity: 0,
            volumeDiscounts: [{ key: 't1', fromQuantity: 0, discountPercent: 0 }, chairs.volumeDiscounts[1]!],
          },
          assembly,
        ],
      },
    },
    server: 'accepted',
    issues: [
      issue('deposit-min', 'terms', 'depositPercent'),
      issue('quantity-min', 'catalogue', 'products', { key: 'p1' }, 'minimumQuantity'),
      issue('quantity-min', 'catalogue', 'products', { key: 'p1' }, 'volumeDiscounts', { key: 't1' }, 'fromQuantity'),
      issue(
        'discount-min',
        'catalogue',
        'products',
        { key: 'p1' },
        'volumeDiscounts',
        { key: 't1' },
        'discountPercent',
      ),
    ],
    derived: [],
  },
  {
    name: 'every upper bound on its passing side',
    given: 'a parent company holding all of the supplier, a deposit of 50 %, three discounts, the last one of 50 %',
    today,
    values: {
      ...withGermanProduct({
        volumeDiscounts: [tierFrom10, tierFrom50, { key: 't3', fromQuantity: 100, discountPercent: 50 }],
      }),
      terms: { ...frenchSupplier.terms, paymentTerm: 'DEPOSIT', depositPercent: 50 },
    },
    server: 'accepted',
    issues: [],
    derived: summary(1, 50),
  },
  {
    name: 'every upper bound one step past',
    given: 'a parent company holding 101 %, a deposit of 51 %, a discount of 50.01 %',
    today,
    values: {
      ...withGermanCompany({ parent: { ...germanParent, ownershipPercent: 101 } }),
      catalogue: withGermanProduct({ volumeDiscounts: [tierFrom10, { ...tierFrom50, discountPercent: 50.01 }] })
        .catalogue,
      terms: { ...frenchSupplier.terms, paymentTerm: 'DEPOSIT', depositPercent: 51 },
    },
    server: 'accepted',
    issues: [
      issue('parent-ownership-max', 'company', 'parent', 'ownershipPercent'),
      issue('deposit-range', 'terms', 'depositPercent'),
      issue(
        'discount-range',
        'catalogue',
        'products',
        { key: 'p3' },
        'volumeDiscounts',
        { key: 't2' },
        'discountPercent',
      ),
    ],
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
];
