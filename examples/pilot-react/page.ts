import {
  createElement as h,
  memo,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import {
  emptySupplier,
  derive,
  CHOICES,
  STEPS,
  type Kind,
  type PilotOptions,
  type PilotServer,
} from './application.ts';
import { button, messages, renderField, type FieldState, type Options } from './inputs.ts';
import type { Placed } from '../pilot/replay.ts';
import type { PilotPath, Step } from '../pilot/model.ts';
import { supplier, type Name, type SupplierForm } from './form.ts';

export function create({ opens, today, server }: PilotOptions): SupplierForm {
  return supplier(opens ?? emptySupplier(), today, server);
}

const none: readonly never[] = [];
interface Props extends FieldState {
  pilot: SupplierForm;
  name: Name;
}

const Field = memo(function Field(props: Props): ReactElement {
  const { pilot, name } = props;
  const { state, read, write } = pilot;
  return renderField(
    props,
    () => read(name),
    (value) => write(name, value),
    () => {
      if (name === 'company.legalName') write(name, (read(name) as string).trim());
      state.touch([name]);
    },
  );
});

export function Page({ pilot, server }: { pilot: SupplierForm; server: PilotServer }): ReactElement {
  const { state, read } = pilot;
  useSyncExternalStore(state.subscribe, state.snapshot);
  const id = useId();
  const [step, go] = useState<Step>('company');
  const [checked, mark] = useState<ReadonlySet<Step>>(() => new Set());
  const [sending, wait] = useState(false);
  const busy = useRef(false);
  const { company, contacts, catalogue, documents } = pilot.values();
  const derived = useMemo(() => derive(pilot.values()).catalogue, [pilot, catalogue]);
  const summary = derived.summary!;
  const required = new Set(
    pilot
      .required()
      .map((path) =>
        state.nameOf(path.map((part) => (typeof part === 'object' ? { key: String(part.key) } : (part as string)))),
      ),
  );
  const errors = new Map<string, Placed[]>();
  for (const issue of state.issues()) {
    const name = state.nameOf(issue.path);
    const part = issue.path[0];
    const at = part === 'declarations' ? 'documents' : (part as Step);
    if (!name || state.submitted() || checked.has(at) || state.touchedBelow(name)) {
      const list = errors.get(name) ?? [];
      list.push(issue);
      errors.set(name, list);
    }
  }

  function field(name: Name, label: string, kind: Kind = 'text', options: Options = none): ReactElement {
    const { pending, touched, dirty } = state.field(name);
    return h(Field, {
      pilot,
      name,
      label,
      kind,
      options,
      pending,
      touched,
      dirty,
      value: read(name),
      issues: errors.get(name) ?? none,
      inputId: id + name,
      required: required.has(name),
    });
  }

  function group(name: Name, legend: string, ...children: ReactNode[]): ReactElement {
    const list = id + name + '-issues';
    return h(
      'fieldset',
      { 'aria-describedby': list },
      h('legend', null, legend),
      messages(list, errors.get(name) ?? none),
      ...children,
    );
  }
  function address(name: 'company.headOffice' | 'company.billingAddress' | 'company.parent.address', label: string) {
    return group(
      name,
      label,
      field(`${name}.street`, 'Street'),
      field(`${name}.postalCode`, 'Postal code'),
      field(`${name}.city`, 'City'),
      field(`${name}.country`, 'Country', 'choice', CHOICES.countries),
    );
  }
  function list<T extends { key: string }>(
    name: Name,
    label: string,
    items: T[],
    blank: Omit<T, 'key'>,
    row: (index: number, item: T) => ReactNode[],
  ): ReactElement {
    const path = state.field(name).path;
    return group(
      name,
      label,
      items.map((item, i) => {
        const at: PilotPath = [...path, { key: item.key }];
        return h(
          'fieldset',
          { key: item.key },
          h('legend', null, i + 1),
          ...row(i, item),
          button('Move up', () => pilot.move(at, i - 1), i === 0),
          button('Move down', () => pilot.move(at, i + 1), i === items.length - 1),
          button('Remove', () => pilot.move(at)),
        );
      }),
      button('Add', () => pilot.insert(path, (read(name) as T[]).length, { ...blank, key: crypto.randomUUID() })),
    );
  }

  function next(): void {
    const i = STEPS.findIndex((each) => each.name === step);
    const { parts } = STEPS[i]!;
    mark(new Set([...checked, step]));
    state.touch(parts);
    if (STEPS[i + 1] && state.valid(parts)) go(STEPS[i + 1]!.name);
  }
  function submit(event: SyntheticEvent): void {
    event.preventDefault();
    if (busy.current) return;
    pilot.submit(async (data) => {
      busy.current = true;
      wait(true);
      try {
        const issues = await server.send(data);
        if (issues.length) state.answer(issues);
        else {
          pilot.saved();
          mark(new Set());
        }
      } finally {
        busy.current = false;
        wait(false);
      }
    });
  }
  function discard(): void {
    pilot.discard();
    go('company');
    mark(new Set());
  }
  const section = (name: Step, ...children: ReactNode[]) => h('section', { hidden: name !== step }, ...children);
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
      errors.get('')?.map(({ code }, key) => h('li', { key }, code)),
    ),
    h(
      'form',
      { noValidate: true, inert: sending, onSubmit: submit },
      section(
        'company',
        field('company.legalName', 'Legal name'),
        field('company.country', 'Country', 'choice', CHOICES.countries),
        field('company.siren', 'SIREN'),
        field('company.foreignRegistration', 'Foreign registration'),
        field('company.vatNumber', 'VAT number'),
        field('company.legalForm', 'Legal form', 'choice', CHOICES.legalForms),
        field('company.legalFormOther', 'Other legal form'),
        field('company.foundedOn', 'Founded on', 'date'),
        address('company.headOffice', 'Head office'),
        field('company.billingSameAsHeadOffice', 'Billing address same as head office', 'boolean'),
        !company.billingSameAsHeadOffice && address('company.billingAddress', 'Billing address'),
        field('company.hasParentCompany', 'Has a parent company', 'boolean'),
        company.hasParentCompany &&
          group(
            'company.parent',
            'Parent company',
            field('company.parent.legalName', 'Legal name'),
            field('company.parent.country', 'Country', 'choice', CHOICES.countries),
            field('company.parent.siren', 'SIREN'),
            field('company.parent.foreignRegistration', 'Foreign registration'),
            field('company.parent.ownershipPercent', 'Ownership (%)', 'number'),
            address('company.parent.address', 'Address'),
          ),
      ),
      section(
        'contacts',
        list(
          'contacts',
          'Contacts',
          contacts,
          { firstName: '', lastName: '', email: '', phone: '', roles: [], primary: false },
          (i) => [
            field(`contacts[${i}].firstName`, 'First name'),
            field(`contacts[${i}].lastName`, 'Last name'),
            field(`contacts[${i}].email`, 'Email'),
            field(`contacts[${i}].phone`, 'Phone'),
            field(`contacts[${i}].roles`, 'Roles', 'choices', CHOICES.roles),
            field(`contacts[${i}].primary`, 'Primary contact', 'boolean'),
          ],
        ),
      ),
      section(
        'bank',
        field('bank.iban', 'IBAN'),
        field('bank.bic', 'BIC'),
        field('bank.accountHolder', 'Account holder'),
      ),
      section(
        'terms',
        field('terms.paymentTerm', 'Payment term', 'choice', CHOICES.paymentTerms),
        field('terms.depositPercent', 'Deposit (%)', 'number'),
        field('terms.contractNumber', 'Contract number'),
        field('terms.contractSignedOn', 'Contract signed on', 'date'),
        field('terms.validFrom', 'Valid from', 'date'),
        field('terms.validTo', 'Valid to', 'date'),
      ),
      section(
        'catalogue',
        field('catalogue.currency', 'Currency', 'choice', CHOICES.currencies),
        list(
          'catalogue.products',
          'Products',
          catalogue.products,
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
          (i, product) => {
            const p = `catalogue.products[${i}]` as const;
            return [
              field(`${p}.reference`, 'Reference'),
              field(`${p}.label`, 'Label'),
              field(`${p}.category`, 'Category', 'choice', CHOICES.categories),
              field(`${p}.unitPrice`, 'Unit price', 'number'),
              field(`${p}.taxable`, 'Taxable', 'boolean'),
              field(`${p}.vatRate`, 'VAT rate (%)', 'rate', CHOICES.vatRates),
              h('p', null, 'Price with tax: ', h('output', null, derived.products[i]!.priceIncludingVat)),
              field(`${p}.minimumQuantity`, 'Minimum quantity', 'number'),
              list(
                `${p}.volumeDiscounts`,
                'Volume discounts',
                product.volumeDiscounts,
                { fromQuantity: null, discountPercent: null },
                (j) => [
                  field(`${p}.volumeDiscounts[${j}].fromQuantity`, 'From quantity', 'number'),
                  field(`${p}.volumeDiscounts[${j}].discountPercent`, 'Discount (%)', 'number'),
                ],
              ),
            ];
          },
        ),
        h('p', null, 'Products: ', h('output', null, summary.productCount)),
        h('p', null, 'Highest discount (%): ', h('output', null, summary.highestDiscount)),
      ),
      section(
        'documents',
        list('documents', 'Documents', documents, { kind: '', fileName: '', issuedOn: '', expiresOn: '' }, (i) => [
          field(`documents[${i}].kind`, 'Kind', 'choice', CHOICES.documents),
          field(`documents[${i}].fileName`, 'File name'),
          field(`documents[${i}].issuedOn`, 'Issued on', 'date'),
          field(`documents[${i}].expiresOn`, 'Expires on', 'date'),
        ]),
        group(
          'declarations',
          'Declarations',
          field('declarations.accuracy', 'The information is accurate', 'boolean'),
          field('declarations.dataProcessing', 'Data processing accepted', 'boolean'),
        ),
      ),
      pilot.unsaved() && h('p', { role: 'status' }, 'Unsaved changes'),
      button('Next', next),
      h('button', { type: 'submit', disabled: sending }, 'Submit'),
      button('Discard', discard),
    ),
  );
}
