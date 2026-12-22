import type { Path } from '@yaltaan/core/path';
import {
  allOrNone,
  assertDeclaredReads,
  atLeast,
  checkRules,
  each,
  exactly,
  mutuallyExclusive,
  requiredIf,
  requiredPaths,
  unique,
  type Rule,
} from '@yaltaan/rules';
import { heavy, names, nested, onRecord, record, type Scales, type SizedWork } from '../scale.ts';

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
      const rule = each(['list'], [requiredIf({ reads: [['a']], when: () => true }, [['b']])]);
      const values = { list: names(k).map(() => ({ a: 1, b: 2 })) };
      return () => rule.required?.(values);
    },
    'allOrNone: k of O(k)': onFields(allOrNone),
    // A rule that declares the fields it reads, one by one.
    'assertDeclaredReads: r of O(r × d × l)': onRecord((r) => {
      const [reads, values] = [pathsOf(r), record(r, 'filled') as Record<string, unknown>];
      const rule: Rule = {
        reads: [...pathsOf(8).map(([name]) => ['other', name!]), []],
        targets: [[]],
        check: (given) => {
          for (const [name] of reads) {
            void (given as Record<string, unknown>)[name as string];
          }
          return [];
        },
      };
      return () => assertDeclaredReads(rule, values);
    }),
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
      calls: 2,
      at: (l) => {
        // 1,000 reads in all: those that go down to the last record, then its field, again and again.
        const [path, values] = [names(l), nested(l, 1)];
        const rule: Rule = {
          reads: [path],
          targets: [[]],
          check: (given) => {
            const last = path.slice(0, -1).reduce((at, name) => (at as Record<string, unknown>)[name], given);
            for (let read = l - 1; read < 1000; read += 1) {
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
    'checkRules: r of O(r)': onRecord((r) => {
      const rules = pathsOf(r).map((path) => allOrNone([path, ['key0']]));
      const values = record(r, 'filled');
      return () => checkRules(rules, values);
    }),
    'each: e of O(e × r)': (e) => {
      const values = { list: names(e).map(() => ({ a: 1, b: 2 })) };
      return () => each(['list'], [blankPair]).check(values);
    },
    'each: r of O(e × r)': heavy((r) => {
      const rules = Array.from({ length: r }, () => blankPair);
      const values = { list: names(4).map(() => ({ a: 1, b: 2 })) };
      return () => each(['list'], rules).check(values);
    }),
    'exactly: k of O(k)': onRecord((k) => {
      const [paths, values] = [pathsOf(k), record(k, 'filled')];
      return () => exactly(k, paths).check(values);
    }),
    'exactly: e of O(e)': (e) => {
      const values = { list: names(e) };
      return () => exactly(e, { list: ['list'] }).check(values);
    },
    'mutuallyExclusive: k of O(k)': (k) => {
      const [paths, values] = [pathsOf(k), { key0: 'filled' }];
      return () => mutuallyExclusive(paths).check(values);
    },
    'requiredIf: k of O(k)': onFields((paths) => requiredIf(always, paths)),
    'requiredPaths: r of O(r)': {
      from: 64,
      calls: 40,
      at: (r) => {
        const rules = pathsOf(r).map((path) => requiredIf(always, [path]));
        return () => requiredPaths(rules, {});
      },
    },
    'unique: e of O(e)': (e) => {
      const values = { list: names(e) };
      return () => unique(['list'], []).check(values);
    },
  },
};

export default scales;
