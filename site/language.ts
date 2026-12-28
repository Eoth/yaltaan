import type en from './languages/en.ts';

type Words<T> = T extends string ? string : { readonly [K in keyof T]: Words<T[K]> };

/** What a file of languages/ holds: the sentences of en.ts, each under the same name. */
export type Language = Words<typeof en>;
export type ToolName = keyof Language['catalogue'];
export type Family = keyof Language['families'];
/** The words of one tool; `without` compares it with the same thing written by hand. */
export interface Tool {
  readonly does: string;
  readonly example: string;
  readonly search: string;
  readonly without?: { readonly code: string; readonly flaw: string };
}

/** `Tools: {count}` with `{ count: 3 }` gives `Tools: 3`. */
export function fill(sentence: string, values: Readonly<Record<string, string | number>>): string {
  return sentence.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
}

/** The text as HTML: escaped, and what stands between two back quotes shown as code. */
export function html(text: string): string {
  const escaped = text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
  return escaped.replace(/`([^`]+)`/g, '<code>$1</code>');
}

/**
 * What a language still lacks beside the model: `catalogue.round.does is missing`, `tools.found lacks {count}`. The
 * types say it too, in an editor; the build has none.
 */
export function gaps(words: unknown, model: unknown, at = ''): string[] {
  if (typeof model === 'string') {
    if (typeof words !== 'string' || words.trim() === '') return [`${at} is missing`];
    const places = [...new Set(model.match(/\{\w+\}/g))];
    return places.filter((place) => !words.includes(place)).map((place) => `${at} lacks ${place}`);
  }
  const found = (typeof words === 'object' && words !== null ? words : {}) as Record<string, unknown>;
  const expected = model as Record<string, unknown>;
  const name = (key: string) => (at === '' ? key : `${at}.${key}`);
  const extra = Object.keys(found).filter((key) => !Object.hasOwn(expected, key));
  return [
    ...Object.keys(expected).flatMap((key) => gaps(found[key], expected[key], name(key))),
    ...extra.map((key) => `${name(key)} is unknown`),
  ];
}
