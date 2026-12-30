import { checkRow } from './checkrow.ts';
import { normaliseDegrees } from './coords.ts';
import { type Problem } from './errors.ts';
import type { BoneTrack, BoneWorld } from './instruments.ts';
import type { PartsFile } from './parts.ts';
import { RIG_BONE_INHERIT } from '@rig-c/core/rig';
import type { FrameSet } from './check.ts';
import { isRecord, round6 } from './check-motion-frames.ts';
import { LEVEL_LINE, LEVEL_BAR_DEGREES, LEVEL_BAR_SOURCE } from './check-motion-bars.ts';
import { boneTrackOf, geometryProblem, readGeometry, attachmentPoses } from './check-motion-geometry.ts';

// ---------------------------------------------------------------------------
// the feet stay level while a bone above them turns (issue #348)
// ---------------------------------------------------------------------------

/** A `footwear` part on a bone that hangs from another, as rig.json declares it. */
export interface LevelFoot {
  part: string;
  /** The bone the part's slot sits on. */
  bone: string;
  /** That bone's parent in rig.json. */
  hangs_from: string;
}

/** The frame a foot's drawing turned furthest on, among the frames a bone above it was turned. */
export interface LevelWorst {
  animation: string;
  frame: number;
  time: number;
  /** The drawing's turn from its setup pose, degrees, CCW, six places. */
  degrees: number;
  /** The nearest bone above the part's bone that is turned on that frame, and its turn. */
  turned: string;
  turned_degrees: number;
  /** The bones from the part's bone up to `turned`, `turned` left out, each with its inherit mode as rig.json writes it ("normal", rig-c's default, where it writes none). */
  through: Array<{ bone: string; inherit: string }>;
}

export interface LevelRow extends LevelFoot {
  status: 'PASS' | 'FAIL' | 'SKIP';
  /** Frames, over every animation, on which a bone above the part's bone is turned and the part is shown. */
  frames_posed: number;
  worst: LevelWorst | null;
}

/** `check.json`'s `FEET_STAY_LEVEL`. */
export interface LevelLine {
  status: 'PASS' | 'FAIL' | 'SKIP';
  /** Only on a SKIP: why nothing was measured. */
  reason?: string;
  animations: string[];
  fps: number;
  physics_left_out: number;
  bar_degrees: number;
  bar: string;
  feet: LevelRow[];
}

/** The `footwear` parts the line reads (module comment above {@link LEVEL_LINE}), in parts.json's order: each on a slot of its name whose bone has a parent. */
export function levelFeetWith(
  partsTagged: typeof import('./instruments.ts').partsTagged,
  FEET_TAGS: typeof import('./instruments.ts').FEET_TAGS,
  parts: PartsFile, rig: Record<string, unknown>): LevelFoot[] {
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord);
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const out: LevelFoot[] = [];
  for (const p of partsTagged(parts, FEET_TAGS)) {
    const slot = slots.find((sl) => sl.name === p.name);
    if (slot === undefined || typeof slot.bone !== 'string') continue;
    const bone = bones.find((b) => b.name === slot.bone);
    if (bone === undefined || typeof bone.parent !== 'string') continue;
    out.push({ part: p.name, bone: slot.bone, hangs_from: bone.parent });
  }
  return out;
}

/**
 * The turn, in degrees CCW (y up), of the least-squares rotation carrying the
 * points `rest` onto `posed` (flat `x, y` lists, one point per pair), both
 * centred on their means: atan2(Σ (r × p), Σ (r · p)). Null when the sums are
 * both 0 — fewer than two distinct points, so no direction to turn.
 */
export function drawingTurn(rest: readonly number[], posed: readonly number[]): number | null {
  const n = rest.length / 2;
  let rx = 0;
  let ry = 0;
  let px = 0;
  let py = 0;
  for (let i = 0; i < n; i++) {
    rx += rest[2 * i];
    ry += rest[2 * i + 1];
    px += posed[2 * i];
    py += posed[2 * i + 1];
  }
  rx /= n;
  ry /= n;
  px /= n;
  py /= n;
  let cross = 0;
  let dot = 0;
  for (let i = 0; i < n; i++) {
    const ax = rest[2 * i] - rx;
    const ay = rest[2 * i + 1] - ry;
    const bx = posed[2 * i] - px;
    const by = posed[2 * i + 1] - py;
    cross += ax * by - ay * bx;
    dot += ax * bx + ay * by;
  }
  if (cross === 0 && dot === 0) return null;
  return (Math.atan2(cross, dot) * 180) / Math.PI;
}

/** A bone's turn from its setup pose to a frame, degrees CCW in (-180, 180], off the two world matrices. */
export function boneTurn(setup: BoneWorld, frame: BoneWorld): number {
  return normaliseDegrees(((Math.atan2(frame.c, frame.a) - Math.atan2(setup.c, setup.a)) * 180) / Math.PI);
}

/** One animation's frames as the fold render wrote them with `--geometry`: the set and its geometry file. */
export interface LevelReading {
  animation: string;
  set: FrameSet;
  geometryPath: string;
}

/**
 * The line from the feet and the readings (module comment above
 * {@link LEVEL_LINE}); each FAIL row adds one `CHECK_FEET_STAY_LEVEL` problem
 * naming the part, its bone, the frame and the bones the turn came through.
 */
export function levelLine(feet: readonly LevelFoot[], rig: Record<string, unknown>, readings: readonly LevelReading[], fps: number, physicsLeftOut: number, problems: Problem[]): LevelLine {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const parentOf = (n: string): string | null => {
    const b = bones.find((x) => x.name === n);
    return b !== undefined && typeof b.parent === 'string' ? b.parent : null;
  };
  const inheritOf = (n: string): string => {
    const b = bones.find((x) => x.name === n);
    return b !== undefined && typeof b.inherit === 'string' ? b.inherit : 'normal';
  };
  const rows: LevelRow[] = feet.map((f) => ({ ...f, status: 'SKIP', frames_posed: 0, worst: null }));
  for (const r of readings) {
    const geo = readGeometry(r.geometryPath, r.set.written);
    if (geo === null) geometryProblem(r.geometryPath, `does not exist; \`rigc render --folds --geometry\` writes it, and ${LEVEL_LINE} is read off it`);
    const shown = attachmentPoses(r.geometryPath, r.set.written);
    const tracks = new Map<string, BoneTrack>();
    const track = (n: string): BoneTrack => {
      const got = tracks.get(n) ?? boneTrackOf(geo, r.geometryPath, r.set, n);
      if (typeof got === 'string') return geometryProblem(r.geometryPath, got);
      tracks.set(n, got);
      return got;
    };
    for (const row of rows) {
      const above: string[] = [];
      for (let b: string | null = row.hangs_from; b !== null; b = parentOf(b)) above.push(b);
      r.set.frames.forEach((_, i) => {
        const turned = above.find((b) => {
          const t = track(b);
          return boneTurn(t.setup, t.frames[i]) !== 0;
        });
        if (turned === undefined) return;
        const at = shown[i].get(row.part);
        if (at === undefined) return;
        const deg = drawingTurn(at.rest, at.posed);
        if (deg === null) return;
        row.frames_posed++;
        const degrees = round6(deg);
        if (row.worst !== null && Math.abs(degrees) <= Math.abs(row.worst.degrees)) return;
        const t = track(turned);
        const through: Array<{ bone: string; inherit: string }> = [];
        for (let b: string | null = row.bone; b !== null && b !== turned; b = parentOf(b)) through.push({ ...checkRow('FEET_STAY_LEVEL.feet[].worst.through', 'rig', false, []), bone: b, inherit: inheritOf(b) });
        row.worst = { animation: r.animation, frame: r.set.frames[i].index, time: t.times[i], degrees, turned, turned_degrees: round6(boneTurn(t.setup, t.frames[i])), through };
      });
    }
  }
  for (const row of rows) {
    if (row.worst === null) continue;
    row.status = Math.abs(row.worst.degrees) > LEVEL_BAR_DEGREES ? 'FAIL' : 'PASS';
  }
  const physics = physicsLeftOut === 0 ? '' : `, its ${physicsLeftOut} physics constraint(s) left out`;
  for (const row of rows) {
    if (row.status !== 'FAIL' || row.worst === null) continue;
    const w = row.worst;
    const how = w.through.map((x) => `"${x.bone}" (inherit ${x.inherit})`).join(', then ');
    problems.push({
      code: `CHECK_${LEVEL_LINE}`,
      object: `footwear part "${row.part}" on bone "${row.bone}" (hangs from "${row.hangs_from}")`,
      detail:
        `in animation "${w.animation}" frame ${w.frame} (t = ${w.time}s, rigc render --folds --geometry at ${fps} fps${physics}), "${w.turned}" is turned ${w.turned_degrees} degrees from its setup pose and the part's drawing ${w.degrees} degrees; ` +
        `within ±${LEVEL_BAR_DEGREES} degrees of level (its setup pose) is required while a bone above it is turned — ${LEVEL_BAR_SOURCE}. ` +
        `The turn reaches the drawing through ${how}: config.bones' "inherit" on "${row.bone}" says what it takes from "${row.hangs_from}" (rig-c's modes, as its table spells them: ${RIG_BONE_INHERIT.join(', ')})`,
    });
  }
  const status: LevelLine['status'] = rows.some((r) => r.status === 'FAIL') ? 'FAIL' : rows.some((r) => r.status === 'PASS') ? 'PASS' : 'SKIP';
  const names = readings.map((r) => r.animation);
  const line: LevelLine = { status, animations: names, fps, physics_left_out: physicsLeftOut, bar_degrees: LEVEL_BAR_DEGREES, bar: LEVEL_BAR_SOURCE, feet: rows.map(row => ({ ...row, ...checkRow('FEET_STAY_LEVEL.feet', 'part', row.status === 'FAIL', [row.part]) })) };
  if (status === 'SKIP') {
    line.reason = names.length === 0 ? 'no animation remains in the physics-off build'
      : `no frame of ${names.map((n) => `"${n}"`).join(', ')} turns a bone above ${rows.map((r) => `"${r.bone}" (which "${r.part}" rides)`).join(', ')}, so no foot was seen while its leg was posed`;
  }
  return line;
}
