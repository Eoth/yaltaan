import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

import type { SubpathSurface } from '../check-contract-tags.ts';
import { besideCall, growthOf, growthsOf, judgeGrowth, promisedGrowths, ratioOf, unmatched } from '../lib/scales.ts';

const said = (text: string): string[] =>
  growthsOf(text).map(({ expression, sizes }) => `${sizes.join(', ')} of ${expression}`);

test('a tag promises a growth for each size of each expression, none for O(1), the memory or the words around', () => {
  assert.deepEqual(said('O(1): text over 64 code units is refused'), []);
  assert.deepEqual(said('O(n) (n = length of the text)'), ['n of n']);
  assert.deepEqual(said('O(n + i × d × p) (n = nodes, i = issues), plus the notifications'), [
    'n of n + i × d × p',
    'i of n + i × d × p',
    'd of n + i × d × p',
    'p of n + i × d × p',
    'n, i of n + i × d × p',
    'n, d of n + i × d × p',
    'n, p of n + i × d × p',
  ]);
  assert.deepEqual(said('O(n + m)'), ['n of n + m', 'm of n + m', 'n, m of n + m']);
  assert.deepEqual(said('O(n log k) comparisons, O(k) memory (n = elements)'), ['n of n log k', 'k of n log k']);
  assert.deepEqual(said('O(n × n) in the end'), ['n of n × n']);
  assert.throws(() => growthsOf('O(n²)'), /O\(n²\): not a sum of products of sizes/);
  assert.throws(() => growthsOf('O(n^2)'), /not a sum/);
  // A parenthesis inside hides nothing: what cannot be read is refused, never passed over.
  assert.throws(() => growthsOf('O(n) plus O(d × (n + m))'), /O\(d × \(n \+ m\)\): not a sum/);
  assert.throws(() => growthsOf('O(n (n = length)'), /never closed/);
  assert.throws(() => growthsOf('O(n) plus O (m²)'), /O\(m²\): not a sum/);
  assert.throws(() => growthsOf('linear in the text'), /no O\(…\)/);
});

test('a size that counts the parts of something nested asks for two shapes, unless the tag names its depth', () => {
  const nested = (text: string): string[] =>
    growthsOf(text).flatMap(({ sizes, nested }) => (nested ? [sizes.join(', ')] : []));
  assert.deepEqual(nested('O(n) (n = nodes at or below this one)'), ['n']);
  assert.deepEqual(nested('O(d + r) (d = number of dependencies; r = nodes and edges they depend on)'), ['r']);
  assert.deepEqual(nested('O(n) (n = keys of the records walked)'), ['n']);
  assert.deepEqual(nested('O(n) (n = size of the part of `input` the schema reads)'), ['n']);
  assert.deepEqual(nested('O(n × d) (n = nodes, d = depth of the tree)'), []);
  assert.deepEqual(nested('O(n) (n = elements)'), []);

  const growth = { specifier: '@yaltaan/demo', key: 'walk: n of O(n)' };
  const promised = [{ ...growth, ...growthsOf('O(n) (n = nodes)')[0]! }];
  const chain = { ...growth, key: 'walk: n of O(n): a chain' };
  assert.equal(growthOf(chain.key), growth.key);
  assert.equal(growthOf(growth.key), growth.key);
  assert.deepEqual(unmatched(promised, [growth, chain]), []);
  // The shapes of another expression are not its own.
  const other = { ...promised[0]!, key: 'walk: n of O(n × m)', nested: false };
  assert.equal(unmatched([...promised, other], [growth, other]).length, 1);
  // Written twice, under one key or with one code, a shape is still alone.
  const alone = ['@yaltaan/demo walk: n of O(n): one shape alone, where what it counts can be side by side or nested'];
  assert.deepEqual(unmatched(promised, [chain]), alone);
  assert.deepEqual(unmatched(promised, [chain, chain]), alone);
  assert.deepEqual(
    unmatched(
      promised,
      [growth, chain].map((work) => ({ ...work, source: '(n) => n' })),
    ),
    alone,
  );
});

test('two sizes that are added are judged as they grow together, where a cost for each pair of them shows', () => {
  const at = (cost: (n: number, m: number) => number): [number, number, number] => [
    cost(128, 128),
    cost(256, 256),
    cost(512, 512),
  ];
  const judged = (sizes: readonly string[], counts: [number, number, number]): string | undefined =>
    judgeGrowth({ expression: 'n + m', sizes }, 128, counts).problem;
  assert.equal(
    judged(
      ['n', 'm'],
      at((n, m) => 90 * n + 30 * m),
    ),
    undefined,
  );
  assert.match(
    judged(
      ['n', 'm'],
      at((n, m) => 90 * n + n * m),
    ) ?? '',
    /^grows 3\.\d+ times as much the second time n and m doubles/,
  );
  // Alone, neither size shows it.
  assert.equal(
    judged(
      ['n'],
      at((n) => 90 * n + n * 100),
    ),
    undefined,
  );
});

test('a work counts one call, or one on what this call gives, and nothing beside it', () => {
  const [form, other, list] = [{ touch: () => form, reset: () => 0 }, (value: unknown) => value, [0]];
  let kept: unknown;
  let turn = 0;
  for (const call of [
    () => form.touch(),
    () => (kept = form.touch()),
    () => form.touch().reset(),
    () => other(list.length === 0 ? list : [turn]),
    () => other((turn += 1) % 2 === 0 ? list : form),
    () => other((value: number) => value + 1),
  ]) {
    assert.equal(besideCall(String(call)), undefined, String(call));
  }
  assert.match(besideCall(String(() => other(form.reset()))) ?? '', /^calls another function in an argument/);
  assert.match(besideCall(String(() => (kept = other(other(1))))) ?? '', /^calls another function in an argument/);
  for (const argument of ['larger?.()', 'larger        ()', 'larger<number>()', 'carré()', 'new Larger()', 'tag`a`']) {
    assert.match(besideCall(`() => use(${argument})`) ?? '', /^calls another function in an argument/, argument);
  }
  const both = (): void => {
    form.reset();
    form.touch();
  };
  assert.match(besideCall(String(both)) ?? '', /^is not one call/);
  assert.match(besideCall(String(() => form.reset() ?? form.touch())) ?? '', /^is not one call/);
  assert.match(besideCall(String(() => (turn > 0 ? form.reset() : form.touch()))) ?? '', /^is not one call/);
  assert.match(besideCall(String(() => turn)) ?? '', /^is not one call/);
  assert.match(besideCall('(unused = other(1)) => use()') ?? '', /^takes a parameter/);
  for (const reading of ['Array.from(chunks(items, 10))', 'readAll(mapConcurrent(items, itself, options))']) {
    assert.equal(besideCall(`() => ${reading}`), undefined, reading);
  }
  for (const reading of ['Array.from(items, other(1))', 'Array.from(chunks(other(1)))', 'readAll(readAll(use()))']) {
    assert.match(besideCall(`() => ${reading}`) ?? '', /^calls another function in an argument/, reading);
  }
  assert.equal(kept, undefined);
});

/** What each cost gives at n, 2n and 4n, over a part that does not grow. */
const COSTS = {
  n: (n: number) => n,
  'n log n': (n: number) => n * Math.log2(n),
  'n × n': (n: number) => n * n,
  'n × n × n': (n: number) => n * n * n,
} as const;

const countsOf = (cost: (n: number) => number, from: number, each: number, fixed: number): [number, number, number] => [
  Math.round(fixed + each * cost(from)),
  Math.round(fixed + each * cost(2 * from)),
  Math.round(fixed + each * cost(4 * from)),
];

test('a growth is accepted as itself, and refused as one with a power of the size more or less', () => {
  const powers = { n: 1, 'n log n': 1, 'n × n': 2, 'n × n × n': 3 } as const;
  const names = Object.keys(COSTS) as (keyof typeof COSTS)[];
  fc.assert(
    fc.property(
      fc.constantFrom(...names),
      fc.constantFrom(...names),
      fc.integer({ min: 32, max: 2000 }),
      fc.integer({ min: 10, max: 10_000 }),
      fc.integer({ min: 0, max: 8 }),
      (real, promised, from, each, times) => {
        // A fixed part as large as eight times what grows: the ratio of the increases does not see it.
        const fixed = times * each * COSTS[real](from);
        const { problem } = judgeGrowth(
          { expression: promised, sizes: ['n'] },
          from,
          countsOf(COSTS[real], from, each, fixed),
        );
        assert.equal(problem === undefined, powers[real] === powers[promised], problem);
      },
    ),
  );
});

test('a quadratic part shows beside the linear one, from what one pair of elements costs', () => {
  const judged = (pair: number): string | undefined =>
    judgeGrowth(
      { expression: 'n', sizes: ['n'] },
      128,
      countsOf((n) => 1000 * n + pair * n * n, 128, 1, 0),
    ).problem;
  // From 128, a pair shows once it costs six ten-thousandths of what an element does.
  assert.equal(judged(0.6), undefined);
  assert.match(
    judged(0.62) ?? '',
    /^grows 2\.\d+ times as much the second time n doubles as the first, not from 1\.68 to 2\.38: /,
  );
});

test('a work that hardly grows proves nothing, and is refused whatever is promised', () => {
  for (const counts of [
    [1000, 1000, 1000],
    [1000, 900, 2000],
    [1000, 2000, 1500],
    [1000, 1099, 1297],
  ] as const) {
    assert.match(judgeGrowth({ expression: 'n', sizes: ['n'] }, 128, counts).problem ?? '', /^hardly grows with n/);
  }
  assert.equal(judgeGrowth({ expression: 'n', sizes: ['n'] }, 128, [1000, 1100, 1300]).problem, undefined);
});

test('the other sizes of an expression stay out of the growth of one', () => {
  const linear: [number, number, number] = [5000, 6000, 8000];
  assert.equal(ratioOf(linear), 2);
  for (const size of ['n', 'i', 'd', 'p']) {
    assert.equal(judgeGrowth({ expression: 'n + i × d × p', sizes: [size] }, 128, linear).problem, undefined);
  }
  // Under a logarithm, each doubling adds as much as the one before.
  assert.equal(judgeGrowth({ expression: 'n log k', sizes: ['k'] }, 8, [5000, 6000, 7000]).problem, undefined);
  assert.match(judgeGrowth({ expression: 'n log k', sizes: ['k'] }, 8, linear).problem ?? '', /^grows 2\.00 times/);
});

test('each promise asks for a work, and each work for a promise', () => {
  const tags = (text: string) => [{ name: 'complexity', text }];
  const one = {
    kindDetail: '',
    value: true,
    signatures: [],
    documentation: '',
    declarations: [],
  };
  const surface = [
    {
      specifier: '@yaltaan/demo',
      exports: [
        { ...one, name: 'walk', kind: 'function', tags: tags('O(n)\n(n = steps)'), members: [] },
        {
          ...one,
          name: 'Graph',
          kind: 'type',
          tags: [],
          members: [{ name: '.derived', tags: tags('O(d × r)'), signatures: [], documentation: '', declarations: [] }],
        },
      ],
    },
  ] as unknown as readonly SubpathSurface[];
  const promised = promisedGrowths(surface);
  assert.deepEqual(
    promised.map(({ key }) => key),
    ['walk: n of O(n)', 'Graph.derived: d of O(d × r)', 'Graph.derived: r of O(d × r)'],
  );
  assert.deepEqual(unmatched(promised, promised), []);
  const written = [promised[0]!, { specifier: '@yaltaan/demo', key: 'walk: n of O(n log n)' }, promised[1]!];
  assert.deepEqual(unmatched(promised, written), [
    '@yaltaan/demo Graph.derived: r of O(d × r): no work shows this growth',
    '@yaltaan/demo walk: n of O(n log n): no @complexity promises this growth',
  ]);
});
