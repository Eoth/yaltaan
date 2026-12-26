import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Issue } from '@yaltaan/core/issue';
import type { Path } from '@yaltaan/core/path';
import { fc } from '@yaltaan/testing';

import {
  aggregate,
  allOrNone,
  anyElement,
  assertDeclaredReads,
  atLeast,
  atMost,
  checkRules,
  each,
  exactly,
  explainRequired,
  ordered,
  refine,
  requiredIf,
  requiredPaths,
  ruleCycle,
  when,
  unique,
  withContext,
  type Rule,
} from './index.ts';

const total = (limit: number): Rule =>
  aggregate(['lines'], {
    at: ['amount'],
    initial: 0,
    reduce: (sum, amount) => sum + (typeof amount === 'number' ? amount : 0),
    check: (sum) => sum <= limit,
  });

const conditional = (): Rule => requiredIf({ reads: [['on']], when: Boolean }, [['email']]);

test('each checks the remaining path budget before reading the next row', () => {
  const long = Object.defineProperty(new Array<number>(999_999), 0, { get: () => assert.fail('read first') });
  const rule: Rule = { reads: [[]], targets: [[]], check: (value) => [{ code: 'note', path: value ? [0] : long }] };
  const list = each([], [rule]);
  assert.throws(() => list.check([true, false]), RangeError);
  assert.throws(() => list.check([false]), /read first/);
});

test('atMost and aggregate agree with filter and reduce for every threshold and every list', () => {
  fc.assert(
    fc.property(
      fc.array(fc.constantFrom(null, undefined, '', false, 0, 1, -3, 5, [])),
      fc.nat({ max: 8 }),
      (amounts, n) => {
        const values = { lines: amounts.map((amount) => ({ amount })) };
        const numbers = amounts.filter((x): x is number => typeof x === 'number');
        const count = numbers.length;
        const sum = numbers.reduce((a, b) => a + b, 0);
        const maximum = atMost(n, { list: ['lines'], at: ['amount'], where: (x) => typeof x === 'number' });
        const fold = total(n);
        for (const rule of [maximum, fold]) {
          assert.deepEqual(rule.reads, [['lines', anyElement, 'amount']]);
          assert.deepEqual(rule.targets, [['lines']]);
          assertDeclaredReads(rule, values);
          assert.deepEqual(requiredPaths([rule], values), []);
        }
        assert.deepEqual(
          maximum.check(values),
          count <= n ? [] : [{ code: 'rules.at_most', path: ['lines'], params: { maximum: n, count } }],
        );
        assert.deepEqual(fold.check(values), sum <= n ? [] : [{ code: 'rules.aggregate', path: ['lines'] }]);
      },
    ),
  );
});

test('the fold sees nonblank own values once in order and checks even an empty input once', () => {
  const seen: unknown[] = [];
  const fold = aggregate([], {
    initial: 'x',
    reduce: (s, x) => {
      seen.push(x);
      return s + String(x);
    },
    check: (s) => {
      seen.push(s);
      return s === 'x0false';
    },
  });
  const sparse = [, 0, null, '', [], false];
  Object.setPrototypeOf(sparse, { 0: 42 });
  assert.deepEqual(fold.check(sparse), []);
  assert.deepEqual(seen, [0, false, 'x0false']);
  for (const empty of [null, {}, false, 'text', []]) {
    seen.length = 0;
    assert.deepEqual(fold.check(empty), [{ code: 'rules.aggregate', path: [] }]);
    assert.deepEqual(seen, ['x']);
  }
  seen.length = 0;
  let lengths = 0;
  const list = new Proxy(new Array(1_000_001), {
    get: (target, key) => {
      assert.equal(key, 'length');
      lengths++;
      return target.length;
    },
  });
  for (const rule of [fold, atMost(1, { list: [] })]) {
    lengths = 0;
    assert.deepEqual(rule.check(list), [{ code: 'rules.too_large', path: [], params: { maximum: 1_000_000 } }]);
    assert.equal(lengths, 1);
  }
  assert.deepEqual(seen, []);
  assert.deepEqual(total(0).check({ lines: new Array(1_000_000) }), []);
});

test('cases are a snapshot of a Map, with no coercion, inherited fields or inactive calls', () => {
  const other: Rule = {
    reads: [['unused']],
    targets: [['other']],
    check: () => assert.fail(),
    required: () => assert.fail(),
  };
  const yes = [conditional()];
  const keys = [0, NaN, undefined, 1n, Symbol('x'), false, '__proto__', null];
  for (const key of keys) {
    const cases = new Map([
      [key, [...yes]],
      ['else', [other]],
    ]);
    const branch = when(['kind'], cases);
    cases.get(key)!.pop();
    cases.clear();
    assert.deepEqual(branch.reads, [['kind'], ['on'], ['email'], ['unused']]);
    assert.deepEqual(branch.targets, [['email'], ['other']]);
    const input = { kind: key === 0 ? -0 : key, on: true };
    assert.deepEqual(branch.check(input), [{ code: 'rules.required_if', path: ['email'] }]);
    assert.deepEqual(requiredPaths([branch], input), [['email']]);
    assert.deepEqual(branch.check({ kind: { toString: () => assert.fail() }, on: true }), []);
    assert.deepEqual(
      branch.check(Object.create({ kind: key }, { on: { value: true } })),
      key === undefined ? yes[0]!.check(input) : [],
    );
    assertDeclaredReads(branch, input);
  }
});

test('a context builds once, preserves the receiver and binds its requirements as well as its issues', () => {
  let builds = 0;
  const rule: Rule = {
    name: 'app.vat',
    reads: [],
    targets: [['vat']],
    check() {
      assert.equal(this, rule);
      return [{ code: 'app.vat', path: ['vat'] }];
    },
    required() {
      assert.equal(this, rule);
      return this.targets;
    },
  };
  const bound = withContext(0, (n) => {
    assert.equal(n, 0);
    builds++;
    return rule;
  });
  assert.equal(builds, 1);
  assert.equal(bound.name, rule.name);
  assert.deepEqual(bound.reads, []);
  assert.deepEqual(bound.targets, rule.targets);
  assert.deepEqual(bound.check({}), rule.check({}));
  assert.deepEqual(explainRequired([bound], {}), [{ path: ['vat'], rule: 'app.vat', values: [], contexts: [0] }]);
  assertDeclaredReads(bound, {});
  assert.equal(builds, 1);
  const nested = withContext(1, () => withContext(2, conditional));
  assert.deepEqual(explainRequired([nested], { on: true })[0]?.contexts, [1, 2]);
});

test('nested lists agree with flatMap, including keyed evidence, target paths and Standard Schema indexes', () => {
  const keyed = { identity: ['id'] };
  const item = fc.record({
    id: fc.integer(),
    kind: fc.constantFrom('bill', 'other'),
    on: fc.boolean(),
    email: fc.constantFrom('', 'x'),
    lines: fc.array(fc.record({ amount: fc.integer({ min: 0, max: 5 }) })),
  });
  const group = fc.record({ id: fc.integer(), rows: fc.array(item, { maxLength: 4 }) });
  const branch = withContext(5, (limit) =>
    when(['kind'], new Map([['bill', [conditional(), total(limit), atMost(1, { list: ['lines'] })]]])),
  );
  const nested = each([], [each(['rows'], [branch], keyed)], keyed);
  const schema = refine({ '~standard': { version: 1, vendor: 'test', validate: (value: unknown) => ({ value }) } }, [
    nested,
  ]);
  fc.assert(
    fc.property(fc.array(group, { minLength: 1, maxLength: 4 }), (groups) => {
      const expected = groups.flatMap((g, i) =>
        g.rows.flatMap((row, j) => {
          const prefix = [{ key: g.id, index: i }, 'rows', { key: row.id, index: j }];
          if (row.kind !== 'bill') return [];
          const count = row.lines.length;
          return [
            ...(!row.email && row.on ? [{ code: 'rules.required_if', path: [...prefix, 'email'] }] : []),
            ...(row.lines.reduce((a, b) => a + b.amount, 0) > 5
              ? [{ code: 'rules.aggregate', path: [...prefix, 'lines'] }]
              : []),
            ...(count > 1
              ? [{ code: 'rules.at_most', path: [...prefix, 'lines'], params: { maximum: 1, count } }]
              : []),
          ];
        }),
      );
      const reasons = groups.flatMap((g, i) =>
        g.rows.flatMap((row, j) => {
          const prefix = [{ key: g.id, index: i }, 'rows', { key: row.id, index: j }];
          return row.kind === 'bill' && row.on
            ? [
                {
                  path: [...prefix, 'email'],
                  rule: 'rules.required_if',
                  contexts: [5],
                  values: [
                    { path: [...prefix, 'kind'], value: 'bill' },
                    { path: [...prefix, 'on'], value: true },
                  ],
                },
              ]
            : [];
        }),
      );
      assertDeclaredReads(nested, groups);
      const first = checkRules([nested], groups);
      assert.deepEqual(first, expected);
      assert.deepEqual(checkRules([nested], groups), first);
      assert.deepEqual(explainRequired([nested], groups), reasons);
      assert.deepEqual(
        requiredPaths([nested], groups),
        reasons.map((r) => r.path),
      );
      for (const { path } of [...expected, ...reasons]) {
        assert.ok(
          nested.targets.some((t) => t.length === path.length && t.every((s, i) => s === anyElement || s === path[i])),
        );
      }
      assert.deepEqual(
        schema['~standard'].validate(groups),
        expected.length === 0
          ? { value: groups }
          : {
              issues: expected.map(({ code, path }) => ({
                message: code,
                path: path.map((s) => (typeof s === 'object' ? s.index : s)),
              })),
            },
      );
    }),
  );
});

test('evidence uses the values that decided, in order, even for an already filled target', () => {
  let reads = 0;
  const why = explainRequired([conditional()], {
    get on() {
      return ++reads;
    },
    get email() {
      return assert.fail();
    },
  });
  assert.equal(reads, 1);
  assert.deepEqual(why, [
    { path: ['email'], rule: 'rules.required_if', values: [{ path: ['on'], value: 1 }], contexts: [] },
  ]);
  const paths = [['a'], ['b']];
  const group = [allOrNone(paths), atLeast(2, paths), exactly(2, paths), atMost(2, paths)];
  const values = [
    { path: ['a'], value: false },
    { path: ['b'], value: undefined },
  ];
  assert.deepEqual(
    explainRequired(group, { a: false }),
    [
      ['rules.all_or_none', 'b'],
      ['rules.at_least', 'a'],
      ['rules.at_least', 'b'],
      ['rules.exactly', 'a'],
      ['rules.exactly', 'b'],
    ].map(([rule, field]) => ({ path: [field], rule, values, contexts: [] })),
  );
  assert.deepEqual(explainRequired([conditional()], { on: true, email: 'filled' })[0]?.path, ['email']);
  assert.deepEqual(explainRequired([conditional()], { on: false }), []);
});

test('caps and the first unread element survive every composition', () => {
  const many = Array.from({ length: 1001 }, () => ({ on: true }));
  const branch = when(['kind'], new Map([[undefined, [each(['rows'], [conditional()])]]]));
  const input = { rows: many };
  assert.deepEqual(branch.check(input).at(-1), { code: 'rules.too_many_issues', path: [], params: { maximum: 1000 } });
  Object.defineProperty(many, 1000, { get: () => assert.fail() });
  const explanations = explainRequired([branch, conditional()], input);
  assert.equal(explanations.length, 1000);
  assert.deepEqual(
    explanations.map((r) => r.path),
    requiredPaths([branch], input),
  );
  assert.deepEqual(explainRequired([branch], { rows: new Array(1_000_001) }), []);
});

test('a declaration cannot hide a read in another branch, another row rule or an identically printed symbol', () => {
  const liar: Rule = {
    reads: [],
    targets: [],
    check: (v) => {
      void (v as { on: boolean }).on;
      return [];
    },
  };
  const hidden = each(['groups'], [each(['rows'], [when(['kind'], new Map([[true, [liar, conditional()]]]))])]);
  for (const rule of [hidden, withContext(0, () => hidden)]) {
    assert.throws(() => assertDeclaredReads(rule, { groups: [{ rows: [{ kind: true, on: true }] }] }), /on/);
  }
  // The enclosing list declared its reads at construction, even if the child now declares more.
  const reads = [['other']];
  const parent = each([], [{ ...liar, reads }]);
  reads.push(['on']);
  assert.throws(() => assertDeclaredReads(parent, [{ on: true }]), /0\.on/);
  const symbol = Symbol('secret');
  assert.throws(
    () =>
      assertDeclaredReads(
        {
          reads: [[Symbol('secret')]],
          targets: [],
          check: (v) => {
            void (v as Record<symbol, unknown>)[symbol];
            return [];
          },
        },
        {},
      ),
    /secret/,
  );
});

test('conditional contact rules and a count agree on optional strings but can disagree on raw values', () => {
  const pair = [
    requiredIf({ reads: [['email']], when: (x) => !x }, [['phone']]),
    requiredIf({ reads: [['phone']], when: (x) => !x }, [['email']]),
  ];
  const count = atLeast(1, [['phone'], ['email']]);
  const contact = fc.record({ phone: fc.string(), email: fc.string() }, { requiredKeys: [] });
  fc.assert(
    fc.property(contact, (values) => {
      const valid = Boolean(values.phone || values.email);
      assert.equal(checkRules(pair, values).length === 0, valid);
      assert.equal(count.check(values).length === 0, valid);
    }),
  );
  assert.deepEqual(requiredPaths(pair, {}), [['phone'], ['email']]);
  assert.deepEqual(requiredPaths([count], {}), []);
  for (const values of [{ phone: [], email: [] }, { phone: false }]) {
    assert.notEqual(checkRules(pair, values).length === 0, count.check(values).length === 0);
  }
});

test('cycles report just the closed walk through overlapping declarations, without calling a rule', () => {
  const link = (a: string, b: string): Rule => requiredIf({ reads: [[a]], when: () => assert.fail() }, [[b]]);
  assert.deepEqual(
    ruleCycle({
      start: { reads: [], targets: [['a']], check: () => [] },
      ab: link('a', 'b'),
      bc: link('b', 'c'),
      ca: link('c', 'a'),
    }),
    ['ab', 'bc', 'ca', 'ab'],
  );
  const list = each(['rows'], [link('x', 'y')]);
  const back: Rule = { reads: [['rows', 0, 'y']], targets: [['rows', 1, 'x']], check: () => assert.fail() };
  assert.deepEqual(ruleCycle({ list, back }), ['list', 'back', 'list']);
  assert.equal(ruleCycle({ list, back: { ...back, targets: [['rows', 'name', 'x']] } }), undefined);
  assert.equal(ruleCycle({ only: list }), undefined);
  const target = { reads: [['back']], targets: [['rows', anyElement, 'y']], check: () => [] };
  const source = { reads: [['rows', 'name', 'y']], targets: [['back']], check: () => [] };
  assert.equal(ruleCycle({ target, source }), undefined);
  assert.deepEqual(ruleCycle({ target, source: { ...source, reads: [['rows', '0', 'y']] } }), [
    'target',
    'source',
    'target',
  ]);
  const symbols = (read: symbol, write: symbol) => ruleCycle({ a: ordered(['x'], [write]), b: ordered([read], ['x']) });
  const symbol = Symbol('y');
  assert.equal(symbols(symbol, Symbol('y')), undefined);
  assert.deepEqual(symbols(symbol, symbol), ['a', 'b', 'a']);
  const keyed = { ...target, targets: [['rows', { key: NaN }]] };
  assert.deepEqual(ruleCycle({ keyed, source: { ...source, reads: [['rows', { key: NaN }]] } }), [
    'keyed',
    'source',
    'keyed',
  ]);
  assert.equal(ruleCycle({ keyed, source: { ...source, reads: [['rows', { key: 0 }]] } }), undefined);
  assert.equal(ruleCycle({ keyed, source: { ...source, reads: [['rows', Symbol('0')]] } }), undefined);
  assert.deepEqual(ruleCycle({ list, back: { ...back, targets: [['rows']] } }), ['list', 'back', 'list']);
  assert.deepEqual(ruleCycle({ list, back: { ...back, targets: [['rows', { key: 'a' }, 'x']] } }), [
    'list',
    'back',
    'list',
  ]);
});

test('a cycle exists exactly when repeated elimination of sources leaves a nonempty graph', () => {
  fc.assert(
    fc.property(fc.array(fc.array(fc.nat({ max: 9 })), { maxLength: 10 }), (graph) => {
      const names = graph.map((_, i) => String(i));
      const named = Object.fromEntries(
        graph.map((from, i) => [
          i,
          {
            reads: from.map((x) => [x]),
            targets: [[i]],
            check: () => [],
          },
        ]),
      );
      const live = new Set(graph.keys());
      for (const _ of graph) {
        for (const i of live) if (!graph[i]!.some((j) => j !== i && live.has(j))) live.delete(i);
      }
      const cycle = ruleCycle(named);
      assert.equal(cycle !== undefined, live.size !== 0);
      if (cycle) {
        assert.ok(cycle.length >= 3);
        assert.equal(cycle[0], cycle.at(-1));
        for (let i = 1; i < cycle.length; i++)
          assert.ok(graph[names.indexOf(cycle[i]!)]!.includes(Number(cycle[i - 1])));
      }
    }),
  );
});

test('bad configuration fails at construction and callback failures keep their identity', () => {
  const bad = undefined as never;
  for (const build of [
    () => atMost(-1, [['x']]),
    () => atMost(2, [['x']]),
    () => atMost(0.1, { list: [] }),
    () => aggregate([], { initial: 1, reduce: bad, check: Boolean }),
    () => aggregate([anyElement], { initial: 1, reduce: Number, check: Boolean }),
    () => aggregate([], { initial: 1, reduce: Number, check: bad }),
    () => when([], new Map([[1, [bad]]])),
    () => when([], new Map([[{} as never, []]])),
    () => withContext({}, () => bad),
  ])
    assert.throws(build, TypeError);
  const failure = new Error();
  const fail = (): never => {
    throw failure;
  };
  for (const read of [
    () => withContext({}, fail),
    () => aggregate([], { initial: 1, reduce: fail, check: Boolean }).check([1]),
    () => aggregate([], { initial: 1, reduce: Number, check: fail }).check([]),
  ])
    assert.throws(read, (e) => e === failure);
  const typed = (): Rule =>
    aggregate([], {
      initial: 0,
      // @ts-expect-error a field may hold anything
      reduce: (sum: number, value: number) => sum + value,
      check: Boolean,
    });
  assert.equal(typeof typed, 'function');
});

test('deriving paths works as an array callback and a copied rule is judged by its own check', () => {
  const branch = when(['on'], new Map([[true, [conditional()]]]));
  assert.throws(
    () =>
      assertDeclaredReads(
        {
          ...branch,
          check: (values) => {
            void (values as { secret: unknown }).secret;
            return [];
          },
        },
        { on: true },
      ),
    /secret/,
  );
  const items = [{ on: true }, { on: false }];
  for (const rule of [conditional(), allOrNone([['on'], ['email']])]) {
    assert.deepEqual(
      items.map(rule.required!),
      items.map((x) => rule.required!(x)),
    );
  }
});

test('list rules ignore inherited rows and a plain path cannot have a hole', () => {
  const inherited = new Array(2);
  Object.setPrototypeOf(inherited, { 0: { on: true }, 1: { on: true } });
  for (const rule of [atMost(0, { list: [] }), each([], [conditional()]), unique([], ['on'])]) {
    assert.deepEqual(rule.check(inherited), []);
  }
  assert.throws(() => atMost(1, [new Array(1)]), TypeError);
  assert.throws(() => atMost(1, new Array(1)), TypeError);
  for (const name of ['01', '4294967295', '1.1', '-0']) {
    assert.throws(
      () =>
        assertDeclaredReads(
          {
            reads: [[anyElement]],
            targets: [],
            check: (v) => {
              void (v as Record<string, unknown>)[name];
              return [];
            },
          },
          [],
        ),
      /does not declare/,
    );
  }
});

test('a proxy cannot change the bound by changing the numeric value of its length', () => {
  for (const rule of [
    atMost(0, { list: [] }),
    aggregate([], { initial: 0, reduce: (n) => n + 1, check: (n) => n === 0 }),
    unique([], []),
    each([], [conditional()]),
  ]) {
    let calls = 0;
    const length = { valueOf: () => (calls++ === 0 ? 0 : 2) };
    const list = new Proxy([1, 1], { get: (items, key) => (key === 'length' ? length : Reflect.get(items, key)) });
    assert.deepEqual(rule.check(list), []);
    assert.equal(calls, 1);
  }
});

test('each consumes returned issues and required paths under the declaration that produced them', () => {
  const row = { path: [], code: 'app.a' };
  const emit: Rule = { reads: [['path']], targets: [[]], check: (v) => [v as Issue] };
  assert.throws(() => assertDeclaredReads(each([], [emit]), [row]), /0\.code/);
  const sibling: Rule = { reads: [[]], targets: [], check: () => [] };
  const require: Rule = { ...sibling, reads: [], required: (v) => [v as Path] };
  for (const [rule, item] of [
    [emit, row],
    [require, ['x']],
  ] as const) {
    const branch = when(['kind'], new Map([[undefined, [sibling, withContext(1, () => rule)]]]));
    assert.throws(() => assertDeclaredReads(each([], [branch]), [item]), /does not declare/);
  }
});

test('a custom rule cannot inherit a description from another rule', () => {
  const base = when(['k'], new Map([[1, [atLeast(1, [['x']])]]]));
  const rule: Rule = Object.assign(Object.create(base), {
    targets: [['y']],
    required: () => [['y']],
    check: (v: unknown) => ((v as { secret?: boolean }).secret ? [] : [{ code: 'a', path: ['y'] }]),
  });
  const values = { k: 1 };
  assert.deepEqual(requiredPaths([rule], values), [['y']]);
  assert.deepEqual(
    explainRequired([rule], values).map((why) => why.path),
    [['y']],
  );
  assert.throws(() => assertDeclaredReads(rule, values), /secret/);
  Object.setPrototypeOf(rule.required!, conditional().required!);
  assert.deepEqual(
    explainRequired([rule], values).map((why) => why.path),
    [['y']],
  );
});

test('all list rules agree with own indexes, including undefined, regardless of inherited values', () => {
  const row = atLeast(1, [['x']]);
  const rows = each([], [row]);
  assert.deepEqual(rows.check(new Array(1)), []);
  assert.deepEqual(requiredPaths([rows], [undefined]), [[0, 'x']]);
  fc.assert(
    fc.property(fc.sparseArray(fc.constantFrom(undefined, null, '', 0, 1, 2)), (items) => {
      const list = Object.setPrototypeOf(
        items.slice(),
        new Proxy(Array.prototype, {
          get: () => assert.fail('inherited element'),
        }),
      );
      const present = items.flatMap((item, index) => [{ item, index }]);
      const filled = present.filter(({ item }) => typeof item === 'number');
      const n = filled.length;
      const sum = filled.reduce((acc, { item }) => acc + Number(item), 0);
      const fold = aggregate([], { initial: 0, reduce: (acc, x) => acc + Number(x), check: (s) => s === sum });
      for (const rule of [atLeast(n, { list: [] }), atMost(n, { list: [] }), exactly(n, { list: [] }), fold]) {
        assert.deepEqual(rule.check(list), []);
      }
      const duplicates = filled.filter(({ item, index }) => filled.some((x) => x.index !== index && x.item === item));
      assert.deepEqual(
        unique([], [])
          .check(list)
          .map((x) => Number(x.path[0]))
          .sort(),
        duplicates.map((x) => x.index).sort(),
      );
      const paths = present.map(({ index }) => [index, 'x']);
      assert.deepEqual(
        rows.check(list).map((x) => x.path),
        paths,
      );
      assert.deepEqual(requiredPaths([rows], list), paths);
      assert.deepEqual(
        explainRequired([rows], list).map((x) => x.path),
        paths,
      );
      assertDeclaredReads(rows, list);
    }),
  );
});

test('a wildcard read includes the terminal length in both diagnostics', () => {
  const a = atMost(0, { list: ['list'] });
  const b = ordered(['list', 0], ['list', 'length']);
  assert.deepEqual(ruleCycle({ a, b }), ['a', 'b', 'a']);
  const read = { ...a, reads: [['list', anyElement, 'x']] };
  assert.deepEqual(ruleCycle({ a: read, b }), ['a', 'b', 'a']);
  assert.equal(ruleCycle({ a, b: { ...b, targets: [['list', 'length', 'x']] } }), undefined);
  assert.equal(ruleCycle({ a: { ...a, reads: [['list', 'length']] }, b: { ...b, targets: a.reads } }), undefined);
});

test('test mode stops at the last error and the last requirement independently', () => {
  const rule = each([], [atLeast(1, [['x']])]);
  const values = new Array(1002).fill({});
  Object.defineProperty(values, 1001, {
    get: () => {
      throw new Error('past cap');
    },
  });
  assert.equal(rule.check(values).at(-1)?.code, 'rules.too_many_issues');
  assert.equal(rule.required!(values).length, 1000);
  assertDeclaredReads(rule, values);
});

test('tracing a composition visits exactly the calls of check followed by required', () => {
  fc.assert(
    fc.property(
      fc.array(fc.constantFrom('each', 'when', 'bind'), { maxLength: 5 }),
      fc.constantFrom(0, 1, 499, 500, 999, 1000, 1001),
      fc.boolean(),
      (layers, count, warn) => {
        const calls: string[] = [];
        const issues: Issue[] = Array.from({ length: count }, () => ({
          code: 'a',
          path: [],
          severity: warn ? 'warning' : 'error',
        }));
        const paths = issues.map((issue) => issue.path);
        const leaf: Rule = {
          reads: [],
          targets: [[]],
          check: () => {
            calls.push('check');
            return issues;
          },
          required: () => {
            calls.push('required');
            return paths;
          },
        };
        let rule = each([], [leaf, leaf]);
        let values: unknown = [{}, {}];
        for (const layer of layers) {
          if (layer === 'each') {
            rule = each(['items'], [rule]);
            values = { items: [values] };
          } else if (layer === 'when') {
            rule = when(['kind'], new Map([[undefined, [rule, leaf]]]));
          } else {
            rule = withContext(rule, (child) => child);
          }
        }
        rule.check(values);
        rule.required!(values);
        const expected = calls.splice(0);
        assertDeclaredReads(rule, values);
        assert.deepEqual(calls, expected);
      },
    ),
  );
});
