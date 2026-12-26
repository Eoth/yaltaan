// States for complete drafts of records and keyed lists. Names use TanStack's indices. A key is data, never
// interpolated into a field name. Only a change of list structure rebuilds the index.
import type { StandardSchemaV1Issue } from '@tanstack/react-form';
import type { PilotPath } from '../pilot/model.ts';
import type { Placed, Server } from '../pilot/replay.ts';

type Errors = Record<string, StandardSchemaV1Issue[]> | undefined;
type Check = {
  value: string;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
  answer?: readonly Placed[];
};
interface Field {
  name: string;
  path: PilotPath;
  initial: unknown;
  touched: boolean;
  check?: Check;
}

// A number the browser cannot read is NaN, distinct from an empty number (null).
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && same(left[key], right[key]))
  );
}
const below = (name: string, root: string): boolean =>
  !root || name === root || name.startsWith(root + '.') || name.startsWith(root + '[');

function cancel(field: Field): void {
  if (field.check) {
    clearTimeout(field.check.timer);
    field.check.controller.abort();
    delete field.check;
  }
}

export function states(
  read: (name: string) => unknown,
  set: (name: string, value: unknown) => void,
  validate: () => void,
  pause: number,
) {
  let opening = read('');
  let submitted = false;
  let answered: readonly Placed[] = [];
  let byPath = new Map<string, Field>();
  const byName = new Map<string, Field>();
  const at = (path: PilotPath) => byPath.get(JSON.stringify(path))!;
  const listeners = new Set<() => void>();
  let version = 0;
  function changed(): void {
    version++;
    for (const listener of listeners) listener();
  }

  const touched = new Set<string>();
  function reveal(field: Field): void {
    touched.add(field.name);
    for (let i = 1; i < field.path.length; i++) touched.add(at(field.path.slice(0, i)).name);
  }

  function index(reset = false): void {
    const next = new Map<string, Field>();
    byName.clear();
    function visit(value: unknown, name: string, path: PilotPath): void {
      const id = JSON.stringify(path);
      const field = byPath.get(id) ?? { name, path, initial: value, touched: false };
      field.name = name;
      if (reset) {
        field.initial = value;
        field.touched = false;
      }
      next.set(id, field);
      byName.set(name, field);
      if (Array.isArray(value)) {
        value.forEach((item: unknown, i) => {
          if (item && typeof item === 'object') {
            visit(item, `${name}[${i}]`, [...path, { key: (item as { key: string }).key }]);
          }
        });
      } else if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
          visit(child, name ? name + '.' + key : key, [...path, key]);
        }
      }
    }
    visit(read(''), '', []);
    for (const [id, field] of byPath) if (!next.has(id)) cancel(field);
    byPath = next;
    touched.clear();
    for (const field of byName.values()) if (field.touched) reveal(field);
  }
  index();

  let local: Placed[] = [];
  const invalid = new Set<string>();
  function validated(...maps: Errors[]): void {
    local = [];
    invalid.clear();
    for (const map of maps) {
      if (!map) continue;
      for (const [name, issues] of Object.entries(map)) {
        invalid.add(name);
        for (const { message, path } of issues) {
          // A choice inside a set of boxes has no field of its own.
          const field = byName.get(name);
          const item = (path ?? []).at(-1) as number;
          const placed = field?.path ?? [...byName.get(name.slice(0, name.lastIndexOf('[')))!.path, item];
          local.push({ code: message, path: placed });
        }
      }
    }
  }

  function check(name: string, ask: Server['email']): void {
    const field = byName.get(name)!;
    const value = read(name) as string;
    if (!ask || !value || invalid.has(name)) {
      cancel(field);
    } else if (field.check?.value !== value) {
      cancel(field);
      const controller = new AbortController();
      const timer = setTimeout(async () => {
        // A failed check is repeated by the server on submission.
        const answer = await ask(value, controller.signal).catch(() => []);
        if (!controller.signal.aborted) {
          field.check!.answer = answer;
          changed();
        }
      }, pause);
      field.check = { value, controller, timer };
    }
  }

  const pending = (field: Field): boolean => !!field.check && !field.check.answer;
  function issues(): Placed[] {
    const all = [...local, ...answered];
    for (const field of byName.values()) if (field.check?.answer) all.push(...field.check.answer);
    return all;
  }

  function touch(roots: readonly string[]): void {
    for (const field of byName.values()) {
      if (roots.some((root) => below(field.name, root))) {
        field.touched = true;
        reveal(field);
      }
    }
    changed();
  }
  function valid(roots: readonly string[]): boolean {
    const includes = (name: string) => roots.some((root) => below(name, root));
    for (const field of byName.values()) if (pending(field) && includes(field.name)) return false;
    return !issues().some((issue) => issue.severity !== 'warning' && includes(nameOf(issue.path)));
  }
  function nameOf(path: PilotPath): string {
    return (at(path) ?? at(path.slice(0, -1))).name;
  }
  function write(name: string, value: unknown, structure = false): void {
    if (Object.is(value, read(name))) return;
    const before = answered.length ? answered.map(({ path }) => read(nameOf(path))) : undefined;
    set(name, value);
    if (structure) index();
    if (before) answered = answered.filter(({ path }, i) => at(path) && same(before[i], read(nameOf(path))));
    validate();
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => version,
    changed,
    validated,
    check,
    issues,
    nameOf,
    touch,
    valid,
    submitted: () => submitted,
    submit() {
      submitted = true;
      touch(['']);
      return valid(['']);
    },
    answer(issues: readonly Placed[]) {
      answered = issues;
      changed();
    },
    write,
    insert(path: PilotPath, index: number, item: unknown) {
      const name = nameOf(path);
      write(name, (read(name) as unknown[]).toSpliced(index, 0, item), true);
    },
    move(path: PilotPath, index?: number) {
      const name = nameOf(path.slice(0, -1));
      const list = read(name) as unknown[];
      const item = read(nameOf(path));
      const from = list.indexOf(item);
      if (from === index) return;
      const left = list.toSpliced(from, 1);
      write(name, index === undefined ? left : left.toSpliced(index, 0, item), true);
    },
    reset(values: unknown) {
      submitted = false;
      answered = [];
      opening = values;
      index(true);
    },
    opening: () => opening,
    unsaved: (shown: (value: unknown) => unknown) => !same(shown(opening), shown(read(''))),
    touchedBelow: (name: string) => touched.has(name),
    field(name: string) {
      const field = byName.get(name)!;
      return {
        path: field.path,
        touched: field.touched,
        dirty: !same(field.initial, read(name)),
        pending: pending(field),
      };
    },
    close() {
      for (const field of byName.values()) cancel(field);
    },
  };
}
