import assert from 'node:assert/strict';
import { test } from 'node:test';

import { JSDOM } from 'jsdom';
import { act, createElement as h, StrictMode } from 'react';
import { parcel, ParcelLabel } from '../../../examples/recipes/parcel-label.ts';

test('editing the shipping label updates its preview and an undo restores the address book name', async () => {
  const { window } = new JSDOM();
  const { document } = window;
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.body);
  const order = parcel('Anita');
  try {
    act(() => root.render(h(StrictMode, null, h(ParcelLabel, { order }))));
    const input = document.querySelector('input')!;
    const label = document.querySelector('output')!;
    assert.equal(input.value, 'Anita');
    for (const [value, preview] of [
      ['  Jo ', 'Jo *'],
      [' ', 'Missing name *'],
    ] as const) {
      input.value = value;
      act(() => {
        input.dispatchEvent(new window.Event('input'));
      });
      assert.equal(label.textContent, preview);
      assert.equal(input.getAttribute('aria-invalid'), String(!value.trim()));
    }
    act(() => order.reset());
    assert.equal(input.value, 'Anita');
    assert.equal(label.textContent, 'Anita');
  } finally {
    act(() => root.unmount());
    window.close();
  }
});
