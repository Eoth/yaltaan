import { array, number, parse } from '@yaltaan/schema';
import * as v from 'valibot';
import { dense } from '../dense.ts';

const numbers = array(number());
const reference = v.array(v.number());

export default dense({
  native: (rows) => () => (rows.every(Number.isFinite) ? rows.slice() : undefined),
  valibot: (rows) => () => v.parse(reference, rows),
  yaltaan: (rows) => () => {
    const read = parse(numbers, rows);
    if (!read.ok) throw new Error('invalid array');
    return read.value;
  },
});
