import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Issue } from '@yaltaan/core/issue';
import { fc } from '@yaltaan/testing';

import { overlaps } from './diagnostics.ts';
import {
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

test('different literal names decide overlap before asking about a list length again', () => {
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
            get targets() {
              from = i;
              return rule.targets;
            },
            get reads() {
              const pair = String(from) + '/' + String(i);
              assert.ok(!visits.has(pair), pair);
              visits.add(pair);
              return rule.reads;
            },
          },
        ]),
      );
      const cycle = ruleCycle(named);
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
  assert.equal(withContext(null, () => give([])).required, undefined);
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
