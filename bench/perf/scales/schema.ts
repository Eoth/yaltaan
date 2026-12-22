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

const scales: Scales = {
  specifier: '@yaltaan/schema',
  works: {
    'Schema.~run: n of O(n)': (n) => {
      const input = linesOf(n);
      return () => lines['~run'](input, { issues: [], path: [] } as never);
    },
    'Schema.~standard.validate: n of O(n)': (n) => {
      const input = linesOf(n);
      return () => lines['~standard'].validate(input);
    },
    'StandardProps.validate: n of O(n)': (n) => {
      const input = linesOf(n);
      const { validate } = array(string())['~standard'];
      return () => validate(input);
    },
    'array: n of O(n)': (n) => {
      const [schema, input] = [array(string()), names(n)];
      return () => parse(schema, input);
    },
    'discriminatedUnion: n of O(n)': (n) => {
      const options = names(n).map((kind) => object({ kind: literal(kind) }));
      return () => discriminatedUnion('kind', options);
    },
    'object: k of O(k)': onRecord((k) => {
      const schema = object(record<Schema>(k, number()));
      const input = record(k, 1);
      return () => parse(schema, input);
    }),
    'parse: n of O(n)': (n) => {
      const input = linesOf(n);
      return () => parse(lines, input);
    },
    'picklist: n of O(n)': (n) => {
      const options = names(n);
      return () => picklist(options);
    },
  },
};

export default scales;
