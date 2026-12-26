// Modules as one script that a realm runs, for the implementations that no published file installs by itself.
import { build } from 'esbuild-wasm';

/** This module and what it imports from `folder`, as one strict script. */
export async function realmScript(contents: string, folder: string): Promise<string> {
  const { outputFiles } = await build({
    stdin: { contents, resolveDir: folder, loader: 'js' },
    bundle: true,
    write: false,
    format: 'iife',
    // esbuild renames a class that speaks of itself, and a test reads the name.
    keepNames: true,
    // The code of a module is strict, and a method called on `null` or on `0` receives it as it is.
    banner: { js: '"use strict";' },
  });
  return outputFiles[0]!.text;
}
