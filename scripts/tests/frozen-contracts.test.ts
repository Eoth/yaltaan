// One edit per consumer, all consumers in one compilation. Only a failed constraint in the type test counts:
// a malformed declaration, a missing import or a crash cannot stand in for a compiler rejecting the change.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import ts from '@typescript/typescript6';

import { repositoryRoot } from '../lib/workspace.ts';
import { findCompilers } from '../type-cost.ts';

const fixture = path.join(import.meta.dirname, 'frozen-contracts.ts');

function parse(text: string): ts.SourceFile {
  return ts.createSourceFile('types.ts', text, ts.ScriptTarget.Latest, true);
}

interface Edit {
  readonly what: string;
  readonly declaration: string;
  readonly breaks: boolean;
  readonly typedPath?: boolean;
}

// One field changed, also inside a branch of a union or a nested object. In a derived interface, omit the
// overridden keys from the base so that even an incompatible override is itself a well-formed declaration.
function fields(source: string): Edit[] {
  const edits: Edit[] = [];
  function replace(what: string, start: number, end: number, text: string, breaks = true): void {
    edits.push({ what, declaration: source.slice(0, start) + text + source.slice(end), breaks });
  }
  function visit(node: ts.Node): void {
    if (ts.isInterfaceDeclaration(node) || ts.isTypeLiteralNode(node)) {
      const at = node.members.pos;
      replace('extra', at, at, ' readonly extra: string;');
      replace('extra optional', at, at, ' readonly extra?: string;');
      for (const field of node.members) {
        assert.ok(ts.isPropertySignature(field) || ts.isMethodSignature(field));
        const name = field.name.getText();
        const type = field.type!;
        replace('remove ' + name, field.getStart(), field.end, '');
        replace('rename ' + name, field.name.getStart(), field.name.end, 'renamed');
        replace(
          'optional ' + name,
          field.name.end,
          field.questionToken?.end ?? field.name.end,
          field.questionToken ? '' : '?',
        );
        replace('narrow ' + name, type.getStart(), type.end, 'never');
        replace(
          'widen ' + name,
          type.getStart(),
          type.end,
          type.kind === ts.SyntaxKind.UnknownKeyword ? 'any' : 'unknown',
        );
        replace('same ' + name, type.getStart(), type.end, '(' + type.getText() + ')', false);
        if (field.questionToken && ts.isUnionTypeNode(type)) {
          const defined = type.types.filter((part) => part.kind !== ts.SyntaxKind.UndefinedKeyword);
          if (defined.length < type.types.length) {
            replace(
              'without undefined ' + name,
              type.getStart(),
              type.end,
              defined.map((part) => part.getText()).join(' | '),
            );
          }
        }
        const readonly = field.modifiers?.find((modifier) => modifier.kind === ts.SyntaxKind.ReadonlyKeyword);
        if (readonly) {
          replace('mutable ' + name, readonly.getStart(), readonly.end, '');
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(parse(source));
  return edits;
}

function changes(name: string, source: string, declarations: ReadonlyMap<string, string>): Edit[] {
  const edits: Edit[] = [];
  function variant(declaration: string, breaks = true, typedPath = false): void {
    edits.push({ what: declaration, declaration, breaks, typedPath });
  }
  switch (name) {
    case 'Path': {
      const alias = parse(source).statements[0]!;
      assert.ok(ts.isTypeAliasDeclaration(alias));
      const head = source.slice(0, alias.type.getStart());
      const parameters = alias.typeParameters!.map((parameter) => parameter.name.text);
      const original = `Original<${parameters.join(', ')}>`;
      const untyped = `unknown extends ${parameters[0]}`;
      for (const base of ['PathSegment[]', 'readonly string[]', 'readonly unknown[]']) {
        variant(`${head}${untyped} ? ${base} : ${original};`);
      }
      variant(`${head}${untyped} ? Original : readonly [boolean];`, true, true);
      variant(`${head}${untyped} ? Original : readonly [];`, false, true);
      break;
    }
    case 'IssueFormatter':
      variant('type IssueFormatter = (value: Issue) => string;', false);
      variant('type IssueFormatter = (issue?: Issue) => string;');
      variant('type IssueFormatter = (issue: ExternalIssue) => string;');
      variant('type IssueFormatter = (issue: unknown) => string;');
      variant('type IssueFormatter = (issue: Issue) => unknown;');
      variant("type IssueFormatter = (issue: Issue) => 'text';");
      variant('type IssueFormatter = (issue: Issue, next?: Issue) => string;');
      variant('type IssueFormatter = () => string;');
      break;
    case 'IssueSeverity':
    case 'PathSegment':
    case 'Result': {
      const head = name === 'Result' ? 'Result<T, E>' : name;
      const original = head.replace(name, 'Original');
      variant(`type ${head} = ${original} | null;`);
      variant(`type ${head} = ${original} | never;`, false);
      const alias = parse(source).statements[0]!;
      assert.ok(ts.isTypeAliasDeclaration(alias) && ts.isUnionTypeNode(alias.type));
      const parts = alias.type.types.map((part) => part.getText());
      for (const removed of parts) {
        variant(source.slice(0, alias.type.getStart()) + parts.filter((part) => part !== removed).join(' | ') + ';');
      }
      if (name === 'Result') {
        variant('type Result<T, E> = Original<E, T>;');
        for (const side of ['Ok', 'Err']) {
          const changed = declarations.get(side)!.replace(side, 'Side');
          const result = 'type Result<T, E> = Ok<T> | Err<E>;'.replace(side, 'Side');
          edits.push(...fields(changed + '\n' + result));
        }
      }
      break;
    }
    default:
      return fields(source.replace('extends Issue {', "extends Omit<Issue, 'code' | 'params' | 'cause'> {"));
  }
  return edits;
}

interface ExpectedFailure {
  readonly what: string;
  readonly lastAssertion: number;
}

function consumers(folder: string): { expected: Map<string, ExpectedFailure>; accepted: number } {
  const program = ts.createProgram([fixture], { module: ts.ModuleKind.NodeNext, types: [], noLib: true });
  const checker = program.getTypeChecker();
  const consumer = program.getSourceFile(fixture)!;
  const bindings = new Map<string, ts.ImportSpecifier>();
  const declarations = new Map<string, string>();
  let typed = '';
  for (const statement of consumer.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const specifier = statement.moduleSpecifier.text;
    if (!specifier.startsWith('@yaltaan/core/') && specifier !== '@yaltaan/schema') continue;
    const imports = statement.importClause!.namedBindings!;
    assert.ok(ts.isNamedImports(imports));
    for (const binding of imports.elements) {
      const name = binding.name.text;
      const symbol = checker.getAliasedSymbol(checker.getSymbolAtLocation(binding.name)!);
      const declaration = symbol.declarations![0]!;
      bindings.set(name, binding);
      declarations.set(name, declaration.getText());
      if (name === 'Path') {
        // With Depth still generic the recursive comparison exceeds the compiler's stack. T stays arbitrary
        // at each admitted depth, read from the declaration because the list itself is experimental.
        assert.ok(ts.isTypeAliasDeclaration(declaration));
        const depth = checker.getTypeFromTypeNode(declaration.typeParameters![1]!.constraint!);
        const depths = depth.isUnion() ? depth.types : [depth];
        const values = depths.map((item) => checker.typeToString(item));
        typed = [...values, values.join(' | ')]
          .map((value, i) => `type Check${i}<T> = WithinPath<Path<T, ${value}>>;`)
          .join('\n');
      }
    }
  }
  assert.equal(bindings.size, 18);
  assert.ok(typed);
  fs.writeFileSync(path.join(folder, 'published.ts'), consumer.text + typed);
  const expected = new Map<string, ExpectedFailure>();
  let total = 0;
  for (const [name, binding] of bindings) {
    const copy = consumer.text.slice(0, binding.end) + ' as Original' + consumer.text.slice(binding.end);
    const edits = changes(name, declarations.get(name)!, declarations);
    assert.ok(edits.some((edit) => edit.breaks) && edits.some((edit) => !edit.breaks), name);
    for (const edit of edits) {
      const target = `${name}-${total++}.ts`;
      const assertions = edit.typedPath ? copy + typed : copy;
      fs.writeFileSync(path.join(folder, target), assertions + '\n' + edit.declaration);
      if (edit.breaks) expected.set(target, { what: edit.what, lastAssertion: assertions.split('\n').length });
    }
  }
  return { expected, accepted: total - expected.size };
}

test('both compilers accept the frozen declarations and reject exactly the breaking edits', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-freeze-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.symlinkSync(path.join(repositoryRoot, 'node_modules'), path.join(folder, 'node_modules'), 'junction');
  const { expected, accepted } = consumers(folder);
  const config = {
    extends: path.join(repositoryRoot, 'tsconfig.base.json'),
    compilerOptions: { noEmit: true, noUnusedLocals: false, noUnusedParameters: false, types: ['node'] },
    include: ['*.ts'],
  };
  fs.writeFileSync(path.join(folder, 'tsconfig.json'), JSON.stringify(config));
  for (const { bin, version } of findCompilers()) {
    await t.test(version, () => {
      const result = spawnSync(process.execPath, [bin, '-p', '.', '--pretty', 'false'], {
        cwd: folder,
        encoding: 'utf8',
      });
      const output = result.stdout + result.stderr;
      const failed = new Set<string>();
      for (const line of output.split('\n')) {
        if (!line.includes('error TS')) continue;
        const match = /^([\w-]+\.ts)\((\d+),\d+\): error TS2344:/.exec(line);
        assert.ok(match, line);
        const file = match[1]!;
        const failure = expected.get(file);
        assert.ok(failure && Number(match[2]) <= failure.lastAssertion, line);
        failed.add(file);
      }
      assert.ok(result.status && result.status > 0, output);
      assert.deepEqual(
        [...expected].filter(([file]) => !failed.has(file)),
        [],
      );
      t.diagnostic(`${failed.size} changes rejected, ${accepted} accepted`);
    });
  }
});
