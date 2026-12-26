// What a native object holds, as a list of values that `equal` compares in its place: the support table of index.ts,
// for the types a comparison meets seldom.

/**
 * What a native object of prototype `prototype` holds; `undefined` for any other object, compared by identity. A type
 * of the web is read through `globalThis`, for a runtime may lack it: no browser gives SharedArrayBuffer to a page that
 * is not isolated from other origins, and a DOM made for tests may miss `Headers`. It is read by the methods and the
 * accessors of its prototype, which throw a TypeError for an object that is not of the type, never by what it carries.
 */
export function contentOf(x: object, prototype: object): readonly unknown[] | undefined {
  const read = (key: string): never => Reflect.get(prototype, key, x) as never;
  switch (prototype) {
    case RegExp.prototype:
      // The accessor `flags` asks the object for each of them: a copy has those it was made with, and carries nothing.
      return [read('source'), new RegExp(x as RegExp).flags];
    case Intl.Locale.prototype:
    case globalThis.URL?.prototype:
    case globalThis.URLSearchParams?.prototype:
      return [prototype.toString.call(x)];
    case Number.prototype:
    case String.prototype:
    case Boolean.prototype:
    case BigInt.prototype:
    case Symbol.prototype:
      return [prototype.valueOf.call(x)];
    case globalThis.Headers?.prototype:
    case globalThis.FormData?.prototype:
      return [...(prototype as Map<unknown, unknown>).entries.call(x as Map<unknown, unknown>)];
    case ArrayBuffer.prototype:
    case globalThis.SharedArrayBuffer?.prototype:
      // One whose bytes were transferred refuses an array over it: it holds none, as an empty one.
      return [read('byteLength') && new Uint8Array(x as ArrayBuffer)];
    case DataView.prototype:
      return [new Uint8Array(read('buffer'), read('byteOffset'), read('byteLength'))];
    case Error.prototype:
    case EvalError.prototype:
    case RangeError.prototype:
    case ReferenceError.prototype:
    case SyntaxError.prototype:
    case TypeError.prototype:
    case URIError.prototype:
    case AggregateError.prototype:
    case globalThis.DOMException?.prototype: {
      const { name, message, cause, errors } = x as Error & { readonly errors?: unknown };
      return [name, message, cause, errors, { ...x }];
    }
  }
  return undefined;
}
