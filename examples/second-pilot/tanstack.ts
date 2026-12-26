import { useEffect, useState, useSyncExternalStore } from 'react';
import { FormApi } from '@tanstack/react-form';
import { refine } from '@yaltaan/rules';
import type { StandardSchema } from '@yaltaan/schema';
import type { Draft } from './model.ts';
import { page, type Editor } from './page.ts';
import { rules, shape } from './policy.ts';

function project({ lines }: Draft) {
  return { lines: lines.map((row) => (row.unit === 'km' ? { ...row, receipt: undefined } : row)) };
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
    write: (i, field, value) => form.setFieldValue(`lines[${i}].${field}`, value),
    issues(i, field) {
      const name = i === undefined ? 'lines' : `lines[${i}].${field}`;
      return errors?.[name]?.map(({ message }) => message) ?? [];
    },
    submit: () => (form.parseValuesWithSchema(visible) ? undefined : project(form.state.values)),
  };
}

export const Page = page(useExpenses);
