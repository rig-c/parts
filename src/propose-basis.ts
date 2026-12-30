import { type BoneEntry, type ConfigConstraint, type MeshSpec } from './config.ts';
import { type PartRecord } from './parts.ts';
import { type JointState } from './keypoints.ts';
import { type KeypointName } from './skeleton.ts';
import { type ClothRecipe, type ClothTarget, type TreeChain, type TreeInput } from './cloth.ts';
import type { PartSet, Proposal } from './propose.ts';

// ---------------------------------------------------------------------------
// what each proposed bone rests on (issue #86)
// ---------------------------------------------------------------------------

/**
 * What a placement rests on, in four kinds:
 *
 * - `joint`: a coordinate supplied from outside — a keypoint file's joint
 *   (`--keypoints`), recorded with its state, its `listed` flag and its score
 *   exactly as the file declared them, and its position in rig px through the
 *   overlay's map;
 * - `mask`: a measurement off a part's opaque pixels or its box (which part,
 *   which measure);
 * - `ratio`: a rule of proportion — a share of the face box, of the figure's
 *   height or of a part's — with each constant that sets the value;
 * - `derived`: computed from other bones' positions alone (which bones).
 *
 * A placement that also reads a constant or another bone names those too; the
 * kind is what the value is read off. No confidence is computed for any of
 * them, and no kind is a judgement of quality.
 */
export type BasisKind = 'joint' | 'mask' | 'ratio' | 'derived';

export const BASIS_KINDS: readonly BasisKind[] = ['joint', 'mask', 'ratio', 'derived'];

/** The frame quantities several rules read, described once in the basis file's `frame`. */
export type FrameKey = 'face_box' | 'eye_axis' | 'eye_line' | 'figure' | 'torso';

export const FRAME_KEYS: readonly FrameKey[] = ['face_box', 'eye_axis', 'eye_line', 'figure', 'torso'];

/** A joint a placement used, as the keypoint file declared it; `at` is rig px (the overlay's map applied). */
export interface BasisJoint {
  name: KeypointName;
  state: JointState;
  listed: boolean;
  /** The producer's score, when the file carried one; `null` when it did not. Never computed here. */
  score: number | null;
  at: [number, number];
}

export interface BasisConstant {
  name: string;
  value: number;
}

/** One coordinate pair's basis: an origin's, or a tip's. Key order is the file's. */
export interface Placement {
  kind: BasisKind;
  rule: string;
  parts: string[];
  joints: BasisJoint[];
  bones: string[];
  frame: FrameKey[];
  constants: BasisConstant[];
  /** The stand-in a rule took because what it reads was empty, or `null` when none was taken. */
  fallback: string | null;
}

/** One proposed bone (a chain link is a bone): what its origin rests on and, where the proposal states its tip, what that rests on. */
export interface BoneBasis {
  bone: string;
  /** The bone entry it came from: its own name, or the chain it is a link of. */
  entry: string;
  origin: Placement;
  /** `null` when the proposal states no tip of its own for this bone: a single bone without `tip`, or a chain link that is not the last (its tip is the next link's origin). */
  tip: Placement | null;
}

/** How a frame quantity was reached, and off which parts. */
export interface FrameBasis {
  rule: string;
  parts: string[];
}

/** What `propose` records beside the proposal: the frame quantities and one record per proposed bone, in the proposal's bone order. */
export interface ProposalBasis {
  frame: Record<FrameKey, FrameBasis>;
  bones: BoneBasis[];
}

export function placement(kind: BasisKind, rule: string, o: Partial<Omit<Placement, 'kind' | 'rule'>> = {}): Placement {
  return { kind, rule, parts: o.parts ?? [], joints: o.joints ?? [], bones: o.bones ?? [], frame: o.frame ?? [], constants: o.constants ?? [], fallback: o.fallback ?? null };
}

export function konst(name: string, value: number): BasisConstant {
  return { name, value };
}

/** The two drafting passes append to the same ordered proposal and use the same placement writers. */
export interface DraftContext {
  declaredPartsOf: (tag: ClothTarget) => { field: 'parts' | 'part'; list: PartRecord[] } | null;
  P: PartSet;
  axis: number;
  fh: number;
  recipeOf: (tag: ClothTarget) => ClothRecipe | null;
  gridR: (p: PartRecord) => [number, number];
  T: (p: PartRecord | readonly PartRecord[], tag: ClothTarget, r: ClothRecipe, input: TreeInput, rootJoint?: KeypointName) => TreeChain[];
  clothConstraints: ConfigConstraint[];
  regions: Record<string, string>;
  meshes: Record<string, MeshSpec>;
  clothMeshed: Map<string, ClothTarget>;
  multiPartClaimed: Set<string>;
  notes: string[];
  B: (name: string, parent: string, at: readonly [number, number], why: Placement, tip?: readonly [number, number], tipWhy?: Placement) => void;
  tracks: Proposal['motion']['tracks'];
  orSaid: (v: number | null, fallback: number, why: string, sink: { fallback: string | null }) => number;
  C: (chain: string, parent: string, pts: ReadonlyArray<readonly [number, number]>, tip: readonly [number, number], why: readonly Placement[], tipWhy: Placement) => void;
  bones: BoneEntry[];
}
