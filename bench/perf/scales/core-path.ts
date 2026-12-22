import { checkWritablePath, formatPath, parsePath } from '@yaltaan/core/path';
import { names, type Scales } from '../scale.ts';

const unlimited = { maxLength: Number.POSITIVE_INFINITY, maxDepth: Number.POSITIVE_INFINITY };

const scales: Scales = {
  specifier: '@yaltaan/core/path',
  works: {
    'checkWritablePath: d of O(d)': (d) => {
      const path = names(d);
      return () => checkWritablePath(path);
    },
    'formatPath: n of O(n)': (n) => {
      const path = names(n);
      return () => formatPath(path);
    },
    'parsePath: n of O(n)': (n) => {
      const text = names(n).join('.');
      return () => parsePath(text, unlimited);
    },
  },
};

export default scales;
