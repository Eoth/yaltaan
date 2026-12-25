// The names a module can write on an object, for the placements of the instruction count (scripts/lib/perf-count.ts).
import ts from '@typescript/typescript6';

// The backslash too, since it starts what replaces them.
const LOST = /[\0\\\ud800-\udfff]/g;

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

/**
 * The text of a file that holds these names, which the counted process reads (scripts/lib/perf-runner.ts): a NUL
 * between them, and what UTF-8 or that NUL would lose in one, a NUL, half of a character, written as its four digits.
 */
export function textOfNames(names: readonly string[]): string {
  return names
    .map((name) => name.replaceAll(LOST, (unit) => `\\${unit.charCodeAt(0).toString(16).padStart(4, '0')}`))
    .join('\0');
}
