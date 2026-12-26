import type { Supplier } from './application.ts';
import { inputsOf } from '../pilot/interactions.ts';
import type { Engine, Server } from '../pilot/replay.ts';
import { supplier } from './form.ts';

export function engine(
  opens: Readonly<Record<string, unknown>>,
  today: string,
  server: Server,
): Engine & { close(): void; submit(send?: (data: unknown) => void): boolean } {
  const pilot = supplier(opens as unknown as Supplier, today, server);
  const { state } = pilot;
  return {
    enter: (path, value) => pilot.write(state.nameOf(path), value),
    leave: (path) => state.touch([state.nameOf(path)]),
    insert: pilot.insert,
    remove: (path) => pilot.move(path),
    move: pilot.move,
    touch: (paths) => state.touch(paths.map(state.nameOf)),
    valid: (paths) => state.valid(paths.map(state.nameOf)),
    submit: pilot.submit,
    place: state.answer,
    saved: pilot.saved,
    discard: pilot.discard,
    holds: pilot.values,
    issues: state.issues,
    submitted: state.submitted,
    unsaved: pilot.unsaved,
    fields: () => inputsOf(pilot.values()).map((path) => state.field(state.nameOf(path))),
    settle: () => new Promise((resolve) => setImmediate(resolve)),
    close: pilot.close,
  };
}
