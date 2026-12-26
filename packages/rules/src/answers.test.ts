import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

import type { Issue } from '@yaltaan/core/issue';
import { fc } from '@yaltaan/testing';

import { overlaps } from './diagnostics.ts';
import {
  aggregate,
  allOrNone,
  anyElement,
  assertDeclaredReads,
  atLeast,
  checkRules,
  each,
  explainRequired,
  mutuallyExclusive,
  ordered,
  refine,
  requiredIf,
  ruleCycle,
  unique,
  when,
  withContext,
  type Rule,
} from './index.ts';

const give = (issues: readonly Issue[]): Rule => ({ reads: [[]], targets: [[]], check: () => issues });
const select = (...rules: Rule[]): Rule => when([], new Map([[true, rules]]));

test('a custom rule has no diagnostic metadata even before the first built-in rule', () => {
  const rule = Object.defineProperty(give([]), 'undefined', { get: () => assert.fail('foreign property') });
  const observations: PropertyKey[] = [];
  const observed = new Proxy(rule, {
    getOwnPropertyDescriptor(target, key) {
      observations.push(key);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  const base = { version: 1, vendor: 'test', validate: (value: unknown) => ({ value }) } as const;
  refine({ '~standard': base }, [observed]);
  const first = observations.splice(0);
  refine({ '~standard': base }, [observed]);
  assert.deepEqual(observations, first);
  assert.deepEqual(explainRequired([rule], {}), []);
  assert.deepEqual(checkRules([rule], {}), []);
  assert.deepEqual(withContext(null, () => rule).check({}), []);
});

test('the name of a field rule agrees with its issue code', () => {
  const paths = [['a'], ['b']];
  for (const [rule, input] of [
    [allOrNone(paths), { a: 1 }],
    [atLeast(2, paths), { a: 1 }],
    [mutuallyExclusive(paths), { a: 1, b: 2 }],
  ] as const) {
    const [issue] = rule.check(input);
    assert.ok(issue);
    assert.equal(rule.name, issue.code);
  }
});

test('a branch counts its errors and warnings against the outer limits in source order', () => {
  const count = fc.constantFrom(0, 1, 499, 500, 999, 1000, 1001);
  fc.assert(
    fc.property(count, count, count, count, (first, second, third, fourth) => {
      const errors = (n: number): Issue[] => Array<Issue>(n).fill({ code: 'error', path: [] });
      const warnings = (n: number): Issue[] => Array<Issue>(n).fill({ code: 'warn', path: [], severity: 'warning' });
      const before = errors(first);
      const middle = [...warnings(second), ...errors(third)];
      const after = [...warnings(fourth), { code: 'end', path: [] }];
      const expected: Issue[] = [];
      let soft = 0;
      let hard = 0;
      for (const issue of [...before, ...middle, ...after]) {
        if (issue.severity === 'warning') {
          if (++soft > 1000) continue;
        } else if (++hard > 1000) {
          expected.push({ code: 'rules.too_many_issues', path: [], params: { maximum: 1000 } });
          break;
        }
        expected.push(issue);
      }
      const tail = {
        ...give(after),
        check: () => {
          assert.ok(first + third <= 1000, 'ran a rule after the overflow');
          return after;
        },
      };
      const rules = [select(give(before)), select(give(middle)), tail];
      assert.deepEqual(checkRules(rules, true), expected);
    }),
    {
      examples: [
        [500, 0, 500, 0],
        [999, 1000, 2, 0],
        [0, 1000, 0, 1],
      ],
    },
  );
});

test('each and checkRules keep the receiver and snapshot a replacement check, even on a composed rule', () => {
  const rule = select();
  const cause = {};
  const view = { code: 'note', path: ['a'], params: { n: 1 }, severity: 'warning', cause } as const;
  const source = Object.freeze(Object.create(view)) as Issue;
  Object.defineProperty(rule, 'check', {
    value(this: Rule) {
      assert.equal(this, rule);
      return [source];
    },
  });
  assert.deepEqual(checkRules([rule], true), [view]);
  assert.deepEqual(
    each([], [rule]).check([true, true]),
    [0, 1].map((i) => ({ ...view, path: [i, 'a'] })),
  );
});

test('a rule list length must be an integer in the closed interval, without coercion or iteration', () => {
  for (const length of [-1, 0.5, '1', NaN, 1_000_001]) {
    const issues = new Proxy<Issue[]>([], {
      get: (_, key) => (key === 'length' ? length : assert.fail('read before checking length')),
    });
    assert.throws(() => checkRules([give(issues)], null), RangeError);
    assert.throws(() => each([], [give(issues)]).check([true]), RangeError);
  }
  const issues = new Array<Issue>(1_000_000).fill({ code: 'bad', path: [] }, 0, 1001);
  Object.defineProperty(issues, Symbol.iterator, { get: () => assert.fail('iterator') });
  assert.equal(checkRules([give(issues)], null).length, 1001);
});

test('issue count errors give the limit and the received count without coercing a proxy result', () => {
  for (const length of [1_000_001, -1, 0.5, NaN, Object.create(null) as object]) {
    const list = new Proxy<Issue[]>([], { get: () => length });
    const expected = typeof length === 'number' ? length : 'object';
    const invalid = (e: unknown) => e instanceof RangeError && e.message === `issues 0..1000000, received ${expected}`;
    assert.throws(() => checkRules([give(list)], true), invalid);
    assert.throws(() => each([], [select(give(list))]).check([true]), invalid);
    const path = new Proxy<number[]>([], { get: () => length });
    assert.throws(
      () => each([], [give([{ code: 'e', path }])]).check([true]),
      (e) => e instanceof RangeError && e.message === `path length 0..1000000, received ${expected}`,
    );
  }
});

test('each counts every retained prefix across rows, including the one that exhausts the budget', () => {
  const first = { code: 'first', path: [0] };
  const last = { code: 'last', path: new Array<number>(999_996) };
  Object.defineProperty(last.path, 0, { get: () => assert.fail('copied past the budget') });
  const rule = each(['lines'], [{ ...give([]), check: (row) => [row ? first : last] }]);
  // Two list names, two row indexes and 999,997 supplied segments.
  assert.throws(() => rule.check({ lines: [true, false] }), RangeError);
});

test('an exhausted path budget reports the cumulative length even when the next path is empty', () => {
  const warning = { code: 'w', severity: 'warning', path: Array<number>(998).fill(0) } as const;
  const full = give(Array<Issue>(1000).fill(warning));
  const rule = each(['lines'], [full, select(give([warning])), give([{ code: 'e', path: [] }])]);
  assert.throws(
    () => rule.check({ lines: [true] }),
    (e) => e instanceof RangeError && e.message === 'path segments 0..1000000, received 1000002',
  );
});

test('a discarded warning or overflow marker never needs its relative path in a composition', () => {
  const unused = new Proxy<number[]>([], { get: () => assert.fail('read a discarded path') });
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 1000 }), fc.boolean(), fc.boolean(), (split, overflow, branch) => {
      const warnings = Array.from({ length: 1000 }, (_, i): Issue => ({ code: 'w', severity: 'warning', path: [i] }));
      const errors = Array<Issue>(overflow ? 1000 : 1).fill({ code: 'e', path: [] });
      const tail = give([
        ...warnings.slice(split),
        { code: 'ignored', severity: 'warning', path: unused },
        { code: 'last', path: overflow ? unused : ['end'] },
      ]);
      const inner = [give(warnings.slice(0, split)), give(errors), branch ? select(tail) : tail];
      const rule = withContext(inner, (rules) => each(['lines'], rules));
      const expected = [...warnings.slice(0, split), ...errors, ...warnings.slice(split)].map((issue) => ({
        ...issue,
        path: ['lines', 0, ...issue.path],
      }));
      assert.deepEqual(checkRules([rule], { lines: [true] }), [
        ...expected,
        overflow
          ? { code: 'rules.too_many_issues', path: [], params: { maximum: 1000 } }
          : { code: 'last', path: ['lines', 0, 'end'] },
      ]);
    }),
    {
      numRuns: 15,
      examples: [
        [0, true, true],
        [1000, false, false],
        [999, true, false],
      ],
    },
  );
});

test('an element declaration covers exactly the indices that change an empty array length', () => {
  const item = [{ key: 'id' }];
  const index = fc.oneof(
    fc.integer(),
    fc.string(),
    fc.constantFrom(-1, -0, 0.1, '01', '-0', 4294967294, 4294967295, Symbol()),
  );
  fc.assert(
    fc.property(index, (key) => {
      const list: unknown[] = [];
      Object.defineProperty(list, key, { value: 0 });
      assert.equal(overlaps(item, [key]), list.length !== 0);
      assert.equal(overlaps([key], item), list.length !== 0);
    }),
    { examples: [[-1], [4294967294], [4294967295], ['01'], ['length'], [0.1]] },
  );
});

test('two keyed declarations overlap by SameValueZero or a wildcard on either side', () => {
  const shared = {};
  assert.deepEqual(anyElement, { key: undefined });
  const keys = [undefined, 0, -0, NaN, null, '', '0', shared, {}];
  for (const x of keys) {
    for (const y of keys) {
      assert.equal(overlaps([{ key: x }], [{ key: y }]), x === undefined || y === undefined || [x].includes(y));
    }
  }
});

test('path names coincide exactly when property access reaches the same own key', () => {
  const keys = [0, -0, '0', NaN, 'NaN', 'length', Symbol('x'), 'Symbol(x)', Symbol('x')];
  for (const x of keys) {
    for (const y of keys) assert.equal(overlaps([x], [y]), Object.hasOwn({ [x]: true }, y));
  }
});

test('overlap after a prefix agrees with comparing the sliced path, including a whole-object read', () => {
  const part = fc.constantFrom(0, '0', 'a', 'b', 'length', { key: undefined }, { key: 'id' });
  const path = fc.array(part, { maxLength: 4 });
  fc.assert(
    fc.property(path, path, path, fc.boolean(), (prefix, actual, declared, whole) => {
      const both = [...prefix, ...actual];
      assert.equal(
        overlaps(both, declared, whole, prefix.length),
        overlaps(both.slice(prefix.length), declared, whole),
      );
    }),
    {
      examples: [
        [['a'], [], ['b'], true],
        [['a'], ['length'], [{ key: undefined }, 'b'], false],
      ],
    },
  );
});

test('construction errors identify the argument that failed', () => {
  const cases: readonly [() => unknown, string][] = [
    [() => each([], [{} as Rule]), 'function'],
    [() => each([], [null as never]), 'function'],
    [() => each([], [{ ...give([]), required: false as never }]), 'function'],
    [() => withContext(null, () => ({ ...give([]), check: null as never })), 'function'],
    [() => each([], [{ reads: [], targets: [], check: null as never, required: () => [] }]), 'function'],
    [() => each([], [{ ...give([]), reads: null as never }]), 'reads and targets'],
    [() => each([], [{ ...give([]), targets: null as never }]), 'reads and targets'],
    [() => allOrNone({ length: 2, 0: [], 1: [] } as never), '2 path'],
    [() => each('x' as never, []), 'path'],
    [() => allOrNone([['one']]), '2 path'],
    [() => each([], [{ check: () => [] } as unknown as Rule]), 'reads and targets'],
    [() => each([], {} as never), 'array of rules'],
    [() => atLeast(-1, [['one']]), 'whole number'],
    [() => when([], new Map([[{} as never, []]])), 'primitive key'],
    [() => when([], new Map([[give as never, []]])), 'primitive key'],
    [() => refine(null as never, []), 'Standard Schema'],
  ];
  for (const [build, word] of cases) {
    assert.throws(build, (error) => error instanceof TypeError && error.message.includes(word));
  }
});

test('a path comparison asks for the length once', () => {
  let reads = 0;
  const path = new Proxy(['length'], {
    get(target, key) {
      if (key === 'length') reads++;
      return Reflect.get(target, key);
    },
  });
  assert.equal(overlaps(path, ['other']), false);
  assert.equal(reads, 1);
});

test('a cycle is found exactly when a node reaches itself, and no ordered pair is visited twice', () => {
  fc.assert(
    fc.property(fc.array(fc.nat({ max: 255 }), { maxLength: 8 }), (edges) => {
      const visits = new Set<string>();
      const reaches = edges.map((mask) => edges.map((_, j) => Boolean(mask & (1 << j))));
      const rules = edges.map((_, i): Rule => ({
        ...give([]),
        reads: edges.map((_, j) => [j]).filter((_, j) => reaches[j]![i] && j !== i),
        targets: [[i]],
      }));
      let from = -1;
      const named = Object.fromEntries(
        rules.map((rule, i) => [
          String(i),
          {
            ...rule,
            targets: new Proxy(rule.targets, {
              get(target, key) {
                if (key === 'length') from = i;
                return Reflect.get(target, key);
              },
            }),
            reads: new Proxy(rule.reads, {
              get(target, key) {
                if (key === 'length') {
                  const pair = String(from) + '/' + String(i);
                  assert.ok(!visits.has(pair), pair);
                  visits.add(pair);
                }
                return Reflect.get(target, key);
              },
            }),
          },
        ]),
      );
      const cycle = ruleCycle(named);
      if (edges.length > 1) assert.ok(visits.size > 0);
      for (let i = 0; i < edges.length; i++) reaches[i]![i] = false;
      for (const [via, row] of reaches.entries()) {
        for (const start of reaches) {
          if (start[via]) row.forEach((value, j) => (start[j] ||= value));
        }
      }
      assert.equal(
        !!cycle,
        reaches.some((row, i) => row[i]),
      );
      if (cycle) {
        assert.equal(cycle[0], cycle.at(-1));
        assert.equal(new Set(cycle).size, cycle.length - 1);
        for (let i = 1; i < cycle.length; i++) assert.ok(edges[Number(cycle[i - 1])]! & (1 << Number(cycle[i])));
      }
    }),
    { examples: [[[2, 4, 0, 0]], [[6, 4, 0, 0]], [[2, 4, 2]]] },
  );
});

test('only an array can be blank by its length', () => {
  assert.deepEqual(atLeast(0, [['a']]).check({}), []);
  const minimum = atLeast(1, [['a']]);
  for (const a of [{ length: 0 }, new Uint8Array(), () => {}, new String('')]) {
    assert.deepEqual(minimum.check({ a }), []);
  }
});

test('context preserves the checks that already own fresh issues', () => {
  const unnamed = withContext(null, () => give([]));
  assert.equal(unnamed.required, undefined);
  assert.equal(Object.hasOwn(unnamed, 'name'), false);
  const branch = select(give([{ code: 'note', path: [] }]));
  const list = each([], [branch]);
  for (const rule of [branch, list]) assert.equal(withContext(rule, (child) => child).check, rule.check);
});

test('unique declares the comparison and identity paths and probes only the indices in the list', () => {
  const rule = unique(['rows'], ['label'], { identity: ['id'] });
  const label = ['rows', anyElement, 'label'];
  assert.deepEqual(rule.reads, [label, ['rows', anyElement, 'id']]);
  assert.deepEqual(rule.targets, [['rows'], label]);
  const rows = new Proxy(
    [
      { id: 'a', label: 0 },
      { id: 'b', label: -0 },
    ],
    {
      getOwnPropertyDescriptor(target, key) {
        assert.notEqual(key, String(target.length));
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    },
  );
  assert.deepEqual(each(['rows'], [give([])]).check({ rows }), []);
  assert.deepEqual(
    rule.check({ rows }),
    rows.map(({ id }, index) => ({
      code: 'rules.unique',
      path: ['rows', { key: id, index }, 'label'],
    })),
  );
});

test('equal unsupported values and mixed dates fail the natural order check without coercion', () => {
  const rule = ordered(['start'], ['end']);
  const opaque = { valueOf: () => assert.fail('coercion') };
  for (const [start, end] of [
    [true, true],
    [opaque, opaque],
    [0, new Date(1)],
    [new Date(0), 1],
  ]) {
    assert.deepEqual(rule.check({ start, end }), [{ code: 'rules.ordered', path: ['end'] }]);
  }
});

test('the last required field ends both the nested walk and the enclosing one', () => {
  const full = { ...give([]), required: () => Array.from({ length: 1000 }, (_, i) => [i]) };
  const more = { ...give([]), required: () => assert.fail('visited after the last explanation') };
  assert.equal(explainRequired([each([], [select(full)]), more], [true, true]).length, 1000);
  const explanations = explainRequired([select(full), more], true);
  assert.equal(explanations.length, 1000);
  assert.equal(explanations[0]!.rule, 'custom');
});

test('the trace distinguishes own list data from inherited methods', () => {
  const size = {
    ...give([]),
    reads: [],
    check: (values: unknown) => {
      void (values as unknown[]).length;
      return [];
    },
  };
  assert.throws(() => assertDeclaredReads(size, []), /length/);
  const own = {
    ...size,
    check: (values: unknown) => {
      void (values as unknown[]).map;
      return [];
    },
  };
  assertDeclaredReads(own, []);
  assert.throws(() => assertDeclaredReads(own, Object.defineProperty([], 'map', { value: 1 })), /map/);
});

test('traced lists and records agree with the language on membership and their own descriptors', () => {
  const list = Object.defineProperty(['x'], 'hidden', { value: 1, writable: true, configurable: true });
  for (const values of [list, { length: 1 }])
    assertDeclaredReads(
      {
        ...give([]),
        check(value) {
          const view = value as string[];
          for (const key of [0, 1, 'hidden', 'length', 'map']) {
            assert.equal(key in view, key in values);
            assert.deepEqual(Object.getOwnPropertyDescriptor(view, key), Object.getOwnPropertyDescriptor(values, key));
          }
          assert.equal(Object.getPrototypeOf(view), Object.getPrototypeOf(values));
          return [];
        },
      },
      values,
    );
});

function once<T extends object>(record: T): T {
  const seen = new Set<PropertyKey>();
  return new Proxy(record, {
    get(target, key, receiver) {
      if (Object.hasOwn(target, key)) {
        assert.ok(!seen.has(key), `second read of ${String(key)}`);
        seen.add(key);
      }
      return Reflect.get(target, key, receiver);
    },
  });
}

test('the captured condition runs as a function and the validator as a method', () => {
  const condition = once({
    reads: [['sent']],
    when(value: unknown) {
      assert.equal(this, undefined);
      return value === true;
    },
  });
  const base = once({
    version: 1 as const,
    vendor: 'test',
    validate(value: unknown) {
      assert.equal(this, base);
      return { value };
    },
  });
  const rule = requiredIf(condition, [['tracking']]);
  const schema = refine({ '~standard': base }, [rule]);
  for (const sent of [true, false]) {
    assert.deepEqual(
      schema['~standard'].validate({ sent }),
      sent ? { issues: [{ message: 'rules.required_if', path: ['tracking'] }] } : { value: { sent } },
    );
  }
});

test('each builder uses the rule members it checked, even across repeated calls', () => {
  const make = () => {
    const rule: Rule = once({
      reads: [['x']],
      targets: [['y']],
      check() {
        assert.equal(this, rule);
        return [{ code: 'missing', path: ['y'] }];
      },
      required() {
        assert.equal(this, rule);
        return [['y']];
      },
    });
    return rule;
  };
  for (const rule of [each([], [make()]), select(make()), withContext(null, make)]) {
    const values = rule.reads[0]!.includes(anyElement) ? [true] : true;
    for (let i = 0; i < 2; i++) {
      assert.equal(rule.check(values)[0]?.code, 'missing');
      assert.deepEqual(
        rule.required!(values),
        rule.check(values).map((issue) => issue.path),
      );
    }
  }
  const base = { version: 1, vendor: 'test', validate: (value: unknown) => ({ value }) } as const;
  assert.ok('issues' in refine({ '~standard': base }, [make()])['~standard'].validate(true));
});

test('diagnostics use one declaration per rule and one derivation per visit', () => {
  const rule: Rule = {
    ...give([]),
    name: 'custom.x',
    reads: [['x']],
    targets: [['x'], ['y']],
    check(value) {
      void (value as { x: unknown }).x;
      return [];
    },
    required(values) {
      assert.notEqual(values, undefined);
      return [['x'], ['y']];
    },
  };
  assert.deepEqual(
    explainRequired([once(rule)], {}).map((r) => r.rule),
    ['custom.x', 'custom.x'],
  );
  assertDeclaredReads(once(rule), {});
  assert.equal(ruleCycle({ a: once(rule), b: once(give([])), c: once(give([])) })?.length, 3);
  assert.equal(overlaps([once({ key: NaN })], [once({ key: NaN })]), true);
  assert.equal(overlaps(once(['length']), once([anyElement])), true);
});

test('duplicate reports use the row first seen, in discovery order, including later repeats', () => {
  assert.deepEqual(unique([], []).check([once([1])]), []);
  fc.assert(
    fc.property(fc.array(fc.nat({ max: 5 })), (keys) => {
      const rows = keys.map((sku, index) => ({ sku, id: 'line-' + index }));
      const expected = keys.flatMap((sku, i) => {
        const first = keys.indexOf(sku);
        if (first === i) return [];
        return keys.indexOf(sku, first + 1) === i ? [first, i] : [i];
      });
      const list = once(rows);
      assert.deepEqual(
        unique([], ['sku'], { identity: ['id'] }).check(list),
        expected.map((index) => ({ code: 'rules.unique', path: [{ key: rows[index]!.id, index }, 'sku'] })),
      );
    }),
    { examples: [[[1, 2, 2, 1, 2]]] },
  );
});

test('a group must yield enough paths even when an array subclass advertises more', () => {
  class Short extends Array<string[]> {
    override [Symbol.iterator]() {
      return this.slice(0, 1).values();
    }
  }
  assert.throws(() => allOrNone(new Short(['a'], ['b'])), /2 path/);
});

test('all option functions run as plain calls', () => {
  const calls: [string, unknown][] = [];
  const option = <T>(name: string, answer: T) =>
    function (this: unknown): T {
      calls.push([name, this]);
      return answer;
    };
  const base = { version: 1, vendor: 'test', validate: (value: unknown) => ({ value }) } as const;
  const rules = [
    requiredIf({ reads: [[]], when: option('when', true) }, [[0]]),
    atLeast(1, { list: [], where: option('where', true) }),
    unique([], [], { by: option('by', 1) }),
    ordered([0], [0], { compare: option('compare', 0) }),
    aggregate([], { initial: 0, reduce: option('reduce', 1), check: option('check', true) }),
    give([{ code: 'app.note', path: [{ key: 'a' }] }]),
  ];
  refine({ '~standard': base }, rules, {
    format: option('format', 'note'),
    resolveKey: option('resolveKey', 0),
  })['~standard'].validate([1]);
  const names = ['when', 'where', 'by', 'compare', 'reduce', 'check', 'format', 'resolveKey'];
  assert.deepEqual(
    calls,
    names.map((name) => [name, undefined]),
  );
});

test('capturing methods observes no properties of either function', () => {
  const opaque = <T extends object>(method: T) =>
    new Proxy(method, {
      get: (_, key) => assert.fail('read ' + String(key)),
      getOwnPropertyDescriptor: (_, key) => assert.fail('inspected ' + String(key)),
      getPrototypeOf: () => assert.fail('inspected prototype'),
    });
  const rule: Rule = {
    reads: [],
    targets: [[]],
    check: opaque(function (this: Rule) {
      assert.equal(this, rule);
      return [];
    }),
    required: opaque(function (this: Rule) {
      assert.equal(this, rule);
      return this.targets;
    }),
  };
  const list = each([], [rule]);
  assert.deepEqual(list.check([1]), []);
  assert.deepEqual(list.required!([1]), [[0]]);
});

test('refine returns the very value or issues observed on the first read', () => {
  fc.assert(
    fc.property(fc.integer(), fc.boolean(), (x, accepted) => {
      const value = { x };
      const issues = [{ message: 'invalid' }];
      const validate = () => (accepted ? once({ value }) : once({ issues }));
      const base = { version: 1, vendor: 'test', validate } as const;
      const result = refine({ '~standard': base }, [atLeast(1, [['x']])])['~standard'].validate(null);
      assert.ok(!(result instanceof Promise));
      if (accepted) {
        assert.equal(result.issues, undefined);
        assert.equal(result.value, value);
      } else {
        assert.equal(result.issues, issues);
      }
    }),
  );
});

test('refine checks the accepted value for every falsy Standard Schema issues field', async () => {
  for (const issues of [undefined, null, false, 0, -0, NaN, 0n, '']) {
    for (const delayed of [false, true]) {
      const validate = (value: unknown) => {
        const answer = once({ value, issues: issues as undefined });
        return delayed ? Promise.resolve(answer) : answer;
      };
      const base = { version: 1, vendor: 'test', validate } as const;
      const schema = refine({ '~standard': base }, [atLeast(1, [['x']])]);
      const value = { x: 1 };
      assert.deepEqual(await schema['~standard'].validate(value), { value });
      assert.deepEqual(await schema['~standard'].validate({}), {
        issues: [{ message: 'rules.at_least', path: ['x'] }],
      });
    }
  }
});

for (const second of ['substitutes a value', 'throws']) {
  test(`refine checks what await gives even if a second read of then ${second}`, async () => {
    const rule = atLeast(1, [['x']]);
    await fc.assert(
      fc.asyncProperty(fc.option(fc.integer()), async (x) => {
        const value = x === null ? {} : { x };
        let reads = 0;
        const answer = Promise.resolve({
          value,
          get then(): unknown {
            if (++reads === 1) return undefined;
            if (second === 'throws') throw new Error('second then');
            return (resolve: (result: unknown) => void) => resolve({ value: { x: 1 } });
          },
        });
        const base = { version: 1, vendor: 'test', validate: () => answer } as const;
        const expected = (await answer).value;
        const result = await refine({ '~standard': base }, [rule])['~standard'].validate(null);
        if (rule.check(expected).length) {
          assert.deepEqual(result, { issues: [{ message: 'rules.at_least', path: ['x'] }] });
        } else {
          assert.equal(result.issues, undefined);
          assert.equal(result.value, expected);
        }
        assert.equal(reads, 1);
      }),
      { examples: [[null]] },
    );
  });
}

test('refine reads the then of a promise subclass once, as await does', async () => {
  class Answer extends Promise<{ value: number }> {}
  let reads = 0;
  const answer = Object.defineProperty(new Answer((resolve) => resolve({ value: 1 })), 'then', {
    get() {
      assert.equal(++reads, 1);
      return Promise.prototype.then;
    },
  });
  const base = { version: 1, vendor: 'test', validate: () => answer } as const;
  assert.deepEqual(await refine({ '~standard': base }, [])['~standard'].validate(null), { value: 1 });
  assert.equal(reads, 1);
});

test('a non-callable then leaves validation synchronous', () => {
  for (const then of [undefined, null, 0, true, 'then', {}]) {
    const validate = () => once({ __proto__: Promise.prototype, value: 1, then });
    const base = { version: 1, vendor: 'test', validate } as const;
    assert.deepEqual(refine({ '~standard': base }, [])['~standard'].validate(null), { value: 1 });
  }
});

test('refine assimilates the first then as a method in a promise job', async () => {
  let returned = false;
  const answer = once({
    then(resolve: (result: { value: number }) => void) {
      assert.equal(this, answer);
      assert.ok(returned);
      resolve({ value: 1 });
    },
  });
  const validate = () => answer as unknown as Promise<{ value: number }>;
  const base = { version: 1, vendor: 'test', validate } as const;
  const result = refine({ '~standard': base }, [])['~standard'].validate(null);
  returned = true;
  assert.deepEqual(await result, { value: 1 });
});

test('unique reads only identities retained before overflow, including a pair straddling the limit', () => {
  const rule = unique([], ['tag'], { identity: ['id'] });
  for (const count of [999, 1000]) {
    const keys = [...Array<number>(count).fill(1), 2, 2];
    let reads = 0;
    const rows = keys.map((tag, index) => ({
      tag,
      get id() {
        assert.ok(index < 1000, 'read identity past overflow');
        return ++reads;
      },
    }));
    const issues = rule.check(rows);
    assert.equal(reads, 1000);
    assert.equal(issues.length, 1001);
    assert.deepEqual(issues.at(-1), { code: 'rules.too_many_issues', path: [], params: { maximum: 1000 } });
  }
});

test('ordered compares the time stored in dates even with a different getTime or prototype', () => {
  class Shifted extends Date {
    override getTime(): number {
      return 0;
    }
  }
  fc.assert(
    fc.property(fc.integer(), fc.integer(), fc.boolean(), (a, b, strict) => {
      const rule = ordered([0], [1], { strict });
      const first = new Shifted(a);
      const second = new Date(b);
      const expected = strict ? first < second : first <= second;
      assert.equal(rule.check([first, second]).length === 0, expected);
      Object.setPrototypeOf(second, null);
      assert.equal(rule.check([first, second]).length === 0, expected);
    }),
    {
      examples: [
        [2, 1, false],
        [0, 0, false],
        [0, 0, true],
        [0, 1, true],
      ],
    },
  );
  const impostor = Object.create(Date.prototype) as Date;
  assert.deepEqual(ordered([0], [1]).check([impostor, new Date(0)]), [{ code: 'rules.ordered', path: [1] }]);
});

test('ordered compares dates across realms', () => {
  const foreign = runInNewContext('new Date(0)') as Date;
  assert.deepEqual(ordered([0], [1]).check([foreign, new Date(1)]), []);
});
