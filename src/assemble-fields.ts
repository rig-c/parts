/** Fields consumed by assembly and plan proposal after config selection. */
import type { AssembleInput } from './assemble-readings.ts';
import type { AssemblyLimb, AssemblyView } from './assembly-reading.ts';
import type { ArmSplit, BoneEntry, Cut, EarlyConfig, Extend, MeshSpec, Patch, PlanEntry, RegionSpec, Run, SeeThrough, TurnSpec } from './config.ts';
import { turnMovingPartPair } from './config-binding.ts';
import { controlSkeletonOf, type ControlSkeleton } from './config-control.ts';
import type { EdgeSplit } from './edgesplit.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { HiddenExtentDeclaration } from './hiddenextent.ts';
import type { MotionSeamDeclaration } from './motionseams.ts';
import type { OccluderDeclaration } from './occluders.ts';
import type { PaintingExtension } from './paintingextension.ts';
import type { Ground } from './projectrule.ts';
import { singleRunHeadBox } from './assemble-geometry.ts';

export function projectedStageFields(
  cfg: AssemblyView,
  single: { w: number; h: number } | null = null,
): {
  resolution: number;
  headBox: [number, number, number, number];
  rigScale: number;
  plan: PlanEntry[];
  extend: Extend[];
  patches: Patch[];
  cuts: Cut[];
  motion_seams?: MotionSeamDeclaration[];
  scene?: boolean;
  limbs?: Record<string, AssemblyLimb>;
  bones?: BoneEntry[];
  single?: boolean;
  armSplit?: ArmSplit;
  keySkeleton?: ControlSkeleton;
  headFaceUnderfill?: boolean;
  /** `assemble.yield_refused`, default false; transfer of refused cores/rims, finishing nearby accepted projection RGB. */
  yieldRefused?: boolean | readonly string[];
  /** Report-only last-writer sidecar, default off. */
  stageMap?: boolean;
  /** Plan parts whose own samples survive source re-take beneath soft front cover. */
  keepUnderOccluders?: readonly string[];
  /** Original selected material must cover its enclosed holes beneath this source pair. */
  requireHiddenExtent?: readonly HiddenExtentDeclaration[];
  /** Base painting only; named final parts, explicit band and path bound (#848). */
  paintingExtension?: readonly PaintingExtension[];
  /** Painting-edge splits between plan parts before projection (#1231). */
  edgeSplits?: readonly EdgeSplit[];
  turnMovingPair?: (a: string, b: string) => boolean;
  turn?: TurnSpec;
  regions?: Record<string, RegionSpec>;
  meshes?: Record<string, MeshSpec>;
  motion?: AssemblyView['motion'];
  /** `assemble.ground` (issue #996); absent, `plain`. */
  ground?: Ground;
} {
  const problems: Problem[] = [];
  if (cfg.seethrough === undefined) {
    problems.push({ code: 'ASSEMBLE_FIELD_PRESENT', object: 'config.seethrough', detail: 'is absent; assemble reads seethrough.resolution and seethrough.head_box, which place the two runs on the painting' });
  } else if (single !== null) problems.push(...singleRunHeadBoxProblems(cfg.seethrough));
  else if (cfg.seethrough.head_box === undefined) {
    problems.push({ code: 'ASSEMBLE_FIELD_PRESENT', object: 'config.seethrough.head_box', detail: 'is absent; the head run cannot be placed on the painting without the box it was cropped from' });
  }
  refuseIfAny(problems);
  const st = cfg.seethrough!;
  const keySkeleton = cfg.keySkeleton;
  const turnMovingPair = turnMovingPartPair(cfg);
  return {
    resolution: st.resolution,
    headBox: single !== null ? singleRunHeadBox(single.w, single.h, st.resolution) : (st.head_box as [number, number, number, number]),
    ...(single !== null ? { single: true } : {}),
    ...(st.arm_split === undefined ? {} : { armSplit: st.arm_split }),
    ...(keySkeleton === undefined ? {} : { keySkeleton }),
    ...(cfg.assemble.head_face_underfill === undefined ? {} : { headFaceUnderfill: cfg.assemble.head_face_underfill }),
    ...(cfg.assemble.yield_refused === undefined ? {} : { yieldRefused: cfg.assemble.yield_refused }),
    ...(cfg.assemble.stage_map === undefined ? {} : { stageMap: cfg.assemble.stage_map }),
    ...(cfg.assemble.keep_under_occluders === undefined ? {} : { keepUnderOccluders: cfg.assemble.keep_under_occluders }),
    ...(cfg.assemble.require_hidden_extent === undefined ? {} : { requireHiddenExtent: cfg.assemble.require_hidden_extent }),
    ...(cfg.assemble.ground === undefined ? {} : { ground: cfg.assemble.ground }),
    ...(cfg.assemble.extend_painting === undefined ? {} : { paintingExtension: cfg.assemble.extend_painting }),
    ...(cfg.assemble.edge_splits === undefined ? {} : { edgeSplits: cfg.assemble.edge_splits }),
    ...(turnMovingPair === null ? {} : { turnMovingPair }),
    ...(cfg.turn === undefined ? {} : { turn: cfg.turn, regions: cfg.regions, meshes: cfg.meshes, motion: cfg.motion }),
    rigScale: cfg.assemble.rig_scale,
    plan: cfg.assemble.plan,
    extend: cfg.assemble.extend_below_crop ?? [],
    patches: cfg.assemble.patches ?? [],
    cuts: cfg.assemble.cuts ?? [],
    ...(cfg.motion_seams === undefined ? {} : { motion_seams: cfg.motion_seams }),
    ...(cfg.scene === undefined ? {} : { scene: cfg.scene }),
    ...(cfg.limbs === undefined ? {} : { limbs: cfg.limbs, bones: cfg.bones ?? [] }),
  };
}

/**
 * The three numbers `--propose-plan` reads, from a config that does not have a
 * plan yet. The config comes through `parseEarlyConfig` (`src/config.ts`), the
 * one partial entry point, which has already checked the fields with the full
 * loader's rules; what is left here is that this stage needs the head box,
 * which that loader leaves optional.
 */
function occluderTakenTagsOf(cfg: EarlyConfig): Readonly<Record<string, string>> | undefined {
  const take = cfg.assemble.take;
  if (take === undefined || take.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const item of take) {
    if ('tags' in item) {
      for (const tag of item.tags) out[tag] = tag;
    } else if ('occluder' in item) {
      out[item.part] = item.tag;
      out[item.tag] = item.tag;
    }
  }
  const rawPlan = (cfg.assemble as { plan?: unknown }).plan;
  if (Array.isArray(rawPlan)) {
    for (const row of rawPlan) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[1] !== 'string' || typeof row[2] !== 'string') continue;
      const [part, run, tag] = row;
      const taken = take.some(
        (item) =>
          ('tags' in item && item.run === run && item.tags.includes(tag)) ||
          ('occluder' in item && item.run === run && item.tag === tag),
      );
      if (taken) out[part] = tag;
    }
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

export function proposeFields(
  cfg: EarlyConfig,
  single: { w: number; h: number } | null = null,
): { resolution: number; headBox: [number, number, number, number]; rigScale: number; single?: boolean; armSplit?: ArmSplit; keySkeleton?: ControlSkeleton; headFaceUnderfill?: boolean; occluderDeclarations?: readonly OccluderDeclaration[]; occluderTakenTags?: Readonly<Record<string, string>>; occluderSplitParts?: ReadonlyArray<{ run: Run; part: string; tag: string }> } {
  const armSplit = cfg.seethrough.arm_split === undefined ? {} : { armSplit: cfg.seethrough.arm_split };
  const keySkeleton = controlSkeletonOf(cfg);
  const skelField = keySkeleton === undefined ? {} : { keySkeleton };
  const underfillField = cfg.assemble.head_face_underfill === undefined ? {} : { headFaceUnderfill: cfg.assemble.head_face_underfill };
  const occludersField = cfg.assemble.occluders === undefined ? {} : { occluderDeclarations: cfg.assemble.occluders };
  const takenTags = occluderTakenTagsOf(cfg);
  const takenTagsField = takenTags === undefined ? {} : { occluderTakenTags: takenTags };
  const splitParts = (cfg.assemble.take ?? []).flatMap((item) => ('occluder' in item ? [{ run: item.run, part: item.part, tag: item.tag }] : []));
  const splitField = splitParts.length === 0 ? {} : { occluderSplitParts: splitParts };
  if (single !== null) {
    refuseIfAny(singleRunHeadBoxProblems(cfg.seethrough));
    return { resolution: cfg.seethrough.resolution, headBox: singleRunHeadBox(single.w, single.h, cfg.seethrough.resolution), rigScale: cfg.assemble.rig_scale, single: true, ...armSplit, ...skelField, ...underfillField, ...occludersField, ...takenTagsField, ...splitField };
  }
  if (cfg.seethrough.head_box === undefined) {
    refuseIfAny([{ code: 'ASSEMBLE_FIELD_PRESENT', object: 'config.seethrough.head_box', detail: 'is absent; the plan is proposed from both runs, and the head run cannot be placed on the painting without the box it was cropped from — run `propose --head-box` first' }]);
  }
  return { resolution: cfg.seethrough.resolution, headBox: cfg.seethrough.head_box as [number, number, number, number], rigScale: cfg.assemble.rig_scale, ...armSplit, ...skelField, ...underfillField, ...occludersField, ...takenTagsField, ...splitField };
}

/**
 * A single run's config (issue #359) sets no `seethrough.head_box`: the box
 * places a head run cut from the painting, and with no `--head` there is none,
 * so a box there would be a value nothing reads (`ASSEMBLE_SINGLE_RUN_HEAD_BOX`).
 */
function singleRunHeadBoxProblems(st: Pick<SeeThrough, 'head_box'>): Problem[] {
  if (st.head_box === undefined) return [];
  return [
    {
      code: 'ASSEMBLE_SINGLE_RUN_HEAD_BOX',
      object: 'config.seethrough.head_box',
      detail: `is [${st.head_box.join(', ')}], and with no --head there is no head run for it to place; no head_box is required with one run — remove it, or give the head run with --head`,
    },
  ];
}

/** Check direct inputs before a spread drops inherited geometry or a resize
 * attempts to use an absent scale. Bounds remain checkGeometry's job. */
export function checkAssemblyFrame(input: Pick<AssembleInput, 'rigScale' | 'headBox'>): void {
  const problems: Problem[] = [];
  for (const key of ['rigScale', 'headBox'] as const) {
    const value = input[key];
    const object = `assemble.${key}`;
    if (!Object.hasOwn(input, key) || value === undefined) {
      problems.push({ code: 'ASSEMBLE_FIELD_PRESENT', object, detail: 'is absent or inherited; supply it on the assembly input itself' });
    } else if (key === 'rigScale' && !Number.isFinite(value)) {
      problems.push({ code: 'ASSEMBLE_RIG_SIZE', object, detail: `is ${String(value)}; a finite scale is required` });
    } else if (key === 'headBox' && (!Array.isArray(value) || value.length !== 4 ||
        [0, 1, 2, 3].some(i => !Object.hasOwn(value, i) || !Number.isFinite(value[i])))) {
      problems.push({ code: 'ASSEMBLE_HEAD_BOX_INSIDE', object, detail: `is [${String(value)}]; four finite coordinates are required` });
    }
  }
  refuseIfAny(problems);
}
