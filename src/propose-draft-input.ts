import { CLOTH_TARGETS, type ClothRecipes } from './cloth.ts';
import { partNameOk } from './config-check.ts';
import { foldName, type Problem, refuseIfAny } from './errors.ts';
import type { RigJoints } from './keypoints.ts';
import { readFrom } from './parts-schema.ts';
import type { PartRecord } from './parts.ts';
import type { Raster } from './raster/types.ts';
import { KEYPOINT_NAMES } from './skeleton.ts';
import { type BustDraft, readBustLandmarks } from './propose-bust.ts';
import { pointIssue } from './propose-joints-geometry.ts';
import { WRIST_ON_PART_PX } from './propose-joints.ts';
import { GRID_RULES, type GridRule } from './propose-measure.ts';
import type { PartSet } from './propose.ts';

/** Validate the record fields the drafter uses before following provenance or walking pixels. */
export function checkDraftRecords(P: PartSet): void {
  const problems: Problem[] = [];
  const fail = (code: string, object: string, detail: string): void => { problems.push({ code, object, detail }); };
  const { W, H, rigScale, recs } = P;
  const size = P.manifest.rig_size;
  if (!Array.isArray(size) || size.length !== 2 || !Object.hasOwn(size, 0) || !Object.hasOwn(size, 1) ||
      !Number.isSafeInteger(W) || !Number.isSafeInteger(H) || W < 1 || H < 1 || !Number.isSafeInteger(W * H)) {
    fail('PARTS_FIELD_TYPE', 'parts.json field "rig_size"', `is ${W}x${H}; two declared positive integer dimensions with a representable pixel count are required`);
  }
  if (!Number.isFinite(rigScale) || rigScale <= 0) {
    fail('PARTS_FIELD_TYPE', 'parts.json field "scale_rig_per_source"', `is ${rigScale}; a finite number above 0 is required`);
  }
  if (!Array.isArray(recs) || recs.length === 0) {
    fail('PARTS_FIELD_TYPE', 'parts.json field "parts"', 'requires a non-empty array of part records');
  } else {
    const seen = new Set<string>();
    for (let i = 0; i < recs.length; i++) {
      const object = `parts[${i}]`;
      const part = recs[i];
      if (!Object.hasOwn(recs, i) || !part || typeof part !== 'object' || Array.isArray(part)) {
        fail('PARTS_FIELD_TYPE', object, 'requires its own part record');
        continue;
      }
      for (const key of ['name', 'from', 'x', 'y', 'w', 'h', 'opaque_px', 'cut_from', 'limb'] as const) {
        if (!Object.hasOwn(part, key) && (key in part || (key !== 'cut_from' && key !== 'limb'))) {
          fail('PARTS_FIELD_PRESENT', `${object}.${key}`, 'must be declared on the part record');
        }
      }
      const { name, from, opaque_px: opaque } = part;
      if (typeof name !== 'string' || !partNameOk(name) || name.includes('\0') || !name.isWellFormed()) {
        fail('PARTS_FIELD_TYPE', `${object}.name`, `is ${JSON.stringify(name)}; a file-name-safe part name is required`);
      } else if (seen.has(foldName(name))) {
        fail('PARTS_NAME_UNIQUE', `${object}.name`, `repeats the file name ${JSON.stringify(name)}; each part must have its own name`);
      } else seen.add(foldName(name));

      const provenance = typeof from === 'string' ? readFrom(from) : null;
      if (provenance === null || (provenance.run === 'painting' && provenance.patch !== name)) {
        fail('PARTS_FROM_KNOWN', `${object}.from`, `is ${JSON.stringify(from)}; a known layer or painting patch matching the part name is required`);
      }
      if (!Number.isInteger(opaque) || opaque < 0) {
        fail('PARTS_FIELD_TYPE', `${object}.opaque_px`, `is ${opaque}; a non-negative integer count is required`);
      }
    }
  }
  refuseIfAny(problems);
}

export function partRasterProblem(p: PartRecord, im: Raster | undefined): Problem | null {
  const object = `part "${p.name}"`;
  if (im == null) return { code: 'PROPOSE_PNG_PRESENT', object, detail: 'has no raster; parts.json names it' };
  if (im.width !== p.w || im.height !== p.h) {
    return { code: 'PROPOSE_PNG_MATCHES_BOX', object, detail: `has a ${im.width}x${im.height} raster; its parts.json box is ${p.w}x${p.h}` };
  }
  const expected = p.w * p.h * 4;
  if (!(im.data instanceof Uint8ClampedArray) || im.data.length !== expected) {
    return { code: 'PROPOSE_PNG_MATCHES_BOX', object, detail: `the raster has ${im.data?.length ?? 'no'} RGBA samples; the ${p.w}x${p.h} box requires ${expected} clamped bytes` };
  }
  return null;
}

/** Apply declarations already required of the CLI or config reader to direct calls. */
export function checkDraftOptions(joints: RigJoints | undefined, wristSnap: number | null, gridRule: GridRule, cloth: ClothRecipes | null, bust: BustDraft): void {
  const problems: Problem[] = [];
  const fail = (code: string, object: string, detail: string): void => { problems.push({ code, object, detail }); };

  if (!GRID_RULES.includes(gridRule)) {
    fail('CONFIG_FIELD_TYPE', '--grid-rule', `is ${String(gridRule)}; one of ${GRID_RULES.join(', ')} is required`);
  }
  if (joints !== undefined && wristSnap !== null && (!Number.isInteger(wristSnap) || wristSnap <= WRIST_ON_PART_PX)) {
    fail('PROPOSE_WRIST_SNAP', '--wrist-snap', `is ${wristSnap}; a finite whole-pixel tolerance above ${WRIST_ON_PART_PX} is required`);
  }
  if (joints !== undefined) {
    if (!joints || !Object.hasOwn(joints, 'joints') || typeof joints.joints !== 'object' || joints.joints === null) {
      fail('KEYPOINTS_FIELD_PRESENT', 'keypoints.joints', 'requires an own record of rig-space joints');
    } else {
      for (const name of KEYPOINT_NAMES) {
        const detailPath = `keypoints.joints.${name}`;
        const joint = joints.joints[name];
        if (!Object.hasOwn(joints.joints, name) || !joint || typeof joint !== 'object' || !Object.hasOwn(joint, 'at')) {
          fail('KEYPOINTS_FIELD_PRESENT', detailPath, 'requires an own joint with its own rig-space point or null');
        } else if (joint.at !== null) {
          const issue = pointIssue(joint.at);
          if (issue !== null) fail('PROPOSE_JOINT_POINT', `${detailPath}.at`, issue);
        }
      }
    }
  }

  if (cloth !== null) {
    if (!cloth || typeof cloth !== 'object' || Array.isArray(cloth)) {
      fail('CONFIG_FIELD_TYPE', 'config.cloth', 'requires a record of cloth recipes by tag');
    } else {
      for (const tag of CLOTH_TARGETS) {
        const object = `config.cloth.${JSON.stringify(tag)}`;
        if (!(tag in cloth)) continue;
        const recipe = cloth[tag];
        if (!Object.hasOwn(cloth, tag)) fail('CONFIG_FIELD_PRESENT', object, 'is inherited; declare the recipe directly or omit it');
        else if (recipe !== undefined) {
          if (!recipe || typeof recipe !== 'object' || Array.isArray(recipe)) {
            fail('CONFIG_FIELD_TYPE', object, 'requires a cloth recipe object');
            continue;
          }
          if ('split' in recipe && !Object.hasOwn(recipe, 'split')) {
            fail('CONFIG_FIELD_PRESENT', `${object}.split`, 'is inherited; declare the split directly or omit it');
            continue;
          }
          const split = recipe.split;
          if (split === undefined) continue;
          if (!split || !Object.hasOwn(split, 'at') || !Object.hasOwn(split, 'into') ||
              !Number.isSafeInteger(split.at) || split.at < 1 || !Number.isSafeInteger(split.into) || split.into < 2) {
            fail('CONFIG_FIELD_TYPE', `${object}.split`, 'requires own integer fields at >= 1 and into >= 2');
          } else if (split.at >= recipe.links) {
            fail('CONFIG_CLOTH_SPLIT_BEFORE_TIP', `${object}.split.at`, `is ${split.at} and links is ${recipe.links}; split.at below links is required`);
          }
        }
      }
    }
  }

  if (!bust || typeof bust !== 'object' || Array.isArray(bust)) {
    fail('PROPOSE_BUST_INPUT', 'bust draft', 'requires a bust declaration object');
  } else {
    for (const key of ['landmarks', 'noBust', 'cleavageFrom'] as const) {
      if (!Object.hasOwn(bust, key) && key in bust) {
        fail('PROPOSE_BUST_INPUT', `bust.${key}`, 'is inherited; declare the field directly or omit it');
      }
    }
    if (bust.noBust !== undefined && (typeof bust.noBust !== 'string' || bust.noBust.trim().length === 0 || bust.landmarks !== undefined)) {
      fail('PROPOSE_BUST_INPUT', 'bust draft', 'give either landmarks or a non-blank noBust reason, not both');
    }
  }
  refuseIfAny(problems);
  if (bust.landmarks !== undefined) readBustLandmarks(bust.landmarks);
}
