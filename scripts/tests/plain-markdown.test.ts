import assert from 'node:assert/strict';
import { test } from 'node:test';

import fc from 'fast-check';
import { parsers } from 'prettier/plugins/markdown';

import { codeOf, unseenIn } from '../lib/plain-markdown.ts';

const PAGE = `# Equality

A \`Map<K, V>\` and a \`\`code \` span\`\`, with 1 < 2 && 3 > 2, a [link](https://example.org) and [a]: none hides.

- item

  \`\`\`ts
  const page = '<p>&nbsp;</p>'; // [ref]: x
  \`\`\`

~~~html
<!-- shown, as code -->
~~~
`;

test('a page of text, tables, links and code hides nothing, whatever its code holds', () => {
  assert.deepEqual(unseenIn(PAGE), []);
  assert.deepEqual(
    codeOf(PAGE).map((code) => code.trim()),
    ['Map<K, V>', 'code ` span', "const page = '<p>&nbsp;</p>'; // [ref]: x", '<!-- shown, as code -->'],
  );
});

for (const [name, hidden, what] of [
  ['a comment', "<!-- import { equal } from 'x' -->", 'HTML'],
  ['a tag, its attribute', '<br title="import">', 'HTML'],
  ['a closing tag', '</details>', 'HTML'],
  ['a processing instruction', '<?import?>', 'HTML'],
  ['a comment after an unclosed backtick', 'a ` alone\n<!-- ` -->', 'HTML'],
  ['a space written as an entity', '- **Done when**: &nbsp;', 'an HTML entity'],
  ['a character written by its number', '&#8203;', 'an HTML entity'],
  ['the text of an image', '![`picklist`](/x.png)', 'an image'],
  ['the definition of a link no text uses', "[unused]: https://x.org 'import { equal }'", 'the definition of a link'],
  ['the definition of a link in a quote', '> [ref]: /x "`picklist`"', 'the definition of a link'],
  ['the definition of a link in a list', '1. - [ref]: /x "`picklist`"', 'the definition of a link'],
  ['the definition of a link named by code', '[`ref`]: /x "`picklist`"', 'the definition of a link'],
  ['the destination of a link', '[doc](/`picklist`)', 'the destination of a link'],
  ['an address whose parenthesis is escaped', '[doc](/a\\)`picklist`)', 'the title of a link'],
  ['the title of a link', '[doc](/x "picklist")', 'the title of a link'],
  ['code on the line that opens a block', '- ~~~`picklist`', 'the line of a fence'],
  ['a title that holds a parenthesis', '[doc](/x "(see) `picklist`")', 'the title of a link'],
  ['a title on the next line', "[doc](/x\n'picklist')", 'the title of a link'],
  ['a title between parentheses', '[doc](/x (picklist))', 'the title of a link'],
  ['the definition of a link over two lines', '[re\nf]: /x "`picklist`"', 'the definition of a link'],
] as const) {
  test(`${name} is refused`, () => {
    assert.deepEqual(unseenIn(`${PAGE}\n${hidden}\n`), [
      `${what} can hold what a check counts and no reader sees: remove it`,
    ]);
  });
}

/** What a node of the parser of Prettier shows: the text and the code under it. */
interface Shown {
  readonly type: string;
  readonly value?: string;
  readonly children?: readonly Shown[];
}
const shownIn = ({ type, value = '', children = [] }: Shown): string =>
  type === 'html' ? '' : [value, ...children.map(shownIn)].join('\n');

const timesIn = (text: string): number => text.split('picklist').length - 1;

test('what counts as code is shown, by the parser of Prettier, in any text where nothing is refused', async () => {
  const pieces = ['`picklist`', 'picklist', '`', '``', '```', '~~~', '[', ']', '(', ')', '](', '<', '>', '!', '\\'];
  const others = ['"', "'", '*', ':', '/a', ' ', '\n', '\n\n', '    ', '- ', '1. ', '> '];
  const text = fc.array(fc.constantFrom(...pieces, ...others), { maxLength: 12 }).map((drawn) => drawn.join(''));
  let judged = 0;
  await fc.assert(
    fc.asyncProperty(text, async (page) => {
      const counted = timesIn(codeOf(page).join('\n'));
      if (counted === 0 || unseenIn(page).length > 0) {
        return;
      }
      judged += 1;
      const root = (await parsers.markdown.parse(page, {} as never)) as Shown;
      assert.ok(timesIn(shownIn(root)) >= counted, JSON.stringify(page));
    }),
    { numRuns: 5000 },
  );
  assert.ok(judged > 200, `${judged} texts judged`);
});
