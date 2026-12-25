// The templates of the pages of the pilot (packages/angular/pilot/pages/) and of the examples of the documentation,
// checked by the compiler of Angular as an application checks its own, `strictTemplates` on: a state that does not
// exist, or a handler that takes another type, is refused. The gate compiles their classes and not their templates;
// what the compiler brings with it keeps it out of the workspace (ADR 0060).
//
// First, a template with a state misspelt must be refused: a run that checks nothing would be green.
//
// Usage: node templates.mjs <root of the repository>, from a folder where @angular/compiler-cli is installed
import { spawnSync } from 'node:child_process';
import { globSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [root] = process.argv.slice(2);
const work = path.resolve('templates');
rmSync(work, { recursive: true, force: true });
mkdirSync(work);
// The packages and the framework of the workspace, so that the pages and the examples see the same types.
symlinkSync(path.join(root, 'node_modules'), path.join(work, 'node_modules'));

/** What the compiler says of `files`, one line for each error. */
function errorsOf(files) {
  const options = { module: 'esnext', moduleResolution: 'bundler', target: 'es2023', lib: ['es2023', 'dom'] };
  const strict = { strict: true, exactOptionalPropertyTypes: true, noUncheckedIndexedAccess: true, skipLibCheck: true };
  const compilerOptions = { ...options, ...strict, types: ['node'], noEmit: true, allowImportingTsExtensions: true };
  const angularCompilerOptions = { strictTemplates: true, strictInjectionParameters: true };
  const config = path.join(work, 'tsconfig.json');
  writeFileSync(config, JSON.stringify({ compilerOptions, angularCompilerOptions, files }));
  const compiler = path.resolve('node_modules/@angular/compiler-cli/bundles/src/bin/ngc.js');
  const { status, stdout, stderr } = spawnSync(process.execPath, [compiler, '-p', config], { encoding: 'utf8' });
  // Without the colours, which the compiler writes wherever it runs.
  const said = `${stdout}${stderr}`.replaceAll(/\u001b\[[\d;]*m/g, '');
  const errors = said.split('\n').filter((line) => /error (TS|NG)-?\d+/.test(line));
  if (status !== 0 && errors.length === 0) {
    throw new Error(`the compiler of Angular did not run: ${said.slice(0, 2000)}`);
  }
  return errors;
}

// Every page of the documentation: an example of Angular may be in the guide of another package.
const documents = globSync(['README.md', 'packages/*/README.md', 'docs/**/*.md'], { cwd: root });
const examples = documents.flatMap((file) =>
  [...readFileSync(path.join(root, file), 'utf8').matchAll(/^```ts angular\n(.*?)^```$/gms)].map(([, code], index) => {
    // In the folder of its page, under the whole name of it: two pages never give one file.
    const target = path.join(work, `${file}-${index + 1}.ts`);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, code, { flag: 'wx' });
    return target;
  }),
);
const pages = globSync('packages/angular/pilot/pages/*.ts', { cwd: root }).map((file) => path.join(root, file));
if (examples.length < 11 || pages.length < 2) {
  throw new Error(`${examples.length} examples and ${pages.length} pages found: some moved`);
}

const misspelt = path.join(work, 'misspelt.ts');
const state = '().invalid()';
const page = examples.map((file) => readFileSync(file, 'utf8')).find((code) => code.includes(state));
writeFileSync(misspelt, page.replace(state, '().invalide()'));
const refused = errorsOf([misspelt]);
if (refused.length !== 1 || !refused[0].includes("'invalide'")) {
  throw new Error(`a state misspelt in a template is not what the compiler refuses: ${refused.join('\n')}`);
}

const errors = errorsOf([...examples, ...pages]);
if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`ok: the compiler of Angular accepts ${examples.length} examples and the pages of the pilot`);
}
