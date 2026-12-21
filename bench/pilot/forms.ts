// The live forms of the pilot as an Angular application shows them, for the measures of this folder: the form of the
// library (examples/pilot/live.ts), each node read through the Angular bridge, and the form of Signal Forms alone
// (packages/angular/pilot/validators.ts) or on the schema and the rules of the library (bridge.ts). Each field and each
// group or list has a view, what its template reads: the issues and whether it is hidden, and for a field its value,
// whether it is touched, changed and waiting for the server. A view is an Angular `computed`, as a template is a
// consumer of the signals it reads: it renders again when one of them gives another value, and only then. A state the
// application computes by hand (`dirty` and `touched` of the Signal Forms pilot) is a `computed` of the field's
// component, as a component would hold it.
//
// Under Node without a DOM: `@angular/compiler` first, no renderer, no state carried over from a server render. Each
// form in an injector of its own, destroyed with the form. No server: neither form asks anything while the user types.
import '@angular/compiler';

import {
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  RendererFactory2,
  TransferState,
} from '@angular/core';
import type { Signal } from '@angular/core';
import type { FieldState, FieldTree } from '@angular/forms/signals';
import { getTestBed, TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { signalsOf } from '@yaltaan/angular';
import { createForm, type Spec } from '@yaltaan/form';

import { complete, inputsOf } from '../../examples/pilot/interactions.ts';
import { holding, liveSpec } from '../../examples/pilot/live.ts';
import type { PilotPath } from '../../examples/pilot/model.ts';
import { frenchSupplier } from '../../examples/pilot/scenarios.ts';
import { createBridgeForm } from '../../packages/angular/pilot/bridge.ts';
import { fieldAt, trimmed, type CreatePilotForm, type Supplier } from '../../packages/angular/pilot/form.ts';
import { createPilotForm } from '../../packages/angular/pilot/validators.ts';

getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
TestBed.configureTestingModule({
  providers: [
    { provide: RendererFactory2, useValue: null },
    { provide: TransferState, useValue: null },
  ],
});
const environment = TestBed.inject(EnvironmentInjector);

/** The day of the submission of every measure. */
export const TODAY = '2026-10-23';

type Values = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Values =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The French supplier of the scenarios with `count` products, each a copy of its first one under its own key. */
export function supplierWith(count: number): Values {
  const [first] = frenchSupplier.catalogue.products;
  const products = Array.from({ length: count }, (_, index) => ({
    ...first,
    key: `p${index + 1}`,
    reference: `REF-${index + 1}`,
  }));
  return complete({ ...frenchSupplier, catalogue: { ...frenchSupplier.catalogue, products } });
}

/** A form of the pilot opened on values, as the measures drive it. */
export interface Driven {
  enter(path: PilotPath, value: unknown): void;
  leave(path: PilotPath): void;
  /** Touches every field and submits; whether the values are sent. */
  submit(): boolean;
  /** Reads every view, as Angular refreshes the templates after an event: how many views rendered again. */
  render(): number;
  /** Every issue the form holds, `<code> <path>`, sorted: what both forms must agree on. */
  issues(): string[];
  destroy(): void;
}

/** A view of what `reads` give: `read` draws it if one of them changed, and gives the times it was drawn. */
export function viewOf(reads: readonly Signal<unknown>[]): { read(): number } {
  let renders = 0;
  const view = computed(() => {
    for (const read of reads) {
      read();
    }
    renders += 1;
    return renders;
  });
  return { read: () => view() };
}

/** Reads every view: the renders of the call. */
function renderAll(views: readonly { read(): number }[], before: number[]): number {
  let rendered = 0;
  views.forEach((view, index) => {
    const now = view.read();
    rendered += now - (before[index] ?? 0);
    before[index] = now;
  });
  return rendered;
}

const keyOf = (code: string, path: readonly unknown[]): string => `${code} ${JSON.stringify(path)}`;

// The form of the library.

interface Node {
  readonly kind: 'field' | 'group' | 'array';
  readonly path: readonly unknown[];
  readonly raw: { get(): unknown };
  readonly issues: { get(): readonly { readonly code: string; readonly path: readonly unknown[] }[] };
  readonly children?: Readonly<Record<string, Node>>;
  readonly items?: { get(): readonly Node[] };
  set(raw: unknown): void;
  touch(): void;
  submit(): { readonly ok: boolean };
}

const businessKey = (item: Node): string => String((item.raw.get() as { key?: unknown }).key);

/** Opens the form of the library on `values`, every node with its view. */
export function openLibrary(values: Values): Driven {
  const injector = createEnvironmentInjector([], environment);
  const spec: Spec = liveSpec(TODAY);
  const form = createForm(spec) as unknown as Node & { reset(raw: unknown): void };
  form.reset(holding(spec, values));
  const views: { read(): number }[] = [];
  const nodes: [Node, PilotPath][] = [];
  const walk = (node: Node, path: PilotPath): void => {
    nodes.push([node, path]);
    const shown = signalsOf(node as never, { injector }) as unknown as Readonly<Record<string, Signal<unknown>>>;
    const reads = [shown['issues']!, shown['hidden']!];
    if (node.kind === 'field') {
      reads.push(shown['raw']!, shown['touched']!, shown['dirty']!, shown['pending']!);
    }
    views.push(viewOf(reads));
    for (const [name, child] of Object.entries(node.children ?? {})) {
      walk(child, [...path, name]);
    }
    for (const item of node.items?.get() ?? []) {
      walk(item, [...path, { key: businessKey(item) }]);
    }
  };
  walk(form, []);
  // As the fields of Signal Forms are found (`fieldAt`): from one to the next, an item by its business key.
  const nodeAt = (path: PilotPath): Node =>
    path.reduce<Node>(
      (node, segment) =>
        typeof segment === 'object'
          ? node.items!.get().find((item) => businessKey(item) === segment.key)!
          : node.children![segment]!,
      form,
    );
  // An issue names its node by the keys the form gives its items; the scenarios name them by their business key.
  const named = new Map(nodes.map(([node, path]) => [JSON.stringify(node.path), path]));
  const rendered: number[] = [];
  return {
    enter: (path, value) => nodeAt(path).set(value),
    leave: (path) => nodeAt(path).touch(),
    submit: () => form.submit().ok,
    render: () => renderAll(views, rendered),
    issues: () =>
      nodes
        .flatMap(([node]) =>
          node.issues.get().map((issue) => keyOf(issue.code, named.get(JSON.stringify(issue.path)) ?? issue.path)),
        )
        .sort(),
    destroy: () => injector.destroy(),
  };
}

// The forms of Signal Forms.

type Tree = FieldTree<unknown> & { readonly [key: PropertyKey]: Tree };

/**
 * Opens the form of Signal Forms that `create` builds on `values`, every field, group and list with its view; with
 * `own`, a field's view reads Signal Forms' own `dirty` and `touched` in place of those the product requires: what
 * Signal Forms costs by itself, beside what the application writes by hand.
 */
export function openSignalForms(values: Values, create: CreatePilotForm, own = false): Driven {
  const injector = createEnvironmentInjector([], environment);
  const pilot = create(trimmed(values as unknown as Supplier), TODAY, undefined, injector);
  const tree = pilot.tree as unknown as Tree;
  const views: { read(): number }[] = [];
  const states: [FieldState<unknown>, PilotPath][] = [];
  const walk = (at: Tree, value: unknown, path: PilotPath): void => {
    const state = at();
    states.push([state, path]);
    const list = Array.isArray(value) ? value : undefined;
    const field = !isRecord(value) && !list?.some(isRecord);
    const reads: Signal<unknown>[] = [state.errors, state.hidden];
    if (field) {
      const touched = own ? state.touched : computed(() => pilot.touched(state));
      reads.push(state.value, touched, own ? state.dirty : computed(() => pilot.dirty(state, path)), state.pending);
    }
    views.push(viewOf(reads));
    if (isRecord(value)) {
      for (const key of Object.keys(value)) {
        walk(at[key]!, value[key], [...path, key]);
      }
    }
    if (!field) {
      list?.forEach((element: Values, index) => walk(at[index]!, element, [...path, { key: String(element['key']) }]));
    }
  };
  walk(tree, tree().value(), []);
  const at = (path: PilotPath): Tree => fieldAt(tree, tree().value(), path) as Tree;
  const rendered: number[] = [];
  return {
    enter: (path, value) => at(path)().controlValue.set(value),
    leave: (path) => at(path)().markAsTouched(),
    submit: () => pilot.submit(),
    render: () => renderAll(views, rendered),
    issues: () => states.flatMap(([state, path]) => state.errors().map((error) => keyOf(error.kind, path))).sort(),
    destroy: () => injector.destroy(),
  };
}

/** What a user does, again and again, on a form opened on the French supplier with some products. */
export interface Workload {
  readonly name: string;
  readonly products: number;
  /** The `turn`-th time: an even turn changes a value, an odd one sets it back; each leaves another field, once. */
  act(form: Driven, turn: number): void;
}

const CLAIRE = 'claire.durand@atelier-durand.example';
const KARIM = 'karim.benali@atelier-durand.example';

/** How many times a pass plays an action. */
export const TURNS = 20;

/** Every input shown on the French supplier: as many at least as `TURNS`, so that none is left twice in a pass. */
export const LEFT: readonly PilotPath[] = inputsOf(supplierWith(2)).filter(
  ([part, name]) => part !== 'company' || (name !== 'billingAddress' && name !== 'parent'),
);

/** The actions measured, each played on every form. */
export const WORKLOADS: readonly Workload[] = [
  {
    name: 'a letter typed in the legal name',
    products: 2,
    act: (form, turn) =>
      form.enter(['company', 'legalName'], turn % 2 === 0 ? 'Atelier Durand SASx' : 'Atelier Durand SAS'),
  },
  {
    name: 'a letter typed in the legal name, fifty products',
    products: 50,
    act: (form, turn) =>
      form.enter(['company', 'legalName'], turn % 2 === 0 ? 'Atelier Durand SASx' : 'Atelier Durand SAS'),
  },
  {
    name: 'a digit typed in the unit price of one of fifty products',
    products: 50,
    act: (form, turn) =>
      form.enter(['catalogue', 'products', { key: 'p25' }, 'unitPrice'], turn % 2 === 0 ? 12.55 : 12.5),
  },
  {
    name: "a contact's email typed equal to another's",
    products: 2,
    act: (form, turn) => form.enter(['contacts', { key: 'c2' }, 'email'], turn % 2 === 0 ? CLAIRE : KARIM),
  },
  {
    name: 'the billing box unchecked, its sub-form shown',
    products: 2,
    act: (form, turn) => form.enter(['company', 'billingSameAsHeadOffice'], turn % 2 === 1),
  },
  {
    name: 'a field left',
    products: 2,
    act: (form, turn) => form.leave(LEFT[turn % LEFT.length]!),
  },
];

/** The forms measured, by name. */
export const FORMS: Readonly<Record<string, (values: Values) => Driven>> = {
  library: openLibrary,
  'signal-forms': (values) => openSignalForms(values, createPilotForm),
  'signal-forms, own states': (values) => openSignalForms(values, createPilotForm, true),
  'signal-forms, schema and rules': (values) => openSignalForms(values, createBridgeForm),
};
