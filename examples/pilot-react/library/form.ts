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
  const page = new AbortController();
  const check =
    (ask: typeof server.siren): typeof server.siren =>
    async (value, run) => {
      const signal = AbortSignal.any([run, page.signal]);
      signal.throwIfAborted();
      return ask.call(server, value, signal);
    };
  const { siren, email } = server;
  const spec = liveSpec(today, { siren: check(siren), ...(email && { email: check(email) }) });
  const form = createForm(spec) as unknown as SupplierForm;
  if (opens) form.reset(opens);
  return { form, close: () => page.abort() };
}
