/**
 * What a scene requires of a rig's motion, declared in a file `check` is given
 * (`--requirements`, issue #93, increment 2 of #87) and measured from the
 * world transforms rig-c's `render --geometry` writes.
 *
 * ⭐ **The definitions are #87's, settled before this was written** (its
 * comment "Settled before implementation"); nothing here chooses a bar, a
 * default or a solver. Every bar is the author's, a missing one is refused by
 * name, and every pose is rig-c's.
 *
 * Four outcomes, never merged:
 *
 * | outcome | when | what it does |
 * | --- | --- | --- |
 * | not declared | the file states no requirement of that kind | the summary names the kind; not a pass, not a skip |
 * | refused | a bone, constraint, mesh or animation does not resolve, a field or bar is missing, a `follow` names a property its constraint does not drive, a `contact` is held against its own bone's same point or an `aim` against a point of its own bone (issue #540) | refused by name before anything is built ({@link readRequirements}, {@link resolveRequirements}) |
 * | not measurable | it reads and the rig builds, and the quantity is undefined in the frames | `NOT MEASURABLE — <why>`, with the figures; the run does not PASS |
 * | measured | otherwise | `PASS` or `FAIL` against the author's bar, with the figures and the worst frame |
 *
 * The six kinds and what each measures, per sampled frame of the named
 * animation at the file's `fps` (Spine world units are stage px: the stage
 * box maps to the world by a translation and the y flip alone, `src/coords.ts`):
 *
 * - `contact` — the distance between a bone's tip or origin and a target (a
 *   bone's tip or origin, or a stage point); the largest, against `within_px`.
 * - `follow` — #87's three-pose measurement ({@link followLine}).
 * - `aim` — the angle between a bone's axis and the line from its origin to
 *   a target; the largest, against `within_degrees`. The distance is not judged.
 * - `range` — the bone's world rotation less its parent's (the world's, for the
 *   root), less the same at the setup pose, as a signed shortest angle; the
 *   least and the greatest, against `[lo_degrees, hi_degrees]`.
 * - `stretch` — `TEXTURE_STRETCH`'s own per-mesh measure ({@link stretchFigures},
 *   imported, not rewritten): the mesh's worst max(ratio, 1/ratio) over the
 *   frames, against `within_ratio`.
 * - `seam` (issue #111) — the seam between two parts' art: the pairs of
 *   4-adjacent stage pixels where an art pixel of `part` meets an art pixel of
 *   `neighbour` that is not `part`'s ({@link seamPairs}, read off `parts.json`'s
 *   art at the setup pose), and per frame each pair's opening, the distance
 *   between the two sides' displacements from rest, each read off its
 *   attachment's rest and posed geometry ({@link seamLine}); the largest, its
 *   pair and its frame, against `within_px`.
 *
 * This module is pure: it reads the file, resolves it against the rig spec and
 * motion it is handed, writes the throwaway copies' specs as values, and
 * measures tracks it is handed. `src/check.ts` builds and renders the copies
 * through rig-c and reads their `geometry.json`.
 */
import { setupPaintingProblems, type SetupPainting } from './setuppainting.ts';
import { jointMaterialProblems, type JointMaterial } from './cutmaterial.ts';
import { fixedSkeletonProblems, type FixedSkeleton } from './artjoints.ts';
import { boundaryColourProblems, type BoundaryColour } from './boundarycolour.ts';
import { sourceExposureProblems, type SourceExposure } from './sourceexposure.ts';
import { behindSeamsProblems, type BehindSeams } from './behindseams.ts';
import { motionSeamProblems, type MotionSeamDeclaration } from './motionseams.ts';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Problem, refuseIfAny } from './errors.ts';
import { type GeometryPose, type MeshRest, stretchFigures, stretchSeverity } from './instruments.ts';
import { ART_ALPHA } from './mesh.ts';
import {
  REQUIREMENTS_SPEC, REQUIREMENT_KINDS, type RequirementKind,
  type StretchRequirement, type Requirement, requirementAnimations,
  visibleSwayRequest, type RequirementsFile, type PinholesDeclaration, pinholesProblems,
  type SeamOverMotionDeclaration, seamOverMotionProblems, type MayFold, REQUIREMENTS_SENTENCE, isRecord,
  finite, freeKey,
} from './requirements-schema.ts';
import { readDeclarations } from './requirements-declarations.ts';
import { declaredRows, resolveMotionReferences } from './requirements-resolution.ts';
import { type Poses, type RequirementLine, round6, frameText, notMeasurable } from './requirements-measurements.ts';
import { type PlacedArt, type SeamPair, seamPairs } from './requirements-seams.ts';

export {
  REQUIREMENTS_SPEC, REQUIREMENT_KINDS, type RequirementKind, type RequirementStatus, type BonePoint,
  type TargetRef, type ContactRequirement, type FollowRequirement, type AimRequirement,
  type RangeRequirement, type StretchRequirement, type SeamRequirement, type Requirement,
  requirementAnimations, type TargetPoint, type SceneTarget, type VisibleSwayRequest,
  type RequirementsFile, type PinholesDeclaration, pinholesProblems, type SeamOverMotionDeclaration,
  seamOverMotionProblems, seamOverMotionRequired, pinholesRequired, type MayFold, REQUIREMENTS_SENTENCE,
} from './requirements-schema.ts';
export { stageToWorld, placeTargets, mixFields, forceMix, releasedWhy, declareConsumerDriven, mutedLine, mutedOnly } from './requirements-poses.ts';
export {
  type Poses, type RigFacts, rigFacts, type RequirementLine, round6, shortestDegrees, worldRotation,
  contactLine, aimLine, rangeLine, followLine,
} from './requirements-measurements.ts';
export { type PlacedArt, placedArt, type SeamPair, seamPairs, type PosedAttachment, displacementOf, type SeamFrame, seamLine } from './requirements-seams.ts';

/** The lists of parts a scene excepts from a bar that assumes a standing figure (issues #231, #245), in the order they are read. */
export const EXCEPTION_LISTS = ['not_planted', 'not_swinging', 'rises', 'rests'] as const;
type ExceptionList = (typeof EXCEPTION_LISTS)[number];

/** What each list's absence declares. */
const EXCEPTION_ABSENT: Record<ExceptionList, string> = {
  not_planted: 'every footwear part a planted foot',
  not_swinging: 'every handwear and bottomwear part one that swings',
  rises: 'every swinging part one that hangs',
  rests: 'every swinging part one whose tip swings further than its root',
};

/**
 * Read and shape-check a requirements file. Every problem is collected before
 * one refusal: the file, `spec`, `fps` (a positive number required when a measurement reads
 * the file's sampling rate, with no default), `targets` (optional), `requirements` (required, possibly empty)
 * and `not_planted`, `not_swinging`, `rises` and `rests` (each optional,
 * issues #231 and #245: a non-empty list of distinct part names, no part both
 * in `not_swinging` and in `rises` or `rests`;
 * which parts they are is read against parts.json and the rig by `check`),
 * each entry's every field and bar by name, a key the format does not read,
 * a name used twice, and a `contact` against its own bone and point or an
 * `aim` at a point of its own bone (issue #540: each reads 0 by construction,
 * or no line at all). Resolving the names against the rig is
 * {@link resolveRequirements}'s. Optional `motion_seams` declares motion coverage
 * without a distance bar; its part names resolve through the same rig and parts readers.
 */
export function readRequirements(path: string): RequirementsFile {
  const at = resolve(path);
  const problems: Problem[] = [];
  const fileProblem = (detail: string): never => {
    refuseIfAny([{ code: 'REQUIREMENTS_FILE', object: at, detail }]);
    throw new Error('unreachable');
  };
  if (!existsSync(at) || !statSync(at).isFile()) return fileProblem(`no such file; ${REQUIREMENTS_SENTENCE}`);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(at, 'utf8'));
  } catch (err) {
    return fileProblem(`does not parse as JSON: ${(err as Error).message}`);
  }
  if (!isRecord(raw)) return fileProblem(`holds ${JSON.stringify(raw)?.slice(0, 40)}; an object is required`);
  const field = (object: string, detail: string): void => {
    problems.push({ code: 'REQUIREMENTS_FIELD', object, detail });
  };
  if (raw.spec !== REQUIREMENTS_SPEC) field(`${at} field "spec"`, `is ${JSON.stringify(raw.spec)}; ${JSON.stringify(REQUIREMENTS_SPEC)} is required`);
  for (const k of Object.keys(raw)) if (!['spec', 'fps', 'targets', 'requirements', ...EXCEPTION_LISTS, 'may_fold', 'fixed_skeleton', 'cut_material', 'setup_painting', 'pinholes', 'seam_over_motion', 'motion_seams', 'boundary_colour', 'behind_seams', 'source_exposure', 'visible_sway'].includes(k) && !freeKey(k, raw[k])) field(`${at} field "${k}"`, 'is not a field this format reads (spec, fps, targets, requirements, source_exposure, not_planted, not_swinging, rises, rests, may_fold, fixed_skeleton, cut_material, setup_painting, pinholes, seam_over_motion, motion_seams, boundary_colour, behind_seams; note or *_note as a string; x-<name> as a record)');
  if ('motion_seams' in raw) {
    // Shape uses the shared reader; actual names resolve against the rig and parts below.
    const names = new Set<string>();
    if (Array.isArray(raw.motion_seams)) for (const row of raw.motion_seams) if (isRecord(row)) {
      for (const name of [row.part, row.neighbour]) if (typeof name === 'string') names.add(name);
    }
    problems.push(...motionSeamProblems(raw.motion_seams, names, `${at} motion_seams`, 'REQUIREMENTS_FIELD'));
  }
  if ('pinholes' in raw) problems.push(...pinholesProblems(raw.pinholes, `${at} pinholes`));
  if ('seam_over_motion' in raw) problems.push(...seamOverMotionProblems(raw.seam_over_motion, `${at} seam_over_motion`));
  if ('boundary_colour' in raw) problems.push(...boundaryColourProblems(raw.boundary_colour, `${at} boundary_colour`));
  if ('source_exposure' in raw) problems.push(...sourceExposureProblems(raw.source_exposure, `${at} source_exposure`));
  if ('behind_seams' in raw) problems.push(...behindSeamsProblems(raw.behind_seams, `${at} behind_seams`));
  if ('setup_painting' in raw) problems.push(...setupPaintingProblems(raw.setup_painting, `${at} setup_painting`));
  if ('cut_material' in raw) problems.push(...jointMaterialProblems(raw.cut_material, `${at} cut_material`));
  if ('fixed_skeleton' in raw) problems.push(...fixedSkeletonProblems(raw.fixed_skeleton, `${at} fixed_skeleton`));

  const visibleSway = raw.visible_sway === undefined ? undefined : visibleSwayRequest(raw.visible_sway, `${at} visible_sway`, problems);
  const { requirements, targets } = readDeclarations(raw, at, problems);
  const lists = {} as Record<ExceptionList, string[]>;
  for (const key of EXCEPTION_LISTS) {
    const names: string[] = [];
    lists[key] = names;
    const v = raw[key];
    if (v === undefined) continue;
    if (!Array.isArray(v) || v.length === 0) {
      field(`${at} field "${key}"`, `is ${JSON.stringify(v)?.slice(0, 60)}; a non-empty list of part names is required when the field is given — leave it out to declare ${EXCEPTION_ABSENT[key]}`);
      continue;
    }
    v.forEach((n, i) => {
      if (typeof n !== 'string' || n.length === 0) field(`${at} field "${key}"[${i}]`, `is ${JSON.stringify(n)?.slice(0, 40)}; a part name is required`);
      else if (names.includes(n)) field(`${at} field "${key}"[${i}]`, `names "${n}" a second time; each part is declared once`);
      else names.push(n);
    });
  }
  lists.rises.forEach((n, i) => {
    if (lists.not_swinging.includes(n)) field(`${at} field "rises"[${i}]`, `names "${n}", which "not_swinging" names too; a part that does not swing has no tip to read up or down`);
  });
  // Issue #245: rests is a reading (the tip no further than the root) and not_swinging is none, so a part cannot be both.
  lists.rests.forEach((n, i) => {
    if (lists.not_swinging.includes(n)) field(`${at} field "rests"[${i}]`, `names "${n}", which "not_swinging" names too; a part declared not swinging is not measured, so there is no tip to hold at rest — leave it in one list`);
  });
  // Issue #320: may_fold, a non-empty list of { slot, animation, why }, each pair once; which slots and animations they are is read against the rig by resolveRequirements.
  const mayFold: MayFold[] = [];
  if (raw.may_fold !== undefined) {
    if (!Array.isArray(raw.may_fold) || raw.may_fold.length === 0) field(`${at} field "may_fold"`, `is ${JSON.stringify(raw.may_fold)?.slice(0, 60)}; a non-empty list of { "slot", "animation", "why" } is required when the field is given — leave it out to declare that no fold in a named animation is meant`);
    else {
      raw.may_fold.forEach((e, i) => {
        const where = `${at} field "may_fold"[${i}]`;
        if (!isRecord(e)) {
          field(where, `is ${JSON.stringify(e)?.slice(0, 40)}; { "slot": <name>, "animation": <name>, "why": <text> } is required`);
          return;
        }
        const before = problems.length;
        for (const k of Object.keys(e)) if (!['slot', 'animation', 'why'].includes(k) && !freeKey(k, e[k])) field(`${where} field "${k}"`, 'is not a field a may_fold entry reads (slot, animation, why)');
        for (const k of ['slot', 'animation', 'why'] as const) {
          if (typeof e[k] !== 'string' || (e[k] as string).trim().length === 0) field(`${where} field "${k}"`, `is ${JSON.stringify(e[k])}; ${k === 'why' ? 'the reason the fold is the art\'s, in words, is required — an exception without one is a silenced bar' : `a ${k} name is required`}`);
        }
        if (problems.length !== before) return;
        const entry: MayFold = { slot: e.slot as string, animation: e.animation as string, why: e.why as string };
        if (mayFold.some((m) => m.slot === entry.slot && m.animation === entry.animation)) field(where, `declares slot "${entry.slot}" in animation "${entry.animation}" a second time; each pair is declared once`);
        else mayFold.push(entry);
      });
    }
  }
  const samplesAnimation = requirementAnimations(requirements).length > 0;
  if ((raw.fps !== undefined || samplesAnimation) && !(finite(raw.fps) && raw.fps > 0)) {
    field(`${at} field "fps"`, `is ${JSON.stringify(raw.fps)}; a positive number of frames per second is required — every named animation is sampled at it, and there is no default`);
  }
  const fps = finite(raw.fps) ? raw.fps : undefined;
  refuseIfAny(problems);
  return { path: at, fps, targets, requirements, ...(visibleSway === undefined ? {} : { visible_sway: visibleSway }), not_planted: lists.not_planted, not_swinging: lists.not_swinging, rises: lists.rises, rests: lists.rests, may_fold: mayFold, ...(raw.motion_seams === undefined ? {} : { motion_seams: raw.motion_seams as MotionSeamDeclaration[] }), ...(raw.fixed_skeleton === undefined ? {} : { fixed_skeleton: raw.fixed_skeleton as FixedSkeleton }), ...(raw.cut_material === undefined ? {} : { cut_material: raw.cut_material as JointMaterial[] }), ...(raw.setup_painting === undefined ? {} : { setup_painting: raw.setup_painting as SetupPainting }), ...(raw.pinholes === undefined ? {} : { pinholes: { required: (raw.pinholes as PinholesDeclaration).required } }), ...(raw.seam_over_motion === undefined ? {} : { seam_over_motion: { required: (raw.seam_over_motion as SeamOverMotionDeclaration).required } }), ...(raw.boundary_colour === undefined ? {} : { boundary_colour: { max_step_excess: (raw.boundary_colour as BoundaryColour).max_step_excess } }), ...(raw.behind_seams === undefined ? {} : { behind_seams: raw.behind_seams as BehindSeams }), ...(raw.source_exposure === undefined ? {} : { source_exposure: { max_px: (raw.source_exposure as SourceExposure).max_px } }) };
}

// The shared reader expects JSON rows. Direct callers can supply sparse arrays or inherit names from a prototype.
function resolveMotionSeams(rows: MotionSeamDeclaration[], names: ReadonlySet<string>): Problem[] {
  const declared = Array.isArray(rows) ? Array.from({ length: rows.length }, (_, i) => {
    if (!Object.hasOwn(rows, i)) return undefined;
    const row = rows[i];
    return isRecord(row) ? { ...row } : row;
  }) : rows;
  return motionSeamProblems(declared, names, 'requirements.motion_seams', 'REQUIREMENTS_RESOLVES');
}

/**
 * Resolve every name the file uses against the rig spec and its motion,
 * collecting every problem before one refusal — this runs before anything is
 * built. Refused, by name: an animation the motion does not declare (or whose
 * name cannot be a directory); a bone, a constraint of the declared type, a
 * slot or a mesh attachment the rig does not declare; a `follow` whose bone the
 * constraint does not constrain or whose property it does not drive (an `ik`
 * drives `rotate` only; a `transform` drives `rotate` when a `to` names
 * `rotate`, `translate` when one names `x` or `y`); a scene target whose bone
 * is the root or is not parented to it (a stage point is not a local offset
 * under a moving parent), whose root is not at rest at the origin or is keyed
 * in that animation, whose bone a group translates there, whose keys fall
 * outside the animation, that names a bone and animation twice, or that no
 * requirement measures.
 */
export function resolveRequirements(file: RequirementsFile, rig: Record<string, unknown>, motion: Record<string, unknown>, rootBone: string): void {
  const problems: Problem[] = [];
  if (file.motion_seams !== undefined) {
    const slots = new Set((Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).map(s => s.name).filter((name): name is string => typeof name === 'string'));
    problems.push(...resolveMotionSeams(file.motion_seams, slots));
  }
  resolveMotionReferences(file, rig, motion, rootBone, problems);
  refuseIfAny(problems);
}

/**
 * `stretch`: `TEXTURE_STRETCH`'s per-mesh figure for one mesh over the named animation's frames — its worst
 * max(ratio, 1/ratio) and where. With `heldBy`, the line also carries `held_by` (issue #321): what the worst edge's two
 * vertices hang on. `check` passes `edgeBonesText` (`src/check.ts`), the function `CHECK_TEXTURE_STRETCH` names them
 * with since #314, so the two lines cannot drift; it is handed in rather than imported because `src/check.ts` imports
 * this module.
 */
export function stretchRequirementLine(r: StretchRequirement, meshes: readonly MeshRest[], frames: readonly GeometryPose[], p: Poses, heldBy?: (edge: readonly number[]) => string): RequirementLine {
  const mesh = meshes.find((m) => m.slot === r.slot && m.attachment === r.attachment);
  if (mesh === undefined) return notMeasurable('stretch', r.animation, `geometry.json's rest pose holds no mesh "${r.attachment}" on slot "${r.slot}", so no frame shows it`);
  const [m] = stretchFigures([mesh], frames);
  if (m.degenerate.length > 0) {
    return notMeasurable('stretch', r.animation, `${m.degenerate.length} rest edge(s) of length 0, the first triangle ${m.degenerate[0].triangle} edge ${m.degenerate[0].edge.join('-')}: no ratio can be read off an edge with no rest length`, { triangles: m.triangles });
  }
  if (m.max === null || m.min === null) return notMeasurable('stretch', r.animation, `none of the ${p.times.length} frame(s) shows mesh "${r.attachment}" on slot "${r.slot}"`, { triangles: m.triangles });
  const sMax = stretchSeverity(m.max.ratio);
  const sMin = stretchSeverity(m.min.ratio);
  const at = sMin > sMax ? m.min : m.max;
  const severity = Math.max(sMax, sMin);
  const fi = p.indices.indexOf(at.frame);
  return {
    kind: 'stretch',
    animation: r.animation,
    status: severity <= r.within_ratio ? 'PASS' : 'FAIL',
    of: `mesh "${r.attachment}" on slot "${r.slot}"`,
    frames: m.frames,
    triangles: m.triangles,
    severity: round6(severity),
    worst: `triangle ${at.triangle} (vertices ${at.vertices.join(' ')}), edge ${at.edge.join('-')}, ratio ${round6(at.ratio)}`,
    ...(heldBy === undefined ? {} : { held_by: heldBy(at.edge) }),
    at: fi < 0 ? `frame ${at.frame}` : frameText(p, fi),
    max_ratio: round6(m.max.ratio),
    min_ratio: round6(m.min.ratio),
    within_ratio: r.within_ratio,
  };
}

/**
 * The seam pairs of every `seam` requirement, keyed by its name, or one
 * refusal naming every problem, before anything is built. The pairs are read
 * off `parts.json`'s art, so with no `parts.json` there is no seam to read
 * (`REQUIREMENTS_SEAM`, quoting why there is none); a part `parts.json` does not
 * list is unresolved (`REQUIREMENTS_RESOLVES`); and two parts whose art does
 * not meet at the setup pose share no seam (`REQUIREMENTS_SEAM`). `art` is
 * asked only for parts `parts.json` lists. Bar-free `motion_seams` names also
 * resolve here against parts.json, without reading distance art or requiring adjacency.
 */
export function resolveSeams(file: RequirementsFile, partNames: readonly string[] | null, noParts: string | null, art: (part: string) => PlacedArt): Map<string, SeamPair[]> {
  const problems: Problem[] = [];
  const out = new Map<string, SeamPair[]>();
  if (file.motion_seams !== undefined) {
    if (partNames === null && file.motion_seams.length > 0) {
      problems.push({ code: 'REQUIREMENTS_SEAM', object: 'requirements.motion_seams', detail: `requires parts.json to resolve the declared part names; none was read: ${noParts ?? 'no parts.json'}` });
    } else problems.push(...resolveMotionSeams(file.motion_seams, new Set(partNames ?? [])));
  }
  const cache = new Map<string, PlacedArt>();
  const artOf = (n: string): PlacedArt => {
    const hit = cache.get(n);
    if (hit !== undefined) return hit;
    const a = art(n);
    cache.set(n, a);
    return a;
  };
  for (const [, r] of declaredRows(file.requirements, 'requirements', problems)) {
    if (r.kind !== 'seam') continue;
    const object = `requirement "${r.name}" (seam)`;
    if (partNames === null) {
      problems.push({ code: 'REQUIREMENTS_SEAM', object, detail: `a seam's pixels are read off parts.json's art at the setup pose, and none was read: ${noParts ?? 'no parts.json'}` });
      continue;
    }
    const missing = [r.part, r.neighbour].filter((n) => !partNames.includes(n));
    for (const n of missing) problems.push({ code: 'REQUIREMENTS_RESOLVES', object, detail: `names part "${n}", which parts.json does not list; it lists ${partNames.map((x) => `"${x}"`).join(', ') || 'none'}` });
    if (missing.length > 0) continue;
    const pairs = seamPairs(artOf(r.part), artOf(r.neighbour));
    if (pairs.length === 0) {
      problems.push({
        code: 'REQUIREMENTS_SEAM',
        object,
        detail: `no art pixel of "${r.part}" is 4-adjacent to an art pixel of "${r.neighbour}" that is not "${r.part}"'s (alpha above ${ART_ALPHA}, at the setup pose): the two parts share no seam to hold`,
      });
      continue;
    }
    out.set(r.name, pairs);
  }
  refuseIfAny(problems);
  return out;
}

/** The bar a line was held to, as its FAIL detail states it. */
function barText(r: Requirement): string {
  if (r.kind === 'contact' || r.kind === 'seam') return `<= ${r.within_px} px is required`;
  if (r.kind === 'aim') return `<= ${r.within_degrees} degrees is required`;
  if (r.kind === 'range') return `[${r.lo_degrees}, ${r.hi_degrees}] degrees is required`;
  if (r.kind === 'stretch') return `<= ${r.within_ratio} is required`;
  return `${r.fraction} ± ${r.tolerance} is required`;
}

/** The figures a FAIL detail quotes, before its bar. */
function failText(r: Requirement, l: RequirementLine): string {
  if (r.kind === 'contact') return `largest distance ${String(l.largest_px)} px at ${String(l.at)}, between ${String(l.of)} and ${String(l.against)}`;
  if (r.kind === 'aim') return `largest angle ${String(l.largest_degrees)} degrees at ${String(l.at)}, between ${String(l.of)} and the line to ${String(l.against)}`;
  if (r.kind === 'range') return `least ${String(l.least_degrees)} degrees at ${String(l.least_at)}, greatest ${String(l.greatest_degrees)} at ${String(l.greatest_at)}`;
  if (r.kind === 'stretch') return `max(ratio, 1/ratio) ${String(l.severity)} at ${String(l.at)}, ${String(l.worst)}${typeof l.held_by === 'string' ? `; ${l.held_by}` : ''}`;
  if (r.kind === 'seam') return `largest opening ${String(l.largest_px)} px at ${String(l.at)}, ${String(l.pair)}`;
  return `measured fraction ${String(l.fraction_measured)} over ${String(l.frames_counted)} frame(s) that reach the least drive`;
}

/** The problem a FAIL or a NOT MEASURABLE line puts in the report; null for PASS. */
export function requirementProblem(r: Requirement, l: RequirementLine): Problem | null {
  const object = `requirement "${r.name}" (${r.kind}, animation "${r.animation}")`;
  if (l.status === 'PASS') return null;
  if (l.status === 'NOT MEASURABLE') return { code: 'CHECK_REQUIREMENT_MEASURABLE', object, detail: `NOT MEASURABLE — ${String(l.reason)}; a declared requirement that was not measured is not green` };
  return { code: 'CHECK_REQUIREMENT_MET', object, detail: `${failText(r, l)}; ${barText(r)}` };
}

/** The summary: how many were declared, measured (PASS, FAIL) and not measurable, and the kinds the file did not declare. */
export interface RequirementsSummary {
  declared: number;
  measured: number;
  pass: number;
  fail: number;
  not_measurable: number;
  not_declared: RequirementKind[];
}

export function requirementsSummary(file: RequirementsFile, lines: ReadonlyMap<string, RequirementLine>): RequirementsSummary {
  const all = [...lines.values()];
  const pass = all.filter((l) => l.status === 'PASS').length;
  const fail = all.filter((l) => l.status === 'FAIL').length;
  const declaredKinds = new Set(file.requirements.map((r) => r.kind));
  return { declared: file.requirements.length, measured: pass + fail, pass, fail, not_measurable: all.length - pass - fail, not_declared: REQUIREMENT_KINDS.filter((k) => !declaredKinds.has(k)) };
}

/** The summary as the console prints it. */
export function summaryText(s: RequirementsSummary): string {
  return `requirements: ${s.declared} declared — ${s.measured} measured (${s.pass} PASS, ${s.fail} FAIL), ${s.not_measurable} NOT MEASURABLE; not declared: ${s.not_declared.length === 0 ? 'none' : s.not_declared.join(', ')}`;
}
