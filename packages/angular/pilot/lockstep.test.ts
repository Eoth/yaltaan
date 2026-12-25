// The forms of the pilot judged by each other: the one built with @yaltaan/form (examples/pilot/live.ts), the one
// written with Angular Signal Forms alone (validators.ts) and the one written with Signal Forms on the schema and the
// rules of the library (bridge.ts). Sequences of actions drawn by fast-check, the user's (enter a
// value, set one back, leave an input, check or clear a box that shows a sub-form, show one to type in it then hide it
// again, add, remove or move a list element, go to a step, Next, Submit, discard) and the server's (an answer to a
// check of the SIREN, of a contact's email or to a submission, a check it fails to answer), are played on every form
// through the same screen and the same server (examples/pilot/replay.ts), which checks the emails of the contacts half
// the time, on every input or, half the time, on those of one step; after the opening and each action, time passes for
// all at once, the pause after which the server is asked or, half the time, less; what the forms show is then
// compared, every category whole, with every issue each holds, shown or not, and the values each holds. A difference
// fails with the actions played up to it, and fast-check's seed.
//
// The scenarios of interactions.ts judge each form by what a reader wrote; this judge finds what no reader thought of,
// as long as the other form gets it right: a mistake every form makes alike is not seen here, and a difference that
// needs a long or rare sequence may take more than one run to be seen; and while a submission waits, the screen holds
// back what the user does, which no form is then judged on. The actions are drawn against what the form of
// the library holds, and every value entered or element added is one a scenario of the pilot holds at that place
// (interactions.ts, scenarios.ts), the keys of an element added made fresh: values no scenario holds, or a key two
// elements share, are not drawn. Nor is a list of choices the input holds already: boxes give a list when one of them
// changes, and a new list of the same choices is another value for the library (`Object.is`), not for the other form.
// A divergence found here is decided in the catalogue and pinned by a written scenario.
//
// The weights of the actions are set so that what a difference needs comes often enough: a form sent (half the values
// entered are those of an application with nothing wrong), the SIREN asked about, and a form otherwise unchanged
// (values set back, detours, discards), which an unsaved sub-form hidden needs.
import '@angular/compiler';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { createEnvironmentInjector, EnvironmentInjector, RendererFactory2, TransferState } from '@angular/core';
import { getTestBed, TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import fc from 'fast-check';

import {
  complete,
  edit,
  inputsOf,
  interactions,
  isInput,
  stepOf,
  type Action,
} from '../../../examples/pilot/interactions.ts';
import { liveEngine } from '../../../examples/pilot/live.ts';
import {
  askingPause,
  fields,
  pathPattern,
  rules,
  steps,
  type PilotPath,
  type Step,
} from '../../../examples/pilot/model.ts';
import { openScreen, passTime, sortedLook, type Screen } from '../../../examples/pilot/replay.ts';
import { scenarios } from '../../../examples/pilot/scenarios.ts';
import { createBridgeForm } from './bridge.ts';
import { signalFormsEngine } from './engine.ts';

getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
// Without a DOM: no renderer, and no state carried over from a server render, which a resource looks for.
TestBed.configureTestingModule({
  providers: [
    { provide: RendererFactory2, useValue: null },
    { provide: TransferState, useValue: null },
  ],
});
const environment = TestBed.inject(EnvironmentInjector);

type Values = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Values =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// What the scenarios of the pilot hold at each place: the values an input may be given, the elements a list may get.

type Pool = Map<string, Map<string, unknown>>;

/** Every value the scenarios hold at each input, and every element at each list, by path pattern, each once. */
const pool: Pool = new Map();
/** The same, held by an application with nothing wrong: the acceptance scenarios without an issue. */
const sound: Pool = new Map();

function keep(into: Pool, pattern: string, value: unknown): void {
  const held = into.get(pattern) ?? new Map<string, unknown>();
  held.set(JSON.stringify(value), value);
  into.set(pattern, held);
}

function gather(into: Pool, values: unknown, pattern = ''): void {
  if (!isRecord(values)) {
    return;
  }
  for (const [name, value] of Object.entries(values)) {
    const child = pattern === '' ? name : `${pattern}.${name}`;
    if (fields[child]?.kind === 'list' && Array.isArray(value)) {
      for (const element of value) {
        keep(into, `${child}[*]`, element);
        gather(into, element, `${child}[*]`);
      }
    } else if (isInput(child)) {
      keep(into, child, value);
    } else if (fields[child]?.kind === 'object') {
      gather(into, value, child);
    }
  }
}

for (const interaction of interactions) {
  gather(pool, interaction.opens);
  for (const move of interaction.moves) {
    if (move.do === 'enter') {
      keep(pool, pathPattern(move.path), move.value);
    } else if (move.do === 'insert') {
      gather(pool, { [pathPattern(move.path)]: [move.value] });
    }
  }
}
for (const scenario of scenarios.filter((each) => each.request !== true)) {
  gather(pool, complete(scenario.values));
  if (scenario.issues.length === 0) {
    gather(sound, complete(scenario.values));
  }
}

/**
 * A value the scenarios hold at `pattern`, numbered `index`: every other one held by an application with nothing
 * wrong, where there is one, so that a form is often sent and the server's answers to a submission get drawn.
 */
const drawn = (pattern: string, index: number): unknown => {
  const from = index % 2 === 0 && sound.has(pattern) ? sound : pool;
  const held = [...from.get(pattern)!.values()];
  return held[Math.floor(index / 2) % held.length];
};

/** `element` with a fresh key in it and in every element of its lists. */
function rekeyed(element: unknown, fresh: () => string): unknown {
  if (Array.isArray(element)) {
    return element.map((each) => rekeyed(each, fresh));
  }
  if (!isRecord(element)) {
    return element;
  }
  return Object.fromEntries(
    Object.entries(element).map(([name, value]) => [name, name === 'key' ? fresh() : rekeyed(value, fresh)]),
  );
}

/** Every list the values hold, by its path, with the number of its elements. */
function listsOf(values: unknown, pattern = '', path: PilotPath = []): [PilotPath, number][] {
  if (!isRecord(values)) {
    return [];
  }
  return Object.entries(values).flatMap(([name, value]): [PilotPath, number][] => {
    const child = pattern === '' ? name : `${pattern}.${name}`;
    const at = [...path, name];
    if (fields[child]?.kind === 'list' && Array.isArray(value)) {
      return [
        [at, value.length],
        ...value.flatMap((element: unknown) =>
          listsOf(element, `${child}[*]`, [...at, { key: String((element as Values)['key']) }]),
        ),
      ];
    }
    return fields[child]?.kind === 'object' ? listsOf(value, child, at) : [];
  });
}

/** Every element of every list the values hold, by its path, with the number of elements of its list. */
function elementsOf(values: unknown): [PilotPath, number][] {
  return listsOf(values).flatMap(([list, length]) => {
    const elements = list.reduce<unknown>((at, segment) => {
      if (typeof segment === 'object') {
        return (at as Values[]).find((element) => element['key'] === segment.key);
      }
      return (at as Values)[segment as string];
    }, values) as Values[];
    return elements.map((element): [PilotPath, number] => [[...list, { key: String(element['key']) }], length]);
  });
}

/**
 * The inputs the server checks while the user types, entered on their own as well: one among the twenty-odd inputs of
 * its step, an entry drawn at random would seldom reach one.
 */
const ASKED_WHILE_TYPING: readonly string[] = ['company.siren', 'contacts[*].email'];

/** The value at `path`, a list element named by its key. */
function valueAt(values: unknown, path: PilotPath): unknown {
  return path.reduce<unknown>((at, segment) => {
    if (typeof segment === 'object') {
      return Array.isArray(at) ? at.find((element) => isRecord(element) && element['key'] === segment.key) : undefined;
    }
    return isRecord(at) ? at[segment as string] : undefined;
  }, values);
}

/** Whether checking or clearing the box at `path` shows or hides inputs: a box saying whether a sub-form is needed. */
function showsInputs(values: unknown, path: PilotPath): boolean {
  const checked = valueAt(values, path);
  return typeof checked === 'boolean' && inputsOf(edit(values, path, !checked)).length !== inputsOf(values).length;
}

/** The inputs shown now that clearing or checking the box at `box` would hide, as JSON paths: those of its sub-form. */
function hiddenBy(values: unknown, box: PilotPath): Set<string> {
  const left = new Set(inputsOf(edit(values, box, valueAt(values, box) !== true)).map((path) => JSON.stringify(path)));
  return new Set(
    inputsOf(values)
      .map((path) => JSON.stringify(path))
      .filter((path) => !left.has(path)),
  );
}

/** The rules the server answers a submission with, each with the place it marks. */
const serverRules = Object.entries(rules).filter(([, rule]) => rule.source === 'server');

// The actions, drawn as numbers and read against what the form of the library holds when each is played.

type Kind =
  | 'enter'
  | 'ask'
  | 'box'
  | 'detour'
  | 'back'
  | 'leave'
  | 'insert'
  | 'remove'
  | 'move'
  | 'go'
  | 'next'
  | 'submit'
  | 'discard'
  | 'answer'
  | 'fail'
  | 'wait';

interface Drawn {
  readonly kind: Kind;
  /** The time that passes after the action, as `LAPSES` numbers it. */
  readonly lapse: number;
  readonly a: number;
  readonly b: number;
  readonly c: number;
}

/** A number that picks among what the form holds: fast-check's bias towards small numbers would pick the first. */
const pick = fc.noBias(fc.nat());

const drawnAction = (kind: Kind): fc.Arbitrary<Drawn> =>
  fc.record({ kind: fc.constant(kind), lapse: pick, a: pick, b: pick, c: pick });

/**
 * The times that may pass after an action: half the time the whole pause, so that the server is asked often enough to
 * answer, otherwise less, down to nothing, the parts adding up to the pause and to a moment before its end.
 */
const LAPSES = [askingPause, askingPause, askingPause, askingPause, askingPause - 1, 1, 200, 0] as const;
const lapseOf = (index: number): number => LAPSES[index % LAPSES.length]!;

const actions = fc.oneof(
  { arbitrary: drawnAction('enter'), weight: 6 },
  { arbitrary: drawnAction('ask'), weight: 3 },
  { arbitrary: drawnAction('box'), weight: 3 },
  { arbitrary: drawnAction('detour'), weight: 3 },
  { arbitrary: drawnAction('back'), weight: 8 },
  { arbitrary: drawnAction('leave'), weight: 4 },
  { arbitrary: drawnAction('insert'), weight: 2 },
  { arbitrary: drawnAction('remove'), weight: 1 },
  { arbitrary: drawnAction('move'), weight: 1 },
  { arbitrary: drawnAction('go'), weight: 3 },
  { arbitrary: drawnAction('next'), weight: 3 },
  { arbitrary: drawnAction('submit'), weight: 4 },
  { arbitrary: drawnAction('discard'), weight: 2 },
  { arbitrary: drawnAction('answer'), weight: 4 },
  { arbitrary: drawnAction('fail'), weight: 1 },
  { arbitrary: drawnAction('wait'), weight: 2 },
);

/** The answer the server gives a submission, numbered `b`: none, or an issue of one of its rules where it marks. */
function submissionAnswer(values: unknown, b: number, c: number): Extract<Action, { do: 'answer' }>['issues'] {
  const which = b % (serverRules.length + 1);
  if (which === 0) {
    return [];
  }
  const [rule, { marks }] = serverRules[which - 1]!;
  const pattern = marks[c % marks.length]!;
  if (!pattern.includes('[*]')) {
    return [{ rule, path: pattern === '' ? [] : pattern.split('.') }];
  }
  // A place inside a list element: an element the values hold, the action none when the list is empty.
  const list = pattern.slice(0, pattern.indexOf('[*]'));
  const elements = elementsOf(values).filter(([path]) => pathPattern(path.slice(0, -1)) === list);
  const element = elements[c % Math.max(1, elements.length)];
  return element === undefined ? [] : [{ rule, path: [...element[0], ...pattern.slice(list.length + 4).split('.')] }];
}

/**
 * The issue the server finds when a check while the user types, of the SIREN or of an email, finds one: on the contact
 * holding that email, or on the first one when none holds it now, as a server names the contact it was asked about.
 */
function checkAnswer(values: unknown, ask: string): Extract<Action, { do: 'answer' }>['issues'] {
  if (ask.startsWith('siren ')) {
    return [{ rule: 'siren-taken', path: ['company', 'siren'] }];
  }
  const contacts = elementsOf(values).filter(([path]) => pathPattern(path) === 'contacts[*]');
  const holder =
    contacts.find(([path]) => `email ${String(valueAt(values, [...path, 'email']))}` === ask) ?? contacts[0];
  return [{ rule: 'contact-email-taken', path: [...(holder?.[0] ?? ['contacts', { key: 'c1' }]), 'email'] }];
}

/** How a sequence is played: every input and list, or those of `step` alone. */
interface Play {
  readonly step: Step | undefined;
  readonly fresh: () => string;
  /** The requests of the server answered or failed already. */
  readonly settled: ReadonlySet<number>;
  /** The box a detour checked or cleared to show its sub-form. */
  box: PilotPath | undefined;
}

/**
 * The parts of a detour, the user who shows a sub-form, types in it and changes their mind: the box that shows it, an
 * input of the sub-form, the box set back. Each is an action of its own, what the forms show compared after each.
 */
type Detour = 'show' | 'type' | 'hide';

/**
 * The action `drawn` stands for, read against the values the form of the library holds and what it shows; `undefined`
 * when nothing stands for it there (no request to answer, no element to move).
 */
function actionOf(
  drawn: Drawn | (Omit<Drawn, 'kind'> & { kind: Detour }),
  screen: Screen,
  play: Play,
): Action | undefined {
  const { step, fresh, settled } = play;
  const values = screen.engine.holds();
  const inStep = (path: PilotPath): boolean => step === undefined || stepOf(path) === step;
  const { a, b, c } = drawn;
  switch (drawn.kind) {
    case 'enter':
    case 'ask':
    case 'box':
    case 'show':
    case 'type':
    case 'back':
    case 'leave': {
      const opening = screen.opening();
      const typed = drawn.kind === 'type' && play.box !== undefined ? hiddenBy(values, play.box) : new Set<string>();
      const inputs = inputsOf(values, step).filter((path) => {
        switch (drawn.kind) {
          case 'ask':
            return ASKED_WHILE_TYPING.includes(pathPattern(path));
          case 'box':
            return showsInputs(values, path);
          case 'show':
            return showsInputs(values, path) && hiddenBy(values, path).size === 0;
          case 'type':
            return typed.has(JSON.stringify(path));
          case 'back':
            return (
              !isDeepStrictEqual(valueAt(values, path), valueAt(opening, path)) && valueAt(opening, path) !== undefined
            );
          default:
            return true;
        }
      });
      const path = inputs[a % Math.max(1, inputs.length)];
      if (path === undefined) {
        return undefined;
      }
      if (drawn.kind === 'show') {
        play.box = path;
      }
      if (drawn.kind === 'box' || drawn.kind === 'show') {
        return { do: 'enter', path, value: valueAt(values, path) !== true };
      }
      if (drawn.kind === 'back') {
        return { do: 'enter', path, value: structuredClone(valueAt(opening, path)) };
      }
      const value = drawnValue(path, b);
      const held = Array.isArray(value) && isDeepStrictEqual(value, valueAt(values, path));
      return drawn.kind === 'leave' || held ? { do: 'leave', path } : { do: 'enter', path, value };
    }
    case 'insert': {
      const lists = listsOf(values).filter(([path]) => inStep(path));
      if (lists.length === 0) {
        return undefined;
      }
      const [path, length] = lists[a % lists.length]!;
      return { do: 'insert', path, index: c % (length + 1), value: rekeyed(drawnValue([...path, 0], b), fresh) };
    }
    case 'remove':
    case 'move': {
      const elements = elementsOf(values).filter(([path]) => inStep(path));
      if (elements.length === 0) {
        return undefined;
      }
      const [path, length] = elements[a % elements.length]!;
      return drawn.kind === 'remove' ? { do: 'remove', path } : { do: 'move', path, index: b % length };
    }
    case 'hide':
      return play.box === undefined
        ? undefined
        : { do: 'enter', path: play.box, value: valueAt(values, play.box) !== true };
    case 'detour':
      return undefined;
    case 'go':
      return { do: 'go', step: steps[a % steps.length]! };
    case 'next':
    case 'submit':
    case 'discard':
    case 'wait':
      return { do: drawn.kind };
    case 'answer':
    case 'fail': {
      // A check while the user types may be answered after the form aborted it, as a server does; a submission only
      // while it waits; the server never fails a submission.
      const requests = screen
        .look()
        .requests.flatMap(({ ask, state }, index) =>
          settled.has(index) ||
          (ask === 'submission'
            ? drawn.kind === 'fail' || state !== 'waiting'
            : state === 'answered' || state === 'failed')
            ? []
            : [{ ask, index }],
        );
      const request = requests[a % Math.max(1, requests.length)];
      if (request === undefined) {
        return undefined;
      }
      if (drawn.kind === 'fail') {
        return { do: 'fail', request: request.index };
      }
      const issues =
        request.ask === 'submission'
          ? submissionAnswer(values, b, c)
          : b % 2 === 0
            ? []
            : checkAnswer(values, request.ask);
      return { do: 'answer', request: request.index, issues };
    }
  }
}

/** A value the scenarios hold at the input of `path`, numbered `b`; a list element when `path` ends in an index. */
function drawnValue(path: PilotPath, b: number): unknown {
  const pattern = typeof path.at(-1) === 'number' ? `${pathPattern(path.slice(0, -1))}[*]` : pathPattern(path);
  return structuredClone(drawn(pattern, b));
}

function described(action: Action): string {
  const { do: kind, ...rest } = action;
  return `${kind} ${JSON.stringify(rest)}`;
}

const keyOf = (issue: { readonly code: string; readonly path: PilotPath }): string =>
  `${issue.code} ${JSON.stringify(issue.path)}`;

/** What a form shows, and every issue it holds: each category as a string, lists in one order. */
function seen(screen: Screen): Readonly<Record<string, string>> {
  return {
    ...sortedLook(screen.look()),
    held: JSON.stringify(screen.engine.issues().map(keyOf).sort()),
  };
}

/** The interactions of the pilot that open on values of their own, each the first of those opening on its values. */
const openings = [...new Map(interactions.toReversed().map((each) => [JSON.stringify(each.opens), each])).values()];

/**
 * Plays `drawn` on every form opened as the opening numbered `opening`, the lapse numbered `opened` then past, on every
 * input and list or, as a user who works on one step, on those of the step numbered `focus` alone; throws at the first
 * difference.
 */
async function lockstep(
  opening: number,
  focus: number | undefined,
  checksEmails: boolean,
  opened: number,
  drawnActions: readonly Drawn[],
): Promise<void> {
  const interaction = openings[opening % openings.length]!;
  const injector = createEnvironmentInjector([], environment);
  const step = focus === undefined ? undefined : steps[focus % steps.length];
  const played: string[] = [
    `opens as "${interaction.name}"${step === undefined ? '' : `, works on the step ${step}`}` +
      (checksEmails ? ', the server checking emails' : '') +
      `, then ${lapseOf(opened)} ms`,
  ];
  const fail = (what: string): never => {
    throw new Error(`${what}\n  after:\n    ${played.join('\n    ')}`);
  };
  const compare = (live: Screen, name: string, angular: Screen): void => {
    const one = seen(live);
    const other = seen(angular);
    const differences = Object.keys(one)
      .filter((category) => one[category] !== other[category])
      .map((category) => `${category}: the form of the library ${one[category]}, ${name} ${other[category]}`);
    if (!isDeepStrictEqual(live.engine.holds(), angular.engine.holds())) {
      differences.push(`the form of the library and ${name} hold different values`);
    }
    if (!isDeepStrictEqual(live.engine.holds(), live.values())) {
      differences.push('the values held differ from the values entered');
    }
    if (differences.length > 0) {
      fail(differences.join('\n'));
    }
  };
  try {
    const live = await openScreen(interaction.opens, interaction.today, liveEngine, { checksEmails });
    const angular = await openScreen(interaction.opens, interaction.today, signalFormsEngine(injector), {
      checksEmails,
    });
    const bridge = await openScreen(
      interaction.opens,
      interaction.today,
      signalFormsEngine(injector, 'product', createBridgeForm),
      { checksEmails },
    );
    const pass = async (ms: number): Promise<void> => {
      await passTime(ms, [live, angular, bridge]);
      compare(live, 'Signal Forms', angular);
      compare(live, 'Signal Forms on the schema and the rules', bridge);
    };
    await pass(lapseOf(opened));
    const settled = new Set<number>();
    let made = 0;
    const fresh = (): string => `n${(made += 1)}`;
    const play: Play = { step, fresh, settled, box: undefined };
    const parts = (each: Drawn): (Drawn | (Omit<Drawn, 'kind'> & { kind: Detour }))[] =>
      each.kind === 'detour' ? (['show', 'type', 'hide'] as const).map((kind) => ({ ...each, kind })) : [each];
    for (const each of drawnActions.flatMap(parts)) {
      if (each.kind === 'show') {
        play.box = undefined;
      }
      const action = actionOf(each, live, play);
      if (action === undefined) {
        continue;
      }
      played.push(`${described(action)}, then ${lapseOf(each.lapse)} ms`);
      if (action.do === 'answer' || action.do === 'fail') {
        settled.add(action.request);
      }
      for (const [name, screen] of [
        ['the form of the library', live],
        ['Signal Forms', angular],
        ['Signal Forms on the schema and the rules', bridge],
      ] as const) {
        try {
          await screen.act(action);
        } catch (error) {
          fail(`${name} throws: ${(error as Error).message}`);
        }
      }
      await pass(lapseOf(each.lapse));
    }
  } finally {
    injector.destroy();
  }
}

test('the scenarios hold a value for every input and an element for every list, which the actions draw from', () => {
  const missing = Object.keys(fields).filter(
    (pattern) =>
      (isInput(pattern) && !pool.has(pattern)) || (fields[pattern]!.kind === 'list' && !pool.has(`${pattern}[*]`)),
  );
  assert.deepEqual(missing, []);
});

test('every form of the pilot shows the same after every action of sequences drawn at random', async () => {
  await fc.assert(
    fc.asyncProperty(
      pick,
      fc.option(pick, { freq: 2, nil: undefined }),
      fc.boolean(),
      pick,
      fc.array(actions, { minLength: 1, maxLength: 40, size: 'max' }),
      lockstep,
    ),
    { numRuns: 250 },
  );
});
