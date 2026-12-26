// What the package uses of the platform beyond ES2023, which browsers and Node both give: declared for its build alone,
// which reads neither the DOM's library nor Node's. The declarations it emits read the signal of the application's own
// library: src/async/signal.ts.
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

// The native types whose content `equal` reads (src/equal/content.ts), of which it asks the prototype only.
declare var URL: { readonly prototype: object };
declare var URLSearchParams: { readonly prototype: object };
declare var Headers: { readonly prototype: object };
declare var FormData: { readonly prototype: object };
declare var DOMException: { readonly prototype: object; new (message: string, name: string): Error };

declare function setTimeout(run: () => void, ms: number): unknown;
declare function clearTimeout(timer: unknown): void;
declare var performance: { now(): number };
