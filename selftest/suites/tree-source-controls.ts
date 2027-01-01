import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript-api';
import { cropToSpineY } from '../../src/coords.ts';
import { edgeLength } from '../../src/instruments.ts';
import type { FixtureCaseReporter } from '../../selftest.ts';
import {
  SELFTEST_SOURCE_FILE, anyKeywords, codeOnly, impurityIn, SUMMARY_START, SUMMARY_END, typedFigures,
  summaryOnlyConstants,
} from './tree-source.ts';

type SourceDependencies = Pick<typeof import('../../selftest.ts'), 'ROOT' | 'FORBIDDEN_NAMES' | 'RIGC_PACKAGE' | 'scanText' | 'temp'>;

const HANGUL = new RegExp(
  `[${String.fromCharCode(0x1100)}-${String.fromCharCode(0x11ff)}${String.fromCharCode(0x3130)}-${String.fromCharCode(0x318f)}${String.fromCharCode(0xac00)}-${String.fromCharCode(0xd7a3)}]`,
);
const LAN_PREFIX = ['192', '168', ''].join('.');

function remeshApiExportFaults(path: string, source: string | undefined): string[] {
  if (source === undefined) return [`${path}: source file missing`];
  const expected = new Map([['ApplyMeshEditActInput', 'type-only'], ['RemeshResult', 'type-only'], ['applyMeshEditAct', 'runtime']]);
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const exports = new Map<string, string>();
  const bindingNames = (name: ts.BindingName): string[] => ts.isIdentifier(name)
    ? [name.text]
    : name.elements.flatMap((element) => ts.isBindingElement(element) ? bindingNames(element.name) : []);
  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      const kind = statement.isTypeOnly ? 'type-only' : 'runtime';
      if (clause === undefined) exports.set('*', kind);
      else if (ts.isNamespaceExport(clause)) exports.set(clause.name.text, kind);
      else for (const element of clause.elements) exports.set(element.name.text, element.isTypeOnly ? 'type-only' : kind);
      continue;
    }
    if (ts.isExportAssignment(statement)) {
      exports.set(statement.isExportEquals ? 'export =' : 'default', 'runtime');
      continue;
    }
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) ?? [] : [];
    if (!modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)) exports.set('default', 'runtime');
    else if (ts.isVariableStatement(statement)) {
      for (const variable of statement.declarationList.declarations) {
        for (const name of bindingNames(variable.name)) exports.set(name, 'runtime');
      }
    } else if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement)) {
      const kind = ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) ? 'type-only' : 'runtime';
      if (statement.name !== undefined) exports.set(statement.name.text, kind);
    }
  }
  return [
    ...[...expected].flatMap(([name, kind]) => {
      const found = exports.get(name);
      if (found === undefined) return [`${path}: missing export ${name}`];
      return found === kind ? [] : [`${path}: ${name} is ${found}; expected ${kind}`];
    }),
    ...[...exports.keys()].filter((name) => !expected.has(name)).sort().map((name) => `${path}: unexpected export ${name}`),
  ];
}

export function runTreeSourceCases(
  text: ReadonlyArray<readonly [string, string]>,
  say: FixtureCaseReporter,
  forbiddenNameIn: (text: string) => string | null,
  { ROOT, FORBIDDEN_NAMES, RIGC_PACKAGE, scanText, temp }: SourceDependencies,
): { files: string[] } {
  const sources = text.filter(([f]) => f === 'cli.ts' || (f.startsWith('src/') && f.endsWith('.ts')));
  const loose = sources.flatMap(([f, t]) => anyKeywords(f, t).map((a) => `${f}:${a.line}`));
  const selftestAny = text.filter(([f]) => SELFTEST_SOURCE_FILE.test(f))
    .flatMap(([f, t]) => anyKeywords(f, t).filter((a) => !a.bracketed).map((a) => `${f}:${a.line}`));
  const rootAnyCount = selftestAny.filter(f => f.startsWith('selftest.ts:')).length;
  const moduleAny = selftestAny.filter(f => f.startsWith('selftest/'));
  const plantAny = anyKeywords('plant.ts', 'const x: number = 1;\nexport const y = x as any;\n');
  const plantBracketed = anyKeywords(
    'plant.ts',
    '/* eslint-disable @typescript-eslint/no-explicit-any */\nconst y = 1 as any;\n/* eslint-enable @typescript-eslint/no-explicit-any */\nconst z = 2 as any;\n',
  );
  say(
    'TY01_NO_ANY_IN_SRC_OR_CLI_AND_NONE_OUTSIDE_THE_BRACKETS_IN_SELFTEST',
    sources.length > 0 && loose.length === 0 && selftestAny.length === 0 && plantAny.length === 1 && plantBracketed.map((a) => a.bracketed).join(',') === 'true,false',
    `${sources.length} file(s) in src/ and cli.ts with ${loose.length} \`any\`${loose.length > 0 ? ` at ${loose.join(', ')}` : ''}; selftest.ts outside a bracket: ${rootAnyCount}` +
      (moduleAny.length > 0 ? `; selftest/ outside a bracket: ${moduleAny.length} at ${moduleAny.join(', ')}` : '') +
      `; a planted \`as any\` is found (${plantAny.length}) and a bracket covers only what it brackets`,
    'bun lint enforces the rule; this is the half it cannot state — that any exemption in selftest.ts is exactly as wide as its brackets',
  );

  const hangul = scanText(text, (t) => (HANGUL.test(t) ? 'holds Hangul' : null));
  const plantHangul = scanText([['plant.md', `note ${String.fromCharCode(0xd55c)}`]], (t) => (HANGUL.test(t) ? 'holds Hangul' : null));
  say(
    'TY02_NO_TRACKED_FILE_HOLDS_KOREAN_TEXT',
    hangul.length === 0 && plantHangul.length === 1,
    `${text.length} text file(s): ${hangul.length === 0 ? 'none holds Hangul' : hangul.join('; ')}; a planted syllable is found (${plantHangul.length})`,
    'the repository is English only; a note meant for one reader lives somewhere untracked',
  );

  const lan = scanText(text, (t) => (t.includes(LAN_PREFIX) ? `holds ${LAN_PREFIX}` : null));
  const plantLan = scanText([['plant.ts', `const host = 'http://${LAN_PREFIX}1.2:8188';`]], (t) => (t.includes(LAN_PREFIX) ? 'hit' : null));
  say(
    'TY03_NO_TRACKED_FILE_HOLDS_A_LAN_ADDRESS',
    lan.length === 0 && plantLan.length === 1,
    `${text.length} text file(s): ${lan.length === 0 ? 'no private-range address' : lan.join('; ')}; a planted one is found (${plantLan.length})`,
    "the GPU box a run used is the user's machine, not a default; a host comes from the environment or a flag",
  );

  const names = scanText(text, forbiddenNameIn);
  const plantName = scanText([['plant.md', `the ${FORBIDDEN_NAMES[0]} rig`]], forbiddenNameIn);
  const blockOnly = forbiddenNameIn(readFileSync(join(ROOT, 'selftest.ts'), 'utf8'));
  say(
    'TY04_NO_PRIVATE_CHARACTER_NAME_OUTSIDE_THE_MARKED_BLOCK',
    names.length === 0 && plantName.length === 1 && blockOnly === null && FORBIDDEN_NAMES.length > 0,
    `${FORBIDDEN_NAMES.length} name(s) over ${text.length} file(s): ${names.length === 0 ? 'none found' : names.join('; ')}; a planted one is found (${plantName.length})`,
    'the port is verified against a private corpus that never enters this tree; its names are the easiest part of it to leak',
  );

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { files: string[] };
  const absent = pkg.files.filter((f) => !existsSync(join(ROOT, f)));
  const plantFiles = [...pkg.files, 'tools/not-here.ts'].filter((f) => !existsSync(join(ROOT, f)));
  say(
    'TY05_EVERY_FILES_ENTRY_IN_PACKAGE_JSON_EXISTS',
    pkg.files.length > 0 && absent.length === 0 && plantFiles.length === 1,
    `${pkg.files.length} entr(ies) in files: ${absent.length === 0 ? 'all present' : `absent: ${absent.join(', ')}`}; a planted entry is reported (${plantFiles.length})`,
    'an entry whose file is gone drops out of the published package with no error; the smoke catches the other direction',
  );

  const pure = sources.filter(([f]) => f.startsWith('src/') && !f.startsWith('src/comfy/'));
  const impure = pure.map(([f, t]) => [f, impurityIn(codeOnly(f, t), t)] as const).filter(([, w]) => w !== null);
  const plantImpure = impurityIn(codeOnly('plant.ts', 'export const t = Date.now();'), '');
  const plantQuiet = impurityIn(codeOnly('plant.ts', '// Date.now() is refused here\nexport const t = "Math.random";\n'), '');
  say(
    'TY06_SRC_IS_PURE_OUTSIDE_SRC_COMFY',
    pure.length > 0 && impure.length === 0 && plantImpure !== null && plantQuiet === null,
    `${pure.length} file(s): ${impure.length === 0 ? 'no clock, randomness or network' : impure.map(([f, w]) => `${f} ${w}`).join('; ')}; a planted Date.now() is found, and the same words in a comment and a string are not`,
    'determinism is a contract: a stage that read the clock or the network could not promise the same bytes twice',
  );

  const importers = sources.filter(([, t]) => t.includes("'@rig-c/core/transform'")).map(([f]) => f);
  say(
    'TY07_ONLY_SRC_COORDS_IMPORTS_THE_Y_FLIP',
    importers.join(',') === 'src/coords.ts' && cropToSpineY(10, 100) === 90,
    `importers of @rig-c/core/transform: ${importers.join(', ') || 'none'}; cropToSpineY(10, 100) through the door = ${cropToSpineY(10, 100)}`,
    "rig-c forbids a second copy of its coordinate conversion; one door keeps every later stage on rigc's",
  );

  // TY1445 — issue #1445: no open-coded y flip (`height - y`, `stage.y + H - y`, `H - (y - stage.y)`) in src/ outside
  // src/coords.ts. Every binary `-` in src/**/*.ts (excluding src/coords.ts) whose left operand's rightmost `+` term
  // is a height term and whose right operand is not a numeric literal must either go through cropToSpineY or match one
  // of the named non-flip expression reasons below.
  const heightTerm1445 = /^(?:H|h|rigH|cropHeight|height|[A-Za-z_$][\w$.]*\.(?:H|h|height)|[A-Za-z_$][\w$.]*(?:Size|size|_size|canvas)\[1\])$/;
  const yFlipExemptions1445: ReadonlyArray<readonly [string, (expr: string, term: string, rhs: string) => boolean]> = [
    ['height-difference', (_expr, _term, rhs) => heightTerm1445.test(rhs)],
    ['border-inset-constant', (_expr, _term, rhs) => /^[A-Z][A-Z0-9_]+$/.test(rhs)],
    ['viewport-world-top-around-cropToSpineY', (expr) => /^vp\.y\s*\+\s*vp\.height\s*-\s*\(stage\.y\s*\+\s*cropToSpineY\(/.test(expr)],
    ['union-viewport-top-offset-check', (expr) => /^y\s*\+\s*height\s*-\s*stage\.y$/.test(expr)],
    ['neighbour-stride-loop-bound', (expr) => /^h\s*-\s*dy$/.test(expr)],
    ['still-split-lower-piece-height', (expr) => /^p\.h\s*-\s*r$/.test(expr)],
  ];
  const openCodedYFlipFaults1445 = (files: ReadonlyArray<readonly [string, string]>): { faults: string[]; exempted: string[] } => {
    const faults: string[] = [];
    const exempted: string[] = [];
    const unwrap1445 = (n: ts.Expression): ts.Expression => {
      while (ts.isParenthesizedExpression(n)) n = n.expression;
      return n;
    };
    const rightTerm1445 = (n: ts.Expression): ts.Expression => {
      const u = unwrap1445(n);
      if (ts.isBinaryExpression(u) && u.operatorToken.kind === ts.SyntaxKind.PlusToken) return rightTerm1445(u.right);
      return u;
    };
    for (const [f, content] of files) {
      if (!f.startsWith('src/') || !f.endsWith('.ts') || f === 'src/coords.ts') continue;
      const sf = ts.createSourceFile(f, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const visit = (node: ts.Node): void => {
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.MinusToken) {
          const term = rightTerm1445(node.left).getText(sf).trim();
          const rhs = unwrap1445(node.right).getText(sf).trim();
          if (heightTerm1445.test(term) && !/^\d+(?:\.\d+)?$/.test(rhs)) {
            const expr = node.getText(sf).replace(/\s+/g, ' ').trim();
            const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
            const why = yFlipExemptions1445.find(([, fn]) => fn(expr, term, rhs))?.[0];
            if (why !== undefined) exempted.push(`${f}:${line} (${why})`);
            else faults.push(`${f}:${line} open-coded y flip \`${expr}\` (route through cropToSpineY in src/coords.ts)`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    return { faults, exempted };
  };
  const yFlipLive1445 = openCodedYFlipFaults1445(sources);
  const scratch1445 = temp('y-flip-1445');
  let yFlipPlant1445: { faults: string[]; exempted: string[] } = { faults: [], exempted: [] };
  try {
    mkdirSync(join(scratch1445, 'src'), { recursive: true });
    writeFileSync(join(scratch1445, 'src', 'coords.ts'), 'export function cropToSpineY(cropY: number, cropHeight: number): number {\n  return cropHeight - cropY;\n}\n');
    writeFileSync(
      join(scratch1445, 'src', 'plant.ts'),
      'export const row = (H: number, y: number, stageY: number): number => Math.floor(H - (y - stageY) - 0.5);\nexport const dy = (H: number, Y: number, stageY: number, y0: number): number => stageY + H - (Y + 0.5) - y0;\n',
    );
    const scratchFiles1445 = readdirSync(join(scratch1445, 'src'))
      .sort()
      .map((n) => [`src/${n}`, readFileSync(join(scratch1445, 'src', n), 'utf8')] as const);
    yFlipPlant1445 = openCodedYFlipFaults1445(scratchFiles1445);
  } finally {
    rmSync(scratch1445, { recursive: true, force: true });
  }
  const expectedPlant1445 =
    'src/plant.ts:1 open-coded y flip `H - (y - stageY)` (route through cropToSpineY in src/coords.ts) | ' +
    'src/plant.ts:2 open-coded y flip `stageY + H - (Y + 0.5)` (route through cropToSpineY in src/coords.ts)';
  say(
    'TY1445_NO_OPEN_CODED_Y_FLIP_IN_SRC_OUTSIDE_SRC_COORDS',
    yFlipLive1445.faults.length === 0 &&
      yFlipExemptions1445.every(([name]) => yFlipLive1445.exempted.some((e) => e.endsWith(`(${name})`))) &&
      yFlipPlant1445.faults.join(' | ') === expectedPlant1445,
    `${sources.filter(([f]) => f.startsWith('src/') && f !== 'src/coords.ts').length} src/ file(s) outside src/coords.ts: ${yFlipLive1445.faults.length === 0 ? 'no open-coded y flip' : yFlipLive1445.faults.join('; ')} (${yFlipLive1445.exempted.length} non-flip expression(s) across ${yFlipExemptions1445.length} named reason(s)); planted under scratch src/: ${yFlipPlant1445.faults.join(' | ') || 'MISSED'}`,
    'issue #1445: TY07 holds who imports @rig-c/core/transform, and this rule refuses an open-coded height - y flip in src/ outside src/coords.ts so every y conversion goes through cropToSpineY',
  );

  // TY39 — issue #910: @rig-c/core 3.0.0 removed `./*.ts` from its exports map. No deep @rig-c/core/... file path
  // remains in the tree, and every @rig-c/core/... specifier in .ts sources resolves through a named entry in
  // @rig-c/core's exports map. Deep paths are assembled in pieces here so this file is scanned like every other.
  const rigcPkg39Path = join(ROOT, 'node_modules', RIGC_PACKAGE, 'package.json');
  const rigcExports39 = existsSync(rigcPkg39Path)
    ? ((JSON.parse(readFileSync(rigcPkg39Path, 'utf8')) as { exports?: Record<string, string> }).exports ?? {})
    : {};
  const allowedRigc39 = new Set<string>([
    `${RIGC_PACKAGE}/package.json`,
    ...Object.keys(rigcExports39)
      .filter((k) => k.startsWith('./') && !k.includes('*'))
      .map((k) => `${RIGC_PACKAGE}/${k.slice(2)}`),
  ]);
  const deepRigcRe39 = new RegExp(`${RIGC_PACKAGE}\\/(?:(?:src|tools)\\/[^\\s'"\`)]+|[^\\s'"\`)]*\\.ts\\b)|rig-c\\/(?:src|tools)\\/[^\\s'"\`)]+`);
  const specRigcRe39 = new RegExp(`['"](\\@rig-c\\/core\\/[^'"]+)['"]`, 'g');
  const deepRigcPathFaults = (files: ReadonlyArray<readonly [string, string]>, allowed: ReadonlySet<string>): string[] => {
    const faults: string[] = [];
    for (const [f, content] of files) {
      if (f === 'CHANGELOG.md') continue;
      const lines = content.split('\n');
      lines.forEach((line, idx) => {
        const hit = deepRigcRe39.exec(line);
        if (hit !== null) {
          faults.push(`${f}:${idx + 1} names deep path ${hit[0]}`);
          return;
        }
        if (f.endsWith('.ts')) {
          for (const m of line.matchAll(specRigcRe39)) {
            if (!allowed.has(m[1])) faults.push(`${f}:${idx + 1} imports unexported ${m[1]}`);
          }
        }
      });
    }
    return faults;
  };
  const deepFaults39 = deepRigcPathFaults(text, allowedRigc39);
  const plantSrcDeep39 = `${RIGC_PACKAGE}/${['src', 'rig.ts'].join('/')}`;
  const plantToolsDeep39 = `${RIGC_PACKAGE}/${['tools', 'plate.ts'].join('/')}`;
  const plantCliDeep39 = `${RIGC_PACKAGE}/${['cli', 'ts'].join('.')}`;
  const plantUnexported39 = `${RIGC_PACKAGE}/unexported-entry`;
  const plants39 = [
    deepRigcPathFaults([['src/plant.ts', `import { parseRigSpec } from '${plantSrcDeep39}';\n`]], allowedRigc39),
    deepRigcPathFaults([['tools/plant.ts', `import { encodePng } from '${plantToolsDeep39}';\n`]], allowedRigc39),
    deepRigcPathFaults([['docs/plant.md', `Read \`${plantCliDeep39}\` directly.\n`]], allowedRigc39),
    deepRigcPathFaults([['src/plant.ts', `import { x } from '${plantUnexported39}';\n`]], allowedRigc39),
    deepRigcPathFaults(
      [
        ['CHANGELOG.md', `* moved off ${plantSrcDeep39}\n`],
        ['src/plant.ts', `import { parseRigSpec } from '${RIGC_PACKAGE}/rig';\n`],
      ],
      allowedRigc39,
    ),
  ];
  say(
    'TY39_NO_DEEP_RIG_C_CORE_FILE_PATHS_REMAIN_IN_THE_TREE',
    !('./*.ts' in rigcExports39) &&
      allowedRigc39.size > 1 &&
      deepFaults39.length === 0 &&
      plants39[0].join() === `src/plant.ts:1 names deep path ${plantSrcDeep39}` &&
      plants39[1].join() === `tools/plant.ts:1 names deep path ${plantToolsDeep39}` &&
      plants39[2].join() === `docs/plant.md:1 names deep path ${plantCliDeep39}` &&
      plants39[3].join() === `src/plant.ts:1 imports unexported ${plantUnexported39}` &&
      plants39[4].length === 0,
    `${text.length} text file(s) scanned against ${allowedRigc39.size - 1} named export(s) in ${RIGC_PACKAGE} ('./*.ts' present: ${'./*.ts' in rigcExports39}): ${deepFaults39.length === 0 ? 'no deep path or unexported specifier' : deepFaults39.join('; ')}; planted: ${plants39.slice(0, 4).map((p) => p.join(', ') || 'MISSED').join(' | ')}; changelog + named entry -> ${plants39[4].join(', ') || 'quiet'}`,
    'issue #910: @rig-c/core 3.0.0 removed `./*.ts` from its exports map, so every import and doc reference must use a named entry',
  );

  const remeshApi = 'src/remesh-api.ts';
  const remeshApiFaults = remeshApiExportFaults(remeshApi, sources.find(([path]) => path === remeshApi)?.[1]);
  const apiPlant = "export { applyMeshEditAct } from './impl.ts';\nexport type { ApplyMeshEditActInput, RemeshResult } from './impl.ts';\n";
  const apiControl = remeshApiExportFaults(remeshApi, apiPlant);
  const apiMissingFile = remeshApiExportFaults(remeshApi, undefined);
  const apiMissingType = remeshApiExportFaults(remeshApi, apiPlant.replace(', RemeshResult', ''));
  const apiWrongKind = remeshApiExportFaults(remeshApi, apiPlant.replace('export {', 'export type {'));
  const apiExtra = remeshApiExportFaults(remeshApi, apiPlant + 'export const implementationDetail = 1;\n');
  const apiWildcard = remeshApiExportFaults(remeshApi, apiPlant + "export * from './impl.ts';\n");
  say(
    'TY41_REMESH_API_SOURCE_EXISTS_AND_EXPORTS_EXACTLY_THE_PROMISED_NAMES',
    remeshApiFaults.length === 0 && apiControl.length === 0 &&
      apiMissingFile.join() === `${remeshApi}: source file missing` &&
      apiMissingType.join() === `${remeshApi}: missing export RemeshResult` &&
      apiWrongKind.join() === `${remeshApi}: applyMeshEditAct is type-only; expected runtime` &&
      apiExtra.join() === `${remeshApi}: unexpected export implementationDetail` &&
      apiWildcard.join() === `${remeshApi}: unexpected export *`,
    `entry: ${remeshApiFaults.join('; ') || 'all promised names present'}; plants: ${[apiMissingFile, apiMissingType, apiWrongKind, apiExtra, apiWildcard].map((faults) => faults.join('; ') || 'MISSED').join(' | ')}`,
    'issue #1159: hold the stable Bun source entry to its documented function and types, and refuse extra or wildcard exports',
  );

  const declareCall = /(^|[^.\w$])declare\s*\(/;
  const declared = text.filter(([f]) => f.endsWith('.ts')).filter(([f, t]) => declareCall.test(codeOnly(f, t))).map(([f]) => f);
  const plantDeclare = declareCall.test(codeOnly('plant.ts', 'const declare = (n: string) => n;\ndeclare("x");\n'));
  say(
    'TY08_NO_CALL_TO_A_FUNCTION_NAMED_DECLARE',
    declared.length === 0 && plantDeclare,
    `${declared.length === 0 ? 'no declare(...) call in any .ts file' : declared.join(', ')}; a planted one is found`,
    'measured while writing the config loader: Bun strips a statement `declare(...)` as a TypeScript ambient declaration while tsc accepts it as a call, so the call vanished at run time with typecheck and lint green, and no bone was ever registered',
  );

  // Issue #279: no Math.hypot on any path that writes: Bun 1.4.2 rounds its last bit one way on macOS and another on
  // Linux (#276 measured it on bit-identical vertices), so every length is src/length.ts's edgeLength, which is
  // correctly rounded everywhere. The scan reads code only (comments and strings stripped), so the doc comments
  // that name the function stay, and it catches the identifier in any form a call could take — Math.hypot(...),
  // const { hypot } = Math, a local alias.
  const hypotWord = /\bhypot\b/;
  const hypotScanned = sources.filter(([f]) => f === 'cli.ts' || f.startsWith('src/'));
  const hypotFound = hypotScanned.filter(([f, t]) => hypotWord.test(codeOnly(f, t))).map(([f]) => f);
  const hypotPlants = ['export const d = Math.hypot(3, 4);\n', 'const { hypot } = Math;\nexport const d = hypot(3, 4);\n'].map((t) => hypotWord.test(codeOnly('plant.ts', t)));
  const hypotQuiet = hypotWord.test(codeOnly('plant.ts', '// Math.hypot rounds per platform\nexport const why = "Math.hypot";\n'));
  say(
    'TY15_NO_MATH_HYPOT_UNDER_SRC_OR_IN_CLI_TS',
    hypotScanned.length > 0 && hypotScanned.some(([f]) => f === 'cli.ts') && hypotFound.length === 0 && hypotPlants.every((x) => x) && !hypotQuiet && edgeLength(34.26716181006313, 0.5713103861783111) === 34.27192399143071,
    `${hypotScanned.length} file(s) (src/ and cli.ts): ${hypotFound.length === 0 ? 'no hypot in code' : `hypot in ${hypotFound.join(', ')}`}; planted Math.hypot(3, 4) and a destructured hypot ${hypotPlants.map((x) => (x ? 'found' : 'MISSED')).join(', ')}; the word in a comment and a string ${hypotQuiet ? 'FLAGGED' : 'not flagged'}; edgeLength on #276's edge ${edgeLength(34.26716181006313, 0.5713103861783111)}`,
    "issue #279: Math.hypot's last bit differs between Bun on macOS and on Linux, which split one check.json between two CI machines on bit-identical geometry (#276); a written byte may not depend on the platform, so the one length is sqrt(dx*dx + dy*dy) and the call is refused by name",
  );
  return pkg;
}

export function runTreeSummaryCase(
  say: FixtureCaseReporter,
  ROOT: string,
): void {
  const self = readFileSync(join(ROOT, 'selftest.ts'), 'utf8');
  const from = self.indexOf(SUMMARY_START);
  const to = from < 0 ? -1 : self.indexOf(SUMMARY_END, from);
  const region = from < 0 || to < 0 ? null : self.slice(from + SUMMARY_START.length, to);
  const typed = region === null ? null : typedFigures(region);
  const hopped = region === null ? null : summaryOnlyConstants(self, from, to);
  const plantTyped = typedFigures("console.log(`green — ${n('a')} controls, + 4 static controls`);");
  const plantDerived = typedFigures("console.log(`green — ${n('a')} controls, + ${n('b')} static controls`);");
  const miniature = `const SIX = 6;\nconst USED = 2;\nexport const w = USED + 1;\n${SUMMARY_START}\nconsole.log(SIX, USED);\n${SUMMARY_END}\n`;
  const plantHop = summaryOnlyConstants(miniature, miniature.indexOf(SUMMARY_START), miniature.indexOf(SUMMARY_END));
  say(
    'TY09_EVERY_FIGURE_IN_THE_SUMMARY_IS_COUNTED_NOT_WRITTEN',
    typed !== null && typed.length === 0 && hopped !== null && hopped.length === 0 && plantTyped.length === 1 && plantDerived.length === 0 && plantHop.join(',') === 'SIX',
    region === null
      ? 'the summary region was not found between its markers, so there is nothing to scan and no clean scan to report'
      : `the summary's literal text holds ${typed?.length ?? 0} digit(s)${typed !== null && typed.length > 0 ? `: ${typed.join(' | ')}` : ''} and ${hopped?.length ?? 0} constant(s) only it reads; a planted "+ 4" is found (${plantTyped.length}), the interpolated one is not (${plantDerived.length}), and a constant read only by a miniature summary is named (${plantHop.join(', ')})`,
    'a hand-written figure never goes red — it goes stale; the summary may state only what the run counted',
  );
}
