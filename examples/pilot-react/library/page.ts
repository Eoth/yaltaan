import {
  createElement as h,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { placeIssues } from '@yaltaan/form';
import { useNode } from '@yaltaan/react';

import type { Step } from '../../pilot/model.ts';
import { CHOICES, derive, STEPS, type PilotServer, type Supplier } from '../application.ts';
import { button } from '../inputs.ts';
import { Field, field, group, list, Revealed, trimName } from './controls.ts';
import type { SupplierForm } from './form.ts';

type Parts = SupplierForm['children'];

function address(node: Parts['company']['children']['headOffice'], label: string): ReactElement {
  const { street, postalCode, city, country } = node.children;
  return group(
    node,
    label,
    field(street, 'Street'),
    field(postalCode, 'Postal code'),
    field(city, 'City'),
    field(country, 'Country', 'choice', CHOICES.countries),
  );
}

interface Props {
  pilot: { form: SupplierForm };
  server: PilotServer;
}

export function Page({ pilot: { form }, server }: Props): ReactElement {
  const [step, go] = useState<Step>('company');
  const [checked, mark] = useState<ReadonlySet<Step>>(() => new Set());
  const [sending, wait] = useState(false);
  const busy = useRef(false);
  const submitted = useNode(form.submitted);
  const issues = useNode(form.issues);
  const unsaved = useNode(form.dirty);
  const { contacts, documents } = form.children;
  const company = form.children.company.children;
  const parent = company.parent.children;
  const billingHidden = useNode(company.billingAddress.hidden);
  const parentHidden = useNode(company.parent.hidden);
  const bank = form.children.bank.children;
  const terms = form.children.terms.children;
  const declarations = form.children.declarations.children;
  const catalogue = form.children.catalogue.children;
  const products = useNode(catalogue.products.raw);
  const derived = useMemo(() => derive(form.raw.get() as Supplier).catalogue, [form, products]);
  const summary = derived.summary!;

  function next(): void {
    const i = STEPS.findIndex((each) => each.name === step);
    const parts = STEPS[i]!.parts.map((part) => form.children[part as keyof Parts]);
    mark(new Set([...checked, step]));
    form.graph.batch(() => parts.forEach((part) => part.touch()));
    if (STEPS[i + 1] && parts.every((part) => part.parsed.get().ok)) go(STEPS[i + 1]!.name);
  }

  async function submit(event: SyntheticEvent): Promise<void> {
    event.preventDefault();
    if (busy.current) return;
    trimName(company.legalName);
    const result = form.submit();
    if (!result.ok) return;
    busy.current = true;
    wait(true);
    try {
      const answer = await server.send(derive(result.value as Supplier));
      if (answer.length) placeIssues(form, answer);
      else {
        form.reset(form.raw.get());
        mark(new Set());
      }
    } finally {
      busy.current = false;
      wait(false);
    }
  }

  function discard(): void {
    form.reset();
    go('company');
    mark(new Set());
  }

  const section = (name: Step, ...children: ReactNode[]) =>
    h(Revealed, { value: submitted || checked.has(name) }, h('section', { hidden: name !== step }, ...children));
  return h(
    'div',
    null,
    h(
      'nav',
      { 'aria-label': 'Steps' },
      STEPS.map(({ name, title }) =>
        h(
          'button',
          { key: name, type: 'button', 'aria-current': name === step ? 'step' : undefined, onClick: () => go(name) },
          title,
        ),
      ),
    ),
    h(
      'ul',
      { role: 'alert' },
      issues.map(({ code }, key) => h('li', { key }, code)),
    ),
    h(
      'form',
      { noValidate: true, inert: sending, onSubmit: submit },
      section(
        'company',
        h(Field, { node: company.legalName, label: 'Legal name', onLeave: trimName }),
        field(company.country, 'Country', 'choice', CHOICES.countries),
        field(company.siren, 'SIREN'),
        field(company.foreignRegistration, 'Foreign registration'),
        field(company.vatNumber, 'VAT number'),
        field(company.legalForm, 'Legal form', 'choice', CHOICES.legalForms),
        field(company.legalFormOther, 'Other legal form'),
        field(company.foundedOn, 'Founded on', 'date'),
        address(company.headOffice, 'Head office'),
        field(company.billingSameAsHeadOffice, 'Billing address same as head office', 'boolean'),
        !billingHidden && address(company.billingAddress, 'Billing address'),
        field(company.hasParentCompany, 'Has a parent company', 'boolean'),
        !parentHidden &&
          group(
            company.parent,
            'Parent company',
            field(parent.legalName, 'Legal name'),
            field(parent.country, 'Country', 'choice', CHOICES.countries),
            field(parent.siren, 'SIREN'),
            field(parent.foreignRegistration, 'Foreign registration'),
            field(parent.ownershipPercent, 'Ownership (%)', 'number'),
            address(parent.address, 'Address'),
          ),
      ),
      section(
        'contacts',
        list(
          contacts,
          'Contacts',
          { firstName: '', lastName: '', email: '', phone: '', roles: [], primary: false },
          ({ children: contact }) => [
            field(contact.firstName, 'First name'),
            field(contact.lastName, 'Last name'),
            field(contact.email, 'Email'),
            field(contact.phone, 'Phone'),
            field(contact.roles, 'Roles', 'choices', CHOICES.roles),
            field(contact.primary, 'Primary contact', 'boolean'),
          ],
        ),
      ),
      section('bank', field(bank.iban, 'IBAN'), field(bank.bic, 'BIC'), field(bank.accountHolder, 'Account holder')),
      section(
        'terms',
        field(terms.paymentTerm, 'Payment term', 'choice', CHOICES.paymentTerms),
        field(terms.depositPercent, 'Deposit (%)', 'number'),
        field(terms.contractNumber, 'Contract number'),
        field(terms.contractSignedOn, 'Contract signed on', 'date'),
        field(terms.validFrom, 'Valid from', 'date'),
        field(terms.validTo, 'Valid to', 'date'),
      ),
      section(
        'catalogue',
        field(catalogue.currency, 'Currency', 'choice', CHOICES.currencies),
        list(
          catalogue.products,
          'Products',
          {
            reference: '',
            label: '',
            category: '',
            unitPrice: null,
            taxable: false,
            vatRate: '',
            minimumQuantity: null,
            volumeDiscounts: [],
          },
          ({ children: product }, i) => [
            field(product.reference, 'Reference'),
            field(product.label, 'Label'),
            field(product.category, 'Category', 'choice', CHOICES.categories),
            field(product.unitPrice, 'Unit price', 'number'),
            field(product.taxable, 'Taxable', 'boolean'),
            field(product.vatRate, 'VAT rate (%)', 'rate', CHOICES.vatRates),
            h('p', null, 'Price with tax: ', h('output', null, derived.products[i]!.priceIncludingVat)),
            field(product.minimumQuantity, 'Minimum quantity', 'number'),
            list(
              product.volumeDiscounts,
              'Volume discounts',
              { fromQuantity: null, discountPercent: null },
              ({ children: tier }) => [
                field(tier.fromQuantity, 'From quantity', 'number'),
                field(tier.discountPercent, 'Discount (%)', 'number'),
              ],
            ),
          ],
        ),
        h('p', null, 'Products: ', h('output', null, summary.productCount)),
        h('p', null, 'Highest discount (%): ', h('output', null, summary.highestDiscount)),
      ),
      section(
        'documents',
        list(
          documents,
          'Documents',
          { kind: '', fileName: '', issuedOn: '', expiresOn: '' },
          ({ children: document }) => [
            field(document.kind, 'Kind', 'choice', CHOICES.documents),
            field(document.fileName, 'File name'),
            field(document.issuedOn, 'Issued on', 'date'),
            field(document.expiresOn, 'Expires on', 'date'),
          ],
        ),
        group(
          form.children.declarations,
          'Declarations',
          field(declarations.accuracy, 'The information is accurate', 'boolean'),
          field(declarations.dataProcessing, 'Data processing accepted', 'boolean'),
        ),
      ),
      unsaved && h('p', { role: 'status' }, 'Unsaved changes'),
      button('Next', next),
      h('button', { type: 'submit', disabled: sending }, 'Submit'),
      button('Discard', discard),
    ),
  );
}
