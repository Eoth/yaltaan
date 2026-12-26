// The Markdown of the texts a check counts words in: text, lists, tables, links and code, nothing that a reader does
// not see. Without this rule, a name counts while the page shows nothing of it: in an HTML comment, in a tag, in the
// definition of a link no text uses.
//
// The parser that formats these files says what is code and what is shown. Expressions of our own did, and each form
// they had not been told of let a name through: they were mended five times before the parser took their place.
//
// Not seen: a character without a shape (scripts/check-hidden-characters.ts refuses those); text shown and beside the
// point; what GitHub reads otherwise than the parser of Prettier.
import { parsers } from 'prettier/plugins/markdown';

interface MarkdownNode {
  readonly type: string;
  readonly value?: string;
  /** Of a link, beside its address. */
  readonly title?: string | null;
  /** Of a block of code: the first word after its fence, then the others. */
  readonly lang?: string | null;
  readonly meta?: string | null;
  readonly children?: readonly MarkdownNode[];
  readonly position: { readonly start: { readonly offset: number }; readonly end: { readonly offset: number } };
}

/** Every node of the page, each before those it holds. */
function nodesOf(markdown: string): readonly MarkdownNode[] {
  const walk = (node: MarkdownNode): readonly MarkdownNode[] => [node, ...(node.children ?? []).flatMap(walk)];
  return walk(parsers.markdown.parse(markdown, {} as never) as MarkdownNode);
}

/** The code of a page: its blocks, without their fences, and its code spans, in their order. */
export function codeOf(markdown: string): readonly string[] {
  return nodesOf(markdown).flatMap(({ type, value = '' }) => (type === 'code' || type === 'inlineCode' ? [value] : []));
}

/** What the page shows whole. All the rest is refused, what a later parser would add included. */
const SHOWN: ReadonlySet<string> = new Set([
  ...['root', 'heading', 'paragraph', 'blockquote', 'list', 'listItem', 'table', 'tableRow', 'tableCell'],
  ...['text', 'strong', 'emphasis', 'delete', 'break', 'thematicBreak', 'code', 'inlineCode'],
  // A reference without its definition is text; the definition is refused.
  ...['link', 'linkReference'],
]);
const NAMES: Readonly<Record<string, string>> = {
  html: 'HTML',
  // Its text shows only where the image does not.
  image: 'an image',
  definition: 'the definition of a link',
};

/** What the page holds that a reader does not see, or that a check cannot tell from what is seen: none is allowed. */
export function unseenIn(markdown: string): string[] {
  const found = nodesOf(markdown).flatMap(({ type, title, lang, meta, children = [], position }) => {
    if (!SHOWN.has(type)) {
      return [NAMES[type] ?? `a node « ${type} »`];
    }
    // Read in the source: the parser gives the character, and a space written so leaves its line empty.
    if (type === 'text' && /&#?[a-z0-9]+;/i.test(markdown.slice(position.start.offset, position.end.offset))) {
      return ['an HTML entity'];
    }
    if (type === 'link' && typeof title === 'string') {
      return ['the title of a link'];
    }
    // GitHub drops the cells past the header. A `|` of a code span opens one too, unless written `\|`.
    const [header, ...rows] = type === 'table' ? children.map((row) => row.children?.length ?? 0) : [];
    if (header !== undefined && rows.some((cells) => cells > header)) {
      return ['a row with more cells than its table'];
    }
    // Nobody reads the line that opens a block: a language, and how the examples run it (`ts angular`), in plain words.
    return type === 'code' && !/^[\w -]*$/.test(`${lang ?? ''} ${meta ?? ''}`) ? ['the line of a fence'] : [];
  });
  return [...new Set(found)].map((what) => `${what} can hold what a check counts and no reader sees: remove it`);
}
