// Markdown links, images and reference definitions name files. Fenced examples and inline code do not.
// Keep package-local links relative and pin the others to the release, including links pinned by a previous cut.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { ParserOptions } from 'prettier';
import { parsers } from 'prettier/plugins/markdown';
import { normalizeRepositoryUrl, parseReleaseTag, prepareReadme, readmeProblem } from './release.ts';
import { isJsonObject, repositoryRoot, type JsonObject } from './workspace.ts';

function trackedFiles(root: string): Set<string> {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' });
  return new Set(files.split('\0'));
}

export function publicationProblems(root: string, tagged: boolean): string[] {
  const problems: string[] = [];
  for (const file of trackedFiles(root)) {
    if (!file.endsWith('.md') || file === 'ROADMAP.md' || file === 'CHANGELOG.md' || file.startsWith('docs/adr/')) {
      continue;
    }
    let text = readFileSync(path.join(root, file), 'utf8');
    if (!tagged && file === 'README.md') text = prepareReadme(text);
    if (file === 'CONTRIBUTING.md') {
      text = text
        .split('\n## ')
        .filter((part) => !part.startsWith('Try an unreleased build\n'))
        .join('\n## ');
    }
    problems.push(...readmeProblem(file, text));
  }
  return problems;
}

interface Markdown {
  readonly type: string;
  readonly children?: readonly Markdown[];
  readonly url?: string;
  readonly position: { start: { offset: number }; end: { offset: number } };
}

function destinations(text: string): Markdown[] {
  const tree = parsers.markdown.parse(text, {} as ParserOptions) as Markdown;
  const found: Markdown[] = [];
  function visit(node: Markdown): void {
    if (
      node.url !== undefined ||
      (node.type === 'html' &&
        /\b(?:href|src)\s*=/i.test(text.slice(node.position.start.offset, node.position.end.offset)))
    )
      found.push(node);
    node.children?.forEach(visit);
  }
  visit(tree);
  return found;
}

function repository(manifest: JsonObject): string | undefined {
  const remote = manifest['repository'];
  return isJsonObject(remote) ? normalizeRepositoryUrl(String(remote['url'])) : undefined;
}

export function pinLinks(text: string, dir: string, manifest: JsonObject, version: string): string {
  const base = repository(manifest);
  if (!base) return text;
  const blob = base + '/blob/';
  const changes = [];
  for (const node of destinations(text)) {
    const url = node.url;
    if (!url) continue;
    const relative = path.posix.normalize(url);
    const [tag, ...parts] = url.startsWith(blob) ? url.slice(blob.length).split('/') : [];
    const target =
      tag && parseReleaseTag(tag)
        ? parts.join('/')
        : relative.startsWith('../')
          ? path.posix.join(dir, relative)
          : undefined;
    if (!target) continue;
    const { start, end } = node.position;
    const part = text.slice(start.offset, end.offset);
    const marker = node.type === 'definition' ? ']:' : '](';
    const labelEnd = node.children?.at(-1)?.position.end.offset ?? start.offset;
    const token = part.indexOf(marker, labelEnd - start.offset);
    const at = part.indexOf(url, token < 0 ? 0 : token + marker.length);
    if (at >= 0) changes.push({ at: start.offset + at, url, target });
  }
  const parts: string[] = [];
  let previous = 0;
  for (const { at, url, target } of changes.sort((a, b) => a.at - b.at)) {
    parts.push(text.slice(previous, at), blob, 'v', version, '/', target);
    previous = at + url.length;
  }
  return parts.join('') + text.slice(previous);
}

export interface TaggedFiles {
  readonly prefix: string;
  readonly files: ReadonlySet<string>;
}

export function checkLinks(
  text: string,
  dir: string,
  manifest: JsonObject,
  files: ReadonlyMap<string, Buffer>,
  tagged?: TaggedFiles,
  root = repositoryRoot,
): string[] {
  const problems: string[] = [];
  const base = repository(manifest);
  const prefix = tagged?.prefix ?? (base && base + '/blob/v' + String(manifest['version']) + '/');
  const tracked = tagged?.files ?? trackedFiles(root);
  const exists = (file: string): boolean =>
    file !== '' &&
    !file.startsWith('../') &&
    !file.startsWith('/') &&
    !file.includes('\\') &&
    path.posix.normalize(file) === file &&
    tracked.has(file) &&
    (tagged !== undefined || statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile() === true);
  for (const node of destinations(text)) {
    const url = node.url;
    if (url === undefined) {
      problems.push(dir + '/README.md: use Markdown for links instead of raw HTML');
      continue;
    }
    const name = url.split(/[?#]/, 1)[0]!;
    if (!name || (!name.includes(':') && files.has(path.posix.normalize(name)))) continue;
    if (prefix && name.startsWith(prefix)) {
      if (exists(name.slice(prefix.length))) continue;
    } else if (name.startsWith('https://') && URL.canParse(name)) {
      // The check runs offline. HTTPS links outside this repository are not verified.
      const target = new URL(name);
      const address = (target.origin + target.pathname + '/').toLowerCase();
      if (!base || !address.startsWith(base.toLowerCase() + '/')) continue;
      problems.push(dir + '/README.md: repository link must start with ' + prefix + ': ' + url);
      continue;
    } else if (!tagged && !name.includes(':') && !name.startsWith('/') && exists(path.posix.join(dir, name))) {
      continue;
    }
    problems.push(dir + '/README.md: unreachable link ' + url);
  }
  return problems;
}
