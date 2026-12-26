import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { act } from 'react';

const { window } = new JSDOM();
const { document, Node, FormData } = window;
Object.assign(globalThis, {
  window,
  document,
  Node,
  FormData,
  Element: window.Element,
  IS_REACT_ACT_ENVIRONMENT: true,
});
after(() => window.close());
const { expected, mount, trials } = await import('./field-reset.ts');

for (const mode of ['angular', 'react', 'strict', 'zone'] as const) {
  if (mode === 'zone' && !('Zone' in globalThis)) continue;
  test(`native reset table in ${mode}`, async (t) => {
    for (const trial of trials(mode)) {
      let baseline = 0;
      for (const bound of [false, true]) {
        const page = await act(() => mount(trial, bound));
        try {
          // jsdom resets defaults but has no editor. Its unbound input tells when the reset actually happened.
          for (const index of [1, 2]) {
            const input = page.inputs[index]!;
            let cleared = false;
            const value = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!;
            Object.defineProperties(input, {
              validity: { get: () => ({ badInput: !cleared && page.free.value !== '' }) },
              value: {
                get: () => value.get!.call(input),
                set: (text: string) => {
                  cleared = true;
                  value.set!.call(input, text);
                },
              },
            });
            act(() => {
              input.dispatchEvent(new window.Event('input'));
            });
          }
          await page.stable();
          t.mock.timers.enable({ apis: ['setTimeout'] });
          page.start();
          await act(async () => page.trigger());
          t.mock.timers.tick(1);
          await page.stable();
          const result = page.result();
          if (!bound) baseline = result.renders;
          else assert.deepEqual(result, expected(trial, baseline), JSON.stringify(trial));
        } finally {
          t.mock.timers.reset();
          act(() => page.destroy());
        }
      }
    }
  });
}
