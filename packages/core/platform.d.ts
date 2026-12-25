// What `mapConcurrent` uses of the platform beyond ES2023, which browsers and Node both give: declared for the build of
// the package alone, which reads neither the DOM's library nor Node's. The declarations it emits read the signal of the
// application's own library: concurrent.ts.
interface AbortSignal {
  readonly aborted: boolean;
  readonly reason: unknown;
  throwIfAborted(): void;
  addEventListener(type: 'abort', listener: () => void): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

declare var AbortSignal: { readonly prototype: AbortSignal };

interface AbortController {
  readonly signal: AbortSignal;
  abort(reason?: unknown): void;
}

declare var AbortController: new () => AbortController;
