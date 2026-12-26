// A value while a patch changes it. A record or an array is copied the first time an operation enters it and changed in
// place from then on, so that a patch costs what it reads and what is on its way, not their product. The value, and
// those the patch holds, are never changed.
import { blank, Copy, isPlainArray, isRecord, keysOf } from '../object/mask.ts';
import { checkWritablePath, type Path, type PathSegment } from '../path/index.ts';
import { keyIn, List, SEVERAL, type KeyOf } from './list.ts';
import { isIndex, isKeySegment, type Operation, type PatchIssue } from './patch.ts';

/** The copy of a record that a patch changes. */
class Fields {
  readonly copy: Record<PropertyKey, unknown>;

  constructor(record: Readonly<Record<PropertyKey, unknown>>) {
    this.copy = blank(record);
    for (const key of keysOf(record, true)) {
      this.put(key, record[key]);
    }
  }

  holds(key: PropertyKey): boolean {
    return Object.prototype.propertyIsEnumerable.call(this.copy, key);
  }

  get(key: PropertyKey): unknown {
    return this.copy[key];
  }

  put(key: PropertyKey, value: unknown): void {
    Copy.put(this.copy, key, value);
  }
}

/** The index that a segment of a path designates in an array, `NONE` or `SEVERAL`; nothing for one that names none. */
export type Resolve = (list: List, segment: PathSegment) => number | undefined;

/** How the segments of our own paths designate an element: by its index, or by its key. */
export const elementBy =
  (keyOf: KeyOf): Resolve =>
  (list, segment) =>
    isKeySegment(segment) && keyOf !== undefined ? list.find(segment.key) : isIndex(segment) ? segment : undefined;

/** The value as the operations done so far leave it. */
export class Draft {
  /** The value as a field, so that the whole is a place as any other. */
  readonly #root: Fields;
  readonly #keyOf: KeyOf;
  readonly #resolve: Resolve;
  readonly #closed: ((value: unknown) => boolean) | undefined;
  /** The copies made here, by the object that stands in the value. */
  readonly #copies = new Map<unknown, Fields | List>();
  // The place found last: what holds it, its key there, and whether something is there.
  holder!: Fields | List;
  key!: PropertyKey;
  held!: boolean;

  /** `closed` tells the records and the arrays that no path may enter. */
  constructor(value: unknown, resolve: Resolve, keyOf?: KeyOf, closed?: (value: unknown) => boolean) {
    this.#root = new Fields({ value });
    this.#keyOf = keyOf;
    this.#resolve = resolve;
    this.#closed = closed;
  }

  /** The value as it is now. */
  whole(): unknown {
    return this.#root.get('value');
  }

  /** The value at the place found last. */
  value(): unknown {
    return this.holder.get(this.key as never);
  }

  /** The record or the array at the place found last, copied unless it is a copy already. */
  #enter(): Fields | List | undefined {
    const value = this.value();
    let copy = this.#copies.get(value);
    if (copy === undefined) {
      if (this.#closed?.(value)) {
        return undefined;
      }
      if (isRecord(value)) {
        copy = new Fields(value);
      } else if (isPlainArray(value)) {
        copy = new List(value, this.#keyOf);
      } else {
        return undefined;
      }
      this.#copies.set(copy.copy, copy);
      this.holder.put(this.key as never, copy.copy);
    }
    return copy;
  }

  /**
   * Finds the place of a path, where nothing may be if `free`; an issue when there is none. `keys` receives the key or
   * the index that each segment designates, `NONE` for the element that has not the key asked.
   */
  find(path: Path, operation: number, free: boolean, keys?: PropertyKey[]): PatchIssue | undefined {
    const writable = checkWritablePath(path);
    if (!writable.ok) {
      const { params } = writable.error as Extract<PatchIssue, { readonly code: 'path.forbidden_segment' }>;
      return { code: 'path.forbidden_segment', path, params: { ...params, operation } };
    }
    this.holder = this.#root;
    this.key = 'value';
    this.held = true;
    for (let index = 0; index < path.length; index += 1) {
      const segment = path[index]!;
      const inner = this.#enter();
      const key =
        inner instanceof List
          ? this.#resolve(inner, segment)
          : typeof segment === 'string' || typeof segment === 'symbol'
            ? segment
            : undefined;
      if (inner === undefined || key === undefined || key === SEVERAL) {
        const code = key === SEVERAL ? 'diff.conflict' : 'path.not_traversable';
        return { code, path, params: { index, operation } };
      }
      this.holder = inner;
      this.key = key;
      this.held = inner.holds(key as never);
      keys?.push(key);
      if (!this.held && !(free && index === path.length - 1)) {
        return { code: 'path.missing', path, params: { index, operation } };
      }
      if (inner instanceof List && index < path.length - 1) {
        inner.enter(key as number, isKeySegment(segment));
      }
    }
    return undefined;
  }

  /** Does an operation at the place found last, the one of its path; an issue when it cannot be. */
  change(change: Operation, operation: number): PatchIssue | undefined {
    const { path, op } = change;
    const [holder, key, held] = [this.holder, this.key, this.held];
    const stop = (code: 'path.missing' | 'path.not_traversable' | 'diff.conflict'): PatchIssue => {
      return { code, path, params: { index: Math.max(path.length - 1, 0), operation } };
    };
    if (holder instanceof List) {
      return this.#arrange(holder, key as number, held, change, operation, stop);
    }
    if (op === 'move') {
      return stop('path.not_traversable');
    }
    if (op === 'remove') {
      if (holder === this.#root) {
        return stop('path.missing');
      }
      delete holder.copy[key];
      return undefined;
    }
    if (op === 'add' && held) {
      return stop('diff.conflict');
    }
    holder.put(key, change.value);
    return undefined;
  }

  /** The end of an operation in an array: `index` is the one its path designates, if any. */
  #arrange(
    list: List,
    index: number,
    held: boolean,
    change: Operation,
    operation: number,
    stop: (code: 'path.missing' | 'diff.conflict') => PatchIssue,
  ): PatchIssue | undefined {
    const { op, path } = change;
    const segment = path[path.length - 1];
    if (op === 'remove') {
      list.drop(index);
      return undefined;
    }
    if (op === 'move') {
      if (change.to >= list.copy.length) {
        return stop('diff.conflict');
      }
      list.move(index, change.to);
      return undefined;
    }
    const { value } = change;
    const named = isKeySegment(segment);
    // What a path names by a key has this key: whoever reads the path knows which element the patch brings.
    if (named) {
      const key = keyIn(value, this.#keyOf);
      if (key === undefined || ![segment.key].includes(key)) {
        return { code: 'diff.malformed', path: [operation, 'value'] };
      }
    }
    if (op === 'replace') {
      list.replace(index, value);
      return undefined;
    }
    const at = named ? change.at! : index;
    if (at > list.copy.length || (named && held)) {
      return stop(named ? 'diff.conflict' : 'path.missing');
    }
    list.insert(at, value);
    return undefined;
  }

  /** Does one operation; an issue when it cannot be, the draft being then of no use. */
  run(change: Operation, operation: number, keys?: PropertyKey[]): PatchIssue | undefined {
    return this.find(change.path, operation, change.op === 'add', keys) ?? this.change(change, operation);
  }
}
