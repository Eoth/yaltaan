import assert from 'node:assert/strict';
import { test } from 'node:test';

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
  ['the definition of a link no text uses', "[unused]: https://x.org 'import { equal }'", 'the definition of a link'],
  ['the definition of a link in a quote', '> [ref]: /x "`picklist`"', 'the definition of a link'],
  ['the definition of a link in a list', '1. - [ref]: /x "`picklist`"', 'the definition of a link'],
  ['the definition of a link named by code', '[`ref`]: /x "`picklist`"', 'the definition of a link'],
  ['the destination of a link', '[doc](/`picklist`)', 'the destination of a link'],
  ['the title of a link', '[doc](/x "picklist")', 'the title of a link'],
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
