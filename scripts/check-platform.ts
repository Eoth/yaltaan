// Holds the library to its baseline (ADR 0004): every interface of the platform that the published packages use is
// Widely available, by the data of web-features; and the table of ARCHITECTURE.md §4, which tells what the platform
// does and what the library adds, is the one that docs/native.tsv and the same data give. When the data moves an
// interface from Newly to Widely, the table changes, and the check names it: what the library has in its place is to
// be deprecated.
//
// Not seen: a syntax newer than the baseline, which the compiler refuses past its target; an interface read through
// `any`; the dates of a browser that web-features does not follow. The lines of Node are judged by the tests of
// scripts/tests/platform.test.ts, which run on each of them.
//
// Exit status 0, or 1 when an interface is out of the baseline or the table differs. Usage:
// node scripts/check-platform.ts [--update]
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { judgeUses, nativeTable, parseNatives, readPlatform, usesIn, type Platform } from './lib/platform.ts';
import { describeError, repositoryRoot, report } from './lib/workspace.ts';

const DATA = 'docs/native.tsv';
const DOCUMENT = 'ARCHITECTURE.md';
const [START, END] = ['<!-- native:start -->\n', '\n<!-- native:end -->'];

/** The code the packages publish: every package that has a build, but the internal one. */
function publishedFiles(root: string): readonly string[] {
  return globSync('packages/*/tsconfig.build.json', { cwd: root })
    .map((file) => path.dirname(file))
    .filter((dir) => dir !== 'packages/testing')
    .flatMap((dir) => globSync(`${dir}/src/**/*.ts`, { cwd: root }))
    .filter((file) => !/\.(?:test|d)\.ts$/.test(file))
    .sort();
}

/** The needs whose line differs between two tables. */
export function movedNeeds(before: string, after: string): readonly string[] {
  const lines = new Set(before.split('\n'));
  const rows = after.split('\n').slice(2);
  return rows.filter((line) => !lines.has(line)).map((line) => line.split(' | ').slice(0, 3).join(' | ').slice(2));
}

const listed = (needs: readonly string[]): string => needs.map((need) => `\n    ${need}`).join('');

/** What is wrong with the table of `document`, and the document with the right one. */
export function checkTable(document: string, data: string, platform: Platform) {
  const { natives, problems } = parseNatives(data);
  problems.push(
    ...natives.flatMap(({ keys }) =>
      keys.filter((key) => !platform.statuses.has(key)).map((key) => `${DATA}: ${key} is not a key of web-features`),
    ),
  );
  const [start, end] = [document.indexOf(START), document.indexOf(END)];
  if (start === -1 || end === -1) {
    return {
      problems: [...problems, `${DOCUMENT} has no ${START.trim()} and ${END.trim()}`],
      moved: [],
      updated: document,
    };
  }
  const table = nativeTable(natives, platform);
  const written = document.slice(start + START.length, end);
  const moved = movedNeeds(written, table);
  if (written !== table) {
    const how = 'run node scripts/check-platform.ts --update';
    problems.push(`the table of ${DOCUMENT} is not the one of ${DATA}: ${how}${listed(moved)}`);
  }
  return { problems, moved, updated: document.slice(0, start + START.length) + table + document.slice(end) };
}

function main(args: readonly string[]): void {
  const platform = readPlatform();
  const read = (file: string): string => readFileSync(path.join(repositoryRoot, file), 'utf8');
  let checked = checkTable(read(DOCUMENT), read(DATA), platform);
  if (args.includes('--update')) {
    writeFileSync(path.join(repositoryRoot, DOCUMENT), checked.updated);
    if (checked.moved.length > 0) {
      const now = 'what became Widely available replaces what the library has in its place (ADR 0004)';
      process.stdout.write(`changed; ${now}:${listed(checked.moved)}\n`);
    }
    checked = checkTable(checked.updated, read(DATA), platform);
  }
  const { problems } = checked;
  const files = publishedFiles(repositoryRoot);
  const uses = usesIn(repositoryRoot, files);
  const names = new Set(uses.map(({ name }) => name));
  if (names.size === 0) {
    problems.push('no interface of the platform found in the packages: nothing was read');
  }
  report(
    [...problems, ...judgeUses(uses, platform)],
    `${names.size} interfaces of the platform used in ${files.length} files, in the baseline by web-features ` +
      `${platform.version}; the table of ${DOCUMENT} is up to date`,
  );
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    report([describeError(error)], '');
  }
}
