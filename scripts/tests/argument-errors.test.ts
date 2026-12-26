import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import ts from '@typescript/typescript6';

import { readInternalPackages } from '../lib/internal-packages.ts';
import { listWorkspacePackages, readRootManifest, repositoryRoot } from '../lib/workspace.ts';

const errors = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'ReferenceError',
  'URIError',
  'EvalError',
  'AggregateError',
]);

function unwrap(expression: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(expression)) expression = expression.expression;
  return expression;
}

function empty(value: ts.Expression): boolean {
  const part = unwrap(value);
  if (ts.isConditionalExpression(part)) return empty(part.whenTrue) || empty(part.whenFalse);
  if (ts.isBinaryExpression(part) && part.operatorToken.kind === ts.SyntaxKind.PlusToken)
    return empty(part.left) && empty(part.right);
  return (
    ts.isVoidExpression(part) ||
    part.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isIdentifier(part) && part.text === 'undefined') ||
    (ts.isStringLiteralLike(part) && !part.text.trim())
  );
}

type Call = ts.NewExpression | ts.CallExpression;

function missingMessages(files: Map<string, string>): string[] {
  // Resolve imports against the published JavaScript alone. A sibling declaration would hide the function body.
  const options = { allowJs: true, noLib: true, types: [], moduleResolution: ts.ModuleResolutionKind.Bundler };
  const host = ts.createCompilerHost(options);
  host.fileExists = (file) => files.has(file);
  host.getSourceFile = (file) => {
    const code = files.get(file);
    return code === undefined ? undefined : ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  };
  const program = ts.createProgram([...files.keys()], options, host);
  const checker = program.getTypeChecker();
  const calls = new Map<ts.SignatureDeclaration, Call[]>();
  const messages: [Call, number][] = [];
  function visit(node: ts.Node): void {
    if (ts.isNewExpression(node) || ts.isCallExpression(node)) {
      const called = unwrap(node.expression);
      const name = ts.isIdentifier(called)
        ? called.text
        : ts.isPropertyAccessExpression(called)
          ? called.name.text
          : '';
      if (errors.has(name)) messages.push([node, name === 'AggregateError' ? 1 : 0]);
      const target = checker.getResolvedSignature(node)?.declaration;
      if (target && ts.isFunctionLike(target)) {
        const sites = calls.get(target);
        if (sites) sites.push(node);
        else calls.set(target, [node]);
      }
    }
    ts.forEachChild(node, visit);
  }
  program.getSourceFiles().forEach(visit);

  // Follow the parameter supplying the message or a placeholder back to its callers, once even through a cycle.
  const seen = new Set<ts.ParameterDeclaration>();
  function follow(value: ts.Expression): void {
    const part = unwrap(value);
    if (ts.isTemplateExpression(part)) {
      for (const span of part.templateSpans) follow(span.expression);
    } else if (ts.isConditionalExpression(part)) {
      follow(part.whenTrue);
      follow(part.whenFalse);
    } else if (ts.isBinaryExpression(part) && part.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      follow(part.left);
      follow(part.right);
    } else if (ts.isCallExpression(part) && ts.isIdentifier(part.expression) && part.expression.text === 'String') {
      if (part.arguments[0]) follow(part.arguments[0]);
    } else if (ts.isIdentifier(part)) {
      const param = checker.getSymbolAtLocation(part)?.valueDeclaration;
      if (!param || !ts.isParameter(param) || seen.has(param)) return;
      seen.add(param);
      const index = param.parent.parameters.indexOf(param);
      for (const site of calls.get(param.parent) ?? []) {
        if (!param.initializer || site.arguments?.[index]) messages.push([site, index]);
      }
    }
  }
  const missing: string[] = [];
  for (const [site, index] of messages) {
    const message = site.arguments?.[index];
    if (!message || empty(message)) {
      const source = site.getSourceFile();
      const { line } = source.getLineAndCharacterOfPosition(site.getStart());
      missing.push(`${path.relative(repositoryRoot, source.fileName)}:${line + 1} ${site.getText()}`);
    } else follow(message);
  }
  return missing;
}

test('message parameters follow declarations across imports and forwarding calls', () => {
  const files = new Map([
    [
      path.resolve('errors.js'),
      `
      export function demand(value, text) { if (!value) throw new TypeError(text); }
      export function invalid(label) { throw new RangeError(String(label)); }
      export const bound = (n, max, label) => { if (n > max) throw new RangeError(\`\${label}: \${max}\`); };
    `,
    ],
    [
      path.resolve('calls.js'),
      `
      import { demand as verify, bound, invalid } from './errors.js';
      const forward = text => verify(true, text);
      forward(' ');
      bound(1, 0, flag ? '' : '');
      verify(false);
      invalid('');
      verify(false, 'required');
      function unrelated(verify) { verify(true, ''); }
    `,
    ],
  ]);
  assert.deepEqual(
    missingMessages(files)
      .map((line) => line.slice(line.indexOf(' ') + 1))
      .sort(),
    ["bound(1, 0, flag ? '' : '')", "forward(' ')", "invalid('')", 'verify(false)'],
  );
});

// Inspect the JavaScript a caller gets. Parentheses, comments and line breaks do not change the argument list.
test('every published argument error supplies a message', () => {
  const internal = readInternalPackages(repositoryRoot);
  const manifest = readRootManifest(repositoryRoot);
  assert.ok(internal.ok && manifest.ok);
  const { packages, problems } = listWorkspacePackages(repositoryRoot, manifest.value);
  assert.deepEqual(problems, []);
  const sources = new Map<string, string>();
  for (const pkg of packages) {
    if (internal.names.has(pkg.name)) continue;
    const files = Array.from(fs.globSync('dist/**/*.js', { cwd: pkg.path }));
    assert.ok(files.length, `build ${pkg.dir} first`);
    for (const file of files) {
      const name = path.join(pkg.path, file);
      sources.set(name, fs.readFileSync(name, 'utf8'));
    }
  }
  assert.deepEqual(missingMessages(sources), []);
});
