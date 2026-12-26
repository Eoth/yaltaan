import assert from 'node:assert/strict';
import { test } from 'node:test';

import { number, string, type StandardSchema } from '@yaltaan/schema';
import { array, createForm, field, group, type OutputOf } from './index.ts';

test('a choice of options can change the output type or leave out a child', () => {
  const either = (numeric: boolean) => {
    const options = numeric ? { schema: number() } : { schema: string() };
    function constant<T>(value: T): StandardSchema<unknown, T> {
      return { '~standard': { version: 1, vendor: 'example', validate: () => ({ value }) } };
    }
    const choose = numeric ? { schema: constant(3) } : { schema: constant('Ada') };
    const flag = numeric ? { hidden: { reads: [], when: () => true } } : undefined;
    const value = field<string | number>(numeric ? 3 : 'Ada');
    const spec = group({
      value: field(value.initial, options),
      parsedGroup: group({}, choose),
      parsedList: array(field(''), choose),
      field: field(1, flag),
      group: group({}, flag),
      array: array(field(''), flag),
    });
    const output: OutputOf<typeof spec> = {
      value: value.initial,
      parsedGroup: value.initial,
      parsedList: value.initial,
      field: numeric ? undefined : 1,
      group: numeric ? undefined : {},
      array: numeric ? undefined : [],
    };
    const check = (result: OutputOf<typeof spec>) => {
      const expected: string | number = result.value;
      const parsed: (string | number)[] = [result.parsedGroup, result.parsedList];
      void [expected, parsed];
    };
    check(output);
    assert.deepEqual(createForm(spec).submit(), { ok: true, value: output });
  };
  either(false);
  either(true);
});

test('group and list validators see omitted children even when their raw values are present', () => {
  const row = { detail: field('saved', { hidden: { reads: [], when: () => true } }) };
  const seen: unknown[] = [];
  const item = group(row, {
    validate: (input) => {
      // @ts-expect-error a hidden child is absent from the submitted input
      const required: string = input.detail;
      seen.push(required);
      return [];
    },
  });
  const form = createForm(
    array(item, {
      initial: [{ detail: 'saved' }],
      validate: (items) => {
        // @ts-expect-error an enclosing list also sees the omission
        const required: string = items[0]!.detail;
        seen.push(required);
        return [];
      },
    }),
  );
  assert.deepEqual(form.submit(), { ok: true, value: [{ detail: undefined }] });
  assert.deepEqual(seen, [undefined, undefined]);
});
