// The pilot form written with Angular Signal Forms alone (form.ts), driven as the screen of the interaction scenarios
// asks (examples/pilot/replay.ts): every path names a list element by the business key its value holds, every state
// read where Signal Forms keeps it, or where form.ts writes what the product requires that Signal Forms does not give.
// This file is the harness around the application, not part of it: it finds fields by their paths and reads them.
import { ApplicationRef, type EnvironmentInjector } from '@angular/core';
import type { FieldState, FieldTree } from '@angular/forms/signals';

import type { PilotPath } from '../../../examples/pilot/model.ts';
import type { Engine, FieldState as Shown, OpenEngine, Placed } from '../../../examples/pilot/replay.ts';
import { createPilotForm, fieldAt, type PilotForm, type Supplier } from './form.ts';

type Tree = FieldTree<unknown> & { readonly [key: PropertyKey]: Tree };
type Values = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Values =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** How a path names the element at `index` of `list`: by its key when it holds one no other element shares. */
function nameOf(list: readonly unknown[], index: number): PilotPath[number] {
  const key = (list[index] as Values)['key'];
  return typeof key === 'string' &&
    key !== '' &&
    list.filter((each) => isRecord(each) && each['key'] === key).length === 1
    ? { key }
    : index;
}

/** Visits every node at and below `tree`: whether it is a field the user fills, a list of plain values being one. */
function walk(
  visit: (state: FieldState<unknown>, path: PilotPath, field: boolean) => void,
  tree: Tree,
  value: unknown,
  path: PilotPath = [],
): void {
  const list = Array.isArray(value) ? value : undefined;
  visit(tree(), path, !isRecord(value) && !list?.some(isRecord));
  if (isRecord(value)) {
    for (const key of Object.keys(value)) {
      walk(visit, tree[key]!, value[key], [...path, key]);
    }
  }
  list?.forEach((element, index) =>
    walk(visit, tree[index]!, element, [...path, isRecord(element) ? nameOf(list, index) : index]),
  );
}

/** Every issue placed on a field of `pilot`, the warnings of the server at their paths included. */
export function issuesOf(pilot: PilotForm): Placed[] {
  const placed: Placed[] = [];
  walk(
    (state, path) => placed.push(...state.errors().map((error) => ({ code: error.kind, path }))),
    pilot.tree as unknown as Tree,
    pilot.tree().value(),
  );
  return [...placed, ...pilot.warnings().map((warning) => ({ code: warning.code, path: warning.path }))];
}

/**
 * Opens the pilot form of Signal Forms in `injector`, which the caller destroys once the interaction is played. With
 * `states` at `'signal-forms'`, what a field shows of `dirty` and `touched`, and whether changes are unsaved, are read
 * from Signal Forms' own states in place of what form.ts writes by hand: a witness of what those requirements change.
 */
export function signalFormsEngine(
  injector: EnvironmentInjector,
  states: 'product' | 'signal-forms' = 'product',
): OpenEngine {
  const own = states === 'signal-forms';
  return (opens, today, server) => {
    const pilot = createPilotForm(
      opens as unknown as Supplier,
      today,
      (siren, signal) => server.siren(siren, signal),
      injector,
    );
    const { tree } = pilot;
    const application = injector.get(ApplicationRef);
    const values = (): unknown => tree().value();

    function at(path: PilotPath): Tree {
      const field = fieldAt(tree, values(), path);
      if (field === undefined) {
        throw new Error(`no field at ${JSON.stringify(path)}`);
      }
      return field;
    }

    /** Changes the list at `path`, its elements kept as they are, so that Signal Forms follows each by its object. */
    function changeList(path: PilotPath, change: (list: readonly Values[]) => Values[]): void {
      const list = at(path)() as FieldState<Values[]>;
      list.value.set(change(list.value()));
    }

    const engine: Engine = {
      // An input writes its control's value, which raises Signal Forms' `dirty` flag, read by the witness alone.
      enter: (path, value) => at(path)().controlValue.set(value),
      leave: (path) => at(path)().markAsTouched(),
      insert: (path, index, value) => {
        changeList(path, (list) => list.toSpliced(index, 0, value as Values));
        pilot.added(path, value as { key: string });
      },
      remove: (path) => {
        const { key } = path.at(-1) as { readonly key: string };
        changeList(path.slice(0, -1), (list) => list.filter((element) => element['key'] !== key));
      },
      move: (path, index) => {
        const { key } = path.at(-1) as { readonly key: string };
        changeList(path.slice(0, -1), (list) => {
          const item = list.find((element) => element['key'] === key)!;
          return list.filter((element) => element !== item).toSpliced(index, 0, item);
        });
      },
      touch: (paths) => paths.forEach((path) => pilot.touch(at(path))),
      valid: (paths) => paths.every((path) => at(path)().valid()),
      submit: () => pilot.submit(),
      place: (issues) => pilot.answer(issues),
      saved: () => pilot.saved(),
      discard: () => pilot.discard(),
      settle: async () => {
        for (let round = 0; round < 3; round += 1) {
          application.tick();
          await new Promise((resolve) => setImmediate(resolve));
        }
      },
      holds: () => structuredClone(values()),
      issues: () => issuesOf(pilot),
      fields: () => {
        const shown: Shown[] = [];
        walk(
          (state, path, field) => {
            if (field) {
              shown.push({
                path,
                touched: own ? state.touched() : pilot.touched(state),
                dirty: own ? state.dirty() : pilot.dirty(path),
                pending: state.pending(),
              });
            }
          },
          tree as unknown as Tree,
          values(),
        );
        return shown;
      },
      unsaved: () => (own ? tree().dirty() : pilot.unsaved()),
      submitted: () => pilot.submitted(),
    };
    return engine;
  };
}
