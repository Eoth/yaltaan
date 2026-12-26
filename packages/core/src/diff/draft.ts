// A value while a patch changes it. A record is copied the first time an operation enters it and changed in place from
// then on, so that a patch costs what it reads and the records on its way, not their product. The value, and those the
// patch holds, are never changed.
import { blank, Copy, isRecord, keysOf } from '../object/mask.ts';
import { checkWritablePath } from '../path/index.ts';
import type { Operation, PatchIssue } from './patch.ts';

type Fields = Record<PropertyKey, unknown>;

/** The value as the operations done so far leave it. */
export class Draft {
  /** The value as a field, so that the whole is a place as any other. */
  readonly root: Fields;
  /** The copies made here, which nothing else holds. */
  readonly #copies = new Set<object>();

  constructor(value: unknown) {
    this.root = { value };
  }

  /** The record at a place of `holder`, copied unless it is a copy already. */
  #enter(holder: Fields, key: PropertyKey, record: Readonly<Fields>): Fields {
    if (this.#copies.has(record)) {
      return record as Fields;
    }
    const copy = blank(record);
    for (const field of keysOf(record, true)) {
      Copy.put(copy, field, record[field]);
    }
    this.#copies.add(copy);
    Copy.put(holder, key, copy);
    return copy;
  }

  /** Does one operation; an issue when it cannot be, the draft being then of no use. */
  run(change: Operation, operation: number): PatchIssue | undefined {
    const { path } = change;
    const writable = checkWritablePath(path);
    if (!writable.ok) {
      const { params } = writable.error as Extract<PatchIssue, { readonly code: 'path.forbidden_segment' }>;
      return { code: 'path.forbidden_segment', path, params: { ...params, operation } };
    }
    const issue = (code: 'path.missing' | 'path.not_traversable' | 'diff.conflict', index: number): PatchIssue => ({
      code,
      path,
      params: { index, operation },
    });
    const last = path.length - 1;
    let holder = this.root;
    let key: PropertyKey = 'value';
    let held = true;
    for (const [index, segment] of path.entries()) {
      const record = holder[key];
      if (!isRecord(record) || (typeof segment !== 'string' && typeof segment !== 'symbol')) {
        return issue('path.not_traversable', index);
      }
      holder = this.#enter(holder, key, record);
      key = segment;
      held = Object.prototype.propertyIsEnumerable.call(holder, key);
      if (!held && (index < last || change.op !== 'add')) {
        return issue('path.missing', index);
      }
    }
    if (change.op === 'remove') {
      if (last < 0) {
        return issue('path.missing', 0);
      }
      delete holder[key];
    } else if (change.op === 'add' && held) {
      return issue('diff.conflict', Math.max(last, 0));
    } else {
      Copy.put(holder, key, change.value);
    }
    return undefined;
  }
}
