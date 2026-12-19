// The replay of the interaction scenarios (interactions.ts) on a form engine. Two halves: the screen around the form
// and the server, written here once for every engine, and the engine, which builds the pilot form and holds its
// values and states (live.ts for @yaltaan/form; packages/angular/pilot/engine.ts for Angular Signal Forms alone). The
// screen shows one step at a time; Next touches the inputs of its step, checks the step alone and goes on when it
// holds nothing; Submit does nothing while a submission waits for its answer; an issue is shown on a node at or above
// an input touched, or below one, in a step Next checked, or once the form is submitted. The server records each
// request and answers only when a scenario says so, an answer for a request whose signal the form aborted delivered
// all the same: ignoring it is the form's work. The requests one action sends together are numbered in the order of
// what they ask, whatever order the engine sent them in.
//
// Time stands still but for `passTime`: `setTimeout`, which an engine waits with before it asks the server, is the mock
// of node:test from the import of this file on. One clock for every screen, so that two engines driven side by side
// live the same time.
//
// After each action the replay compares what the engine shows with the scenario, every category whole, and the values
// the engine holds with the values the actions give from the ones the form opened with. The screen and its server
// (`openScreen`) stand on their own, so that two engines can be driven side by side by the same actions
// (packages/angular/pilot/lockstep.test.ts).
import { mock } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import {
  closed,
  isInput,
  partsOf,
  stepOf,
  type Action,
  type Interaction,
  type Request,
  type Visible,
} from './interactions.ts';
import { askingPause, pathPattern, rules, steps, type PilotPath, type Segment, type Step } from './model.ts';

mock.timers.enable({ apis: ['setTimeout'] });

/** An issue an engine shows, or the server answers: its code, and its path, list elements named by their key. */
export interface Placed {
  readonly code: string;
  readonly path: PilotPath;
  /** A warning of the server holds nothing back; the replay compares codes and paths alone. */
  readonly severity?: 'warning';
}

/** What an engine shows of a field of the form. */
export interface FieldState {
  readonly path: PilotPath;
  readonly touched: boolean;
  readonly dirty: boolean;
  readonly pending: boolean;
}

/** The server, as an engine asks it while the user types. */
export interface Server {
  /** Whether the server holds this SIREN: its answer, the issues it finds, paths from the root of the values. */
  siren(siren: string, signal: AbortSignal): Promise<readonly Placed[]>;
  /**
   * Whether the server holds this email of a contact for a contact of another supplier, answered as `siren` is; absent
   * from a server that checks no email while the user types.
   */
  readonly email?: (email: string, signal: AbortSignal) => Promise<readonly Placed[]>;
}

/** The pilot form built by an engine, as the screen drives it: every path names list elements by their key. */
export interface Engine {
  enter(path: PilotPath, value: unknown): void;
  leave(path: PilotPath): void;
  insert(path: PilotPath, index: number, value: unknown): void;
  remove(path: PilotPath): void;
  move(path: PilotPath, index: number): void;
  /** Touches every input at or below these nodes, those of a hidden sub-form included, which show it once shown. */
  touch(paths: readonly PilotPath[]): void;
  /** Whether these nodes, and every node below them, hold no issue but warnings, and wait for no answer. */
  valid(paths: readonly PilotPath[]): boolean;
  /** Touches every input, hidden ones included, and marks the form submitted; whether nothing holds it back. */
  submit(): boolean;
  /** Places the issues the server answered a submission with, `undefined` while the engine has no way to. */
  readonly place: ((issues: readonly Placed[]) => void) | undefined;
  /** Makes the values held the ones the form opened with: the server saved them. */
  saved(): void;
  /** Gives back the values the form opened with, nothing touched or submitted. */
  discard(): void;
  /** Returns once every answer received is delivered and nothing is left to compute. */
  settle(): Promise<void>;
  /** The values held, every field of the form. */
  holds(): unknown;
  /** Every issue placed on a node of the form. */
  issues(): readonly Placed[];
  /** Every field of the form. */
  fields(): readonly FieldState[];
  /** Whether any value differs from the one the form opened with. */
  unsaved(): boolean;
  /** Whether the form was submitted since it opened or was discarded or saved. */
  submitted(): boolean;
}

/** Builds the pilot form on `opens`, every field given, the rules of `today`, the server asked through `server`. */
export type OpenEngine = (opens: Readonly<Record<string, unknown>>, today: string, server: Server) => Engine;

interface Asked {
  readonly ask: string;
  readonly deliver: (issues: readonly Placed[]) => void;
  readonly fail: (error: Error) => void;
  state: Request['state'];
}

const codeOf = (rule: string): string => rules[rule]?.code ?? `<no rule ${rule}>`;

/** The issue a rule of the catalogue raises at `path`, a warning where the catalogue says so. */
function placed(rule: string, path: PilotPath): Placed {
  const severity = rules[rule]?.severity;
  return severity === undefined ? { code: codeOf(rule), path } : { code: codeOf(rule), path, severity };
}

function sameSegment(a: Segment, b: Segment): boolean {
  return typeof a === 'object' && typeof b === 'object' ? a.key === b.key : a === b;
}

/** Whether one path is at or below the other. */
function related(a: PilotPath, b: PilotPath): boolean {
  const shorter = a.length <= b.length ? a : b;
  const longer = shorter === a ? b : a;
  return shorter.every((segment, index) => sameSegment(segment, longer[index]!));
}

// The values the actions give: what the engine must hold after each, list elements by their key.

type Values = Readonly<Record<string, unknown>>;

function rewrite(values: unknown, path: PilotPath, change: (value: unknown) => unknown): unknown {
  if (path.length === 0) {
    return change(values);
  }
  const [segment, ...rest] = path as [Segment, ...Segment[]];
  if (typeof segment === 'object') {
    return (values as Values[]).map((element) =>
      element['key'] === segment.key ? rewrite(element, rest, change) : element,
    );
  }
  const object = values as Values;
  return { ...object, [segment]: rewrite(object[segment as string], rest, change) };
}

/** The values `action` gives from `values`: a value entered, a list element added, removed or moved. */
export function applied(values: unknown, action: Action): unknown {
  switch (action.do) {
    case 'enter':
      return rewrite(values, action.path, () => action.value);
    case 'insert':
      return rewrite(values, action.path, (list) => (list as unknown[]).toSpliced(action.index, 0, action.value));
    case 'remove':
    case 'move': {
      const list = action.path.slice(0, -1);
      const { key } = action.path.at(-1) as { readonly key: string };
      return rewrite(values, list, (elements) => {
        const items = elements as Values[];
        const item = items.find((element) => element['key'] === key)!;
        const left = items.filter((element) => element !== item);
        return action.do === 'remove' ? left : left.toSpliced(action.index, 0, item);
      });
    }
    default:
      return values;
  }
}

function describe(action: Action): string {
  const what =
    'path' in action ? action.path : 'step' in action ? action.step : 'request' in action ? action.request : '';
  return `${action.do} ${JSON.stringify(what)}`;
}

const pathsKey = (paths: readonly PilotPath[]): string =>
  JSON.stringify(paths.map((path) => JSON.stringify(path)).sort());
const placedKey = (issues: readonly Placed[]): string =>
  JSON.stringify(issues.map((issue) => `${issue.code} ${JSON.stringify(issue.path)}`).sort());

/** The screen around a form and the server, driving the engine it opened: one action at a time, what it shows. */
export interface Screen {
  /** The engine the screen drives. */
  readonly engine: Engine;
  /** Plays `action`, through the screen's buttons or the server, then settles: no time passes. */
  act(action: Action): Promise<void>;
  /**
   * Waits for the engine to settle, then numbers the requests it sent since the last time in the order of what they
   * ask: the checks an action or a lapse starts together, as two emails no longer shared, go out at once, in whatever
   * order an engine sends them.
   */
  settle(): Promise<void>;
  /** What the form shows: the step on screen, the issues it shows, the states of its inputs, the requests. */
  look(): Visible;
  /** The values the actions give from the ones the form opened with, or was last saved with. */
  values(): unknown;
  /** The values the form opened with, or was last saved with: what `dirty` and `unsaved` compare with. */
  opening(): unknown;
}

/** Lets `ms` milliseconds pass for every screen of `screens`, all there are, then waits for each to settle. */
export async function passTime(ms: number, screens: readonly Screen[]): Promise<void> {
  mock.timers.tick(ms);
  for (const screen of screens) {
    await screen.settle();
  }
}

/**
 * Opens the pilot form the engine `open` builds on `opens`, the rules of `today`, inside the screen and beside the
 * server: every engine is driven by the same screen and the same server, which checks the emails of the contacts
 * while the user types when `checksEmails` says so. An answer or a failure of the server names its request by its
 * number in `look().requests`.
 */
export async function openScreen(
  opens: Readonly<Record<string, unknown>>,
  today: string,
  open: OpenEngine,
  options: { readonly checksEmails?: boolean } = {},
): Promise<Screen> {
  const requests: Asked[] = [];
  /** A request of a check while the user types, `ask` what the server is asked: answered when a scenario says so. */
  const check = (ask: string, signal: AbortSignal): Promise<readonly Placed[]> =>
    new Promise((resolve, reject) => {
      const request: Asked = { ask, deliver: resolve, fail: reject, state: signal.aborted ? 'aborted' : 'waiting' };
      // An abort counts only before the answer: one after it, as an engine may abort every earlier run, is unseen.
      signal.addEventListener('abort', () => {
        if (request.state === 'waiting') {
          request.state = 'aborted';
        }
      });
      requests.push(request);
    });
  const server: Server = {
    siren: (siren, signal) => check(`siren ${siren}`, signal),
    ...(options.checksEmails ? { email: (email: string, signal: AbortSignal) => check(`email ${email}`, signal) } : {}),
  };
  let opening: unknown = opens;
  let values: unknown = opens;
  let step: Step = steps[0];
  const checked = new Set<Step>();
  const engine = open(opens, today, server);
  let numbered = 0;
  async function settle(): Promise<void> {
    await engine.settle();
    const sent = requests.splice(numbered).sort((a, b) => (a.ask < b.ask ? -1 : a.ask > b.ask ? 1 : 0));
    requests.push(...sent);
    numbered = requests.length;
  }
  await settle();

  function look(): Visible {
    const shownFields = engine.fields().filter((field) => isInput(pathPattern(field.path)));
    const touched = shownFields.filter((field) => field.touched).map((field) => field.path);
    const submitted = engine.submitted();
    const shown = engine.issues().filter((issue) => {
      const at = stepOf(issue.path);
      return submitted || (at !== undefined && checked.has(at)) || touched.some((path) => related(path, issue.path));
    });
    return {
      step,
      shown: shown.map((issue) => ({ rule: issue.code, path: issue.path })),
      touched,
      dirty: shownFields.filter((field) => field.dirty).map((field) => field.path),
      unsaved: engine.unsaved(),
      pending: shownFields.filter((field) => field.pending).map((field) => field.path),
      requests: requests.map(({ ask, state }) => ({ ask, state })),
    };
  }

  async function act(action: Action): Promise<void> {
    switch (action.do) {
      // An input gives a value of its own each time, a list of choices a new list: never the one the form opened with.
      case 'enter':
        engine.enter(action.path, structuredClone(action.value));
        break;
      case 'leave':
        engine.leave(action.path);
        break;
      case 'insert':
        engine.insert(action.path, action.index, structuredClone(action.value));
        break;
      case 'remove':
        engine.remove(action.path);
        break;
      case 'move':
        engine.move(action.path, action.index);
        break;
      case 'go':
        step = action.step;
        break;
      case 'next': {
        checked.add(step);
        engine.touch(partsOf(step));
        await engine.settle();
        const at = steps.indexOf(step);
        if (engine.valid(partsOf(step)) && at < steps.length - 1) {
          step = steps[at + 1]!;
        }
        break;
      }
      case 'submit':
        // While a submission waits for its answer, the button does nothing: no engine is asked twice.
        if (requests.some((request) => request.ask === 'submission' && request.state === 'waiting')) {
          break;
        }
        if (engine.submit()) {
          requests.push({ ask: 'submission', deliver: () => undefined, fail: () => undefined, state: 'waiting' });
        }
        break;
      case 'discard':
        engine.discard();
        values = opening;
        step = steps[0];
        checked.clear();
        break;
      case 'answer': {
        const request = requests[action.request];
        if (request === undefined) {
          throw new Error(`no request ${action.request}`);
        }
        if (request.state === 'waiting') {
          request.state = 'answered';
        }
        const issues = action.issues.map((issue) => placed(issue.rule, issue.path));
        if (request.ask !== 'submission') {
          request.deliver(issues);
        } else if (issues.length === 0) {
          engine.saved();
          opening = values;
          checked.clear();
        } else if (engine.place) {
          engine.place(issues);
        } else {
          throw new Error('the engine has no way to place the issues the server answers a submission with');
        }
        break;
      }
      case 'fail': {
        const request = requests[action.request];
        if (request === undefined || request.ask === 'submission') {
          throw new Error(`no check of the server numbered ${action.request}`);
        }
        if (request.state === 'waiting') {
          request.state = 'failed';
        }
        request.fail(new Error('the server could not answer'));
        break;
      }
      case 'wait':
        break;
    }
    values = applied(values, action);
    await settle();
  }

  return { engine, act, settle, look, values: () => values, opening: () => opening };
}

/** What the form shows, each list in one order whatever order the engine lists it in: two looks compare as strings. */
export function sortedLook(seen: Visible): Readonly<Record<keyof Visible, string>> {
  const shown = seen.shown.map((issue) => ({ code: issue.rule, path: issue.path }));
  return {
    step: seen.step,
    shown: placedKey(shown),
    touched: pathsKey(seen.touched),
    dirty: pathsKey(seen.dirty),
    unsaved: String(seen.unsaved),
    pending: pathsKey(seen.pending),
    requests: JSON.stringify(seen.requests),
  };
}

/**
 * Plays `interaction` on the engine `open` builds: what the engine gets wrong after each action, an empty list when it
 * gets nothing wrong. Every engine is driven by the same screen and the same server. With `asksAtOnce`, at least the
 * pause passes before each look, whatever the scenario says: the engine then shows what one that asks the server
 * without waiting would, a witness the scenarios that judge the pause must fail.
 */
export async function replay(
  interaction: Interaction,
  open: OpenEngine,
  options: { readonly asksAtOnce?: boolean } = {},
): Promise<string[]> {
  const wrong: string[] = [];
  const lapse = (ms = askingPause): Promise<void> =>
    passTime(options.asksAtOnce ? Math.max(ms, askingPause) : ms, [screen]);
  let expected: Visible = { ...closed, ...interaction.opened };
  let screen: Screen;
  try {
    screen = await openScreen(interaction.opens, interaction.today, open, {
      checksEmails: interaction.checksEmails === true,
    });
    await lapse(interaction.lapse);
  } catch (error) {
    return [`opening: ${(error as Error).message}`];
  }

  function compare(where: string): void {
    const seen = screen.look();
    if (seen.step !== expected.step) {
      wrong.push(`${where}: step ${seen.step}, expected ${expected.step}`);
    }
    const shown = seen.shown.map((issue) => ({ code: issue.rule, path: issue.path }));
    const shownExpected = expected.shown.map((issue) => ({ code: codeOf(issue.rule), path: issue.path }));
    if (placedKey(shown) !== placedKey(shownExpected)) {
      wrong.push(`${where}: shown ${placedKey(shown)}, expected ${placedKey(shownExpected)}`);
    }
    for (const category of ['touched', 'dirty', 'pending'] as const) {
      if (pathsKey(seen[category]) !== pathsKey(expected[category])) {
        wrong.push(`${where}: ${category} ${pathsKey(seen[category])}, expected ${pathsKey(expected[category])}`);
      }
    }
    if (seen.unsaved !== expected.unsaved) {
      wrong.push(`${where}: unsaved ${String(seen.unsaved)}, expected ${String(expected.unsaved)}`);
    }
    if (JSON.stringify(seen.requests) !== JSON.stringify(expected.requests)) {
      wrong.push(`${where}: requests ${JSON.stringify(seen.requests)}, expected ${JSON.stringify(expected.requests)}`);
    }
    if (!isDeepStrictEqual(screen.engine.holds(), screen.values())) {
      wrong.push(`${where}: the values held differ from the values entered`);
    }
  }

  compare('opened');
  for (const [index, move] of interaction.moves.entries()) {
    const where = `move ${index} (${describe(move)})`;
    try {
      await screen.act(move);
      await lapse(move.lapse);
    } catch (error) {
      wrong.push(`${where}: ${(error as Error).message}`);
      return wrong;
    }
    expected = { ...expected, ...move.then };
    compare(where);
  }
  return wrong;
}
