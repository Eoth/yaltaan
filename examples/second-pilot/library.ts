import { useState } from 'react';
import { array, createForm, field, group } from '@yaltaan/form';
import { useNode } from '@yaltaan/react';
import { anyElement } from '@yaltaan/rules';
import { limit, type Draft, type Unit } from './model.ts';
import { page, type Editor } from './page.ts';
import { rules, shape } from './policy.ts';

const row = group({
  key: field(''),
  unit: field<Unit>('EUR'),
  quantity: field(''),
  receipt: field('', { hidden: { reads: [['lines', anyElement, 'unit']], when: (unit) => unit === 'km' } }),
});

function useExpenses(initial: Draft, reveal: boolean): Editor {
  const [form] = useState(() => {
    const lines = array(row, { identity: ['key'], maxLength: limit, initial: initial.lines });
    return createForm(group({ lines }, { schema: shape, rules }));
  });
  const list = form.children.lines;
  const at = (index: number) => list.items.get()[index]!;
  return {
    values: useNode(form.raw),
    reset: (draft) => form.reset(draft),
    add: (line) => list.insert(list.items.get().length, line),
    remove: (i) => list.remove(at(i)),
    up: (i) => list.move(at(i), i - 1),
    write(i, field, value) {
      const fields = at(i).children;
      if (field === 'unit') fields.unit.set(value as Unit);
      else fields[field].set(value);
    },
    issues(i, field) {
      if (!reveal) return [];
      const node = i === undefined ? list : at(i).children[field!];
      return node.issues.get().map((issue) => issue.code);
    },
    submit() {
      const result = form.submit();
      return result.ok ? result.value : undefined;
    },
  };
}

export const Page = page(useExpenses);
