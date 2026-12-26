import assert from 'node:assert/strict';
import { test } from 'node:test';

import { codeOf, unseenIn } from '../lib/plain-markdown.ts';

const PAGE = `# Equality

A \`Map<K, V>\` and a \`\`code \` span\`\`, with 1 < 2 && 3 > 2, a [link](https://example.org) and [a]: none hides.

| Operator | Reads |
|---|---|
| \`a \\| b\` | either |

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
    ['Map<K, V>', 'code ` span', 'a | b', "const page = '<p>&nbsp;</p>'; // [ref]: x", '<!-- shown, as code -->'],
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
  ['the title of a link', '[doc](/x "picklist")', 'the title of a link'],
  ['code on the line that opens a block', '- ~~~`picklist`', 'the line of a fence'],
  ['code after the language of a block', '~~~ts `picklist`\n~~~', 'the line of a fence'],
  ['a cell past the last column', '| a |\n|---|\n| b | `picklist` |', 'a row with more cells than its table'],
  ['a cell opened by a bar in a code span', '| a |\n|---|\n| `b || c` |', 'a row with more cells than its table'],
  ['a note no text calls', '[^1]: `picklist`', 'a node « footnoteDefinition »'],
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

// Each was drawn at random against the parser that now answers, and counted by the expressions it replaced.
for (const [name, page, code] of [
  ['a fence whose line holds backquotes is text, and the tildes after it a fence', '``` ``\n\n~~~`picklist`', ['']],
  ['the destination of a link is no code', '[doc](/`picklist`)', []],
  ['nor is an address whose parenthesis is escaped', '[doc](/a\\)`picklist`)', []],
  ['a span takes two lines', '`pick\nlist`', ['pick\nlist']],
  ['a block in a quote loses its marks', '> ```\n> picklist\n> ```', ['picklist']],
  ['a block may be indented, without a fence', 'text\n\n    picklist', ['picklist']],
] as const) {
  test(`code: ${name}`, () => {
    assert.deepEqual(codeOf(page), code);
  });
}
