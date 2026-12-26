// The files a test names by `new URL('…', import.meta.url)`, which travel with it (scripts/lib/engines/bundle.ts), and
// the little of `node:fs`, `node:module`, `node:path` and `node:url` it takes to read them. Any other file needs Node.
import { needs } from './needs.ts';

const files = new Map<string, string>();
const pathOf = (file: string | URL): string => (typeof file === 'string' ? file : fileURLToPath(file));

export function carry(file: string, text: string): void {
  files.set(file, text);
}

export function readFileSync(file: string | URL): string {
  return files.get(pathOf(file)) ?? needs('node:fs');
}

export const existsSync = (file: string | URL): boolean => files.has(pathOf(file));

export function fileURLToPath(url: string | URL): string {
  return decodeURIComponent(new URL(url).pathname);
}

export const join = (...parts: readonly string[]): string => parts.join('/');
export const resolve = (...parts: readonly string[]): string => new URL(join(...parts), 'file:').pathname;

export const isBuiltin = (name: string): boolean => name.startsWith('node:');

/** The packages installed are those of the root, whose manifests travel under this folder. */
export const INSTALLED = '/yaltaan/node_modules';
export function createRequire(): object {
  const resolve = Object.assign((name: string) => needs(name), { paths: () => [INSTALLED] });
  return Object.assign((name: string) => needs(name), { resolve });
}
