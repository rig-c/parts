import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Piece } from '@rig-c/core/render-shared';
import { type SeamFrame } from '@rig-c/core/seam';
import {
  BEHIND_SEAM_CODE,
  BEHIND_SEAM_UNMEASURED_CODE,
  CONTACT_MOTION_SUPPORT,
  CONTACT_LIMITATIONS,
  type BehindSeams,
  type BehindSeamsFramesInput,
} from '../src/behindseams.ts';
import { type RigcRunner } from '../src/check.ts';
import { checkStage } from '../src/build.ts';
import {
  type Say,
  FRONT,
  REAR,
  type BehindSeamFixture,
  rectangle,
  plate,
  shifted,
  frame,
  behindMotionFixture,
  measured,
  equal,
  summary,
  brief,
  writeBehindSeamCheckRig,
  MID,
  matchingFixture,
  behind7aFixture,
  behind7bFixture,
  behind7cFixture,
  shiftAllPieces,
  contactMovedFixture,
} from './check_behind_seams_fixtures.ts';

/** Issue #1409: the exact serialized readings of three band pairs at the commit that added contact-edge support. A band pair
 * never enters the contact branch, so these bytes are a fixed expectation, not a second run of the same code. */
const BAND_READING_SHA256 = 'f8adc2d092d461b8baaeb53a55854df21705f0384772c3d1da98dc173dba5558';

/** Issue #1409: 7b (contact on the 3 top rows, a 6 x 7 painted notch below) with b one cell right ('widen') or every part one
 * cell right ('shift') on idle frame 1; withC adds a third part c, drawn behind both, that fills the notch. */
function behind7bMovedFixture(mode: 'static' | 'widen' | 'shift', withC = false): BehindSeamFixture {
  const base = behind7bFixture();
  const [rear, a, b] = base.setup.pieces;
  const pages = new Map(base.pages);
  const behind = [rear];
  if (withC) { pages.set('c', plate(6, 7, MID)); behind.push(rectangle('c', 4, 0, 6, 7)); }
  const setup = [...behind, a, b];
  const peak = mode === 'widen' ? [...behind, a, shifted(b, 1, 0)] : mode === 'shift' ? setup.map(p => shifted(p, 1, 0)) : setup;
  return matchingFixture(pages, setup, [setup, peak, setup]);
}

/** Issue #1409, faint overlap: a [0,5) whose last column (x = 4) is alpha 96, b [4,8). symmetric: b's first column is alpha 96 too,
 * so no cell is drawn at 128/255 by either member alone next to the other; otherwise b is opaque there. */
function behindFaintFixture(symmetric: boolean, widen: boolean): BehindSeamFixture {
  const rear = rectangle('rear', -2, -2, 26, 8);
  const a = rectangle('a', 0, 0, 5, 4), b = rectangle('b', 4, 0, 4, 4);
  const pa = plate(5, 4, FRONT), pb = plate(4, 4, FRONT);
  for (let y = 0; y < 4; y++) { pa.set(4, y, [...FRONT, 96]); if (symmetric) pb.set(0, y, [...FRONT, 96]); }
  const pages = new Map([['rear', plate(26, 8, REAR)], ['a', pa], ['b', pb]]);
  const setup = [rear, a, b];
  return matchingFixture(pages, setup, [setup, widen ? [rear, a, shifted(b, 1, 0)] : setup, setup]);
}

/** Issue #1409: 7c static, where b draws a second fragment (its own bottom half) on idle frame 1 when extra is set. */
function behindFragmentFixture(extra: boolean): BehindSeamFixture {
  const fx = contactMovedFixture(0);
  if (extra) {
    const [rear, a, b] = fx.frames[1].pieces;
    fx.frames[1] = { ...fx.frames[1], pieces: [rear, a, b, { ...b, world: [4, 0, 4, 2, 8, 2, 8, 0], uvs: [0, 1, 0, 0.5, 1, 0.5, 1, 1] }] };
  }
  return fx;
}

/** Issue #1409 review: `piece` as the same quad drawn as a mesh, and with `clipped` marked as a clip's cut (`Mesh.source`). The
 * source is each drawn triangle itself, so the picture and the vertices are unchanged: only the clip mark differs. */
function asMesh(piece: Piece, clipped: boolean): Piece {
  const triangles = [0, 1, 2, 2, 3, 0];
  const corner = (values: ArrayLike<number>) => triangles.flatMap(i => [values[i * 2], values[i * 2 + 1]]);
  return { kind: 'mesh', slot: piece.slot, page: piece.page, tint: piece.tint, world: Array.from(piece.world), uvs: Array.from(piece.uvs), triangles,
    ...(clipped ? { source: { world: corner(piece.world), uvs: corner(piece.uvs) } } : {}) };
}

/** Case A (b one cell right on idle frame 1) with b drawn as a mesh, clipped at setup or on idle frame 1 (or nowhere). */
function contactClippedFixture(where: 'none' | 'setup' | 'frame'): BehindSeamFixture {
  const fx = contactMovedFixture(1);
  const swap = (f: SeamFrame, clipped: boolean): SeamFrame => ({ ...f, pieces: f.pieces.map(p => p.slot === 'b' ? asMesh(p, clipped) : p) });
  return { ...fx, rest: fx.rest.map(r => r.slot === 'b' ? { ...r, kind: 'mesh' } : r), setup: swap(fx.setup, where === 'setup'), frames: fx.frames.map((f, i) => swap(f, where === 'frame' && i === 1)) };
}

const HOLE_NO_SUPPORT_IDLE = 'HOLE: stock transported setup-overlap support is unavailable on every idle frame; motion-opened is not measured';

export function runBehindContactChecks(dir: string, say: Say, rigc: RigcRunner): void {
  const T: BehindSeams = { threshold: 12 };
  const NC: Partial<BehindSeamsFramesInput> = { plantNoContact: true };
  const held = (r: ReturnType<typeof measured>): boolean => r.pair.motion_opened.status === 'SKIP' && r.pair.motion_support === undefined &&
    r.reading.unmeasured.length === 3 && r.reading.unmeasured.every(u => u.reason === HOLE_NO_SUPPORT_IDLE) &&
    r.problems.length === 3 && r.problems.every(p => p.code === BEHIND_SEAM_UNMEASURED_CODE);

  // Case A, by hand: 4 contact edges at x = 4; b +1 sweeps each to [4, 5]; the 4 centres x = 4.5 are drawn by neither member and
  // carried back by a's map onto b's setup material: frames [0, 4, 0], box [4, 0, 5, 4], no lower bound.
  const caseA = measured(contactMovedFixture(1), T), caseAHeld = measured(contactMovedFixture(1), T, NC);
  const fA = caseA.pair.frames[1].motion_opened;
  say('BHC02_CONTACT_ONLY_MEMBER_MOVES_ONE_CELL_AWAY_FAILS_4_REAR_CELLS',
    caseA.reading.status === 'FAIL' && equal(caseA.pair.frames.map(f => f.motion_opened.px), [0, 4, 0]) &&
      equal(fA.box, [4, 0, 5, 4]) && fA.boundary_cells === 4 && fA.lower_bound_cells === undefined &&
      caseA.pair.motion_opened.lower_bound_frames === undefined &&
      caseA.pair.motion_support === CONTACT_MOTION_SUPPORT && caseA.pair.frames.every(f => f.motion_support === CONTACT_MOTION_SUPPORT) &&
      caseA.reading.limitations.endsWith(CONTACT_LIMITATIONS) && caseA.reading.unmeasured.length === 0 &&
      caseA.problems.length === 1 && caseA.problems[0].code === BEHIND_SEAM_CODE && caseA.problems[0].object === 'pair "a|b" motion_opened' &&
      held(caseAHeld),
    brief(caseA, caseAHeld));

  // Case B and static, by hand: under a common shift both maps carry each edge to x = 5 (a segment: no cell centre); with
  // nothing moving each edge stays at x = 4. Both read 0 and the line PASSes; plantNoContact returns both to the HOLE.
  const caseB = measured(shiftAllPieces(behind7cFixture(false), 1), T), caseBHeld = measured(shiftAllPieces(behind7cFixture(false), 1), T, NC);
  const still = measured(behind7cFixture(false), T), stillHeld = measured(behind7cFixture(false), T, NC);
  say('BHC03_CONTACT_ONLY_COMMON_SHIFT_AND_STATIC_PAIRS_PASS',
    caseB.reading.status === 'PASS' && caseB.problems.length === 0 && caseB.pair.motion_opened.status === 'PASS' &&
      caseB.pair.motion_opened.max_px === 0 && caseB.pair.motion_support === CONTACT_MOTION_SUPPORT &&
      still.reading.status === 'PASS' && still.problems.length === 0 && still.pair.motion_opened.max_px === 0 &&
      held(caseBHeld) && held(stillHeld),
    brief(caseB, still, caseBHeld, stillHeld));

  // Third part, by hand: 7b's contact is the 3 top rows (x = 4, rows 7..9); b +1 opens x = 4.5 there: 3 cells, box [4, 7, 5, 10].
  // The 42-cell notch (painted background, or c behind both) is outside every sweep and is never counted. Common shift and
  // static read 0.
  const t1 = measured(behind7bMovedFixture('widen'), T), t2 = measured(behind7bMovedFixture('widen', true), T);
  const t3 = measured(behind7bMovedFixture('shift', true), T), t0 = measured(behind7bMovedFixture('static'), T);
  say('BHC04_PAINTED_AREA_BETWEEN_MEMBERS_IS_NEVER_COUNTED_ONLY_THE_CONTACT_ROWS',
    [t1, t2].every(r => r.reading.status === 'FAIL' && equal(r.pair.frames.map(f => f.motion_opened.px), [0, 3, 0]) &&
      equal(r.pair.frames[1].motion_opened.box, [4, 7, 5, 10]) && r.pair.motion_support === CONTACT_MOTION_SUPPORT) &&
      [t3, t0].every(r => r.reading.status === 'PASS' && r.pair.motion_opened.max_px === 0 && r.problems.length === 0),
    brief(t1, t2, t3, t0));

  // No band and no contact (7a, b +1): the named HOLE, its text unchanged, no marker, LIMITATIONS unchanged.
  const fx7a = behind7aFixture('behind');
  const n = measured({ ...fx7a, frames: [fx7a.frames[0], frame(fx7a.setup.pieces.map(p => p.slot === 'b' ? shifted(p, 1, 0) : p), 1), fx7a.frames[2]] }, T);
  say('BHC05_NO_BAND_AND_NO_CONTACT_KEEPS_THE_NAMED_HOLE_TEXT',
    held(n) && n.reading.status === 'FAIL' && !n.reading.limitations.includes(CONTACT_LIMITATIONS),
    brief(n));

  // Lower bound, by hand: b +10 exposes 4 rows x 10 columns = 40 rear cells inside the sweeps [4, 14]; a's map carries x in [4, 8)
  // and b's map x in [10, 14) back onto setup material: 32 counted; x in [8, 10) is carried back by neither: 8 uncounted.
  const far = measured(contactMovedFixture(10), T);
  say('BHC06_A_SEPARATION_PAST_THE_MEMBER_WIDTH_CARRIES_ITS_LOWER_BOUND',
    far.reading.status === 'FAIL' && equal(far.pair.frames.map(f => f.motion_opened.px), [0, 32, 0]) &&
      equal(far.pair.frames.map(f => f.motion_opened.lower_bound_cells), [undefined, 8, undefined]) &&
      far.pair.motion_opened.lower_bound_frames === 1 &&
      far.lines.some(l => l.includes(`support ${CONTACT_MOTION_SUPPORT}, lower bound on 1 frame(s)`)) &&
      fA.lower_bound_cells === undefined,
    brief(far));

  // A member drawing a second fragment on a frame is refused by name on that frame; the one-fragment control reads.
  const frag = measured(behindFragmentFixture(true), T), whole = measured(behindFragmentFixture(false), T);
  say('BHC07_A_MEMBER_WITH_TWO_FRAGMENTS_IS_REFUSED_BY_NAME',
    frag.reading.status === 'FAIL' && equal(frag.pair.frames.map(f => f.motion_opened.status), ['PASS', 'SKIP', 'PASS']) &&
      frag.reading.unmeasured.length === 1 && frag.reading.unmeasured[0].frame === 'idle frame 1' &&
      frag.reading.unmeasured[0].reason === 'HOLE: setup contact support requires one drawn fragment per pair member: pair "a|b" member "b" draws 2 fragments on idle frame 1; 1 is required; motion-opened is not measured' &&
      frag.problems.length === 1 && frag.problems[0].code === BEHIND_SEAM_UNMEASURED_CODE && frag.problems[0].object === 'a|b (idle frame 1)' &&
      whole.reading.status === 'PASS' && whole.pair.motion_support === CONTACT_MOTION_SUPPORT,
    brief(frag, whole));

  // Issue #1409 review: a clipped member's drawing is the clip's cut, not its attachment's vertices, so it is not carried.
  // b drawn as a mesh, otherwise identical: unclipped it reads case A ([0, 4, 0]); clipped on idle frame 1 that frame is a
  // named HOLE; clipped at setup every idle frame is.
  const clipHole = (where: string): string => `HOLE: setup contact support requires unclipped pair members: pair "a|b" member "b" is cut by a clip ${where}, so its drawing is no longer its attachment's and cannot be carried through its attachment map; motion-opened is not measured`;
  const meshWhole = measured(contactClippedFixture('none'), T), clipFrame = measured(contactClippedFixture('frame'), T);
  const clipSetup = measured(contactClippedFixture('setup'), T);
  say('BHC11_A_CLIPPED_CONTACT_MEMBER_IS_REFUSED_BY_NAME',
    meshWhole.reading.status === 'FAIL' && equal(meshWhole.pair.frames.map(f => f.motion_opened.px), [0, 4, 0]) &&
      meshWhole.pair.motion_support === CONTACT_MOTION_SUPPORT && meshWhole.reading.unmeasured.length === 0 &&
      clipFrame.reading.status === 'FAIL' && equal(clipFrame.pair.frames.map(f => f.motion_opened.status), ['PASS', 'SKIP', 'PASS']) &&
      clipFrame.pair.frames[1].motion_opened.px === 0 && clipFrame.pair.frames[1].motion_support === undefined &&
      clipFrame.reading.unmeasured.length === 1 && clipFrame.reading.unmeasured[0].frame === 'idle frame 1' &&
      clipFrame.reading.unmeasured[0].reason === clipHole('on idle frame 1') &&
      clipFrame.problems.length === 1 && clipFrame.problems[0].code === BEHIND_SEAM_UNMEASURED_CODE && clipFrame.problems[0].object === 'a|b (idle frame 1)' &&
      clipSetup.pair.motion_opened.status === 'SKIP' && clipSetup.pair.motion_support === undefined &&
      clipSetup.reading.unmeasured.length === 3 && clipSetup.reading.unmeasured.every(u => u.reason === clipHole('at setup')),
    brief(meshWhole, clipFrame, clipSetup));

  // Faint overlap, by hand. Symmetric: both members draw x = 4 at 96/255 on 4 rows: no band, no contact edge (x = 4 is drawn by
  // neither at 128/255), so a named HOLE that says why. Asymmetric: b draws x = 4 opaque, a at 96: a-only x = 3 borders b-only
  // x = 4, so 4 contact edges; b +1 sweeps x = 4.5, but a's 96/255 edge still draws there, so the all-behind-hidden render is
  // not transparent and motion_opened counts 0 of its 4 support cells.
  const faintHole = 'HOLE: pair "a|b" has no overlap band and no setup contact edge: its members overlap only below 128/255 at setup (4 cell(s) drawn by both at positive alpha, none by both at 128/255 or more, and no cell drawn by one member alone borders a cell drawn by the other alone); motion-opened is not measured';
  const faintSym = measured(behindFaintFixture(true, true), T), faintAsym = measured(behindFaintFixture(false, true), T);
  say('BHC08_A_FAINT_OVERLAP_PAIR_HAS_A_NAMED_HOLE_OR_READS_ITS_CONTACT_EDGES',
    faintSym.reading.status === 'FAIL' && faintSym.pair.motion_opened.status === 'SKIP' && faintSym.pair.motion_support === undefined &&
      [0, 1, 2].every(i => faintSym.reading.unmeasured.some(u => u.frame === `idle frame ${i}` && u.reason === faintHole)) &&
      !faintSym.reading.unmeasured.some(u => u.reason === HOLE_NO_SUPPORT_IDLE) &&
      faintAsym.reading.status === 'PASS' && faintAsym.pair.motion_support === CONTACT_MOTION_SUPPORT &&
      equal(faintAsym.pair.frames.map(f => f.motion_opened.boundary_cells), [0, 4, 0]) &&
      equal(faintAsym.pair.frames.map(f => f.motion_opened.px), [0, 0, 0]),
    brief(faintSym, faintAsym));

  // Production path: a contact-only rig through checkStage. back stops at crop row 40 where front starts; the carrier lifts back
  // 4 rows on idle frame 1 over the 12 shared columns (crop x 20..31): 4 x 12 = 48 rear cells (by hand).
  const input = join(dir, 'input');
  writeBehindSeamCheckRig(input, false, true);
  const req = join(dir, 'req.json');
  writeFileSync(req, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], behind_seams: { threshold: 0 } }) + '\n');
  const report = checkStage({ rig: input, out: join(dir, 'out'), requirements: req, noExtremes: true }, rigc, 'fixture-rigc', () => {});
  const block = report.behindSeams, pair = block?.pairs.find(p => p.pair === 'back|front');
  say('BHC09_CONTACT_ONLY_RIG_THROUGH_CHECK_STAGE_COUNTS_48_CELLS',
    block !== null && block !== undefined && block.status === 'FAIL' && pair !== undefined && pair.motion_support === CONTACT_MOTION_SUPPORT &&
      pair.motion_opened.max_px === 48 && pair.motion_opened.worst?.index === 1 && pair.setup?.standing.status === 'PASS' &&
      report.problems.some(p => p.code === BEHIND_SEAM_CODE && p.object === 'pair "back|front" motion_opened'),
    JSON.stringify({ reading: block === null || block === undefined ? null : summary(block), problems: report.problems.map(p => [p.code, p.object]) }));

  const bandBytes = JSON.stringify([measured(behindMotionFixture(), { threshold: 0 }), measured(behindMotionFixture(true), { threshold: 0 }),
    measured(behind7bFixture(true), T)].map(r => ({ reading: r.reading, problems: r.problems })));
  const bandDigest = createHash('sha256').update(bandBytes).digest('hex');
  say('BHC01_BAND_PAIR_READINGS_ARE_BYTE_IDENTICAL_TO_THE_FIXED_EXPECTATION', bandDigest === BAND_READING_SHA256,
    JSON.stringify({ sha256: bandDigest, bytes: bandBytes.length }));
}
