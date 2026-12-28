import { set } from '@yaltaan/core/object';
import { set as assign } from 'es-toolkit/compat';
import { dense } from '../dense.ts';

export default dense({
  native: (rows, middle) => () => rows.with(middle, -1),
  'es-toolkit': (rows, middle) => () => assign(rows.slice(), [middle], -1),
  yaltaan: (rows, middle) => () => {
    const written = set(rows, [middle], -1);
    if (!written.ok) throw new Error('missing array element');
    return written.value;
  },
});
