// Runs the code of an example with every tool of the library at hand, and writes what it gives as text. Used by the
// worker of the site, and by the test that runs every example of every language.
import { split } from './example.ts';
import * as library from './library.ts';

export interface Outcome {
  readonly text: string;
  /** Whether the value is a success or a refusal of the library; undefined for any other value. */
  readonly accepted?: boolean;
  /** The codes of a refusal. */
  readonly codes: readonly string[];
}

const day = (text: string) => Temporal.PlainDate.from(text);
function period(start: string, end: string): unknown {
  const made = library.interval(day(start), day(end));
  if (!made.ok) throw new RangeError(`${start} is after ${end}`);
  return made.value;
}

const scope: Readonly<Record<string, unknown>> = { ...library, day, period };
type AsyncBody = (...values: unknown[]) => Promise<unknown>;
const AsyncFunction = (async () => {}).constructor as new (...parametersAndBody: string[]) => AsyncBody;

/** Runs statements. They stand in a block of their own, so that they may declare a name the library also has. */
export async function run(code: string): Promise<unknown> {
  return new AsyncFunction(...Object.keys(scope), `{\n${code}\n}`)(...Object.values(scope));
}

// The characters of code that fit beside an example.
const WIDTH = 36;
const MOST = 200;
/** A value as a reader of JavaScript would write it, on one line when it fits. */
export function show(value: unknown, depth = 0): string {
  if (typeof value === 'string') return depth > 0 ? JSON.stringify(value) : value;
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'function') return `[function ${value.name}]`;
  if (value === null || typeof value !== 'object') return String(value);
  const tag = Object.prototype.toString.call(value);
  if (tag.startsWith('[object Temporal') || value instanceof Date || value instanceof RegExp || value instanceof Error)
    return String(value);
  if (depth > 6) return '…';
  if (value instanceof Map) return `Map ${show([...value], depth)}`;
  if (value instanceof Set) return `Set ${show([...value], depth)}`;
  const [open, close] = Array.isArray(value) ? ['[', ']'] : ['{ ', ' }'];
  const parts = Array.isArray(value)
    ? value.slice(0, MOST).map((item) => show(item, depth + 1))
    : Object.entries(value)
        .slice(0, MOST)
        .map(([key, item]) => `${/^[\w$]+$/.test(key) ? key : JSON.stringify(key)}: ${show(item, depth + 1)}`);
  if (parts.length === 0) return open.trim() + close.trim();
  const line = open + parts.join(', ') + close;
  const indent = '  '.repeat(depth);
  if (line.length + indent.length < WIDTH && !line.includes('\n')) return line;
  return `${open.trim()}\n${parts.map((part) => `${indent}  ${part}`).join(',\n')}\n${indent}${close.trim()}`;
}

/** The issues of a refusal: those of a failed Result, of the answer of a standard schema, or a list of issues. */
function refusal(value: unknown): readonly unknown[] | undefined {
  if (Array.isArray(value)) return value.length > 0 && value.every(isIssue) ? value : undefined;
  if (typeof value !== 'object' || value === null) return undefined;
  if ('ok' in value && value.ok === false && 'error' in value) return [value.error].flat();
  return 'issues' in value && Array.isArray(value.issues) ? value.issues : undefined;
}
const isIssue = (value: unknown): value is { code: string } =>
  typeof value === 'object' && value !== null && 'path' in value && 'code' in value && typeof value.code === 'string';

/** Runs an example and gives what to show of its result; rejects when the code throws. */
export async function evaluate(code: string): Promise<Outcome> {
  const [declarations, expression] = split(code);
  const value = await run(`${declarations}\nreturn (\n${expression}\n);`);
  const issues = refusal(value);
  if (issues !== undefined) {
    const codes = [...new Set(issues.filter(isIssue).map((issue) => issue.code))];
    return { text: show(value), accepted: false, codes };
  }
  const accepted = typeof value === 'object' && value !== null && 'ok' in value && value.ok === true;
  return { text: show(value), codes: [], ...(accepted && { accepted }) };
}
