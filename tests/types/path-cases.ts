// The cases that the types of a path are judged on (tests/types/paths.ts): a table that crosses every kind of container
// with every kind of segment, and models and paths drawn at random, several segments deep.
import { fc } from '@yaltaan/testing';

import {
  follow,
  leaf,
  literal,
  NEVER,
  object,
  TAG,
  union,
  UNKNOWN,
  type Case,
  type Field,
  type IndexKey,
  type Part,
  type PathShape,
  type Segment,
  type Shape,
} from './paths.ts';

const STRING = leaf('string');
const NUMBER = leaf('number');
const NULL = leaf('null');
const UNDEFINED = leaf('undefined');
const optional = (name: Field['name'], shape: Shape): Field => ({ name, shape, optional: true });
const record = (...index: readonly (readonly [IndexKey, Shape])[]): Shape => ({ kind: 'object', fields: [], index });
const list = (element: Shape): Shape => ({ kind: 'array', element });
const tuple = (elements: readonly Shape[], rest?: Shape, after?: readonly Shape[]): Shape => ({
  kind: 'tuple',
  elements: elements.map((shape) => ({ shape })),
  ...(rest && { rest }),
  ...(after && { after }),
});

/** Each kind of container, holding a number and a text where it holds two things, so that a place mistaken shows. */
export const CONTAINERS: Readonly<Record<string, Shape>> = {
  object: object({ name: 'a', shape: NUMBER }, { name: 'b', shape: STRING }),
  'optional field': object(optional('a', NUMBER), { name: 'b', shape: STRING }),
  'optional field that may hold undefined': object(optional('a', union(NUMBER, UNDEFINED)), {
    name: 'b',
    shape: STRING,
  }),
  'readonly field': object({ name: 'a', shape: NUMBER, readonly: true }, { name: 'b', shape: STRING }),
  'field that holds never': object(optional('a', NEVER), { name: 'b', shape: STRING }),
  'numeric field': object({ name: 1, shape: NUMBER }, { name: 'b', shape: STRING }),
  'symbol field': object({ name: TAG, shape: NUMBER }, { name: 'b', shape: STRING }),
  'field typed unknown': object({ name: 'a', shape: UNKNOWN }, { name: 'b', shape: STRING }),
  'field typed any': object({ name: 'a', shape: { kind: 'any' } }, { name: 'b', shape: STRING }),
  'union of objects': union(
    object({ name: 'a', shape: NUMBER }),
    object({ name: 'a', shape: STRING }, { name: 'b', shape: STRING }),
  ),
  'union told by a field': union(
    object({ name: 'a', shape: literal('x') }, { name: 'b', shape: NUMBER }),
    object({ name: 'a', shape: literal('y') }, { name: 'b', shape: STRING }),
  ),
  'union with null and undefined': union(object({ name: 'a', shape: NUMBER }), NULL, UNDEFINED),
  'union with a text': union(object({ name: 'a', shape: NUMBER }), STRING),
  'union with an array': union(object({ name: 'a', shape: NUMBER }), list(STRING)),
  'union with a record': union(object({ name: 'a', shape: NUMBER }), record(['string', STRING])),
  'record of strings': record(['string', NUMBER]),
  'record of numbers': record(['number', STRING]),
  'record of symbols': record(['symbol', NUMBER]),
  'record of a pattern': record(['`x-${string}`', NUMBER]),
  'record of strings with fields': {
    kind: 'object',
    fields: [
      { name: 'a', shape: NUMBER },
      { name: 1, shape: literal(1) },
    ],
    index: [['string', union(NUMBER, STRING)]],
  },
  array: list(NUMBER),
  'readonly array': { kind: 'array', element: NUMBER, readonly: true },
  'array of objects': list(object({ name: 'a', shape: NUMBER })),
  'array of never': list(NEVER),
  tuple: tuple([NUMBER, STRING]),
  'readonly tuple': { kind: 'tuple', elements: [{ shape: NUMBER }, { shape: STRING }], readonly: true },
  'tuple of one type': tuple([NUMBER, NUMBER]),
  'tuple with an optional element': { kind: 'tuple', elements: [{ shape: NUMBER }, { shape: STRING, optional: true }] },
  'tuple with a rest': tuple([NUMBER], STRING),
  'tuple with elements after its rest': tuple([NUMBER], STRING, [literal('z')]),
  'tuple of objects': tuple([object({ name: 'a', shape: NUMBER }), object({ name: 'a', shape: NUMBER })]),
  'tuple of larger objects': tuple([
    object({ name: 'a', shape: NUMBER }, { name: 'b', shape: NUMBER }),
    object({ name: 'a', shape: NUMBER }),
  ]),
  'tuple of objects, one optional': {
    kind: 'tuple',
    elements: [
      { shape: object({ name: 'a', shape: NUMBER }) },
      { shape: object(optional('a', NUMBER)), optional: true },
    ],
  },
  'tuple of objects with elements after its rest': tuple([], object({ name: 'a', shape: NUMBER }), [NULL]),
  'fields of different objects': object(
    optional('a', object({ name: 'a', shape: NUMBER })),
    optional('b', object({ name: 'a', shape: NUMBER }, { name: 'b', shape: NUMBER })),
  ),
  'union of objects whose field is another object': union(
    object({ name: 'b', shape: literal('x') }, optional('a', object({ name: 'a', shape: NUMBER }))),
    object({ name: 'b', shape: literal('y') }, optional('a', object({ name: 'b', shape: NUMBER }))),
  ),
  'record of objects': record(['string', object({ name: 'a', shape: NUMBER }, optional('b', NUMBER))]),
  'record of larger objects': record(['string', object({ name: 'a', shape: NUMBER }, { name: 'b', shape: NUMBER })]),
  unknown: UNKNOWN,
  any: { kind: 'any' },
  never: NEVER,
  'class instance': { kind: 'instance' },
};

/** What no segment enters. */
const CLOSED: Readonly<Record<string, Shape>> = {
  'empty tuple': tuple([]),
  null: NULL,
  string: STRING,
  number: NUMBER,
  boolean: leaf('boolean'),
  bigint: leaf('bigint'),
  symbol: leaf('symbol'),
  function: { kind: 'function' },
  Date: leaf('Date'),
  RegExp: leaf('RegExp'),
};

const one = (...parts: readonly Part[]): Segment => ({ parts });
const named = (...names: readonly (string | number | symbol)[]): Segment => ({
  parts: names.map((name) => ({ name })),
});

/** Each kind of segment, those that enter one of the containers and those that look as if they did. */
export const SEGMENTS: Readonly<Record<string, Segment>> = {
  'a name': named('a'),
  'another name': named('b'),
  'a name no model has': named('zz'),
  'the name of a member of arrays, texts and functions': named('length'),
  'the name of a field of a class': named('inside'),
  'a name of the pattern': named('x-1'),
  'a number as a text': named('1'),
  'a number written another way': named('01'),
  'a fraction as a text': named('1.5'),
  'a symbol': named(TAG),
  'a number': named(1),
  'the first index': named(0),
  'an index past every tuple': named(5),
  'a negative number': named(-1),
  'a fraction': named(0.5),
  'a key': one({ key: true }),
  'a union of names': named('a', 'b'),
  'a union of a name and of one no model has': named('a', 'zz'),
  'a union of indexes': named(0, 1),
  'a union of a name and an index': named('a', 0),
  'a union of an index and a key': one({ name: 0 }, { key: true }),
  string: one({ wide: 'string' }),
  number: one({ wide: 'number' }),
  symbol: one({ wide: 'symbol' }),
  'a text that reads as a number': one({ wide: '`${number}`' }),
  'a pattern': one({ wide: '`x-${string}`' }),
  'a type parameter of names': { ...named('a', 'b'), generic: true },
  'a type parameter of one name no model has': { ...named('a', 'zz'), generic: true },
  'a type parameter of indexes': { ...named(0, 1), generic: true },
};

const way = (...segments: readonly Segment[]): PathShape => ({ ways: [segments] });

/** Models that hold different things at the same places: any two of them make a union, where one lacks what one has. */
const MEMBERS: readonly Shape[] = [
  object({ name: 'a', shape: NUMBER }, { name: 'b', shape: STRING }),
  record(['string', NUMBER]),
  list(NUMBER),
  tuple([]),
  tuple([STRING]),
  tuple([NUMBER, leaf('boolean')]),
  { kind: 'tuple', elements: [{ shape: STRING }, { shape: NUMBER, optional: true }] },
  tuple([leaf('boolean')], STRING),
  tuple([], NUMBER, [literal('z')]),
  tuple([STRING, object({ name: 'a', shape: NUMBER })]),
  tuple([STRING, STRING, object(optional('a', NUMBER), { name: 'b', shape: STRING })]),
  STRING,
  NULL,
];

/** A type, and one whose values are all of it: what an index signature says, and what a field beside it says. */
const NARROWED: readonly (readonly [wide: Shape, narrow: Shape])[] = [
  [object({ name: 'a', shape: NUMBER }), object({ name: 'a', shape: literal(1) })],
  [object(optional('a', NUMBER)), object({ name: 'a', shape: literal(1) })],
  [object(optional('a', NUMBER)), object(optional('a', NUMBER), { name: 'b', shape: STRING })],
  [
    object(optional('a', object({ name: 'a', shape: NUMBER }))),
    object(optional('a', object({ name: 'a', shape: NUMBER }, { name: 'b', shape: STRING }))),
  ],
  [
    object(optional('a', object({ name: 'a', shape: NUMBER }))),
    object(optional('a', object({ name: 'a', shape: literal(1) }))),
  ],
  [UNKNOWN, object({ name: 'a', shape: literal(1) })],
  [UNKNOWN, object(optional('a', object({ name: 'a', shape: NUMBER }, { name: 'b', shape: STRING })))],
  [{ kind: 'any' }, object(optional('a', object({ name: 'a', shape: NUMBER }, { name: 'b', shape: STRING })))],
  [UNKNOWN, tuple([STRING])],
  [list(union(NUMBER, STRING)), tuple([NUMBER, STRING])],
  [list(NUMBER), tuple([NUMBER])],
  [union(tuple([STRING]), tuple([NUMBER, leaf('boolean')])), tuple([STRING])],
  [record(['string', NUMBER]), object({ name: 'a', shape: literal(1) })],
  [union(object({ name: 'a', shape: NUMBER }), NULL), NULL],
];

/** The unions of two models, by one segment or by an index and a name. */
function unions(): readonly Case[] {
  const name = named('a');
  const paths = [
    ...[name, named('1'), named(0), named(1), named(2), named(0, 1)].map((segment) => way(segment)),
    ...[one({ key: true }), one({ wide: 'string' }), one({ wide: 'number' })].map((segment) => way(segment)),
    way(named(1), name),
    way(named(2), name),
  ];
  return MEMBERS.flatMap((first, at) =>
    MEMBERS.slice(at + 1).flatMap((second) => paths.map((path) => ({ model: union(first, second), path }))),
  );
}

/** Models where a segment leads to several places, one of which takes less than another, and goes on from there. */
function narrowed(): readonly Case[] {
  const [a, first, second] = [named('a'), named(0), named(1)];
  const [key, string, number] = [one({ key: true }), one({ wide: 'string' }), one({ wide: 'number' })];
  return NARROWED.flatMap(([wide, narrow]) => {
    const models: readonly (readonly [Shape, Segment])[] = [
      [{ kind: 'object', fields: [{ name: 'c', shape: narrow }], index: [['string', wide]] }, string],
      [
        { kind: 'object', fields: [{ name: 1, shape: narrow }], index: [['number', wide]] },
        one({ wide: '`${number}`' }),
      ],
      [tuple([wide, narrow]), key],
      [tuple([narrow], wide), number],
      [object(optional('b', wide), optional('c', narrow)), named('b', 'c')],
    ];
    return models.flatMap(([model, to]) =>
      [way(to), ...[a, first, second, key, string, number].map((segment) => way(to, segment)), way(to, a, a)].map(
        (path) => ({ model, path }),
      ),
    );
  });
}

/**
 * Every container with every segment, last or in the middle, and by the paths that may be empty; the unions of two
 * models; and the places that take less than another one the same segment leads to.
 */
export function table(): readonly Case[] {
  const cases: Case[] = [...unions(), ...narrowed()];
  for (const model of Object.values(CLOSED)) {
    const { 'a name': name, 'the first index': first, 'a key': key, string, number } = SEGMENTS;
    const member = SEGMENTS['the name of a member of arrays, texts and functions'];
    cases.push({ model, path: way() });
    for (const segment of [name, member, first, key, string, number]) {
      cases.push(
        { model, path: way(segment!) },
        { model: object(optional('p', model)), path: way(named('p'), segment!) },
      );
    }
  }
  for (const model of Object.values(CONTAINERS)) {
    cases.push({ model, path: way() });
    for (const segment of Object.values(SEGMENTS)) {
      cases.push({ model, path: way(segment) });
    }
    const [a, b, first] = [named('a'), named('b'), named(0)];
    cases.push(
      { model, path: { ways: [[], [a]] } },
      { model, path: { ways: [[a], [b]] } },
      { model, path: { ways: [[a], [first]] } },
      { model, path: { ways: [[a]], open: true } },
      { model, path: { ways: [[]], open: true } },
    );
    // The same container one step down, where the step may hold nothing: what `createMissing` would have to make.
    const holder = object(optional('p', model), { name: 'q', shape: NUMBER });
    for (const segment of [
      a,
      b,
      named('x-1'),
      named('1'),
      named(TAG),
      first,
      one({ key: true }),
      one({ wide: 'string' }),
    ]) {
      cases.push({ model: holder, path: way(named('p'), segment) });
    }
    cases.push({ model: holder, path: way(named('p', 'q'), a) }, { model: list(model), path: way(first, a) });
    for (const segment of [a, first, named(1), one({ wide: 'number' }), one({ wide: 'string' }), one({ key: true })]) {
      cases.push({ model, path: way(segment, a) });
    }
  }
  return cases;
}

const names = fc.constantFrom<Field['name']>('a', 'b', 'c', 1, 'x-1', TAG);
const leaves: fc.Arbitrary<Shape> = fc.oneof(
  fc.constantFrom<Shape>(STRING, NUMBER, NULL, UNDEFINED, leaf('boolean'), leaf('Date'), literal('x'), literal(1)),
  fc.constantFrom<Shape>(UNKNOWN, { kind: 'any' }, { kind: 'function' }, list(NEVER)),
);

/** A shape whose values are all of the one given: at each step, the next turn says whether it changes, and how. */
function narrow(shape: Shape, turns: readonly number[]): Shape {
  const [turn = 0, ...rest] = turns;
  switch (shape.kind) {
    case 'unknown':
    case 'any':
      return [shape, STRING, object({ name: 'a', shape: literal(1) }), tuple([STRING])][turn]!;
    case 'leaf':
      return turn > 0 && shape.leaf === 'string'
        ? literal('x')
        : turn > 0 && shape.leaf === 'number'
          ? literal(1)
          : shape;
    case 'union':
      return turn === 0 ? shape : narrow(shape.members[turn % shape.members.length]!, rest);
    case 'array': {
      const element = narrow(shape.element, rest);
      // No tuple with an element typed `never` has a value.
      return turn < 2 || shape.readonly === true || element.kind === 'never'
        ? { ...shape, element }
        : tuple(turn === 2 ? [element] : [element, shape.element]);
    }
    case 'tuple':
      return {
        ...shape,
        elements: shape.elements.map((each, at) => (at === turn ? { ...each, shape: narrow(each.shape, rest) } : each)),
      };
    case 'object': {
      const fields = shape.fields.map((each, at) =>
        at === turn ? { ...each, shape: narrow(each.shape, rest) } : each,
      );
      const free = shape.index === undefined && fields.every(({ name }) => name !== 'zz');
      return { ...shape, fields: turn === 3 && free ? [...fields, { name: 'zz', shape: STRING }] : fields };
    }
    default:
      return shape;
  }
}

const shapes = fc.letrec<{ shape: Shape; field: Field; object: Shape }>((tie) => ({
  shape: fc.oneof(
    { maxDepth: 4, depthSize: 'small' },
    leaves,
    tie('object'),
    tie('object'),
    fc.record({ kind: fc.constant('array' as const), element: tie('shape'), readonly: fc.boolean() }),
    fc
      .record({
        elements: fc.array(fc.record({ shape: tie('shape'), optional: fc.boolean() }), { maxLength: 3 }),
        rest: fc.option(tie('shape'), { nil: undefined }),
        after: fc.option(tie('shape'), { nil: undefined, freq: 4 }),
      })
      .map(({ elements, rest, after }): Shape => {
        // An element that may be missing is followed by such ones only, and by nothing after the rest.
        const from = elements.findIndex((element) => element.optional);
        const optionals = rest !== undefined && after !== undefined ? -1 : from;
        return {
          kind: 'tuple',
          elements: elements.map(({ shape }, at) => ({ shape, optional: optionals !== -1 && at >= optionals })),
          ...(rest && { rest }),
          ...(rest && after && { after: [after] }),
        };
      }),
    fc.array(tie('shape'), { minLength: 2, maxLength: 3 }).map((members) => union(...members)),
    fc
      .constantFrom<IndexKey>('string', 'number', 'symbol', '`x-${string}`')
      .chain((key) => tie('shape').map((held) => record([key, held]))),
    // A record that lists a field beside its index signature, which the field has to be a case of.
    fc
      .record({
        held: tie('shape'),
        turns: fc.array(fc.nat(3), { minLength: 1, maxLength: 6 }),
        optional: fc.boolean(),
      })
      .chain(({ held, turns, optional: may }) =>
        fc
          .constantFrom<readonly [IndexKey, Field['name']]>(['string', 'c'], ['number', 1], ['`x-${string}`', 'x-1'])
          .map(([key, name]): Shape => {
            const shape = narrow(held, turns);
            // Under both options, a field that may be missing is a case of what may be `undefined` only.
            const wide = may ? union(held, UNDEFINED) : held;
            return { kind: 'object', fields: [{ name, shape, optional: may }], index: [[key, wide]] };
          }),
      ),
  ),
  field: fc.oneof(
    {
      weight: 15,
      arbitrary: fc.record({ name: names, shape: tie('shape'), optional: fc.boolean(), readonly: fc.boolean() }),
    },
    { weight: 1, arbitrary: names.map((name) => optional(name, NEVER)) },
  ),
  object: fc
    .uniqueArray(tie('field'), { minLength: 1, maxLength: 3, selector: ({ name }) => name })
    .map((fields) => object(...fields)),
}));

/** What a segment may be, those that enter the model drawn as often as all others. */
function segmentsOf(model: Shape): fc.Arbitrary<Segment> {
  const all = Object.values(SEGMENTS);
  const entering = all.filter((segment) => follow(model, way(segment), 'exact').refused === undefined);
  return entering.length === 0
    ? fc.constantFrom(...all)
    : fc.oneof(
        { weight: 6, arbitrary: fc.constantFrom(...entering) },
        { weight: 1, arbitrary: fc.constantFrom(...all) },
      );
}

function waysOf(model: Shape, most: number): fc.Arbitrary<readonly Segment[]> {
  return most === 0
    ? fc.constant([])
    : segmentsOf(model).chain((segment) => {
        const { found } = follow(model, way(segment), 'exact');
        const last = fc.constant([segment]);
        return fc.oneof(
          { weight: 1, arbitrary: last },
          { weight: 3, arbitrary: waysOf(found, most - 1).map((rest) => [segment, ...rest]) },
        );
      });
}

/** A model and a path drawn for it, which most often leads somewhere. */
export const drawn: fc.Arbitrary<Case> = shapes.object.chain((model) =>
  fc
    .record({
      ways: fc.oneof(
        { weight: 6, arbitrary: waysOf(model, 4).map((only) => [only]) },
        { weight: 1, arbitrary: fc.array(waysOf(model, 2), { minLength: 2, maxLength: 3 }) },
      ),
      open: fc.nat(19).map((turn) => turn === 0),
    })
    .map(({ ways, open }) => ({ model, path: { ways, open } })),
);
