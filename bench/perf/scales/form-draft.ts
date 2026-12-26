import { array, createForm, field } from '@yaltaan/form';
import { parseDraft } from '@yaltaan/form/draft';
import { array as sequence, literal, object, string } from '@yaltaan/schema';
import { names, type Scales } from '../scale.ts';

const scales: Scales = {
  specifier: '@yaltaan/form/draft',
  works: {
    'parseDraft: n of O(n)': (n) => {
      const form = createForm(array(field(''), { identity: [] }));
      const schema = object({ version: literal(1), raw: sequence(string()) });
      const draft = { version: 1, raw: names(n) };
      return () => parseDraft(form, schema, draft);
    },
  },
};

export default scales;
