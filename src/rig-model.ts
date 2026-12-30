import { type PartDepthReference } from './depthsheets.ts';
import { type Problem } from './errors.ts';
import { type RigBoneInherit, type RigInvariants, type RigStop } from '@rig-c/core/rig';
import { type AutoMotionCase } from './automotion.ts';
import { type LayoutPlan } from './limblayout.ts';
import { type MotionSpec } from './motion.ts';
import { type AlternateSetMap } from './parts.ts';
import { type Raster } from './raster/index.ts';
import { type MeshReport } from './rig-mesh.ts';
import { type FaceAxis, type RigAxis } from './rig-frames.ts';

/** Transparent pixels added round every part image — the reference's `PAD`. */
export const PAD = 4;
export interface RigBone {
  name: string;
  parent?: string;
  /** A chain link and its control: the distance to the next link, or to the chain's tip. */
  length?: number;
  /** Spine degrees, CCW in a y-up world, local to the parent — written on a chain link and its control, and on a bone whose parent is turned. */
  rotation?: number;
  x: number;
  y: number;
  /** rig-c's inherit mode, written only where config.bones declares one (issue #348). */
  inherit?: RigBoneInherit;
}

export interface WeightEntry {
  bone: string;
  x: number;
  y: number;
  weight: number;
}

export interface MeshAttachment {
  type: 'mesh';
  path?: string;
  image: string;
  width: number;
  height: number;
  uvs: number[];
  triangles: number[];
  hull: number;
  weights: WeightEntry[][];
  generator?: {
    kind: 'grid';
    cols: number;
    rows: number;
    depth?: Omit<PartDepthReference, 'sources'>;
  };
}

export interface RegionAttachment {
  image: string;
  x: number;
  y: number;
  /** Written only on a turned bone: the bone's world rotation, cancelled, so the image stays upright. */
  rotation?: number;
}

export interface RigSpec {
  spec: 'rigc-rig/1';
  name: string;
  images: 'images';
  skeleton: { x: number; y: number; width: number; height: number };
  bones: RigBone[];
  /** `attachment` null only on a limb segment's front slot (issue #664), which shows nothing at setup. */
  slots: Array<{ name: string; bone: string; attachment: string | null }>;
  skins: { default: Record<string, Record<string, MeshAttachment | RegionAttachment>> };
  /**
   * `config.constraints`, in the order written, each as the config wrote it
   * but its records and annotations ({@link constraintForRig}). Written only
   * when the config has the field.
   */
  constraints?: Array<Record<string, unknown>>;
  /**
   * `config.stops` (issue #404), in the order written, each with its `links`
   * expanded from `chain` when omitted and its records and annotations left out
   * ({@link stopForRig}). Written only when the config has the field.
   */
  stops?: RigStop[];
  /**
   * `idleDrivesMeshes`: written only under `idleKeys: 'direct'`, and only when
   * the idle keys a mesh-driving bone. `detached`: written only when a
   * constraint follows a bone ({@link detachedRules}).
   */
  invariants?: {
    idleDrivesMeshes?: { why: string };
    detached?: DetachedRule[];
    deformMayFold?: Array<{ slot: string; why: string }>;
    deformSliderCombinations?: RigInvariants['deformSliderCombinations'];
    axes?: RigAxis[];
    meshSlots?: number;
    meshTriangles?: number;
  };
}

/** One `invariants.detached` entry: rig-c's `RigDetachedRule`, checked by its gate rule `A25`. */
export interface DetachedRule {
  bone: string;
  notUnder: string;
  why: string;
}
/** One carried part of the turn control (issue #251): its depth, its fraction, and the twins that carry it. */
export interface TurnRow {
  part: string;
  depth: number;
  fraction: number;
  /** Each bone the part's slots and weights bind to, with the leaf twin that now carries it; empty when the fraction is 0 — the part stays with the pivot. */
  twins: Array<{ bone: string; twin: string }>;
}
/**
 * Where the idle's keys on a mesh-driving bone go (`rig --idle-keys`).
 *
 * - `ctl`: onto a same-origin `<bone>_ctl` parent, which passes
 *   `A15_IDLE_NO_MESH_BONE_KEYS` under every rig-c this package has run
 *   on. It satisfies the rule's wording only — see `src/motion.ts`.
 * - `direct`: onto the bone itself, with `invariants.idleDrivesMeshes`
 *   declared, which needs rig-c 1.3.0 or later (an older rigc refuses
 *   the unknown invariant by name).
 *
 * Measured on the two public examples (rig-parts #13, `tools/idle_cost.ts`):
 * `direct` removes 31 of 72 bones (demo) and 24 of 56 (sample); every shown
 * mesh (8 and 6) has a driving bone whose world transform changes on every
 * idle frame under both, so the meshes a dirty-skip renderer could skip are 0
 * in both; and the per-frame pose time differs only in
 * `updateWorldTransform` (1.2 against 0.7 us on the demo), about 3 % of a
 * frame dominated by `computeWorldVertices`. The controls buy no renderer
 * work. `ctl` stays the default because the examples' expected `rig.json` and
 * `motion.json` are the reference implementation's output, and because the
 * declaration lives in the rig spec only: `rigc validate <build> --profile
 * rig-play`, which has no rig spec to read, refuses a `direct` build once
 * per keyed mesh bone.
 */
export const IDLE_KEYS = ['ctl', 'direct'] as const;
export type IdleKeys = (typeof IDLE_KEYS)[number];
export const DEFAULT_IDLE_KEYS: IdleKeys = 'ctl';

/**
 * `--idle-keys <value>` as `rig` and `build` both take it, or its default: one
 * reading for the two commands, so neither spells the flag its own way. A value
 * not in {@link IDLE_KEYS} is returned as the usage message naming the two.
 */
export function idleKeysOf(value: string | undefined): IdleKeys | string {
  const keys = value ?? DEFAULT_IDLE_KEYS;
  return (IDLE_KEYS as readonly string[]).includes(keys) ? (keys as IdleKeys) : `--idle-keys ${keys}; one of ${IDLE_KEYS.join(', ')} is required`;
}

export function isIdleKeys(v: IdleKeys | string): v is IdleKeys {
  return (IDLE_KEYS as readonly string[]).includes(v);
}

/**
 * The command that ran the rig stage, which the rig stage names when it tells
 * the author which flag to pass beside rigc's refusal of a pair a control
 * splits (`ctlRemedies`, src/build.ts): `rig` and `build` both take
 * `--idle-keys`, and the line has to name the one that was run. It changes no
 * byte the stage writes — only that line's text.
 */
export type RigCommand = 'rig' | 'build';

/** The `why` of the `invariants.idleDrivesMeshes` that `idleKeys: 'direct'` declares. */
export const IDLE_DRIVES_MESHES_WHY = 'painting rig: the idle is meant to deform the meshes it keys (rig-parts rig --idle-keys direct)';
export const SETS_SPEC = 'rig-parts-sets/1';
export const SETS_FILE = 'sets.json';

/**
 * `sets.json` (issue #454): the machine-readable map from each alternate
 * painting set to its `<set>_<part>` attachment on each slot it covers and
 * the slots it hides. Written beside `rig.json` only when `parts.json` carries
 * `alternates`.
 */
export interface AttachmentSetsFile {
  spec: typeof SETS_SPEC;
  threshold?: { yaw: number; pitch: number };
  sets: Record<string, AlternateSetMap>;
}

export interface RigOutput {
  /** Sample-support warnings for the build report only; no emitted-file field. */
  turnWarnings?: Problem[];
  depthReferences?: Array<{ part: string; size: [number, number]; depth: PartDepthReference }>;
  rig: RigSpec;
  /** Internal explicit-layout provenance; serialized only as an external companion. */
  layout?: LayoutPlan;
  motion: MotionSpec;
  meshReport: MeshReport[];
  /** The padded images, by file name (`<part>.png`), in parts.json order. */
  images: Array<[string, Raster]>;
  /** The bones that got a `<bone>_ctl`, sorted; empty under `idleKeys: 'direct'`. */
  controls: string[];
  /** The idle-keyed bones some mesh is weighted to, sorted — the bones `ctl` moves the keys off, and `direct` keys in place. */
  meshKeyed: string[];
  idleKeys: IdleKeys;
  /** The one-loop passes each mesh took, for the printed report. */
  loopPasses: Record<string, number>;
  /** Per automatic mesh, in parts.json order: what the rig stage's motion gate compares (`src/automotion.ts`). Nothing written. */
  autoMotion: AutoMotionCase[];
  /** The eye line the face bones were turned to, or why there is none (issue #239). */
  faceAxis: FaceAxis;
  /** The turn control's parts (issue #251), in parts.json order; null when the config has no `turn`. */
  turn: TurnRow[] | null;
  /** `sets.json` (issue #454), present only when `parts.alternates` is non-empty. */
  sets?: AttachmentSetsFile;
}
/** The slot, attachment and image name suffix of a `motion.blink.still` part's upper piece. */
export const STILL_SUFFIX = '_still';
