import { createForm, type ArraySpec, type FieldSpec, type Form, type GroupSpec } from '@yaltaan/form';

import { liveSpec } from '../../pilot/live.ts';
import type { PilotOptions, Supplier } from '../application.ts';

// liveSpec builds the descriptions at run time. A set of roles is one field, a list of records has item nodes.
type SpecOf<T> = [T] extends [readonly (infer E extends object)[]]
  ? ArraySpec<GroupSpec<Fields<E>, unknown>, unknown>
  : [T] extends [readonly unknown[]]
    ? FieldSpec
    : [T] extends [object]
      ? GroupSpec<Fields<T>, unknown>
      : FieldSpec;
type Fields<T> = { [K in Extract<keyof T, string>]: SpecOf<T[K]> };
export type SupplierForm = Form<SpecOf<Supplier>>;

interface Controller {
  form: SupplierForm;
  close(): void;
}

export function create({ opens, today, server }: PilotOptions): Controller {
  const form = createForm(liveSpec(today, server)) as unknown as SupplierForm;
  if (opens) form.reset(opens);

  return {
    form,
    // Workaround: the form has no close operation. Invalidate the checks and force the lazy validators to observe it.
    close() {
      form.children.company.children.siren.set('');
      form.children.contacts.set([]);
      form.parsed.get();
    },
  };
}
