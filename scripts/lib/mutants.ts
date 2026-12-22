// The faults a mutation run plants, one at a time: each a small change of the code that runs, read from its syntax
// tree, so that every one of them parses. What each operator changes, and what it leaves alone, is the table of
// scripts/tests/mutants.test.ts.
//
// The set is small on purpose: a fault that another one of the same place already shows is not planted (`!==` for
// `===` beside both of its forced answers), since each one costs a run of the tests.
//
// Left alone: types, which do not run; what an error thrown says, whose class is judged and whose text is not; names
// (of imports, of properties); regular expressions, whose faults need a reader of their syntax; `break` and
// `continue`, which mostly save work.
import ts from '@typescript/typescript6';

/** One fault: what is written from `start` to `end` in the file becomes `replacement`. */
export interface Mutant {
  readonly start: number;
  readonly end: number;
  readonly original: string;
  readonly replacement: string;
  readonly operator: string;
  /** Where it starts, both from 1. */
  readonly line: number;
  readonly column: number;
  /** The code of the lines it is on, what it changes between `«` and `»`, each run of spaces made one. */
  readonly marked: string;
  /** The named functions around it, `outer.inner`; empty at the top of the module. */
  readonly within: string;
}

const { SyntaxKind } = ts;

/** What an operator between two values becomes. */
const SWAPPED = new Map<ts.SyntaxKind, string>([
  [SyntaxKind.PlusToken, '-'],
  [SyntaxKind.MinusToken, '+'],
  [SyntaxKind.AsteriskToken, '/'],
  [SyntaxKind.SlashToken, '*'],
  [SyntaxKind.PercentToken, '*'],
  [SyntaxKind.AsteriskAsteriskToken, '*'],
  [SyntaxKind.AmpersandToken, '|'],
  [SyntaxKind.BarToken, '&'],
  [SyntaxKind.CaretToken, '&'],
  [SyntaxKind.LessThanLessThanToken, '>>'],
  [SyntaxKind.GreaterThanGreaterThanToken, '<<'],
  [SyntaxKind.GreaterThanGreaterThanGreaterThanToken, '<<'],
  [SyntaxKind.PlusEqualsToken, '-='],
  [SyntaxKind.MinusEqualsToken, '+='],
  [SyntaxKind.AsteriskEqualsToken, '/='],
  [SyntaxKind.SlashEqualsToken, '*='],
  [SyntaxKind.PercentEqualsToken, '*='],
  [SyntaxKind.AmpersandEqualsToken, '|='],
  [SyntaxKind.BarEqualsToken, '&='],
  [SyntaxKind.CaretEqualsToken, '&='],
  [SyntaxKind.AsteriskAsteriskEqualsToken, '*='],
  [SyntaxKind.LessThanLessThanEqualsToken, '>>='],
  [SyntaxKind.GreaterThanGreaterThanEqualsToken, '<<='],
  [SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken, '<<='],
  [SyntaxKind.AmpersandAmpersandEqualsToken, '='],
  [SyntaxKind.BarBarEqualsToken, '='],
  [SyntaxKind.QuestionQuestionEqualsToken, '='],
]);

/** The bound of a comparison, taken in or left out. */
const BOUNDS = new Map<ts.SyntaxKind, string>([
  [SyntaxKind.LessThanToken, '<='],
  [SyntaxKind.LessThanEqualsToken, '<'],
  [SyntaxKind.GreaterThanToken, '>='],
  [SyntaxKind.GreaterThanEqualsToken, '>'],
]);

const ANSWERS = new Set<ts.SyntaxKind>([
  ...BOUNDS.keys(),
  SyntaxKind.EqualsEqualsToken,
  SyntaxKind.EqualsEqualsEqualsToken,
  SyntaxKind.ExclamationEqualsToken,
  SyntaxKind.ExclamationEqualsEqualsToken,
  SyntaxKind.InKeyword,
  SyntaxKind.InstanceOfKeyword,
]);

const LOGICAL = new Set<ts.SyntaxKind>([
  SyntaxKind.AmpersandAmpersandToken,
  SyntaxKind.BarBarToken,
  SyntaxKind.QuestionQuestionToken,
]);

function bare(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ? bare(node.expression) : node;
}

/** Whether an expression answers a question whatever is around it: a comparison, a negation, several of them. */
function answers(node: ts.Expression): boolean {
  const inner = bare(node);
  if (ts.isBinaryExpression(inner)) {
    const { kind } = inner.operatorToken;
    return ANSWERS.has(kind) || (LOGICAL.has(kind) && answers(inner.left));
  }
  return ts.isPrefixUnaryExpression(inner) && inner.operator === SyntaxKind.ExclamationToken;
}

function nameOf(node: ts.Node): string | undefined {
  if (
    (ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isClassLike(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isAccessor(node)) &&
    node.name !== undefined
  ) {
    return node.name.getText();
  }
  if (ts.isConstructorDeclaration(node)) {
    return 'constructor';
  }
  if (
    (ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) &&
    node.initializer !== undefined &&
    ts.isFunctionLike(node.initializer)
  ) {
    return node.name.getText();
  }
  return undefined;
}

/** Every fault of `source`, in the order of the file. */
export function mutantsOf(source: string): readonly Mutant[] {
  const file = ts.createSourceFile('module.ts', source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS);
  const found = new Map<string, Mutant>();
  const names: string[] = [];
  const asked = new Set<ts.Node>();

  function plant(start: number, end: number, replacement: string, operator: string): void {
    const original = source.slice(start, end);
    const key = `${start} ${end} ${replacement}`;
    if (original === replacement || found.has(key)) {
      return;
    }
    const { line, character } = file.getLineAndCharacterOfPosition(start);
    const before = source.slice(start - character, start);
    const after = source.slice(end).split('\n', 1)[0] ?? '';
    found.set(key, {
      start,
      end,
      original,
      replacement,
      operator,
      line: line + 1,
      column: character + 1,
      marked: `${before}«${original}»${after}`.replaceAll(/\s+/g, ' ').trim(),
      within: names.join('.'),
    });
  }
  const replace = (node: ts.Node, replacement: string, operator: string): void => {
    plant(node.getStart(file), node.end, replacement, operator);
  };

  /** Forces the answer of a question: each of its parts, and the whole where no part can. */
  function force(question: ts.Expression): void {
    const node = bare(question);
    asked.add(node);
    if (ts.isPrefixUnaryExpression(node) && node.operator === SyntaxKind.ExclamationToken) {
      force(node.operand);
    } else if (ts.isBinaryExpression(node) && LOGICAL.has(node.operatorToken.kind)) {
      force(node.left);
      force(node.right);
      if (node.operatorToken.kind === SyntaxKind.AmpersandAmpersandToken) {
        replace(node, 'true', 'condition');
      } else {
        replace(node, 'false', 'condition');
      }
    } else if (node.kind !== SyntaxKind.TrueKeyword && node.kind !== SyntaxKind.FalseKeyword) {
      replace(node, 'true', 'condition');
      replace(node, 'false', 'condition');
    }
  }

  function empty(statements: ts.NodeArray<ts.Statement>, operator: string): void {
    const [first] = statements;
    const last = statements.at(-1);
    if (first !== undefined && last !== undefined) {
      plant(first.getStart(file), last.end, '', operator);
    }
    for (const statement of statements) {
      if (ts.isExpressionStatement(statement)) {
        replace(statement, '', 'statement');
      }
    }
  }

  function binary(node: ts.BinaryExpression): void {
    const { kind } = node.operatorToken;
    const swapped = SWAPPED.get(kind);
    const bound = BOUNDS.get(kind);
    if (swapped !== undefined) {
      replace(node.operatorToken, swapped, 'arithmetic');
    }
    if (bound !== undefined) {
      replace(node.operatorToken, bound, 'bound');
    }
    if (asked.has(node)) {
      return;
    }
    if (answers(node)) {
      force(node);
    } else if (LOGICAL.has(kind)) {
      replace(node, node.left.getText(file), 'either');
      replace(node, node.right.getText(file), 'either');
    }
  }

  function literal(node: ts.Node): boolean {
    if (ts.isNumericLiteral(node)) {
      replace(node, String(Number(node.text) + 1), 'number');
    } else if (ts.isBigIntLiteral(node)) {
      replace(node, `${String(BigInt(node.text.slice(0, -1)) + 1n)}n`, 'number');
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      replace(node, node.text === '' ? "'mutant'" : "''", 'string');
    } else if (node.kind === SyntaxKind.TrueKeyword) {
      replace(node, 'false', 'boolean');
    } else if (node.kind === SyntaxKind.FalseKeyword) {
      replace(node, 'true', 'boolean');
    } else {
      return false;
    }
    return true;
  }

  function visit(node: ts.Node): void {
    if (
      ts.isTypeNode(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeParameterDeclaration(node) ||
      ts.isImportDeclaration(node) ||
      ts.isExportDeclaration(node) ||
      ts.isRegularExpressionLiteral(node) ||
      literal(node)
    ) {
      return;
    }
    if (ts.isThrowStatement(node) && ts.isNewExpression(node.expression)) {
      return;
    }
    if (ts.isPropertyAssignment(node) && !ts.isComputedPropertyName(node.name)) {
      const name = nameOf(node);
      inside(name, () => {
        visit(node.initializer);
      });
      return;
    }
    if (ts.isIfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) {
      force(node.expression);
    } else if (ts.isForStatement(node) && node.condition !== undefined) {
      force(node.condition);
    } else if (ts.isConditionalExpression(node)) {
      force(node.condition);
    } else if (ts.isBinaryExpression(node)) {
      binary(node);
    } else if (ts.isPrefixUnaryExpression(node)) {
      if (node.operator === SyntaxKind.ExclamationToken) {
        if (!asked.has(node)) {
          force(node);
        }
      } else if (node.operator === SyntaxKind.MinusToken || node.operator === SyntaxKind.TildeToken) {
        replace(node, node.operand.getText(file), 'unary');
      } else if (node.operator !== SyntaxKind.PlusToken) {
        const swapped = node.operator === SyntaxKind.PlusPlusToken ? '--' : '++';
        plant(node.getStart(file), node.getStart(file) + 2, swapped, 'step');
      }
    } else if (ts.isPostfixUnaryExpression(node)) {
      plant(node.end - 2, node.end, node.operator === SyntaxKind.PlusPlusToken ? '--' : '++', 'step');
    } else if (ts.isBlock(node)) {
      empty(node.statements, 'block');
    } else if (ts.isCaseOrDefaultClause(node)) {
      empty(node.statements, 'case');
    } else if (ts.isTemplateExpression(node)) {
      const holes = node.templateSpans.map((span) => `\${${span.expression.getText(file)}}`);
      replace(node, `\`${holes.join('')}\``, 'string');
    } else if (ts.isArrayLiteralExpression(node) && node.elements.length > 0) {
      replace(node, '[]', 'list');
    } else if (ts.isObjectLiteralExpression(node) && node.properties.length > 0) {
      replace(node, '{}', 'object');
    } else if (
      (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isCallExpression(node)) &&
      node.questionDotToken !== undefined
    ) {
      replace(node.questionDotToken, ts.isPropertyAccessExpression(node) ? '.' : '', 'optional');
    }
    inside(nameOf(node), () => {
      ts.forEachChild(node, visit);
    });
  }

  function inside(name: string | undefined, walk: () => void): void {
    if (name === undefined) {
      walk();
      return;
    }
    names.push(name);
    walk();
    names.pop();
  }

  visit(file);
  return [...found.values()].sort(
    (a, b) => a.start - b.start || a.end - b.end || (a.replacement < b.replacement ? -1 : 1),
  );
}
