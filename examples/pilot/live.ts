// The pilot form built with @yaltaan/form, as an application builds it: a node for each field, group and list of the
// values, the schemas of form.ts on the nodes they read, and the rules of the pilot read by the form, which checks each
// one again only once a value it reads changes. The scenarios of scenarios.ts run against it (live.test.ts), as they
// run against the form of the schema and the rules alone (form.test.ts).
//
// A form holds every input of a sub-form, entered or not, where the values the scenarios give leave an empty sub-form
// out. The billing address and the parent company are `optional` groups: left empty, they are absent from what the
// form submits, as from those values, so that a rule finds them blank and their fields are not checked; started, each
// of their fields is read by its own schema. Each is hidden while its box says it is not needed, the billing address
// while it follows the head office, the parent company while there is none: a hidden sub-form is left out of the
// submission, neither checked nor read by a rule, whatever it holds.
//
// Given a server, the form asks it whether it holds the SIREN while the user types, once nothing else is wrong with
// the SIREN and it has stood for a pause, through a validator of the field, and, when the server checks emails,
// whether it holds the email of each contact alike: the interaction scenarios (interactions.ts) play it through the
// engine at the end of this file (`liveEngine`), which drives the form as the screen of replay.ts asks. What the
// server answers a submission with is put on the nodes its paths name (`placeIssues`), a contact named by its business
// key: it follows its node and goes once that node's value changes.
import type { Issue } from '@yaltaan/core/issue';
import type { Path } from '@yaltaan/core/path';
import type { Result } from '@yaltaan/core/result';
import { array, createForm, field, group, placeIssues, type Form, type Spec } from '@yaltaan/form';
import { parse, type Schema } from '@yaltaan/schema';

import { applicationSchema, derivations, parent, pilotRules, serverIssue, type Submission } from './form.ts';
import type { PilotPath } from './model.ts';
import type { Engine, FieldState, Placed, Server } from './replay.ts';
import type { ServerAnswer } from './scenarios.ts';

type AnySchema = Schema<unknown, unknown>;
/** What the fields of a group hold until something is entered, those that hold no text. */
type Empty = Readonly<Record<string, unknown>>;

/** A field read by `schema`, `empty` until something is entered: '' but in a number, `null`, and a box, unchecked. */
const input = (schema?: AnySchema, empty: unknown = ''): Spec => field(empty, schema ? { schema } : {});

/** How long, in milliseconds, a value stands before the server is asked about it. */
const PAUSE_MS = 500;

/** Waits for the pause; throws once `signal` aborted meanwhile, the value replaced or removed: nothing is asked. */
async function pause(signal: AbortSignal): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  signal.throwIfAborted();
}

/** The path of the SIREN, where the server's answer about it goes. */
const SIREN: PilotPath = ['company', 'siren'];

/** The SIREN, read by its schema; asked about to `server` after a pause, once nothing else is wrong with it. */
function sirenInput(server: Server | undefined): Spec {
  const schema = company.siren as AnySchema;
  if (server === undefined) {
    return input(schema);
  }
  return field<unknown>('', {
    schema,
    validate: async (siren, { signal }): Promise<Issue[]> => {
      if (typeof siren !== 'string' || siren === '') {
        return [];
      }
      await pause(signal);
      // A check the server fails to answer holds nothing back: the server checks the SIREN again on submission.
      const answered = await server.siren(siren, signal).catch(() => []);
      return answered.map((issue) => ({ code: issue.code, path: issue.path.slice(SIREN.length) }));
    },
  });
}

/** The length of the path of a contact's email from the root, where the server's answer about it goes. */
const CONTACT_EMAIL_DEPTH = ['contacts', { key: '' }, 'email'].length;

/**
 * The email of a contact, asked about to `server` after a pause, once entered and nothing else is wrong with it, when
 * the server checks emails while the user types: the form drops the question of an email replaced or of a contact
 * removed.
 */
function emailInput(server: Server | undefined): Spec {
  const ask = server?.email;
  if (ask === undefined) {
    return input();
  }
  return field<unknown>('', {
    validate: async (email, { signal }): Promise<Issue[]> => {
      if (typeof email !== 'string' || email === '') {
        return [];
      }
      await pause(signal);
      // A check the server fails to answer holds nothing back: the server checks every email again on submission.
      const answered = await ask(email, signal).catch(() => []);
      return answered.map((issue) => ({ code: issue.code, path: issue.path.slice(CONTACT_EMAIL_DEPTH) }));
    },
  });
}

/** The fields of an object schema, one per entry, each read by its entry, a nested object schema a group of its own. */
function fieldsOf(entries: Readonly<Record<string, unknown>>, empty: Empty = {}): Record<string, Spec> {
  return Object.fromEntries(
    Object.entries(entries).map(([key, entry]) => {
      const nested = (entry as { readonly entries?: Readonly<Record<string, unknown>> }).entries;
      return [key, nested ? group(fieldsOf(nested)) : input(entry as AnySchema, empty[key])];
    }),
  );
}

/** A sub-form the user may leave empty, absent then, and hidden while the box at `box` holds `hiddenWhen`. */
const subForm = (entries: Readonly<Record<string, unknown>>, box: string, hiddenWhen: boolean, empty?: Empty): Spec =>
  group(fieldsOf(entries, empty), {
    optional: true,
    hidden: { reads: [['company', box]], when: (checked) => (checked === true) === hiddenWhen },
  });

/** A group of plain fields, read as a whole by `schema`, an object schema whose issues go to the fields they name. */
function readAsOne(
  schema: AnySchema & { readonly entries: Readonly<Record<string, unknown>> },
  empty: Empty = {},
): Spec {
  const fields = Object.keys(schema.entries).map((key) => [key, input(undefined, empty[key])]);
  return group(Object.fromEntries(fields), { schema });
}

const { entries } = applicationSchema;
const company = entries.company.entries;
const keyed = { identity: ['key'] };

/**
 * The description of the pilot form: what `createForm` builds, the rules of `today` at its root, the SIREN asked about
 * to `server` when there is one, and the email of each contact when that server checks emails.
 */
export function liveSpec(today: string, server?: Server): Spec {
  return group(
    {
      company: group({
        legalName: input(company.legalName),
        country: input(company.country),
        siren: sirenInput(server),
        foreignRegistration: input(company.foreignRegistration),
        vatNumber: input(company.vatNumber),
        legalForm: input(company.legalForm),
        legalFormOther: input(company.legalFormOther),
        foundedOn: input(company.foundedOn),
        headOffice: readAsOne(company.headOffice),
        // Checked when the form opens, as the catalogue says: the billing address follows the head office.
        billingSameAsHeadOffice: field(true, { schema: company.billingSameAsHeadOffice }),
        billingAddress: subForm(company.headOffice.entries, 'billingSameAsHeadOffice', true),
        hasParentCompany: field(false, { schema: company.hasParentCompany }),
        parent: subForm(parent.entries, 'hasParentCompany', false, { ownershipPercent: null }),
      }),
      contacts: array(
        group({
          key: input(),
          firstName: input(),
          lastName: input(),
          email: emailInput(server),
          phone: input(),
          roles: field<unknown>([]),
          primary: field(false),
        }),
        { ...keyed, schema: entries.contacts },
      ),
      bank: readAsOne(entries.bank),
      terms: readAsOne(entries.terms, { depositPercent: null }),
      catalogue: group(
        {
          currency: input(),
          products: array(
            group({
              key: input(),
              reference: input(),
              label: input(),
              category: input(),
              unitPrice: input(undefined, null),
              taxable: field(false),
              vatRate: input(),
              minimumQuantity: input(undefined, null),
              volumeDiscounts: array(
                group({ key: input(), fromQuantity: input(undefined, null), discountPercent: input(undefined, null) }),
                keyed,
              ),
            }),
            keyed,
          ),
        },
        { schema: entries.catalogue },
      ),
      documents: array(
        group({ key: input(), kind: input(), fileName: input(), issuedOn: input(), expiresOn: input() }),
        { ...keyed, schema: entries.documents },
      ),
      declarations: readAsOne(entries.declarations, { accuracy: false, dataProcessing: false }),
    },
    { rules: pilotRules(today) },
  );
}

/**
 * `value` as the form of `spec` holds it: an absent sub-form an empty one, every input of a form existing whether
 * something was entered or not, the rest as it is.
 */
export function holding(spec: Spec, value: unknown): unknown {
  if (spec.kind === 'array') {
    return Array.isArray(value) ? value.map((item: unknown) => holding(spec.element, item)) : value;
  }
  if (spec.kind === 'field' || (value !== undefined && (typeof value !== 'object' || value === null))) {
    return value;
  }
  const given = (value ?? {}) as Readonly<Record<string, unknown>>;
  return Object.fromEntries(
    Object.entries(spec.children).map(([key, child]) => [
      key,
      holding(child, Object.hasOwn(given, key) ? given[key] : undefined),
    ]),
  );
}

/** What the replay reads of a node of the form, whatever its kind. */
export interface LiveNode {
  readonly path: Path;
  readonly key?: unknown;
  readonly raw: { get(): unknown };
  readonly issues: { get(): readonly Issue[] };
  readonly required: { get(): boolean };
  readonly hidden: { get(): boolean };
  readonly disabled: { get(): boolean };
  readonly children?: Readonly<Record<string, LiveNode>>;
  readonly items?: { get(): readonly LiveNode[] };
}

/** The form of the pilot, as the replay drives it. */
export interface LiveForm extends LiveNode {
  readonly graph: Form<Spec>['graph'];
  set(raw: unknown): void;
  submit(): Result<unknown, readonly Issue[]>;
}

/** `path` with each item named by the business key its value holds, as the scenarios name it, not the form's key. */
function byBusinessKey(form: LiveNode, path: Path): Path {
  let node: LiveNode | undefined = form;
  return path.map((segment) => {
    if (node?.items && typeof segment === 'object') {
      const item = node.items.get().find((candidate) => candidate.key === (segment as { key: unknown }).key);
      node = item;
      return item ? { key: (item.raw.get() as { key: unknown }).key } : segment;
    }
    node = typeof segment === 'string' ? node?.children?.[segment] : undefined;
    return segment;
  });
}

/** Every issue placed on a node of the form, its path naming each item by the business key its value holds. */
function issuesOn(form: LiveNode, node: LiveNode = form, into: Issue[] = []): Issue[] {
  for (const issue of node.issues.get()) {
    into.push({ ...issue, path: byBusinessKey(form, issue.path) });
  }
  for (const child of [...Object.values(node.children ?? {}), ...(node.items?.get() ?? [])]) {
    issuesOn(form, child, into);
  }
  return into;
}

/**
 * Submits what the user entered through the form: the legal name trimmed, as its input does when it loses focus, every
 * value written into the form, which shows every issue its schemas and its rules find; the server is asked only when
 * the form reads none, with what the form submits and the values the derivations give from it, and the issue it answers
 * with is put on the node its path names. The issues are those the nodes of the form show.
 */
export function submitLive(
  entered: Readonly<Record<string, unknown>>,
  send: (values: unknown) => ServerAnswer,
  today: string,
): Submission & { readonly form: LiveForm } {
  const spec = liveSpec(today);
  const form = createForm(spec) as unknown as LiveForm;
  form.set(holding(spec, derivations['legal-name-trimmed']!(entered)));
  const read = form.submit();
  if (!read.ok) {
    const raw = form.raw.get() as Readonly<Record<string, unknown>>;
    const values = Object.values(derivations).reduce((current, derive) => derive(current), raw);
    return { form, values, issues: issuesOn(form) };
  }
  // What the form submits, a hidden sub-form `undefined` and an empty optional one absent, is what the server reads.
  const submitted = read.value as Readonly<Record<string, unknown>>;
  const values = Object.values(derivations).reduce((current, derive) => derive(current), submitted);
  const sent = parse(applicationSchema, values);
  if (!sent.ok) {
    throw new Error(`the form accepted what the server reads wrong: ${JSON.stringify(sent.error)}`);
  }
  const answer = send(sent.value);
  if (answer !== 'accepted') {
    placeIssues(form as unknown as Form<Spec>, [serverIssue(answer)]);
  }
  return { form, values, issues: issuesOn(form), sent: sent.value };
}

// The engine of the interaction scenarios: the pilot form, driven as the screen of replay.ts asks, every path naming
// list elements by the business key their value holds.

/** A node of the form, with what the engine drives and reads of it. */
interface DrivenNode extends LiveNode {
  readonly kind: 'field' | 'group' | 'array';
  readonly touched: { get(): boolean };
  readonly dirty: { get(): boolean };
  readonly pending: { get(): boolean };
  readonly parsed: { get(): Result<unknown, readonly Issue[]> };
  readonly children?: Readonly<Record<string, DrivenNode>>;
  readonly items?: { get(): readonly DrivenNode[] };
  set(raw: unknown): void;
  touch(): void;
  insert(index: number, raw?: unknown): DrivenNode;
  remove(item: DrivenNode): boolean;
  move(item: DrivenNode, index: number): boolean;
}

/** The root of the form, with what only the root has. */
interface DrivenForm extends DrivenNode {
  readonly graph: Form<Spec>['graph'];
  readonly submitted: { get(): boolean };
  submit(): Result<unknown, readonly Issue[]>;
  reset(raw?: unknown): void;
}

const businessKey = (item: LiveNode): string => String((item.raw.get() as { key?: unknown }).key);

/** Builds the pilot form on `opens`, the values it opens with, its SIREN and its emails asked about to `server`. */
export function liveEngine(opens: Readonly<Record<string, unknown>>, today: string, server: Server): Engine {
  const spec = liveSpec(today, server);
  const form = createForm(spec) as unknown as DrivenForm;
  form.reset(holding(spec, opens));

  function nodeAt(path: PilotPath): DrivenNode {
    let node: DrivenNode | undefined = form;
    for (const segment of path) {
      node =
        typeof segment === 'object'
          ? node?.items?.get().find((item) => businessKey(item) === segment.key)
          : node?.children?.[segment as string];
    }
    if (node === undefined) {
      throw new Error(`no node at ${JSON.stringify(path)}`);
    }
    return node;
  }

  function walk(visit: (node: DrivenNode, path: PilotPath) => void, node: DrivenNode = form, path: PilotPath = []) {
    visit(node, path);
    for (const [name, child] of Object.entries(node.children ?? {})) {
      walk(visit, child, [...path, name]);
    }
    for (const item of node.items?.get() ?? []) {
      walk(visit, item, [...path, { key: businessKey(item) }]);
    }
  }

  const issues = (): Placed[] => issuesOn(form).map((issue) => ({ code: issue.code, path: issue.path as PilotPath }));

  function fields(): FieldState[] {
    const states: FieldState[] = [];
    walk((node, path) => {
      if (node.kind === 'field') {
        states.push({ path, touched: node.touched.get(), dirty: node.dirty.get(), pending: node.pending.get() });
      }
    });
    return states;
  }

  function listAndItem(path: PilotPath): [DrivenNode, DrivenNode] {
    return [nodeAt(path.slice(0, -1)), nodeAt(path)];
  }

  return {
    enter: (path, value) => nodeAt(path).set(value),
    leave: (path) => nodeAt(path).touch(),
    insert: (path, index, value) => void nodeAt(path).insert(index, value),
    remove: (path) => {
      const [list, item] = listAndItem(path);
      list.remove(item);
    },
    move: (path, index) => {
      const [list, item] = listAndItem(path);
      list.move(item, index);
    },
    touch: (paths) => form.graph.batch(() => paths.forEach((path) => nodeAt(path).touch())),
    valid: (paths) => paths.every((path) => nodeAt(path).parsed.get().ok),
    submit: () => form.submit().ok,
    // The paths the server answers with name each list element by its business key, the key at `identity`.
    place: (answered) => placeIssues(form as unknown as Form<Spec>, answered),
    saved: () => form.reset(form.raw.get()),
    discard: () => form.reset(),
    settle: async () => {
      for (let round = 0; round < 3; round += 1) {
        issues();
        fields();
        form.parsed.get();
        await new Promise((resolve) => setImmediate(resolve));
      }
    },
    holds: () => form.raw.get(),
    issues,
    fields,
    unsaved: () => form.dirty.get(),
    submitted: () => form.submitted.get(),
  };
}
