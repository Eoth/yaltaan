// Runs the tests of each adapter under the first version its peers allow. `"react": "^19.0.0"` is a promise about
// 19.0.0 as much as about the version installed here, the last one, on which everything else runs: a function that a
// framework gained in between shows nowhere but here.
//
// A copy of the repository gets the first versions in place of the installed ones, with what goes with a peer, of the
// same version or asking for this one alone (the other packages of Angular, react-dom). It is installed under the same
// .npmrc, built, which compiles the adapters against the types of these versions, and tested. What lies between the two
// ends of a range is not tested.
//
// Needs the network. Usage: node scripts/check-first-peers.ts
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { repositoryRoot, report } from './lib/workspace.ts';

interface Manifest {
  readonly name: string;
  readonly peerDependencies?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
}

const manifestOf = (folder: string): Manifest =>
  JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')) as Manifest;

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-first-peers-'));
const problems: string[] = [];
const ran: string[] = [];
try {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: repositoryRoot, encoding: 'utf8' });
  for (const file of tracked.split('\0').filter((name) => name !== '' && name !== 'package-lock.json')) {
    const [from, to] = [path.join(repositoryRoot, file), path.join(work, file)];
    if (fs.existsSync(from)) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.cpSync(from, to, { verbatimSymlinks: true });
    }
  }
  const root = manifestOf(work);
  const installed = root.devDependencies ?? {};
  const first = new Map<string, string>();
  const adapters = fs.globSync('packages/*', { cwd: work }).sort();
  const withPeers = adapters.filter((folder) => manifestOf(path.join(work, folder)).peerDependencies !== undefined);
  for (const folder of withPeers) {
    for (const [peer, range] of Object.entries(manifestOf(path.join(work, folder)).peerDependencies ?? {})) {
      const version = /^\^(\d+\.\d+\.\d+)$/.exec(range)?.[1];
      if (version === undefined || installed[peer] === undefined) {
        problems.push(`${folder}: the first version of ${peer} is not told by "${range}", or it is not installed here`);
        continue;
      }
      for (const [name, pinned] of Object.entries(installed)) {
        const itsPeers = manifestOf(path.join(repositoryRoot, 'node_modules', name)).peerDependencies ?? {};
        if (name === peer || pinned === installed[peer] || /^\^?[\d.]+$/.test(itsPeers[peer] ?? '')) {
          first.set(name, version);
        }
      }
    }
  }
  if (withPeers.length === 0) {
    problems.push('no package has a peer: nothing was tested');
  }
  if (problems.length === 0) {
    const devDependencies = { ...installed, ...Object.fromEntries(first) };
    fs.writeFileSync(path.join(work, 'package.json'), JSON.stringify({ ...root, devDependencies }, undefined, 2));
    const run = (command: string, ...args: string[]): void =>
      void execFileSync(command, args, { cwd: work, stdio: ['ignore', 'ignore', 'inherit'] });
    // The scripts find the root of the repository by Git.
    run('git', 'init', '--quiet');
    run('npm', 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error');
    run('bash', 'scripts/build.sh');
    for (const folder of withPeers) {
      const args = ['--import', './scripts/test-env.ts', '--test', `${folder}/src/*.test.ts`];
      const { status, stdout } = spawnSync(process.execPath, args, { cwd: work, encoding: 'utf8', maxBuffer: 2 ** 28 });
      const passed = Number(/^ℹ pass (\d+)$/m.exec(stdout)?.[1] ?? 0);
      if (status !== 0 || passed === 0) {
        problems.push(`${folder}: ${passed} tests passed, exit status ${status}\n${stdout.split('failing tests:')[1]}`);
      }
      ran.push(`${folder} ${passed} tests`);
    }
  }
  report(problems, `${[...first].map((entry) => entry.join(' ')).join(', ')}: ${ran.join(', ')}`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
