import '@angular/compiler';

import { createEnvironmentInjector, EnvironmentInjector, RendererFactory2, signal } from '@angular/core';
import { getTestBed, TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { signalsOf, validateRules } from '@yaltaan/angular';
import { createForm, field, group, type Spec } from '@yaltaan/form';
import { allOrNone, type Rule } from '@yaltaan/rules';
import { names, record, type Scales } from '../../../bench/perf/scale.ts';

import { numericChoice } from '../src/select.ts';

// Angular's packages are partially compiled: Node loads them with the JIT compiler above.
getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
TestBed.configureTestingModule({ providers: [{ provide: RendererFactory2, useValue: null }] });
const environment = TestBed.inject(EnvironmentInjector);

/** Runs `work` with an injector of its own, destroyed after it. */
function within(work: (injector: EnvironmentInjector) => unknown): void {
  const injector = createEnvironmentInjector([], environment);
  work(injector);
  injector.destroy();
}

const scales = {
  specifier: '@yaltaan/angular',
  works: {
    'bindField: n of O(n)': (n) => {
      const options = Array.from({ length: n }, (_, index) => ({ value: index + '.00' }));
      return () => numericChoice(options, n - 1);
    },
    'signalsOf: c of O(c)': (c) => {
      const node = createForm(group(record<Spec>(c, field(0))));
      return () => within((injector) => signalsOf(node, { injector }).children);
    },
    'validateRules: r of O(r × d)': (r) => {
      const model = signal({ a: 1, b: 2 });
      const rules = Array.from({ length: r }, () => allOrNone([['a'], ['b']]));
      return () => within((injector) => form(model, (at) => validateRules(at, rules), { injector }));
    },
    'validateRules: d of O(r × d)': (d) => {
      const model = signal<unknown>({ a: 1 });
      const rules = [allOrNone(names(d).map((name) => [name]))];
      return () => within((injector) => form(model, (at) => validateRules(at, rules), { injector }));
    },
    'validateRules: d of O(d)': (d) => {
      const model = signal(record(d, 1));
      const rule: Rule = { reads: names(d).map((name) => [name]), targets: [[]], check: () => [] };
      const [injector, turn] = [createEnvironmentInjector([], environment), { at: 0 }];
      const tree = form(model, (at) => validateRules(at, [rule]), { injector });
      return () => {
        model.update((value) => ({ ...value, key0: (turn.at += 1) }));
        return tree().valid();
      };
    },
    // Every element of a list at fault, on a target of its own, one of them written, then the errors of each read, as a
    // view of the list reads them. The others keep their identity, as Angular asks: it holds the fields of the elements
    // that a write replaces.
    'validateRules: k of O(k)': (k) => {
      const paths = names(k).map((_, index) => ['rows', index, 'price']);
      const issues = paths.map((at) => ({ code: 'shop.price', path: at, params: {} }));
      const rule: Rule = { reads: [['rows']], targets: paths, check: () => issues };
      const model = signal({ rows: names(k).map(() => ({ price: 0 })) });
      const [injector, turn] = [createEnvironmentInjector([], environment), { at: 0 }];
      const tree = form(model, (at) => validateRules(at, [rule]), { injector });
      return () => {
        model.update(({ rows }) => ({ rows: rows.with(0, { price: (turn.at += 1) }) }));
        return paths.reduce((sum, _, at) => sum + tree.rows[at]!.price().errors().length, 0);
      };
    },
  },
} satisfies Scales;

export default scales;
