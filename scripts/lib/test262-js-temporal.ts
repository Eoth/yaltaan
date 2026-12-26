// The second polyfill, `@js-temporal/polyfill`, installed in the realm of a test (ADR 0078). It exports Temporal and
// installs nothing: this does what its own `lib/init.ts` does for the same tests. The module judged is the one that
// Node and the bundlers load, with `jsbi` beside it; its other build, for a script element, is compiled for older
// engines.
import fs from 'node:fs';
import path from 'node:path';

import { realmScript } from './test262-bundle.ts';

const INSTALL = `import { Temporal, Intl as formats, toTemporalInstant } from '@js-temporal/polyfill';
const define = (target, source) => {
  for (const name of Object.getOwnPropertyNames(source)) {
    Object.defineProperty(target, name, { value: source[name], writable: true, enumerable: false, configurable: true });
  }
};
const installed = {};
define(installed, Temporal);
Object.defineProperty(installed, Symbol.toStringTag, { value: 'Temporal', configurable: true });
define(installed.Now, Temporal.Now);
define(globalThis, { Temporal: installed });
define(Intl, formats);
define(Date.prototype, { toTemporalInstant });`;

/** The script that installs it in a realm, from the folder that holds its `node_modules`. */
export function jsTemporalScript(folder: string): Promise<string> {
  return realmScript(INSTALL, folder);
}

export function jsTemporalVersion(folder: string): string {
  const read = (name: string): string => {
    const manifest = path.join(folder, 'node_modules', name, 'package.json');
    return (JSON.parse(fs.readFileSync(manifest, 'utf8')) as { version: string }).version;
  };
  return `@js-temporal/polyfill ${read('@js-temporal/polyfill')}, with jsbi ${read('jsbi')}`;
}
