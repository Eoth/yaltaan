// Draws the README's animation: each frame shows the lines of a region of registration.ts next to what running them
// gives, nothing typed by hand. Chrome takes one picture per frame, assemble.py makes the WebP files of them.
//
//   bash scripts/build.sh && node scripts/readme-demo/render.ts
//
// Needs a Chrome or Chromium (CHROME, "google-chrome" by default), python3 with Pillow and WebP, and the DejaVu fonts.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { Issue } from '@yaltaan/core/issue';

import { answer, correct, createRegistrationForm, readWithRules, readWithSchema } from './registration.ts';

const WIDTH = 960;
const HEIGHT = 540;
// Characters of code that fit the left column at its font size.
const COLUMNS = 66;
const here = fileURLToPath(new URL('.', import.meta.url));
const source = readFileSync(join(here, 'registration.ts'), 'utf8').split('\n');

function region(name: string): string {
  const start = source.findIndex((line) => line.trim() === `// #region ${name}`);
  const length = source.slice(start + 1).findIndex((line) => line.trim() === '// #endregion');
  if (start < 0 || length < 0) throw new Error(`no region ${name} in registration.ts`);
  const lines = source.slice(start + 1, start + 1 + length).filter((line) => !line.includes('prettier-ignore'));
  const indent = Math.min(...lines.filter((line) => line !== '').map((line) => line.length - line.trimStart().length));
  const shown = lines.map((line) => line.slice(indent));
  const wide = shown.find((line) => line.length > COLUMNS);
  if (wide !== undefined) throw new Error(`wider than the frame's code column: ${wide}`);
  return shown.join('\n');
}

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
// A path is what the frames have in common: marked wherever it is written.
const marked = (text: string) =>
  escape(text).replace(/\[\['\w+'\]\]|\['\w+'\]/g, (path) => `<b class="path">${path}</b>`);
const code = (name: string) =>
  `<pre class="code">${marked(region(name)).replace(/^\s*\/\/.*$/gm, '<span class="note">$&</span>')}</pre>`;

const pathText = (issue: Issue) => `[${issue.path.map((key) => `'${String(key)}'`).join(', ')}]`;

function returned(call: string, issues: readonly Issue[]): string {
  const items = issues.map((issue) => `{ code: '${issue.code}',\n  path: ${pathText(issue)} }`);
  return `<h2>${escape(call)}</h2><pre class="out">${items.map(marked).join('\n\n')}</pre>`;
}

const labels = {
  name: 'Name',
  email: 'Email',
  invoice: 'Invoice my company',
  company: 'Company',
  arrival: 'Arrival',
  departure: 'Departure',
};
const names = Object.keys(labels) as (keyof typeof labels)[];

function view(form: ReturnType<typeof createRegistrationForm>, footer = ''): string {
  const rows = names.map((name) => {
    const node = form.children[name];
    const raw = node.raw.get();
    const issues = node.issues.get();
    const errors = issues
      .map((issue) => `<p class="error">✕ ${escape(issue.code)} · ${marked(pathText(issue))}</p>`)
      .join('');
    if (typeof raw === 'boolean') {
      return `<div class="row check"><span class="box">${raw ? '✓' : ''}</span>${labels[name]}${errors}</div>`;
    }
    const state = issues.length > 0 ? ' invalid' : '';
    const input = `<div class="input${state}">${escape(raw)}</div>`;
    return `<div class="row"><label>${labels[name]}</label>${input}${errors}</div>`;
  });
  return `<div class="form">${rows.join('')}${footer}</div>`;
}

interface Frame {
  readonly title: string;
  readonly left: string;
  readonly right: string;
}

function frames(): Frame[] {
  const schemaResult = readWithSchema();
  if (schemaResult.ok) throw new Error('the schema was expected to refuse the values');
  const form = createRegistrationForm();
  const refused = "parse(registration, {\n  ...typed, email: 'ada', name: 'A',\n})";
  const first: Frame[] = [
    {
      title: 'A schema returns every issue: a code and a path',
      left: `${code('schema')}<pre class="code call">${refused}</pre>`,
      right: returned('returns { ok: false, error }', schemaResult.error),
    },
    {
      title: 'Rules across fields return the same shape',
      left: `${code('rules')}<pre class="code call">checkRules(rules, typed)</pre>`,
      right: returned('returns', readWithRules()),
    },
    { title: 'The form puts each issue under the field its path names', left: code('form'), right: view(form) },
  ];
  const sent = correct(form);
  if (!sent.ok) throw new Error('the corrected form was expected to be accepted');
  const corrected: Frame = {
    title: 'Fix the values: the issues go, the form can be sent',
    left: code('correct'),
    right: view(form, '<p class="sent">✓ sent.ok is true</p>'),
  };
  answer(form);
  const answered: Frame = {
    title: 'What the server answers lands on the same field',
    left: code('server'),
    right: view(form),
  };
  return [...first, corrected, answered];
}

function page(frame: Frame, number: number, total: number): string {
  return `<!doctype html><meta charset="utf-8"><style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body { width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; background: #fbfcf9; color: #1d2329;
  font-family: 'DejaVu Sans', sans-serif; }
header { height: 56px; padding: 0 20px; display: flex; align-items: center; gap: 16px; background: #1d2329;
  color: #fff; font-size: 20px; font-weight: bold; }
header span { color: #ffd166; }
main { display: flex; height: ${HEIGHT - 56}px; }
.left { width: 550px; padding: 16px 12px 0 20px; border-right: 1px solid #d5d9d2; }
.right { width: ${WIDTH - 550}px; padding: 16px 20px 0; }
pre { font-family: 'DejaVu Sans Mono', monospace; font-size: 13px; line-height: 1.45; }
.call { margin-top: 14px; padding-top: 14px; border-top: 2px dashed #9aa39a; font-weight: bold; }
.note { color: #5a645a; }
.path { background: #ffe29a; font-weight: bold; }
h2 { font-size: 15px; margin-bottom: 14px; font-family: 'DejaVu Sans Mono', monospace; }
.out { font-size: 14px; background: #fff; border: 1px solid #d5d9d2; border-radius: 6px; padding: 14px; }
.row { margin-bottom: 9px; font-size: 14px; }
label { display: block; font-weight: bold; margin-bottom: 3px; }
.input { height: 29px; padding: 0 9px; line-height: 27px; border: 1px solid #7d867d; border-radius: 5px;
  background: #fff; }
.input.invalid { border: 2px solid #b3261e; line-height: 25px; }
.error { margin-top: 3px; color: #b3261e; font-size: 12px; font-family: 'DejaVu Sans Mono', monospace; }
.error .path { color: #1d2329; }
.check { font-weight: bold; }
.box { display: inline-block; width: 18px; height: 18px; margin-right: 8px; border: 1px solid #7d867d;
  background: #fff; text-align: center; line-height: 16px; vertical-align: -3px; }
.sent { margin-top: 14px; padding: 8px 10px; border: 2px solid #1e6b3a; border-radius: 6px; color: #1e6b3a;
  font-weight: bold; font-size: 14px; }
</style><header><span>${number}/${total}</span>${escape(frame.title)}</header>
<main><section class="left">${frame.left}</section><section class="right">${frame.right}</section></main>`;
}

const work = mkdtempSync(join(tmpdir(), 'readme-demo-'));
try {
  const all = frames();
  const pictures = all.map((frame, index) => {
    const html = join(work, `${index + 1}.html`);
    const png = join(work, `${index + 1}.png`);
    writeFileSync(html, page(frame, index + 1, all.length));
    execFileSync(
      process.env['CHROME'] ?? 'google-chrome',
      [
        '--headless',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        `--user-data-dir=${join(work, 'profile')}`,
        `--window-size=${WIDTH},${HEIGHT}`,
        `--screenshot=${png}`,
        pathToFileURL(html).href,
      ],
      { stdio: 'ignore' },
    );
    return png;
  });
  const out = join(here, '..', '..', 'docs', 'demo');
  execFileSync('python3', [join(here, 'assemble.py'), out, ...pictures], { stdio: 'inherit' });
} finally {
  rmSync(work, { recursive: true, force: true });
}
