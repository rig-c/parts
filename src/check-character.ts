import {
  isRecord,
  LEVEL_LINE,
  LIMB_LINE,
  SWEEP_LINE,
  STRESS_LINE,
  MOTION_SEAM_LINE,
  type LevelLine,
  type LimbLine,
  type SweepLine,
  type MotionSeamLine,
  type MotionBackgroundRow,
} from './check-motion.ts';
import { PHYSICS_CONTRIBUTES_LINE, type PhysicsContributionLine } from './physicscontrib.ts';
import { FORCE_PHYSICS_TRACK_PROPERTIES, isSceneBoneProperty, UNSCALED_PHYSICS_TRACK_PROPERTIES } from './sceneclips.ts';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import type { PartsFile } from './parts.ts';
import type { JudgementLine, ReportedLine, CheckBarSkipReason, CheckBarOutcome, CheckBarOutcomes } from './check.ts';
import type { SourceInput, Viewport } from './check-inputs.ts';
import type { SeamScope, SeamPairRow } from './check-pixels.ts';

/** Prefixed part exceptions forwarded from one character build's hash-bound `check/check.json` (issue #1679). */
export interface ComposedCharacterForwardedExceptions {
  build: string;
  not_swinging: string[];
  rises: string[];
  rests: string[];
  not_planted: string[];
}

/** One character's manifest bound to a composed rig for `check`. */
export interface ComposedCharacterInput {
  id: string;
  partsHome: string;
  offset: [number, number];
  scale: number;
  source?: string;
  forwardedExceptions?: ComposedCharacterForwardedExceptions;
}

export interface ResolvedComposedCharacter {
  id: string;
  partsHome: string;
  partsPath: string;
  partsDir: string;
  parts: PartsFile;
  offset: [number, number];
  scale: number;
  source: SourceInput | null;
  forwardedExceptions?: ComposedCharacterForwardedExceptions;
}

export const COMPOSED_CHARACTER_BAR_IDS = [
  'seam',
  'BREATH_VISIBLE',
  'BLINK_NO_HOLE',
  'TIP_OVER_ROOT',
  'STILL_REGIONS_DARK',
  'FEET_STAY_LEVEL',
  'STRESS_OFF_CHAIN',
  'LIMB_ONE_BONE',
  'SEAM_OVER_RANGE',
  'SEAM_OVER_MOTION',
] as const;

export type ComposedCharacterBarId = (typeof COMPOSED_CHARACTER_BAR_IDS)[number];
export type ComposedCharacterBarOutcomes = Record<ComposedCharacterBarId, CheckBarOutcome>;

/** Per-character manifest figures recorded under `check.json`'s `characters.<id>` on a composed rig (issue #1679). */
export interface ComposedCharacterCheckFigures {
  offset: [number, number];
  scale?: number;
  bar_outcomes: ComposedCharacterBarOutcomes;
  seam_mean: number | null;
  seam_px_over_40: number | null;
  seam_px_over_80: number | null;
  seam_frame_scale: number | null;
  seam_scope?: SeamScope;
  seam_border?: { frame_px_left_out: number; px_over_40_left_out: number };
  seam_pairs?: SeamPairRow[];
  BREATH_VISIBLE: JudgementLine;
  BLINK_NO_HOLE: JudgementLine;
  TIP_OVER_ROOT: JudgementLine;
  STILL_REGIONS_DARK: JudgementLine;
  [LEVEL_LINE]?: LevelLine;
  [STRESS_LINE]?: JudgementLine;
  [LIMB_LINE]?: LimbLine;
  [SWEEP_LINE]?: SweepLine;
  [MOTION_SEAM_LINE]?: MotionSeamLine;
  [PHYSICS_CONTRIBUTES_LINE]?: PhysicsContributionLine;
  RECOMPOSITE_HOLES: ReportedLine;
  SETUP_POSE_VS_SOURCE?: ReportedLine;
  skipped?: { seam?: string };
}

export interface ComposedCharacterReport {
  id: string;
  offset: [number, number];
  scale: number;
  figures: ComposedCharacterCheckFigures;
  seamViewport: Viewport | null;
  motionSeam: MotionSeamLine;
  backgroundRows: MotionBackgroundRow[];
  physics: PhysicsContributionLine;
  sweepSteps: Map<string, { left: number; right: number }>;
}

export function stripCharacterSlotPrefixForSeam(
  rig: Record<string, unknown>,
  motion: Record<string, unknown>,
  id: string,
): { rig: Record<string, unknown>; motion: Record<string, unknown>; unprefixSlot: (name: string) => string } {
  const prefix = `${id}:`;
  const unprefixSlot = (name: string): string => name.startsWith(prefix) ? name.slice(prefix.length) : name;
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).map(s =>
    isRecord(s) && typeof s.name === 'string' ? { ...s, name: unprefixSlot(s.name) } : s);
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const defaultSkin = isRecord(skins.default)
    ? Object.fromEntries(Object.entries(skins.default).map(([slot, drawings]) => [unprefixSlot(slot), drawings]))
    : skins.default;
  const constraints = Array.isArray(rig.constraints)
    ? rig.constraints.map(con =>
        isRecord(con) && con.type === 'path' && typeof con.slot === 'string'
          ? { ...con, slot: unprefixSlot(con.slot) }
          : con)
    : undefined;
  let invariants = rig.invariants;
  if (isRecord(rig.invariants) && rig.invariants.deformMayFold !== undefined) {
    if (Array.isArray(rig.invariants.deformMayFold)) {
      invariants = {
        ...rig.invariants,
        deformMayFold: rig.invariants.deformMayFold.map(e =>
          isRecord(e) && typeof e.slot === 'string' ? { ...e, slot: unprefixSlot(e.slot) } : e),
      };
    } else if (isRecord(rig.invariants.deformMayFold)) {
      invariants = {
        ...rig.invariants,
        deformMayFold: Object.fromEntries(Object.entries(rig.invariants.deformMayFold).map(([sl, v]) => [unprefixSlot(sl), v])),
      };
    }
  }
  const seamRig: Record<string, unknown> = {
    ...rig,
    slots,
    skins: { ...skins, default: defaultSkin },
    ...(constraints === undefined ? {} : { constraints }),
    ...(invariants === undefined ? {} : { invariants }),
  };

  const slotGroups = new Set<string>();
  const rawAnims = isRecord(motion.animations) ? motion.animations : {};
  for (const anim of Object.values(rawAnims)) {
    if (!isRecord(anim) || !Array.isArray(anim.tracks)) continue;
    for (const tr of anim.tracks) {
      if (!isRecord(tr) || typeof tr.group !== 'string' || typeof tr.property !== 'string') continue;
      if (!isSceneBoneProperty(tr.property) &&
          !UNSCALED_PHYSICS_TRACK_PROPERTIES.includes(tr.property) &&
          !FORCE_PHYSICS_TRACK_PROPERTIES.includes(tr.property)) {
        slotGroups.add(tr.group);
      }
    }
  }
  const groups = isRecord(motion.groups)
    ? Object.fromEntries(Object.entries(motion.groups).map(([g, members]) => [
        g,
        slotGroups.has(g) && Array.isArray(members) ? members.map(m => typeof m === 'string' ? unprefixSlot(m) : m) : members,
      ]))
    : undefined;
  const mapSlotRecord = (rec: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(rec).map(([k, v]) => [unprefixSlot(k), v]));
  const animations: Record<string, unknown> = {};
  for (const [animName, anim] of Object.entries(rawAnims)) {
    if (!isRecord(anim)) {
      animations[animName] = anim;
      continue;
    }
    const tracks = Array.isArray(anim.tracks)
      ? anim.tracks.map(tr => {
          if (!isRecord(tr)) return tr;
          if (typeof tr.slot === 'string') return { ...tr, slot: unprefixSlot(tr.slot) };
          if (typeof tr.group === 'string' && slotGroups.has(tr.group) && Array.isArray(tr.keys)) {
            return {
              ...tr,
              keys: tr.keys.map(k => !isRecord(k) ? k : {
                ...k,
                ...(isRecord(k.v) ? { v: mapSlotRecord(k.v) } : {}),
                ...(isRecord(k.derive) && isRecord(k.derive.depth) ? { derive: { ...k.derive, depth: mapSlotRecord(k.derive.depth) } } : {}),
              }),
            };
          }
          return tr;
        })
      : anim.tracks;
    const deform = Array.isArray(anim.deform)
      ? anim.deform.map(d => isRecord(d) && typeof d.slot === 'string' ? { ...d, slot: unprefixSlot(d.slot) } : d)
      : undefined;
    const sequence = Array.isArray(anim.sequence)
      ? anim.sequence.map(sq => isRecord(sq) && typeof sq.slot === 'string' ? { ...sq, slot: unprefixSlot(sq.slot) } : sq)
      : undefined;
    animations[animName] = {
      ...anim,
      tracks,
      ...(deform === undefined ? {} : { deform }),
      ...(sequence === undefined ? {} : { sequence }),
    };
  }
  const seamMotion: Record<string, unknown> = {
    ...motion,
    ...(groups === undefined ? {} : { groups }),
    animations,
  };
  return { rig: seamRig, motion: seamMotion, unprefixSlot };
}

export function unplaceGeometryFile(srcPath: string, destPath: string, shiftX: number, shiftY: number, scale: number): void {
  const raw: unknown = JSON.parse(readFileSync(srcPath, 'utf8'));
  if (!isRecord(raw)) {
    copyFileSync(srcPath, destPath);
    return;
  }
  const mapVerts = (vs: unknown): unknown => {
    if (!Array.isArray(vs)) return vs;
    return vs.map((v, i) => typeof v === 'number' ? ((i % 2 === 0 ? v - shiftX : v - shiftY) / scale) : v);
  };
  const mapBones = (bs: unknown): unknown => {
    if (!Array.isArray(bs)) return bs;
    return bs.map(b => isRecord(b) && typeof b.worldX === 'number' && typeof b.worldY === 'number'
      ? { ...b, worldX: (b.worldX - shiftX) / scale, worldY: (b.worldY - shiftY) / scale }
      : b);
  };
  const out: Record<string, unknown> = {
    ...raw,
    ...(Array.isArray(raw.rest)
      ? { rest: raw.rest.map(r => isRecord(r) ? { ...r, vertices: mapVerts(r.vertices) } : r) }
      : {}),
    ...(isRecord(raw.setup)
      ? { setup: { ...raw.setup, bones: mapBones(raw.setup.bones) } }
      : {}),
    ...(Array.isArray(raw.frames)
      ? {
          frames: raw.frames.map(f => isRecord(f)
            ? {
                ...f,
                bones: mapBones(f.bones),
                ...(Array.isArray(f.attachments)
                  ? { attachments: f.attachments.map(a => isRecord(a) ? { ...a, vertices: mapVerts(a.vertices) } : a) }
                  : {}),
              }
            : f),
        }
      : {}),
  };
  writeFileSync(destPath, JSON.stringify(out));
}

const SILENT_SKIP_REASONS = new Set<CheckBarSkipReason>([
  'no-hanging-footwear',
  'no-handwear',
  'no-limb-segments',
  'no-joint-range',
  'no-root-gate',
  'undeclared',
  'no-animation',
]);

export function aggregateCharacterBarOutcome(outcomes: readonly CheckBarOutcome[]): CheckBarOutcome {
  if (outcomes.some(o => o.status === 'FAIL')) return { status: 'FAIL' };
  if (outcomes.some(o => o.status === 'PASS')) return { status: 'PASS' };
  const skips = outcomes.filter((o): o is Extract<CheckBarOutcome, { status: 'SKIP' }> => o.status === 'SKIP');
  if (skips.some(o => o.reason === 'no-reading') && skips.some(o => o.reason === 'below-travel-floor')) {
    return { status: 'SKIP', reason: 'no-reading' };
  }
  const reading = skips.find(o => o.reason === 'below-travel-floor' || o.reason === 'no-reading');
  if (reading !== undefined) return reading;
  const loud = skips.find(o => !SILENT_SKIP_REASONS.has(o.reason));
  if (loud !== undefined) return loud;
  return outcomes[0];
}

export function mergeComposedBarOutcomes(base: CheckBarOutcomes, reports: readonly ComposedCharacterReport[]): CheckBarOutcomes {
  const out: CheckBarOutcomes = { ...base };
  for (const id of COMPOSED_CHARACTER_BAR_IDS) {
    out[id] = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[id]));
  }
  if (base[MOTION_SEAM_LINE].status === 'FAIL') out[MOTION_SEAM_LINE] = { status: 'FAIL' };
  return out;
}

export function mergeMultiCharacterJudgementDeclarations(
  id: 'BREATH_VISIBLE' | 'TIP_OVER_ROOT' | 'STILL_REGIONS_DARK',
  chosen: JudgementLine,
  reports: readonly ComposedCharacterReport[],
): JudgementLine {
  if (reports.length <= 1) return chosen;
  const stringArr = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  const strMap = (v: unknown): Record<string, string> => isRecord(v)
    ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'))
    : {};
  const strArrMap = (v: unknown): Record<string, string[]> => isRecord(v)
    ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].every(x => typeof x === 'string')))
    : {};
  if (id === 'TIP_OVER_ROOT') {
    const notSwinging = [...new Set(reports.flatMap(r => stringArr(r.figures.TIP_OVER_ROOT.declared_not_swinging)))];
    const rises = [...new Set(reports.flatMap(r => stringArr(r.figures.TIP_OVER_ROOT.declared_rises)))];
    const rests = [...new Set(reports.flatMap(r => stringArr(r.figures.TIP_OVER_ROOT.declared_rests)))];
    const fwdNs: Record<string, string> = {};
    const fwdRi: Record<string, string> = {};
    const fwdRe: Record<string, string> = {};
    for (const r of reports) {
      const f = isRecord(r.figures.TIP_OVER_ROOT.forwarded_from_build) ? r.figures.TIP_OVER_ROOT.forwarded_from_build : {};
      Object.assign(fwdNs, strMap(f.not_swinging));
      Object.assign(fwdRi, strMap(f.rises));
      Object.assign(fwdRe, strMap(f.rests));
    }
    const fwdMap = {
      ...(Object.keys(fwdNs).length === 0 ? {} : { not_swinging: fwdNs }),
      ...(Object.keys(fwdRi).length === 0 ? {} : { rises: fwdRi }),
      ...(Object.keys(fwdRe).length === 0 ? {} : { rests: fwdRe }),
    };
    if (notSwinging.length === 0 && rises.length === 0 && rests.length === 0 && Object.keys(fwdMap).length === 0) return chosen;
    const { status: _s, reason: _r, declared_not_swinging: _a, declared_rises: _b, declared_rests: _c, forwarded_from_build: _d, ...rest } = chosen;
    const extra = {
      ...(notSwinging.length === 0 ? {} : { declared_not_swinging: notSwinging }),
      ...(rises.length === 0 ? {} : { declared_rises: rises }),
      ...(rests.length === 0 ? {} : { declared_rests: rests }),
      ...(Object.keys(fwdMap).length === 0 ? {} : { forwarded_from_build: fwdMap }),
      ...rest,
    };
    return chosen.status === 'SKIP' ? { status: 'SKIP', reason: chosen.reason, ...extra } : { status: chosen.status, ...extra };
  }
  if (id === 'BREATH_VISIBLE') {
    const notPlanted = [...new Set(reports.flatMap(r => stringArr(r.figures.BREATH_VISIBLE.declared_not_planted)))];
    const fwdNp: Record<string, string> = {};
    for (const r of reports) {
      const f = isRecord(r.figures.BREATH_VISIBLE.forwarded_from_build) ? r.figures.BREATH_VISIBLE.forwarded_from_build : {};
      Object.assign(fwdNp, strMap(f.not_planted));
    }
    if (notPlanted.length === 0 && Object.keys(fwdNp).length === 0) return chosen;
    const { status: _s, reason: _r, declared_not_planted: _a, forwarded_from_build: _b, ...rest } = chosen;
    const extra = {
      ...(notPlanted.length === 0 ? {} : { declared_not_planted: notPlanted }),
      ...(Object.keys(fwdNp).length === 0 ? {} : { forwarded_from_build: { not_planted: fwdNp } }),
      ...rest,
    };
    return chosen.status === 'SKIP' ? { status: 'SKIP', reason: chosen.reason, ...extra } : { status: chosen.status, ...extra };
  }
  const allSliderDriven: Record<string, string[]> = {};
  const allNotPlanted: string[] = [];
  const allFwdNp: Record<string, string> = {};
  for (const r of reports) {
    const st = r.figures.STILL_REGIONS_DARK;
    if (isRecord(st.face)) Object.assign(allSliderDriven, strArrMap(st.face.slider_driven_slots));
    if (isRecord(st.feet)) {
      for (const n of stringArr(st.feet.declared_not_planted)) if (!allNotPlanted.includes(n)) allNotPlanted.push(n);
      const ff = isRecord(st.feet.forwarded_from_build) ? st.feet.forwarded_from_build : {};
      Object.assign(allFwdNp, strMap(ff.not_planted));
    }
  }
  if (Object.keys(allSliderDriven).length === 0 && allNotPlanted.length === 0 && Object.keys(allFwdNp).length === 0) return chosen;
  const nextFace = isRecord(chosen.face) && Object.keys(allSliderDriven).length > 0
    ? { ...chosen.face, slider_driven_slots: allSliderDriven }
    : chosen.face;
  const nextFeet = isRecord(chosen.feet) && (allNotPlanted.length > 0 || Object.keys(allFwdNp).length > 0)
    ? (() => {
        const { declared_not_planted: _a, forwarded_from_build: _b, ...fRest } = chosen.feet;
        return {
          ...(allNotPlanted.length === 0 ? {} : { declared_not_planted: allNotPlanted }),
          ...(Object.keys(allFwdNp).length === 0 ? {} : { forwarded_from_build: { not_planted: allFwdNp } }),
          ...fRest,
        };
      })()
    : chosen.feet;
  return {
    ...chosen,
    ...(nextFace === undefined ? {} : { face: nextFace }),
    ...(nextFeet === undefined ? {} : { feet: nextFeet }),
  };
}
