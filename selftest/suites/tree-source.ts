import ts from 'typescript-api';

const SELFTEST_SOURCE_FILE = /^(?:selftest\.ts|selftest\/.*\.ts)$/;

/** Every `any` keyword a TypeScript file writes, with its line and whether an eslint-disable bracket covers it. */
function anyKeywords(name: string, text: string): Array<{ line: number; bracketed: boolean }> {
  const sf = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const lines: number[] = [];
  const visit = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) lines.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  const src = text.split('\n');
  const open = (l: string): boolean => /eslint-disable\s+@typescript-eslint\/no-explicit-any/.test(l) && !/eslint-disable-(next-)?line/.test(l);
  const close = (l: string): boolean => /eslint-enable\s+@typescript-eslint\/no-explicit-any/.test(l);
  return lines.map((line) => {
    let inside = false;
    for (let i = 0; i < line - 1; i++) {
      if (open(src[i])) inside = true;
      if (close(src[i])) inside = false;
    }
    return { line, bracketed: inside };
  });
}

/** The code with every comment and every string, template and regex body blanked, offsets kept. */
function codeOnly(name: string, text: string): string {
  const sf = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const chars = text.split('');
  const blank = (from: number, to: number): void => {
    for (let i = from; i < to; i++) if (chars[i] !== '\n') chars[i] = ' ';
  };
  const seen = new Set<number>();
  const comments = (pos: number): void => {
    for (const r of [...(ts.getLeadingCommentRanges(text, pos) ?? []), ...(ts.getTrailingCommentRanges(text, pos) ?? [])]) {
      if (seen.has(r.pos)) continue;
      seen.add(r.pos);
      blank(r.pos, r.end);
    }
  };
  const visit = (node: ts.Node): void => {
    comments(node.pos);
    comments(node.end);
    const literal =
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isRegularExpressionLiteral(node);
    if (literal) blank(node.getStart(sf) + 1, node.end - 1);
    for (const child of node.getChildren(sf)) visit(child);
  };
  visit(sf);
  return chars.join('');
}

const IMPURE: Array<[RegExp, string]> = [
  [/\bDate\s*\.\s*now\b|\bnew\s+Date\b/, 'reads the clock'],
  [/\bperformance\s*\.\s*now\b/, 'reads the clock'],
  [/\bMath\s*\.\s*random\b|\bcrypto\s*\.\s*(getRandomValues|randomUUID)\b/, 'draws randomness'],
  [/\bfetch\s*\(|\bWebSocket\b|\bXMLHttpRequest\b/, 'opens the network'],
  [/\bfrom\s+['"]node:(http|https|net|dns|tls|dgram|child_process)['"]/, 'imports a network or process module'],
];

function impurityIn(code: string, imports: string): string | null {
  for (const [re, what] of IMPURE) if (re.test(what.startsWith('imports') ? imports : code)) return what;
  return null;
}

const SUMMARY_START = '// the summary' + ' begins here';
const SUMMARY_END = '// the summary' + ' ends here';

/** Digits written into the summary's literal text — a figure typed rather than counted. */
function typedFigures(region: string): string[] {
  const sf = ts.createSourceFile('summary.ts', region, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const hits: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      if (/\d/.test(node.text)) hits.push(node.text.trim());
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

/** Top-level numeric constants only the summary region reads — a hand-kept figure one hop away. */
function summaryOnlyConstants(source: string, from: number, to: number): string[] {
  const sf = ts.createSourceFile('selftest.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const numeric = new Map<string, number>();
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (ts.isIdentifier(d.name) && d.initializer !== undefined && ts.isNumericLiteral(d.initializer)) numeric.set(d.name.text, d.name.getStart(sf));
    }
  }
  const inside = new Set<string>();
  const outside = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && numeric.has(node.text) && node.getStart(sf) !== numeric.get(node.text)) {
      const at = node.getStart(sf);
      (at >= from && at < to ? inside : outside).add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...inside].filter((k) => !outside.has(k));
}

export { SELFTEST_SOURCE_FILE, anyKeywords, codeOnly, impurityIn, SUMMARY_START, SUMMARY_END, typedFigures, summaryOnlyConstants };
