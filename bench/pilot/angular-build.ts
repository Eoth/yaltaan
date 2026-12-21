// What Angular's build for production does to a module before the bundler reads it, written on Angular's own compiler
// (`@angular/compiler`, which the tests already install) so that the pilot measures what an application ships without
// a build tool more among the dependencies:
//   - a module of the application (`compileModule`): each class under `@Component` or `@Directive` compiled ahead of
//     time, its template into the instructions Angular runs, as `ngc` compiles it. A small part of what `ngc` reads: a
//     standalone class without constructor parameters, parent class nor query, its inputs `input()` signals. Anything
//     else throws, so that nothing is left out in silence. Templates are not type checked;
//   - a module of a package of Angular (`linkModule`): the partial declarations it ships (`ɵɵngDeclareDirective` and
//     the like) compiled as Angular's linker compiles them, the metadata kept for the tests taken out, each class that
//     holds a definition and each call at the top of the module marked as pure, since Angular's packages declare no
//     side effect: the bundler then leaves out every directive no template uses.
//
// The compiler gives a definition through its facade, the one it evaluates in the browser when nothing was compiled
// ahead of time; here the text is kept, and never evaluated. What the text names, a class, a provider, an instruction
// of Angular's core, goes in as a `Source` and comes out as its own text.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { CompilerFacadeImpl, FactoryTarget, JitEvaluator, VERSION } from '@angular/compiler';
import type * as TypeScript from '@typescript/typescript6';

const ts = createRequire(import.meta.url)('@typescript/typescript6') as typeof TypeScript;

/** The name the compiled text gives Angular's core, imported whole by each module compiled. */
const CORE = 'i0';

/** An expression the compiler carries along without reading it: its text, and the name it derives others from. */
class Source {
  readonly name: string;
  readonly text: string;
  constructor(text: string) {
    this.name = text;
    this.text = text;
  }
}

/** A value the compiled text names, written back as source. */
function print(value: unknown): string {
  if (value instanceof Source) {
    return value.text;
  }
  if (Array.isArray(value)) {
    return `[${value.map(print).join(', ')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    return `{ ${Object.entries(value)
      .map(([key, each]) => `${JSON.stringify(key)}: ${print(each)}`)
      .join(', ')} }`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

/** Every symbol of Angular's core the compiler asks for, by name, whether it is public or not. */
const core = (namespace: string): Record<string, unknown> =>
  new Proxy(
    {},
    {
      get: (_, name) => new Source(`${namespace}.${String(name)}`),
      getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true, value: undefined }),
    },
  );

/** Keeps the text the compiler would evaluate, each argument it would pass written back in its place. */
class Kept extends JitEvaluator {
  text = '';
  override evaluateCode(_url: string, context: { toSource(): string }, values: Readonly<Record<string, unknown>>) {
    this.text = context.toSource().replaceAll(/\bjit_\w+_\d+\b/g, (name) => {
      if (!Object.hasOwn(values, name)) {
        throw new Error(`the compiled text names ${name}, which the compiler was not given`);
      }
      return print(values[name]);
    });
    return {};
  }
}

/** The methods of the facade called here, which take a declaration of any kind; the first is private to it. */
type Facade = Record<string, (env: unknown, url: string, declared: object) => unknown>;

/** The facade of the compiler, a component listing what its template uses as `ngc` writes it, a plain array. */
function facadeOn(kept: Kept): Facade {
  const facade = new CompilerFacadeImpl(kept) as unknown as Facade;
  const compiled = facade['compileComponentFromMeta']!;
  facade['compileComponentFromMeta'] = (env, url, meta) =>
    compiled.call(facade, env, url, { ...meta, declarationListEmitMode: 0 });
  return facade;
}

/** What the compiler makes of a declaration: the definition, and the functions it needs before the class. */
interface Compiled {
  readonly before: string;
  readonly definition: string;
}

type Declared = Readonly<Record<string, unknown>>;
const COMPILE = {
  Component: 'compileComponentDeclaration',
  Directive: 'compileDirectiveDeclaration',
  Factory: 'compileFactoryDeclaration',
  Injectable: 'compileInjectableDeclaration',
  Injector: 'compileInjectorDeclaration',
  NgModule: 'compileNgModuleDeclaration',
  Pipe: 'compilePipeDeclaration',
  Service: 'compileServiceDeclaration',
} as const;

function compile(kind: keyof typeof COMPILE, declared: Declared, namespace: string): Compiled {
  const kept = new Kept();
  facadeOn(kept)[COMPILE[kind]]!(core(namespace), 'pilot', declared);
  const [, before, definition] =
    /^'use strict';\n([\s\S]*?)(?:var|const) \$def = ([\s\S]*);\nreturn \{\$def: \$def\};\s*$/.exec(kept.text) ?? [];
  if (before === undefined || definition === undefined) {
    throw new Error(`${kind}: the compiler gave a text of another shape: ${kept.text.slice(0, 200)}`);
  }
  return { before, definition };
}

// Reading a declaration from its source.

const parse = (text: string, file: string): TypeScript.SourceFile =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.ts') ? ts.ScriptKind.TS : undefined);

/** The parts of a declaration the compiler carries along whole, whatever they hold. */
const CARRIED = new Set(['providers', 'viewProviders', 'animations']);

/** The value of a literal of a declaration: what is no literal, a class or a call, is carried along as its source. */
function valueOf(node: TypeScript.Expression): unknown {
  if (ts.isStringLiteralLike(node)) {
    return node.text;
  }
  if (ts.isNumericLiteral(node)) {
    return Number(node.text);
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
    return node.kind === ts.SyntaxKind.TrueKeyword;
  }
  if (node.kind === ts.SyntaxKind.NullKeyword) {
    return null;
  }
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.map(valueOf);
  }
  if (ts.isObjectLiteralExpression(node)) {
    return Object.fromEntries(
      [...propertiesOf(node)].map(([key, value]) => [
        key,
        CARRIED.has(key) ? new Source(value.getText()) : valueOf(value),
      ]),
    );
  }
  const target = /\.ɵɵFactoryTarget\.(\w+)$/.exec(node.getText())?.[1];
  return target === undefined ? new Source(node.getText()) : FactoryTarget[target as keyof typeof FactoryTarget];
}

/** The properties of an object literal, by name. */
function propertiesOf(node: TypeScript.ObjectLiteralExpression): Map<string, TypeScript.Expression> {
  return new Map(
    node.properties.map((property) => {
      if (ts.isPropertyAssignment(property) && !ts.isComputedPropertyName(property.name)) {
        return [property.name.text, property.initializer];
      }
      throw new Error(`a declaration holds ${property.getText().slice(0, 80)}, which is no property with its value`);
    }),
  );
}

/** Changes of a text, each from `start` to `end`, applied together. */
interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}
const edited = (text: string, edits: readonly Edit[]): string =>
  edits
    .toSorted((one, other) => other.start - one.start || other.end - one.end)
    .reduce((current, { start, end, text: put }) => current.slice(0, start) + put + current.slice(end), text);

// A package of Angular.

/** A module of a package of Angular, linked, and marked for the bundler to leave out what nothing uses. */
export function linkModule(text: string, file: string): string {
  const source = parse(text, file);
  const edits: Edit[] = [];
  const pure = (start: number): void => void edits.push({ start, end: start, text: '/* @__PURE__ */ ' });
  /** Links what `node` declares, which stands in a class, its functions kept beside the definition. */
  const link = (node: TypeScript.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const kind = /^ɵɵngDeclare(\w+)$/.exec(node.expression.name.text)?.[1];
      const [declared] = node.arguments;
      if (kind !== undefined && declared !== undefined) {
        const compiled = compile(
          kind as keyof typeof COMPILE,
          valueOf(declared) as Declared,
          node.expression.expression.getText(),
        );
        const put =
          compiled.before === ''
            ? compiled.definition
            : `(() => { ${compiled.before}\nreturn ${compiled.definition}; })()`;
        edits.push({ start: node.getStart(), end: node.getEnd(), text: put });
        return;
      }
    }
    ts.forEachChild(node, link);
  };
  /**
   * Marks each call at the top of the module that `node` holds, none inside a function, which has yet to run; not the
   * call of a function written in place on what it fills, as TypeScript compiles an enumeration.
   */
  const mark = (node: TypeScript.Node): void => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) {
      return;
    }
    if (ts.isNewExpression(node) || ts.isCallExpression(node)) {
      const onWhatItFills = /^\(*(?:function\b|\([\w, ]*\) =>)/.test(node.getText()) && node.arguments?.length !== 0;
      if (!onWhatItFills) {
        pure(node.getStart());
      }
    }
    ts.forEachChild(node, mark);
  };
  for (const statement of source.statements) {
    if (ts.isExpressionStatement(statement) && /^\w+\.ɵɵngDeclareClassMetadata/.test(statement.getText())) {
      edits.push({ start: statement.getStart(), end: statement.getEnd(), text: '' });
    } else if (ts.isClassDeclaration(statement) && statement.name !== undefined) {
      const defines = statement.members.some((member) => /^static ɵ/.test(member.getText()));
      if (defines) {
        link(statement);
        const name = statement.name.text;
        edits.push({
          start: statement.getStart(),
          end: statement.getStart(),
          text: `let ${name} = /* @__PURE__ */ (() => { `,
        });
        edits.push({ start: statement.getEnd(), end: statement.getEnd(), text: ` return ${name}; })();` });
      }
    } else {
      mark(statement);
    }
  }
  return edited(text, edits);
}

// The application.

/** The directives of other modules the pages use: the selector of each and its inputs, which the compiler asks for. */
const OF_OTHERS: Readonly<Record<string, readonly [selector: string, ...inputs: string[]]>> = {
  FormField: ['[formField]', 'formField'],
  NgTemplateOutlet: ['[ngTemplateOutlet]', 'ngTemplateOutlet', 'ngTemplateOutletContext', 'ngTemplateOutletInjector'],
  PilotBind: ['input[pilotBind], select[pilotBind]', 'pilotBind'],
};

/** A class of the application under a decorator of Angular: what the compiler is told of it. */
interface Decorated {
  readonly node: TypeScript.ClassDeclaration;
  readonly decorator: TypeScript.Decorator;
  readonly kind: 'Component' | 'Directive';
  readonly name: string;
  readonly metadata: ReadonlyMap<string, TypeScript.Expression>;
  readonly inputs: Readonly<Record<string, { readonly publicName: string }>>;
}

const READ = new Set(['selector', 'imports', 'template', 'templateUrl', 'host']);

function decoratedOf(node: TypeScript.ClassDeclaration): Decorated | undefined {
  const [decorator, ...others] = ts.getDecorators(node) ?? [];
  if (decorator === undefined) {
    return undefined;
  }
  const name = node.name?.text ?? '';
  const refuse = (what: string): never => {
    throw new Error(`${name}: ${what}, which this compile does not read`);
  };
  const call = decorator.expression;
  if (others.length > 0 || !ts.isCallExpression(call) || !/^(?:Component|Directive)$/.test(call.expression.getText())) {
    return refuse('another decorator');
  }
  const metadata = propertiesOf(call.arguments[0] as TypeScript.ObjectLiteralExpression);
  for (const key of metadata.keys()) {
    if (!READ.has(key)) {
      refuse(`the metadata \`${key}\``);
    }
  }
  if (node.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)) {
    refuse('a parent class');
  }
  const inputs: Record<string, object & { publicName: string }> = {};
  for (const member of node.members) {
    if (ts.isConstructorDeclaration(member) && member.parameters.length > 0) {
      refuse('a parameter of the constructor');
    }
    if (ts.getDecorators(member as TypeScript.PropertyDeclaration)?.length) {
      refuse('a decorator on a member');
    }
    if (!ts.isPropertyDeclaration(member) || member.initializer === undefined) {
      continue;
    }
    const { initializer } = member;
    const called = ts.isCallExpression(initializer) ? initializer.expression.getText() : '';
    if (
      /^(?:output|outputFromObservable|model(?:\.required)?|(?:view|content)Child(?:ren|\.required)?)$/.test(called)
    ) {
      refuse(`\`${called}\``);
    }
    if (called === 'input' || called === 'input.required') {
      const options = (initializer as TypeScript.CallExpression).arguments[called === 'input' ? 1 : 0];
      const given = options === undefined ? {} : (valueOf(options) as { alias?: string });
      if (Object.keys(given).some((key) => key !== 'alias')) {
        refuse(`the options ${options?.getText()} of an input`);
      }
      const classPropertyName = member.name.getText();
      inputs[classPropertyName] = {
        classPropertyName,
        publicName: given.alias ?? classPropertyName,
        isSignal: true,
        isRequired: called === 'input.required',
        transformFunction: null,
      } as object & { publicName: string };
    }
  }
  const kind = (call.expression as TypeScript.Identifier).text as 'Component' | 'Directive';
  return { node, decorator, kind, name, metadata, inputs };
}

/** The host of a class, as a declaration holds it: `(event)`, `[property]`, and attributes. */
function hostOf(host: Readonly<Record<string, string>>): object {
  const named = (pattern: RegExp): Record<string, string> =>
    Object.fromEntries(
      Object.entries(host).flatMap(([key, value]) => {
        const name = pattern.exec(key)?.[1];
        return name === undefined ? [] : [[name, value]];
      }),
    );
  return { listeners: named(/^\((.+)\)$/), properties: named(/^\[(.+)\]$/), attributes: named(/^([^[(].*)$/) };
}

/**
 * A module of the application, TypeScript in and out, each class under `@Component` or `@Directive` compiled;
 * `templateOf` gives the text of the template at a URL relative to the module.
 */
export function compileModule(text: string, file: string, templateOf: (url: string) => string): string {
  const source = parse(text, file);
  const classes = source.statements.filter(ts.isClassDeclaration).flatMap((node) => decoratedOf(node) ?? []);
  if (classes.length === 0) {
    return text;
  }
  const version = VERSION.full;
  const dependency = (used: string): object => {
    const own = classes.find((each) => each.name === used);
    const [selector, ...inputs] = own
      ? [valueOf(own.metadata.get('selector')!) as string, ...Object.values(own.inputs).map((each) => each.publicName)]
      : (OF_OTHERS[used] ??
        (() => {
          throw new Error(`${file} imports the directive ${used}, which OF_OTHERS does not describe`);
        })());
    const kind = own?.kind === 'Component' ? 'component' : 'directive';
    return { kind, type: new Source(used), selector, inputs, outputs: [] };
  };
  const edits: Edit[] = [];
  for (const { node, decorator, kind, name, metadata, inputs } of classes) {
    const read = (key: string): unknown => {
      const given = metadata.get(key);
      return given === undefined ? undefined : valueOf(given);
    };
    const host = read('host') as Readonly<Record<string, string>> | undefined;
    const url = read('templateUrl') as string | undefined;
    const declared = {
      version,
      type: new Source(name),
      isStandalone: true,
      selector: read('selector'),
      inputs,
      ...(host === undefined ? {} : { host: hostOf(host) }),
      ...(kind === 'Directive'
        ? {}
        : {
            template: url === undefined ? (read('template') as string) : templateOf(url),
            dependencies: metadata.has('imports')
              ? (metadata.get('imports') as TypeScript.ArrayLiteralExpression).elements.map((each) =>
                  dependency(each.getText()),
                )
              : [],
          }),
    };
    const factory = compile(
      'Factory',
      { version, type: new Source(name), deps: [], target: FactoryTarget[kind] },
      CORE,
    );
    const { before, definition } = compile(kind, declared, CORE);
    // The constants of a template are named alike in each class: `_c0`, then on.
    const own = (code: string): string => code.replaceAll(/\b_c\d+\b/g, (constant) => `${name}${constant}`);
    edits.push({ start: node.getStart(), end: decorator.getEnd(), text: own(before) });
    const at = node.members.end;
    const property = kind === 'Component' ? 'ɵcmp' : 'ɵdir';
    edits.push({
      start: at,
      end: at,
      text: `\nstatic ɵfac = ${factory.definition};\nstatic ${property} = ${own(definition)};\n`,
    });
  }
  return `import * as ${CORE} from '@angular/core';\n${edited(text, edits)}`;
}

/**
 * What Angular's build makes of the module at `file`, from the root with forward slashes; `undefined` for another. A
 * page is read through `change`, its classes and its templates.
 */
export function angularBuild(
  root: string,
  change: (file: string, text: string) => string = (_, text) => text,
): (file: string, text: string) => string | undefined {
  const templateOf = (at: string, url: string): string => {
    const file = path.posix.join(path.posix.dirname(at), url);
    return change(file, readFileSync(path.join(root, file), 'utf8'));
  };
  return (file, text) => {
    if (/^node_modules\/@angular\//.test(file)) {
      return linkModule(text, file);
    }
    if (/^(?:packages\/angular\/pilot\/pages|bench\/pilot\/entries)\/[\w-]+\.ts$/.test(file)) {
      return compileModule(change(file, text), file, (url) => templateOf(file, url));
    }
    return undefined;
  };
}
