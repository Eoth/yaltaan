// The engines as this repository fetches them: one version each, out for seven days at least when it is taken, as for
// the packages (.npmrc), and the SHA-256 of its archive. Nothing of an archive runs before it matches: a file can be
// replaced after its release. None goes through npm or enters the lockfile.
//
// playwright-core drives the browsers and names their builds (its browsers.json): the four are taken together. It is
// one package without dependency, and the only one that builds WebKit for Linux.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

interface Pin {
  readonly url: string;
  readonly sha256: string;
  /** What is run of it, from the root of the archive. */
  readonly entry: string;
}

const BROWSERS = 'https://cdn.playwright.dev';
const BUILDS = `${BROWSERS}/dbazure/download/playwright/builds`;

/** WebKit is built for each version of Ubuntu, whose libraries it loads. */
const WEBKIT: Readonly<Record<string, Pin>> = {
  '24.04': {
    url: `${BUILDS}/webkit/2413/webkit-ubuntu-24.04.zip`,
    sha256: '16c5b6a01d0208bb79e554f0d18d43099c98530ad0598f3b594e71e759c801ea',
    entry: 'pw_run.sh',
  },
  '26.04': {
    url: `${BUILDS}/webkit/2413/webkit-ubuntu-26.04.zip`,
    sha256: 'bc42f3981a751908be69651e9e650471298db79e4c739222f591ed04fc3fcd08',
    entry: 'pw_run.sh',
  },
};

const PINS: Readonly<Record<string, Pin>> = {
  'node-22': {
    url: 'https://nodejs.org/dist/v22.24.0/node-v22.24.0-linux-x64.tar.xz',
    sha256: 'd97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2',
    entry: 'node-v22.24.0-linux-x64/bin/node',
  },
  deno: {
    url: 'https://github.com/denoland/deno/releases/download/v2.9.9/deno-x86_64-unknown-linux-gnu.zip',
    sha256: '96d071a7efe3104f3aab665ea4cfd7be8268a9b0e1ecdb4648b0108da91dd909',
    entry: 'deno',
  },
  bun: {
    url: 'https://github.com/oven-sh/bun/releases/download/bun-v1.5.0/bun-linux-x64.zip',
    sha256: 'a88270d43012c3dd0bf41f1977af753851c383b179c889ae1dba822c43533b8e',
    entry: 'bun-linux-x64/bun',
  },
  playwright: {
    url: 'https://registry.npmjs.org/playwright-core/-/playwright-core-1.66.1.tgz',
    sha256: '278b23535e0c0047aba3e773dc6733320afcc029d045664ee56b6e0d272ec743',
    entry: 'package/index.mjs',
  },
  chromium: {
    url: `${BROWSERS}/builds/cft/161.0.8219.4/linux64/chrome-headless-shell-linux64.zip`,
    sha256: '5a72bbd73f9031eaca95a604d8e0c2a88286bf35109f2036928ca28c0152a430',
    entry: 'chrome-headless-shell-linux64/chrome-headless-shell',
  },
  firefox: {
    url: `${BUILDS}/firefox/1589/firefox-ubuntu-24.04.zip`,
    sha256: '9f77ed29d3605342ea3af5d9a39b900ca6d187ab56bd7dd2f0fcbbadc7d06324',
    entry: 'firefox/firefox',
  },
};

function pinOf(name: string): Pin | undefined {
  if (process.platform !== 'linux' || process.arch !== 'x64') {
    return undefined;
  }
  if (name !== 'webkit') {
    return PINS[name];
  }
  const release = existsSync('/etc/os-release') ? readFileSync('/etc/os-release', 'utf8') : '';
  return WEBKIT[/^VERSION_ID="?([\d.]+)"?$/m.exec(release)?.[1] ?? ''];
}

const variableOf = (name: string): string => `YALTAAN_ENGINE_${name.toUpperCase().replace('-', '_')}`;

function folderOf({ sha256 }: Pin, name: string): string {
  const cache = process.env['XDG_CACHE_HOME'] || path.join(homedir(), '.cache');
  return path.join(cache, 'yaltaan', 'engines', `${name}-${sha256.slice(0, 12)}`);
}

/** Where `name` is: where its variable says, or where it was fetched; `undefined` when it is not on this machine. */
export function located(name: string): string | undefined {
  const given = process.env[variableOf(name)];
  if (given) {
    return given;
  }
  const pin = pinOf(name);
  const entry = pin && path.join(folderOf(pin, name), pin.entry);
  return entry !== undefined && existsSync(entry) ? entry : undefined;
}

function extract(archive: string, folder: string): void {
  const [command, ...args] = archive.endsWith('.zip')
    ? ['unzip', '-q', archive, '-d', folder]
    : ['tar', '-xf', archive, '-C', folder];
  execFileSync(command!, args, { stdio: ['ignore', 'ignore', 'inherit'] });
}

/** Fetches `name` unless it is there, and gives what is run of it. */
export async function fetched(name: string): Promise<string> {
  const there = located(name);
  if (there !== undefined) {
    return there;
  }
  const pin = pinOf(name);
  if (pin === undefined) {
    throw new Error(`no build of ${name} is pinned for this system: ${variableOf(name)} can name one`);
  }
  const folder = folderOf(pin, name);
  mkdirSync(path.dirname(folder), { recursive: true });
  const work = mkdtempSync(`${folder}-`);
  try {
    const response = await fetch(pin.url);
    if (!response.ok) {
      throw new Error(`${pin.url}: ${response.status}`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    const sum = createHash('sha256').update(bytes).digest('hex');
    if (sum !== pin.sha256) {
      throw new Error(`${pin.url} does not match its pinned sum: ${sum}`);
    }
    const archive = path.join(work, path.basename(pin.url));
    const content = path.join(work, 'content');
    writeFileSync(archive, bytes);
    mkdirSync(content);
    extract(archive, content);
    renameSync(content, folder);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return path.join(folder, pin.entry);
}
