import { createElement as h, memo, useEffect, useId, useState, useSyncExternalStore, type SyntheticEvent } from 'react';
import { FormApi } from '@tanstack/react-form';
import { refine } from '@yaltaan/rules';
import type { StandardSchema } from '@yaltaan/schema';
import type { Draft } from './model.ts';
import { control, page, type Editor, type Field } from './page.ts';
import { rules, shape } from './policy.ts';

const distance = (row: Draft['lines'][number]) => row.unit === 'km';

function project({ lines }: Draft) {
  return { lines: lines.map((row) => (distance(row) ? { ...row, receipt: undefined } : row)) };
}

const checks = refine(shape, rules);
const visible: StandardSchema<Draft, unknown> = {
  '~standard': {
    version: 1,
    vendor: 'expenses',
    validate(value) {
      return checks['~standard'].validate(project(value as Draft));
    },
  },
};

type Path = `lines[${number}].${Field}`;
interface Props {
  name: Field;
  label: string;
  path: Path;
  value: string;
  issues: readonly { message: string }[] | undefined;
  write(path: Path, value: string): void;
}

const Input = memo(function Input({ name, label, path, value, issues, write }: Props) {
  const id = useId();
  const codes = issues?.map(({ message }) => message) ?? [];
  const change = (event: SyntheticEvent) => write(path, (event.target as unknown as { value: string }).value);
  const entry = name === 'unit' ? { onChange: change } : { onInput: change };
  const props = { value, ...entry, 'aria-invalid': codes.length > 0, 'aria-describedby': id };
  return control(name, label, props, codes);
});

function useExpenses(initial: Draft, reveal: boolean): Editor {
  const [form] = useState(() => new FormApi({ defaultValues: initial }));
  useEffect(() => form.mount(), [form]);
  const values = useSyncExternalStore(
    (notify) => form.store.subscribe(notify).unsubscribe,
    () => form.state.values,
  );
  const errors = reveal ? form.parseValuesWithSchema(visible)?.fields : undefined;
  return {
    values,
    reset: (draft) => form.reset(draft),
    add: (line) => form.pushFieldValue('lines', line),
    remove: (i) => form.removeFieldValue('lines', i),
    up: (i) => form.moveFieldValues('lines', i, i - 1),
    issues: errors?.['lines']?.map(({ message }) => message) ?? [],
    input(i, name, label) {
      const row = values.lines[i]!;
      if (name === 'receipt' && distance(row)) return null;
      const path = `lines[${i}].${name}` as const;
      return h(Input, { name, label, path, value: row[name], issues: errors?.[path], write: form.setFieldValue });
    },
    submit: () => (form.parseValuesWithSchema(visible) ? undefined : project(form.state.values)),
  };
}

export const Page = page(useExpenses);
