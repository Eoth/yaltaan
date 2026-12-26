// The build reads neither the DOM nor Node. Public declarations use the application's signal through core/async.
interface AbortSignal {
  readonly aborted: boolean;
  readonly reason: unknown;
  throwIfAborted(): void;
}

declare var AbortSignal: {
  readonly prototype: AbortSignal;
  any(signals: AbortSignal[]): AbortSignal;
};
