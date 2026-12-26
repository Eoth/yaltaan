import {
  checkSchema,
  fail,
  isRecord,
  make,
  overBudget,
  writing,
  type InferInput,
  type InferOutput,
  type Schema,
} from './read.ts';

type Versions = Readonly<Record<number, Schema>>;

// Keep the decimal prefix and its successor. At a 9 the carry uses the successor of the prefix.
// Depth follows the number of digits, independent of the number of schemas in the table.
type Increment<
  T extends string,
  Prefix extends string = '',
  Sum extends string = '1',
> = T extends `${infer D extends number}${infer Rest}`
  ? Increment<Rest, `${Prefix}${D}`, D extends 9 ? `${Sum}0` : `${Prefix}${[1, 2, 3, 4, 5, 6, 7, 8, 9][D]}`>
  : Sum extends `${infer N extends number}`
    ? number extends N
      ? never
      : N
    : never;

type Next<K extends number> = K extends unknown ? Increment<`${K}`> : never;

// Require the keys of every branch. Only a common key can supply the predecessor of another version.
type Keys<S> = S extends unknown ? keyof S : never;
type Tagged<S, Allowed = 1 | Next<keyof S & number>> = {
  [K in Keys<S>]: K extends Allowed ? Schema<{ version: K }, unknown> : never;
};

// The source may produce either output, but the result must be accepted by every possible destination.
type Destination<S extends Schema> = (S extends unknown ? (value: InferInput<S>) => void : never) extends (
  value: infer I,
) => void
  ? I
  : never;

type Links<S extends Record<keyof S, Schema>> = {
  [K in keyof S & number as Next<K> extends keyof S ? K : never]: (
    value: InferOutput<S[K]>,
  ) => Next<K> extends keyof S ? Destination<S[Next<K>]> : never;
};

type Latest<S extends Record<keyof S, Schema>> = InferOutput<S[Exclude<keyof S, keyof Links<S>>]>;

function tag(value: Readonly<Record<string, unknown>>): unknown {
  return Object.hasOwn(value, 'version') ? value['version'] : undefined;
}

/**
 * Reads a plain object at its own numeric `version`, then migrates and checks each successor through the last.
 * Declare versions 1 to N and a synchronous migration under each source number below N. An unknown tag fails
 * at `version`. A thrown migration or a rejected result fails at the object with the destination in `params.version`.
 * Exhaustion at a destination reports `schema.too_complex` at the object unless a simultaneous width limit
 * takes precedence. A throwing access to generated data gives `schema.unreadable` at the object.
 * @pure
 * @sharing structural
 * @complexity O(n) to build (n = versions), O(k) to read (k = versions visited), plus schemas and migrations
 * @throws TypeError for incomplete tables, invalid schemas or non-function migrations
 * @throws what a schema callback throws outside a migration
 * @since 0.2
 * @experimental
 */
export function versioned<const S extends Record<keyof S, Schema> & { 1: Schema }>(
  schemas: S & Tagged<S>,
  migrations: NoInfer<keyof S extends 1 ? Record<PropertyKey, never> : Links<S>>,
): Schema<InferInput<S[keyof S & number]>, Latest<S>>;
export function versioned(
  schemas: Versions,
  migrations: Readonly<Record<number, (value: unknown) => unknown>>,
): Schema {
  const count = Reflect.ownKeys(schemas).length;
  if (count === 0 || Reflect.ownKeys(migrations).length !== count - 1) throw new TypeError('incomplete versions');
  const readers: Schema[] = [];
  const steps: ((value: unknown) => unknown)[] = [];
  for (let i = 1; i <= count; i++) {
    const schema = Object.hasOwn(schemas, i) ? schemas[i] : undefined;
    checkSchema(schema);
    readers.push(schema!);
    if (i < count) {
      const step = Object.hasOwn(migrations, i) ? migrations[i] : undefined;
      if (typeof step !== 'function') throw new TypeError('missing migration');
      steps.push(step);
    }
  }

  return make((input, reading) => {
    if (reading[writing()]) return fail(reading, 'schema.conflict');
    if (!isRecord(input)) {
      fail(reading, 'schema.invalid_type', { expected: 'object' });
      return input;
    }
    if (overBudget(reading, 1, Infinity)) return input;
    const { issues, limit, path } = reading;
    path.push('version');
    const version = tag(input);
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > count) {
      fail(reading, 'schema.unknown_version');
      path.pop();
      return input;
    }
    path.pop();
    const start = issues.length;
    let value = readers[version - 1]!['~run'](input, reading);
    if (issues.length !== start) return input;
    for (let i = version; i < count; i++) {
      if (overBudget(reading, 1, Infinity)) return input;
      const step = steps[i - 1]!;
      try {
        value = step(value);
      } catch {
        fail(reading, 'schema.migration_failed', { version: i + 1 });
        return input;
      }
      if (overBudget(reading, 1, Infinity)) return input;
      if (isRecord(value) && tag(value) === i + 1) {
        // Generated fields have no reliable path in the saved object. Stop at the first rejection.
        const at = path.length;
        reading.limit = start;
        try {
          value = readers[i]!['~run'](value, reading);
        } finally {
          path.length = at;
          if (reading.remaining >= 0) reading.limit = limit;
        }
        if (issues.length === start) continue;
        if (reading.remaining < 0) {
          const issue = issues[start]!;
          if (issue.code !== 'schema.too_many_issues') issues[start] = { ...issue, path: path.slice() };
          return input;
        }
        issues.length = start;
      }
      fail(reading, 'schema.migration_failed', { version: i + 1 });
      return input;
    }
    return value;
  });
}
