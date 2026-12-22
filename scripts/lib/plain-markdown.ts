// The Markdown of the texts a check counts words in: text, lists, tables, links and code, nothing that a reader does
// not see. Without this rule, a name counts while the page shows nothing of it: in an HTML comment, in a tag, in the
// definition of a link no text uses.
//
// Not seen: a character without a shape (scripts/check-hidden-characters.ts refuses those); text shown and beside the
// point.

/** The code of a page: its fenced blocks, without their fences, and its code spans, each on one line. */
export function codeOf(markdown: string): readonly string[] {
  return [...markdown.matchAll(CODE)].map((match) => match[2] ?? match[4] ?? '');
}

/** What the page holds that a reader does not see, or that a check cannot tell from what is seen: none is allowed. */
export function unseenIn(markdown: string): string[] {
  const text = markdown.replace(CODE, '');
  return CONSTRUCTS.filter(([, pattern]) => pattern.test(text)).map(
    ([what]) => `${what} can hold what a check counts and no reader sees: remove it`,
  );
}

// A fence closes by itself at the end of the text, as in CommonMark; a code span closes on its line.
const CODE = /^ *(`{3,}|~{3,})[^\n]*\n([\s\S]*?)(?:^ *\1[`~]*[ \t]*$|(?![\s\S]))|(`+)(?!`)([^\n]*?[^`\n])\3(?!`)/gm;

const CONSTRUCTS: readonly (readonly [string, RegExp])[] = [
  ['HTML', /<[a-z!/?]/i],
  ['an HTML entity', /&#?[a-z0-9]+;/i],
  // At the start of a line, or of what a quote or a list holds; its label may take several lines.
  ['the definition of a link', /^[ \t]*(?:(?:>|[-+*]|\d+[.)])[ \t]*)*\[(?:[^[\]\\]|\\.)+\]:/m],
];
