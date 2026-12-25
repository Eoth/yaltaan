// The refusals that the functions of the module share.

export function checkFunction(name: string, value: unknown): void {
  if (typeof value !== 'function') {
    throw new TypeError(`${name}: not a function`);
  }
}

export function checkCount(name: string, value: unknown, least: number): void {
  if (!Number.isSafeInteger(value) || (value as number) < least) {
    throw new RangeError(`${name}: ${String(value)}`);
  }
}

/** Refuses an iterator, or what one answers, that is no object: the language does, at each step and at the close. */
export function checkObject(name: string, value: unknown): asserts value is object {
  if (Object(value) !== value) {
    throw new TypeError(`${name}: an iterator gives no object`);
  }
}
