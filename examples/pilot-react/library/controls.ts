import { createElement as h, memo, useContext, createContext, useId, type ReactElement, type ReactNode } from 'react';
import { useNode } from '@yaltaan/react';
import { useInput } from '@yaltaan/react/input';
import type { Issue } from '@yaltaan/core/issue';
import type { AnyFieldNode, ArrayNode, ItemOf, RawOf, ReadableFormNode, Spec } from '@yaltaan/form';

import { blocks, button, messages, renderField, type Options } from '../inputs.ts';
import type { Kind } from '../application.ts';

export const Revealed = createContext(false);
const none: readonly Issue[] = [];

function useShown(node: ReadableFormNode, touched: boolean): readonly Issue[] {
  const revealed = useContext(Revealed);
  const issues = useNode(node.issues);
  return revealed || touched ? issues : none;
}

export function trimName(node: AnyFieldNode): void {
  node.set((node.raw.get() as string).trim() as never);
}

const noOptions: Options = [];
interface FieldProps {
  node: AnyFieldNode;
  label: string;
  kind?: Kind;
  options?: Options;
  onLeave?: (node: AnyFieldNode) => void;
}

export const Field = memo(function Field({
  node,
  label,
  kind = 'text',
  options = noOptions,
  onLeave,
}: FieldProps): ReactElement {
  const value = useNode(node.raw);
  const touched = useNode(node.touched);
  const dirty = useNode(node.dirty);
  const pending = useNode(node.pending);
  const issues = useShown(node, touched);
  const inputId = useId();
  const props = useInput(node, {
    describedBy: inputId + '-issues',
    invalid: blocks(issues),
    numeric: kind === 'rate',
  });
  return renderField(
    { label, kind, options, value, inputId, issues, touched, dirty, pending },
    props,
    () => node.raw.get(),
    (value) => node.set(value as never),
    kind === 'choices' ? () => node.touch() : onLeave && (() => onLeave(node)),
  );
});

export function field(node: AnyFieldNode, label: string, kind: Kind = 'text', options = noOptions): ReactElement {
  return h(Field, { node, label, kind, options });
}

interface GroupProps {
  node: ReadableFormNode;
  legend: string;
  children?: ReactNode;
}

function Group({ node, legend, children }: GroupProps): ReactElement {
  const id = useId();
  const issues = useShown(node, useNode(node.touched));
  return h('fieldset', { 'aria-describedby': id }, h('legend', null, legend), messages(id, issues), children);
}

export function group(node: ReadableFormNode, legend: string, ...children: ReactNode[]): ReactElement {
  return h(Group, { node, legend }, ...children);
}

interface ListProps<E extends Spec> {
  node: ArrayNode<E, unknown>;
  label: string;
  blank: Omit<RawOf<E>, 'key'>;
  row(item: ItemOf<E>, index: number): ReactNode[];
}

function List<E extends Spec>({ node, label, blank, row }: ListProps<E>): ReactElement {
  const items = useNode(node.items);
  return group(
    node,
    label,
    items.map((item, i) =>
      h(
        'fieldset',
        { key: item.key },
        h('legend', null, i + 1),
        ...row(item, i),
        button('Move up', () => node.move(item, i - 1), i === 0),
        button('Move down', () => node.move(item, i + 1), i === items.length - 1),
        button('Remove', () => node.remove(item)),
      ),
    ),
    button('Add', () => node.insert(node.items.get().length, { ...blank, key: crypto.randomUUID() } as RawOf<E>)),
  );
}

export function list<E extends Spec>(
  node: ArrayNode<E, unknown>,
  label: string,
  blank: ListProps<E>['blank'],
  row: ListProps<E>['row'],
): ReactElement {
  return h(List<E>, { node, label, blank, row });
}
