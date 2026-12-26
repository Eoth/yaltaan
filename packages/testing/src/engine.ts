// What a test asks of the engine that runs it, where engines differ and the specification of the language is silent.

/** The error of a stack that runs out: a `RangeError`, but in Firefox, which has an `InternalError` for it. */
export const isStackOverflow = (error: unknown): boolean =>
  error instanceof RangeError || (error instanceof Error && error.name === 'InternalError');

function readNull(): string {
  try {
    return String((null as unknown as { readonly x: unknown }).x);
  } catch (error) {
    return (error as Error).message;
  }
}

/**
 * Whether the engine is V8 (Node, Deno, Chrome), told by how it words an error: for a test that measures what V8 alone
 * lays out so, such as the bytes of a frame. It is then skipped elsewhere for the reason `no V8 here`, which the
 * matrix of engines checks (scripts/check-engines.ts).
 */
export const isV8: boolean = readNull() === "Cannot read properties of null (reading 'x')";
