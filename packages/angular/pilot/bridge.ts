// The pilot form written with Angular Signal Forms on the schema and the rules of the library (examples/pilot/form.ts),
// read through the bridge: form.ts, its fields checked by the schema whole and by `validateRules`. What the pilot would
// be without @yaltaan/form. Each error is of the kind its issue is coded, as those of the form written by hand.
import { hidden, validateTree, type SchemaPathTree } from '@angular/forms/signals';
import { validateRules } from '@yaltaan/angular';
import type { KeySegment, Path } from '@yaltaan/core/path';
import type { Rule } from '@yaltaan/rules';

import { applicationSchema, pilotRules } from '../../../examples/pilot/form.ts';
import { fieldAt, openPilotForm, started, SUB_FORMS, valueAt, type CreatePilotForm, type Supplier } from './form.ts';

/** The index of the list element a rule names by its key: a search through a list of fifty elements at most. */
function resolveKey({ key }: KeySegment, list: Path, values: unknown): number {
  const elements = valueAt(values, list as readonly string[]) as readonly { readonly key: unknown }[];
  return elements.findIndex((element) => element.key === key);
}

/** Whether `path` is that of a sub-form, or of a field of one. */
const inSubForm = ([first, second]: Path): boolean =>
  first === 'company' && (SUB_FORMS as readonly unknown[]).includes(second);

/** `values` without the sub-forms the user has not started, absent for the schema and the rules: their inputs exist. */
function withoutUnstarted(values: unknown): unknown {
  const read = values as { readonly company?: Readonly<Record<string, unknown>> };
  if (read.company === undefined) {
    return values;
  }
  const left = Object.entries(read.company).filter(([name, value]) => !inSubForm(['company', name]) || started(value));
  return { ...read, company: Object.fromEntries(left) };
}

/** The schema and the rules of the pilot on the day `today` (YYYY-MM-DD), as the validators of the form. */
function schemaAndRules(today: string): (p: SchemaPathTree<Supplier>) => void {
  const rules = pilotRules(today).map((rule): Rule => ({
    ...rule,
    // A sub-form read whole, though the rule reads one field of it: started in another, it is not left out.
    reads: rule.reads.map((path) => (inSubForm(path) ? path.slice(0, 2) : path)),
    check: (values) => rule.check(withoutUnstarted(values)),
  }));
  return (p) => {
    hidden(p.company.billingAddress, { when: ({ valueOf }) => valueOf(p.company.billingSameAsHeadOffice) === true });
    hidden(p.company.parent, { when: ({ valueOf }) => valueOf(p.company.hasParentCompany) !== true });
    // Workaround: `validateStandardSchema` (22.3) makes a resource, even for a schema that answers at once, that keeps
    // in memory a form destroyed with an injector of its own, not one destroyed with its component: the schema is read
    // here, wherever the form is made.
    validateTree(p, ({ value, fieldTree }) => {
      const { issues = [] } = applicationSchema['~standard'].validate(withoutUnstarted(value()));
      return issues.map(({ message, path = [] }) => ({
        kind: message,
        fieldTree: fieldAt(fieldTree, value(), path as readonly (string | number)[]) ?? fieldTree,
      }));
    });
    validateRules(p, rules, { resolveKey });
  };
}

/**
 * Builds the pilot form of Signal Forms on the schema and the rules of the library, on `opens` in `injector`, the rules
 * of `today`, the SIREN asked about through `askSiren`, the email of each contact through `askEmail`.
 */
export const createBridgeForm: CreatePilotForm = (opens, today, ...server) =>
  openPilotForm(opens, schemaAndRules(today), ...server);
