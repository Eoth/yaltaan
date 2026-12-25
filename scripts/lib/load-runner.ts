// The process the load check measures: loads each bundle of a folder as an application loads it once, two marks
// (scripts/lib/marked-count.ts) around what V8 does to compile it, then two around what it does when it runs. What a
// bundle leaves out, the framework, is loaded before.
//
// A bundle is loaded several times, never the same text twice, or V8 would give back what it compiled.
//
// Usage: node --experimental-vm-modules load-runner.ts <folder of the bundles> <their names, as JSON> <rounds> <root>
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const [folder = '', asked = '[]', rounds = '', root = ''] = process.argv.slice(2);
const collect = (globalThis as { gc?: (options: { type: 'minor' }) => void }).gc!;
const require = createRequire(path.join(root, 'package.json'));
const load = async (specifier: string): Promise<Readonly<Record<string, unknown>>> =>
  (await import(pathToFileURL(require.resolve(specifier)).href)) as Readonly<Record<string, unknown>>;

/** More modules than Node loads before V8 has optimized the functions that load them, some ten and then a hundred. */
const WARM = 300;
const peers = new Map<string, vm.Module>();
/** What a bundle imports, run already: the module of the package, read once, under the names it exports. */
async function peer(specifier: string): Promise<vm.Module> {
  const known = peers.get(specifier);
  if (known !== undefined) {
    return known;
  }
  if (specifier.startsWith('@angular/')) {
    // Angular's packages are published half compiled: its compiler, loaded first, ends the work.
    await load('@angular/compiler');
  }
  const exported = await load(specifier);
  const names = Object.keys(exported);
  const module = new vm.SyntheticModule(names, () => {
    names.forEach((name) => module.setExport(name, exported[name]));
  });
  await module.link(() => {
    throw new Error(`${specifier}: nothing to link`);
  });
  await module.evaluate();
  peers.set(specifier, module);
  return module;
}

// V8 optimizes the functions of Node that load a module as they are called: what that takes would fall on the bundles
// that come tenth, whichever they are, and move to others when a scenario is added.
for (let round = 0; round < WARM; round += 1) {
  const module = new vm.SourceTextModule(`export const a${round} = ${round};`, { identifier: `warm ${round}` });
  await module.link(peer);
  await module.evaluate();
}

for (const name of JSON.parse(asked) as readonly string[]) {
  const code = fs.readFileSync(path.join(folder, name), 'utf8');
  for (let round = 0; round < Number(rounds); round += 1) {
    const text = `${code}\n//${name} ${round}`;
    // No collection falls inside a count: what the first one keeps, the second one moves out of the young generation.
    collect({ type: 'minor' });
    collect({ type: 'minor' });
    os.getPriority();
    const module = new vm.SourceTextModule(text, { identifier: `${name} ${round}` });
    os.getPriority();
    await module.link(peer);
    os.getPriority();
    await module.evaluate();
    os.getPriority();
  }
}
