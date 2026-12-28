import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import fc from 'fast-check';

import { listPublishedPackages, packPackage, unpackFiles } from '../check-package-contents.ts';
import { checkLinks, pinLinks, publicationProblems } from '../lib/readme-links.ts';
import {
  checkReleaseConsistency,
  cutChangelog,
  distTagOf,
  normalizeRepositoryUrl,
  orderPackages,
  parseReleaseTag,
  parseVersion,
  readChangelogSection,
} from '../lib/release.ts';
import type { ReleaseInput } from '../lib/release.ts';
import { repositoryRoot } from '../lib/workspace.ts';
import type { JsonObject } from '../lib/workspace.ts';
import {
  nextRehearsalVersion,
  prepareManifest,
  prepareReadme,
  prepareRelease,
  withRehearsalEntry,
} from '../release-prepare.ts';
import {
  checkConsumer,
  checkSbom,
  compareTarballs,
  describeRelease,
  frameworkOf,
  listSubpathSpecifiers,
  parseReleaseArguments,
  purlOf,
  readGitFacts,
} from '../release.ts';
import { FixtureRepo, withRepo } from './run-script.ts';
import { writeTarball } from './tarball-fixtures.ts';

const folders: string[] = [];
after(() => {
  for (const folder of folders) {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

const numeric = fc.nat({ max: 999 }).map(String);
const alphanumeric = fc.stringMatching(/^[0-9A-Za-z-]{0,6}[A-Za-z-][0-9A-Za-z-]{0,6}$/);
const prerelease = fc.array(fc.oneof(numeric, alphanumeric), { maxLength: 3 });
const dates = fc
  .date({ min: new Date('2000-01-01'), max: new Date('2099-12-31'), noInvalidDate: true })
  .map((date) => date.toISOString().slice(0, 10));
const entries = fc.array(fc.stringMatching(/^[a-z](?:[a-z ]{0,18}[a-z])?$/), { minLength: 1, maxLength: 4 });

/** A version written with its prerelease identifiers joined by dots, as SemVer writes them. */
function semver(core: [string, string, string], identifiers: readonly string[]): string {
  return `${core.join('.')}${identifiers.length === 0 ? '' : `-${identifiers.join('.')}`}`;
}

test('a SemVer version reads back as written, and a rehearsal is a version whose first identifier says so', () => {
  fc.assert(
    fc.property(fc.tuple(numeric, numeric, numeric), prerelease, (core, identifiers) => {
      const version = semver(core, identifiers);
      const read = parseVersion(version);
      assert.deepEqual(read, { version, prerelease: identifiers, rehearsal: identifiers[0] === 'rehearsal' });
      assert.deepEqual(parseReleaseTag(`v${version}`), read);
      assert.equal(parseReleaseTag(version), undefined);
      assert.equal(distTagOf(read), identifiers.length === 0 ? 'latest' : 'next');
    }),
  );
  assert.equal(parseVersion('1.2.0-rehearsal.0')?.rehearsal, true);
  for (const wrong of ['1.2', '01.2.3', '1.02.3', '1.2.3-', '1.2.3-01', '1.2.3-a..b', '1.2.3+build', 'v1.2.3', '']) {
    assert.equal(parseVersion(wrong), undefined, wrong);
  }
});

test('the repository URL is read from the forms git and GitHub give it', () => {
  const expected = 'https://github.com/owner/repo';
  for (const remote of [
    'https://github.com/owner/repo',
    'https://github.com/owner/repo.git',
    'git+https://github.com/owner/repo.git',
    'git@github.com:owner/repo.git',
    'ssh://git@github.com/owner/repo.git\n',
  ]) {
    assert.equal(normalizeRepositoryUrl(remote), expected, remote);
  }
  for (const remote of ['https://gitlab.com/owner/repo', '/home/me/repo', 'https://github.com/owner']) {
    assert.equal(normalizeRepositoryUrl(remote), undefined, remote);
  }
});

/** A release that follows every rule, for `version`, of `count` packages, committed on `date`. */
function validRelease(version: string, date: string, count: number, notes: readonly string[]): ReleaseInput {
  const repositoryUrl = 'https://github.com/owner/repo';
  const packages = Array.from({ length: count }, (_, index) => {
    const dir = `packages/p${index}`;
    const manifest: JsonObject = {
      name: `@yaltaan/p${index}`,
      version,
      repository: { type: 'git', url: `git+${repositoryUrl}.git`, directory: dir },
      publishConfig: { access: 'public', provenance: true },
    };
    return { dir, manifest, readme: 'Package' };
  });
  const changelog = [
    '# Changelog',
    '',
    '## [Unreleased]',
    '',
    `## [${version}] - ${date}`,
    '',
    '### Added',
    '',
    ...notes.map((note) => `- ${note}`),
    '',
    '## [0.0.1] - 1999-01-01',
    '',
    '- older',
    '',
  ].join('\n');
  return {
    tag: `v${version}`,
    packages,
    changelog,
    readme: 'Library',
    commitDates: [date, date],
    repositoryUrl,
    rehearsal: false,
  };
}

/** Each way a release can break one rule, and a fragment of the one problem it must cause. */
const BREAKS: readonly [string, (input: ReleaseInput) => ReleaseInput][] = [
  ['of the tag', (input) => withManifest(input, { version: '9.9.9-other' })],
  ['npm would refuse', (input) => withManifest(input, { private: true })],
  ['"repository" must be', (input) => withManifest(input, { repository: undefined })],
  [
    '"repository" must be',
    (input) => {
      const dir = input.packages.at(-1)?.dir;
      return withManifest(input, {
        repository: { type: 'git', url: 'git+https://github.com/someone/else.git', directory: dir },
      });
    },
  ],
  ['"publishConfig" must be', (input) => withManifest(input, { publishConfig: { access: 'public' } })],
  ['but the release commit is of', (input) => ({ ...input, commitDates: ['1999-12-31', '1999-12-31'] })],
  [
    'found 2',
    (input) => ({
      ...input,
      changelog: input.changelog.replace(
        '## [0.0.1]',
        `## [${input.tag.slice(1)}] - 1999-01-01\n\n- again\n\n## [0.0.1]`,
      ),
    }),
  ],
  ['no "## [Unreleased]"', (input) => ({ ...input, changelog: input.changelog.replace('## [Unreleased]', '## Next') })],
  [
    'right below',
    (input) => ({
      ...input,
      changelog: input.changelog.replace('## [Unreleased]', '## [Unreleased]\n\n## [0.0.2] - 2000-01-01'),
    }),
  ],
  ['no entry under', (input) => ({ ...input, changelog: input.changelog.replace(/^- (?!older).*$/gm, '') })],
  [
    'not YYYY-MM-DD',
    (input) => ({ ...input, changelog: input.changelog.replace(/\] - \d{4}-\d{2}-\d{2}\n\n### /, '] - soon\n\n### ') }),
  ],
  ['is not "v" followed by', (input) => ({ ...input, tag: input.tag.slice(1) })],
  ['no published package', (input) => ({ ...input, packages: [] })],
];

/** The input with `changes` made to the manifest of its last package (`undefined` removes a field). */
function withManifest(input: ReleaseInput, changes: Record<string, unknown>): ReleaseInput {
  const packages = input.packages.map((releasePackage, index) => {
    if (index !== input.packages.length - 1) {
      return releasePackage;
    }
    const manifest: JsonObject = { ...releasePackage.manifest, ...changes };
    for (const [field, value] of Object.entries(changes)) {
      if (value === undefined) {
        delete manifest[field];
      }
    }
    return { ...releasePackage, manifest };
  });
  return { ...input, packages };
}

test('a release whose tag, manifests and changelog agree passes, and each broken rule gives its one problem', () => {
  const releases = fc
    .tuple(
      fc.tuple(numeric, numeric, numeric),
      fc.array(numeric, { maxLength: 2 }),
      dates,
      fc.integer({ min: 1, max: 3 }),
    )
    .chain(([core, identifiers, date, count]) =>
      entries.map((notes) => validRelease(semver(core, identifiers), date, count, notes)),
    );
  fc.assert(
    fc.property(releases, fc.constantFrom(...BREAKS), (input, [fragment, breakRule]) => {
      assert.deepEqual(checkReleaseConsistency(input), []);
      const problems = checkReleaseConsistency(breakRule(input));
      assert.equal(problems.length, 1, `${fragment}: ${problems.join('\n')}`);
      assert.ok(problems[0]?.includes(fragment), `${fragment}: ${problems[0]}`);
    }),
  );
});

test('the changelog may carry the author date of the release commit, which an amend on a later day keeps', () => {
  const input = validRelease('1.0.0', '2026-11-01', 1, ['a change']);
  assert.deepEqual(checkReleaseConsistency({ ...input, commitDates: ['2026-11-01', '2026-11-02'] }), []);
  const problems = checkReleaseConsistency({ ...input, commitDates: ['2026-10-31', '2026-11-02'] });
  assert.deepEqual(problems, [
    'CHANGELOG.md dates 1.0.0 2026-11-01, but the release commit is of 2026-10-31 and 2026-11-02',
  ]);
});

test('a tag refuses a pre-publication notice in the root or any published README', () => {
  const input = validRelease('1.0.0', '2026-11-01', 2, ['a change']);
  for (const readme of [
    '**Not published yet**',
    'Stable and unpublished.',
    'No package is published.',
    'Le paquet n’est pas encore publié.',
    'Neither has been published yet.',
    '**Status: pre-release.**',
    'Nothing is published yet.',
    'The package is private until its first release.',
  ]) {
    const packages = input.packages.map((pkg, index) => (index === 0 ? pkg : { ...pkg, readme }));
    assert.match(checkReleaseConsistency({ ...input, readme }).join(), /^README.md/, readme);
    assert.match(checkReleaseConsistency({ ...input, packages }).join(), /^packages\/p1\/README.md/, readme);
  }
});

test('each package follows all its dependencies for any permutation of a directed acyclic graph', () => {
  const nodes = validRelease('1.0.0', '2026-11-01', 8, ['a change']).packages;
  fc.assert(
    fc.property(
      fc.shuffledSubarray([...nodes], { minLength: nodes.length }),
      fc.array(fc.boolean(), { minLength: 64 }),
      (permutation, edges) => {
        const input = permutation.map((pkg) => {
          const index = nodes.indexOf(pkg);
          const dependencies = Object.fromEntries(
            nodes
              .slice(0, index)
              .filter((_, j) => edges[index * nodes.length + j])
              .map((other) => [other.manifest['name'], '1.0.0']),
          );
          return { ...pkg, manifest: { ...pkg.manifest, dependencies } };
        });
        const ordered = orderPackages(input);
        assert.ok(typeof ordered !== 'string');
        const seen = new Set();
        for (const pkg of ordered) {
          for (const name of Object.keys(pkg.manifest['dependencies'] as object)) assert.ok(seen.has(name));
          seen.add(pkg.manifest['name']);
        }
        assert.equal(seen.size, nodes.length);
        assert.equal(ordered.length, nodes.length);
      },
    ),
  );
  for (const name of ['@yaltaan/p0', '@yaltaan/absent']) {
    const pkg = nodes[0]!;
    const manifest = { ...pkg.manifest, dependencies: { [name]: '1.0.0' } };
    assert.equal(typeof orderPackages([{ ...pkg, manifest }]), 'string');
  }
});

test('release.json marks a rehearsal run and a rehearsal version as rehearsals, and names each tarball', () => {
  fc.assert(
    fc.property(fc.tuple(numeric, numeric, numeric), prerelease, fc.boolean(), (core, identifiers, run) => {
      const tag = parseReleaseTag(`v${semver(core, identifiers)}`);
      assert.ok(tag !== undefined);
      const tarball = { dir: 'packages/core', name: '@yaltaan/core', file: '/out/a.tgz', manifest: {}, integrity: 'x' };
      const description = describeRelease(tag, run, [tarball]);
      // The one value the workflow publishes on: false only for a run that is no rehearsal, of a version that is none.
      assert.equal(description.rehearsal, run || identifiers[0] === 'rehearsal');
      assert.equal(description.distTag, identifiers.length === 0 ? 'latest' : 'next');
      assert.deepEqual(description.tarballs, [{ name: '@yaltaan/core', file: 'a.tgz', integrity: 'x' }]);
    }),
  );
});

test('a rehearsal version is checked like a release, published only by a rehearsal, which allows private', () => {
  const input = validRelease('1.2.0-rehearsal.0', '2026-11-01', 1, ['a change']);
  assert.deepEqual(checkReleaseConsistency({ ...input, rehearsal: true }), []);
  const problems = checkReleaseConsistency(input);
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.ok(problems[0]?.includes('which is never published'));
  assert.deepEqual(checkReleaseConsistency({ ...withManifest(input, { private: true }), rehearsal: true }), []);
});

test('cutting the changelog moves every entry of Unreleased under the version, and the next cut follows it', () => {
  fc.assert(
    fc.property(entries, entries, dates, (first, second, date) => {
      const notes = first.map((note) => `- ${note}`).join('\n');
      const changelog = `# Changelog\n\n## [Unreleased]\n\n### Added\n\n${notes}\n`;
      const cut = cutChangelog(changelog, '1.0.0', date);
      assert.ok(cut.ok, cut.ok ? '' : cut.problem);
      assert.equal(cut.section.date, date);
      assert.ok(first.every((note) => cut.section.body.includes(`- ${note}`)));
      // Unreleased is empty again: a second cut has nothing to release until new entries arrive.
      assert.ok(!cutChangelog(cut.text, '1.1.0', date).ok);
      const added = cut.text.replace(
        '## [Unreleased]\n',
        `## [Unreleased]\n\n${second.map((note) => `- ${note}`).join('\n')}\n`,
      );
      const next = cutChangelog(added, '1.1.0', date);
      assert.ok(next.ok, next.ok ? '' : next.problem);
      // The older section is no longer the first one below Unreleased.
      assert.ok(!readChangelogSection(next.text, '1.0.0').ok);
      assert.ok(readChangelogSection(next.text, '1.1.0').ok);
    }),
  );
});

test('preparing a release sets the version, frees the published packages and follows their workspace specs', () => {
  assert.equal(nextRehearsalVersion(['0.0.0']), '0.1.0-rehearsal.0');
  assert.equal(nextRehearsalVersion(['0.3.2', '1.4.0-beta.1', '1.2.9']), '1.5.0-rehearsal.0');
  assert.equal(nextRehearsalVersion([]), '0.1.0-rehearsal.0');
  const names = new Set(['@yaltaan/core']);
  const core = { name: '@yaltaan/core', version: '0.0.0', private: true, license: 'MIT' };
  assert.deepEqual(prepareManifest(core, '0.1.0', names, true), {
    name: '@yaltaan/core',
    version: '0.1.0',
    license: 'MIT',
  });
  const schema = {
    name: '@yaltaan/schema',
    version: '0.0.0',
    dependencies: { '@yaltaan/core': '0.0.0', other: '1.0.0' },
  };
  assert.deepEqual(prepareManifest(schema, '0.1.0', names, true)['dependencies'], {
    '@yaltaan/core': '0.1.0',
    other: '1.0.0',
  });
  // An internal package keeps its version and stays private; only its specs of published packages follow.
  const testing = {
    name: '@yaltaan/testing',
    version: '0.0.0',
    private: true,
    dependencies: { '@yaltaan/core': '0.0.0' },
  };
  assert.deepEqual(prepareManifest(testing, '0.1.0', names, false), {
    ...testing,
    dependencies: { '@yaltaan/core': '0.1.0' },
  });
});

function releaseCopy(): { repo: FixtureRepo; files: string[] } {
  const files = ['package.json', 'package-lock.json', 'ARCHITECTURE.md', 'CHANGELOG.md', 'README.md'];
  for (const workspacePackage of fs.readdirSync(path.join(repositoryRoot, 'packages'))) {
    files.push(`packages/${workspacePackage}/package.json`, `packages/${workspacePackage}/README.md`);
  }
  const repo = new FixtureRepo(
    Object.fromEntries(files.map((file) => [file, fs.readFileSync(path.join(repositoryRoot, file), 'utf8')])),
  );
  folders.push(repo.dir);
  return { repo, files };
}

test('the gate and tag check every tracked Markdown file in both languages', () => {
  const files = [
    'ARCHITECTURE.md',
    'docs/beta/README.fr.md',
    'docs/guide/en/new.md',
    'docs/guide/fr/README.md',
    'examples/tutorial.md',
    'packages/next/README.md',
    'packages/testing/README.md',
    'some/other.md',
  ];
  const notices = [
    'The package is not **published** yet.',
    'No package is published.',
    'Not yet on npm.',
    'No version has been released yet.',
    'Aucun paquet n’est encore publié.',
    'Pas encore disponible sur npm.',
    'Le paquet n’est pas encore publié.',
    "Rien n'est encore publié.",
    "Il n'est pas sur npm.",
    'Try it before the first release',
    "L'essayer avant la première version",
  ];
  const ignored = ['docs/adr/record.md', 'ROADMAP.md', 'CHANGELOG.md', 'code.ts'];
  withRepo(Object.fromEntries(ignored.map((file) => [file, notices[0]!])), (repo) => {
    for (const notice of notices) {
      repo.write({
        ...Object.fromEntries(files.map((file) => [file, notice])),
        'CONTRIBUTING.md': '# Contributing\n\n## Try an unreleased build\n\n' + notice,
      });
      const expected = files
        .slice()
        .sort()
        .map((file) => file + ': still describes an unpublished package');
      for (const tagged of [false, true]) assert.deepEqual(publicationProblems(repo.dir, tagged), expected, notice);
    }
  });
});

test('the first release removes only the single notice on the home page', () => {
  const { repo } = releaseCopy();
  const notice = '**Not published yet.** [Try an unreleased build](CONTRIBUTING.md#try-an-unreleased-build).';
  assert.equal(prepareReadme(notice + '\n\nKeep.'), 'Keep.');
  assert.equal(prepareReadme('Not published yet.'), 'Not published yet.');
  repo.write({ 'README.md': notice + '\n\nKeep.' });
  assert.deepEqual(publicationProblems(repo.dir, false), []);
  assert.deepEqual(publicationProblems(repo.dir, true), ['README.md: still describes an unpublished package']);
  // Its own changelog: the one of the repository already holds the version once its release is prepared.
  repo.write({
    'README.md': notice + '\n\n' + notice + '\n\nKeep.',
    'CHANGELOG.md': '# Changes\n\n## [Unreleased]\n\n- First release.\n',
  });
  assert.match(prepareRelease(repo.dir, '1.0.0', '2026-11-01', true).join(), /^README.md/);
});

test('after the first release a package can link to newly tracked documentation until the next tag', () => {
  const { repo } = releaseCopy();
  repo.write({ 'CHANGELOG.md': '# Changes\n\n## [Unreleased]\n\n- First release.\n' });
  assert.deepEqual(prepareRelease(repo.dir, '1.0.0', '2026-11-01', false), []);
  assert.deepEqual(publicationProblems(repo.dir, true), []);
  const dir = 'packages/core';
  const manifest = JSON.parse(fs.readFileSync(path.join(repo.dir, dir, 'package.json'), 'utf8'));
  assert.ok(!('private' in manifest));
  const file = 'docs/adr/next.md';
  const readme = '[decision](../../' + file + '#decision) [spec](https://standardschema.dev)';
  repo.write({ [dir + '/README.md']: readme, [file]: '# Decision' });
  const check = () => checkLinks(readme, dir, manifest, new Map(), undefined, repo.dir);
  assert.deepEqual(check(), []);
  const prefix = normalizeRepositoryUrl(manifest.repository.url) + '/blob/v1.0.1/';
  const tag = { prefix, files: new Set([file]) };
  assert.deepEqual(checkLinks(readme, dir, manifest, new Map(), tag), [
    dir + '/README.md: unreachable link ../../' + file + '#decision',
  ]);
  assert.deepEqual(prepareRelease(repo.dir, '1.0.1', '2026-11-02', true), []);
  const pinned = fs.readFileSync(path.join(repo.dir, dir, 'README.md'), 'utf8');
  assert.equal(pinned, readme.replace('../../', prefix));
  assert.deepEqual(checkLinks(pinned, dir, manifest, new Map(), tag), []);
  repo.git('update-index', '--force-remove', file);
  assert.equal(check().length, 1);
  repo.write({ [file]: '# Decision' });
  fs.renameSync(path.join(repo.dir, file), path.join(repo.dir, file + '.old'));
  assert.equal(check().length, 1);
});

test('preparing a release writes the manifests, the lockfile and the changelog, or nothing at all', () => {
  const {
    repo: { dir: copy },
    files,
  } = releaseCopy();
  const snapshot = (): string[] => files.map((file) => fs.readFileSync(path.join(copy, file), 'utf8'));
  const before = snapshot();
  // A changelog whose Unreleased holds no entry cannot be released: nothing is written.
  const changelog = path.join(copy, 'CHANGELOG.md');
  const emptied = before[3]?.replace(/## \[Unreleased\][\s\S]*$/, '## [Unreleased]\n') ?? '';
  fs.writeFileSync(changelog, emptied);
  assert.equal(prepareRelease(copy, '0.1.0', '2026-11-01', false).length, 1);
  assert.deepEqual(snapshot(), [...before.slice(0, 3), emptied, ...before.slice(4)]);
  fs.writeFileSync(changelog, `${emptied}\n- A change.\n`);
  assert.deepEqual(prepareRelease(copy, '0.1.0', '2026-11-01', false), []);
  const core = JSON.parse(fs.readFileSync(path.join(copy, 'packages/core/package.json'), 'utf8'));
  const prefix = normalizeRepositoryUrl(core.repository.url) + '/blob/';
  const base = prefix + 'v0.1.0/';
  for (const [i, file] of files.entries()) {
    if (!file.endsWith('README.md')) continue;
    const updated = fs.readFileSync(path.join(copy, file), 'utf8');
    if (file === 'packages/testing/README.md') {
      assert.equal(updated, before[i]);
      continue;
    }
    assert.doesNotMatch(updated, /unpublished|published yet|pre-release|private until/i, file);
    const links = (text: string) =>
      text
        .split('](')
        .slice(1)
        .map((part) => part.split(')')[0]);
    const expected = links(file === 'README.md' ? prepareReadme(before[i]!) : before[i]!).map((link) => {
      if (!link || file === 'README.md') return link;
      if (link.startsWith(prefix)) return base + link.slice(prefix.length).split('/').slice(1).join('/');
      return link.startsWith('../../') ? new URL(link.slice(6), base).href : link;
    });
    assert.deepEqual(links(updated), expected, file);
  }
  assert.equal(core.version, '0.1.0');
  assert.ok(!('private' in core));
  const testing = JSON.parse(fs.readFileSync(path.join(copy, 'packages/testing/package.json'), 'utf8'));
  assert.deepEqual([testing.version, testing.private], ['0.0.0', true]);
  const lock = JSON.parse(fs.readFileSync(path.join(copy, 'package-lock.json'), 'utf8'));
  assert.equal(lock.packages['packages/core'].version, '0.1.0');
  assert.ok(readChangelogSection(fs.readFileSync(changelog, 'utf8'), '0.1.0').ok);
});

test('a rehearsal writes an entry under an empty Unreleased, and leaves one that has entries alone', () => {
  const empty = '# Changelog\n\n## [Unreleased]\n\n## [0.1.0] - 2026-01-01\n\n- old\n';
  const filled = withRehearsalEntry(empty);
  assert.ok(cutChangelog(filled, '0.2.0-rehearsal.0', '2026-11-01').ok);
  const withEntries = '# Changelog\n\n## [Unreleased]\n\n- new\n';
  assert.equal(withRehearsalEntry(withEntries), withEntries);
});

test('the command line names a tag and an output folder', () => {
  assert.deepEqual(parseReleaseArguments(['--tag', 'v1.0.0', '--out', '/tmp/x', '--rehearsal']), {
    tag: 'v1.0.0',
    out: path.resolve('/tmp/x'),
    rehearsal: true,
    repositoryUrl: undefined,
  });
  for (const args of [[], ['--tag', 'v1.0.0'], ['--out', 'x'], ['--tag'], ['--tag', 'v1', '--out', 'x', '--publish']]) {
    assert.equal(typeof parseReleaseArguments(args), 'string', args.join(' '));
  }
});

test('a release tag is annotated, names the checked-out commit of a clean tree, and gives its commit date', () => {
  withRepo({ 'a.txt': 'a\n' }, (repo) => {
    repo.git('commit', '-q', '-m', 'first');
    repo.git('tag', '-a', 'v1.0.0', '-m', 'v1.0.0');
    repo.git('tag', 'v1.0.1');
    const facts = readGitFacts(repo.dir, 'v1.0.0');
    assert.ok(typeof facts !== 'string');
    assert.deepEqual(facts.problems, []);
    assert.equal(facts.commitDates.length, 2);
    assert.ok(
      facts.commitDates.every((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)),
      String(facts.commitDates),
    );
    assert.equal(readGitFacts(repo.dir, 'v9.9.9'), 'there is no tag v9.9.9');
    const lightweight = readGitFacts(repo.dir, 'v1.0.1');
    assert.ok(
      typeof lightweight !== 'string' && lightweight.problems.some((problem) => problem.includes('lightweight')),
    );
    repo.write({ 'b.txt': 'b\n' });
    const dirty = readGitFacts(repo.dir, 'v1.0.0');
    assert.ok(typeof dirty !== 'string' && dirty.problems.some((problem) => problem.includes('not clean')));
    repo.git('commit', '-q', '-m', 'second');
    const moved = readGitFacts(repo.dir, 'v1.0.0');
    assert.ok(typeof moved !== 'string' && moved.problems.some((problem) => problem.includes('checked-out commit')));
  });
});

test('two tarballs are the same only to the byte, and a difference is named by file', () => {
  const a = writeTarball([
    { path: 'package/a.js', bytes: 'a' },
    { path: 'package/b.js', bytes: 'b' },
  ]);
  assert.deepEqual(compareTarballs(a, Buffer.from(a), 'packages/x'), []);
  const changed = writeTarball([
    { path: 'package/a.js', bytes: 'a' },
    { path: 'package/b.js', bytes: 'B' },
  ]);
  assert.deepEqual(compareTarballs(a, changed, 'packages/x'), [
    'packages/x: two builds of the same commit give different tarballs (b.js)',
  ]);
  const dated = writeTarball([
    { path: 'package/a.js', bytes: 'a', mtime: 1 },
    { path: 'package/b.js', bytes: 'b' },
  ]);
  assert.ok(compareTarballs(a, dated, 'packages/x')[0]?.includes('the archive itself differs'));
});

test('an SBOM names the package, its version, purl and licence, and lists exactly its dependencies', () => {
  const manifest = {
    name: '@yaltaan/schema',
    version: '0.1.0',
    license: 'MIT',
    dependencies: { '@yaltaan/core': '0.1.0' },
  };
  const component = { name: '@yaltaan/schema', version: '0.1.0', purl: purlOf('@yaltaan/schema', '0.1.0') };
  const sbom = {
    bomFormat: 'CycloneDX',
    metadata: { component: { ...component, licenses: [{ license: { id: 'MIT' } }] } },
    components: [{ name: '@yaltaan/core' }],
  };
  assert.equal(component.purl, 'pkg:npm/%40yaltaan/schema@0.1.0');
  assert.deepEqual(checkSbom(sbom, manifest), []);
  const breaks: unknown[] = [
    { ...sbom, bomFormat: 'SPDX' },
    { ...sbom, metadata: { component: { ...sbom.metadata.component, name: 'package' } } },
    { ...sbom, metadata: { component: { ...sbom.metadata.component, version: '0.0.0' } } },
    { ...sbom, metadata: { component: { ...sbom.metadata.component, purl: 'pkg:npm/schema@0.1.0' } } },
    { ...sbom, metadata: { component: { ...sbom.metadata.component, licenses: [] } } },
    { ...sbom, components: [] },
    { ...sbom, components: [{ name: '@yaltaan/core' }, { name: 'left-pad' }] },
  ];
  for (const broken of breaks) {
    assert.equal(checkSbom(broken, manifest).length, 1, JSON.stringify(broken));
  }
});

test('the subpaths a consumer loads are every module of "exports", not the manifest', () => {
  const manifest = {
    name: '@yaltaan/core',
    exports: {
      './result': { types: './r.d.ts', default: './r.js' },
      './package.json': './package.json',
      '.': './i.js',
    },
  };
  assert.deepEqual(listSubpathSpecifiers(manifest), ['@yaltaan/core/result', '@yaltaan/core']);
});

test('a consumer sees a module or a declaration missing from a tarball, at run time and at compile time', () => {
  const core = listPublishedPackages(repositoryRoot).packages.find(
    (workspacePackage) => workspacePackage.dir === 'packages/core',
  );
  assert.ok(core !== undefined);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-test-'));
  folders.push(folder);
  const packed = packPackage(core.path, core.dir, folder);
  assert.ok(packed.ok, packed.ok ? '' : packed.problem);
  const files = unpackFiles(fs.readFileSync(packed.file), core.dir).files;
  const manifest = JSON.parse(files.get('package.json')?.toString('utf8') ?? '{}') as JsonObject;
  const tarball = (file: string, without: readonly string[]): string => {
    const kept = [...files].filter(([name]) => !without.includes(name));
    fs.writeFileSync(file, writeTarball(kept.map(([name, bytes]) => ({ path: `package/${name}`, bytes }))));
    return file;
  };
  const whole = tarball(path.join(folder, 'whole.tgz'), []);
  const release = (file: string) => [{ dir: core.dir, name: '@yaltaan/core', file, manifest, integrity: '' }];
  assert.deepEqual(checkConsumer(release(whole)), []);
  const broken = tarball(path.join(folder, 'broken.tgz'), ['dist/path/index.js', 'dist/result/index.d.ts']);
  const problems = checkConsumer(release(broken));
  // Node fails to import and to require; each of the two compilers fails on each of the four projects, and one on each
  // subpath, alone, whose declarations read those of the result.
  const running = problems.filter((problem) => /fails to (import|require) every subpath/.test(problem));
  const compiling = problems.filter((problem) => problem.includes('compile every subpath'));
  const alone = problems.flatMap((problem) => /compile (\S+) alone with/.exec(problem)?.[1] ?? []);
  assert.deepEqual([running.length, compiling.length, alone.length], [2, 8, problems.length - 10]);
  assert.ok(alone.includes('@yaltaan/core/result') && !alone.includes('@yaltaan/core/reactive'), alone.join(', '));
  // Declarations that need the DOM, and declarations the DOM contradicts: told by the one project that sees each.
  const declaring = (file: string, text: string, elsewhere = ''): string[] => {
    const edited = new Map(files);
    for (const [declarations, added] of [
      ['dist/result/index.d.ts', text],
      ['dist/string/index.d.ts', elsewhere],
    ] as const) {
      // Before the rest: a reference to a library is one at the head of a file only.
      edited.set(declarations, Buffer.from(`${added}\n${files.get(declarations)?.toString()}`));
    }
    const entries = [...edited].map(([name, bytes]) => ({ path: `package/${name}`, bytes }));
    fs.writeFileSync(path.join(folder, file), writeTarball(entries));
    return checkConsumer(release(path.join(folder, file)));
  };
  const needing = declaring('needing.tgz', 'export declare const read: (signal: AbortSignal) => void;');
  assert.ok(needing.every((problem) => !problem.includes('with the DOM')));
  assert.equal(needing.filter((problem) => problem.includes('compile every subpath')).length, 6, needing.join('\n'));
  // What one subpath declares for all hides it from the projects of every subpath, not from the one of its own.
  const hidden = declaring(
    'hidden.tgz',
    'export declare const read: (signal: AbortSignal) => void;',
    'declare global { interface AbortSignal { readonly aborted: boolean } }',
  );
  assert.ok(
    hidden.length > 0 && hidden.every((problem) => problem.includes(' alone with TypeScript ')),
    hidden.join('\n'),
  );
  // The same of a library of the language, newer than the one an application of Angular compiles with.
  const newer = declaring(
    'newer.tgz',
    "export declare const sorted: number[]['toSorted'];",
    '/// <reference lib="es2023.array" preserve="true" />',
  );
  assert.ok(
    newer.length > 0 && newer.every((problem) => problem.includes(' alone with TypeScript ')),
    newer.join('\n'),
  );
  const contradicting = declaring(
    'contradicting.tgz',
    'declare global { interface AbortSignal { readonly aborted: string } }',
  );
  assert.equal(contradicting.length, 2, contradicting.join('\n'));
  assert.ok(contradicting.every((problem) => problem.includes('with the DOM')));
});

test("a consumer is given an adapter's framework as locked, the peers it requires and what loads first", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-test-'));
  try {
    const locked = (version: string, fields: JsonObject = {}): JsonObject => ({ version, ...fields });
    const packages = {
      '': { name: 'workspace' },
      'node_modules/@angular/core': locked('22.2.5', {
        peerDependencies: { rxjs: '^7.4.0', 'zone.js': '~0.16.0', '@angular/compiler': '22.2.5' },
        peerDependenciesMeta: { 'zone.js': { optional: true }, '@angular/compiler': { optional: true } },
      }),
      'node_modules/@angular/forms': locked('22.2.5', { peerDependencies: { '@angular/core': '22.2.5' } }),
      'node_modules/@angular/compiler': locked('22.2.5'),
      'node_modules/rxjs': locked('7.8.2'),
      'node_modules/zone.js': locked('0.16.0'),
    };
    fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages }));
    const tarball = (name: string, manifest: JsonObject) => ({ dir: name, name, file: '', integrity: '', manifest });
    const adapter = tarball('@yaltaan/angular', {
      name: '@yaltaan/angular',
      peerDependencies: { '@angular/core': '^22.0.0', '@angular/forms': '^22.0.0' },
    });
    assert.deepEqual(frameworkOf([adapter, tarball('@yaltaan/core', { name: '@yaltaan/core' })], root), {
      link: ['@angular/compiler', '@angular/core', '@angular/forms', 'rxjs'],
      first: ['@angular/compiler'],
      dom: true,
    });
    assert.deepEqual(frameworkOf([tarball('@yaltaan/core', { name: '@yaltaan/core' })], root), {
      link: [],
      first: [],
      dom: false,
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('another release pins Markdown destinations again, keeping titles, anchors, code and local files', () => {
  const repository = { url: 'https://github.com/example/lib' };
  const manifest = { repository };
  const prefix = repository.url + '/blob/v';
  fc.assert(
    fc.property(numeric, numeric, (one, two) => {
      const file = 'docs/' + one + '.md#part';
      const source = (link: string) =>
        [
          '[label](' + link + ' "title") [license](./LICENSE)',
          '![image](' + link + ') [other][ref]',
          '',
          '[ref]: ' + link,
          '',
          '`[example](../../file)`',
        ].join('\n');
      const branch = source(repository.url + '/blob/main/' + file);
      assert.equal(pinLinks(branch, 'packages/x', manifest, '1.0.' + one), branch);
      const first = pinLinks(source('../../' + file), 'packages/x', manifest, '1.0.' + one);
      assert.equal(first, source(prefix + '1.0.' + one + '/' + file));
      const version = '2.0.' + two + '-beta.1';
      assert.equal(pinLinks(first, 'packages/x', manifest, version), source(prefix + version + '/' + file));
    }),
  );
});
