// The scanners themselves are judged by the script each time it runs, on what it plants; here, that it says so when one
// of them no longer refuses it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';

import { bashPath, FixtureRepo, repositoryRoot } from './run-script.ts';

const repository = new FixtureRepo({ 'package-lock.json': '{}' });
after(() => repository.dispose());

const script = path.join(repositoryRoot, 'scripts', 'check-supply-chain.sh');
const bin = path.join(repository.dir, 'bin');
fs.mkdirSync(bin);

/** Runs the script with a scanner written here: `planted` is what it does of what is planted, `ours` of the rest. */
function run(part: string, tool: string, planted: string, ours: string) {
  const body = `#!/usr/bin/env bash
case "$*" in
  *"$TMPDIR"*) ${planted} ;;
  *) ${ours} ;;
esac
`;
  fs.writeFileSync(path.join(bin, tool), body, { mode: 0o755 });
  const temporary = path.join(repository.dir, 'temporary');
  fs.mkdirSync(temporary, { recursive: true });
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env['PATH']}`, TMPDIR: temporary };
  const { status, stdout } = spawnSync(bashPath(), [script, part], { cwd: repository.dir, env, encoding: 'utf8' });
  assert.deepEqual(fs.readdirSync(temporary), []);
  return { status, stdout };
}

for (const [part, tool, found] of [
  ['advisories', 'osv-scanner', 'echo GHSA-0000-0000-0000; exit 1'],
  ['secrets', 'gitleaks', 'exit 1'],
] as const) {
  test(`${part}: green when the scanner refuses what is planted and nothing here`, () => {
    assert.deepEqual(run(part, tool, found, 'exit 0'), { status: 0, stdout: '' });
  });

  test(`${part}: red when the scanner refuses something here`, () => {
    assert.equal(run(part, tool, found, 'exit 1').status, 1);
  });

  test(`${part}: red when the scanner finds nothing in what is planted, or cannot read it`, () => {
    for (const code of [0, 2, 127]) {
      const { status, stdout } = run(part, tool, `echo why; exit ${code}`, 'exit 0');
      assert.equal(status, 1);
      assert.match(stdout, new RegExp(`^why\\nerror: ${tool} does not refuse .* \\(code ${code}\\)`));
    }
  });
}

test('an unknown part, or none, is refused before anything runs', () => {
  for (const parts of [[], ['licences']]) {
    const { status } = spawnSync(bashPath(), [script, ...parts], { cwd: repository.dir, encoding: 'utf8' });
    assert.equal(status, 2);
  }
});
