// `getEventListeners` of `node:events` on any engine: the listeners each target holds, written down as they are added
// and removed. The page that loads the tests loads this first, so that no listener is added unseen. Node's own judges
// it (scripts/tests/engine-stand-ins.test.ts).
interface Listening {
  readonly type: string;
  readonly listener: unknown;
  readonly capture: boolean;
}

const held = new WeakMap<object, Listening[]>();
const proto = EventTarget.prototype as unknown as Record<'addEventListener' | 'removeEventListener', Listen>;
type Given = boolean | { readonly capture?: boolean; readonly once?: boolean; readonly signal?: AbortSignal };
type Listen = (this: object, type: string, listener: unknown, options?: Given) => void;
const { addEventListener: add, removeEventListener: remove } = proto;

const captures = (options: Given | undefined): boolean =>
  typeof options === 'object' ? options.capture === true : options === true;

const heldBy = (target: object): Listening[] => {
  const listening = held.get(target) ?? [];
  held.set(target, listening);
  return listening;
};

function forget(target: object, isLeft: (entry: Listening) => boolean): void {
  const listening = heldBy(target);
  const index = listening.findIndex(isLeft);
  if (index !== -1) {
    listening.splice(index, 1);
  }
}

const isFor =
  (type: string, listener: unknown, options: Given | undefined) =>
  (entry: Listening): boolean =>
    entry.type === type && entry.listener === listener && entry.capture === captures(options);

proto.addEventListener = function addEventListener(type, listener, options) {
  const { once = false, signal } = typeof options === 'object' ? options : {};
  // One held already is not added again, whatever the options.
  if (!listener || signal?.aborted === true || heldBy(this).some(isFor(type, listener, options))) {
    add.call(this, type, listener, options);
    return;
  }
  const capture = captures(options);
  const entry: Listening = { type, listener, capture };
  const forgetIt = (): void => forget(this, (each) => each === entry);
  if (once) {
    // Before the listener, which is left before it is called and may stop the event there.
    add.call(this, type, forgetIt, { once, capture });
  }
  add.call(this, type, listener, options);
  heldBy(this).push(entry);
  if (signal !== undefined) {
    add.call(signal, 'abort', forgetIt, { once: true });
  }
};

proto.removeEventListener = function removeEventListener(type, listener, options) {
  remove.call(this, type, listener, options);
  forget(this, isFor(type, listener, options));
};

export function getEventListeners(target: object, type: string): readonly unknown[] {
  return (held.get(target) ?? []).filter((each) => each.type === type).map(({ listener }) => listener);
}
