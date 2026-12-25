// What the platform gives, by the data of web-features: the status of each interface, the table of ARCHITECTURE.md §4
// made from docs/native.tsv, and the interfaces that the code of a package uses.
//
// An interface is known by its key in the compatibility data of MDN, which web-features groups into features:
// `javascript.builtins.Set.union`, `api.structuredClone`, `api.AbortSignal.any_static`.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import ts from '@typescript/typescript6';

/** Of one interface: `high`, Widely available; `low`, Newly; `false`, missing from a core browser. */
export interface Status {
  readonly baseline: 'high' | 'low' | false;
  readonly baseline_low_date?: string;
  readonly baseline_high_date?: string;
}

export interface Platform {
  readonly version: string;
  readonly statuses: ReadonlyMap<string, Status>;
}

/** The data of web-features, as installed. */
export function readPlatform(): Platform {
  const require = createRequire(import.meta.url);
  const folder = path.dirname(require.resolve('web-features/data.json'));
  const read = (file: string): unknown => JSON.parse(readFileSync(path.join(folder, file), 'utf8'));
  const { version } = read('package.json') as { readonly version: string };
  const { features } = read('data.json') as {
    readonly features: Record<string, { readonly status?: { readonly by_compat_key?: Record<string, Status> } }>;
  };
  const statuses = Object.values(features).flatMap(({ status }) => Object.entries(status?.by_compat_key ?? {}));
  return { version, statuses: new Map(statuses) };
}

/** The months an interface is Newly available before it is Widely so (web-features). */
const MONTHS = 30;

function monthsAfter(date: string, months: number): string {
  const [year = 0, month = 0, day = 0] = date.split('-').map(Number);
  // Day 0 of the month after is the last of the month: 30 months after an August 31 is a February 28.
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, last))).toISOString().slice(0, 10);
}

/** What the table says of a status. */
export function describeStatus({ baseline, baseline_low_date, baseline_high_date }: Status): string {
  // A date that web-features knows only to be before another one starts with `≤`.
  if (baseline === 'high') {
    return `Widely (${baseline_high_date})`;
  }
  return baseline === 'low'
    ? `Newly; Widely on ${monthsAfter((baseline_low_date ?? '').replace('≤', ''), MONTHS)}`
    : 'Limited';
}

/** A line of docs/native.tsv. */
export interface Native {
  readonly need: string;
  /** What the platform calls it, in Markdown. */
  readonly native: string;
  readonly keys: readonly string[];
  /** The lines of Node that miss each key, among those supported: `javascript.builtins.RegExp.escape` → `22`. */
  readonly missing: ReadonlyMap<string, readonly string[]>;
  readonly library: string;
}

/** The last name of a key, as the table writes it: `union`, `AbortSignal.any`, `Intl.Segmenter`. */
function shortName(key: string): string {
  const names = key.replace(/^(?:javascript\.builtins|api)\./, '').replace(/_static$/, '');
  return names.replace(/^(?:Array|Set|Iterator|String)\.(?=[a-z])/, '');
}

/** Reads docs/native.tsv: a header, then a need a line; a key may be followed by the lines of Node that miss it. */
export function parseNatives(text: string): { readonly natives: readonly Native[]; readonly problems: string[] } {
  const natives: Native[] = [];
  const problems: string[] = [];
  const lines = text.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
  for (const line of lines.slice(1)) {
    const [need = '', native = '', keys = '', library = '', ...more] = line.split('\t');
    if (need === '' || native === '' || library === '' || more.length > 0) {
      problems.push(`docs/native.tsv: need, native, keys and library expected: ${line}`);
      continue;
    }
    const named = keys.split(' ').filter((key) => key !== '');
    const missing = new Map<string, readonly string[]>();
    const plain = named.map((entry) => {
      const [, key = entry, nodes] = /^(.*)!([\d,]+)$/.exec(entry) ?? [];
      missing.set(key, nodes?.split(',') ?? []);
      return key;
    });
    natives.push({ need, native, keys: plain, missing, library });
  }
  return { natives, problems };
}

/** The table of ARCHITECTURE.md §4, the status of each need made from those of its keys. */
export function nativeTable(natives: readonly Native[], { version, statuses }: Platform): string {
  const statusOf = ({ keys, missing }: Native): string => {
    const groups = new Map<string, string[]>();
    for (const key of keys) {
      const status = statuses.get(key);
      const absent = missing.get(key) ?? [];
      const nodes = absent.length === 0 ? '' : `; absent from Node ${absent.join(', ').replace(/, (?=\d+$)/, ' and ')}`;
      const said = `${status === undefined ? 'unknown' : describeStatus(status)}${nodes}`;
      groups.set(said, [...(groups.get(said) ?? []), `\`${shortName(key)}\``]);
    }
    return groups.size === 1
      ? [...groups.keys()][0]!
      : [...groups].map(([said, names]) => `${names.join(', ')}: ${said}`).join('. ');
  };
  return [
    `| Need | Native | Baseline, by web-features ${version} | What the library adds |`,
    '|---|---|---|---|',
    ...natives.map((native) => `| ${native.need} | ${native.native} | ${statusOf(native)} | ${native.library} |`),
  ].join('\n');
}

/** What the platform holds at a key, in the runtime that runs this. */
export function isPresent(key: string, scope: object = globalThis): boolean {
  const names = key
    .replace(/^(?:javascript\.builtins|api)\./, '')
    .replace(/_static$/, '')
    .split('.');
  const last = names.pop()!;
  const at = names.reduce<unknown>((value, name) => (value as Record<string, unknown> | undefined)?.[name], scope);
  const holds = (value: unknown): boolean => value !== null && value !== undefined && last in Object(value);
  return holds(at) || holds((at as { readonly prototype?: unknown } | undefined)?.prototype);
}

/** An interface of the platform that a file uses. */
export interface Use {
  /** As the declarations of TypeScript name it: `ReadonlyArray.at`, `Intl.Segmenter`. */
  readonly name: string;
  readonly file: string;
  readonly line: number;
}

const isDeclaredByPlatform = (node: ts.Node): boolean => /\/lib\.[\w.]+\.d\.ts$/.test(node.getSourceFile().fileName);

/** The names around a declaration, and its own: `Intl`, `Segmenter`, `segment`. */
function namesOf(declaration: ts.Node): string {
  const names: string[] = [];
  for (let at = declaration; !ts.isSourceFile(at); at = at.parent) {
    const { name } = at as { readonly name?: ts.Node };
    if (name !== undefined) {
      // The declarations of TypeScript write some names between quotes: `readonly "prototype": RegExp`.
      names.unshift(ts.isStringLiteral(name) ? name.text : name.getText());
    }
  }
  return names.join('.');
}

/** The type of the property that `Symbol.iterator` or `Symbol.asyncIterator` names: no string names it. */
const keyed = (type: ts.Type, name: string): ts.Symbol | undefined =>
  type.getProperties().find(({ escapedName }) => String(escapedName).startsWith(`__@${name}@`));

/** What `for…of`, or `for await`, reads one after the other in a value of type `list`. */
function elementOf(checker: ts.TypeChecker, list: ts.Type, asynchronous = false): ts.Type | undefined {
  const held = checker.getApparentType(list);
  const indexed = checker.getIndexTypeOfType(held, ts.IndexKind.Number);
  const given = (method: ts.Symbol | undefined): ts.Type | undefined =>
    method && checker.getTypeOfSymbol(method).getCallSignatures()[0]?.getReturnType();
  const later = asynchronous ? keyed(held, 'asyncIterator') : undefined;
  if (indexed !== undefined && later === undefined) {
    return asynchronous ? checker.getAwaitedType(indexed) : indexed;
  }
  const next = given(given(later ?? keyed(held, 'iterator'))?.getProperty('next'));
  const result = next && (checker.getAwaitedType(next) ?? next);
  const steps = result?.isUnion() ? result.types : result ? [result] : [];
  // Of the two results of a step, the one that is not the end.
  const step = steps.find((one) => {
    const done = one.getProperty('done');
    return done === undefined || checker.typeToString(checker.getTypeOfSymbol(done)) !== 'true';
  });
  const value = step?.getProperty('value');
  const element = value && checker.getTypeOfSymbol(value);
  return element && asynchronous ? checker.getAwaitedType(element) : element;
}

/**
 * The type a literal written to the left of an assignment takes apart, `undefined` for any other literal: the checker
 * gives the type of a pattern only in a declaration.
 */
function assignedTo(checker: ts.TypeChecker, literal: ts.Node): ts.Type | undefined {
  const { parent } = literal;
  if (ts.isParenthesizedExpression(parent)) {
    return assignedTo(checker, parent);
  }
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    // In a pattern, `[key]: { … } = {}` gives a default: what the pattern takes apart is what the key names.
    return parent.left === literal
      ? (assignedTo(checker, parent) ?? checker.getTypeAtLocation(parent.right))
      : undefined;
  }
  if (ts.isForOfStatement(parent) && parent.initializer === literal) {
    return elementOf(checker, checker.getTypeAtLocation(parent.expression), parent.awaitModifier !== undefined);
  }
  if (ts.isArrayLiteralExpression(parent)) {
    const known = assignedTo(checker, parent);
    const list = known && checker.getNonNullableType(known);
    const place = list && checker.getPropertyOfType(list, String(parent.elements.findIndex((one) => one === literal)));
    return place ? checker.getTypeOfSymbol(place) : list && elementOf(checker, list);
  }
  if (ts.isSpreadElement(parent)) {
    // `[...[first]] = list`: the elements left, read as the list is.
    return ts.isArrayLiteralExpression(parent.parent) ? assignedTo(checker, parent.parent) : undefined;
  }
  if (ts.isPropertyAssignment(parent) && parent.initializer === literal) {
    const outer = assignedTo(checker, parent.parent);
    const one = outer && readBy(checker, outer, parent.name).find((found) => found !== undefined);
    return one && checker.getTypeOfSymbol(one);
  }
  return undefined;
}

/** What the type of `key` names in a value of type `object`: each of the names it can be. */
function namedBy(checker: ts.TypeChecker, object: ts.Type, key: ts.Expression): readonly (ts.Symbol | undefined)[] {
  const known = checker.getTypeAtLocation(key);
  // A type parameter can be what it extends; and `object?.[key]` reads an object that may not be there.
  const type = checker.getBaseConstraintOfType(known) ?? known;
  const held = checker.getApparentType(checker.getNonNullableType(object));
  return (type.isUnion() ? type.types : [type]).map((one) =>
    one.isStringLiteral() ? checker.getPropertyOfType(held, one.value) : undefined,
  );
}

/** What the name of a property in a pattern names in a value of type `object`. */
function readBy(checker: ts.TypeChecker, object: ts.Type, name: ts.Node): readonly (ts.Symbol | undefined)[] {
  if (ts.isComputedPropertyName(name)) {
    return namedBy(checker, object, name.expression);
  }
  if (!ts.isIdentifier(name) && !ts.isStringLiteral(name)) {
    return [];
  }
  // What a default stands for may be missing, and a name may be of one of the types only.
  const known = checker.getNonNullableType(object);
  return (known.isUnion() ? known.types : [known]).map((one) =>
    checker.getPropertyOfType(checker.getApparentType(one), name.text),
  );
}

/**
 * What a node names: `at` in `list.at(0)` or in `list[key](0)`, by the type of `key`, and in `const { at } = list` or
 * `({ [key]: at } = list)`.
 */
function symbolsAt(checker: ts.TypeChecker, node: ts.Node): readonly (ts.Symbol | undefined)[] {
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
    return readBy(checker, checker.getTypeAtLocation(node.parent), node.propertyName ?? node.name);
  }
  if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
    const object = assignedTo(checker, node.parent);
    return object === undefined ? [] : readBy(checker, object, node.name);
  }
  if (ts.isElementAccessExpression(node)) {
    return namedBy(checker, checker.getTypeAtLocation(node.expression), node.argumentExpression);
  }
  return [ts.isIdentifier(node) ? checker.getSymbolAtLocation(node) : undefined];
}

/** Whether a node is a type, which is gone when the code runs: what a class extends is a value, unlike the others. */
function isType(node: ts.Node): boolean {
  if (ts.isExpressionWithTypeArguments(node)) {
    return ts.isHeritageClause(node.parent) && node.parent.token === ts.SyntaxKind.ImplementsKeyword;
  }
  return ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node);
}

/** Every interface of the platform that `files` use, types left out. Throws when an import is not found. */
export function usesIn(root: string, files: readonly string[]): readonly Use[] {
  // Every library that TypeScript knows: what is newer than the target of a package is found here, and judged.
  const program = ts.createProgram(
    files.map((file) => path.join(root, file)),
    {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      lib: ['lib.esnext.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      allowImportingTsExtensions: true,
      noEmit: true,
      strict: true,
      skipLibCheck: true,
      types: [],
    },
  );
  const checker = program.getTypeChecker();
  const uses: Use[] = [];
  for (const file of files) {
    const source = program.getSourceFile(path.join(root, file))!;
    const visit = (node: ts.Node): void => {
      if (isType(node)) {
        return;
      }
      if (ts.isImportDeclaration(node) && checker.getSymbolAtLocation(node.moduleSpecifier) === undefined) {
        // What it gives would be `any`, whose uses are not seen.
        throw new Error(`${file}: ${node.moduleSpecifier.getText()} is not found: build the packages first`);
      }
      for (const symbol of symbolsAt(checker, node)) {
        const declaration = symbol?.declarations?.find(isDeclaredByPlatform);
        if (declaration !== undefined) {
          const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
          uses.push({ name: namesOf(declaration), file, line });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return uses;
}

/**
 * What has no key of its own: the fields of a record that a function of the platform gives, there when it is, and the
 * methods an iterator answers to, as old as the loops and the generators that call them.
 */
const FIELDS =
  /^(?:ArrayLike|PropertyDescriptor|Intl\.SegmentData|RegExpExecArray|Iterator\w+Result)\.\w+$|\.prototype$/;
const PROTOCOL = /^(?:Async)?Iterator\.(?:next|return|throw)$/;

/** The keys a name of the declarations of TypeScript can have. */
function keysOf(name: string): readonly string[] {
  const plain = name
    .replace(/^global\./, '')
    .replace(/^CallableFunction\b/, 'Function')
    .replace(/^IteratorObject\b/, 'Iterator')
    // Declared again on each target of events, with the events it sends.
    .replace(/^\w+(?=\.(?:add|remove)EventListener$)/, 'EventTarget')
    .replace(/^Readonly(?=(?:Array|Map|Set)\b)/, '')
    .replace(/Constructor\b/, '')
    .replace(/\[Symbol\.(\w+)\]/, '@@$1');
  return [`javascript.builtins.${plain}`, `api.${plain}`, `api.${plain}_static`];
}

/** What a package may use before it is in the baseline: Temporal, a peer of @yaltaan/temporal (ADR 0005). */
const isPeer = ({ name, file }: Use): boolean => /^Temporal\b/.test(name) && file.startsWith('packages/temporal/');

/** The uses of an interface that is not Widely available, and those the data does not know. */
export function judgeUses(uses: readonly Use[], { version, statuses }: Platform): readonly string[] {
  const found = new Map<string, string>();
  for (const use of uses) {
    if (isPeer(use) || FIELDS.test(use.name) || PROTOCOL.test(use.name) || found.has(use.name)) {
      continue;
    }
    const status = keysOf(use.name)
      .map((key) => statuses.get(key))
      .find((known) => known !== undefined);
    const at = `${use.file}:${use.line}: ${use.name}`;
    if (status === undefined) {
      found.set(use.name, `${at} is not known by web-features ${version}`);
    } else if (status.baseline !== 'high') {
      found.set(use.name, `${at} is not in the baseline: ${describeStatus(status)} (web-features ${version})`);
    }
  }
  return [...found.values()];
}
