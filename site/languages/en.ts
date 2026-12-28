// Every word of the site in English, examples included. This file is also the model of the others.
//
// To add a language: copy this file or fr.ts under the code of the language (es.ts, de.ts, pt-br.ts), translate what is
// between quotes, then run `node site/build.ts`. Nothing else to change: the build finds the file and the site offers
// the language. The names on the left of a colon stay as they are, and so does what is between braces ({count}).
// Text between two back quotes inside a sentence is shown as code. In an example, only the words may change.
export default {
  // The name of the language, written in that language.
  name: 'English',

  page: {
    title: 'Yaltaan in practice: a TypeScript standard library to try in the browser',
    description:
      'Try the {count} functions of Yaltaan, a TypeScript standard library for applications: text, numbers, collections, equality, dates, schemas, rules and forms. Change an example and see its result.',
    skip: 'Skip to content',
    parts: 'Parts of the site',
    tools: 'Tools',
    example: 'Example',
    playground: 'Playground',
    project: 'Project',
    languages: 'Languages',
  },

  tools: {
    title: '{count} everyday TypeScript tools',
    intro: 'Find a tool, open it, change its example: Yaltaan works out the result in front of you.',
    search: 'Find a tool',
    hint: 'For instance sort, round, date, equal. Enter opens the first result.',
    families: 'Families',
    family: 'Family',
    all: 'All families',
    found: 'Tools: {count}',
    foundFor: 'Tools for “{query}”: {count}',
    noneHere: 'No tool for “{query}” in this family',
    none: 'No tool for “{query}”. Try another word, or clear the search to see the families.',
    needsScript: 'The examples run in your browser: turn JavaScript on to change them.',
    open: 'Try it',
    close: 'Close',
    code: 'Example, yours to change',
    result: 'Result',
    resultOf: 'Result of {tool}:',
    accepted: 'Accepted',
    refused: 'Refused',
    failed: 'The code stopped on an error',
    without: 'Without Yaltaan',
    module: 'Import it from',
    toPlayground: 'Open in the playground',
    restore: 'Restore the example',
    link: 'Link to this tool',
  },

  // What the search leaves out: words that say nothing, and endings of words (“sorting” finds “sort”).
  search: {
    ignored: 'a an and by for from how in into is it its my of on one or that the this to what which with your',
    endings: 'ing ed es s er ers tion ations ation ly',
  },

  example: {
    title: 'A form that puts its errors in place',
    intro:
      'An entry can be refused by a field, by a rule between two fields, or by the server. Yaltaan gives these refusals one shape: a code, and the field to show it on.',
    note: 'This form opens with four errors. The answer of Yaltaan is worked out again at each key. The data is made up.',
    drawing: 'The field, the rule and the server meet in one node, which leads to the right field.',
    field: 'The field',
    rule: 'The rule',
    server: 'The server',
    rightField: 'The right field',
    oneShape: 'One shape',
    form: 'Register for a trade fair',
    name: 'Name',
    email: 'Email address',
    invoice: 'I want an invoice in the name of my company',
    company: 'Company',
    companyRequired: '(required with an invoice)',
    companyOptional: '(optional)',
    arrival: 'Arrival',
    departure: 'Departure',
    send: 'Send',
    correct: 'Correct everything',
    refuse: 'Simulate a refusal by the server',
    reset: 'Put the errors back',
    answer: 'What Yaltaan answers',
    raw: 'See the raw answer',
    code: 'See the code of this form',
    toCorrect: 'Refusals to correct: {count}',
    ready: 'All good, you can send it.',
    sent: 'Registration accepted for {name}.',
    tooShort: 'At least {minimum} characters.',
    tooLong: 'At most {maximum} characters.',
    invalidEmail: 'Write a complete address, such as name@example.com.',
    companyMissing: 'Needed to write the invoice.',
    wrongOrder: 'The departure is before the arrival.',
    alreadyRegistered: 'This address is already registered.',
  },

  playground: {
    title: 'Playground',
    intro:
      'Write JavaScript with every tool at hand. `console.log(…)` shows a result. Nothing leaves your browser, and code that runs for more than two seconds is stopped.',
    start: 'Start from an example',
    code: 'Your code',
    run: 'Run',
    restore: 'Restore the example',
    hint: 'Ctrl + Enter runs the code too. The Tab key moves to the next button.',
    result: 'Result',
    lastTool: 'The tool you have just opened',
    empty: 'Finished, with nothing to show. Add a console.log(…).',
    stopped: 'Stopped: the code had been running for too long.',
    unavailable: 'The library could not be loaded. Reload the page.',
    samples: [
      {
        name: 'First steps',
        code: `// Change a value, then press Run.
console.log(round(12.345, { digits: 2, mode: 'halfExpand' }));
console.log(slugify('My first try!'));
console.log(sortBy(['kiwi', 'apricot', 'mango'], (word) => word));`,
      },
      {
        name: 'Read data you receive',
        code: `// A schema reads what comes from outside: a safe value, or every refusal.
const order = object({
  customer: string({ minLength: 2 }),
  lines: array(object({
    item: string(),
    quantity: number({ integer: true, min: 1 }),
  })),
});

const received = {
  customer: 'Ada',
  lines: [
    { item: 'keyboard', quantity: 2 },
    { item: 'mouse', quantity: 0 },
    { item: 42, quantity: 1.5 },
  ],
};

const read = parse(order, received);
if (read.ok) console.log('Order read', read.value);
else for (const refusal of read.error) {
  console.log(formatPath(refusal.path).value, '→', refusal.code);
}`,
      },
      {
        name: 'Rules between fields',
        code: `// At least one way to reach the person; an address that is complete or absent.
const rules = [
  atLeast(1, [['phone'], ['email']]),
  allOrNone([['street'], ['city']]),
];

const contact = { phone: '', email: '', street: '3 Lilac Road', city: '' };

for (const refusal of checkRules(rules, contact)) {
  console.log(refusal.path.join('.'), '→', refusal.code);
}`,
      },
      {
        name: 'Change a value and keep the original',
        code: `// set returns a copy; what has not changed is shared.
const basket = {
  customer: { name: 'Ada' },
  lines: [{ price: 10 }, { price: 25 }],
};

const path = parsePath('lines[1].price').value;
const after = set(basket, path, 19).value;

console.log('before', get(basket, path).value);
console.log('after', get(after, path).value);
console.log('customer shared?', after.customer === basket.customer);

// And nothing goes through a dangerous path
console.log(set(basket, ['__proto__', 'admin'], true));`,
      },
      {
        name: 'Sort, page and hide a secret',
        code: `const accounts = [
  { name: 'Grace', visits: 12, access: { key: 'abc' } },
  { name: 'Ada', visits: undefined, access: { key: 'def' } },
  { name: 'Linus', visits: 3, access: { key: 'ghi' } },
];

// Missing values go last
console.log(sortBy(accounts, { key: (a) => a.visits }).map((a) => a.name));

// A mask reaches nested objects
console.log(accounts.map((a) => redact(a, { access: { key: true } })));

console.log(paginate(accounts, { pageIndex: 0, pageSize: 2 }));`,
      },
      {
        name: 'Periods of dates',
        code: `const read = (text) => parsePlainDate(text, { format: 'dd/MM/yyyy' }).value;
const between = (a, b) => interval(read(a), read(b)).value;

const holidays = [
  between('01/07/2026', '15/07/2026'),
  between('10/07/2026', '20/07/2026'),
  between('01/08/2026', '08/08/2026'),
];

for (const { start, end } of mergeAll(holidays).value) {
  console.log(String(start), '→', String(end));
}

console.log('overlap?', overlaps(holidays[0], holidays[1]));
console.log(interval(read('15/07/2026'), read('01/07/2026')));`,
      },
    ],
  },

  project: {
    title: 'Use Yaltaan in your project',
    intro:
      'Version {version} is on npm. Every tool shown here is stable: the way it is called will not change without a new major version.',
    install: 'Install',
    installNote: 'Take only the packages you need. The others are installed the same way.',
    dependencies: 'Outside libraries to install',
    size: 'Weight of all the tools, compressed; an application only ships the ones it calls',
    license: 'License',
    packages: 'The packages',
    core: 'Text, numbers, collections, objects, differences, waiting, kept answers, values that work themselves out again.',
    temporal: 'Dates: strict reading, periods, business days.',
    schema: 'Check what comes from outside.',
    rules: 'The rules between several fields.',
    formPackage: 'A complete form, with no display imposed.',
    angular: 'The bridge to the forms of Angular. It cannot be tried on this site.',
    react: 'The bridge to React. It cannot be tried on this site.',
    vue: 'The bridge to Vue. It cannot be tried on this site.',
    choose: 'Is it the right choice?',
    chooseFor:
      'Yes, if your project keeps rewriting the same utilities, checks data and forms, and wants the same shape of error everywhere.',
    chooseAgainst:
      'No, if you need a single function that the browser already has, translated messages ready to show, or a library with years of use behind it: this one is new.',
    chooseMore: 'When to choose Yaltaan, and when to choose something else',
    limits: 'What Yaltaan does not do',
    limitsText:
      'No translation, no time zone data, no cryptography: the browser or the application already takes care of them.',
    links: 'Links',
    guide: 'The guide',
    source: 'The source code on GitHub',
    npm: 'The packages on npm',
  },

  // Where the guide is written in this language; the English one for a language without a guide.
  guide: 'https://github.com/Eoth/yaltaan/blob/main/docs/guide/en/README.md',
  choose: 'https://github.com/Eoth/yaltaan/blob/main/docs/guide/en/choose.md',

  // What each error code means. Yaltaan gives the code, the application (here, this site) gives the words.
  codes: {
    'number.syntax': 'this is not a well written number',
    'number.inexact': 'the conversion would lose digits',
    'number.out_of_range': 'this number is too large',
    'number.not_integer': 'this is not a whole number',
    'json.syntax': 'this text is not valid JSON',
    'json.too_long': 'this text is too long',
    'url.invalid_segment': 'this piece would change the address',
    'url.empty_path': 'the address is empty',
    'url.too_long': 'the address is too long',
    'collection.duplicate_key': 'two items have the same key',
    'path.forbidden_segment': 'this path is dangerous',
    'temporal.invalid_date': 'this date or time does not exist',
    'temporal.format_mismatch': 'the text does not follow the format',
    'temporal.invalid_format': 'the format asked for is badly written',
    'temporal.inverted_interval': 'the end is before the start',
    'temporal.nonexistent_time': 'the clock change skips this time',
    'temporal.ambiguous_time': 'this time exists twice on that day',
    'schema.invalid_type': 'this is not the right type of data',
    'schema.invalid_value': 'this value is not in the list',
    'schema.missing': 'a field is missing',
    'schema.too_short': 'it is too short',
    'schema.too_long': 'it is too long',
    'schema.too_small': 'it is too small',
    'schema.too_large': 'it is too large',
    'schema.not_integer': 'this is not a whole number',
    'schema.invalid_format': 'the format is not the right one',
    'schema.refinement': 'this value does not meet the condition',
    'schema.no_match': 'none of the expected shapes fits',
    'rules.required_if': 'this field becomes required',
    'rules.all_or_none': 'fill in everything, or nothing',
    'rules.at_least': 'more are needed',
    'rules.at_most': 'there are too many',
    'rules.exactly': 'the number is not the right one',
    'rules.aggregate': 'the total is not the right one',
    'rules.mutually_exclusive': 'only one at a time',
    'rules.unique': 'there is a duplicate',
    'rules.ordered': 'the order is not respected',
    'app.taken': 'this address is already taken',
    'app.no_main_contact': 'no main contact',
  },

  families: {
    strings: { name: 'Text', about: 'Count, cut and clean a text the way a reader sees it.' },
    numbers: { name: 'Numbers', about: 'Read, bound, compare and round without surprises.' },
    collections: { name: 'Collections', about: 'Sort, group, remove duplicates and compare lists.' },
    equality: {
      name: 'Equality and differences',
      about: 'Compare two values, see what changed, apply it again or undo it.',
    },
    objects: { name: 'Objects', about: 'Read and change an object without damaging the original.' },
    paths: { name: 'Paths', about: 'Point at one precise place in some data.' },
    dates: {
      name: 'Dates',
      about:
        'Read a date, count in business days, compare periods. Here, `day(…)` and `period(…, …)` are two shortcuts of this page.',
    },
    results: { name: 'Results and errors', about: 'The common shape that all the other functions return.' },
    schemas: { name: 'Schemas', about: 'Describe the data you expect, then check the data that comes in.' },
    rules: { name: 'Rules', about: 'What must be true between several fields.' },
    forms: {
      name: 'Forms',
      about:
        'Follow what is typed, with no display imposed. Bridges to Angular, React and Vue exist too, but cannot be tried on this page.',
    },
    reactive: { name: 'Reactive values', about: 'Values that work themselves out again when another one changes.' },
    async: { name: 'Waiting and memory', about: 'Wait, try again, avoid needless calls, keep an answer.' },
  },

  // For each tool: what it does, an example, the words that find it, and what the same thing gives without Yaltaan.
  catalogue: {
    // Text
    graphemeLength: {
      does: 'Counts the characters the eye sees.',
      example: `graphemeLength('Hello 👍🏽')`,
      search: 'length size characters letters emoji count',
      without: { code: `'Hello 👍🏽'.length`, flaw: 'A single emoji counts for 4.' },
    },
    truncate: {
      does: 'Cuts a text without breaking an emoji or an accent.',
      example: `truncate('Hello 👍🏽 see you soon!', { maxGraphemes: 8 })`,
      search: 'cut shorten truncate limit summary ellipsis',
      without: { code: `'Hello 👍🏽 see you soon!'.slice(0, 7) + '…'`, flaw: 'The emoji is cut into pieces.' },
    },
    slugify: {
      does: 'Turns a title into a page address.',
      example: `slugify('Crème brûlée: 2 eggs')`,
      search: 'url address link slug title accents',
      without: {
        code: `'Crème brûlée'.toLowerCase().replace(/[^a-z]+/g, '-')`,
        flaw: 'The accented letters disappear.',
      },
    },
    normalizeWhitespace: {
      does: 'Collapses spaces and line breaks.',
      example: `normalizeWhitespace('  John \\t\\n Smith ')`,
      search: 'spaces blanks trim clean line break whitespace',
    },
    findHidden: {
      does: 'Finds invisible or misleading characters.',
      example: `[...findHidden('admin\\u200B')]`,
      search: 'invisible hidden security unicode spy detect find',
      without: {
        code: `'admin\\u200B' === 'admin'`,
        flaw: 'Both look the same, and nothing says why they differ.',
      },
    },
    parseJson: {
      does: 'Reads a JSON text, or says that it is broken or too long.',
      example: `parseJson('{ "name": "Ada", ')`,
      search: 'json read parse text convert broken',
      without: { code: `JSON.parse('{ "name": "Ada", ')`, flaw: 'The program stops on an exception.' },
    },
    urlPath: {
      does: 'Builds the path of an address, without a piece being able to divert it.',
      example: `urlPath(['api', 'files', 'summer 2026/photo', 'view'])`,
      search: 'url address path request encode build server',
      without: {
        code: `'/api/files/' + 'summer 2026/photo' + '/view'`,
        flaw: 'The slash of the name adds a step to the address.',
      },
    },

    // Numbers
    parseNumber: {
      does: 'Converts a text into a number, or says where it is badly written.',
      example: `parseNumber('1,234.50', { decimal: '.', grouping: ',' })`,
      search: 'convert text number price amount comma decimal read parseFloat',
      without: { code: `parseFloat('1,234.50')`, flaw: 'Reading stops at the comma, without a warning.' },
    },
    round: {
      does: 'Rounds by the rule you choose.',
      example: `round(1.005, { digits: 2, mode: 'halfExpand' })`,
      search: 'round rounding cent decimal price math',
      without: { code: `Math.round(1.005 * 100) / 100`, flaw: 'The half cent is lost.' },
    },
    clamp: {
      does: 'Brings a number back between two bounds.',
      example: `clamp(12, { min: 0, max: 10 })`,
      search: 'limit bound minimum maximum min max',
    },
    inRange: {
      does: 'Says whether a number is between two bounds.',
      example: `inRange(10, { min: 0, max: 10, exclusive: 'max' })`,
      search: 'range between bound check interval',
    },
    approxEqual: {
      does: 'Compares two numbers within a tolerance.',
      example: `approxEqual(0.1 + 0.2, 0.3, { relative: 1e-9 })`,
      search: 'compare equal almost floating point 0.1',
      without: { code: `0.1 + 0.2 === 0.3`, flaw: 'The computer finds 0.30000000000000004.' },
    },
    bigIntToNumber: {
      does: 'Converts a very large whole number, or refuses if a digit would be lost.',
      example: `bigIntToNumber(9007199254740993n)`,
      search: 'convert bigint large integer',
      without: { code: `Number(9007199254740993n)`, flaw: 'The last digit changes, without a warning.' },
    },
    numberToBigInt: {
      does: 'Converts a whole number to the format of very large ones.',
      example: `numberToBigInt(2 ** 60)`,
      search: 'convert bigint large integer',
    },

    // Collections
    sortBy: {
      does: 'Sorts by one or more criteria, missing values last.',
      example: `sortBy([{ name: 'Lin', age: 30 }, { name: 'Zoe' }, { name: 'Ada', age: 26 }], (p) => p.age)`,
      search: 'sort order rank orderBy list array collection',
      without: { code: `[10, 9, 1].sort()`, flaw: 'The built-in sort orders numbers as if they were words.' },
    },
    partition: {
      does: 'Splits a list in two: yes and no.',
      example: `partition([1, 2, 3, 4, 5], (n) => n % 2 === 0)`,
      search: 'split divide separate filter two groups',
    },
    indexBy: {
      does: 'Files each item under its key, and reports a duplicate.',
      example: `indexBy([{ id: 1 }, { id: 2 }, { id: 1 }], (x) => x.id)`,
      search: 'index dictionary map key duplicate keyBy find lookup',
    },
    countBy: {
      does: 'Counts the items of each kind.',
      example: `countBy(['apple', 'apricot', 'kiwi'], (word) => word[0])`,
      search: 'count group number statistics groupBy',
    },
    uniqueBy: {
      does: 'Removes duplicates.',
      example: `uniqueBy([{ city: 'Lille' }, { city: 'Accra' }, { city: 'Lille' }], (x) => x.city)`,
      search: 'duplicates unique distinct uniq dedupe',
      without: {
        code: `[...new Set([{ city: 'Lille' }, { city: 'Lille' }])].length`,
        flaw: 'Two identical objects count as different.',
      },
    },
    intersectionBy: {
      does: 'Keeps what is also in another list.',
      example: `intersectionBy([{ id: 1 }, { id: 2 }], [{ id: 2 }], (x) => x.id)`,
      search: 'common intersection compare lists both',
    },
    differenceBy: {
      does: 'Keeps what is not in another list.',
      example: `differenceBy([{ id: 1 }, { id: 2 }], [{ id: 2 }], (x) => x.id)`,
      search: 'difference absent missing compare lists exclude',
    },
    minBy: {
      does: 'Finds the smallest item.',
      example: `minBy([{ price: 30 }, { price: 12 }, { price: 25 }], (x) => x.price)`,
      search: 'minimum smallest cheapest lowest',
    },
    maxBy: {
      does: 'Finds the largest item.',
      example: `maxBy([{ price: 30 }, { price: 12 }, { price: 25 }], (x) => x.price)`,
      search: 'maximum largest most expensive highest',
    },
    topK: {
      does: 'Gives the first items of a ranking without sorting everything.',
      example: `topK([5, 1, 4, 2, 3], 2, (a, b) => b - a)`,
      search: 'best first ranking top sort',
    },
    paginate: {
      does: 'Splits a list into pages.',
      example: `paginate(['a', 'b', 'c', 'd', 'e'], { pageIndex: 1, pageSize: 2 })`,
      search: 'page pagination split navigation',
    },
    chunks: {
      does: 'Cuts a list into small groups.',
      example: `[...chunks([1, 2, 3, 4, 5], 2)]`,
      search: 'pieces packets groups batches split list',
    },
    windows: {
      does: 'Gives each item with its neighbours.',
      example: `[...windows([12, 15, 11, 18], 2)]`,
      search: 'neighbours sliding sequence consecutive average',
    },
    zip: {
      does: 'Pairs two lists, item by item.',
      example: `[...zip([['Monday', 'Tuesday'], [12, 15]])]`,
      search: 'pair combine together lists associate',
    },
    mapConcurrent: {
      does: 'Handles a list of slow calls, a few at a time, and keeps the order.',
      example: `Array.fromAsync(mapConcurrent([3, 1, 2], async (n) => {
  await delay(n * 10);
  return 'answer ' + n;
}, { concurrency: 2 }))`,
      search: 'parallel simultaneous limit calls asynchronous wait download',
    },

    // Equality and differences
    equal: {
      does: 'Compares objects, lists and dates in depth.',
      example: `equal({ tags: ['a'], on: new Date(0) }, { on: new Date(0), tags: ['a'] })`,
      search: 'equal equality compare same identical isEqual deep difference',
      without: { code: `({ a: 1 }) === ({ a: 1 })`, flaw: 'Two objects with the same content are never equal.' },
    },
    diff: {
      does: 'Lists the changes between two values.',
      example: `diff({ name: 'Ada', age: 36 }, { name: 'Ada', age: 37 })`,
      search: 'difference compare change modified history version audit',
    },
    apply: {
      does: 'Applies changes to a copy.',
      example: `apply({ name: 'Ada', age: 36 }, [{ op: 'replace', path: ['age'], value: 37 }])`,
      search: 'apply change modify replay patch',
    },
    invert: {
      does: 'Reverses changes, to undo them.',
      example: `const before = { stock: 4 }, after = { stock: 3 };
const back = invert(diff(before, after, { reversible: true })).value;
apply(after, back)`,
      search: 'undo back reverse cancel restore',
    },
    toJsonPatch: {
      does: 'Writes changes in the standard JSON Patch format.',
      example: `const before = { tags: ['a'] };
toJsonPatch(diff(before, { tags: ['a', 'b'] }), before)`,
      search: 'json patch send server standard convert',
    },
    fromJsonPatch: {
      does: 'Reads changes received in the JSON Patch format.',
      example: `fromJsonPatch([{ op: 'add', path: '/tags/-', value: 'b' }], { tags: ['a'] })`,
      search: 'json patch receive server standard read',
    },

    // Objects
    get: {
      does: 'Reads a value deep in an object, or says what is missing.',
      example: `get({ lines: [{ quantity: 2 }] }, ['lines', 0, 'quantity'])`,
      search: 'read access get value deep',
      without: { code: `({ lines: [] }).lines[0]?.quantity`, flaw: 'Nothing says what was missing.' },
    },
    has: {
      does: 'Says whether a place exists.',
      example: `has({ note: undefined }, ['note'])`,
      search: 'exists contains present check',
    },
    set: {
      does: 'Returns a copy with one value changed.',
      example: `set({ customer: { name: 'Ada' } }, ['customer', 'name'], 'Grace')`,
      search: 'modify change write copy immutable edit',
    },
    update: {
      does: 'Returns a copy with one value worked out again.',
      example: `update({ stock: 1 }, ['stock'], (n) => n + 1)`,
      search: 'modify update increment compute',
    },
    remove: {
      does: 'Returns a copy without that place.',
      example: `remove({ tags: ['a', 'b', 'c'] }, ['tags', 1])`,
      search: 'remove delete erase take out',
    },
    pick: {
      does: 'Keeps only some fields.',
      example: `pick({ id: 1, address: { city: 'Lille', code: '59000' } }, { address: { city: true } })`,
      search: 'choose select keep fields extract',
    },
    omit: {
      does: 'Leaves some fields out.',
      example: `omit({ name: 'Ada', password: 's3cret' }, { password: true })`,
      search: 'exclude remove fields without',
    },
    redact: {
      does: 'Masks a secret before it is written to a log.',
      example: `redact({ card: { number: '4970 1012', end: '12/29' } }, { card: { number: true } })`,
      search: 'mask hide secret password log censor',
    },
    merge: {
      does: 'Lays settings over others, at any depth.',
      example: `merge({ retry: { count: 3, delay: 100 } }, { retry: { delay: 500 } }, { arrays: 'replace' })`,
      search: 'merge combine mix settings options configuration',
      without: {
        code: `({ ...{ retry: { count: 3, delay: 100 } }, ...{ retry: { delay: 500 } } })`,
        flaw: 'The number of attempts is gone.',
      },
    },
    defaults: {
      does: 'Fills in what is missing.',
      example: `defaults({ retry: { count: 5 } }, { retry: { count: 3, delay: 9 } })`,
      search: 'default value fill complete options settings',
    },
    mapValues: {
      does: 'Transforms each value.',
      example: `mapValues({ apples: 3, pears: 5 }, (n) => n * 2)`,
      search: 'transform values convert',
    },
    mapKeys: {
      does: 'Renames each field.',
      example: `mapKeys({ first_name: 'Ada' }, (k) => k.replace('_n', 'N'))`,
      search: 'rename keys transform fields',
    },

    // Paths
    parsePath: {
      does: 'Reads a path written as text.',
      example: `parsePath('lines[3].name')`,
      search: 'path read text',
    },
    formatPath: {
      does: 'Writes a path as text.',
      example: `formatPath(['lines', 3, 'total price'])`,
      search: 'path write show text',
    },
    checkWritablePath: {
      does: 'Refuses a dangerous path.',
      example: `checkWritablePath(['customer', '__proto__', 'admin'])`,
      search: 'security prototype danger check path',
    },

    // Dates
    parsePlainDate: {
      does: 'Reads a date in a given format, and refuses an impossible one.',
      example: `parsePlainDate('30/02/2026', { format: 'dd/MM/yyyy' })`,
      search: 'date read convert format day month year text',
      without: {
        code: `new Date(2026, 1, 30).toLocaleDateString('en-GB')`,
        flaw: '30 February becomes 2 March.',
      },
    },
    parsePlainTime: {
      does: 'Reads a time.',
      example: `parsePlainTime('18:45', { format: 'HH:mm' })`,
      search: 'time hour read convert format minute',
    },
    parsePlainDateTime: {
      does: 'Reads a date and a time.',
      example: `parsePlainDateTime('2026-12-26 18:45', { format: 'yyyy-MM-dd HH:mm' })`,
      search: 'date time read convert format',
    },
    parseZonedDateTime: {
      does: 'Reads a time in a country, and refuses one that the clock change skips.',
      example: `parseZonedDateTime('2026-03-29T02:30:00', { timeZone: 'Europe/Paris' })`,
      search: 'time zone hour summer winter daylight saving country date',
    },
    fromDate: {
      does: 'Converts an old JavaScript Date.',
      example: `fromDate(new Date(0), { timeZone: 'Africa/Lome' })`,
      search: 'convert date old javascript zone',
    },
    toDate: {
      does: 'Goes back to an old JavaScript Date.',
      example: `toDate(day('2026-12-26'), { timeZone: 'UTC' })`,
      search: 'convert date old javascript',
    },
    startOf: {
      does: 'Gives the start of the month, of the quarter…',
      example: `startOf(day('2026-12-26'), 'quarter')`,
      search: 'start first day month week quarter year date',
    },
    endOf: {
      does: 'Gives the end of the month, of the year…',
      example: `endOf(day('2026-02-10'), 'month')`,
      search: 'end last day month week year date',
    },
    isBusinessDay: {
      does: 'Says whether people work on that day.',
      example: `isBusinessDay(day('2026-12-26'), { weekend: [6, 7], holidays: [] })`,
      search: 'business working day weekend holiday date',
    },
    addBusinessDays: {
      does: 'Adds business days.',
      example: `addBusinessDays(day('2026-12-24'), { days: 5, weekend: [6, 7], holidays: [day('2026-12-25'), day('2027-01-01')] })`,
      search: 'business working days add delivery deadline holiday weekend date',
      without: {
        code: `new Date(2026, 11, 24 + 5).toLocaleDateString('en-GB')`,
        flaw: 'Christmas and the weekend are counted.',
      },
    },
    businessDaysBetween: {
      does: 'Counts the business days between two dates.',
      example: `businessDaysBetween(day('2026-12-01'), day('2027-01-01'), { weekend: [6, 7], holidays: [day('2026-12-25')] })`,
      search: 'business working days count deadline difference holiday date duration',
    },
    interval: {
      does: 'Makes a period, and refuses an end before the start.',
      example: `interval(day('2026-07-15'), day('2026-07-01'))`,
      search: 'period interval duration start end date range',
    },
    contains: {
      does: 'Says whether a date is in the period.',
      example: `contains(period('2026-07-01', '2026-07-15'), day('2026-07-14'))`,
      search: 'period contains inside date',
    },
    overlaps: {
      does: 'Says whether two periods overlap.',
      example: `overlaps(period('2026-07-01', '2026-07-15'), period('2026-07-10', '2026-07-20'))`,
      search: 'overlap conflict booking calendar period date',
    },
    intersect: {
      does: 'Gives the part in common.',
      example: `intersect(period('2026-07-01', '2026-07-15'), period('2026-07-10', '2026-07-20'))`,
      search: 'period common intersection date',
    },
    union: {
      does: 'Joins two periods.',
      example: `union(period('2026-07-01', '2026-07-15'), period('2026-07-10', '2026-07-20'))`,
      search: 'join period merge date',
    },
    mergeAll: {
      does: 'Joins a whole list of periods.',
      example: `mergeAll([period('2026-08-01', '2026-08-08'), period('2026-07-01', '2026-07-15'), period('2026-07-10', '2026-07-20')])`,
      search: 'join periods merge holidays calendar date',
    },
    gaps: {
      does: 'Finds the gaps between periods.',
      example: `gaps([period('2026-07-01', '2026-07-15'), period('2026-08-01', '2026-08-08')])`,
      search: 'gaps availability free slot period date',
    },
    emptyInterval: {
      does: 'The empty period, returned when there is nothing in common.',
      example: `intersect(period('2026-07-01', '2026-07-05'), period('2026-08-01', '2026-08-08')) === emptyInterval`,
      search: 'empty period date',
    },
    temporalCodec: {
      does: 'Lets a schema read and write a date.',
      example: `const order = object({ on: temporalCodec('PlainDate', schema) });
parse(order, { on: '2026-02-30' })`,
      search: 'date schema json read write convert validate',
    },

    // Results and errors
    ok: { does: 'A success, with its value.', example: `ok(42)`, search: 'success result ok' },
    err: { does: 'A failure, with its reason.', example: `err('empty')`, search: 'failure error result' },
    mapResult: {
      does: 'Transforms the value of a success, lets a failure through.',
      example: `mapResult(ok(2), (n) => n * 10)`,
      search: 'transform result',
    },
    unwrapOr: {
      does: 'Gives the value, or a replacement after a failure.',
      example: `unwrapOr(parseNumber('abc'), 0)`,
      search: 'replacement default value result fallback',
    },
    toStandardIssue: {
      does: 'Converts an error for other libraries.',
      example: `toStandardIssue({ code: 'app.taken', path: ['email'] }, { format: () => 'Already taken' })`,
      search: 'convert error message compatible',
    },
    fromStandardIssue: {
      does: 'Takes in the error of another library.',
      example: `fromStandardIssue({ message: 'Too short', path: ['name'] })`,
      search: 'convert error zod valibot compatible',
    },

    // Schemas
    parse: {
      does: 'Reads data with a schema: a safe value, or every refusal.',
      example: `parse(object({ name: string(), age: number() }), { name: 'Ada', age: '36' })`,
      search: 'validate validation check verify data json api zod',
      without: { code: `JSON.parse('{"name":"Ada","age":"36"}')`, flaw: 'Nothing is checked: the age is a text.' },
    },
    object: {
      does: 'An object and its fields.',
      example: `parse(object({ name: string() }), { name: 'Ada', other: 1 })`,
      search: 'object fields validate structure',
    },
    string: {
      does: 'A text, with its limits.',
      example: `parse(string({ minLength: 2 }), 'a')`,
      search: 'text validate length email pattern',
    },
    number: {
      does: 'A number, with its bounds.',
      example: `parse(number({ integer: true, max: 10 }), 11)`,
      search: 'number validate minimum maximum',
    },
    boolean: {
      does: 'True or false: a checkbox.',
      example: `parse(boolean(), 'true')`,
      search: 'checkbox true false validate',
    },
    array: {
      does: 'A list of items of the same kind.',
      example: `parse(array(number()), [1, 'a'])`,
      search: 'list array validate',
    },
    picklist: {
      does: 'One value out of a list of choices.',
      example: `parse(picklist(['EUR', 'USD']), 'GBP')`,
      search: 'choice list dropdown options enum validate',
    },
    literal: {
      does: 'A single possible value.',
      example: `parse(literal('card'), 'card')`,
      search: 'constant fixed value',
    },
    optional: {
      does: 'A field that may be left out.',
      example: `parse(object({ age: optional(number()) }), {})`,
      search: 'optional absent',
    },
    nullable: {
      does: 'A field that may be empty (null).',
      example: `parse(nullable(string()), null)`,
      search: 'null empty',
    },
    discriminatedUnion: {
      does: 'Several possible shapes, told apart by a field.',
      example: `parse(discriminatedUnion('by', [object({ by: literal('card'), number: string() }), object({ by: literal('cash') })]), { by: 'card' })`,
      search: 'variants types several shapes union',
    },
    withMessages: {
      does: 'Adds your own messages to the schema.',
      example: `withMessages(number(), (e) => 'Refused: ' + e.code)['~standard'].validate('a')`,
      search: 'messages translate errors language',
    },
    decode: {
      does: 'The other name of parse, which pairs with encode.',
      example: `decode(number(), 12)`,
      search: 'read decode validate',
    },
    encode: {
      does: 'Makes the original data again from the value read.',
      example: `const price = codec(transform(number(), (cents) => cents / 100), (euros) => euros * 100);
encode(price, 12.5)`,
      search: 'write send serialize encode reverse',
    },
    codec: {
      does: 'Describes a conversion in both directions.',
      example: `const price = codec(transform(number(), (cents) => cents / 100), (euros) => euros * 100);
decode(price, 1250)`,
      search: 'convert both ways round trip cents',
    },
    transform: {
      does: 'Converts the value once it is accepted.',
      example: `parse(transform(string(), (t) => t.trim().toUpperCase()), '  lille ')`,
      search: 'convert transform clean',
    },
    withDefault: {
      does: 'Fills in an absent field.',
      example: `parse(object({ language: withDefault(string(), 'en') }), {})`,
      search: 'default value absent fill',
    },
    'schema.refine': {
      does: 'Adds a condition of your own.',
      example: `parse(schema.refine(number(), (n) => n % 5 === 0), 12)`,
      search: 'condition custom check test',
    },
    'schema.union': {
      does: 'Accepts several kinds of values.',
      example: `parse(schema.union([string(), number()]), true)`,
      search: 'or several types union',
    },
    'schema.intersect': {
      does: 'Asks for several schemas at once.',
      example: `parse(schema.intersect([object({ name: string() }), object({ age: number() })]), { name: 'Ada', age: 36 })`,
      search: 'and combine together',
    },
    record: {
      does: 'An object whose names are not known in advance.',
      example: `parse(record(string(), number()), { apples: 3, pears: 'five' })`,
      search: 'dictionary dynamic keys object',
    },
    tuple: {
      does: 'A list of fixed length, each place with its own kind.',
      example: `parse(tuple([string(), number()]), ['Lille', '59'])`,
      search: 'fixed list couple pair',
    },
    map: {
      does: 'A Map and its entries.',
      example: `parse(map(string(), number()), new Map([['a', 1], ['b', 'two']]))`,
      search: 'dictionary map entries',
    },
    'schema.set': {
      does: 'A Set and its items.',
      example: `parse(schema.set(string()), new Set(['a', 2]))`,
      search: 'set items',
    },
    lazy: {
      does: 'A schema that contains itself.',
      example: `const folder = object({ name: string(), holds: array(lazy(() => folder)) });
parse(folder, { name: 'photos', holds: [{ name: 'summer', holds: [] }] })`,
      search: 'recursive tree folder nested categories',
    },
    extend: {
      does: 'Adds fields to a schema.',
      example: `parse(extend(object({ name: string() }), { email: string() }), { name: 'Ada' })`,
      search: 'add complete extend fields',
    },
    'schema.pick': {
      does: 'Keeps some fields of a schema.',
      example: `parse(schema.pick(object({ id: number(), name: string() }), ['name']), { name: 'Ada' })`,
      search: 'keep choose fields',
    },
    'schema.omit': {
      does: 'Leaves out some fields of a schema.',
      example: `parse(schema.omit(object({ id: number(), name: string() }), ['id']), { name: 'Ada' })`,
      search: 'remove exclude fields',
    },
    partial: {
      does: 'Makes every field optional.',
      example: `parse(partial(object({ name: string(), age: number() })), { age: 36 })`,
      search: 'optional partial change update',
    },
    deepPartial: {
      does: 'Makes everything optional, at any depth.',
      example: `parse(deepPartial(object({ customer: object({ name: string(), age: number() }) })), { customer: { age: 36 } })`,
      search: 'optional deep partial change',
    },
    versioned: {
      does: 'Reads an old version of the data and brings it up to date.',
      example: `const settings = versioned({
  1: object({ version: literal(1), night: boolean() }),
  2: object({ version: literal(2), theme: picklist(['light', 'dark']) }),
}, { 1: (old) => ({ version: 2, theme: old.night ? 'dark' : 'light' }) });
parse(settings, { version: 1, night: true })`,
      search: 'version migration old save upgrade',
    },
    refineAsync: {
      does: 'Adds a check that has to wait, such as a question to the server.',
      example: `const nickname = refineAsync(string(), async (name) => { await delay(20); return name !== 'ada'; });
parseAsync(nickname, 'ada')`,
      search: 'server asynchronous available unique check',
    },
    parseAsync: {
      does: 'Reads data with a schema that has to wait.',
      example: `const nickname = refineAsync(string(), async (name) => { await delay(20); return name !== 'ada'; });
parseAsync(nickname, 'grace')`,
      search: 'read validate asynchronous wait server',
    },

    // Rules
    checkRules: {
      does: 'Checks rules on some values.',
      example: `checkRules([ordered(['start'], ['end'])], { start: 5, end: 2 })`,
      search: 'check verify rules validate',
    },
    requiredIf: {
      does: 'A field that is required under a condition.',
      example: `requiredIf({ reads: [['country']], when: (c) => c === 'FR' }, [['siren']]).check({ country: 'FR' })`,
      search: 'required mandatory condition if',
    },
    allOrNone: {
      does: 'All filled in, or none.',
      example: `allOrNone([['street'], ['city']]).check({ street: '3 Lilac Road' })`,
      search: 'together group address complete',
    },
    atLeast: {
      does: 'At least a certain number of fields filled in.',
      example: `atLeast(1, [['phone'], ['email']]).check({})`,
      search: 'minimum at least one contact',
    },
    exactly: {
      does: 'An exact number of items.',
      example: `exactly(1, { list: ['contacts'], at: ['main'], where: (m) => m === true }).check({ contacts: [{ main: true }, { main: true }] })`,
      search: 'exactly number only one',
    },
    mutuallyExclusive: {
      does: 'Only one of the fields at a time.',
      example: `mutuallyExclusive([['discount'], ['voucher']]).check({ discount: 10, voucher: 'XMAS' })`,
      search: 'exclusive incompatible either or',
    },
    ordered: {
      does: 'One value before another.',
      example: `ordered(['arrival'], ['departure']).check({ arrival: '2027-03-12', departure: '2027-03-10' })`,
      search: 'order before after date start end',
    },
    unique: {
      does: 'No duplicate in a list.',
      example: `unique(['tags'], []).check({ tags: ['a', 'b', 'a'] })`,
      search: 'duplicate repeated unique',
    },
    each: {
      does: 'Applies rules to each item of a list.',
      example: `each(['lines'], [ordered(['min'], ['max'])]).check({ lines: [{ min: 1, max: 2 }, { min: 9, max: 3 }] })`,
      search: 'each line list repeat',
    },
    anyElement: {
      does: 'Stands for every item of a list, in a rule of your own.',
      example: `const oneMain = {
  reads: [['contacts', anyElement, 'main']],
  targets: [['contacts']],
  check: (v) => v.contacts.some((c) => c.main) ? [] : [{ code: 'app.no_main_contact', path: ['contacts'] }],
};
checkRules([oneMain], { contacts: [{ main: false }] })`,
      search: 'each item list custom',
    },
    assertDeclaredReads: {
      does: 'Checks, in your tests, that a rule of your own declares all that it reads.',
      example: `assertDeclaredReads({ reads: [['a']], targets: [], check: (v) => (v.b ? [] : []) }, { a: 1, b: 2 })`,
      search: 'test custom rule',
    },
    requiredPaths: {
      does: 'Gives the fields that are required right now.',
      example: `requiredPaths([allOrNone([['street'], ['city']])], { street: '3 Lilac Road' })`,
      search: 'required fields star mandatory',
    },
    refine: {
      does: 'Adds rules to a schema.',
      example: `refine(object({ min: number(), max: number() }), [ordered(['min'], ['max'])])['~standard'].validate({ min: 9, max: 3 })`,
      search: 'schema rules add combine',
    },
    atMost: {
      does: 'At most a certain number of fields filled in.',
      example: `atMost(1, [['phone'], ['email']]).check({ phone: '0320', email: 'ada@example.org' })`,
      search: 'maximum at most limit number',
    },
    aggregate: {
      does: 'Checks a total worked out over a whole list.',
      example: `aggregate(['shares'], { initial: 0, reduce: (total, share) => total + share, check: (total) => total === 100 }).check({ shares: [60, 30] })`,
      search: 'sum total percentage hundred list',
    },
    when: {
      does: 'Chooses the rules by the value of a field.',
      example: `when(['country'], new Map([['FR', [atLeast(1, [['siren']])]]])).check({ country: 'FR' })`,
      search: 'depending case condition choice country',
    },
    withContext: {
      does: 'Builds a rule with a piece of data of the application.',
      example: `withContext({ limit: 2 }, ({ limit }) => atMost(limit, { list: ['contacts'] })).check({ contacts: ['a', 'b', 'c'] })`,
      search: 'context parameter configuration limit',
    },
    explainRequired: {
      does: 'Says why a field is required.',
      example: `explainRequired([allOrNone([['street'], ['city']])], { street: '3 Lilac Road' })`,
      search: 'why reason explain required',
    },
    ruleCycle: {
      does: 'Finds rules that go round in circles.',
      example: `ruleCycle({ there: ordered(['a'], ['b']), back: ordered(['b'], ['a']) })`,
      search: 'loop circle cycle contradiction rules',
    },

    // Forms
    createForm: {
      does: 'Creates the form and follows its state.',
      example: `const f = createForm(group({ name: field('') }));
f.children.name.set('Ada');
({ value: f.raw.get(), changed: f.dirty.get() })`,
      search: 'form create input state changed',
    },
    field: {
      does: 'A field, with its check.',
      example: `const f = createForm(field('a', { schema: string({ minLength: 2 }) }));
f.issues.get()`,
      search: 'field input form error',
    },
    group: {
      does: 'Several fields together.',
      example: `const f = createForm(group({ name: field('Ada'), age: field(36) }));
f.submit()`,
      search: 'group fields form',
    },
    'form.array': {
      does: 'A list of fields that can grow.',
      example: `const f = createForm(form.array(field('')));
f.insert(0, 'one'); f.insert(1, 'two');
f.raw.get()`,
      search: 'list lines add form',
    },
    placeIssues: {
      does: 'Puts the answer of the server on the right field.',
      example: `const f = createForm(group({ email: field('ada@example.org') }));
placeIssues(f, [{ code: 'app.taken', path: ['email'] }]);
f.children.email.issues.get()`,
      search: 'server error answer form',
    },
    submitWithSnapshot: {
      does: 'Sends the form and remembers what left, to put the answer in the right place.',
      example: `const f = createForm(group({ name: field('Ada') }));
submitWithSnapshot(f)`,
      search: 'send submit server answer',
    },
    parseDraft: {
      does: 'Reads a saved draft before putting it back into the form.',
      example: `const f = createForm(group({ name: field('') }));
const draft = versioned({ 1: object({ version: literal(1), raw: object({ name: string() }) }) }, {});
parseDraft(f, draft, { version: 1, raw: { name: 'Ada' } })`,
      search: 'draft save resume backup restore',
    },

    // Reactive values
    createGraph: {
      does: 'Creates values linked to one another.',
      example: `const g = createGraph();
const price = g.source(10), quantity = g.source(3);
const total = g.derived([price, quantity], (p, q) => p * q);
price.set(12);
total.get()`,
      search: 'reactive signal observe compute automatic',
    },
    rewire: {
      does: 'Changes what a value depends on.',
      example: `const g = createGraph();
const a = g.source(1), b = g.source(2);
const sum = g.derived([a], (...v) => v.reduce((x, y) => x + y, 0));
rewire(sum, [a, b]);
sum.get()`,
      search: 'reactive dependencies change',
    },

    // Waiting and memory
    delay: {
      does: 'Waits for a moment.',
      example: `delay(100).then(() => 'a tenth of a second later')`,
      search: 'wait pause sleep time setTimeout',
    },
    withTimeout: {
      does: 'Gives up a wait that lasts too long.',
      example: `withTimeout(() => delay(500), 50).catch((e) => 'Gave up: ' + e.name)`,
      search: 'time limit maximum give up expire timeout',
    },
    retry: {
      does: 'Tries again after a failure, a limited number of times.',
      example: `let tries = 0;
const fragile = () => { tries += 1; if (tries < 3) throw new Error('down'); return 'worked on try ' + tries; };
retry(fragile, { attempts: 4 })`,
      search: 'retry again network failure attempt',
    },
    createLimiter: {
      does: 'Limits the number of tasks at the same time.',
      example: `const limit = createLimiter(2), log = [];
const task = (name) => limit(async () => { log.push(name + ' starts'); await delay(20); log.push(name + ' ends'); });
Promise.all(['A', 'B', 'C'].map(task)).then(() => log)`,
      search: 'queue limit simultaneous parallel tasks concurrency',
    },
    latest: {
      does: 'Keeps only the last request, and stops the ones before.',
      example: `const find = latest(async (word) => { await delay(20); return 'results for ' + word; });
const first = find('hel').catch((e) => 'stopped: ' + e.name);
Promise.all([first, find('hello')])`,
      search: 'last search cancel race typing suggestion',
    },
    dedupe: {
      does: 'Makes a single request when several ask for it at the same time.',
      example: `let calls = 0;
const load = dedupe(async (id) => { calls += 1; await delay(20); return 'record ' + id; }, (id) => id);
Promise.all([load(7), load(7), load(7)]).then((answers) => ({ answers, calls }))`,
      search: 'share request same time duplicate call',
    },
    debounce: {
      does: 'Waits until typing is over.',
      example: `const saved = [];
const save = debounce((text) => saved.push(text), 40);
for (const text of ['H', 'He', 'Hey']) save(text);
delay(100).then(() => saved)`,
      search: 'typing input wait end search automatic saving',
    },
    throttle: {
      does: 'Spaces out calls that come too often.',
      example: `const seen = [];
const follow = throttle((n) => seen.push(n), 40);
for (const n of [1, 2, 3, 4]) follow(n);
delay(100).then(() => seen)`,
      search: 'space limit frequency scroll mouse resize',
    },
    createLru: {
      does: 'Keeps a limited number of items: the least used leaves first.',
      example: `const cache = createLru({ max: 2 });
cache.set('a', 1); cache.set('b', 2); cache.get('a'); cache.set('c', 3);
[cache.get('a'), cache.get('b'), cache.get('c')]`,
      search: 'cache memory keep limit recent lru',
    },
    memo: {
      does: 'Remembers the answers of a computation.',
      example: `let runs = 0;
const square = memo((n) => { runs += 1; return n * n; }, { cache: createLru({ max: 100 }) });
({ answers: [square(12), square(12), square(12)], runs })`,
      search: 'cache remember keep slow computation memoize',
    },
    memoAsync: {
      does: 'Remembers the answers of a slow call.',
      example: `let calls = 0;
const record = memoAsync(async (id) => { calls += 1; await delay(20); return 'record ' + id; }, { max: 100 });
record(7).then(() => record(7)).then((answer) => ({ answer, calls }))`,
      search: 'cache remember server call asynchronous keep',
    },
    memoWeak: {
      does: 'Remembers a computation on an object for as long as that object exists.',
      example: `let runs = 0;
const total = memoWeak((lines) => { runs += 1; return lines.length; }), lines = ['a', 'b'];
({ answers: [total(lines), total(lines)], runs })`,
      search: 'cache object memory keep free',
    },
  },
};
