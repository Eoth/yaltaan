import { createElement as h } from 'react';
import { createForm, field, group } from '@yaltaan/form';
import { useField, useNode } from '@yaltaan/react';
import { useInput } from '@yaltaan/react/input';

export function parcel(recipient: string) {
  return createForm(group({ recipient: field(recipient) }));
}

/** Preview the shipping label as the dispatcher edits the address book entry. */
export function ParcelLabel({ order }: { order: ReturnType<typeof parcel> }) {
  const name = useField(order, ['recipient'], (text) => text.trim());
  const changed = useNode(order.dirty);
  const props = useInput(order.children.recipient, { invalid: !name });
  return h('label', null, 'Recipient', h('input', props), h('output', null, name || 'Missing name', changed && ' *'));
}
