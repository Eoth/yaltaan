// The pure part of the scale check: reading what a `@complexity` tag promises, predicting how the instructions of a
// work grow with one of its sizes, and judging the counts. The process side lives in scripts/check-scales.ts.
//
// Three sizes, n, 2n and 4n, give two increases, and their ratio does not depend on what a call costs whatever the
// size: 2 for `n`, 2.2 for `n log n` from 128, 4 for `n × n`.
import type { SubpathSurface } from '../check-contract-tags.ts';
import type { PublicExport } from './contract-tags.ts';

/**
 * What a tag states of one size, or of two that grow together: `parsePath: n of O(n)`, `differenceBy: n, m of
 * O(n + m)`.
 */
export interface Growth {
  readonly specifier: string;
  readonly key: string;
  readonly expression: string;
  readonly sizes: readonly string[];
  /** Whether the size counts what a value holds at any depth, and the tag says nothing of this depth. */
  readonly nested: boolean;
}

/** What tells, in the words that define a size, that it counts the parts of something nested. */
const NESTED = /\b(?:nodes|records|reached|part of)\b/;

type Terms = readonly (readonly string[])[];

/** The terms of a sum, each the factors of a product: `n + i × d` is `[['n'], ['i', 'd']]`. */
function termsOf(expression: string): Terms {
  return expression.split('+').map((term) =>
    term
      .split('×')
      .flatMap((product) => product.trim().split(/ (?=log )/))
      .map((factor) => {
        if (!/^(?:1|(?:log )?[A-Za-z]+)$/.test(factor)) {
          throw new Error(`O(${expression}): not a sum of products of sizes and of their logarithms`);
        }
        return factor;
      }),
  );
}

const sizeOf = (factor: string): string => factor.replace(/^log /, '');

/** The expressions of the `O(…)` of a text, whatever they hold, those of the memory left out. */
function expressionsOf(text: string): readonly string[] {
  const found = [...text.matchAll(/\bO\s*\(/g)];
  if (found.length === 0) {
    throw new Error(`${text}: no O(…)`);
  }
  return found.flatMap(({ 0: opening, index }) => {
    const start = index + opening.length;
    let end = start;
    for (let open = 1; open > 0; end += 1) {
      if (end === text.length) {
        throw new Error(`${text.slice(index)}: a parenthesis is never closed`);
      }
      open += text[end] === '(' ? 1 : text[end] === ')' ? -1 : 0;
    }
    return text.startsWith(' memory', end) ? [] : [text.slice(start, end - 1)];
  });
}

/**
 * The growths a tag promises: each size of each `O(…)` it states, alone, then each two sizes that no term multiplies,
 * together. Alone, a cost of n × m is linear in n and in m, as n + m is; together, it is quadratic. An expression of
 * the memory is left out: the count is of instructions.
 */
export function growthsOf(text: string): readonly Omit<Growth, 'specifier' | 'key'>[] {
  const nested = (size: string): boolean =>
    NESTED.test(new RegExp(`\\b${size} = ([^,;)]*)`).exec(text)?.[1] ?? '') && !text.includes('= depth of');
  return expressionsOf(text).flatMap((expression) => {
    const terms = termsOf(expression).map((term) => term.map(sizeOf));
    const sizes = [...new Set(terms.flat())].filter((size) => size !== '1');
    const added = sizes.flatMap((one, index) =>
      sizes
        .slice(index + 1)
        .filter((other) => !terms.some((term) => term.includes(one) && term.includes(other)))
        .map((other) => [one, other]),
    );
    return [...sizes.map((size) => [size]), ...added].map((grown) => ({
      expression,
      sizes: grown,
      nested: grown.length === 1 && nested(grown[0]!),
    }));
  });
}

/** Every growth the published surface promises, of its exports and of their callable members. */
export function promisedGrowths(surface: readonly SubpathSurface[]): readonly Growth[] {
  const found = new Map<string, Growth>();
  const read = (named: string, text: string): ReturnType<typeof growthsOf> => {
    try {
      return growthsOf(text.replace(/\s+/g, ' '));
    } catch (error) {
      throw new Error(`${named}: ${(error as Error).message}`, { cause: error });
    }
  };
  for (const { specifier, exports } of surface) {
    const visit = (name: string, tags: PublicExport['tags']): void => {
      for (const { text } of tags.filter((tag) => tag.name === 'complexity')) {
        for (const growth of read(`${specifier} ${name}`, text)) {
          const key = `${name}: ${growth.sizes.join(', ')} of O(${growth.expression})`;
          found.set(`${specifier} ${key}`, { specifier, key, ...growth });
        }
      }
    };
    for (const exported of exports) {
      visit(exported.name, exported.tags);
      exported.members.forEach((member) => visit(`${exported.name}${member.name}`, member.tags));
    }
  }
  return [...found.values()];
}

/**
 * The growth a work shows: its key without the shape of its input, which follows a colon when a growth has several
 * works, `equal: n of O(n): a chain`.
 */
export const growthOf = (key: string): string => key.replace(/^([^:]+:[^:]+):.*$/s, '$1');

/**
 * What is wrong between the growths promised and the works written: one without the other, or a single shape for the
 * parts of something nested, which can be side by side or one in the other.
 */
export function unmatched(promised: readonly Growth[], written: readonly Pick<Growth, 'specifier' | 'key'>[]) {
  const named = ({ specifier, key }: Pick<Growth, 'specifier' | 'key'>): string => `${specifier} ${key}`;
  const [asked, given] = [new Set(promised.map(named)), new Set(written.map(named).map(growthOf))];
  return [
    ...[...asked].filter((name) => !given.has(name)).map((name) => `${name}: no work shows this growth`),
    ...[...given].filter((name) => !asked.has(name)).map((name) => `${name}: no @complexity promises this growth`),
    ...promised
      .filter((growth) => {
        const size = named(growth).replace(/ of O\(.*$/, ' of ');
        return growth.nested && written.filter((work) => named(work).startsWith(size)).length < 2;
      })
      .map((growth) => `${named(growth)}: one shape alone, where what it counts can be side by side or nested`),
  ];
}

// What stands before the arguments of a call: a name, then the members that lead to the function.
const CALLEE = /^[\w$]*(?:[!?]?\.[\w$]+|!?\['[^']*'\]|!)*\s*$/;

/** The index past the parenthesis that closes the one at `open`, and whether a call stands between them. */
function argumentsOf(call: string, open: number): { readonly end: number; readonly calls: boolean } {
  let depth = 0;
  let calls = false;
  for (let index = open; index < call.length; index += 1) {
    calls ||= call[index] === '(' && index > open && /[\w$\])]/.test(call[index - 1]!);
    depth += call[index] === '(' ? 1 : call[index] === ')' ? -1 : 0;
    if (depth === 0) {
      return { end: index + 1, calls };
    }
  }
  return { end: call.length, calls: true };
}

/**
 * What a work counts beside the call it is named after, in the source of the function that is counted; nothing when it
 * is one call, or a call on what this one gives. Anything else would grow in its place, were it to do nothing.
 */
export function besideCall(source: string): string | undefined {
  const [, body = ''] = /^\(\) =>\s*(.*)$/s.exec(source.trim()) ?? [];
  // `(kept = call(…))` keeps what the call gives, for the work done before the next one.
  const [, call = body] = /^\(\w+ = (.*)\)$/s.exec(body) ?? [];
  let rest = call;
  do {
    const open = rest.indexOf('(');
    if (open === -1 || (open === 0 && rest === call) || !CALLEE.test(rest.slice(0, open))) {
      return `is not one call: ${call}`;
    }
    const { end, calls } = argumentsOf(rest, open);
    if (calls) {
      return `calls another function in an argument: ${call}`;
    }
    rest = rest.slice(end);
  } while (!/^!?$/.test(rest));
  return undefined;
}

/** The value of an expression where some of its sizes are at one value, the others held at 16. */
function valueAt(expression: string, sizes: readonly string[], at: number): number {
  const of = (factor: string): number => {
    const value = sizes.includes(sizeOf(factor)) ? at : 16;
    return factor === '1' ? 1 : factor.startsWith('log ') ? Math.log2(value) : value;
  };
  return termsOf(expression).reduce((sum, term) => sum + term.reduce((product, factor) => product * of(factor), 1), 0);
}

/** How many times the first increase, from `from` to twice `from`, holds in the second, up to four times `from`. */
export function ratioOf([one, two, four]: readonly [number, number, number]): number {
  return (four - two) / (two - one);
}

/** How far from the ratio promised a count may stand: a quarter of the way, in ratio, to one power of the size more. */
const APART = 2 ** 0.25;
/** The least part of a count that doubling the size adds: under it, the work hardly reads the size it is named for. */
const LEAST = 0.1;

export interface ScaleVerdict {
  readonly ratio: number;
  readonly expected: number;
  /** Nothing when the growth is the one promised. */
  readonly problem: string | undefined;
}

/** Judges the instructions of a work at n, 2n and 4n by the expression its tag states. */
export function judgeGrowth(
  { expression, sizes }: Pick<Growth, 'expression' | 'sizes'>,
  from: number,
  counts: readonly [number, number, number],
): ScaleVerdict {
  const at = (scale: number): number => valueAt(expression, sizes, scale * from);
  const expected = ratioOf([at(1), at(2), at(4)]);
  const ratio = ratioOf(counts);
  const [least, most] = [expected / APART, expected * APART];
  const grown = counts[1] >= counts[0] * (1 + LEAST) && counts[2] > counts[1];
  const size = sizes.join(' and ');
  const shown = `${counts.map((count) => count.toLocaleString('en-US')).join(', ')} instructions`;
  const bounds = `not from ${least.toFixed(2)} to ${most.toFixed(2)}: ${shown}`;
  return {
    ratio,
    expected,
    problem: !grown
      ? `hardly grows with ${size}: ${shown}, a work refused, cut short or that does not read ${size}`
      : ratio < least || ratio > most
        ? `grows ${ratio.toFixed(2)} times as much the second time ${size} doubles as the first, ${bounds}`
        : undefined,
  };
}
