// Reading the names of a form's fields, or of a server's answer, as paths: what an application writes with a regular
// expression, which takes every text; es-toolkit's toPath, which does too; and Yaltaan's parsePath, which bounds a text
// and refuses one outside its grammar. Every text here is in it, and segments are compared as texts, which is how
// es-toolkit gives them.
import { parsePath } from '@yaltaan/core/path';
import { toPath } from 'es-toolkit/compat';
import type { PerfScenario, PerfVariant } from '../scenario.ts';

type Read = (text: string) => readonly unknown[];

const sides: Readonly<Record<string, Read>> = {
  native: (text) => text.match(/[^.[\]]+/g) ?? [],
  'es-toolkit': (text) => toPath(text),
  yaltaan: (text) => {
    const read = parsePath(text);
    return read.ok ? read.value : [];
  },
};

const FIELDS = ['sku', 'label', 'quantity', 'price.amount', 'price.currency'];

const datasets: Readonly<Record<string, (read: Read) => PerfVariant>> = {
  micro: (read) => () => () => read('lines[2].price.amount').join(),
  realistic: (read) => () => {
    const names = Array.from({ length: 200 }, (_, index) => `lines[${index % 40}].${FIELDS[index % FIELDS.length]!}`);
    return () => names.map((name) => read(name).join());
  },
  // As deep as parsePath reads a text without being asked for more.
  pathological: (read) => () => {
    const name = 'children[12]'.concat('.children[12]'.repeat(31));
    return () => read(name).join();
  },
};

const scenario: PerfScenario = {
  calls: { micro: 50_000, realistic: 200, pathological: 5000 },
  variants: Object.fromEntries(
    Object.entries(datasets).flatMap(([dataset, build]) =>
      Object.entries(sides).map(([side, read]) => [`${side}/${dataset}`, build(read)] as const),
    ),
  ),
};

export default scenario;
