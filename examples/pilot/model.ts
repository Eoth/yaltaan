// The pilot form: a supplier onboarding application, the kind of business form a purchasing team fills in to open an
// account for a new supplier. Six steps; fields of every kind (text, number, whole number, boolean, choice, multiple
// choice, date, nested object, list); lists nested in lists; checkboxes that open a sub-form; fields required only
// under conditions; rules across fields, list elements and nesting levels; values the form derives from others; and
// checks only the server can make. This file is the catalogue the scenarios cite: the shape of the values, every field
// with its step and kind, every rule with the fields it reads and marks, and every derived value with its inputs.
//
// Paths follow the contract of ARCHITECTURE.md §5.3: a list of segments, where an element of a list is named by its
// stable key (`{ key }`), so that an issue or a derived value follows the element when the list is reordered. The
// type is written here until `@yaltaan/core` ships its own.

/** A segment of a path: a property name, an index, or the stable key of a list element. */
export type Segment = string | number | { readonly key: string };

/** A path from the root of the values to a field; the empty path names the form as a whole. */
export type PilotPath = readonly Segment[];

export type Country = string;
export type LegalForm = 'SAS' | 'SARL' | 'SA' | 'EI' | 'OTHER';
export type ContactRole = 'billing' | 'sales' | 'technical';
export type PaymentTerm = 'NET30' | 'NET45' | 'NET60' | 'DEPOSIT';
export type DocumentKind = 'kbis' | 'insurance' | 'bank-letter' | 'other';
export type ProductCategory = 'goods' | 'services' | 'software';
export type Currency = 'EUR' | 'USD' | 'GBP';
export type VatRate = 5.5 | 10 | 20;

export interface Address {
  readonly street: string;
  readonly postalCode: string;
  readonly city: string;
  /** ISO 3166-1 alpha-2. */
  readonly country: Country;
}

/** The sub-form the "has a parent company" checkbox opens. */
export interface ParentCompany {
  readonly legalName: string;
  readonly country: Country;
  readonly siren?: string;
  readonly foreignRegistration?: string;
  /** Share of the supplier the parent holds, in percent. */
  readonly ownershipPercent: number;
  readonly address: Address;
}

export interface Contact {
  /** Stable identity of the element, created with it, never shown. */
  readonly key: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly email: string;
  readonly phone?: string;
  readonly roles: readonly ContactRole[];
  readonly primary: boolean;
}

/** A volume discount: from this quantity on, the unit price drops by this percentage. */
export interface DiscountTier {
  readonly key: string;
  readonly fromQuantity: number;
  readonly discountPercent: number;
}

export interface Product {
  readonly key: string;
  readonly reference: string;
  readonly label: string;
  readonly category: ProductCategory;
  /** Unit price before tax, in the catalogue's currency. */
  readonly unitPrice: number;
  readonly taxable: boolean;
  readonly vatRate?: VatRate;
  /** Derived by the form: the unit price with tax, rounded to the cent. */
  readonly priceIncludingVat?: number;
  readonly minimumQuantity: number;
  readonly volumeDiscounts: readonly DiscountTier[];
}

export interface SupportingDocument {
  readonly key: string;
  readonly kind: DocumentKind;
  readonly fileName: string;
  /** ISO 8601 calendar date. */
  readonly issuedOn: string;
  readonly expiresOn?: string;
}

/** The values of an application, as the form submits them, derived values included. */
export interface SupplierApplication {
  readonly company: {
    readonly legalName: string;
    readonly country: Country;
    /** French company number: nine digits, Luhn checksum. */
    readonly siren?: string;
    /** Registration number of a company outside France. */
    readonly foreignRegistration?: string;
    readonly vatNumber?: string;
    readonly legalForm: LegalForm;
    readonly legalFormOther?: string;
    readonly foundedOn: string;
    readonly headOffice: Address;
    /** Checked by default: the billing address is then derived from the head office. */
    readonly billingSameAsHeadOffice: boolean;
    readonly billingAddress?: Address;
    /** Checked, it opens the parent company sub-form; unchecked, the sub-form's values are dropped at submission. */
    readonly hasParentCompany: boolean;
    readonly parent?: ParentCompany;
  };
  readonly contacts: readonly Contact[];
  readonly bank: {
    readonly iban: string;
    readonly bic?: string;
    readonly accountHolder: string;
  };
  readonly terms: {
    readonly paymentTerm: PaymentTerm;
    readonly depositPercent?: number;
    readonly contractNumber?: string;
    readonly contractSignedOn?: string;
    readonly validFrom: string;
    readonly validTo?: string;
  };
  readonly catalogue: {
    readonly currency: Currency;
    readonly products: readonly Product[];
    /** Derived by the form from the products. */
    readonly summary?: { readonly productCount: number; readonly highestDiscount: number };
  };
  readonly documents: readonly SupportingDocument[];
  readonly declarations: {
    readonly accuracy: boolean;
    readonly dataProcessing: boolean;
  };
}

/** The six steps, in the order the form shows them. */
export const steps = ['company', 'contacts', 'bank', 'terms', 'catalogue', 'documents'] as const;
export type Step = (typeof steps)[number];

/** What a field holds, as the form edits it. */
export type FieldKind =
  'text' | 'number' | 'whole-number' | 'boolean' | 'choice' | 'choices' | 'date' | 'object' | 'list';

export interface Field {
  readonly step: Step;
  readonly kind: FieldKind;
  /** Computed by the form from other fields, shown read-only. */
  readonly derived?: true;
  /** The identity of a list element, given by the application when it creates the element, never shown. */
  readonly identity?: true;
  /**
   * The values may leave it out, and its input may be left empty: '' in a text, a date or a choice, `null` in a number.
   * Every other field, but a derived one, is in the values, and is filled.
   */
  readonly optional?: true;
}

const address = (prefix: string, step: Step): Record<string, Field> => ({
  [prefix]: { step, kind: 'object' },
  [`${prefix}.street`]: { step, kind: 'text' },
  [`${prefix}.postalCode`]: { step, kind: 'text' },
  [`${prefix}.city`]: { step, kind: 'text' },
  [`${prefix}.country`]: { step, kind: 'choice' },
});

/**
 * Every field of the form, by path pattern (`[*]` stands for any element of a list). A path in a scenario must match
 * one of these, or be the empty path.
 */
export const fields: Readonly<Record<string, Field>> = {
  company: { step: 'company', kind: 'object' },
  'company.legalName': { step: 'company', kind: 'text' },
  'company.country': { step: 'company', kind: 'choice' },
  'company.siren': { step: 'company', kind: 'text', optional: true },
  'company.foreignRegistration': { step: 'company', kind: 'text', optional: true },
  'company.vatNumber': { step: 'company', kind: 'text', optional: true },
  'company.legalForm': { step: 'company', kind: 'choice' },
  'company.legalFormOther': { step: 'company', kind: 'text', optional: true },
  'company.foundedOn': { step: 'company', kind: 'date' },
  ...address('company.headOffice', 'company'),
  'company.billingSameAsHeadOffice': { step: 'company', kind: 'boolean' },
  ...address('company.billingAddress', 'company'),
  'company.billingAddress': { step: 'company', kind: 'object', optional: true },
  'company.hasParentCompany': { step: 'company', kind: 'boolean' },
  'company.parent': { step: 'company', kind: 'object', optional: true },
  'company.parent.legalName': { step: 'company', kind: 'text' },
  'company.parent.country': { step: 'company', kind: 'choice' },
  'company.parent.siren': { step: 'company', kind: 'text', optional: true },
  'company.parent.foreignRegistration': { step: 'company', kind: 'text', optional: true },
  'company.parent.ownershipPercent': { step: 'company', kind: 'number' },
  ...address('company.parent.address', 'company'),
  contacts: { step: 'contacts', kind: 'list' },
  'contacts[*].key': { step: 'contacts', kind: 'text', identity: true },
  'contacts[*].firstName': { step: 'contacts', kind: 'text' },
  'contacts[*].lastName': { step: 'contacts', kind: 'text' },
  'contacts[*].email': { step: 'contacts', kind: 'text' },
  'contacts[*].phone': { step: 'contacts', kind: 'text', optional: true },
  'contacts[*].roles': { step: 'contacts', kind: 'choices' },
  'contacts[*].roles[*]': { step: 'contacts', kind: 'choice' },
  'contacts[*].primary': { step: 'contacts', kind: 'boolean' },
  bank: { step: 'bank', kind: 'object' },
  'bank.iban': { step: 'bank', kind: 'text' },
  'bank.bic': { step: 'bank', kind: 'text', optional: true },
  'bank.accountHolder': { step: 'bank', kind: 'text' },
  terms: { step: 'terms', kind: 'object' },
  'terms.paymentTerm': { step: 'terms', kind: 'choice' },
  'terms.depositPercent': { step: 'terms', kind: 'whole-number', optional: true },
  'terms.contractNumber': { step: 'terms', kind: 'text', optional: true },
  'terms.contractSignedOn': { step: 'terms', kind: 'date', optional: true },
  'terms.validFrom': { step: 'terms', kind: 'date' },
  'terms.validTo': { step: 'terms', kind: 'date', optional: true },
  catalogue: { step: 'catalogue', kind: 'object' },
  'catalogue.currency': { step: 'catalogue', kind: 'choice' },
  'catalogue.products': { step: 'catalogue', kind: 'list' },
  'catalogue.products[*].key': { step: 'catalogue', kind: 'text', identity: true },
  'catalogue.products[*].reference': { step: 'catalogue', kind: 'text' },
  'catalogue.products[*].label': { step: 'catalogue', kind: 'text' },
  'catalogue.products[*].category': { step: 'catalogue', kind: 'choice' },
  'catalogue.products[*].unitPrice': { step: 'catalogue', kind: 'number' },
  'catalogue.products[*].taxable': { step: 'catalogue', kind: 'boolean' },
  'catalogue.products[*].vatRate': { step: 'catalogue', kind: 'choice', optional: true },
  'catalogue.products[*].priceIncludingVat': { step: 'catalogue', kind: 'number', derived: true },
  'catalogue.products[*].minimumQuantity': { step: 'catalogue', kind: 'whole-number' },
  'catalogue.products[*].volumeDiscounts': { step: 'catalogue', kind: 'list' },
  'catalogue.products[*].volumeDiscounts[*].key': { step: 'catalogue', kind: 'text', identity: true },
  'catalogue.products[*].volumeDiscounts[*].fromQuantity': { step: 'catalogue', kind: 'whole-number' },
  'catalogue.products[*].volumeDiscounts[*].discountPercent': { step: 'catalogue', kind: 'number' },
  'catalogue.summary.productCount': { step: 'catalogue', kind: 'whole-number', derived: true },
  'catalogue.summary.highestDiscount': { step: 'catalogue', kind: 'number', derived: true },
  documents: { step: 'documents', kind: 'list' },
  'documents[*].key': { step: 'documents', kind: 'text', identity: true },
  'documents[*].kind': { step: 'documents', kind: 'choice' },
  'documents[*].fileName': { step: 'documents', kind: 'text' },
  'documents[*].issuedOn': { step: 'documents', kind: 'date' },
  'documents[*].expiresOn': { step: 'documents', kind: 'date', optional: true },
  declarations: { step: 'documents', kind: 'object' },
  'declarations.accuracy': { step: 'documents', kind: 'boolean' },
  'declarations.dataProcessing': { step: 'documents', kind: 'boolean' },
};

const addressLengths = (prefix: string): Record<string, number> => ({
  [`${prefix}.street`]: 120,
  [`${prefix}.postalCode`]: 12,
  [`${prefix}.city`]: 80,
  [`${prefix}.country`]: 2,
});

/**
 * The longest text each field of text or date takes, in UTF-16 code units: the `maxlength` of its input, which keeps an
 * entry, or a request built to break the form, finite. A field of text or date has a length here, and only those.
 */
export const lengths: Readonly<Record<string, number>> = {
  'company.legalName': 120,
  'company.country': 2,
  'company.siren': 9,
  'company.foreignRegistration': 40,
  // A Swiss number written as its register prints it, CHE-123.456.789 MWST, has 20 characters.
  'company.vatNumber': 20,
  'company.legalFormOther': 60,
  'company.foundedOn': 10,
  ...addressLengths('company.headOffice'),
  ...addressLengths('company.billingAddress'),
  'company.parent.legalName': 120,
  'company.parent.country': 2,
  'company.parent.siren': 9,
  'company.parent.foreignRegistration': 40,
  ...addressLengths('company.parent.address'),
  'contacts[*].key': 64,
  'contacts[*].firstName': 60,
  'contacts[*].lastName': 60,
  'contacts[*].email': 254,
  'contacts[*].phone': 30,
  // 34 characters, written in groups of four: 8 spaces between them.
  'bank.iban': 42,
  'bank.bic': 11,
  'bank.accountHolder': 120,
  'terms.contractNumber': 40,
  'terms.contractSignedOn': 10,
  'terms.validFrom': 10,
  'terms.validTo': 10,
  'catalogue.products[*].key': 64,
  'catalogue.products[*].reference': 40,
  'catalogue.products[*].label': 120,
  'catalogue.products[*].volumeDiscounts[*].key': 64,
  'documents[*].key': 64,
  'documents[*].fileName': 255,
  'documents[*].issuedOn': 10,
  'documents[*].expiresOn': 10,
};

/** The options of each choice, as its input offers them. */
export const options: Readonly<Record<string, readonly (string | number)[]>> = {
  'company.legalForm': ['SAS', 'SARL', 'SA', 'EI', 'OTHER'],
  'contacts[*].roles[*]': ['billing', 'sales', 'technical'],
  'terms.paymentTerm': ['NET30', 'NET45', 'NET60', 'DEPOSIT'],
  'catalogue.currency': ['EUR', 'USD', 'GBP'],
  'catalogue.products[*].category': ['goods', 'services', 'software'],
  'catalogue.products[*].vatRate': [5.5, 10, 20],
  'documents[*].kind': ['kbis', 'insurance', 'bank-letter', 'other'],
};

/** The range of a number: its bounds, both taken, whether it is whole, and the step its input moves by. */
export interface Bounds {
  readonly min?: number;
  readonly max?: number;
  readonly whole?: true;
  readonly step: number;
}

/** The range of each number a user enters. */
export const bounds: Readonly<Record<string, Bounds>> = {
  'company.parent.ownershipPercent': { min: 50, max: 100, step: 0.01 },
  'terms.depositPercent': { min: 1, max: 50, whole: true, step: 1 },
  // One cent at least: the price with tax is rounded to the cent.
  'catalogue.products[*].unitPrice': { min: 0.01, step: 0.01 },
  'catalogue.products[*].minimumQuantity': { min: 1, whole: true, step: 1 },
  'catalogue.products[*].volumeDiscounts[*].fromQuantity': { min: 1, whole: true, step: 1 },
  'catalogue.products[*].volumeDiscounts[*].discountPercent': { min: 0.01, max: 50, step: 0.01 },
};

/**
 * How long, in milliseconds, a value must stand before the server is asked about it while the user types: half a
 * second, longer than the gap between two letters of a slow typist (300 ms at 40 words a minute), so that an email
 * well formed long before its last letter is asked about once, and the server is not told each address on the way.
 */
export const askingPause = 500;

/** Who checks a rule: the schema of one field, a rule across fields, or the server after submission. */
export type RuleSource = 'schema' | 'rule' | 'server';

/** A rule of the form: what it requires, the code of the issue it raises, and the fields it reads and marks. */
export interface PilotRule {
  readonly source: RuleSource;
  readonly code: string;
  readonly says: string;
  readonly reads: readonly string[];
  readonly marks: readonly string[];
  /** A warning holds nothing back; every other issue does. */
  readonly severity?: 'warning';
}

const postalCodes = ['company.headOffice', 'company.billingAddress', 'company.parent.address'];

/** Every field the values hold, whatever is entered: neither optional nor derived, nor an element of a list. */
const requiredKeys = Object.entries(fields)
  .filter(([pattern, field]) => field.optional !== true && field.derived !== true && !pattern.endsWith('[*]'))
  .map(([pattern]) => pattern);

const elementKeys = [
  'contacts[*].key',
  'catalogue.products[*].key',
  'catalogue.products[*].volumeDiscounts[*].key',
  'documents[*].key',
];

const countries = [
  'company.country',
  'company.headOffice.country',
  'company.billingAddress.country',
  'company.parent.country',
  'company.parent.address.country',
];

const requiredTexts = [
  'contacts[*].key',
  'catalogue.products[*].key',
  'catalogue.products[*].volumeDiscounts[*].key',
  'documents[*].key',
  'company.foundedOn',
  'company.parent.legalName',
  'contacts[*].firstName',
  'contacts[*].lastName',
  'bank.iban',
  'bank.accountHolder',
  'terms.validFrom',
  'catalogue.products[*].reference',
  'catalogue.products[*].label',
  'documents[*].fileName',
  'documents[*].issuedOn',
];

const choices = [
  'company.legalForm',
  'contacts[*].roles[*]',
  'terms.paymentTerm',
  'catalogue.currency',
  'catalogue.products[*].category',
  'catalogue.products[*].vatRate',
  'documents[*].kind',
];

const requiredNumbers = [
  'company.parent.ownershipPercent',
  'catalogue.products[*].unitPrice',
  'catalogue.products[*].minimumQuantity',
  'catalogue.products[*].volumeDiscounts[*].fromQuantity',
  'catalogue.products[*].volumeDiscounts[*].discountPercent',
];

const wholeNumbers = [
  'terms.depositPercent',
  'catalogue.products[*].minimumQuantity',
  'catalogue.products[*].volumeDiscounts[*].fromQuantity',
];

const dates = [
  'company.foundedOn',
  'terms.contractSignedOn',
  'terms.validFrom',
  'terms.validTo',
  'documents[*].issuedOn',
  'documents[*].expiresOn',
];

/**
 * The rules, by identifier. Codes of the library (`schema.*`, `rules.*`) are the names the issue registry is expected
 * to hold; codes of the application (`pilot.*`) belong to the pilot, as an application's own codes and rules would.
 */
export const rules: Readonly<Record<string, PilotRule>> = {
  'legal-name': {
    source: 'schema',
    code: 'schema.too_short',
    says: 'The legal name has 2 characters at least once trimmed.',
    reads: ['company.legalName'],
    marks: ['company.legalName'],
  },
  'siren-required': {
    source: 'rule',
    code: 'rules.required_if',
    says: 'A French company gives its SIREN.',
    reads: ['company.country', 'company.siren'],
    marks: ['company.siren'],
  },
  'foreign-registration-required': {
    source: 'rule',
    code: 'rules.required_if',
    says: 'A company outside France gives its registration number.',
    reads: ['company.country', 'company.foreignRegistration'],
    marks: ['company.foreignRegistration'],
  },
  'one-registration': {
    source: 'rule',
    code: 'rules.mutually_exclusive',
    says: 'A SIREN and a foreign registration number are never both given.',
    reads: ['company.siren', 'company.foreignRegistration'],
    marks: ['company.siren', 'company.foreignRegistration'],
  },
  'siren-checksum': {
    source: 'schema',
    code: 'pilot.siren_checksum',
    says: 'A SIREN is nine digits whose Luhn checksum holds, for the company and for its parent.',
    reads: ['company.siren', 'company.parent.siren'],
    marks: ['company.siren', 'company.parent.siren'],
  },
  'vat-required': {
    source: 'rule',
    code: 'rules.required_if',
    says: 'A company of the European Union gives its VAT number.',
    reads: ['company.country', 'company.vatNumber'],
    marks: ['company.vatNumber'],
  },
  'vat-key': {
    source: 'schema',
    code: 'pilot.vat_key',
    says:
      "The VAT number of a French company, or one that starts with FR, is FR, a key of two digits and the company's " +
      'SIREN, the key being (12 + 3 × (SIREN mod 97)) mod 97.',
    reads: ['company.country', 'company.vatNumber', 'company.siren'],
    marks: ['company.vatNumber'],
  },
  'legal-form-other': {
    source: 'rule',
    code: 'rules.required_if',
    says: 'The legal form "OTHER" is spelled out.',
    reads: ['company.legalForm', 'company.legalFormOther'],
    marks: ['company.legalFormOther'],
  },
  'founded-in-past': {
    source: 'schema',
    code: 'pilot.founded_in_future',
    says: 'The founding date is not after today.',
    reads: ['company.foundedOn'],
    marks: ['company.foundedOn'],
  },
  'date-exists': {
    source: 'schema',
    code: 'pilot.invalid_date',
    says: 'A date is a day of the calendar, written YYYY-MM-DD.',
    reads: dates,
    marks: dates,
  },
  'country-code': {
    source: 'schema',
    code: 'schema.invalid_format',
    says: 'A country is two capital letters (ISO 3166-1 alpha-2).',
    reads: countries,
    marks: countries,
  },
  'required-text': {
    source: 'schema',
    code: 'schema.too_short',
    says:
      'A text the application cannot do without is filled: the key of a list element, the founding date, the name ' +
      'of the parent company, each name of a contact, the IBAN and its holder, the first day of the terms, the ' +
      'reference and the label of a product, the name and the issue date of a document.',
    reads: requiredTexts,
    marks: requiredTexts,
  },
  'required-key': {
    source: 'schema',
    code: 'schema.missing',
    says: 'The values hold every field neither optional nor derived: only a request built by hand leaves one out.',
    reads: requiredKeys,
    marks: requiredKeys,
  },
  'text-length': {
    source: 'schema',
    code: 'schema.too_long',
    says: 'A text is no longer than its input allows (`lengths`).',
    reads: Object.keys(lengths),
    marks: Object.keys(lengths),
  },
  choice: {
    source: 'schema',
    code: 'schema.invalid_value',
    says: 'A choice is one of its options; left empty, it is none.',
    reads: choices,
    marks: choices,
  },
  'number-entered': {
    source: 'schema',
    code: 'schema.invalid_type',
    says: 'A number the application needs is entered: an empty number input holds none.',
    reads: requiredNumbers,
    marks: requiredNumbers,
  },
  'whole-number': {
    source: 'schema',
    code: 'schema.not_integer',
    says: 'A deposit percentage and a quantity are whole numbers.',
    reads: wholeNumbers,
    marks: wholeNumbers,
  },
  'address-fields': {
    source: 'schema',
    code: 'schema.too_short',
    says: 'Every line of an address is filled.',
    reads: postalCodes.flatMap((prefix) => [`${prefix}.street`, `${prefix}.city`]),
    marks: postalCodes.flatMap((prefix) => [`${prefix}.street`, `${prefix}.city`]),
  },
  'postal-code': {
    source: 'rule',
    code: 'pilot.postal_code_format',
    says: 'A postal code in France or Germany is five digits; elsewhere, it is not empty.',
    reads: postalCodes.flatMap((prefix) => [`${prefix}.country`, `${prefix}.postalCode`]),
    marks: postalCodes.map((prefix) => `${prefix}.postalCode`),
  },
  'billing-address-required': {
    source: 'rule',
    code: 'rules.required_if',
    says: 'Unchecking "billing address same as head office" opens the billing address, which is then required.',
    reads: ['company.billingSameAsHeadOffice', 'company.billingAddress'],
    marks: ['company.billingAddress'],
  },
  'parent-required': {
    source: 'rule',
    code: 'rules.required_if',
    says: 'Checking "has a parent company" opens the parent company, which is then required.',
    reads: ['company.hasParentCompany', 'company.parent'],
    marks: ['company.parent'],
  },
  'parent-siren-required': {
    source: 'rule',
    code: 'rules.required_if',
    says: 'A French parent company gives its SIREN.',
    reads: ['company.parent.country', 'company.parent.siren'],
    marks: ['company.parent.siren'],
  },
  'parent-ownership': {
    source: 'schema',
    code: 'schema.too_small',
    says: 'A parent company holds 50 % of the supplier at least.',
    reads: ['company.parent.ownershipPercent'],
    marks: ['company.parent.ownershipPercent'],
  },
  'parent-ownership-max': {
    source: 'schema',
    code: 'schema.too_large',
    says: 'A parent company holds 100 % of the supplier at most.',
    reads: ['company.parent.ownershipPercent'],
    marks: ['company.parent.ownershipPercent'],
  },
  'contacts-count': {
    source: 'schema',
    code: 'schema.too_small',
    says: 'One contact at least.',
    reads: ['contacts'],
    marks: ['contacts'],
  },
  'contacts-max': {
    source: 'schema',
    code: 'schema.too_large',
    says: 'Five contacts at most.',
    reads: ['contacts'],
    marks: ['contacts'],
  },
  'contact-email': {
    source: 'schema',
    code: 'schema.invalid_format',
    says: 'A contact email is an email address.',
    reads: ['contacts[*].email'],
    marks: ['contacts[*].email'],
  },
  'contact-email-unique': {
    source: 'rule',
    code: 'rules.unique',
    says: 'No two contacts share an email, ignoring case; every contact sharing one is marked.',
    reads: ['contacts[*].email'],
    marks: ['contacts[*].email'],
  },
  'contact-roles': {
    source: 'schema',
    code: 'schema.too_small',
    says: 'A contact has at least one role.',
    reads: ['contacts[*].roles'],
    marks: ['contacts[*].roles'],
  },
  'contact-roles-max': {
    source: 'schema',
    code: 'schema.too_large',
    says: 'A contact has three roles at most.',
    reads: ['contacts[*].roles'],
    marks: ['contacts[*].roles'],
  },
  'element-key-unique': {
    source: 'rule',
    code: 'rules.unique',
    says: 'No two elements of a list share a key; every element sharing one is marked, by its index.',
    reads: elementKeys,
    marks: elementKeys,
  },
  'one-primary': {
    source: 'rule',
    code: 'rules.exactly',
    says: 'Exactly one contact is the primary contact.',
    reads: ['contacts[*].primary'],
    marks: ['contacts'],
  },
  'billing-contact': {
    source: 'rule',
    code: 'rules.at_least',
    says: 'At least one contact has the billing role.',
    reads: ['contacts[*].roles'],
    marks: ['contacts'],
  },
  'iban-checksum': {
    source: 'schema',
    code: 'pilot.iban_checksum',
    says: 'An IBAN passes the ISO 13616 mod-97 check.',
    reads: ['bank.iban'],
    marks: ['bank.iban'],
  },
  'bic-outside-sepa': {
    source: 'rule',
    code: 'rules.required_if',
    says: 'An account outside the SEPA area gives its BIC.',
    reads: ['bank.iban', 'bank.bic'],
    marks: ['bank.bic'],
  },
  'deposit-percent': {
    source: 'rule',
    code: 'rules.required_if',
    says: 'Payment by deposit gives the deposit percentage.',
    reads: ['terms.paymentTerm', 'terms.depositPercent'],
    marks: ['terms.depositPercent'],
  },
  'deposit-range': {
    source: 'schema',
    code: 'schema.too_large',
    says: 'A deposit is 50 % at most.',
    reads: ['terms.depositPercent'],
    marks: ['terms.depositPercent'],
  },
  'deposit-min': {
    source: 'schema',
    code: 'schema.too_small',
    says: 'A deposit is 1 % at least.',
    reads: ['terms.depositPercent'],
    marks: ['terms.depositPercent'],
  },
  'contract-pair': {
    source: 'rule',
    code: 'rules.all_or_none',
    says: 'A contract number and its signing date are given together or not at all; the missing one is marked.',
    reads: ['terms.contractNumber', 'terms.contractSignedOn'],
    marks: ['terms.contractNumber', 'terms.contractSignedOn'],
  },
  'validity-order': {
    source: 'rule',
    code: 'rules.ordered',
    says: 'The terms end on or after the day they start.',
    reads: ['terms.validFrom', 'terms.validTo'],
    marks: ['terms.validTo'],
  },
  'catalogue-not-empty': {
    source: 'schema',
    code: 'schema.too_small',
    says: 'The catalogue lists one product at least.',
    reads: ['catalogue.products'],
    marks: ['catalogue.products'],
  },
  'catalogue-max': {
    source: 'schema',
    code: 'schema.too_large',
    says: 'The catalogue lists fifty products at most.',
    reads: ['catalogue.products'],
    marks: ['catalogue.products'],
  },
  'product-reference-unique': {
    source: 'rule',
    code: 'rules.unique',
    says: 'No two products share a reference, ignoring case; every product sharing one is marked.',
    reads: ['catalogue.products[*].reference'],
    marks: ['catalogue.products[*].reference'],
  },
  'unit-price-positive': {
    source: 'schema',
    code: 'schema.too_small',
    says: 'A unit price is one cent at least, so that its price with tax, rounded to the cent, is not zero.',
    reads: ['catalogue.products[*].unitPrice'],
    marks: ['catalogue.products[*].unitPrice'],
  },
  'vat-rate-required': {
    source: 'rule',
    code: 'rules.required_if',
    says: 'A taxable product gives its VAT rate.',
    reads: ['catalogue.products[*].taxable', 'catalogue.products[*].vatRate'],
    marks: ['catalogue.products[*].vatRate'],
  },
  'quantity-min': {
    source: 'schema',
    code: 'schema.too_small',
    says: "A product's minimum quantity, and the quantity a discount starts from, are 1 at least.",
    reads: ['catalogue.products[*].minimumQuantity', 'catalogue.products[*].volumeDiscounts[*].fromQuantity'],
    marks: ['catalogue.products[*].minimumQuantity', 'catalogue.products[*].volumeDiscounts[*].fromQuantity'],
  },
  'tiers-count': {
    source: 'schema',
    code: 'schema.too_large',
    says: 'A product has at most three volume discounts.',
    reads: ['catalogue.products[*].volumeDiscounts'],
    marks: ['catalogue.products[*].volumeDiscounts'],
  },
  'first-tier-above-minimum': {
    source: 'rule',
    code: 'rules.ordered',
    says: "The first volume discount starts at or above the product's minimum quantity (a rule across two levels).",
    reads: ['catalogue.products[*].minimumQuantity', 'catalogue.products[*].volumeDiscounts[*].fromQuantity'],
    marks: ['catalogue.products[*].volumeDiscounts[*].fromQuantity'],
  },
  'tiers-increasing': {
    source: 'rule',
    code: 'rules.ordered',
    says: 'Each volume discount starts at a higher quantity than the one before it; the later one is marked.',
    reads: ['catalogue.products[*].volumeDiscounts[*].fromQuantity'],
    marks: ['catalogue.products[*].volumeDiscounts[*].fromQuantity'],
  },
  'discounts-increasing': {
    source: 'rule',
    code: 'rules.ordered',
    says: 'A larger quantity never gets a smaller discount; the later one is marked.',
    reads: ['catalogue.products[*].volumeDiscounts[*].discountPercent'],
    marks: ['catalogue.products[*].volumeDiscounts[*].discountPercent'],
  },
  'discount-range': {
    source: 'schema',
    code: 'schema.too_large',
    says: 'A discount is 50 % at most.',
    reads: ['catalogue.products[*].volumeDiscounts[*].discountPercent'],
    marks: ['catalogue.products[*].volumeDiscounts[*].discountPercent'],
  },
  'discount-min': {
    source: 'schema',
    code: 'schema.too_small',
    says: 'A discount is 0.01 % at least.',
    reads: ['catalogue.products[*].volumeDiscounts[*].discountPercent'],
    marks: ['catalogue.products[*].volumeDiscounts[*].discountPercent'],
  },
  'documents-max': {
    source: 'schema',
    code: 'schema.too_large',
    says: 'Twenty documents at most.',
    reads: ['documents'],
    marks: ['documents'],
  },
  'insurance-expiry': {
    source: 'rule',
    code: 'rules.required_if',
    says: 'An insurance certificate gives its expiry date.',
    reads: ['documents[*].kind', 'documents[*].expiresOn'],
    marks: ['documents[*].expiresOn'],
  },
  'document-order': {
    source: 'rule',
    code: 'rules.ordered',
    says: 'A document expires after the day it was issued.',
    reads: ['documents[*].issuedOn', 'documents[*].expiresOn'],
    marks: ['documents[*].expiresOn'],
  },
  'kbis-for-france': {
    source: 'rule',
    code: 'rules.at_least',
    says: 'A French company attaches at least one Kbis extract.',
    reads: ['company.country', 'documents[*].kind'],
    marks: ['documents'],
  },
  'kbis-recent': {
    source: 'schema',
    code: 'pilot.document_too_old',
    says: 'A Kbis extract was issued at most 90 days before today.',
    reads: ['documents[*].kind', 'documents[*].issuedOn'],
    marks: ['documents[*].issuedOn'],
  },
  'document-issued': {
    source: 'schema',
    code: 'pilot.issued_in_future',
    says: 'A document was issued today or before.',
    reads: ['documents[*].issuedOn'],
    marks: ['documents[*].issuedOn'],
  },
  'insurance-valid': {
    source: 'schema',
    code: 'pilot.document_expired',
    says: 'An insurance certificate is still valid today: it expires today or later.',
    reads: ['documents[*].kind', 'documents[*].expiresOn'],
    marks: ['documents[*].expiresOn'],
  },
  declarations: {
    source: 'schema',
    code: 'schema.invalid_value',
    says: 'Both declarations are accepted.',
    reads: ['declarations.accuracy', 'declarations.dataProcessing'],
    marks: ['declarations.accuracy', 'declarations.dataProcessing'],
  },
  'siren-taken': {
    source: 'server',
    code: 'pilot.siren_taken',
    says:
      'The server already holds a supplier with this SIREN: asked while the user types, once nothing else is wrong ' +
      'with the SIREN and it has stood for a pause (`askingPause`), whether typed, opened with or given back; the ' +
      'SIREN waits from the start of the pause, which holds a submission back as the question does; an answer for a ' +
      'SIREN since replaced ignored, a check the server fails to answer holding nothing back, and checked again by ' +
      'the server on submission; an issue of the server about the SIREN, as a refusal of a submission, holds no ' +
      'check back, so that its going asks nothing, the SIREN unchanged.',
    reads: ['company.siren'],
    marks: ['company.siren'],
  },
  'contact-email-taken': {
    source: 'server',
    code: 'pilot.email_taken',
    says:
      'The server already holds the email of a contact for a contact of another supplier. A server that checks ' +
      'emails while the user types is asked about the email of each contact once nothing else is wrong with it ' +
      '(entered, well formed, shared by no other contact; past five contacts, the form checks none of them one by ' +
      'one, and an email is asked about as it stands), and it has stood for a pause (`askingPause`), which nothing ' +
      'typed elsewhere starts again and in which it waits as for the answer, those a draft opens with included: a ' +
      'contact moved keeps its pause, its question and its answer; an answer for an email since replaced, or for a ' +
      'contact since removed, is ignored, its question aborted, and that contact added back, or given back by a ' +
      'discard, is asked about again; two emails no longer shared are both asked about; discarding the changes asks ' +
      'nothing about an email they leave as it was; a submission waits for the checks in flight, and a check the ' +
      'server fails to answer, or an issue of the server about the email, holds nothing back. On submission, the ' +
      'server checks every email again: the issue follows that contact when the list is reordered, and goes once its ' +
      'email changes.',
    reads: ['contacts[*].email'],
    marks: ['contacts[*].email'],
  },
  'iban-rejected': {
    source: 'server',
    code: 'pilot.iban_rejected',
    says: 'The server refuses the account (sanctions screening).',
    reads: ['bank.iban'],
    marks: ['bank.iban'],
  },
  'server-unavailable': {
    source: 'server',
    code: 'pilot.server_unavailable',
    says: 'The server could not be reached; a warning marks the whole form, and the same values may be sent again.',
    reads: [],
    marks: [''],
    severity: 'warning',
  },
};

/** A value the form computes from other fields, or clears, before showing or submitting the values. */
export interface PilotDerivation {
  readonly says: string;
  readonly reads: readonly string[];
  readonly writes: string;
}

export const derivations: Readonly<Record<string, PilotDerivation>> = {
  'legal-name-trimmed': {
    says: 'The legal name is checked and sent without the spaces around it.',
    reads: ['company.legalName'],
    writes: 'company.legalName',
  },
  'billing-copies-head-office': {
    says: 'While "billing address same as head office" is checked, the billing address is a copy of the head office.',
    reads: ['company.billingSameAsHeadOffice', 'company.headOffice'],
    writes: 'company.billingAddress',
  },
  'parent-dropped-when-unchecked': {
    says: 'While "has a parent company" is unchecked, the parent company is absent from the submitted values.',
    reads: ['company.hasParentCompany'],
    writes: 'company.parent',
  },
  'price-including-vat': {
    says: 'Unit price × (1 + VAT rate / 100), rounded to the cent; the unit price itself for a product not taxable.',
    reads: ['catalogue.products[*].unitPrice', 'catalogue.products[*].taxable', 'catalogue.products[*].vatRate'],
    writes: 'catalogue.products[*].priceIncludingVat',
  },
  'product-count': {
    says: 'The number of products of the catalogue.',
    reads: ['catalogue.products'],
    writes: 'catalogue.summary.productCount',
  },
  'highest-discount': {
    says: 'The highest discount of every tier of every product; 0 without any.',
    reads: ['catalogue.products[*].volumeDiscounts[*].discountPercent'],
    writes: 'catalogue.summary.highestDiscount',
  },
};

/** The pattern of a concrete path: property names joined by dots, every list element written `[*]`. */
export function pathPattern(path: PilotPath): string {
  let pattern = '';
  for (const segment of path) {
    if (typeof segment === 'string') {
      pattern += pattern === '' ? segment : `.${segment}`;
    } else {
      pattern += '[*]';
    }
  }
  return pattern;
}
