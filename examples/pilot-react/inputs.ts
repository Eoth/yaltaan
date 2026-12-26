import { createElement as h, type KeyboardEvent, type ReactElement, type SyntheticEvent } from 'react';
import type { Kind } from './application.ts';

export type Options = readonly (string | number)[];
type Input = { value: string; validity: { badInput: boolean }; checked: boolean };

export const button = (text: string, onClick: () => void, disabled = false) =>
  h('button', { type: 'button', onClick, disabled }, text);

interface Message {
  readonly code: string;
  readonly severity?: string;
}

/** A warning is shown and blocks nothing: the control beside it stays valid. */
export const blocks = (issues: readonly Message[]): boolean => issues.some(({ severity }) => severity !== 'warning');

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

interface ControlProps {
  'aria-describedby': string | undefined;
  'aria-invalid': boolean;
  required: boolean;
}

export function renderField(
  { label, kind, options, value, inputId, issues, touched, dirty, pending }: Omit<FieldState, 'required'>,
  props: ControlProps,
  read: () => unknown,
  write: (value: unknown) => void,
  leave?: (event: SyntheticEvent) => void,
): ReactElement {
  function offered(): Options {
    const held = [value as string | number].flat();
    return [...new Set([...options, ...held.filter((each) => each !== '')])];
  }

  function control(): ReactElement {
    if (kind === 'choice' || kind === 'rate') {
      return h(
        'select',
        { id: inputId, ...props },
        h('option', { value: '' }),
        offered().map((each) => h('option', { key: each, value: each }, each)),
      );
    }
    if (kind !== 'choices') {
      const type = kind === 'boolean' ? 'checkbox' : kind;
      return h('input', { id: inputId, ...props, type, step: kind === 'number' ? 'any' : undefined });
    }
    const choices = offered();
    const described = { id: inputId, 'aria-describedby': props['aria-describedby'] };
    return h(
      'div',
      { ...described, 'aria-invalid': props['aria-invalid'], role: 'group', 'aria-label': label },
      choices.map((option) =>
        h(
          'label',
          { key: option },
          h('input', {
            type: 'checkbox',
            checked: (value as Options).includes(option),
            onChange: () => write(choices.filter((each) => (read() as Options).includes(each) !== (each === option))),
          }),
          option,
        ),
      ),
    );
  }
  return h(
    'pilot-field',
    {
      class: `${touched ? 'touched' : ''} ${dirty ? 'changed' : ''}`,
      onBlur: leave,
      onKeyDown:
        leave &&
        ((event: KeyboardEvent) => {
          if (event.key === 'Enter') leave(event);
        }),
    },
    h('label', { htmlFor: inputId }, label),
    control(),
    pending && h('span', { role: 'status' }, 'Checking…'),
    messages(inputId + '-issues', issues),
  );
}

export function nativeField(
  state: FieldState,
  read: () => unknown,
  write: (value: unknown) => void,
  leaveField: () => void,
): ReactElement {
  const { kind, value, inputId, issues, required } = state;
  function enter(event: SyntheticEvent): void {
    const { value, validity, checked } = event.target as unknown as Input;
    if (validity.badInput) write(NaN);
    else if (kind === 'boolean') write(checked);
    else if (kind === 'number') write(value === '' ? null : Number(value));
    else if (kind === 'rate') write(value === '' ? '' : Number(value));
    else write(value);
  }
  function leave(event: SyntheticEvent): void {
    const input = event.target as unknown as Input;
    if (input.validity.badInput || Number.isNaN(read())) enter(event);
    leaveField();
  }
  const attrs = { 'aria-describedby': inputId + '-issues', 'aria-invalid': blocks(issues), required };
  const entry =
    kind === 'boolean'
      ? { checked: value === true, onChange: enter }
      : kind === 'rate' || kind === 'choice'
        ? { value, onChange: enter }
        : { value: Number.isNaN(value) ? '' : (value ?? ''), onInput: enter };
  return renderField(state, { ...attrs, ...entry }, read, write, leave);
}
