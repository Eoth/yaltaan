// The scenarios of the pilot, run against the form written with the library. A scenario passes when the form shows
// exactly the issues it expects (code of the catalogue, path by key), holds the derived values it lists, and sends the
// server nothing it was not meant to receive. Two judges keep the scenarios honest: a form that does nothing fails
// every one of them, and taking any rule or derivation out of the form fails at least one.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { round } from '@yaltaan/core/number';
import { fc } from '@yaltaan/testing';
import { assertDeclaredReads, checkRules, requiredPaths } from '@yaltaan/rules';
import * as schemaLibrary from '@yaltaan/schema';

import { derivations as derivationNames, rules as catalogue } from './model.ts';
import { scenarios, type Scenario } from './scenarios.ts';
import {
  dayNumber,
  derivations,
  frenchVatKey,
  isIban,
  isSiren,
  pilotParts,
  schemasOf,
  submitApplication,
  type PilotParts,
  type SchemaLibrary,
  type Submission,
} from './form.ts';

/** An issue as the scenarios write it: a list element by its key, without the index given beside it. */
const keyOf = (code: string, path: readonly unknown[]): string => `${code} ${JSON.stringify(path, ['key'])}`;

/** The value at a path whose list elements are named by key; `absent` when a step is missing. */
const absent = Symbol('absent');
function valueAt(values: unknown, path: readonly unknown[]): unknown {
  let current = values;
  for (const segment of path) {
    if (typeof segment === 'object' && segment !== null) {
      const { key } = segment as { key: unknown };
      current = Array.isArray(current) ? current.find((element: { key?: unknown }) => element?.key === key) : undefined;
      if (current === undefined) {
        return absent;
      }
    } else if (typeof current === 'object' && current !== null && Object.hasOwn(current, segment as string)) {
      current = (current as Record<string, unknown>)[segment as string];
    } else {
      return absent;
    }
  }
  return current;
}

const HOSTILE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hostileKeyIn(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return Object.keys(value).some(
    (name) => HOSTILE_KEYS.has(name) || hostileKeyIn((value as Record<string, unknown>)[name]),
  );
}

/** What a submission gets wrong against a scenario: nothing when the scenario passes. */
function mismatches(scenario: Scenario, submission: Submission): string[] {
  const wrong: string[] = [];
  const expected = scenario.issues.map((issue) => keyOf(catalogue[issue.rule]!.code, issue.path)).sort();
  const actual = submission.issues.map((issue) => keyOf(issue.code, issue.path)).sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    wrong.push(`issues ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  }
  for (const { derivation, path, value } of scenario.derived) {
    const held = valueAt(submission.values, path);
    const same =
      value === undefined ? held === absent : held !== absent && JSON.stringify(held) === JSON.stringify(value);
    if (!same) {
      wrong.push(
        `${derivation}: ${held === absent ? 'absent' : JSON.stringify(held)}, expected ${JSON.stringify(value)}`,
      );
    }
  }
  if (scenario.issues.length === 0 && (submission.sent === undefined || hostileKeyIn(submission.sent))) {
    wrong.push(submission.sent === undefined ? 'nothing sent' : 'a hostile key reached the server');
  }
  return wrong;
}

function run(scenario: Scenario, parts: PilotParts = pilotParts(scenario.today)): string[] {
  const asked: unknown[] = [];
  const submission = submitApplication(
    scenario.values,
    (values) => {
      asked.push(values);
      return scenario.server;
    },
    parts,
  );
  return asked.length > 1 ? ['the server asked twice'] : mismatches(scenario, submission);
}

for (const scenario of scenarios) {
  test(`scenario: ${scenario.name}`, () => {
    assert.deepEqual(run(scenario), []);
    assert.equal(({} as { polluted?: unknown }).polluted, undefined, 'a prototype was changed');
  });
}

test('a form that checks, derives and sends nothing fails every scenario', () => {
  const nothing = (scenario: Scenario): Submission => ({ values: scenario.values, issues: [] });
  const passing = scenarios.filter((scenario) => mismatches(scenario, nothing(scenario)).length === 0);
  assert.deepEqual(
    passing.map(({ name }) => name),
    [],
  );
});

test('taking any rule or derivation out of the form fails at least one scenario', () => {
  const today = scenarios[0]!.today;
  assert.ok(
    scenarios.every((scenario) => scenario.today === today),
    'one day for every scenario',
  );
  const whole = pilotParts(today);
  const unpinned: string[] = [];
  whole.rules.forEach((_, index) => {
    const parts = { ...whole, rules: whole.rules.filter((__, other) => other !== index) };
    if (scenarios.every((scenario) => run(scenario, parts).length === 0)) {
      unpinned.push(`rule ${index}`);
    }
  });
  for (const name of Object.keys(derivations)) {
    const parts = {
      ...whole,
      derivations: Object.entries(derivations)
        .filter(([other]) => other !== name)
        .map(([, d]) => d),
    };
    if (scenarios.every((scenario) => run(scenario, parts).length === 0)) {
      unpinned.push(`derivation ${name}`);
    }
  }
  assert.deepEqual(unpinned, []);
});

test('a saved price is replaced by the unit price, the price rounded to cents or no price at all', () => {
  const derive = derivations['price-including-vat']!;
  const amount = fc.oneof(
    fc.double(),
    fc.integer().map((n) => n / 1000),
    fc.constantFrom(null, '', '12'),
  );
  fc.assert(
    fc.property(amount, fc.constantFrom(true, false, undefined), amount, (unitPrice, taxable, vatRate) => {
      const product = Object.freeze({ key: 'p', unitPrice, taxable, vatRate, priceIncludingVat: 42 });
      const result = derive({ catalogue: { products: [product] } });
      const gross = Number(unitPrice) * (1 + Number(vatRate) / 100);
      let expected: unknown = absent;
      if (Number.isFinite(unitPrice)) {
        if (taxable === false) {
          expected = unitPrice;
        } else if (taxable === true && Number.isFinite(vatRate) && Number.isFinite(gross)) {
          expected = round(gross, { digits: 2, mode: 'halfExpand' });
        }
      }
      assert.equal(valueAt(result, ['catalogue', 'products', { key: 'p' }, 'priceIncludingVat']), expected);
    }),
    {
      numRuns: 2000,
      examples: [
        [1.005, true, 0],
        [-1.005, true, 0],
        [-0.001, true, 0],
        [1000, true, 20],
        [Number.MAX_VALUE, true, 20],
        [1.005, false, ''],
        [1, true, ''],
      ],
    },
  );
});

// The schema's constraints, found by building it: every call of a constructor that takes a bound, a pattern, a list of
// options or a literal is a place where the schema refuses something, and so is every key an object requires. Each
// field has calls of its own (form.ts shares none), so that a change of one call is a change of one field. Each
// constraint is changed alone: taken out; moved one step inward, so that the limit itself is refused; for a whole
// number, a length or a count, moved one step outward, so that one past it is taken, and for another number by a
// hundredth, or by its last decimal when it has more; an option taken out of its list; a required key made optional.
// A scenario must notice each change; one that none notices is a constraint the scenarios do not pin. Not changed:
// the type of each field, and an option added to a list, which no scenario can pin but by playing that very value.

type Options = Readonly<Record<string, unknown>>;
type Constructor = 'string' | 'number' | 'array' | 'picklist' | 'literal' | 'object';

/** A change of one constraint: the call it applies to, by its order in the building, and how it rebuilds it. */
interface Change {
  readonly label: string;
  readonly call: number;
  readonly rebuild: (args: readonly unknown[]) => unknown;
}

/** The next float above `value`, or below it with `step` -1: the smallest move that changes what a bound takes. */
function nextFloat(value: number, step: 1 | -1): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigInt64(0);
  view.setBigInt64(
    0,
    value === 0 ? (step === 1 ? 1n : -9223372036854775807n) : bits + BigInt(value > 0 ? step : -step),
  );
  return view.getFloat64(0);
}

/** The step outward of a bound of a number that is not whole: a hundredth, or its last decimal when it has more. */
function outwardStep(bound: number): number {
  const decimals = String(bound).split('.')[1]?.length ?? 0;
  return 10 ** -Math.max(2, decimals);
}

const without = (options: Options, name: string): Options =>
  Object.fromEntries(Object.entries(options).filter(([key]) => key !== name));

// A text with a pattern needs a maxLength: taken out, it becomes one no text of the scenarios reaches.
const NO_LIMIT = 1_000_000;

/** What can change in a call of `constructor` with `args`, `build` the library's own constructor. */
function changesOf(
  call: number,
  constructor: Constructor,
  args: readonly unknown[],
  build: (...args: never[]) => unknown,
): Omit<Change, 'label'>[] & { readonly labels: string[] } {
  const changes: Omit<Change, 'label'>[] = [];
  const labels: string[] = [];
  const at = (label: string, rebuild: Change['rebuild']): void => {
    labels.push(label);
    changes.push({ call, rebuild });
  };
  const { boolean, number, optional, string } = schemaLibrary;
  if (constructor === 'literal') {
    at('taken out', () => boolean());
  } else if (constructor === 'picklist') {
    const offered = args[0] as readonly (string | number)[];
    at('taken out', () => (typeof offered[0] === 'number' ? number() : string()));
    for (const option of offered) {
      at(`without ${JSON.stringify(option)}`, () => build(offered.filter((other) => other !== option) as never));
    }
  } else if (constructor === 'object') {
    const entries = args[0] as Readonly<Record<string, { readonly optional?: boolean }>>;
    for (const [key, entry] of Object.entries(entries)) {
      if (entry.optional !== true) {
        at(`${key} optional`, ([, objectOptions]) =>
          build({ ...entries, [key]: optional(entry as never) } as never, objectOptions as never),
        );
      }
    }
  } else {
    const optionsAt = constructor === 'array' ? 1 : 0;
    const options = (args[optionsAt] ?? {}) as Options;
    const rebuilt =
      (next: Options) =>
      (given: readonly unknown[]): unknown =>
        build(...((optionsAt === 1 ? [given[0], next] : [next]) as never[]));
    const whole = constructor !== 'number' || options['integer'] === true;
    for (const [name, inward] of [
      ['minLength', 1],
      ['maxLength', -1],
      ['min', 1],
      ['max', -1],
    ] as const) {
      const bound = options[name];
      if (typeof bound !== 'number') {
        continue;
      }
      const lengthWithPattern = name === 'maxLength' && options['pattern'] !== undefined;
      at(
        `${name} taken out`,
        rebuilt(lengthWithPattern ? { ...options, maxLength: NO_LIMIT } : without(options, name)),
      );
      const isLength = name === 'minLength' || name === 'maxLength';
      const tighter = isLength || whole ? bound + inward : nextFloat(bound, inward);
      at(`${name} ${bound} → ${tighter}`, rebuilt({ ...options, [name]: tighter }));
      const looser = Number((bound - inward * (isLength || whole ? 1 : outwardStep(bound))).toFixed(10));
      // A length or a count of at least 0 is no constraint: the same as taking it out.
      if (!(isLength && looser <= 0)) {
        at(`${name} ${bound} → ${looser}`, rebuilt({ ...options, [name]: looser }));
      }
    }
    if (options['integer'] === true) {
      at('integer taken out', rebuilt(without(options, 'integer')));
    }
    if (options['pattern'] !== undefined) {
      at('pattern taken out', rebuilt(without(options, 'pattern')));
    }
  }
  return Object.assign(changes, { labels });
}

/**
 * The library the schema is built with, `change` applied to the call it names. With `seen`, every change that can be
 * made is listed, each labelled by the path of its field, found as each object names the schemas it holds.
 */
function libraryWith(change: Change | undefined, seen?: Change[]): SchemaLibrary {
  let calls = 0;
  const pending: { readonly call: number; readonly labels: string[]; readonly changes: Omit<Change, 'label'>[] }[] = [];
  // The calls a schema holds, its own and those of the schemas it was built from, and the path of each from it.
  const held = new WeakMap<object, number[]>();
  const pathOf: string[] = [];
  const join = (key: string, rest: string | undefined): string =>
    rest === undefined || rest === '' ? key : rest.startsWith('[') ? key + rest : `${key}.${rest}`;
  const holding = (schema: unknown, own: number | undefined, inner: readonly unknown[]): unknown => {
    const calls = [...(own === undefined ? [] : [own]), ...inner.flatMap((child) => held.get(child as object) ?? [])];
    held.set(schema as object, calls);
    return schema;
  };
  const counted =
    (
      constructor: Constructor | undefined,
      build: (...args: never[]) => unknown,
      inner: (args: unknown[]) => unknown[],
    ) =>
    (...args: unknown[]): unknown => {
      const children = inner(args);
      if (constructor === undefined) {
        return holding(build(...(args as never[])), undefined, children);
      }
      const call = calls++;
      if (seen) {
        const changes = changesOf(call, constructor, args, build);
        pending.push({ call, labels: changes.labels, changes });
      }
      if (constructor === 'array') {
        for (const at of held.get(args[0] as object) ?? []) {
          pathOf[at] = join('[*]', pathOf[at]);
        }
      }
      if (constructor === 'object') {
        for (const [key, entry] of Object.entries(args[0] as Record<string, object>)) {
          for (const at of held.get(entry) ?? []) {
            pathOf[at] = join(key, pathOf[at]);
          }
        }
      }
      const schema = change?.call === call ? change.rebuild(args) : build(...(args as never[]));
      return holding(schema, call, children);
    };
  const none = (): unknown[] => [];
  const library = {
    ...schemaLibrary,
    string: counted('string', schemaLibrary.string, none),
    number: counted('number', schemaLibrary.number, none),
    picklist: counted('picklist', schemaLibrary.picklist, none),
    literal: counted('literal', schemaLibrary.literal, none),
    array: counted('array', schemaLibrary.array, ([element]) => [element]),
    object: counted('object', schemaLibrary.object, ([entries]) => Object.values(entries as object)),
    optional: counted(undefined, schemaLibrary.optional, ([inner]) => [inner]),
    nullable: counted(undefined, schemaLibrary.nullable, ([inner]) => [inner]),
  } as unknown as SchemaLibrary;
  if (seen) {
    // Labelled once the whole schema is built, every path then complete.
    Object.defineProperty(library, 'label', {
      value: () => {
        for (const { call, labels, changes } of pending) {
          changes.forEach((made, index) =>
            seen.push({ ...made, label: `${pathOf[call] || '(root)'}: ${labels[index]}` }),
          );
        }
      },
    });
  }
  return library;
}

test('every constraint of the schema, taken out or moved a step inward or outward, fails at least one scenario', () => {
  const today = scenarios[0]!.today;
  const whole = pilotParts(today);
  const changes: Change[] = [];
  const recording = libraryWith(undefined, changes);
  schemasOf(recording);
  (recording as unknown as { label(): void }).label();
  assert.ok(changes.length > 200, `${changes.length} changes`);
  const unpinned = changes
    .filter((change) => {
      const parts = { ...whole, schema: schemasOf(libraryWith(change)).applicationSchema as PilotParts['schema'] };
      return scenarios.every((scenario) => run(scenario, parts).length === 0);
    })
    .map((change) => change.label);
  assert.deepEqual(unpinned, []);
});

test('the form derives what the catalogue lists, by the same names', () => {
  assert.deepEqual(Object.keys(derivations).sort(), Object.keys(derivationNames).sort());
});

test('the rules of the form read only what they declare, on every scenario', () => {
  const { rules } = pilotParts(scenarios[0]!.today);
  for (const scenario of scenarios) {
    for (const rule of rules) {
      assertDeclaredReads(rule, scenario.values);
    }
  }
});

// Every path of a value, to change one at a time.
function pathsWithin(value: unknown, at: readonly (string | number)[] = []): (readonly (string | number)[])[] {
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  return Object.keys(value).flatMap((name) => {
    const segment = Array.isArray(value) ? Number(name) : name;
    return [[...at, segment], ...pathsWithin((value as Record<string, unknown>)[name], [...at, segment])];
  });
}

function changed(value: unknown, path: readonly (string | number)[], next: unknown): unknown {
  const copy = structuredClone(value) as Record<string | number, unknown>;
  let current = copy;
  for (const segment of path.slice(0, -1)) {
    current = current[segment] as Record<string | number, unknown>;
  }
  const last = path.at(-1)!;
  if (next === undefined && !Array.isArray(current)) {
    delete current[last];
  } else {
    current[last] = next;
  }
  return copy;
}

// What a form half filled in, or a request built to break it, can hold at a field.
const STRANGE = [
  undefined,
  null,
  '',
  [],
  {},
  0,
  -1,
  1e308,
  'text',
  JSON.parse('{"toString":1,"valueOf":1}'),
  [null],
  [[]],
];

test('on a form half filled in, or built to break it, field by field, nothing throws and nothing is sent', () => {
  fc.assert(
    fc.property(
      fc.constantFrom(...scenarios),
      fc.nat(),
      fc.nat(),
      fc.constantFrom(...STRANGE),
      fc.constantFrom(...STRANGE),
      (scenario, first, second, one, other) => {
        const parts = pilotParts(scenario.today);
        const paths = pathsWithin(scenario.values);
        const once = paths.length === 0 ? scenario.values : changed(scenario.values, paths[first % paths.length]!, one);
        const again = pathsWithin(once);
        const twice = again.length === 0 ? once : changed(once, again[second % again.length]!, other);
        for (const values of [once, twice]) {
          const submission = submitApplication(values, () => 'accepted', parts);
          assert.ok(submission.sent === undefined || submission.issues.length === 0);
          checkRules(parts.rules, values);
          requiredPaths(parts.rules, values);
        }
      },
    ),
    { numRuns: 500 },
  );
  for (const values of [undefined, null, {}, [], 'text', 0]) {
    assert.ok(submitApplication(values, () => 'accepted', pilotParts('2026-10-23')).issues.length > 0, String(values));
  }
});

test('a SIREN, an IBAN and a day are read as their standards say', () => {
  assert.ok(isSiren('123456782') && isSiren('222222226') && isSiren('732829320'));
  assert.ok(!isSiren('123456789') && !isSiren('12345678') && !isSiren('1234567820') && !isSiren('12345678a'));
  for (const iban of ['FR7630006000011234567890189', 'DE89370400440532013000', 'BR1800360305000010009795493C1']) {
    assert.ok(isIban(iban), iban);
    assert.ok(isIban(iban.toLowerCase().replace(/(.{4})/g, '$1 ')), `${iban} written in groups`);
  }
  assert.ok(!isIban('FR7630006000011234567890188') && !isIban('FR76') && !isIban('7630006000011234567890189'));
  // Keys worked out by hand: 404833048 mod 97 = 56 and (12 + 168) mod 97 = 83; 123456782 mod 97 = 32 and
  // (12 + 96) mod 97 = 11; a multiple of 97 has the key 12; a key under 10 is written with two digits.
  assert.equal(frenchVatKey('404833048'), '83');
  assert.equal(frenchVatKey('123456782'), '11');
  assert.equal(frenchVatKey('000000097'), '12');
  assert.equal(frenchVatKey('000000029'), '02');
  assert.equal(dayNumber('1970-01-02'), 1);
  assert.equal(dayNumber('2024-02-29'), 19_782);
  for (const text of ['2026-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '26-01-01', '2026-1-1', 1, undefined]) {
    assert.equal(dayNumber(text), undefined, String(text));
  }
});
