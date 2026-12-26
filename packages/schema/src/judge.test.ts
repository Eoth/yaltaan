// The schemas against valibot, on schemas and inputs both generated, read through `~standard` on both sides (see
// @yaltaan/testing/schema-judge): same verdict, same output, same issue paths. Codes and parameters are the laws' to
// judge, valibot having neither. `parse` and `withMessages` have no equivalent there, and are read through the others.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createJudge, fc } from '@yaltaan/testing';
import * as v from 'valibot';
import {
  fromShape,
  placesOf,
  readStandard,
  schemaCases,
  SHAPE_KINDS,
  valibotLibrary,
  type SchemaCase,
  type Shape,
  type ShapeLibrary,
} from '@yaltaan/testing/schema-judge';

import * as schema from './index.ts';

const judge = createJudge(new URL('./index.ts', import.meta.url), 'valibot');
const library = schema as unknown as ShapeLibrary<schema.Schema>;

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function isPlain(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === null || prototype === Object.prototype;
}

const anywhere =
  (holds: (shape: Shape, input: unknown) => boolean) =>
  ({ shape, input }: SchemaCase): boolean => {
    for (const place of placesOf(shape, input)) {
      if (holds(place.shape, place.input)) {
        return true;
      }
    }
    return false;
  };

const isValid = (shape: Shape, input: unknown): boolean => readStandard(fromShape(shape, valibotLibrary), input).valid;

judge.compare<SchemaCase>('parse', {
  input: schemaCases,
  ours: ({ shape, input }) => readStandard(fromShape(shape, library), input),
  theirs: ({ shape, input }) => readStandard(fromShape(shape, valibotLibrary), input),
  differences: [
    {
      text: 'number takes finite numbers only; valibot also takes an infinite one',
      applies: anywhere((shape, input) => shape.kind === 'number' && (input === Infinity || input === -Infinity)),
    },
    {
      text:
        'object and discriminatedUnion take a plain object only, whose prototype is Object.prototype or null; ' +
        'valibot also takes an array, a Date, a Map or a class instance, and reads their keys',
      applies: anywhere(
        (shape, input) => (shape.kind === 'object' || shape.kind === 'union') && isObject(input) && !isPlain(input),
      ),
    },
    {
      text: "a key is read only if it is the object's own; valibot also reads an inherited one, such as toString",
      applies: anywhere(
        (shape, input) =>
          shape.kind === 'object' &&
          isObject(input) &&
          shape.entries.some(([key]) => key in input && !Object.hasOwn(input, key)),
      ),
    },
    {
      text: 'reject gives every unknown key an issue; valibot stops at the first',
      applies: anywhere((shape, input) => {
        if (shape.kind !== 'object' || shape.unknownKeys !== 'reject' || !isObject(input)) {
          return false;
        }
        const declared = new Set(shape.entries.map(([key]) => key));
        return Object.keys(input).filter((key) => !declared.has(key)).length >= 2;
      }),
    },
    {
      text: 'an array over maxLength gets that one issue and its elements are not read; valibot reads them too',
      applies: anywhere((shape, input) => {
        if (shape.kind !== 'array' || !Array.isArray(input)) {
          return false;
        }
        const { maxLength = Infinity } = shape.options;
        return input.length > maxLength && Array.from(input).some((element) => !isValid(shape.element, element));
      }),
    },
    {
      text:
        'the count of an array under minLength is reported even when an element is invalid; valibot skips it when ' +
        'an element has the wrong type',
      applies: anywhere((shape, input) => {
        if (shape.kind !== 'array' || !Array.isArray(input)) {
          return false;
        }
        const { minLength = 0 } = shape.options;
        return input.length < minLength && Array.from(input).some((element) => !isValid(shape.element, element));
      }),
    },
    {
      text: 'a pattern is not tested on a text over maxLength; valibot tests it as well, and gives a second issue',
      applies: anywhere((shape, input) => {
        if (shape.kind !== 'string' || typeof input !== 'string' || shape.options.pattern === undefined) {
          return false;
        }
        const { maxLength = Infinity, pattern } = shape.options;
        return input.length > maxLength && !pattern.test(input);
      }),
    },
  ],
});

test('every export that runs is judged, or is named as having no equivalent', () => {
  const judged = {
    string: 'string',
    number: 'number',
    boolean: 'boolean',
    literal: 'literal',
    picklist: 'picklist',
    optional: 'optional',
    nullable: 'nullable',
    array: 'array',
    object: 'object',
    discriminatedUnion: 'union',
  } satisfies Record<keyof ShapeLibrary, Shape['kind']>;
  const composed = ['record', 'tuple', 'map', 'set', 'union', 'intersect', 'lazy', 'withDefault'];
  const derived = ['refine', 'transform', 'partial', 'deepPartial', 'pick', 'omit', 'extend'];
  const pipelines = ['versioned', 'refineAsync', 'parseAsync'];
  const noEquivalent = ['parse', 'decode', 'withMessages', 'codec', 'encode'];
  assert.deepEqual(
    Object.keys(schema).sort(),
    [...Object.keys(judged), ...composed, ...derived, ...pipelines, ...noEquivalent].sort(),
  );
  assert.deepEqual(Object.values(judged).sort(), [...SHAPE_KINDS].sort());
});

const failure = (...paths: (string | number)[][]) => ({ valid: false, paths });
const atom = fc.oneof(fc.string(), fc.integer());
const names = fc.oneof(fc.constantFrom('__proto__', 'constructor', 'prototype'), fc.string(), fc.string());
const reserved = (name: string) => ['__proto__', 'constructor', 'prototype'].includes(name);

judge.compare('record', {
  input: fc.oneof(
    fc.tuple(names, atom).map(([name, value]) => ({ [name]: value })),
    fc.array(atom, { maxLength: 4 }),
  ),
  ours: (input) => readStandard(schema.record(schema.string(), schema.string()), input),
  theirs: (input) => readStandard(v.record(v.string(), v.string()), input),
  differences: [
    {
      text: 'reserved names fail at the key instead of being silently dropped',
      applies: (input) => Object.keys(input).some(reserved),
      expected: (_, input) => failure(Object.keys(input)),
    },
    { text: 'arrays are not plain objects', applies: Array.isArray, expected: () => failure([]) },
  ],
});

judge.compare('tuple', {
  input: fc.oneof(fc.tuple(atom, atom), fc.array(atom, { maxLength: 5 })),
  ours: (input) => readStandard(schema.tuple([schema.string(), schema.number()]), input),
  theirs: (input) => readStandard(v.strictTuple([v.string(), v.number()]), input),
  differences: [
    {
      text: 'a wrong length fails at the tuple before reading children',
      applies: (input) => input.length !== 2,
      expected: () => failure([]),
    },
  ],
});

judge.compare('map', {
  input: fc.oneof(fc.tuple(fc.string(), fc.integer()), fc.tuple(atom, atom)).map(([k, n]) => new Map([[k, n]])),
  ours: (input) => readStandard(schema.map(schema.string(), schema.number()), input),
  theirs: (input) => readStandard(v.map(v.string(), v.number()), input),
  differences: [
    {
      text: 'paths count entries and distinguish keys from values',
      applies: (input) =>
        typeof input.keys().next().value !== 'string' || typeof input.values().next().value !== 'number',
      expected: (_, input) =>
        failure(
          ...(typeof input.keys().next().value === 'string' ? [] : [[0, 0]]),
          ...(typeof input.values().next().value === 'number' ? [] : [[0, 1]]),
        ),
    },
  ],
});

judge.compare('set', {
  input: atom.map((value) => new Set([value])),
  ours: (input) => readStandard(schema.set(schema.number()), input),
  theirs: (input) => {
    const result = v.safeParse(v.set(v.number()), input);
    return result.success ? { valid: true, value: result.output } : result.issues.map((issue) => issue.path?.[0]?.key);
  },
  differences: [
    {
      text: 'paths count entries instead of using null',
      applies: (input) => typeof input.values().next().value !== 'number',
      expected: (theirs) => {
        assert.deepEqual(theirs, [null]);
        return failure([0]);
      },
    },
  ],
});

judge.compare('union', {
  input: fc.record({ a: atom }),
  ours: (input) =>
    readStandard(schema.union([schema.object({ a: schema.number({ min: 0 }) }), schema.string()]), input),
  theirs: (input) => readStandard(v.union([v.object({ a: v.pipe(v.number(), v.minValue(0)) }), v.string()]), input),
  differences: [
    {
      text: 'no match always fails at the union, even with one typed branch',
      applies: ({ a }) => typeof a === 'number' && a < 0,
      expected: () => failure([]),
    },
  ],
});

const field = (n: number) => schema.object({ x: schema.withDefault(schema.number(), n) });
const otherField = (n: number) => v.object({ x: v.optional(v.number(), n) });
const fields = fc.oneof(fc.constant({}), fc.record({ x: fc.oneof(atom, fc.constant(null), fc.constant(undefined)) }));
judge.compare('withDefault', {
  input: fields,
  ours: (input) => readStandard(field(1), input),
  theirs: (input) => readStandard(otherField(1), input),
});

judge.compare('intersect', {
  input: fields,
  ours: (input) => readStandard(schema.intersect([field(0), field(1)]), input),
  theirs: (input) => readStandard(v.intersect([otherField(0), otherField(1)]), input),
  differences: [
    {
      text: 'conflicting defaults fail at the field',
      applies: (input) => !('x' in input) || input.x === undefined,
      expected: () => failure(['x']),
    },
  ],
});

const chain: schema.Schema = schema.lazy(() => schema.nullable(schema.object({ next: chain })));
const otherChain: v.GenericSchema = v.lazy(() => v.nullable(v.object({ next: otherChain })));
const nested = (n: number) => Array.from({ length: n }).reduce<unknown>((next) => ({ next }), null);
judge.compare('lazy', {
  input: fc.integer({ min: 0, max: 80 }),
  ours: (depth) => readStandard(chain, nested(depth)),
  theirs: (depth) => readStandard(otherChain, nested(depth)),
  differences: [
    {
      text: 'the 65th active expansion fails before the factory runs',
      applies: (depth) => depth >= 64,
      expected: () => failure(Array<string>(64).fill('next')),
    },
  ],
});

const nonnegative = (n: number) => n >= 0;
const positive = ({ n }: { n: number }) => n > 0;
const checked = schema.refine(schema.object({ n: schema.refine(schema.number(), nonnegative) }), positive);
const checkedReference = v.pipe(v.object({ n: v.pipe(v.number(), v.check(nonnegative)) }), v.check(positive));
judge.compare('refine', {
  input: fc.record({ n: fc.oneof(atom, fc.constant(0)) }),
  ours: (input) => readStandard(checked, input),
  theirs: (input) => readStandard(checkedReference, input),
  differences: [
    {
      text: 'a failed child check blocks the parent check even if the child has the right type',
      applies: ({ n }) => typeof n === 'number' && n < 0,
      expected: (theirs) => {
        assert.deepEqual(theirs, failure(['n'], []));
        return failure(['n']);
      },
    },
  ],
});

judge.compare('transform', {
  input: atom,
  ours: (input) =>
    readStandard(
      schema.transform(schema.string(), (text) => text.length),
      input,
    ),
  theirs: (input) =>
    readStandard(
      v.pipe(
        v.string(),
        v.transform((text) => text.length),
      ),
      input,
    ),
});

const base = schema.object({ a: schema.string(), b: schema.number() });
const reference = v.object({ a: v.string(), b: v.number() });
const rows = fc.record({ a: atom, b: atom }, { requiredKeys: [] });
for (const [name, ours, theirs] of [
  ['pick', schema.pick(base, ['a']), v.pick(reference, ['a'])],
  ['omit', schema.omit(base, ['a']), v.omit(reference, ['a'])],
  ['extend', schema.extend(base, { a: schema.number() }), v.object({ ...reference.entries, a: v.number() })],
  ['partial', schema.partial(base), v.partial(reference)],
  ['deepPartial', schema.deepPartial(schema.object({ a: base })), v.partial(v.object({ a: v.partial(reference) }))],
] as const) {
  judge.compare(name, {
    input: fc.oneof(rows, fc.record({ a: rows })),
    ours: (input) => readStandard(ours, input),
    theirs: (input) => readStandard(theirs, input),
  });
}
