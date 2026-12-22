import { fromStandardIssue, toStandardIssue, type Issue } from '@yaltaan/core/issue';
import { names, type Scales } from '../scale.ts';

const options = { format: ({ code }: Issue) => code, resolveKey: () => 0 };

const scales: Scales = {
  specifier: '@yaltaan/core/issue',
  works: {
    'fromStandardIssue: d of O(d)': (d) => {
      const issue = { message: 'required', path: names(d).map((key) => ({ key })) };
      return () => fromStandardIssue(issue);
    },
    'toStandardIssue: d of O(d + k × d)': (d) => {
      const issue: Issue = { code: 'schema.required', path: names(d) };
      return () => toStandardIssue(issue, options);
    },
    // 4,096 segments whatever the size, a key at every so many: each one copies the path above it, half on average.
    'toStandardIssue: k of O(d + k × d)': (k) => {
      const path = names(4096).map((key, index) => ((index + 1) % (4096 / k) === 0 ? { key } : key));
      const issue: Issue = { code: 'schema.required', path };
      return () => toStandardIssue(issue, options);
    },
  },
};

export default scales;
