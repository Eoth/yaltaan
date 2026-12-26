import assert from 'node:assert/strict';
import { createElement, type ComponentType } from 'react';
import { reactBundles } from '../../examples/pilot-react/bundle.ts';
import type { Claim, Draft, Line, Options } from '../../examples/second-pilot/model.ts';
import {
  acceptances,
  expectedCents,
  interactions,
  type Action,
  type Scenario,
  type Step,
} from '../../examples/second-pilot/scenarios.ts';
import { importPage } from './pages.ts';

const { createRoot } = await import('react-dom/client');
const { flushSync } = await import('react-dom');

export const entries = ['library', 'tanstack'].map((name) => 'examples/second-pilot/' + name + '-page.ts');
export const catalogue = [...acceptances, ...interactions];
type Page = ComponentType<Options>;

export async function build(entry: string) {
  const pages = [];
  for (const bundle of await reactBundles(process.cwd(), entry)) {
    const { Page } = (await importPage(process.cwd(), bundle.code)) as unknown as { Page: Page };
    pages.push({ ...bundle, Page });
  }
  return pages;
}

export function mount(Page: Page, opens: Draft) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const paid: Claim[] = [];
  const saved: Draft[] = [];
  flushSync(() =>
    root.render(
      createElement(Page, {
        opens,
        save: (draft) => saved.push(structuredClone(draft)),
        pay: (claim) => paid.push(structuredClone(claim)),
      }),
    ),
  );

  const rows = () => Array.from(host.querySelectorAll('fieldset > fieldset'));
  function press(parent: Element, name: string): void {
    const button = Array.from(parent.querySelectorAll('button')).find((node) => node.textContent === name);
    assert.ok(button && !button.matches(':disabled'), name);
    button.click();
  }

  function act(action: Action): void {
    flushSync(() => {
      if (typeof action === 'string') return press(host, action);
      const row = rows()[action.row]!;
      if ('click' in action) return press(row, action.click);
      const input = row.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${action.field}"]`)!;
      assert.ok(!input.matches(':disabled'));
      if (input.tagName === 'INPUT') assert.ok(action.value.length <= (input as HTMLInputElement).maxLength);
      input.value = action.value;
      input.dispatchEvent(new window.Event(action.field === 'unit' ? 'change' : 'input', { bubbles: true }));
    });
  }

  function check({ stage, lines, errors = [] }: Omit<Step, 'action'>): void {
    assert.equal(host.querySelector('[role=status]')?.textContent, stage);
    const editing = stage === 'Editing';
    assert.equal(host.querySelector('fieldset')!.disabled, !editing);
    const add = Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'Add')!;
    assert.equal(add.disabled, lines.length === 20);
    const reviewing = stage === 'Manager' || stage === 'Finance';
    const actions = Array.from(host.querySelectorAll('form > div > button'), (button) => button.textContent);
    assert.deepEqual(actions, reviewing ? ['Approve', 'Return'] : []);
    const found: string[] = [];
    function read(control: Element, path: string): void {
      const description = document.getElementById(control.getAttribute('aria-describedby')!)!;
      const messages = Array.from(description.querySelectorAll('[data-code]'));
      if (path !== 'lines') assert.equal(control.getAttribute('aria-invalid'), String(!!messages.length));
      for (const message of messages) {
        assert.ok(message.textContent);
        found.push(path + ' ' + message.getAttribute('data-code'));
      }
    }
    read(host.querySelector('fieldset')!, 'lines');
    const rendered = rows();
    assert.equal(rendered.length, lines.length);
    let total: number | undefined = 0;
    for (const [i, line] of lines.entries()) {
      const group = rendered[i]!;
      const unit = group.querySelector('select')!;
      assert.equal(unit.value, line.unit);
      assert.deepEqual(
        Array.from(unit.options, (option) => option.value),
        ['EUR', 'USD', 'GBP', 'km'],
      );
      const quantity = group.querySelector<HTMLInputElement>('[name=quantity]')!;
      assert.equal(quantity.value, line.quantity);
      assert.equal(quantity.labels![0]!.textContent, line.unit === 'km' ? 'Kilometres' : 'Amount');
      read(quantity, line.key + '.quantity');
      const receipt = group.querySelector<HTMLInputElement>('[name=receipt]');
      assert.equal(receipt?.value, line.unit === 'km' ? undefined : line.receipt);
      if (receipt) read(receipt, line.key + '.receipt');
      const amount = expectedCents(line);
      total = total === undefined || amount === undefined ? undefined : total + amount;
      assert.equal(group.querySelector('output')!.textContent, euros(amount));
    }
    assert.equal(host.querySelector('form > output')!.textContent, euros(total));
    assert.deepEqual(found.sort(), [...errors].sort());
    assert.equal(found.length, host.querySelectorAll('[data-code]').length);
    assert.deepEqual(paid, stage === 'Paid' ? [payment(lines, total!)] : []);
  }

  return {
    host,
    act,
    check,
    saved,
    close() {
      root.unmount();
      host.remove();
    },
  };
}

function euros(cents: number | undefined): string {
  return cents === undefined ? '' : Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0');
}

function payment(lines: Line[], cents: number): Claim {
  return {
    lines: lines.map((row) => {
      const { receipt, ...rest } = row;
      return { ...(row.unit === 'km' ? rest : row), cents: expectedCents(row)! };
    }),
    cents,
    approvals: cents >= 10000 ? ['Manager', 'Finance'] : ['Manager'],
  };
}

export function play(Page: Page, scenario: Scenario): void {
  const type = acceptances.includes(scenario);
  const opens = type
    ? {
        lines: scenario.opens.lines.map(({ key }) => ({ key, unit: 'EUR' as const, quantity: '', receipt: '' })),
      }
    : scenario.opens;
  const view = mount(Page, opens);
  const drafts: Draft[] = [];
  try {
    if (type) {
      view.check({ stage: 'Editing', lines: opens.lines });
      for (const [row, line] of scenario.opens.lines.entries()) {
        for (const field of ['quantity', 'receipt', 'unit'] as const) {
          if (line[field] !== opens.lines[row]![field]) view.act({ row, field, value: line[field] });
        }
      }
    }
    view.check({ stage: 'Editing', lines: scenario.opens.lines });
    for (const step of scenario.steps) {
      view.act(step.action);
      view.check(step);
      if (step.action === 'Save draft') drafts.push({ lines: step.lines });
      assert.deepEqual(view.saved, drafts);
    }
  } finally {
    view.close();
  }
}
