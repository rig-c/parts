import ts from 'typescript-api';
import { SELFTEST_SOURCE_FILE } from './tree-source.ts';

/** Detect heading selectors fed by a raw Markdown read through local bindings or helper arguments. */
function rawHeadingReadFaults(text: ReadonlyArray<readonly [string, string]>): string[] {
  const sources = new Map(text.map(([file, source]) => [file.replaceAll('\\', '/'), source] as const)
    .filter(([file, source]) => (SELFTEST_SOURCE_FILE.test(file) || /^tools\/.*\.[cm]?[jt]s$/.test(file)) &&
      /\b(?:readFile(?:Sync)?|Bun)\b/.test(source) && /(?:\.md\b|\bGUIDE_DOC\b)/i.test(source)));
  const options: ts.CompilerOptions = { noResolve: true, noLib: true, types: [], allowJs: true };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (file, target) => {
    const source = sources.get(file);
    return source === undefined ? undefined : ts.createSourceFile(file, source, target, true);
  };
  const program = ts.createProgram([...sources.keys()], options, host);
  const checker = program.getTypeChecker();
  const declaration = (node: ts.Node): ts.Declaration | undefined =>
    checker.getSymbolAtLocation(node)?.declarations?.[0];
  const nameOf = (expr: ts.Expression): string | undefined => {
    if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
    if (ts.isElementAccessExpression(expr) && ts.isStringLiteralLike(expr.argumentExpression)) return expr.argumentExpression.text;
    if (!ts.isIdentifier(expr)) return undefined;
    const named = declaration(expr);
    return named !== undefined && ts.isImportSpecifier(named) ? (named.propertyName ?? named.name).text : expr.text;
  };
  const receiver = (expr: ts.Expression): ts.Expression | undefined =>
    ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr) ? expr.expression : undefined;
  const selectors = new Set(['split', 'indexOf', 'lastIndexOf', 'search', 'match', 'matchAll']);
  const markerText = (node: ts.Node, seen = new Set<ts.Node>()): string => {
    if (ts.isStringLiteralLike(node)) return node.text;
    if (seen.has(node)) return '';
    const next = new Set(seen).add(node);
    const value = (child: ts.Node): string => markerText(child, next);
    if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map(span => value(span.expression) + span.literal.text).join('');
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return value(node.left) + value(node.right);
    if (ts.isParenthesizedExpression(node)) return value(node.expression);
    if (ts.isIdentifier(node)) {
      const binding = declaration(node);
      if (binding !== undefined && ts.isVariableDeclaration(binding) && binding.initializer !== undefined) return value(binding.initializer);
    }
    return '';
  };
  const heading = (node: ts.Node): boolean => {
    if (ts.isRegularExpressionLiteral(node)) {
      return /\\n(?:#{2,6}|#\{\d+(?:,\d*)?\})(?: |\\[st]|\[)|(?:^|\^|\()(?:#{1,6}|#\{\d+(?:,\d*)?\})[^\r\n]*\\n/.test(node.text.slice(1));
    }
    return /(?:^|\n)#{1,6}[ \t][^\n]*\n|\n#{2,6}[ \t]/.test(markerText(node));
  };
  const faults: string[] = [];
  for (const source of program.getSourceFiles()) {
    const calls: ts.CallExpression[] = [];
    const directCalls = new Map<string, ts.CallExpression[]>();
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        calls.push(node);
        if (ts.isIdentifier(node.expression)) {
          const name = node.expression.text;
          const matches = directCalls.get(name);
          if (matches === undefined) directCalls.set(name, [node]);
          else matches.push(node);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);

    const parameterInputs = (param: ts.ParameterDeclaration): ts.Expression[] => {
      const fn = param.parent;
      const variable = ts.isVariableDeclaration(fn.parent) && fn.parent.initializer === fn ? fn.parent : undefined;
      const name = variable?.name ?? fn.name;
      const index = fn.parameters.indexOf(param);
      if (name !== undefined && ts.isIdentifier(name)) {
        return (directCalls.get(name.text) ?? []).flatMap(call => {
          const arg = call.arguments[index];
          return arg !== undefined && declaration(call.expression) === (variable ?? fn) ? [arg] : [];
        });
      }
      const array = index === 0 && ts.isCallExpression(fn.parent) ? receiver(fn.parent.expression) : undefined;
      return array === undefined ? [] : [array];
    };

    const reaches = (root: ts.Node, matches: (node: ts.Node) => boolean): boolean => {
      const seen = new Set<ts.Node>();
      const follow = (node: ts.Node): boolean => {
        if (seen.has(node)) return false;
        seen.add(node);
        if (matches(node)) return true;
        if (ts.isIdentifier(node)) {
          const binding = declaration(node);
          if (binding !== undefined && ts.isVariableDeclaration(binding)) {
            if (binding.initializer !== undefined && follow(binding.initializer)) return true;
            const loop = binding.parent.parent;
            if (ts.isForOfStatement(loop) && follow(loop.expression)) return true;
          }
          if (binding !== undefined && ts.isParameter(binding) && parameterInputs(binding).some(follow)) return true;
        }
        return ts.forEachChild(node, child => follow(child) ? true : undefined) ?? false;
      };
      return follow(root);
    };
    // Resolve literal markers and path arguments without following unrelated runtime value producers.
    const hasLiteral = (node: ts.Node, matches: (node: ts.Node) => boolean, seen = new Set<ts.Node>()): boolean => {
      if (matches(node)) return true;
      if (seen.has(node)) return false;
      seen.add(node);
      const has = (child: ts.Node): boolean => hasLiteral(child, matches, seen);
      if (ts.isIdentifier(node)) {
        const binding = declaration(node);
        return binding !== undefined && ts.isVariableDeclaration(binding) && binding.initializer !== undefined && has(binding.initializer);
      }
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) return [...(node.arguments ?? [])].reverse().some(has);
      if (ts.isTemplateExpression(node)) return matches(node.head) || node.templateSpans.some(span => matches(span.literal) || has(span.expression));
      if (ts.isParenthesizedExpression(node)) return has(node.expression);
      return false;
    };
    const markdownPath = (node: ts.Node): boolean =>
      ((ts.isStringLiteralLike(node) || ts.isTemplateTail(node)) && /\.md$/i.test(node.text)) ||
      (ts.isIdentifier(node) && nameOf(node) === 'GUIDE_DOC');
    const rawReads = calls.filter(call => {
      const name = nameOf(call.expression);
      const owner = receiver(call.expression);
      return (name === 'readFileSync' || name === 'readFile' || (name === 'file' && owner !== undefined && ts.isIdentifier(owner) && owner.text === 'Bun')) &&
        call.arguments[0] !== undefined && hasLiteral(call.arguments[0], markdownPath);
    });
    if (rawReads.length === 0) continue;

    const rawNodes = new Set<ts.Node>(rawReads);
    const selected = new Set<ts.Node>();
    const takeOrigin = (node: ts.Node): boolean => {
      if (rawNodes.has(node)) selected.add(node);
      return false;
    };
    for (const call of calls) {
      const name = nameOf(call.expression);
      if (name === undefined) continue;
      const arg = call.arguments[0];
      const owner = receiver(call.expression);
      let document: ts.Expression | undefined;
      if (arg !== undefined && owner !== undefined) {
        if (selectors.has(name) && hasLiteral(arg, heading)) document = owner;
        else if ((name === 'exec' || name === 'test') && hasLiteral(owner, heading)) document = arg;
      }
      if (document !== undefined) reaches(document, takeOrigin);
    }
    for (const read of selected) {
      const { line } = source.getLineAndCharacterOfPosition(read.getStart(source));
      faults.push(source.fileName + ':' + (line + 1) + ': Markdown heading reads must use readDocument');
    }
  }
  return faults.sort();
}

function sourceBeforeScissors(guide: string): string {
  return guide.split('### Source before scissors\n')[1]?.split('**Patching')[0] ?? '';
}

export { rawHeadingReadFaults, sourceBeforeScissors };
