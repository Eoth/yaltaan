// The interaction scenarios of the pilot (interactions.ts), played on the form built with @yaltaan/form (live.ts)
// through the screen and the server of replay.ts, every category of what the form shows compared after each action.
// Beside them: the scenarios name only inputs, lists and rules of the catalogue, open on values where every field is
// given and insert whole elements, so that another engine can play them as they are; the family that plays inputs
// alone reaches every input of the catalogue; and an engine that holds the right values but shows nothing fails each
// scenario on what it shows. A scenario that waits for a change of the form is named below with the ticket that
// brings it, and must fail until then: once it passes, it leaves the list.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { complete, interactions, isInput, ofThePause, type Interaction, type Move } from './interactions.ts';
import { liveEngine } from './live.ts';
import { fields, pathPattern, rules, type PilotPath } from './model.ts';
import { applied, replay, type Engine, type OpenEngine } from './replay.ts';

/** The scenarios that wait for a change of the form, with the ticket that brings it and what fails until then. */
const AWAITING: Readonly<Record<string, readonly [ticket: string, failure: string]>> = {};

for (const interaction of interactions) {
  const waiting = AWAITING[interaction.name];
  test(`interaction on the form: ${interaction.name}`, async () => {
    const wrong = await replay(interaction, liveEngine);
    if (waiting) {
      assert.notDeepEqual(wrong, [], `passes now: take it out of the scenarios awaiting ${waiting[0]}`);
      assert.ok(
        wrong.length === 1 && wrong[0]!.endsWith(waiting[1]),
        `fails for another reason than the one ${waiting[0]} answers: ${wrong.join('; ')}`,
      );
    } else {
      assert.deepEqual(wrong, []);
    }
  });
}

test('the scenarios awaiting a change of the form are scenarios of the pilot', () => {
  const names = new Set(interactions.map((interaction) => interaction.name));
  assert.deepEqual(
    Object.keys(AWAITING).filter((name) => !names.has(name)),
    [],
  );
});

test('interaction names are unique', () => {
  const names = interactions.map((interaction) => interaction.name);
  assert.equal(new Set(names).size, names.length);
});

/** Every path a move names, with what it must name: an input, a list, or an element of a list. */
function namedPaths(move: Move): [PilotPath, 'input' | 'list' | 'element'][] {
  const named: [PilotPath, 'input' | 'list' | 'element'][] = [];
  if (move.do === 'enter' || move.do === 'leave') {
    named.push([move.path, 'input']);
  } else if (move.do === 'insert') {
    named.push([move.path, 'list']);
  } else if (move.do === 'remove' || move.do === 'move') {
    named.push([move.path, 'element']);
  }
  for (const path of [...(move.then?.touched ?? []), ...(move.then?.dirty ?? []), ...(move.then?.pending ?? [])]) {
    named.push([path, 'input']);
  }
  return named;
}

test('every scenario names inputs, lists and elements of the catalogue, and issues of rules marking them', () => {
  for (const interaction of interactions) {
    const moves = [{ do: 'go', step: 'company', then: interaction.opened } as Move, ...interaction.moves];
    for (const move of moves) {
      const where = `${interaction.name}, ${move.do}`;
      for (const [path, kind] of namedPaths(move)) {
        const pattern = pathPattern(path);
        const ok =
          kind === 'input'
            ? isInput(pattern)
            : kind === 'list'
              ? fields[pattern]?.kind === 'list'
              : fields[pattern.slice(0, -'[*]'.length)]?.kind === 'list' && typeof path.at(-1) === 'object';
        assert.ok(ok, `${where}: ${JSON.stringify(path)} is not ${kind === 'input' ? 'an input' : `a ${kind}`}`);
      }
      for (const issue of [...(move.then?.shown ?? []), ...(move.do === 'answer' ? move.issues : [])]) {
        assert.ok(rules[issue.rule]?.marks.includes(pathPattern(issue.path)), `${where}: ${JSON.stringify(issue)}`);
      }
      if (move.do === 'answer') {
        assert.ok(
          move.issues.every((issue) => rules[issue.rule]?.source === 'server'),
          `${where}: the server answers with an issue of the server`,
        );
      }
    }
  }
});

test('every scenario opens on values where every field is given, and inserts whole elements', () => {
  for (const interaction of interactions) {
    assert.ok(isDeepStrictEqual(interaction.opens, complete(interaction.opens)), interaction.name);
    for (const move of interaction.moves) {
      if (move.do === 'insert') {
        const pattern = `${pathPattern(move.path)}[*]`;
        assert.ok(isDeepStrictEqual(move.value, complete(move.value, pattern)), `${interaction.name}: insert`);
      }
    }
  }
});

test('the family that plays inputs alone reaches every input of the catalogue', () => {
  const played = new Set(
    interactions
      .filter((interaction) => interaction.name.startsWith('input alone: '))
      .map((interaction) => pathPattern((interaction.moves[0] as { readonly path: PilotPath }).path)),
  );
  assert.deepEqual(
    Object.keys(fields).filter((pattern) => isInput(pattern) && !played.has(pattern)),
    [],
  );
});

test('a form that asks without waiting for the pause fails every scenario of the pause, and no other', async () => {
  assert.ok(ofThePause.length > 0);
  for (const interaction of interactions) {
    const wrong = await replay(interaction, liveEngine, { asksAtOnce: true });
    if (ofThePause.includes(interaction)) {
      assert.ok(
        wrong.some((line) => line.includes(': requests ')),
        `${interaction.name}: ${wrong.join('; ')}`,
      );
    } else {
      assert.deepEqual(wrong, [], interaction.name);
    }
  }
});

/** An engine that holds the values the actions give and shows nothing: no issue, nothing touched, changed, pending. */
const blind: OpenEngine = (opens) => {
  let values: unknown = opens;
  const opening = opens;
  const engine: Engine = {
    enter: (path, value) => void (values = applied(values, { do: 'enter', path, value })),
    leave: () => undefined,
    insert: (path, index, value) => void (values = applied(values, { do: 'insert', path, index, value })),
    remove: (path) => void (values = applied(values, { do: 'remove', path })),
    move: (path, index) => void (values = applied(values, { do: 'move', path, index })),
    touch: () => undefined,
    valid: () => true,
    submit: () => true,
    place: () => undefined,
    saved: () => undefined,
    discard: () => void (values = opening),
    settle: async () => undefined,
    holds: () => values,
    issues: () => [],
    fields: () => [],
    unsaved: () => false,
    submitted: () => false,
  };
  return engine;
};

test('an engine that holds the right values but shows nothing fails every scenario, on what it shows', async () => {
  for (const interaction of interactions as readonly Interaction[]) {
    const wrong = await replay(interaction, blind);
    assert.notDeepEqual(wrong, [], interaction.name);
    assert.ok(
      wrong.every((line) => !line.includes('values held')),
      `${interaction.name}: ${wrong.find((line) => line.includes('values held'))}`,
    );
  }
});
