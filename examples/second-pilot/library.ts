import { createElement as h, memo, useId, useState } from 'react';
import { array, createForm, field, group, type FieldNode } from '@yaltaan/form';
import { useNode } from '@yaltaan/react';
import { useInput } from '@yaltaan/react/input';
import { anyElement } from '@yaltaan/rules';
import { limit, type Draft, type Unit } from './model.ts';
import { control, page, type Editor, type Field } from './page.ts';
import { rules, shape } from './policy.ts';

const row = group({
  key: field(''),
  unit: field<Unit>('EUR'),
  quantity: field(''),
  receipt: field('', { hidden: { reads: [['lines', anyElement, 'unit']], when: (unit) => unit === 'km' } }),
});

interface Props {
  node: FieldNode<unknown, unknown>;
  name: Field;
  label: string;
  reveal: boolean;
}

const Input = memo(function Input({ node, name, label, reveal }: Props) {
  const id = useId();
  const issues = useNode(node.issues);
  const codes = reveal ? issues.map(({ code }) => code) : [];
  const props = useInput(node, { describedBy: id, invalid: codes.length > 0 });
  return useNode(node.hidden) ? null : control(name, label, props, codes);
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
    input: (i, name, label) => h(Input, { node: at(i).children[name], name, label, reveal }),
    issues: reveal ? list.issues.get().map(({ code }) => code) : [],
    submit() {
      const result = form.submit();
      return result.ok ? result.value : undefined;
    },
  };
}

export const Page = page(useExpenses);
