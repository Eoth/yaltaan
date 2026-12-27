// scripts/check-engines.ts refuses an engine that gives anything but what Node gives. The verdicts are read on results
// written here; the whole of the script is then run on one small test file, with engines that are Node behind a script
// that spoils what it says.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';

import type { Played, Ran } from '../lib/engines/stand-ins/runner.ts';
import { openBrowser } from '../lib/engines/play.ts';
import { differences, faults, partings, unsettled, type Results } from '../lib/engines/verdict.ts';
import { repositoryRoot, type RunResult } from './run-script.ts';

const passed = (name: string): Ran => ({ name, outcome: 'passed' });
const skipped = (name: string, reason: string): Ran => ({ name, outcome: 'skipped', reason });
const failed = (name: string): Ran => ({ name, outcome: 'failed', reason: 'why' });
const gave = (...tests: readonly Ran[]): Results => new Map([['a.test.ts', { temporal: false, tests }]]);
const stopped = (what: Partial<Played>): Results => new Map([['a.test.ts', { temporal: false, tests: [], ...what }]]);

test('an engine is refused for a failed test, a skip without a reason, a file that does not load, or nothing', () => {
  assert.deepEqual(faults(gave(passed('one'), skipped('two', 'n/a: why'))), []);
  assert.deepEqual(faults(gave(failed('one'))), ['a.test.ts: one: why']);
  assert.deepEqual(faults(gave(passed('one'), skipped('two', ''))), ['a.test.ts: two: skipped without a reason']);
  assert.deepEqual(faults(stopped({ error: 'broken' })), ['a.test.ts: broken', 'no test ran']);
  assert.deepEqual(faults(new Map()), ['no test ran']);
});

test('an engine gives the tests Node gives, each once, in its order and with its outcome', () => {
  const reference = gave(passed('one'), passed('two'), skipped('three', 'needs node:fs'));
  const against = (...tests: readonly Ran[]): readonly string[] => differences(reference, gave(...tests));
  const [one, two, three] = [passed('one'), passed('two'), skipped('three', 'needs node:fs')];
  assert.deepEqual(against(one, two, three), []);
  assert.deepEqual(against(one, three), ['a.test.ts: 1 tests did not run: two']);
  assert.deepEqual(against(one, two, two, three), ['a.test.ts: 1 tests that Node was not asked for: two']);
  assert.deepEqual(against(two, one, three), [
    'a.test.ts: two: run where Node ran one',
    'a.test.ts: one: run where Node ran two',
  ]);
  assert.deepEqual(against(one, skipped('two', 'tired'), three), [
    'a.test.ts: two: skipped, tired, and on Node passed',
  ]);
  assert.deepEqual(against(one, two, passed('three')), [
    'a.test.ts: three: passed, and on Node skipped, needs node:fs',
  ]);
  // What an engine lacks and what Node lacks are the two skips that one has without the other.
  assert.deepEqual(against(one, skipped('two', 'no Array.fromAsync here'), three), []);
  assert.deepEqual(differences(gave(skipped('one', 'no Temporal here')), gave(one)), []);
  assert.deepEqual(differences(reference, new Map()), ['a.test.ts: not played']);
  assert.deepEqual(differences(stopped({ stopped: 'needs jsdom' }), gave(one)), [
    'a.test.ts: to load, nothing more, and on Node needs jsdom',
  ]);
});

test('the stand-ins give the tests of the own runner of Node, but for what they need of it', () => {
  const own = gave(passed('one'), passed('two'), passed('two > inside'), skipped('three', 'n/a: why'));
  const three = skipped('three', 'n/a: why');
  assert.deepEqual(partings(own, gave(passed('one'), skipped('two', 'needs node:fs'), three)), []);
  assert.deepEqual(partings(own, gave(passed('one'), skipped('two', 'needs node:fs'), three, passed('four'))), [
    'a.test.ts: 1 tests that Node was not asked for: four',
  ]);
  assert.deepEqual(partings(own, gave(skipped('two', 'needs node:fs'), three)), [
    'a.test.ts: 1 tests did not run: one',
  ]);
  const more = [passed('one'), passed('two'), passed('two > inside'), three, skipped('native', 'no Temporal here')];
  assert.deepEqual(partings(own, gave(...more)), []);
});

test('an engine that does not take the zone or the language it is given shows nothing', () => {
  const [first, second, other] = ['first', 'second', 'other'] as const;
  type Taken = typeof first | typeof second | typeof other;
  const witness = (zone: Taken, language: Taken): Played => ({
    temporal: false,
    tests: Object.entries({ zone, language }).flatMap(([name, taken]) => [
      { name, outcome: taken === first ? 'passed' : 'failed' },
      { name: `second ${name}`, outcome: taken === second ? 'passed' : 'failed' },
    ]),
  });
  assert.deepEqual(unsettled(witness(first, first), true, false), []);
  assert.deepEqual(unsettled(witness(second, second), false, false), []);
  assert.deepEqual(unsettled(witness(second, first), false, true), []);
  assert.equal(unsettled(witness(first, second), false, false).length, 1);
  assert.equal(unsettled(witness(second, first), false, false).length, 1);
  assert.equal(unsettled(witness(second, second), false, true).length, 1);
  // A setting that is neither of the two, as the one of the machine that plays them.
  assert.equal(unsettled(witness(other, other), true, false).length, 2);
  assert.equal(unsettled(witness(other, other), false, false).length, 2);
  assert.equal(unsettled(witness(second, other), false, true).length, 1);
  assert.equal(unsettled(undefined, true, false).length, 2);
});

const work = mkdtempSync(path.join(os.tmpdir(), 'engines-test-'));
after(() => rmSync(work, { recursive: true, force: true }));

/** Runs the script on one test file, `deno` being a program of `body`; without one, a machine that lacks it. */
function check(body?: string): RunResult {
  const engine = path.join(work, 'engine.sh');
  writeFileSync(engine, `#!/usr/bin/env bash\n${body ?? ''}\n`);
  chmodSync(engine, 0o755);
  const env = { ...process.env, XDG_CACHE_HOME: work, YALTAAN_ENGINE_DENO: body === undefined ? '' : engine };
  const args = ['scripts/check-engines.ts', '--only', '^packages/testing/src/coverage\\.test\\.ts$', 'deno'];
  return spawnSync(process.execPath, args, { cwd: repositoryRoot, encoding: 'utf8', env });
}

/** Node under the name of Deno, what it writes passed through `spoil`. */
const nodeThen = (spoil: string, before = ''): string =>
  `if [ "$1" = --version ]; then echo 'deno 1.2.3'; exit; fi
${before} '${process.execPath}' "\${@: -2}" | ${spoil}`;

test('an engine that gives what Node gives passes, and one that is not there is skipped, never passed', () => {
  const whole = check(nodeThen('cat'));
  assert.equal(whole.status, 0, whole.stdout + whole.stderr);
  assert.match(whole.stdout, /^deno 1\.2\.3, UTC, en-US: 3 tests, 3 passed, 0 failed, 0 skipped/m);
  assert.match(whole.stdout, /^deno 1\.2\.3, America\/St_Johns, tr-TR: 3 tests, 3 passed, 0 failed, 0 skipped/m);
  const absent = check();
  assert.equal(absent.status, 3, absent.stdout + absent.stderr);
  assert.match(absent.stdout, /^skipped: deno/m);
  assert.doesNotMatch(absent.stdout, /^ok/m);
});

test('an engine is refused when a test fails, when one is missing, and when it does not start', () => {
  const refuses = (body: string, said: RegExp): void => {
    const { status, stdout, stderr } = check(body);
    assert.equal(status, 1, stdout + stderr);
    assert.match(stderr, said);
  };
  refuses(nodeThen(`sed '0,/"outcome":"passed"/s//"outcome":"failed","reason":"spoilt"/'`), /^deno, UTC.*: spoilt$/m);
  refuses(nodeThen(`sed 's/{"name":"[^"]*","outcome":"passed"},//'`), /1 tests did not run/);
  refuses(nodeThen('head -c 40'), /before its results/);
  refuses('exit 1', /^deno: .*engine\.sh does not start: ended with 1/m);
  refuses(nodeThen('cat', 'TZ=UTC'), /America\/St_Johns.*the zone of the machine is not the one set/);
});

test('the test files changed since a commit play without an engine, though all of them may be for Node alone', () => {
  // The empty tree, which Git knows without a commit: every file has changed since.
  const since = (only: string): RunResult => {
    const args = ['scripts/check-engines.ts', '--since', '4b825dc642cb6eb9a060e54bf8d69288fbee4904', '--only', only];
    return spawnSync(process.execPath, args, { cwd: repositoryRoot, encoding: 'utf8' });
  };
  const plays = since('^packages/testing/src/coverage\\.test\\.ts$');
  assert.equal(plays.status, 0, plays.stdout + plays.stderr);
  assert.match(plays.stdout, /^1 test files, 3 tests asked/m);
  assert.doesNotMatch(plays.stdout, /, UTC, /);
  const alone = since('^examples/pilot-react/page\\.test\\.ts$');
  assert.equal(alone.status, 0, alone.stdout + alone.stderr);
  assert.match(alone.stdout, /^1 test files, 0 tests asked/m);
});

test('an empty page that does not open is tried again, twice, and the file is played once', async (t) => {
  // A browser whose first pages never open, as many as the name of its executable says.
  const folder = mkdtempSync(path.join(os.tmpdir(), 'yaltaan-browser-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const playwright = path.join(folder, 'playwright.mjs');
  writeFileSync(
    playwright,
    `export const events = [];
    export const webkit = { launch: async ({ executablePath }) => {
      let lost = Number(executablePath);
      const goto = async () => { events.push('open'); if (lost-- > 0) throw new Error('Timeout\\nCall log'); };
      const evaluate = async () => { events.push('play'); return { temporal: true, tests: [] }; };
      const newPage = async () => ({ on() {}, goto, evaluate });
      const newContext = async () => ({ newPage, close: async () => events.push('close') });
      return { version: () => '1', newContext, close: async () => {} };
    } };`,
  );
  const { events } = (await import(pathToFileURL(playwright).href)) as { readonly events: string[] };
  const said = t.mock.method(console, 'log', () => {});
  const play = async (lost: number): Promise<readonly [Played, string, number]> => {
    events.length = 0;
    said.mock.resetCalls();
    const browser = await openBrowser('webkit', String(lost), playwright, folder);
    const played = await browser.play('a.test.mjs', { zone: 'UTC', language: 'en-US' });
    await browser.close();
    return [played, events.join(' '), said.mock.callCount()];
  };
  const [played, lost] = [{ temporal: true, tests: [] }, 'open close'];
  assert.deepEqual(await play(0), [played, 'open play close', 0]);
  assert.deepEqual(await play(2), [played, `${lost} ${lost} open play close`, 2]);
  const never = { temporal: false, tests: [], error: 'Timeout\nCall log' };
  assert.deepEqual(await play(3), [never, `${lost} ${lost} ${lost}`, 2]);
});
