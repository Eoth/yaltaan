// What an application writes with the functions that read and write by a path: paths written in the call, checked along
// themselves and followed to the value; a function of its own that takes one; a path known at run time only. Then the
// same on a model of 20 fields a level over 4 levels, 168,420 paths, too wide for `Path<Wide>` to list.
import { get, remove, set, update } from '@yaltaan/core/object';
import type { FoundAt, Path, ValidPath } from '@yaltaan/core/path';

import type { Model } from '../model.ts';

type Field = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i' | 'j';
type Fields = `${Field}${1 | 2}`;
type Level<Value> = { readonly [Name in Fields]: Value };
export type Wide = Level<Level<Level<Level<string>>>>;

export function city(model: Model): string | undefined {
  const found = get(model, ['customer', 'address', 'city']);
  return found.ok ? found.value : undefined;
}

export function rename(model: Model, line: number, sku: string): Model {
  const renamed = set(model, ['lines', line, 'sku'], sku);
  const counted = update(renamed.ok ? renamed.value : model, ['lines', { key: sku }, 'quantity'], (n) => n + 1, {
    keyOf: (element) => (element as Model['lines'][number]).sku,
  });
  const removed = remove(counted.ok ? counted.value : model, ['children', 0, 'customer', 'email']);
  return removed.ok ? removed.value : model;
}

export function read<T, const P extends Path>(value: T, path: ValidPath<T, P>): FoundAt<T, P> | undefined {
  const found = get(value, path);
  return found.ok ? found.value : undefined;
}

export const zip = (model: Model): string | null | undefined => read(model, ['customer', 'address', 'zip']);
export const anywhere = (model: Model, path: Path): unknown => read(model, path);

export function wide(model: Wide): Wide {
  const text = read(model, ['a1', 'b2', 'c1', 'j2']);
  const written = set(model, ['b1', 'c2', 'd1', 'e2'], text ?? '');
  return written.ok ? written.value : model;
}
