import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

interface Binding {
  input: HTMLInputElement;
  destroy(): void;
}

export function resetLaw(open: () => Binding): void {
  test('only an uncanceled reset of the current form restores a live control', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { input, destroy } = open();
    const form = input.form!;
    const root = input.getRootNode();
    const other = form.parentElement!.appendChild(document.createElement('form'));
    const tick = () => t.mock.timers.tick(1);
    let cancel = false;
    const prevent = (event: Event) => {
      if (cancel) event.preventDefault();
    };
    root.addEventListener('reset', prevent);
    try {
      fc.assert(
        fc.property(fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }), (canceled) => {
          input.value = 'draft';
          other.reset();
          tick();
          assert.equal(input.value, 'draft');
          for (cancel of canceled) form.reset();
          const skipped = canceled.every(Boolean);
          assert.equal(input.value, skipped ? 'draft' : '');
          tick();
          assert.equal(input.value, skipped ? 'draft' : 'Ada');
        }),
        { examples: [[[true, false]], [[false, true]], [[true]]], numRuns: 20 },
      );
      cancel = false;
      form.reset();
    } finally {
      root.removeEventListener('reset', prevent);
      other.remove();
      destroy();
    }
    input.value = 'detached';
    tick();
    assert.equal(input.value, 'detached');
    let reads = 0;
    Object.defineProperty(input, 'form', { get: () => (++reads, form) });
    root.dispatchEvent(new window.Event('reset'));
    assert.equal(reads, 0, 'listener survived detachment');
  });
}
