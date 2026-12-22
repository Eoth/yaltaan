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
    // Each copy of the path above a key is 4,000 segments long or more, and shows beside the call that resolves it.
    'toStandardIssue: k of O(d + k × d)': (k) => {
      const keyed = names(k).map((key) => ({ key }));
      const issue: Issue = { code: 'schema.required', path: [...names(4000), ...keyed] };
      return () => toStandardIssue(issue, options);
    },
  },
};

export default scales;
