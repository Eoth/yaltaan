// A decimal field that reports invalid input, alongside bounds and rounding.
import * as v from 'valibot';

export { ceil, clamp, floor, inRange, round } from 'es-toolkit/compat';

const decimal = v.pipe(v.string(), v.maxLength(1000), v.decimal(), v.toNumber(), v.finite());
export const parseNumber = (text) => v.safeParse(decimal, text);

const integer = v.pipe(v.number(), v.integer(), v.toBigint());
const exact = v.pipe(
  v.bigint(),
  v.check((x) => Number.isFinite(Number(x)) && BigInt(Number(x)) === x),
  v.toNumber(),
);
export const numberToBigInt = (value) => v.safeParse(integer, value);
export const bigIntToNumber = (value) => v.safeParse(exact, value);

export function approxEqual(a, b, { absolute = 0, relative = 0 }) {
  return (
    a === b ||
    (Number.isFinite(a) &&
      Number.isFinite(b) &&
      Math.abs(a - b) <= Math.max(absolute, relative * Math.max(Math.abs(a), Math.abs(b))))
  );
}
