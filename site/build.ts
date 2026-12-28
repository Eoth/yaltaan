// Builds the site into site/dist, one page per file of languages/: English at the root, every other language in the
// folder of its name. Run it after the packages (`bash scripts/build.sh`): the site shows what they publish.
//
//   node site/build.ts            # then: python3 -m http.server --directory site/dist
import { build } from 'esbuild-wasm';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';

import { fill, gaps, html, type Language } from './language.ts';
import { groups } from './tools.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const ADDRESS = 'https://eoth.github.io/yaltaan/';
const FIRST = 'en';

/** The languages of the site, by code: the files of languages/, that of the root first. Refuses one with gaps. */
export async function readLanguages(): Promise<Map<string, Language>> {
  const codes = readdirSync(path.join(here, 'languages')).map((file) => path.basename(file, '.ts'));
  codes.sort((a, b) => Number(b === FIRST) - Number(a === FIRST) || a.localeCompare(b, 'en'));
  const languages = new Map<string, Language>();
  for (const code of codes) {
    const file = (await import(`./languages/${code}.ts`)) as { default: Language };
    const found = gaps(file.default, languages.get(FIRST) ?? file.default);
    if (found.length > 0) throw new Error(`site/languages/${code}.ts:\n  ${found.join('\n  ')}`);
    languages.set(code, file.default);
  }
  return languages;
}

const folder = (code: string) => (code === FIRST ? '' : `${code}/`);
const tools = groups.flatMap((group) => group.tools);

/** The catalogue as plain lists, for whoever reads the page without running it: a search engine, a text browser. */
function catalogue(words: Language): string {
  const families = groups.map((group) => {
    const items = group.tools.map(
      (name) => `<li><code>${name}</code><span>${html(words.catalogue[name].does)}</span></li>`,
    );
    return `<h3>${html(words.families[group.id].name)}</h3><ul class="packages">${items.join('')}</ul>`;
  });
  return `<div class="plain">${families.join('')}</div>`;
}

/** Fills the page with the words of a language; refuses a name of index.html that the language does not hold. */
export function page(code: string, languages: ReadonlyMap<string, Language>, size: number, version: string): string {
  const words = languages.get(code);
  if (words === undefined) throw new Error(`no language ${code}`);
  const root = code === FIRST ? '' : '../';
  const given: Readonly<Record<string, string>> = {
    language: code,
    address: ADDRESS + folder(code),
    root,
    size: new Intl.NumberFormat(code, { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 0 }).format(size),
    guide: words.guide,
    choose: words.choose,
  };
  const facts = { count: tools.length, version };
  const alternates = [...languages.keys()].map(
    (other) => `<link rel="alternate" hreflang="${other}" href="${ADDRESS}${folder(other)}" />`,
  );
  const links = [...languages].map(([other, { name }]) => {
    const current = other === code ? ' aria-current="true"' : '';
    return `<a href="${root}${folder(other) || './'}" lang="${other}" hreflang="${other}"${current}>${html(name)}</a>`;
  });
  return readFileSync(path.join(here, 'index.html'), 'utf8')
    .replace(/\{\{([\w.]+)\}\}/g, (_, name: string) => {
      if (given[name] !== undefined) return given[name];
      const found = name
        .split('.')
        .reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], words);
      if (typeof found !== 'string') throw new Error(`${code}: index.html asks for ${name}, which the language lacks`);
      return html(fill(found, facts));
    })
    .replace('<!-- alternates -->', () => alternates.join('\n    '))
    .replace('<!-- languages -->', () => links.join(''))
    .replace('<!-- catalogue -->', () => catalogue(words))
    .replace('<!-- words -->', () => JSON.stringify(words).replaceAll('<', '\\u003c'));
}

export async function buildSite(out: string): Promise<string[]> {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const shared = { bundle: true, minify: true, format: 'iife', target: 'es2023', logLevel: 'warning' } as const;
  const [, , , library] = await Promise.all([
    build({ ...shared, entryPoints: [path.join(here, 'app.ts')], outfile: path.join(out, 'app.js') }),
    build({ ...shared, entryPoints: [path.join(here, 'worker.ts')], outfile: path.join(out, 'worker.js') }),
    build({
      ...shared,
      stdin: { contents: "import 'temporal-polyfill/global';", resolveDir: here },
      outfile: path.join(out, 'temporal.js'),
    }),
    build({ ...shared, entryPoints: [path.join(here, 'library.ts')], format: 'esm', write: false }),
  ]);
  const size = brotliCompressSync(library.outputFiles[0]?.contents ?? new Uint8Array()).length / 1000;
  const manifest = readFileSync(path.join(here, '../packages/core/package.json'), 'utf8');
  const { version } = JSON.parse(manifest) as { version: string };
  const languages = await readLanguages();
  for (const code of languages.keys()) {
    mkdirSync(path.join(out, folder(code)), { recursive: true });
    writeFileSync(path.join(out, folder(code), 'index.html'), page(code, languages, size, version));
  }
  copyFileSync(path.join(here, 'theme.css'), path.join(out, 'theme.css'));
  copyFileSync(path.join(here, '../docs/logo.svg'), path.join(out, 'logo.svg'));
  copyFileSync(path.join(here, '../llms.txt'), path.join(out, 'llms.txt'));
  return [...languages.keys()];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = path.join(here, 'dist');
  try {
    const languages = await buildSite(out);
    console.log(`ok: ${tools.length} tools in ${languages.length} languages (${languages.join(', ')}), in ${out}`);
  } catch (error) {
    console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
