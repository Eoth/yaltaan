// What each form of the pilot costs the type check of the application that writes it: the instantiations of a project
// made of the form's entry (entries/), under TypeScript 7 and 6.0 with the options of the repository, less those of a
// project made of the files the form imports but does not write (the catalogue of the pilot, the checks both forms
// import, the types of the tests the form of the library names), so that only the form and the libraries it uses are
// counted. Declaration files are not checked (`skipLibCheck`), as an application leaves them: what a library costs is
// what its types cost where the form uses them. TypeScript 7 runs on one thread: each of its checkers counts what it
// instantiates, so that a form written in two files would count twice what both use. The form of the library imports
// more than Signal Forms' does (the declarations of the library, the catalogue, the types of the tests); what its own
// instantiations share with them is taken off its count: counted whole, it is at most the sum of its two columns.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { findCompilers, parseDiagnostics, type Compiler } from '../../scripts/type-cost.ts';

/** The files an application writes, for each entry: the rest of a project is what it imports. */
const WRITTEN: Readonly<Record<string, readonly string[]>> = {
  library: ['examples/pilot/live.ts', 'examples/pilot/form.ts'],
  'schema-rules': ['examples/pilot/form.ts'],
  'signal-forms': ['packages/angular/pilot/form.ts', 'packages/angular/pilot/validators.ts'],
  'signal-forms-schema-rules': [
    'packages/angular/pilot/form.ts',
    'packages/angular/pilot/bridge.ts',
    'examples/pilot/form.ts',
  ],
};

const WORK = 'node_modules/.cache/yaltaan-pilot-types';

function run(root: string, compiler: Compiler, config: string, flag: string): string {
  const flags = compiler.name === 'ts7' ? [flag, '--singleThreaded'] : [flag];
  const result = spawnSync(process.execPath, [compiler.bin, '-p', config, ...flags], { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`${compiler.name} ${config}: ${result.stdout}${result.stderr}`);
  }
  return result.stdout;
}

function project(root: string, name: string, files: readonly string[]): string {
  const config = path.join(root, WORK, `${name}.json`);
  const options = {
    lib: ['es2023', 'dom'],
    types: ['node'],
    noEmit: true,
    allowImportingTsExtensions: true,
    skipLibCheck: true,
  };
  writeFileSync(
    config,
    JSON.stringify({
      extends: path.join(root, 'tsconfig.base.json'),
      compilerOptions: options,
      files: files.map((file) => path.join(root, file)),
    }),
  );
  return config;
}

export interface TypeCost {
  readonly form: string;
  readonly compiler: string;
  readonly instantiations: number;
  readonly imported: number;
}

export function measureTypes(root: string): TypeCost[] {
  mkdirSync(path.join(root, WORK), { recursive: true });
  const costs: TypeCost[] = [];
  try {
    for (const [form, written] of Object.entries(WRITTEN)) {
      const entry = project(root, form, [`bench/pilot/entries/${form}.ts`]);
      for (const compiler of findCompilers()) {
        const listed = run(root, compiler, entry, '--listFilesOnly')
          .split('\n')
          .map((file) => path.relative(root, file.trim()))
          .filter((file) => file !== '' && !file.startsWith('..') && !file.startsWith('node_modules'));
        const imported = listed.filter((file) => !written.includes(file) && !file.startsWith('bench/'));
        const base = project(root, `${form}-imported`, imported);
        const count = (config: string): number =>
          parseDiagnostics(run(root, compiler, config, '--extendedDiagnostics'))!.instantiations;
        const whole = count(entry);
        const without = imported.length === 0 ? 0 : count(base);
        costs.push({
          form,
          compiler: `${compiler.name} ${compiler.version}`,
          instantiations: whole - without,
          imported: without,
        });
      }
    }
  } finally {
    rmSync(path.join(root, WORK), { recursive: true, force: true });
  }
  return costs;
}

if (import.meta.main) {
  console.table(measureTypes(process.cwd()));
}
