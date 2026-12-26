// The copy of an array that a patch changes, and where the elements it names by their keys are.
//
// An array of the platform, though putting one element in moves all those after it: this takes microseconds for ten
// thousand of them, where a tree that finds and moves any of them in the logarithm of their number has first to be
// built, whatever the patch, and weighs more than what applies it (ADR 0075).

/** What gives an element its key, and what an array without keys has. */
export type KeyOf = ((element: unknown) => unknown) | undefined;

/** What `find` gives for a key that no element has, and for one that several have, or have had. */
export const NONE = -1;
export const SEVERAL = -2;

/** What stands for an element that a key may name. */
interface Row {
  /** Read once: what the patch changes inside an element does not change what it is named by. */
  readonly key: unknown;
  /** The index where it was last: it is there still unless an element before it has come, gone or moved. */
  at: number;
}

export function checkKeyOf(keyOf: unknown): void {
  if (keyOf !== undefined && typeof keyOf !== 'function') {
    throw new TypeError(`keyOf: ${String(keyOf)}`);
  }
}

/** The key of an element; `undefined` for none. Neither `null` nor `undefined` has one: `keyOf` may read a field. */
export function keyIn(element: unknown, keyOf: KeyOf): unknown {
  return element === undefined || element === null ? undefined : keyOf?.(element);
}

/** A copy of an array, its holes left holes, read by its indexes: a method it has of its own may give anything. */
export function copyOf(elements: readonly unknown[]): unknown[] {
  const copy = Array<unknown>(elements.length);
  for (let index = 0; index < elements.length; index += 1) {
    if (index in elements) {
      copy[index] = elements[index];
    }
  }
  return copy;
}

export class List {
  readonly copy: unknown[];
  readonly #keyOf: KeyOf;
  /** The rows of the elements in their order, once a key is asked for. */
  #rows: Row[] | undefined;
  /** The rows by their keys, `undefined` for a key that several have had. */
  readonly #byKey = new Map<unknown, Row | undefined>();

  constructor(elements: readonly unknown[], keyOf: KeyOf) {
    this.copy = copyOf(elements);
    this.#keyOf = keyOf;
  }

  /** The row of the element at an index, which its key names from now on. */
  #name(at: number): Row {
    const row = { key: keyIn(this.copy[at], this.#keyOf), at };
    if (row.key !== undefined) {
      this.#byKey.set(row.key, this.#byKey.has(row.key) ? undefined : row);
    }
    return row;
  }

  #forget(row: Row): void {
    if (this.#byKey.get(row.key) === row) {
      this.#byKey.delete(row.key);
    }
  }

  /** The index of the element of this key, `NONE` or `SEVERAL`. */
  find(key: unknown): number {
    this.#rows ??= Array.from(this.copy, (_, at) => this.#name(at));
    const row = this.#byKey.get(key);
    if (row === undefined) {
      return this.#byKey.has(key) ? SEVERAL : NONE;
    }
    if (this.#rows[row.at] !== row) {
      row.at = this.#rows.indexOf(row);
    }
    return row.at;
  }

  /** Whether there is an element at `index`, neither past the end nor a hole. */
  holds(index: number): boolean {
    return index in this.copy;
  }

  get(index: number): unknown {
    return this.copy[index];
  }

  /** Writes at `index` the copy of the element there: the same one, under the same key. */
  put(index: number, value: unknown): void {
    this.copy[index] = value;
  }

  /** Another element in the place of the one at `index`. */
  replace(index: number, value: unknown): void {
    this.copy[index] = value;
    if (this.#rows !== undefined) {
      this.#forget(this.#rows[index]!);
      this.#rows[index] = this.#name(index);
    }
  }

  insert(index: number, value: unknown): void {
    this.copy.splice(index, 0, value);
    this.#rows?.splice(index, 0, this.#name(index));
  }

  drop(index: number): void {
    this.copy.splice(index, 1);
    this.#rows?.splice(index, 1).forEach((row) => this.#forget(row));
  }

  move(from: number, to: number): void {
    this.copy.splice(to, 0, ...this.copy.splice(from, 1));
    this.#rows?.splice(to, 0, ...this.#rows.splice(from, 1));
  }
}
