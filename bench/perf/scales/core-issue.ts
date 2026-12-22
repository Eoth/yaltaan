import { fromStandardIssue, toStandardIssue, type Issue } from '@yaltaan/core/issue';
import { names, type Scales } from '../scale.ts';

const scales: Scales = {
  specifier: '@yaltaan/core/issue',
  works: {
    'fromStandardIssue: d of O(d)': (d) => {
      const issue = { message: 'required', path: names(d).map((key) => ({ key })) };
      return () => fromStandardIssue(issue);
    },
    'toStandardIssue: d of O(d)': {
      calls: 100,
      at: (d) => {
        const issue: Issue = { code: 'schema.required', path: names(d) };
        return () => toStandardIssue(issue, { format: ({ code }) => code });
      },
    },
  },
};

export default scales;
