import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import fc from 'fast-check';
import type { ParserOptions } from 'prettier';
import { parsers } from 'prettier/plugins/yaml';

import { repositoryRoot } from '../lib/workspace.ts';
import { PACKAGES } from '../mutate.ts';
import { bashPath } from './run-script.ts';

interface Tree {
  type: string;
  children?: Tree[];
  value?: string;
  anchor?: unknown;
  tag?: unknown;
}

// Use the pinned formatter's parser. Refuse syntax outside the subset used here, including aliases and merge keys.
function value(node: Tree, depth = 0): unknown {
  assert.ok(depth < 64 && !node.anchor && !node.tag, node.type);
  const children = node.children ?? [];
  const read = (child: Tree) => value(child, depth + 1);
  switch (node.type) {
    case 'document':
      return read(children[1]!);
    case 'mapping':
    case 'flowMapping': {
      const pairs = children.map((item) => {
        const [key, body] = item.children!.map(read);
        assert.ok(typeof key === 'string' && key !== '<<');
        return [key, body] as const;
      });
      const result = Object.fromEntries(pairs);
      assert.equal(Object.keys(result).length, pairs.length);
      return result;
    }
    case 'sequence':
    case 'flowSequence':
      return children.map(read);
    case 'mappingValue':
      assert.ok(children.length <= 1);
      return children.length ? read(children[0]!) : null;
    case 'root':
    case 'documentBody':
    case 'mappingKey':
    case 'sequenceItem':
    case 'flowSequenceItem':
      assert.equal(children.length, 1);
      return read(children[0]!);
    default:
      assert.equal(typeof node.value, 'string', node.type);
      return node.value;
  }
}

interface Step {
  uses?: string;
  with?: Record<string, string>;
  run?: string;
  env?: Record<string, string>;
}
interface Workflow {
  on: Record<string, unknown>;
  permissions: unknown;
  jobs: Record<
    string,
    {
      environment?: string;
      permissions?: unknown;
      needs?: string | string[];
      strategy?: { matrix: unknown };
      steps: Step[];
    }
  >;
}

const folder = path.join(repositoryRoot, '.github/workflows');
const workflows = new Map<string, Workflow>();
for (const file of fs.readdirSync(folder).filter((file) => file.endsWith('.yml') || file.endsWith('.yaml'))) {
  const target = path.join(folder, file);
  assert.ok(fs.statSync(target).size <= 128 * 1024, file);
  const source = fs.readFileSync(target, 'utf8');
  const tree = await parsers.yaml.parse(source, { parser: 'yaml' } as ParserOptions);
  workflows.set(file, value(tree) as Workflow);
}

const read = { contents: 'read' };
const grants = new Map<string, unknown>([
  ['ci.yml/ci-passed', {}],
  ['codeql.yml/analyze', { ...read, 'security-events': 'write' }],
  ['release.yml/publish', { 'id-token': 'write' }],
  ['site.yml/deploy', { pages: 'write', 'id-token': 'write' }],
  ['release.yml/github-release', { contents: 'write' }],
  [
    'scorecard.yml/analysis',
    {
      ...read,
      checks: 'read',
      issues: 'read',
      'pull-requests': 'read',
      'security-events': 'write',
      'id-token': 'write',
    },
  ],
]);

test('each trigger and permission belongs to its workflow and job', () => {
  const events = new Map([
    ['ci.yml', ['pull_request', 'push', 'schedule', 'workflow_dispatch']],
    ['codeql.yml', ['pull_request', 'push', 'schedule']],
    ['fuzz.yml', ['schedule', 'workflow_dispatch']],
    ['release.yml', ['pull_request', 'push', 'workflow_dispatch']],
    ['scorecard.yml', ['branch_protection_rule', 'push', 'schedule']],
    ['site.yml', ['push', 'workflow_dispatch']],
  ]);
  assert.deepEqual([...workflows.keys()].sort(), [...events.keys()]);
  for (const [file, workflow] of workflows) {
    assert.deepEqual(Object.keys(workflow.on).sort(), events.get(file), file);
    const defaults = file === 'scorecard.yml' ? {} : read;
    assert.deepEqual(workflow.permissions, defaults, file);
    for (const [name, job] of Object.entries(workflow.jobs)) {
      const key = file + '/' + name;
      assert.deepEqual(job.permissions ?? defaults, grants.get(key) ?? defaults, key);
    }
  }
  assert.deepEqual(workflows.get('release.yml')!.on['push'], { branches: ['main'], tags: ['v*'] });
});

test('only pinned actions run, without persisted credentials, package caches or expressions in commands', () => {
  const actions = new Set([
    'actions/checkout',
    'actions/setup-node',
    'actions/upload-artifact',
    'actions/download-artifact',
    'actions/deploy-pages',
    'github/codeql-action/init',
    'github/codeql-action/analyze',
    'github/codeql-action/upload-sarif',
    'ossf/scorecard-action',
  ]);
  for (const [file, workflow] of workflows) {
    for (const job of Object.values(workflow.jobs)) {
      assert.ok(Array.isArray(job.steps));
      for (const step of job.steps) {
        if (step.uses) {
          const [name, sha, ...rest] = step.uses.split('@');
          assert.equal(rest.length, 0);
          assert.match(sha ?? '', /^[a-f0-9]{40}$/, file);
          if (name === 'actions/checkout') assert.equal(step.with?.['persist-credentials'], 'false', file);
          if (name === 'actions/setup-node') {
            assert.equal(step.with?.['package-manager-cache'], 'false', file);
            assert.equal(step.with?.['cache'], undefined, file);
          }
          assert.ok(name && actions.has(name), step.uses);
        }
        assert.ok(!step.run?.includes('${{'), file);
      }
    }
  }
});

test('every installation follows the input checks and disables lifecycle scripts', () => {
  for (const [file, workflow] of workflows) {
    for (const job of Object.values(workflow.jobs)) {
      const commands = job.steps.flatMap((step) => step.run?.split('\n') ?? []);
      for (const [index, command] of commands.entries()) {
        if (command.includes('npm ci')) {
          assert.equal(commands[index - 1], 'node scripts/check-install.ts', file);
          assert.equal(command, 'npm ci --ignore-scripts --no-audit', file);
        }
      }
    }
  }
});

test('the faults of every package judged are planted, once the packages are built', () => {
  const { strategy, steps } = workflows.get('ci.yml')!.jobs['mutation']!;
  assert.deepEqual(strategy?.matrix, { package: PACKAGES.map((name) => path.basename(name)) });
  const commands = steps.flatMap((step) => step.run ?? []);
  const build = commands.indexOf('bash scripts/build.sh');
  assert.ok(build > 0 && build < commands.findIndex((command) => command.includes('scripts/mutate.ts')));
});

test('the one check a merge waits for needs every other job', () => {
  const { 'ci-passed': last, ...others } = workflows.get('ci.yml')!.jobs;
  assert.deepEqual([last?.needs].flat().sort(), Object.keys(others).sort());
});

const release = workflows.get('release.yml')!.jobs;

test('npm publishes with provenance from a public repository and ignores lifecycle scripts', () => {
  const steps = release['publish']!.steps;
  assert.equal(steps[0]?.env?.['VISIBILITY'], '${{ github.event.repository.visibility }}');
  const guard = steps[0]?.run;
  assert.ok(guard);
  for (const [event, ref, visibility] of [
    ['push', 'tag', 'public'],
    ['push', 'tag', 'private'],
    ['push', 'tag', ''],
    ['push', 'branch', 'public'],
    ['workflow_dispatch', 'tag', 'public'],
  ] as const) {
    const env = { ...process.env, VISIBILITY: visibility, GITHUB_EVENT_NAME: event, GITHUB_REF_TYPE: ref };
    const status: number | null = spawnSync(bashPath(), ['-eo', 'pipefail', '-c', guard], { env }).status;
    const allowed = event === 'push' && ref === 'tag' && visibility === 'public';
    assert.equal(status, allowed ? 0 : 1, [event, ref, visibility].join(' '));
  }
  const stage = steps.at(-1)!;
  assert.deepEqual(stage.env, { DIST_TAG: '${{ needs.check.outputs.dist-tag }}' });
  assert.match(stage.run!, /npm stage publish "\.\/release\/\$file" --ignore-scripts --provenance --access public/);
  assert.doesNotMatch(steps.map((step) => step.run).join('\n'), /npm (?:publish|stage (?!publish))/);
  const github = release['github-release']!;
  assert.equal(github.environment, 'npm-release');
  assert.match(github.steps.at(-2)!.run!, /registry\.npmjs\.org/);
  assert.match(github.steps.at(-1)!.run!, /gh release create/);
});

for (const name of ['publish', 'github-release']) {
  test(`${name} accepts exactly the files and sums supplied by the checking job`, () => {
    const step = release[name]!.steps.find((step) => step.env?.['SUMS']);
    assert.equal(step?.env?.['SUMS'], '${{ needs.check.outputs.sums }}');
    assert.ok(step?.run);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sums-'));
    const dir = path.join(root, 'release');
    fs.mkdirSync(dir);
    const write = (file: string, text: string) => fs.writeFileSync(path.join(dir, file), text);
    const sums = ['a.cdx.json', 'a.tgz']
      .map((file) => {
        write(file, file);
        return createHash('sha512').update(file).digest('hex') + '  ' + file;
      })
      .join('\n');
    const check = () =>
      spawnSync(bashPath(), ['-eo', 'pipefail', '-c', step.run!], {
        cwd: root,
        env: { ...process.env, SUMS: sums },
        encoding: 'utf8',
      });
    try {
      write('SHA512SUMS', sums + '\n');
      const good = check();
      assert.equal(good.status, 0, good.stderr);
      write('SHA512SUMS', 'other list\n');
      assert.notEqual(check().status, 0, 'changed checksum file');
      write('SHA512SUMS', sums + '\n');
      for (const extra of ['extra.cdx.json', '.hidden']) {
        write(extra, '{}');
        assert.notEqual(check().status, 0, extra);
        fs.unlinkSync(path.join(dir, extra));
      }
      write('a.tgz', 'other bytes');
      assert.notEqual(check().status, 0, 'changed archive');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

const fakeRegistry = `
  npm() {
    if [[ $1 == --version ]]; then echo "$CLI"; return; fi
    [[ $1 == stage ]] || return 90
    case "$2" in
      publish)
        local flags="--ignore-scripts --provenance --access public --tag next"
        [[ $* == "stage publish ./release/"*".tgz $flags" ]] || return 91
        local key
        key=$(cat "$3")
        echo "$key" >> "$REGISTRY/calls"
        [[ ! -e "$REGISTRY/$key.pending" && $key != "$FAULT" ]] || return 92
        echo -n "$key" > "$REGISTRY/$key.pending"
        [[ $key != "$LOST" ]] || return 93
        ;;
      list)
        local key=\${3##*/}
        if [[ -f "$REGISTRY/$key.pending" ]]; then cat "$REGISTRY/$key.json"; else echo '[]'; fi
        ;;
      download) cp "$REGISTRY/$3.pending" "$3.tgz" ;;
      *) return 94 ;;
    esac
  }
  curl() {
    local url=\${!#}
    case "$url" in
      https://registry.npmjs.org/@yaltaan/*/-/*.tgz) cat "$REGISTRY/release/yaltaan-\${url##*/}" ;;
      https://registry.npmjs.org/@yaltaan%2f*) cat "$REGISTRY/\${url##*%2f}" || return 22 ;;
      *) return 95 ;;
    esac
  }
  gh() {
    [[ $1 == release ]] || return 96
    case "$2" in
      view) cat "$REGISTRY/github" ;;
      create) echo created >> "$REGISTRY/created" ;;
      *) return 97 ;;
    esac
  }
  export -f npm curl gh
`;

type State = 'absent' | 'reserved' | 'pending' | 'same' | 'different';
const keys = ['z', 'b', 'a', 'd', 'e', 'f', 'g', 'h'];
const version = '0.1.0-rehearsal.0';
const integrity = (key: string) => 'sha512-' + createHash('sha512').update(key).digest('base64');

function setup(root: string, states: State[]) {
  const file = (name: string) => path.join(root, name);
  fs.mkdirSync(file('release'));
  const tarballs = states.map((state, index) => {
    const key = keys[index]!;
    const name = '@yaltaan/' + key;
    const archive = 'yaltaan-' + key + '-' + version + '.tgz';
    fs.writeFileSync(file('release/' + archive), key);
    const versions: Record<string, unknown> = { '0.0.0-reserved.0': {} };
    if (state === 'same' || state === 'different') {
      versions[version] = { dist: { integrity: state === 'same' ? integrity(key) : 'other' } };
    }
    if (state !== 'absent') fs.writeFileSync(file(key), JSON.stringify({ name, versions }));
    if (state === 'pending') fs.writeFileSync(file(key + '.pending'), key);
    fs.writeFileSync(file(key + '.json'), JSON.stringify([{ packageName: name, id: key, version, tag: 'next' }]));
    return { file: archive, name, integrity: integrity(key) };
  });
  const plan = { version, distTag: 'next', rehearsal: false, tarballs };
  fs.writeFileSync(file('release/release.json'), JSON.stringify(plan));
  const defaults = { REGISTRY: root, CLI: '11.15.0', DIST_TAG: 'next', GITHUB_REF_NAME: 'v' + version };
  const command = (script: string, env: Record<string, string> = {}) =>
    spawnSync(bashPath(), ['-eo', 'pipefail', '-c', fakeRegistry + script], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ...defaults, FAULT: '', LOST: '', ...env },
    });
  const stage = (env: Record<string, string> = {}) => command(release['publish']!.steps.at(-1)!.run!, env);
  const announce = () => command(release['github-release']!.steps.at(-2)!.run!);
  const review = () => command('bash "$ROOT/scripts/release-review.sh" release', { ROOT: repositoryRoot });
  const calls = () => (fs.existsSync(file('calls')) ? fs.readFileSync(file('calls'), 'utf8').trim().split('\n') : []);
  const reject = () => keys.forEach((key) => fs.rmSync(file(key + '.pending'), { force: true }));
  const create = () => command(release['github-release']!.steps.at(-1)!.run!, { TAG: 'v' + version });
  return { stage, announce, review, calls, reject, file, create };
}

function registry(states: State[], run: (fixture: ReturnType<typeof setup>) => void) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'registry-'));
  try {
    run(setup(root, states));
  } finally {
    fs.rmSync(root, { force: true, recursive: true });
  }
}

test('the five registry states on first upload, failure, retry and refusal', () => {
  for (const state of ['absent', 'reserved', 'pending', 'same', 'different'] as const) {
    registry(['same', 'same', state], ({ announce, review }) => {
      assert.equal(announce().status === 0, state === 'same');
      assert.equal(review().status === 0, state === 'same' || state === 'pending');
    });
    for (const FAULT of ['', ...keys.slice(0, 3)]) {
      registry(['reserved', 'reserved', state], ({ stage, announce, calls, reject, review }) => {
        const blocked = state === 'absent' || state === 'different';
        const expected = blocked ? [] : keys.slice(0, state === 'same' ? 2 : 3);
        const first = stage({ FAULT });
        const at = expected.indexOf(FAULT);
        assert.equal(first.status === 0, !blocked && at === -1 && state !== 'pending', state);
        const sent = at < 0 ? expected : expected.slice(0, at + 1);
        assert.deepEqual(calls(), sent);
        assert.notEqual(announce().status, 0);
        reject();
        assert.equal(stage().status === 0, !blocked);
        assert.deepEqual(calls(), [...sent, ...expected]);
        const checked = review();
        assert.equal(checked.status === 0, !blocked, checked.stderr);
        const order = expected.map((key) => `@yaltaan/${key} ${key}`);
        const lines = checked.stdout.trim().split('\n');
        assert.deepEqual(lines.slice(-order.length - 1, -1), order);
        reject();
        assert.notEqual(announce().status, 0);
        assert.notEqual(review().status, 0);
      });
    }
  }
});

test('reject and retry before and after each of eight deposits, including a lost reply', () => {
  const reserved: State[] = keys.map(() => 'reserved');
  for (const [i, key] of keys.entries()) {
    for (const fault of ['FAULT', 'LOST']) {
      registry(reserved, ({ stage, calls, reject, file, review }) => {
        const failed = stage({ [fault]: key });
        assert.equal(failed.status, fault === 'FAULT' ? 92 : 93);
        assert.match(failed.stdout, /Reject all pending deposits/);
        assert.equal(fs.existsSync(file(key + '.pending')), fault === 'LOST');
        reject();
        assert.equal(stage().status, 0);
        assert.deepEqual(calls(), [...keys.slice(0, i + 1), ...keys]);
        const checked = review();
        assert.equal(checked.status, 0, checked.stderr);
        assert.match(checked.stdout, /Everything matches\. Check publishers, then approve the batch[^\n]*\n$/);
      });
    }
  }
});

test('a stale CLI sends nothing and any failed check ends with a refusal', () => {
  registry(['reserved', 'reserved', 'reserved'], ({ stage, calls, review, file }) => {
    for (const CLI of ['11.14.9', '11.15.0-beta.1', 'unknown']) assert.notEqual(stage({ CLI }).status, 0);
    assert.deepEqual(calls(), []);
    const refused = () => {
      const result = review();
      assert.notEqual(result.status, 0);
      assert.match(result.stderr.trim().split('\n').at(-1)!, /^Approve nothing\./);
    };
    refused();
    assert.equal(stage().status, 0);
    fs.writeFileSync(file('b.pending'), 'wrong');
    refused();
    fs.writeFileSync(file('b.pending'), 'b');
    fs.writeFileSync(file('b.json'), fs.readFileSync(file('b.json'), 'utf8').replace('next', 'latest'));
    refused();
  });
});

test('any subset can be public after a batch, only missing versions are staged and only a full set passes', () => {
  const states = fc.array(fc.constantFrom('same', 'reserved'), { minLength: 1, maxLength: keys.length });
  fc.assert(
    fc.property(states, (batch) => {
      registry(batch, ({ announce, stage, calls, review }) => {
        const missing = keys.filter((_, i) => batch[i] === 'reserved');
        assert.equal(announce().status === 0, missing.length === 0);
        assert.equal(stage().status, 0);
        assert.deepEqual(calls(), missing);
        if (!missing.length) assert.match(review().stdout, /already public/);
      });
    }),
    { numRuns: 12, examples: [[['same']], [['reserved', 'same', 'reserved']]] },
  );
});

test('a GitHub retry accepts a complete release once and flags an interrupted upload', () => {
  registry(['same', 'same', 'same'], ({ file, create, announce }) => {
    const path = file('github');
    assert.equal(create().status, 0);
    const assets = [
      'SHA512SUMS',
      ...keys.slice(0, 3).flatMap((key) => ['tgz', 'cdx.json'].map((ext) => `yaltaan-${key}-${version}.${ext}`)),
    ].map((name) => ({ name }));
    fs.writeFileSync(path, JSON.stringify({ isDraft: true, assets }));
    assert.notEqual(create().status, 0);
    fs.writeFileSync(path, JSON.stringify({ isDraft: false, assets: assets.slice(1) }));
    assert.notEqual(create().status, 0);
    fs.writeFileSync(path, JSON.stringify({ isDraft: false, assets }));
    assert.equal(create().status, 0);
    assert.equal(fs.readFileSync(file('created'), 'utf8'), 'created\n');
    fs.writeFileSync(file(`release/yaltaan-a-${version}.tgz`), 'corrupt');
    assert.notEqual(announce().status, 0);
  });
});
