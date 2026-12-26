import { createElement as h, type KeyboardEvent, type ReactElement, type SyntheticEvent } from 'react';
import type { Kind } from './application.ts';

export type Options = readonly (string | number)[];
type Input = { value: string; validity: { badInput: boolean }; checked: boolean };

export const button = (text: string, onClick: () => void, disabled = false) =>
  h('button', { type: 'button', onClick, disabled }, text);

interface Message {
  readonly code: string;
}

export function messages(id: string, issues: readonly Message[]): ReactElement {
  return h(
    'ul',
    { id },
    issues.map(({ code }, key) => h('li', { key }, code)),
  );
}

export interface FieldState {
  label: string;
  kind: Kind;
  options: Options;
  value: unknown;
  inputId: string;
  issues: readonly Message[];
  touched: boolean;
  dirty: boolean;
  pending: boolean;
  required: boolean;
}

export function renderField(
  { label, kind, options, value, inputId, issues, touched, dirty, pending, required }: FieldState,
  read: () => unknown,
  write: (value: unknown) => void,
  leaveField: () => void,
): ReactElement {
  const described = { 'aria-describedby': inputId + '-issues', id: inputId };
  const attrs = { ...described, 'aria-invalid': issues.length > 0, required };
  function offered(): Options {
    const held = [value as string | number].flat();
    return [...new Set([...options, ...held.filter((each) => each !== '')])];
  }

  function enter(event: SyntheticEvent): void {
    const { value, validity } = event.target as unknown as Input;
    if (validity.badInput) write(NaN);
    else if (kind === 'number') write(value === '' ? null : Number(value));
    else if (kind === 'rate') write(value === '' ? '' : Number(value));
    else write(value);
  }

  function leave(event: SyntheticEvent): void {
    // Partially filling or clearing a date can leave its value empty without firing input.
    const input = event.target as unknown as Input;
    if (input.validity.badInput || Number.isNaN(read())) enter(event);
    leaveField();
  }

  function control(): ReactElement {
    switch (kind) {
      case 'choices': {
        const choices = offered();
        return h(
          'div',
          { ...described, 'aria-invalid': issues.length > 0, role: 'group', 'aria-label': label },
          choices.map((option) => {
            const chosen = (value as Options).includes(option);
            return h(
              'label',
              { key: option },
              h('input', {
                type: 'checkbox',
                checked: chosen,
                onChange: () =>
                  write(choices.filter((each) => (read() as Options).includes(each) !== (each === option))),
              }),
              option,
            );
          }),
        );
      }
      case 'choice':
      case 'rate':
        return h(
          'select',
          { ...attrs, value: value as string, onChange: enter },
          h('option', { value: '' }),
          offered().map((each) => h('option', { key: each, value: each }, each)),
        );
      case 'boolean':
        return h('input', {
          ...attrs,
          type: 'checkbox',
          checked: value === true,
          onChange: (event: SyntheticEvent<HTMLInputElement>) =>
            write((event.currentTarget as unknown as Input).checked),
        });
      case 'text':
      case 'date':
      case 'number':
        return h('input', {
          ...attrs,
          type: kind,
          step: kind === 'number' ? 'any' : undefined,
          value: Number.isNaN(value) ? '' : (value ?? ''),
          onInput: enter,
        });
    }
  }
  return h(
    'pilot-field',
    {
      class: `${touched ? 'touched' : ''} ${dirty ? 'changed' : ''}`,
      onBlur: leave,
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key === 'Enter') leave(event);
      },
    },
    h('label', { htmlFor: inputId }, label),
    control(),
    pending && h('span', { role: 'status' }, 'Checking…'),
    messages(described['aria-describedby'], issues),
  );
}
