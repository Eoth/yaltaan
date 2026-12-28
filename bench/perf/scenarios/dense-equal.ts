import { equal } from '@yaltaan/core/equal';
import { isEqual } from 'es-toolkit';
import { dense } from '../dense.ts';

function pair(compare: (left: number[], right: number[]) => boolean) {
  return (rows: number[]) => {
    const other = rows.slice();
    return () => compare(rows, other);
  };
}

export default dense({
  native: pair((a, b) => a.length === b.length && a.every((value, i) => value === b[i])),
  'es-toolkit': pair(isEqual),
  yaltaan: pair(equal),
});
