import { runSeamCellChecks } from '../../tools/check_seam_cells.ts';
import { withoutCheckRows } from '../../src/checkrow.ts';
import { runMotionSeamContractCases, runStoppedMotionSeamCase } from '../../tools/fixtures/motion_seam_controls.ts';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { assembleConfig, C, FRAMED_HEAD, flatPainting, writeRun, type RunLayerSpec } from '../../fixtures/assemble_fixture.ts';
import { motionSeamLines, readRuns } from '../../src/build.ts';
import { loadCandidate as loadRootCandidate, throughPoser as throughRootPoser,
  sampleAnimation as sampleRootAnimation,
} from '@rig-c/core/render-shared';
import { barsNotMet, DEFAULT_PACK_MODE, figureOpeningLines, figureOpeningWarnText, frameRuns, GEOMETRY_FILE,
  readFigurePairOpenings, MOTION_SEAM_FLOOR, MOTION_SEAM_LINE, type MotionSeamLine, type MotionSeamPair,
  motionSeamPairs, motionSeamSelection, motionSeamLine, motionSeamWorlds, type MotionSeamWorldRow,
  readMotionSeamWorldRows, readMotionRootSetup, publishMotionSeamWorlds, motionSeamWarnText,
  openingOverFloor, readCheckEnvironment, readMotionSeams, readMotionSeamBackground,
  readMotionSeamCellSidecar, motionSeamRequired, MOTION_SEAM_REQUIRED_CODE, type MotionSeamRequired,
  motionRootDrawOrderReader, type RootDrawOrderReader, type RigcRunner, rigcRunnerAt, runCheck,
} from '../../src/check.ts';
import { readRequirements, REQUIREMENTS_SPEC, type RequirementLine, type RequirementsSummary } from '../../src/requirements.ts';
import { loadConfigAndAnimations } from '../../src/config.ts';
import { TURN_BONE, turnTwin, turnConstraintName } from '../../src/turn.ts';
import { cropToSpineY } from '../../src/coords.ts';
import { failLine as printedFailLine, PartsError, type Problem } from '../../src/errors.ts';
import { type Layer, readLayers } from '../../src/layers.ts';
import { type PartRecord, type PartsFile, partImageReference, readParts, serializeParts, writeParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import { draftTurn } from '../../src/propose.ts';
import { rigJsonText, type RigSpec } from '../../src/rig.ts';
import { buildRig, checkBarIs, checkBarOutcomes, checkLegacyProjection, codes, failedCheckBars,
  fixtureChildDiagnostics, onlyFailedCheckBar, readJsonFile, readPartSet, refusals, spawnRigc,
  suiteRigc, temp, type FixtureCaseReporter,
} from '../../selftest.ts';
import { listing, summaryMatchesBarOutcomes } from './check-shared.ts';

/**
 * Issue #493: SEAM_OVER_MOTION, every declared neighbour pair read in every animation by rig-c's seam reading — a
 * warning, never a bar. One arm on the 64x64 flat painting at scale 1 (a run pixel is a rig pixel, rigc's cell one
 * texel, one rig px), one layer `handwear-r` of colour C: the upper arm x 17..36, y 4..31 (20 px wide) over a forearm
 * x 12..41, y 32..60 (30 px wide). Chain `sleeve_r` (27, 4) -> (27, 32), tip (27, 60): the elbow at (27, 32), the
 * width across its line 30, so the cap is the disc of radius 15 about the elbow on the upper side — the layer's art
 * there, x 17..36, y 17..31, the forearm's piece; the rest of that half-disc (past the upper arm's outline) is
 * missing. The idle turns `hip`, which carries both pieces: a rigid turn, read closed by rigc's construction.
 * `bend` turns the elbow (`sleeve_r1`) from 0 to 90 degrees over 1 s, linearly; at 12 fps frame k is 7.5 k degrees.
 *
 * By hand at frame 12 (90 degrees, counter-clockwise on screen, which maps a cell centre to a cell centre): a ghost
 * cell is drawn by one piece and not the other, carried back into the band (the cap, the only art the two share at
 * rest), and the other piece's carry-back finds no drawing there at rest ({@link soGhostAt90}). Both pieces'
 * contributions are counted by that loop, from the definition, not by the code under test.
 */
const SO_FULL: RunLayerSpec[] = [{ name: 'handwear-r', depth: 0.5, rects: [{ x0: 17, y0: 4, x1: 37, y1: 32, colour: C }, { x0: 12, y0: 32, x1: 42, y1: 61, colour: C }] }];
const SO_ELBOW: [number, number] = [27, 32];
const SO_R = 15;
const SO_BEND = { spec: 'rigc-motion/1', animations: { bend: { duration: 1, loop: false, tracks: [{ bone: 'sleeve_r1', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [90] }] }] } } };

/**
 * The cut arm (`limbs`), or the same art uncut for SO03: one part on a `neckwear` layer, which no judgement line reads
 * (an uncut `handwear` part is held to swing by TIP_OVER_ROOT), with an idle that turns a bone nothing rides.
 */
function soConfig(limbs: boolean): Record<string, unknown> {
  const cfg = assembleConfig({ plan: [['arm', 'full', limbs ? 'handwear-r' : 'neckwear']], extend: [] });
  return {
    ...cfg,
    ...(limbs
      ? {
          limbs: { arm_r: { segments: [{ part: 'upperarm_r', from: 'arm', bone: 'sleeve_r0' }, { part: 'forearm_r', from: 'arm', bone: 'sleeve_r1', joint: 'elbow' }] } },
          regions: { upperarm_r: 'sleeve_r0', forearm_r: 'sleeve_r1' },
        }
      : { regions: { arm: 'sleeve_r1' } }),
    bones: [
      ...(limbs ? [] : [{ name: 'anchor', parent: 'root', at: [0, 0] }]),
      { name: 'hip', parent: 'root', at: [27, 2] },
      { chain: 'sleeve_r', parent: 'hip', points: [[27, 4], [27, 32]], tip: [27, 60] },
    ],
    motion: { duration: 1, tracks: [{ bone: limbs ? 'hip' : 'anchor', prop: 'rotate', amp: 2, period: 1, phase: 0 }], animations_from: 'animations.json' },
  };
}

/** The ghost cells at frame 12 of `bend`, from the definition: both pieces' views, every cell centre of the 64x64 grid. */
function soGhostAt90(): number {
  const [ex, ey] = SO_ELBOW;
  const upper = (x: number, y: number): boolean => x >= 17 && x < 37 && y >= 4 && y < 32;
  const fore = (x: number, y: number): boolean => x >= 12 && x < 42 && y >= 32 && y < 61;
  const cap = (x: number, y: number): boolean => upper(x, y) && y + 0.5 < ey && (x + 0.5 - ex) ** 2 + (y + 0.5 - ey) ** 2 <= SO_R * SO_R;
  const atRest = (x: number, y: number): boolean => upper(x, y) || fore(x, y) || cap(x, y);
  // Turned 90 degrees counter-clockwise on screen (y down) about the elbow: (dx, dy) -> (dy, -dx); back: (dx, dy) -> (-dy, dx).
  const back = (x: number, y: number): [number, number] => {
    const dx = x + 0.5 - ex;
    const dy = y + 0.5 - ey;
    return [ex - dy - 0.5, ey + dx - 0.5];
  };
  let n = 0;
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const [bx, by] = back(x, y);
      const foreDraws = fore(bx, by) || cap(bx, by);
      const upperDraws = upper(x, y);
      // the forearm draws it from the band, and the upper arm's view (it does not move) finds nothing there at rest
      if (foreDraws && !upperDraws && cap(bx, by) && !atRest(x, y)) n++;
      // the upper arm draws it from the band, and the forearm's view finds nothing there at rest
      else if (upperDraws && !foreDraws && cap(x, y) && !atRest(bx, by)) n++;
    }
  }
  return n;
}



/** Issue #686: named body-root declarations and the existing cell floor, fixed before the gate implementation. */
function soRootFixture(): { parts: PartsFile; rig: {
  bones: Array<{ name: string; parent?: string }>;
  slots: Array<{ name: string; bone: string; attachment: string }>;
  skins: { default: Record<string, Record<string, Record<string, unknown>>> };
} } {
  const record = (name: string, from: string, limb?: PartRecord['limb']): PartRecord => ({
    name, from, x: 0, y: 0, w: 4, h: 4, opaque_px: 16, projected_core_px: 16,
    source_px_taken: 16, refused_drift_px: 0, merged_px: 0, seam_override_px: 0,
    ...(limb === undefined ? {} : { limb }),
  });
  // Names deliberately do not say torso, shoulder or hip: provenance and bindings, not spelling, identify the body.
  const parts: PartsFile = { rig_size: [64, 64], scale_rig_per_source: 1, ghost_px: {}, parts: [
    record('coat', 'full:topwear'), record('skirt', 'full:bottomwear'),
    record('upperarm_r', 'full:handwear-r', { name: 'arm_r', segment: 0, of: 'sleeve_r', bone: 'arm_r0' }),
    record('upperarm_l', 'full:handwear-l', { name: 'arm_l', segment: 0, of: 'sleeve_l', bone: 'arm_l0' }),
    record('thigh_r', 'full:legwear', { name: 'leg_r', segment: 0, of: 'leg_r', bone: 'leg_r0' }),
    record('thigh_l', 'full:legwear', { name: 'leg_l', segment: 0, of: 'leg_l', bone: 'leg_l0' }),
  ] };
  const slots = parts.parts.map(p => ({ name: p.name, bone: p.name === 'coat' ? 'chest' : p.name === 'skirt' ? 'hip' : String(p.limb?.bone), attachment: p.name }));
  const skin: Record<string, Record<string, Record<string, unknown>>> = {};
  for (const p of parts.parts) skin[p.name] = { [p.name]: { type: 'region', path: p.name } };
  return { parts, rig: {
    bones: [{ name: 'root' }, { name: 'hip', parent: 'root' }, { name: 'chest', parent: 'hip' },
      ...parts.parts.filter(p => p.limb !== undefined).map(p => ({ name: String(p.limb?.bone), parent: p.limb?.name.startsWith('arm') ? 'chest' : 'hip' }))],
    slots, skins: { default: skin },
  } };
}

function runMotionRootSeamCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('motion-root-seam');
  try {
    const fixture = soRootFixture();
    const partsPath = join(dir, 'parts.json');
    writeFileSync(partsPath, JSON.stringify(fixture.parts));
    const parts = readParts(partsPath);
    // Typed stock-sidecar controls, not inferred alpha contact. SO18 and RL03
    // exercise the real stock setup compile/render that supplies these rows.
    const setup = (candidates: readonly MotionSeamPair[]) => candidates.map(p => ({
      pair: p.pair, drawn: 1, banded: 1, status: 'read' as const,
    }));
    const pairs = motionSeamPairs(parts, [], fixture.rig, setup);
    const expected = ['coat|upperarm_r', 'coat|upperarm_l', 'skirt|thigh_r', 'skirt|thigh_l'];
    const covers = (ps: typeof pairs): boolean => JSON.stringify(ps.map(p => p.pair)) === JSON.stringify(expected) &&
      ps.every(p => p.root !== undefined && p.root.bone === parts.parts.find(q => q.name === p.b)?.limb?.bone &&
        p.root.parent === (p.a === 'coat' ? 'chest' : 'hip'));
    const dedup = motionSeamPairs(parts, [{ name: 'shoulder', part: 'upperarm_r', neighbour: 'coat' }], fixture.rig, setup);
    say('SO12_BODY_ROOTS_RESOLVE_BOTH_SHOULDERS_AND_HIPS_BY_PROVENANCE_AND_NAMED_CARRIERS',
      covers(pairs) && !covers(pairs.slice(1)) && dedup.length === 4 && dedup[0].pair === 'upperarm_r|coat' &&
        dedup[0].root !== undefined && dedup[0].declared.length === 2,
      JSON.stringify(pairs) + '; reversed declaration ' + JSON.stringify(dedup[0]),
      'two body carriers and four segment-zero bindings, by hand; a dropped mirror and an internal-only selector cannot cover the four new pairs.');

    type RootHit = { index: number; px: number; cell: number; box: [number, number, number, number] };
    const read = (hits: RootHit[], skip = false, ghosts: RootHit[] = [], order: RootDrawOrderReader = () => 'a', open = hits): ReturnType<typeof readMotionSeams> => {
      mkdirSync(join(dir, 'idle'), { recursive: true });
      writeFileSync(join(dir, 'frames.json'), JSON.stringify({ sets: [{ animation: 'idle', dir: 'idle' }] }));
      const stock = (xs: RootHit[]) => xs.map(h => ({ ...h, time: h.index / 12 }));
      writeFileSync(join(dir, 'idle', 'seam.json'), JSON.stringify({ spec: 'rigc-seam/1', animation: 'idle', fps: 12,
        pairs: pairs.map((p, i) => ({ a: p.a, b: p.b, status: skip ? 'skip' : 'read', drawn: skip ? 0 : 13, banded: skip ? 0 : 13,
          opens: i === 0 ? [...new Set([...hits, ...ghosts].map(h => h.index))] : [], gap: { frames: i === 0 ? stock(hits) : [] }, ghost: { frames: i === 0 ? stock(ghosts) : [] },
          gapOpen: { frames: i === 0 ? stock(open) : [] }, gapCovered: { frames: i === 0 ? stock(hits.flatMap(h => { const px = h.px - (open.find(o => o.index === h.index)?.px ?? 0); return px > 0 ? [{ ...h, px }] : []; })) : [] },
          ghostA: { frames: [] }, ghostB: { frames: i === 0 ? stock(ghosts) : [] } })) }));
      return readMotionSeams(dir, ['idle'], 12, pairs, {}, undefined, order);
    };
    const cleanProblems: Problem[] = [];
    const clean = motionSeamLine(pairs, ['idle'], 12, read([]), undefined, cleanProblems);
    const problems: Problem[] = [];
    // A typed reader fixture, NOT a measured painting or a claim that the current guide reproduces this count.
    const tear = motionSeamLine(pairs, ['idle'], 12, read([{ index: 5, px: 4922, cell: 1, box: [0, 0, 128, 123] }]), undefined, problems);
    const ghostProblems: Problem[] = [];
    const ghostOnly = [331, 4922].map(px => motionSeamLine(pairs, ['idle'], 12,
      read([], false, [{ index: 5, px, cell: 1, box: [0, 0, 128, 123] }]), undefined, ghostProblems));
    const ghostPrinted = ghostOnly.map(line => motionSeamLines(line).join('\n'));
    const names = problems.map(p => p.code + ' ' + p.object + ' ' + p.detail).join(' | ');
    const failed = (line: MotionSeamLine, ps: Problem[]): boolean => line.status === 'FAIL' && line.roots?.status === 'FAIL' &&
      ps.some(p => p.code === 'CHECK_SEAM_OVER_MOTION') &&
      JSON.stringify(barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: line })) === JSON.stringify([MOTION_SEAM_LINE]);
    say('SO13_A_ROOT_TEAR_IS_A_NAMED_BAR_FAILURE_WITH_ITS_ACTUAL_READER_FIGURES',
      clean.status === 'CLEAR' && clean.roots?.status === 'PASS' && cleanProblems.length === 0 && failed(tear, problems) &&
        clean.roots.mode === 'gap-open+under-ghost' && ghostProblems.length === 0 &&
        ghostOnly.every((line, i) => line.roots?.status === 'PASS' && line.roots.mode === 'gap-open+under-ghost' && line.rows[0].opens.length === 0 &&
          line.rows[0].cells?.[0].overGhost === [331, 4922][i] && line.rows[0].cells?.[0].under === 'a' &&
          barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: line }).length === 0 &&
          ghostPrinted[i].includes('INFO seam') && ghostPrinted[i].includes('counted 0') && !ghostPrinted[i].includes('FAIL seam')) &&
        !failed(tear, []) && !failed({ ...tear, status: 'CLEAR' }, problems) &&
        ['coat|upperarm_r', 'idle', '5', '4922', '128', '123', 'cell'].every(s => names.includes(s)),
      names + '; clean ' + JSON.stringify(clean.roots) + '; ghost-only ' + JSON.stringify(ghostOnly.map(line => line.rows[0])) + '; bars ' + barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: tear }),
      'frame5 has4922 GAP cells in a128x123 box at cell1, so the unchanged floor is128. The OVER-owned ghost counts331/4922 remain excluded after explicit per-frame order resolution; UNDER exposure is measured separately.');

    const edgeResults = [1, 0.5].map(cell => {
      const low = motionSeamLine(pairs, ['idle'], 12, read([{ index: 0, px: 8, cell, box: [17, -9, 17 + 8 * cell, -9 + 2 * cell] }]));
      const high = motionSeamLine(pairs, ['idle'], 12, read([{ index: 0, px: 9, cell, box: [17, -9, 17 + 8 * cell, -9 + 2 * cell] }]));
      return low.roots?.status === 'PASS' && low.rows[0].under_floor.join(',') === '0' && high.roots?.status === 'FAIL';
    });
    const unavailable = motionSeamLine(pairs, ['idle'], 12, read([], true));
    const absent = motionSeamLine(pairs, ['idle'], 12, []);
    const noAnimation = motionSeamLine(pairs, [], 12, []);
    say('SO14_ROOTS_KEEP_THE_CELL_FLOOR_AND_UNAVAILABLE_IS_NOT_A_MEASURED_ZERO',
      edgeResults.every(Boolean) && unavailable.roots?.status === 'SKIP' && Boolean(unavailable.roots.reason) &&
        absent.roots?.status === 'SKIP' && Boolean(absent.roots.reason) && noAnimation.roots?.status === 'SKIP' && Boolean(noAnimation.roots.reason),
      'cell1/cell0.5 equality and +1 ' + edgeResults + '; no band ' + JSON.stringify(unavailable.roots) + '; no row ' + JSON.stringify(absent.roots),
      'translated boxes are 8 cells long at either cell size; equality is below the existing strict floor. No band, no returned row and no animation each name the unavailable reading.');

    // Public synthetic stock cells, counted by hand: coverage is not a bbox exemption.
    const boxHit: RootHit = { index: 12, px: 60, cell: 1, box: [0, 0, 44, 10] };
    const nearlyCovered = read([boxHit], false, [], () => 'a', [{ ...boxHit, px: 10, box: [0, 0, 2, 5] }]);
    const rawWorld: MotionSeamWorldRow[] = [];
    readMotionSeams(dir, ['idle'], 12, pairs, {}, rawWorld, () => 'a');
    const tiny = [1, 2, 3].map(px => motionSeamLine(pairs, ['idle'], 12,
      read([{ index: 0, px: 3, cell: 1, box: [0, 0, 2, 2] }], false, [], () => 'a', [{ index: 0, px, cell: 1, box: px === 1 ? [0, 0, 1, 1] : [0, 0, 2, 2] }])));
    const underPositive = motionSeamLine(pairs, ['idle'], 12,
      read([], false, [{ index: 0, px: 3, cell: 1, box: [0, 0, 2, 2] }], () => 'b'));
    const overNegative = motionSeamLine(pairs, ['idle'], 12,
      read([], false, [{ index: 0, px: 3, cell: 1, box: [0, 0, 2, 2] }], () => 'a'));
    say('SO20_OPEN_CELLS_REPLACE_WHOLE_BOX_EXEMPTION_AND_TINY_BOX_KEEPS_ITS_FLOOR',
      nearlyCovered[0].max_px === 0 && nearlyCovered[0].cells?.[0].gapOpen === 10 && nearlyCovered[0].cells?.[0].gapCovered === 50 && nearlyCovered[0].cells?.[0].floor === 44 &&
      rawWorld[0].gap.max_px === 60 && tiny.map(line => line.roots?.status).join(',') === 'PASS,PASS,FAIL' &&
      tiny.every(line => line.rows[0].cells?.[0].floor === 2) && tiny[2].rows[0].px[0] === 3 && underPositive.roots?.status === 'FAIL' && overNegative.roots?.status === 'PASS',
      soRootDiagnostic({ nearlyCovered, tiny: tiny.map(line => line.rows[0]), under: underPositive.rows[0], over: overNegative.rows[0] }),
      'public synthetic 44x10 box: 430/440 cells covered (~98%), raw60 contains50covered+10open; only10 count against the original floor44 even though their partition box2x5 has floor5. A2x2 box with1/2open passes floor2,3fails. UNDER ghost3fails while OVER ghost3does not. Raw reference counts remain60.');

    const orderHome = join(dir, 'orders');
    mkdirSync(join(orderHome, 'idle'), { recursive: true });
    writeFileSync(join(orderHome, 'frames.json'), JSON.stringify({ sets: [{ animation: 'idle', dir: 'idle' }] }));
    writeFileSync(join(orderHome, 'idle', GEOMETRY_FILE), JSON.stringify({ animation: 'idle', frames: [
      { index: 0, time: 0, attachments: [{ slot: pairs[0].a }, { slot: pairs[0].b }] },
      { index: 1, time: 1 / 12, attachments: [{ slot: pairs[0].b }, { slot: pairs[0].a }] },
    ] }));
    const resolvedOrder = motionRootDrawOrderReader(orderHome);
    const reversed = { ...pairs[0], a: pairs[0].b, b: pairs[0].a };
    const orderReads = [resolvedOrder(pairs[0], 'idle', 0, 0), resolvedOrder(pairs[0], 'idle', 1, 1 / 12), resolvedOrder(reversed, 'idle', 0, 0)];
    const wrongTime = refusals(() => resolvedOrder(pairs[0], 'idle', 0, 1));
    read([boxHit]);
    const seamPath = join(dir, 'idle', 'seam.json');
    const valid = readFileSync(seamPath, 'utf8');
    const missingPartition = JSON.parse(valid) as { pairs: Array<Record<string, unknown>> };
    delete missingPartition.pairs[0].gapOpen;
    writeFileSync(seamPath, JSON.stringify(missingPartition));
    const missing = refusals(() => readMotionSeams(dir, ['idle'], 12, pairs));
    const inconsistent = JSON.parse(valid) as { pairs: Array<{ gapOpen: { frames: RootHit[] } }> };
    inconsistent.pairs[0].gapOpen.frames[0].px--;
    writeFileSync(seamPath, JSON.stringify(inconsistent));
    const mismatch = refusals(() => readMotionSeams(dir, ['idle'], 12, pairs));
    const invalidMetadata = ['time', 'cell'].map(field => {
      const doc = JSON.parse(valid) as { pairs: Array<{ gapOpen: { frames: Array<Record<string, unknown>> } }> };
      doc.pairs[0].gapOpen.frames[0][field] = field === 'time' ? 2 : 2;
      writeFileSync(seamPath, JSON.stringify(doc));
      return refusals(() => readMotionSeams(dir, ['idle'], 12, pairs));
    });
    writeFileSync(seamPath, valid);
    read([], false, [{ index: 0, px: 3, cell: 1, box: [0, 0, 2, 2] }]);
    const absentOwner = refusals(() => readMotionSeams(dir, ['idle'], 12, pairs));
    writeFileSync(seamPath, valid);
    say('SO24_FRAME_DRAW_ORDER_AND_PARTITION_REFUSALS_ARE_READ_BY_NAME',
      orderReads.join(',') === 'a,b,b' && [wrongTime, missing, mismatch, absentOwner, ...invalidMetadata].every(e => e?.problems.some(p => p.code === 'FRAMES_SIDECAR')),
      soRootDiagnostic({ orderReads, wrongTime: codes(wrongTime), missing: codes(missing), mismatch: codes(mismatch), invalidMetadata: invalidMetadata.map(codes), absentOwner: codes(absentOwner) }),
      'stock geometry frame order switches owner; reversing pair orientation switches A/B. Wrong frame time, absent partition and inconsistent sum refuse by name, never count zero.');

    const shared = soRootFixture();
    shared.parts.parts.push({ ...shared.parts.parts[0], name: 'second_coat' });
    shared.rig.slots.push({ name: 'second_coat', bone: 'chest', attachment: 'second_coat' });
    shared.rig.skins.default.second_coat = { second_coat: { type: 'region', path: 'second_coat' } };
    const both = motionSeamPairs(shared.parts, [], shared.rig, setup);
    const one = motionSeamPairs(shared.parts, [], shared.rig, candidates => setup(candidates).map(row => row.pair.startsWith('second_coat|')
      ? { ...row, banded: 0, status: 'skip' as const } : row));
    const none = motionSeamSelection(shared.parts, [], shared.rig, candidates => setup(candidates).map(row =>
      row.pair.endsWith('|upperarm_r') ? { ...row, banded: 0, status: 'skip' as const } : row));
    const noReader = refusals(() => motionSeamPairs(shared.parts, [], shared.rig));
    const unread = refusals(() => motionSeamPairs(shared.parts, [], shared.rig, () => []));
    const undrawn = refusals(() => motionSeamPairs(shared.parts, [], shared.rig, candidates => setup(candidates).map(row => ({ ...row, drawn: 0 }))));
    const duplicate = soRootFixture();
    duplicate.rig.slots.push({ ...duplicate.rig.slots[0] });
    const missingBone = soRootFixture(); missingBone.rig.bones = missingBone.rig.bones.filter(b => b.name !== 'arm_r0');
    const wrongSlot = soRootFixture(); wrongSlot.rig.slots.find(s => s.name === 'upperarm_r')!.bone = 'hip';
    const missingDrawing = soRootFixture(); delete missingDrawing.rig.skins.default.upperarm_r;
    const missingParent = soRootFixture(); missingParent.rig.bones.find(b => b.name === 'arm_r0')!.parent = 'absent';
    const missingZero = soRootFixture();
    const orphan = missingZero.parts.parts.find(p => p.name === 'upperarm_r')!;
    orphan.limb = { name: 'arm_r', segment: 1, of: 'sleeve_r', bone: 'arm_r0', joint: 'elbow',
      cap: { at: [2, 2], width: 2, radius: 1, box: [1, 1, 2, 2], layer_px: 1, missing_px: 0 } };
    const errors = [duplicate, missingBone, wrongSlot, missingDrawing, missingParent, missingZero].map(f => refusals(() => motionSeamPairs(f.parts, [], f.rig, setup)));
    const setupDir = join(dir, 'setup-reader');
    mkdirSync(join(setupDir, 'setup'), { recursive: true });
    const setupFile = { spec: 'rigc-frames/1', sets: [{ dir: 'setup', animation: null, fps: 12, sampled: 1, written: 1, stride: 1, duration: 0 }] };
    writeFileSync(join(setupDir, 'frames.json'), JSON.stringify(setupFile));
    const setupRaw = { spec: 'rigc-seam/1', animation: null, fps: 12, pairs: both.map(p => ({ a: p.a, b: p.b,
      drawn: 1, banded: 1, status: 'read', opens: [], maxPx: 0, gap: { frames: [] }, ghost: { frames: [] } })) };
    writeFileSync(join(setupDir, 'setup', 'seam.json'), JSON.stringify(setupRaw));
    const setupRead = readMotionRootSetup(setupDir, 12, both);
    writeFileSync(join(setupDir, 'setup', 'seam.json'), JSON.stringify({ ...setupRaw, animation: 'idle' }));
    const wrongSetup = refusals(() => readMotionRootSetup(setupDir, 12, both));
    const shoulderPairs = both.filter(p => p.b === 'upperarm_r').map(p => p.a);
    const bothLine = motionSeamLine(both, ['idle'], 12, both.map(p => ({ pair: p.pair, animation: 'idle',
      status: 'read' as const, drawn: 13, banded: 13, opens: [], px: [], max_px: 0, under_floor: [] })));
    say('SO15_SETUP_ALPHA_OVERLAP_SELECTS_EVERY_BODY_AND_UNBOUND_IDENTITY_IS_REFUSED',
      errors.every(e => e?.problems.some(p => p.code === 'CHECK_MOTION_SEAM_ROOT') === true) &&
        shoulderPairs.join(',') === 'coat,second_coat' && bothLine.rows.filter(row => row.pair.endsWith('|upperarm_r')).length === 2 &&
        covers(one) && !covers(both) && setupRead.length === both.length && setupRead.every(row => row.banded === 1) && wrongSetup !== null &&
        none.unmeasuredRoots.length === 1 && none.unmeasuredRoots[0].limb === 'arm_r' &&
        none.unmeasuredRoots[0].bone === 'arm_r0' && none.unmeasuredRoots[0].parent === 'chest' &&
        none.unmeasuredRoots[0].part === 'upperarm_r' && none.unmeasuredRoots[0].candidates.join(',') === 'coat,second_coat' &&
        none.unmeasuredRoots[0].reason.includes('not measured') && !none.pairs.some(p => p.b === 'upperarm_r') &&
        noReader !== null && unread !== null && undrawn !== null && codes(errors[0]).includes('coat'),
      JSON.stringify({ both: both.map(p => p.pair), one: one.map(p => p.pair), none, unread: codes(unread),
        noReader: codes(noReader), undrawn: codes(undrawn), setupRows: setupRead.length, wrongSetup: codes(wrongSetup), bindings: errors.map(codes) }),
      'shared chest is legitimate: one positive setup band selects one pair; two select both rows; valid zero bands retain named unmeasured roots, not a refusal or measured PASS. Missing or undrawn setup data still refuses. Duplicate slots, unknown bones, wrong carrier, missing drawing/parent/segment0 still refuse; the stock setup reader rejects an animated sidecar.');

    const allZero = motionSeamSelection(shared.parts, [], shared.rig, candidates => setup(candidates).map(row => ({ ...row, banded: 0, status: 'skip' as const })));
    const zeroLine = motionSeamLine(allZero.pairs, ['idle'], 12, [], undefined, [], allZero.unmeasuredRoots);
    const zeroNoAnimation = motionSeamLine(allZero.pairs, [], 12, [], undefined, [], allZero.unmeasuredRoots);
    const selectedRows = none.pairs.map(pair => ({ pair: pair.pair, animation: 'idle', status: 'read' as const, drawn: 13, banded: 13, opens: [], px: [], max_px: 0, under_floor: [] }));
    const partialPass = motionSeamLine(none.pairs, ['idle'], 12, selectedRows, undefined, [], none.unmeasuredRoots);
    const failedProblems: Problem[] = [];
    const partialFail = motionSeamLine(none.pairs, ['idle'], 12, selectedRows.map((row, i) => i !== 0 ? row : {
      ...row, opens: [12], px: [60], max_px: 60, worst: { kind: 'gap' as const, index: 12, px: 60, cell: 1, box: [37, 4, 47, 10] as RootHit['box'] },
    }), undefined, failedProblems, none.unmeasuredRoots);
    const zeroPrinted = motionSeamLines(zeroLine);
    const partialPrinted = motionSeamLines(partialPass);
    say('SO21_ZERO_SETUP_BANDS_REMAIN_NAMED_SKIPS_AND_MEASURED_FAILURE_WINS',
      allZero.pairs.length === 0 && allZero.unmeasuredRoots.length === 4 && zeroLine.roots?.status === 'SKIP' &&
        zeroLine.status === 'SKIP' && zeroLine.roots.pairs.length === 0 && zeroLine.rows.length === 0 &&
        zeroNoAnimation.roots?.status === 'SKIP' && zeroNoAnimation.roots.unmeasured?.length === 4 &&
        allZero.unmeasuredRoots.every(root => zeroPrinted.some(line => line.includes('root pair for ' + root.limb) &&
          line.includes('SKIP') && line.includes(root.bone) && line.includes(root.parent) && root.candidates.every(name => line.includes(name)))) &&
        partialPass.roots?.status === 'SKIP' && partialPass.roots.unmeasured?.length === 1 && partialPass.roots.pairs.length === none.pairs.length &&
        partialPrinted.some(line => line.includes('gap-open+under-ghost gate SKIP')) && partialPrinted.some(line => line.includes('root pair for arm_r') && line.includes('SKIP')) &&
        partialFail.status === 'FAIL' && partialFail.roots?.status === 'FAIL' && partialFail.roots.unmeasured?.length === 1 &&
        failedProblems.some(problem => problem.code === 'CHECK_SEAM_OVER_MOTION') &&
        barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: partialPass }).length === 0 &&
        JSON.stringify(barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: partialFail })) === JSON.stringify([MOTION_SEAM_LINE]) &&
        clean.roots !== undefined && !Object.hasOwn(clean.roots, 'unmeasured') &&
        noReader !== null && unread !== null && undrawn !== null,
      soRootDiagnostic({ allZero, zero: zeroLine.roots, zeroPrinted, partialPass: partialPass.roots, partialFail: partialFail.roots, failedProblems }),
      'valid zero-band limbs keep bone, parent and candidates without fabricated pairs. All-zero and PASS-plus-SKIP are incomplete; a measured GAP60 over floor10 still fails beside a SKIP. No-animation stays SKIP; unavailable or undrawn setup data still refuses.');

    const weighted = soRootFixture();
    // Both body meshes mention hip. Influence membership must not replace their declared slot carriers.
    for (const name of ['coat', 'skirt']) weighted.rig.skins.default[name][name] = {
      type: 'mesh', path: name, weights: [[{ bone: 'hip', weight: 0.5 }, { bone: 'chest', weight: 0.5 }]],
    };
    const misleading = soRootFixture();
    misleading.parts.parts[0].from = 'full:neckwear';
    const noBody = soRootFixture();
    noBody.parts.parts = noBody.parts.parts.filter(p => p.limb !== undefined);
    const oldPairs = motionSeamPairs(noBody.parts, []);
    const rootFree = soRootFixture();
    rootFree.parts.parts = rootFree.parts.parts.map(p => { const record = { ...p }; delete record.limb; return record; });
    const legacySeams = [{ name: 'legacy body seam', part: 'coat', neighbour: 'skirt' }];
    const rootFreeLegacy = motionSeamPairs(rootFree.parts, legacySeams);
    let rootFreeSetupCalls = 0;
    const rootFreeUnread = motionSeamPairs(rootFree.parts, legacySeams, { bones: [], slots: [], skins: { default: {} } }, candidates => {
      rootFreeSetupCalls++; return setup(candidates);
    });
    say('SO16_ROOT_SELECTION_DOES_NOT_INFER_IDENTITY_FROM_NAMES_OR_MESH_INFLUENCES',
      covers(motionSeamPairs(weighted.parts, [], weighted.rig, setup)) &&
        refusals(() => motionSeamPairs(misleading.parts, [], misleading.rig, setup))?.problems.some(p => p.code === 'CHECK_MOTION_SEAM_ROOT') === true &&
        JSON.stringify(motionSeamPairs(noBody.parts, [], noBody.rig)) === JSON.stringify(oldPairs) &&
        JSON.stringify(rootFreeUnread) === JSON.stringify(rootFreeLegacy) && rootFreeSetupCalls === 0 &&
        motionSeamSelection(rootFree.parts, legacySeams).unmeasuredRoots.length === 0,
      'weighted carriers ' + JSON.stringify(motionSeamPairs(weighted.parts, [], weighted.rig, setup).map(p => p.pair)) + '; old no-body ' + JSON.stringify(oldPairs) + '; root-free unread body keeps ' + JSON.stringify(rootFreeUnread),
      'a shoulder with no eligible body provenance cannot borrow a neckwear drawing. Legacy limb-only inputs have no new body-root declaration; root-free inputs do not inspect unrelated body identity, even when an explicit seam remains.');

    const internal = [{ pair: 'upperarm_r|forearm_r', a: 'upperarm_r', b: 'forearm_r', declared: ['legacy joint'] }];
    const internalRows = [{ pair: internal[0].pair, animation: 'idle', status: 'read' as const, drawn: 13, banded: 13, opens: [5], px: [4922], max_px: 4922, under_floor: [] }];
    const old = motionSeamLine(internal, ['idle'], 12, internalRows);
    const referenceRows: MotionSeamWorldRow[] = [{ pair: pairs[0].pair, animation: 'idle', status: 'read', drawn: 13, banded: 13,
      gap: { max_px: 4922, worst: { index: 5, px: 4922, cell: 1, box: [0, 0, 128, 123] } }, ghost: { max_px: 0, worst: null } }];
    const referenceOnly = { ...clean, worlds: motionSeamWorlds(true, true, () => referenceRows) };
    const printed = motionSeamLines(tear);
    say('SO17_ONLY_ACTIVE_NEW_ROOTS_GATE_AND_OLD_INTERNAL_WARNINGS_KEEP_THEIR_POLICY',
      old.status === 'WARN' && old.warnings === 1 && old.roots === undefined &&
        barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: old }).length === 0 &&
        JSON.stringify(clean.roots) === JSON.stringify(referenceOnly.roots) &&
        barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: referenceOnly }).length === 0 &&
        printed.some(l => l.startsWith(MOTION_SEAM_LINE + ': FAIL')) &&
        !printed.some(l => l.includes('WARN seam "coat|upperarm_r"')),
      'legacy ' + old.status + '/' + old.warnings + '; reference-only ' + JSON.stringify(referenceOnly.roots) + '; root output ' + printed.join(' | '),
      'a 4922-cell old internal joint stays WARN and non-gating; a still/default reference-only tear cannot replace the active clean reading. A new-root FAIL cannot be printed as an old WARN.');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}



/** The visible 10x6 strip is outside the arm; their 20x6 rest overlap is unchanged. */
const SO_ROOT_BODY: RunLayerSpec = { name: 'topwear', depth: 0.6, rects: [{ x0: 7, y0: 4, x1: 37, y1: 10, colour: C }] };

/** Both drawings ride hip, including its breath: relative root motion remains closed on the idle. */
function soRootConfig(): Record<string, unknown> {
  const cfg = soConfig(true);
  (cfg.assemble as Record<string, unknown>).plan = [['coat', 'full', 'topwear'], ['arm', 'full', 'handwear-r']];
  cfg.regions = { ...(cfg.regions as Record<string, string>), coat: 'hip' };
  const motion = cfg.motion as Record<string, unknown>;
  motion.tracks = [...motion.tracks as Array<Record<string, unknown>>, { bone: 'hip', prop: 'translatey', amp: 2, period: 1, phase: 0 }];
  return cfg;
}

/** Read a named failure, not a guessed single-space rendering of failLine. */
function soRootFailureLine(out: string): boolean {
  return out.split('\n').some(line => /^\s*(?:\[check\]\s*)?FAIL\s+CHECK_SEAM_OVER_MOTION:/.test(line) &&
    line.includes('"coat|upperarm_r"') && line.includes('"shoulder"'));
}

/** Child stdout is data in a case detail, never another physical tally line. */
function soRootDiagnostic(value: Record<string, unknown>): string {
  return JSON.stringify(value);
}

/**
 * Independent covered-band oracle. At t, hip moves -15t and its arm child +15t:
 * the body is x[7-15t,37-15t], the arm stays x[17,37], and their band hull
 * x[17-15t,37] is covered (the overlap width is20-15t >=5). At t=1 only
 * x[2,7), y[4,10) draws from the body's rest band outside both arm-view rest
 * drawings:5x6=30 body-owned GHOST cells. The arm-only x[22,37), y[4,10)
 * has a body-view carry-back outside both rest drawings:15x6=90 more,120 total,
 * with no GAP. No renderer output sets this count.
 */
function soRootCoveredGhostAt(t: number): { gap: number; ghost: number; ghostA: number; ghostB: number } {
  const body = (x: number, y: number): boolean => x >= 7 && x < 37 && y >= 4 && y < 10;
  const arm = (x: number, y: number): boolean =>
    (x >= 17 && x < 37 && y >= 4 && y < 32) || (x >= 12 && x < 42 && y >= 32 && y < 61) ||
    (x >= 12 && x < 42 && y < 32 && (x - 27) ** 2 + (y - 32) ** 2 <= SO_R ** 2);
  const rest = (x: number, y: number): boolean => body(x, y) || arm(x, y);
  const band = (x: number, y: number): boolean => body(x, y) && arm(x, y);
  const d = 15 * t;
  let gap = 0, ghostA = 0, ghostB = 0;
  for (let y = -64; y < 128; y++) for (let x = -64; x < 128; x++) {
    const cx = x + 0.5, cy = y + 0.5;
    const a = body(cx + d, cy), b = arm(cx, cy);
    if (!a && !b && cx >= 17 - d && cx < 37 && cy >= 4 && cy < 10 && (rest(cx + d, cy) || rest(cx, cy))) gap++;
    else if (a && !b && band(cx + d, cy) && !rest(cx, cy)) ghostA++;
    else if (b && !a && band(cx, cy) && !rest(cx + d, cy)) ghostB++;
  }
  return { gap, ghost: ghostA + ghostB, ghostA, ghostB };
}

/** Explicit parent-space translations; the shoulder animation does not key rotation. */
function soRootShoulderTracks(kind: 'ghost' | 'gap'): Array<Record<string, unknown>> {
  const track = (bone: string, end: number): Record<string, unknown> =>
    ({ bone, property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 1, v: [end] }] });
  return kind === 'gap' ? [track('sleeve_r0', 30)] : [track('hip', -15), track('sleeve_r0', 15)];
}

/** Independent GAP oracle: the translated 20x6 band spans x17..67; body ends37, arm starts47. */
function soRootGapAt30(): number {
  const body = (x: number, y: number): boolean => x >= 7 && x < 37 && y >= 4 && y < 10;
  const arm = (x: number, y: number): boolean => x >= 17 && x < 37 && y >= 4 && y < 32;
  const rest = (x: number, y: number): boolean => body(x, y) || arm(x, y);
  let n = 0;
  for (let y = 4; y < 10; y++) for (let x = 17; x < 67; x++) {
    if (!body(x, y) && !arm(x - 30, y) && (rest(x, y) || rest(x - 30, y))) n++;
  }
  return n;
}

/** RGB-only negative: white cloth over skin, with the original fixture's exact alpha and rectangles. */
function soRootWhiteFixture(dir: string): { full: string; source: string; proof: Record<string, unknown> } {
  const white: [number, number, number] = [255, 255, 255];
  const skin: [number, number, number] = [190, 135, 100];
  const full = join(dir, 'full-white');
  writeRun(full, [...SO_FULL.map(layer => ({ ...layer, rects: layer.rects.map(rect => ({ ...rect, colour: skin })) })),
    { ...SO_ROOT_BODY, rects: SO_ROOT_BODY.rects.map(rect => ({ ...rect, colour: white })) }]);
  const original = readLayers(join(dir, 'full'));
  const layers = readLayers(full);
  const painting = flatPainting();
  const sx = painting.width / layers.canvas.w, sy = painting.height / layers.canvas.h;
  // The ghost variant's explicit plan draws arm then coat. Use decoded PNGs and
  // manifest coordinates at the actual run->source scale; preserve source alpha.
  const sourceOrder = ['handwear-r', 'topwear'].map(name => layers.layers.find(layer => layer.name === name)!);
  for (const layer of sourceOrder) for (let y = 0; y < painting.height; y++) for (let x = 0; x < painting.width; x++) {
    const lx = Math.floor(x / sx) - layer.left, ly = Math.floor(y / sy) - layer.top;
    if (lx < 0 || ly < 0 || lx >= layer.pixels.width || ly >= layer.pixels.height) continue;
    const from = (ly * layer.pixels.width + lx) * 4, at = (y * painting.width + x) * 4;
    const alpha = layer.pixels.data[from + 3] / 255;
    for (let channel = 0; channel < 3; channel++) painting.data[at + channel] =
      Math.round(layer.pixels.data[from + channel] * alpha + painting.data[at + channel] * (1 - alpha));
  }
  const source = join(dir, 'painting-white.png');
  writeFileSync(source, encodePngBytes(painting));
  const decodedPainting = readPng(source);
  const sample = (layer: Layer, colour: readonly number[]): { at: [number, number]; rgba: number[]; matches: boolean } | null => {
    for (let y = 0; y < layer.pixels.height; y++) for (let x = 0; x < layer.pixels.width; x++) {
      if (layer.pixels.data[(y * layer.pixels.width + x) * 4 + 3] !== 255) continue;
      const px = Math.floor((layer.left + x + 0.5) * sx), py = Math.floor((layer.top + y + 0.5) * sy);
      const at = (py * decodedPainting.width + px) * 4;
      const rgba = Array.from(decodedPainting.data.slice(at, at + 4));
      if (colour.every((v, c) => rgba[c] === v)) return { at: [px, py], rgba, matches: rgba[3] === 255 };
    }
    return null;
  };
  const whiteSource = sample(sourceOrder[1], white), skinSource = sample(sourceOrder[0], skin);
  const sameAlpha = (a: Raster, b: Raster): boolean => a.width === b.width && a.height === b.height &&
    a.data.every((v, i) => i % 4 !== 3 || v === b.data[i]);
  const literal = (name: string, colour: readonly number[]): boolean => {
    const layer = layers.layers.find(l => l.name === name);
    return layer !== undefined && layer.opaquePx > 0 && layer.pixels.data.every((v, i, data) =>
      i % 4 === 3 || data[i - i % 4 + 3] === 0 || v === colour[i % 4]);
  };
  const alphaEqual = layers.layers.every(layer => {
    const old = original.layers.find(l => l.name === layer.name);
    return old !== undefined && layer.left === old.left && layer.top === old.top &&
      layer.right === old.right && layer.bottom === old.bottom && sameAlpha(layer.pixels, old.pixels);
  });
  return { full, source, proof: { white, skin, whiteInput: literal('topwear', white), skinInput: literal('handwear-r', skin),
    alphaAndBoxesEqual: alphaEqual, paintingAlphaEqual: sameAlpha(decodedPainting, flatPainting()),
    paintingRGBSourceConsistent: whiteSource?.matches === true && skinSource?.matches === true,
    sourceSamples: { whiteSource, skinSource }, sourceOrder: sourceOrder.map(layer => layer.name),
    inputTags: layers.layers.map(layer => layer.name), runToSource: [sx, sy] } };
}

function soRootHasGhostInfo(out: string, cells: number): boolean {
  return out.split('\n').some(line => line.includes('INFO seam "coat|upperarm_r" in "shoulder" frame ') && line.includes('ghost ' + cells + ';') &&
    line.includes('UNDER b ghost '));
}

/** Issue #708: use the real producer on SO18's already assembled flat parts; no extra CLI render/build. */
function runMotionRootTurnCases(home: string, configPath: string, full: string, head: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const P = readPartSet(home);
  const cfg = loadConfigAndAnimations(configPath).config;
  const parts = readParts(join(home, 'parts.json'));
  const images = new Map(parts.parts.map(part => [part.name, readPng(join(home, 'parts', part.name + '.png'))]));
  const proposed = draftTurn(P, readRuns(full, head), cfg);
  if (proposed.turn === null) {
    say('SO22_GENERATED_BODY_TURN_CHILD_KEEPS_ITS_NAMED_ROOT_CARRIER', false, JSON.stringify(proposed),
      'the actual layer depths must produce a turn before testing its generated identity child; no substitute pivot');
    return;
  }
  const turn = proposed.turn;
  const plain = buildRig(cfg, parts, images);
  const turned = buildRig({ ...cfg, turn }, parts, images);
  const doc = (rig: RigSpec): Record<string, unknown> => JSON.parse(rigJsonText(rig)) as Record<string, unknown>;
  // These are typed setup-policy rows only. SO18 and the public #708 comparison measure stock bands.
  const setup = (candidates: readonly MotionSeamPair[]) => candidates.map(pair => ({ pair: pair.pair, drawn: 1, banded: 1, status: 'read' as const }));
  const selected = (rig: Record<string, unknown>) => motionSeamSelection(parts, [], rig, setup);
  const a = selected(doc(plain.rig));
  let b: ReturnType<typeof selected> | null = null;
  const error = refusals(() => { b = selected(doc(turned.rig)); });
  const body = parts.parts.find(part => part.name === 'coat');
  const parent = plain.rig.slots.find(slot => slot.name === 'coat')?.bone;
  const namedTwin = parent === undefined ? '' : turnTwin('coat', parent);
  const generated = turned.turn?.find(row => row.part === 'coat');
  const expectedChild = turned.rig.bones.find(bone => bone.name === namedTwin);
  const atPivot = buildRig({ ...cfg, turn: { ...turn, pivot: turn.depths.coat } }, parts, images);
  const pivotSelection = selected(doc(atPivot.rig));
  const zero = motionSeamSelection(parts, [], doc(turned.rig), candidates => setup(candidates).map(row => ({ ...row, banded: 0, status: 'skip' as const })));
  const zeroLine = motionSeamLine(zero.pairs, ['idle'], 12, [], undefined, [], zero.unmeasuredRoots);
  const expected = a.pairs.map(pair => ({ pair: pair.pair, root: pair.root }));
  // A second legitimate body on the same carrier, made by the same producer, must not be guessed away.
  const second = { ...parts, parts: [...parts.parts, { ...body!, name: 'second_coat' }] };
  const moreImages = new Map(images); moreImages.set('second_coat', images.get('coat')!);
  const moreCfg = { ...cfg, regions: { ...cfg.regions, second_coat: cfg.regions.coat } };
  const both = buildRig({ ...moreCfg, turn: { ...turn, depths: { ...turn.depths, second_coat: turn.depths.coat } } }, second, moreImages);
  const mixed = buildRig({ ...moreCfg, turn }, second, moreImages);
  const selectMore = (rig: RigSpec) => motionSeamSelection(second, [], doc(rig), setup).pairs.filter(pair => pair.root !== undefined).map(pair => pair.pair);
  const bothPairs = selectMore(both.rig), mixedPairs = selectMore(mixed.rig);
  const actual = b as ReturnType<typeof selected> | null;
  say('SO22_GENERATED_BODY_TURN_CHILD_KEEPS_ITS_NAMED_ROOT_CARRIER',
    error === null && body?.from === 'full:topwear' && parent === 'hip' && generated !== undefined && generated.fraction !== 0 &&
      generated.twins.some(twin => twin.bone === parent && twin.twin === namedTwin) &&
      expectedChild?.parent === parent && expectedChild.x === 0 && expectedChild.y === 0 &&
      turned.rig.slots.find(slot => slot.name === 'coat')?.bone === namedTwin &&
      JSON.stringify(actual?.pairs.map(pair => ({ pair: pair.pair, root: pair.root }))) === JSON.stringify(expected) &&
      JSON.stringify(pivotSelection.pairs) === JSON.stringify(a.pairs) && atPivot.rig.slots.find(slot => slot.name === 'coat')?.bone === parent &&
      bothPairs.join(',') === 'coat|upperarm_r,second_coat|upperarm_r' && JSON.stringify(bothPairs) === JSON.stringify(mixedPairs) &&
      zero.pairs.every(pair => pair.root === undefined) && zero.unmeasuredRoots.length === 1 && zeroLine.roots?.status === 'SKIP',
    JSON.stringify({ proposed, parent, namedTwin, generated, expected, actual, error: codes(error), bothPairs, mixedPairs, zero: zeroLine.roots }),
    'actual buildRig/applyTurn output, using the same real assembled SO18 parts and exported proposal depth reader: the generated body twin preserves original named carrier/pair identity. Pivot0 emits no body twin; both/mixed eligible bodies remain selected; valid zero setup bands remain named SKIP, not identity refusal.');

  const faults: Array<[string, (rig: Record<string, unknown>) => void]> = [
    ['wrong-parent', rig => { (rig.bones as Array<Record<string, unknown>>).find(bone => bone.name === namedTwin)!.parent = 'root'; }],
    ['duplicate-twin', rig => { const bones = rig.bones as Array<Record<string, unknown>>; bones.push({ ...bones.find(bone => bone.name === namedTwin)! }); }],
    ['translated-child', rig => { (rig.bones as Array<Record<string, unknown>>).find(bone => bone.name === namedTwin)!.x = 1; }],
    ['rotated-child', rig => { (rig.bones as Array<Record<string, unknown>>).find(bone => bone.name === namedTwin)!.rotation = 1; }],
    ['unknown-binding', rig => { (rig.slots as Array<Record<string, unknown>>).find(slot => slot.name === 'coat')!.bone = 'not_the_carrier'; }],
    ['missing-transform', rig => { rig.constraints = (rig.constraints as Array<Record<string, unknown>>).filter(c => c.name !== turnConstraintName('coat')); }],
    ['duplicate-transform', rig => { const cs = rig.constraints as Array<Record<string, unknown>>; cs.push({ ...cs.find(c => c.name === turnConstraintName('coat'))! }); }],
    ['wrong-transform-source', rig => { (rig.constraints as Array<Record<string, unknown>>).find(c => c.name === turnConstraintName('coat'))!.source = 'hip'; }],
    ['wrong-local-source', rig => { (rig.constraints as Array<Record<string, unknown>>).find(c => c.name === turnConstraintName('coat'))!.localSource = false; }],
    ['wrong-transform-property', rig => { (rig.constraints as Array<Record<string, unknown>>).find(c => c.name === turnConstraintName('coat'))!.properties = { y: { to: { x: { scale: 1 } } } }; }],
    ['missing-control', rig => { rig.bones = (rig.bones as Array<Record<string, unknown>>).filter(bone => bone.name !== TURN_BONE); }],
    ['wrong-control-parent', rig => { (rig.bones as Array<Record<string, unknown>>).find(bone => bone.name === TURN_BONE)!.parent = 'hip'; }],
    ['duplicate-body-slot', rig => { const slots = rig.slots as Array<Record<string, unknown>>; slots.push({ ...slots.find(slot => slot.name === 'coat')! }); }],
  ];
  const refused = faults.map(([name, plant]) => {
    const rig = doc(turned.rig); plant(rig);
    const err = refusals(() => selected(rig));
    return { name, refused: err?.problems.some(problem => problem.code === 'CHECK_MOTION_SEAM_ROOT') === true, problems: codes(err) };
  });
  const rootFree = { ...parts, parts: parts.parts.map(part => { const copy = { ...part }; delete copy.limb; return copy; }) };
  let rootFreeCalls = 0;
  const rootFreePairs = motionSeamPairs(rootFree, [], doc(turned.rig), () => { rootFreeCalls++; return []; });
  say('SO23_BODY_TURN_PROOF_REFUSES_SPOOFED_BINDINGS_AND_ROOT_FREE_READS_NOTHING',
    error === null && refused.every(row => row.refused) && rootFreeCalls === 0 && rootFreePairs.length === 0,
    JSON.stringify({ refused, rootFreeCalls, rootFreePairs }),
    'all faults mutate private in-memory copies of actual generated output, never tracked files or dependencies. Exact naming alone cannot prove a producer identity child; root-free parts still make no setup call.');
}

/** Stock assemble/rig/render/check and both real CLI consumers; no substituted renderer or gate. */
function runMotionRootRendererCases(home: string, legacy: { out: string; fig: Record<string, unknown> | null }, report: FixtureCaseReporter): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  const dir = join(home, 'shoulder-root');
  mkdirSync(dir, { recursive: true });
  writeRun(join(dir, 'full'), [...SO_FULL, SO_ROOT_BODY]);
  writeRun(join(dir, 'head'), FRAMED_HEAD);
  writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
  const whiteFixture = soRootWhiteFixture(dir);
  const buildOne = (name: string, kind: 'normal' | 'ghost' | 'gap') => {
    const cfg = soRootConfig();
    // Only the negative changes draw order: the white body is explicitly OVER the skin arm.
    if (kind === 'ghost') (cfg.assemble as Record<string, unknown>).plan = [['arm', 'full', 'handwear-r'], ['coat', 'full', 'topwear']];
    const animations = { ...SO_BEND.animations, ...(kind === 'normal' ? { draw_order_probe: { duration: 1, loop: false, tracks: [], drawOrder: [{ t: 0 }, { t: 0.5, offsets: [{ slot: 'coat', offset: 2 }] }, { t: 1 }] } } : { shoulder: { duration: 1, loop: false,
      tracks: soRootShoulderTracks(kind) } }) };
    (cfg.motion as Record<string, unknown>).animations_from = name + '.motion.json';
    const config = join(dir, name + '.json');
    writeFileSync(config, JSON.stringify(cfg));
    writeFileSync(join(dir, name + '.motion.json'), JSON.stringify({ spec: 'rigc-motion/1', animations }));
    const out = join(dir, name);
    const result = runCli(['build', '--config', config, '--source', kind === 'ghost' ? whiteFixture.source : join(dir, 'painting.png'),
      '--full', kind === 'ghost' ? whiteFixture.full : join(dir, 'full'), '--head', join(dir, 'head'), '--out', out]);
    return { ...result, home: out, fig: readJsonFile(join(out, 'check', 'check.json')) };
  };
  const normal = buildOne('normal', 'normal');
  const ghost = buildOne('ghost-only', 'ghost');
  const torn = buildOne('gap', 'gap');
  const line = torn.fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined;
  const normalLine = normal.fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined;
  const ghostLine = ghost.fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined;
  const normalBreath = (normal.fig?.BREATH_VISIBLE ?? {}) as Record<string, unknown>;
  const normalParts = existsSync(join(normal.home, 'parts.json')) ? readParts(join(normal.home, 'parts.json')) : null;
  const visibleCoat = normalParts?.parts.find(p => p.name === 'coat')?.visible_px ?? 0;
  const reread = join(dir, 'raw');
  const render = spawnRigc(suiteRigc(), ['render', '--candidate', join(torn.home, 'check', 'build'), '--seam', 'coat:upperarm_r', '--fps', '12', '--max', '16', '--geometry', '--out', reread]);
  const frames = readJsonFile(join(reread, 'frames.json'));
  const sets = Array.isArray(frames?.sets) ? frames.sets as Array<{ animation: string; dir: string }> : [];
  const shoulder = sets.find(s => s.animation === 'shoulder');
  const raw = shoulder === undefined ? null : readJsonFile(join(reread, shoulder.dir, 'seam.json'));
  const pair = (raw?.pairs as Array<{ gap: { frames: Array<{ index: number; px: number }> } }> | undefined)?.[0];
  const at30 = pair?.gap.frames.find(h => h.index === 12)?.px;
  const expectedGap = soRootGapAt30();
  const expectedUnderGapGhost = (37 - 17) * (10 - 4); // Public flat rest overlap, 20x6; body is UNDER.
  const expectedRootTotal = expectedGap + expectedUnderGapGhost;
  const ghostReread = join(dir, 'raw-ghost');
  const ghostRender = spawnRigc(suiteRigc(), ['render', '--candidate', join(ghost.home, 'check', 'build'), '--seam', 'coat:upperarm_r', '--fps', '12', '--max', '16', '--out', ghostReread]);
  const ghostFrames = readJsonFile(join(ghostReread, 'frames.json'));
  const ghostSets = Array.isArray(ghostFrames?.sets) ? ghostFrames.sets as Array<{ animation: string; dir: string }> : [];
  const ghostShoulder = ghostSets.find(s => s.animation === 'shoulder');
  const ghostRaw = ghostShoulder === undefined ? null : readJsonFile(join(ghostReread, ghostShoulder.dir, 'seam.json'));
  const ghostPair = (ghostRaw?.pairs as Array<{ gap: { frames: Array<{ index: number; px: number }> }; ghost: { frames: Array<{ index: number; px: number }> } }> | undefined)?.[0];
  const ghostAtEnd = ghostPair?.ghost.frames.find(h => h.index === 12)?.px;
  const independentCovered = Array.from({ length: 13 }, (_, index) => soRootCoveredGhostAt(index / 12));
  const expectedGhost = independentCovered[12].ghost;
  const rootRow = line?.rows.find(r => r.pair === 'coat|upperarm_r' && r.animation === 'shoulder');
  const ghostParts = existsSync(join(ghost.home, 'parts.json')) ? readParts(join(ghost.home, 'parts.json')) : null;
  const opaqueColours = (name: string, colour: readonly number[]): { opaque: number; literal: number; alphaEqual: boolean } => {
    if (!existsSync(join(ghost.home, 'parts', name + '.png')) || !existsSync(join(normal.home, 'parts', name + '.png'))) return { opaque: 0, literal: 0, alphaEqual: false };
    const image = readPng(join(ghost.home, 'parts', name + '.png')), old = readPng(join(normal.home, 'parts', name + '.png'));
    let opaque = 0, literal = 0;
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3] === 255) {
      opaque++; if (colour.every((v, c) => image.data[i + c] === v)) literal++;
    }
    return { opaque, literal, alphaEqual: image.width === old.width && image.height === old.height && image.data.every((v, i) => i % 4 !== 3 || v === old.data[i]) };
  };
  const whitePart = opaqueColours('coat', [255, 255, 255]), skinPart = opaqueColours('upperarm_r', [190, 135, 100]);
  const ghostRig = existsSync(join(ghost.home, 'rig', 'rig.json')) ? readJsonFile(join(ghost.home, 'rig', 'rig.json')) : null;
  const ghostSlots = Array.isArray(ghostRig?.slots) ? ghostRig.slots as Array<{ name: string }> : [];
  const overSkin = ghostSlots.findIndex(s => s.name === 'coat') > ghostSlots.findIndex(s => s.name === 'upperarm_r') && ghostSlots.some(s => s.name === 'upperarm_r');
  const keptInfo = soRootHasGhostInfo(ghost.out, expectedGhost);
  const droppedInfoRed = !soRootHasGhostInfo(ghost.out.split('\n').filter(line => !line.includes('INFO seam')).join('\n'), expectedGhost);
  const removed = line === undefined ? null : motionSeamLine(line.pairs.filter(p => p.root === undefined), line.animations, line.fps,
    line.rows.filter(r => line.pairs.some(p => p.pair === r.pair && p.root === undefined)));
  const directOut = join(dir, 'check-again');
  const direct = runCli(['check', '--rig', join(torn.home, 'rig'), '--parts', torn.home, '--out', directOut]);
  const directFig = readJsonFile(join(directOut, 'check.json'));
  say('SO18_STOCK_RENDERER_SHOULDER_GAP_AND_GHOST_MATCH_INDEPENDENT_FLAT_CELL_ORACLES',
    normal.status === 0 && normal.fig?.PASS === true && normalBreath.status === 'PASS' && visibleCoat > 0 && normalLine?.roots?.status === 'PASS' &&
      normalLine.roots.mode === 'gap-open+under-ghost' && render.status === 0 && expectedGap === 60 && at30 === expectedGap && rootRow?.opens.includes(12) === true &&
      rootRow.px[rootRow.opens.indexOf(12)] === expectedRootTotal && rootRow.worst?.kind === 'gapOpen+underGhost' && line?.roots?.status === 'FAIL' &&
      rootRow.cells?.some(c => c.index === 12 && c.gapOpen === expectedGap && c.underGhost === expectedUnderGapGhost && c.counted === expectedRootTotal) === true &&
      ghostRender.status === 0 && independentCovered.every(frame => frame.gap === 0) && expectedGhost === 120 && independentCovered[12].ghostA === 30 && independentCovered[12].ghostB === 90 && ghostAtEnd === expectedGhost &&
      ghostPair?.gap.frames.length === 0 && ghost.status === 1 && ghost.fig?.PASS === false &&
      ghostLine?.roots?.status === 'FAIL' && ghostLine.roots.mode === 'gap-open+under-ghost' &&
      ghostLine.rows.some(r => r.pair === 'coat|upperarm_r' && r.animation === 'shoulder' && r.opens.includes(12) && r.cells?.some(c => c.index === 12 && c.under === 'b' && c.underGhost === 90 && c.overGhost === 30) === true) &&
      whiteFixture.proof.whiteInput === true && whiteFixture.proof.skinInput === true &&
      whiteFixture.proof.alphaAndBoxesEqual === true && whiteFixture.proof.paintingAlphaEqual === true && whiteFixture.proof.paintingRGBSourceConsistent === true &&
      whitePart.literal > 0 && skinPart.literal > 0 && whitePart.alphaEqual && skinPart.alphaEqual && overSkin &&
      ghostParts?.parts.find(p => p.name === 'coat')?.from === 'full:topwear' &&
      ghostParts.parts.find(p => p.name === 'upperarm_r')?.from === 'full:handwear-r' && keptInfo && droppedInfoRed &&
      removed !== null && removed.roots === undefined && removed.status !== 'FAIL',
    soRootDiagnostic({ normalExit: normal.status, normalBreath, visibleCoat, normalRoot: normalLine?.roots,
      stockFrame12Gap: at30, independentGap: expectedGap, expectedUnderGapGhost, expectedRootTotal, stockFrame12Ghost: ghostAtEnd, independentGhost: expectedGhost, independentCovered, stockGhostGapFrames: ghostPair?.gap.frames,
      ghostExit: ghost.status, ghostPass: ghost.fig?.PASS, ghostRoot: ghostLine?.roots, activeRoot: rootRow, omissionMutant: removed?.status,
      whiteFixture: whiteFixture.proof, whitePart, skinPart, overSkin, keptInfo, droppedInfoRed,
      normalChild: normal.status === 0 ? undefined : normal.out, ghostChild: ghost.status === 0 ? undefined : ghost.out }),
    'translatex30 leaves an uncovered10x6 band-hull rectangle:60 GAP cells by independent integer-centre enumeration. The covered negative moves hip-15 and compensates its child+15: its hull is covered at every time, while5x6body-owned plus15x6arm-owned cells give120mixed ghost cells:90skin UNDER cells gate,30white cloth OVER cells do not; input and generated PNG readers must prove RGB/provenance and unchanged alpha. Normal remains green; the under-exposed real build must fail with the90UNDER-owned cells. Dropping the root or ghost INFO is planted red.');
  const orderOut = join(dir, 'actual-draw-order');
  const normalBuild = join(normal.home, 'check', 'build');
  const orderRender = spawnRigc(suiteRigc(), ['render', '--candidate', normalBuild, '--animation', 'draw_order_probe', '--fps', '12', '--max', '16', '--geometry', '--out', orderOut]);
  const orderManifest = readJsonFile(join(orderOut, 'frames.json'));
  const orderSet = (orderManifest?.sets as Array<{ animation: string; dir: string }> | undefined)?.find(s => s.animation === 'draw_order_probe');
  const geometry = orderSet === undefined ? null : readJsonFile(join(orderOut, orderSet.dir, GEOMETRY_FILE));
  const orderPair = normalLine?.pairs.find(p => p.pair === 'coat|upperarm_r');
  let actualOrders: string[] = [];
  let poserName = '', geometryEqualsPoser = false;
  if (orderRender.status === 0 && orderPair !== undefined && Array.isArray(geometry?.frames)) {
    const skeleton = join(normalBuild, 'skeleton.json'), atlas = join(normalBuild, 'skeleton.atlas');
    const candidate = loadRootCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'), atlasDir: normalBuild, label: 'public draw-order key control' }, { skeleton, atlas }, undefined);
    const posed = throughRootPoser(candidate.choice, p => sampleRootAnimation(p, 'draw_order_probe', 12, { geometry: true }));
    poserName = posed.poser;
    geometryEqualsPoser = JSON.stringify(geometry.frames.map(f => (f as Record<string, unknown>).attachments)) === JSON.stringify(posed.value.map(f => f.attachments));
    const reader = motionRootDrawOrderReader(orderOut);
    actualOrders = [0, 9, 12].map(index => reader(orderPair, 'draw_order_probe', index, index / 12));
  }
  say('SO25_STOCK_GEOMETRY_RESOLVES_ACTUAL_CORE_POSER_DRAW_ORDER_KEYS',
    orderRender.status === 0 && poserName === 'core' && geometryEqualsPoser && actualOrders.join(',') === 'a,b,a',
    soRootDiagnostic({ renderExit: orderRender.status, poserName, geometryEqualsPoser, actualOrders }),
    'the normal gated public fixture has a draw-order offset key moving coat from before to after upperarm_r at0.5s, then restoring at1s. Stock geometry equals actual core-poser attachments on every frame; samples0/0.75/1s give reader owners a,b,a, contradicting a static slot roster. The middle sample is inside the keyed span, not on the accumulated1/12s boundary.');
  const summary = (out: string): string =>
    out.split('\n').map(l => l.replace(/^\[check\] /, '')).find(l => l.startsWith('check: ')) ?? '';
  const reports = [legacy, normal, torn, { out: direct.out, fig: directFig }];
  const namedPlant = printedFailLine({ code: 'CHECK_SEAM_OVER_MOTION', object: 'body-root seam "coat|upperarm_r" in "shoulder"', detail: 'planted formatter witness' });
  const matcherControls = soRootFailureLine(namedPlant) && soRootFailureLine('[check] ' + namedPlant) &&
    !soRootFailureLine(namedPlant.replace('CHECK_SEAM_OVER_MOTION', 'CHECK_OTHER')) &&
    !soRootFailureLine(namedPlant.replace('coat|upperarm_r', 'coat|upperarm_l')) && !soRootFailureLine(namedPlant.replace('"shoulder"', '"idle"'));
  const rawPlant = namedPlant + '\n' + namedPlant;
  const escapedPlant = soRootDiagnostic({ child: rawPlant });
  const escapedControls = !escapedPlant.includes('\n') && rawPlant.includes('\n');
  const forwarded = matcherControls && escapedControls && torn.status === 1 && direct.status === 1 &&
    onlyFailedCheckBar(torn.fig, MOTION_SEAM_LINE) && onlyFailedCheckBar(directFig, MOTION_SEAM_LINE) &&
    JSON.stringify(barsNotMet(torn.fig ?? {})) === JSON.stringify([MOTION_SEAM_LINE]) &&
    JSON.stringify(barsNotMet(directFig ?? {})) === JSON.stringify([MOTION_SEAM_LINE]) &&
    checkBarIs(legacy.fig, MOTION_SEAM_LINE, 'no-root-gate') && checkBarIs(normal.fig, MOTION_SEAM_LINE, 'PASS') &&
    reports.every(r => summaryMatchesBarOutcomes(summary(r.out), r.fig)) &&
    [torn.out, direct.out].every(out => soRootFailureLine(out) && out.includes('check: FAIL — ') && out.includes(MOTION_SEAM_LINE + ': FAIL'));
  say('SO19_ROOT_FAILURE_REACHES_REAL_CHECK_AND_BUILD_PASS_TALLY_AND_EXIT', forwarded,
    soRootDiagnostic({ buildExit: torn.status, checkExit: direct.status, buildBars: barsNotMet(torn.fig ?? {}), checkBars: barsNotMet(directFig ?? {}),
      summaries: reports.map(r => summary(r.out)), matcherControls, escapedControls,
      children: forwarded ? undefined : { build: torn.out, check: direct.out } }),
    'real build and check both write PASS=false, retain only the new failed root bar, print its named failure and counted failed summary, and return1; escaped diagnostics cannot inject child FAIL lines into the tally.');
  runMotionRootTurnCases(normal.home, join(dir, 'normal.json'), join(dir, 'full'), join(dir, 'head'), say);
}

/** Issue #591: hand-computable sidecars fix the environment contract. */
function runMotionSeamWorldCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('seam-world-controls');
  try {
    const pairs = [{ pair: 'a|b', a: 'a', b: 'b', declared: ['fixture declaration'] }];
    const hit = (index: number, px: number, w: number, h: number) => ({ index, px, cell: 1, box: [0, 0, w, h] });
    const raw = (world: 'default' | 'still'): MotionSeamWorldRow[] => {
      const home = join(dir, world);
      mkdirSync(join(home, 'idle'), { recursive: true });
      writeFileSync(join(home, 'frames.json'), JSON.stringify({ sets: [{ animation: 'idle', dir: 'idle' }] }));
      const gap = world === 'default' ? [hit(0, 1, 1, 1)] : [hit(1, 6, 3, 2)];
      const ghost = world === 'default' ? [hit(1, 2, 2, 1)] : [hit(2, 9, 3, 3)];
      writeFileSync(join(home, 'idle', 'seam.json'), JSON.stringify({ spec: 'rigc-seam/1', animation: 'idle', fps: 12,
        pairs: [{ a: 'a', b: 'b', status: 'read', drawn: 3, banded: 3, opens: world === 'default' ? [0, 1] : [1, 2],
          gap: { frames: gap }, ghost: { frames: ghost } }] }));
      return readMotionSeamWorldRows(home, ['idle'], 12, pairs);
    };
    const calls: string[] = [];
    const worlds = motionSeamWorlds(true, true, (world) => { calls.push(world); return raw(world); });
    const holds = (w: typeof worlds): boolean => w !== undefined &&
      JSON.stringify(w.default.wind) === '[1,0]' && JSON.stringify(w.still.wind) === '[0,0]' &&
      JSON.stringify(w.default.gravity) === '[0,1]' && JSON.stringify(w.still.gravity) === '[0,1]' &&
      w.default.rows[0]?.gap.max_px === 1 && w.default.rows[0]?.ghost.max_px === 2 &&
      w.still.rows[0]?.gap.max_px === 6 && w.still.rows[0]?.gap.worst?.index === 1 && w.still.rows[0]?.ghost.max_px === 9;
    say('SO05_PHYSICS_WORLDS_KEEP_RAW_GAP_AND_GHOST_COUNTS_EVEN_UNDER_THE_WARNING_FLOOR',
      holds(worlds) && calls.join(',') === 'default,still' && Object.keys(worlds?.default.rows[0].gap ?? {}).join(',') === 'max_px,worst',
      JSON.stringify(worlds),
      'issue #591: default has a one-cell gap and a two-cell line ghost; still has a 3x2 gap and a 3x3 ghost, by hand. Raw cell counts, not distances or new bars.');
    const missing = motionSeamWorlds(true, true, () => raw('default'));
    const swapped = worlds === undefined ? undefined : { default: worlds.still, still: worlds.default };
    const base = motionSeamLine(pairs, ['idle'], 12, []);
    const beforeBytes = JSON.stringify(base);
    const withWorlds = { ...base, worlds };
    const printed = motionSeamLines(withWorlds);
    say('SO06_MISSING_OR_SWAPPED_STILL_AND_SUPPRESSED_OUTPUT_FAIL_THE_SAME_READING',
      !holds(missing) && !holds(swapped) && printed.some(l => l.includes('world "default"') && l.includes('gap 1')) &&
        printed.some(l => l.includes('world "still"') && l.includes('gap 6')) &&
        !motionSeamLines(base).some(l => l.includes('world "still"')) &&
        barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: withWorlds }).length === 0 && base.warnings === withWorlds.warnings && JSON.stringify(base) === beforeBytes,
      'missing still ' + holds(missing) + ', swapped ' + holds(swapped) + '; ' + printed.join(' | '),
      'planted: both callbacks reading default, labels swapped, world lines suppressed; adding a reading cannot add a bar or alter existing warning counts.');
    let untouched = 0;
    const absent = motionSeamWorlds(false, true, () => { untouched++; return raw('default'); });
    const noWind = motionSeamWorlds(true, false, raw);
    const noBand = motionSeamWorlds(true, true, () => raw('default').map(r => ({ ...r, status: 'skip' as const, banded: 0 })));
    say('SO07_NONPHYSICS_CALLS_NOTHING_AND_UNAVAILABLE_WORLDS_ARE_NAMED_SKIPS',
      absent === undefined && untouched === 0 && noWind?.still.status === 'SKIP' && noWind.still.reason?.includes('no physics constraint answers wind') === true &&
        noWind.still.rows.length === 0 && noBand?.default.status === 'SKIP' && noBand.default.reason?.includes('no band') === true,
      'nonphysics ' + String(absent) + ', calls ' + untouched + '; no wind ' + JSON.stringify(noWind?.still),
      'no physics adds no key or call; a physics rig with no wind response cannot pass a schedule rigc refuses, and no band is not a measured zero.');
    if (worlds !== undefined) {
      const kept = join(dir, 'published');
      const saved = { default: { ...worlds.default, dir: 'seam_motion/default' }, still: { ...worlds.still, dir: 'seam_motion/still' } };
      const refsHold = (w: typeof saved): boolean => (['default', 'still'] as const).every(name =>
        w[name].dir === 'seam_motion/' + name && existsSync(join(kept, w[name].dir, 'frames.json')) &&
        existsSync(join(kept, w[name].dir, 'idle', 'seam.json')));
      publishMotionSeamWorlds(kept, dir, saved, () => writeFileSync(join(kept, 'check.json'), JSON.stringify(saved)));
      const keptRaw = JSON.parse(readFileSync(join(kept, saved.still.dir, 'idle', 'seam.json'), 'utf8')) as { pairs: Array<{ gap: { frames: unknown[] } }> };
      const broken = { ...saved, still: { ...saved.still, dir: 'seam_motion/missing' } };
      say('SO10_COMPACT_WORLDS_KEEP_MAX_AND_WORST_AND_REFERENCE_REAL_RAW_SIDECARS',
        refsHold(saved) && !refsHold(broken) && keptRaw.pairs[0].gap.frames.length === 1 &&
          Object.keys(saved.still.rows[0].gap).join(',') === 'max_px,worst' && saved.still.rows[0].gap.worst?.index === 1,
        'raw references ' + refsHold(saved) + '; planted missing reference ' + refsHold(broken) + '; still raw hits ' + keptRaw.pairs[0].gap.frames.length,
        'full per-frame hits remain in the referenced rigc seam.json; adding frames to the compact kind or pointing at an absent directory fails this reading.');
      const oldCheck = readFileSync(join(kept, 'check.json'), 'utf8');
      raw('default'); raw('still');
      rmSync(join(dir, 'still', 'idle', 'seam.json'));
      const missingRaw = refusals(() => publishMotionSeamWorlds(kept, dir, saved, () => { throw new Error('must not publish missing raw'); }));
      raw('still');
      writeFileSync(join(dir, 'still', 'frames.json'), JSON.stringify({ sets: [{ animation: 'idle', dir: join(dir, 'still', 'idle') }] }));
      const absoluteRaw = refusals(() => publishMotionSeamWorlds(kept, dir, saved, () => { throw new Error('must not publish absolute frame dir'); }));
      raw('still');
      let rolledBack = false;
      try { publishMotionSeamWorlds(kept, dir, saved, () => { writeFileSync(join(kept, 'check.json'), 'partial'); throw new Error('planted publication refusal'); }); }
      catch (err) { rolledBack = (err as Error).message === 'planted publication refusal'; }
      say('SO11_MISSING_RAW_AND_FAILED_CHECK_PUBLICATION_CANNOT_LEAVE_BROKEN_REFERENCES',
        missingRaw?.problems.some(p => p.code === 'FRAMES_SIDECAR') === true && absoluteRaw?.problems.some(p => p.code === 'FRAMES_SIDECAR') === true && rolledBack && refsHold(saved) &&
          readFileSync(join(kept, 'check.json'), 'utf8') === oldCheck,
        'missing raw ' + codes(missingRaw) + '; absolute raw ' + codes(absoluteRaw) + '; rolled back ' + rolledBack + '; original check and raw references restored',
        'planted missing seam.json and an absolute frame-set directory refuse before publication; a failed check writer restores the prior directory and check bytes.');
      raw('still');
    }
    writeFileSync(join(dir, 'still', 'idle', 'seam.json'), '{}');
    const refused = refusals(() => readMotionSeamWorldRows(join(dir, 'still'), ['idle'], 12, pairs));
    say('SO08_MALFORMED_WORLD_SIDECARS_ARE_REFUSED_BY_NAME',
      refused !== null && refused.problems.some(p => p.code === 'FRAMES_SIDECAR'), codes(refused),
      'informational readings must not turn a malformed sidecar into a successful zero.');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}


/** Issue #1269: independent inventories, with no source mutation or inferred pair. */
function runRequirementsMotionSeamCases(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const parts: PartsFile = { rig_size: [8, 8], scale_rig_per_source: 1, ghost_px: {}, parts: ['cloth', 'arm', 'trim'].map(name => ({
    name, from: 'full:neckwear', x: 0, y: 0, w: 2, h: 2, opaque_px: 4, projected_core_px: 4,
    source_px_taken: 4, refused_drift_px: 0, merged_px: 0, seam_override_px: 0,
  })) };
  parts.parts.forEach(Object.freeze);
  Object.freeze(parts.parts);
  Object.freeze(parts);
  const before = serializeParts(parts);
  const path = join(dir, 'motion-only-contract.json');
  const declarations = [{ part: 'cloth', neighbour: 'arm' }];
  writeFileSync(path, JSON.stringify({ spec: REQUIREMENTS_SPEC, requirements: [], motion_seams: declarations }));
  const file = readRequirements(path);
  const selected = motionSeamSelection(parts, [], undefined, undefined, file.motion_seams).pairs;
  const pairsWrapper = motionSeamPairs(parts, [], undefined, undefined, file.motion_seams);
  const dropped = motionSeamSelection(parts, []).pairs;
  const readsDeclared = (pairs: readonly MotionSeamPair[]): boolean => pairs.length === 1 &&
    pairs[0].a === 'cloth' && pairs[0].b === 'arm' && pairs[0].declared.some(source => source.includes('requirements') && source.includes('motion_seams'));
  say('SO32_REQUIREMENTS_ONLY_MOTION_SEAMS_SELECT_FROZEN_PARTS_AND_DROPPING_THE_SOURCE_FAILS',
    readsDeclared(selected) && readsDeclared(pairsWrapper) && !readsDeclared(dropped) && dropped.length === 0 && serializeParts(parts) === before,
    `selected ${JSON.stringify(selected)}; dropped-source mutant ${JSON.stringify(dropped)}; parts bytes unchanged ${serializeParts(parts) === before}`,
    'issue #1269 premise: frozen parts select zero pairs until an external declaration is passed; config is carried only through assembly (SO31). Both selection APIs read the requirements source, and dropping it fails this predicate');

  const manifest = { ...parts, motion_seams: declarations };
  const distance = [{ name: 'old_seam', part: 'arm', neighbour: 'trim' }];
  const external = [{ part: 'arm', neighbour: 'cloth' }, { part: 'cloth', neighbour: 'trim' }];
  const union = motionSeamSelection(manifest, distance, undefined, undefined, external).pairs;
  const canonical = (pair: MotionSeamPair): string => JSON.stringify([pair.a, pair.b].sort());
  const expected = [JSON.stringify(['arm', 'cloth']), JSON.stringify(['arm', 'trim']), JSON.stringify(['cloth', 'trim'])].sort();
  const unionHolds = (pairs: readonly MotionSeamPair[]): boolean => JSON.stringify(pairs.map(canonical).sort()) === JSON.stringify(expected) &&
    pairs.find(pair => canonical(pair) === expected[0])?.declared.length === 2 &&
    pairs.some(pair => pair.declared.includes('requirement "old_seam" (seam)'));
  const duplicateMutant = [...union, { pair: 'arm|cloth', a: 'arm', b: 'cloth', declared: ['requirements.motion_seams[0]'] }];
  const lostProvenanceMutant = union.map(pair => canonical(pair) === expected[0] ? { ...pair, declared: pair.declared.slice(0, 1) } : pair);
  say('SO33_MOTION_SEAM_SOURCES_UNION_AND_REVERSED_DUPLICATES_KEEP_ALL_PROVENANCE_ONCE',
    unionHolds(union) && !unionHolds(duplicateMutant) && !unionHolds(lostProvenanceMutant) &&
      JSON.stringify(motionSeamPairs(parts, [], undefined, undefined, [])) === JSON.stringify(dropped) &&
      JSON.stringify(motionSeamPairs(manifest, [], undefined, undefined, [])) === JSON.stringify(motionSeamPairs(manifest, [])) && serializeParts(parts) === before,
    `union ${JSON.stringify(union)}; duplicate mutant accepted ${unionHolds(duplicateMutant)}; provenance mutant accepted ${unionHolds(lostProvenanceMutant)}`,
    'issue #1269 tower ruling: explicit declarations and distance requirements form a union; reversed cross-source pairs count once with both sources, [] adds nothing and inventories need not match');

  const missing = [{ part: 'cloth', neighbour: 'absent' }];
  const rejected = refusals(() => motionSeamSelection(parts, [], undefined, undefined, missing));
  const refusesMissing = (error: PartsError | null): boolean => error?.problems.some(problem => problem.code === 'REQUIREMENTS_RESOLVES' && problem.detail.includes('absent')) === true;
  say('SO34_REQUIREMENTS_MOTION_SEAMS_CANNOT_ACCEPT_A_PART_MISSING_FROM_THE_FROZEN_MANIFEST',
    refusesMissing(rejected) && !refusesMissing(null) && serializeParts(parts) === before,
    `missing-part declaration ${codes(rejected)}; accepting mutant refused ${refusesMissing(null)}`,
    'issue #1269: accepting a disagreeing name is a missing-part error under the shared declaration rules, not a new inventory-conflict rule; an accepting mutant fails the refusal predicate');
}

/** Issue #591: the injected runner observes the actual orchestration, including custom schedules. */
/**
 * Issue #941: an animation that tears the elbow on frame 7 of 13 alone — the forearm's bone translated 20 rig px
 * along the arm on that key and on no other, so frames 6 and 8 are the setup pose. A sampler that reads every
 * second, third or fourth frame from 0 never reads frame 7. `hold` keys the same bone at 0 throughout: the clean twin.
 */
const SO_TEAR_FRAME = 7;
function soTearMotion(along: number): Record<string, unknown> {
  return { spec: 'rigc-motion/1', animations: { tear: { duration: 1, loop: false, tracks: [{ bone: 'sleeve_r1', property: 'translate', keys: [
    { t: 0, v: [0, 0] }, { t: (SO_TEAR_FRAME - 1) / 12, v: [0, 0] }, { t: SO_TEAR_FRAME / 12, v: [along, 0] }, { t: (SO_TEAR_FRAME + 1) / 12, v: [0, 0] }, { t: 1, v: [0, 0] }] }] } } };
}

type SoBuilt = (label: string, limbs: boolean, patch?: Record<string, unknown>, fullRun?: string) => { status: number; out: string; fig: Record<string, unknown> | null; stage: string };

/** Issue #941: `seam_over_motion.required` — every declared pair, every frame, 0 background cells; planted, clean, undeclared and malformed. */
function runSeamRequiredCases(dir: string, built: SoBuilt, say: (name: string, ok: boolean, detail: string, why: string) => void, runCli: (args: string[]) => { status: number; out: string }): void {
  runSeamCellChecks(join(dir, 'cell-evidence'), say);
  writeFileSync(join(dir, 'anim-tear.json'), JSON.stringify(soTearMotion(20)));
  writeFileSync(join(dir, 'anim-hold.json'), JSON.stringify(soTearMotion(0)));
  const reqAt = (name: string, block: unknown): string => {
    writeFileSync(join(dir, `${name}.json`), `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], ...(block === undefined ? {} : { seam_over_motion: block }) })}\n`);
    return `${name}.json`;
  };
  const required = reqAt('seam-required', { required: true });
  const motion = (file: string): Record<string, unknown> => ({ motion: { ...(soConfig(true).motion as Record<string, unknown>), animations_from: file } });
  const explicit = {
    limbs: undefined,
    motion_seams: [{ part: 'upperarm_r', neighbour: 'forearm_r' }],
    assemble: { ...(soConfig(true).assemble as Record<string, unknown>), plan: [['upperarm_r', 'full', 'author:upperarm'], ['forearm_r', 'full', 'author:forearm']] },
  };
  const fails = (out: string): string[] => out.split('\n').map((l) => l.replace(/^\[check\] /, '').trim()).filter((l) => l.startsWith(`FAIL  ${MOTION_SEAM_REQUIRED_CODE}: `));
  const lineOf = (fig: Record<string, unknown> | null): MotionSeamLine | null => (fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined) ?? null;
  // The figure the refusal must quote, read off a fresh stock render of the undeclared build, not off the code under test.
  const gapOpenOf = (stage: string, label: string): Array<{ index: number; px: number }> => {
    const again = join(dir, `${label}-again`);
    const r = spawnRigc(suiteRigc(), ['render', '--candidate', join(stage, 'check', 'build'), '--seam', 'upperarm_r:forearm_r', '--fps', '12', '--max', '16', '--out', again]);
    if (r.status !== 0) return [];
    const fr = readJsonFile(join(again, 'frames.json'));
    const set = (Array.isArray(fr?.sets) ? fr.sets : []).find((s: Record<string, unknown>) => s.animation === 'tear') as Record<string, unknown> | undefined;
    const seam = set === undefined ? null : readJsonFile(join(again, String(set.dir), 'seam.json'));
    const pair = (seam?.pairs as Array<{ gapOpen: { frames: Array<{ index: number; px: number }> } }> | undefined)?.[0];
    return pair === undefined ? [] : pair.gapOpen.frames.map((h) => ({ index: h.index, px: h.px }));
  };
  const sampled = (frames: readonly number[]): boolean => [2, 3, 4].some((k) => frames.some((f) => f % k === 0));
  for (const [cls, label, patch, run] of [['internal-joint', 'tear-joint', {}, undefined], ['explicit', 'tear-explicit', explicit, 'full-stopped']] as const) {
    const plain = built(`${label}-plain`, true, { ...patch, ...motion('anim-tear.json') }, run);
    const planted = built(label, true, { ...patch, ...motion('anim-tear.json'), requirements: required }, run);
    const hits = gapOpenOf(plain.stage, label);
    const worst = hits.find((h) => h.index === SO_TEAR_FRAME);
    const f = fails(planted.out);
    const want = `FAIL  ${MOTION_SEAM_REQUIRED_CODE}: ${cls} seam "upperarm_r|forearm_r" in "tear" at frame ${SO_TEAR_FRAME} (t = ${SO_TEAR_FRAME * (1 / 12)}s) — background on 1 of 13 frame(s) read [${SO_TEAR_FRAME}]: found ${worst?.px ?? 'NONE'} px (rigc gapOpen cells of `;
    const req = lineOf(planted.fig)?.required;
    say(
      `SO27_REQUIRED_REFUSES_BACKGROUND_ON_ONE_UNSAMPLED_FRAME_OF_AN_${cls === 'explicit' ? 'EXPLICIT' : 'INTERNAL_JOINT'}_PAIR_BY_NAME`,
      plain.status === 0 && plain.fig?.PASS === true && lineOf(plain.fig)?.required === undefined &&
        hits.length === 1 && worst !== undefined && worst.px > 0 && !sampled(hits.map((h) => h.index)) &&
        planted.status === 1 && onlyFailedCheckBar(planted.fig, MOTION_SEAM_LINE) && f.length === 1 && f[0].startsWith(want) && f[0].includes('declares seam_over_motion.required: true') &&
        req?.status === 'FAIL' && req.failed === 1 && readMotionSeamCellSidecar(join(planted.stage, 'check'), req)?.frames.length === 1 && JSON.stringify(withoutCheckRows(req.pairs.map(({ open_frames: _evidence, ...pair }) => pair))) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', class: cls, frames: 26, background_frames: 1, max_px: worst.px }]) &&
        barsNotMet(planted.fig ?? {}).includes(MOTION_SEAM_LINE) && planted.out.includes('build: stopped at check'),
      `undeclared: exit ${plain.status}, PASS ${String(plain.fig?.PASS)}, required ${lineOf(plain.fig)?.required === undefined ? 'absent' : 'PRESENT'}; stock gapOpen frames ${JSON.stringify(hits)}; declared: exit ${planted.status}, ${f[0] ?? 'no refusal'}; block ${JSON.stringify(req)}`,
      `issue #941: the defect the card names, background inside the band in motion, on frame ${SO_TEAR_FRAME} of 13 alone — a frame no every-2nd, 3rd or 4th sampler reads. Undeclared it is accepted (today's warning, exit 0); under seam_over_motion.required the ${cls} pair is refused by name with the frame and the cells a fresh stock render finds there, and build emits no artifact`,
    );
    if (cls === 'explicit') {
      const clean = built('required-explicit-hold', true, { ...explicit, ...motion('anim-hold.json'), requirements: required }, run);
      const cleanLine = lineOf(clean.fig);
      const cleanRequired = cleanLine?.required;
      const cleanRequirements = clean.fig?.requirements as { summary: RequirementsSummary; lines: Record<string, RequirementLine> } | undefined;
      const summary = cleanRequirements?.summary;
      const rows = cleanLine?.rows ?? [];
      const source = readRequirements(join(dir, required));
      const parts = readParts(join(clean.stage, 'parts.json'));
      say(
        'SO31_MOTION_SEAMS_REQUIRED_READS_EVERY_FRAME_WITH_ZERO_REQUIREMENT_PASSES',
        clean.status === 0 && clean.fig?.PASS === true && source.requirements.length === 0 && source.seam_over_motion?.required === true &&
          JSON.stringify(parts.motion_seams) === JSON.stringify(explicit.motion_seams) &&
          summary?.declared === 0 && summary.measured === 0 && summary.pass === 0 && summary.fail === 0 && summary.not_measurable === 0 &&
          Object.keys(cleanRequirements?.lines ?? {}).length === 0 && cleanLine?.animations.length === 2 &&
          rows.length === 2 && rows.every(row => row.pair === 'upperarm_r|forearm_r' && row.status === 'read' && row.drawn === 13 && row.banded === 13) &&
          cleanRequired?.status === 'PASS' && cleanRequired.failed === 0 &&
          JSON.stringify(withoutCheckRows(cleanRequired.pairs)) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', class: 'explicit', frames: 26, background_frames: 0, max_px: 0 }]) &&
          planted.status === 1 && req?.status === 'FAIL' && req.failed === 1 && req.pairs[0]?.frames === 26 && req.pairs[0]?.background_frames === 1,
        `clean exit ${clean.status}, requirements ${JSON.stringify(summary)}, required ${JSON.stringify(cleanRequired)}, rows ${JSON.stringify(rows.map(row => ({ animation: row.animation, drawn: row.drawn, banded: row.banded })))}; planted tear exit ${planted.status}, required ${JSON.stringify(req)}`,
        'issue #982: config.motion_seams carries an explicit pair with requirements: [] through assemble and build into the required background reading. Both animations are read on every frame with 0 declared requirements and 0 PASS. The existing frame-7 tear is refused through the same carrier.',
      );
      // Prepare the synthetic copy before freezing its bytes. No assembly or rig stage runs after this point.
      const frozen = join(dir, 'frozen-motion-parts');
      cpSync(clean.stage, frozen, { recursive: true, filter: source => source !== join(clean.stage, 'check') });
      const frozenPath = join(frozen, 'parts.json');
      const frozenParts = readParts(frozenPath);
      delete frozenParts.motion_seams;
      for (const part of frozenParts.parts) delete part.limb;
      writeFileSync(frozenPath, serializeParts(frozenParts));
      const frozenBytes = readFileSync(frozenPath);
      const frozenHash = createHash('sha256').update(frozenBytes).digest('hex');
      const frozenImages = frozenParts.parts.map(part => ({ path: join(frozen, partImageReference(part).path),
        bytes: readFileSync(join(frozen, partImageReference(part).path)) }));
      const frozenUnchanged = (): boolean => readFileSync(frozenPath).equals(frozenBytes) &&
        createHash('sha256').update(readFileSync(frozenPath)).digest('hex') === frozenHash &&
        frozenImages.every(image => readFileSync(image.path).equals(image.bytes));
      const declaredFile = join(dir, 'frozen-motion-requirements.json');
      const declaredBody = { spec: REQUIREMENTS_SPEC, fps: 12, requirements: [], seam_over_motion: { required: true } };
      const checkFrozen = (label: string, motionSeams?: Array<{ part: string; neighbour: string }>) => {
        writeFileSync(declaredFile, JSON.stringify({ ...declaredBody, ...(motionSeams === undefined ? {} : { motion_seams: motionSeams }) }));
        const out = join(dir, `frozen-motion-${label}`);
        const answer = runCli(['check', '--rig', join(frozen, 'rig'), '--parts', frozen, '--requirements', declaredFile, '--out', out]);
        return { ...answer, fig: readJsonFile(join(out, 'check.json')), unchanged: frozenUnchanged() };
      };
      const absent = checkFrozen('absent');
      const empty = checkFrozen('empty', []);
      const covered = checkFrozen('covered', explicit.motion_seams);
      const coveredLine = lineOf(covered.fig);
      const coveredRequired = coveredLine?.required;
      const coveredRequirements = covered.fig?.requirements as { summary: RequirementsSummary; lines: Record<string, RequirementLine> } | undefined;
      const coverageHolds = (answer: typeof covered): boolean => {
        const line = lineOf(answer.fig);
        return answer.status === 0 && answer.fig?.PASS === true && line?.pairs.length === 1 && line.pairs[0].pair === 'upperarm_r|forearm_r' &&
          line.pairs[0].declared.join(',') === 'requirements.motion_seams[0]' &&
          JSON.stringify(line.animations) === '["idle","tear"]' && line.rows.length === 2 &&
          line.rows.every(row => row.status === 'read' && row.drawn === 13 && row.banded === 13) &&
          line.required?.status === 'PASS' && line.required.failed === 0 &&
          JSON.stringify(withoutCheckRows(line.required.pairs)) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', class: 'explicit', frames: 26, background_frames: 0, max_px: 0 }]);
      };
      say('SO35_STANDALONE_CHECK_READS_REQUIREMENTS_ONLY_COVERAGE_WITH_FROZEN_PARTS_BYTES',
        coverageHolds(covered) && !coverageHolds(absent) && !coverageHolds(empty) &&
          frozenParts.motion_seams === undefined && frozenParts.parts.every(part => part.limb === undefined) &&
          coveredRequirements?.summary.declared === 0 && coveredRequirements.summary.measured === 0 && coveredRequirements.summary.pass === 0 &&
          Object.keys(coveredRequirements.lines).length === 0 && absent.unchanged && empty.unchanged && covered.unchanged && frozenUnchanged(),
        `absent exit ${absent.status}; empty exit ${empty.status}; declared exit ${covered.status}, required ${JSON.stringify(coveredRequired)}; parts sha256 ${frozenHash}; unchanged ${frozenUnchanged()}`,
        'issue #1269: standalone check reads the requirements-only source through runCheck, with no assembly, manifest declarations, limb metadata or distance carrier; dropping the orchestration source fails the same full pair-frame coverage predicate and leaves manifest and PNG bytes intact');
      const absentFailure = fails(absent.out);
      const emptyFailure = fails(empty.out);
      say('SO36_ZERO_AND_EMPTY_REQUIREMENTS_MOTION_SEAMS_KEEP_THE_EXACT_EXISTING_REQUIRED_REFUSAL',
        absent.status === 1 && empty.status === 1 && absentFailure.length === 1 && JSON.stringify(absentFailure) === JSON.stringify(emptyFailure) &&
          absentFailure[0].startsWith(`FAIL  ${MOTION_SEAM_REQUIRED_CODE}: ${MOTION_SEAM_LINE} — is SKIP — no neighbour pair is declared`) &&
          JSON.stringify(lineOf(absent.fig)?.required) === JSON.stringify(lineOf(empty.fig)?.required) &&
          lineOf(absent.fig)?.required?.status === 'FAIL' && lineOf(absent.fig)?.pairs.length === 0 && lineOf(empty.fig)?.pairs.length === 0 &&
          absent.unchanged && empty.unchanged,
        `absent ${JSON.stringify(absentFailure)}; [] ${JSON.stringify(emptyFailure)}; required blocks identical ${JSON.stringify(lineOf(absent.fig)?.required) === JSON.stringify(lineOf(empty.fig)?.required)}`,
        'issue #1269: [] adds no pair, so the zero-source refusal and required block remain exactly the absent-source result, never a successful zero reading');

    }
  }

  // The clean twin changes the motion-seam outcome and adds the declared evidence.
  const holdPlain = built('hold-plain', true, motion('anim-hold.json'));
  const hold = built('hold', true, { ...motion('anim-hold.json'), requirements: required });
  const strip = (fig: Record<string, unknown> | null): string => {
    if (fig === null) return 'null';
    const copy = checkLegacyProjection(structuredClone(fig));
    delete copy.requirements;
    delete copy.config;
    const ln = copy[MOTION_SEAM_LINE] as Record<string, unknown> | undefined;
    if (ln !== undefined) delete ln.required;
    return JSON.stringify(copy);
  };
  const otherBars = (fig: Record<string, unknown> | null): string =>
    JSON.stringify(Object.entries(checkBarOutcomes(fig)).filter(([id]) => id !== MOTION_SEAM_LINE));
  const holdReq = lineOf(hold.fig)?.required;
  say(
    'SO28_REQUIRED_PASSES_A_SEAM_THAT_HOLDS_ON_EVERY_FRAME_AND_MOVES_NOTHING_ELSE',
    hold.status === 0 && hold.fig?.PASS === true && fails(hold.out).length === 0 &&
      holdReq?.status === 'PASS' && holdReq.failed === 0 && JSON.stringify(withoutCheckRows(holdReq.pairs)) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', class: 'internal-joint', frames: 26, background_frames: 0, max_px: 0 }]) &&
      hold.out.includes(`${MOTION_SEAM_LINE} required: PASS — 1 declared pair(s) (0 body-root, 1 internal-joint, 0 explicit), 26 pair-frame(s) read`) &&
      holdPlain.status === 0 && strip(hold.fig) === strip(holdPlain.fig) && !holdPlain.out.includes(`${MOTION_SEAM_LINE} required`) &&
      checkBarIs(holdPlain.fig, MOTION_SEAM_LINE, 'no-root-gate') && checkBarIs(hold.fig, MOTION_SEAM_LINE, 'PASS') &&
      otherBars(hold.fig) === otherBars(holdPlain.fig),
    `declared: exit ${hold.status}, ${JSON.stringify(holdReq)}; undeclared twin: exit ${holdPlain.status}; legacy projection ${strip(hold.fig) === strip(holdPlain.fig) ? 'identical' : 'DIFFERENT'}; ${MOTION_SEAM_LINE} ${JSON.stringify(checkBarOutcomes(holdPlain.fig)[MOTION_SEAM_LINE])} -> ${JSON.stringify(checkBarOutcomes(hold.fig)[MOTION_SEAM_LINE])}`,
    'The required seam holds on all 26 pair-frames and changes the motion-seam outcome from SKIP to PASS. All other bar outcomes and the existing projection retain their values.',
  );

  // Nothing declared to read, and the declaration's own shape.
  const nothing = built('required-uncut', false, { requirements: required });
  const f0 = fails(nothing.out);
  const yes = built('required-yes', true, { ...motion('anim-hold.json'), requirements: reqAt('seam-yes', { required: 'yes' }) });
  const off = built('required-false', true, { ...motion('anim-tear.json'), requirements: reqAt('seam-false', { required: false }) });
  say(
    'SO29_REQUIRED_REFUSES_A_LINE_THAT_MEASURED_NOTHING_AND_ITS_SHAPE_IS_REFUSED_BY_NAME',
    nothing.status === 1 && f0.length === 1 && f0[0].startsWith(`FAIL  ${MOTION_SEAM_REQUIRED_CODE}: ${MOTION_SEAM_LINE} — is SKIP — no neighbour pair is declared`) && lineOf(nothing.fig)?.required?.status === 'FAIL' &&
      yes.status !== 0 && yes.out.includes('REQUIREMENTS_FIELD') && yes.out.includes('seam_over_motion.required') && !existsSync(join(yes.stage, 'parts.json')) &&
      off.status === 0 && off.fig?.PASS === true && lineOf(off.fig)?.required === undefined,
    `nothing declared: exit ${nothing.status}, ${f0[0] ?? 'no refusal'}; required "yes": exit ${yes.status}, ${yes.out.split('\n').find((l) => l.includes('REQUIREMENTS_FIELD'))?.trim() ?? 'no refusal'}; required false over the tear: exit ${off.status}, required ${lineOf(off.fig)?.required === undefined ? 'absent' : 'PRESENT'}`,
    'issue #941: a SKIP is never a pass, so a declared bar over a rig with no pair to read is refused naming the SKIP; "yes" is not a boolean and is refused before anything is built; false is the same as no declaration, so the tear passes as it does today',
  );

  // The reader itself: a strided set and an absent gapOpen are refused by name, never read as zero background.
  const again = join(dir, 'tear-joint-again');
  const pairs: MotionSeamPair[] = [{ pair: 'upperarm_r|forearm_r', a: 'upperarm_r', b: 'forearm_r', declared: ['config.limbs.arm_r segment 1, joint "elbow"'] }];
  const refusalOf = (read: () => unknown): string => { try { read(); return 'accepted'; } catch (e) { return e instanceof PartsError ? e.problems.map((p) => `${p.code} ${p.object} ${p.detail}`).join(' | ') : String(e); } };
  const whole = refusalOf(() => readMotionSeamBackground(again, ['idle', 'tear'], 12, pairs));
  const framesPath = join(again, 'frames.json');
  const framesText = existsSync(framesPath) ? readFileSync(framesPath, 'utf8') : '{}';
  const frames = JSON.parse(framesText) as { sets?: Array<Record<string, unknown>> };
  writeFileSync(framesPath, JSON.stringify({ ...frames, sets: (frames.sets ?? []).map((s) => s.animation === 'tear' ? { ...s, written: 7, stride: 2 } : s) }));
  const strided = refusalOf(() => readMotionSeamBackground(again, ['idle', 'tear'], 12, pairs));
  writeFileSync(framesPath, framesText);
  const tearSet = (frames.sets ?? []).find((s) => s.animation === 'tear');
  const seamPath = join(again, String(tearSet?.dir), 'seam.json');
  const seamText = existsSync(seamPath) ? readFileSync(seamPath, 'utf8') : '{}';
  const seam = JSON.parse(seamText) as { pairs?: Array<Record<string, unknown>> };
  writeFileSync(seamPath, JSON.stringify({ ...seam, pairs: (seam.pairs ?? []).map(({ gapOpen: _g, ...p }) => p) }));
  const noGapOpen = refusalOf(() => readMotionSeamBackground(again, ['idle', 'tear'], 12, pairs));
  writeFileSync(seamPath, seamText);
  const rows = whole === 'accepted' ? readMotionSeamBackground(again, ['idle', 'tear'], 12, pairs) : [];
  const line: MotionSeamLine = { status: 'CLEAR', fps: 12, floor: '', pairs, animations: ['idle', 'tear'], warnings: 0, rows: [] };
  const problems: Problem[] = [];
  const block: MotionSeamRequired = motionSeamRequired(line, rows, 'req.json', problems);
  say(
    'SO30_THE_BACKGROUND_READER_REFUSES_A_STRIDED_SET_AND_AN_ABSENT_GAPOPEN_AND_READS_EVERY_FRAME',
    whole === 'accepted' && rows.length === 2 && rows.every((r) => r.frames === 13) && JSON.stringify(rows.find((r) => r.animation === 'tear')?.hits.map((h) => h.index)) === `[${SO_TEAR_FRAME}]` &&
      block.status === 'FAIL' && problems.length === 1 && problems[0].object === `internal-joint seam "upperarm_r|forearm_r" in "tear" at frame ${SO_TEAR_FRAME} (t = ${SO_TEAR_FRAME * (1 / 12)}s)` &&
      strided.startsWith('FRAMES_SIDECAR ') && strided.includes('a sample is not every frame') &&
      noGapOpen.startsWith('FRAMES_SIDECAR ') && noGapOpen.includes('unavailable is not zero background'),
    `as rendered: ${whole}, ${rows.length} row(s), frames ${JSON.stringify(rows.map((r) => r.frames))}, tear hits ${JSON.stringify(rows.find((r) => r.animation === 'tear')?.hits.map((h) => h.index))}, block ${block.status}; stride 2: ${strided.slice(0, 160)}; no gapOpen: ${noGapOpen.slice(0, 160)}`,
    'issue #941: the bar reads every frame or refuses — a set rendered at a stride (a sample) and a pair with no gapOpen are FRAMES_SIDECAR refusals, never a zero; the stock render of the planted rig reads 13 frames per animation and names frame 7 alone',
  );
}

function runMotionSeamWorldIntegration(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void, original: MotionSeamLine | null): void {
  if (original === null) { say('SO09_SEAM_WORLDS_REACH_RIGC_WITHOUT_REPLACING_THE_CUSTOM_READING', false, 'no cut fixture', 'the positive fixture must build'); return; }
  const spec = join(dir, 'physics-spec');
  cpSync(join(dir, 'cut', 'rig'), spec, { recursive: true });
  const rigPath = join(spec, 'rig.json');
  const rig = JSON.parse(readFileSync(rigPath, 'utf8')) as Record<string, unknown>;
  rig.constraints = [{ type: 'physics', name: 'seam_spring', bone: 'sleeve_r1', rotate: 1, wind: 1, strength: 100, damping: 0.85, inertia: 0.5, mass: 1, mix: 1 }];
  writeFileSync(rigPath, JSON.stringify(rig));
  const env = join(dir, 'custom-world.json');
  writeFileSync(env, JSON.stringify({ spec: 'rigc-environment/1', steps: [{ t: 0, wind: [2, 0] }] }));
  const actual = rigcRunnerAt(suiteRigc(), spawnRigc);
  const calls: Array<{ world: string; rows: MotionSeamWorldRow[]; files: string[] }> = [];
  const tap: RigcRunner = args => {
    const r = actual(args);
    if (args[0] === 'render' && args.includes('--seam') && r.status === 0) {
      const given = args[args.indexOf('--environment') + 1];
      const world = !args.includes('--environment') ? 'default' : given === env ? 'custom' :
        JSON.stringify((readJsonFile(given)?.steps as Array<Record<string, unknown>> | undefined)?.[0]?.wind) === '[0,0]' ? 'still' : 'wrong';
      const dest = args[args.indexOf('--out') + 1];
      calls.push({ world, rows: readMotionSeamWorldRows(dest, ['idle', 'bend'], 12, original.pairs), files: listing(dest) });
    }
    return r;
  };
  const defaults = runCheck(spec, join(dir, 'world-default'), tap, join(dir, 'cut'), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, true);
  const defaultCalls = calls.splice(0);
  const custom = runCheck(spec, join(dir, 'world-custom'), tap, join(dir, 'cut'), DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, env, undefined, undefined, undefined, true);
  const customCalls = calls.splice(0);
  const plain = runCheck(join(dir, 'cut', 'rig'), join(dir, 'world-plain'), tap, join(dir, 'cut'), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, true);
  const plainCalls = calls.splice(0);
  const worlds = custom.motionSeam.worlds;
  const sourceMatches = worlds !== undefined && JSON.stringify(worlds.default.rows) === JSON.stringify(customCalls[1]?.rows) && JSON.stringify(worlds.still.rows) === JSON.stringify(customCalls[2]?.rows);
  const rawReferencesHold = (home: string, value: typeof worlds, reads: typeof calls): boolean => value !== undefined && (['default', 'still'] as const).every((name, i) => {
    const w = value[name];
    return w.dir === 'seam_motion/' + name && existsSync(join(home, w.dir, 'frames.json')) &&
      JSON.stringify(listing(join(home, w.dir))) === JSON.stringify(reads[i]?.files) &&
      JSON.stringify(readMotionSeamWorldRows(join(home, w.dir), ['idle', 'bend'], 12, original.pairs)) === JSON.stringify(w.rows);
  });
  say('SO09_SEAM_WORLDS_REACH_RIGC_WITHOUT_REPLACING_THE_CUSTOM_READING',
    defaultCalls.map(c => c.world).join(',') === 'default,still' && customCalls.map(c => c.world).join(',') === 'custom,default,still' && sourceMatches &&
      JSON.stringify(defaults.motionSeam.worlds) === JSON.stringify(worlds) &&
      plainCalls.map(c => c.world).join(',') === 'default' && JSON.stringify(plain.motionSeam) === JSON.stringify(original) &&
      rawReferencesHold(join(dir, 'world-default'), defaults.motionSeam.worlds, defaultCalls) &&
      rawReferencesHold(join(dir, 'world-custom'), worlds, customCalls.slice(1)) &&
      !existsSync(join(dir, 'world-plain', 'seam_motion')) && !existsSync(join(dir, 'world-custom', '_seam_motion')) &&
      JSON.stringify(custom.figures.environment) === JSON.stringify({ ...readCheckEnvironment(env), path: '../custom-world.json' }),
    'default calls ' + defaultCalls.map(c => c.world) + '; custom calls ' + customCalls.map(c => c.world) + '; plain calls ' + plainCalls.map(c => c.world) + '; raw worlds match ' + sourceMatches,
    'the current custom reading remains first, default is reused without a schedule, complete raw render files survive at deterministic relative references after scratch cleanup, and nonphysics has no extra file, call or serialized byte in the seam block.');
}

function runMotionSeamCoverageCases(
  dir: string,
  say: FixtureCaseReporter,
  runCli: (args: string[]) => { status: number; out: string },
): void {
  const size = 64;
  const width = 12;
  const rectangles = [
    { name: 'overlap_left', x: 8, y: 8 },
    { name: 'overlap_right', x: 16, y: 8 },
    { name: 'abut_left', x: 8, y: 32 },
    { name: 'abut_right', x: 20, y: 32 },
  ];
  // The first pair shares four columns at setup. The second shares an edge throughout glide.
  const rig = join(dir, 'coverage-rig');
  const images = join(rig, 'images');
  mkdirSync(images, { recursive: true });
  const art = newRaster(width, width);
  // Keep one transparent corner in each packed image.
  for (let i = 4; i < art.data.length; i += 4) art.data.set([140, 90, 70, 255], i);
  const png = encodePngBytes(art);
  const pixels = width * width - 1;
  const records: PartRecord[] = rectangles.map(({ name, x, y }) => {
    writeFileSync(join(images, `${name}.png`), png);
    return { name, x, y, w: width, h: width, from: 'full:neckwear', opaque_px: pixels,
      projected_core_px: pixels, source_px_taken: pixels, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 };
  });
  writeFileSync(join(rig, 'rig.json'), JSON.stringify({
    spec: 'rigc-rig/1', name: 'seam_coverage', images: 'images', skeleton: { x: 0, y: 0, width: size, height: size },
    bones: [{ name: 'root' }, { name: 'carrier', parent: 'root' }, { name: 'slider', parent: 'carrier' }],
    slots: rectangles.map(({ name }) => ({ name, bone: name === 'overlap_right' ? 'slider' : 'carrier', attachment: name })),
    skins: { default: Object.fromEntries(rectangles.map(({ name, x, y }) => [name, { [name]: {
      type: 'region', image: `${name}.png`, x: x + width / 2, y: cropToSpineY(y + width / 2, size), width, height: width,
    } }])) },
  }));
  const writeMotion = (home: string, bone: string, distance: number): void => {
    writeFileSync(join(home, 'motion.json'), JSON.stringify({
      spec: 'rigc-motion/1', archetype: 'seam_coverage', cut: 'seam_coverage', easings: {}, groups: {},
      animations: { glide: { duration: 1, loop: false, tracks: [
        { bone, property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: 1, v: [distance, 0] }] },
      ] } },
    }));
  };
  const warningRig = join(dir, 'coverage-warning-rig');
  cpSync(rig, warningRig, { recursive: true });
  writeMotion(rig, 'carrier', 1);
  writeMotion(warningRig, 'slider', width);

  const overlap = { part: 'overlap_left', neighbour: 'overlap_right' };
  const abutting = { part: 'abut_left', neighbour: 'abut_right' };
  const overlapName = 'overlap_left|overlap_right';
  const abuttingName = 'abut_left|abut_right';
  const check = (label: string, motionSeams: Array<typeof overlap>, home = rig, extra: string[] = []) => {
    const parts = join(dir, `coverage-${label}`);
    const out = join(parts, 'check');
    mkdirSync(parts);
    cpSync(images, join(parts, 'parts'), { recursive: true });
    writeParts(join(parts, 'parts.json'), { rig_size: [size, size], scale_rig_per_source: 1, ghost_px: {}, parts: records, motion_seams: motionSeams });
    const result = runCli(['check', '--rig', home, '--parts', parts, '--out', out, '--no-extremes', ...extra]);
    const fig = readJsonFile(join(out, 'check.json'));
    const line = fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined;
    const lines = result.out.split('\n').map(text => text.trim());
    return { status: result.status, fig, line, lines, passed: result.status === 0 && fig?.PASS === true,
      detail: `exit ${result.status}; ${JSON.stringify(line)}` };
  };
  const mixed = check('mixed', [overlap, abutting]);
  const abuttingOnly = check('abutting', [abutting]);
  const overlapOnly = check('overlap', [overlap]);
  const partialReason = 'one or more declared pair/animation readings are unmeasured';
  const noReadReason = 'rigc read no band on any frame of any declared pair in any animation — nothing measured, which is not a seam that held';
  const frames = 13; // One second at 12 fps, including both endpoints.
  const skipLine = `seam "${abuttingName}" in "glide": SKIP — rigc read no band on any of the ${frames} frame(s) both slots draw, so there is no seam to read`;
  const read = overlapOnly.line?.rows[0];
  const skipped = abuttingOnly.line?.rows[0];
  say('SO39_ABUTTING_ONLY_KEEPS_THE_NO_READ_SKIP',
    abuttingOnly.passed && abuttingOnly.line?.status === 'SKIP' && abuttingOnly.line.reason === noReadReason && abuttingOnly.line.warnings === 0 &&
      abuttingOnly.line.rows.length === 1 && skipped?.pair === abuttingName && skipped.animation === 'glide' &&
      skipped.status === 'skip' && skipped.drawn === frames && skipped.banded === 0 && skipped.opens.length === 0 &&
      abuttingOnly.lines.some(text => text.startsWith(`${MOTION_SEAM_LINE}: SKIP — ${noReadReason};`)) && abuttingOnly.lines.includes(skipLine),
    abuttingOnly.detail, 'Strict abutment draws both slots in every frame and keeps the existing no-band reason.');
  say('SO40_OVERLAPPING_ONLY_READS_CLEAR',
    overlapOnly.passed && overlapOnly.line?.status === 'CLEAR' && !('reason' in overlapOnly.line) && overlapOnly.line.warnings === 0 &&
      overlapOnly.line.rows.length === 1 && read?.pair === overlapName && read.animation === 'glide' &&
      read.status === 'read' && read.drawn === frames && read.banded === frames && read.opens.length === 0 &&
      overlapOnly.lines.some(text => text.startsWith(`${MOTION_SEAM_LINE}: CLEAR —`)),
    overlapOnly.detail, 'The overlapping rectangles travel together and supply a clean band on every frame.');
  say('SO41_CLEAR_AND_ABUTTING_PAIRS_REPORT_PARTIAL_SKIP',
    mixed.passed && mixed.line?.status === 'SKIP' && mixed.line.reason === partialReason && mixed.line.warnings === 0 &&
      read !== undefined && skipped !== undefined && JSON.stringify(mixed.line.rows) === JSON.stringify([read, skipped]) &&
      mixed.lines.some(text => text.startsWith(`${MOTION_SEAM_LINE}: SKIP — ${partialReason};`)) && mixed.lines.includes(skipLine),
    mixed.detail, 'The same two pair rows survive together and partial coverage prints the unmeasured pair and animation.');

  const warning = check('warning', [overlap, abutting], warningRig);
  const open = warning.line?.rows[0];
  say('SO42_A_WARNING_WINS_OVER_PARTIAL_SKIP_AND_STILL_NAMES_THE_UNREAD_PAIR',
    warning.passed && warning.line?.status === 'WARN' && !('reason' in warning.line) && warning.line.warnings === 1 &&
      warning.line.rows.length === 2 && open?.pair === overlapName && open.animation === 'glide' &&
      open.status === 'read' && open.banded > 0 && open.opens.length > 0 &&
      skipped !== undefined && JSON.stringify(warning.line.rows[1]) === JSON.stringify(skipped) &&
      warning.lines.some(text => text.startsWith(`${MOTION_SEAM_LINE}: WARN —`)) && warning.lines.includes(skipLine) &&
      warning.lines.some(text => text.startsWith(`WARN seam "${overlapName}" opens `) && text.includes(' in "glide" —')),
    warning.detail, 'Sliding one overlapping part opens its band while the abutting pair stays unmeasured.');

  const requiredPath = join(dir, 'coverage-required.json');
  writeFileSync(requiredPath, JSON.stringify({ spec: REQUIREMENTS_SPEC, fps: 12, requirements: [], seam_over_motion: { required: true } }));
  const required = check('required', [overlap, abutting], rig, ['--requirements', requiredPath]);
  const refusals = required.lines.filter(text => text.startsWith(`FAIL  ${MOTION_SEAM_REQUIRED_CODE}: `));
  say('SO43_REQUIRED_PARTIAL_COVERAGE_REFUSES_THE_UNMEASURED_PAIR_BY_NAME',
    required.status === 1 && onlyFailedCheckBar(required.fig, MOTION_SEAM_LINE) && required.line?.required?.status === 'FAIL' &&
      required.line.required.failed === 1 && refusals.length === 1 &&
      refusals[0].startsWith(`FAIL  ${MOTION_SEAM_REQUIRED_CODE}: explicit seam "${abuttingName}" in "glide" — rigc read no band on any of the ${frames} frame(s) both slots draw (status skip)`),
    `${required.detail}; ${JSON.stringify(refusals)}`, 'The required bar still refuses the unmeasured pair even though the overlapping pair reads clean.');
}

function runMotionSeamCases(report: FixtureCaseReporter): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  runMotionSeamContractCases(say, temp);
  runMotionRootSeamCases(say);
  const dir = temp('motion-seam');
  try {
    runRequirementsMotionSeamCases(dir, say);
    writeRun(join(dir, 'full'), SO_FULL);
    writeRun(join(dir, 'full-uncut'), SO_FULL.map((l) => ({ ...l, name: 'neckwear' })));
    writeRun(join(dir, 'head'), FRAMED_HEAD);
    writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
    writeFileSync(join(dir, 'animations.json'), JSON.stringify(SO_BEND));
    const built = (label: string, limbs: boolean, patch: Record<string, unknown> = {}, fullRun?: string): { status: number; out: string; fig: Record<string, unknown> | null; stage: string } => {
      const cfg = join(dir, `${label}.json`);
      writeFileSync(cfg, JSON.stringify({ ...soConfig(limbs), ...patch }));
      const r = runCli(['build', '--config', cfg, '--source', join(dir, 'painting.png'), '--full', join(dir, fullRun ?? (limbs ? 'full' : 'full-uncut')), '--head', join(dir, 'head'), '--out', join(dir, label)]);
      return { ...r, stage: join(dir, label), fig: readJsonFile(join(dir, label, 'check', 'check.json')) };
    };
    const cut = built('cut', true);
    const whole = built('whole', false);
    // Independent authored pieces declare a seam without config.limbs' distinct one-source-bone contract.
    writeRun(join(dir, 'full-stopped'), [
      { name: 'author:upperarm', depth: 0.5, rects: [SO_FULL[0].rects[0]] },
      { name: 'author:forearm', depth: 0.6, rects: [SO_FULL[0].rects[1], { x0: 17, y0: 17, x1: 37, y1: 32, colour: C }] },
    ]);
    runStoppedMotionSeamCase(say, patch => built('stopped', true, {
      ...patch,
      limbs: undefined,
      motion_seams: [{ part: 'upperarm_r', neighbour: 'forearm_r' }],
      assemble: { ...(soConfig(true).assemble as Record<string, unknown>), plan: [['upperarm_r', 'full', 'author:upperarm'], ['forearm_r', 'full', 'author:forearm']] },
    }, 'full-stopped'));
    const lines = (out: string): string[] => out.split('\n').map((l) => l.replace(/^\[check\] /, ''));
    const line = (fig: Record<string, unknown> | null): MotionSeamLine | null => (fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined) ?? null;
    const ln = line(cut.fig);
    const bendRow = ln?.rows.find((r) => r.animation === 'bend');
    const idleRow = ln?.rows.find((r) => r.animation === 'idle');
    const warns = (ls: readonly string[]): string[] => ls.filter((l) => l.trimStart().startsWith('WARN seam '));

    // rigc's own reading of the same build, read again here with the floor's definition written out a second time.
    const again = join(dir, 'again');
    const r = spawnRigc(suiteRigc(), ['render', '--candidate', join(dir, 'cut', 'check', 'build'), '--seam', 'upperarm_r:forearm_r', '--fps', '12', '--max', '16', '--out', again]);
    const seamOf = (anim: string): Record<string, unknown> | null => {
      const fr = readJsonFile(join(again, 'frames.json'));
      const set = (Array.isArray(fr?.sets) ? fr.sets : []).find((s: Record<string, unknown>) => s.animation === anim) as Record<string, unknown> | undefined;
      return set === undefined ? null : readJsonFile(join(again, String(set.dir), 'seam.json'));
    };
    type Hit = { index: number; px: number; cell: number; box: number[] };
    const hitsOf = (anim: string): Hit[] => {
      const p = (seamOf(anim)?.pairs as Array<Record<string, { frames: Hit[] }>> | undefined)?.[0];
      return p === undefined ? [] : [...p.gap.frames, ...p.ghost.frames];
    };
    const bendHits = hitsOf('bend');
    const thick = (h: Hit): boolean => h.px > Math.round(Math.max(h.box[2] - h.box[0], h.box[3] - h.box[1]) / h.cell);
    const byHand = [...new Set(bendHits.filter(thick).map((h) => h.index))].sort((a, b) => a - b);
    const named = [...new Set(bendHits.map((h) => h.index))].sort((a, b) => a - b);
    const at12 = Math.max(0, ...bendHits.filter((h) => h.index === 12).map((h) => h.px));
    const ghost90 = soGhostAt90();
    const wantWarn = bendRow === undefined ? '' : motionSeamWarnText(bendRow);
    const cutWarns = warns(lines(cut.out));
    say(
      'SO01_A_LIMB_BENT_PAST_ITS_PAINTED_CAP_WARNS_WITH_ITS_FRAMES_AND_CELLS_AND_CHECK_STILL_PASSES',
      r.status === 0 &&
        cut.status === 0 &&
        cut.fig?.PASS === true &&
        checkBarIs(cut.fig, MOTION_SEAM_LINE, 'no-root-gate') && failedCheckBars(cut.fig).length === 0 &&
        ln !== null &&
        ln.status === 'WARN' &&
        ln.warnings === 1 &&
        JSON.stringify(withoutCheckRows(ln.pairs)) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', a: 'upperarm_r', b: 'forearm_r', declared: ['config.limbs.arm_r segment 1, joint "elbow"'], joints: ['elbow'] }]) &&
        JSON.stringify(ln.animations) === '["idle","bend"]' &&
        idleRow !== undefined &&
        idleRow.status === 'read' &&
        idleRow.opens.length === 0 &&
        idleRow.under_floor.length === 0 &&
        bendRow !== undefined &&
        byHand.length > 0 &&
        !named.includes(0) &&
        byHand.includes(12) &&
        at12 === ghost90 &&
        JSON.stringify(bendRow.opens) === JSON.stringify(byHand) &&
        JSON.stringify(bendRow.under_floor) === JSON.stringify(named.filter((f) => !byHand.includes(f))) &&
        bendRow.px[bendRow.opens.indexOf(12)] === ghost90 &&
        bendRow.max_px === Math.max(...bendRow.px) &&
        cutWarns.length === 1 &&
        cutWarns[0].trim() === wantWarn &&
        wantWarn.startsWith(`WARN seam "upperarm_r|forearm_r" opens on ${byHand.length} frame(s) [`) &&
        wantWarn.includes(` max ${bendRow.max_px} px in "bend" — over the one-cell floor`) &&
        lines(cut.out).some((l) => l.startsWith(`  ${MOTION_SEAM_LINE}: WARN — 1 declared pair(s) in 2 animation(s) (idle, bend)`) && l.includes('1 warning(s), never a bar') && l.includes(MOTION_SEAM_FLOOR)) &&
        lines(cut.out).some((l) => l.startsWith('check: PASS; ') && l.endsWith('; 1 warning(s) (SEAM_OVER_MOTION, not a bar)')) &&
        barsNotMet(cut.fig ?? {}).length === 0,
      `check exit ${cut.status}, PASS ${String(cut.fig?.PASS)}; ${ln === null ? 'no line' : `${ln.status}, ${ln.warnings} warning(s)`}; idle ${idleRow === undefined ? 'absent' : `opens ${JSON.stringify(idleRow.opens)}, under ${JSON.stringify(idleRow.under_floor)}`}; bend rigc names ${JSON.stringify(named)}, over the floor by the definition ${JSON.stringify(byHand)}, the line ${JSON.stringify(bendRow?.opens)} px ${JSON.stringify(bendRow?.px)}; frame 12 rigc ${at12} cells, by hand ${ghost90}; ${cutWarns[0]?.trim() ?? 'no WARN line'}`,
      "issue #493 bar 1: the cap the layer paints is the upper arm's 20 px of a 30 px half-disc, so a bend swings it clear of the upper arm's outline and the upper arm's band clear of the forearm — a ghost both ways, the warning names the frames and the cells, and check passes, since a seam opening in motion may be intended (the owner's ruling, 2026-10-18). The idle turns both pieces together, which reads closed",
    );

    // The two mutants: the line silenced (the warning suppressed), and the floor removed.
    const silent = ln === null ? [] : motionSeamLines(ln, { silent: true });
    const loud = ln === null ? [] : motionSeamLines(ln);
    const floorless = r.status === 0 && ln !== null ? readMotionSeams(again, ['idle', 'bend'], 12, ln.pairs, { noFloor: true }) : [];
    const floorlessBend = floorless.find((x) => x.animation === 'bend');
    say(
      'SO02_THE_WARNING_SUPPRESSED_PRINTS_NOTHING_AND_THE_FLOOR_REMOVED_REPORTS_EVERY_FRAME_RIGC_NAMES',
      warns(loud).length === 1 &&
        warns(loud)[0] === wantWarn &&
        warns(silent).length === 0 &&
        silent.length === loud.length - 1 &&
        floorlessBend !== undefined &&
        JSON.stringify(floorlessBend.opens) === JSON.stringify(named) &&
        floorlessBend.under_floor.length === 0 &&
        (bendRow?.under_floor.length ?? 0) === named.length - byHand.length,
      `the line as printed: ${warns(loud).length} WARN line(s); silenced: ${warns(silent).length}; the floor removed: bend opens ${JSON.stringify(floorlessBend?.opens)} against rigc's ${JSON.stringify(named)} (the floor holds back ${bendRow?.under_floor.length ?? 'none'})`,
      "issue #493 bar 2, the planted negatives of SO01: a line that prints its head and no WARN is what a dropped warning looks like, and SO01's predicate finds no WARN in it; with the floor removed every frame rigc names open is reported, which is what the floor exists to keep from the one-cell cracks — so the floor is seen to move something",
    );

    const wl = lines(whole.out).filter((l) => l.startsWith(`  ${MOTION_SEAM_LINE}:`));
    say(
      'SO03_WITH_NO_NEIGHBOUR_PAIR_DECLARED_THE_LINE_IS_A_SKIP_NAMING_WHY_AND_CHECK_JSON_HAS_NO_KEY',
      whole.status === 0 &&
        whole.fig?.PASS === true &&
        whole.fig !== null &&
        !(MOTION_SEAM_LINE in whole.fig) &&
        wl.length === 1 &&
        wl[0] === `  ${MOTION_SEAM_LINE}: SKIP — no neighbour pair is declared: parts.json holds no limb segment below a joint (config.limbs) and no --requirements seam names two parts` &&
        !lines(whole.out).some((l) => l.startsWith('check: ') && l.includes('warning(s)')),
      `exit ${whole.status}; check.json ${whole.fig !== null && MOTION_SEAM_LINE in whole.fig ? 'HAS' : 'has no'} ${MOTION_SEAM_LINE}; printed ${JSON.stringify(wl)}`,
      'issue #493 bar 3: the same art uncut, with no limbs and no requirements, declares no pair, so there is nothing to read — a SKIP by name, never a pass, with no key in check.json and no warning count in the summary',
    );

    // The pairs and the floor on their own, by hand.
    const parts = readParts(join(dir, 'cut', 'parts.json'));
    const both = motionSeamPairs(parts, [{ name: 'elbow seam', part: 'forearm_r', neighbour: 'upperarm_r' }, { name: 'other', part: 'upperarm_r', neighbour: 'hand' }]);
    const box = (w: number, h: number): [number, number, number, number] => [0, 0, w, h];
    say(
      'SO04_THE_PAIRS_ARE_THE_DECLARED_ONES_ONCE_EACH_AND_THE_FLOOR_IS_ONE_CELL_OF_THICKNESS',
      JSON.stringify(both) ===
        JSON.stringify([
          { pair: 'upperarm_r|forearm_r', a: 'upperarm_r', b: 'forearm_r', declared: ['config.limbs.arm_r segment 1, joint "elbow"', 'requirement "elbow seam" (seam)'], joints: ['elbow'] },
          { pair: 'upperarm_r|hand', a: 'upperarm_r', b: 'hand', declared: ['requirement "other" (seam)'] },
        ]) &&
        !openingOverFloor({ px: 1, cell: 1, box: box(1, 1) }) &&
        !openingOverFloor({ px: 5, cell: 1, box: box(5, 1) }) &&
        !openingOverFloor({ px: 5, cell: 1, box: box(15, 15) }) &&
        openingOverFloor({ px: 4, cell: 1, box: box(2, 2) }) &&
        openingOverFloor({ px: 3, cell: 0.5, box: box(1, 0.5) }) &&
        !openingOverFloor({ px: 2, cell: 0.5, box: box(1, 0.5) }) &&
        frameRuns([0, 1, 2, 4, 6, 7]) === '[0-2, 4, 6-7]' &&
        frameRuns([]) === '[]',
      `pairs ${JSON.stringify(both.map((p) => `${p.pair} <- ${p.declared.join(' + ')}`))}; floor: 1 in 1 ${openingOverFloor({ px: 1, cell: 1, box: box(1, 1) })}, 5 in a line of 5 ${openingOverFloor({ px: 5, cell: 1, box: box(5, 1) })}, a 2x2 block ${openingOverFloor({ px: 4, cell: 1, box: box(2, 2) })}; runs ${frameRuns([0, 1, 2, 4, 6, 7])}`,
      "a pair is a limb's two segments at a joint, or a seam requirement's two parts, and one pair however many declare it, in either order; the floor counts in rig-c's cells — a line one cell deep holds at most as many cells as its box is long, a 2x2 hole already more — so it reads the same at any cell size",
    );
    runMotionRootRendererCases(dir, cut, say);
    runMotionSeamWorldIntegration(dir, say, ln);
    runSeamRequiredCases(dir, built, say, runCli);
    runMotionSeamCoverageCases(dir, say, runCli);

    // Issue #933: openings inside the figure over motion on undeclared setup-overlapping layer pairs.
    // Positive control ("idle"): a deliberate setup gap between arm and body (x 10..15, y 20..39 inside frame_body) is
    // already transparent at frame 0 (setupUnion === 0), while collar_under (x 18..46, y 18..46 with 2px top/bottom bridges)
    // and strand_above (x 28..46, y 18..46) share the 8x28 overlap box [28, 18, 36, 46] at setup and move together (+1 px)
    // to keep the collar window (x 20..43, y 20..43) closed -> 0 openings.
    // Planted negative ("slide"): collar_under shifts -8 px and strand_above shifts +8 px at t = 0.5 s (frame 6 of 12 at 12 fps),
    // enclosing the 8x24 tear inside fillHoles(collar_under_t ∪ strand_above_t) (16x48 = 768 cells at 0.5 units/cell)
    // above the pair's 56-cell thickness floor (28 units / 0.5), naming the part above ("strand_above"),
    // the frame (frame 6), the size found (768 cells) and the size allowed (56 cells).
    // Third-part pocket control (foPocketDir): identical "slide" motion, but collar_under and strand_above are plain 18x28
    // rectangles without top/bottom bridges so the 768-cell pocket is closed at top and bottom only by the third part
    // (frame_body) and not inside fillHoles(collar_under_t ∪ strand_above_t) -> reads CLEAR (0 warnings).
    {
      const foBuildDir = join(dir, 'figure-opening');
      mkdirSync(foBuildDir, { recursive: true });
      const page = newRaster(128, 64);
      const paint = (
        target: ReturnType<typeof newRaster>,
        x0: number,
        y0: number,
        w: number,
        h: number,
        pred: (lx: number, ly: number) => boolean,
        rgb: [number, number, number],
      ): void => {
        for (let ly = 0; ly < h; ly++) {
          for (let lx = 0; lx < w; lx++) {
            if (!pred(lx, ly)) continue;
            const i = ((y0 + ly) * 128 + (x0 + lx)) * 4;
            target.data[i] = rgb[0];
            target.data[i + 1] = rgb[1];
            target.data[i + 2] = rgb[2];
            target.data[i + 3] = 255;
          }
        }
      };
      const frameBodyPred = (cx: number, cy: number): boolean => {
        if (cx < 4 || cx >= 60 || cy < 4 || cy >= 60) return false;
        const inArmBodyGap = cx >= 10 && cx <= 15 && cy >= 20 && cy <= 39;
        const inCollarWindow = cx >= 20 && cx <= 43 && cy >= 20 && cy <= 43;
        return !inArmBodyGap && !inCollarWindow;
      };
      paint(page, 0, 0, 64, 64, frameBodyPred, [70, 90, 140]);
      paint(
        page,
        64,
        0,
        28,
        28,
        (cx, cy) => cx < 18 || (cx < 27 && (cy < 2 || cy >= 26)),
        [200, 180, 170],
      );
      paint(
        page,
        96,
        0,
        18,
        28,
        (cx, cy) => cx < 8 || cx >= 17 || (cy >= 2 && cy < 26),
        [120, 80, 160],
      );
      writeFileSync(join(foBuildDir, 'skeleton.png'), encodePngBytes(page));
      writeFileSync(
        join(foBuildDir, 'skeleton.atlas'),
        [
          'skeleton.png',
          'size: 128, 64',
          'format: RGBA8888',
          'filter: Linear, Linear',
          'repeat: none',
          'frame_body',
          '  bounds: 0, 0, 64, 64',
          'collar_under',
          '  bounds: 64, 0, 28, 28',
          'strand_above',
          '  bounds: 96, 0, 18, 28',
          '',
        ].join('\n'),
      );
      const foSkel = {
        skeleton: { hash: 'so26', spine: '4.2.0', x: 0, y: 0, width: 64, height: 64 },
        bones: [
          { name: 'root' },
          { name: 'collar_ctl', parent: 'root', x: 32, y: 32 },
          { name: 'strand_ctl', parent: 'root', x: 37, y: 32 },
        ],
        slots: [
          { name: 'frame_body', bone: 'root', attachment: 'frame_body' },
          { name: 'collar_under', bone: 'collar_ctl', attachment: 'collar_under' },
          { name: 'strand_above', bone: 'strand_ctl', attachment: 'strand_above' },
        ],
        skins: [
          {
            name: 'default',
            attachments: {
              frame_body: { frame_body: { type: 'region', x: 32, y: 32, width: 64, height: 64 } },
              collar_under: { collar_under: { type: 'region', x: 0, y: 0, width: 28, height: 28 } },
              strand_above: { strand_above: { type: 'region', x: 0, y: 0, width: 18, height: 28 } },
            },
          },
        ],
        animations: {
          idle: {
            bones: {
              collar_ctl: { translate: [{ time: 0, x: 0, y: 0 }, { time: 0.5, x: 1, y: 0 }, { time: 1, x: 0, y: 0 }] },
              strand_ctl: { translate: [{ time: 0, x: 0, y: 0 }, { time: 0.5, x: 1, y: 0 }, { time: 1, x: 0, y: 0 }] },
            },
          },
          slide: {
            bones: {
              collar_ctl: { translate: [{ time: 0, x: 0, y: 0 }, { time: 0.5, x: -8, y: 0 }, { time: 1, x: 0, y: 0 }] },
              strand_ctl: { translate: [{ time: 0, x: 0, y: 0 }, { time: 0.5, x: 8, y: 0 }, { time: 1, x: 0, y: 0 }] },
            },
          },
        },
      };
      writeFileSync(join(foBuildDir, 'skeleton.json'), `${JSON.stringify(foSkel, null, 2)}\n`);

      const foPocketDir = join(dir, 'figure-opening-third-part-pocket');
      mkdirSync(foPocketDir, { recursive: true });
      const pocketPage = newRaster(128, 64);
      paint(pocketPage, 0, 0, 64, 64, frameBodyPred, [70, 90, 140]);
      paint(pocketPage, 64, 0, 18, 28, () => true, [200, 180, 170]);
      paint(pocketPage, 84, 0, 18, 28, () => true, [120, 80, 160]);
      writeFileSync(join(foPocketDir, 'skeleton.png'), encodePngBytes(pocketPage));
      writeFileSync(
        join(foPocketDir, 'skeleton.atlas'),
        [
          'skeleton.png',
          'size: 128, 64',
          'format: RGBA8888',
          'filter: Linear, Linear',
          'repeat: none',
          'frame_body',
          '  bounds: 0, 0, 64, 64',
          'collar_under',
          '  bounds: 64, 0, 18, 28',
          'strand_above',
          '  bounds: 84, 0, 18, 28',
          '',
        ].join('\n'),
      );
      const foPocketSkel = {
        ...foSkel,
        bones: [
          { name: 'root' },
          { name: 'collar_ctl', parent: 'root', x: 27, y: 32 },
          { name: 'strand_ctl', parent: 'root', x: 37, y: 32 },
        ],
        skins: [
          {
            name: 'default',
            attachments: {
              frame_body: { frame_body: { type: 'region', x: 32, y: 32, width: 64, height: 64 } },
              collar_under: { collar_under: { type: 'region', x: 0, y: 0, width: 18, height: 28 } },
              strand_above: { strand_above: { type: 'region', x: 0, y: 0, width: 18, height: 28 } },
            },
          },
        ],
      };
      writeFileSync(join(foPocketDir, 'skeleton.json'), `${JSON.stringify(foPocketSkel, null, 2)}\n`);

      const foReading = readFigurePairOpenings(foBuildDir, ['idle', 'slide'], new Set(), 12);
      const foClear = readFigurePairOpenings(foBuildDir, ['idle'], new Set(), 12);
      const foThirdPartPocket = readFigurePairOpenings(foPocketDir, ['slide'], new Set(), 12);
      const foDeclaredFiltered = readFigurePairOpenings(foBuildDir, ['idle', 'slide'], new Set(['collar_under|strand_above']), 12);
      const foDeclaredSkip = readFigurePairOpenings(
        foBuildDir,
        ['idle', 'slide'],
        new Set(['collar_under|frame_body', 'collar_under|strand_above', 'frame_body|strand_above']),
        12,
      );
      const foNoAnimSkip = readFigurePairOpenings(foBuildDir, [], new Set(), 12);
      const idleHits = foReading.openings.filter((o) => o.animation === 'idle');
      const slideHits = foReading.openings.filter((o) => o.animation === 'slide');
      const hit = slideHits[0];
      const warnLine = hit === undefined ? '' : figureOpeningWarnText(hit);
      const warnLines = figureOpeningLines(foReading);
      const clearLines = figureOpeningLines(foClear);
      const thirdPartPocketLines = figureOpeningLines(foThirdPartPocket);
      const filteredLines = figureOpeningLines(foDeclaredFiltered);
      const skipLines = figureOpeningLines(foDeclaredSkip);
      const noAnimLines = figureOpeningLines(foNoAnimSkip);
      say(
        'SO26_UNDECLARED_LAYER_PAIR_OPENINGS_INSIDE_THE_FIGURE_ARE_READ_OVER_MOTION_WHILE_SETUP_GAPS_ARE_ART',
        foReading.status === 'WARN' &&
          foReading.cell === 0.5 &&
          foReading.pairs === 3 &&
          idleHits.length === 0 &&
          slideHits.length === 1 &&
          hit !== undefined &&
          hit.pair === 'collar_under|strand_above' &&
          hit.under === 'collar_under' &&
          hit.above === 'strand_above' &&
          hit.animation === 'slide' &&
          hit.frame === 6 &&
          hit.time === 0.5 &&
          hit.cell === 0.5 &&
          hit.found_cells === 768 &&
          hit.allowed_cells === 56 &&
          warnLines.length === 2 &&
          warnLines[0] ===
            'figure_openings: WARN — 3 undeclared setup-overlapping pair(s) in 2 animation(s) (idle, slide) at 12 fps (cell 0.5 world units): 1 warning(s), never a bar' &&
          warnLines[1] === warnLine &&
          warnLine ===
            'WARN opening "collar_under|strand_above" above "strand_above" (under "collar_under") on 5 frame(s) [4-8], worst frame 6 (t = 0.5s) in "slide": found 768 cell(s), <= 56 cell(s) allowed in 8x28 world units at 0.5 world units/cell — transparent opening inside the figure over motion on an undeclared layer pair (not a bar)' &&
          foClear.status === 'CLEAR' &&
          foClear.pairs === 3 &&
          foClear.warnings === 0 &&
          clearLines.length === 1 &&
          clearLines[0] ===
            'figure_openings: CLEAR — 3 undeclared setup-overlapping pair(s) in 1 animation(s) (idle) at 12 fps (cell 0.5 world units): 0 warning(s), never a bar' &&
          foThirdPartPocket.status === 'CLEAR' &&
          foThirdPartPocket.pairs === 3 &&
          foThirdPartPocket.warnings === 0 &&
          thirdPartPocketLines.length === 1 &&
          thirdPartPocketLines[0] ===
            'figure_openings: CLEAR — 3 undeclared setup-overlapping pair(s) in 1 animation(s) (slide) at 12 fps (cell 0.5 world units): 0 warning(s), never a bar' &&
          foDeclaredFiltered.status === 'CLEAR' &&
          foDeclaredFiltered.pairs === 2 &&
          foDeclaredFiltered.warnings === 0 &&
          filteredLines.length === 1 &&
          filteredLines[0] ===
            'figure_openings: CLEAR — 2 undeclared setup-overlapping pair(s) in 2 animation(s) (idle, slide) at 12 fps (cell 0.5 world units): 0 warning(s), never a bar' &&
          foDeclaredSkip.status === 'SKIP' &&
          foDeclaredSkip.warnings === 0 &&
          skipLines.length === 1 &&
          skipLines[0] ===
            'figure_openings: SKIP — no undeclared layer pair shares a cell at the setup pose, so there is no pair to read' &&
          foNoAnimSkip.status === 'SKIP' &&
          noAnimLines.length === 1 &&
          noAnimLines[0] ===
            'figure_openings: SKIP — motion.json holds no animation, so there is no motion to read',
        `idle CLEAR (${clearLines[0] ?? 'none'}); slide WARN (${warnLine || 'none'}); third-part pocket CLEAR (${thirdPartPocketLines[0] ?? 'none'}); declared filtered CLEAR (${filteredLines[0] ?? 'none'}); declared SKIP (${skipLines[0] ?? 'none'}); no-animation SKIP (${noAnimLines[0] ?? 'none'})`,
        'issue #933: a deliberate gap already transparent at the setup pose (setupUnion === 0) is art and reads CLEAR in "idle", a moving pocket closed only by a third part (frame_body) is outside fillHoles(a ∪ b) and reads CLEAR, whereas an undeclared setup-overlapping layer pair ("collar_under|strand_above") that separates in "slide" and exposes a transparent hole inside fillHoles(a ∪ b) warns naming the part above ("strand_above"), the frame (6), the size found (768 cells) and the size allowed (56 cells) at 0.5 world units/cell, and a reading with no undeclared pair or no animation prints a named SKIP',
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export { SO_BEND, SO_FULL, runMotionSeamCases, runMotionSeamWorldCases, soConfig };
