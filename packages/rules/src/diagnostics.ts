import type { Path, PathSegment } from '@yaltaan/core/path';
import type { ElementSegment, Rule } from './index.ts';

type Evidence = { readonly path: Path; readonly value: unknown };

export type Description =
  | { readonly context: unknown; readonly rule: Rule }
  | { readonly path: Path; readonly cases: ReadonlyMap<unknown, readonly Rule[]> }
  | {
      readonly rules: readonly Rule[];
      readonly path: Path;
      readonly walk: (values: unknown, visit: (item: unknown, segment: number | ElementSegment) => boolean) => boolean;
    };

/**
 * One required field, the leaf rule that requires it, and its inputs. Paths start at the root. Values and contexts
 * are shared with the caller and can contain sensitive data.
 * @since 0.3
 * @stable
 */
export interface Requirement {
  readonly path: Path;
  readonly rule: string;
  readonly values: readonly Evidence[];
  readonly contexts: readonly unknown[];
}

function isIndex(value: PropertyKey): boolean {
  if (typeof value === 'symbol') return false;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n < 4294967295 && String(n) === String(value);
}

function sameSegment(x: PathSegment, y: PathSegment): boolean {
  if (typeof x === 'object') {
    if (typeof y !== 'object') return isIndex(y);
    const a = x.key;
    const b = y.key;
    return a === undefined || b === undefined || a === b || Object.is(a, b);
  }
  if (typeof y === 'object') return isIndex(x);
  return typeof x !== 'symbol' && typeof y !== 'symbol' && String(x) === String(y);
}

// A list declaration also reads the length to bound its walk. Enumerating keys needs the whole object.
export function overlaps(actual: Path, declared: Path, whole = false, offset = 0): boolean {
  const length = actual.length - offset;
  const width = declared.length;
  if (whole && width > length) return false;
  for (let i = 0; i < Math.min(length, width); i++) {
    const x = actual[offset + i]!;
    const y = declared[i]!;
    if (x === y) continue;
    if (x === 'length' && i === length - 1 && typeof y === 'object' && y.key === undefined) return true;
    if (!sameSegment(x, y)) return false;
  }
  return true;
}

/**
 * The first closed walk of distinct named rules, first name repeated at the end, or undefined. A target leads to
 * any other rule reading it, an ancestor or a descendant. Indexes can name keyed elements. A wildcard read includes
 * the length of the list. All cases participate, even mutually exclusive ones. This diagnostic on declarations runs
 * no check and never blocks validation.
 * @pure
 * @sharing none
 * @complexity O(d × d) (d = rules and declared paths, each of its own length), linear space in the number of rules
 * @throws what a getter of the declarations throws, unchanged
 * @since 0.3
 * @stable
 * @example ruleCycle({ forward: ordered(['a'], ['b']), back: ordered(['b'], ['a']) }) // ['forward','back','forward']
 */
export function ruleCycle(named: Readonly<Record<string, Rule>>): readonly string[] | undefined {
  const entries = Object.entries(named).map(([name, { reads, targets }]) => ({ name, reads, targets }));
  const done = new Set<number>();
  const stack: { index: number; next: number }[] = [];
  const active = new Map<number, number>();
  const enter = (index: number): void => {
    active.set(index, stack.length);
    stack.push({ index, next: 0 });
  };
  for (let start = 0; start < entries.length; start++) {
    if (done.has(start)) continue;
    enter(start);
    while (stack.length) {
      const current = stack[stack.length - 1]!;
      if (current.next === entries.length) {
        stack.pop();
        active.delete(current.index);
        done.add(current.index);
        continue;
      }
      const next = current.next++;
      if (next === current.index || done.has(next)) continue;
      const from = entries[current.index]!;
      const to = entries[next]!;
      if (!from.targets.some((target) => to.reads.some((read) => overlaps(target, read)))) continue;
      const back = active.get(next);
      if (back !== undefined) return [...stack.slice(back).map(({ index }) => entries[index]!.name), to.name];
      enter(next);
    }
  }
  return undefined;
}
