// parseNumber, bigIntToNumber and numberToBigInt. Their judges come from outside the module: `String` writes texts that
// must read back, and Intl.NumberFormat others, in tests/locales/number.test.ts; `Number` gives the value of every text
// the grammar admits; a regular expression made from the parts of the grammar says which texts it admits, a second one,
// made from the same parts, what an admitted text can start with, so where any other one breaks it; and a decimal
// expansion in `bigint` arithmetic says which of them are the name of a number: at each length, the decimal nearest to
// it of those that read as it.
// Blind spots: the parts of the grammar and the scanner were written from the same text, so a reading both get wrong
// passes; texts of more than 320 significant digits are only read by example; the time is judged by the works of
// bench/perf/scales/core-number.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertType, declareAdversarial, fc, HostileError, type Equal } from '@yaltaan/testing';

import type { Issue } from '../issue/index.ts';
import type { Result } from '../result/index.ts';
import { bigIntToNumber, numberToBigInt, parseNumber, type NumberIssue, type ParseNumberOptions } from './index.ts';

const SUBPATH = '@yaltaan/core/number';
const PROPERTIES = { numRuns: 1000 };

const escape = (unit: string): string => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`;

const finite = fc.double({ noNaN: true, noDefaultInfinity: true });

test('parseNumber reads the grammar and nothing around it', () => {
  assertType<Equal<ReturnType<typeof parseNumber>, Result<number, NumberIssue>>>();
  assertType<Equal<NumberIssue['path'], readonly []>>();
  assertType<NumberIssue extends Issue ? true : false>();
  assert.deepEqual(parseNumber('-1234.5'), { ok: true, value: -1234.5 });
  assert.deepEqual(parseNumber('1.5e-7'), { ok: true, value: 1.5e-7 });
  assert.deepEqual(parseNumber('1E+21'), { ok: true, value: 1e21 });
  assert.deepEqual(parseNumber('007'), { ok: true, value: 7 });
  assert.deepEqual(parseNumber('\u22123'), { ok: true, value: -3 });
  assert.ok(Object.is(unwrap(parseNumber('-0')), -0));
  assert.ok(Object.is(unwrap(parseNumber('-0.000e9')), -0));
  const syntax = (text: string, index: number, options?: ParseNumberOptions): void => {
    assert.deepEqual(parseNumber(text, options), {
      ok: false,
      error: { code: 'number.syntax', path: [], params: { index } },
    });
  };
  syntax('', 0);
  syntax('-', 1);
  syntax('+1', 0);
  syntax(' 12', 0);
  syntax('12 ', 2);
  syntax('12abc', 2);
  syntax('0x10', 1);
  syntax('.5', 0);
  syntax('5.', 2);
  syntax('1e', 2);
  syntax('1e+', 3);
  syntax('1e5', 1, { exponent: false });
  syntax('1_000', 1);
  syntax('Infinity', 0);
  syntax('NaN', 0);
  syntax('--1', 1);
  syntax('\u0661\u0662', 0);
  syntax('\uFF11', 0);
  syntax('1,5', 1);
});

test('parseNumber reads groups of three only where they belong', () => {
  const en: ParseNumberOptions = { grouping: ',' };
  const fr: ParseNumberOptions = { decimal: ',', grouping: '\u202F' };
  assert.deepEqual(parseNumber('1,234,567.5', en), { ok: true, value: 1234567.5 });
  assert.deepEqual(parseNumber('1234567.5', en), { ok: true, value: 1234567.5 });
  assert.deepEqual(parseNumber('-1\u202F234,5', fr), { ok: true, value: -1234.5 });
  const syntax = (text: string, index: number, options: ParseNumberOptions): void => {
    assert.deepEqual(parseNumber(text, options), {
      ok: false,
      error: { code: 'number.syntax', path: [], params: { index } },
    });
  };
  // `1,5` with `,` for groups is a decimal written in another locale: refused, never read as 15.
  syntax('1,5', 3, en);
  syntax('1,23', 4, en);
  syntax('1,2345', 5, en);
  syntax('1234,567', 4, en);
  syntax(',123', 0, en);
  syntax('1,,234', 2, en);
  syntax('1,234,', 6, en);
  syntax('1.234,5', 1, fr);
  syntax('1,234.5', 5, { decimal: ',', grouping: '.' });
  syntax('1 234', 1, fr);
  // A first group that starts with 0 is a decimal of another locale, 1,000 times too large if read.
  syntax('0,123', 1, en);
  syntax('000,123', 3, en);
  syntax('-0,123', 2, en);
  assert.deepEqual(parseNumber('0123', en), { ok: true, value: 123 });
});

test('parseNumber reads the groups and the numerals it is given, and no other', () => {
  const hindi: ParseNumberOptions = { grouping: ',', groupSizes: [3, 2] };
  const arabic: ParseNumberOptions = {
    decimal: '\u066B',
    grouping: '\u066C',
    numerals: '\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669',
  };
  assert.deepEqual(parseNumber('12,34,567.5', hindi), { ok: true, value: 1234567.5 });
  assert.deepEqual(parseNumber('1,000', hindi), { ok: true, value: 1000 });
  assert.deepEqual(parseNumber('123456', hindi), { ok: true, value: 123456 });
  assert.deepEqual(parseNumber('\u0661\u066C\u0662\u0663\u0664\u066B\u0665', arabic), { ok: true, value: 1234.5 });
  assert.deepEqual(parseNumber('\u061C-\u0663', arabic), { ok: true, value: -3 });
  assert.deepEqual(parseNumber('-\u0663e\u0662', arabic), { ok: true, value: -300 });
  assert.deepEqual(parseNumber('\u2212\u0663', arabic), { ok: true, value: -3 });
  // Numerals of two code units each, the second of one and the first of the next being no numeral.
  const adlam: ParseNumberOptions = {
    numerals: Array.from({ length: 10 }, (_, digit) => String.fromCodePoint(0x1e950 + digit)).join(''),
  };
  assert.deepEqual(parseNumber('\u{1E951}\u{1E950}.\u{1E955}', adlam), { ok: true, value: 10.5 });
  const syntax = (text: string, index: number, options: ParseNumberOptions): void => {
    assert.deepEqual(parseNumber(text, options), {
      ok: false,
      error: { code: 'number.syntax', path: [], params: { index } },
    });
  };
  syntax('123,456', 3, hindi);
  syntax('1,234,567', 5, hindi);
  syntax('1,23,45', 7, hindi);
  syntax('1,2345', 5, hindi);
  syntax('0,00,123', 1, hindi);
  syntax('1234', 0, arabic);
  syntax('\u06612', 1, arabic);
  syntax('\u061C\u0663', 1, arabic);
  syntax('\u{1E951}5', 2, adlam);
  // Half of a numeral starts one: the unit after it breaks the grammar, or the text stops too soon.
  syntax('\u{1E951}\uD83A', 3, adlam);
  syntax('\uD83A!', 1, adlam);
  syntax('\uDD51\uD83A', 0, adlam);
  // The marks of right-to-left locales, one at most on each side of a minus sign, and nowhere else.
  for (const mark of ['\u061C', '\u200E', '\u200F']) {
    assert.deepEqual(parseNumber(`${mark}-${mark}3`), { ok: true, value: -3 });
    syntax(mark, 1, {});
    syntax(`${mark}3`, 1, {});
    syntax(`${mark}${mark}-3`, 1, {});
    syntax(`-${mark}${mark}3`, 2, {});
    syntax(`-3${mark}`, 2, {});
    syntax(`1e-${mark}3`, 3, {});
  }
});

/** What `text` reads as with these options, or `refused` when they are. */
const readWith = (text: string, options: { readonly [Name in keyof ParseNumberOptions]: unknown }): unknown => {
  try {
    const result = parseNumber(text, options as ParseNumberOptions);
    return result.ok ? result.value : result.error;
  } catch (error) {
    assert.ok(error instanceof RangeError, String(error));
    return 'refused';
  }
};

const HOLE = Symbol('hole');
const sizes = fc.constantFrom<unknown>(1, 2, 3, 3, 40, 0, -3, 1.5, '3', null, undefined, Number.NaN, Infinity, HOLE);
const structures = fc.array(sizes, { maxLength: 3 }).chain((given) => {
  const array: unknown[] = Array.from({ length: given.length });
  given.forEach((size, index) => {
    if (size === HOLE) {
      Reflect.deleteProperty(array, index);
    } else {
      array[index] = size;
    }
  });
  const kinds: unknown[] = [array, array, array, new Set(given), { ...array, length: given.length }, String(given[0])];
  return fc.constantFrom(...kinds, new Uint8Array([3, 2]), given.values(), null, 3);
});

test('group sizes are an array of one or two positive integers, and nothing that looks like one', () => {
  fc.assert(
    fc.property(structures, (groupSizes) => {
      const valid =
        Array.isArray(groupSizes) &&
        (groupSizes.length === 1 || groupSizes.length === 2) &&
        Array.from(
          groupSizes,
          (size, index) => index in groupSizes && Number.isInteger(size) && Number(size) > 0,
        ).every(Boolean);
      assert.equal(readWith('1', { groupSizes }) === 1, valid);
    }),
    PROPERTIES,
  );
});

test('group sizes are read at their indices, once each, whatever the array carries', () => {
  // `123,456` is not written in groups of two above the thousands: only sizes that lie let it through.
  const refused = { code: 'number.syntax', path: [], params: { index: 3 } };
  const names = Reflect.ownKeys(Array.prototype).filter((name) => name !== 'length');
  for (const name of [...names, Symbol.toPrimitive, 'valueOf', 'toString']) {
    for (const value of [() => 3, () => [3][Symbol.iterator](), 3, undefined]) {
      const groupSizes = Object.defineProperty([3, 2], name, { value });
      assert.deepEqual(readWith('123,456', { grouping: ',', groupSizes }), refused, String(name));
    }
  }
  for (const given of [[3], [3, 2]]) {
    const reads: PropertyKey[] = [];
    const groupSizes = new Proxy(given, {
      get: (sizes, key): unknown => {
        reads.push(key);
        return Reflect.get(sizes, key);
      },
    });
    assert.equal(readWith('1,000', { grouping: ',', groupSizes }), 1000);
    assert.deepEqual(reads.sort(), [...given.keys()].map(String).concat('length'));
  }
  // One size holds for every group, whatever an array under it holds next.
  const single = Object.setPrototypeOf([3], [3, 2]) as unknown;
  assert.equal(readWith('123,456', { grouping: ',', groupSizes: single }), 123456);
});

// The code units an option cannot give, whatever the others are: each has a role of its own in the grammar, or is half
// of a character.
const RESERVED = /^[-\u2212+eE\u061C\u200E\u200F\uD800-\uDFFF]$/;
const ADLAM = '\u{1E950}\u{1E951}\u{1E952}\u{1E953}\u{1E954}\u{1E955}\u{1E956}\u{1E957}\u{1E958}\u{1E959}';
const ARABIC = '\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669';
// Ten characters of the engine's own that do not follow each other in Unicode, but for the first.
const HANIDEC = '\u3007\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D\u4E03\u516B\u4E5D';
// Two code units each, the first of which is not the same in all of them.
const TWO_PLANES = '\u{1E950}\u{1D7CF}\u{1E952}\u{1D7D1}\u{1E954}\u{1D7D3}\u{1E956}\u{1D7D5}\u{1E958}\u{1D7D7}';

const UNITS: readonly string[] = Array.from({ length: 0x10000 }, (_, code) => String.fromCharCode(code));

test('each code unit has one role: an option that gives it a second one is refused, in every place', () => {
  for (const unit of UNITS) {
    const free = !RESERVED.test(unit) && unit !== '.';
    const digit = /[0-9]/.test(unit);
    const [decimal, grouping, numeral] = [
      readWith(`1${unit}234`, { decimal: unit }),
      readWith(`1${unit}234`, { grouping: unit }),
      readWith(`1${unit}3`, { numerals: `01234${unit}6789` }),
    ];
    if (
      decimal !== ((free && !digit) || unit === '.' ? 1.234 : 'refused') ||
      grouping !== (free && !digit ? 1234 : 'refused') ||
      numeral !== (free && (!digit || unit === '5') ? 153 : 'refused')
    ) {
      assert.fail(`${escape(unit)}: ${JSON.stringify([decimal, grouping, numeral])}`);
    }
  }
});

test('no two characters of the options are the same, nor one of them two code units beside others of one', () => {
  const pool = [...'0123456789.,', ' ', '-', '\u2212', '+', 'e', 'E', '\u061C', '\u200E', '\u200F', '\uD83A', '\uDD50'];
  const anyUnit = fc.constantFrom(...pool, ...ARABIC, '\u{1E950}', '', ',,');
  const drawn = fc.record({
    base: fc.constantFrom('0123456789', ARABIC, ADLAM, HANIDEC, TWO_PLANES, '012345678', '01234567890123456789'),
    changes: fc.array(fc.tuple(fc.nat(9), anyUnit), { maxLength: 1 }),
    decimal: fc.oneof({ weight: 3, arbitrary: fc.constantFrom('.', '\u066B') }, anyUnit),
    grouping: fc.oneof({ weight: 3, arbitrary: fc.constantFrom(',', '\u066C', undefined) }, anyUnit),
  });
  let valid = 0;
  fc.assert(
    fc.property(drawn, ({ base, changes, decimal, grouping }) => {
      const each = [...base];
      changes.forEach(([place, unit]) => (each[place] = unit));
      const numerals = each.join('');
      const digits = [...numerals];
      const separators = grouping === undefined ? [decimal] : [decimal, grouping];
      const every = [...digits, ...separators];
      const expected =
        digits.length === 10 &&
        new Set(digits.map((digit) => digit.length)).size === 1 &&
        separators.every((separator) => separator.length === 1) &&
        new Set(every).size === every.length &&
        !every.some((character) => RESERVED.test(character));
      valid += expected ? 1 : 0;
      const result = readWith(digits[1] ?? '', { numerals, decimal, ...(grouping !== undefined && { grouping }) });
      assert.equal(result === 1, expected);
    }),
    PROPERTIES,
  );
  assert.ok(valid > 100, String(valid));
});

test('of the code units, only a digit, the decimal separator and an exponent mark are read inside a number', () => {
  for (const unit of UNITS) {
    const result = parseNumber(`1${unit}234`);
    if (/[0-9.eE]/.test(unit)) {
      assert.equal(unwrap(result), Number(`1${unit}234`));
    } else if (result.ok || result.error.code !== 'number.syntax' || result.error.params.index !== 1) {
      assert.fail(`${escape(unit)}: ${JSON.stringify(result)}`);
    }
  }
});

test('parseNumber refuses a text that says more than the number read keeps', () => {
  const issue = (text: string, error: NumberIssue): void => {
    assert.deepEqual(parseNumber(text), { ok: false, error });
  };
  issue('1e400', { code: 'number.out_of_range', path: [] });
  issue('-1e400', { code: 'number.out_of_range', path: [] });
  issue('1e-400', { code: 'number.out_of_range', path: [] });
  issue('2e-324', { code: 'number.out_of_range', path: [] });
  issue('9007199254740993', { code: 'number.inexact', path: [], params: { digits: 16 } });
  issue('0.10000000000000000001', { code: 'number.inexact', path: [], params: { digits: 20 } });
  // A subnormal number holds fewer digits than a normal one.
  issue('1.23e-322', { code: 'number.inexact', path: [], params: { digits: 3 } });
  issue(`1.${'0'.repeat(99)}1`, { code: 'number.inexact', path: [], params: { digits: 101 } });
  // Every digit of an exact expansion is read, past the 100 that toPrecision writes: the 751 digits of 2^-1074.
  const exact = exactDecimal(Number.MIN_VALUE);
  assert.equal(exact.digits.length, 751);
  assert.deepEqual(parseNumber(`${exact.digits}e${String(exact.exponent)}`), { ok: true, value: Number.MIN_VALUE });
  // The most digits a number has, 767: one more, and no number is within half a unit of it.
  const longest = exactDecimal(2 ** -1021 - Number.MIN_VALUE);
  assert.equal(longest.digits.length, 767);
  const [exponent, value] = [String(longest.exponent), 2 ** -1021 - Number.MIN_VALUE];
  assert.deepEqual(parseNumber(`${longest.digits}e${exponent}`), { ok: true, value });
  issue(`${longest.digits}1e${String(longest.exponent - 1)}`, {
    code: 'number.inexact',
    path: [],
    params: { digits: 768 },
  });
  // Exactly halfway between two decimals of 20 digits, each half a unit from 1 + 2^-20: both name it.
  assert.deepEqual(parseNumber('1.0000009536743164062'), { ok: true, value: 1 + 2 ** -20 });
  assert.deepEqual(parseNumber('1.0000009536743164063'), { ok: true, value: 1 + 2 ** -20 });
  issue('1.0000009536743164061', { code: 'number.inexact', path: [], params: { digits: 20 } });
  assert.deepEqual(parseNumber('0e999999'), { ok: true, value: 0 });
  assert.deepEqual(parseNumber('9007199254740992'), { ok: true, value: 2 ** 53 });
  assert.deepEqual(parseNumber('12345678901234567000'), { ok: true, value: 12345678901234567000 });
  assert.deepEqual(parseNumber('0.10000000000000001'), { ok: true, value: 0.1 });
  assert.deepEqual(parseNumber('5e-324'), { ok: true, value: Number.MIN_VALUE });
  assert.deepEqual(parseNumber('1.7976931348623157e308'), { ok: true, value: Number.MAX_VALUE });
  assert.deepEqual(parseNumber('0.5000'), { ok: true, value: 0.5 });
  // Exactly halfway between two decimals of 17 digits: String writes the lower one, toPrecision the upper one.
  assert.deepEqual(parseNumber('1460639742519774.2'), { ok: true, value: 1460639742519774.25 });
  assert.deepEqual(parseNumber('1460639742519774.3'), { ok: true, value: 1460639742519774.25 });
  // 2^-44 is 5.68434188608080148…e-14, but the nearest decimal of 16 digits, …801, reads as the number below it: …802,
  // which String writes, is the nearest of those that read as it.
  assert.deepEqual(parseNumber('5.684341886080802e-14'), { ok: true, value: 2 ** -44 });
  assert.deepEqual(parseNumber('5.684341886080801e-14'), { ok: true, value: 2 ** -44 - 2 ** -97 });
  issue('5.6843418860808021e-14', { code: 'number.inexact', path: [], params: { digits: 17 } });
});

test('parseNumber bounds the length before reading, and refuses wrong separators', () => {
  assert.deepEqual(parseNumber('1'.repeat(1001)), {
    ok: false,
    error: { code: 'number.too_long', path: [], params: { length: 1001, maximum: 1000 } },
  });
  assert.deepEqual(parseNumber('12', { maxLength: 1 }), {
    ok: false,
    error: { code: 'number.too_long', path: [], params: { length: 2, maximum: 1 } },
  });
  assert.equal(parseNumber('1'.repeat(400), { maxLength: Number.POSITIVE_INFINITY }).ok, false);
  assert.throws(() => parseNumber('1', { decimal: ',', grouping: ',' }), RangeError);
  assert.throws(() => parseNumber('1', { decimal: '' }), RangeError);
  assert.throws(() => parseNumber('1', { grouping: '\u00A0\u00A0' }), RangeError);
  assert.throws(() => parseNumber('1', { grouping: '0' }), RangeError);
  assert.throws(() => parseNumber('1', { decimal: 'e' }), RangeError);
  assert.throws(() => parseNumber('1', { grouping: '-' }), RangeError);
  assert.throws(() => parseNumber('1', { maxLength: -1 }), RangeError);
  assert.throws(() => parseNumber('1', { maxLength: 1.5 }), RangeError);
  assert.throws(() => parseNumber('1', { decimal: 1 as unknown as string }), TypeError);
  assert.throws(() => parseNumber('1', { numerals: 123 as unknown as string }), TypeError);
  assert.throws(() => parseNumber('1', { numerals: [...'0123456789'] as unknown as string }), TypeError);
  assert.throws(() => parseNumber('1e5', { exponent: 'no' as unknown as boolean }), TypeError);
  assert.throws(() => parseNumber('1e5', { exponent: 0 as unknown as boolean }), TypeError);
  assert.throws(() => parseNumber(1 as unknown as string), TypeError);
});

function unwrap(result: Result<number, NumberIssue>): number {
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

/** The number that has these 64 bits. */
function fromBits(bits: bigint): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setBigUint64(0, bits);
  return view.getFloat64(0);
}

// Every power of two, where the numbers above are twice as far from one another as those below, and its two neighbours:
// so the smallest number, the smallest normal one and, apart, the largest too.
const POWERS = Array.from({ length: 2098 }, (_, index) => 2 ** (index - 1074));
const FRONTIERS = POWERS.flatMap((power) => {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, power);
  const bits = view.getBigUint64(0);
  return [fromBits(bits - 1n), power, fromBits(bits + 1n)];
}).concat(Number.MAX_VALUE);

/** The texts by which the platform names `x`: its shortest one, and those of 17 significant digits or more. */
const namesOf = (x: number): readonly string[] => [
  String(x),
  x.toExponential(),
  ...[17, 18, 21, 40, 100].map((digits) => x.toPrecision(digits)),
];

function readsBack(x: number): void {
  for (const text of namesOf(x)) {
    const result = parseNumber(text);
    // Every one of them writes -0 as "0": the format loses the sign, not the reading.
    if (!result.ok || !Object.is(result.value, x === 0 ? 0 : x)) {
      assert.fail(`${text}: ${JSON.stringify(result)}`);
    }
  }
}

test('every number reads back from what the platform writes of it, on each side of every power of two', () => {
  assert.equal(new Set(FRONTIERS).size, 6292);
  FRONTIERS.forEach(readsBack);
  const drawn = fc.bigInt({ min: 0n, max: 2n ** 64n - 1n }).map(fromBits);
  fc.assert(fc.property(fc.oneof(finite, drawn.filter(Number.isFinite)), readsBack), PROPERTIES);
});

// The exact decimal value of a finite number, from its bits: `digits` × 10^`exponent`, `digits` without trailing zeros.
function exactDecimal(value: number): { digits: string; exponent: number } {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, Math.abs(value));
  const bits = view.getBigUint64(0);
  const biased = Number(bits >> 52n);
  const fraction = bits & ((1n << 52n) - 1n);
  const mantissa = biased === 0 ? fraction : fraction | (1n << 52n);
  const power = (biased === 0 ? 1 : biased) - 1075;
  let digits: string;
  let exponent: number;
  if (power >= 0) {
    digits = (mantissa << BigInt(power)).toString();
    exponent = 0;
  } else {
    digits = (mantissa * 5n ** BigInt(-power)).toString();
    exponent = power;
  }
  const trimmed = digits.replace(/0+$/, '');
  return { digits: trimmed, exponent: exponent + digits.length - trimmed.length };
}

// The value of a plain text (`-12.50e3`), exactly: `digits` × 10^`exponent`, `digits` without trailing zeros.
function decimalOf(plain: string): { digits: string; exponent: number } {
  const [mantissa = '', power = '0'] = plain.replace(/^-/, '').split(/[eE]/);
  const [integer = '', fraction = ''] = mantissa.split('.');
  const all = `${integer}${fraction}`.replace(/^0+/, '');
  const digits = all.replace(/0+$/, '');
  return { digits, exponent: Number(power) - fraction.length + all.length - digits.length };
}

// Whether the text names `value`, which it reads as: no decimal with as many significant digits that reads as it too is
// nearer to its exact value. The decimals of a length on either side of that value are its digits cut there, and the
// next one; any other is further. Exact arithmetic on bigints, and `Number` alone to read.
function isItsName(plain: string, value: number): boolean {
  const text = decimalOf(plain);
  const exact = exactDecimal(value);
  const kept = exact.digits.slice(0, text.digits.length).padEnd(text.digits.length, '0');
  const unit = exact.exponent + exact.digits.length - kept.length;
  const low = Math.min(text.exponent, exact.exponent, unit);
  const scaled = (digits: bigint, exponent: number): bigint => digits * 10n ** BigInt(exponent - low);
  const distance = (digits: bigint, exponent: number): bigint => {
    const difference = scaled(digits, exponent) - scaled(BigInt(exact.digits), exact.exponent);
    return difference < 0n ? -difference : difference;
  };
  const far = distance(BigInt(text.digits), text.exponent);
  return [BigInt(kept), BigInt(kept) + 1n].every(
    (digits) => Number(`${String(digits)}e${String(unit)}`) !== Math.abs(value) || distance(digits, unit) >= far,
  );
}

function significantOf(text: string): string {
  const mantissa = text.replace(/[eE].*$/, '').replace(/[^0-9]/g, '');
  return mantissa.replace(/^0+/, '').replace(/0+$/, '');
}

// What a text of the grammar must give: the value of `Number` on its plain form, unless it is out of the finite
// numbers or holds digits the value does not keep.
function expected(text: string, plain: string): Result<number, NumberIssue> {
  const value = Number(plain);
  const significant = significantOf(text);
  if (!Number.isFinite(value) || (value === 0 && significant !== '')) {
    return { ok: false, error: { code: 'number.out_of_range', path: [] } };
  }
  if (significant === '') {
    return { ok: true, value };
  }
  const digits = significant.length;
  return isItsName(plain, value)
    ? { ok: true, value }
    : { ok: false, error: { code: 'number.inexact', path: [], params: { digits } } };
}

const run = (alphabet: string, maxLength: number): fc.Arbitrary<string> =>
  fc.array(fc.constantFrom(...alphabet), { minLength: 1, maxLength }).map((units) => units.join(''));
const grammarText = fc.oneof(
  fc
    .tuple(
      fc.constantFrom('', '-', '\u2212'),
      run('0001234567899', 25),
      fc.option(run('0001234567899', 25), { nil: undefined }),
      fc.option(fc.tuple(fc.constantFrom('e', 'E'), fc.constantFrom('', '+', '-'), fc.integer({ min: 0, max: 340 })), {
        nil: undefined,
      }),
    )
    .map(
      ([sign, integer, fraction, exponent]) =>
        `${sign}${integer}${fraction === undefined ? '' : `.${fraction}`}` +
        (exponent === undefined ? '' : `${exponent[0]}${exponent[1]}${String(exponent[2])}`),
    ),
  // Near a number: its exact value cut to 1 to 25 significant digits, which it may or may not keep.
  fc.tuple(finite, fc.integer({ min: 1, max: 25 })).map(([x, digits]) => x.toPrecision(digits)),
  // On a tie: a number of few bits, whose exact expansion ends in 5, written one digit shorter, rounded down or up,
  // or one unit further.
  fc
    .tuple(
      fc.integer({ min: 1, max: 2 ** 40 }),
      fc.integer({ min: 1, max: 60 }),
      fc.integer({ min: -1, max: 2 }),
      fc.nat(3),
    )
    .map(([odd, power, step, zeros]) => {
      const { digits, exponent } = exactDecimal((2 * odd + 1) / 2 ** power);
      const kept = String(BigInt(digits.slice(0, -1) || '0') + BigInt(step));
      // As an integer, or as a fraction that starts with zeros.
      return zeros === 0
        ? `${kept}e${String(exponent + 1)}`
        : `0.${'0'.repeat(zeros)}${kept}e${String(exponent + 1 + zeros + kept.length)}`;
    }),
);

test('a text of the grammar reads as Number reads it, when the number keeps every digit of it', () => {
  fc.assert(
    fc.property(grammarText, (text) => {
      const plain = text.replace('\u2212', '-');
      assert.deepEqual(parseNumber(text), expected(text, plain));
    }),
    PROPERTIES,
  );
});

test('around a power of two, a text reads when it is the name of its length, and only then', () => {
  let refused = 0;
  for (const x of POWERS) {
    const { digits, exponent } = exactDecimal(x);
    for (let length = 14; length <= 18; length += 1) {
      const cut = BigInt(digits.slice(0, length).padEnd(length, '0'));
      for (const step of [-1n, 0n, 1n, 2n]) {
        const text = `${String(cut + step)}e${String(exponent + digits.length - length)}`;
        const result = parseNumber(text);
        assert.deepEqual(result, expected(text, text), text);
        refused += result.ok ? 0 : 1;
      }
    }
  }
  assert.ok(refused > 10_000, String(refused));
});

test('next to zero, where a number keeps few digits, a text reads as its exact value says', () => {
  for (let units = 1; units <= 200; units += 1) {
    const text = `${String(units)}e-324`;
    assert.deepEqual(parseNumber(text), expected(text, text), text);
  }
});

// The exact value of a number far from 1, which has more than 100 digits, cut to 101 or more: rounded down or up, or
// one unit further on either side.
const longText = fc
  .tuple(
    fc.oneof(
      fc.double({ min: 1e120, noDefaultInfinity: true, noNaN: true }),
      fc.double({ min: 1e-320, max: 1e-40, noNaN: true }),
    ),
    fc.integer({ min: 101, max: 320 }),
    fc.integer({ min: -1, max: 2 }),
  )
  .map(([x, length, step]) => {
    const { digits, exponent } = exactDecimal(x);
    const kept = digits.slice(0, length);
    return `${String(BigInt(kept) + BigInt(step))}e${String(exponent + digits.length - kept.length)}`;
  });

test('a text of more than 100 digits reads when it is the exact value of the number, rounded to that length', () => {
  fc.assert(
    fc.property(longText, (text) => {
      assert.deepEqual(parseNumber(text), expected(text, text));
    }),
    PROPERTIES,
  );
});

// A part of the grammar: the texts it admits, and what each of them can start with, as regular expressions. The second
// is made with the first, by the rules below, from the parts of a part: every part admits a text, so what starts a text
// of one can always be completed.
interface Part {
  readonly whole: string;
  readonly start: string;
}
const NOTHING: Part = { whole: '', start: '' };
const oneOf = (units: string): Part => ({ whole: units, start: `${units}?` });
const either = (...parts: readonly Part[]): Part => ({
  whole: `(?:${parts.map(({ whole }) => whole).join('|')})`,
  start: `(?:${parts.map(({ start }) => start).join('|')})`,
});
// A text of a sequence stops in the first part, or has it whole and stops in the others.
const sequence = (...parts: readonly Part[]): Part =>
  parts.reduceRight(
    (rest, part) => ({
      whole: part.whole + rest.whole,
      start: `(?:${part.start}|${part.whole}${rest.start})`,
    }),
    NOTHING,
  );
const optional = (part: Part): Part => either(part, NOTHING);
const times = ({ whole, start }: Part, least: number, most?: number): Part =>
  most === 0
    ? NOTHING
    : {
        whole: `(?:${whole}){${String(least)},${String(most ?? '')}}`,
        start: `(?:${whole}){0,${String(most === undefined ? '' : most - 1)}}${start}`,
      };

/** The grammar of ADR 0066 with these options: the texts admitted, and what they can start with. */
function grammarOf(options: ParseNumberOptions): { readonly whole: RegExp; readonly start: RegExp } {
  const { numerals = '0123456789', groupSizes = [3], decimal = '.', grouping } = options;
  const units = (character: string): Part => sequence(...character.split('').map((unit) => oneOf(escape(unit))));
  const each = [...numerals].map(units);
  const digit = either(...each);
  const digits = times(digit, 1);
  const [last, others = last] = groupSizes;
  const groups = (separator: Part): Part =>
    sequence(
      either(...each.slice(1)),
      times(digit, 0, others - 1),
      times(sequence(separator, times(digit, others, others)), 0),
      separator,
      times(digit, last, last),
    );
  const mark = optional(oneOf('[\\u061C\\u200E\\u200F]'));
  const { whole, start } = sequence(
    optional(sequence(mark, oneOf('[-\\u2212]'), mark)),
    grouping === undefined ? digits : either(groups(units(grouping)), digits),
    optional(sequence(units(decimal), digits)),
    options.exponent === false ? NOTHING : optional(sequence(oneOf('[eE]'), optional(oneOf('[+-]')), digits)),
  );
  return { whole: new RegExp(`^${whole}$`), start: new RegExp(`^${start}$`) };
}

const OPTION_SETS: readonly ParseNumberOptions[] = [
  {},
  { grouping: ',' },
  { decimal: ',', grouping: '.' },
  { decimal: ',', grouping: ' ' },
  { decimal: ',', grouping: "'" },
  { exponent: false },
  { grouping: ',', groupSizes: [3, 2] },
  { grouping: ',', groupSizes: [2, 3] },
  { grouping: ',', groupSizes: [1, 2] },
  { grouping: ',', groupSizes: [2, 1] },
  { decimal: ',', grouping: '.', groupSizes: [1] },
  { grouping: ',', numerals: ARABIC },
  { grouping: ',', groupSizes: [3, 2], numerals: ADLAM },
  { grouping: ',', groupSizes: [1, 2], numerals: TWO_PLANES },
  { grouping: ',', numerals: HANIDEC, exponent: false },
];
const GRAMMARS = OPTION_SETS.map((options) => ({ options, ...grammarOf(options) }));

const unitsOf = ({ decimal = '.', grouping = ',', numerals = '0123456789' }: ParseNumberOptions): readonly string[] => {
  const digits = [...numerals].slice(0, 2).join('').split('');
  return [...new Set([...digits, decimal, grouping, '-', '\u2212', '+', 'e', '\u200E', 'x'])];
};

test('the second expression of a grammar admits what the texts of the first start with, and nothing else', () => {
  // Where the last group has two digits at most, a start of three code units has its number within five.
  const small = GRAMMARS.filter(
    ({ options: { grouping, groupSizes = [3], numerals } }) =>
      (grouping === undefined || groupSizes[0] < 3) && numerals === undefined,
  );
  assert.equal(small.length, 6);
  for (const { options, whole, start } of small) {
    const units = unitsOf(options);
    const every = [['']];
    for (let length = 1; length <= 5; length += 1) {
      every.push(every.at(-1)!.flatMap((text) => units.map((unit) => text + unit)));
    }
    const starts = new Set<string>();
    for (const text of every.flat().filter((each) => whole.test(each))) {
      Array.from(text, (_, index) => starts.add(text.slice(0, index)));
      starts.add(text);
    }
    for (const text of every.slice(0, 4).flat()) {
      assert.equal(start.test(text), starts.has(text), JSON.stringify(text));
    }
  }
});

/** Where the text breaks the grammar: the first code unit that no admitted text has there, after those before it. */
function breaksAt(text: string, start: RegExp): number {
  let index = 0;
  while (index < text.length && start.test(text.slice(0, index + 1))) {
    index += 1;
  }
  return index;
}

/** Judges whether the text is admitted, and where it breaks the grammar otherwise: `breaks`, when it is known. */
function judgeSyntax(
  text: string,
  { options, whole, start }: (typeof GRAMMARS)[number],
  breaks: number = breaksAt(text, start),
): void {
  const result = parseNumber(text, options);
  const index = result.ok || result.error.code !== 'number.syntax' ? undefined : result.error.params.index;
  if (index !== (whole.test(text) ? undefined : breaks)) {
    const shown = text.split('').map((unit) => (/[ -~]/.test(unit) ? unit : escape(unit)));
    assert.fail(`${shown.join('')} breaks at ${String(breaks)}, not at ${String(index)}`);
  }
}

test('every short text is admitted, or refused at the first code unit that no admitted text has there', () => {
  let judged = 0;
  for (const grammar of GRAMMARS) {
    const units = unitsOf(grammar.options);
    // A text that breaks the grammar breaks it there whatever follows: only one that starts an admitted text grows, so
    // that each other one breaks it at its last code unit.
    let started = [''];
    for (let length = 1; length <= 6; length += 1) {
      const longer: string[] = [];
      for (const text of started.flatMap((begun) => units.map((unit) => begun + unit))) {
        const starts = grammar.start.test(text);
        judgeSyntax(text, grammar, starts ? length : length - 1);
        judged += 1;
        if (starts) {
          longer.push(text);
        }
      }
      started = longer;
    }
  }
  assert.ok(judged > 100_000, String(judged));
});

// Texts of any of these characters, and texts where most groups fall in their place. With numerals of its own, a set
// of options reads the digits drawn as these numerals, but for the `x`, which stands for an ASCII digit. The `_` stands
// for a mark of right-to-left locales, `<` and `>` for the two halves of the numeral of 1, when it has two.
const anyText = fc.oneof(
  run("0123456789.,' -\u2212+eE_x<>", 14),
  fc
    .tuple(
      fc.constantFrom('', '-', '_-', '-_', '_'),
      fc.array(fc.tuple(run('0123456789', 4), fc.constantFrom(',', ',', '.')), { maxLength: 4 }),
      run('0123456789', 4),
      fc.constantFrom('', '', '.5', 'e-7', '<', 'x', '_', '.'),
    )
    .map(([sign, groups, last, end]) => sign + groups.map((group) => group.join('')).join('') + last + end),
);
const written = (text: string, { numerals }: ParseNumberOptions): string => {
  const marked = text.replaceAll('_', '\u200E');
  if (numerals === undefined) {
    return marked;
  }
  const one = [...numerals][1]!;
  const halves = one.length === 2 ? { '<': one[0]!, '>': one[1]! } : { '<': '<', '>': '>' };
  return marked.replace(/[0-9x<>]/g, (unit) =>
    unit === 'x' ? '5' : unit === '<' || unit === '>' ? halves[unit] : [...numerals][Number(unit)]!,
  );
};

test('parseNumber admits exactly the texts of the grammar, and reads each as Number reads its plain form', () => {
  fc.assert(
    fc.property(anyText, fc.constantFrom(...GRAMMARS), (drawn, grammar) => {
      const { options, whole } = grammar;
      const text = written(drawn, options);
      judgeSyntax(text, grammar);
      if (whole.test(text)) {
        let plain = drawn.replaceAll('<>', '1').replace(/^_?[-\u2212]_?/, '-');
        if (options.grouping !== undefined) {
          plain = plain.replaceAll(options.grouping, '');
        }
        plain = plain.replace(options.decimal ?? '.', '.');
        assert.deepEqual(parseNumber(text, options), expected(plain, plain));
      }
    }),
    { numRuns: 3 * PROPERTIES.numRuns },
  );
});

test('a text longer than maxLength is refused whatever it holds', () => {
  fc.assert(
    fc.property(anyText, fc.nat(16), (text, maxLength) => {
      const result = parseNumber(text, { maxLength });
      assert.equal(!result.ok && result.error.code === 'number.too_long', text.length > maxLength);
    }),
    PROPERTIES,
  );
});

test('bigIntToNumber and numberToBigInt convert exactly, or say why not', () => {
  assertType<Equal<ReturnType<typeof bigIntToNumber>, Result<number, NumberIssue>>>();
  assertType<Equal<ReturnType<typeof numberToBigInt>, Result<bigint, NumberIssue>>>();
  assert.deepEqual(bigIntToNumber(42n), { ok: true, value: 42 });
  assert.deepEqual(bigIntToNumber(2n ** 60n), { ok: true, value: 2 ** 60 });
  assert.deepEqual(bigIntToNumber(-(2n ** 53n)), { ok: true, value: -(2 ** 53) });
  assert.deepEqual(bigIntToNumber(2n ** 53n + 1n), {
    ok: false,
    error: { code: 'number.inexact', path: [], params: { digits: 16 } },
  });
  assert.deepEqual(bigIntToNumber(2n ** 1024n), { ok: false, error: { code: 'number.out_of_range', path: [] } });
  assert.deepEqual(bigIntToNumber(BigInt(Number.MAX_VALUE)), { ok: true, value: Number.MAX_VALUE });
  assert.deepEqual(numberToBigInt(2 ** 60), { ok: true, value: 2n ** 60n });
  assert.deepEqual(numberToBigInt(-0), { ok: true, value: 0n });
  for (const value of [1.5, -0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MIN_VALUE]) {
    assert.deepEqual(numberToBigInt(value), { ok: false, error: { code: 'number.not_integer', path: [] } });
  }
  assert.throws(() => bigIntToNumber(1 as unknown as bigint), TypeError);
  assert.throws(() => numberToBigInt(1n as unknown as number), TypeError);
});

const bitLength = (value: bigint): number => (value === 0n ? 0 : value.toString(2).length);
// Half a unit of the last place above the largest finite number: from there, a value rounds to infinity.
const OVERFLOW = 2n ** 1024n - 2n ** 970n;
const nearPowers = fc
  .tuple(fc.integer({ min: 0, max: 1100 }), fc.bigInt({ min: -4n, max: 4n }), fc.boolean())
  .map(([power, offset, negative]) => (negative ? -1n : 1n) * (2n ** BigInt(power) + offset));
const bigints = fc.oneof(fc.bigInt({ min: -(2n ** 1100n), max: 2n ** 1100n }), nearPowers, fc.bigInt());

test('bigIntToNumber holds a bigint exactly when its bits without trailing zeros fit in 53', () => {
  fc.assert(
    fc.property(bigints, (value) => {
      const magnitude = value < 0n ? -value : value;
      const odd = magnitude === 0n ? 0n : magnitude >> BigInt(bitLength(magnitude & -magnitude) - 1);
      const result = bigIntToNumber(value);
      if (magnitude >= OVERFLOW) {
        assert.deepEqual(result, { ok: false, error: { code: 'number.out_of_range', path: [] } });
      } else if (bitLength(odd) <= 53) {
        assert.ok(result.ok);
        assert.equal(BigInt(result.value), value);
      } else {
        const digits = magnitude.toString().replace(/0+$/, '').length;
        assert.deepEqual(result, { ok: false, error: { code: 'number.inexact', path: [], params: { digits } } });
      }
    }),
    PROPERTIES,
  );
});

test('numberToBigInt converts every integer and only them, and bigIntToNumber gives it back', () => {
  fc.assert(
    fc.property(fc.oneof(fc.double(), fc.integer(), fc.maxSafeInteger()), (value) => {
      const result = numberToBigInt(value);
      assert.equal(result.ok, Number.isInteger(value));
      if (result.ok) {
        assert.deepEqual(bigIntToNumber(result.value), { ok: true, value: value === 0 ? 0 : value });
      }
    }),
    PROPERTIES,
  );
});

// What may come out of these functions for an adversarial value: a result, a TypeError or a RangeError (an argument
// of the wrong type, an option out of its range), or the error of the hostile value itself.
function survives(run: () => unknown): void {
  try {
    run();
  } catch (error) {
    assert.ok(
      error instanceof HostileError || error instanceof TypeError || error instanceof RangeError,
      String(error),
    );
  }
}

const parsedFrom = (value: unknown): void => {
  if (typeof value === 'string') {
    // A string never throws: it reads, or it is an issue.
    parseNumber(value);
  } else {
    assert.throws(() => parseNumber(value as string), TypeError);
  }
};

declareAdversarial(SUBPATH, 'parseNumber', {
  boundary: (value) => {
    parsedFrom(value);
    survives(() => parseNumber('1', { decimal: value as string }));
    survives(() => parseNumber('1', { grouping: value as string }));
    survives(() => parseNumber('1', { maxLength: value as number }));
    survives(() => parseNumber('1', value as ParseNumberOptions));
  },
  structures: (value) => {
    parsedFrom(value);
    survives(() => parseNumber('1', value as ParseNumberOptions));
  },
  hostile: (value) => {
    parsedFrom(value);
    survives(() => parseNumber('1', value as ParseNumberOptions));
  },
  unicode: (text) => {
    // Whatever the characters are, those of the grammar with the options given are read, and nothing else.
    for (const grammar of GRAMMARS) {
      judgeSyntax(text, grammar);
      judgeSyntax(`1${text}`, grammar);
    }
  },
  callbacks: { na: 'parseNumber takes no callback' },
  async: { na: 'parseNumber is synchronous and takes no signal' },
});

for (const name of ['bigIntToNumber', 'numberToBigInt'] as const) {
  const convert = (value: unknown): unknown =>
    name === 'bigIntToNumber' ? bigIntToNumber(value as bigint) : numberToBigInt(value as number);
  const converted = (value: unknown): void => {
    if (typeof value === (name === 'bigIntToNumber' ? 'bigint' : 'number')) {
      convert(value);
    } else {
      assert.throws(() => convert(value), TypeError);
    }
  };
  declareAdversarial(SUBPATH, name, {
    boundary: converted,
    structures: converted,
    hostile: converted,
    unicode: { na: `${name} takes no text` },
    callbacks: { na: `${name} takes no callback` },
    async: { na: `${name} is synchronous and takes no signal` },
  });
}
