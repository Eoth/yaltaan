// Refuses a ROADMAP.md whose progress column (the execution order's `Avancement` cells and the line above the table)
// differs from what its closed table gives; --write recomputes them in place. A count kept by hand drifts the first
// time a ticket closes without it; computed and checked, it cannot. The line names the first tickets whose dependencies
// are closed, a record of docs/adr/ still proposed holding the tickets that depend on it. Refuses too a ticket that the
// order, the open tickets and the closed table do not agree on: one listed, neither open nor closed, left without being
// closed.
//
// Usage:
//   node scripts/check-roadmap-progress.ts            the working tree (verify.sh)
//   node scripts/check-roadmap-progress.ts --cached   the index, i.e. the next commit (pre-commit hook)
//   node scripts/check-roadmap-progress.ts --write    recompute the column in the working tree
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unaccounted, withProgress } from './lib/roadmap-progress.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'ROADMAP.md');
const mode = process.argv[2];

const git = (...args: string[]): string => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

/** The numbers of the records whose status is still `proposed`, in the index or in the working tree. */
function proposedRecords(cached: boolean): ReadonlySet<string> {
  const names = cached
    ? git('ls-files', '--cached', 'docs/adr/0*.md').split('\n').filter(Boolean)
    : fs.globSync('docs/adr/0*.md', { cwd: root });
  const read = (name: string): string =>
    cached ? git('show', `:${name}`) : fs.readFileSync(path.join(root, name), 'utf8');
  return new Set(
    names.filter((name) => /^- Status: proposed/m.test(read(name))).map((name) => path.basename(name).slice(0, 4)),
  );
}
try {
  if (mode !== undefined && mode !== '--cached' && mode !== '--write') {
    throw new Error(`unknown option ${mode}; usage: check-roadmap-progress.ts [--cached | --write]`);
  }
  const roadmap = mode === '--cached' ? git('show', ':ROADMAP.md') : fs.readFileSync(file, 'utf8');
  const lost = unaccounted(roadmap);
  if (lost.length > 0) {
    throw new Error(`ROADMAP.md does not account for each ticket:\n${lost.map((each) => `  ${each}`).join('\n')}`);
  }
  const expected = withProgress(roadmap, proposedRecords(mode === '--cached'));
  if (mode === '--write') {
    fs.writeFileSync(file, expected);
    console.log('ok: progress recomputed in ROADMAP.md');
  } else if (expected !== roadmap) {
    const before = roadmap.split('\n');
    const changed = expected.split('\n').filter((line, i) => line !== before[i]);
    console.error('error: the progress of ROADMAP.md differs from its closed table; expected:');
    console.error(changed.map((line) => `  ${line.slice(0, 160)}`).join('\n'));
    console.error('Run: node scripts/check-roadmap-progress.ts --write');
    process.exitCode = 1;
  } else {
    console.log(
      'ok: the progress of ROADMAP.md matches its closed table, and each ticket is ordered, and open or closed.',
    );
  }
} catch (error) {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
