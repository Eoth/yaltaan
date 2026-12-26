// What `assertDeclaredReads` hands to a rule: the values, behind views that say what is read of them.

// A plain assignment reaches `defineProperty` too.
function refuseWrite(): never {
  throw new Error('a rule wrote to the values it reads');
}

type Note = (path: readonly PropertyKey[], whole: boolean) => void;
export type Origins = WeakMap<object, { value: object; path: readonly PropertyKey[]; note: Note }>;

// A view of `value` that notes every read: on a blank object, so that a frozen value can still hand out views of what
// it holds, which the invariants of a Proxy refuse on a frozen target. A read gives the same view twice, so that a rule
// comparing what it reads takes the branch it takes on the real values. A Date, a Map or a class instance is handed out
// as it is, its methods needing the real `this`: what it holds is not traced.
export function traced(value: unknown, path: readonly PropertyKey[], note: Note, origins: Origins): unknown {
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const isList = Array.isArray(value);
  const prototype: unknown = Object.getPrototypeOf(value);
  if (!isList && prototype !== Object.prototype && prototype !== null) {
    return value;
  }
  const real = value as Record<PropertyKey, unknown>;
  const views = new Map<PropertyKey, unknown>();
  const viewOf = (key: PropertyKey): unknown => {
    if (!views.has(key)) {
      views.set(key, traced(real[key], [...path, key], note, origins));
    }
    return views.get(key);
  };
  const view = new Proxy(isList ? [] : {}, {
    get: (_, key) => {
      // A method of the array itself, or a symbol such as its iterator, is no data of the values.
      if (isList && key in Array.prototype && !Object.hasOwn(real, key)) {
        return real[key];
      }
      note([...path, key], false);
      return viewOf(key);
    },
    has: (_, key) => {
      note([...path, key], false);
      return key in real;
    },
    getOwnPropertyDescriptor: (_, key) => {
      note([...path, key], false);
      const descriptor = Object.getOwnPropertyDescriptor(real, key);
      if (descriptor === undefined) {
        return undefined;
      }
      // What the invariants of a Proxy accept on the blank object, whose own `length` cannot be configured.
      return isList && key === 'length'
        ? { value: real[key], writable: true, enumerable: false, configurable: false }
        : { value: viewOf(key), writable: true, enumerable: descriptor.enumerable ?? false, configurable: true };
    },
    ownKeys: () => {
      note(path, true);
      return Reflect.ownKeys(real);
    },
    getPrototypeOf: () => prototype as object | null,
    defineProperty: refuseWrite,
    deleteProperty: refuseWrite,
    setPrototypeOf: refuseWrite,
    preventExtensions: refuseWrite,
  });
  origins.set(view, { value, path, note });
  return view;
}
