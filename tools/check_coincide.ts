import { CHECK_ROW_PATHS, withoutCheckRows } from '../src/checkrow.ts';
/** Hand-counted support and setup seam transmission controls and isolated source mutants (#998, #1634). */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { SETUP_SEAM_TRANSMISSION_LINE, setupSeamTransmission, setupSeamTransmissionLine, supportReport, supportLines, type SetupSeamTransmissionReport, type SupportDomain } from '../src/coincide.ts';
import { newRaster, type Mask, type Raster } from '../src/raster/types.ts';
import { writeCheckRig } from '../fixtures/checkrig.ts';
import { encodePngBytes, writePng } from '../src/raster/png.ts';
import { checkStatuses, checkSummaryLine, readCheckInputs, SOURCE_LINE, type RigcRunner } from '../src/check.ts';
import { SETUP_PAINTING_LINE } from '../src/setuppainting.ts';
import { checkStage } from '../src/build.ts';
import { PAINTING_IN_RIG_FILE, readParts, serializeParts } from '../src/parts.ts';
import { SCENE_SPEC } from '../src/scene.ts';
import { checkRowFaults } from './check_row_scope.ts';
import { readBuildReceipt } from './build-process.ts';
import { observeSetupSeamTransmission, observeSupport, supportFigure } from '../src/coincideio.ts';

type Say = (name: string, ok: boolean, detail: string) => void;
export function runCoincideChecks(dir: string, say: Say): void {
  mkdirSync(dir, { recursive: true });
  const mask = (on: (x: number, y: number) => boolean): Mask => ({ width: 6, height: 4,
    data: Uint8Array.from({ length: 24 }, (_, p) => Number(on(p % 6, Math.floor(p / 6)))) });
  const whole = mask(() => true), left = mask(x => x < 3), right = mask(x => x >= 3);
  const domain = (m: Mask): SupportDomain => ({ part: 'back', mask: m, provenance: { kind: 'cut-polygon', entry: 'assemble.cuts[0]' } });
  const parts = (back: Mask) => [{ name: 'back', mask: back }, { name: 'front', mask: right }];
  const normal = supportReport(6, 4, parts(whole), [domain(whole)], whole);
  const defect = supportReport(6, 4, parts(left), [domain(whole)], whole);
  const side = supportReport(6, 4, parts(left), [domain(left)], whole);
  const unavailable = supportReport(6, 4, parts(left), [], whole);
  const unowned = supportReport(6, 4, [{ name: 'leg', mask: left }], [], whole);
  const checks = [
    ['CK997_SUPPORT_NORMAL', normal.pairs[0].boundary_length_px === 0 && normal.unowned.area_px === 0],
    ['CK998_SUPPORT_DEFECT', defect.pairs[0].boundary_length_px === 4 && JSON.stringify(defect.pairs[0].box) === '[3,0,0,4]' && defect.pairs[0].continuation_candidate_area_px === 12 && defect.pairs[0].front === 'front' && defect.pairs[0].back === 'back'],
    ['CK999_SUPPORT_SIDE_TOUCH', side.pairs[0].boundary_length_px === 0 && side.pairs[0].continuation_candidate_area_px === 0],
    ['CK1000_SUPPORT_UNAVAILABLE', unavailable.pairs[0].status === 'unavailable' && unavailable.pairs[0].boundary_length_px === null && unavailable.coverage.measured === 0 && unavailable.coverage.total === 1 && supportLines(unavailable)[0].includes('0 of 1 pairs measured')],
    ['CK1001_SUPPORT_UNOWNED_OPEN_EDGE', unowned.unowned.status === 'measured' && unowned.unowned.area_px === 12 && JSON.stringify(withoutCheckRows(unowned.unowned.regions)) === '[{"box":[3,0,3,4],"area_px":12}]' && unowned.pairs.length === 0],
  ] as const;
  for (const [name, ok] of checks) say(name, ok, JSON.stringify({ normal, defect, side, unavailable, unowned }));

  const rawNormal = supportReport(6, 4, parts(whole), [], null);
  const rawDefect = supportReport(6, 4, parts(left), [], null);
  const rawSide = supportReport(6, 4, parts(left), [], null);
  const disjoint = supportReport(6, 4, parts(mask(x => x < 2)), [], null);
  say('CK1018_SUPPORT_RAW_NORMAL_OVERLAP', rawNormal.raw_pairs[0].overlap_area_px === 12 && rawNormal.status === 'UNCLASSIFIED', JSON.stringify(rawNormal.raw_pairs));
  say('CK1019_SUPPORT_RAW_OWNERSHIP_UNKNOWN', JSON.stringify(rawDefect) === JSON.stringify(rawSide) && rawDefect.raw_pairs[0].boundary_length_px === 4 && rawDefect.raw_pairs[0].overlap_area_px === 0 && rawDefect.raw_pairs[0].classification === 'ownership unknown, unclassified' && supportLines(rawDefect)[0].includes('1 pairs adjacent, 0 classified (no extent witness)'), JSON.stringify(rawDefect.raw_pairs));
  say('CK1020_SUPPORT_RAW_DISJOINT_ABSENT', disjoint.raw_pairs.length === 0, JSON.stringify(disjoint.raw_pairs));

  const opaque = newRaster(24, 24);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) opaque.data.set(x >= 6 && x < 18 && y >= 6 && y < 18 ? [200, 30, 20, 255] : [255, 255, 255, 255], (y * 24 + x) * 4);
  const opaqueFigure = supportFigure(opaque, 24, 24);
  say('CK1024_SUPPORT_FIGURE_REUSE', opaqueFigure.data.some(p => p !== 0) && JSON.stringify(opaqueFigure) === JSON.stringify(supportFigure(opaque, 24, 24, opaque)), 'opaque assembly painting retains nonempty source-derived mask bytes');
  const transparent = { ...opaque, data: opaque.data.slice() };
  for (let p = 3; p < transparent.data.length; p += 4) transparent.data[p] = 0;
  const directTransparent = supportFigure(transparent, 24, 24);
  say('CK1025_SUPPORT_FIGURE_TRANSPARENT_FALLBACK', directTransparent.data.every(p => p === 0) && JSON.stringify(directTransparent) === JSON.stringify(supportFigure(transparent, 24, 24, opaque)), 'transparent source recomputes white ground instead of reusing an opaque colored center');

  const transfer = { width: 2, height: 2, alpha_base64: Buffer.from([0, 1, 1, 0]).toString('base64') };
  const receipt = (figure: unknown): string => JSON.stringify({ version: 1, stage: 'assemble', kind: 'done', supportFigure: figure });
  const transferred = readBuildReceipt('assemble', 0, null, receipt(transfer));
  let badTransfer = false;
  try { readBuildReceipt('assemble', 0, null, receipt({ ...transfer, alpha_base64: Buffer.from([0, 2, 1, 0]).toString('base64') })); }
  catch (error) { badTransfer = error instanceof Error && error.message.startsWith('BUILD_STAGE_SUPPORT_FIGURE:'); }
  say('CK1021_SUPPORT_TRANSIENT_TRANSFER', transferred?.supportFigure?.data.join(',') === '0,1,1,0' && badTransfer, 'private stage receipt preserves binary alpha and refuses a planted nonbinary cell');

  const noSource = supportReport(6, 4, parts(whole), [], null);
  say('CK1007_SUPPORT_SOURCE_ABSENCE', noSource.unowned.status === 'unavailable' && noSource.unowned.area_px === null && noSource.unowned.reason?.includes('--source') === true, JSON.stringify(noSource.unowned));
  const unchanged = JSON.stringify(parts(left));
  supportReport(6, 4, parts(left), [domain(whole)], whole);
  say('CK1008_SUPPORT_INPUTS_UNCHANGED', unchanged === JSON.stringify(parts(left)) && whole.data.every(x => x === 1), 'source masks and independent domain remain byte-identical');
}

/** The source has a continuous painted leg, while its setup art ends at the
 * unowned object's edge. This gap reaches the silhouette's outside edge. */
export function runCoincideSetupChecks(dir: string, say: Say, rigc: RigcRunner): void {
  writeCheckRig(dir);
  const rigPath = join(dir, 'rig.json'), rig = JSON.parse(readFileSync(rigPath, 'utf8')) as { slots: Array<{ name: string }>; skins: { default: Record<string, unknown> } };
  rig.slots = rig.slots.filter((s: { name: string }) => s.name === 'back');
  delete rig.skins.default.front;
  writeFileSync(rigPath, JSON.stringify(rig));
  const partsPath = join(dir, 'parts.json'), manifest = JSON.parse(readFileSync(partsPath, 'utf8')) as { parts: Array<{ name: string }> };
  manifest.parts = manifest.parts.filter(p => p.name === 'back');
  writeFileSync(partsPath, JSON.stringify(manifest));
  const painting = newRaster(48, 80), art = newRaster(30, 80);
  for (let p = 0; p < 48 * 80; p++) painting.data.set([255, 255, 255, 255], p * 4);
  for (let y = 8; y < 72; y++) for (let x = 4; x < 34; x++) {
    painting.data.set([180, 60, 40, 255], (y * 48 + x) * 4);
    if (x < 19) art.data.set([180, 60, 40, 255], (y * 30 + x - 4) * 4);
  }
  writePng(join(dir, 'source.png'), painting);
  for (const folder of ['images', 'parts']) writePng(join(dir, folder, 'back.png'), art);
  const built = rigc(['build', '--rig', rigPath, '--motion', join(dir, 'motion.json'), '--out', join(dir, 'build'), '--profile', 'spine']);
  if (built.status !== 0) { say('CK1009_SUPPORT_ACTUAL_SETUP_OPEN_EDGE', false, built.out); return; }
  const input = readCheckInputs(dir, dir, join(dir, 'source.png'));
  const reading = observeSupport(join(dir, 'build'), input);
  say('CK1009_SUPPORT_ACTUAL_SETUP_OPEN_EDGE', reading.unowned.area_px === 960 &&
    JSON.stringify(withoutCheckRows(reading.unowned.regions)) === '[{"box":[19,8,15,64],"area_px":960}]', JSON.stringify(reading));
  const native = supportFigure(input.source!.painting, input.stage.width, input.stage.height);
  const reused = observeSupport(join(dir, 'build'), input, undefined, native);
  say('CK1022_SUPPORT_TRANSIENT_EQUALS_SOURCE', JSON.stringify(reused) === JSON.stringify(reading), 'transient assembly observation and fresh source path report identical bytes');
  // A declared scene mask that omits the object must not hide the observation.
  const sceneInput = { ...input, parts: input.parts === null ? null : { ...input.parts, scene: { figure_alpha_above: 127, figure_px: 960, figure_mask: 'omitted-object.png' } } };
  const reread = observeSupport(join(dir, 'build'), sceneInput);
  say('CK1010_SUPPORT_SCENE_OMISSION_CANNOT_HIDE_UNOWNED', JSON.stringify(reading) === JSON.stringify(reread), JSON.stringify(reread.unowned));
  runSetupSeamTransmissionChecks(join(dir, 'seam-transmission'), say, rigc);
}

export function runCoincideMutants(dir: string, say: Say): void {
  mkdirSync(dir, { recursive: true });
  // Mutants are written to isolated scratch modules. The measured source stays
  // untouched. Each is actually imported and executed by a separate Bun process.
  const sourcePath = resolve(import.meta.dir, '../src/coincide.ts');
  const original = readFileSync(sourcePath, 'utf8');
  const imports = (s: string): string => s.replace(/from '(\.\/[^']+)'/g,
    (_match, relative: string) => `from '${pathToFileURL(resolve(import.meta.dir, '../src', relative)).href}'`);
  const mutants = [
    ['TY818_SUPPORT_NORMAL_MUTANT', 'B.mask.data[b] !== 0 || ', '', 'whole', 'whole', 'r.pairs[0].boundary_length_px === 0'],
    ['TY819_SUPPORT_DEFECT_MUTANT', 'length++;', 'length += 0;', 'left', 'whole', 'r.pairs[0].boundary_length_px === 4'],
    ['TY820_SUPPORT_SIDE_TOUCH_MUTANT', ' || domain.mask.data[a] === 0 || domain.mask.data[b] === 0', '', 'left', 'left', 'r.pairs[0].boundary_length_px === 0'],
    ['TY821_SUPPORT_UNAVAILABLE_MUTANT', 'domains.find(d => d.part === B.name)', 'domains.find(d => d.part === B.name) ?? { mask: B.mask }', 'left', 'none', 'r.pairs[0].status === "unavailable" && r.pairs[0].boundary_length_px === null'],
    ['TY822_SUPPORT_UNOWNED_MUTANT', 'missing[p] = 0;', 'missing[p] = missing[p];', 'left', 'unowned', 'r.unowned.area_px === 12'],
  ];
  for (const [name, before, after, back, support, predicate] of mutants) {
    const path = join(dir, name + '.ts');
    const changed = original.replace(before, after);
    writeFileSync(path, imports(changed));
    const script = `import { supportReport } from ${JSON.stringify(pathToFileURL(path).href)};
      const m = f => ({width:6,height:4,data:Uint8Array.from({length:24},(_,p)=>+f(p%6))});
      const whole=m(()=>true), left=m(x=>x<3), right=m(x=>x>=3);
      const parts=${support === 'unowned' ? '[{name:"leg",mask:left}]' : `[{name:"back",mask:${back}},{name:"front",mask:right}]`};
      const domains=${support === 'none' || support === 'unowned' ? '[]' : `[{part:"back",mask:${support},provenance:{kind:"cut-polygon",entry:"assemble.cuts[0]"}}]`};
      const r=supportReport(6,4,parts,domains,whole); console.log(JSON.stringify({survives:${predicate},r}));`;
    const run = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8' });
    const output: { survives?: boolean } = run.status === 0 ? JSON.parse(run.stdout) : {};
    say(name, changed !== original && run.status === 0 && output.survives === false,
      `isolated mutant exit ${run.status}; ${run.stdout.trim()} ${run.stderr.trim()}`);
  }
}

function solidRaster(width: number, height: number, r: number, g: number, b: number, a = 255): Raster {
  const out = newRaster(width, height);
  for (let p = 0; p < width * height; p++) out.data.set([r, g, b, a], p * 4);
  return out;
}

/** Hand-computed and end-to-end setup seam transmission controls (#1634). */
export function runSetupSeamTransmissionChecks(dir: string, say: Say, rigc: RigcRunner): void {
  mkdirSync(dir, { recursive: true });
  const stage = { x: -4, y: 0, width: 8, height: 4 };
  const W = stage.width, H = stage.height, n = W * H;
  const makeFixture = (opts?: {
    breakRow1?: boolean;
    darkerOnly?: boolean;
    extendUnder?: boolean;
    thirdCover?: boolean;
  }) => {
    const underAlpha = new Uint8Array(n);
    const overAlpha = new Uint8Array(n);
    const coverAlpha = new Uint8Array(n);
    const painting = solidRaster(W, H, 50, 50, 50, 255);
    const composite = solidRaster(W, H, 232, 232, 232, 255);
    const overGrey = (rgb: number, a: number): number => Math.round((rgb * a + 232 * (255 - a)) / 255);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (x <= 2) underAlpha[p] = 255;
      else if (x === 3) underAlpha[p] = opts?.extendUnder ? 255 : opts?.thirdCover && y < 2 ? 133 : 153;
      else if (x === 4 && opts?.extendUnder) underAlpha[p] = 255;
      if (x === 4) overAlpha[p] = 204;
      else if (x >= 5) overAlpha[p] = 255;
      if (opts?.thirdCover && y < 2 && x >= 2 && x <= 5) coverAlpha[p] = 255;
      let a = underAlpha[p] / 255;
      let c = 50 * a + 232 * (1 - a);
      const oa = overAlpha[p] / 255;
      c = 50 * oa + c * (1 - oa);
      const ca = coverAlpha[p] / 255;
      c = 50 * ca + c * (1 - ca);
      let byte = Math.round(c);
      if (opts?.darkerOnly) byte = x === 3 || x === 4 ? 20 : 50;
      else if (opts?.breakRow1 && y === 1 && (x === 3 || x === 4)) byte = 50;
      else if (!opts?.extendUnder && !opts?.thirdCover && y === 3 && x === 5) byte = 20;
      else if (!opts?.extendUnder && !opts?.thirdCover && x === 3) byte = overGrey(50, 153);
      else if (!opts?.extendUnder && !opts?.thirdCover && x === 4) byte = overGrey(50, 204);
      composite.data.set([byte, byte, byte, 255], p * 4);
    }
    const pieces = [
      { slot: 'under', alpha: underAlpha },
      { slot: 'over', alpha: overAlpha },
      ...(opts?.thirdCover ? [{ slot: 'cover', alpha: coverAlpha }] : []),
    ];
    return setupSeamTransmission(stage, pieces, composite, painting);
  };

  // 1. Exact hand-computed JSON row (including key order) and console line; extended under-piece is the clean negative.
  const exact = makeFixture();
  const extended = makeFixture({ extendUnder: true });
  const expectedRow = {
    under: 'under',
    over: 'over',
    longest_lighter_run_px: 4,
    lighter_px: 8,
    world_box: [-2, 0, 2, 4],
    edge_length_px: 4,
    sampled_px: 16,
    painting_eligible_px: 16,
    darker_px: 1,
    worst_transmission: 0.4,
    row_scope: 'pair',
    row_kind: 'evidence',
    row_subjects: ['under', 'over'],
  };
  const expectedKeys = 'under,over,longest_lighter_run_px,lighter_px,world_box,edge_length_px,sampled_px,painting_eligible_px,darker_px,worst_transmission,row_scope,row_kind,row_subjects';
  const expectedLine = '  REPORTED  SETUP_SEAM_TRANSMISSION: under "under", over "over" — longest lighter run 4 px, 8 lighter px, world box [-2, 0, 2, 4]; 4 shared edge px, 16 sampled px, worst pair transmission 0.400000; 1 pair(s) have a lighter run';
  say('CK1634_SEAM_TRANSMISSION_EXACT_ROW_AND_LINE',
    exact.status === 'REPORTED' &&
      exact.rows.length === 1 &&
      Object.keys(exact.rows[0]).join(',') === expectedKeys &&
      JSON.stringify(exact.rows[0]) === JSON.stringify(expectedRow) &&
      setupSeamTransmissionLine(exact) === expectedLine &&
      extended.rows.length === 0,
    JSON.stringify({ exact, line: setupSeamTransmissionLine(exact), extendedRows: extended.rows.length }));

  // 2. Planted break shortens the run (4 -> 2), and a 3-arm junction counts a simple path rather than all occupied segments.
  const broken = makeFixture({ breakRow1: true });
  const jStage = { x: 0, y: 0, width: 7, height: 7 };
  const jUnder = new Uint8Array(49), jOver = new Uint8Array(49);
  const jPaint = solidRaster(7, 7, 40, 40, 40, 255), jComp = solidRaster(7, 7, 40, 40, 40, 255);
  // Three length-2 arms plus the (3,2)/(3,3) cross-step meeting at (3, 3) (7 shared segments total, longest simple path 5):
  for (const [x, y] of [[2, 1], [2, 2], [1, 2], [3, 3], [3, 4]] as const) jUnder[y * 7 + x] = 200;
  for (const [x, y] of [[3, 1], [3, 2], [1, 3], [2, 3], [2, 4]] as const) jOver[y * 7 + x] = 200;
  for (let p = 0; p < 49; p++) if (jUnder[p] > 0 || jOver[p] > 0) jComp.data.set([180, 180, 180, 255], p * 4);
  const junction = setupSeamTransmission(jStage, [{ slot: 'u', alpha: jUnder }, { slot: 'o', alpha: jOver }], jComp, jPaint);
  say('CK1634_SEAM_TRANSMISSION_PLANTED_BREAK_SHORTENS_RUN',
    broken.rows.length === 1 &&
      broken.rows[0].edge_length_px === 4 &&
      broken.rows[0].lighter_px === 6 &&
      broken.rows[0].longest_lighter_run_px === 2 &&
      exact.rows[0].longest_lighter_run_px === 4 &&
      junction.rows.length === 1 &&
      junction.rows[0].edge_length_px === 7 &&
      junction.rows[0].longest_lighter_run_px === 5,
    JSON.stringify({ unbroken: exact.rows[0]?.longest_lighter_run_px, broken: broken.rows[0], junction: junction.rows[0] }));

  // 3. Darker-only shared edge gives run 0 and omits the row.
  const darkerOnly = makeFixture({ darkerOnly: true });
  const emptyLine = '  REPORTED  SETUP_SEAM_TRANSMISSION: no shared edge has a lighter run';
  say('CK1634_SEAM_TRANSMISSION_DARKER_ONLY_HAS_NO_ROW',
    darkerOnly.status === 'REPORTED' &&
      darkerOnly.rows.length === 0 &&
      setupSeamTransmissionLine(darkerOnly) === emptyLine &&
      exact.rows.length === 1,
    JSON.stringify({ darkerOnly, line: setupSeamTransmissionLine(darkerOnly) }));

  // 5 (unit half) + 5 (pipeline half below): third covering piece hides rows 0..1 in the composite while raw pair transmission (1 - 133/255) = 122/255 = 0.478431 remains on (under, over).
  const covered = makeFixture({ thirdCover: true });
  const underOverCovered = covered.rows.find(r => r.under === 'under' && r.over === 'over');
  const expectedRawTrans = Number(((1 - 133 / 255) * 1).toFixed(6));
  say('CK1634_SEAM_TRANSMISSION_THIRD_PIECE_KEEPS_RAW_PAIR_TRANSMISSION',
    underOverCovered !== undefined &&
      underOverCovered.longest_lighter_run_px === 2 &&
      underOverCovered.worst_transmission === expectedRawTrans &&
      underOverCovered.worst_transmission > exact.rows[0].worst_transmission,
    JSON.stringify({ underOverCovered, expectedRawTrans, uncoveredWorst: exact.rows[0]?.worst_transmission }));

  // End-to-end check, registered-empty, non-normal blend exclusion, verdict invariance, unregistered byte-identity (check + bare --source + compose), and row-schema checks.
  const cliPath = resolve(import.meta.dir, '../cli.ts');
  const charDir = join(dir, 'char');
  mkdirSync(join(charDir, 'rig'), { recursive: true });
  writeCheckRig(join(charDir, 'rig'));
  // Move slots and idle track from shared root to a child bone "body" so compose accepts the character (SCENE_ROOT_SHARED).
  const baseRigDoc = JSON.parse(readFileSync(join(charDir, 'rig', 'rig.json'), 'utf8')) as {
    bones: Array<Record<string, unknown>>;
    slots: Array<Record<string, unknown>>;
  };
  baseRigDoc.bones.push({ name: 'body', parent: 'root', x: 0, y: 0 });
  for (const sl of baseRigDoc.slots) sl.bone = 'body';
  writeFileSync(join(charDir, 'rig', 'rig.json'), `${JSON.stringify(baseRigDoc, null, 2)}\n`);
  const baseMotionDoc = JSON.parse(readFileSync(join(charDir, 'rig', 'motion.json'), 'utf8')) as {
    animations: { idle: { tracks: Array<Record<string, unknown>> } };
  };
  for (const tr of baseMotionDoc.animations.idle.tracks) if (tr.bone === 'root') tr.bone = 'body';
  writeFileSync(join(charDir, 'rig', 'motion.json'), `${JSON.stringify(baseMotionDoc, null, 2)}\n`);
  // Place parts.json and parts/ at charDir (build layout) without painting_in_rig.
  cpSync(join(charDir, 'rig', 'parts.json'), join(charDir, 'parts.json'));
  cpSync(join(charDir, 'rig', 'parts'), join(charDir, 'parts'), { recursive: true });
  // Make back (x 4..23) and front (x 24..43) abut along x=24, y 20..59 with soft alpha 160 at the seam so a dark painting sees a lighter run while a white painting sees none.
  const RW = 48, RH = 80;
  const backImg = newRaster(30, 80), frontImg = newRaster(26, 40);
  for (let y = 0; y < 80; y++) for (let x = 0; x < 20; x++) {
    const a = x === 19 && y >= 20 && y < 60 ? 160 : 255;
    backImg.data.set([40, 40, 40, a], (y * 30 + x) * 4);
  }
  for (let y = 0; y < 40; y++) for (let x = 6; x < 26; x++) {
    const a = x === 6 ? 160 : 255;
    frontImg.data.set([40, 40, 40, a], (y * 26 + x) * 4);
  }
  for (const base of [join(charDir, 'rig', 'images'), join(charDir, 'rig', 'parts'), join(charDir, 'parts')]) {
    writePng(join(base, 'back.png'), backImg);
    writePng(join(base, 'front.png'), frontImg);
  }

  const runCheckStage = (rigPath: string, partsHome: string | undefined, outPath: string, source?: string, requirements?: string) => {
    const lines: string[] = [];
    const report = checkStage({
      rig: rigPath,
      ...(partsHome === undefined ? {} : { parts: partsHome }),
      ...(source === undefined ? {} : { source }),
      ...(requirements === undefined ? {} : { requirements }),
      out: outPath,
      noExtremes: true,
    }, rigc, 'fixture-rigc', l => lines.push(l));
    return { report, lines, text: readFileSync(join(outPath, 'check.json'), 'utf8') };
  };

  // Unregistered check on charDir (no painting_in_rig, no source).
  const noPaintCheck = runCheckStage(join(charDir, 'rig'), charDir, join(charDir, 'check'));

  // Compose on charDir (no registered painting).
  const scenePath = join(dir, 'scene.json');
  writeFileSync(scenePath, `${JSON.stringify({
    spec: SCENE_SPEC,
    canvas: { width: RW, height: RH },
    characters: [{ id: 'hero', build: charDir, offset: [0, 0] }],
    order: ['hero'],
  }, null, 2)}\n`);
  const composeOut = join(dir, 'compose-out');
  const composed = spawnSync(process.execPath, [cliPath, 'compose', '--scene', scenePath, '--out', composeOut, '--output-profile', 'preview'], { encoding: 'utf8' });
  const composeCheckJson = existsSync(join(composeOut, 'check', 'check.json')) ? JSON.parse(readFileSync(join(composeOut, 'check', 'check.json'), 'utf8')) as Record<string, unknown> : null;

  // Registered painting with NO qualifying pair (white painting -> composite over 232 grey with dark parts is never lighter than 255).
  const whiteChar = join(dir, 'char-white');
  cpSync(charDir, whiteChar, { recursive: true });
  const whitePng = encodePngBytes(solidRaster(RW, RH, 255, 255, 255, 255));
  writeFileSync(join(whiteChar, PAINTING_IN_RIG_FILE), whitePng);
  const baseParts = readParts(join(whiteChar, 'parts.json'));
  writeFileSync(join(whiteChar, 'parts.json'), serializeParts({
    ...baseParts,
    painting_in_rig: { path: PAINTING_IN_RIG_FILE, sha256: createHash('sha256').update(whitePng).digest('hex'), resample: 'lanczos3-rgb-opaque' },
  }));
  const emptyRegCheck = runCheckStage(join(whiteChar, 'rig'), whiteChar, join(whiteChar, 'check-out'));
  const emptyRegBlock = emptyRegCheck.report.figures[SETUP_SEAM_TRANSMISSION_LINE];
  say('CK1634_SEAM_TRANSMISSION_REGISTERED_NO_QUALIFYING_PAIR',
    emptyRegBlock !== undefined &&
      JSON.stringify(emptyRegBlock) === '{"status":"REPORTED","rows":[]}' &&
      emptyRegCheck.lines.filter(l => l.includes(SETUP_SEAM_TRANSMISSION_LINE)).join('\n') === emptyLine,
    JSON.stringify({ block: emptyRegBlock, lines: emptyRegCheck.lines.filter(l => l.includes(SETUP_SEAM_TRANSMISSION_LINE)) }));

  // Registered painting WITH a qualifying seam (dark painting RGB 30 -> soft seam over 232 grey is lighter along all 40 shared edge px).
  const darkChar = join(dir, 'char-dark');
  cpSync(charDir, darkChar, { recursive: true });
  const darkRaster = solidRaster(RW, RH, 30, 30, 30, 255);
  const darkPng = encodePngBytes(darkRaster);
  writeFileSync(join(darkChar, PAINTING_IN_RIG_FILE), darkPng);
  writeFileSync(join(darkChar, 'parts.json'), serializeParts({
    ...baseParts,
    painting_in_rig: { path: PAINTING_IN_RIG_FILE, sha256: createHash('sha256').update(darkPng).digest('hex'), resample: 'lanczos3-rgb-opaque' },
  }));
  const activeCliOut = join(dir, 'cli-active');
  const activeCli = spawnSync(process.execPath, [cliPath, 'check', '--rig', join(darkChar, 'rig'), '--parts', darkChar, '--out', activeCliOut, '--no-extremes'], { encoding: 'utf8' });
  const activeCheck = runCheckStage(join(darkChar, 'rig'), darkChar, join(darkChar, 'check-out'));
  const activeBlock = activeCheck.report.figures[SETUP_SEAM_TRANSMISSION_LINE];
  const activeLines = activeCheck.lines.filter(l => l.includes(SETUP_SEAM_TRANSMISSION_LINE));
  // Planted failing rig with the block present: open loop still exits 1 with PASS false and only CHECK_LOOP_CLOSES in problems.
  const openChar = join(dir, 'char-open-loop');
  cpSync(darkChar, openChar, { recursive: true });
  const openMotionPath = join(openChar, 'rig', 'motion.json');
  const openMotion = JSON.parse(readFileSync(openMotionPath, 'utf8')) as { animations: { idle: { tracks: Array<{ keys: Array<{ v: number[] }> }> } } };
  openMotion.animations.idle.tracks[0].keys[2].v = [3];
  writeFileSync(openMotionPath, JSON.stringify(openMotion));
  const openCli = spawnSync(process.execPath, [cliPath, 'check', '--rig', join(openChar, 'rig'), '--parts', openChar, '--out', join(dir, 'cli-open-loop'), '--no-extremes'], { encoding: 'utf8' });
  const openJson = existsSync(join(dir, 'cli-open-loop', 'check.json')) ? JSON.parse(readFileSync(join(dir, 'cli-open-loop', 'check.json'), 'utf8')) as Record<string, unknown> : null;

  // Non-normal blend slot on the same build must be ignored as a pair member.
  const additiveRigDir = join(dir, 'additive-rig');
  cpSync(join(darkChar, 'rig'), additiveRigDir, { recursive: true });
  const addRig = JSON.parse(readFileSync(join(additiveRigDir, 'rig.json'), 'utf8')) as {
    slots: Array<Record<string, unknown>>;
    skins: { default: Record<string, unknown> };
  };
  addRig.slots.push({ name: 'glow', bone: 'root', attachment: 'glow', blend: 'additive' });
  addRig.skins.default.glow = { glow: { ...(addRig.skins.default.front as Record<string, Record<string, unknown>>).front } };
  writeFileSync(join(additiveRigDir, 'rig.json'), JSON.stringify(addRig));
  const addBuilt = rigc(['build', '--rig', join(additiveRigDir, 'rig.json'), '--motion', join(additiveRigDir, 'motion.json'), '--out', join(dir, 'additive-build'), '--profile', 'rig-play', '--pack', join(dir, 'additive-build', 'skeleton.atlas')]);
  const addObserved = addBuilt.status === 0
    ? observeSetupSeamTransmission(join(dir, 'additive-build'), readCheckInputs(additiveRigDir, darkChar), false)
    : null;

  // Bare --source vs declared setup_painting source on the unregistered rig.
  const sourcePath = join(dir, 'source-dark.png');
  writeFileSync(sourcePath, darkPng);
  const bareSource = runCheckStage(join(charDir, 'rig'), charDir, join(dir, 'bare-source'), sourcePath);
  const emptyReqPath = join(dir, 'empty-req.json');
  writeFileSync(emptyReqPath, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [] }));
  const emptyReqSource = runCheckStage(join(charDir, 'rig'), charDir, join(dir, 'empty-req-source'), sourcePath, emptyReqPath);
  const declaredReqPath = join(dir, 'declared-req.json');
  writeFileSync(declaredReqPath, JSON.stringify({
    spec: 'spine-parts-requirements/1',
    fps: 12,
    requirements: [],
    setup_painting: { rgb_tolerance: 255, regions: [{ name: 'all', box: [0, 0, RW, RH], max_pixels: RW * RH }] },
  }));
  const declaredSource = runCheckStage(join(charDir, 'rig'), charDir, join(dir, 'declared-source'), sourcePath, declaredReqPath);

  // 6. Verdict, exit code, bar_outcomes, warning tally and summary invariance when the block is present.
  const stripAdded = (raw: string): string => {
    const doc = JSON.parse(raw) as Record<string, unknown>;
    delete doc[SETUP_SEAM_TRANSMISSION_LINE];
    if (typeof doc.build === 'object' && doc.build !== null) (doc.build as Record<string, unknown>).model_sha256 = '<model>';
    return `${JSON.stringify(doc, null, 1)}\n`;
  };
  say('CK1634_SEAM_TRANSMISSION_LEAVES_EXIT_AND_PASS_UNCHANGED',
    activeCli.status === 0 &&
      openCli.status === 1 &&
      openJson !== null &&
      openJson.PASS === false &&
      SETUP_SEAM_TRANSMISSION_LINE in openJson &&
      activeBlock !== undefined &&
      activeBlock.rows.length === 1 &&
      activeBlock.rows[0].under === 'back' &&
      activeBlock.rows[0].over === 'front' &&
      activeBlock.rows[0].longest_lighter_run_px === 40 &&
      activeLines.length === 1 &&
      activeLines[0] === setupSeamTransmissionLine(activeBlock) &&
      activeCheck.report.figures.PASS === true &&
      JSON.stringify(activeCheck.report.figures.bar_outcomes) === JSON.stringify(noPaintCheck.report.figures.bar_outcomes) &&
      !(SETUP_SEAM_TRANSMISSION_LINE in activeCheck.report.figures.bar_outcomes) &&
      activeCheck.report.problems.length === 0 &&
      checkSummaryLine(activeCheck.report) === checkSummaryLine(noPaintCheck.report) &&
      !checkSummaryLine(activeCheck.report).includes('warning') &&
      checkStatuses(activeCheck.report.figures)[SETUP_SEAM_TRANSMISSION_LINE] === 'REPORTED' &&
      addObserved !== null &&
      JSON.stringify(addObserved) === JSON.stringify(activeBlock),
    JSON.stringify({
      cliExit: activeCli.status,
      openLoopExit: openCli.status,
      row: activeBlock?.rows[0] ?? null,
      summary: checkSummaryLine(activeCheck.report),
      additiveSame: JSON.stringify(addObserved) === JSON.stringify(activeBlock),
    }));

  // 7. No registered painting: check, bare --source, and compose write no key and print no line, and check bytes match active check minus the one key.
  say('CK1634_SEAM_TRANSMISSION_ABSENT_WITHOUT_REGISTERED_PAINTING',
    !(SETUP_SEAM_TRANSMISSION_LINE in noPaintCheck.report.figures) &&
      !noPaintCheck.lines.some(l => l.includes(SETUP_SEAM_TRANSMISSION_LINE)) &&
      stripAdded(noPaintCheck.text) === stripAdded(activeCheck.text) &&
      SOURCE_LINE in bareSource.report.figures &&
      SETUP_PAINTING_LINE in bareSource.report.figures &&
      !(SETUP_SEAM_TRANSMISSION_LINE in bareSource.report.figures) &&
      !bareSource.lines.some(l => l.includes(SETUP_SEAM_TRANSMISSION_LINE)) &&
      !(SETUP_SEAM_TRANSMISSION_LINE in emptyReqSource.report.figures) &&
      SETUP_SEAM_TRANSMISSION_LINE in declaredSource.report.figures &&
      JSON.stringify(declaredSource.report.figures[SETUP_SEAM_TRANSMISSION_LINE]) === JSON.stringify(activeBlock) &&
      composed.status === 0 &&
      composeCheckJson !== null &&
      !(SETUP_SEAM_TRANSMISSION_LINE in composeCheckJson) &&
      !(composed.stdout + composed.stderr).includes(SETUP_SEAM_TRANSMISSION_LINE),
    JSON.stringify({
      noPaintAbsent: !(SETUP_SEAM_TRANSMISSION_LINE in noPaintCheck.report.figures),
      bareSourceAbsent: !(SETUP_SEAM_TRANSMISSION_LINE in bareSource.report.figures),
      declaredSourcePresent: SETUP_SEAM_TRANSMISSION_LINE in declaredSource.report.figures,
      composeExit: composed.status,
      composeOut: composed.status === 0 ? 'ok' : (composed.stdout + composed.stderr).trim().slice(0, 240),
      composeAbsent: composeCheckJson !== null && !(SETUP_SEAM_TRANSMISSION_LINE in composeCheckJson),
    }));

  // 8. Row-schema registration: valid report has 0 faults; planted metadata omission or wrong scope is refused by checkRowFaults.
  const parsedActive = JSON.parse(activeCheck.text) as Record<string, unknown>;
  const validRowFaults = checkRowFaults(parsedActive);
  const plantedMissingKind = structuredClone(parsedActive) as { SETUP_SEAM_TRANSMISSION: { rows: Array<Record<string, unknown>> } };
  delete plantedMissingKind.SETUP_SEAM_TRANSMISSION.rows[0].row_kind;
  const plantedWrongSubjects = structuredClone(parsedActive) as { SETUP_SEAM_TRANSMISSION: { rows: Array<Record<string, unknown>> } };
  plantedWrongSubjects.SETUP_SEAM_TRANSMISSION.rows[0].row_scope = 'part';
  const missingKindFaults = checkRowFaults(plantedMissingKind);
  const wrongScopeFaults = checkRowFaults(plantedWrongSubjects);
  say('CK1634_SEAM_TRANSMISSION_ROW_SCHEMA_REGISTERED',
    Object.hasOwn(CHECK_ROW_PATHS, 'SETUP_SEAM_TRANSMISSION.rows') &&
      validRowFaults.length === 0 &&
      missingKindFaults.some(f => f.includes('SETUP_SEAM_TRANSMISSION.rows[0]') && f.includes('row_kind')) &&
      wrongScopeFaults.some(f => f.includes('SETUP_SEAM_TRANSMISSION.rows[0]')),
    JSON.stringify({ validRowFaults, missingKindFaults, wrongScopeFaults }));
}
