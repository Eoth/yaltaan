import {
  array,
  discriminatedUnion,
  literal,
  number,
  object,
  parse,
  picklist,
  string,
  type Schema,
} from '@yaltaan/schema';
import { names, onRecord, record, type Scales } from '../scale.ts';

const lines = array(object({ sku: string(), quantity: number() }));
const linesOf = (count: number): unknown => names(count).map((sku) => ({ sku, quantity: 1 }));

/** A schema `depth` objects deep, each beside a number, and an input for it, whose numbers are texts when `wrong`. */
function deep(depth: number, wrong: boolean): { readonly schema: Schema; readonly input: unknown } {
  let [schema, input]: [Schema, unknown] = [number(), 1];
  for (let level = 0; level < depth; level += 1) {
    schema = object({ inner: schema, size: number() });
    input = { inner: input, size: wrong ? '1' : 1 };
  }
  return { schema, input };
}

/** A schema `depth` objects deep down to a list of numbers, and an input for it, whose `count` numbers are texts. */
function wrongAt(depth: number, count: number): { readonly schema: Schema; readonly input: unknown } {
  let [schema, input]: [Schema, unknown] = [array(number()), names(count)];
  for (let level = 1; level < depth; level += 1) {
    [schema, input] = [object({ inner: schema }), { inner: input }];
  }
  return { schema, input };
}

/** What `validate` costs: a read, and the path of each issue in the form of the standard, segment by segment. */
function validates(name: string, validateOf: (schema: Schema) => (input: unknown) => unknown): Scales['works'] {
  const work = ({ schema, input }: { readonly schema: Schema; readonly input: unknown }) => {
    const validate = validateOf(schema);
    return () => validate(input);
  };
  return {
    [`${name}: n of O(n + i × d)`]: (n) => work({ schema: lines, input: linesOf(n) }),
    [`${name}: n of O(n + i × d): a chain`]: (n) => work(deep(n, false)),
    [`${name}: i of O(n + i × d)`]: (i) => work(wrongAt(64, i)),
    [`${name}: d of O(n + i × d)`]: { from: 32, at: (d) => work(wrongAt(d, 500)) },
    [`${name}: n, i of O(n + i × d)`]: (size) => work(wrongAt(1, size)),
    [`${name}: n, d of O(n + i × d)`]: (size) => {
      const { schema, input } = wrongAt(size, 100);
      return work({ schema: object({ lines, deep: schema }), input: { lines: linesOf(size), deep: input } });
    },
  };
}

const scales: Scales = {
  specifier: '@yaltaan/schema',
  works: {
    'Schema.~run: n of O(n)': (n) => {
      const input = linesOf(n);
      return () => lines['~run'](input, { issues: [], path: [] } as never);
    },
    'Schema.~run: n of O(n): a chain refused at each level': (n) => {
      const { schema, input } = deep(n, true);
      return () => schema['~run'](input, { issues: [], path: [] } as never);
    },
    ...validates('Schema.~standard.validate', (schema) => (input) => schema['~standard'].validate(input)),
    ...validates('StandardProps.validate', (schema) => schema['~standard'].validate),
    'array: n of O(n)': (n) => {
      const [schema, input] = [array(string()), names(n)];
      return () => parse(schema, input);
    },
    'discriminatedUnion: n of O(n)': (n) => {
      const options = names(n).map((kind) => object({ kind: literal(kind) }));
      return () => discriminatedUnion('kind', options);
    },
    'object: k of O(k): built': onRecord((k) => {
      const entries = record<Schema>(k, number());
      return () => object(entries);
    }),
    'object: k of O(k)': onRecord((k) => {
      const schema = object(record<Schema>(k, number()));
      const input = record(k, 1);
      return () => parse(schema, input);
    }),
    'parse: n of O(n)': (n) => {
      const input = linesOf(n);
      return () => parse(lines, input);
    },
    'parse: n of O(n): a chain': (n) => {
      const { schema, input } = deep(n, false);
      return () => parse(schema, input);
    },
    'parse: n of O(n): a chain refused at each level': (n) => {
      const { schema, input } = deep(n, true);
      return () => parse(schema, input);
    },
    'picklist: n of O(n)': (n) => {
      const options = names(n);
      return () => picklist(options);
    },
  },
};

export default scales;
