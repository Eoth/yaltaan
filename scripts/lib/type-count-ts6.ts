// Checks the projects given to it with one TypeScript 6.0, whose start and reading of the standard library would
// otherwise be paid by each, and prints a JSON line for each, in their order. Each project has a program and a checker
// of its own, so that its instantiations are those `tsc6 -p` counts alone; only the parsed files are shared.
//
// Usage: node scripts/lib/type-count-ts6.ts <tsconfig.json>...
import type { SourceFile } from '@typescript/typescript6';
import ts from '@typescript/typescript6';

/** What `--extendedDiagnostics` says of a project, or its errors as `tsc6` writes them. */
export type Checked =
  | { readonly instantiations: number; readonly checkTime: number; readonly memory: number }
  | { readonly errors: readonly string[] };

const parsedFiles = new Map<string, SourceFile | undefined>();

function check(config: string): Checked {
  const unreadable: ts.Diagnostic[] = [];
  const parsed = ts.getParsedCommandLineOfConfigFile(config, undefined, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => unreadable.push(diagnostic),
  });
  const write = (diagnostics: readonly ts.Diagnostic[]): Checked => ({
    errors: ts
      .formatDiagnostics(diagnostics, {
        getCanonicalFileName: (name) => name,
        getCurrentDirectory: () => ts.sys.resolvePath(`${config}/..`),
        getNewLine: () => '\n',
      })
      .split('\n')
      .filter((line) => line.includes('error TS')),
  });
  if (parsed === undefined) {
    return write(unreadable);
  }
  const host = ts.createCompilerHost(parsed.options);
  const parse = host.getSourceFile.bind(host);
  host.getSourceFile = (name, ...rest) => {
    if (!parsedFiles.has(name)) {
      parsedFiles.set(name, parse(name, ...rest));
    }
    return parsedFiles.get(name);
  };
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options: parsed.options,
    configFileParsingDiagnostics: ts.getConfigFileParsingDiagnostics(parsed),
    host,
  });
  const start = performance.now();
  const diagnostics = ts.getPreEmitDiagnostics(program);
  const checkTime = (performance.now() - start) / 1000;
  return diagnostics.length > 0
    ? write(diagnostics)
    : {
        instantiations: program.getInstantiationCount(),
        checkTime,
        memory: Math.round(process.memoryUsage().heapUsed / 1024),
      };
}

if (import.meta.main) {
  for (const config of process.argv.slice(2)) {
    let checked: Checked;
    try {
      checked = check(config);
    } catch (error) {
      checked = { errors: [`error TS6: ${error instanceof Error ? error.message : String(error)}`] };
    }
    console.log(JSON.stringify(checked));
  }
}
