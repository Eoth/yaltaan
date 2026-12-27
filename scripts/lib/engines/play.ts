// How each engine plays a bundled test file: a process of its own for the engines of the command line, a page of its
// own for the browsers, as Node's runner gives each file a process. What a file does to the globals ends with it.
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { describeError } from '../workspace.ts';
import { MARK } from './own-reporter.ts';
import type { Played } from './stand-ins/runner.ts';

/** What a machine has of its own that no result may depend on. */
export interface Setting {
  readonly zone: string;
  readonly language: string;
}

/**
 * Every engine plays the tests in both. The second is far from the first and from the machines this repository is
 * worked on: west of UTC by a half hour, with a change of clock, and in the language whose `i` has another capital.
 */
export const SETTINGS: readonly [Setting, Setting] = [
  { zone: 'UTC', language: 'en-US' },
  { zone: 'America/St_Johns', language: 'tr-TR' },
];

export interface Engine {
  readonly version: string;
  /** Plays the bundle `file`, from the folder of the bundles; never rejects: what stops a file is its error. */
  play(file: string, setting: Setting): Promise<Played>;
  close(): Promise<void>;
}

/** The longest a file may last: ten times what the longest lasts on a loaded machine is still a file that hangs. */
const LONGEST = 30 * 60_000;
const stopped = (error: string): Played => ({ temporal: false, tests: [], error });

/** Loads a bundle and runs its tests: the text of this function is what an engine runs, so it closes over nothing. */
async function load(url: string): Promise<Played> {
  let failure: { readonly error: unknown } | undefined;
  try {
    await import(url);
  } catch (error) {
    failure = { error };
  }
  const { playFile } = globalThis as { playFile?: (failure?: { readonly error: unknown }) => Promise<Played> };
  return playFile === undefined
    ? { temporal: false, tests: [], error: `cannot be read: ${String(failure?.error)}` }
    : playFile(failure);
}

interface Printed {
  readonly out: string;
  readonly err: string;
  readonly end: string;
}

function run(command: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv): Promise<Printed> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const [out, err]: Buffer[][] = [[], []];
    const timer = setTimeout(() => child.kill('SIGKILL'), LONGEST);
    const end = (said: string): void => {
      clearTimeout(timer);
      resolve({ out: Buffer.concat(out!).toString(), err: Buffer.concat(err!).toString(), end: said });
    };
    child.stdout.on('data', (chunk: Buffer) => out!.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err!.push(chunk));
    child.once('error', (error) => end(error.message));
    child.once('close', (code, signal) => end(`ended with ${signal ?? code}`));
  });
}

function environmentOf({ zone, language }: Setting): NodeJS.ProcessEnv {
  const posix = `${language.replace('-', '_')}.UTF-8`;
  const { PATH, HOME } = process.env;
  return { PATH, HOME, NO_COLOR: '1', TZ: zone, LANG: posix, LC_ALL: posix, LANGUAGE: posix };
}

/** The arguments before the script and the file, by engine: Deno runs it without network, and reads the bundles. */
const ARGUMENTS = {
  node: () => [],
  deno: (bundles: string) => ['run', '--no-config', '--no-lock', '--no-remote', '--no-npm', `--allow-read=${bundles}`],
  bun: () => [],
} as const;

export type Command = keyof typeof ARGUMENTS;

export async function openCommand(kind: Command, executable: string, bundles: string): Promise<Engine> {
  const { out, err, end } = await run(executable, ['--version'], bundles, environmentOf(SETTINGS[0]));
  const version = /\d+\.\d+\.\d+\S*/.exec(out)?.[0];
  if (version === undefined) {
    throw new Error(`${executable} does not start: ${end} ${err.trim()}`);
  }
  const script = path.join(bundles, 'play.mjs');
  await writeFile(
    script,
    `const load = ${load.toString()};
const played = await load(new URL(process.argv.at(-1), import.meta.url).href);
process.stdout.write('\\n' + ${JSON.stringify(MARK)} + JSON.stringify(played) + '\\n', () => process.exit());
`,
  );
  return {
    version,
    async play(file, setting) {
      const args = [...ARGUMENTS[kind](bundles), script, `./${file}`];
      return read(await run(executable, args, bundles, environmentOf(setting)));
    },
    close: () => Promise.resolve(),
  };
}

/** What a process printed of the results of a file, between the lines its tests print, the last one cut short maybe. */
function read({ out, err, end }: Printed): Played {
  const line = out
    .split('\n')
    .slice(0, -1)
    .find((each) => each.startsWith(MARK));
  return line === undefined
    ? stopped(`${end} before its results: ${err.trim().slice(-2000)}`)
    : (JSON.parse(line.slice(MARK.length)) as Played);
}

/** Node's own runner on the sources, as `npm test` runs them: it judges the stand-ins. */
export function openOwnRunner(root: string): Engine {
  const [environment, reporter] = ['../../test-env.ts', './own-reporter.ts'].map(
    (name) => new URL(name, import.meta.url),
  );
  const args = ['--import', environment!.href, `--test-reporter=${reporter!.href}`];
  return {
    version: process.versions.node,
    play: async (file, setting) => read(await run(process.execPath, [...args, file], root, environmentOf(setting))),
    close: () => Promise.resolve(),
  };
}

/** What is used here of playwright-core, which no `package.json` names. */
interface Page {
  goto(url: string): Promise<unknown>;
  evaluate<A, R>(run: (argument: A) => Promise<R>, argument: A): Promise<R>;
  on(event: 'crash', listener: () => void): void;
}
interface Context {
  newPage(): Promise<Page>;
  close(): Promise<void>;
}
interface Launched {
  version(): string;
  newContext(options: { readonly timezoneId: string; readonly locale: string }): Promise<Context>;
  close(): Promise<void>;
}
interface Playwright {
  launch(options: { readonly executablePath: string }): Promise<Launched>;
}

/**
 * Opens the empty page of `url`. WebKit now and then never ends opening one, on the machines of GitHub, and is stopped
 * by Playwright after 30 s: no test is loaded yet, so that another page may be tried, twice, and it is told.
 */
async function openPage(
  browser: Launched,
  { zone, language }: Setting,
  url: string,
  tries = 3,
): Promise<{ readonly page: Page; readonly context: Context }> {
  const context = await browser.newContext({ timezoneId: zone, locale: language });
  try {
    const page = await context.newPage();
    await page.goto(url);
    return { page, context };
  } catch (error) {
    await context.close();
    if (tries === 1) {
      throw error;
    }
    console.log(`an empty page did not open, another is tried: ${describeError(error).split('\n')[0]}`);
    return openPage(browser, { zone, language }, url, tries - 1);
  }
}

/** An empty page and the bundles. The two headers give a page a clock fine enough to time a test, and shared memory. */
async function serve(bundles: string): Promise<http.Server> {
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    if (pathname === '/') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8').end('<!doctype html><title>Tests</title>');
      return;
    }
    // A path of a URL holds no `..`: it stays in the folder.
    readFile(path.join(bundles, decodeURIComponent(pathname))).then(
      (bytes) => response.setHeader('Content-Type', 'text/javascript; charset=utf-8').end(bytes),
      () => response.writeHead(404).end(),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

export type Browser = 'chromium' | 'firefox' | 'webkit';

export async function openBrowser(
  kind: Browser,
  executablePath: string,
  playwright: string,
  bundles: string,
): Promise<Engine> {
  const { [kind]: type } = (await import(pathToFileURL(playwright).href)) as Record<Browser, Playwright>;
  const browser = await type.launch({ executablePath });
  const server = await serve(bundles);
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    version: browser.version(),
    async play(file, setting) {
      let context: Context | undefined;
      let timer: NodeJS.Timeout | undefined;
      try {
        const opened = await openPage(browser, setting, `${origin}/`);
        const { page } = opened;
        context = opened.context;
        const cut = new Promise<Played>((resolve) => {
          timer = setTimeout(() => resolve(stopped('no result in time')), LONGEST);
          page.on('crash', () => resolve(stopped('the page crashed')));
        });
        return await Promise.race([page.evaluate(load, `/${file}`), cut]);
      } catch (error) {
        return stopped(error instanceof Error ? error.message : String(error));
      } finally {
        clearTimeout(timer);
        await context?.close();
      }
    },
    async close() {
      await browser.close();
      server.close();
      server.closeAllConnections();
    },
  };
}
