import { createElement as h, useId, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import {
  blank,
  financeAt,
  limit,
  units,
  type Claim,
  type Draft,
  type Line,
  type Options,
  type Stage,
} from './model.ts';
import type { InferOutput } from '@yaltaan/schema';
import { cents, openDraft, quantityLength, receiptLength, type shape } from './policy.ts';

type Field = 'quantity' | 'receipt';
export interface Editor {
  values: Draft;
  reset(draft: Draft): void;
  add(line: Line): void;
  remove(index: number): void;
  up(index: number): void;
  write(index: number, field: Field | 'unit', value: string): void;
  issues(index?: number, field?: Field): readonly string[];
  submit(): InferOutput<typeof shape> | undefined;
}

const messages: Record<string, string> = {
  'rules.at_least': 'Add at least one expense.',
  'rules.required_if': 'Enter the receipt reference.',
  'rules.unique': 'Use each receipt only once.',
  'expense.receipt': 'Use uppercase letters A to Z and digits only.',
  'expense.quantity': 'Enter a positive amount or whole kilometres, with up to six digits before the point.',
};

function errors(id: string, codes: readonly string[]): ReactElement {
  return h(
    'span',
    { id },
    codes.map((code) => h('span', { key: code, 'data-code': code }, messages[code] ?? code)),
  );
}

const button = (text: string, onClick: () => void, disabled = false) =>
  h('button', { type: 'button', onClick, disabled }, text);
const money = (amount: number | undefined) => (amount === undefined ? '' : (amount / 100).toFixed(2));

function claim({ lines }: InferOutput<typeof shape>): Claim {
  let total = 0;
  const items = lines.map(({ key, unit, quantity, receipt }) => {
    const amount = cents({ unit, quantity })!;
    total += amount;
    const item = { key, unit, quantity, cents: amount };
    return receipt === undefined ? item : { ...item, receipt };
  });
  return { lines: items, cents: total, approvals: [] };
}

interface Props extends Options {
  initial: Draft;
  useEditor(initial: Draft, reveal: boolean): Editor;
}

function Expenses({ initial, useEditor, save, pay }: Props): ReactElement {
  const [reveal, show] = useState(false);
  const [stage, setStage] = useState<Stage>('Editing');
  const pending = useRef<Claim | undefined>(undefined);
  const saved = useRef(initial);
  const editor = useEditor(initial, reveal);
  const { lines } = editor.values;
  const prefix = useId();
  const editing = stage === 'Editing';

  function add(): void {
    const keys = new Set(lines.map(({ key }) => key));
    let n = 1;
    while (keys.has('line-' + n)) n++;
    editor.add(blank('line-' + n));
  }

  function submit(event: SyntheticEvent): void {
    event.preventDefault();
    if (pending.current) return;
    show(true);
    const submission = editor.submit();
    if (!submission) return;
    pending.current = claim(submission);
    setStage('Manager');
  }

  function approve(): void {
    const held = pending.current;
    if (!held || stage === 'Editing' || stage === 'Paid' || held.approvals.includes(stage)) return;
    held.approvals.push(stage);
    if (stage === 'Manager' && held.cents >= financeAt) setStage('Finance');
    else {
      setStage('Paid');
      pay(held);
    }
  }

  function reset(): void {
    editor.reset(saved.current);
    show(false);
  }

  let total: number | undefined = 0;
  const rows = lines.map((row, i) => {
    const amount = cents(row);
    total = total === undefined || amount === undefined ? undefined : total + amount;
    const distance = row.unit === 'km';
    const change = (field: Field | 'unit') => (event: SyntheticEvent) => {
      if (!pending.current) editor.write(i, field, (event.target as unknown as { value: string }).value);
    };
    function input(field: Field, label: string, maxLength: number): ReactElement {
      const codes = editor.issues(i, field);
      const id = prefix + i + field;
      return h(
        'div',
        null,
        h(
          'label',
          null,
          label,
          h('input', {
            name: field,
            value: row[field],
            required: true,
            maxLength,
            onInput: change(field),
            'aria-invalid': codes.length > 0,
            'aria-describedby': id,
          }),
        ),
        errors(id, codes),
      );
    }
    return h(
      'fieldset',
      { key: row.key },
      h('legend', null, 'Expense ' + (i + 1)),
      h(
        'label',
        null,
        'Unit',
        h(
          'select',
          { name: 'unit', value: row.unit, onChange: change('unit') },
          units.map((unit) => h('option', { key: unit }, unit)),
        ),
      ),
      input('quantity', distance ? 'Kilometres' : 'Amount', quantityLength),
      distance ? null : input('receipt', 'Receipt reference', receiptLength),
      h('output', { 'aria-label': 'Line in EUR' }, money(amount)),
      button('Move up', () => editor.up(i), i === 0),
      button('Remove', () => editor.remove(i)),
    );
  });

  return h(
    'form',
    { noValidate: true, onSubmit: submit },
    h('h1', null, 'Travel expenses'),
    h('p', { role: 'status' }, stage),
    h(
      'fieldset',
      { disabled: !editing, 'aria-describedby': prefix },
      h('legend', null, 'Expenses'),
      errors(prefix, editor.issues()),
      rows,
      button('Add', add, lines.length === limit),
      button('Save draft', () => {
        saved.current = editor.values;
        save(structuredClone(editor.values));
        reset();
      }),
      button('Restore', reset),
      h('button', { type: 'submit' }, 'Submit'),
    ),
    h('output', { 'aria-label': 'Total in EUR' }, money(total)),
    editing || stage === 'Paid'
      ? null
      : h(
          'div',
          null,
          button('Approve', approve),
          button('Return', () => {
            pending.current = undefined;
            setStage('Editing');
          }),
        ),
  );
}

export function page(useEditor: Props['useEditor']): (options: Options) => ReactElement {
  return function Page(options) {
    const [initial] = useState(() => openDraft(options.opens === undefined ? { lines: [] } : options.opens));
    return initial ? h(Expenses, { ...options, initial, useEditor }) : h('p', { role: 'alert' }, 'Invalid draft');
  };
}
