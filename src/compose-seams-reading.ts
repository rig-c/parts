import type { Frame, Plate, Poser } from '@rig-c/core/render-shared';
import { SeamError, seamsOf, type SeamFrame, type SeamHit, type SeamPair } from '@rig-c/core/seam';
import { MOTION_SEAM_LINE } from './check-motion-bars.ts';
import { motionSeamClass, openingOverFloor, type MotionSeamClass, type MotionSeamPair } from './check-motion-cells.ts';
import { objectOf, refusal } from './compose-seams-format.ts';

type MeasuredHit = Pick<SeamHit, 'px' | 'cell' | 'box'>;
type FrameFinding = 'NONE' | 'OPENING_WARNING' | 'BODY_ROOT_OPENING' | 'REQUIRED_BACKGROUND';
const SKIP_REASONS = ['SLOT_MISSING', 'SLOT_NOT_DRAWN', 'NO_SETUP_BAND', 'CORE_SEAM_UNREADABLE'] as const;
type FrameSkipReason = (typeof SKIP_REASONS)[number];
type FrameReading = { index: number; time: number } & (
  | { status: 'SKIP'; reason: FrameSkipReason; detail?: string }
  | { status: 'MEASURED'; gap: MeasuredHit | null; ghost: MeasuredHit | null;
      gap_open: MeasuredHit | null; gap_covered: MeasuredHit | null;
      root?: MeasuredHit & { under: 'a' | 'b'; under_ghost_px: number };
      finding: FrameFinding }
);

interface PairReading extends SeamPair {
  class: MotionSeamClass;
  declared: string[];
  frames: FrameReading[];
}

interface BundleVerdict {
  status: 'PASS' | 'FAIL' | 'SKIP';
  reason: 'COMPLETE' | 'OPENING' | 'INCOMPLETE' | 'NO_DECLARED_PAIRS';
  measured: number;
  skipped: number;
  warning_frames: number;
  failing_frames: number;
}

export function validateDeclaredPairs(pairs: unknown, where: string): asserts pairs is unknown[] {
  if (!Array.isArray(pairs)) {
    refusal('COMPOSE_MOTION_SEAMS_BINDING', where, `${MOTION_SEAM_LINE}.pairs requires an array when the check declares motion seams`);
  }
  const seen = new Map<string, number>();
  for (const [i, value] of pairs.entries()) {
    const { a, b, declared } = objectOf(value);
    if (!Object.hasOwn(pairs, i) || typeof a !== 'string' || typeof b !== 'string' ||
      !Array.isArray(declared) || declared.findIndex((origin, index) => !Object.hasOwn(declared, index) || typeof origin !== 'string') !== -1) {
      refusal('COMPOSE_MOTION_SEAMS_BINDING', where, `pairs[${i}] requires literal composed check names and declarations`);
    }
    const key = JSON.stringify(a < b ? [a, b] : [b, a]);
    const prior = seen.get(key);
    if (prior !== undefined) {
      refusal('COMPOSE_MOTION_SEAMS_BINDING', where,
        `pairs[${i}] duplicates composed check pair "${a}|${b}" at pairs[${prior}]; each unordered pair is required once`);
    }
    seen.set(key, i);
  }
}

function hitOf(hit: SeamHit | undefined): MeasuredHit | null {
  return hit === undefined ? null : { px: hit.px, cell: hit.cell, box: hit.box };
}

function frameFinding(
  kind: MotionSeamClass, required: boolean, gap: MeasuredHit | null, ghost: MeasuredHit | null,
  gapOpen: MeasuredHit | null, root: MeasuredHit | undefined,
): FrameFinding {
  if (required && gapOpen !== null) return 'REQUIRED_BACKGROUND';
  if (kind === 'body-root') return root !== undefined && openingOverFloor(root) ? 'BODY_ROOT_OPENING' : 'NONE';
  return [gap, ghost].some(hit => hit !== null && openingOverFloor(hit)) ? 'OPENING_WARNING' : 'NONE';
}

function readFrame(pair: MotionSeamPair, kind: MotionSeamClass, read: ReturnType<typeof seamsOf>[number], frame: SeamFrame, required: boolean): FrameReading {
  const id = { index: frame.index, time: frame.time };
  if (read.banded === 0) return { ...id, status: 'SKIP', reason: read.drawn === 0 ? 'SLOT_NOT_DRAWN' : 'NO_SETUP_BAND' };
  const gap = hitOf(read.gap.worst ?? undefined);
  const ghost = hitOf(read.ghost.worst ?? undefined);
  const gap_open = hitOf(read.gapOpen.worst ?? undefined);
  const gap_covered = hitOf(read.gapCovered.worst ?? undefined);
  let root: (MeasuredHit & { under: 'a' | 'b'; under_ghost_px: number }) | undefined;
  if (pair.root !== undefined) {
    const a = frame.attachments.findIndex(attachment => attachment.slot === pair.a);
    const b = frame.attachments.findIndex(attachment => attachment.slot === pair.b);
    const under = a < b ? 'a' : 'b';
    const underGhost = under === 'a' ? read.ghostA.worst : read.ghostB.worst;
    const under_ghost_px = underGhost?.px ?? 0;
    // Keep the existing visible-gap + lower ghost count against the union of
    // the contributing raw boxes. Visibility changes counts, not the floor.
    const bounds = [gap_open === null ? null : gap, underGhost === null ? null : ghost].filter(hit => hit !== null);
    if (bounds.length > 0) root = {
      px: (gap_open?.px ?? 0) + under_ghost_px, cell: bounds[0].cell,
      box: [Math.min(...bounds.map(h => h.box[0])), Math.min(...bounds.map(h => h.box[1])),
        Math.max(...bounds.map(h => h.box[2])), Math.max(...bounds.map(h => h.box[3]))],
      under, under_ghost_px,
    };
  }
  const finding = frameFinding(kind, required, gap, ghost, gap_open, root);
  return { ...id, status: 'MEASURED', gap, ghost, gap_open, gap_covered, ...(root === undefined ? {} : { root }), finding };
}

export function readPairs(
  frames: (Frame & SeamFrame)[], pairs: readonly MotionSeamPair[], required: boolean, poser: Poser, pages: ReadonlyMap<string, Plate>,
): PairReading[] {
  const rest = poser.rest(undefined, frames.map(frame => frame.attachments));
  const slots = new Set(poser.slots.map(slot => slot.name));
  return pairs.map(pair => {
    const names: SeamPair = { a: pair.a, b: pair.b };
    const kind = motionSeamClass(pair);
    const missing = [names.a, names.b].filter(slot => !slots.has(slot));
    return {
      ...names, class: kind, declared: pair.declared,
      frames: frames.map((frame): FrameReading => {
        const { index, time } = frame;
        if (missing.length > 0) return { index, time, status: 'SKIP', reason: 'SLOT_MISSING', detail: missing.join(', ') };
        try {
          const [read] = seamsOf([names], rest, [frame], pages);
          return readFrame(pair, kind, read, frame, required);
        } catch (err) {
          if (!(err instanceof SeamError)) throw err;
          return { index, time, status: 'SKIP', reason: 'CORE_SEAM_UNREADABLE', detail: err.message };
        }
      }),
    };
  });
}

export function summarize(pairs: readonly { frames: readonly FrameReading[] }[], required: boolean, unmeasuredRoots: number): BundleVerdict {
  let measured = 0, skipped = 0, warning_frames = 0, failing_frames = 0;
  for (const { frames } of pairs) for (const row of frames) {
    if (row.status === 'SKIP') skipped++;
    else {
      measured++;
      if (row.finding === 'OPENING_WARNING') warning_frames++;
      if (row.finding === 'REQUIRED_BACKGROUND' || row.finding === 'BODY_ROOT_OPENING') failing_frames++;
    }
  }
  const reason = failing_frames > 0 ? 'OPENING' : pairs.length === 0 ? 'NO_DECLARED_PAIRS'
    : skipped > 0 || unmeasuredRoots > 0 ? 'INCOMPLETE' : 'COMPLETE';
  const status = reason === 'OPENING' || (reason !== 'COMPLETE' && required) ? 'FAIL' : reason === 'COMPLETE' ? 'PASS' : 'SKIP';
  return { status, reason, measured, skipped, warning_frames, failing_frames };
}

function readBoundHit(value: unknown, where: string): MeasuredHit | null {
  if (value === null) return null;
  const { px, cell, box } = objectOf(value);
  if (typeof px !== 'number' || !Number.isSafeInteger(px) || px < 1 ||
    typeof cell !== 'number' || !Number.isFinite(cell) || cell <= 0 ||
    !Array.isArray(box) || box.length !== 4 || !box.every(v => typeof v === 'number' && Number.isFinite(v)) ||
    box[0] >= box[2] || box[1] >= box[3]) {
    refusal('COMPOSE_MOTION_SEAMS_BINDING', where, 'requires a positive cell count and size with a finite world box, or null for zero cells');
  }
  return { px, cell, box: [box[0], box[1], box[2], box[3]] };
}

export function readBoundFrame(value: unknown, index: number, fps: number, kind: MotionSeamClass, required: boolean, where: string): FrameReading {
  const row = objectOf(value);
  const time = index * (1 / fps);
  if (row.index !== index || row.time !== time) refusal('COMPOSE_MOTION_SEAMS_BINDING', where, `requires inventoried frame ${index} at ${time}s`);
  if (row.status === 'SKIP') {
    const reason = SKIP_REASONS.find(code => row.reason === code);
    if (reason === undefined || row.finding !== undefined || (row.detail !== undefined && typeof row.detail !== 'string')) {
      refusal('COMPOSE_MOTION_SEAMS_BINDING', where, `skipped frames require a named reason from [${SKIP_REASONS.join(', ')}] and no finding`);
    }
    return { index, time, status: 'SKIP', reason, ...(row.detail === undefined ? {} : { detail: row.detail }) };
  }
  if (row.status !== 'MEASURED' || row.reason !== undefined) refusal('COMPOSE_MOTION_SEAMS_BINDING', where, 'requires a measured row or a named skip');
  const gap = readBoundHit(row.gap, `${where}.gap`);
  const ghost = readBoundHit(row.ghost, `${where}.ghost`);
  const gap_open = readBoundHit(row.gap_open, `${where}.gap_open`);
  const gap_covered = readBoundHit(row.gap_covered, `${where}.gap_covered`);
  if ((gap_open?.px ?? 0) + (gap_covered?.px ?? 0) !== (gap?.px ?? 0)) {
    refusal('COMPOSE_MOTION_SEAMS_BINDING', where, 'gap_open and gap_covered counts must sum to the gap count');
  }
  let root: Extract<FrameReading, { status: 'MEASURED' }>['root'];
  if (row.root !== undefined) {
    const hit = readBoundHit(row.root, `${where}.root`);
    const { under, under_ghost_px } = objectOf(row.root);
    if (kind !== 'body-root' || hit === null || (under !== 'a' && under !== 'b') || typeof under_ghost_px !== 'number' ||
      !Number.isSafeInteger(under_ghost_px) || under_ghost_px < 0 || under_ghost_px > (ghost?.px ?? 0) ||
      hit.px !== (gap_open?.px ?? 0) + under_ghost_px) {
      refusal('COMPOSE_MOTION_SEAMS_BINDING', where, 'body-root counts must match the visible gap and lower-slot ghost counts');
    }
    root = { ...hit, under, under_ghost_px };
  } else if (kind === 'body-root' && gap_open !== null) {
    refusal('COMPOSE_MOTION_SEAMS_BINDING', where, 'a visible body-root gap requires its root reading');
  }
  const finding = frameFinding(kind, required, gap, ghost, gap_open, root);
  if (row.finding !== finding) refusal('COMPOSE_MOTION_SEAMS_BINDING', where, `finding ${String(row.finding)} disagrees with the measured cells; expected ${finding}`);
  return { index, time, status: 'MEASURED', gap, ghost, gap_open, gap_covered, ...(root === undefined ? {} : { root }), finding };
}
