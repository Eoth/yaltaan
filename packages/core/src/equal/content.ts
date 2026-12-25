// What a native object holds, as a list of values that `equal` compares in its place: the support table of index.ts,
// for the types a comparison meets seldom.

/**
 * What a native object of prototype `prototype` holds; `undefined` for any other object, compared by identity. A type
 * of the web is read through `globalThis`, for a runtime may lack it: no browser gives SharedArrayBuffer to a page that
 * is not isolated from other origins, and a DOM made for tests may miss `Headers`.
 */
export function contentOf(x: object, prototype: unknown): readonly unknown[] | undefined {
  switch (prototype) {
    case RegExp.prototype:
    case Intl.Locale.prototype:
    case globalThis.URL?.prototype:
    case globalThis.URLSearchParams?.prototype:
      return [String(x)];
    case Number.prototype:
    case String.prototype:
    case Boolean.prototype:
    case BigInt.prototype:
    case Symbol.prototype:
      return [x.valueOf()];
    case globalThis.Headers?.prototype:
    case globalThis.FormData?.prototype:
      return [...(x as Iterable<unknown>)];
    case ArrayBuffer.prototype:
    case globalThis.SharedArrayBuffer?.prototype:
      return [bytes(x as ArrayBuffer)];
    case DataView.prototype:
      return [bytes((x as DataView).buffer, x as DataView)];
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

// A buffer whose bytes were transferred holds none, and refuses to be read, or that a view of it tells its place.
function bytes(buffer: ArrayBufferLike, view?: DataView): Uint8Array {
  return buffer.byteLength > 0 ? new Uint8Array(buffer, view?.byteOffset, view?.byteLength) : new Uint8Array();
}
