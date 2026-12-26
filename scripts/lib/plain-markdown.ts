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
  const unfenced = markdown.replace(CODE, (code, fence?: string) => (fence === undefined ? code : ''));
  const text = markdown.replace(CODE, '');
  const found = CONSTRUCTS.filter(([, pattern]) => pattern.test(text)).map(([what]) => what);
  return [
    ...found,
    ...(DEFINITION.test(unfenced) ? ['the definition of a link'] : []),
    ...(DESTINATION.test(unfenced) ? ['the destination of a link'] : []),
    ...(FENCED.test(unfenced) ? ['the line of a fence'] : []),
  ].map((what) => `${what} can hold what a check counts and no reader sees: remove it`);
}

// A fence closes by itself at the end of the text, as in CommonMark; a code span closes on its line.
const CODE =
  /^ *(`{3,}|~{3,})[^\n]*\n([\s\S]*?)(?:^ *\1[`~]*[ \t]*$|(?![\s\S]))|(?<!`)(`+)(?!`)([^\n]*?[^`\n])\3(?!`)/gm;

const CONSTRUCTS: readonly (readonly [string, RegExp])[] = [
  ['HTML', /<[a-z!/?]/i],
  ['an HTML entity', /&#?[a-z0-9]+;/i],
  // Its text shows only where the image does not.
  ['an image', /!\[/],
  // All that follows the address, up to the end of the link. An address writes the parenthesis it holds `%28`, and has
  // no backslash: `\)` would not end it.
  ['the title of a link', /\]\((?![^\s()<\\]*\))/],
];

// Where a link leads: what is between backquotes there is no code.
const DESTINATION = /\]\([^()`]*`/;

// What follows the tildes that open a block names its language: nobody reads it, and no code starts there.
const FENCED = /~~~[^\n]*`/;

// At the start of a line, or of what a quote or a list holds; its label may take several lines. It is looked for with
// the code spans in place: a definition is read before them, and one in its label or its title makes no code.
const DEFINITION = /^[ \t]*(?:(?:>|[-+*]|\d+[.)])[ \t]*)*\[(?:[^[\]\\]|\\.)+\]:/m;
