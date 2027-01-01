import { dirname, join, sep } from 'node:path';
import ts from 'typescript-api';
import { ledgerRows } from '../../src/guide.ts';

// ---------------------------------------------------------------------------
// the guide's ledger, held to what the source can print (TY16, TY17; issue #343)
// ---------------------------------------------------------------------------

/** Include local runtime adapters reached from cli.ts/src without scanning unrelated test tools. */
function runtimeRuleSources(text: ReadonlyArray<readonly [string, string]>): Array<readonly [string, string]> {
  const available = new Map(text);
  const selected = new Set(text.filter(([f]) => f === 'cli.ts' || (f.startsWith('src/') && f.endsWith('.ts'))).map(([f]) => f));
  for (const file of selected) {
    const sf = ts.createSourceFile(file, available.get(file) ?? '', ts.ScriptTarget.Latest, true);
    for (const statement of sf.statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
      if (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly) continue;
      if (ts.isExportDeclaration(statement) && statement.isTypeOnly) continue;
      const bindings = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : statement.exportClause;
      if (bindings !== undefined && (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)) && bindings.elements.length > 0 && bindings.elements.every((e) => e.isTypeOnly) && !(ts.isImportDeclaration(statement) && statement.importClause?.name !== undefined)) continue;
      const specifier = statement.moduleSpecifier;
      if (specifier === undefined || !ts.isStringLiteral(specifier) || !specifier.text.startsWith('.')) continue;
      const dependency = join(dirname(file), specifier.text).split(sep).join('/');
      if (dependency.endsWith('.ts') && available.has(dependency)) selected.add(dependency);
    }
  }
  return text.filter(([file]) => selected.has(file));
}

/**
 * Names the source spells in an upper-snake string but never prints at the
 * head of a line, so the guide owes them no row: rig-c's mesh-report row codes
 * (`MQ_…`), which `src/automesh.ts` and its kin read off rig-c's report; rig-c's
 * assertion names (`A47_…`), which `src/requirements.ts` matches in rigc's
 * lines; and the envelope stop codes (`ENVELOPE_…`), printed only inside a
 * mesh row's `residual not measurable: <bone> <CODE>` clause
 * (`src/autoenvelope.ts`). Each is a prefix with its reason, so a new name
 * under it is read the same way, and nothing else is let through.
 */
const READ_NOT_PRINTED: ReadonlyArray<readonly [RegExp, string]> = [
  [/^MQ_/, "rig-c's mesh-report row codes, read off its report"],
  [/^A\d+_/, "rig-c's assertion names, matched in rigc's lines"],
  [/^ENVELOPE_/, "the envelope stop codes, printed inside a mesh row's clause, never at a line's head"],
];

/** A rule name as the source spells one in a code: at least one underscore, so `PASS` and `FAIL` are not names. */
const SOURCE_RULE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;

/**
 * Every rule name the source can print at the head of a line, read from the
 * TypeScript syntax tree of each file (so comments are never read):
 * 1. a string literal, or a template with no substitution, that is a
 *    {@link SOURCE_RULE} name — a problem's `code`, a check line's name, a
 *    `WARN` rule — unless {@link READ_NOT_PRINTED} names its prefix;
 * 2. a problem's `code:` written as a name's head and one constant,
 *    `` code: `CHECK_${FOLD_LINE}` ``, with the constant resolved to its literal
 *    anywhere in the sources (one that does not resolve is an `unread` fault,
 *    never skipped);
 * 3. the rule a literal `FAIL  RULE:` line head spells (`USAGE`, `NOT_IMPLEMENTED`).
 */
function emittableRules(sources: ReadonlyArray<readonly [string, string]>): { names: Map<string, string[]>; unread: string[] } {
  const names = new Map<string, string[]>();
  const unread: string[] = [];
  const consts = new Map<string, string>();
  const trees = sources.map(([f, t]) => [f, ts.createSourceFile(f, t, ts.ScriptTarget.Latest, true)] as const);
  const each = (n: ts.Node, visit: (x: ts.Node) => void): void => {
    visit(n);
    n.forEachChild((c) => each(c, visit));
  };
  for (const [, sf] of trees) {
    each(sf, (n) => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer !== undefined && (ts.isStringLiteral(n.initializer) || ts.isNoSubstitutionTemplateLiteral(n.initializer))) consts.set(n.name.text, n.initializer.text);
    });
  }
  const add = (name: string, at: string): void => {
    if (READ_NOT_PRINTED.some(([re]) => re.test(name))) return;
    names.set(name, [...(names.get(name) ?? []), at]);
  };
  for (const [f, sf] of trees) {
    each(sf, (n) => {
      const at = `${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
        if (SOURCE_RULE.test(n.text)) add(n.text, at);
        for (const m of n.text.matchAll(/FAIL {2}([A-Z][A-Z0-9_]*): /g)) add(m[1], at);
      } else if (ts.isTemplateExpression(n)) {
        for (const part of [n.head.text, ...n.templateSpans.map((s) => s.literal.text)]) for (const m of part.matchAll(/FAIL {2}([A-Z][A-Z0-9_]*): /g)) add(m[1], at);
        const span = n.templateSpans[0];
        const isCode = ts.isPropertyAssignment(n.parent) && ts.isIdentifier(n.parent.name) && n.parent.name.text === 'code';
        if (isCode && n.templateSpans.length === 1 && /^[A-Z][A-Z0-9_]*_$/.test(n.head.text) && span.literal.text === '') {
          const value = ts.isIdentifier(span.expression) ? consts.get(span.expression.text) : undefined;
          if (value !== undefined && SOURCE_RULE.test(`${n.head.text}${value}`)) add(`${n.head.text}${value}`, at);
          else unread.push(`${at} ${n.getText()}`);
        }
      }
    });
  }
  return { names, unread };
}

/**
 * The codes rig-c's mesh library throws (`MeshReductionError`), which this
 * package quotes inside its own lines — `AUTO_MESH_INPUT`, `AUTO_MESH_MOTION_INPUT`,
 * `MESH_DRAFT_COMPARE` and an automatic mesh's residual clause — so their rows
 * are this package's guide's (HQ's ruling on issue #343). Read from the
 * installed rig-c's syntax tree: each file that throws one, every string
 * literal handed as the first argument to `new MeshReductionError(…)` or to the
 * file's own thrower `refuse(…)`. Empty unless the sources catch the error by
 * name, since only then is a code quoted.
 */
function quotedRigcCodes(rigc: ReadonlyArray<readonly [string, string]>, sources: ReadonlyArray<readonly [string, string]>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!sources.some(([, t]) => /instanceof MeshReductionError\b/.test(t))) return out;
  for (const [f, t] of rigc) {
    if (!t.includes('new MeshReductionError(') && !/^src[\\/]mesh/.test(f)) continue;
    const sf = ts.createSourceFile(f, t, ts.ScriptTarget.Latest, true);
    const visit = (n: ts.Node): void => {
      const callee = ts.isCallExpression(n) && ts.isIdentifier(n.expression) ? n.expression.text : ts.isNewExpression(n) && ts.isIdentifier(n.expression) ? n.expression.text : null;
      const first = (ts.isCallExpression(n) || ts.isNewExpression(n)) ? n.arguments?.[0] : undefined;
      if ((callee === 'refuse' || callee === 'MeshReductionError') && first !== undefined && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) && SOURCE_RULE.test(first.text)) {
        out.set(first.text, [...(out.get(first.text) ?? []), `rig-c ${f}:${sf.getLineAndCharacterOfPosition(first.getStart()).line + 1}`]);
      }
      n.forEachChild(visit);
    };
    visit(sf);
  }
  return out;
}

/** What is wrong between the names the source can print (rig-c's quoted mesh codes among them) and the guide's ledger rows, one sentence each. */
function ledgerDrift(sources: ReadonlyArray<readonly [string, string]>, guide: string, rigc: ReadonlyArray<readonly [string, string]> = []): { faults: string[]; emitted: number; named: number; rows: number; quoted: number } {
  const { names, unread } = emittableRules(sources);
  const quoted = quotedRigcCodes(rigc, sources);
  for (const [n, at] of quoted) names.set(n, [...(names.get(n) ?? []), ...at]);
  const rows = ledgerRows(guide);
  const onRows = new Map<string, number[]>();
  for (const r of rows) for (const n of r.names) onRows.set(n, [...(onRows.get(n) ?? []), r.line]);
  const faults = [
    ...unread.map((u) => `a name template whose constant does not resolve: ${u}`),
    ...[...names.keys()].sort().filter((n) => !onRows.has(n)).map((n) => `${n} is printed by ${names.get(n)?.[0]} and no row names it`),
    ...[...onRows.keys()].sort().filter((n) => !names.has(n)).map((n) => `${n} is named by the row at line ${onRows.get(n)?.join(', ')} and the source cannot print it`),
    ...[...onRows].filter(([, ls]) => ls.length > 1).map(([n, ls]) => `${n} is named by ${ls.length} rows, at lines ${ls.join(', ')}; one is required`),
    ...rows.filter((r) => r.anchors.join() !== r.names.join()).map((r) => `the row at line ${r.line} names ${r.names.join(', ')} and its first cell starts with the anchor(s) ${r.anchors.join(', ') || 'none'}; <a id="NAME"></a> for each name, in order, is required`),
  ];
  return { faults, emitted: names.size, named: onRows.size, rows: rows.length, quoted: quoted.size };
}

/**
 * The FAIL lines the source prints without the guide's pointer: a string or
 * template holding `FAIL  ` (two spaces, a line's head) outside `failLine` in
 * `src/errors.ts`, unless the same template ends with `guidePointer(…)`.
 */
function pointerless(sources: ReadonlyArray<readonly [string, string]>): string[] {
  const out: string[] = [];
  for (const [f, t] of sources) {
    const sf = ts.createSourceFile(f, t, ts.ScriptTarget.Latest, true);
    const visit = (n: ts.Node): void => {
      const holds = ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) ? n.text.includes('FAIL  ') : ts.isTemplateExpression(n) ? [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].some((x) => x.includes('FAIL  ')) : false;
      if (holds) {
        const inFailLine = f === 'src/errors.ts' && ts.findAncestor(n, (a) => ts.isFunctionDeclaration(a) && a.name?.text === 'failLine') !== undefined;
        const last = ts.isTemplateExpression(n) ? n.templateSpans[n.templateSpans.length - 1] : undefined;
        const ends = last !== undefined && last.literal.text === '' && ts.isCallExpression(last.expression) && ts.isIdentifier(last.expression.expression) && last.expression.expression.text === 'guidePointer';
        if (!inFailLine && !ends) out.push(`${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
        return;
      }
      n.forEachChild(visit);
    };
    visit(sf);
  }
  return out;
}

export { runtimeRuleSources, emittableRules, ledgerDrift, pointerless };
