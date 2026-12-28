// The copy of an array that a patch changes, and where the elements it names by their keys are.
//
// An array of the platform, though putting one element in moves all those after it: this takes microseconds for ten
// thousand of them, where a tree that finds and moves any of them in the logarithm of their number has first to be
// built, whatever the patch, and weighs more than what applies it (ADR 0075).

/** What gives an element its key, and what an array without keys has. */
export type KeyOf = ((element: unknown) => unknown) | undefined;

/** What `find` gives for a key that no element has, and for one that several have. */
export const NONE = -1;
export const SEVERAL = -2;

/** What stands for an element that a key may name. */
interface Row {
  key: unknown;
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

export function holed(elements: readonly unknown[]): boolean {
  for (let index = 0; index < elements.length; index += 1) {
    if (!Object.hasOwn(elements, index)) {
      return true;
    }
  }
  return false;
}

/** A copy of an array, its holes left holes, read by its indexes: a method it has of its own may give anything. */
export function copyOf(elements: readonly unknown[]): unknown[] {
  const copy = Array<unknown>(elements.length);
  for (let index = 0; index < elements.length; index += 1) {
    if (Object.hasOwn(elements, index)) {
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
  readonly #byKey = new Map<unknown, Row[]>();
  /** The rows whose element has changed inside since their key was read. */
  readonly #changed = new Set<Row>();
  /** The one that the last operation entered by its key, which names it still for the next one. */
  #entered: Row | undefined;

  constructor(elements: readonly unknown[], keyOf: KeyOf) {
    this.copy = copyOf(elements);
    this.#keyOf = keyOf;
  }

  /** Reads the key of a row, which it names from now on. */
  #name(row: Row): Row {
    row.key = this.holds(row.at) ? keyIn(this.copy[row.at], this.#keyOf) : undefined;
    if (row.key !== undefined) {
      const same = this.#byKey.get(row.key);
      if (same === undefined) {
        this.#byKey.set(row.key, [row]);
      } else {
        same.push(row);
      }
    }
    return row;
  }

  #forget(row: Row): void {
    const same = this.#byKey.get(row.key);
    same?.splice(same.indexOf(row), 1);
    this.#changed.delete(row);
  }

  #place(row: Row): number {
    if (this.#rows![row.at] !== row) {
      row.at = this.#rows!.indexOf(row);
    }
    return row.at;
  }

  /**
   * The index of the element of this key, `NONE` or `SEVERAL`. An element entered by its key goes by it until an
   * operation goes elsewhere: a key made of two fields is another one between their two changes.
   */
  find(key: unknown): number {
    this.#rows ??= Array.from({ length: this.copy.length }, (_, at) => this.#name({ key: undefined, at }));
    if (this.#entered !== undefined && [this.#entered.key].includes(key)) {
      return this.#place(this.#entered);
    }
    this.#entered = undefined;
    for (const row of this.#changed) {
      this.#place(row);
      this.#forget(row);
      this.#name(row);
    }
    const same = this.#byKey.get(key) ?? [];
    return same.length > 1 ? SEVERAL : same.length === 0 ? NONE : this.#place(same[0]!);
  }

  /** Tells that an operation goes on inside the element at `index`, found by its key if `named`. */
  enter(index: number, named: boolean): void {
    const row = this.#rows?.[index];
    if (row !== undefined) {
      this.#changed.add(row);
      this.#entered = named ? row : undefined;
    }
  }

  /** Whether there is an element at `index`, neither past the end nor a hole. */
  holds(index: number): boolean {
    return Object.hasOwn(this.copy, index);
  }

  get(index: number): unknown {
    return this.copy[index];
  }

  /** Writes at `index` the copy of the element there: the same one. */
  put(index: number, value: unknown): void {
    this.copy[index] = value;
  }

  /** Another element in the place of the one at `index`. */
  replace(index: number, value: unknown): void {
    this.copy[index] = value;
    this.#entered = undefined;
    if (this.#rows !== undefined) {
      this.#forget(this.#rows[index]!);
      this.#rows[index] = this.#name({ key: undefined, at: index });
    }
  }

  insert(index: number, value: unknown): void {
    this.copy.splice(index, 0, value);
    this.#entered = undefined;
    this.#rows?.splice(index, 0, this.#name({ key: undefined, at: index }));
  }

  drop(index: number): void {
    this.copy.splice(index, 1);
    this.#entered = undefined;
    this.#rows?.splice(index, 1).forEach((row) => this.#forget(row));
  }

  move(from: number, to: number): void {
    this.copy.splice(to, 0, ...this.copy.splice(from, 1));
    this.#entered = undefined;
    this.#rows?.splice(to, 0, ...this.#rows.splice(from, 1));
  }
}
