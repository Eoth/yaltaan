// In a file of its own, before any rule of this package is built: what the package keeps of them does not exist yet.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { each, explainRequired, requiredPaths, type Rule } from './index.ts';

test('the rule of an application alone requires, in a list and explained, with no rule of the package built', () => {
  const own: Rule = { name: 'app.own', reads: [['a']], targets: [['a']], check: () => [], required: () => [['a']] };
  assert.deepStrictEqual(explainRequired([own], {}), [{ path: ['a'], rule: 'app.own', values: [], contexts: [] }]);
  assert.deepStrictEqual(requiredPaths([each(['list'], [own])], { list: [1] }), [['list', 0, 'a']]);
});
