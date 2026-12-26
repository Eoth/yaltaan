import assert from 'node:assert/strict';
import { after, test } from 'node:test';

import type { ReadableNode } from '@yaltaan/core/reactive';
import { createForm, field, group } from '@yaltaan/form';
import { JSDOM } from 'jsdom';

const { window } = new JSDOM();
const { document, Element, SVGElement } = window;
Object.assign(globalThis, { window, document, Element, SVGElement });
after(() => window.close());

const { createApp, createSSRApp, h, nextTick } = await import('vue');
const { renderToString } = await import('vue/server-renderer');
const { nodeRef } = await import('./index.ts');

function count(node: ReadableNode<unknown>) {
  const calls = { starts: 0, stops: 0 };
  const subscribe = node.subscribe.bind(node);
  node.subscribe = (listener) => {
    calls.starts++;
    const stop = subscribe(listener);
    return () => {
      calls.stops++;
      stop();
    };
  };
  return calls;
}

test('editing a field only renders its consumers and keeps their subscriptions until unmount', async () => {
  const form = createForm(group({ name: field('Ada'), city: field('Paris') }));
  const { name, city } = form.children;
  const counts = [name.raw, city.raw, form.dirty].map(count);
  const draws = [0, 0, 0];
  const Input = {
    setup() {
      const text = nodeRef(name.raw);
      return () => {
        draws[0]!++;
        return h('input', { value: text.value, onInput: (e: Event) => name.set((e.target as HTMLInputElement).value) });
      };
    },
  };
  function label(node: ReadableNode<unknown>, index: number) {
    return {
      setup() {
        const ref = nodeRef(node);
        return () => {
          draws[index]!++;
          return h('span', String(ref.value));
        };
      },
    };
  }
  const City = label(city.raw, 1);
  const Dirty = label(form.dirty, 2);
  const app = createApp(() => [h(Input), h(City), h(Dirty)]);
  const page = document.createElement('div');
  app.mount(page);
  const input = page.querySelector('input')!;
  assert.equal(input.value, 'Ada');
  assert.equal(page.textContent, 'Parisfalse');
  input.value = 'Ada L';
  input.dispatchEvent(new window.Event('input'));
  await nextTick();
  assert.equal(name.raw.get(), 'Ada L');
  assert.equal(page.textContent, 'Paristrue');
  assert.deepEqual(draws, [2, 1, 2]);
  name.set('Emmy');
  name.set('Grace');
  await nextTick();
  assert.equal(input.value, 'Grace');
  assert.deepEqual(draws, [3, 1, 2]);
  assert.deepEqual(counts, Array(3).fill({ starts: 1, stops: 0 }));
  app.unmount();
  assert.deepEqual(counts, Array(3).fill({ starts: 1, stops: 1 }));
});

test('server setup reads without subscribing and hydration reuses the element and follows the client', async () => {
  function page() {
    const form = createForm(field('<Ada>'));
    const calls = count(form.raw);
    const app = createSSRApp({
      setup() {
        const text = nodeRef(form.raw);
        return () => h('b', text.value);
      },
    });
    return { form, calls, app };
  }
  const server = page();
  const host = document.createElement('div');
  host.innerHTML = await renderToString(server.app);
  assert.equal(host.innerHTML, '<b>&lt;Ada&gt;</b>');
  assert.deepEqual(server.calls, { starts: 0, stops: 0 });
  const element = host.firstChild;
  const client = page();
  client.app.mount(host);
  client.form.set('Emmy');
  await nextTick();
  assert.equal(host.firstChild, element);
  assert.equal(host.textContent, 'Emmy');
  client.app.unmount();
  assert.deepEqual(client.calls, { starts: 1, stops: 1 });
});
