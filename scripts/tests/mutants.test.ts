import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

import { mutantsOf } from '../lib/mutants.ts';

/** Each fault as the line it changes, then what is planted. */
const faults = (source: string, operator?: string): string[] =>
  mutantsOf(source)
    .filter((mutant) => operator === undefined || mutant.operator === operator)
    .map(({ marked, replacement }) => `${marked} → ${replacement}`);

test('a comparison has its bound moved, and each of its answers forced', () => {
  assert.deepEqual(faults('const f = (a, b) => a < b;'), [
    'const f = (a, b) => «a < b»; → false',
    'const f = (a, b) => «a < b»; → true',
    'const f = (a, b) => a «<» b; → <=',
  ]);
  for (const [written, planted] of [
    ['<=', '<'],
    ['>', '>='],
    ['>=', '>'],
  ]) {
    assert.deepEqual(faults(`const f = (a, b) => a ${written} b;`, 'bound'), [
      `const f = (a, b) => a «${written}» b; → ${planted}`,
    ]);
  }
  // No bound to move, and `!==` for `===` would show nothing that both answers do not.
  for (const written of ['===', '!==', '==', '!=', 'in', 'instanceof']) {
    assert.deepEqual(faults(`const f = (a, b) => a ${written} b;`), [
      `const f = (a, b) => «a ${written} b»; → false`,
      `const f = (a, b) => «a ${written} b»; → true`,
    ]);
  }
});

test('a condition has each of its parts forced, and the whole where no part can force it', () => {
  assert.deepEqual(faults('if (a && !b) f;'), [
    'if («a» && !b) f; → false',
    'if («a» && !b) f; → true',
    'if («a && !b») f; → true',
    'if (a && !«b») f; → false',
    'if (a && !«b») f; → true',
  ]);
  assert.deepEqual(faults('while ((a || b)) f;', 'condition'), [
    'while ((«a» || b)) f; → false',
    'while ((«a» || b)) f; → true',
    'while ((«a || b»)) f; → false',
    'while ((a || «b»)) f; → false',
    'while ((a || «b»)) f; → true',
  ]);
  for (const source of ['do f; while (a);', 'for (; a; ) f;', 'const v = a ? f : g;', 'const v = !a;']) {
    const forced = faults(source, 'condition');
    assert.deepEqual(
      forced.map((fault) => fault.replace('«a»', 'a')),
      [`${source} → false`, `${source} → true`],
    );
  }
  assert.deepEqual(faults('while (true) f;', 'condition'), [], 'a loop without an end asks nothing');
  assert.deepEqual(faults('const v = a === b || c;', 'either'), [], 'a question, not a choice between two values');
});

test('a choice between two values gives each of them', () => {
  for (const written of ['??', '||', '&&']) {
    assert.deepEqual(faults(`const v = a ${written} b;`), [
      `const v = «a ${written} b»; → a`,
      `const v = «a ${written} b»; → b`,
    ]);
  }
});

test('an operator between two values, an assignment, a sign and a step become another one', () => {
  for (const [written, planted] of [
    ['+', '-'],
    ['-', '+'],
    ['*', '/'],
    ['/', '*'],
    ['%', '*'],
    ['**', '*'],
    ['&', '|'],
    ['|', '&'],
    ['^', '&'],
    ['<<', '>>'],
    ['>>', '<<'],
    ['>>>', '<<'],
  ]) {
    assert.deepEqual(faults(`const v = a ${written} b;`), [`const v = a «${written}» b; → ${planted}`]);
    assert.deepEqual(faults(`const f = () => (a ${written}= b);`), [
      `const f = () => (a «${written}=» b); → ${planted}=`,
    ]);
  }
  for (const written of ['&&=', '||=', '??=']) {
    assert.deepEqual(faults(`const f = () => (a ${written} b);`), [`const f = () => (a «${written}» b); → =`]);
  }
  assert.deepEqual(faults('const v = [-a, ~a, +a, typeof a];', 'unary'), [
    'const v = [«-a», ~a, +a, typeof a]; → a',
    'const v = [-a, «~a», +a, typeof a]; → a',
  ]);
  assert.deepEqual(faults('const f = () => [a++, --a];', 'step'), [
    'const f = () => [a«++», --a]; → --',
    'const f = () => [a++, «--»a]; → ++',
  ]);
});

test('a literal becomes the next number, the other boolean, or an empty text', () => {
  assert.deepEqual(faults("const v = f(0, 1_000, 9n, true, false, 'a', '', `b`);"), [
    "const v = f(«0», 1_000, 9n, true, false, 'a', '', `b`); → 1",
    "const v = f(0, «1_000», 9n, true, false, 'a', '', `b`); → 1001",
    "const v = f(0, 1_000, «9n», true, false, 'a', '', `b`); → 10n",
    "const v = f(0, 1_000, 9n, «true», false, 'a', '', `b`); → false",
    "const v = f(0, 1_000, 9n, true, «false», 'a', '', `b`); → true",
    "const v = f(0, 1_000, 9n, true, false, «'a'», '', `b`); → ''",
    "const v = f(0, 1_000, 9n, true, false, 'a', «''», `b`); → 'mutant'",
    "const v = f(0, 1_000, 9n, true, false, 'a', '', «`b`»); → ''",
  ]);
  assert.deepEqual(faults('const v = `${a}.${b}`;'), ['const v = «`${a}.${b}`»; → `${a}${b}`']);
  assert.deepEqual(faults('const v = `${a}${b}`;'), [], 'no text to take out');
});

test('a list and an object lose what they hold, a block and a case their statements, one by one and at once', () => {
  assert.deepEqual(faults('const v = [a, { b, c: d }];'), [
    'const v = «[a, { b, c: d }]»; → []',
    'const v = [a, «{ b, c: d }»]; → {}',
  ]);
  assert.deepEqual(faults('const v = [[], {}];', 'list'), ['const v = «[[], {}]»; → []']);
  assert.deepEqual(faults('function f() {\n  g();\n  a = b;\n  return c;\n}'), [
    '«g();» → ',
    '«g(); a = b; return c;» → ',
    '«a = b;» → ',
  ]);
  assert.deepEqual(faults('function f() {\n  g();\n}'), ['«g();» → '], 'the only statement is the whole block');
  assert.deepEqual(faults('switch (a) {\n  case b:\n    g();\n    break;\n  default:\n}', 'case'), [
    '«g(); break;» → ',
  ]);
});

test('an optional step is always taken', () => {
  assert.deepEqual(faults('const v = [a?.b, a?.[b], a?.(b)];', 'optional'), [
    'const v = [a«?.»b, a?.[b], a?.(b)]; → .',
    'const v = [a?.b, a«?.»[b], a?.(b)]; → ',
    'const v = [a?.b, a?.[b], a«?.»(b)]; → ',
  ]);
});

test('types, names, regular expressions and what an error says are left alone', () => {
  for (const source of [
    "import { a } from 'a';",
    "export { a } from 'a';",
    "type A = 'a' | 1 | { b: true }[];",
    'interface A<T = 1> { b: `c${string}` }',
    'function f<T extends 1>(a: 1 | 2): a is 1;',
    'const v = a as 1;',
    "const v = a satisfies 'b';",
    'const v = /a+/g;',
    "throw new TypeError(`${a} must be ${b + 1}`, { cause: 'c' });",
  ]) {
    assert.deepEqual(faults(source), [], source);
  }
  assert.deepEqual(faults("const v = { 'a': b, 1: c, ['d']: e };", 'string'), [
    "const v = { 'a': b, 1: c, [«'d'»]: e }; → ''",
  ]);
  assert.deepEqual(faults('if (a) throw new Error("b");', 'condition').length, 2, 'whether it throws is judged');
});

test('a fault names the functions it is in', () => {
  const source = `
const top = 1;
function outer() {
  const inner = () => 2;
  return { method() { return 3; }, field: () => 4, plain: 5 };
}
class Box { constructor() { this.a = 6; } get size() { return 7; } }`;
  assert.deepEqual(
    mutantsOf(source)
      .filter(({ operator }) => operator === 'number')
      .map(({ within, original }) => `${original} ${within}`),
    ['1 ', '2 outer.inner', '3 outer.method', '4 outer.field', '5 outer', '6 Box.constructor', '7 Box.size'],
  );
});

test('each fault is one change where it says, and no two are the same', () => {
  const leaf = fc.constantFrom('a', '0', "'b'", 'true', '[c]', '{ d: e }', 'f(g)', '`h${i}`', 'j?.k');
  const { expression } = fc.letrec<{ expression: string }>((tie) => ({
    expression: fc.oneof(
      { depthSize: 'small', withCrossShrink: true },
      leaf,
      fc
        .tuple(tie('expression'), fc.constantFrom('+', '<', '===', '&&', '??', 'in', '**', '>>>'), tie('expression'))
        .map(([left, operator, right]) => `(${left}) ${operator} (${right})`),
      tie('expression').map((inner) => `!(${inner})`),
      fc.tuple(tie('expression'), tie('expression')).map(([test, value]) => `((${test}) ? (${value}) : z)`),
    ),
  }));
  fc.assert(
    fc.property(expression, (written) => {
      const source = `function f() {\n  if (${written}) {\n    g(${written});\n  }\n}\n`;
      const planted = mutantsOf(source).map((mutant) => {
        assert.equal(source.slice(mutant.start, mutant.end), mutant.original);
        const lines = source.slice(0, mutant.start).split('\n');
        assert.deepEqual([mutant.line, mutant.column], [lines.length, (lines.at(-1)?.length ?? 0) + 1]);
        const text = source.slice(0, mutant.start) + mutant.replacement + source.slice(mutant.end);
        assert.notEqual(text, source);
        assert.doesNotThrow(() => new Function(text), text);
        return text;
      });
      assert.equal(new Set(planted).size, planted.length);
    }),
  );
});
