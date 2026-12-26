import { derivations } from '../pilot/form.ts';
import { options, steps, type SupplierApplication } from '../pilot/model.ts';
import type { Placed, Server } from '../pilot/replay.ts';

type Editable<T> = T extends readonly (infer E)[]
  ? Editable<E>[]
  : T extends object
    ? {
        [K in keyof T as K extends 'summary' | 'priceIncludingVat' ? never : K]-?: K extends 'vatRate'
          ? number | ''
          : Editable<NonNullable<T[K]>>;
      }
    : T extends number
      ? number | null
      : T extends string
        ? string
        : T;
export type Supplier = Editable<SupplierApplication>;
export interface PilotServer extends Server {
  send(values: unknown): Promise<readonly Placed[]>;
}
export interface PilotOptions {
  readonly opens?: Supplier;
  readonly today: string;
  readonly server: PilotServer;
}

export const STEPS = steps.map((name) => ({
  name,
  title: name[0]!.toUpperCase() + name.slice(1),
  parts: name === 'documents' ? [name, 'declarations'] : [name],
}));
export type Kind = 'text' | 'number' | 'date' | 'boolean' | 'choice' | 'choices' | 'rate';
export const CHOICES = {
  countries: ['AT', 'BE', 'CH', 'DE', 'ES', 'FR', 'GB', 'IT', 'LU', 'NL', 'PT', 'US'],
  legalForms: options['company.legalForm'],
  roles: options['contacts[*].roles[*]'],
  paymentTerms: options['terms.paymentTerm'],
  currencies: options['catalogue.currency'],
  categories: options['catalogue.products[*].category'],
  vatRates: options['catalogue.products[*].vatRate'],
  documents: options['documents[*].kind'],
};

const address = () => ({ street: '', postalCode: '', city: '', country: '' });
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
      headOffice: address(),
      billingSameAsHeadOffice: true,
      billingAddress: address(),
      hasParentCompany: false,
      parent: {
        legalName: '',
        country: '',
        siren: '',
        foreignRegistration: '',
        ownershipPercent: null,
        address: address(),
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

export function derive(values: Supplier): SupplierApplication {
  return Object.values(derivations).reduce<Readonly<Record<string, unknown>>>(
    (data, apply) => apply(data),
    values,
  ) as unknown as SupplierApplication;
}
