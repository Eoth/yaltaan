import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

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
    { permissions?: unknown; needs?: string | string[]; strategy?: { matrix: unknown }; steps: Step[] }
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
  assert.ok(
    steps.some((step) => step.run?.includes('for tarball in ./release/*.tgz; do')),
    'explicit local path',
  );
  assert.ok(
    steps.some((step) => step.run?.includes('npm publish "$tarball" --ignore-scripts --provenance --access public')),
  );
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
