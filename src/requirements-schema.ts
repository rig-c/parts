import type { SetupPainting } from './setuppainting.ts';
import type { JointMaterial } from './cutmaterial.ts';
import type { FixedSkeleton } from './artjoints.ts';
import type { BoundaryColour } from './boundarycolour.ts';
import type { SourceExposure } from './sourceexposure.ts';
import type { BehindSeams } from './behindseams.ts';
import type { MotionSeamDeclaration } from './motionseams.ts';
import type { Problem } from './errors.ts';

/** The file's `spec`. */
export const REQUIREMENTS_SPEC = 'spine-parts-requirements/1';

/** The five kinds, in the order the summary names them. */
export const REQUIREMENT_KINDS = ['contact', 'follow', 'aim', 'range', 'stretch', 'seam'] as const;
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];

/** A line's status: the three outcomes a declared requirement can have once it is read. */
export type RequirementStatus = 'PASS' | 'FAIL' | 'NOT MEASURABLE';

/** Which point of a bone: its origin, or its tip (the origin plus `length` along the bone's x axis). */
export type BonePoint = 'origin' | 'tip';

/** What a contact or an aim is held against: a point of a bone, or a fixed stage point (stage px, y down). */
export type TargetRef = { bone: string; point: BonePoint } | { stage: [number, number] };

interface RequirementCommon {
  name: string;
  animation: string;
}

export interface ContactRequirement extends RequirementCommon {
  kind: 'contact';
  bone: string;
  point: BonePoint;
  target: TargetRef;
  within_px: number;
}

export interface FollowRequirement extends RequirementCommon {
  kind: 'follow';
  constraint: string;
  constraint_type: 'ik' | 'transform';
  bone: string;
  property: 'rotate' | 'translate';
  fraction: number;
  tolerance: number;
  /** In the property's unit: degrees for `rotate`, stage px for `translate`. */
  least_drive: number;
}

export interface AimRequirement extends RequirementCommon {
  kind: 'aim';
  bone: string;
  target: TargetRef;
  within_degrees: number;
}

export interface RangeRequirement extends RequirementCommon {
  kind: 'range';
  bone: string;
  lo_degrees: number;
  hi_degrees: number;
}

export interface StretchRequirement extends RequirementCommon {
  kind: 'stretch';
  slot: string;
  attachment: string;
  within_ratio: number;
}

/** Issue #111: the seam between two parts' art stays within `within_px` over the animation ({@link seamLine}). `part` and `neighbour` are part names, which are their slots' names. */
export interface SeamRequirement extends RequirementCommon {
  kind: 'seam';
  part: string;
  neighbour: string;
  within_px: number;
}

export type Requirement = ContactRequirement | FollowRequirement | AimRequirement | RangeRequirement | StretchRequirement | SeamRequirement;

/** Animations whose measurements consume the requirements file's sampling rate. */
export function requirementAnimations(requirements: readonly { animation: string }[]): string[] {
  return [...new Set(requirements.map((requirement) => requirement.animation))];
}

/** One stage point of a scene target, at a time in seconds (null for a fixed point). */
export interface TargetPoint {
  t: number | null;
  x: number;
  y: number;
}

/** A scene target: a root-parented bone placed at a stage point, or at stage points at stated times, while one animation is measured. */
export interface SceneTarget {
  bone: string;
  animation: string;
  points: TargetPoint[];
}

export interface VisibleSwayRequest {
  character?: string;
  part: string;
  slot: string;
  attachment: string;
  threshold_px: number;
}

export function visibleSwayRequest(raw: unknown, object: string, problems: Problem[]): VisibleSwayRequest | undefined {
  if (!isRecord(raw)) {
    problems.push({ code: 'REQUIREMENTS_FIELD', object, detail: 'requires an object with part, slot, attachment, threshold_px and optional character' });
    return;
  }
  const fields = ['part', 'slot', 'attachment', 'character', 'threshold_px'];
  const start = problems.length;
  for (const key of Object.keys(raw)) {
    if (!fields.includes(key)) problems.push({ code: 'REQUIREMENTS_FIELD', object: `${object}.${key}`, detail: 'is not a visible_sway field' });
  }
  for (const key of ['part', 'slot', 'attachment', ...(raw.character === undefined ? [] : ['character'])]) {
    const value = raw[key];
    if (typeof value !== 'string' || value.trim().length === 0) {
      problems.push({ code: 'REQUIREMENTS_FIELD', object: `${object}.${key}`, detail: 'requires an explicit non-blank name' });
    }
  }
  if (!finite(raw.threshold_px) || raw.threshold_px < 0) {
    problems.push({ code: 'REQUIREMENTS_FIELD', object: `${object}.threshold_px`, detail: 'requires an explicit finite nonnegative number of output pixels' });
  }
  if (problems.length !== start) return;
  return {
    ...(typeof raw.character === 'string' ? { character: raw.character } : {}),
    part: raw.part as string, slot: raw.slot as string, attachment: raw.attachment as string, threshold_px: raw.threshold_px as number,
  };
}

export interface RequirementsFile {
  visible_sway?: VisibleSwayRequest;
  path: string;
  fps?: number;
  targets: SceneTarget[];
  requirements: Requirement[];
  /**
   * Issue #231: the parts the scene's figure does not stand on, by name — each
   * a part `check` would otherwise read as a planted foot (a `footwear` part),
   * which the feet halves of `BREATH_VISIBLE` and `STILL_REGIONS_DARK` then
   * name as declared and do not hold still. Empty when the file does not
   * declare it: every footwear part is a planted foot, as before.
   */
  not_planted: string[];
  /**
   * Issue #231: the swinging parts (`handwear`, `bottomwear`) the scene does
   * not mean to swing — a piece cut off and left still — by name.
   * `TIP_OVER_ROOT` names each in its line and does not hold it to the bar.
   * Empty when not declared.
   */
  not_swinging: string[];
  /**
   * Issue #231: the swinging parts whose tip is up — a raised forearm, its
   * chain rising from the elbow — by name. `TIP_OVER_ROOT` reads their upper
   * half as the tip's, after checking that the chain carrying each does rise,
   * and names each in its line. Empty when not declared: every part hangs.
   */
  rises: string[];
  /**
   * Issue #245: the swinging parts whose tip is at rest — a hand lying on the
   * bed while the shoulder moves with the breath — by name. `TIP_OVER_ROOT`
   * holds each to the opposite relation, its tip half travelling no further
   * than its root half, and `CHAIN_LAG` holds the chain carrying each to
   * amplitudes that do not grow toward the tip; each line names them first.
   * Empty when not declared: every swinging part's tip swings.
   */
  rests: string[];
  /**
   * Issue #320: the folds the scene means — a slot whose mesh turns a triangle
   * over in an animation, the idle included (issue #333), on purpose (a sleeve
   * hidden behind the body as the arm crosses it), each by slot and animation
   * with the author's why.
   * `ANIMATIONS_DO_NOT_FOLD` names each such fold with its why and does not
   * hold it to the bar, and fails an entry whose slot does not fold in that
   * animation, as rig-c refuses an exemption that exempts nothing. Empty when
   * not declared: no fold in a named animation is meant.
   */
  may_fold: MayFold[];
  /** Issue #880: an explicit fixed-skeleton art comparison, absent on other rigs. */
  fixed_skeleton?: FixedSkeleton;
  /** Issue #887: authored source-painting limits over native renderer setup. */
  setup_painting?: SetupPainting;
  /** Explicit source-support declarations (#888), absent otherwise. */
  cut_material?: JointMaterial[];
  /** Issue #944: `assemble`'s pinhole bar, measured only under `required: true`; absent when the file does not declare it. */
  pinholes?: PinholesDeclaration;
  /** Issue #941: `check`'s background bar over every declared seam pair and every frame, only under `required: true`; absent when the file does not declare it. */
  seam_over_motion?: SeamOverMotionDeclaration;
  /** Issue #1269: motion coverage without a distance bar; absence and an explicit empty inventory stay distinct. */
  motion_seams?: MotionSeamDeclaration[];
  /** Issue #942: the boundary colour-step bar against the rig's own pieces, measured by `check` only when declared. */
  boundary_colour?: BoundaryColour;
  /** Issue #1314: required behind-part seam readings when declared; an absent threshold is unmeasured, never defaulted. */
  behind_seams?: BehindSeams;
  /** Issue #1473: the limit on recorded-hidden or undecided source texels a pose shows; without it `check` reports a measurement. */
  source_exposure?: SourceExposure;
}

/**
 * Issue #944: the author's declaration that the flat parts stack may hold no
 * pinhole at rest (`measurePinholes` in `src/assemble.ts`). `assemble` (and
 * `build`'s assemble) measures it only when `required` is `true`, and refuses
 * every pinhole by name (`ASSEMBLE_PINHOLES`); absent or `false`, the bar
 * reports SKIP. The bar is 0 and is not a field: nothing is the author's to set
 * but whether it holds.
 */
export interface PinholesDeclaration {
  required: boolean;
}

/** Issue #944: the shape problems of a `pinholes` block — an object holding exactly the boolean `required` (and notes). */
export function pinholesProblems(value: unknown, at: string): Problem[] {
  const problems: Problem[] = [];
  if (!isRecord(value)) return [{ code: 'REQUIREMENTS_FIELD', object: at, detail: `is ${JSON.stringify(value)?.slice(0, 40)}; requires {"required": true} (assemble refuses every pinhole of the flat parts stack) or {"required": false} (the same as omitting it: the bar reports SKIP)` }];
  for (const k of Object.keys(value)) if (k !== 'required' && !freeKey(k, value[k])) problems.push({ code: 'REQUIREMENTS_FIELD', object: `${at}.${k}`, detail: 'is not a field this block reads (required; note or *_note as a string; x-<name> as a record) — the bar is 0 and takes no value' });
  if (typeof value.required !== 'boolean') problems.push({ code: 'REQUIREMENTS_FIELD', object: `${at}.required`, detail: `is ${JSON.stringify(value.required)}; requires true (assemble refuses every pinhole of the flat parts stack) or false (the same as omitting the block: the bar reports SKIP)` });
  return problems;
}

/**
 * Issue #941: the author's declaration that every declared seam pair —
 * body-root, internal-joint and explicit — holds 0 background cells on every
 * frame `SEAM_OVER_MOTION` reads (`motionSeamRequired` in `src/check.ts`).
 * `check` (and `build`'s check) applies it only when `required` is `true`;
 * absent or `false`, `SEAM_OVER_MOTION` reads, prints and writes as before.
 * The bar is 0 and is not a field.
 */
export interface SeamOverMotionDeclaration {
  required: boolean;
}

/** Issue #941: the shape problems of a `seam_over_motion` block — an object holding exactly the boolean `required` (and notes). */
export function seamOverMotionProblems(value: unknown, at: string): Problem[] {
  const problems: Problem[] = [];
  if (!isRecord(value)) return [{ code: 'REQUIREMENTS_FIELD', object: at, detail: `is ${JSON.stringify(value)?.slice(0, 40)}; requires {"required": true} (check refuses background on any frame of any declared seam pair) or {"required": false} (the same as omitting it: SEAM_OVER_MOTION reads as before)` }];
  for (const k of Object.keys(value)) if (k !== 'required' && !freeKey(k, value[k])) problems.push({ code: 'REQUIREMENTS_FIELD', object: `${at}.${k}`, detail: 'is not a field this block reads (required; note or *_note as a string; x-<name> as a record) — the bar is 0 and takes no value' });
  if (typeof value.required !== 'boolean') problems.push({ code: 'REQUIREMENTS_FIELD', object: `${at}.required`, detail: `is ${JSON.stringify(value.required)}; requires true (check refuses background on any frame of any declared seam pair) or false (the same as omitting the block: SEAM_OVER_MOTION reads as before)` });
  return problems;
}

/** Issue #941: whether the file declares the seam background bar required. */
export function seamOverMotionRequired(file: Pick<RequirementsFile, 'seam_over_motion'> | null): boolean {
  return file?.seam_over_motion?.required === true;
}

/** Issue #944: whether the file declares the pinhole bar required. */
export function pinholesRequired(file: Pick<RequirementsFile, 'pinholes'>): boolean {
  return file.pinholes?.required === true;
}

/** One declared fold (issue #320): a slot, a named animation, and why the fold is the art's. */
export interface MayFold {
  slot: string;
  animation: string;
  why: string;
}

/** What `check --requirements` and `build --requirements` name, said once for the help and the refusals. */
export const REQUIREMENTS_SENTENCE = `--requirements names a ${REQUIREMENTS_SPEC} file: the scene's declared requirements of the rig's motion (contact, follow, aim, range, stretch, seam), each with its animation and the author's own bar, measured from rig-c's render --geometry at the file's fps`;

// ---------------------------------------------------------------------------
// reading the file
// ---------------------------------------------------------------------------

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** An annotation (`note`, `*_note`, a string) or a project's record (`x-…`, any value): read by nothing, as in the config. */
export function freeKey(key: string, value: unknown): boolean {
  if (key.length > 2 && key.startsWith('x-')) return true;
  return (key === 'note' || key.endsWith('_note')) && typeof value === 'string';
}
