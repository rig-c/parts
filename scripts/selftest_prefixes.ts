import { posix } from 'node:path';
import ts from 'typescript-api';

type SourceModule = {
  file: ts.SourceFile;
  functions: Map<string, ts.FunctionDeclaration>;
  imports: Map<string, { path: string; name: string }>;
};

function readSourceModule(path: string, source: string): SourceModule {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const functions = new Map<string, ts.FunctionDeclaration>();
  const imports: SourceModule['imports'] = new Map();
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) {
      functions.set(statement.name.text, statement);
    }
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const specifier = statement.moduleSpecifier.text;
    if (!specifier.startsWith('./') && !specifier.startsWith('../')) continue;
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    if (clause?.isTypeOnly || bindings === undefined || !ts.isNamedImports(bindings)) continue;
    const target = posix.join(posix.dirname(path), specifier);
    for (const binding of bindings.elements) {
      if (binding.isTypeOnly) continue;
      imports.set(binding.name.text, { path: target, name: (binding.propertyName ?? binding.name).text });
    }
  }
  return { file, functions, imports };
}

/** Literal reporter declarations grouped by registered suite. Supply moved
 * suites and their moved helpers by repo-relative path, with named relative
 * imports linking the files. Unprovided helpers and computed IDs remain the
 * full CI tally's responsibility. No suite is executed here.
 */
export function sourceCaseNames(
  source: string,
  suites: ReadonlyArray<readonly [string, string]>,
  additionalSources?: Readonly<Record<string, string>>,
): Map<string, string[]> {
  const root = readSourceModule('selftest.ts', source);
  const modules = new Map([[root.file.fileName, root]]);
  for (const [path, text] of Object.entries(additionalSources ?? {})) {
    const relativePath = posix.normalize(path);
    if (relativePath !== root.file.fileName) modules.set(relativePath, readSourceModule(relativePath, text));
  }

  const findFunction = (module: SourceModule, name: string) => {
    const local = module.functions.get(name);
    if (local !== undefined) return { module, declaration: local };
    const binding = module.imports.get(name);
    if (binding === undefined) return undefined;
    const imported = modules.get(binding.path);
    if (imported === undefined || imported === module) return undefined;
    const declaration = imported.functions.get(binding.name);
    if (declaration?.body === undefined) return undefined;
    return { module: imported, declaration };
  };

  const result = new Map<string, string[]>();
  for (const [key, name] of suites) {
    const first = findFunction(root, name);
    if (first === undefined) throw new Error(`PRE_PREFIX_SOURCE: suite ${key} names no function ${name}`);
    // AST nodes belong to their parsed module, so equal names in different files
    // remain separate and cycles through imported helpers terminate.
    const visited = new Set<ts.Node>();
    const names = new Set<string>();
    const visit = (node: ts.Node, module: SourceModule): void => {
      if (visited.has(node)) return;
      visited.add(node);
      if (ts.isCallExpression(node)) {
        if (/\b(?:say|quietSay|reportCase|check|report)\b/.test(node.expression.getText(module.file)) && node.arguments.length >= 2) {
          const arg = node.arguments[0];
          const text = ts.isStringLiteralLike(arg) ? arg.text : ts.isTemplateExpression(arg) ? arg.head.text : '';
          // Existing error-only fallback: it can only print FAIL, when the
          // harness returned no result. It is not a successful case owner.
          const errorOnly = key === 'comfy' && text === 'CF00_THE_HARNESS_RAN' && node.arguments[1].kind === ts.SyntaxKind.FalseKeyword;
          if (/^[A-Z]+\d+_/.test(text) && !errorOnly) names.add(text);
        }
        const refs = [node.expression, ...node.arguments];
        for (const ref of refs) if (ts.isIdentifier(ref)) {
          const helper = findFunction(module, ref.text);
          if (helper !== undefined) visit(helper.declaration, helper.module);
        }
      }
      ts.forEachChild(node, child => visit(child, module));
    };
    visit(first.declaration, first.module);
    // This existing suite dispatches its stages in child processes by string.
    if (key === 'assemble-examples') {
      const stage = findFunction(root, 'runAssembleExampleStage');
      if (stage === undefined) throw new Error('PRE_PREFIX_SOURCE: assemble stage is absent');
      visit(stage.declaration, stage.module);
    }
    result.set(key, [...names]);
  }
  return result;
}
