import { FormApi, type DeepValue, type DeepKeys } from '@tanstack/react-form';
import { refine, requiredPaths } from '@yaltaan/rules';
import type { StandardSchema } from '@yaltaan/schema';

import { applicationSchema, pilotRules } from '../pilot/form.ts';
import { askingPause } from '../pilot/model.ts';
import type { Server } from '../pilot/replay.ts';
import { derive, type Supplier } from './application.ts';
import { states } from './states.ts';

export type Name = DeepKeys<Supplier>;

function shown(values: unknown) {
  const { company, ...rest } = values as Supplier;
  const { billingAddress, parent, ...always } = company;
  return {
    ...rest,
    company: {
      ...always,
      billingAddress: company.billingSameAsHeadOffice ? undefined : billingAddress,
      parent: company.hasParentCompany ? parent : undefined,
    },
  };
}

const started = (value: unknown): boolean =>
  value !== undefined &&
  value !== null &&
  value !== '' &&
  (typeof value !== 'object' || Object.values(value).some(started));

function checked(values: unknown) {
  const visible = shown(values);
  if (!started(visible.company.parent)) visible.company.parent = undefined;
  if (!started(visible.company.billingAddress)) visible.company.billingAddress = undefined;
  return visible;
}

export function supplier(opens: Supplier, today: string, server: Server) {
  const rules = pilotRules(today);
  // A refinement of the full schema would hide every rule while any input failed the schema.
  const projection: StandardSchema<Supplier, unknown> = {
    '~standard': { version: 1, vendor: 'supplier', validate: (value) => ({ value: checked(value) }) },
  };
  const shape: StandardSchema<Supplier, unknown> = {
    '~standard': {
      ...projection['~standard'],
      validate: (value) => applicationSchema['~standard'].validate(checked(value)),
    },
  };
  const relations = refine(projection, rules);
  const form = new FormApi({ defaultValues: opens });
  const unmount = form.mount();
  const values = () => form.state.values;
  const read = (name: string): unknown => (name ? form.getFieldValue(name as Name) : values());
  const state = states(
    read,
    (name, value) =>
      form.setFieldValue(name as Name, value as DeepValue<Supplier, Name>, {
        dontUpdateMeta: true,
        dontValidate: true,
      }),
    validate,
    askingPause,
  );

  function validate(): void {
    // Read each error table once. Copying it into field metadata would update the store once per error.
    state.validated(form.parseValuesWithSchema(shape)?.fields, form.parseValuesWithSchema(relations)?.fields);
    state.check('company.siren', server.siren);
    if (server.email) values().contacts.forEach((_, i) => state.check(`contacts[${i}].email`, server.email));
    state.changed();
  }
  validate();

  function reset(value: Supplier): void {
    form.reset(value);
    state.reset(value);
    validate();
  }
  return {
    state,
    values,
    read,
    write: state.write,
    insert: state.insert,
    move: state.move,
    required: () => requiredPaths(rules, checked(values())),
    unsaved: () => state.unsaved(shown),
    saved: () => reset(values()),
    discard: () => reset(state.opening() as Supplier),
    submit(send?: (data: unknown) => void) {
      const name = values().company.legalName;
      if (name.trim() !== name) state.write('company.legalName', name.trim());
      if (!state.submit()) return false;
      send?.(derive(values()));
      return true;
    },
    close() {
      state.close();
      unmount();
    },
  };
}
export type SupplierForm = ReturnType<typeof supplier>;
