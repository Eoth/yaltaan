import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGraph, type ReadableNode, type SourceNode } from '@yaltaan/core/reactive';
import { assertType, declareAdversarial, fc, type Equal } from '@yaltaan/testing';
import type { Ref } from 'vue';

// Vue's bundler build reads process.env.NODE_ENV even in the browser test bundle.
if (!('process' in globalThis)) Object.assign(globalThis, { process: { env: {} } });
const { computed, effectScope, isReadonly, isRef, reactive, shallowReactive, shallowRef, watchSyncEffect } =
  await import('vue');
const { nodeRef } = await import('./index.ts');

const number = fc.oneof(fc.integer(), fc.constantFrom(NaN, -0, 0, 1));
const wrappers: Record<string, (node: SourceNode<number>) => SourceNode<number>> = {
  plain: (node) => node,
  shallowReactive,
  reactive,
};

for (const [name, wrap] of Object.entries(wrappers)) {
  test(`${name}: an outside reader sees one shallow ref assignment per batch until disposal`, () => {
    fc.assert(
      fc.property(number, fc.array(fc.array(number), { minLength: 1 }), (initial, batches) => {
        const graph = createGraph();
        const node = graph.source(initial);
        const scope = effectScope();
        const ref = scope.run(() => nodeRef(wrap(node)))!;
        const native = shallowRef(initial);
        const reader = effectScope();
        const actual: number[] = [];
        const expected: number[] = [];
        reader.run(() => {
          watchSyncEffect(() => actual.push(ref.value));
          watchSyncEffect(() => expected.push(native.value));
        });
        for (const writes of batches) {
          graph.batch(() => {
            for (const [i, value] of writes.entries()) {
              if (i % 2) node.set(value);
              else ref.value = value;
              assert.equal(node.get(), value);
              assert.equal(ref.value, value);
              assert.equal(actual.length, expected.length);
            }
          });
          if (writes.length) native.value = writes.at(-1)!;
          assert.deepEqual(actual, expected);
        }
        scope.stop();
        ref.value = 2;
        assert.equal(ref.value, 2);
        assert.deepEqual(actual, expected);
        reader.stop();
      }),
      { examples: [[0, [[1, 0]]]] },
    );
  });
}

test('a standalone scope needs no injection context', () => {
  const warn = console.warn;
  const warnings: unknown[] = [];
  const scope = effectScope();
  try {
    console.warn = (...args) => warnings.push(args);
    scope.run(() => nodeRef(createGraph().source(0)));
    assert.deepEqual(warnings, []);
  } finally {
    console.warn = warn;
    scope.stop();
  }
});

test('a node without a setter reports the same read-only state as a computed ref', () => {
  const scope = effectScope();
  try {
    const graph = createGraph();
    const source = graph.source({ n: 1 });
    const derived = graph.derived([source], (value) => value);
    scope.run(() => {
      const writable = nodeRef(source);
      const ref = nodeRef(derived);
      const native = computed(() => writable.value);
      assert.equal(isReadonly(writable), false);
      assert.equal(isReadonly(ref), isReadonly(native));
      assert.equal(ref.value, native.value);
      source.set({ n: 2 });
      assert.equal(ref.value, native.value);
    });
  } finally {
    scope.stop();
  }
});

test('every assignment reaches the source comparator, including repeated values', () => {
  fc.assert(
    fc.property(number, fc.array(number), (initial, writes) => {
      const received: number[] = [];
      const source = createGraph().source(initial, {
        equals(current, next) {
          received.push(next);
          return Object.is(current, next);
        },
      });
      const scope = effectScope();
      const ref = scope.run(() => nodeRef(source))!;
      for (const value of writes) ref.value = value;
      ref.value = ref.value;
      assert.deepEqual(received, [...writes, source.get()]);
      scope.stop();
    }),
  );
});

test('a failed first read still tracks the node, including recovery and the next error', () => {
  const graph = createGraph();
  const input = graph.source(0);
  const failure = new Error();
  const node = graph.derived([input], (value) => {
    if (!value) throw failure;
    return value;
  });
  const scope = effectScope();
  const seen: unknown[] = [];
  scope.run(() => {
    const ref = nodeRef(node);
    watchSyncEffect(() => {
      try {
        seen.push(ref.value);
      } catch (error) {
        seen.push(error);
      }
    });
    input.set(1);
    input.set(0);
    // @ts-expect-error a derived node has no setter
    assert.throws(() => (ref.value = 2), TypeError);
  });
  scope.stop();
  assert.deepEqual(seen, [failure, 1, failure]);
  assert.equal(seen[0], failure);
});

test('a scope owns one subscription even if it stops during subscribe', () => {
  for (const immediate of [false, true]) {
    const scope = effectScope();
    let starts = 0;
    let stops = 0;
    const node = {
      get: () => 1,
      subscribe() {
        starts++;
        if (immediate) scope.stop();
        return () => stops++;
      },
    };
    scope.run(() => nodeRef(node));
    assert.equal(starts, 1);
    assert.equal(stops, Number(immediate));
    scope.stop();
    scope.stop();
    assert.equal(stops, 1);
  }
});

test('a missing or already stopped scope fails before subscription', () => {
  let starts = 0;
  const node = {
    get: () => 1,
    subscribe() {
      starts++;
      return () => {};
    },
  };
  const create = () => nodeRef(node);
  assert.throws(create, { name: 'TypeError', message: 'nodeRef needs an active Vue scope' });
  const scope = effectScope();
  scope.run(() => {
    scope.stop();
    assert.throws(create, TypeError);
  });
  assert.equal(starts, 0);
});

test('only the node can trigger Vue, and stopping releases the graph even with an outside reader', () => {
  const graph = createGraph();
  const source = graph.source(2, { equals: (a, b) => a % 2 === b % 2 });
  let calls = 0;
  const total = graph.derived([source], (n) => {
    calls++;
    return n * 2;
  });
  const scope = effectScope();
  const [price, sum] = scope.run(() => [nodeRef(source), nodeRef(total)] as const)!;
  const reader = effectScope();
  const seen: number[] = [];
  const label = computed(() => sum.value + 1);
  reader.run(() => watchSyncEffect(() => seen.push(price.value, label.value)));
  price.value = 4;
  assert.equal(price.value, 2);
  assert.deepEqual(seen, [2, 5]);
  scope.stop();
  source.set(3);
  assert.equal(calls, 1);
  assert.deepEqual(seen, [2, 5]);
  assert.equal(sum.value, 6);
  reader.stop();
});

test('the node receives each call and its errors reach the caller unchanged', () => {
  const scope = effectScope();
  const failure = new Error('refused');
  class Counter {
    #value = 0;
    subscribe() {
      if (this.#value) throw failure;
      return () => {};
    }
    get() {
      return this.#value;
    }
    set(value: number) {
      if (value < 0) throw failure;
      this.#value = value;
    }
  }
  scope.run(() => {
    const source = createGraph().source(1, {
      equals() {
        throw failure;
      },
    });
    const guarded = nodeRef(source);
    assert.throws(
      () => (guarded.value = 1),
      (error) => error === failure,
    );
    const node = new Counter();
    const ref = nodeRef(reactive(node));
    ref.value = 1;
    assert.equal(node.get(), 1);
    assert.equal(ref.value, 1);
    assert.throws(
      () => (ref.value = -1),
      (error) => error === failure,
    );
    assert.throws(
      () => nodeRef(node),
      (error) => error === failure,
    );
  });
  scope.stop();
});

test('only a source accepting the whole value type gives a writable ref', () => {
  class Overloaded {
    get(): string;
    get(index: number): number;
    get(index?: number): string | number {
      return index ?? 'text';
    }
    subscribe() {
      return () => {};
    }
  }
  class Optional {
    get(): string;
    get(index?: number): number;
    get(index?: number): string | number {
      return arguments.length ? (index ?? 1) : 'text';
    }
    subscribe() {
      return () => {};
    }
  }
  function check(mixed: SourceNode<number> | SourceNode<string>, readable: ReadableNode<number>) {
    const ref = nodeRef(readable);
    const either = nodeRef(mixed);
    assertType<Equal<typeof ref, Readonly<Ref<number>>>>();
    assertType<Equal<typeof either.value, string | number>>();
    if (false) {
      // @ts-expect-error the node could take numbers only
      either.value = 'text';
      // @ts-expect-error no setter is promised
      ref.value = 1;
    }
    return ref.value;
  }
  const scope = effectScope();
  scope.run(() => {
    const overloaded = nodeRef(new Overloaded());
    assertType<Equal<typeof overloaded.value, unknown>>();
    assert.equal(overloaded.value, 'text');
    const optional = nodeRef(new Optional());
    assertType<Equal<typeof optional.value, unknown>>();
    assert.equal(optional.value, 'text');
    function get(): string;
    function get(index?: number): 'other';
    function get(): string {
      return arguments.length ? 'other' : 'text';
    }
    const narrow = nodeRef({ get, subscribe: () => () => {} });
    assertType<Equal<typeof narrow.value, unknown>>();
    const source = createGraph().source<number | string>(0);
    const ref = nodeRef(source);
    assertType<Equal<typeof ref, Ref<number | string>>>();
    ref.value = 'text';
    assert.equal(source.get(), 'text');
    assert.equal(check(createGraph().source(''), createGraph().source(1)), 1);
  });
  scope.stop();
});

function same(value: unknown) {
  const scope = effectScope();
  scope.run(() => {
    const source = createGraph().source<unknown>(undefined);
    const ref = nodeRef(source);
    assert.ok(isRef(ref));
    ref.value = value;
    assert.ok(Object.is(ref.value, value));
    assert.ok(Object.is(source.get(), value));
  });
  scope.stop();
}

declareAdversarial('@yaltaan/vue', 'nodeRef', {
  boundary: same,
  structures: same,
  hostile: same,
  unicode: same,
  callbacks: same,
  async: { na: 'no asynchronous operation, cancellation signal or concurrency option' },
});
