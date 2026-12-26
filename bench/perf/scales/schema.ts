import {
  array,
  boolean,
  codec,
  decode,
  encode,
  deepPartial,
  discriminatedUnion,
  extend,
  intersect,
  literal,
  map,
  number,
  object,
  omit,
  parse,
  parseAsync,
  partial,
  pick,
  picklist,
  record as dictionary,
  refine,
  refineAsync,
  set,
  string,
  transform,
  tuple,
  union,
  versioned,
  type Codec,
  type Schema,
} from '@yaltaan/schema';
import { names, onRecord, record, type Scales, type SizedWork, type WorkAt } from '../scale.ts';

// The largest sample must fit the 64 segments Standard Schema allows, including any enclosing object.
const chain = (at: WorkAt): SizedWork => ({ from: 16, at });

const lines = array(object({ sku: string(), quantity: number() }));
const checks = (count: number) => Array.from({ length: count }, (_, i) => ({ test: async () => false, path: [i] }));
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

/** The read copies each issue path. Standard Schema can reuse the copy directly. */
function validates(name: string, validateOf: (schema: Schema) => (input: unknown) => unknown): Scales['works'] {
  const work = ({ schema, input }: { readonly schema: Schema; readonly input: unknown }) => {
    const validate = validateOf(schema);
    return () => validate(input);
  };
  return {
    [`${name}: n of O(n + i × d)`]: (n) => work({ schema: lines, input: linesOf(n) }),
    [`${name}: n of O(n + i × d): a chain`]: chain((n) => work(deep(n, false))),
    [`${name}: i of O(n + i × d)`]: (i) => work(wrongAt(64, i)),
    [`${name}: d of O(n + i × d)`]: chain((d) => work(wrongAt(d, 32))),
    [`${name}: n, i of O(n + i × d)`]: (size) => work(wrongAt(1, size)),
    [`${name}: n, d of O(n + i × d)`]: chain((size) => {
      const { schema, input } = wrongAt(size - 1, 100);
      return work({ schema: object({ lines, deep: schema }), input: { lines: linesOf(size), deep: input } });
    }),
  };
}

// The scale supplies the length at run time, so neither table has literal keys here.
function versionChain(count: number): () => Schema {
  const versions: Record<number, Schema> = {};
  const migrations: Record<number, () => { version: number }> = {};
  for (let version = 1; version <= count; version++) {
    versions[version] = object({ version: literal(version) });
    if (version < count) migrations[version] = () => ({ version: version + 1 });
  }
  const build = versioned as (schemas: typeof versions, steps: typeof migrations) => Schema;
  return () => build(versions, migrations);
}

const limits = { context: undefined, maxDepth: 64, maxElements: 1_000_000, maxKeys: 10_000, maxIssues: 1000 };

const scales: Scales = {
  specifier: '@yaltaan/schema',
  works: {
    'Schema.~run: n of O(n)': (n) => {
      const input = linesOf(n);
      return () =>
        lines['~run'](input, { ...limits, issues: [], path: [], limit: 1000, depth: 0, remaining: 1_000_000 });
    },
    'Schema.~run: n of O(n): a chain refused at each level': chain((n) => {
      const { schema, input } = deep(n, true);
      return () =>
        schema['~run'](input, { ...limits, issues: [], path: [], limit: 1000, depth: 0, remaining: 1_000_000 });
    }),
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
    'versioned: n of O(n)': versionChain,
    'refineAsync: n of O(n)': (n) => {
      const base = number();
      const list = checks(n);
      return () => refineAsync(base, list);
    },
    'parseAsync: n of O(n)': (n) => {
      const schema = refineAsync(number(), checks(n));
      const options = { concurrency: 4 };
      return () => parseAsync(schema, 0, options);
    },
    'AsyncSchema.~standard.validate: n of O(n)': (n) => {
      const schema = refineAsync(number(), checks(n));
      return () => schema['~standard'].validate(0);
    },
    'versioned: k of O(k)': (k) => {
      const schema = versionChain(k)();
      const input = { version: 1 };
      return () => parse(schema, input);
    },
    'record: n of O(n)': onRecord((n) => {
      const schema = dictionary(string(), number());
      const input = record(n, 1);
      return () => parse(schema, input);
    }),
    'tuple: n of O(n)': (n) => {
      const schema = tuple(Array<Schema>(n).fill(string()));
      const input = names(n);
      return () => parse(schema, input);
    },
    'map: n of O(n)': (n) => {
      const schema = map(string(), number());
      const input = new Map(names(n).map((name, index) => [name, index]));
      return () => parse(schema, input);
    },
    'set: n of O(n)': (n) => {
      const schema = set(string());
      const input = new Set(names(n));
      return () => parse(schema, input);
    },
    'union: n of O(n)': (n) => {
      const schema = union([number(), ...names(n).map((name) => literal(name))]);
      return () => parse(schema, 'none');
    },
    'intersect: n of O(n)': (n) => {
      const schema = intersect([number(), ...Array<Schema>(n).fill(number())]);
      return () => parse(schema, 1);
    },
    'intersect: n of O(n): disjoint fields': onRecord((n) => {
      const parts = names(n).map((name) => object({ [name]: number() }));
      const schema = intersect([parts[0]!, ...parts.slice(1)]);
      const input = record(n, 1);
      return () => parse(schema, input);
    }),
    'intersect: n of O(n): merging arrays': (n) => {
      const schema = intersect([array(string()), array(string())]);
      const input = names(n);
      return () => parse(schema, input);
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
    'pick: n of O(n)': onRecord((n) => {
      const schema = object(record(n, number()));
      const keys = names(n);
      return () => pick(schema, keys);
    }),
    'omit: n of O(n)': onRecord((n) => {
      const schema = object(record(n, number()));
      const keys = names(n);
      return () => omit(schema, keys);
    }),
    'extend: n of O(n)': onRecord((n) => {
      const schema = object(record(n, number()));
      const fields = record(n, string());
      return () => extend(schema, fields);
    }),
    'partial: n of O(n)': onRecord((n) => {
      const schema = object(record(n, number()));
      return () => partial(schema);
    }),
    'deepPartial: n of O(n)': onRecord((n) => {
      const schema = object(record(n, array(object({ quantity: number() }))));
      return () => deepPartial(schema);
    }),
    'deepPartial: n of O(n): a chain': (n) => {
      const schema = object({ root: deep(n, false).schema });
      return () => deepPartial(schema);
    },
    'decode: n of O(n)': (n) => {
      const schema = array(codec(transform(string(), Number), String));
      const input = Array<string>(n).fill('42');
      return () => decode(schema, input);
    },
    'encode: n of O(n)': (n) => {
      const amount = codec(transform(string(), Number), String);
      const schema = array(object({ amount: union([boolean(), amount]) }));
      const output = Array.from({ length: n }, (_, amount) => ({ amount }));
      return () => encode(schema, output);
    },
    'encode: n of O(n): a chain': chain((n) => {
      let schema: Codec = codec(transform(string(), Number), String);
      let output: unknown = 1;
      for (let i = 0; i < n; i++) {
        schema = object({ item: schema });
        output = { item: output };
      }
      return () => encode(schema, output);
    }),
    'parse: n of O(n): callbacks': (n) => {
      const schema = array(
        refine(
          transform(string(), (text) => text.length),
          (length) => length > 0,
        ),
      );
      const input = names(n);
      return () => parse(schema, input, { abortEarly: true });
    },
    'parse: n of O(n)': (n) => {
      const input = linesOf(n);
      return () => parse(lines, input);
    },
    'parse: n of O(n): a chain': chain((n) => {
      const { schema, input } = deep(n, false);
      return () => parse(schema, input);
    }),
    'parse: n of O(n): a chain refused at each level': chain((n) => {
      const { schema, input } = deep(n, true);
      return () => parse(schema, input);
    }),
    'picklist: n of O(n)': (n) => {
      const options = names(n);
      return () => picklist(options);
    },
  },
};

export default scales;
