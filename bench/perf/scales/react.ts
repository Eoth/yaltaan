import type { Path } from '@yaltaan/core/path';
import { array, createForm, field, group, type Spec } from '@yaltaan/form';
import { useField } from '@yaltaan/react';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

import type { Scales } from '../scale.ts';

// The same server component at every size. Only the path and the number of items before its key grow.
function read(depth: number, length: number) {
  let spec: Spec = array(field(''), { initial: Array.from({ length }, () => 'x') });
  for (let i = 0; i < depth; i++) spec = group({ child: spec });
  const form = createForm(spec);
  const path: Path = [...Array.from({ length: depth }, () => 'child'), { key: length - 1 }];
  const element = createElement(() => String(useField(form, path)));
  return () => renderToString(element);
}

export default {
  specifier: '@yaltaan/react',
  works: {
    'useField: d of O(d + n)': (size) => read(size, 16),
    'useField: n of O(d + n)': (size) => read(16, size),
    'useField: d, n of O(d + n)': (size) => read(size, size),
  },
} satisfies Scales;
