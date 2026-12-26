import { units, type Draft, type Line, type Stage, type Unit } from './model.ts';

export type Action =
  | { row: number; field: 'quantity' | 'receipt' | 'unit'; value: string }
  | { row: number; click: 'Remove' | 'Move up' }
  | 'Add'
  | 'Save draft'
  | 'Restore'
  | 'Submit'
  | 'Approve'
  | 'Return';

export interface Step {
  action: Action;
  lines: Line[];
  stage: Stage;
  errors?: string[];
}

export interface Scenario {
  name: string;
  opens: Draft;
  steps: Step[];
}

const line = (unit: Unit, quantity: string, key = 'a', receipt = 'R1'): Line => ({ key, unit, quantity, receipt });
const euro = line('EUR', '99.99');
const travel = line('km', '10', 'b');
const dollar = line('USD', '0.05', 'c', 'R2');
const missing = 'a.receipt rules.required_if';
const invalid = 'a.quantity expense.quantity';
const duplicate = ['a.receipt rules.unique', 'c.receipt rules.unique'];

// Independent of the input reader and the rates used by the pages.
export function expectedCents({ unit, quantity }: Line): number | undefined {
  if (quantity.length > 9) return;
  const [whole, fraction, ...extra] = quantity.split('.');
  if (!whole || whole.length > 6 || (whole.length > 1 && whole.startsWith('0')) || extra.length) return;
  if (fraction !== undefined && (!fraction || fraction.length > 2 || unit === 'km')) return;
  const digits = whole + (fraction ?? '');
  if ([...digits].some((digit) => !'0123456789'.includes(digit))) return;
  const amount = BigInt(digits);
  if (!amount) return;
  const numerator = amount * { EUR: 100n, USD: 90n, GBP: 115n, km: 42n }[unit];
  const denominator = 10n ** BigInt(fraction?.length ?? 0);
  return Number((2n * numerator + denominator) / (2n * denominator));
}

function submit(lines: Line[], errors: string[] = []): Step {
  return { action: 'Submit', lines, stage: errors.length ? 'Editing' : 'Manager', errors };
}

function acceptance(name: string, lines: Line[], errors?: string[]): Scenario {
  const step = submit(lines, errors);
  const steps = [step];
  if (step.stage === 'Manager') {
    const total = lines.reduce((sum, item) => sum + expectedCents(item)!, 0);
    if (total >= 10000) steps.push({ action: 'Approve', stage: 'Finance', lines });
    steps.push({ action: 'Approve', stage: 'Paid', lines });
  }
  return { name, opens: { lines }, steps };
}

function* boundaries(): Generator<Scenario> {
  const inputs = [
    '',
    '0',
    '00',
    '01',
    '0.00',
    '0.01',
    '0.05',
    '0.10',
    '1',
    '1.2',
    '1.23',
    '1.234',
    '1.',
    '.1',
    '1.2.3',
    '999999',
    '999999.99',
    '1000000',
    ' 1',
    '1 ',
    '+1',
    '-1',
    '1e3',
    '1,5',
    '１',
  ];
  for (const unit of units) {
    for (const text of inputs) {
      const row = line(unit, text);
      yield acceptance(unit + ' ' + JSON.stringify(text), [row], expectedCents(row) === undefined ? [invalid] : []);
    }
  }
  for (const receipt of ['', ' ', 'a', 'R-1', 'À', '0', 'ABC1234567890123']) {
    const valid = [...receipt].every((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.includes(c));
    const errors = !receipt ? [missing] : valid ? [] : ['a.receipt expense.receipt'];
    yield acceptance('receipt ' + JSON.stringify(receipt), [{ ...euro, receipt }], errors);
  }
}

export const acceptances = [
  acceptance('empty', [], ['lines rules.at_least']),
  acceptance('same reference', [euro, { ...dollar, receipt: euro.receipt }], duplicate),
  acceptance('hidden invalid reference', [{ ...travel, receipt: '!' }]),
  acceptance('hidden duplicate', [travel, euro, dollar]),
  acceptance('independent issues', [{ ...euro, quantity: '', receipt: '' }], [invalid, missing]),
  acceptance('round before summing', [dollar, line('USD', '0.05'), line('EUR', '99.90', 'b', 'R3')]),
  acceptance(
    'full claim',
    Array.from({ length: 20 }, (_, i) => line('GBP', '999999.99', String(i), 'R' + i)),
  ),
  ...boundaries(),
];

const edit = (action: Action, lines: Line[], errors?: string[]): Step => ({
  action,
  lines,
  stage: 'Editing',
  errors: errors ?? [],
});
const enter = (field: 'quantity' | 'receipt' | 'unit', value: string, row = 0): Action => ({ row, field, value });

function* switching(): Generator<Scenario> {
  for (const unit of units) {
    const first = { ...euro, unit };
    const next = { ...first, quantity: '100' };
    yield {
      name: 'reinterpret as ' + unit,
      opens: { lines: [euro] },
      steps: [
        edit(enter('unit', unit), [first]),
        edit(enter('quantity', '100'), [next]),
        submit([next]),
        edit('Return', [next]),
        edit('Restore', [euro]),
      ],
    };
  }
}

const twin = { ...dollar, receipt: 'R1' };
const bad = { ...euro, unit: 'km' as const };
const added = line('EUR', '', 'line-1', '');
const filled = { ...added, quantity: '100' };
const ready = { ...filled, receipt: 'B' };

export const interactions: Scenario[] = [
  {
    name: 'duplicate on a moved line, then a different unit',
    opens: { lines: [euro, twin] },
    steps: [
      submit([euro, twin], duplicate),
      edit({ row: 1, click: 'Move up' }, [twin, euro], duplicate),
      edit(enter('unit', 'km', 1), [twin, bad], [invalid]),
      edit(enter('unit', 'EUR', 1), [twin, euro], duplicate),
      edit(enter('receipt', 'NEW'), [{ ...twin, receipt: 'NEW' }, euro]),
      edit({ row: 0, click: 'Remove' }, [euro]),
      submit([euro]),
    ],
  },
  {
    name: 'save an invalid distance and restore its hidden receipt',
    opens: { lines: [euro] },
    steps: [
      edit(enter('unit', 'km'), [bad]),
      submit([bad], [invalid]),
      edit('Save draft', [bad]),
      edit({ row: 0, click: 'Remove' }, []),
      edit('Restore', [bad]),
      edit(enter('unit', 'EUR'), [euro]),
      submit([euro]),
    ],
  },
  {
    name: 'finance returns a new claim and the manager signs again',
    opens: { lines: [] },
    steps: [
      edit('Add', [added]),
      edit(enter('quantity', '100'), [filled]),
      submit([filled], ['line-1.receipt rules.required_if']),
      edit(enter('receipt', 'B'), [ready]),
      submit([ready]),
      { action: 'Approve', lines: [ready], stage: 'Finance' },
      edit('Return', [ready]),
      edit(enter('quantity', '99.99'), [{ ...ready, quantity: '99.99' }]),
      submit([{ ...ready, quantity: '99.99' }]),
      { action: 'Approve', lines: [{ ...ready, quantity: '99.99' }], stage: 'Paid' },
    ],
  },
  ...switching(),
];
