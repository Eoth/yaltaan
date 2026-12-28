/** The declarations an example starts with, and the expression that gives its result: its last line, or all of it. */
export function split(code: string): [declarations: string, expression: string] {
  const text = code.trim();
  const at = /^(const|let) /.test(text) ? text.lastIndexOf('\n') + 1 : 0;
  return [text.slice(0, at), text.slice(at).replace(/;\s*$/, '')];
}
