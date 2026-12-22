// The names a module can write on an object, for the placements of the instruction count (scripts/lib/perf-count.ts).
import ts from '@typescript/typescript6';

/**
 * Its identifiers and its strings, as the parser reads them, whatever escape or quote writes them. More than its
 * property names, so that none is missed; those it builds as it runs are not seen.
 */
export function namesIn(source: string): readonly string[] {
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) {
      names.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('module.ts', source, ts.ScriptTarget.ESNext, false, ts.ScriptKind.TS));
  return [...names];
}
