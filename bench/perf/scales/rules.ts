import type { Path } from '@yaltaan/core/path';
import {
  aggregate,
  allOrNone,
  assertDeclaredReads,
  atLeast,
  atMost,
  checkRules,
  each,
  exactly,
  explainRequired,
  mutuallyExclusive,
  refine,
  requiredIf,
  requiredPaths,
  ruleCycle,
  unique,
  when,
  type Rule,
} from '@yaltaan/rules';
import { crowdedNumbers } from '@yaltaan/testing';
import { names, nested, onRecord, record, type Scales, type SizedWork } from '../scale.ts';

const always = { reads: [['key0']], when: () => true };
const pathsOf = (count: number): Path[] => names(count).map((name) => [name]);
const blankPair: Rule = allOrNone([['a'], ['b']]);

/** A rule of a list of fields, built and checked, every field filled. */
const onFields = (rule: (paths: readonly Path[]) => Rule): SizedWork =>
  onRecord((k) => {
    const [paths, values] = [pathsOf(k), record(k, 'filled')];
    return () => rule(paths).check(values);
  });

const scales: Scales = {
  specifier: '@yaltaan/rules',
  works: {
    'Rule.check: k of O(k)': onRecord((k) => {
      const [rule, values] = [allOrNone(pathsOf(k)), record(k, 'filled')];
      return () => rule.check(values);
    }),
    'Rule.required: k of O(k)': (k) => {
      const { required } = each(['list'], [requiredIf({ reads: [['a']], when: () => true }, [['b']])]);
      const values = { list: names(k).map(() => ({ a: 1, b: 2 })) };
      return () => required!(values);
    },
    'aggregate: e of O(e)': (e) => {
      const values = { list: names(e) };
      const rule = aggregate(['list'], { initial: 0, reduce: (n) => n + 1, check: (n) => n === e });
      return () => rule.check(values);
    },
    'allOrNone: k of O(k)': onFields(allOrNone),
    // A rule that reads eight fields, each declared after eight others, again and again.
    'assertDeclaredReads: r of O(r × d × l)': (r) => {
      const [fields, values] = [names(8), record(8, 'filled')];
      const rule: Rule = {
        reads: [...pathsOf(8).map(([name]) => ['other', name!]), []],
        targets: [[]],
        check: (given) => {
          for (let read = 0; read < r; read += 1) {
            void (given as Record<string, unknown>)[fields[read % 8]!];
          }
          return [];
        },
      };
      return () => assertDeclaredReads(rule, values);
    },
    'assertDeclaredReads: d of O(r × d × l)': (d) => {
      const rule: Rule = {
        reads: [...pathsOf(d), ['last']],
        targets: [[]],
        check: (given) => {
          for (let read = 0; read < 8; read += 1) {
            void (given as Record<string, unknown>)['last'];
          }
          return [];
        },
      };
      return () => assertDeclaredReads(rule, { last: 1 });
    },
    'assertDeclaredReads: l of O(r × d × l)': {
      from: 16,
      at: (l) => {
        // 300 reads in all: those that go down to the last record, then its field, again and again.
        const [path, values] = [names(l), nested(l, 1)];
        const rule: Rule = {
          reads: [path],
          targets: [[]],
          check: (given) => {
            const last = path.slice(0, -1).reduce((at, name) => (at as Record<string, unknown>)[name], given);
            for (let read = l - 1; read < 300; read += 1) {
              void (last as Record<string, unknown>)[path[l - 1]!];
            }
            return [];
          },
        };
        return () => assertDeclaredReads(rule, values);
      },
    },
    'atLeast: k of O(k)': onFields((paths) => atLeast(1, paths)),
    'atLeast: e of O(e)': (e) => {
      const values = { list: names(e) };
      return () => atLeast(e, { list: ['list'] }).check(values);
    },
    'atMost: k of O(k)': onFields((paths) => atMost(paths.length, paths)),
    'atMost: e of O(e)': (e) => {
      const values = { list: names(e) };
      return () => atMost(e, { list: ['list'] }).check(values);
    },
    'checkRules: r of O(r)': onRecord((r) => {
      const rules = pathsOf(r).map((path) => allOrNone([path, ['key0']]));
      const values = record(r, 'filled');
      return () => checkRules(rules, values);
    }),
    'each: e of O(e × r)': (e) => {
      const values = { list: names(e).map(() => ({ a: 1, b: 2 })) };
      return () => each(['list'], [blankPair]).check(values);
    },
    'each: r of O(e × r)': (r) => {
      const rules = Array.from({ length: r }, () => blankPair);
      const values = { list: names(4).map(() => ({ a: 1, b: 2 })) };
      return () => each(['list'], rules).check(values);
    },
    'each: e of O(e × r): every element refused': (e) => {
      const values = { list: names(e).map(() => ({ a: 1 })) };
      return () => each(['list'], [blankPair]).check(values);
    },
    'exactly: k of O(k): every field in excess': onFields((paths) => exactly(0, paths)),
    'exactly: k of O(k): check a filled group again': onRecord((k) => {
      const rule = exactly(k, pathsOf(k));
      const values = record(k, 'filled');
      return () => rule.check(values);
    }),
    'exactly: e of O(e)': (e) => {
      const values = { list: names(e) };
      return () => exactly(e, { list: ['list'] }).check(values);
    },
    'explainRequired: r of O(r)': (r) => {
      const rules = [each(['list'], [requiredIf(always, [['other']])])];
      const values = { list: names(r).map((key0) => ({ key0 })) };
      return () => explainRequired(rules, values);
    },
    'refine: r of O(r)': (r) => {
      const base = { '~standard': { version: 1, vendor: 'test', validate: (value: unknown) => ({ value }) } } as const;
      const rules = Array<Rule>(r).fill(blankPair);
      return () => refine(base, rules);
    },
    'ruleCycle: d of O(d × d)': {
      from: 24,
      at: (d) => {
        const named = Object.fromEntries(
          names(d).map((name, i) => [name, requiredIf({ reads: [[i]], when: Boolean }, [[i + 1]])]),
        );
        return () => ruleCycle(named);
      },
    },
    'when: k of O(k)': (k) => {
      const cases = new Map(names(k).map((name) => [name, [blankPair]]));
      return () => when(['kind'], cases);
    },
    'mutuallyExclusive: k of O(k)': (k) => {
      const [paths, values] = [pathsOf(k), { key0: 'filled' }];
      return () => mutuallyExclusive(paths).check(values);
    },
    'requiredIf: k of O(k)': onFields((paths) => requiredIf(always, paths)),
    'requiredPaths: r of O(r)': {
      from: 64,
      at: (r) => {
        const rules = pathsOf(r).map((path) => requiredIf(always, [path]));
        return () => requiredPaths(rules, {});
      },
    },
    'unique: e of O(e)': (e) => {
      const values = { list: names(e) };
      return () => unique(['list'], []).check(values);
    },
    'unique: e of O(e): every element twice': (e) => {
      const values = { list: [...names(e / 2), ...names(e / 2)] };
      return () => unique(['list'], []).check(values);
    },
    // Far enough that a comparison with all the elements before weighs more than the rest.
    'unique: e of O(e): numbers chosen to meet': {
      from: 1024,
      at: (e) => {
        const values = { list: crowdedNumbers(e) };
        return () => unique(['list'], []).check(values);
      },
    },
  },
};

export default scales;
