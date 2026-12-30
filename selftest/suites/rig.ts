import { boundaryDepthSamplers, type BoundaryDepths } from '../../src/boundarydepth.ts';
import { writePng } from '../../src/raster/png.ts';
import { abuttingSurfaceFixture, sleeveSurfaceFixture } from '../../fixtures/turn_surface.ts';
import { compile as compileBoundaryRig } from '@rig-c/core/compile';
import { modelDocument as boundaryModelDocument } from '@rig-c/core/model';
import {
  poseRawAnimation as boundaryAnimation, poseRawSetup as boundarySetup, readModel as readBoundaryModel,
} from '@rig-c/core/core';
import { CONTOUR_TURN_STAGE_A_HASHES, writeContourFalloffTurnFixture, writeContourTurnFixture } from '../../fixtures/contour-turn.ts';
import { pngPixelIdentity } from '../../tools/png_identity.ts';
import { runTurnUnitPrecedenceChecks } from '../../tools/check_turn_unit_precedence.ts';
import { writeEditorReceiptFixture } from '../../fixtures/editor_receipts.ts';
import { counter, section } from '../support.ts';
import { runTurnBlendChecks } from '../../tools/check_turn_blend.ts';
import { runTurnOverlapChecks } from '../../tools/check_turn_overlap.ts';
import { runTurnBandOverlapChecks } from '../../tools/check_turn_band_overlap.ts';
import { runTurnRollChecks } from '../../tools/check_turn_roll.ts';
import { runTurnSurfaceChecks } from '../../tools/check_turn_surface.ts';
import { runTurnSurfaceStopChecks } from '../../tools/check_turn_surface_stops.ts';
import { runNeckDraftRenderChecks } from '../../tools/check_neck_draft.ts';
import { runDepthSheetCoreChecks, runDepthSheetStillChecks } from '../../tools/check_depthsheets.ts';
import { readPackageIdentity, RUN_STAMP_FILE, RUN_STAMP_SPEC, type RunStamp } from '../../src/runstamp.ts';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  contourBodyTurnRemedies, ctlRemedies, faceAxisLine, turnLine, RIG_CONTOUR_BODY_TURN_WINDING,
  RIGC_MODEL_DOCUMENT, readRigInputs, rigOutputTexts, rigStage,
} from '../../src/build.ts';
import { clothRecipe, DRESS, DRESS_RIG, dressParts } from '../../fixtures/cloth.ts';
import type { ClothRecipes } from '../../src/cloth.ts';
import { writeTurnWindingFixture } from '../../fixtures/synthetic.ts';
import { cutPatch } from '../../src/assemble.ts';
import {
  stretchLine as boundaryStretchLine, besideIdleLine, DEFAULT_PACK_MODE, DEFAULT_PAGE_EDGES, FOLD_LINE,
  type FrameSet, GATE_PROFILE, GEOMETRY_FILE, IDLE_MAX_PX, packedBuildArgs, readBoneTrack, readFrameSet,
  type RigcRunner, rigcRunnerAt, withoutPhysics,
} from '../../src/check.ts';
import { blinkFigures, type BoneTrack, edgeLength, frameBox, type MeshRest, stretchFigures } from '../../src/instruments.ts';
import {
  BLINK, blinkHoldMisses, CONTROL_SUFFIX, framesInside, IDLE_FPS, type MotionKey, type MotionSpec,
  TIME_SLACK,
} from '../../src/motion.ts';
import { type AutoSpec, type CharacterConfig, type Patch, parseConfig } from '../../src/config.ts';
import { expandStops } from '@rig-c/core/stop';
import {
  applyFaceSurfaceDeform, buildDepth25DTurn, cylinderYawDx, DEFAULT_HEAD_TURN_PARTS,
  type Depth25DTurnOptions, evalYawFaceSurface, FACE_RATED_BAND, headTurnFraction, headTurnPivot, TURN_BONE,
  TURN_RIDER_APART, turnFractions, turnRiderDepth, type TurnSpec, turnSurfaceRadius,
} from '../../src/turn.ts';
import { type BoneTransform, computeExactFrameTransforms, toWorld } from '../../src/coords.ts';
import { contourMesh } from '../../src/contour.ts';
import { ART_ALPHA, latticeStray } from '../../src/mesh.ts';
import { autoSource } from '../../src/automesh.ts';
import { syntheticPolicy } from '../../fixtures/automesh.ts';
import { withPolicyMotion } from '../../fixtures/automotion.ts';
import { DEFAULT_LIMITS, influences, meshLimits } from '../../src/weights.ts';
import { PartsError, type Problem, problemLine } from '../../src/errors.ts';
import type { LayerSet } from '../../src/layers.ts';
import { type PartsFile, readParts, writeParts } from '../../src/parts.ts';
import { connectedComponents, encodePngBytes, newMask, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import { propose, draftTurn, DEFAULT_GRID_RULE } from '../../src/propose.ts';
import {
  block, constraintConfig, dustImages, dustParts, FACE_EXPECT, faceConfig, faceImages, faceParts,
  HEAT_STRIP_EXPECT, heatStripConfig, islandImages, islandParts, LASH_CREASE, LASH_RIG, lashConfig,
  lashImages, lashParts, RIG_CANVAS, RIG_EXPECT, rigConfig, rigImages, rigParts, SCENE_TARGET, shoeConfig,
  shoeImages, shoeParts, TURNED_EXPECT, turnedConfig,
} from '../../fixtures/rig.ts';
import {
  blinkHoldProblems, DEFAULT_IDLE_KEYS, FACE_TIPS_AXIS_NAME, flattenRig, HEAD_UP_BONE,
  IDLE_DRIVES_MESHES_WHY, type MeshAttachment, type MeshReport, type RegionAttachment, rigJsonText,
  type RigOutput, type RigSpec, roundShares, tipRoundingBound, turnNeighbourMeshes, writtenShares,
} from '../../src/rig.ts';
import { localInfluences } from '../../src/localweights.ts';
import {
  boneHeat as solveBoneHeat, HEAT_MAX_ITERATIONS, HEAT_SOURCE_BAND, HEAT_TOLERANCE, latticeSilhouette,
} from '../../src/heat.ts';
import { deltaRow } from '../../src/remesh.ts';
import { pyRound } from '../../src/round.ts';
import { readTag, type TagReading } from '../../src/tags.ts';
import type { FixtureCaseReporter, GeometryBone, RigSuiteDependencies } from '../../selftest.ts';

/** The same edit applied without the loader — for the rig stage's own checks on a caller that skipped it. */
function rawRigCfg(edit: (c: Record<string, unknown>) => void): CharacterConfig {
  const c = rigConfig();
  edit(c);
  return c as unknown as CharacterConfig;
}

interface SetupWorld {
  bones: Map<string, [number, number]>;
  /** Each mesh's skinned vertices, by slot. */
  vertices: Map<string, Array<[number, number]>>;
  /** Each region's centre and the angle it is drawn at (its bone's turn plus its own rotation, in (-180, 180]). */
  regions: Map<string, { at: [number, number]; turn: number }>;
}

/**
 * Where a rig spec puts everything at the setup pose, through rigc's own
 * frames (`src/coords.ts`): every bone origin, every weighted vertex (the
 * weighted sum of its influences carried out of their frames) and every
 * region's centre with the angle it is drawn at.
 */
function setupWorld(rig: RigSpec, { wrapDegrees }: Pick<RigSuiteDependencies, 'wrapDegrees'>): SetupWorld {
  const world = computeExactFrameTransforms(rig.bones);
  const turn = new Map<string, number>();
  for (const b of rig.bones) turn.set(b.name, (b.parent === undefined ? 0 : (turn.get(b.parent) ?? 0)) + (b.rotation ?? 0));
  const at = (n: string): BoneTransform => world.get(n) as BoneTransform;
  const bones = new Map(rig.bones.map((b) => [b.name, [at(b.name).worldX, at(b.name).worldY] as [number, number]]));
  const slotBone = new Map(rig.slots.map((x) => [x.name, x.bone]));
  const vertices = new Map<string, Array<[number, number]>>();
  const regions = new Map<string, { at: [number, number]; turn: number }>();
  for (const [slot, atts] of Object.entries(rig.skins.default)) {
    for (const att of Object.values(atts)) {
      if ('type' in att) {
        vertices.set(
          slot,
          att.weights.map((v) =>
            v.reduce<[number, number]>(
              (acc, w) => {
                const [x, y] = toWorld(at(w.bone), w.x, w.y);
                return [acc[0] + w.weight * x, acc[1] + w.weight * y];
              },
              [0, 0],
            ),
          ),
        );
      } else {
        const bone = slotBone.get(slot) as string;
        regions.set(slot, { at: toWorld(at(bone), att.x, att.y), turn: wrapDegrees((turn.get(bone) ?? 0) + (att.rotation ?? 0)) });
      }
    }
  }
  return { bones, vertices, regions };
}

/** Everything one setup world puts more than `tol` from where the other does, by name, and the largest distance. */
function worldGaps(
  a: SetupWorld,
  b: SetupWorld,
  tol: number,
  { wrapDegrees }: Pick<RigSuiteDependencies, 'wrapDegrees'>,
): { max: number; off: string[] } {
  const off: string[] = [];
  let max = 0;
  const gap = (name: string, p: readonly [number, number] | undefined, q: readonly [number, number] | undefined): void => {
    if (p === undefined || q === undefined) {
      off.push(`${name} absent on one side`);
      return;
    }
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    max = Math.max(max, d);
    if (d > tol) off.push(`${name} ${d.toFixed(4)} off`);
  };
  for (const [n, p] of a.bones) gap(`bone ${n}`, p, b.bones.get(n));
  for (const [slot, vs] of a.vertices) vs.forEach((p, i) => gap(`${slot} vertex ${i}`, p, b.vertices.get(slot)?.[i]));
  for (const [slot, r] of a.regions) {
    const o = b.regions.get(slot);
    gap(`region ${slot}`, r.at, o?.at);
    if (o !== undefined && Math.abs(wrapDegrees(r.turn - o.turn)) > 1e-6) off.push(`region ${slot} drawn at ${r.turn} degrees, the other at ${o.turn}`);
  }
  return { max, off };
}

/** Actual rig-stage caller and byte controls for the synthetic contour/body turn. */
function runContourBodyTurnRigCases(
  say: FixtureCaseReporter,
  { buildRig, codes, fixtureChildDiagnostics, refusals, spawnRigc, suiteRigc, temp }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'fixtureChildDiagnostics' | 'refusals' | 'spawnRigc' | 'suiteRigc' | 'temp'
  >,
): void {
  const dir = temp('contour-body-turn');
  const fixture = fixtureChildDiagnostics(say);
  try {
    const f = writeContourTurnFixture(dir);
    const out = join(dir, 'refused-rig');
    const red = fixture.runCli(['rig', '--parts', f.parts, '--config', f.config, '--out', out]);
    const remedy = red.out.split('\n').filter(line => /^ {2}FAIL {2}RIG_RIGC_GREEN:/.test(line) && line.includes('RIG_CONTOUR_BODY_TURN_WINDING:'));
    fixture.say(
      'RG1306_CONTOUR_BODY_TURN_A39_GETS_A_NAMED_RIG_REMEDY_WITHOUT_EMISSION',
      red.status === 1 && red.out.includes('A39_DEFORM_KEEPS_TRIANGLE_WINDING') &&
        red.out.includes('RIG_RIGC_GREEN') && remedy.length === 1 &&
        !/^ {2}FAIL {2}RIG_CONTOUR_BODY_TURN_WINDING:/m.test(red.out) &&
        remedy[0].includes('bodice') && remedy[0].includes('body_turn') &&
        remedy[0].includes('key 4') && remedy[0].includes('1.875') &&
        remedy[0].includes('69') && remedy[0].includes('81.467') && remedy[0].includes('-4.649') &&
        remedy[0].includes('maxEdge') && remedy[0].includes('margin') && remedy[0].includes('tolerance') &&
        remedy[0].includes('bodice_depth.png') && !existsSync(out),
      `canonical rig exit ${red.status}; output exists ${existsSync(out)}; ${remedy[0]?.trim() ?? 'no contour/body-turn remedy'}`,
      'The actual default-propose contour and applied scalar sheet reach rigc; the original A39 still refuses, the diagnostic identifies its measured key and triangle, and --out receives nothing.',
    );

    const digest = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
    const control = (config: string, name: string) => {
      const input = readRigInputs(config, f.parts);
      const built = buildRig(input.cfg, input.parts, input.images);
      const home = join(dir, name);
      mkdirSync(join(home, 'images'), { recursive: true });
      const rig = rigJsonText(built.rig), motion = rigJsonText(built.motion);
      writeFileSync(join(home, 'rig.json'), rig);
      writeFileSync(join(home, 'motion.json'), motion);
      const images = built.images.map(([file, image]) => {
        const bytes = encodePngBytes(image);
        writeFileSync(join(home, 'images', file), bytes);
        return { file, pixels: pngPixelIdentity(bytes, file) };
      });
      // The manifest with one channel of one pixel of one image a level off: it must not be the frozen one (#1740).
      const [moved, original] = built.images[0];
      const off = { ...original, data: new Uint8ClampedArray(original.data) };
      off.data[0] ^= 1;
      const planted = images.map(row => row.file === moved ? { file: moved, pixels: pngPixelIdentity(encodePngBytes(off), moved) } : row);
      const gate = spawnRigc(suiteRigc(), ['build', '--rig', join(home, 'rig.json'), '--motion', join(home, 'motion.json'), '--profile', 'rig-play', '--out', join(home, 'build')]);
      return { gate, rig: digest(rig), motion: digest(motion), images: digest(JSON.stringify(images)), planted: digest(JSON.stringify(planted)), count: images.length, input, built };
    };
    const noTurn = control(f.noTurn, 'no-turn');
    say(
      'RG1307_NO_TURN_CONTOUR_BUILDS_GREEN_AND_PRESERVES_THE_STAGE_A_BYTES',
      noTurn.gate.status === 0 && noTurn.gate.out.includes('SKIP  A39_DEFORM_KEEPS_TRIANGLE_WINDING: no animation carries a deform timeline') &&
        !noTurn.gate.out.includes('RIG_CONTOUR_BODY_TURN_WINDING') &&
        noTurn.rig === CONTOUR_TURN_STAGE_A_HASHES.noTurn.rig && noTurn.motion === CONTOUR_TURN_STAGE_A_HASHES.noTurn.motion &&
        noTurn.images === CONTOUR_TURN_STAGE_A_HASHES.images && noTurn.planted !== CONTOUR_TURN_STAGE_A_HASHES.images && noTurn.count === 6,
      `actual rigc exit ${noTurn.gate.status}; no-turn rig ${noTurn.rig}; motion ${noTurn.motion}; ${noTurn.count} PNG pixel manifest ${noTurn.images}; one pixel off ${noTurn.planted}`,
      'The no-turn drawing is a positive build control with A39 correctly SKIP, and its synthetic Stage A rig/motion bytes and image pixels remain exact; no rendered-appearance claim is made.',
    );
    const lattice = control(f.lattice, 'lattice');
    say(
      'RG1308_LATTICE_BODY_TURN_BUILDS_GREEN_AND_PRESERVES_THE_STAGE_A_BYTES',
      lattice.gate.status === 0 && lattice.gate.out.includes('PASS  A39_DEFORM_KEEPS_TRIANGLE_WINDING') &&
        !lattice.gate.out.includes('RIG_CONTOUR_BODY_TURN_WINDING') &&
        lattice.rig === CONTOUR_TURN_STAGE_A_HASHES.lattice.rig && lattice.motion === CONTOUR_TURN_STAGE_A_HASHES.lattice.motion &&
        lattice.images === CONTOUR_TURN_STAGE_A_HASHES.images && lattice.planted !== CONTOUR_TURN_STAGE_A_HASHES.images && lattice.count === 6,
      `actual rigc exit ${lattice.gate.status}; lattice rig ${lattice.rig}; motion ${lattice.motion}; ${lattice.count} PNG pixel manifest ${lattice.images}; one pixel off ${lattice.planted}`,
      'The same synthetic source and depth recipe on its existing lattice path stays green at the actual gate and retains the Stage A baseline: rig and motion bytes, image pixels.',
    );

    const input = readRigInputs(f.config, f.parts);
    const built = buildRig(input.cfg, input.parts, input.images);
    const a39 = red.out.split('\n').filter(line => /^\s*FAIL\s+A39_DEFORM_KEEPS_TRIANGLE_WINDING:/.test(line));
    const words = contourBodyTurnRemedies(a39, input.cfg, built);
    const message = words[0] ?? '';
    say(
      'RG1309_THE_PURE_REMEDY_READS_THE_REAL_A39_KEY_AND_RECIPE_NOT_A_LOCAL_ANGLE_ORACLE',
      RIG_CONTOUR_BODY_TURN_WINDING === 'RIG_CONTOUR_BODY_TURN_WINDING' && a39.length === 1 && words.length === 1 &&
        message.includes(RIG_CONTOUR_BODY_TURN_WINDING) && message.includes('bodice') && message.includes('body_turn') &&
        message.includes('key 4') && message.includes('1.875') && message.includes('69') &&
        message.includes('81.467') && message.includes('-4.649') && /1 of 148|1\/148/.test(message) &&
        message.includes('meshes.bodice.contour.maxEdge') && message.includes('meshes.bodice.contour.margin') && message.includes('meshes.bodice.contour.tolerance') &&
        message.includes('bodice_depth.png') && /non.?monoton|not monotone|no single/i.test(message) && !message.includes('\n'),
      `actual core failure ${a39.length} line(s); helper ${words.length} line(s): ${message || 'absent'}`,
      'The helper annotates an actual core refusal and preserves its measured count, key, time, triangle and signed areas, with the authored recipe and sheet; no geometry or safety verdict is reimplemented.',
    );
    const measured = a39[0] ?? '';
    const unrelated = [
      [],
      [measured.replace('FAIL', 'PASS')],
      [measured.replace('A39_DEFORM_KEEPS_TRIANGLE_WINDING', 'A14_NO_FULL_FRAME_MESH')],
      [measured.replace('"body_turn"', '"turn"')],
      [measured.replace('"body_turn"', '"body_turn_extra"')],
      ['FAIL  A39_DEFORM_KEEPS_TRIANGLE_WINDING: no measured key or triangle'],
      [measured.replaceAll('bodice', 'missing_part')],
      [measured.replace('deform bodice/bodice', 'deform bodice/missing_attachment')],
      [measured.replace('"body_yaw_dial"', '"missing_slider"')],
      [measured.replace('key 4 (t=1.875s)', 'key 9 (t=1.875s)')],
      [measured.replace('key 4 (t=1.875s)', 'key 4 (t=1.5s)')],
    ];
    const other = unrelated.map(lines => contourBodyTurnRemedies(lines, input.cfg, built));
    say(
      'RG1310_OTHER_RULES_ANIMATIONS_PASSES_AND_UNRESOLVED_PARTS_GET_NO_CONTOUR_BODY_REMEDY',
      a39.length === 1 && other.every(lines => lines.length === 0),
      `empty/pass/other-rule/head-turn/other-animation/malformed/unknown-part/unknown-attachment/unknown-slider/key-index/key-time diagnostic counts ${other.map(lines => lines.length).join(',')}`,
      'The gate wording alone is not permission to diagnose an unrelated animation, part, rule or unmeasured failure.',
    );
    const noField = [
      contourBodyTurnRemedies(a39, noTurn.input.cfg, noTurn.built),
      contourBodyTurnRemedies(a39, lattice.input.cfg, lattice.built),
      contourBodyTurnRemedies(a39, input.cfg, { ...built, meshReport: built.meshReport.filter(row => row.part !== 'bodice') }),
    ];
    say(
      'RG1311_NO_TURN_LATTICE_AND_ABSENT_CONTOUR_REPORT_ARE_NOT_THIS_REMEDY',
      a39.length === 1 && noField.every(lines => lines.length === 0),
      `no body turn / lattice / no emitted contour report diagnostic counts ${noField.map(lines => lines.length).join(',')}`,
      'Even an authentic A39 line must resolve to this rig stage\'s actual contour body surface before this recipe-specific annotation is appropriate.',
    );
    const span = measured.replace('key 4 (t=1.875s): ', 'BETWEEN key 3 (t=1.40625s) and key 4 (t=1.875s), at t=1.640625s — 50.0% of the way from one to the other: ');
    const spanWords = contourBodyTurnRemedies([span, span], input.cfg, built);
    const repeated = contourBodyTurnRemedies([...a39, ...a39], input.cfg, built);
    const badSpan = contourBodyTurnRemedies([span.replace('key 3 (t=1.40625s)', 'key 3 (t=1.4s)')], input.cfg, built);
    say(
      'RG1312_KEY_AND_SPAN_FRAME_CONTEXT_IS_RETAINED_ONCE_AND_BAD_BOUNDING_TIME_IS_IGNORED',
      a39.length === 1 && repeated.length === 1 && repeated[0] === message && spanWords.length === 1 &&
        spanWords[0].includes('BETWEEN key 3 (t=1.40625s) and key 4 (t=1.875s), at t=1.640625s') &&
        spanWords[0].includes('triangle 69 [37,40,39] 81.467 -> -4.649px²') && badSpan.length === 0,
      `repeated key ${repeated.length}; planted syntax-only span ${spanWords.length}; wrong bounding key time ${badSpan.length}`,
      'The span is a parser control carrying the planted witness, not a measured interpolated-pose claim; both bounding key times must exist in the actual generated timeline.',
    );
    const unnamedSheet = contourBodyTurnRemedies(a39, input.cfg, { ...built, depthReferences: [] });
    say(
      'RG1313_AN_ABSENT_OPTIONAL_DEPTH_REFERENCE_NAMES_NO_INVENTED_SHEET',
      a39.length === 1 && unnamedSheet.length === 1 && unnamedSheet[0].includes('depth sheet') && !unnamedSheet[0].includes('bodice_depth.png'),
      `optional reference absent: ${unnamedSheet.length} annotation(s), declared sheet filename ${unnamedSheet[0]?.includes('bodice_depth.png') === true ? 'invented' : 'not invented'}`,
      'The measured contour refusal remains actionable without an optional depth filename; absence never invents a source name.',
    );
    const imported = JSON.parse(readFileSync(f.config, 'utf8')) as Record<string, unknown>;
    (imported.motion as Record<string, unknown>).animations_from = 'imported-body-turn.json';
    writeFileSync(join(dir, 'imported-body-turn.json'), JSON.stringify({ spec: 'rigc-motion/1', animations: { body_turn: built.motion.animations.body_turn } }));
    const importedConfig = join(dir, 'imported-config.json');
    writeFileSync(importedConfig, JSON.stringify(imported));
    const importedScratch = join(dir, 'imported-scratch');
    mkdirSync(importedScratch, { recursive: true });
    let importedGateCalls = 0;
    const plantedGate: RigcRunner = () => { importedGateCalls++; return { status: 1, out: measured }; };
    const importedOut = join(dir, 'imported-out');
    const importedError = refusals(() => rigStage({ config: importedConfig, parts: f.parts, out: importedOut }, plantedGate, importedScratch, () => {}));
    say(
      'RG1314_IMPORTED_BODY_TURN_KEEPS_THE_GATE_REFUSAL_WITHOUT_A_GENERATED_FIELD_REMEDY',
      a39.length === 1 && importedGateCalls === 1 && importedError?.problems.length === 1 &&
        importedError.problems[0].code === 'RIG_RIGC_GREEN' && importedError.problems[0].detail.includes('A39_DEFORM_KEEPS_TRIANGLE_WINDING') &&
        !importedError.problems[0].detail.includes(RIG_CONTOUR_BODY_TURN_WINDING) && !existsSync(importedOut),
      `injected refusal calls ${importedGateCalls}; ${codes(importedError)}; generated-field annotation ${importedError?.problems.some(problem => problem.detail.includes(RIG_CONTOUR_BODY_TURN_WINDING)) === true}; output exists ${existsSync(importedOut)}`,
      'This is a caller-ownership control using an injected real refusal string, not another core measurement: an imported body_turn is not the generated field the recipe annotation describes.',
    );
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** #1342: native cell support, original-sheet projection and compiled seam controls. */
export function runBoundaryDepthChecks(
  { buildRig, codes, refusals, resolveRigImport }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'refusals' | 'resolveRigImport'
  >,
  dir: string,
  say: (name: string, ok: boolean, detail: string) => void,
  compiled = true,
  gates = true,
): void {
  const checkedBoundaryDepthSamplers = (...args: Parameters<typeof boundaryDepthSamplers>) => {
    const result = boundaryDepthSamplers(...args);
    if (result.problems.length > 0) throw new PartsError(result.problems);
    return result.samplers;
  };
  const fixture = (authored: boolean, patch: boolean, group: 'head' | 'body' = 'body') => {
    const f = abuttingSurfaceFixture(group, authored), target = f.parts.parts[1], neighbour = f.parts.parts[0];
    // Align the generated grid with the existing authored four-pixel lattice,
    // including the four-pixel image padding. No geometry threshold changes.
    const turn = f.config.turn as TurnSpec;
    (group === 'body' ? turn.body! : turn).grid = [(target.w + 8) / 4 + 1, (target.h + 8) / 4 + 1];
    let band = target.name;
    if (patch) {
      band = 'band_mask';
      const declaration: Patch = { name: band, box: [target.x, target.y, target.x + target.w, target.y + 4], alpha: 'box', draw: 'back' };
      const made = cutPatch(declaration, block(64, 64), null);
      if (made === null) throw new Error('synthetic box patch unexpectedly empty');
      (f.config.assemble as Record<string, unknown>).patches = [declaration];
      (f.config.regions as Record<string, string>)[band] = group === 'body' ? 'chest' : 'head';
      f.parts.parts.unshift(made.record);
      f.images.set(band, made.image);
    }
    return { ...f, target, neighbour, band, turn, group: group === 'body' ? turn.body! : turn };
  };
  const declareBoundaryDepth = (f: ReturnType<typeof fixture>) => { f.group.boundaryDepths = { [f.target.name]: { neighbour: f.neighbour.name, band: f.band } }; };
  const sampler = (f: ReturnType<typeof fixture>) => checkedBoundaryDepthSamplers(f.group.boundaryDepths, f.parts.parts, f.images, f.group.roles!, 'config.turn.body');
  const fresh = () => { const f = fixture(false, true); declareBoundaryDepth(f); return f; };
  const f = fresh(), at = sampler(f).get(f.target.name)!;
  const x = f.target.x + f.target.w / 2, y = f.target.y;
  say('BD01_PATCH_SUPPORT_IS_CONTAINED_AND_REACHES_BOUNDARY', f.parts.parts[0].name === 'band_mask' && f.parts.parts[0].opaque_px === 128 && at(x, y) === 100 && at(x, y + 5) === 122,
    `actual cutPatch: band 32x4=128 opaque cells; boundary level ${at(x, y)}; outside band original level ${at(x, y + 5)}`);
  const whole = fixture(false, false); declareBoundaryDepth(whole);
  say('BD02_TARGET_ITSELF_IS_A_VALID_BAND', sampler(whole).get(whole.target.name)!(x, y + 10) === 100, 'nearest shared horizontal edge samples original neighbour level 100 across the whole target');
  // Two parallel edges are equally near [1.5,1.5]. The extended original
  // neighbour is [20,20,100]; bilinear levels at x=1,2 are 20,60: mean=40.
  const art = block(3, 3); for (let i = 0; i < 9; i++) art.data[i * 4 + 3] = 0;
  art.data[(1 * 3) * 4 + 3] = 255; art.data[(1 * 3 + 2) * 4 + 3] = 255;
  const sheet = block(3, 3); for (let v = 0; v < 3; v++) for (let u = 0; u < 3; u++) sheet.data.set([20 + 40 * u, 20 + 40 * u, 20 + 40 * u, 255], (v * 3 + u) * 4);
  const ref = f.neighbour.depth!, tieParts = [{ name: 'middle', x: 1, y: 1, w: 1, h: 1, depth: { ...ref, image: 'middle.png' } }, { name: 'sides', x: 0, y: 0, w: 3, h: 3, depth: { ...ref, image: 'sides.png' } }];
  const tieImages = new Map([['middle', block(1, 1)], ['sides', art], ['middle.png', block(1, 1)], ['sides.png', sheet]]);
  const tie = checkedBoundaryDepthSamplers({ middle: { neighbour: 'sides', band: 'middle' } }, tieParts, tieImages, { middle: 'surface', sides: 'surface' }, 'config.turn').get('middle')!(1.5, 1.5);
  say('BD03_EQUIDISTANT_DEPTHS_USE_ARITHMETIC_MEAN', tie === 40, `hand-computed (20+60)/2=40; actual ${tie}`);
  const mutation = (name: string, change: (f: ReturnType<typeof fresh>) => void, fragment: string) => {
    const p = fresh(); change(p);
    const error = refusals(() => sampler(p));
    say(name, error?.problems.some(p => p.code === 'RIG_TURN_BOUNDARY_DEPTH' && p.object.includes('boundaryDepths') && p.detail.includes(fragment)) === true, codes(error));
  };
  mutation('BD04_UNRESOLVED_TARGET_REFUSED', f => { f.group.boundaryDepths = { absent: { neighbour: f.neighbour.name, band: f.band } }; }, 'names no parts.json');
  mutation('BD05_MISMATCHED_NEIGHBOUR_REFUSED_BY_NAME', f => { f.group.boundaryDepths![f.target.name].neighbour = 'absent_neighbour'; }, 'absent_neighbour');
  mutation('BD06_UNRESOLVED_BAND_REFUSED', f => { f.group.boundaryDepths![f.target.name].band = 'absent_band'; }, 'absent_band');
  mutation('BD07_DIFFERENT_GROUP_OR_SELF_REFUSED', f => { delete f.group.roles![f.neighbour.name]; }, 'same turn group');
  mutation('BD08_NON_ABUTTING_REFUSED', f => { f.neighbour.y--; }, 'does not abut');
  mutation('BD09_OUTSIDE_BAND_REFUSED', f => { f.parts.parts[0].x--; }, 'outside target');
  mutation('BD10_EMPTY_BAND_REFUSED', f => { f.images.get(f.band)!.data.fill(0); }, 'empty or');
  mutation('BD11_NON_REACHING_BAND_REFUSED', f => { f.parts.parts[0].y++; }, 'does not reach');
  mutation('BD12_RECIPROCAL_DECLARATIONS_REFUSED', f => { f.group.boundaryDepths![f.neighbour.name] = { neighbour: f.target.name, band: f.neighbour.name }; }, 'cycle');
  mutation('BD13_COMMON_SCALE_REQUIRED', f => { f.neighbour.depth = { ...f.neighbour.depth!, zScale: 41 }; }, 'near and zScale');
  mutation('BD14_SELF_NEIGHBOUR_REFUSED', f => { f.group.boundaryDepths![f.target.name].neighbour = f.target.name; }, 'cycle');
  const malformed = (value: unknown) => {
    const f = fresh(); (f.group as unknown as Record<string, unknown>).boundaryDepths = value;
    return refusals(() => parseConfig(f.config));
  };
  say('BD15_MISSING_AND_MALFORMED_FIELDS_REFUSED', malformed({ bottomwear: { neighbour: 'topwear' } })?.problems.some(p => p.code === 'CONFIG_FIELD_PRESENT' && p.object.endsWith('.band')) === true &&
    malformed({ bottomwear: { neighbour: 3, band: 'band_mask' } })?.problems.some(p => p.code === 'CONFIG_FIELD_TYPE' && p.object.endsWith('.neighbour')) === true &&
    malformed({ bottomwear: { neighbour: 'absent', band: 'band_mask' } })?.problems.some(p => p.code === 'CONFIG_NAME_RESOLVES') === true,
    'required band, non-string neighbour and unresolved neighbour each refused by field and name');
  const third = { ...tieParts[0], name: 'third' }, triangle = [...tieParts, third];
  const cyclic: BoundaryDepths = { middle: { neighbour: 'sides', band: 'middle' }, sides: { neighbour: 'third', band: 'sides' }, third: { neighbour: 'middle', band: 'third' } };
  const cycle = refusals(() => checkedBoundaryDepthSamplers(cyclic, triangle, tieImages, { middle: 'surface', sides: 'surface', third: 'surface' }, 'config.turn'));
  say('BD16_LONG_CYCLES_REFUSED', cycle?.problems.some(p => p.code === 'RIG_TURN_BOUNDARY_DEPTH' && p.detail.includes('cycle')) === true, codes(cycle));
  const pixelsBefore = [...f.images].map(([n, p]) => [n, Buffer.from(p.data).toString('hex')]);
  sampler(f); sampler(f);
  say('BD17_INPUT_ART_AND_SHEETS_UNCHANGED', JSON.stringify(pixelsBefore) === JSON.stringify([...f.images].map(([n, p]) => [n, Buffer.from(p.data).toString('hex')])), 'original raster bytes unchanged; no sheet correction or anchor rewrite');
  const chainParts = [0, 1, 2].map(i => ({ ...tieParts[0], name: `chain${i}`, x: 0, y: i * 2, w: 2, h: 2, depth: { ...ref, image: `chain${i}.png` } }));
  const chainImages = new Map<string, Raster>();
  for (const [i, p] of chainParts.entries()) {
    chainImages.set(p.name, block(2, 2));
    const sheet = block(2, 2); for (let j = 0; j < 4; j++) sheet.data.set([40 + 40 * i, 40 + 40 * i, 40 + 40 * i, 255], j * 4);
    chainImages.set(p.depth.image, sheet);
  }
  const chainDeclarations: BoundaryDepths = { chain0: { neighbour: 'chain1', band: 'chain0' }, chain1: { neighbour: 'chain2', band: 'chain1' } };
  const chainRoles = { chain0: 'surface', chain1: 'surface', chain2: 'surface' };
  const forward = checkedBoundaryDepthSamplers(chainDeclarations, chainParts, chainImages, chainRoles, 'config.turn');
  const reverse = checkedBoundaryDepthSamplers(Object.fromEntries(Object.entries(chainDeclarations).reverse()), chainParts, chainImages, chainRoles, 'config.turn');
  say('BD22_DECLARATION_ORDER_USES_ORIGINAL_NEIGHBOUR', forward.get('chain0')!(1, 1) === 80 && forward.get('chain1')!(1, 3) === 120 && reverse.get('chain0')!(1, 1) === 80,
    'chain0 takes original chain1=80, not corrected chain1=120; reversed declarations give identical samples');
  mutation('BD23_OVERLAPPING_SURFACES_REFUSED', f => { f.neighbour.y++; }, 'does not abut');
  mutation('BD24_COMMON_POLARITY_REQUIRED', f => { f.neighbour.depth = { ...f.neighbour.depth!, near: 'black' }; }, 'near and zScale');
  // Each art/sheet operand in the boundary resolver must fail closed.
  for (const [suffix, remove] of [
    ['TARGET_ART', (f: ReturnType<typeof fresh>) => { f.images.delete(f.target.name); }],
    ['NEIGHBOUR_ART', (f: ReturnType<typeof fresh>) => { f.images.delete(f.neighbour.name); }],
    ['BAND_ART', (f: ReturnType<typeof fresh>) => { f.images.delete(f.band); }],
    ['TARGET_SHEET', (f: ReturnType<typeof fresh>) => { f.images.delete(f.target.depth!.image); }],
    ['NEIGHBOUR_SHEET', (f: ReturnType<typeof fresh>) => { f.images.delete(f.neighbour.depth!.image); }],
    ['TARGET_REFERENCE', (f: ReturnType<typeof fresh>) => { delete f.target.depth; }],
    ['NEIGHBOUR_REFERENCE', (f: ReturnType<typeof fresh>) => { delete f.neighbour.depth; }],
  ] as const) mutation(`BD25_MISSING_${suffix}_REFUSED`, remove, 'require resolved art and both original surface sheets');
  mutation('BD26_TARGET_REQUIRES_SURFACE_ROLE', f => { f.group.roles![f.target.name] = 'unit'; }, 'same turn group');
  const validDeclaration = { bottomwear: { neighbour: 'topwear', band: 'band_mask' } };
  const validConfig = malformed(validDeclaration);
  for (const [suffix, value, code, field] of [
    ['MAP_TYPE', null, 'CONFIG_FIELD_TYPE', '.boundaryDepths'],
    ['ENTRY_TYPE', { bottomwear: 7 }, 'CONFIG_FIELD_TYPE', '.bottomwear'],
    ['TARGET_NAME', { absent_target: validDeclaration.bottomwear }, 'CONFIG_NAME_RESOLVES', '.absent_target'],
    ['TARGET_ROLE', { band_mask: validDeclaration.bottomwear }, 'CONFIG_FIELD_TYPE', '.band_mask'],
    ['MISSING_NEIGHBOUR', { bottomwear: { band: 'band_mask' } }, 'CONFIG_FIELD_PRESENT', '.neighbour'],
    ['MISSING_BAND', { bottomwear: { neighbour: 'topwear' } }, 'CONFIG_FIELD_PRESENT', '.band'],
    ['EMPTY_NAME', { bottomwear: { neighbour: '', band: 'band_mask' } }, 'CONFIG_FIELD_TYPE', '.neighbour'],
    ['BAND_TYPE', { bottomwear: { neighbour: 'topwear', band: 7 } }, 'CONFIG_FIELD_TYPE', '.band'],
    ['BAND_NAME', { bottomwear: { neighbour: 'topwear', band: 'absent_band' } }, 'CONFIG_NAME_RESOLVES', '.band'],
    ['NEIGHBOUR_ROLE', { bottomwear: { neighbour: 'band_mask', band: 'band_mask' } }, 'CONFIG_FIELD_TYPE', '.neighbour'],
    ['SELF_NEIGHBOUR', { bottomwear: { neighbour: 'bottomwear', band: 'band_mask' } }, 'CONFIG_FIELD_TYPE', '.neighbour'],
    ['UNKNOWN_FIELD', { bottomwear: { ...validDeclaration.bottomwear, extra: true } }, 'CONFIG_KEY_KNOWN', '.extra'],
  ] as const) {
    const error = malformed(value);
    say(`BD27_CONFIG_${suffix}_REFUSED`, validConfig === null && error?.problems.some(p => p.code === code && p.object.endsWith(field)) === true,
      `valid declaration: ${codes(validConfig)}; planted ${suffix}: ${codes(error)}`);
  }
  // The generated-grid refusal lives after scalar resolution, so exercise the
  // real turn producer with and without its existing emitted support metadata.
  const gridFixture = fresh(), gridConfig = parseConfig(gridFixture.config);
  const gridBuilt = buildRig(gridConfig, gridFixture.parts, gridFixture.images);
  const gridOptions: Depth25DTurnOptions = {
    turn: gridFixture.turn, parts: gridFixture.parts.parts, images: gridFixture.images,
    regions: gridConfig.regions, stills: {}, boneLandmarks: new Map(), hasAlternateFaceSet: false,
    surfaceMeshes: [], neighbourMeshes: turnNeighbourMeshes(gridConfig, gridBuilt.rig, gridFixture.parts, new Map(gridBuilt.images)),
  };
  const gridControl = (options: Depth25DTurnOptions) => refusals(() => buildDepth25DTurn(structuredClone(gridBuilt.rig), { animations: {} }, options));
  const gridPresent = gridControl(gridOptions), gridMissing = gridControl({ ...gridOptions, neighbourMeshes: [] });
  say('BD28_GENERATED_GRID_SUPPORT_PRESENT_GREEN_MISSING_REFUSED', gridPresent === null && gridMissing?.problems.some(p =>
    p.code === 'RIG_TURN_BOUNDARY_DEPTH' && p.object === 'config.turn.body.boundaryDepths.bottomwear' &&
    p.detail === 'has no resolved grid sampling topology; supply the generated grid support') === true,
    `resolved support: ${codes(gridPresent)}; missing support: ${codes(gridMissing)}`);
  const headFixture = fixture(false, false, 'head'), bodyFixture = fixture(false, false);
  declareBoundaryDepth(headFixture); declareBoundaryDepth(bodyFixture);
  const combinedParts = { ...bodyFixture.parts, parts: [...headFixture.parts.parts, ...bodyFixture.parts.parts] };
  const combinedImages = new Map([...headFixture.images, ...bodyFixture.images]);
  const combinedConfig = { ...bodyFixture.config,
    assemble: { ...(bodyFixture.config.assemble as Record<string, unknown>), plan: combinedParts.parts.map(p => [p.name, ...p.from.split(':')]) },
    regions: { ...(headFixture.config.regions as Record<string, string>), ...(bodyFixture.config.regions as Record<string, string>) },
    turn: { ...headFixture.turn, body: bodyFixture.turn.body },
  };
  const combinedPositive = refusals(() => buildRig(parseConfig(combinedConfig), combinedParts, combinedImages));
  const combinedBroken = structuredClone(combinedConfig);
  combinedBroken.turn.boundaryDepths![headFixture.target.name].band = headFixture.neighbour.name;
  combinedBroken.turn.body!.boundaryDepths![bodyFixture.target.name].band = bodyFixture.neighbour.name;
  const bothGroups = refusals(() => buildRig(parseConfig(combinedBroken), combinedParts, combinedImages));
  const bothObjects = ['config.turn.boundaryDepths.hair_front', 'config.turn.body.boundaryDepths.bottomwear'];
  say('BD29_HEAD_AND_BODY_ERRORS_SHARE_ONE_REFUSAL', combinedPositive === null && bothGroups?.problems.length === 2 &&
    bothObjects.every(object => bothGroups.problems.some(p => p.code === 'RIG_TURN_BOUNDARY_DEPTH' && p.object === object && p.detail.includes('has support outside target'))),
    JSON.stringify({ positive: codes(combinedPositive), problems: bothGroups?.problems }));
  const sameGroupFixture = sleeveSurfaceFixture(false), sameTurn = sameGroupFixture.config.turn as TurnSpec;
  sameTurn.body!.boundaryDepths = { topwear: { neighbour: 'sleeve', band: 'topwear' }, bottomwear: { neighbour: 'sleeve', band: 'bottomwear' } };
  const samePositive = refusals(() => buildRig(parseConfig(sameGroupFixture.config), sameGroupFixture.parts, sameGroupFixture.images));
  const sameBroken = structuredClone(sameGroupFixture.config), sameBrokenTurn = sameBroken.turn as TurnSpec;
  sameBrokenTurn.body!.boundaryDepths!.topwear.band = 'sleeve';
  sameBrokenTurn.body!.boundaryDepths!.bottomwear.band = 'sleeve';
  const sameGroup = refusals(() => buildRig(parseConfig(sameBroken), sameGroupFixture.parts, sameGroupFixture.images));
  say('BD30_SAME_GROUP_DECLARATIONS_COLLECT_INDEPENDENT_ERRORS', samePositive === null && sameGroup?.problems.length === 2 &&
    ['topwear', 'bottomwear'].every(part => sameGroup.problems.some(p => p.code === 'RIG_TURN_BOUNDARY_DEPTH' && p.object === `config.turn.body.boundaryDepths.${part}` && p.detail.includes('has support outside target'))),
    JSON.stringify({ positive: codes(samePositive), problems: sameGroup?.problems }));
  const independent = fresh(); independent.neighbour.y--; independent.parts.parts[0].x--;
  const independentProblems = boundaryDepthSamplers(independent.group.boundaryDepths, independent.parts.parts, independent.images, independent.group.roles!, 'config.turn.body');
  say('BD31_ABUTMENT_AND_BAND_CHECKS_ARE_INDEPENDENT', independentProblems.problems.length === 2 && independentProblems.samplers.size === 0 &&
    independentProblems.problems.some(p => p.detail.includes('does not abut')) && independentProblems.problems.some(p => p.detail.includes('has support outside target')),
    JSON.stringify(independentProblems.problems));
  const unresolved = fresh(); unresolved.group.boundaryDepths = {
    [unresolved.target.name]: { neighbour: 'missing_neighbour', band: 'missing_band' },
    [unresolved.neighbour.name]: { neighbour: unresolved.target.name, band: 'other_missing_band' },
  };
  const names = boundaryDepthSamplers(unresolved.group.boundaryDepths, unresolved.parts.parts, unresolved.images, unresolved.group.roles!, 'config.turn.body');
  say('BD32_UNRESOLVED_NAMES_DO_NOT_HIDE_OTHER_DECLARATIONS', names.problems.length === 3 && names.samplers.size === 0 &&
    ['missing_neighbour', 'missing_band', 'other_missing_band'].every(name => names.problems.some(p => p.detail.includes(`"${name}" names no parts.json part`))),
    JSON.stringify(names.problems));
  for (const defect of ['outside', 'non-abutting'] as const) {
    const cyclicFixture = fresh();
    cyclicFixture.group.boundaryDepths![cyclicFixture.neighbour.name] = { neighbour: cyclicFixture.target.name, band: cyclicFixture.neighbour.name };
    if (defect === 'outside') cyclicFixture.parts.parts[0].x--;
    else cyclicFixture.neighbour.y--;
    const combined = boundaryDepthSamplers(cyclicFixture.group.boundaryDepths, cyclicFixture.parts.parts, cyclicFixture.images, cyclicFixture.group.roles!, 'config.turn.body');
    const targetObject = `config.turn.body.boundaryDepths.${cyclicFixture.target.name}`;
    say(`BD33_CYCLE_DOES_NOT_HIDE_${defect === 'outside' ? 'OUTSIDE_BAND' : 'NON_ABUTMENT'}`, combined.samplers.size === 0 &&
      combined.problems.filter(p => p.detail.includes('cycle reaches')).length === 2 && combined.problems.some(p => p.object === targetObject &&
        p.detail.includes(defect === 'outside' ? 'has support outside target' : 'does not abut')),
      JSON.stringify(combined.problems));
  }
  const reachPositive = fresh(), reachNegative = fresh();
  reachNegative.parts.parts[0].x--; reachNegative.parts.parts[0].y++;
  const reachControl = (f: ReturnType<typeof fresh>) => boundaryDepthSamplers(f.group.boundaryDepths, f.parts.parts, f.images, f.group.roles!, 'config.turn.body');
  const reaches = reachControl(reachPositive), misses = reachControl(reachNegative);
  say('BD34_OUTSIDE_BAND_DOES_NOT_HIDE_NON_REACHING_WITH_KNOWN_EDGE', reaches.problems.length === 0 && reaches.samplers.size === 1 &&
    misses.samplers.size === 0 && misses.problems.length === 2 && misses.problems.some(p => p.detail.includes('has support outside target')) &&
    misses.problems.some(p => p.detail.includes('empty or does not reach')) && !misses.problems.some(p => p.detail.includes('does not abut')),
    JSON.stringify({ positive: reaches.problems, negative: misses.problems }));
  if (!compiled) return;
  const compileBuilt = (built: ReturnType<typeof buildRig>, label: string) => {
    const home = join(dir, label); mkdirSync(join(home, 'images'), { recursive: true });
    for (const [name, image] of built.images) writePng(join(home, 'images', name), image);
    for (const [name, text] of rigOutputTexts(built, null)) writeFileSync(join(home, name), text);
    return compileBoundaryRig({ rigPath: join(home, 'rig.json'), motionPath: join(home, 'motion.json'), outDir: join(home, 'sdk') });
  };
  for (const group of ['body', 'head'] as const) for (const authored of [false, true]) for (const patch of [false, true]) {
    const f = fixture(authored, patch, group), label = `${group}-${authored ? 'authored' : 'grid'}-${patch ? 'patch' : 'whole'}`;
    const before = buildRig(parseConfig(f.config), f.parts, f.images), base = compileBuilt(before, `${label}-base`);
    f.group.boundaryDepths = {};
    const empty = compileBuilt(buildRig(parseConfig(f.config), f.parts, f.images), `${label}-empty`);
    say(`BD18_${label.toUpperCase().replaceAll('-', '_')}_NO_DECLARATION_BYTES`, base.skeletonText === empty.skeletonText && base.atlasText === empty.atlasText, 'paired compiled absent/empty declarations: identical skeleton and atlas bytes');
    declareBoundaryDepth(f);
    const built = buildRig(parseConfig(f.config), f.parts, f.images), corrected = compileBuilt(built, label);
    const doc = readBoundaryModel(boundaryModelDocument(corrected.model, corrected.skeletonText, corrected.atlasText));
    const baseDoc = readBoundaryModel(boundaryModelDocument(base.model, base.skeletonText, base.atlasText));
    const animName = group === 'body' ? 'body_turn' : 'turn';
    const duration = (built.motion.animations[animName] as { duration: number }).duration;
    const rest = boundarySetup(doc), poses = boundaryAnimation(doc, animName, [duration]);
    const restMeshes: MeshRest[] = rest.drawn.filter(p => p.kind === 'mesh').map(p => ({ slot: p.slot, attachment: p.attachment, vertices: p.vertices, triangles: p.triangles }));
    const frames = poses.map((p, index) => ({ index, attachments: p.drawn }));
    const stretchProblems: Problem[] = [];
    const stretch = boundaryStretchLine({ meshes: restMeshes, frames, viewport: null, setupBones: null, frameBones: [], times: [] }, 'synthetic turn extremes', stretchProblems);
    const baselineRest = boundarySetup(baseDoc), baselinePoses = boundaryAnimation(baseDoc, animName, [duration]);
    const baselineStretch = boundaryStretchLine({ meshes: baselineRest.drawn.filter(p => p.kind === 'mesh'), frames: baselinePoses.map((p, index) => ({ index, attachments: p.drawn })), viewport: null, setupBones: null, frameBones: [], times: [] }, 'synthetic baseline', []);
    let folded = 0, flat = 0;
    for (const mesh of restMeshes) for (const pose of poses) {
      const moved = pose.drawn.find(p => p.slot === mesh.slot)!;
      const area = (v: readonly number[], i: number) => { const [a, b, c] = mesh.triangles.slice(i, i + 3).map(vx => vx * 2); return (v[b] - v[a]) * (v[c + 1] - v[a + 1]) - (v[b + 1] - v[a + 1]) * (v[c] - v[a]); };
      for (let i = 0; i < mesh.triangles.length; i += 3) { const a = area(moved.vertices, i); if (a * area(mesh.vertices, i) < 0) folded++; if (a === 0) flat++; }
    }
    const quantum = f.target.depth!.zScale / 255 * Math.abs(Math.sin(15 * Math.PI / 180));
    const seamJumps = (rest: ReturnType<typeof boundarySetup>, poses: ReturnType<typeof boundaryAnimation>) => poses.map(pose => {
      const edge = (part: string) => {
        const r = rest.drawn.find(p => p.slot === part)!, posed = pose.drawn.find(p => p.slot === part)!;
        return r.vertices.flatMap((_, i) => i % 2 === 0 && Math.abs(r.vertices[i + 1] - (64 - f.target.y)) < quantum ? [{ x: r.vertices[i], dx: posed.vertices[i] - r.vertices[i] }] : []);
      };
      const a = edge(f.target.name), b = edge(f.neighbour.name);
      const pairs = a.flatMap(v => b.filter(w => Math.abs(v.x - w.x) < quantum).map(w => Math.abs(v.dx - w.dx)));
      return { samples: pairs.length, max: Math.max(...pairs) };
    });
    const jumps = seamJumps(rest, poses), mismatched = seamJumps(baselineRest, baselinePoses);
    const innerMeshes = patch ? restMeshes.filter(m => m.slot === f.target.name).map(m => ({ ...m, triangles: m.triangles.filter((_, i) => {
      const start = i - i % 3, ys = m.triangles.slice(start, start + 3).map(v => m.vertices[2 * v + 1]);
      const innerY = 64 - f.target.y - 4;
      return Math.min(...ys) < innerY && Math.max(...ys) >= innerY;
    }) })) : [];
    const innerCellStretch = innerMeshes.length === 0 ? [] : stretchFigures(innerMeshes, frames).map(m => ({ slot: m.slot, triangles: m.triangles, max: m.max?.ratio ?? null, min: m.min?.ratio ?? null }));
    say(`BD21_${label.toUpperCase().replaceAll('-', '_')}_MISMATCHED_DEPTH_NEGATIVE`, mismatched.every(j => j.samples > 0 && j.max > quantum), JSON.stringify({ mismatched, oneLevelTravel: quantum }));
    say(`BD19_${label.toUpperCase().replaceAll('-', '_')}_COMPILED_SEAM_AND_STRETCH`, jumps.every(j => j.samples > 0 && j.max <= quantum) && stretch.status === 'PASS' && folded === 0 && flat === 0,
      JSON.stringify({ jumps, oneLevelTravel: quantum, baselineStretch, stretch, innerCellStretch, folded, flat }));
    if (!gates || group !== 'body' || !patch) continue;
    // The real gate retains its existing A39/A40 checks and all other rows.
    const home = join(dir, label);
    const gate = spawnSync(process.execPath, [fileURLToPath(resolveRigImport('@rig-c/core/cli')), 'build', '--rig', join(home, 'rig.json'), '--motion', join(home, 'motion.json'), '--out', join(home, 'built'), '--profile', 'rig-play'], { encoding: 'utf8', maxBuffer: 1 << 24 });
    writeFileSync(join(home, 'gate.log'), gate.stdout + gate.stderr);
    const singleDialSkip = built.rig.invariants?.deformSliderCombinations === undefined &&
      gate.stdout.includes('SKIP  A53_DECLARED_SLIDER_COMBINATIONS_KEEP_WINDING: rig declares no invariants.deformSliderCombinations');
    say(`BD20_${label.toUpperCase().replaceAll('-', '_')}_EXISTING_GATE`, gate.status === 0 && singleDialSkip, `exit ${gate.status}; ${(gate.stdout + gate.stderr).replace(/\s+/g, ' ').trim()}`);
  }
}

/** Issue #1578: the stock gate and its staged topology on each side of the falloff change. */
function runContourFalloffTurnRigCases(
  say: FixtureCaseReporter,
  { refusals, spawnRigc, suiteRigc, temp }: Pick<RigSuiteDependencies,
    | 'refusals' | 'spawnRigc' | 'suiteRigc' | 'temp'
  >,
): void {
  const dir = temp('contour-falloff-turn');
  try {
    const runner = rigcRunnerAt(suiteRigc(), spawnRigc);
    const run = (name: string, parts: string, config: string) => {
      const out = join(dir, name);
      const scratch = join(dir, `${name}-scratch`);
      const calls: Array<{
        status: number; out: string; mesh: MeshAttachment; times: number[]; model: string | null;
        peakBodyDepth: number; unitDepth: number | undefined;
      }> = [];
      const error = refusals(() => rigStage({ parts, config, out }, (args) => {
        const rig = JSON.parse(readFileSync(join(scratch, 'rig.json'), 'utf8')) as RigSpec;
        const motion = JSON.parse(readFileSync(join(scratch, 'motion.json'), 'utf8')) as MotionSpec;
        const body = motion.animations.body_turn as {
          deform?: Array<{ slot: string; keys: Array<{ t: number; vertices?: number[] }> }>;
          tracks?: Array<{ group?: string; keys: Array<{ derive?: { depth?: Record<string, number> } }> }>;
        } | undefined;
        const keys = body?.deform?.find(d => d.slot === 'topwear')?.keys ?? [];
        const offsets = keys[4]?.vertices ?? [];
        let peakBodyTravel = 0;
        for (let i = 0; i < offsets.length; i += 2) peakBodyTravel = Math.max(peakBodyTravel, Math.hypot(offsets[i], offsets[i + 1]));
        const peakBodyDepth = peakBodyTravel / Math.sin(Math.PI / 12);
        const unitDepth = body?.tracks?.find(track => track.group === 'body_turn_units')?.keys[4]?.derive?.depth?.tab_bone;
        const call = runner(args);
        const modelPath = join(scratch, 'build', RIGC_MODEL_DOCUMENT);
        const model = call.status === 0 && existsSync(modelPath) ? readFileSync(modelPath, 'utf8') : null;
        calls.push({ ...call, mesh: rig.skins.default.topwear.topwear as MeshAttachment, times: keys.map(key => key.t), model, peakBodyDepth, unitDepth });
        return call;
      }, scratch, () => {}));
      return { count: calls.length, gate: calls[0], error, emitted: existsSync(out) };
    };
    const windingFailure = (out: string): string => out.split('\n').find(line =>
      /^\s*FAIL\s+A39_DEFORM_KEEPS_TRIANGLE_WINDING: animation "body_turn" .*deform topwear\/topwear key 4 \(t=1\.875s\)/.test(line),
    )?.trim() ?? '';
    const shape = ({ hull, uvs, triangles }: MeshAttachment): string => JSON.stringify({ hull, uvs, triangles });
    const minimumArea = (model: string, time: number): number => {
      const doc = readBoundaryModel(model);
      const rest = boundarySetup(doc).drawn.find(d => d.slot === 'topwear' && d.kind === 'mesh');
      const posed = boundaryAnimation(doc, 'body_turn', [time], {}, 'setup').at(-1)?.drawn.find(d => d.slot === 'topwear' && d.kind === 'mesh');
      if (rest === undefined || posed === undefined || rest.triangles.length === 0 || !isDeepStrictEqual(rest.triangles, posed.triangles)) return NaN;
      const area = (v: readonly number[], a: number, b: number, c: number): number => (
        (v[2 * b] - v[2 * a]) * (v[2 * c + 1] - v[2 * a + 1]) - (v[2 * c] - v[2 * a]) * (v[2 * b + 1] - v[2 * a + 1])
      ) / 2;
      let min = Infinity;
      for (let i = 0; i < rest.triangles.length; i += 3) {
        const [a, b, c] = rest.triangles.slice(i, i + 3);
        min = Math.min(min, Math.sign(area(rest.vertices, a, b, c)) * area(posed.vertices, a, b, c));
      }
      return min;
    };

    const fixtures = ([250, 400] as const).map(depthScale => ({
      depthScale, f: writeContourFalloffTurnFixture(join(dir, `scale-${depthScale}`), depthScale),
    }));
    let referenceTopology: string | undefined;
    for (const { depthScale, f } of fixtures) {
      const red = run(`linear-${depthScale}`, f.parts, f.config('linear'));
      const green = run(`default-${depthScale}`, f.parts, f.config('default'));
      const witness = windingFailure(red.gate?.out ?? '');
      const redArea = Number(/triangle \d+ \[[\d,]+\] [0-9.]+ -> (-[0-9.]+)px²/.exec(witness)?.[1]);
      const g = green.gate;
      const topology = g === undefined ? undefined : shape(g.mesh);
      referenceTopology ??= topology;
      const sameTopology = red.gate !== undefined && g !== undefined &&
        g.mesh.triangles.length === 70 * 3 && topology === shape(red.gate.mesh) && topology === referenceTopology;
      const sameKeys = red.gate !== undefined && g !== undefined && g.times[4] === 1.875 && isDeepStrictEqual(g.times, red.gate.times);
      const area = g?.model === undefined || g.model === null || !sameKeys ? NaN : minimumArea(g.model, g.times[4]);
      // The authored planes quantize to body/plateau levels 10/85 or 16/97.
      const [medianLevel, plateauLevel, unitZ] = depthScale === 250 ? [10, 85, 30] : [16, 97, 48];
      const zRef = pyRound(medianLevel * 250 / 255, 4);
      const expectedPeak = plateauLevel * 250 / 255 - zRef;
      const expectedUnit = pyRound(unitZ - zRef, 4);
      const placed = [red.gate, g].every(gate => gate !== undefined &&
        Math.abs(gate.peakBodyDepth - expectedPeak) < 1e-4 && gate.unitDepth === expectedUnit);
      say(
        `RG1578_LINEAR_REFUSES_AND_DEFAULT_PASSES_A39_ON_THE_SAME_CONTOUR_${depthScale}`,
        red.count === 1 && red.gate?.status === 1 && red.error?.problems.length === 1 && red.error.problems[0].code === 'RIG_RIGC_GREEN' &&
          witness.includes('4 of 70 triangle(s) reverse winding') && redArea < 0 && !red.emitted &&
          green.count === 1 && g?.status === 0 && green.error === null && green.emitted &&
          /^\s*PASS\s+A39_DEFORM_KEEPS_TRIANGLE_WINDING\s*$/m.test(g.out) && sameTopology && sameKeys && placed &&
          Number.isFinite(area) && area > 0,
        `depth placement scale ${depthScale}, pivot 0; generated surface/unit depth ${g?.peakBodyDepth}/${g?.unitDepth}px; linear exit ${red.gate?.status}, output ${red.emitted}, witness area ${redArea}px²; default exit ${g?.status}, output ${green.emitted}, minimum area ${area}px² at t=1.875s; shared topology ${sameTopology}, same keys ${sameKeys}`,
        'A39 measures the body slider at both depth placements. Generated surface offsets and the independent unit track verify the placements on the shared contour topology.',
      );
    }
    const { f: widePlacement } = fixtures[1];
    const doubled = run('doubled', widePlacement.parts, widePlacement.config('doubled'));
    const overlap = doubled.error?.problems[0];
    say(
      'RG1578_DOUBLED_CONTOUR_SUPPORT_REFUSES_UPSTREAM_WITH_NOMINAL_WEIGHTS',
      doubled.count === 0 && !doubled.emitted && doubled.error?.problems.length === 1 && overlap?.code === 'RIG_CONTOUR_REGIONS_OVERLAP' &&
        overlap.object === 'config.meshes.topwear.contour.regions' &&
        overlap.detail.includes('takes weight 0.25 from region "collar" and 1 from region "seam"'),
      `Core calls ${doubled.count}; output ${doubled.emitted}; ${overlap === undefined ? 'no refusal' : problemLine(overlap)}`,
      'The original band ends before the seam witness. Doubling it conflicts at a generated vertex and reports the original shares before easing.',
    );
    const stronger = writeContourFalloffTurnFixture(join(dir, 'stronger'), 400, true);
    const strong = run('stronger-default', stronger.parts, stronger.config('default'));
    const strongWitness = windingFailure(strong.gate?.out ?? '');
    say(
      'RG1578_A_STRONGER_GENERATED_FOLD_STILL_REFUSES_WITH_DEFAULT_FALLOFF',
      strong.count === 1 && strong.gate?.status === 1 && strong.error?.problems.length === 1 && strong.error.problems[0].code === 'RIG_RIGC_GREEN' &&
        strongWitness.includes('reverse winding') && !strong.emitted,
      `Core exit ${strong.gate?.status}; output ${strong.emitted}; ${strongWitness.split('. The mesh')[0]}`,
      'An independently generated stronger scalar ramp on the eased contour still reverses visible triangles at the body key.',
    );
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Issues #1581 and #1582: generated tuples and coupled-band verdicts through the Parts rig stage. */
function runTurnWindingRigCases(
  say: FixtureCaseReporter,
  { refusals, resolveRigImport, spawnRigc, suiteRigc, temp }: Pick<RigSuiteDependencies,
    | 'refusals' | 'resolveRigImport' | 'spawnRigc' | 'suiteRigc' | 'temp'
  >,
): void {
  const dir = temp('turn-winding');
  try {
    const modelCli = join(dirname(fileURLToPath(resolveRigImport('@rig-c/core/package.json'))), 'cli_core.ts');
    const suppliers = [
      ['ROUND_TRIP', rigcRunnerAt(suiteRigc(), spawnRigc), 'validate (spine-core round trip +'],
      ['MODEL', rigcRunnerAt(modelCli, (bin, args) => spawnRigc(process.execPath, [bin, ...args])), 'validate (the model side over the document +'],
    ] as const;
    const fixtures = {
      shared: writeTurnWindingFixture(join(dir, 'shared'), 'shared'),
      stronger: writeTurnWindingFixture(join(dir, 'stronger'), 'shared'),
      separate: writeTurnWindingFixture(join(dir, 'separate'), 'separate'),
      'head-only': writeTurnWindingFixture(join(dir, 'head-only'), 'head-only'),
    };
    const strongerManifestPath = join(fixtures.stronger.parts, 'parts.json');
    const strongerManifest = readParts(strongerManifestPath);
    const exact = (got: string[], expected: string[]) => JSON.stringify([...got].sort()) === JSON.stringify([...expected].sort());
    if (!exact(strongerManifest.parts.map(p => p.name), ['topwear', 'face']) ||
      strongerManifest.parts.some(p => p.depth?.zScale !== 110)) {
      throw new Error('The stronger winding control requires topwear and face with zScale 110');
    }
    writeParts(strongerManifestPath, {
      ...strongerManifest,
      parts: strongerManifest.parts.map(p => ({ ...p, depth: { ...p.depth!, zScale: 165 } })),
    });
    const a39 = 'A39_DEFORM_KEEPS_TRIANGLE_WINDING';
    const a53 = 'A53_DECLARED_SLIDER_COMBINATIONS_KEEP_WINDING';
    const headDials = ['yaw', 'pitch'];
    const bodyDials = [...headDials, 'body_yaw_dial'];
    const headPairs = ['-15,-12', '-15,12', '15,-12', '15,12'];
    // Columns are head yaw, pitch, body yaw. The neutral axis stays in each pair.
    const bodyTuples = [
      '-15,-12,-15', '-15,-12,15', '-15,12,-15', '-15,12,15',
      '15,-12,-15', '15,-12,15', '15,12,-15', '15,12,15',
      '-15,-12,0', '-15,12,0', '15,-12,0', '15,12,0',
      '-15,0,-15', '-15,0,15', '15,0,-15', '15,0,15',
      '0,-12,-15', '0,-12,15', '0,12,-15', '0,12,15',
    ];
    type TurnInput = { slider: string; value: number };
    type BandDiagnostic = {
      region: string;
      vertices_adjusted: number;
      largest_share_change: number;
      triggering_tuples: TurnInput[][];
      outcome: 'adjusted' | 'fallback';
    };
    type ReportRow = { part: string; coupled_turn_bands?: BandDiagnostic[] };
    const reportFile = 'mesh_report.json';
    const readReport = (path: string): ReportRow[] => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as ReportRow[] : [];
    const diagnosticRows = (rows: ReportRow[]) => rows.filter(row => Object.hasOwn(row, 'coupled_turn_bands'));
    const tupleValue = (inputs: readonly TurnInput[], dials: string[]) => {
      const values = new Map(inputs.map(({ slider, value }) => [slider, value]));
      return inputs.length === dials.length && dials.every(dial => values.has(dial))
        ? dials.map(dial => values.get(dial)).join(',') : JSON.stringify(inputs);
    };
    const tupleValues = (rig: RigSpec, dials: string[]) => (rig.invariants?.deformSliderCombinations ?? [])
      .map(({ inputs }) => tupleValue(inputs, dials));
    const readDeformTargets = (motion: MotionSpec, animation: string) => {
      const anim = motion.animations[animation] as { deform?: Array<{ slot: string; attachment: string }> } | undefined;
      return anim?.deform?.map(({ slot, attachment }) => `${slot}/${attachment}`) ?? [];
    };

    for (const [supplier, core, heading] of suppliers) {
      for (const variant of ['shared', 'stronger', 'separate', 'head-only'] as const) {
        const label = `${supplier}-${variant}`;
        const scratch = join(dir, `${label}-scratch`), out = join(dir, label);
        const calls: Array<{ status: number; out: string; rig: RigSpec; motion: MotionSpec; report: ReportRow[] }> = [];
        const log: string[] = [];
        const error = refusals(() => rigStage({ ...fixtures[variant], out }, args => {
          const rig = JSON.parse(readFileSync(join(scratch, 'rig.json'), 'utf8')) as RigSpec;
          const motion = JSON.parse(readFileSync(join(scratch, 'motion.json'), 'utf8')) as MotionSpec;
          const report = readReport(join(scratch, reportFile));
          const call = core(args);
          calls.push({ ...call, rig, motion, report });
          return call;
        }, scratch, line => log.push(line)));
        const gate = calls[0];
        const lines = gate?.out.split('\n') ?? [];
        const measured = lines.flatMap(line => {
          const counts = line.match(/\bdeformSliderCombinationsMeasured=(\d+)\b.*\bdeformSliderCombinationsUnmeasured=(\d+)\b/);
          return counts === null ? [] : [`${counts[1]}/${counts[2]}`];
        });
        const rigFile = join(out, 'rig.json'), motionFile = join(out, 'motion.json');
        const a39Green = lines.filter(line => line === `  PASS  ${a39}`).length === 2;
        const a53Green = lines.filter(line => line === `  PASS  ${a53}`).length === 2;
        const correctSupplier = calls.length === 1 && gate.out.includes(heading);
        const stagedRows = diagnosticRows(gate?.report ?? []);
        const bands = stagedRows[0]?.coupled_turn_bands;
        const band = bands?.[0];
        const triggers = band?.triggering_tuples?.map(inputs => tupleValue(inputs, bodyDials)) ?? [];
        const namedBand = stagedRows.length === 1 && stagedRows[0].part === 'topwear' && bands?.length === 1 &&
          band?.region === 'collar' && triggers.length > 0 && triggers.every(value => bodyTuples.includes(value)) &&
          Number.isInteger(band.vertices_adjusted) && band.vertices_adjusted >= 0 &&
          Number.isFinite(band.largest_share_change) && band.largest_share_change >= 0 && band.largest_share_change <= 1;
        const headOnly = variant === 'head-only';
        const expected = headOnly ? headPairs : bodyTuples;
        const dials = headOnly ? headDials : bodyDials;
        const head = gate === undefined ? [] : readDeformTargets(gate.motion, 'turn');
        const pitch = gate === undefined ? [] : readDeformTargets(gate.motion, 'tilt');
        const body = gate === undefined ? [] : readDeformTargets(gate.motion, 'body_turn');
        const headTargets = variant === 'shared' || variant === 'stronger' ? ['face/face', 'topwear/topwear'] : ['face/face'];
        const stagedMembership = gate !== undefined && exact(tupleValues(gate.rig, dials), expected) &&
          exact(head, headTargets) && exact(pitch, headTargets) && exact(body, headOnly ? [] : ['topwear/topwear']);

        if (variant === 'stronger') {
          const failures = lines.filter(line => line.startsWith('  FAIL  ')).map(line => line.trim());
          const single = failures.find(line => line.startsWith(`FAIL  ${a39}:`) &&
            line.includes('deform topwear/topwear key ') && line.includes('reverse winding'));
          const combined = failures.find(line => line.startsWith(`FAIL  ${a53}:`) &&
            line.includes('"yaw"=-15 ("turn", t=0.000000s, key 0 at 0.000000s)') &&
            line.includes('"body_yaw_dial"=-15 ("body_turn", t=0.000000s, key 0 at 0.000000s)') &&
            line.includes('"pitch"=0 ("tilt", t=0.750000s, key 2 at 0.750000s)') &&
            /topwear\/topwear: [12] of 2 triangle\(s\) reverse winding/.test(line));
          const mesh = gate?.rig.skins.default.topwear.topwear as MeshAttachment | undefined;
          const collarShares = mesh?.weights.map(row => row.find(influence => influence.bone === 'collar')?.weight ?? 0);
          const problem = error?.problems[0];
          const fallbackLog = log.find(line => line.includes('topwear') && line.includes('collar') && /fallback|fall back|fell back/i.test(line));
          // The fallback line must carry its triggering tuples, so it explains Core's A53 line beside it.
          const tupleLines = (band?.triggering_tuples ?? []).map(tuple => `    mesh triggering tuple: ${tuple.map(({ slider, value }) => `${slider}=${value}`).join(', ')}`);
          const fallbackAt = fallbackLog === undefined ? -1 : log.indexOf(fallbackLog);
          const fallbackTuples = fallbackAt < 0 ? [] : log.slice(fallbackAt + 1, fallbackAt + 1 + tupleLines.length);
          const tuplesNamed = tupleLines.length > 0 && JSON.stringify(fallbackTuples) === JSON.stringify(tupleLines) &&
            tupleLines.includes('    mesh triggering tuple: yaw=-15, pitch=0, body_yaw_dial=-15');
          say(
            `RG1582_${supplier}_STRONGER_SHARED_CELL_FALLS_BACK_AND_REFUSES_BEFORE_EMISSION`,
            correctSupplier && gate.status === 1 && stagedMembership && single !== undefined && combined !== undefined &&
              failures.every(line => line.startsWith(`FAIL  ${a39}:`) || line.startsWith(`FAIL  ${a53}:`)) &&
              JSON.stringify(collarShares) === '[0.8,0.21543,0,0]' &&
              error?.problems.length === 1 && problem?.code === 'RIG_RIGC_GREEN' &&
              problem.detail.includes(single) && problem.detail.includes(combined) &&
              namedBand && band?.outcome === 'fallback' && fallbackLog !== undefined && tuplesNamed && !existsSync(out),
            `exit ${gate?.status}; collar shares ${collarShares}; output exists ${existsSync(out)}; staged band ${JSON.stringify(bands)}; ` +
              `fallback log ${fallbackLog ?? 'absent'}; fallback tuples ${JSON.stringify(fallbackTuples)}; ${single ?? 'no named A39 witness'}; ${combined ?? 'no named A53 witness'}`,
            'Both scalar placements rise from zScale 110 to 165. The restored collar shares still fold under individual and combined deforms, so the stock gate refuses before emission.',
          );
          continue;
        }

        const writtenRig = existsSync(rigFile) ? JSON.parse(readFileSync(rigFile, 'utf8')) as RigSpec : null;
        const tuples = writtenRig === null ? [] : tupleValues(writtenRig, dials);
        const report = readReport(join(out, reportFile));
        const emittedRows = diagnosticRows(report);
        const green = correctSupplier && gate.status === 0 && error === null && a39Green && a53Green &&
          measured.length === 2 && measured.every(count => count === `${expected.length}/0`) &&
          stagedMembership && exact(tuples, expected) && existsSync(motionFile) && report.some(row => row.part === 'topwear');
        const detail = `exit ${gate?.status}; A39 PASS twice ${a39Green}; A53 PASS twice ${a53Green}; measured/unmeasured ${measured.join(' and ')}; ` +
          `draw targets ${head}/${pitch}/${body}; tuples [${tuples.join('; ')}]` +
          (error === null ? '' : `; ${error.problems.map(p => p.detail).join(' | ')}`);
        if (variant === 'shared') {
          say(
            `RG1582_${supplier}_SHARED_EASED_CELL_ADJUSTED_AND_MEASURED`,
            green && namedBand && band?.outcome === 'adjusted' && band.vertices_adjusted > 0 && band.largest_share_change > 0 &&
              triggers.includes('-15,0,-15') && isDeepStrictEqual(stagedRows, emittedRows),
            `${detail}; staged band ${JSON.stringify(bands)}; emitted band ${JSON.stringify(emittedRows[0]?.coupled_turn_bands)}`,
            'The generated spacing-400 torso cell shares both yaw deforms. The collar adjustment records the yaw −15 pair at neutral pitch, and Core measures the exact tuple set before and after packing.',
          );
          continue;
        }
        say(
          `RG1581_${supplier}_${headOnly ? 'HEAD_ONLY_PAIRS' : 'SEPARATE_HEAD_BODY_TUPLES'}_MEASURED`,
          green && gate.report.some(row => row.part === 'topwear') && stagedRows.length === 0 && emittedRows.length === 0,
          `${detail}; coupled-band report rows staged/emitted ${stagedRows.length}/${emittedRows.length}`,
          'Each expected tuple is present in the generated and emitted spec and measured before and after packing. With no shared targets, the coupled-band diagnostic field is absent.',
        );
      }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export function runRigSuite(dependencies: RigSuiteDependencies): number {
  const { buildRig, codes, filesUnder, POSE_BAR, refusals, RIGC_PACKAGE, rigCfg, ROOT, runCli,
    spawnRigc, suiteRigc, temp, withRecords, writeRigFixture } = dependencies;
  section('rig: bones, lattice meshes, weights, regions and the idle');
  const { say, bad } = counter();
  { const dir = temp('boundary-depth'); try { runBoundaryDepthChecks(dependencies, dir, (name, ok, detail) => say(name, ok, detail, 'synthetic declared band projection; unchanged existing gates')); } finally { rmSync(dir, { recursive: true, force: true }); } }
  runContourBodyTurnRigCases(say, dependencies);
  runContourFalloffTurnRigCases(say, dependencies);
  runTurnWindingRigCases(say, dependencies);
  runTurnRollChecks((name, ok, detail) => say(name, ok, detail, 'report-only head roll; fixed public separation limit and analytic planted angles'));
  { const dir = temp('neck-draft-render'); try { runNeckDraftRenderChecks(dir, (name, ok, detail) => say(name, ok, detail, 'public source-first neck, mandatory Core gate and rendered extreme ROI')); } finally { rmSync(dir, { recursive: true, force: true }); } }
  runTurnUnitPrecedenceChecks((name, ok, detail) => say(name, ok, detail, 'public unit-depth precedence controls; no forced own-sheet fallback'));
  { const dir = temp('turn-surface'); try { runTurnSurfaceChecks(dir, (name, ok, detail) => say(name, ok, detail, 'weighted surface depth offsets on synthetic flat blocks')); } finally { rmSync(dir, { recursive: true, force: true }); } }
  { const dir = temp('turn-surface-stops'); try { runTurnSurfaceStopChecks(dir, (name, ok, detail) => say(name, ok, detail, 'declared stop aliases on public synthetic turn surfaces')); } finally { rmSync(dir, { recursive: true, force: true }); } }
  runTurnBlendChecks((name, ok, detail) => say(name, ok, detail, 'two scalar turn fields, independent analytic controls on a synthetic neck'));
  runTurnOverlapChecks((name, ok, detail) => say(name, ok, detail, 'source-alpha seam ownership on a synthetic blended neck, unchanged skin bindings'));
  runTurnBandOverlapChecks((name, ok, detail) => say(name, ok, detail, 'a declared collar band under covers keeps its blended field; undeclared mixing is still owned (#1543)'));
  runDepthSheetStillChecks((name, ok, detail) => say(name, ok, detail, 'actual source-row split and companion, independent synthetic ramp; no broad no-depth verdict'));
  { const dir = temp('depth-core'); try { runDepthSheetCoreChecks(dir, (name, ok, detail) => say(name, ok, detail, 'actual pinned Core generator, mandatory rig-play gate')); } finally { rmSync(dir, { recursive: true, force: true }); } }
  const r = buildRig(rigCfg(), rigParts(), rigImages());
  const cloth = r.rig.skins.default.cloth.cloth as MeshAttachment;
  const eye = r.rig.skins.default.eye.eye as RegionAttachment;
  const uvAt = (u: number, v: number): number => {
    for (let i = 0; i < cloth.uvs.length / 2; i++) if (cloth.uvs[2 * i] === u && cloth.uvs[2 * i + 1] === v) return i;
    return -1;
  };
  const vi = uvAt(RIG_EXPECT.weighed.uv[0], RIG_EXPECT.weighed.uv[1]);
  const got = vi < 0 ? [] : cloth.weights[vi];
  const sums = cloth.weights.map((ws) => pyRound(ws.reduce((a, w) => a + w.weight, 0), 5));
  const report = r.meshReport[0];
  say(
    'RG01_THE_FIXTURE_RIG_HAS_THE_COUNTS_AND_THE_WEIGHT_DERIVED_BY_HAND',
    cloth.uvs.length / 2 === RIG_EXPECT.vertices &&
      cloth.triangles.length / 3 === RIG_EXPECT.triangles &&
      cloth.hull === RIG_EXPECT.hull &&
      JSON.stringify(got) === JSON.stringify(RIG_EXPECT.weighed.weights) &&
      sums.every((x) => x === 1) &&
      eye.x === RIG_EXPECT.region.x &&
      eye.y === RIG_EXPECT.region.y &&
      report.art_coverage === 1 &&
      r.rig.bones.map((b) => b.name).join(',') === RIG_EXPECT.bones.join(','),
    `cloth: ${cloth.uvs.length / 2} vertices, ${cloth.triangles.length / 3} triangles, hull ${cloth.hull}, coverage ${report.art_coverage}; the vertex at uv ${RIG_EXPECT.weighed.uv.join(',')} -> ${JSON.stringify(got)}; every vertex's weights sum to 1: ${sums.every((x) => x === 1)}; eye offset ${eye.x},${eye.y}; bones ${r.rig.bones.map((b) => b.name).join(',')}`,
    'the positive control, every figure derived in fixtures/rig.ts: 3x2 cells make 12 vertices, 12 triangles and a 10-vertex outline; w = 1/(d+r)^2 at d = 0 and d = 8 with r = 8 is 1/64 : 1/256, i.e. 0.8 / 0.2',
  );

  const idle = r.motion.animations.idle;
  const byTarget = new Map(idle.tracks.map((t) => [`${t.bone ?? t.group}.${t.property}`, t]));
  const link0 = byTarget.get('hem0_ctl.rotate');
  const link1 = byTarget.get('hem1_ctl.rotate');
  const eyes = byTarget.get('eyes.scaley');
  // hem1 at phase 0 + 0.1 * 1: v(0) = 2 sin(-0.2 pi); its first handle is v(0) + v'(0) dt / 3 with dt = 0.5 and v' = 2 (2 pi / 4) cos(-0.2 pi).
  const v0 = 2 * Math.sin(-0.2 * Math.PI);
  const h0 = v0 + (2 * (Math.PI / 2) * Math.cos(-0.2 * Math.PI) * 0.5) / 3;
  const closes = link0 !== undefined && link0.keys[0].v[0] === link0.keys[link0.keys.length - 1].v[0];
  say(
    'RG02_THE_IDLE_IS_SINES_WITH_EXACT_TANGENTS_ON_THE_CONTROLS_AND_ONE_BLINK',
    link0 !== undefined &&
      link1 !== undefined &&
      link0.keys.length === RIG_EXPECT.keysPerLink &&
      link1.keys[0].v[0] === pyRound(v0, 4) &&
      link1.keys[0].curve !== undefined &&
      link1.keys[0].curve[1] === pyRound(h0, 4) &&
      link1.keys[0].curve[0] === pyRound(0.5 / 3, 6) &&
      link1.keys[link1.keys.length - 1].curve === undefined &&
      closes &&
      eyes !== undefined &&
      eyes.keys.map((k) => `${k.t}:${k.v[0]}${k.ease === undefined ? '' : `:${k.ease}`}`).join(' ') === '0:1 1:1:shut 1.07:0.12 1.154:0.12:open 1.314:1 4:1' &&
      JSON.stringify(r.motion.groups) === '{"eyes":["eye"],"brows":["eye"]}' &&
      r.controls.join(',') === 'hem0,hem1',
    `hem0_ctl: ${link0?.keys.length ?? 0} keys, first ${link0?.keys[0].v[0]}, last ${link0?.keys[link0.keys.length - 1].v[0]}; hem1_ctl first ${link1?.keys[0].v[0]} (by hand ${pyRound(v0, 4)}), handle ${link1?.keys[0].curve?.join(',')} (by hand ${pyRound(0.5 / 3, 6)},${pyRound(h0, 4)}); eyes ${eyes?.keys.map((k) => `${k.t}:${k.v[0]}`).join(' ')}; controls ${r.controls.join(',')}`,
    'a period of 4 s in a 4 s idle is 8 spans and 9 keys; the lag puts link 1 at phase 0.1; the handle is the Hermite tangent a third of a span out; the blink shuts in 0.07 s, holds 0.084 s (one 12 fps frame, 0.083333 s, rounded up to the third place — issue #32) and opens in 0.16 s',
  );

  const a = [rigJsonText(r.rig), rigJsonText(r.motion), rigJsonText(r.meshReport)];
  const again = buildRig(rigCfg(), rigParts(), rigImages());
  const b = [rigJsonText(again.rig), rigJsonText(again.motion), rigJsonText(again.meshReport)];
  const dir = temp('rig');
  try {
    const one = writeRigFixture(join(dir, 'one'));
    const two = writeRigFixture(join(dir, 'two'));
    const run1 = runCli(['rig', '--config', one.config, '--parts', one.parts, '--out', join(dir, 'one', 'out')]);
    const run2 = runCli(['rig', '--config', two.config, '--parts', two.parts, '--out', join(dir, 'two', 'out')]);
    const files1 = filesUnder(join(dir, 'one', 'out')).filter((f) => f !== RUN_STAMP_FILE);
    const files2 = filesUnder(join(dir, 'two', 'out')).filter((f) => f !== RUN_STAMP_FILE);
    const sameBytes = files1.length > 0 && files1.join() === files2.join() && files1.every((f) => readFileSync(join(dir, 'one', 'out', f)).equals(readFileSync(join(dir, 'two', 'out', f))));
    say(
      'RG03_TWO_BUILDS_WRITE_THE_SAME_BYTES',
      a.every((t, i) => t === b[i]) && sameBytes,
      `in memory: rig.json, motion.json and mesh_report.json ${a.every((t, i) => t === b[i]) ? 'identical' : 'DIFFERENT'} across two builds; on disk: ${files1.length} file(s) from two CLI runs into two directories, ${sameBytes ? 'byte-identical' : 'DIFFERENT'}`,
      'determinism is a contract: rig-c compares a second compile byte for byte (A18), and the spec it compiles has to hold still first',
    );

    // Issue #70: the build fixtures carry no mesh entry and no blink, so the
    // records there are held here, on the two rig fixtures that do — through
    // the loader, then the rig stage, against the same configs without them.
    const rigTexts = (cfg: CharacterConfig, parts: PartsFile, images: Map<string, Raster>): string[] => {
      const built = buildRig(cfg, parts, images);
      return [rigJsonText(built.rig), rigJsonText(built.motion), rigJsonText(built.meshReport)];
    };
    const rigRecords = withRecords(rigConfig());
    const lashRecords = withRecords(lashConfig());
    const rigPlant = withRecords(rigConfig()).cfg;
    ((rigPlant.motion as { tracks: Array<Record<string, unknown>> }).tracks[0]).lag = 0.2;
    const files3 = ['rig.json', 'motion.json', 'mesh_report.json'];
    const sameAs = (x: string[], y: string[]): string => (x.every((t, i) => t === y[i]) ? 'byte-identical' : `${files3.filter((_, i) => x[i] !== y[i]).join(', ')} DIFFER`);
    const plainRig = rigTexts(rigCfg(), rigParts(), rigImages());
    const recRig = rigTexts(parseConfig(rigRecords.cfg), rigParts(), rigImages());
    const plainLash = rigTexts(lashCfg(), lashParts(), lashImages());
    const recLash = rigTexts(parseConfig(lashRecords.cfg), lashParts(), lashImages());
    const plantRig = rigTexts(parseConfig(rigPlant), rigParts(), rigImages());
    const lashAt = lashRecords.at.filter((w) => !rigRecords.at.includes(w));
    say(
      'RG44_X_RECORDS_ON_A_MESH_ENTRY_THE_BLINK_AND_A_STILL_CUT_LEAVE_THE_RIG_BYTE_IDENTICAL_AND_ONE_LAG_DOES_NOT',
      rigRecords.at.some((w) => w.startsWith('meshes.')) &&
        rigRecords.at.includes('blink') &&
        lashAt.some((w) => w.startsWith('blink.still.')) &&
        sameAs(plainRig, recRig) === 'byte-identical' &&
        sameAs(plainLash, recLash) === 'byte-identical' &&
        plantRig[1] !== plainRig[1],
      `the rig fixture with records at ${rigRecords.at.join(', ')} -> rig.json, motion.json, mesh_report.json ${sameAs(plainRig, recRig)}; the blink-still fixture with records at ${lashAt.join(', ')} besides -> ${sameAs(plainLash, recLash)}; planted, the hem chain's lag 0.1 -> 0.2 besides -> ${sameAs(plainRig, plantRig)}`,
      'issue #70: BU08 holds the records to every file a build writes, but its fixtures have no mesh entry and no blink; a mesh entry, the blink and a still cut are objects the loader vouches for too, and the rig stage is the one that reads them',
    );

    const wroteAll = ['images/cloth.png', 'images/eye.png', 'mesh_report.json', 'motion.json', 'rig.json'].join() === files1.join();
    const gateLines = run1.out.split('\n').filter((l) => /assertions: \d+ measured \(\d+ passed, 0 failed\)/.test(l));
    say(
      'RG04_THE_RIG_COMMAND_WRITES_ONLY_AFTER_RIG_C_IS_GREEN_ON_IT',
      run1.status === 0 && run2.status === 0 && wroteAll && gateLines.length >= 2 && /rigc build --profile rig-play --pack --page-edges free --pack-shape polygon: exit 0/.test(run1.out) && !run1.out.includes('rigc validate'),
      `exit ${run1.status}; wrote ${files1.join(', ')}; ${gateLines.length} green rigc assertion line(s), e.g. "${gateLines[0]?.trim() ?? ''}"`,
      "CLAUDE.md: the rig stages write only after rig-c's round trip has passed — so the command builds the staged spec through rigc before --out sees a byte",
    );

    // The mutant is a spec the loader accepts and rigc refuses. It was an
    // empty brows list until issue #35 made the loader refuse that
    // (CONFIG_BLINK_GROUP_MEMBERS), a brows list naming "eye" twice until
    // issue #45 made the loader refuse that too (CONFIG_BLINK_GROUP_UNIQUE,
    // RG40), and a sine track on eye.scaley beside the blink's eyes group until
    // issue #49 made the loader refuse two tracks on one bone property
    // (CONFIG_BONE_PROPERTY_KEYED_ONCE, RG42). Now the config is the fixture's
    // own and the fault is in parts.json, which no config loader reads: the
    // cloth mesh's box is the whole 40x40 rig, and rigc's rig-play profile
    // refuses a mesh spanning the whole stage (A14_NO_FULL_FRAME_MESH). The
    // loader's acceptance and the absence of any rig-parts refusal are
    // asserted, so the day this repository learns the rule too, this control
    // says so instead of passing on its own line.
    const redParts = rigParts();
    redParts.parts[0] = { ...redParts.parts[0], x: 0, y: 0, w: RIG_CANVAS[0], h: RIG_CANVAS[1], opaque_px: RIG_CANVAS[0] * RIG_CANVAS[1] };
    const redImages = new Map(rigImages());
    redImages.set('cloth', block(RIG_CANVAS[0], RIG_CANVAS[1]));
    const redCfg = rigConfig();
    const redLoads = refusals(() => parseConfig(redCfg));
    const red = writeRigFixture(join(dir, 'red'), redCfg, redImages, redParts);
    const redRun = runCli(['rig', '--config', red.config, '--parts', red.parts, '--out', join(dir, 'red', 'out')]);
    const redFail = redRun.out.split('\n').filter((l) => /^ {2}FAIL {2}/.test(l));
    const fullFrame = `A14_NO_FULL_FRAME_MESH: mesh "cloth" spans the whole ${RIG_CANVAS[0]}x${RIG_CANVAS[1]} stage`;
    say(
      'RG05_A_SPEC_RIG_C_REFUSES_IS_REFUSED_AND_NOTHING_IS_WRITTEN',
      redLoads === null &&
        redRun.status === 1 &&
        redFail.length === 1 &&
        /^ {2}FAIL {2}RIG_RIGC_GREEN: rigc build --profile rig-play --pack --page-edges free/.test(redFail[0]) &&
        redFail[0].includes(fullFrame) &&
        !existsSync(join(dir, 'red', 'out')),
      `the fixture config (the loader: ${codes(redLoads)}) with parts.json placing cloth at 0,0 ${RIG_CANVAS[0]}x${RIG_CANVAS[1]} -> exit ${redRun.status}, ${redFail.length} FAIL line(s): ${(redFail[0] ?? '').trim().slice(0, 70)}… ${redFail[0]?.includes(fullFrame) === true ? fullFrame : 'no rigc line naming the full-frame mesh'}; --out exists: ${existsSync(join(dir, 'red', 'out'))}`,
      "the round trip is only a gate if a red one stops the write; rigc's own refusal is carried into the FAIL line so the reader sees what rigc said, and the mutant is one the loader and the rig stage let through, or the line would be theirs — a mesh's extent comes from parts.json, which the config loader never reads",
    );

    const rigPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string; version: string };
    const sha256Hex = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');
    const isoUtcMs = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
    const rigStampFileSetFaults = (label: string, outDir: string, stamp: RunStamp | null): string[] => {
      if (stamp === null) return [`${label}: missing ${RUN_STAMP_FILE}`];
      const disk = filesUnder(outDir).filter((f) => f !== RUN_STAMP_FILE);
      const listed = stamp.outputs.map((o) => o.path);
      const missing = disk.filter((f) => !listed.includes(f));
      const extra = listed.filter((f) => !disk.includes(f));
      const faults: string[] = [];
      if (missing.length > 0) faults.push(`${label}: on disk but missing from outputs[].path: ${missing.join(', ')}`);
      if (extra.length > 0) faults.push(`${label}: in outputs[].path but not on disk: ${extra.join(', ')}`);
      return faults;
    };
    const outParentA = join(dir, 'parent-a', 'out');
    const outParentB = join(dir, 'parent-b', 'out');
    mkdirSync(join(outParentA, 'images'), { recursive: true });
    writeFileSync(join(outParentA, 'stray.txt'), 'stray');
    writeFileSync(join(outParentA, 'images', 'old.png'), 'old');
    const runParentA = runCli(['rig', '--config', one.config, '--parts', one.parts, '--out', outParentA]);
    const runParentB = runCli(['rig', '--config', one.config, '--parts', one.parts, '--out', outParentB]);
    const altRigImages = new Map(rigImages());
    altRigImages.set('alt1_eye', block(4, 2));
    const altRigParts: PartsFile = {
      ...rigParts(),
      alternates: [
        {
          name: 'alt1',
          slots: { eye: 'alt1_eye' },
          records: [rigParts().parts[1]],
          ghost_px: {},
          recomposite: { mean_abs: 0, within_limit: 0, within_share: 1, error_limit: 0, error_px: 0, covered_alpha: 0, uncovered_error_px: 0, hole_count: 0, holes_listed: 0, holes: [] },
        },
      ],
    };
    const altRigFx = writeRigFixture(join(dir, 'alt-rig'), rigConfig(), altRigImages, altRigParts);
    const altRigOut = join(dir, 'alt-rig', 'out');
    const altRigRun = runCli(['rig', '--config', altRigFx.config, '--parts', altRigFx.parts, '--out', altRigOut]);
    const altRigStampRaw = existsSync(join(altRigOut, RUN_STAMP_FILE)) ? readFileSync(join(altRigOut, RUN_STAMP_FILE), 'utf8') : '';
    const altRigStamp = altRigStampRaw !== '' ? (JSON.parse(altRigStampRaw) as RunStamp) : null;
    const reusedRigOut = join(dir, 'reused', 'out');
    const reusedRigGreen = runCli(['rig', '--config', one.config, '--parts', one.parts, '--out', reusedRigOut]);
    const reusedRigHadStamp = reusedRigGreen.status === 0 && existsSync(join(reusedRigOut, RUN_STAMP_FILE));
    const reusedRigRed = runCli(['rig', '--config', red.config, '--parts', red.parts, '--out', reusedRigOut]);
    const badPkgPath = join(dir, 'bad-package.json');
    writeFileSync(badPkgPath, JSON.stringify({ name: '@rig-c/parts' }));
    const badPkgErr = refusals(() => readPackageIdentity(badPkgPath));
    const stamp1Raw = existsSync(join(dir, 'one', 'out', RUN_STAMP_FILE)) ? readFileSync(join(dir, 'one', 'out', RUN_STAMP_FILE), 'utf8') : '';
    const stamp2Raw = existsSync(join(dir, 'two', 'out', RUN_STAMP_FILE)) ? readFileSync(join(dir, 'two', 'out', RUN_STAMP_FILE), 'utf8') : '';
    const stampARaw = existsSync(join(outParentA, RUN_STAMP_FILE)) ? readFileSync(join(outParentA, RUN_STAMP_FILE), 'utf8') : '';
    const stampBRaw = existsSync(join(outParentB, RUN_STAMP_FILE)) ? readFileSync(join(outParentB, RUN_STAMP_FILE), 'utf8') : '';
    const stamp1 = stamp1Raw !== '' ? (JSON.parse(stamp1Raw) as RunStamp) : null;
    const stamp2 = stamp2Raw !== '' ? (JSON.parse(stamp2Raw) as RunStamp) : null;
    const stampA = stampARaw !== '' ? (JSON.parse(stampARaw) as RunStamp) : null;
    const stampB = stampBRaw !== '' ? (JSON.parse(stampBRaw) as RunStamp) : null;
    const stripStampTimes = (s: RunStamp): RunStamp => ({ ...s, started_at: 'T0', finished_at: 'T1' });
    const expectedOutputs1 = [...files1].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((p) => ({ path: p, sha256: sha256Hex(join(dir, 'one', 'out', p)) }));
    const rigStampOutputHashDiffs = (
      stamp: RunStamp | null,
      expected: ReadonlyArray<{ path: string; sha256: string }>,
    ): string[] => {
      if (stamp === null) return [`missing ${RUN_STAMP_FILE}`];
      const diskByPath = new Map(expected.map((e) => [e.path, e.sha256] as const));
      const recordedByPath = new Map(stamp.outputs.map((o) => [o.path, o.sha256] as const));
      const diffs: string[] = [];
      for (const o of stamp.outputs) {
        const diskSha = diskByPath.get(o.path);
        if (diskSha === undefined) {
          diffs.push(`${o.path} (recorded ${o.sha256}, on disk absent)`);
        } else if (o.sha256 !== diskSha) {
          diffs.push(`${o.path} (recorded ${o.sha256}, on disk ${diskSha})`);
        }
      }
      for (const e of expected) {
        if (!recordedByPath.has(e.path)) {
          diffs.push(`${e.path} (recorded absent, on disk ${e.sha256})`);
        }
      }
      if (diffs.length === 0 && JSON.stringify(stamp.outputs) !== JSON.stringify(expected)) {
        diffs.push(`outputs JSON mismatch (recorded ${JSON.stringify(stamp.outputs)}, on disk ${JSON.stringify(expected)})`);
      }
      return diffs;
    };
    const rigEqFaults = [
      ...rigStampFileSetFaults('plain', join(dir, 'one', 'out'), stamp1),
      ...rigStampFileSetFaults('alt', altRigOut, altRigStamp),
    ];
    const rigPlantedMissing =
      stamp1 === null
        ? []
        : rigStampFileSetFaults('planted-missing', join(dir, 'one', 'out'), {
            ...stamp1,
            outputs: stamp1.outputs.filter((o) => o.path !== 'mesh_report.json'),
          });
    const rigPlantedExtra =
      stamp1 === null
        ? []
        : rigStampFileSetFaults('planted-extra', join(dir, 'one', 'out'), {
            ...stamp1,
            outputs: [...stamp1.outputs, { path: 'ghost.json', sha256: '0'.repeat(64) }],
          });
    const rigEqualityOk =
      altRigRun.status === 0 &&
      altRigStamp !== null &&
      altRigStamp.outputs.some((o) => o.path === 'sets.json') &&
      altRigStamp.outputs.some((o) => o.path === 'images/alt1_eye.png') &&
      rigEqFaults.length === 0 &&
      rigPlantedMissing.join(';') === 'planted-missing: on disk but missing from outputs[].path: mesh_report.json' &&
      rigPlantedExtra.join(';') === 'planted-extra: in outputs[].path but not on disk: ghost.json';
    const oneConfigSha = sha256Hex(one.config);
    const stamp1KeysOk =
      stamp1 !== null &&
      Object.keys(stamp1).join(',') === 'spec,package,command,started_at,finished_at,config,parts_input,outputs' &&
      Object.keys(stamp1.package).join(',') === 'name,version' &&
      Object.keys(stamp1.config).join(',') === 'path,sha256';
    const stamp1HeaderOk =
      stamp1 !== null &&
      stamp1.spec === RUN_STAMP_SPEC &&
      stamp1.package.name === rigPkg.name &&
      stamp1.package.version === rigPkg.version &&
      stamp1.command === 'rig';
    const stamp1TimesOk =
      stamp1 !== null &&
      isoUtcMs.test(stamp1.started_at) &&
      isoUtcMs.test(stamp1.finished_at) &&
      Date.parse(stamp1.started_at) <= Date.parse(stamp1.finished_at);
    const stamp1ConfigOk =
      stamp1 !== null &&
      stamp1.config.path === '../config.json' &&
      stamp1.config.sha256 === oneConfigSha;
    const stamp1HashDiffs = rigStampOutputHashDiffs(stamp1, expectedOutputs1);
    const stamp1OutputsMatch = stamp1 !== null && JSON.stringify(stamp1.outputs) === JSON.stringify(expectedOutputs1);
    const stamp1OutputEntriesOk =
      stamp1 !== null &&
      stamp1.outputs.every((o) => Object.keys(o).join(',') === 'path,sha256' && !o.path.startsWith('/') && !o.path.startsWith('~') && o.path !== RUN_STAMP_FILE);
    const stamp1Valid =
      stamp1KeysOk &&
      stamp1HeaderOk &&
      stamp1TimesOk &&
      stamp1ConfigOk &&
      stamp1OutputsMatch &&
      stamp1OutputEntriesOk;
    const stampAHashDiffs = rigStampOutputHashDiffs(stampA, expectedOutputs1);
    const strayExcluded =
      stampA !== null &&
      existsSync(join(outParentA, 'stray.txt')) &&
      existsSync(join(outParentA, 'images', 'old.png')) &&
      JSON.stringify(stampA.outputs) === JSON.stringify(expectedOutputs1);
    const twoParentsMatch =
      runParentA.status === 0 &&
      runParentB.status === 0 &&
      stampA !== null &&
      stampB !== null &&
      stampA.config.path === '../../one/config.json' &&
      stampB.config.path === '../../one/config.json' &&
      stampARaw !== stampBRaw &&
      rigJsonText(stripStampTimes(stampA)) === rigJsonText(stripStampTimes(stampB)) &&
      stamp1 !== null &&
      stamp2 !== null &&
      stamp1Raw !== stamp2Raw &&
      rigJsonText(stripStampTimes(stamp1)) === rigJsonText(stripStampTimes(stamp2));
    const redNoStamp =
      !existsSync(join(dir, 'red', 'out', RUN_STAMP_FILE)) &&
      reusedRigHadStamp &&
      reusedRigRed.status === 1 &&
      !existsSync(join(reusedRigOut, RUN_STAMP_FILE)) &&
      codes(badPkgErr) === `RUN_STAMP_PACKAGE ${badPkgPath}`;
    const plantedBadShaStamp =
      stamp1 === null
        ? null
        : { ...stamp1, outputs: stamp1.outputs.map((o, i) => (i === 0 ? { ...o, sha256: '0'.repeat(64) } : o)).map((o) => o) };
    const plantedBadShaDiffs = rigStampOutputHashDiffs(plantedBadShaStamp, expectedOutputs1);
    const plantedBadShaExpected = `${expectedOutputs1[0]?.path ?? 'none'} (recorded ${'0'.repeat(64)}, on disk ${expectedOutputs1[0]?.sha256 ?? 'none'})`;
    const plantedBadSha =
      stamp1 !== null &&
      JSON.stringify(plantedBadShaStamp) !== JSON.stringify({ ...stamp1, outputs: expectedOutputs1 }) &&
      plantedBadShaDiffs.join('; ') === plantedBadShaExpected;
    say(
      'RG1165_RIG_WRITES_RUN_STAMP_AFTER_GREEN_GATE_WITH_RELATIVE_PATHS_AND_DISK_HASHES',
      stamp1Valid && sameBytes && strayExcluded && twoParentsMatch && redNoStamp && plantedBadSha && rigEqualityOk,
      `keys (${stamp1 === null ? 'none' : `${Object.keys(stamp1).join(',')} / pkg:${Object.keys(stamp1.package).join(',')} / cfg:${Object.keys(stamp1.config).join(',')}`}): ${stamp1KeysOk}; header (spec ${stamp1?.spec ?? 'none'}===${RUN_STAMP_SPEC}, package ${stamp1?.package.name ?? 'none'}@${stamp1?.package.version ?? 'none'}===${rigPkg.name}@${rigPkg.version}, command ${stamp1?.command ?? 'none'}===rig): ${stamp1HeaderOk}; timestamps (${stamp1?.started_at ?? 'none'} <= ${stamp1?.finished_at ?? 'none'}, iso ${stamp1 !== null && isoUtcMs.test(stamp1.started_at)}/${stamp1 !== null && isoUtcMs.test(stamp1.finished_at)}): ${stamp1TimesOk}; config (path ${stamp1?.config.path ?? 'none'}===../config.json, sha256 ${stamp1?.config.sha256 ?? 'none'}===${oneConfigSha}): ${stamp1ConfigOk}; ${stamp1?.outputs.length ?? 0} output hash(es) match disk (diffs: ${stamp1HashDiffs.length === 0 ? 'none' : stamp1HashDiffs.join(', ')}; planted bad sha -> "${plantedBadShaDiffs.join('; ')}": ${plantedBadSha}): ${stamp1OutputsMatch}; output entries relative & keyed path,sha256: ${stamp1OutputEntriesOk}; two builds byte-identical (${files1.length}/${files2.length} files): ${sameBytes}; stray.txt & images/old.png excluded (on disk ${existsSync(join(outParentA, 'stray.txt'))}/${existsSync(join(outParentA, 'images', 'old.png'))}, parent-a diffs: ${stampAHashDiffs.length === 0 ? 'none' : stampAHashDiffs.join(', ')}): ${strayExcluded}; fresh-dir file-set equality (plain ${stamp1?.outputs.length ?? 0} files, alt exit ${altRigRun.status} ${altRigStamp?.outputs.length ?? 0} files incl. sets.json=${altRigStamp?.outputs.some((o) => o.path === 'sets.json') ?? false} & images/alt1_eye.png=${altRigStamp?.outputs.some((o) => o.path === 'images/alt1_eye.png') ?? false}, faults: ${rigEqFaults.length === 0 ? 'exact' : rigEqFaults.join(' | ')}, planted drop -> "${rigPlantedMissing.join(';')}", planted extra -> "${rigPlantedExtra.join(';')}"): ${rigEqualityOk}; two runs differ only in started_at/finished_at (parent-a/b exits ${runParentA.status}/${runParentB.status}, config.path ${stampA?.config.path ?? 'none'}/${stampB?.config.path ?? 'none'}, raw!= ${stampARaw !== stampBRaw}, stripped== ${stampA !== null && stampB !== null && rigJsonText(stripStampTimes(stampA)) === rigJsonText(stripStampTimes(stampB))}; one/two raw!= ${stamp1Raw !== stamp2Raw}, stripped== ${stamp1 !== null && stamp2 !== null && rigJsonText(stripStampTimes(stamp1)) === rigJsonText(stripStampTimes(stamp2))}): ${twoParentsMatch}; green->refused clears ${RUN_STAMP_FILE} (red absent ${!existsSync(join(dir, 'red', 'out', RUN_STAMP_FILE))}, reused had stamp ${reusedRigHadStamp}, reused red exit ${reusedRigRed.status} clears stamp ${!existsSync(join(reusedRigOut, RUN_STAMP_FILE))}, bad package.json -> ${codes(badPkgErr)}): ${redNoStamp}`,
      'issue #1165: rig writes run.json (spec rig-run/1) beside its outputs only after rig-c is green, clears any prior run.json before starting, lists the exact stage outputs on disk, and reads timestamps in cli.ts',
    );

    // A rigc that dies before any gate line: the line it did print is the refusal's cause. The three stub
    // outputs are the forms measured on rig-c 2.0.3 (src/check.ts, causeLines): Bun's import error, a
    // run whose header came before it stopped, and a run that printed nothing.
    const dead = writeRigFixture(join(dir, 'dead'));
    const deadScratch = join(dir, 'dead-scratch');
    const deadRun = (out: string): string => {
      const err = refusals(() => rigStage({ config: dead.config, parts: dead.parts, out: join(dir, 'dead', 'out') }, () => ({ status: 1, out }), deadScratch, () => {}));
      return err === null ? 'no refusal' : err.problems.map((q) => `${q.code}: ${q.object} — ${q.detail}`).join(' / ');
    };
    const importError = `error: Cannot find module '@esotericsoftware/spine-core' from '/x/node_modules/${RIGC_PACKAGE}/${['src', 'render.ts'].join('/')}'`;
    const died = deadRun(`${importError}\n\nBun v1.3.11 (macOS arm64)\n`);
    const headerOnly = deadRun('rigc build /x/rig.json\n  ..    rig    /x/rig.json\n  ..    motion /x/motion.json\n  ..    22 part page(s):\n');
    const silent = deadRun('');
    say(
      'RG41_A_RIGC_THAT_DIES_BEFORE_THE_GATE_PRINTS_IS_QUOTED_BY_ITS_OWN_LINE',
      died.startsWith('RIG_RIGC_GREEN: rigc build --profile rig-play --pack --page-edges free --pack-shape polygon — exited 1: ') &&
        died.includes(importError) &&
        !died.includes('Bun v1.3.11') &&
        headerOnly.includes('exited 1: ..    rig    /x/rig.json | ..    motion /x/motion.json | ..    22 part page(s):') &&
        !headerOnly.includes('rigc build /x/rig.json') &&
        silent.includes('exited 1, and it printed nothing') &&
        !existsSync(join(dir, 'dead', 'out')),
      `Bun's import error -> ${died.slice(0, 200)}…; header lines only -> …${headerOnly.slice(60, 200)}…; nothing printed -> …${silent.slice(60, 160)}`,
      "rig-c 2.0's cli.ts run by path without spine-core dies at import, which no gate filter reads, and the refusal said only \"exited 1\"; the line rigc or Bun printed is what names the cause, and RG05 above is the positive control that a FAIL line is still quoted as it was",
    );

    const dup = writeRigFixture(join(dir, 'dup'), (() => {
      const c = rigConfig();
      ((c.motion as Record<string, unknown>).blink as Record<string, unknown>).brows = ['eye', 'eye'];
      return c;
    })());
    const dupRun = runCli(['rig', '--config', dup.config, '--parts', dup.parts, '--out', join(dir, 'dup', 'out')]);
    const dupFail = dupRun.out.split('\n').filter((l) => l.includes('FAIL'));
    say(
      'RG40_RG05S_OLD_MUTANT_A_BROWS_GROUP_NAMING_A_BONE_TWICE_IS_NOW_THE_LOADERS_REFUSAL',
      dupRun.status === 1 &&
        dupFail.length === 1 &&
        /^ {2}FAIL {2}CONFIG_BLINK_GROUP_UNIQUE: config\.motion\.blink\.brows — names "eye" twice \(at \[0\], \[1\]\)/.test(dupFail[0]) &&
        !dupRun.out.includes('RIG_RIGC_GREEN') &&
        !dupRun.out.includes('rigc build') &&
        !existsSync(join(dir, 'dup', 'out')),
      `brows ["eye", "eye"] through the rig CLI -> exit ${dupRun.status}, ${dupFail.length} FAIL line(s): ${dupFail[0]?.trim().slice(0, 200) ?? 'none'}; a rigc line printed: ${dupRun.out.includes('rigc build')}`,
      'issue #45: rigc refused this at the gate (group "brows" names member "eye" twice), one stage after the input that was wrong; the loader now names the field and the indices, and no rigc line is printed because no rigc process ran',
    );

    const pair = writeRigFixture(join(dir, 'pair'), (() => {
      const c = rigConfig();
      ((c.motion as Record<string, unknown>).tracks as unknown[]).push({ bone: 'eye', prop: 'scaley', amp: 0.1, period: 4, phase: 0 });
      return c;
    })());
    const pairRun = runCli(['rig', '--config', pair.config, '--parts', pair.parts, '--out', join(dir, 'pair', 'out')]);
    const pairFail = pairRun.out.split('\n').filter((l) => l.includes('FAIL'));
    say(
      'RG42_RG05S_SECOND_MUTANT_A_TRACK_BESIDE_THE_BLINK_ON_EYE_SCALEY_IS_NOW_THE_LOADERS_REFUSAL',
      pairRun.status === 1 &&
        pairFail.length === 1 &&
        pairFail[0].includes('CONFIG_BONE_PROPERTY_KEYED_ONCE: bone property "eye.scaley" — is keyed by 2 tracks: config.motion.tracks[1] and config.motion.blink.eyes[0]') &&
        !pairRun.out.includes('RIG_RIGC_GREEN') &&
        !pairRun.out.includes('rigc build') &&
        !existsSync(join(dir, 'pair', 'out')),
      `a sine track on eye.scaley beside the blink's eyes group through the rig CLI -> exit ${pairRun.status}, ${pairFail.length} FAIL line(s): ${pairFail[0]?.trim().slice(0, 200) ?? 'none'}; a rigc line printed: ${pairRun.out.includes('rigc build')}`,
      'issue #49: rigc refused this at the gate (animation "idle" has two tracks on eye.scaley; merge them into one track), one stage after the input that was wrong; the loader now names the property and both tracks, and no rigc line is printed because no rigc process ran',
    );

    const bogus = writeRigFixture(join(dir, 'bogus'), (() => {
      const c = rigConfig();
      (c.meshes as Record<string, Record<string, unknown>>).cloth.segments = ['sash'];
      return c;
    })());
    const bogusRun = runCli(['rig', '--config', bogus.config, '--parts', bogus.parts, '--out', join(dir, 'bogus', 'out')]);
    const direct = refusals(() => buildRig(rawRigCfg((c) => ((c.meshes as Record<string, Record<string, unknown>>).cloth.segments = ['sash'])), rigParts(), rigImages()));
    say(
      'RG06_A_MESH_NAMING_AN_UNDECLARED_BONE_IS_REFUSED_BY_NAME',
      bogusRun.status === 1 &&
        /FAIL {2}CONFIG_NAME_RESOLVES: config\.meshes\.cloth\.segments\[0\] — names "sash"/.test(bogusRun.out) &&
        direct !== null &&
        direct.problems.length === 1 &&
        direct.problems[0].code === 'RIG_NAME_RESOLVES' &&
        direct.problems[0].object === 'config.meshes.cloth.segments[0]',
      `through the CLI -> exit ${bogusRun.status}, ${(bogusRun.out.split('\n').find((l) => l.includes('FAIL')) ?? '').trim()}; handed to buildRig without the loader -> ${codes(direct)}: ${direct?.problems[0]?.detail ?? ''}`,
      'a weight bound to a bone that does not exist is the silence rigc was built to end; the loader names it first, and the stage names it again for a caller that skipped the loader',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const noCloth: PartsFile = { ...rigParts(), parts: [] };
  noCloth.parts = rigParts().parts.filter((p) => p.name === 'eye');
  const e1 = refusals(() => buildRig(rigCfg(), noCloth, rigImages()));
  const extra: PartsFile = rigParts();
  extra.parts.push({ ...extra.parts[1], name: 'sash' });
  const e1b = refusals(() => buildRig(rigCfg(), extra, new Map([...rigImages(), ['sash', rigImages().get('eye') as Raster]])));
  say(
    'RG07_A_CONFIG_PART_MISSING_FROM_PARTS_JSON_AND_A_PART_NOBODY_ATTACHES_ARE_REFUSED',
    e1 !== null &&
      e1.problems.length === 1 &&
      e1.problems[0].code === 'RIG_PART_PRESENT' &&
      e1.problems[0].object === 'config.meshes.cloth' &&
      e1b !== null &&
      e1b.problems.length === 1 &&
      e1b.problems[0].code === 'RIG_PART_ATTACHED' &&
      e1b.problems[0].object === 'part "sash"',
    `parts.json without "cloth" -> ${codes(e1)}: ${e1?.problems[0]?.detail ?? ''}; parts.json with an extra "sash" -> ${codes(e1b)}`,
    'the reference stopped at the first unattached part and never checked the other direction, so a mesh whose part was renamed away vanished from the rig with no word',
  );

  // A parts.json painting patch the config meshes (issue #28): the loader
  // refuses that when the config names it a patch; the stage refuses it for a
  // config that names it a plan part instead.
  const painted: PartsFile = rigParts();
  const clothRec = painted.parts.find((p) => p.name === 'cloth') as PartsFile['parts'][number];
  clothRec.from = 'painting:cloth';
  const e1c = refusals(() => buildRig(rigCfg(), painted, rigImages()));
  say(
    'RG17_A_PAINTING_PATCH_IS_NEVER_MESHED',
    e1c !== null && e1c.problems.length === 1 && e1c.problems[0].code === 'RIG_PART_ATTACHED' && e1c.problems[0].object === 'part "cloth"' && e1c.problems[0].detail.includes('painting patch'),
    `cloth recorded as painting:cloth under config.meshes.cloth -> ${codes(e1c)}: ${e1c?.problems[0]?.detail ?? ''}`,
    'a patch has no tag and no bone segments of its own; it rides one bone as a region, and a mesh over it is a config that disagrees with parts.json about what the part is',
  );

  // Mutate after parsing so a loader refusal cannot stand in for the compiler.
  const bonePlants: Array<[string, (bones: CharacterConfig['bones']) => void, string, string]> = [
    ['SELF', b => { b[0].parent = 'body'; }, 'RIG_BONE_PARENT', '[0].parent'],
    ['CYCLE', b => { b[0].parent = 'eye'; }, 'RIG_BONE_PARENT', '[0].parent'],
    ['MISSING', b => { b[0].parent = 'absent'; }, 'RIG_BONE_PARENT', '[0].parent'],
    ['PROTOTYPE', b => { b[0].parent = 'constructor'; }, 'RIG_BONE_PARENT', '[0].parent'],
    ['DUPLICATE', b => { b.push({ ...b[0] }); }, 'RIG_BONE_UNIQUE', '[3].name'],
    ['LINK', b => { b.push({ name: 'hem0', parent: 'root', at: [1, 2] }); }, 'RIG_BONE_UNIQUE', '[3].name'],
    ['ORIGIN', b => { if ('at' in b[0]) b[0].at = [NaN, 30]; }, 'RIG_BONE_FINITE', '[0].at'],
    ['POINT', b => { if ('points' in b[1]) b[1].points[0] = [14, Infinity]; }, 'RIG_BONE_FINITE', '[1].points[0]'],
    ['TIP', b => { b[1].tip = [-Infinity, 14]; }, 'RIG_BONE_FINITE', '[1].tip'],
  ];
  for (const [name, plant, code, field] of bonePlants) {
    const cfg = rigCfg();
    plant(cfg.bones);
    const error = refusals(() => buildRig(cfg, rigParts(), rigImages()));
    say(
      `RG1769_DIRECT_BONE_${name}`,
      r.rig.bones.some(b => b.name === 'body' && b.parent === 'root') &&
        error !== null && error.problems.some(p => p.code === code && p.object === `config.bones${field}`),
      `body under root, then ${name} -> ${codes(error)}`,
      'direct calls must reject invalid bone declarations before posing or serializing them',
    );
  }

  const flat = refusals(() =>
    buildRig(
      rigCfg((c) => {
        (c.bones as Array<Record<string, unknown>>)[1] = { chain: 'hem', parent: 'body', points: [[14, 14]], tip: [14, 14] };
        ((c.motion as Record<string, unknown>).tracks as Array<Record<string, unknown>>)[0].amps = [1];
      }),
      rigParts(),
      rigImages(),
    ),
  );
  const noPoints = refusals(() => buildRig(rawRigCfg((c) => ((c.bones as Array<Record<string, unknown>>)[1] = { chain: 'hem', parent: 'body', points: [], tip: [30, 14] })), rigParts(), rigImages()));
  say(
    'RG08_A_CHAIN_WITH_FEWER_THAN_TWO_POINTS_IS_REFUSED',
    flat !== null &&
      flat.problems.some((p) => p.code === 'RIG_CHAIN_POINTS' && p.object === 'config.bones[1] chain "hem" link 0') &&
      noPoints !== null &&
      noPoints.problems.some((p) => p.code === 'RIG_CHAIN_POINTS' && p.object === 'config.bones[1] chain "hem"'),
    `one point and a tip on the same spot -> ${codes(flat)}; no point at all, past the loader -> ${codes(noPoints)}`,
    'a link is a segment from its origin to the next point; with one distinct point there is no segment and distance-to-segment silently becomes distance-to-a-point',
  );

  const noTip = refusals(() => buildRig(rigCfg((c) => ((c.meshes as Record<string, Record<string, unknown>>).cloth.segments = ['hem', 'body'])), rigParts(), rigImages()));
  say(
    'RG09_A_SEGMENT_THE_CONFIG_DOES_NOT_DEFINE_IS_REFUSED_NOT_INVENTED',
    noTip !== null && noTip.problems.length === 1 && noTip.problems[0].code === 'RIG_SEGMENT_DEFINED' && noTip.problems[0].object === 'config.meshes.cloth.segments[1]',
    `"body" (no tip, no chain child) as a segment -> ${codes(noTip)}: ${noTip?.problems[0]?.detail ?? ''}`,
    'the reference gave such a bone the segment (x, y) -> (x, y + 1): one pixel straight down, a direction no field states',
  );

  const oneLoopTwoIslands = refusals(() => buildRig(rigCfg(), islandParts(), islandImages(), 0));
  const joined = refusals(() => buildRig(rigCfg(), islandParts(), islandImages()));
  const joinedRig = joined === null ? buildRig(rigCfg(), islandParts(), islandImages()) : null;
  say(
    'RG10_A_LATTICE_THAT_IS_NOT_ONE_LOOP_IS_REFUSED_AND_TWO_ISLANDS_ARE_JOINED',
    oneLoopTwoIslands !== null &&
      oneLoopTwoIslands.problems.length === 1 &&
      oneLoopTwoIslands.problems[0].code === 'RIG_LATTICE_ONE_LOOP' &&
      oneLoopTwoIslands.problems[0].detail.includes('2 outline loop(s)') &&
      joinedRig !== null &&
      joinedRig.meshReport[0].vertices === RIG_EXPECT.vertices &&
      joinedRig.meshReport[0].art_coverage === 1,
    `cloth as two islands with the pass limit at 0 -> ${codes(oneLoopTwoIslands)}: ${oneLoopTwoIslands?.problems[0]?.detail ?? ''}; with the default limit -> ${joined === null ? `green, ${joinedRig?.meshReport[0].vertices} vertices (the bridge refills the middle column), coverage ${joinedRig?.meshReport[0].art_coverage}` : codes(joined)}`,
    'rig-c refuses an outline that is not one closed loop; the reference returned whatever it had when its passes ran out, and this port checks the outline instead of trusting the loop',
  );

  const wrongSize = new Map(rigImages());
  wrongSize.set('eye', rigImages().get('cloth') as Raster);
  const missing = new Map(rigImages());
  missing.delete('cloth');
  const e3 = refusals(() => buildRig(rigCfg(), rigParts(), wrongSize));
  const e4 = refusals(() => buildRig(rigCfg(), rigParts(), missing));
  const blank = new Map(rigImages());
  blank.set('cloth', newRaster(16, 8));
  const blankParts = rigParts();
  blankParts.parts[0].opaque_px = 0;
  const e5 = refusals(() => buildRig(rigCfg(), blankParts, blank));
  say(
    'RG11_A_PART_PNG_MISSING_THE_WRONG_SIZE_OR_EMPTY_IS_REFUSED',
    e3?.problems.map((p) => p.code).join() === 'RIG_PNG_MATCHES_BOX' && e4?.problems.map((p) => p.code).join() === 'RIG_PNG_PRESENT' && e5?.problems.map((p) => p.code).join() === 'RIG_PART_HAS_ART',
    `eye given a 16x8 PNG -> ${codes(e3)}: ${e3?.problems[0]?.detail ?? ''}; cloth absent -> ${codes(e4)}; cloth fully transparent -> ${codes(e5)}`,
    'parts.json places a part by its box; a PNG of another size would put every vertex and offset somewhere the record does not say',
  );

  const late = refusals(() => buildRig(rigCfg((c) => (((c.motion as Record<string, unknown>).blink as Record<string, unknown>).t = 3.9)), rigParts(), rigImages()));
  const taken = refusals(() => buildRig(rigCfg((c) => (c.bones as Array<Record<string, unknown>>).push({ name: 'hem0_ctl', parent: 'body', at: [1, 1] })), rigParts(), rigImages()));
  say(
    'RG12_A_BLINK_OUTSIDE_THE_IDLE_AND_A_TAKEN_CONTROL_NAME_ARE_REFUSED',
    late?.problems.map((p) => p.code).join() === 'RIG_BLINK_INSIDE_IDLE' && taken?.problems.map((p) => `${p.code} ${p.object}`).join() === 'RIG_CONTROL_NAME_FREE bone "hem0"',
    `blink at 3.9 s in a 4 s idle -> ${codes(late)}: ${late?.problems[0]?.detail ?? ''}; a declared "hem0_ctl" -> ${codes(taken)}`,
    'a blink running past the last key writes keys out of order; a control whose name is taken would silently replace a declared bone',
  );

  // Issue #1304, by hand from BLINK: eyes close at t + .07, hold to
  // t + .154, reopen at t + .314; brows drop at t + .08, hold to
  // t + .164, return at t + .364. At t=1.3 and 5.6 the closed eye
  // intervals are [1.37,1.454] and [5.67,5.754]: frame 17 and frame 69
  // at 12 fps, respectively. The old .04 hold misses both sampled frames.
  {
    const twoConfig = (more: number[] | null = [5.6], t = 1.3, brows = true): CharacterConfig => rigCfg((c) => {
      const motion = c.motion as Record<string, unknown>;
      motion.duration = 8;
      const blink = motion.blink as Record<string, unknown>;
      blink.t = t;
      if (more !== null) blink.more = more;
      if (!brows) { delete blink.brows; delete blink.brow_drop; }
    });
    const two = buildRig(twoConfig(), rigParts(), rigImages());
    const eyeKeys = two.motion.animations.idle.tracks.find((t) => t.group === 'eyes' && t.property === 'scaley')?.keys ?? [];
    const browKeys = two.motion.animations.idle.tracks.find((t) => t.group === 'brows' && t.property === 'translatey')?.keys ?? [];
    const keyText = (keys: readonly MotionKey[]): string => keys.map((k) => `${k.t}:${k.v[0]}${k.ease === undefined ? '' : `:${k.ease}`}`).join(' ');
    say('RG1304_TWO_BLINKS_HAVE_HAND_COMPUTED_EYE_AND_BROW_KEYS',
      two.motion.animations.idle.duration === 8 &&
        keyText(eyeKeys) === '0:1 1.3:1:shut 1.37:0.12 1.454:0.12:open 1.614:1 5.6:1:shut 5.67:0.12 5.754:0.12:open 5.914:1 8:1' &&
        keyText(browKeys) === '0:0 1.3:0:shut 1.38:-1 1.464:-1:open 1.664:0 5.6:0:shut 5.68:-1 5.764:-1:open 5.964:0 8:0' &&
        JSON.stringify(two.motion.groups) === '{"eyes":["eye"],"brows":["eye"]}' &&
        two.motion.animations.idle.tracks.filter((t) => t.group === 'eyes').length === 1 &&
        two.motion.animations.idle.tracks.filter((t) => t.group === 'brows').length === 1,
      `eyes ${keyText(eyeKeys)}; brows ${keyText(browKeys)}`,
      'issue #1304: one track per target, two authored windows, one opening and closing idle key; no interpolation across the open interval');
    const windows = eyeKeys.flatMap((k, i) => k.v[0] === 0.12 && eyeKeys[i + 1]?.v[0] === 0.12 ? [[k.t, eyeKeys[i + 1].t]] : []);
    const sampled = windows.map(([from, to]) => framesInside(from, to, IDLE_FPS, 8 * IDLE_FPS + 1));
    const oldHold = [1.37, 5.67].map((from) => framesInside(from, from + 0.04, IDLE_FPS, 8 * IDLE_FPS + 1));
    say('RG1304_EACH_BLINK_HOLDS_A_SAMPLED_FRAME_AND_THE_OLD_HOLD_MISSES_BOTH',
      JSON.stringify(windows) === '[[1.37,1.454],[5.67,5.754]]' && JSON.stringify(sampled) === '[[17],[69]]' &&
        JSON.stringify(oldHold) === '[[],[]]',
      `windows ${JSON.stringify(windows)}; frames ${JSON.stringify(sampled)}; old .04 s hold ${JSON.stringify(oldHold)}`,
      'issue #32 applies to every blink, including more[0], rather than just the first closed-key pair');

    for (const [name, more, t, field] of [
      ['RG1304_MORE_AT_IDLE_SEAM', [7.636], 1.3, 'more[0]'],
      ['RG1304_MORE_PAST_IDLE_SEAM', [7.7], 1.3, 'more[0]'],
      ['RG1304_LATER_MORE_AT_IDLE_SEAM', [5.6, 7.636], 1.3, 'more[1]'],
      ['RG1304_FIRST_BLINK_AT_ZERO', [5.6], 0, 't'],
    ] as const) {
      const err = refusals(() => buildRig(twoConfig([...more], t), rigParts(), rigImages()));
      say(name, err?.problems.length === 1 && err.problems[0].code === 'RIG_BLINK_INSIDE_IDLE' && err.problems[0].object === `config.motion.blink.${field}`,
        JSON.stringify(err?.problems ?? null), 'issue #1304: every complete blink window lies strictly inside the idle, and its own entry is named');
    }
    for (const [name, more, field] of [
      ['RG1304_MORE_OVERLAPS_BROW_WINDOW', [1.62], 'more[0]'],
      ['RG1304_LATER_MORE_OVERLAPS_PRECEDING_MORE', [3, 3.32], 'more[1]'],
    ] as const) {
      const err = refusals(() => buildRig(twoConfig([...more]), rigParts(), rigImages()));
      say(name, err?.problems.length === 1 && err.problems[0].code === 'RIG_BLINK_WINDOWS_DISJOINT' && err.problems[0].object === `config.motion.blink.${field}`,
        JSON.stringify(err?.problems ?? null), 'issue #1304: the eye has reopened but the brows still move; the complete windows, including adjacent more entries, must be disjoint');
    }
    const beforeSeam = refusals(() => buildRig(twoConfig([7.635]), rigParts(), rigImages()));
    const afterBrow = refusals(() => buildRig(twoConfig([1.665]), rigParts(), rigImages()));
    const eyesOnly = refusals(() => buildRig(twoConfig([1.615], 1.3, false), rigParts(), rigImages()));
    say('RG1304_DISJOINT_WINDOWS_AND_STRICTLY_INTERIOR_END_LOAD_GREEN',
      beforeSeam === null && afterBrow === null && eyesOnly === null,
      `before seam ${codes(beforeSeam)}; after brows ${codes(afterBrow)}; eyes only ${codes(eyesOnly)}`,
      'issue #1304: the seam and overlap refusals have nearby positive controls, and absent brows do not invent a longer window');
    const roundedOverlap = refusals(() => buildRig(twoConfig([1.3140007], 1.0000006, false), rigParts(), rigImages()));
    const roundedApart = refusals(() => buildRig(twoConfig([1.314002], 1.0000006, false), rigParts(), rigImages()));
    say('RG1304_ROUNDED_END_CANNOT_REVERSE_THE_NEXT_START_KEY',
      roundedOverlap?.problems.length === 1 && roundedOverlap.problems[0].code === 'RIG_BLINK_WINDOWS_DISJOINT' &&
        roundedOverlap.problems[0].object === 'config.motion.blink.more[0]' && roundedApart === null,
      `raw-separated but rounded-overlapping ${JSON.stringify(roundedOverlap?.problems ?? null)}; later start ${codes(roundedApart)}`,
      'issue #1304: with no brows, 1.0000006 + .314 = 1.3140006 rounds to 1.314001, after the next raw start 1.3140007; 1.314002 is later than both');
    const seamConfig = twoConfig([2.6860007], 1, false);
    seamConfig.motion.duration = 3.0000008;
    seamConfig.motion.tracks = [];
    const roundedSeam = refusals(() => buildRig(seamConfig, rigParts(), rigImages()));
    say('RG1304_ROUNDED_END_MUST_REMAIN_STRICTLY_INSIDE_IDLE',
      roundedSeam?.problems.length === 1 && roundedSeam.problems[0].code === 'RIG_BLINK_INSIDE_IDLE' &&
        roundedSeam.problems[0].object === 'config.motion.blink.more[0]',
      JSON.stringify(roundedSeam?.problems ?? null),
      'issue #1304: raw end 3.0000007 is inside duration 3.0000008, but the emitted 3.000001 key is outside');

    const renderDir = temp('rig-two-blinks-1304');
    try {
      const bin = suiteRigc();
      const render = (name: string, built: RigOutput): BoneTrack | string => {
        const home = join(renderDir, name);
        const images = join(home, 'images');
        mkdirSync(images, { recursive: true });
        for (const [file, image] of built.images) writeFileSync(join(images, file), encodePngBytes(image));
        writeFileSync(join(home, 'rig.json'), rigJsonText({ ...built.rig, images }));
        writeFileSync(join(home, 'motion.json'), rigJsonText(built.motion));
        const build = spawnRigc(bin, ['build', '--rig', join(home, 'rig.json'), '--motion', join(home, 'motion.json'), '--out', join(home, 'build'), ...packedBuildArgs(DEFAULT_PACK_MODE)]);
        if (build.status !== 0) return `build exit ${build.status}: ${build.out}`;
        const drawn = spawnRigc(bin, ['render', '--candidate', join(home, 'build'), '--animation', 'idle', '--fps', String(IDLE_FPS), '--max', '32', '--geometry', '--out', join(home, 'render')]);
        if (drawn.status !== 0) return `render exit ${drawn.status}: ${drawn.out}`;
        return readBoneTrack(readFrameSet(join(home, 'render')), 'eye');
      };
      const drawn = render('two', two);
      const omitted = render('omit-second', buildRig(twoConfig(null), rigParts(), rigImages()));
      const scaleAt = (track: BoneTrack | string, frame: number): number | null => {
        if (typeof track === 'string') return null;
        const i = track.times.findIndex((t) => Math.abs(t - frame / IDLE_FPS) <= TIME_SLACK);
        const world = track.frames[i];
        return world === undefined ? null : Math.hypot(world.b, world.d) / Math.hypot(track.setup.b, track.setup.d);
      };
      const scales = [17, 36, 69].map((frame) => scaleAt(drawn, frame));
      const plant = [17, 36, 69].map((frame) => scaleAt(omitted, frame));
      const near = (value: number | null, want: number): boolean => value !== null && Math.abs(value - want) <= POSE_BAR;
      say('RG1304_RENDERED_FRAMES_CLOSE_BOTH_BLINKS_AND_OMITTING_SECOND_IS_DETECTED',
        near(scales[0], 0.12) && near(scales[1], 1) && near(scales[2], 0.12) &&
          near(plant[0], 0.12) && near(plant[1], 1) && near(plant[2], 1),
        `rendered eye y-scale at frames 17,36,69: ${JSON.stringify(scales)}; omit second ${JSON.stringify(plant)}; ${typeof drawn === 'string' ? drawn : 'two-blink render read'}; ${typeof omitted === 'string' ? omitted : 'planted render read'}`,
        'issue #1304: actual rigc sampling at 12 fps, --max 32, through the mandatory build gate; both held frames squash to .12, the gap stays open, and the dropped blink is visibly absent in its posed geometry');
    } finally { rmSync(renderDir, { recursive: true, force: true }); }
  }

  // Issue #49's note: could the control rename make two distinct targets one?
  // Only if a moved key lands on a name a user track or group member already
  // holds — a declared "<bone>_ctl" (chain links end in a digit, so no link
  // can be one). Planted both ways on the mesh-keyed hem0: a single track on a
  // declared hem0_ctl beside the hem chain's rotate on hem0, and an eyes group
  // naming hem0 and hem0_ctl. Under ctl each is RIG_CONTROL_NAME_FREE before
  // any key moves; under direct nothing is renamed, so the targets stay two.
  const ctlTaken = (edit: (c: Record<string, unknown>) => void): Record<string, unknown> => {
    const c = rigConfig();
    (c.bones as unknown[]).push({ name: 'hem0_ctl', parent: 'body', at: [14, 14] });
    edit(c);
    return c;
  };
  const onTrack = ctlTaken((c) => ((c.motion as Record<string, unknown>).tracks as unknown[]).push({ bone: 'hem0_ctl', prop: 'rotate', amp: 1, period: 4, phase: 0 }));
  const inGroup = ctlTaken((c) => (((c.motion as Record<string, unknown>).blink as Record<string, unknown>).eyes = ['eye', 'hem0', 'hem0_ctl']));
  const targetsOf = (r: ReturnType<typeof buildRig>): string[] => [
    ...r.motion.animations.idle.tracks.flatMap((t) => (t.bone !== undefined ? [`${t.bone}.${t.property}`] : (r.motion.groups[t.group ?? ''] ?? []).map((b) => `${b}.${t.property}`))),
  ];
  const ctlOutcomes = [onTrack, inGroup].map((raw) => {
    const cfg = parseConfig(raw);
    const ctl = refusals(() => buildRig(cfg, rigParts(), rigImages()));
    const direct = buildRig(cfg, rigParts(), rigImages(), undefined, 'direct');
    const targets = targetsOf(direct);
    return { ctl, targets, distinct: new Set(targets).size === targets.length && targets.includes('hem0.rotate') && targets.includes(raw === onTrack ? 'hem0_ctl.rotate' : 'hem0_ctl.scaley') };
  });
  say(
    'RG43_A_DECLARED_CONTROL_NAME_CANNOT_MERGE_TWO_TRACKS_IT_IS_REFUSED_UNDER_CTL_AND_STAYS_TWO_UNDER_DIRECT',
    ctlOutcomes.every((o) => o.ctl?.problems.map((q) => `${q.code} ${q.object}`).join() === 'RIG_CONTROL_NAME_FREE bone "hem0"' && o.distinct),
    ctlOutcomes
      .map((o, i) => `${i === 0 ? 'a track on a declared hem0_ctl.rotate beside the hem chain' : 'eyes ["eye", "hem0", "hem0_ctl"]'}: ctl -> ${codes(o.ctl)}; direct -> ${o.targets.length} target(s), ${o.distinct ? 'all distinct' : 'NOT distinct'} (${o.targets.join(', ')})`)
      .join('; '),
    'issue #49 asked whether moveKeysToControls could make two tracks one: it renames every key of a controlled bone x to x_ctl, the same suffix for every bone, so two targets merge only if x_ctl is already a target, i.e. a declared bone — which the rig stage refuses by name before the rename (RIG_CONTROL_NAME_FREE), and direct, which renames nothing, keeps apart; measured on rig-c 2.1.3 and again on 2.10.1, both direct rigs build green',
  );

  runIdleKeysCases(say, dependencies);

  // Issue #32: the eyes' hold against the frame grid the idle is rendered on.
  const treeHold = blinkHoldMisses(BLINK.shut, BLINK.hold, IDLE_FPS);
  const treeProblems = blinkHoldProblems(BLINK.shut, BLINK.hold, IDLE_FPS);
  const rgEyes = eyes?.keys ?? [];
  const rgClosed = rgEyes.length === 6 ? framesInside(rgEyes[2].t, rgEyes[3].t, IDLE_FPS, Math.round(rgEyes[5].t * IDLE_FPS) + 1) : [];
  say(
    'RG493_THE_TREES_BLINK_HOLD_PUTS_A_FRAME_IN_THE_CLOSED_WINDOW_FOR_EVERY_T',
    treeHold.phases === 250000 && treeHold.misses === 0 && treeProblems.length === 0 && rgClosed.length > 0,
    `BLINK.hold ${BLINK.hold} s at IDLE_FPS ${IDLE_FPS}: ${treeHold.misses} of ${treeHold.phases} phase(s) miss, ${treeProblems.length} refusal(s); the rig fixture's emitted closed window ${rgEyes[2]?.t}..${rgEyes[3]?.t} s holds frame(s) ${JSON.stringify(rgClosed)}`,
    'the positive control: at 12 fps a frame falls every 10^6/12 us, a pattern that repeats every 250,000 us against the 6-decimal key grid, so trying every microsecond of one such period is every blink.t; a closed interval at least 1/12 s long holds a frame wherever it starts, and 0.084 >= 0.083334',
  );
  const refHold = blinkHoldProblems(0.07, 0.04, 12);
  const refMiss = refHold[0]?.detail ?? '';
  say(
    'RG494_THE_REFERENCES_HOLD_UNDER_ONE_FRAME_IS_REFUSED_NAMING_THE_HOLD_THE_RATE_AND_THE_MISSES',
    refHold.length === 1 && refHold[0].code === 'RIG_BLINK_HOLD_SPANS_A_FRAME' && refHold[0].object === 'BLINK.hold (src/motion.ts)' && refMiss.startsWith('is 0.04 s; the idle is rendered at IDLE_FPS = 12') && refMiss.includes('for 129999 of the 250000 phases') && refMiss.includes('1/12 s, is required'),
    `hold 0.04 s at 12 fps (forged, the reference's pair) -> ${refHold.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ') || 'no refusal'}`,
    'by hand: a window of 40,000 us starting at an integer microsecond a misses exactly when a frame f lies just below a and the next one after a + 40,000, i.e. a in (f, f + 43,333.33); each of the three frames in a 250,000 us period (fractional parts .0, .333, .667) leaves 43,333 integers there, 129,999 in all',
  );
  const under = blinkHoldProblems(0.07, 0.083332, 12);
  const exact = blinkHoldProblems(0.07, 0.083333, 12);
  say(
    'RG495_A_HOLD_ONE_MICROSECOND_UNDER_THE_GRIDS_FLOOR_IS_REFUSED_AND_THE_FLOOR_IS_NOT',
    under.length === 1 && under[0].code === 'RIG_BLINK_HOLD_SPANS_A_FRAME' && under[0].detail.includes('for 3 of the 250000 phases') && exact.length === 0,
    `hold 0.083332 s -> ${under.map((q) => `${q.code}: ${q.detail.split(';')[1]?.trim() ?? ''}`).join(' | ') || 'no refusal'}; hold 0.083333 s -> ${exact.length} refusal(s)`,
    'the two-sided edge, by the same count: a window of 83,332 us misses for a in (f, f + 1.33), one integer per frame, 3 per period; a window of 83,333 us misses for a in (f, f + 0.33), which holds no integer after any of the three fractional parts — so the refusal is the count, not a comparison with 1/12 typed in',
  );

  runBlinkStillCases(say, dependencies);
  runTurnedChainCases(say, dependencies);
  runFaceAxisCases(say, dependencies);
  runConstraintRigCases(say, dependencies);
  runExponentCases(say, dependencies);
  runHeatRuleCases(say, dependencies);
  runInfluencesCases(say, dependencies);
  runAnimationsFromCases(say, dependencies);
  runTurnRigCases(say, dependencies);
  runTurnRiderRigCases(say, dependencies);
  runInheritRigCases(say, dependencies);
  runClothRigCases(say, dependencies);
  runSkirtInsideRigCases(say, dependencies);
  runStopRigCases(say, dependencies);
  runOpaquePxRigCases(say, dependencies);
  return bad();
}

/**
 * Issue #1454: `rig` refuses a part PNG whose opaque pixel count (`alpha > 8`) differs from what `parts.json` records
 * for it (`RIG_PNG_MATCHES_OPAQUE_PX`), so an in-place overwrite of an emitted part cannot bypass the edit receipt;
 * a receipted `edited_parts` edit that removes opaque pixels updates `opaque_px` at assemble time and builds green.
 */
function runOpaquePxRigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, codes, refusals, rigCfg, runCli, temp, writeRigFixture }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'refusals' | 'rigCfg' | 'runCli' | 'temp' | 'writeRigFixture'
  >,
): void {
  const dir = temp('opaque-px-rig');
  try {
    const posDirect = refusals(() => buildRig(rigCfg(), rigParts(), rigImages()));
    const fxPos = writeRigFixture(join(dir, 'pos'));
    const cliPos = runCli(['rig', '--config', fxPos.config, '--parts', fxPos.parts, '--out', join(dir, 'pos', 'out')]);
    say(
      'OPX01_CONSISTENT_OPAQUE_PX_BUILDS_GREEN',
      posDirect === null && cliPos.status === 0 && existsSync(join(dir, 'pos', 'out', 'rig.json')),
      `buildRig(rigCfg(), rigParts(), rigImages()) -> ${codes(posDirect)}; rig CLI -> exit ${cliPos.status}, rig.json exists: ${existsSync(join(dir, 'pos', 'out', 'rig.json'))}`,
      'issue #1454: when every part PNG has the opaque pixel count parts.json records for it (cloth 128, eye 8), buildRig and the rig command build green',
    );

    const expectedDetail = 'parts/cloth.png has 64 opaque pixels; parts.json records 128';
    const expectedLine = `RIG_PNG_MATCHES_OPAQUE_PX: part "cloth" — ${expectedDetail}`;
    const negDirect = refusals(() => buildRig(rigCfg(), rigParts(), islandImages()));
    const fxNeg = writeRigFixture(join(dir, 'neg'));
    writeFileSync(join(fxNeg.parts, 'parts', 'cloth.png'), encodePngBytes(islandImages().get('cloth') as Raster));
    const cliNeg = runCli(['rig', '--config', fxNeg.config, '--parts', fxNeg.parts, '--out', join(dir, 'neg', 'out')]);
    const negFailLines = cliNeg.out.split('\n').filter((l) => /^ {2}FAIL {2}/.test(l));
    say(
      'OPX02_OVERWRITTEN_PART_PNG_WITH_FEWER_OPAQUE_PIXELS_IS_REFUSED_BY_NAME',
      negDirect !== null &&
        negDirect.problems.length === 1 &&
        negDirect.problems[0].code === 'RIG_PNG_MATCHES_OPAQUE_PX' &&
        negDirect.problems[0].object === 'part "cloth"' &&
        negDirect.problems[0].detail === expectedDetail &&
        cliNeg.status === 1 &&
        negFailLines.length === 1 &&
        negFailLines[0].includes(expectedLine) &&
        !existsSync(join(dir, 'neg', 'out')),
      `buildRig with cloth overwritten from 128 to 64 opaque px -> ${negDirect === null ? 'accepted' : `${negDirect.problems[0].code}: ${negDirect.problems[0].object} — ${negDirect.problems[0].detail}`}; rig CLI -> exit ${cliNeg.status}, ${(negFailLines[0] ?? 'no FAIL line').trim()}, out exists: ${existsSync(join(dir, 'neg', 'out'))}`,
      'issue #1454: an in-place overwrite of parts/<name>.png that removes opaque pixels without updating parts.json through assemble.edited_parts is refused by name before rig writes any output',
    );

    // Receipted edited-part that removes opaque pixels from body (topwear, 48x24 = 1152 -> 21 px removed -> 1131 opaque px)
    // and also overwrites an unedited part after assemble to confirm the receipted edit passes while an unreceipted overwrite is refused.
    const editDir = join(dir, 'edited');
    const cfg = writeEditorReceiptFixture(editDir, { author: false });
    cfg.bones = [
      { name: 'torso', parent: 'root', at: [32, 44] },
      { name: 'head', parent: 'torso', at: [32, 20] },
    ];
    cfg.meshes = {};
    cfg.regions = { body: 'torso', face: 'head' };
    cfg.motion = { duration: 1, tracks: [{ bone: 'torso', prop: 'rotate', amp: 1, period: 1, phase: 0 }] };
    const cfgPath = join(editDir, 'config.json');
    writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`);
    const baseOut = join(editDir, 'base-out');
    const baseAsm = runCli(['assemble', '--source', join(editDir, 'painting.png'), '--full', join(editDir, 'full'), '--config', cfgPath, '--out', baseOut]);
    const baseBodyPath = join(baseOut, 'rig', 'parts', 'body.png');
    const baseBody = readPng(baseBodyPath);
    const editedBody = structuredClone(baseBody);
    // Clear a 6-row triangle (1 + 2 + 3 + 4 + 5 + 6 = 21 opaque pixels) from the 48x24 = 1152 opaque-pixel body block.
    for (let y = 0; y < 6; y++) for (let x = 0; x <= y; x++) editedBody.data.set([0, 0, 0, 0], (y * editedBody.width + x) * 4);
    const editsDir = join(editDir, 'edits');
    mkdirSync(editsDir, { recursive: true });
    const editedBytes = encodePngBytes(editedBody);
    const editedFile = join(editsDir, 'body.png');
    writeFileSync(editedFile, editedBytes);
    (cfg.assemble as Record<string, unknown>).edited_parts = { dir: 'edits', receipts: [] };
    writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`);
    const recRun = runCli(['edited-part', '--config', cfgPath, '--part', 'body', '--file', editedFile, '--from', baseBodyPath, '--editor', 'OPX03 technical fixture']);
    const editedOut = join(editDir, 'edited-out');
    const editedAsm = runCli(['assemble', '--source', join(editDir, 'painting.png'), '--full', join(editDir, 'full'), '--config', cfgPath, '--out', editedOut]);
    const editedParts = existsSync(join(editedOut, 'rig', 'parts.json')) ? readParts(join(editedOut, 'rig', 'parts.json')) : null;
    const bodyRec = editedParts?.parts.find((p) => p.name === 'body');
    const editedRigOut = join(editDir, 'rig-out');
    const editedRigRun = runCli(['rig', '--config', cfgPath, '--parts', join(editedOut, 'rig'), '--out', editedRigOut]);
    say(
      'OPX03_RECEIPTED_EDITED_PART_REMOVING_OPAQUE_PIXELS_RECORDS_NEW_COUNT_AND_BUILDS_GREEN',
      baseAsm.status === 0 &&
        recRun.status === 0 &&
        editedAsm.status === 0 &&
        bodyRec?.opaque_px === 1131 &&
        bodyRec.provenance?.edited_part?.removed_opaque_px === 21 &&
        editedRigRun.status === 0 &&
        existsSync(join(editedRigOut, 'rig.json')),
      `base assemble ${baseAsm.status}, edited-part ${recRun.status}, edited assemble ${editedAsm.status}; body opaque_px ${bodyRec?.opaque_px} (1152 - 21), removed_opaque_px ${bodyRec?.provenance?.edited_part?.removed_opaque_px}; rig exit ${editedRigRun.status}, rig.json exists: ${existsSync(join(editedRigOut, 'rig.json'))}`,
      'issue #1454: a receipted edited-part replacement updates parts.json opaque_px to the edited image\'s count (1131) and records removed_opaque_px (21), so rig accepts it',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #404: `config.stops` carried through `buildRig` into `rig.json` as `stops`, with every slot, mesh weight and
 * child bone on a stopped link moved onto `${link}_d`, and expanded by `withoutPhysics` in `src/check.ts` before
 * physics constraints are stripped.
 * - RG490 (Bar 1): a synthetic skirt (`full:bottomwear`) over two leg chains (`leg_r`, `leg_l`, `full:legwear`) under
 *   hip sway with physics on the skirt chains builds through `rig` and `check`, and `rigc render --pass-through`
 *   reports fewer pass-through frames under a partial stop and 0 pass-through frames under a holding stop than without
 *   `stops`.
 * - RG491 (Bar 2): `buildRig` refuses an unresolved stop chain or bone (`RIG_NAME_RESOLVES`, `CONFIG_STOP_CHAIN`,
 *   `CONFIG_STOP_LINK_IN_CHAIN`), and `rig` refuses a stop `rigc` rejects (`RIG_RIGC_GREEN`) with nothing written.
 * - RG492 (Bar 3): without `stops`, `rig.json`, `motion.json` and `mesh_report.json` are byte-identical, and
 *   `flattenRig` maps `${link}_d` back to `link`'s setup frame with zero world gap.
 */
function runStopRigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'readJsonFile' | 'refusals' | 'rigCfg' | 'runCli' | 'suiteRigc' | 'temp'
    | 'wrapDegrees' | 'writeRigFixture'
  >,
): void {
  const { buildRig, codes, readJsonFile, refusals, rigCfg, runCli, suiteRigc, temp,
    writeRigFixture } = dependencies;
  const root = temp('stop-rig');
  try {
    const W = 120;
    const H = 160;
    const rec = (name: string, from: string, x: number, y: number, w: number, h: number): PartsFile['parts'][number] => ({
      name,
      from,
      x,
      y,
      w,
      h,
      opaque_px: w * h,
      projected_core_px: 0,
      source_px_taken: 0,
      refused_drift_px: 0,
      merged_px: 0,
      seam_override_px: 0,
    });
    const partsFile: PartsFile = {
      rig_size: [W, H],
      scale_rig_per_source: 1,
      parts: [
        rec('leg_r', 'full:legwear', 32, 80, 20, 64),
        rec('leg_l', 'full:author:leg_l', 68, 80, 20, 64),
        rec('skirt', 'full:bottomwear', 24, 70, 72, 68),
      ],
      ghost_px: {},
    };
    const images = new Map<string, Raster>([
      ['leg_r', block(20, 64)],
      ['leg_l', block(20, 64)],
      ['skirt', block(72, 68)],
    ]);
    const stopConfig = (stops?: unknown): Record<string, unknown> => ({
      key: 'stop_probe',
      assemble: {
        rig_scale: 1,
        plan: [
          ['leg_r', 'full', 'legwear'],
          ['leg_l', 'full', 'author:leg_l'],
          ['skirt', 'full', 'bottomwear'],
        ],
      },
      bones: [
        { name: 'hip', parent: 'root', at: [60, 72] },
        { chain: 'leg_r', parent: 'hip', points: [[42, 80], [42, 112]], tip: [42, 140] },
        { chain: 'leg_l', parent: 'hip', points: [[78, 80], [78, 112]], tip: [78, 140] },
        { chain: 'skirt_r', parent: 'hip', points: [[34, 78], [34, 108]], tip: [34, 134] },
        { chain: 'skirt_l', parent: 'hip', points: [[86, 78], [86, 108]], tip: [86, 134] },
      ],
      meshes: {
        leg_r: { grid: 8, r: 8, segments: ['leg_r'] },
        leg_l: { grid: 8, r: 8, segments: ['leg_l'] },
        skirt: { grid: 8, r: 10, segments: ['skirt_r', 'skirt_l', ['hip', [34, 74], [86, 74]]] },
      },
      regions: {},
      constraints: [
        { name: 'skirt_r0_physics', type: 'physics', bone: 'skirt_r0', rotate: 1, inertia: 0.5, strength: 60, damping: 0.85, wind: 2, gravity: 5, mass: 1, mix: 1 },
        { name: 'skirt_r1_physics', type: 'physics', bone: 'skirt_r1', rotate: 1, inertia: 0.5, strength: 40, damping: 0.85, wind: 8, gravity: 15, mass: 1, mix: 1 },
        { name: 'skirt_l0_physics', type: 'physics', bone: 'skirt_l0', rotate: 1, inertia: 0.5, strength: 60, damping: 0.85, wind: -2, gravity: 5, mass: 1, mix: 1 },
        { name: 'skirt_l1_physics', type: 'physics', bone: 'skirt_l1', rotate: 1, inertia: 0.5, strength: 40, damping: 0.85, wind: -8, gravity: 15, mass: 1, mix: 1 },
      ],
      ...(stops === undefined ? {} : { stops }),
      motion: {
        duration: 2,
        tracks: [{ bone: 'hip', prop: 'translatex', amp: 16, period: 2, phase: 0 }],
      },
    });
    const rigc = suiteRigc();
    const runVariant = (label: string, stops?: unknown): { rigStatus: number; ptFrames: number; ptMaxPx: number; rig: RigSpec | null; motion: Record<string, unknown> | null } => {
      const fx = writeRigFixture(join(root, label), stopConfig(stops), images, partsFile);
      const rigOut = join(root, label, 'rig');
      const r = runCli(['rig', '--config', fx.config, '--parts', fx.parts, '--out', rigOut]);
      if (r.status !== 0) return { rigStatus: r.status, ptFrames: -1, ptMaxPx: -1, rig: null, motion: null };
      const rig = JSON.parse(readFileSync(join(rigOut, 'rig.json'), 'utf8')) as RigSpec;
      const motion = JSON.parse(readFileSync(join(rigOut, 'motion.json'), 'utf8')) as Record<string, unknown>;
      const buildDir = join(root, label, 'build');
      const b = spawnSync(rigc, ['build', '--rig', join(rigOut, 'rig.json'), '--motion', join(rigOut, 'motion.json'), '--out', buildDir, ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 26 });
      if (b.status !== 0) return { rigStatus: r.status, ptFrames: -1, ptMaxPx: -1, rig, motion };
      const renderDir = join(root, label, 'render');
      const rd = spawnSync(rigc, ['render', '--candidate', buildDir, '--animation', 'idle', '--fps', '12', '--pass-through', 'skirt:leg_r', '--out', renderDir], { encoding: 'utf8', maxBuffer: 1 << 26 });
      if (rd.status !== 0) return { rigStatus: r.status, ptFrames: -1, ptMaxPx: -1, rig, motion };
      const pt = JSON.parse(readFileSync(join(renderDir, 'idle', 'pass-through.json'), 'utf8')) as { pairs: Array<{ frames: Array<{ depth: number }>; deepest: { depth: number } | null }> };
      const pair = pt.pairs[0];
      return {
        rigStatus: r.status,
        ptFrames: pair?.frames.length ?? -1,
        ptMaxPx: pair !== undefined && pair.frames.length === 0 ? 0 : (pair?.deepest?.depth ?? -1),
        rig,
        motion,
      };
    };

    // By hand: leg_r0 stands at (42, 80)->(42, 112), setup rotation -90 in Spine y-up, so its local +x runs straight
    // down; at: [54, 0] places skirt_r_touch at crop (42, 134), to the right of skirt_r0's rest line (x = 34). Turning
    // skirt_r toward the aim line (right, into leg_r) is inward; outward is away (left). Symmetrically for skirt_l on
    // leg_l0 at x = 78.
    const heldStops = [
      { chain: 'skirt_r', against: 'leg_r0', at: [54, 0], inward: 0, outward: 60, lower: { inward: 0, outward: 30 } },
      { chain: 'skirt_l', links: ['skirt_l0', 'skirt_l1'], against: 'leg_l0', at: [54, 0], inward: 0, outward: 60, lower: { inward: 0, outward: 30 } },
    ];
    const looseStops = [
      { chain: 'skirt_r', against: 'leg_r0', at: [54, 0], inward: -6, outward: 60, lower: { inward: -6, outward: 30 } },
      { chain: 'skirt_l', against: 'leg_l0', at: [54, 0], inward: -6, outward: 60, lower: { inward: -6, outward: 30 } },
    ];
    const free = runVariant('free');
    const loose = runVariant('loose', looseStops);
    const held = runVariant('held', heldStops);
    const stripped = held.rig !== null && held.motion !== null ? withoutPhysics(held.rig as unknown as Record<string, unknown>, held.motion) : null;
    const strippedNames = ((stripped?.rig.constraints as Array<{ name: string }> | undefined) ?? []).map((c) => c.name);
    const skirtSlotBone = held.rig?.slots.find((s) => s.name === 'skirt')?.bone;
    const skirtWeightBones = [...new Set(((held.rig?.skins.default.skirt.skirt as MeshAttachment | undefined)?.weights ?? []).flatMap((v) => v.map((w) => w.bone)))].sort();
    const r1Parent = held.rig?.bones.find((b) => b.name === 'skirt_r1')?.parent;
    say(
      'RG490_A_SYNTHETIC_SKIRT_WITH_STOPS_BUILDS_THROUGH_RIG_AND_CHECK_AND_HOLDS_PASS_THROUGH_BELOW_THE_UNSTOPPED_BUILD',
      free.rigStatus === 0 &&
        loose.rigStatus === 0 &&
        held.rigStatus === 0 &&
        stripped !== null &&
        !('stops' in stripped.rig) &&
        strippedNames.length === 8 &&
        strippedNames.includes('skirt_r0_clamp') &&
        free.ptFrames > 0 &&
        loose.ptFrames >= 0 &&
        loose.ptFrames < free.ptFrames &&
        held.ptFrames === 0 &&
        held.ptMaxPx === 0 &&
        skirtSlotBone === 'skirt_r0_d' &&
        JSON.stringify(skirtWeightBones) === '["hip","skirt_l0_d","skirt_l1_d","skirt_r0_d","skirt_r1_d"]' &&
        r1Parent === 'skirt_r0_d' &&
        held.rig?.stops?.length === 2,
      `without stops: rig exit ${free.rigStatus}, pass-through skirt:leg_r ${free.ptFrames} frame(s) (max ${free.ptMaxPx.toFixed(2)} px); loose stop (inward -6): ${loose.ptFrames} frame(s) (max ${loose.ptMaxPx.toFixed(2)} px); held stop (inward 0): rig exit ${held.rigStatus}, pass-through ${held.ptFrames} frame(s) (max ${held.ptMaxPx} px); slot skirt on ${String(skirtSlotBone)}, weights on ${JSON.stringify(skirtWeightBones)}, skirt_r1 parent ${String(r1Parent)}, withoutPhysics constraints ${strippedNames.length}`,
      'issue #404 (Bar 1): buildRig rebinds the stopped links\' slots, mesh weights and child links onto <link>_d and passes stops to rig.json, while withoutPhysics expands stops before stripping physics so check\'s loop and fold builds keep the stop constraints',
    );

    // RG536B — issue #536 under stops: the skirt's row in the held build's mesh_report.json names the drawn links its
    // weights were moved onto, as skeleton.model.json binds them and the delta row reads them; the legs, which no stop
    // rebinds, and every row of the build without stops name the config's links as before.
    const stopRows = (label: string): MeshReport[] => (readJsonFile(join(root, label, 'rig', 'mesh_report.json')) as unknown as MeshReport[] | null) ?? [];
    const heldSkirt = stopRows('held').find((r) => r.part === 'skirt');
    const freeSkirt = stopRows('free').find((r) => r.part === 'skirt');
    const heldModel = modelBoundNames(join(root, 'held', 'build'), 'skirt');
    const heldAtt = held.rig?.skins.default.skirt?.skirt;
    const heldDelta = heldSkirt !== undefined && heldAtt !== undefined && 'type' in heldAtt ? (deltaRow(heldSkirt as unknown as Parameters<typeof deltaRow>[0], heldAtt).bones as string[]) : null;
    const drawn536 = ['hip', 'skirt_l0_d', 'skirt_l1_d', 'skirt_r0_d', 'skirt_r1_d'];
    const legs = (label: string): string => JSON.stringify(stopRows(label).filter((r) => r.part !== 'skirt').map((r) => [r.part, r.bones]));
    say(
      'RG536B_A_STOPPED_ROW_NAMES_THE_DRAWN_LINKS_THE_MODEL_BINDS_AND_AN_UNSTOPPED_ROW_IS_UNCHANGED',
      JSON.stringify(heldSkirt?.bones) === JSON.stringify(drawn536) &&
        JSON.stringify(heldModel) === JSON.stringify(drawn536) &&
        JSON.stringify(heldDelta) === JSON.stringify(drawn536) &&
        JSON.stringify(freeSkirt?.bones) === JSON.stringify(['hip', 'skirt_l0', 'skirt_l1', 'skirt_r0', 'skirt_r1']) &&
        heldSkirt?.max_influences === freeSkirt?.max_influences &&
        heldSkirt?.mean_influences === freeSkirt?.mean_influences &&
        legs('held') === legs('free') &&
        legs('free') === JSON.stringify([['leg_r', ['leg_r0', 'leg_r1']], ['leg_l', ['leg_l0', 'leg_l1']]]),
      `held: skirt row ${JSON.stringify(heldSkirt?.bones)}, delta reading ${JSON.stringify(heldDelta)}, skeleton.model.json bindings ${JSON.stringify(heldModel)}; free: skirt row ${JSON.stringify(freeSkirt?.bones)}; influences ${heldSkirt?.max_influences}/${heldSkirt?.mean_influences} held, ${freeSkirt?.max_influences}/${freeSkirt?.mean_influences} free; legs held ${legs('held')}, free ${legs('free')}`,
      'issue #536: the stops rebind a stopped link\'s weights onto <link>_d as the turn rebinds onto its twins, so the same rule — the row names what the emitted model binds — covers both, and a row no stop rebinds reads back what it always wrote',
    );

    // RG491 (Bar 2) — direct buildRig refusal on unresolved chain/bone/link, and rig stage refusal when rigc rejects a stop rule.
    const rawStop = (stops: unknown): PartsError | null =>
      refusals(() => buildRig({ ...(parseConfig(stopConfig()) as unknown as Record<string, unknown>), stops } as unknown as CharacterConfig, partsFile, images));
    const badChain = rawStop([{ chain: 'ghost', against: 'leg_r0', at: [54, 0], inward: 0, outward: 60 }]);
    const singleChain = rawStop([{ chain: 'hip', against: 'leg_r0', at: [54, 0], inward: 0, outward: 60 }]);
    const badAgainst = rawStop([{ chain: 'skirt_r', against: 'ghost', at: [54, 0], inward: 0, outward: 60 }]);
    const badLink = rawStop([{ chain: 'skirt_r', links: ['ghost'], against: 'leg_r0', at: [54, 0], inward: 0, outward: 60 }]);
    const selfStopFx = writeRigFixture(
      join(root, 'self-stop'),
      stopConfig([{ chain: 'skirt_r', against: 'skirt_r0', at: [54, 0], inward: 0, outward: 60, lower: { inward: 0, outward: 30 } }]),
      images,
      partsFile,
    );
    const selfStopOut = join(root, 'self-stop', 'rig');
    const selfStopRun = runCli(['rig', '--config', selfStopFx.config, '--parts', selfStopFx.parts, '--out', selfStopOut]);
    const selfStopLine = selfStopRun.out.split('\n').find((l) => l.includes('RIG_RIGC_GREEN')) ?? '';
    say(
      'RG491_AN_UNRESOLVED_STOP_BONE_IS_REFUSED_BY_BUILDRIG_AND_A_STOP_RIGC_REJECTS_STOPS_RIG_WITH_NOTHING_WRITTEN',
      codes(badChain) === 'RIG_NAME_RESOLVES config.stops[0].chain' &&
        codes(singleChain) === 'RIG_NAME_RESOLVES config.stops[0].chain' &&
        codes(badAgainst) === 'RIG_NAME_RESOLVES config.stops[0].against' &&
        codes(badLink) === 'RIG_NAME_RESOLVES config.stops[0].links[0]' &&
        selfStopRun.status === 1 &&
        selfStopLine.includes('stop "skirt_r"') &&
        selfStopLine.includes('hangs below "skirt_r0"') &&
        !existsSync(selfStopOut),
      `buildRig direct: unknown chain -> ${codes(badChain)}, single bone as chain -> ${codes(singleChain)}, unknown against -> ${codes(badAgainst)}, unknown link -> ${codes(badLink)}; rig CLI with against "skirt_r0" -> exit ${selfStopRun.status}, "${selfStopLine.trim().slice(0, 180)}", out exists: ${existsSync(selfStopOut)}`,
      'issue #404 (Bar 2): buildRig checks stop chains, links and against bones for callers that skip the loader, and rigc\'s own stop rules gate the build before anything is written',
    );

    // RG492 (Bar 3) — without stops, no byte moves; flattenRig maps <link>_d back to <link>'s setup frame with zero world gap.
    const plainA = buildRig(rigCfg(), rigParts(), rigImages());
    const plainB = buildRig({ ...rigCfg(), stops: undefined }, rigParts(), rigImages());
    const samePlain =
      rigJsonText(plainA.rig) === rigJsonText(plainB.rig) &&
      rigJsonText(plainA.motion) === rigJsonText(plainB.motion) &&
      rigJsonText(plainA.meshReport) === rigJsonText(plainB.meshReport) &&
      !rigJsonText(plainA.rig).includes('"stops"');
    const stoppedBuilt = buildRig(parseConfig(stopConfig(heldStops)), partsFile, images);
    const expandForWorld = (spec: RigSpec): RigSpec =>
      expandStops(spec as unknown as Parameters<typeof expandStops>[0], 'rig.json') as unknown as RigSpec;
    const flatStopped = flattenRig(stoppedBuilt.rig);
    const worldGap = worldGaps(setupWorld(expandForWorld(stoppedBuilt.rig), dependencies), setupWorld(expandForWorld(flatStopped), dependencies), 1e-5, dependencies);
    say(
      'RG492_WITHOUT_STOPS_NO_BYTE_MOVES_AND_FLATTENRIG_CARRIES_STOPPED_LINKS_WITH_ZERO_SETUP_WORLD_GAP',
      samePlain && worldGap.off.length === 0,
      `without stops: rig.json, motion.json and mesh_report.json byte-identical (${samePlain}), "stops" absent; flattenRig on the stopped rig: ${worldGap.off.length} object(s) off, max world gap ${worldGap.max.toExponential(2)}`,
      'issue #404 (Bar 3): a config without stops writes the bytes it always wrote, and flattenRig maps each <link>_d weight and slot back through its link\'s setup frame so the flat form places every vertex at the same setup world point',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #402: RG480 the dress fixture (fixtures/cloth.ts) proposed with `cloth.bottomwear.part: "dress"` builds through
 * the rig stage and rigc's gate, one lattice weighted to chest, hip and the skirt's trees — no mesh split — while the
 * same figure proposed without the field weights no vertex of the dress to a tree (the planted difference). How far
 * the trees reach into the bodice is printed, not barred: the figure is the lattice weighting's, measured here once.
 */
function runSkirtInsideRigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, proposalConfig, readPartSet, runCli, temp, writeProposeFixture }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'proposalConfig' | 'readPartSet' | 'runCli' | 'temp' | 'writeProposeFixture'
  >,
): void {
  const root = temp('skirt-inside-rig');
  try {
    const parts = join(root, 'parts');
    const fixture = dressParts(DRESS);
    writeProposeFixture(parts, fixture, DRESS_RIG);
    const P = readPartSet(parts);
    const hair: ClothRecipes = { 'back hair': clothRecipe()['back hair'], 'front hair': clothRecipe()['front hair'] };
    const build = (label: string, cloth: ClothRecipes): { status: number; out: string; dir: string } => {
      const prop = propose(P, undefined, null, DEFAULT_GRID_RULE, cloth, true, { noBust: 'historical fixture: no bust landmarks recorded' });
      const cfg = join(root, `${label}.json`);
      writeFileSync(cfg, JSON.stringify({ ...proposalConfig(fixture, prop), constraints: prop.constraints ?? [] }));
      const dir = join(root, `rig-${label}`);
      return { ...runCli(['rig', '--config', cfg, '--parts', parts, '--out', dir]), dir };
    };
    const named = build('named', { ...hair, bottomwear: { chains: 2, links: 2, wind: [1, 4], gravity: [2, 8], part: 'dress' } });
    const robe = build('robe', hair);
    type W = { bone: string; weight: number };
    const mesh = (dir: string): { weights: W[][]; uvs: number[]; height: number } | null => {
      if (!existsSync(join(dir, 'rig.json'))) return null;
      const r = JSON.parse(readFileSync(join(dir, 'rig.json'), 'utf8')) as { skins: Record<string, Record<string, Record<string, { weights?: W[][]; uvs?: number[]; height?: number }>>> };
      const m = r.skins.default?.dress?.dress;
      return m?.weights === undefined || m.uvs === undefined || m.height === undefined ? null : { weights: m.weights, uvs: m.uvs, height: m.height };
    };
    const tree = (ws: W[]): number => ws.filter((w) => w.bone.startsWith('skirt')).reduce((a, w) => a + w.weight, 0);
    const m = mesh(named.dir);
    const r0 = mesh(robe.dir);
    const onChest = m === null ? 0 : m.weights.filter((ws) => ws.some((w) => w.bone === 'chest')).length;
    const onTree = m === null ? 0 : m.weights.filter((ws) => tree(ws) > 0).length;
    // The image is the part's box padded equally above and below; a vertex's rig y is its top plus v times the height.
    const top = DRESS.y - (m === null ? 0 : (m.height - DRESS.h) / 2);
    const leak = m === null ? [] : m.weights.map((ws, i) => ({ y: top + m.uvs[2 * i + 1] * m.height, t: tree(ws) })).filter((v) => v.y < 164);
    const leakMax = leak.reduce((a, v) => Math.max(a, v.t), 0);
    say(
      'RG480_THE_DECLARED_DRESS_BUILDS_ONE_LATTICE_ON_CHEST_HIP_AND_ITS_TREES_WITH_NO_MESH_SPLIT',
      named.status === 0 && robe.status === 0 && m !== null && r0 !== null && onChest > 0 && onTree > 0 && r0.weights.every((ws) => tree(ws) === 0),
      `rig exit ${named.status} with the field, ${robe.status} without; the dress mesh with the field: ${m === null ? 'absent' : `${m.weights.length} vertices, ${onChest} weighted to chest, ${onTree} to a skirt tree`}; above the hip (y < 164): ${leak.length} vertices, ${leak.filter((v) => v.t > 0).length} carrying tree weight, at most ${pyRound(leakMax, 3)} of a vertex; without the field, vertices on a tree: ${r0 === null ? 'no mesh' : r0.weights.filter((ws) => tree(ws) > 0).length}`,
      "issue #402: the skirt's trees on part of a part need no split of the mesh — the rig stage weights one lattice by its segments, as it does the long-robe bottomwear — and the gate passes; the bodice is not held wholly to the chest (the printed reach), which is why the proposer never drafts this on a shape alone",
    );

    const partsFile = readParts(join(parts, 'parts.json'));
    const plantedPartsFile: PartsFile = {
      ...partsFile,
      parts: partsFile.parts.map((p) => (p.name === 'dress' ? { ...p, from: 'full:bottomwear' } : p)),
    };
    const images = new Map<string, Raster>();
    for (const p of partsFile.parts) images.set(p.name, readPng(join(parts, 'parts', `${p.name}.png`)));
    const hipY = 164;
    const weightOf = (ws: W[], bone: string): number => ws.find((w) => w.bone === bone)?.weight ?? 0;
    const firstTreeVertex = (wsList: W[][], coords: [number, number][]): string | null => {
      for (let i = 0; i < wsList.length; i++) {
        if (coords[i][1] >= hipY) continue;
        const hit = wsList[i].find((w) => w.bone.startsWith('skirt') && w.weight > 0);
        if (hit !== undefined) return `vertex ${i} at (${coords[i][0]}, ${coords[i][1]}): bone "${hit.bone}" (${hit.weight})`;
      }
      return null;
    };
    let bar12Ok = true;
    let maxCapDiff = 0;
    let plantedHit: string | null = null;
    for (const [chains, links] of [[2, 2], [4, 3]] as const) {
      const prop = propose(P, undefined, null, DEFAULT_GRID_RULE, {
        ...hair,
        bottomwear: { chains, links, wind: [1, 4], gravity: [2, 8], part: 'dress' },
      }, true, { noBust: 'historical fixture: no bust landmarks recorded' });
      const baseRaw: Record<string, unknown> = { ...proposalConfig(fixture, prop), constraints: prop.constraints ?? [] };
      const baseMeshes = prop.meshes as unknown as Record<string, Record<string, unknown>>;
      for (const floor of ['cut', 'continuous'] as const) {
        const buildCap = (maxInfluences: number, pf: PartsFile): { att: MeshAttachment; coords: [number, number][] } => {
          const raw = {
            ...baseRaw,
            meshes: {
              ...baseMeshes,
              dress: { ...baseMeshes.dress, influences: { maxInfluences, floor } },
            },
          };
          const { rig } = buildRig(parseConfig(raw), pf, images);
          const att = rig.skins.default.dress.dress as MeshAttachment;
          const ox = DRESS.x - (att.width - DRESS.w) / 2;
          const oy = DRESS.y - (att.height - DRESS.h) / 2;
          const coords: [number, number][] = [];
          for (let i = 0; i < att.weights.length; i++) {
            coords.push([Math.round(ox + att.uvs[2 * i] * att.width), Math.round(oy + att.uvs[2 * i + 1] * att.height)]);
          }
          return { att, coords };
        };
        const c5 = buildCap(5, partsFile);
        const c8 = buildCap(8, partsFile);
        const ref5 = buildCap(5, plantedPartsFile);
        const ref8 = buildCap(8, plantedPartsFile);
        if (firstTreeVertex(c5.att.weights, c5.coords) !== null || firstTreeVertex(c8.att.weights, c8.coords) !== null) bar12Ok = false;
        for (let i = 0; i < c5.coords.length; i++) {
          const [, wy] = c5.coords[i];
          if (wy < hipY) {
            const dc = Math.abs(weightOf(c8.att.weights[i], 'chest') - weightOf(c5.att.weights[i], 'chest'));
            const dh = Math.abs(weightOf(c8.att.weights[i], 'hip') - weightOf(c5.att.weights[i], 'hip'));
            maxCapDiff = Math.max(maxCapDiff, dc, dh);
            if (dc > 1e-4 || dh > 1e-4) bar12Ok = false;
          } else if (
            JSON.stringify(c5.att.weights[i]) !== JSON.stringify(ref5.att.weights[i]) ||
            JSON.stringify(c8.att.weights[i]) !== JSON.stringify(ref8.att.weights[i])
          ) {
            bar12Ok = false;
          }
        }
        if (chains === 4 && links === 3 && floor === 'cut') {
          plantedHit = firstTreeVertex(ref8.att.weights, ref8.coords);
        }
      }
    }
    // Bar 3: synthetic bust region on 4x3 declared dress (contour mode, cut floor) under a chest upward translation (dy = -10 px).
    const prop4x3 = propose(P, undefined, null, DEFAULT_GRID_RULE, {
      ...hair,
      bottomwear: { chains: 4, links: 3, wind: [1, 4], gravity: [2, 8], part: 'dress' },
    }, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const base4x3: Record<string, unknown> = { ...proposalConfig(fixture, prop4x3), constraints: prop4x3.constraints ?? [] };
    const base4x3Meshes = prop4x3.meshes as unknown as Record<string, Record<string, unknown>>;
    const base4x3Bones = prop4x3.bones as unknown as Array<Record<string, unknown>>;
    const buildBust = (maxInfluences: number, pf: PartsFile): { att: MeshAttachment; coords: [number, number][] } => {
      const { grid: _g, ...dressRest } = base4x3Meshes.dress;
      void _g;
      const raw = {
        ...base4x3,
        bones: [...base4x3Bones, { name: 'chest_jiggle', parent: 'chest', at: [100, 132] }],
        meshes: {
          ...base4x3Meshes,
          dress: {
            ...dressRest,
            influences: { maxInfluences, floor: 'cut' },
            contour: {
              tolerance: 0,
              margin: 1,
              spacing: 12,
              regions: [{ name: 'bust', shape: 'circle', cx: 100, cy: 132, r: 4, spacing: 12, band: 16, bone: 'chest_jiggle' }],
            },
          },
        },
      };
      const { rig } = buildRig(parseConfig(raw), pf, images);
      const att = rig.skins.default.dress.dress as MeshAttachment;
      const ox = DRESS.x - (att.width - DRESS.w) / 2;
      const oy = DRESS.y - (att.height - DRESS.h) / 2;
      const coords: [number, number][] = [];
      for (let i = 0; i < att.weights.length; i++) {
        coords.push([ox + att.uvs[2 * i] * att.width, oy + att.uvs[2 * i + 1] * att.height]);
      }
      return { att, coords };
    };
    const bustRatioDiff = (pf: PartsFile): { r5: number; r8: number; diff: number } => {
      const b5 = buildBust(5, pf);
      const b8 = buildBust(8, pf);
      const distFromBust = ([wx, wy]: [number, number]): number => edgeLength(wx - 100, wy - 132) - 4;
      const posedY = (att: MeshAttachment, coords: [number, number][], i: number): number => {
        const moveShare = att.weights[i]
          .filter((w) => w.bone === 'chest' || w.bone === 'chest_jiggle')
          .reduce((a, w) => a + w.weight, 0);
        return coords[i][1] - 10 * moveShare;
      };
      const edgeRatio = (b: { att: MeshAttachment; coords: [number, number][] }, u: number, v: number): number => {
        const rest = edgeLength(b.coords[u][0] - b.coords[v][0], b.coords[u][1] - b.coords[v][1]);
        const posed = edgeLength(b.coords[u][0] - b.coords[v][0], posedY(b.att, b.coords, u) - posedY(b.att, b.coords, v));
        return posed / rest;
      };
      let best = { r5: 1, r8: 1, diff: 0 };
      const tris = b5.att.triangles;
      for (let t = 0; t < tris.length; t += 3) {
        const edges: [number, number][] = [
          [tris[t], tris[t + 1]],
          [tris[t + 1], tris[t + 2]],
          [tris[t + 2], tris[t]],
        ];
        for (const [u, v] of edges) {
          if (b5.coords[u][1] >= hipY || b5.coords[v][1] >= hipY) continue;
          const du = distFromBust(b5.coords[u]);
          const dv = distFromBust(b5.coords[v]);
          const crossesOuterBand = (du > 0 && du < 16 && dv >= 16) || (dv > 0 && dv < 16 && du >= 16);
          if (!crossesOuterBand) continue;
          const r5 = edgeRatio(b5, u, v);
          const r8 = edgeRatio(b8, u, v);
          const diff = Math.abs(r8 - r5);
          if (diff >= best.diff) best = { r5, r8, diff };
        }
      }
      return best;
    };
    const bustFixed = bustRatioDiff(partsFile);
    const bustPlanted = bustRatioDiff(plantedPartsFile);
    say(
      'RG481_ON_A_DECLARED_DRESS_SKIRT_TREES_CARRY_NO_WEIGHT_ABOVE_THE_HIP_LINE_AND_HOLD_THE_BUST_BAND_RATIO_ACROSS_CAPS',
      bar12Ok && maxCapDiff <= 1e-4 && bustFixed.diff <= 1e-4 && plantedHit !== null && bustPlanted.diff > 1e-2,
      `above hip (wy < ${hipY}) across 2x2/4x3 x cut/continuous x cap 5/8: tree vertices = 0, max |w(cap 8) - w(cap 5)| = ${pyRound(maxCapDiff, 6)}; bust band edge ratio cap 5 = ${pyRound(bustFixed.r5, 6)}, cap 8 = ${pyRound(bustFixed.r8, 6)} (|diff| = ${pyRound(bustFixed.diff, 6)}); planted allSegs: first bodice tree hit [${plantedHit ?? 'none'}], bust ratio cap 5 = ${pyRound(bustPlanted.r5, 6)} vs cap 8 = ${pyRound(bustPlanted.r8, 6)} (|diff| = ${pyRound(bustPlanted.diff, 6)})`,
      'issue #417: on a declared dress (topwear drafted onto hip-rooted skirt chains), vertices above the hip line weight only against the torso segments, keeping bodice weights and circular region boundaries invariant under maxInfluences',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #364: RG200 the rig stage hands the recipe's constraints to rigc as the proposal wrote them, in order, and a
 * config's `cloth` block moves no byte the rig stage writes; the planted difference — the same config with its
 * constraints left out — must show in the bytes.
 */
function runClothRigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { clothBuild, temp }: Pick<RigSuiteDependencies, 'clothBuild' | 'temp'>,
): void {
  const root = temp('cloth-rig');
  try {
    const a = clothBuild(root, 'plain');
    const b = clothBuild(root, 'clothed', (cs) => cs, { cloth: clothRecipe() });
    const c = clothBuild(root, 'bare', () => []);
    const bytes = (d: string): string => ['rig.json', 'motion.json', 'mesh_report.json'].map((f) => (existsSync(join(d, f)) ? readFileSync(join(d, f), 'utf8') : `no ${f}`)).join('\n');
    const rig = existsSync(join(a.out, 'rig.json')) ? (JSON.parse(readFileSync(join(a.out, 'rig.json'), 'utf8')) as { constraints?: Array<Record<string, unknown>> }) : {};
    const handed = JSON.stringify(rig.constraints ?? null) === JSON.stringify(a.config.constraints);
    say(
      'RG200_THE_CLOTH_CONSTRAINTS_REACH_RIGC_AS_WRITTEN_AND_THE_CLOTH_BLOCK_MOVES_NO_RIG_BYTE',
      a.rig.status === 0 && b.rig.status === 0 && c.rig.status === 0 && handed && bytes(a.out) === bytes(b.out) && bytes(a.out) !== bytes(c.out),
      `rig exits ${a.rig.status}, ${b.rig.status}, ${c.rig.status}; rig.json's constraints are the config's, in order: ${handed} (${(rig.constraints ?? []).length}); with the cloth block, rig.json, motion.json and mesh_report.json ${bytes(a.out) === bytes(b.out) ? 'byte-identical' : 'DIFFERENT'}; with the constraints left out they differ: ${bytes(a.out) !== bytes(c.out)}`,
      'propose --cloth is the only reader of cloth; what it drafted reaches the rig through constraints and bones, which the config carries as written',
    );

    // RG201 — issue #372: the flat form of the swing's transforms. The fixture's swing stands under hip, which the
    // proposer drafts unturned, pointing straight down: setup rotation -90, and the recipe writes the rotate offset as
    // that rotation (src/cloth.ts), so spine-core's (rotation - offset) is 0 at rest. The flat form drops the rotation,
    // so by hand its offset is -90 - (-90) = 0; copied as written it would stay -90 and turn each tree 90 degrees. A
    // transform that reads its source in world space is outside the rule and is copied unchanged (the planted copy).
    const built = existsSync(join(a.out, 'rig.json')) ? (JSON.parse(readFileSync(join(a.out, 'rig.json'), 'utf8')) as RigSpec) : null;
    const offsets = (r: RigSpec | null): string[] => (r?.constraints ?? []).filter((k) => k.type === 'transform').map((k) => `${String(k.name)} ${JSON.stringify((k.properties as Record<string, { offset?: number }> | undefined)?.rotate?.offset ?? null)}`);
    const swingRot = built?.bones.find((bn) => bn.name === 'skirt_swing')?.rotation;
    const flatOffsets = built === null ? [] : offsets(flattenRig(built));
    const worldCopy = built === null ? null : ({ ...built, constraints: (built.constraints ?? []).map((k) => (k.type === 'transform' ? { ...k, localSource: false } : k)) } as RigSpec);
    const worldFlat = worldCopy === null ? [] : offsets(flattenRig(worldCopy));
    say(
      'RG201_THE_FLAT_FORM_CARRIES_A_LOCAL_ADDITIVE_TRANSFORM_S_OFFSET_BY_ITS_SOURCE_S_DROPPED_ROTATION',
      built !== null && swingRot === -90 && offsets(built).length > 0 && offsets(built).every((o) => o.endsWith(' -90')) && flatOffsets.length === offsets(built).length && flatOffsets.every((o) => o.endsWith(' 0')) && worldFlat.every((o) => o.endsWith(' -90')) && worldFlat.length === flatOffsets.length,
      `skirt_swing's setup rotation ${swingRot}; built offsets [${offsets(built).join(', ')}]; flat [${flatOffsets.join(', ')}]; planted, the same with localSource false: flat [${worldFlat.join(', ')}]`,
      "issue #372: the chain suite holds each example's flat form to render as the built rig (CH12); wind is the first example with the recipe's swing, and its flat form, the swing offsets copied, drew every skirt tree 90 degrees off — 252 levels at the setup pose",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #348: config.bones' `inherit` reaches rig.json as written, on the shoe-on-a-shin fixture (fixtures/rig.ts,
 * every figure derived there): `foot` under `shin`, which its tip turns -90 degrees.
 */
function runInheritRigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig }: Pick<RigSuiteDependencies, 'buildRig'>,
): void {
  const built = (inherit?: string, edit: (c: Record<string, unknown>) => void = () => {}): RigOutput => {
    const c = shoeConfig(inherit, false);
    edit(c);
    return buildRig(parseConfig(c), shoeParts(), shoeImages());
  };
  const bone = (r: RigOutput, n: string): string => JSON.stringify(r.rig.bones.find((b) => b.name === n) ?? null);
  const rest = (r: RigOutput): string => JSON.stringify({ ...r.rig, bones: r.rig.bones.filter((b) => b.name !== 'foot') });
  const plain = built();
  const dropped = built('noRotationOrReflection');
  const only = built('onlyTranslation');
  const scaled = built('noScale');
  const flat = flattenRig(dropped.rig).bones.find((b) => b.name === 'foot');
  say(
    'RG139_A_DECLARED_INHERIT_REACHES_RIG_JSON_AS_WRITTEN_AND_ITS_ROTATION_IS_READ_OFF_RIG_CS_POSER_WHILE_AN_ABSENT_ONE_WRITES_NO_KEY',
    bone(plain, 'foot') === '{"name":"foot","parent":"shin","rotation":90,"x":20,"y":0}' &&
      !JSON.stringify(plain.rig).includes('"inherit"') &&
      bone(dropped, 'foot') === '{"name":"foot","parent":"shin","x":20,"y":0,"inherit":"noRotationOrReflection"}' &&
      bone(only, 'foot') === '{"name":"foot","parent":"shin","x":20,"y":0,"inherit":"onlyTranslation"}' &&
      bone(scaled, 'foot') === '{"name":"foot","parent":"shin","rotation":90,"x":20,"y":0,"inherit":"noScale"}' &&
      [dropped, only, scaled].every((r) => rest(r) === rest(plain)) &&
      JSON.stringify(plain.rig.skins.default.shoe) === '{"shoe":{"image":"shoe.png","x":0,"y":-3}}' &&
      flat?.inherit === 'noRotationOrReflection',
    `foot: absent ${bone(plain, 'foot')}; noRotationOrReflection ${bone(dropped, 'foot')}; onlyTranslation ${bone(only, 'foot')}; noScale ${bone(scaled, 'foot')}; everything but foot identical to the absent build: ${[dropped, only, scaled].map((r) => rest(r) === rest(plain)).join(', ')}; shoe ${JSON.stringify(plain.rig.skins.default.shoe)}; "inherit" in the absent rig.json: ${JSON.stringify(plain.rig).includes('"inherit"')}; flattenRig keeps ${String(flat?.inherit)}`,
    "issue #348, by hand (fixtures/rig.ts): under a shin turned -90, a foot inheriting normally stands upright with local rotation 90; a mode that drops the parent's rotation puts it upright with none, and noScale, which keeps the rotation, needs the 90 again — each read off rig-c's poser, not a table of modes here. The shoe region is (0, -3) in every case, and only the declared bone's own row moves; absent, no key is written (the chain suite holds the four examples' rig.json bytes)",
  );

  // RG140 — the idle keys foot and the shoe is a mesh weighted to it, so foot gets a control: the mode goes on the control.
  const ctl = built('noRotationOrReflection', (c) => {
    c.meshes = { shoe: { grid: 8, r: 8, segments: [['foot', [14, 31], [26, 31]]] } };
    c.regions = { leg: 'shin' };
    ((c.motion as Record<string, unknown>).tracks as unknown[]).push({ bone: 'foot', prop: 'rotate', amp: 1, period: 4, phase: 0 });
  });
  const ctlPlain = built(undefined, (c) => {
    c.meshes = { shoe: { grid: 8, r: 8, segments: [['foot', [14, 31], [26, 31]]] } };
    c.regions = { leg: 'shin' };
    ((c.motion as Record<string, unknown>).tracks as unknown[]).push({ bone: 'foot', prop: 'rotate', amp: 1, period: 4, phase: 0 });
  });
  say(
    'RG140_WHERE_THE_IDLE_GIVES_THE_BONE_A_CONTROL_THE_MODE_GOES_ON_THE_CONTROL_AND_THE_BONE_UNDER_IT_INHERITS_NORMALLY',
    ctl.rig.bones.map((b) => b.name).join(',') === 'root,shin,foot_ctl,foot,tail' &&
      bone(ctl, 'foot_ctl') === '{"name":"foot_ctl","parent":"shin","x":20,"y":0,"inherit":"noRotationOrReflection"}' &&
      bone(ctl, 'foot') === '{"name":"foot","parent":"foot_ctl","x":0,"y":0}' &&
      bone(ctlPlain, 'foot_ctl') === '{"name":"foot_ctl","parent":"shin","rotation":90,"x":20,"y":0}' &&
      bone(ctlPlain, 'foot') === '{"name":"foot","parent":"foot_ctl","x":0,"y":0}',
    `bones ${ctl.rig.bones.map((b) => b.name).join(',')}; declared: foot_ctl ${bone(ctl, 'foot_ctl')}, foot ${bone(ctl, 'foot')}; absent: foot_ctl ${bone(ctlPlain, 'foot_ctl')}, foot ${bone(ctlPlain, 'foot')}`,
    "issue #348: the control stands between the declared parent and the bone and takes the idle's keys, so it is the bone the parent's rotation reaches; on the bone itself the mode would also drop the control's keyed rotation, and the idle would stop turning it",
  );
}

/**
 * Issue #183: `config.motion.animations_from` names a file of rig-c motion-spec
 * animations, written into `motion.json` beside the idle as read. The fixture
 * rig's `body` is a declared bone the idle does not key, so an animation
 * turning it is one rigc can build; `tail` is a bone no config declares.
 */
function runAnimationsFromCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, codes, lastLines, POSE_BAR, refusals, rigCfg, runCli, suiteRigc, temp, writeRigFixture }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'lastLines' | 'POSE_BAR' | 'refusals' | 'rigCfg' | 'runCli' | 'suiteRigc'
    | 'temp' | 'writeRigFixture'
  >,
): void {
  const dir = temp('animations-from');
  try {
    const nod = { duration: 1, tracks: [{ bone: 'body', property: 'rotate', keys: [{ t: 0, v: [0], ease: 'shut' }, { t: 0.5, v: [6] }, { t: 1, v: [0] }] }] };
    const fixture = (name: string, animations: Record<string, unknown> | null): { config: string; parts: string; out: string } => {
      const c = rigConfig();
      if (animations !== null) (c.motion as Record<string, unknown>).animations_from = 'anims/extra.json';
      const f = writeRigFixture(join(dir, name), c);
      if (animations !== null) {
        mkdirSync(join(dir, name, 'anims'), { recursive: true });
        writeFileSync(join(dir, name, 'anims', 'extra.json'), `${JSON.stringify({ spec: 'rigc-motion/1', animations }, null, 2)}\n`);
      }
      return { ...f, out: join(dir, name, 'out') };
    };
    const read = (path: string): string => (existsSync(path) ? readFileSync(path, 'utf8') : 'absent');

    // RG72 — absent writes the idle's motion byte for byte; present changes motion.json alone, and only by the animations after the idle.
    const green: RigcRunner = () => ({ status: 0, out: '' });
    const scratch = join(dir, 'scratch');
    const absent = fixture('absent', null);
    const present = fixture('present', { nod, wink: { duration: 0.5, tracks: [] } });
    const absentLog: string[] = [];
    rigStage({ config: absent.config, parts: absent.parts, out: absent.out }, green, scratch, line => absentLog.push(line));
    rigStage({ config: present.config, parts: present.parts, out: present.out }, green, scratch, () => {});
    const idleOnly = rigJsonText(buildRig(rigCfg(), rigParts(), rigImages(), undefined, DEFAULT_IDLE_KEYS).motion);
    const absentSame = read(join(absent.out, 'motion.json')) === idleOnly;
    const othersSame = ['rig.json', 'mesh_report.json'].every((f) => read(join(absent.out, f)) === read(join(present.out, f)));
    const written = JSON.parse(read(join(present.out, 'motion.json'))) as { animations: Record<string, unknown> } & Record<string, unknown>;
    const idleParsed = JSON.parse(idleOnly) as { animations: Record<string, unknown> } & Record<string, unknown>;
    const { animations: wa, ...wrest } = written;
    const { animations: ia, ...irest } = idleParsed;
    const merged = Object.keys(wa).join() === 'idle,nod,wink' && JSON.stringify(wa.idle) === JSON.stringify(ia.idle) && JSON.stringify(wa.nod) === JSON.stringify(nod) && JSON.stringify(wrest) === JSON.stringify(irest);
    const presentDiffers = read(join(present.out, 'motion.json')) !== idleOnly;
    say(
      'RG72_NO_ANIMATIONS_FROM_WRITES_THE_IDLE_BYTE_FOR_BYTE_AND_A_FILE_ADDS_ITS_ANIMATIONS_AFTER_IT_AS_WRITTEN',
      absentSame && othersSame && merged && presentDiffers,
      `absent: motion.json ${absentSame ? 'byte-identical to' : 'DIFFERS from'} buildRig's own idle motion; present (nod, wink): rig.json and mesh_report.json ${othersSame ? 'byte-identical to absent' : 'DIFFER'}, motion.json ${presentDiffers ? 'differs' : 'IDENTICAL, so the merge wrote nothing'}, animations ${Object.keys(wa).join(', ')}, idle ${JSON.stringify(wa.idle) === JSON.stringify(ia.idle) ? 'unchanged' : 'CHANGED'}, nod ${JSON.stringify(wa.nod) === JSON.stringify(nod) ? 'as written' : 'CHANGED'}, every other key ${JSON.stringify(wrest) === JSON.stringify(irest) ? 'unchanged' : 'CHANGED'}`,
      'issue #183: a config that names no file writes what it wrote before the field existed, so no build changes; a file adds its animations after the idle and touches nothing else — the gate, not this package, judges them',
    );

    // RG73 — through rigc: the merged animation builds green; one keying a bone the rig lacks is rigc's refusal, and nothing is written.
    const gated = fixture('gated', { nod });
    const ok = runCli(['rig', '--config', gated.config, '--parts', gated.parts, '--out', gated.out]);
    const okAnims = Object.keys((JSON.parse(read(join(gated.out, 'motion.json')) === 'absent' ? '{"animations":{}}' : read(join(gated.out, 'motion.json'))) as { animations: Record<string, unknown> }).animations).join();
    const beside = ok.out.split('\n').find((l) => l.includes('animations beside the idle')) ?? 'no line';
    const stray = fixture('stray', { nod: { ...nod, tracks: [{ ...nod.tracks[0], bone: 'tail' }] } });
    const red = runCli(['rig', '--config', stray.config, '--parts', stray.parts, '--out', stray.out]);
    const redLine = red.out.split('\n').find((l) => l.includes('RIG_RIGC_GREEN')) ?? 'no RIG_RIGC_GREEN line';
    say(
      'RG73_A_MERGED_ANIMATION_GATES_GREEN_THROUGH_RIGC_AND_ONE_ON_A_BONE_THE_RIG_LACKS_IS_RIGCS_REFUSAL',
      ok.status === 0 && okAnims === 'idle,nod' && beside.trim().endsWith(': nod') &&
        red.status !== 0 && redLine.includes('"tail"') && !existsSync(join(stray.out, 'motion.json')),
      `nod on body -> rig exit ${ok.status}, motion.json animations ${okAnims || 'none'}; "${beside.trim().replace(dir, '<dir>')}"; planted, nod on "tail" -> exit ${red.status}, ${redLine.trim().slice(0, 240)}…; motion.json written: ${existsSync(join(stray.out, 'motion.json'))}`,
      'issue #183: the merge is not a bypass — the animations go through the one gate the idle goes through, so a key on a bone the rig does not have is refused in rigc\'s words and emit-only-after-green holds',
    );
    const notice = '  Side clips have not been measured for texture stretch. Run rig-parts check --clip-stretch <scene.json> to measure them.';
    const tail = lastLines(ok.out, 2);
    const wrote = `rig-parts rig: wrote ${join(gated.out, 'rig.json')}, motion.json, mesh_report.json and ${rigImages().size} image(s) under ${join(gated.out, 'images')}`;
    say('RG1623_SIDE_CLIP_NOTICE_IS_ON_GREEN_RIG_IMMEDIATELY_BEFORE_THE_EXISTING_WROTE_LINE',
      ok.status === 0 && tail[0] === notice && tail[1] === wrote && ok.out.split('\n').filter(line => line === notice).length === 1 &&
        !absentLog.includes(notice) && red.status === 1 && !red.out.includes(notice),
      `clips exit ${ok.status}, final lines ${JSON.stringify(tail)}; no clips notice ${absentLog.includes(notice)}; refused exit ${red.status}, notice ${red.out.includes(notice)}`,
      'issue #1623: the existing producer line stays terminal, with a single preceding notice when side clips were written');

    const sliderNotice = '  Slider dial ranges have not been measured for texture stretch. Run rig-parts check on this rig or rig-parts check --clip-stretch <scene.json>.';
    const dial = writeRigFixture(join(dir, 'dial-notice'), constraintConfig([
      { type: 'slider', name: 'idle_dial', animation: 'idle', bone: SCENE_TARGET.name, property: 'rotate', local: true, from: 0, max: 12 },
    ]));
    const dialInput = { ...dial, out: join(dir, 'dial-notice', 'out') };
    const dialLog: string[] = [];
    rigStage(dialInput, green, scratch, line => dialLog.push(line));
    const refusedDialLog: string[] = [];
    const refusedDial = refusals(() => rigStage({ ...dialInput, out: join(dir, 'dial-notice', 'refused') },
      () => ({ status: 1, out: '  FAIL  CORE_PLANT: test gate refusal' }), scratch, line => refusedDialLog.push(line)));
    say('RG1627_ONLY_A_GREEN_RIG_WITH_A_SLIDER_PRINTS_THE_DIAL_NOTICE',
      dialLog.at(-2) === sliderNotice && dialLog.at(-1)?.startsWith('rig-parts rig: wrote ') === true &&
        dialLog.filter(line => line === sliderNotice).length === 1 && !dialLog.includes(notice) &&
        !absentLog.includes(sliderNotice) && !ok.out.includes(sliderNotice) &&
        refusedDial?.problems.some(({ code }) => code === 'RIG_RIGC_GREEN') === true && !refusedDialLog.includes(sliderNotice),
      `green slider tail ${JSON.stringify(dialLog.slice(-2))}; plain and side-only notice ${absentLog.includes(sliderNotice) || ok.out.includes(sliderNotice)}; refused slider ${codes(refusedDial)}`,
      'issue #1627: a slider declaration triggers the notice on the emitting route even when it binds the idle');

    // RG74 — check names the others on one line, which says the fold bar reads them and every other bar the idle; a rig of the idle alone prints no such line.
    const chk = runCli(['check', '--rig', gated.out, '--parts', gated.parts, '--out', join(dir, 'gated', 'check')]);
    const lines = chk.out.split('\n');
    const besideLines = lines.filter((l) => l.trim().startsWith('beside the idle:'));
    const loopLine = lines.find((l) => l.trim().startsWith('loop:'))?.trim() ?? 'no loop line';
    const none = besideIdleLine([]);
    // rigc's own count of the skeleton it built from the packed pages: the idle and nod.
    const built = lines.filter((l) => l.includes(' animations=2 '));
    say(
      'RG74_CHECK_NAMES_THE_ANIMATIONS_BESIDE_THE_IDLE_ON_ONE_LINE_AND_WHICH_BAR_READS_THEM',
      besideLines.length === 1 && besideLines[0].includes('1 animation(s), nod') && besideLines[0].includes(`${FOLD_LINE} reads each for folds, every other bar here reads the idle`) && loopLine.startsWith('loop: idle ') && built.length > 0 && none === null,
      `check on the rig with nod -> exit ${chk.status}; ${besideLines.length} beside line(s): "${besideLines[0]?.trim() ?? ''}"; ${loopLine}; rigc's gate lines naming animations=2: ${built.length}; planted, no animation beside the idle -> ${none === null ? 'no line' : `"${none}"`}`,
      'issue #183: every bar but one reads the idle (the loop, the seam, the frames rigc renders with --animation idle); the others were built and gated, which the gate line says, and since issue #320 read for folds (CK243), and the line says which bar reads them rather than leaving a reader to infer it',
    );

    // RG75 — a file the loader refuses stops the rig stage before rigc runs, and nothing is written.
    const idled = fixture('idled', { idle: { duration: 1, tracks: [] } });
    const refused = runCli(['rig', '--config', idled.config, '--parts', idled.parts, '--out', idled.out]);
    const fail = refused.out.split('\n').filter((l) => l.includes('FAIL'));
    say(
      'RG75_A_FILE_THE_LOADER_REFUSES_STOPS_RIG_BEFORE_RIGC_AND_WRITES_NOTHING',
      refused.status !== 0 && fail.length === 1 && fail[0].includes('CONFIG_ANIMATION_NAME_FREE') && !refused.out.includes('rigc build') && !existsSync(idled.out),
      `an animation named idle -> exit ${refused.status}, ${fail.length} FAIL line(s): ${fail[0]?.trim().replace(dir, '<dir>').slice(0, 200) ?? 'none'}; rigc ran: ${refused.out.includes('rigc build')}; --out exists: ${existsSync(idled.out)}`,
      'issue #183: the idle is the config\'s, so a second one would replace it or be replaced without a word; the loader refuses it before anything runs',
    );

    // RG99 — issue #317: the sign the recipe states, read off rigc's posed geometry. By hand (fixtures/rig.ts): `hem0`
    // at world (-6, 26) with `hem1` 8 along its unturned x axis, at (2, 26); `eye` at (-3, 12) under the unturned
    // `body`. A `rotate` key of +90 on `hem0` turns that (8, 0) counter-clockwise in y-up space to (0, 8), so `hem1`
    // poses at (-6, 34) — up and to the left on the image; -90 puts it at (-6, 18), down and to the left, the planted
    // sign that must land elsewhere. A `translatey` key of +2 on `eye` moves it to (-3, 14): up, in its parent's axes.
    const signs = fixture('signs', {
      sign_plus: { duration: 0, tracks: [{ bone: 'hem0', property: 'rotate', keys: [{ t: 0, v: [90] }] }] },
      sign_minus: { duration: 0, tracks: [{ bone: 'hem0', property: 'rotate', keys: [{ t: 0, v: [-90] }] }] },
      sign_up: { duration: 0, tracks: [{ bone: 'eye', property: 'translatey', keys: [{ t: 0, v: [2] }] }] },
    });
    const signRig = runCli(['rig', '--config', signs.config, '--parts', signs.parts, '--out', signs.out]);
    const rigc = suiteRigc();
    const signBuild = signRig.status === 0 ? spawnSync(rigc, ['build', '--rig', join(signs.out, 'rig.json'), '--motion', join(signs.out, 'motion.json'), '--out', join(dir, 'signs', 'build'), ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 26 }).status : null;
    const posed = (animation: string, bone: string): [number, number] | string => {
      if (signBuild !== 0) return `not built (rig exit ${signRig.status}, rigc build exit ${signBuild})`;
      const out = join(dir, 'signs', `render-${animation}`);
      const r = spawnSync(rigc, ['render', '--candidate', join(dir, 'signs', 'build'), '--animation', animation, '--geometry', '--out', out], { encoding: 'utf8', maxBuffer: 1 << 26 });
      const at = join(out, animation, GEOMETRY_FILE);
      if (r.status !== 0 || !existsSync(at)) return `rigc render exit ${r.status}`;
      const b = (JSON.parse(readFileSync(at, 'utf8')) as { frames: Array<{ bones: GeometryBone[] }> }).frames[0]?.bones.find((x) => x.name === bone);
      return b === undefined ? `no bone ${bone} in frame 0` : [b.worldX, b.worldY];
    };
    const near = (got: [number, number] | string, want: [number, number]): boolean => typeof got !== 'string' && Math.abs(got[0] - want[0]) <= POSE_BAR && Math.abs(got[1] - want[1]) <= POSE_BAR;
    const shown = (got: [number, number] | string): string => (typeof got === 'string' ? got : `(${got[0].toFixed(4)}, ${got[1].toFixed(4)})`);
    const plus = posed('sign_plus', 'hem1');
    const minus = posed('sign_minus', 'hem1');
    const up = posed('sign_up', 'eye');
    say(
      'RG99_A_POSITIVE_ROTATE_TURNS_COUNTER_CLOCKWISE_Y_UP_AND_A_POSITIVE_TRANSLATEY_RAISES',
      near(plus, [-6, 34]) && near(minus, [-6, 18]) && near(up, [-3, 14]),
      `hem1 under hem0 rotate +90 -> ${shown(plus)} (by hand (-6, 34)); planted, -90 -> ${shown(minus)} (by hand (-6, 18)); eye under translatey +2 -> ${shown(up)} (by hand (-3, 14)); world units, y up, bar ${POSE_BAR}`,
      "issue #317: the named-animation recipe states that a rotate key turns a bone counter-clockwise in the rig's y-up space and that translatey is y up in the parent's axes; this holds the statement to rigc's own poser, and the opposite sign lands a link's length away",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #161, unit 1: the distance rule's declared exponent, `w = 1/(d + r)^exponent`, in all three mesh modes.
 * The fixture is the rig fixture's (fixtures/rig.ts): `cloth` weighted to the chain `hem`, whose segments are
 * hem0 (14, 14)->(22, 14) and hem1 (22, 14)->(30, 14), r 8, and the vertex at uv (0.333333, 0.5) is rig (14, 14):
 * d = 0 to hem0, d = 8 to hem1.
 */
function runExponentCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { autoRigConfig, buildRig, clothMask, rigCfg }: Pick<RigSuiteDependencies,
    | 'autoRigConfig' | 'buildRig' | 'clothMask' | 'rigCfg'
  >,
): void {
  const segs = [
    { bone: 'hem0', a: [14, 14] as [number, number], b: [22, 14] as [number, number] },
    { bone: 'hem1', a: [22, 14] as [number, number], b: [30, 14] as [number, number] },
  ];
  const contourCloth = (extra: Record<string, unknown>): Record<string, unknown> => ({ contour: { tolerance: 0, margin: 1, spacing: 4 }, r: 8, segments: ['hem'], ...extra });
  const lattice = (extra: Record<string, unknown>): ReturnType<typeof buildRig> => buildRig(rigCfg((c) => Object.assign((c.meshes as Record<string, Record<string, unknown>>).cloth, extra)), rigParts(), rigImages());
  const contour = (extra: Record<string, unknown>): ReturnType<typeof buildRig> => buildRig(rigCfg((c) => ((c.meshes as Record<string, unknown>).cloth = contourCloth(extra))), rigParts(), rigImages());
  const auto = (extra: Record<string, unknown>): ReturnType<typeof buildRig> => buildRig(parseConfig(autoRigConfig((c) => Object.assign((c.meshes as Record<string, Record<string, unknown>>).cloth, extra))), rigParts(), rigImages());
  const texts = (r: ReturnType<typeof buildRig>): string => [rigJsonText(r.rig), rigJsonText(r.motion), rigJsonText(r.meshReport)].join('\n');
  const cloth = (r: ReturnType<typeof buildRig>): MeshAttachment => r.rig.skins.default.cloth.cloth as MeshAttachment;
  const at = (r: ReturnType<typeof buildRig>): string => {
    const m = cloth(r);
    for (let i = 0; i < m.uvs.length / 2; i++) if (m.uvs[2 * i] === 0.333333 && m.uvs[2 * i + 1] === 0.5) return JSON.stringify(m.weights[i].map((e) => [e.bone, e.weight]));
    return 'no vertex at uv (0.333333, 0.5)';
  };
  const echo = (r: ReturnType<typeof buildRig>): string => {
    const row = r.meshReport.find((m) => m.part === 'cloth') as Record<string, unknown> | undefined;
    return row === undefined ? 'no row' : 'exponent' in row ? `exponent ${String(row.exponent)}` : 'no exponent key';
  };
  const runs = { lattice, contour, auto };
  const absent = Object.fromEntries(Object.entries(runs).map(([k, f]) => [k, f({})])) as Record<keyof typeof runs, ReturnType<typeof buildRig>>;
  const two = Object.fromEntries(Object.entries(runs).map(([k, f]) => [k, f({ exponent: 2 })])) as Record<keyof typeof runs, ReturnType<typeof buildRig>>;
  const four = Object.fromEntries(Object.entries(runs).map(([k, f]) => [k, f({ exponent: 4 })])) as Record<keyof typeof runs, ReturnType<typeof buildRig>>;
  const modes = Object.keys(runs) as Array<keyof typeof runs>;

  // RG63 — absent: the weight RG01 derives by hand, and no mode's row carries the key.
  say(
    'RG63_A_MESH_THAT_DECLARES_NO_EXPONENT_IS_WEIGHTED_BY_THE_SQUARE_AND_ITS_ROW_CARRIES_NO_EXPONENT_IN_EVERY_MODE',
    at(absent.lattice) === '[["hem0",0.8],["hem1",0.2]]' && modes.every((k) => echo(absent[k]) === 'no exponent key'),
    `lattice vertex at rig (14, 14): ${at(absent.lattice)}; rows: ${modes.map((k) => `${k} ${echo(absent[k])}`).join(', ')}`,
    'the positive control: by hand, w = 1/(0 + 8)^2 = 1/64 against 1/(8 + 8)^2 = 1/256, normalised 0.8 / 0.2 (fixtures/rig.ts); a row with a key nobody declared would change the bytes of every build that declares nothing',
  );

  // RG64 — a declared exponent moves the hand-computed weight, in the lattice; 1.5 takes Math.pow off the integers.
  const half = lattice({ exponent: 1.5 });
  say(
    'RG64_A_DECLARED_EXPONENT_GIVES_THE_WEIGHT_COMPUTED_BY_HAND_AND_IS_ECHOED_IN_THE_ROW',
    at(four.lattice) === '[["hem0",0.94118],["hem1",0.05882]]' && echo(four.lattice) === 'exponent 4' && at(half) === '[["hem0",0.7388],["hem1",0.2612]]' && echo(half) === 'exponent 1.5' && texts(four.lattice) !== texts(absent.lattice),
    `exponent 4: ${at(four.lattice)}, row ${echo(four.lattice)}; exponent 1.5: ${at(half)}, row ${echo(half)}; bytes against absent: ${texts(four.lattice) === texts(absent.lattice) ? 'the SAME' : 'different'}`,
    'by hand: at exponent 4, 1/8^4 : 1/16^4 = 16 : 1, so hem0 16/17 = 0.941176... -> 0.94118 and hem1 1 - 0.94118 = 0.05882; at 1.5, 8^1.5 = 16 sqrt 2 and 16^1.5 = 64, so 64 : 16 sqrt 2 = 2 sqrt 2 : 1, hem0 2 sqrt 2 / (2 sqrt 2 + 1) = 0.738796... -> 0.7388 (5 places, written 0.7388) and hem1 1 - 0.7388 = 0.2612',
  );

  // RG65 — the contour and automatic modes read the declaration: every vertex is the definition at exponent 4.
  const cm = contourMesh('cloth', clothMask(), { threshold: ART_ALPHA, tolerance: 0, margin: 1, spacing: 4, regions: [] });
  let contourMiss = 'the contour mesh was refused';
  if (!Array.isArray(cm)) {
    const got = cloth(four.contour).weights.map((v) => JSON.stringify(v.map((e) => [e.bone, e.weight])));
    const want = cm.vertices.map(([x, y]) => {
      const li = localInfluences([x + 6, y + 6], segs, 8, [], DEFAULT_LIMITS, 4);
      return 'first' in li ? 'overlap' : JSON.stringify(writtenShares(li).map((e) => [e.bone, e.weight]));
    });
    contourMiss = got.length !== want.length ? `${got.length} vertices written, ${want.length} traced` : `${got.filter((g, i) => g !== want[i]).length} of ${got.length} vertices off the definition`;
  }
  const spec = (parseConfig(autoRigConfig()).meshes.cloth as { auto: AutoSpec }).auto;
  const src = autoSource('cloth', clothMask(), spec);
  let autoMiss = 'the source was refused';
  if (!Array.isArray(src)) {
    const ref = four.auto.autoMotion[0]?.reference.weights ?? [];
    const got = ref.map((v) => JSON.stringify(v.map((e) => [e.bone, e.weight])));
    const want = src.vertices.map(([x, y]) => JSON.stringify(roundShares(influences([x + 6, y + 6], segs, 8, spec.influences, 4)).map((e) => [e.bone, e.weight])));
    autoMiss = got.length !== want.length ? `${got.length} source vertices bound, ${want.length} traced` : `${got.filter((g, i) => g !== want[i]).length} of ${got.length} source vertices off the definition`;
  }
  say(
    'RG65_THE_CONTOUR_AND_AUTOMATIC_MODES_WEIGHT_EVERY_VERTEX_BY_THE_DECLARED_EXPONENT',
    contourMiss.startsWith('0 of ') && autoMiss.startsWith('0 of ') && echo(four.contour) === 'exponent 4' && echo(four.auto) === 'exponent 4' && texts(four.contour) !== texts(absent.contour) && texts(four.auto) !== texts(absent.auto),
    `contour at exponent 4: ${contourMiss}, row ${echo(four.contour)}; auto at exponent 4: ${autoMiss}, row ${echo(four.auto)}; planted (absent) against exponent 4: contour ${texts(four.contour) === texts(absent.contour) ? 'the SAME bytes' : 'different bytes'}, auto ${texts(four.auto) === texts(absent.auto) ? 'the SAME bytes' : 'different bytes'}`,
    'a mode that ran at 2 while the config said 4 would be the silent default the doctrine forbids; the definition is influences() at exponent 4 at each traced vertex (rig = part + 6, the box less the pad), rounded as each mode writes it — the contour mode by writtenShares, the automatic mode\'s source (the reference its motion gate reads) by roundShares under the author\'s cap and floor',
  );

  // RG66 — 2 declared is absent, byte for byte, in every mode.
  const same = modes.map((k) => {
    const strip = (t: string): string => t.replace(/,\n? *"exponent": 2/g, '');
    return { k, weights: JSON.stringify(cloth(two[k]).weights) === JSON.stringify(cloth(absent[k]).weights), rest: strip(texts(two[k])) === texts(absent[k]) };
  });
  say(
    'RG66_EXPONENT_2_DECLARED_WRITES_THE_WEIGHTS_AND_FILES_OF_NO_EXPONENT_BUT_FOR_THE_ECHO',
    same.every((x) => x.weights && x.rest) && modes.every((k) => echo(two[k]) === 'exponent 2'),
    same.map((x) => `${x.k}: weights ${x.weights ? 'identical' : 'DIFFERENT'}, every other byte ${x.rest ? 'identical' : 'DIFFERENT'}, row ${echo(two[x.k])}`).join('; '),
    'at 2 the weight is the multiply (d + r) * (d + r), never Math.pow (src/weights.ts, DISTANCE_EXPONENT), so declaring today\'s rule moves no weight; the only byte that differs is the row\'s echo of what was declared',
  );
}

/**
 * Issue #284: the cut made the author's — `meshes.<part>.influences`, a cap (`maxInfluences`, a whole number or
 * `"none"`) and the floor's form (`"cut"` or `"continuous"`), in the lattice and contour modes. The fixture is the rig
 * fixture's cloth (fixtures/rig.ts) with six single bones under `body` and six explicit segments round its vertex at
 * uv (0.333333, 0.5), rig (14, 14), each ending one or two px from it: w1 at (15, 14) and w2 at (13, 14), d = 1; w3 at
 * (16, 14), w4 at (12, 14), w5 at (14, 16), w6 at (14, 12), d = 2 (each segment runs away from the vertex, so its
 * nearest point is its origin). With r 0 the raw weights are 1/d^2: 1, 1, 1/4, 1/4, 1/4, 1/4, and the stable sort
 * keeps that order.
 */
function runInfluencesCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, clothMask, rigCfg }: Pick<RigSuiteDependencies, 'buildRig' | 'clothMask' | 'rigCfg'>,
): void {
  const SIX: Array<[string, [number, number], [number, number]]> = [
    ['w1', [15, 14], [16, 14]],
    ['w2', [13, 14], [12, 14]],
    ['w3', [16, 14], [17, 14]],
    ['w4', [12, 14], [11, 14]],
    ['w5', [14, 16], [14, 17]],
    ['w6', [14, 12], [14, 11]],
  ];
  const sixBones = (c: Record<string, unknown>): void => {
    c.bones = [...(c.bones as unknown[]), ...SIX.map(([name]) => ({ name, parent: 'body', at: [20, 30] }))];
  };
  type Built = ReturnType<typeof buildRig>;
  const lattice = (influences?: unknown, r = 0): Built =>
    buildRig(rigCfg((c) => {
      sixBones(c);
      (c.meshes as Record<string, unknown>).cloth = { grid: 8, r, segments: SIX, ...(influences === undefined ? {} : { influences }) };
    }), rigParts(), rigImages());
  const contour = (influences?: unknown, extra: Record<string, unknown> = {}): Built =>
    buildRig(rigCfg((c) => {
      sixBones(c);
      (c.meshes as Record<string, unknown>).cloth = { contour: { tolerance: 0, margin: 1, spacing: 4 }, r: 1, segments: SIX, ...extra, ...(influences === undefined ? {} : { influences }) };
    }), rigParts(), rigImages());
  const cloth = (b: Built): MeshAttachment => b.rig.skins.default.cloth.cloth as MeshAttachment;
  const texts = (b: Built): string => [rigJsonText(b.rig), rigJsonText(b.motion), rigJsonText(b.meshReport)].join('\n');
  const at = (b: Built): string => {
    const m = cloth(b);
    for (let i = 0; i < m.uvs.length / 2; i++) if (m.uvs[2 * i] === 0.333333 && m.uvs[2 * i + 1] === 0.5) return JSON.stringify(m.weights[i].map((e) => [e.bone, e.weight]));
    return 'no vertex at uv (0.333333, 0.5)';
  };
  const echo = (b: Built): string => {
    const row = b.meshReport.find((m) => m.part === 'cloth') as Record<string, unknown> | undefined;
    return row === undefined ? 'no row' : 'influences' in row ? JSON.stringify(row.influences) : 'no influences key';
  };
  const w = (pairs: Array<[string, number]>): string => JSON.stringify(pairs);

  // RG90 — the lattice, by hand: the cap and the floor form each move the vertex's weights as the definition says.
  const absent = lattice();
  const runs90: Array<[string, Built, string]> = [
    ['absent (4, cut)', absent, w([['w1', 0.4], ['w2', 0.4], ['w3', 0.1], ['w4', 0.1]])],
    ['cap 5', lattice({ maxInfluences: 5 }), w([['w1', 0.36364], ['w2', 0.36364], ['w3', 0.09091], ['w4', 0.09091], ['w5', 0.0909]])],
    ['cap none', lattice({ maxInfluences: null }), w([['w1', 0.33333], ['w2', 0.33333], ['w3', 0.08333], ['w4', 0.08333], ['w5', 0.08333], ['w6', 0.08335]])],
    ['cap 4, continuous', lattice({ floor: 'continuous' }), w([['w1', 0.42045], ['w2', 0.42045], ['w3', 0.07955], ['w4', 0.07955]])],
    ['cap 5, continuous', lattice({ maxInfluences: 5, floor: 'continuous' }), w([['w1', 0.39251], ['w2', 0.39251], ['w3', 0.07166], ['w4', 0.07166], ['w5', 0.07166]])],
    ['cap none, continuous', lattice({ maxInfluences: null, floor: 'continuous' }), w([['w1', 0.36992], ['w2', 0.36992], ['w3', 0.06504], ['w4', 0.06504], ['w5', 0.06504], ['w6', 0.06504]])],
  ];
  say(
    'RG90_A_DECLARED_CAP_AND_FLOOR_FORM_GIVE_THE_LATTICE_WEIGHTS_COMPUTED_BY_HAND_AND_ARE_ECHOED_IN_THE_ROW',
    runs90.every(([, b, want]) => at(b) === want) &&
      echo(absent) === 'no influences key' &&
      echo(runs90[5][1]) === '{"maxInfluences":null,"floor":"continuous"}' &&
      echo(runs90[1][1]) === '{"maxInfluences":5}' &&
      runs90.slice(1).every(([, b]) => texts(b) !== texts(absent)),
    runs90.map(([name, b]) => `${name}: ${at(b)}, row ${echo(b)}`).join('; '),
    'by hand from the raw 1, 1, 1/4 x 4: the cut at cap 4 keeps 1 : 1 : 1/4 : 1/4 = 0.4, 0.4, 0.1, 0.1; at cap 5 over 2.75, 1/2.75 = 0.363636 -> 0.36364 and 0.25/2.75 = 0.090909 -> 0.09091, the last 1 - 0.9091 = 0.0909; with no cap over 3, 0.33333 and 0.08333, the last 1 - 0.91665 = 0.08335. The continuous floor subtracts 0.03 from each capped share and normalises again: at cap 4 0.37 : 0.37 : 0.07 : 0.07 over 0.88 = 0.420455 and 0.079545; at cap 5 0.333636 and 0.060909 over 0.85 = 0.392513 and 0.071658; with no cap 0.303333 and 0.053333 over 0.82 = 0.369919 and 0.065041 — each rounded to 5 places with the remainder to the heaviest entry, the first of equals (roundShares), which here leaves each as rounded',
  );

  // RG91 — today's values declared are absence, byte for byte, but for the row's echo, in both modes.
  const strip = (t: string): string => t.replace(/,\n? *"influences": \{[^}]*\}/g, '');
  const pairs91: Array<[string, Built, Built]> = [
    ['lattice', lattice({ maxInfluences: 4, floor: 'cut' }), absent],
    ['contour', contour({ maxInfluences: 4, floor: 'cut' }), contour()],
  ];
  const same91 = pairs91.map(([k, d, a]) => ({ k, weights: JSON.stringify(cloth(d).weights) === JSON.stringify(cloth(a).weights), rest: strip(texts(d)) === texts(a), echoed: echo(d) === '{"maxInfluences":4,"floor":"cut"}' }));
  say(
    'RG91_A_CAP_OF_4_AND_THE_CUT_DECLARED_WRITE_THE_WEIGHTS_AND_FILES_OF_NO_DECLARATION_BUT_FOR_THE_ECHO',
    same91.every((x) => x.weights && x.rest && x.echoed) && texts(pairs91[0][1]) !== texts(absent),
    same91.map((x) => `${x.k}: weights ${x.weights ? 'identical' : 'DIFFERENT'}, every other byte ${x.rest ? 'identical' : 'DIFFERENT'}, row ${x.echoed ? 'echoes the declaration' : 'does NOT echo it'}`).join('; '),
    'absent, a mesh runs at DEFAULT_LIMITS itself (meshLimits), so a declaration of today\'s values moves no weight; the only byte that differs is the row\'s echo of what was declared, as with exponent 2 (RG66)',
  );

  // RG92 — the contour mode reads the declaration at every vertex: the definition under the declared limits, rounded as
  // that mode writes a mesh with the continuous floor.
  const decl92 = { maxInfluences: null, floor: 'continuous' } as const;
  const lim92 = meshLimits(decl92);
  const segs92 = SIX.map(([bone, a, b]) => ({ bone, a, b }));
  const cm = contourMesh('cloth', clothMask(), { threshold: ART_ALPHA, tolerance: 0, margin: 1, spacing: 4, regions: [] });
  const got92 = contour(decl92);
  let miss92 = 'the contour mesh was refused';
  if (!Array.isArray(cm)) {
    const got = cloth(got92).weights.map((v) => JSON.stringify(v.map((e) => [e.bone, e.weight])));
    const want = cm.vertices.map(([x, y]) => {
      const li = localInfluences([x + 6, y + 6], segs92, 1, [], lim92);
      return 'first' in li ? 'overlap' : JSON.stringify(roundShares(li.influences).map((e) => [e.bone, e.weight]));
    });
    miss92 = got.length !== want.length ? `${got.length} vertices written, ${want.length} traced` : `${got.filter((g, i) => g !== want[i]).length} of ${got.length} vertices off the definition`;
  }
  const most92 = Math.max(...cloth(got92).weights.map((v) => v.length));
  say(
    'RG92_THE_CONTOUR_MODE_WEIGHTS_EVERY_VERTEX_BY_THE_DECLARED_CAP_AND_FLOOR_FORM',
    miss92.startsWith('0 of ') && most92 > 4 && echo(got92) === JSON.stringify(decl92) && texts(got92) !== texts(contour()),
    `contour, no cap and the continuous floor: ${miss92}; the most bones on one vertex ${most92}; row ${echo(got92)}; planted (absent) against it: ${texts(got92) === texts(contour()) ? 'the SAME bytes' : 'different bytes'}`,
    'a contour mesh that ran at 4 and the cut while its config said otherwise would be the silent default the doctrine forbids; the definition is localInfluences at the declared limits (meshLimits: null is a count no vertex reaches) at each traced vertex (rig = part + 6), rounded by roundShares, since under the continuous floor a share may round to 0',
  );

  // RG93 — bone heat takes the same cap: with a cap of 1 every vertex is one bone at weight 1, in both modes.
  const heatL = (influences?: unknown): Built =>
    buildRig(rigCfg((c) => Object.assign((c.meshes as Record<string, Record<string, unknown>>).cloth, { rule: 'heat', ...(influences === undefined ? {} : { influences }) })), rigParts(), rigImages());
  const heatC = (influences?: unknown): Built =>
    buildRig(rigCfg((c) => ((c.meshes as Record<string, unknown>).cloth = { contour: { tolerance: 0, margin: 1, spacing: 4 }, r: 8, segments: ['hem'], rule: 'heat', ...(influences === undefined ? {} : { influences }) })), rigParts(), rigImages());
  const counts = (b: Built): string => {
    const ws = cloth(b).weights;
    return `${ws.filter((v) => v.length === 1 && v[0].weight === 1).length} of ${ws.length} at one bone, weight 1; the most bones ${Math.max(...ws.map((v) => v.length))}`;
  };
  const one93 = (b: Built): boolean => cloth(b).weights.every((v) => v.length === 1 && v[0].weight === 1);
  const runs93 = { 'lattice heat': [heatL({ maxInfluences: 1 }), heatL()], 'contour heat': [heatC({ maxInfluences: 1 }), heatC()], 'contour distance': [contour({ maxInfluences: 1 }), contour()] } as const;
  say(
    'RG93_A_CAP_OF_1_LEAVES_EVERY_VERTEX_ONE_BONE_UNDER_BONE_HEAT_AND_THE_CONTOUR_MODE',
    Object.values(runs93).every(([capped, free]) => one93(capped) && !one93(free)),
    Object.entries(runs93).map(([k, [capped, free]]) => `${k}: cap 1 -> ${counts(capped)}; planted (absent) -> ${counts(free)}`).join('; '),
    'by definition: the cap keeps the largest share alone, and one share normalised is 1 — the floor in either form leaves it whole (1 - 0.03 normalised is 1); bone heat ends in the same capAndFloor (src/heat.ts), so a cap the heat rule ignored would show as a vertex holding two bones',
  );

  // RG94 — a declared cut that keeps no bone is refused by name, in both modes and under both forms. By hand: k bones
  // on one identical segment, d = 1 from the vertex, give k equal raw weights, so every capped share is 1/k. With no
  // cap, 34 bones give 1/34 = 0.029412, below 0.03: the cut drops all, and the continuous floor leaves none above 0.
  // 33 bones give 1/33 = 0.030303: kept under both forms (the positive control), and so are 34 at the default cap
  // (1/4 each). nothingKeptProblem's comment is the arithmetic: the largest of k shares is at least 1/k.
  const many = (k: number): Array<[string, [number, number], [number, number]]> => Array.from({ length: k }, (_, i) => [`m${i}`, [15, 14], [16, 14]]);
  const pile = (k: number, mesh: Record<string, unknown>): Built | PartsError =>
    ((): Built | PartsError => {
      try {
        return buildRig(rigCfg((c) => {
          c.bones = [...(c.bones as unknown[]), ...many(k).map(([name]) => ({ name, parent: 'body', at: [20, 30] }))];
          (c.meshes as Record<string, unknown>).cloth = { r: 0, segments: many(k), ...mesh };
        }), rigParts(), rigImages());
      } catch (err) {
        if (err instanceof PartsError) return err;
        throw err;
      }
    })();
  const GRID8 = { grid: 8 };
  const CONTOUR = { contour: { tolerance: 0, margin: 1, spacing: 4 } };
  const shown = (b: Built | PartsError): string => (b instanceof PartsError ? b.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join('; ') : `builds, at most ${Math.max(...cloth(b).weights.map((v) => v.length))} bone(s) a vertex`);
  const refused94 = {
    'lattice, cut': pile(34, { ...GRID8, influences: { maxInfluences: null } }),
    'lattice, continuous': pile(34, { ...GRID8, influences: { maxInfluences: null, floor: 'continuous' } }),
    'contour, cut': pile(34, { ...CONTOUR, influences: { maxInfluences: null } }),
    'contour, continuous': pile(34, { ...CONTOUR, influences: { maxInfluences: 40, floor: 'continuous' } }),
  };
  const kept94 = {
    'lattice, 33, cut': pile(33, { ...GRID8, influences: { maxInfluences: null } }),
    'lattice, 33, continuous': pile(33, { ...GRID8, influences: { maxInfluences: null, floor: 'continuous' } }),
    'contour, 33, cut': pile(33, { ...CONTOUR, influences: { maxInfluences: null } }),
    'lattice, 34, absent': pile(34, GRID8),
  };
  const named94 = (b: Built | PartsError): boolean =>
    b instanceof PartsError &&
    b.problems.length === 1 &&
    b.problems[0].code === 'RIG_INFLUENCES_KEPT' &&
    b.problems[0].object === 'config.meshes.cloth.influences' &&
    /^vertex \d+ at rig \([\d.]+, [\d.]+\) and \d+ more keeps no bone: its 34 capped share\(s\) have the largest 0\.029412, and /.test(b.problems[0].detail) &&
    b.problems[0].detail.includes('a largest share above 0.03 is required');
  say(
    'RG94_A_DECLARED_CUT_THAT_KEEPS_NO_BONE_IS_REFUSED_BY_NAME_WITH_THE_VERTEX_AND_ITS_LARGEST_SHARE',
    Object.values(refused94).every(named94) && Object.values(kept94).every((b) => !(b instanceof PartsError)) && !(kept94['lattice, 34, absent'] instanceof PartsError) && Math.max(...cloth(kept94['lattice, 34, absent'] as Built).weights.map((v) => v.length)) === 4,
    `planted: ${Object.entries(refused94).map(([k, b]) => `${k}, 34 bones, no cap -> ${shown(b)}`).join(' | ')}; positive: ${Object.entries(kept94).map(([k, b]) => `${k} -> ${shown(b)}`).join(' | ')}`,
    'by hand: k equal raw weights normalise to 1/k each; 1/34 = 0.029412 is under the floor in both forms, 1/33 = 0.030303 is not, and the default cap keeps 4 at 0.25. A vertex with no bone has no weight to write — the rounding would crash on it — so the rule, the mesh, the first vertex, its largest share and what is required are named instead',
  );
}

/**
 * Issue #161: bone heat as an opt-in per-mesh rule (src/heat.ts). Every expected weight is fixtures/rig.ts's
 * strip, derived there by hand; the tolerance a control allows is the one the rule declares.
 */
function runHeatRuleCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, codes, refusals }: Pick<RigSuiteDependencies, 'buildRig' | 'codes' | 'refusals'>,
): void {
  const texts = (cfg: CharacterConfig, images: Map<string, Raster> = rigImages()): string[] => {
    const built = buildRig(cfg, rigParts(), images);
    return [rigJsonText(built.rig), rigJsonText(built.motion), rigJsonText(built.meshReport)];
  };
  const files3 = ['rig.json', 'motion.json', 'mesh_report.json'];
  const sameAs = (x: string[], y: string[]): string => (x.every((t, i) => t === y[i]) ? 'byte-identical' : `${files3.filter((_, i) => x[i] !== y[i]).join(', ')} DIFFER`);
  const withRule = (c: Record<string, unknown>, rule: string): Record<string, unknown> => {
    const m = (c.meshes as Record<string, Record<string, unknown>>).cloth;
    m.rule = rule;
    return c;
  };
  const contourOf = (c: Record<string, unknown>): Record<string, unknown> => {
    const m = (c.meshes as Record<string, Record<string, unknown>>).cloth;
    delete m.grid;
    m.contour = { tolerance: 0, margin: 0, spacing: 4 };
    return c;
  };
  const autoOf = (c: Record<string, unknown>): Record<string, unknown> => {
    const m = (c.meshes as Record<string, Record<string, unknown>>).cloth;
    delete m.grid;
    m.auto = withPolicyMotion(syntheticPolicy(4));
    return c;
  };

  // RG67 — absent and "distance" are one rule: every byte of the three files, on the rig fixture and on the strip, in
  // the lattice and the contour mode. Planted: "heat" on the strip moves bytes.
  const pairs: Array<[string, () => Record<string, unknown>]> = [
    ['the rig fixture (lattice, the hem chain)', () => rigConfig()],
    ['the strip (lattice)', () => heatStripConfig()],
    ['the strip (contour, margin 0)', () => contourOf(heatStripConfig())],
  ];
  const absentVsDistance = pairs.map(([what, make]) => ({ what, verdict: sameAs(texts(parseConfig(make())), texts(parseConfig(withRule(make(), 'distance')))) }));
  const plantedHeat = sameAs(texts(parseConfig(heatStripConfig())), texts(parseConfig(withRule(heatStripConfig(), 'heat'))));
  say(
    'RG67_RULE_ABSENT_AND_RULE_DISTANCE_WRITE_THE_SAME_BYTES_AND_RULE_HEAT_DOES_NOT',
    absentVsDistance.every((o) => o.verdict === 'byte-identical') && plantedHeat.includes('rig.json') && plantedHeat.includes('mesh_report.json'),
    `${absentVsDistance.map((o) => `${o.what}: absent vs "distance" -> ${o.verdict}`).join('; ')}; planted, the strip under "heat" -> ${plantedHeat}`,
    'issue #161: the rule is a declaration an author turns on — absent, every build is byte-identical, and "distance" is what absent means, so declaring it moves nothing',
  );

  // RG68 — the strip's equilibrium is linear, so a vertex's weight is its column's fractional position (fixtures/rig.ts).
  const strip = buildRig(parseConfig(withRule(heatStripConfig(), 'heat')), rigParts(), rigImages());
  const cloth = strip.rig.skins.default.cloth.cloth as MeshAttachment;
  const at = HEAT_STRIP_EXPECT.at.map((e) => {
    let vi = -1;
    for (let i = 0; i < cloth.uvs.length / 2; i++) if (cloth.uvs[2 * i] === e.uv[0] && cloth.uvs[2 * i + 1] === e.uv[1]) vi = i;
    const got = vi < 0 ? [] : cloth.weights[vi].map((w) => [w.bone, w.weight]);
    return { uv: e.uv, got, ok: JSON.stringify(got) === JSON.stringify(e.weights) };
  });
  const row = strip.meshReport[0] as { heat?: { rule: string; tolerance: number; max_iterations: number; source_band: number; bones: Array<{ bone: string; sources: number; iterations: number }>; residual: number } };
  const echoed =
    row.heat !== undefined &&
    row.heat.rule === 'heat' &&
    row.heat.tolerance === HEAT_TOLERANCE &&
    row.heat.max_iterations === HEAT_MAX_ITERATIONS &&
    row.heat.source_band === HEAT_SOURCE_BAND &&
    row.heat.bones.map((b) => `${b.bone}:${b.sources}`).join() === `hem0:${HEAT_STRIP_EXPECT.sources},hem1:${HEAT_STRIP_EXPECT.sources}`;
  // The contour mode at margin 0 reads the same 16x8 silhouette: every vertex, wherever the outline and the spacing put
  // it, reads the column whose centre is nearest it (a vertex on a column edge, the one to its left), clamped to the art.
  const contour = buildRig(parseConfig(withRule(contourOf(heatStripConfig()), 'heat')), rigParts(), rigImages());
  const cm = contour.rig.skins.default.cloth.cloth as MeshAttachment;
  let worst = 0;
  for (let i = 0; i < cm.uvs.length / 2; i++) {
    const x = Math.round(cm.uvs[2 * i] * cm.width * 256) / 256;
    const col = Math.min(19, Math.max(4, Number.isInteger(x) ? x - 1 : Math.floor(x)));
    const hem1 = cm.weights[i].find((w) => w.bone === 'hem1')?.weight ?? 0;
    worst = Math.max(worst, Math.abs(hem1 - (col - 4) / 15));
  }
  // The written weight is rounded to 5 places (half a unit, 5e-6) after a solve stopped within HEAT_TOLERANCE.
  const allowed = 5e-6 + HEAT_TOLERANCE;
  say(
    'RG68_HEAT_ON_A_STRIP_BETWEEN_TWO_BONES_IS_EACH_VERTEXS_FRACTIONAL_POSITION_IN_THE_LATTICE_AND_THE_CONTOUR_MODE',
    at.every((o) => o.ok) && echoed && cm.weights.length > 0 && worst <= allowed,
    `lattice: ${at.map((o) => `uv ${o.uv.join(',')} -> ${JSON.stringify(o.got)}`).join('; ')}; row heat ${JSON.stringify(row.heat)}; contour (margin 0): ${cm.weights.length} vertices, largest |hem1 − (column − 4)/15| ${worst} (allowed ${allowed})`,
    'issue #161: a heat fixture whose answer is derivable by hand — a 1-D strip between two bone sources is linear, so the weight is the fractional position; the row echoes the rule, its tolerance, its iteration bound and the sources each bone held',
  );

  // RG69 — determinism is the rule's contract: two runs, identical bytes, in the lattice and in the automatic mode
  // (whose source weights come off the same field; the auto build under "distance" is the witness that heat reached it).
  const autoHeat = () => parseConfig(withRule(autoOf(heatStripConfig()), 'heat'));
  const lat1 = texts(parseConfig(withRule(heatStripConfig(), 'heat')));
  const lat2 = texts(parseConfig(withRule(heatStripConfig(), 'heat')));
  const auto1 = texts(autoHeat());
  const auto2 = texts(autoHeat());
  const autoDistance = texts(parseConfig(autoOf(heatStripConfig())));
  const autoRow = JSON.parse(auto1[2]) as Array<{ heat?: unknown }>;
  say(
    'RG69_TWO_HEAT_BUILDS_WRITE_THE_SAME_BYTES_IN_THE_LATTICE_AND_THE_AUTOMATIC_MODE',
    sameAs(lat1, lat2) === 'byte-identical' && sameAs(auto1, auto2) === 'byte-identical' && sameAs(auto1, autoDistance) !== 'byte-identical' && autoRow[0]?.heat !== undefined,
    `lattice twice -> ${sameAs(lat1, lat2)}; automatic twice -> ${sameAs(auto1, auto2)}; automatic under "heat" vs under the distance rule -> ${sameAs(auto1, autoDistance)}; the automatic row ${autoRow[0]?.heat === undefined ? 'lacks' : 'carries'} the heat row`,
    'issue #161: a fixed sweep order, a fixed tolerance and iteration bound and float64 arithmetic make the solve a function of its input; rig-c compares a second compile byte for byte (A18)',
  );

  // RG70 — a bound bone with no source pixel is refused by name, never weighted 0: a zero-length segment off the art.
  const offArt = (rule: string | null): Record<string, unknown> => {
    const c = heatStripConfig();
    const m = (c.meshes as Record<string, Record<string, unknown>>).cloth;
    (m.segments as unknown[]).push(['eye', [2, 2], [2, 2]]);
    if (rule !== null) m.rule = rule;
    return c;
  };
  const noSource = refusals(() => buildRig(parseConfig(offArt('heat')), rigParts(), rigImages()));
  const underDistance = refusals(() => buildRig(parseConfig(offArt(null)), rigParts(), rigImages()));
  const ns = noSource?.problems[0];
  say(
    'RG70_A_BOUND_BONE_WITH_NO_SOURCE_PIXEL_IS_REFUSED_BY_NAME_NOT_WEIGHTED_ZERO',
    noSource?.problems.length === 1 && ns?.code === 'RIG_HEAT_BONE_SOURCE' && ns.object === 'config.meshes.cloth' && ns.detail.includes('bone "eye"') && ns.detail.includes('(2, 2)->(2, 2)') && ns.detail.includes(`${HEAT_SOURCE_BAND} px`) && underDistance === null,
    `the strip plus ["eye", [2, 2], [2, 2]] under "heat" -> ${noSource === null ? 'no refusal' : noSource.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ')}; the same segments under the distance rule -> ${underDistance === null ? 'builds' : codes(underDistance)}`,
    'issue #161 (HQ): a bone named in segments is one the author said may pull the layer; weighting it 0 everywhere answers that silently, so the rule refuses it and names what a source pixel would need',
  );

  // RG71 — the other two refusals: an island no bone has a source in, and a solve that does not converge within its bound.
  const islands = heatStripConfig({ rule: 'heat', segments: [['hem0', [10.5, 10.5], [10.5, 17.5]], ['hem1', [11.5, 10.5], [11.5, 17.5]]] });
  const noIsland = refusals(() => buildRig(parseConfig(islands), islandParts(), islandImages()));
  const ni = noIsland?.problems[0];
  const segsOf = (c: Record<string, unknown>) => {
    const raw = (c.meshes as Record<string, { segments: Array<[string, [number, number], [number, number]]> }>).cloth.segments;
    return raw.map(([bone, a, b]) => ({ bone, a, b }));
  };
  const stripArt = latticeSilhouette({ width: 24, height: 16, data: Uint8Array.from({ length: 24 * 16 }, (_, i) => (i % 24 >= 4 && i % 24 < 20 && Math.floor(i / 24) >= 4 && Math.floor(i / 24) < 12 ? 1 : 0)) });
  const oneSweep = solveBoneHeat('config.meshes.cloth', stripArt, segsOf(heatStripConfig()), 6, 6, { tolerance: HEAT_TOLERANCE, maxIterations: 1 });
  const fullSolve = solveBoneHeat('config.meshes.cloth', stripArt, segsOf(heatStripConfig()), 6, 6);
  const cv = Array.isArray(oneSweep) ? oneSweep : [];
  say(
    'RG71_AN_ISLAND_WITH_NO_SOURCE_AND_A_SOLVE_PAST_ITS_BOUND_ARE_REFUSED_BY_NAME',
    noIsland?.problems.length === 1 &&
      ni?.code === 'RIG_HEAT_ISLAND_SOURCE' &&
      ni.detail.includes('island of 32 px at rig (22, 10)') &&
      cv.length === 2 &&
      cv.every((q) => q.code === 'RIG_HEAT_CONVERGED' && q.detail.includes('within 1 sweeps')) &&
      !Array.isArray(fullSolve),
    `the two-island cloth with both bones' segments in the left island -> ${noIsland === null ? 'no refusal' : noIsland.problems.map((q) => `${q.code}: ${q.detail}`).join(' | ')}; the strip solved with an iteration bound of 1 -> ${cv.map((q) => `${q.code}: ${q.detail}`).join(' | ') || 'no refusal'}; with the declared bound -> ${Array.isArray(fullSolve) ? 'refused' : 'solved'}`,
    'issue #161: with no fixed temperature an island has no answer, and a field stopped short of its tolerance is not the rule — both are refused rather than borrowed or written half-solved. By hand: islandImages clears unpadded columns 4..11, so the right island is padded columns 16..19 by rows 4..11, 32 px, its corner rig (16 + 6, 4 + 6)',
  );

  // RG95 — issue #303: the lattice's `stray` leaves a dust island out of the mesh and of heat's silhouette, and the
  // island refusal names that field when the island is dust (fixtures/rig.ts, the dust fixture, every figure by hand).
  type Row303 = { vertices: number; triangles: number; art_coverage: number; stray?: number; stray_cleared?: { islands: number; pixels: number; art_pixels: number }; heat?: unknown };
  const dust303 = (mesh: Record<string, unknown>, runs: Array<[number, number, number]>): { row: Row303 | null; err: PartsError | null } => {
    let row: Row303 | null = null;
    const err = refusals(() => {
      row = buildRig(parseConfig(heatStripConfig(mesh)), dustParts(runs), dustImages(runs)).meshReport[0] as unknown as Row303;
    });
    return { row, err };
  };
  const one303 = (e: PartsError | null, detail: string): boolean => e !== null && e.problems.length === 1 && e.problems[0].code === 'RIG_HEAT_ISLAND_SOURCE' && e.problems[0].object === 'config.meshes.cloth' && e.problems[0].detail === detail;
  const show303 = (o: { row: Row303 | null; err: PartsError | null }): string =>
    o.err !== null ? o.err.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ') : `v ${o.row?.vertices} t ${o.row?.triangles} cover ${o.row?.art_coverage} stray ${JSON.stringify(o.row?.stray ?? null)} cleared ${JSON.stringify(o.row?.stray_cleared ?? null)} heat ${o.row?.heat === undefined ? 'absent' : 'solved'}`;
  const DUST_HEAD = (px: number) => `the silhouette's 4-connected island of ${px} px at rig (63, 30) holds no bound bone's source pixel, so the heat equation has no fixed temperature there and no answer; `;
  const latticeOnDust = dust303({}, [[53, 20, 1]]);
  const latticeStrayed = dust303({ stray: 1 }, [[53, 20, 1]]);
  const heatOnDust = dust303({ rule: 'heat' }, [[53, 20, 1]]);
  const heatStrayed = dust303({ rule: 'heat', stray: 1 }, [[53, 20, 1]]);
  const oneAbove = dust303({ rule: 'heat', stray: 1 }, [[53, 20, 2]]);
  const realPiece = dust303({ rule: 'heat' }, [[53, 20, 3]]);
  say(
    'RG95_A_LATTICE_STRAY_LEAVES_A_DUST_ISLAND_OUT_AND_THE_HEAT_REFUSAL_NAMES_IT_ONLY_WHERE_THE_ISLAND_IS_DUST',
    latticeOnDust.row?.vertices === 58 &&
      latticeOnDust.row.triangles === 86 &&
      latticeOnDust.row.stray === undefined &&
      latticeOnDust.row.stray_cleared === undefined &&
      latticeStrayed.row?.vertices === 56 &&
      latticeStrayed.row.triangles === 84 &&
      latticeStrayed.row.art_coverage === 0.9995 &&
      latticeStrayed.row.stray === 1 &&
      JSON.stringify(latticeStrayed.row.stray_cleared) === '{"islands":1,"pixels":1,"art_pixels":2001}' &&
      one303(heatOnDust.err, `${DUST_HEAD(1)}the island is dust — at most 4 px and at most 0.1 % of the part's 2001 art px, mesh-draft's dust line — which no bone is meant to sit on: declare config.meshes.cloth.stray at 1 or more (it is absent), which leaves an island that small out of the mesh and the silhouette heat solves over`) &&
      heatStrayed.err === null &&
      heatStrayed.row?.vertices === 56 &&
      heatStrayed.row.heat !== undefined &&
      one303(oneAbove.err, `${DUST_HEAD(2)}the island is dust — at most 4 px and at most 0.1 % of the part's 2002 art px, mesh-draft's dust line — which no bone is meant to sit on: declare config.meshes.cloth.stray at 2 or more (it is 1), which leaves an island that small out of the mesh and the silhouette heat solves over`) &&
      one303(realPiece.err, `${DUST_HEAD(3)}under rule "heat" every island needs a segment within ${HEAT_SOURCE_BAND} px of one of its pixel centres — nothing is borrowed from the nearest island`),
    `a 1-px run beside the 2000-px block, lattice: ${show303(latticeOnDust)}; with stray 1: ${show303(latticeStrayed)}; under "heat": ${show303(heatOnDust)}; under "heat" with stray 1: ${show303(heatStrayed)}; planted, a 2-px run under "heat" with stray 1 (one pixel above the figure): ${show303(oneAbove)}; planted, a 3-px run under "heat" (not dust: 3 > 0.1 % of 2003): ${show303(realPiece)}`,
    'issue #303: an island of antialiasing dust is refused under heat asking for a bone nobody would place on it; the lattice gains the contour mode\'s stray, the refusal names it — field, figure and the declared value — only where the island is dust by mesh-draft\'s line, and a real piece keeps the segment remedy. By hand (fixtures/rig.ts): 58/86 with the dust cell, 56/84 without; cover 2000/2001 = 0.9995',
  );

  // RG96 — issue #303: absent, no byte moves; a stray that leaves nothing out moves no byte of rig.json or motion.json
  // and only echoes itself in the row. Planted: a stray that leaves the dust out moves rig.json.
  const rigTexts303 = (mesh: Record<string, unknown>, parts: () => ReturnType<typeof rigParts>, images: Map<string, Raster>): string[] => {
    const b = buildRig(parseConfig(heatStripConfig(mesh)), parts(), images);
    return [rigJsonText(b.rig), rigJsonText(b.motion), rigJsonText(b.meshReport)];
  };
  const oneIsland = rigTexts303({}, rigParts, rigImages());
  const oneIslandStray = rigTexts303({ stray: 4 }, rigParts, rigImages());
  const dustAbsent = rigTexts303({}, () => dustParts([[53, 20, 1]]), dustImages([[53, 20, 1]]));
  const dustZero = rigTexts303({ stray: 0 }, () => dustParts([[53, 20, 1]]), dustImages([[53, 20, 1]]));
  const dustOne = rigTexts303({ stray: 1 }, () => dustParts([[53, 20, 1]]), dustImages([[53, 20, 1]]));
  const echoOnly = (a: string, b: string): boolean => {
    const x = JSON.parse(a) as Array<Record<string, unknown>>;
    const y = JSON.parse(b) as Array<Record<string, unknown>>;
    const { stray, stray_cleared, ...rest } = y[0];
    return JSON.stringify([rest]) === JSON.stringify(x) && typeof stray === 'number' && (stray_cleared as { islands: number }).islands === 0;
  };
  say(
    'RG96_A_STRAY_THAT_LEAVES_NOTHING_OUT_MOVES_NO_BYTE_OF_THE_RIG_AND_ONE_THAT_LEAVES_DUST_OUT_DOES',
    sameAs(oneIsland.slice(0, 2), oneIslandStray.slice(0, 2)) === 'byte-identical' &&
      echoOnly(oneIsland[2], oneIslandStray[2]) &&
      sameAs(dustAbsent.slice(0, 2), dustZero.slice(0, 2)) === 'byte-identical' &&
      echoOnly(dustAbsent[2], dustZero[2]) &&
      dustAbsent[0] !== dustOne[0],
    `the strip (one island), stray 4 vs absent -> rig.json, motion.json ${sameAs(oneIsland.slice(0, 2), oneIslandStray.slice(0, 2))}, the row ${echoOnly(oneIsland[2], oneIslandStray[2]) ? 'differs by the echo only' : 'DIFFERS beyond the echo'}; the dust fixture, stray 0 vs absent -> ${sameAs(dustAbsent.slice(0, 2), dustZero.slice(0, 2))}, the row ${echoOnly(dustAbsent[2], dustZero[2]) ? 'differs by the echo only' : 'DIFFERS beyond the echo'}; planted, stray 1 vs absent -> rig.json ${dustAbsent[0] === dustOne[0] ? 'IDENTICAL' : 'moves'}`,
    'issue #303: absent, the lattice is the one it always was; a declaration that leaves no island out changes no vertex, and the examples\' expected/ bytes (the chain suite) hold the absent case on real parts',
  );

  // RG97 — issue #303: the rule is chosen per mesh, so a bone with no source names the remedy that exists without moving
  // a bone or dropping it — this part keeps the distance rule — and that remedy, taken, builds.
  const offArtMesh = (rule: string | null): Record<string, unknown> => offArt(rule);
  const bs = refusals(() => buildRig(parseConfig(offArtMesh('heat')), rigParts(), rigImages()));
  const keptDistance = refusals(() => buildRig(parseConfig(offArtMesh('distance')), rigParts(), rigImages()));
  const BS_DETAIL = `bone "eye" — its segment (2, 2)->(2, 2) (rig px) reaches no pixel of the silhouette, so it holds no source pixel; under rule "heat" every bound bone needs at least one: a silhouette pixel (128 px) whose centre lies within ${HEAT_SOURCE_BAND} px of the segment and nearer it than any other bound bone's. A bone with no source is not weighted 0 — move its segment onto the art, take the bone out of segments, or keep this part on the distance rule (rule "distance", or no rule, on this mesh: the rule is chosen per mesh)`;
  say(
    'RG97_A_BONE_WITH_NO_SOURCE_NAMES_THE_DISTANCE_RULE_FOR_THIS_PART_AND_THAT_REMEDY_BUILDS',
    bs !== null && bs.problems.length === 1 && bs.problems[0].code === 'RIG_HEAT_BONE_SOURCE' && bs.problems[0].object === 'config.meshes.cloth' && bs.problems[0].detail === BS_DETAIL && keptDistance === null && underDistance === null,
    `the strip plus ["eye", [2, 2], [2, 2]] under "heat" -> ${bs === null ? 'no refusal' : bs.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ')}; the remedy taken, rule "distance" -> ${keptDistance === null ? 'builds' : codes(keptDistance)}; no rule -> ${underDistance === null ? 'builds' : codes(underDistance)}`,
    'issue #303: a torso bone that anchors a neck lies below the neck\'s art by construction; moving it moves a bone another part placed, and dropping it drops the anchor the author meant, so the refusal also names the remedy the per-mesh rule gives — this part keeps the distance rule',
  );

  // RG98 — issue #303: the lattice's stray rule on islands counted by hand: every island at or under the figure is left
  // out but one as large as the largest, and an island above the figure stays (the lattice bridges it).
  const mask303 = (w: number, on: number[]): { width: number; height: number; data: Uint8Array } => {
    const data = new Uint8Array(w * 4);
    for (const i of on) data[i] = 1;
    return { width: w, height: 4, data };
  };
  // A 10x4 mask, four 4-connected islands: 5 px (row 0, x 0..4), 2 px (row 2, x 0..1), 2 px (row 2, x 5..6) and 3 px
  // (row 2, x 9, and row 3, x 8..9).
  const mixed = mask303(10, [0, 1, 2, 3, 4, 20, 21, 25, 26, 29, 38, 39]);
  const m3 = latticeStray(mixed, 2);
  const tied = latticeStray(mask303(10, [0, 1, 20, 21]), 2);
  const none = latticeStray(mixed, 1);
  const kept = (r: ReturnType<typeof latticeStray>): string => [...r.art.data].map((v, i) => (v === 1 ? i : -1)).filter((i) => i >= 0).join(',');
  say(
    'RG98_THE_LATTICE_STRAY_LEAVES_OUT_EVERY_ISLAND_AT_OR_UNDER_THE_FIGURE_BUT_ONE_AS_LARGE_AS_THE_LARGEST',
    m3.islands === 2 && m3.pixels === 4 && m3.artPixels === 12 && m3.largest === 5 && kept(m3) === '0,1,2,3,4,29,38,39' && tied.islands === 0 && kept(tied) === '0,1,20,21' && none.islands === 0 && none.art === mixed,
    `islands 5, 2, 2, 3 at stray 2 -> left out ${m3.islands} island(s), ${m3.pixels} px of ${m3.artPixels}, kept pixels ${kept(m3)}; two 2-px islands at stray 2 (a tie for the largest) -> left out ${tied.islands}, kept ${kept(tied)}; stray 1 on the first -> left out ${none.islands}, art ${none.art === mixed ? 'the same object' : 'A COPY'}`,
    'issue #303: the contour mode\'s meaning on the lattice — the largest island in art px that may be left out — over the same 4-connected islands; the largest is never left out, and a tie for it leaves both, since keeping one of two equal pieces is a choice the declaration does not make; with nothing left out the art is the input itself, so nothing downstream moves',
  );
}

/**
 * `rig --idle-keys ctl|direct` (rig-parts #13). `ctl` is the default and
 * writes what the stage always wrote; `direct` keys the mesh-driving bones in
 * place and declares `invariants.idleDrivesMeshes`, which rigc 1.3.0's A15
 * reads. The static counts are derived from the ctl build rather than typed:
 * the fixture's chain `hem` (two links) is keyed and weighted to by `cloth`,
 * so exactly those two bones get a control.
 */
function runIdleKeysCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, filesUnder, rigCfg, runCli, suiteRigc, temp, writeRigFixture }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'filesUnder' | 'rigCfg' | 'runCli' | 'suiteRigc' | 'temp' | 'writeRigFixture'
  >,
): void {
  const a = buildRig(rigCfg(), rigParts(), rigImages());
  const b = buildRig(rigCfg(), rigParts(), rigImages(), undefined, 'direct');
  const strip = (n: string): string => (n.endsWith(CONTROL_SUFFIX) ? n.slice(0, -CONTROL_SUFFIX.length) : n);
  const aNames = a.rig.bones.map((x) => x.name);
  const bNames = b.rig.bones.map((x) => x.name);
  const keysOf = (m: typeof a.motion, rename: (n: string) => string): string =>
    JSON.stringify({ groups: Object.fromEntries(Object.entries(m.groups).map(([g, ms]) => [g, ms.map(rename)])), tracks: m.animations.idle.tracks.map((t) => ({ ...t, ...(t.bone === undefined ? {} : { bone: rename(t.bone) }) })) });
  const sameKeys = keysOf(a.motion, strip) === keysOf(b.motion, (n) => n);
  const sameSkins = JSON.stringify(a.rig.skins) === JSON.stringify(b.rig.skins) && JSON.stringify(a.rig.slots) === JSON.stringify(b.rig.slots);
  const aKeys = a.motion.animations.idle.tracks.reduce((n, t) => n + t.keys.length, 0);
  const bKeys = b.motion.animations.idle.tracks.reduce((n, t) => n + t.keys.length, 0);
  const lashDirect = buildRig(lashCfg(), lashParts(), lashImages(), undefined, 'direct');
  const lashCtl = buildRig(lashCfg(), lashParts(), lashImages());
  say(
    'RG18_IDLE_KEYS_DIRECT_DROPS_EXACTLY_THE_CONTROLS_AND_MOVES_NO_KEY_OR_VERTEX',
    a.controls.join(',') === a.meshKeyed.join(',') &&
      b.controls.length === 0 &&
      b.meshKeyed.join(',') === a.meshKeyed.join(',') &&
      aNames.length - bNames.length === a.controls.length &&
      aNames.filter((n) => !n.endsWith(CONTROL_SUFFIX)).join(',') === bNames.join(',') &&
      sameSkins &&
      sameKeys &&
      aKeys === bKeys &&
      a.rig.invariants === undefined &&
      b.rig.invariants?.idleDrivesMeshes?.why === IDLE_DRIVES_MESHES_WHY &&
      lashDirect.meshKeyed.length === 0 &&
      lashDirect.rig.invariants === undefined &&
      rigJsonText(lashDirect.rig) === rigJsonText(lashCtl.rig),
    `ctl: ${aNames.length} bones (${a.controls.length} control: ${a.controls.join(', ')}), ${a.motion.animations.idle.tracks.length} track(s), ${aKeys} key(s); direct: ${bNames.length} bones, ${b.motion.animations.idle.tracks.length} track(s), ${bKeys} key(s), mesh-keyed ${b.meshKeyed.join(', ')}; slots and skins ${sameSkins ? 'identical' : 'DIFFERENT'}; keys ${sameKeys ? 'identical once _ctl is stripped' : 'DIFFERENT'}; invariants ctl ${JSON.stringify(a.rig.invariants ?? null)}, direct ${JSON.stringify(b.rig.invariants ?? null)}; a rig whose idle keys no mesh bone (the lash fixture) under direct: ${lashDirect.rig.invariants === undefined ? 'no declaration' : 'DECLARED'}, rig.json ${rigJsonText(lashDirect.rig) === rigJsonText(lashCtl.rig) ? 'identical to ctl' : 'DIFFERENT from ctl'}`,
    "the static-count half of #13: a same-origin control changes the bone count by one per keyed mesh bone and nothing else — no weight offset, no key — which is why the pose is the same; and a declaration is written only when some mesh-driving bone is keyed, because rigc refuses one that switches nothing off",
  );

  const dir = temp('idle-keys');
  try {
    const fx = writeRigFixture(join(dir, 'fx'));
    const run = (keys: string | null, out: string): { status: number; out: string } =>
      runCli(['rig', '--config', fx.config, '--parts', fx.parts, '--out', join(dir, out), ...(keys === null ? [] : ['--idle-keys', keys])]);
    const none = run(null, 'none');
    const ctl = run('ctl', 'ctl');
    const direct = run('direct', 'direct');
    const bogus = run('bones', 'bogus');
    const files = filesUnder(join(dir, 'none')).filter((f) => f !== RUN_STAMP_FILE);
    const ctlSame = files.length > 0 && files.join() === filesUnder(join(dir, 'ctl')).filter((f) => f !== RUN_STAMP_FILE).join() && files.every((f) => readFileSync(join(dir, 'none', f)).equals(readFileSync(join(dir, 'ctl', f))));
    const green = (r: { out: string }): boolean => /rigc build --profile rig-play --pack --page-edges free --pack-shape polygon: exit 0/.test(r.out) && !r.out.includes('rigc validate');
    const skipLine = direct.out.split('\n').find((l) => l.includes('SKIP  A15_IDLE_NO_MESH_BONE_KEYS')) ?? '';
    const directRig = existsSync(join(dir, 'direct', 'rig.json')) ? (JSON.parse(readFileSync(join(dir, 'direct', 'rig.json'), 'utf8')) as { bones: Array<{ name: string }>; invariants?: unknown }) : null;
    // The planted half: the direct rig with its declaration taken out, built
    // by the installed rigc as the stage builds it. A15 must go red, once per
    // keyed mesh bone — the declaration is what keeps direct green, not luck.
    let undeclared = 'not run (no direct rig.json)';
    let undeclaredRed = false;
    if (directRig !== null) {
      const plant = join(dir, 'undeclared');
      mkdirSync(plant, { recursive: true });
      const raw = JSON.parse(readFileSync(join(dir, 'direct', 'rig.json'), 'utf8')) as Record<string, unknown>;
      delete raw.invariants;
      writeFileSync(join(plant, 'rig.json'), JSON.stringify({ ...raw, images: join(dir, 'direct', 'images') }));
      const r = spawnSync(suiteRigc(), ['build', '--rig', join(plant, 'rig.json'), '--motion', join(dir, 'direct', 'motion.json'), '--out', join(plant, 'build'), '--profile', GATE_PROFILE, '--pack', '--page-edges', DEFAULT_PAGE_EDGES], { encoding: 'utf8', maxBuffer: 1 << 26 });
      const fails = `${r.stdout}${r.stderr}`.split('\n').filter((l) => /^ {2}FAIL {2}A15_IDLE_NO_MESH_BONE_KEYS: idle keys bone "/.test(l));
      const distinct = [...new Set(fails)];
      undeclaredRed = r.status !== 0 && distinct.length === a.meshKeyed.length;
      undeclared = `exit ${r.status}, ${distinct.length} distinct A15 FAIL line(s) for ${a.meshKeyed.length} keyed mesh bone(s)`;
    }
    say(
      'RG19_BOTH_IDLE_KEYS_VALUES_BUILD_GREEN_AND_AN_UNKNOWN_ONE_IS_REFUSED_BY_NAME',
      none.status === 0 &&
        ctl.status === 0 &&
        direct.status === 0 &&
        green(ctl) &&
        green(direct) &&
        ctlSame &&
        skipLine.includes(`declared by the rig ("${IDLE_DRIVES_MESHES_WHY}")`) &&
        directRig !== null &&
        directRig.invariants !== undefined &&
        !directRig.bones.some((x) => x.name.endsWith(CONTROL_SUFFIX)) &&
        bogus.status === 2 &&
        bogus.out.includes('FAIL  USAGE: --idle-keys bones; one of ctl, direct is required') &&
        !existsSync(join(dir, 'bogus')) &&
        undeclaredRed,
      `no flag exit ${none.status}; --idle-keys ctl exit ${ctl.status}, ${ctlSame ? `${files.length} file(s) byte-identical to no flag` : 'DIFFERENT from no flag'}; --idle-keys direct exit ${direct.status}, gates ${green(direct) ? 'green' : 'NOT green'}, rigc says "${skipLine.trim().slice(0, 120)}…"; --idle-keys bones -> exit ${bogus.status}, ${(bogus.out.split('\n').find((l) => l.includes('FAIL')) ?? '').trim()}; --out written: ${existsSync(join(dir, 'bogus'))}; the direct rig with invariants.idleDrivesMeshes removed -> ${undeclared}`,
      "the switch's two values both pass rig-c's round trip on the synthetic fixture, the default is the old output byte for byte (so the examples' expected files do not move), and a value the stage does not know is a usage error naming the two it does",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function lashCfg(edit: (c: Record<string, unknown>) => void = () => {}): CharacterConfig {
  const c = lashConfig();
  edit(c);
  return parseConfig(c);
}

function stillOf(c: Record<string, unknown>): Record<string, Record<string, unknown>> {
  return ((c.motion as Record<string, unknown>).blink as Record<string, unknown>).still as Record<string, Record<string, unknown>>;
}

/**
 * The setup pose and the setup pose with the blink held shut, rendered by the
 * installed rigc from a rig directory the rig stage wrote — the same two
 * throwaway animations `check` renders for BLINK_NO_HOLE, at the rig's size.
 */
function stillAndShut(
  rigDir: string,
  dest: string,
  squash: number,
  { suiteRigc }: Pick<RigSuiteDependencies, 'suiteRigc'>,
): { open: FrameSet; shut: FrameSet } | string {
  mkdirSync(dest, { recursive: true });
  const rig = JSON.parse(readFileSync(join(rigDir, 'rig.json'), 'utf8')) as Record<string, unknown>;
  const motion = JSON.parse(readFileSync(join(rigDir, 'motion.json'), 'utf8')) as Record<string, unknown>;
  writeFileSync(join(dest, 'rig.json'), JSON.stringify({ ...rig, images: join(rigDir, 'images') }));
  const hold = (tracks: unknown[]): Record<string, unknown> => ({ duration: 0.1, loop: false, tracks });
  const animations = {
    open: hold([{ bone: 'root', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.1, v: [0] }] }]),
    shut: hold([{ group: 'eyes', property: 'scaley', keys: [{ t: 0, v: [squash] }, { t: 0.1, v: [squash] }] }]),
  };
  writeFileSync(join(dest, 'motion.json'), JSON.stringify({ ...motion, animations }));
  const rigc = suiteRigc();
  const run = (args: string[]): string | null => {
    const r = spawnSync(rigc, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
    return r.status === 0 ? null : `rigc ${args[0]} exit ${r.status}: ${`${r.stdout}${r.stderr}`.trim().split('\n').slice(-2).join(' | ')}`;
  };
  const max = String(Math.max(...LASH_RIG));
  const err =
    run(['build', '--rig', join(dest, 'rig.json'), '--motion', join(dest, 'motion.json'), '--out', join(dest, 'build'), '--profile', 'spine']) ??
    run(['render', '--candidate', join(dest, 'build'), '--animation', 'open', '--fps', '10', '--max', max, '--out', join(dest, 'open')]) ??
    run(['render', '--candidate', join(dest, 'build'), '--animation', 'shut', '--fps', '10', '--max', max, '--out', join(dest, 'shut')]);
  return err ?? { open: readFrameSet(join(dest, 'open')), shut: readFrameSet(join(dest, 'shut')) };
}

/** Pixels of `a` and `b` that differ in any channel, inside `box` when one is given. */
function differingPx(a: Raster, b: Raster, box?: { x0: number; y0: number; x1: number; y1: number }): number {
  const bx = box ?? { x0: 0, y0: 0, x1: a.width, y1: a.height };
  let n = 0;
  for (let y = bx.y0; y < bx.y1; y++) {
    for (let x = bx.x0; x < bx.x1; x++) {
      const i = (y * a.width + x) * 4;
      if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) n++;
    }
  }
  return n;
}

/** issue #26: `motion.blink.still` — the loader, the rig stage's cut, and the rendered proof that the rest pose holds and the crease does not squash. */
function runBlinkStillCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'refusals' | 'runCli' | 'suiteRigc' | 'temp' | 'writeRigFixture'
  >,
): void {
  const { buildRig, codes, refusals, runCli, temp, writeRigFixture } = dependencies;
  const r = buildRig(lashCfg(), lashParts(), lashImages());
  const low = r.rig.skins.default.lash?.lash as RegionAttachment | undefined;
  const up = r.rig.skins.default.lash_still?.lash_still as RegionAttachment | undefined;
  const img = new Map(r.images);
  const lowImg = img.get('lash.png');
  const upImg = img.get('lash_still.png');
  const whole = buildRig(lashCfg((c) => delete ((c.motion as Record<string, unknown>).blink as Record<string, unknown>).still), lashParts(), lashImages());
  // By hand (fixtures/rig.ts): the lash 14,17 16x9 cut at row 20 -> lower rows 20..25 (6 rows), upper 17..19 (3 rows), each padded by 4.
  // Lower centre (14 + 8, 20 + 3) = (22, 23) on eye (22, 27): (0, (64 - 23) - (64 - 27)) = (0, 4).
  // Upper centre (22, 17 + 1.5) = (22, 18.5) on head (24, 40): (-2, (64 - 18.5) - (64 - 40)) = (-2, 21.5).
  say(
    'RG13_A_BLINK_STILL_CUTS_THE_REGION_AT_ITS_ROW_INTO_A_BLINKING_AND_A_STILL_PIECE',
    r.rig.slots.map((sl) => `${sl.name}@${sl.bone}`).join(',') === 'face@head,eyewhite@eye,lash@eye,lash_still@head' &&
      low?.x === 0 &&
      low.y === 4 &&
      up?.x === -2 &&
      up.y === 21.5 &&
      lowImg?.width === 24 &&
      lowImg.height === 14 &&
      upImg?.width === 24 &&
      upImg.height === 11 &&
      JSON.stringify(r.motion) === JSON.stringify(whole.motion) &&
      JSON.stringify(r.rig.bones) === JSON.stringify(whole.rig.bones),
    `slots ${r.rig.slots.map((sl) => `${sl.name}@${sl.bone}`).join(', ')}; lash at ${low?.x},${low?.y} (${lowImg?.width}x${lowImg?.height}), lash_still at ${up?.x},${up?.y} (${upImg?.width}x${upImg?.height}); motion and bones ${JSON.stringify(r.motion) === JSON.stringify(whole.motion) && JSON.stringify(r.rig.bones) === JSON.stringify(whole.rig.bones) ? 'identical to' : 'DIFFERENT from'} the uncut rig's`,
    'the positive control, every figure derived in fixtures/rig.ts: the rows above the cut are drawn right after the part by <part>_still on the named bone, which no blink group names; the lower piece keeps the part\'s slot, so the blink keys nothing new',
  );

  const multiStill1304 = (badRow: boolean): CharacterConfig => lashCfg(c => {
    ((c.motion as Record<string, unknown>).blink as Record<string, unknown>).more = [2];
    if (badRow) stillOf(c).lash.row = 22;
  });
  const multiStillGood1304 = buildRig(multiStill1304(false), lashParts(), lashImages());
  const multiStillBad1304 = refusals(() => buildRig(multiStill1304(true), lashParts(), lashImages()));
  say('RG1304_STILL_SPLIT_IS_SHARED_AND_FAILURE_NAMES_EVERY_BLINK',
    isDeepStrictEqual(multiStillGood1304.images, r.images) &&
      multiStillBad1304?.problems.length === 2 && multiStillBad1304.problems.every(p => p.code === 'RIG_STILL_ROW_CLEAR') &&
      multiStillBad1304.problems[0].object.endsWith('(config.motion.blink.t)') &&
      multiStillBad1304.problems[1].object.endsWith('(config.motion.blink.more[0])'),
    JSON.stringify(multiStillBad1304?.problems),
    'issue #1304: repeated blinks retain the same split images; a cut through art names each owning blink');

  const through = refusals(() => buildRig(lashCfg((c) => (stillOf(c).lash.row = 22)), lashParts(), lashImages()));
  const edge = refusals(() => buildRig(lashCfg((c) => (stillOf(c).lash.row = 17)), lashParts(), lashImages()));
  const bare = lashImages();
  const noCrease = bare.get('lash') as Raster;
  for (let i = 0; i < 16 * 2 * 4; i++) noCrease.data[i] = 0;
  const bareParts = lashParts();
  bareParts.parts.find((p) => p.name === 'lash')!.opaque_px = 80;
  const empty = refusals(() => buildRig(lashCfg((c) => (stillOf(c).lash.row = 18)), bareParts, bare));
  const takenParts = lashParts();
  takenParts.parts.push({ ...takenParts.parts[1], name: 'lash_still' });
  // Past the loader, whose plan does not make lash_still: the rig stage's own check, for a caller that skipped it.
  const takenCfg = lashConfig();
  (takenCfg.regions as Record<string, string>).lash_still = 'head';
  const taken = refusals(() => buildRig(takenCfg as unknown as CharacterConfig, takenParts, new Map([...lashImages(), ['lash_still', lashImages().get('eyewhite') as Raster]])));
  say(
    'RG14_A_CUT_THROUGH_ART_ON_THE_EDGE_WITH_AN_EMPTY_PIECE_OR_ONTO_A_TAKEN_NAME_IS_REFUSED',
    codes(through) === 'RIG_STILL_ROW_CLEAR config.motion.blink.still.lash.row' &&
      (through?.problems[0].detail.includes('16 pixel(s)') ?? false) &&
      codes(edge) === 'RIG_STILL_ROW_INSIDE_PART config.motion.blink.still.lash.row' &&
      codes(empty) === 'RIG_STILL_PIECES_HAVE_ART config.motion.blink.still.lash.row' &&
      codes(taken) === 'RIG_STILL_NAME_FREE config.motion.blink.still.lash',
    `row 22 (lash line) -> ${codes(through)}: ${through?.problems[0]?.detail.slice(0, 90) ?? ''}…; row 17 (the part's top) -> ${codes(edge)}; the crease erased, row 18 -> ${codes(empty)}; a part already named lash_still -> ${codes(taken)}`,
    'a cut through art is not exact even at rest — measured on the demo example cut through its lash line: the setup-pose render moved 36 px (max 7 levels) at render scale 0.942 — so only a clear row is accepted; a piece with no art holds nothing still, and a taken slot name would draw one part twice',
  );

  const off = refusals(() => parseConfig(((): Record<string, unknown> => {
    const c = lashConfig();
    stillOf(c).lash.bone = 'eye';
    stillOf(c).face = { row: 20, bone: 'head' };
    stillOf(c).cloth = { row: 20, bone: 'nowhere' };
    stillOf(c).eyewhite = { row: 20.5, bone: 'head' };
    return c;
  })()));
  const got = off?.problems.map((p) => `${p.code} ${p.object}`) ?? [];
  const want = [
    'CONFIG_STILL_OFF_THE_BLINK config.motion.blink.still.lash.bone',
    'CONFIG_STILL_OFF_THE_BLINK config.motion.blink.still.face',
    'CONFIG_NAME_RESOLVES config.motion.blink.still.cloth.bone',
    'CONFIG_NAME_RESOLVES config.motion.blink.still.cloth',
    'CONFIG_FIELD_TYPE config.motion.blink.still.eyewhite.row',
  ];
  say(
    'RG15_THE_LOADER_REFUSES_A_STILL_PIECE_THAT_WOULD_BLINK_OR_HOLDS_NOTHING_STILL_BY_NAME',
    refusals(() => lashCfg()) === null && got.length === want.length && want.every((w) => got.includes(w)),
    `the fixture's still loads: ${codes(refusals(() => lashCfg()))}; planted -> ${got.join('; ')}`,
    'a still piece on an eye bone blinks anyway, a cut of a part the blink never moves holds nothing still, and a bone or part that resolves to nothing is the silence the loader exists to name',
  );

  const dir = temp('blink-still');
  try {
    const cut = writeRigFixture(join(dir, 'cut'), lashConfig(true), lashImages(), lashParts());
    const uncut = writeRigFixture(join(dir, 'uncut'), lashConfig(false), lashImages(), lashParts());
    const a = runCli(['rig', '--config', cut.config, '--parts', cut.parts, '--out', join(dir, 'cut', 'rig')]);
    const b = runCli(['rig', '--config', uncut.config, '--parts', uncut.parts, '--out', join(dir, 'uncut', 'rig')]);
    const ra = a.status === 0 ? stillAndShut(join(dir, 'cut', 'rig'), join(dir, 'cut', 'r'), 0.12, dependencies) : `rig exit ${a.status}`;
    const rb = b.status === 0 ? stillAndShut(join(dir, 'uncut', 'rig'), join(dir, 'uncut', 'r'), 0.12, dependencies) : `rig exit ${b.status}`;
    let detail: string;
    let ok = false;
    if (typeof ra === 'string' || typeof rb === 'string') detail = `cut: ${typeof ra === 'string' ? ra : 'rendered'}; uncut: ${typeof rb === 'string' ? rb : 'rendered'}`;
    else {
      const H = LASH_RIG[1];
      const stage = { x: -LASH_RIG[0] / 2, y: 0, width: LASH_RIG[0], height: H };
      const crease = frameBox([{ ...lashParts().parts[2], x: LASH_CREASE.x0, y: LASH_CREASE.y0, w: LASH_CREASE.x1 - LASH_CREASE.x0, h: LASH_CREASE.y1 - LASH_CREASE.y0 }], H, stage, ra.open.viewport);
      const eyeBox = frameBox([lashParts().parts[1]], H, stage, ra.open.viewport);
      const restSame = differingPx(ra.open.frames[0].image, rb.open.frames[0].image);
      const creaseCut = crease === null ? -1 : differingPx(ra.open.frames[0].image, ra.shut.frames[0].image, crease);
      const creaseUncut = crease === null ? -1 : differingPx(rb.open.frames[0].image, rb.shut.frames[0].image, crease);
      const hole = eyeBox === null ? null : blinkFigures(ra.open.frames[0].image, ra.shut.frames[0].image, ra.open.background, eyeBox, 40);
      ok = restSame === 0 && creaseCut === 0 && creaseUncut > 0 && hole !== null && hole.holePx === 0 && hole.px > 0;
      detail = `setup pose, cut vs uncut: ${restSame} differing px of ${ra.open.frames[0].image.width}x${ra.open.frames[0].image.height}; the crease box ${crease === null ? 'off the frame' : boxLabelOf(crease)} with the eyes shut vs open: cut ${creaseCut} px, uncut ${creaseUncut} px; the eyewhite box shut: ${hole === null ? 'off the frame' : `${hole.holePx} hole px of ${hole.px}`}`;
    }
    say(
      'RG16_THE_CUT_RIG_IS_THE_UNCUT_ONE_AT_REST_AND_ITS_CREASE_DOES_NOT_MOVE_WHEN_THE_EYE_SHUTS',
      ok,
      detail,
      "issue #26's proof, rendered by the installed rigc: the cut changes no pixel of the setup pose, the crease rows are the same pixels with the blink held shut, the same crease in the uncut rig moves, and the shut eye opens no hole — the face is under it",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const runStillCollision = (baseName: string, collidingName: string): PartsError | null => {
    const raw = lashConfig();
    (raw.assemble as Record<string, unknown>).plan = [
      [baseName, 'head', 'eyelash-r'],
      [collidingName, 'head', 'eyewhite-r'],
    ];
    raw.regions = { [baseName]: 'eye', [collidingName]: 'head' };
    ((raw.motion as Record<string, unknown>).blink as Record<string, unknown>).still = {
      [baseName]: { row: 20, bone: 'head' },
    };
    const baseParts = lashParts();
    const p: PartsFile = {
      ...baseParts,
      parts: [
        { ...baseParts.parts[2], name: baseName },
        { ...baseParts.parts[1], name: collidingName },
      ],
    };
    const baseImgs = lashImages();
    const imgs = new Map<string, Raster>([
      [baseName, baseImgs.get('lash') as Raster],
      [collidingName, baseImgs.get('eyewhite') as Raster],
    ]);
    return refusals(() => buildRig(parseConfig(raw), p, imgs));
  };
  const runAltCollision = (basePartName: string, setName: string): PartsError | null => {
    const raw = lashConfig(false);
    (raw.assemble as Record<string, unknown>).plan = [
      ['face', 'head', 'face'],
      [basePartName, 'head', 'eyelash-r'],
      ['lash', 'head', 'eyewhite-r'],
    ];
    raw.regions = { face: 'head', [basePartName]: 'eye', lash: 'eye' };
    const baseParts = lashParts();
    const altRecord = { ...baseParts.parts[1], name: 'lash' };
    const p: PartsFile = {
      ...baseParts,
      parts: [
        baseParts.parts[0],
        { ...baseParts.parts[2], name: basePartName },
        altRecord,
      ],
      alternates: [
        {
          name: setName,
          parts: ['lash'],
          slots: { lash: `${setName}_lash` },
          records: [altRecord],
          ghost_px: {},
          recomposite: { mean_abs: 0, within_limit: 0, within_share: 1, error_limit: 0, error_px: 0, covered_alpha: 8, uncovered_error_px: 0, hole_count: 0, holes_listed: 0, holes: [] },
        },
      ],
    };
    const baseImgs = lashImages();
    const imgs = new Map<string, Raster>([
      ['face', baseImgs.get('face') as Raster],
      [basePartName, baseImgs.get('lash') as Raster],
      ['lash', baseImgs.get('eyewhite') as Raster],
      [`${setName}_lash`, baseImgs.get('eyewhite') as Raster],
    ]);
    return refusals(() => buildRig(parseConfig(raw), p, imgs));
  };
  const stillCase = runStillCollision('face', 'Face_still');
  const stillNfd = runStillCollision('\u00e9', 'e\u0301_still');
  const stillNearMiss = runStillCollision('face', 'face_upper_still');
  const altCase = runAltCollision('Warm_lash', 'warm');
  const altNfd = runAltCollision('\u00e9_lash', 'e\u0301');
  const altNearMiss = runAltCollision('Warm_lash', 'cool');
  say(
    'RG17_CASE_AND_UNICODE_COLLIDING_STILL_AND_ALTERNATE_IMAGES_ARE_REFUSED_WITH_BOTH_NAMES',
    stillCase?.problems.some((q) => q.code === 'RIG_STILL_NAME_FREE' && q.detail.includes('"face_still"') && q.detail.includes('"Face_still"')) === true &&
      stillNfd?.problems.some((q) => q.code === 'RIG_STILL_NAME_FREE' && q.detail.includes('"\u00e9_still"') && q.detail.includes('"e\u0301_still"')) === true &&
      stillNearMiss === null &&
      altCase?.problems.some((q) => q.code === 'DEPTH_SHEET_UNAMBIGUOUS' && q.detail.includes('"Warm_lash.png"') && q.detail.includes('"warm_lash.png"')) === true &&
      altNfd?.problems.some((q) => q.code === 'DEPTH_SHEET_UNAMBIGUOUS' && q.detail.includes('"\u00e9_lash.png"') && q.detail.includes('"e\u0301_lash.png"')) === true &&
      altNearMiss === null,
    `face + Face_still -> ${codes(stillCase)} (${stillCase?.problems[0]?.detail ?? ''}); NFC é + NFD e\\u0301_still -> ${codes(stillNfd)} (${stillNfd?.problems[0]?.detail ?? ''}); face + face_upper_still -> ${codes(stillNearMiss)}; Warm_lash + warm:lash -> ${codes(altCase)} (${altCase?.problems[0]?.detail ?? ''}); NFC é_lash + NFD e\\u0301:lash -> ${codes(altNfd)} (${altNfd?.problems[0]?.detail ?? ''}); Warm_lash + cool:lash -> ${codes(altNearMiss)}`,
    'issue #1172: buildRig folds still and output image names with NFC + lower-case in memory so both case and NFC/NFD collisions are refused with both names before any file is written',
  );
}

/** The sorted bone names a part's attachment binds in rigc's compiled model document under `buildDir` (issue #536). */
function modelBoundNames(buildDir: string, part: string): string[] | null {
  const path = join(buildDir, RIGC_MODEL_DOCUMENT);
  if (!existsSync(path)) return null;
  const model = JSON.parse(readFileSync(path, 'utf8')) as { skins: Array<{ name: string; attachments: Record<string, Record<string, { vertices?: { bindings?: Array<Array<{ bone: string }>> } }>> }> };
  const bindings = model.skins.find((s) => s.name === 'default')?.attachments[part]?.[part]?.vertices?.bindings;
  return bindings === undefined ? null : [...new Set(bindings.flatMap((v) => v.map((e) => e.bone)))].sort();
}

/** A bone's world rotation in degrees, `atan2(c, a)`. */
function worldDeg(b: GeometryBone): number {
  return (Math.atan2(b.c, b.a) * 180) / Math.PI;
}

/** The largest per-frame |difference| between two bones' world rotations, in degrees, the shortest way round. */
function turnGap(a: Array<Map<string, GeometryBone>>, boneA: string, b: Array<Map<string, GeometryBone>>, boneB: string): number {
  let worst = 0;
  a.forEach((fr, i) => {
    const d = worldDeg(fr.get(boneA) as GeometryBone) - worldDeg(b[i].get(boneB) as GeometryBone);
    worst = Math.max(worst, Math.abs(((((d + 180) % 360) + 360) % 360) - 180));
  });
  return worst;
}

/**
 * Issue #535 at the rig stage and in the draft: a part that rides another
 * part's bone travels with it.
 *
 * ## By hand
 *
 * The rig fixture plus `pin` (full:headwear) at (13, 13), 2x2 = **4 px**, a
 * region on `hem0` — a chain link, so a bone a part can own, which `cloth`'s
 * mesh (16x8 = **128 px**) binds too: its host is `cloth`, and `pin`, binding
 * no other ownable bone and hosting none, rides it. parts.json draws `pin`
 * after `cloth`, so the draft puts it at cloth − 0.001 = **0.85446875**.
 *
 * The issue's table, authored: pivot 0.680647, pin 0.009765625 (the nearest),
 * cloth 0.85546875, eye 0.640625. Span 0.680647 − 0.009765625 = 0.670881375;
 * pin travels **+1**, cloth (0.680647 − 0.85546875) / 0.670881375 =
 * **−0.260585**: 1.2606 of the dial apart, past {@link TURN_RIDER_APART}.
 *
 * Drafted (runs: topwear 0.85546875, headwear 0.009765625, face 0.640625):
 * pivot (128 · 0.85546875 + 8 · 0.640625 + 4 · 0.85446875) / 140 =
 * 0.843163; nearest eye 0.640625, span 0.202538; cloth −0.060758, pin
 * −0.05582 — 0.004938 apart, 0.2963 px at a dial of 60.
 *
 * The own-host control (as RG144's `hairpin` on its own `hairpin_r`/`_l`):
 * `pin` on a leaf bone `pinbone` nothing else binds hosts that bone itself, so
 * it rides nothing and the issue's depths build.
 */
function runTurnRiderRigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, readPartSet, refusals, runCli, temp, writeRigFixture }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'readPartSet' | 'refusals' | 'runCli' | 'temp' | 'writeRigFixture'
  >,
): void {
  const dir = temp('turn-rider');
  try {
    const DIAL = 60;
    const order = ['cloth', 'eye', 'pin'];
    const partsOf = (): PartsFile => {
      const p = rigParts();
      return { ...p, parts: [...p.parts, { ...p.parts[0], name: 'pin', from: 'full:headwear', x: 13, y: 13, w: 2, h: 2, opaque_px: 4 }] };
    };
    const imagesOf = (): Map<string, Raster> => new Map([...rigImages(), ['pin', block(2, 2)]]);
    const cfgOf = (bone: 'hem0' | 'pinbone', turn?: TurnSpec): Record<string, unknown> => {
      const c = rigConfig();
      (c.assemble as { plan: unknown[] }).plan.push(['pin', 'full', 'headwear']);
      if (bone === 'pinbone') c.bones = [...(c.bones as unknown[]), { name: 'pinbone', parent: 'body', at: [14, 13] }];
      c.regions = { ...(c.regions as Record<string, string>), pin: bone };
      if (turn !== undefined) c.turn = turn;
      return c;
    };
    const ISSUE: TurnSpec = { pivot: 0.680647, depths: { cloth: 0.85546875, eye: 0.640625, pin: 0.009765625 } };
    const run = (rows: Array<[string, number]>): LayerSet => ({
      form: 'wrapper',
      hidden: [],
      source: 'fixture layers.json',
      canvas: { w: 1, h: 1 },
      layers: rows.map(([tag, d], i) => ({ name: tag, tag: readTag(tag) as TagReading, file: null, pixels: newRaster(1, 1), left: 0, top: 0, right: 1, bottom: 1, depth: d, drawOrder: i, opaquePx: 1 })),
    });
    const runs = { full: run([['topwear', 0.85546875], ['headwear', 0.009765625]]), head: run([['face', 0.640625]]) };
    const fx = writeRigFixture(join(dir, 'hem0'), cfgOf('hem0'), imagesOf(), partsOf());
    const P = readPartSet(fx.parts);
    const drafted = draftTurn(P, runs, parseConfig(cfgOf('hem0')));
    // Bar 2's mutant: the parameter that reads the riders by bone left out — the draft before #535.
    const mutant = draftTurn(P, runs);
    const build = (bone: 'hem0' | 'pinbone', turn: TurnSpec | null): RigOutput | PartsError => {
      if (turn === null) return new PartsError([{ code: 'NO_TURN', object: 'draft', detail: 'no turn was drafted' }]);
      return refusals(() => buildRig(parseConfig(cfgOf(bone, turn)), partsOf(), imagesOf())) ?? buildRig(parseConfig(cfgOf(bone, turn)), partsOf(), imagesOf());
    };
    const scale = (r: RigOutput | PartsError, part: string): number | null => {
      if (r instanceof PartsError) return null;
      const c = (r.rig.constraints ?? []).find((k) => k.name === `turn_${part}`) as { properties?: { x?: { to?: { x?: { scale?: number } } } } } | undefined;
      return c?.properties?.x?.to?.x?.scale ?? null;
    };
    /** Bar 1's equality on a turn: the rider's fraction within TURN_RIDER_APART of its host's, the failure naming the part. */
    const rides = (turn: TurnSpec | null, rider: string, host: string): { ok: boolean; line: string } => {
      if (turn === null) return { ok: false, line: `"${rider}": no turn drafted` };
      const fr = new Map(turnFractions(turn, order).map((f) => [f.part, f.fraction]));
      const fp = fr.get(rider) ?? Number.NaN;
      const fh = fr.get(host) ?? Number.NaN;
      const ok = Math.abs(fp - fh) <= TURN_RIDER_APART;
      return { ok, line: `${ok ? '' : `FAILS for "${rider}": `}"${rider}" ${fp} (${pyRound(fp * DIAL, 4)} px at +${DIAL}) vs "${host}" ${fh} (${pyRound(fh * DIAL, 4)} px), apart ${pyRound(Math.abs(fp - fh), 6)} of the dial against ${TURN_RIDER_APART}` };
    };
    const refusalLine = (r: RigOutput | PartsError): string => (r instanceof PartsError ? r.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ') : 'built green');
    const one = (r: RigOutput | PartsError, code: string, object: string): boolean => r instanceof PartsError && r.problems.length === 1 && r.problems[0].code === code && r.problems[0].object === object;

    // (a) the draft and (b) the rig stage, on the issue's figures.
    const authored = build('hem0', ISSUE);
    const greenDraft = build('hem0', drafted.turn);
    const rideNote = drafted.notes.find((n) => n.startsWith('turn: "pin" rides "cloth" by bone')) ?? '';
    const fp = scale(greenDraft, 'pin');
    const fc = scale(greenDraft, 'cloth');
    const travelGap = fp === null || fc === null ? Number.POSITIVE_INFINITY : Math.abs(fp - fc) * DIAL;
    const refused = authored instanceof PartsError ? (authored.problems[0]?.detail ?? '') : '';
    // Nothing written on refusal: the CLI's rig stage over the authored depths.
    const cliFix = writeRigFixture(join(dir, 'cli'), cfgOf('hem0', ISSUE), imagesOf(), partsOf());
    const cliOut = join(dir, 'cli', 'out');
    const cli = runCli(['rig', '--config', cliFix.config, '--parts', cliFix.parts, '--out', cliOut]);
    say(
      'RG535_A_PART_ON_ANOTHER_PARTS_BONE_IS_DRAFTED_AT_ITS_HOSTS_DEPTH_AND_AN_AUTHORED_DEPTH_FAR_FROM_THE_HOSTS_IS_REFUSED_BY_NAME',
      drafted.turn !== null &&
        drafted.turn.depths.pin === turnRiderDepth(0.85546875, true) &&
        drafted.turn.depths.cloth === 0.85546875 &&
        rideNote.includes('drawn above it; own full:headwear 0.009765625') &&
        one(authored, 'CONFIG_TURN_RIDER_DEPTH', 'config.turn.depths.pin') &&
        refused.includes('fraction +1.0000') &&
        refused.includes('"pin" rides "cloth" by bone') &&
        refused.includes('travels -0.2606') &&
        refused.includes(`more than ${TURN_RIDER_APART} of pivot`) &&
        refused.includes('0.85446875') &&
        cli.status !== 0 &&
        cli.out.includes('CONFIG_TURN_RIDER_DEPTH') &&
        !existsSync(join(cliOut, 'rig.json')) &&
        fp !== null &&
        fc !== null &&
        travelGap <= TURN_RIDER_APART * DIAL,
      `drafted ${JSON.stringify(drafted.turn)}; "${rideNote}"; authored (the issue's table) -> ${refusalLine(authored)}; the CLI: exit ${cli.status}, rig.json ${existsSync(join(cliOut, 'rig.json')) ? 'WRITTEN' : 'not written'}; drafted -> ${refusalLine(greenDraft)}, constraint fractions pin ${fp} and cloth ${fc}, travel at +${DIAL}: pin ${fp === null ? 'none' : pyRound(fp * DIAL, 4)} px, cloth ${fc === null ? 'none' : pyRound(fc * DIAL, 4)} px, ${pyRound(travelGap, 4)} px apart against ${pyRound(TURN_RIDER_APART * DIAL, 4)}`,
      "issue #535 (HQ: both halves): the config states which bone a part rides; a part whose every ownable bone another carried part hosts is the ornament pinned to it, so the draft carries it at the host's depth by draw order, as #271's face riders, and an authored depth that sends it more than 0.1 of the dial away from its host is refused by name with both fractions — the issue's figures, derived by hand above",
    );

    // The own-host control: the ornament on a leaf bone nothing else binds is its own carrier.
    const ownDraft = draftTurn(readPartSet(writeRigFixture(join(dir, 'pinbone'), cfgOf('pinbone'), imagesOf(), partsOf()).parts), runs, parseConfig(cfgOf('pinbone')));
    const ownBuilt = build('pinbone', ISSUE);
    say(
      'RG535_A_PART_ON_A_LEAF_BONE_ONLY_IT_BINDS_IS_ITS_OWN_CARRIER_AND_THE_ISSUES_DEPTHS_BUILD',
      ownDraft.turn !== null &&
        ownDraft.turn.depths.pin === 0.009765625 &&
        !ownDraft.notes.some((n) => n.includes('by bone')) &&
        !(ownBuilt instanceof PartsError) &&
        scale(ownBuilt, 'pin') === 1 &&
        scale(ownBuilt, 'cloth') === -0.260585,
      `pin on "pinbone": drafted ${JSON.stringify(ownDraft.turn)}; the issue's depths -> ${refusalLine(ownBuilt)}, fractions pin ${scale(ownBuilt, 'pin')}, cloth ${scale(ownBuilt, 'cloth')}`,
      "issue #535: a bone only one part binds is that part's own (RG144's hairpin on hairpin_r/_l), so binding it is no rider relation and the part keeps its own See-through median — the rule never fires on a bone nobody shares",
    );

    // Bar 2: the ornament at its own layer depth again.
    const mutRides = rides(mutant.turn, 'pin', 'cloth');
    const mutBuilt = build('hem0', mutant.turn);
    const okRides = rides(drafted.turn, 'pin', 'cloth');
    say(
      'RG535_THE_MUTANT_AT_ITS_OWN_LAYER_DEPTH_FAILS_THE_EQUALITY_NAMING_THE_PART_AND_THE_RIG_STAGE_REFUSES_IT',
      okRides.ok &&
        mutant.turn !== null &&
        mutant.turn.depths.pin === 0.009765625 &&
        !mutRides.ok &&
        mutRides.line.startsWith('FAILS for "pin"') &&
        one(mutBuilt, 'CONFIG_TURN_RIDER_DEPTH', 'config.turn.depths.pin'),
      `drafted: ${okRides.line}; mutant (riders by bone not read) ${JSON.stringify(mutant.turn)}: ${mutRides.line}; its rig -> ${refusalLine(mutBuilt)}`,
      'issue #535 bar 2: take the depth from the ornament\'s own See-through layer again and the equality fails naming the part, and the refusal fires — the two halves each see the defect the issue measured',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #251 at the rig stage: the turn control on the rig fixture, with a
 * physics constraint on `hem1` so the idle and a physics step both run on the
 * bones the twins hang from.
 *
 * ## By hand
 *
 * `turn: {pivot: 0.5, depths: {cloth: 0.6, eye: 0.2}}`. The nearest part is
 * `eye` at 0.2, so the law's denominator is 0.5 − 0.2 = 0.3: `eye` travels
 * (0.5 − 0.2) / 0.3 = **1** of the control's x and `cloth` (0.5 − 0.6) / 0.3 =
 * **−0.333333**. `cloth` is a mesh on `hem` — slot bone `hem0`, weights on
 * `hem0` and `hem1` — and `eye` a region on `eye`, so the rig gains, after its
 * own bones, **turn** (under root, at its origin), **turn_cloth_hem0**,
 * **turn_cloth_hem1** and **turn_eye_eye**, each an identity child of its bone;
 * two transform constraints after the physics one; three detached rules. With
 * the control's x at 6 the eye's twin sits 6 to the right of `eye` and each
 * cloth twin 2 to the left of its link, in every idle frame, while every other
 * bone is where the build without `turn` puts it.
 */
function runTurnRigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, codes, constraintRender, POSE_BAR, readJsonFile, refusals, temp }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'constraintRender' | 'POSE_BAR' | 'readJsonFile' | 'refusals' | 'temp'
  >,
): void {
  const dir = temp('turn-rig');
  try {
    const physics = { type: 'physics', name: 'hem1_phys', bone: 'hem1', rotate: 1, inertia: 0.5, strength: 100, damping: 0.85, mass: 1, mix: 1 };
    const base = (): Record<string, unknown> => ({ ...rigConfig(), constraints: [physics] });
    const withTurn = (turn: Record<string, unknown>, edit: (c: Record<string, unknown>) => void = () => {}): Record<string, unknown> => {
      const c = { ...base(), turn };
      edit(c);
      return c;
    };
    const TURN = { pivot: 0.5, depths: { cloth: 0.6, eye: 0.2 } };
    const plain = buildRig(parseConfig(base()), rigParts(), rigImages());
    const t = buildRig(parseConfig(withTurn(TURN)), rigParts(), rigImages());
    const added = t.rig.bones.slice(plain.rig.bones.length);
    const tc = (t.rig.constraints ?? []).slice(1);
    const clothWeights = new Set(((t.rig.skins.default.cloth.cloth as MeshAttachment).weights ?? []).flatMap((v) => v.map((w) => w.bone)));
    // Undo the turn by hand: drop what it added and put each twin's bone back. What is left must be the plain build.
    const undone = JSON.parse(JSON.stringify(t.rig)) as RigSpec;
    const back = new Map(added.filter((b) => b.parent !== undefined && b.name !== TURN_BONE).map((b) => [b.name, b.parent as string]));
    undone.bones = undone.bones.filter((b) => b.name !== TURN_BONE && !back.has(b.name));
    for (const sl of undone.slots) sl.bone = back.get(sl.bone) ?? sl.bone;
    for (const atts of Object.values(undone.skins.default)) for (const a of Object.values(atts)) if ('type' in a) for (const v of a.weights) for (const w of v) w.bone = back.get(w.bone) ?? w.bone;
    undone.constraints = (undone.constraints ?? []).filter((c) => c.type !== 'transform');
    if (undone.invariants?.detached !== undefined) {
      undone.invariants.detached = undone.invariants.detached.filter((d) => d.bone !== TURN_BONE);
      if (undone.invariants.detached.length === 0) delete undone.invariants.detached;
      if (Object.keys(undone.invariants).length === 0) delete undone.invariants;
    }
    say(
      'RG87_THE_TURN_ADDS_THE_CONTROL_A_TWIN_PER_PART_AND_BONE_AND_A_CONSTRAINT_PER_PART_WITH_THE_HAND_FRACTIONS_AND_MOVES_NOTHING_ELSE',
      JSON.stringify(added) ===
        JSON.stringify([
          { name: 'turn', parent: 'root', x: 0, y: 0 },
          { name: 'turn_cloth_hem0', parent: 'hem0', x: 0, y: 0 },
          { name: 'turn_cloth_hem1', parent: 'hem1', x: 0, y: 0 },
          { name: 'turn_eye_eye', parent: 'eye', x: 0, y: 0 },
        ]) &&
        JSON.stringify(tc) ===
          JSON.stringify([
            { type: 'transform', name: 'turn_cloth', bones: ['turn_cloth_hem0', 'turn_cloth_hem1'], source: 'turn', localSource: true, additive: true, properties: { x: { to: { x: { scale: -0.333333 } } } } },
            { type: 'transform', name: 'turn_eye', bones: ['turn_eye_eye'], source: 'turn', localSource: true, additive: true, properties: { x: { to: { x: { scale: 1 } } } } },
          ]) &&
        JSON.stringify(t.rig.slots.map((s) => s.bone)) === JSON.stringify(['turn_cloth_hem0', 'turn_eye_eye']) &&
        JSON.stringify([...clothWeights].sort()) === JSON.stringify(['turn_cloth_hem0', 'turn_cloth_hem1']) &&
        (t.rig.invariants?.detached ?? []).filter((d) => d.bone === TURN_BONE).length === 3 &&
        JSON.stringify(t.turn?.map((r) => [r.part, r.fraction, r.twins.length])) === JSON.stringify([['cloth', -0.333333, 2], ['eye', 1, 1]]) &&
        rigJsonText(undone) === rigJsonText(plain.rig) &&
        plain.turn === null &&
        plain.rig.bones.every((b) => b.name !== TURN_BONE),
      `added ${JSON.stringify(added)}; constraints ${JSON.stringify(tc)}; slots ${t.rig.slots.map((s) => `${s.name}->${s.bone}`).join(', ')}; cloth weights on ${[...clothWeights].sort().join(', ')}; ${turnLine(t.turn ?? []).trim()}; the turned rig with the turn taken back out ${rigJsonText(undone) === rigJsonText(plain.rig) ? 'is' : 'is NOT'} the plain build byte for byte`,
      'issue #251: each part is carried by leaf twins of the bones it binds — never by the <bone>_ctl parents the idle keys, which carry every part on the bone at one depth — and everything but the control, the twins, the slots and weights moved onto them, the constraints and their detached rules is the build without `turn`',
    );

    // Measured through rigc: the gate on the drafted constraints, the idle and the physics step on the bones, at rest and dialled.
    const plainR = constraintRender(join(dir, 'plain'), base(), 'ctl');
    const restR = constraintRender(join(dir, 'rest'), withTurn(TURN), 'ctl');
    constraintRender(join(dir, 'twins'), withTurn(TURN), 'ctl', (r) => ({ ...r, constraints: (r.constraints ?? []).filter((c) => c.type !== 'transform'), invariants: { ...r.invariants, detached: (r.invariants?.detached ?? []).filter((d) => d.bone !== TURN_BONE) } }));
    const DIAL = 6;
    const dialR = constraintRender(join(dir, 'dial'), withTurn(TURN), 'ctl', (r) => ({ ...r, bones: r.bones.map((b) => (b.name === TURN_BONE ? { ...b, x: DIAL } : b)) }));
    const framesOf = (r: ReturnType<typeof constraintRender>): Array<Map<string, GeometryBone>> => (typeof r.frames === 'string' ? [] : r.frames);
    const pf = framesOf(plainR);
    /** The largest |difference| over every frame and every bone of the plain build, field by field: 0 is bit-equal. */
    const offPlain = (fr: Array<Map<string, GeometryBone>>): number => {
      let worst = fr.length === pf.length && pf.length > 0 ? 0 : Number.POSITIVE_INFINITY;
      pf.forEach((m, i) => {
        for (const [n, b] of m) {
          const o = fr[i]?.get(n);
          if (o === undefined) worst = Number.POSITIVE_INFINITY;
          else for (const k of ['a', 'b', 'c', 'd', 'worldX', 'worldY'] as const) worst = Math.max(worst, Math.abs(o[k] - b[k]));
        }
      });
      return worst;
    };
    /** Per twin, the largest gap over every frame between (twin − its bone) and (dx, 0) in world units. */
    const twinGap = (fr: Array<Map<string, GeometryBone>>, twin: string, bone: string, dx: number): number => {
      let worst = fr.length > 0 ? 0 : Number.POSITIVE_INFINITY;
      for (const m of fr) {
        const a = m.get(twin);
        const b = m.get(bone);
        worst = a === undefined || b === undefined ? Number.POSITIVE_INFINITY : Math.max(worst, Math.abs(a.worldX - b.worldX - dx), Math.abs(a.worldY - b.worldY));
      }
      return worst;
    };
    const restOff = offPlain(framesOf(restR));
    const dialOff = offPlain(framesOf(dialR));
    const restTwin = Math.max(twinGap(framesOf(restR), 'turn_eye_eye', 'eye', 0), twinGap(framesOf(restR), 'turn_cloth_hem0', 'hem0', 0), twinGap(framesOf(restR), 'turn_cloth_hem1', 'hem1', 0));
    const eyeGap = twinGap(framesOf(dialR), 'turn_eye_eye', 'eye', DIAL);
    const clothGap = Math.max(twinGap(framesOf(dialR), 'turn_cloth_hem0', 'hem0', -DIAL / 3), twinGap(framesOf(dialR), 'turn_cloth_hem1', 'hem1', -DIAL / 3));
    // The physics step is running: hem1's world rotation is not the same in every frame.
    const hem1Turn = pf.map((m) => worldDeg(m.get('hem1') as GeometryBone));
    const swings = Math.max(...hem1Turn) - Math.min(...hem1Turn);
    const pngs = (sub: string): string[] => {
      const d = join(dir, sub, 'render', 'idle');
      return existsSync(d) ? readdirSync(d).filter((f) => /^f\d+\.png$/.test(f)).sort().map((f) => join(d, f)) : [];
    };
    const sameBytes = (a: string, b: string): number => {
      const x = pngs(a);
      const y = pngs(b);
      return x.length === y.length ? x.filter((f, i) => readFileSync(f).equals(readFileSync(y[i]))).length : -1;
    };
    const restFrames = pngs('rest').length;
    const greenLine = (r: ReturnType<typeof constraintRender>): string => (typeof r.frames === 'string' ? r.frames : `rigc build exit 0, ${r.frames.length} idle frame(s)`);
    say(
      'RG88_RIGC_GATES_THE_TURN_GREEN_AND_THE_DIAL_MOVES_ONLY_THE_TWINS_BY_THE_HAND_FRACTIONS_WHILE_IDLE_AND_PHYSICS_RUN_ON_THE_BONES_AS_BEFORE',
      typeof restR.frames !== 'string' &&
        typeof dialR.frames !== 'string' &&
        swings > POSE_BAR &&
        restOff === 0 &&
        dialOff === 0 &&
        restTwin === 0 &&
        eyeGap <= POSE_BAR &&
        clothGap <= POSE_BAR &&
        restFrames > 0 &&
        sameBytes('twins', 'rest') === restFrames &&
        sameBytes('dial', 'rest') === 0,
      `plain: ${greenLine(plainR)}, hem1 swings ${pyRound(swings, 6)} degrees over the idle (physics and keys); turned at rest: ${greenLine(restR)}; every plain bone in every frame off by at most ${restOff} at rest and ${dialOff} with the control at x ${DIAL}; twins at rest off their bones by ${restTwin}; dialled, eye's twin off (+${DIAL}, 0) by ${pyRound(eyeGap, 9)} and cloth's off (−${DIAL}/3, 0) by ${pyRound(clothGap, 9)}; idle PNGs byte-equal to the turned build at rest: ${sameBytes('twins', 'rest')} of ${restFrames} with the transform constraints taken out, ${sameBytes('dial', 'rest')} of ${restFrames} with the control at ${DIAL} (the planted negative)`,
      'issue #251: the control is a dial — at rest the constraints add exactly nothing (the frames are the twins-only rig\'s, byte for byte), and turned it moves each part by its fraction and nothing the idle keys or a physics constraint owns: their bones are bit-equal to the build without `turn` in every frame, so the twins ride the idle and the physics step rather than replacing them',
    );

    // RG536 — issue #536: the row names the bones the emitted model binds. The cloth's row in the turned build's
    // mesh_report.json, the delta row's reading of the same attachment (`deltaRow`, remesh --delta's) and the names in
    // the cloth's bindings in rigc's compile of that rig (skeleton.model.json) are one list: by hand (RG87) the twins
    // turn_cloth_hem0 and turn_cloth_hem1. Before the fix the row named the config's segment bones, hem0 and hem1 —
    // the list the build without `turn` binds, and the planted reading here. The counts do not move, and a build whose
    // only meshed part sits at the pivot (no twin) writes the plain build's mesh_report.json byte for byte.
    const reportRow = (sub: string, part: string): MeshReport | undefined => (readJsonFile(join(dir, sub, 'out', 'mesh_report.json')) as unknown as MeshReport[] | null)?.find((r) => r.part === part);
    const restRow = reportRow('rest', 'cloth');
    const plainRow = reportRow('plain', 'cloth');
    const restModel = modelBoundNames(join(dir, 'rest', 'build'), 'cloth');
    const plainModel = modelBoundNames(join(dir, 'plain', 'build'), 'cloth');
    const restAtt = restR.rig?.skins.default.cloth?.cloth;
    const restDelta = restRow !== undefined && restAtt !== undefined && 'type' in restAtt ? (deltaRow(restRow as unknown as Parameters<typeof deltaRow>[0], restAtt).bones as string[]) : null;
    const twins536 = ['turn_cloth_hem0', 'turn_cloth_hem1'];
    const pivot536 = buildRig(parseConfig(withTurn({ pivot: 0.6, depths: { cloth: 0.6, eye: 0.2 } })), rigParts(), rigImages());
    say(
      'RG536_THE_TURNED_ROW_NAMES_THE_TWINS_THE_MODEL_BINDS_AS_THE_DELTA_ROW_DOES_AND_A_ROW_THE_TURN_DOES_NOT_CARRY_IS_UNCHANGED',
      JSON.stringify(restRow?.bones) === JSON.stringify(twins536) &&
        JSON.stringify(restModel) === JSON.stringify(twins536) &&
        JSON.stringify(restDelta) === JSON.stringify(twins536) &&
        JSON.stringify(plainRow?.bones) === JSON.stringify(['hem0', 'hem1']) &&
        JSON.stringify(plainModel) === JSON.stringify(['hem0', 'hem1']) &&
        JSON.stringify(plainRow?.bones) !== JSON.stringify(restModel) &&
        restRow?.max_influences === plainRow?.max_influences &&
        restRow?.mean_influences === plainRow?.mean_influences &&
        rigJsonText(pivot536.meshReport) === rigJsonText(plain.meshReport) &&
        JSON.stringify(t.meshReport.map((r) => r.bones)) === JSON.stringify([twins536]),
      `turned: row ${JSON.stringify(restRow?.bones)}, delta reading ${JSON.stringify(restDelta)}, skeleton.model.json bindings ${JSON.stringify(restModel)}; plain: row ${JSON.stringify(plainRow?.bones)}, bindings ${JSON.stringify(plainModel)} (the pre-#536 reading of the turned row, ${plainRow === undefined || JSON.stringify(plainRow.bones) !== JSON.stringify(restModel) ? 'not' : 'EQUAL to'} the turned model's); influences ${restRow?.max_influences}/${restRow?.mean_influences} turned, ${plainRow?.max_influences}/${plainRow?.mean_influences} plain; cloth at the pivot: mesh_report.json ${rigJsonText(pivot536.meshReport) === rigJsonText(plain.meshReport) ? 'is' : 'is NOT'} the plain build's byte for byte`,
      'issue #536: a consumer that diffs two reports must see a bone change only when the binding changed, so every mode names what the emitted model binds — the turn\'s twins here, read off the written attachment after the turn — the reading remesh --delta already took; renaming a bone moves no count, and a rig the turn does not rebind reads back the names it always wrote',
    );

    // Names the turn needs, taken; and a part at the pivot depth, which stays.
    const twinTaken = refusals(() => buildRig(parseConfig(withTurn(TURN, (c) => (c.bones as unknown[]).push({ name: 'turn_eye_eye', parent: 'body', at: [20, 20] }))), rigParts(), rigImages()));
    const cTaken = refusals(() => buildRig(parseConfig(withTurn(TURN, (c) => (c.constraints as unknown[]).push({ type: 'transform', name: 'turn_eye', bones: ['eye'], source: 'body' }))), rigParts(), rigImages()));
    const atPivot = buildRig(parseConfig(withTurn({ pivot: 0.6, depths: { cloth: 0.6, eye: 0.2 } })), rigParts(), rigImages());
    const pivotAdded = atPivot.rig.bones.slice(plain.rig.bones.length).map((b) => b.name);
    say(
      'RG89_A_NAME_THE_TURN_NEEDS_THAT_IS_TAKEN_IS_REFUSED_BY_NAME_AND_A_PART_AT_THE_PIVOT_DEPTH_STAYS',
      twinTaken?.problems.length === 1 &&
        twinTaken.problems[0].code === 'RIG_TURN_NAME_FREE' &&
        twinTaken.problems[0].object === 'bone "turn_eye_eye"' &&
        cTaken?.problems.length === 1 &&
        cTaken.problems[0].code === 'RIG_TURN_NAME_FREE' &&
        cTaken.problems[0].object === 'transform constraint "turn_eye"' &&
        JSON.stringify(pivotAdded) === JSON.stringify(['turn', 'turn_eye_eye']) &&
        (atPivot.rig.constraints ?? []).filter((c) => c.type === 'transform').length === 1 &&
        turnLine(atPivot.turn ?? []).includes('cloth stays (depth 0.6, the pivot\'s)'),
      `a config bone "turn_eye_eye" -> ${codes(twinTaken)}: ${twinTaken?.problems[0]?.object ?? ''}; a config transform "turn_eye" -> ${codes(cTaken)}: ${cTaken?.problems[0]?.object ?? ''}; pivot 0.6 = cloth's depth -> added ${pivotAdded.join(', ')}; ${turnLine(atPivot.turn ?? []).trim()}`,
      'issue #251: a twin or a constraint the turn writes under a name the rig already holds would shadow it, so it is refused by name; a part at the pivot depth travels 0 of the dial and is said to stay rather than given a twin that does nothing',
    );

    const probeRig90 = {
      bones: [
        { name: 'root', x: 0, y: 0 },
        { name: 'head', parent: 'root', x: 2, y: 945 },
        { name: 'eye_r', parent: 'head', x: -21.9, y: 53.3 },
        { name: 'eye_l', parent: 'head', x: 21.1, y: 52.8 },
        { name: 'nose', parent: 'head', x: 0.5, y: 39.2 },
      ],
      skins: {
        default: {
          face: { face: { image: 'face.png', x: -1, y: 49 } },
        },
      },
      invariants: { meshSlots: 0, meshTriangles: 0 },
    };
    const noSliderRig90 = structuredClone(probeRig90);
    const noSliderMot90 = { animations: { idle: { duration: 1, tracks: [] } } };
    applyFaceSurfaceDeform(noSliderRig90, noSliderMot90);
    const sliderRig90 = structuredClone(probeRig90);
    const featDepthYaw90 = { eye_r: 36, eye_l: 36, nose: 50 };
    const featDepthPitch90 = { eye_r: 34, eye_l: 34, nose: 46 };
    const sliderMot90: { groups: Record<string, string[]>; animations: Record<string, unknown> } = {
      groups: { features: ['eye_r', 'eye_l', 'nose'] },
      animations: {
        tilt: {
          duration: 2.5,
          tracks: [
            { group: 'features', property: 'translatey', keys: [{ t: 0, derive: { kind: 'pitch', degrees: -25, about: 48, depth: featDepthPitch90 } }, { t: 1.25, v: [0] }, { t: 2.0, derive: { kind: 'pitch', degrees: 15, about: 48, depth: featDepthPitch90 } }, { t: 2.5, derive: { kind: 'pitch', degrees: 25, about: 48, depth: featDepthPitch90 } }] },
            { group: 'features', property: 'scaley', keys: [{ t: 0, v: [0.9] }, { t: 1.25, v: [1] }, { t: 2.0, v: [0.9] }, { t: 2.5, v: [0.85] }] },
          ],
        },
        turn: {
          duration: 3.0,
          tracks: [
            { group: 'features', property: 'translatex', keys: [{ t: 0, derive: { kind: 'yaw', degrees: -30, about: -1.5, depth: featDepthYaw90 } }, { t: 1.5, v: [0] }, { t: 2.25, derive: { kind: 'yaw', degrees: 15, about: -1.5, depth: featDepthYaw90 } }, { t: 3.0, derive: { kind: 'yaw', degrees: 30, about: -1.5, depth: featDepthYaw90 } }] },
            { group: 'features', property: 'scalex', keys: [{ t: 0, v: [0.9] }, { t: 1.5, v: [1] }, { t: 2.25, v: [0.9] }, { t: 3.0, v: [0.85] }] },
          ],
        },
      },
    };
    // Populate scalex/scaley derive metadata on the non-zero keys so applyFaceSurfaceDeform evaluates them alongside translate.
    for (const tr of (sliderMot90.animations.tilt as { tracks: Array<{ property: string; keys: Array<{ t: number; v?: unknown; derive?: unknown }> }> }).tracks) {
      if (tr.property === 'scaley') {
        tr.keys = [
          { t: 0, derive: { kind: 'pitch', degrees: -25, about: 48, depth: featDepthPitch90 } },
          { t: 1.25, v: [1] },
          { t: 2.0, derive: { kind: 'pitch', degrees: 15, about: 48, depth: featDepthPitch90 } },
          { t: 2.5, derive: { kind: 'pitch', degrees: 25, about: 48, depth: featDepthPitch90 } },
        ];
      }
    }
    for (const tr of (sliderMot90.animations.turn as { tracks: Array<{ property: string; keys: Array<{ t: number; v?: unknown; derive?: unknown }> }> }).tracks) {
      if (tr.property === 'scalex') {
        tr.keys = [
          { t: 0, derive: { kind: 'yaw', degrees: -30, about: -1.5, depth: featDepthYaw90 } },
          { t: 1.5, v: [1] },
          { t: 2.25, derive: { kind: 'yaw', degrees: 15, about: -1.5, depth: featDepthYaw90 } },
          { t: 3.0, derive: { kind: 'yaw', degrees: 30, about: -1.5, depth: featDepthYaw90 } },
        ];
      }
    }
    const rawSliderMot90 = structuredClone(sliderMot90);
    applyFaceSurfaceDeform(sliderRig90, sliderMot90);
    const faceMesh90 = sliderRig90.skins.default.face.face as unknown as { type: string; weights: unknown[]; triangles: unknown[]; hull: number };
    const tiltDef90 = (sliderMot90.animations.tilt as { deform: Array<{ slot: string; keys: Array<{ t: number; vertices?: number[] }> }> }).deform;
    const turnDef90 = (sliderMot90.animations.turn as { deform: Array<{ slot: string; keys: Array<{ t: number; vertices?: number[] }> }> }).deform;
    const turnTracks90 = (sliderMot90.animations.turn as { tracks: Array<{ group?: string; property: string; keys: Array<{ t: number; v?: number[] | Record<string, number[]> }> }> }).tracks;
    const turnTx90 = turnTracks90.find((tr) => tr.group === 'features' && tr.property === 'translatex');
    const turnSx90 = turnTracks90.find((tr) => tr.group === 'features' && tr.property === 'scalex');
    const tx30 = (turnTx90?.keys[3]?.v ?? {}) as Record<string, number[]>;
    const sx30 = (turnSx90?.keys[3]?.v ?? {}) as Record<string, number[]>;
    const eyeRSx30 = sx30.eye_r?.[0] ?? 1;
    const eyeLSx30 = sx30.eye_l?.[0] ?? 1;
    const eyeRDx30 = tx30.eye_r?.[0] ?? 0;
    const eyeLDx30 = tx30.eye_l?.[0] ?? 0;
    const noseDx30 = tx30.nose?.[0] ?? 0;
    const [plateLeftDx30] = evalYawFaceSurface(-54, 53.3, 30, 106, 128, -1, 48);
    const [plateRightDx30] = evalYawFaceSurface(52, 52.8, 30, 106, 128, -1, 48);
    const plateMinX30 = -54 + plateLeftDx30;
    const plateMaxX30 = 52 + plateRightDx30;
    const eyeRLeftEdge30 = -21.9 + eyeRDx30 - 24 * eyeRSx30;
    const eyeLRightEdge30 = 21.1 + eyeLDx30 + 24 * eyeLSx30;
    say(
      'RG90_FACE_SURFACE_DEFORM_PROMOTES_THE_FACE_REGION_TO_A_5X5_MESH_AND_KEYS_SLIDER_DEFORMS_WHILE_LEAVING_NON_SLIDER_BUILDS_BYTE_IDENTICAL',
      JSON.stringify(noSliderRig90) === JSON.stringify(probeRig90) &&
        faceMesh90.type === 'mesh' &&
        faceMesh90.weights.length === 25 &&
        faceMesh90.triangles.length === 96 &&
        faceMesh90.hull === 16 &&
        sliderRig90.invariants.meshSlots === 1 &&
        sliderRig90.invariants.meshTriangles === 32 &&
        tiltDef90[0]?.slot === 'face' &&
        tiltDef90[0]?.keys[2]?.vertices === undefined &&
        (tiltDef90[0]?.keys[3]?.vertices?.length ?? 0) === 50 &&
        turnDef90[0]?.slot === 'face' &&
        turnDef90[0]?.keys[2]?.vertices === undefined &&
        (turnDef90[0]?.keys[3]?.vertices?.length ?? 0) === 50,
      `without slider derive: rig unchanged=${JSON.stringify(noSliderRig90) === JSON.stringify(probeRig90)}; with slider derive: face mesh vertices=${faceMesh90.weights.length}, triangles=${faceMesh90.triangles.length / 3}, hull=${faceMesh90.hull}, tilt0 vertices=${String(tiltDef90[0]?.keys[2]?.vertices)}, tilt+15 floats=${tiltDef90[0]?.keys[3]?.vertices?.length ?? 0}, turn+15 floats=${turnDef90[0]?.keys[3]?.vertices?.length ?? 0}`,
      'issue #436: applyFaceSurfaceDeform promotes the face region on head to the 5x5 grid mesh and populates tilt and turn deform keys at Set B x2.5 while leaving rest (dial 0) and non-slider builds untouched',
    );
    say(
      'RG141_FACE_SURFACE_DEFORM_SAMPLES_FEATURES_FROM_THE_PLATE_FIELD_WITH_FORESHORTENING_AND_CONTAINMENT',
      JSON.stringify(turnTx90?.keys[1]) === JSON.stringify({ t: 1.5, v: [0] }) &&
        JSON.stringify(turnSx90?.keys[1]) === JSON.stringify({ t: 1.5, v: [1] }) &&
        eyeRSx30 < 0.65 &&
        eyeLSx30 > 1.0 &&
        Math.abs(noseDx30) > Math.abs(eyeRDx30) &&
        eyeRLeftEdge30 >= plateMinX30 &&
        eyeLRightEdge30 <= plateMaxX30,
      `dial 0: tx=${JSON.stringify(turnTx90?.keys[1]?.v)}, sx=${JSON.stringify(turnSx90?.keys[1]?.v)}; yaw +30: eye_r (far) dx=${eyeRDx30}, sx=${eyeRSx30} (left edge ${pyRound(eyeRLeftEdge30, 2)} >= plate ${pyRound(plateMinX30, 2)}); eye_l (near) dx=${eyeLDx30}, sx=${eyeLSx30} (right edge ${pyRound(eyeLRightEdge30, 2)} <= plate ${pyRound(plateMaxX30, 2)}); nose dx=${noseDx30}`,
      'issue #468: features ride the face plate deform field across their span, narrowing on the far side and widening slightly on the near side while staying inside the deformed plate bounds across the rated band',
    );

    // Issue #472: without an alternate face set, applyFaceSurfaceDeform prepends yaw_clamp ([-15, 15]) and pitch_clamp
    // ([-12, 12]) before the yaw and pitch slider constraints; with hasAlternateFaceSet: true, no clamp constraints are
    // added and sets.json records threshold: { yaw: 15, pitch: 12 }.
    const clampProbeRig = {
      ...structuredClone(probeRig90),
      bones: [
        ...structuredClone(probeRig90.bones),
        { name: 'yaw_dial', parent: 'root', x: 0, y: 0 },
        { name: 'pitch_dial', parent: 'root', x: 0, y: 0 },
      ],
      constraints: [
        { name: 'yaw', type: 'slider', bone: 'yaw_dial', property: 'rotate', from: -15, scale: 1 / 16, animation: 'turn' },
        { name: 'pitch', type: 'slider', bone: 'pitch_dial', property: 'rotate', from: -12, scale: 1 / 16, animation: 'tilt' },
      ] as Array<Record<string, unknown>>,
    };
    const clampRigSingle = structuredClone(clampProbeRig);
    const clampMotSingle = structuredClone(rawSliderMot90);
    applyFaceSurfaceDeform(clampRigSingle, clampMotSingle, { hasAlternateFaceSet: false });
    const clampRigAlt = structuredClone(clampProbeRig);
    const clampMotAlt = structuredClone(rawSliderMot90);
    applyFaceSurfaceDeform(clampRigAlt, clampMotAlt, { hasAlternateFaceSet: true });
    const cNamesSingle = clampRigSingle.constraints.map((c) => c.name);
    const cNamesAlt = clampRigAlt.constraints.map((c) => c.name);
    const yawClamp142 = clampRigSingle.constraints.find((c) => c.name === 'yaw_clamp') as { clamp?: boolean; properties?: { rotate?: { offset?: number; to?: { rotate?: { offset?: number; max?: number } } } } } | undefined;
    const pitchClamp142 = clampRigSingle.constraints.find((c) => c.name === 'pitch_clamp') as { clamp?: boolean; properties?: { rotate?: { offset?: number; to?: { rotate?: { offset?: number; max?: number } } } } } | undefined;
    say(
      'RG142_SINGLE_PLATE_FACE_DEFORM_CLAMPS_YAW_AND_PITCH_TO_15_AND_12_AND_ALTERNATE_FACE_SET_OMITS_CLAMPS',
      JSON.stringify(cNamesSingle) === JSON.stringify(['yaw_clamp', 'yaw', 'pitch_clamp', 'pitch']) &&
        JSON.stringify(cNamesAlt) === JSON.stringify(['yaw', 'pitch']) &&
        yawClamp142?.clamp === true &&
        yawClamp142.properties?.rotate?.offset === -15 &&
        yawClamp142.properties?.rotate?.to?.rotate?.max === 15 &&
        pitchClamp142?.clamp === true &&
        pitchClamp142.properties?.rotate?.offset === -12 &&
        pitchClamp142.properties?.rotate?.to?.rotate?.max === 12 &&
        JSON.stringify(clampMotSingle) === JSON.stringify(clampMotAlt) &&
        JSON.stringify(FACE_RATED_BAND) === JSON.stringify({ yaw: 15, pitch: 12 }),
      `single-plate constraints: ${JSON.stringify(cNamesSingle)} (yaw_clamp [-15,15], pitch_clamp [-12,12]); with alternate face set: ${JSON.stringify(cNamesAlt)}; motion inside band byte-identical: ${JSON.stringify(clampMotSingle) === JSON.stringify(clampMotAlt)}`,
      'issue #472: driving a single-plate rig past ±15° yaw or ±12° pitch clamps at the rated boundary via yaw_clamp and pitch_clamp while leaving poses inside the band byte-identical; an alternate face set omits the clamps',
    );

    // Issue #477: an authored ears translatex track in turn has its derive.depth honoured (within 1 rig px of the depth
    // rule (coord - about) * (cos(rad) - 1) - (depth - carried) * sin(rad)), dial 0 is byte-identical, an out-of-range
    // ear depth is refused by CONFIG_TURN_EAR_DEPTH_RANGE, and the mutant that drops the authored ears track fails Bar 1.
    const earProbeRig = {
      ...structuredClone(probeRig90),
      bones: [
        ...structuredClone(probeRig90.bones),
        { name: 'ear_r', parent: 'head', x: -51, y: 32 },
        { name: 'ear_l', parent: 'head', x: 47.5, y: 32 },
      ],
    };
    const earMotHonoured = structuredClone(rawSliderMot90);
    earMotHonoured.groups.ears = ['ear_r', 'ear_l'];
    (earMotHonoured.animations.turn as { tracks: Array<Record<string, unknown>> }).tracks.push({
      group: 'ears',
      property: 'translatex',
      keys: [
        { t: 0, derive: { kind: 'yaw', degrees: -15, about: -1.5, depth: { ear_r: -14, ear_l: -14 } } },
        { t: 1.5, v: [0] },
        { t: 2.25, derive: { kind: 'yaw', degrees: 15, about: -1.5, depth: { ear_r: -14, ear_l: -14 } } },
      ],
    });
    const earRigHonoured = structuredClone(earProbeRig);
    applyFaceSurfaceDeform(earRigHonoured, earMotHonoured);
    const earTrack143 = (earMotHonoured.animations.turn as { tracks: Array<{ group?: string; property: string; keys: Array<{ t: number; v?: number[] | Record<string, number[]> }> }> }).tracks.find(
      (tr) => tr.group === 'ears' && tr.property === 'translatex',
    );
    const expectedEarDepthRule = (coord: number, about: number, depth: number, deg: number): number => {
      const rad = (deg * Math.PI) / 180;
      const val = (coord - about) * (Math.cos(rad) - 1) - depth * Math.sin(rad);
      return Math.round(val * 1e6) / 1e6;
    };
    const expRM15 = expectedEarDepthRule(-51, -1.5, -14, -15);
    const expLM15 = expectedEarDepthRule(47.5, -1.5, -14, -15);
    const expRP15 = expectedEarDepthRule(-51, -1.5, -14, 15);
    const expLP15 = expectedEarDepthRule(47.5, -1.5, -14, 15);
    const gotM15 = (earTrack143?.keys[0]?.v ?? {}) as Record<string, number[]>;
    const got0 = earTrack143?.keys[1]?.v;
    const gotP15 = (earTrack143?.keys[2]?.v ?? {}) as Record<string, number[]>;
    const bar1Honoured =
      Math.abs((gotM15.ear_r?.[0] ?? 999) - expRM15) <= 1 &&
      Math.abs((gotM15.ear_l?.[0] ?? 999) - expLM15) <= 1 &&
      Math.abs((gotP15.ear_r?.[0] ?? 999) - expRP15) <= 1 &&
      Math.abs((gotP15.ear_l?.[0] ?? 999) - expLP15) <= 1;

    // Mutant: restore the dropping behaviour (remove the authored ears translatex track so the fallback runs).
    const earRigMutant = structuredClone(earProbeRig);
    const earMotMutant = structuredClone(rawSliderMot90);
    applyFaceSurfaceDeform(earRigMutant, earMotMutant);
    const mutEarLTrack = (earMotMutant.animations.turn as { tracks: Array<{ bone?: string; property: string; keys: Array<{ t: number; v?: number[] }> }> }).tracks.find(
      (tr) => tr.bone === 'ear_l' && tr.property === 'translatex',
    );
    const mutEarLP15 = mutEarLTrack?.keys[2]?.v?.[0] ?? 0;
    const bar1MutantPasses = Math.abs(mutEarLP15 - expLP15) <= 1;

    // Out-of-range ear depth handed directly to applyFaceSurfaceDeform is refused by CONFIG_TURN_EAR_DEPTH_RANGE.
    const earBadMot143 = structuredClone(rawSliderMot90);
    (earBadMot143.animations.turn as { tracks: Array<Record<string, unknown>> }).tracks.push({
      group: 'ears',
      property: 'translatex',
      keys: [{ t: 0, derive: { kind: 'yaw', degrees: -15, depth: 25 } }, { t: 1.5, v: [0] }],
    });
    const earBadRef143 = refusals(() => applyFaceSurfaceDeform(structuredClone(earProbeRig), earBadMot143));
    say(
      'RG143_TURN_HONOURS_AUTHORED_EAR_DEPTH_WITHIN_ONE_RIG_PX_AND_MUTANT_DROPPING_IT_FAILS_BAR_ONE',
      bar1Honoured &&
        JSON.stringify(got0) === JSON.stringify([0]) &&
        !bar1MutantPasses &&
        earBadRef143 !== null &&
        earBadRef143.problems.length === 1 &&
        earBadRef143.problems[0]?.code === 'CONFIG_TURN_EAR_DEPTH_RANGE',
      `honoured (-14): yaw -15 ear_r=${gotM15.ear_r?.[0]} (rule ${expRM15}), ear_l=${gotM15.ear_l?.[0]} (rule ${expLM15}); yaw +15 ear_r=${gotP15.ear_r?.[0]} (rule ${expRP15}), ear_l=${gotP15.ear_l?.[0]} (rule ${expLP15}); dial 0=${JSON.stringify(got0)}; mutant dropped ear_l at +15=${mutEarLP15} (err ${pyRound(Math.abs(mutEarLP15 - expLP15), 4)} px > 1 px, bar 1=${bar1MutantPasses}); depth 25 -> ${earBadRef143?.problems[0]?.code ?? 'none'}`,
      'issue #477: applyFaceSurfaceDeform honours the authored ears derive.depth via the depth rule, keeps dial 0 byte-identical, refuses an out-of-range ear depth by CONFIG_TURN_EAR_DEPTH_RANGE, and fails bar 1 when the dropping mutant is restored',
    );

    // Issue #478: headTurnPivot computes the opaque_px-weighted mean over the head parts (ignoring torso/skirt depths
    // that pull the whole-body turn.pivot in front of the face), hair_back behind headPivot counter-translates opposite
    // to the irises to conserve the head silhouette width (|Δw| <= 2%) while the crown of hair_front stays put, and
    // flipping the back-layer sign (flipBackLayerSignMutant) fails Bar 2 and collapses the silhouette width.
    const turnLook144 = {
      pivot: 0.436252, // whole-body pivot pulled in front of face (0.50636) by torso/arms
      depths: {
        hair_front: 0.411035,
        face: 0.50636,
        hairpin: 0.785,
        hair_back: 0.712119,
        topwear: 0.25,
      },
    };
    const opaquePx144 = {
      hair_front: 112640,
      face: 162163,
      hairpin: 18400,
      hair_back: 189440,
      topwear: 500000,
    };
    const hp144 = headTurnPivot(turnLook144, undefined, opaquePx144) ?? 0;
    const hbFrac144 = headTurnFraction(turnLook144, 'hair_back', undefined, opaquePx144) ?? 0;
    const hpFrac144 = headTurnFraction(turnLook144, 'hairpin', undefined, opaquePx144) ?? 0;

    // Build a probe rig with face, hair_front (crown + bang vertices), hair_back (extending slightly past the cheeks so
    // the combined head outline spans max(face, hair_back)), and hairpin on head.
    const headMeshWeights = (pts: Array<[number, number]>): Array<{ bone: string; weight: number; x: number; y: number }> =>
      pts.map(([x, y]) => ({ bone: 'head', weight: 1, x, y }));
    const hbRestPts144: Array<[number, number]> = [
      [-55, 80],
      [53, 80],
      [-55, 48],
      [53, 48],
      [-45, 10],
      [43, 10],
    ];
    const hfRestPts144: Array<[number, number]> = [
      [-30, 112], // top of crown (above hyCrownStart = 48 + (24/128)*128 = 72)
      [28, 112],
      [-40, 48],  // mid-face bang
      [38, 48],
    ];
    const rig144Base = {
      ...structuredClone(probeRig90),
      bones: [
        ...structuredClone(probeRig90.bones),
        { name: 'hairpin_r', parent: 'head', x: -48, y: 78 },
        { name: 'hairpin_l', parent: 'head', x: 46, y: 78 },
      ],
      skins: {
        default: {
          face: { face: { image: 'face.png', x: -1, y: 48, width: 106, height: 128 } },
          hair_front: {
            hair_front: {
              type: 'mesh' as const,
              image: 'hair_front.png',
              width: 100,
              height: 100,
              uvs: [0, 0, 1, 0, 0, 1, 1, 1],
              triangles: [0, 2, 1, 1, 2, 3],
              weights: [headMeshWeights([hfRestPts144[0]!]), headMeshWeights([hfRestPts144[1]!]), headMeshWeights([hfRestPts144[2]!]), headMeshWeights([hfRestPts144[3]!])],
              hull: 4,
            },
          },
          hair_back: {
            hair_back: {
              type: 'mesh' as const,
              image: 'hair_back.png',
              width: 108,
              height: 70,
              uvs: [0, 0, 1, 0, 0, 0.5, 1, 0.5, 0, 1, 1, 1],
              triangles: [0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5],
              weights: hbRestPts144.map((pt) => headMeshWeights([pt])),
              hull: 6,
            },
          },
          hairpin: {
            hairpin: {
              type: 'mesh' as const,
              image: 'hairpin.png',
              width: 94,
              height: 20,
              uvs: [0, 0, 1, 0, 0, 1],
              triangles: [0, 1, 2],
              weights: [
                [{ bone: 'hairpin_r', weight: 1, x: 0, y: 0 }],
                [{ bone: 'hairpin_l', weight: 1, x: 0, y: 0 }],
                [{ bone: 'head', weight: 1, x: -1, y: 78 }],
              ],
              hull: 3,
            },
          },
        },
      },
      invariants: { meshSlots: 3, meshTriangles: 7 },
    };
    const mot144Base = structuredClone(rawSliderMot90);
    // Replace turn keys with [-15, 0, +15] to measure at the rated ±15° yaw boundary.
    for (const tr of (mot144Base.animations.turn as { tracks: Array<{ property: string; keys: Array<Record<string, unknown>> }> }).tracks) {
      if (tr.property === 'translatex') {
        tr.keys = [
          { t: 0, derive: { kind: 'yaw', degrees: -15, about: -1, depth: featDepthYaw90 } },
          { t: 1.5, v: [0] },
          { t: 3.0, derive: { kind: 'yaw', degrees: 15, about: -1, depth: featDepthYaw90 } },
        ];
      } else if (tr.property === 'scalex') {
        tr.keys = [
          { t: 0, derive: { kind: 'yaw', degrees: -15, about: -1, depth: featDepthYaw90 } },
          { t: 1.5, v: [1] },
          { t: 3.0, derive: { kind: 'yaw', degrees: 15, about: -1, depth: featDepthYaw90 } },
        ];
      }
    }

    const rig144 = structuredClone(rig144Base);
    const mot144 = structuredClone(mot144Base);
    applyFaceSurfaceDeform(rig144, mot144, { turn: turnLook144, partAreas: opaquePx144, requireTurn: true });

    const rig144Mut = structuredClone(rig144Base);
    const mot144Mut = structuredClone(mot144Base);
    applyFaceSurfaceDeform(rig144Mut, mot144Mut, {
      turn: turnLook144,
      partAreas: opaquePx144,
      requireTurn: true,
      flipBackLayerSignMutant: true,
    });

    const missingTurnRef144 = refusals(() =>
      applyFaceSurfaceDeform(structuredClone(rig144Base), structuredClone(mot144Base), { requireTurn: true }),
    );

    const getTurnDeform144 = (mot: typeof mot144, slot: string) =>
      (mot.animations.turn as { deform: Array<{ slot: string; keys: Array<{ t: number; vertices?: number[] }> }> }).deform.find((d) => d.slot === slot);
    const faceWeights144 = (rig144.skins.default.face.face as unknown as { weights: Array<Array<{ x: number; y: number }>> }).weights;
    const restFaceXs144 = faceWeights144.map((w) => w[0]!.x);
    const restHbXs144 = hbRestPts144.map((p) => p[0]);
    const restMinX144 = Math.min(...restFaceXs144, ...restHbXs144);
    const restMaxX144 = Math.max(...restFaceXs144, ...restHbXs144);
    const restWidth144 = restMaxX144 - restMinX144;

    const measureHeadOutlineWidthPct = (mot: typeof mot144, keyIdx: number): number => {
      const fVerts = getTurnDeform144(mot, 'face')?.keys[keyIdx]?.vertices ?? [];
      const hbVerts = getTurnDeform144(mot, 'hair_back')?.keys[keyIdx]?.vertices ?? [];
      const fXs = restFaceXs144.map((rx, i) => rx + (fVerts[i * 2] ?? 0));
      const hbXs = restHbXs144.map((rx, i) => rx + (hbVerts[i * 2] ?? 0));
      const minX = Math.min(...fXs, ...hbXs);
      const maxX = Math.max(...fXs, ...hbXs);
      return (((maxX - minX) - restWidth144) / restWidth144) * 100;
    };
    const meanDx = (verts: number[] | undefined): number => {
      if (!verts || verts.length === 0) return 0;
      let s = 0;
      const n = verts.length / 2;
      for (let i = 0; i < n; i++) s += verts[i * 2]!;
      return s / n;
    };

    const dwM15 = measureHeadOutlineWidthPct(mot144, 0);
    const dwP15 = measureHeadOutlineWidthPct(mot144, 2);

    const featTx144 = (mot144.animations.turn as { tracks: Array<{ group?: string; property: string; keys: Array<{ v?: Record<string, number[]> }> }> }).tracks.find(
      (tr) => tr.group === 'features' && tr.property === 'translatex',
    );
    const irisDxM15 = ((featTx144?.keys[0]?.v?.eye_r?.[0] ?? 0) + (featTx144?.keys[0]?.v?.eye_l?.[0] ?? 0)) / 2;
    const irisDxP15 = ((featTx144?.keys[2]?.v?.eye_r?.[0] ?? 0) + (featTx144?.keys[2]?.v?.eye_l?.[0] ?? 0)) / 2;
    const hbDxM15 = meanDx(getTurnDeform144(mot144, 'hair_back')?.keys[0]?.vertices);
    const hbDxP15 = meanDx(getTurnDeform144(mot144, 'hair_back')?.keys[2]?.vertices);
    const hpDxM15 = meanDx(getTurnDeform144(mot144, 'hairpin')?.keys[0]?.vertices);
    const hpDxP15 = meanDx(getTurnDeform144(mot144, 'hairpin')?.keys[2]?.vertices);
    const mutHbDxM15 = meanDx(getTurnDeform144(mot144Mut, 'hair_back')?.keys[0]?.vertices);
    const mutHbDxP15 = meanDx(getTurnDeform144(mot144Mut, 'hair_back')?.keys[2]?.vertices);

    // Crown vertices are indices 0 and 1 of hair_front (at hy = 112 >= hyCrownStart = 72).
    const hfVertsM15 = getTurnDeform144(mot144, 'hair_front')?.keys[0]?.vertices ?? [];
    const crownDxM15 = ((hfVertsM15[0] ?? 0) + (hfVertsM15[2] ?? 0)) / 2;
    const bangDxM15 = ((hfVertsM15[4] ?? 0) + (hfVertsM15[6] ?? 0)) / 2;

    const dial0Empty144 =
      getTurnDeform144(mot144, 'face')?.keys[1]?.vertices === undefined &&
      getTurnDeform144(mot144, 'hair_front')?.keys[1]?.vertices === undefined &&
      getTurnDeform144(mot144, 'hair_back')?.keys[1]?.vertices === undefined &&
      getTurnDeform144(mot144, 'hairpin')?.keys[1]?.vertices === undefined;

    const bar1Pass144 = Math.abs(dwM15) <= 2.0 && Math.abs(dwP15) <= 2.0;
    const bar2Pass144 =
      irisDxM15 * hbDxM15 < 0 &&
      irisDxP15 * hbDxP15 < 0 &&
      irisDxM15 * hpDxM15 < 0 &&
      irisDxP15 * hpDxP15 < 0 &&
      Math.abs(hbDxM15) >= 3.0 &&
      Math.abs(hbDxP15) >= 3.0 &&
      Math.abs(crownDxM15) === 0 &&
      Math.abs(bangDxM15) > 3.0;
    const mutBar2Pass144 = irisDxM15 * mutHbDxM15 < 0 && irisDxP15 * mutHbDxP15 < 0;

    say(
      'RG144_HEAD_TURN_PIVOT_MOVES_HAIR_BACK_AND_HAIRPIN_AGAINST_THE_FACE_CONSERVING_HEAD_WIDTH_WHILE_MUTANT_FAILS_BAR_TWO',
      hp144 > turnLook144.depths.face &&
        hbFrac144 < -0.4 &&
        hpFrac144 < hbFrac144 &&
        bar1Pass144 &&
        bar2Pass144 &&
        dial0Empty144 &&
        !mutBar2Pass144 &&
        missingTurnRef144 !== null &&
        missingTurnRef144.problems[0]?.code === 'CONFIG_TURN_REQUIRED' &&
        DEFAULT_HEAD_TURN_PARTS.includes('hair_back'),
      `headPivot=${pyRound(hp144, 6)} (vs body pivot ${turnLook144.pivot}, face ${turnLook144.depths.face}); frac hair_back=${pyRound(hbFrac144, 4)}, hairpin=${pyRound(hpFrac144, 4)}; width Δw: -15°=${pyRound(dwM15, 2)}%, +15°=${pyRound(dwP15, 2)}%; yaw -15°: iris=${pyRound(irisDxM15, 2)}, hair_back=${pyRound(hbDxM15, 2)}, hairpin=${pyRound(hpDxM15, 2)}, crown=${pyRound(crownDxM15, 2)}, bang=${pyRound(bangDxM15, 2)}; mutant hair_back=${pyRound(mutHbDxM15, 2)} / ${pyRound(mutHbDxP15, 2)} (bar2=${mutBar2Pass144}); missing turn -> ${missingTurnRef144?.problems[0]?.code ?? 'none'}`,
      'issue #478: headTurnPivot weights only the head parts so hair_back and hairpin behind the head pivot counter-translate opposite to the irises, keeping head outline width within ±2% and the crown stationary while the sign-flip mutant fails Bar 2',
    );

    // RG145 — issue #479: cylinder projection slides irises within ±20% of cylinderYawDx, widens the trailing cheek
    // strip >= 1.10x, holds the leading jaw edge at 0 px (<= 3 px), scales with configured radius, and the flat-table
    // mutant (flatYawTableMutant: true) fails both Bar 1 and Bar 2.
    const rDefault145 = turnSurfaceRadius(turnLook144, 106);
    const rCustom145 = turnSurfaceRadius({ ...turnLook144, surface: { radius: 80 } }, 106);
    const rig145Flat = structuredClone(rig144Base);
    const mot145Flat = structuredClone(mot144Base);
    applyFaceSurfaceDeform(rig145Flat, mot145Flat, {
      turn: turnLook144,
      partAreas: opaquePx144,
      requireTurn: true,
      flatYawTableMutant: true,
    });
    const rig145Rad80 = structuredClone(rig144Base);
    const mot145Rad80 = structuredClone(mot144Base);
    applyFaceSurfaceDeform(rig145Rad80, mot145Rad80, {
      turn: { ...turnLook144, surface: { radius: 80 } },
      partAreas: opaquePx144,
      requireTurn: true,
    });

    const cylIrisM15 = 0.5 * (cylinderYawDx(-21 - (-1), -15, rDefault145) + cylinderYawDx(21 - (-1), -15, rDefault145));
    const cylIrisP15 = 0.5 * (cylinderYawDx(-21 - (-1), 15, rDefault145) + cylinderYawDx(21 - (-1), 15, rDefault145));
    const errCylM15Pct = Math.abs((irisDxM15 - cylIrisM15) / cylIrisM15) * 100;
    const errCylP15Pct = Math.abs((irisDxP15 - cylIrisP15) / cylIrisP15) * 100;

    const featTxFlat145 = (mot145Flat.animations.turn as { tracks: Array<{ group?: string; property: string; keys: Array<{ v?: Record<string, number[]> }> }> }).tracks.find(
      (tr) => tr.group === 'features' && tr.property === 'translatex',
    );
    const flatIrisDxM15 = ((featTxFlat145?.keys[0]?.v?.eye_r?.[0] ?? 0) + (featTxFlat145?.keys[0]?.v?.eye_l?.[0] ?? 0)) / 2;
    const flatIrisDxP15 = ((featTxFlat145?.keys[2]?.v?.eye_r?.[0] ?? 0) + (featTxFlat145?.keys[2]?.v?.eye_l?.[0] ?? 0)) / 2;
    const errFlatM15Pct = Math.abs((flatIrisDxM15 - cylIrisM15) / cylIrisM15) * 100;
    const errFlatP15Pct = Math.abs((flatIrisDxP15 - cylIrisP15) / cylIrisP15) * 100;

    const featTxRad80 = (mot145Rad80.animations.turn as { tracks: Array<{ group?: string; property: string; keys: Array<{ v?: Record<string, number[]> }> }> }).tracks.find(
      (tr) => tr.group === 'features' && tr.property === 'translatex',
    );
    const rad80IrisDxP15 = ((featTxRad80?.keys[2]?.v?.eye_r?.[0] ?? 0) + (featTxRad80?.keys[2]?.v?.eye_l?.[0] ?? 0)) / 2;
    const cylIrisRad80P15 = 0.5 * (cylinderYawDx(-21 - (-1), 15, 80) + cylinderYawDx(21 - (-1), 15, 80));
    const errRad80P15Pct = Math.abs((rad80IrisDxP15 - cylIrisRad80P15) / cylIrisRad80P15) * 100;

    // buildFaceGrid indices: r=2 (mid-cheek) has c=0->14, c=1->19, c=3->21, c=4->6; r=3 (jaw) has c=0->13, c=4->7.
    const measureCheekAndJaw145 = (mot: typeof mot144, keyIdx: number, yawDeg: number) => {
      const fVerts = getTurnDeform144(mot, 'face')?.keys[keyIdx]?.vertices ?? [];
      const xAt = (idx: number) => restFaceXs144[idx]! + (fVerts[idx * 2] ?? 0);
      if (yawDeg > 0) {
        const restStrip = restFaceXs144[6]! - restFaceXs144[21]!;
        const posedStrip = xAt(6) - xAt(21);
        const leadJawShift = Math.abs(xAt(13) - restFaceXs144[13]!);
        return { ratio: posedStrip / restStrip, leadJawShift };
      }
      const restStrip = restFaceXs144[19]! - restFaceXs144[14]!;
      const posedStrip = xAt(19) - xAt(14);
      const leadJawShift = Math.abs(xAt(7) - restFaceXs144[7]!);
      return { ratio: posedStrip / restStrip, leadJawShift };
    };
    const cylM15Cheek = measureCheekAndJaw145(mot144, 0, -15);
    const cylP15Cheek = measureCheekAndJaw145(mot144, 2, 15);
    const flatM15Cheek = measureCheekAndJaw145(mot145Flat, 0, -15);
    const flatP15Cheek = measureCheekAndJaw145(mot145Flat, 2, 15);

    const bar1Pass145 = errCylM15Pct <= 20 && errCylP15Pct <= 20 && errRad80P15Pct <= 20 && Math.abs(rad80IrisDxP15) > Math.abs(irisDxP15) * 1.3;
    const bar2Pass145 =
      cylM15Cheek.ratio >= 1.1 &&
      cylP15Cheek.ratio >= 1.1 &&
      cylM15Cheek.leadJawShift <= 3 &&
      cylP15Cheek.leadJawShift <= 3;
    const mutFailsBar1_145 = errFlatM15Pct > 20 && errFlatP15Pct > 20;
    const mutFailsBar2_145 = flatM15Cheek.ratio < 1.1 && flatP15Cheek.ratio < 1.1 && flatM15Cheek.leadJawShift > 3 && flatP15Cheek.leadJawShift > 3;

    say(
      'RG145_CYLINDER_FACE_SURFACE_SLIDES_IRIS_WIDENS_TRAILING_CHEEK_AND_HOLDS_LEADING_JAW_WHILE_FLAT_TABLE_MUTANT_FAILS',
      rDefault145 === 53 &&
        rCustom145 === 80 &&
        bar1Pass145 &&
        bar2Pass145 &&
        mutFailsBar1_145 &&
        mutFailsBar2_145,
      `R=${rDefault145} (custom=${rCustom145}); iris -15°=${pyRound(irisDxM15, 2)} vs cyl ${pyRound(cylIrisM15, 2)} (${pyRound(errCylM15Pct, 2)}%), +15°=${pyRound(irisDxP15, 2)} vs cyl ${pyRound(cylIrisP15, 2)} (${pyRound(errCylP15Pct, 2)}%), R=80 +15°=${pyRound(rad80IrisDxP15, 2)} vs cyl ${pyRound(cylIrisRad80P15, 2)} (${pyRound(errRad80P15Pct, 2)}%); cheek ratio=${pyRound(cylM15Cheek.ratio, 3)}x/${pyRound(cylP15Cheek.ratio, 3)}x, lead jaw=${pyRound(cylM15Cheek.leadJawShift, 2)}/${pyRound(cylP15Cheek.leadJawShift, 2)} px; mutant iris=${pyRound(flatIrisDxM15, 2)}/${pyRound(flatIrisDxP15, 2)} (${pyRound(errFlatM15Pct, 2)}%/${pyRound(errFlatP15Pct, 2)}%), cheek=${pyRound(flatM15Cheek.ratio, 3)}x, jaw=${pyRound(flatM15Cheek.leadJawShift, 2)} px`,
      'issue #479: cylinder projection moves irises within ±20% of cylinderYawDx for the configured radius, widens the trailing cheek >= 1.10x, holds the leading jaw <= 3 px, and the flat-table mutant fails both Bar 1 and Bar 2',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #92 at the rig stage: constraints handed to rigc as written, the
 * control bones measured, the detached declaration, and rigc's own words for
 * a field it refuses. The fixture is {@link constraintConfig}: the rig
 * fixture's chain `hem` (two 8-unit links, both keyed and weighted to by
 * `cloth`, so both get a control under `ctl`) and a scene target `tgt` under
 * root that the chain can reach (worked by hand there).
 */
function runConstraintRigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, constraintRender, POSE_BAR, refusals, runCli, temp, tipGap, writeRigFixture }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'constraintRender' | 'POSE_BAR' | 'refusals' | 'runCli' | 'temp' | 'tipGap'
    | 'writeRigFixture'
  >,
): void {
  const conCfg = (constraints?: unknown[]): CharacterConfig => parseConfig(constraintConfig(constraints));
  const reach = { name: 'reach', type: 'ik', bones: ['hem0', 'hem1'], target: 'tgt' };
  const aim = { name: 'aim', type: 'ik', bones: ['hem1'], target: 'tgt' };
  const sway = { name: 'sway', type: 'physics', bone: 'hem1', rotate: 1 };
  const follow = { name: 'follow', type: 'transform', bones: ['hem1'], source: 'tgt', properties: { rotate: { to: { rotate: {} } } } };

  // RG54 — handed over as written, in order, without the doors.
  const written = [
    { name: 'aim', type: 'ik', 'x-why': { issue: 92 }, bones: ['hem1'], note: 'the hem points at the scene', target: 'tgt', mix: 0.5, mix_note: 'half' },
    { name: 'sway', type: 'physics', bone: 'hem0', rotate: 1, 'x-tuned': [1, 2] },
  ];
  const handed = buildRig(conCfg(written), rigParts(), rigImages()).rig;
  const wantHanded = '[{"name":"aim","type":"ik","bones":["hem1"],"target":"tgt","mix":0.5},{"name":"sway","type":"physics","bone":"hem0","rotate":1}]';
  const emptyText = rigJsonText(buildRig(conCfg([]), rigParts(), rigImages()).rig);
  const absentText = rigJsonText(buildRig(conCfg(), rigParts(), rigImages()).rig);
  const absentDirect = rigJsonText(buildRig(conCfg(), rigParts(), rigImages(), undefined, 'direct').rig);
  say(
    'RG54_CONSTRAINTS_REACH_RIG_JSON_IN_THE_ORDER_AND_KEY_ORDER_WRITTEN_WITHOUT_RECORDS_OR_NOTES_AND_ONLY_WHEN_THE_FIELD_IS_THERE',
    JSON.stringify(handed.constraints) === wantHanded &&
      Object.keys(handed).join(',') === 'spec,name,images,skeleton,bones,slots,skins,constraints,invariants' &&
      emptyText.includes('\n "constraints": []\n') &&
      !absentText.includes('"constraints"') && !absentText.includes('"detached"') && !absentDirect.includes('"constraints"') && !absentDirect.includes('"detached"') &&
      emptyText.replace(',\n "constraints": []', '') === absentText,
    `rig.json constraints ${JSON.stringify(handed.constraints)}; top-level keys ${Object.keys(handed).join(', ')}; [] -> ${emptyText.includes('"constraints": []') ? '"constraints": [] and nothing else changed' : 'NOT written'}${emptyText.replace(',\n "constraints": []', '') === absentText ? '' : ' (OTHER BYTES MOVED)'}; no field -> ${absentText.includes('"constraints"') ? 'WRITTEN' : 'no constraints key and no detached'} under ctl and direct`,
    'issue #92: rigc takes the constraints as rigc\'s own shape, so they go over field for field in the order written — but for the records and annotations, which nothing reads and rigc refuses as keys it does not read; key order is the order written, so the same config writes the same bytes',
  );

  // RG55 — invariants.detached, one rule per (followed, driven) pair.
  const both = buildRig(conCfg([reach, { ...follow, bones: ['eye'] }, sway]), rigParts(), rigImages(), undefined, 'direct').rig;
  const ctlOnly = buildRig(conCfg([aim, sway]), rigParts(), rigImages()).rig;
  const swayOnly = buildRig(conCfg([sway]), rigParts(), rigImages()).rig;
  const pairs = (inv: RigSpec['invariants']): string => (inv?.detached ?? []).map((d) => `${d.bone}/${d.notUnder}`).join(',');
  const why0 = 'rig-parts: "tgt" is the target of ik constraint "reach" (config.constraints[0]), and "hem0" is a bone it drives; under it, driving it would move what it follows';
  say(
    'RG55_EVERY_BONE_A_CONSTRAINT_FOLLOWS_IS_DECLARED_DETACHED_FROM_EACH_BONE_IT_DRIVES_BESIDE_THE_IDLE_DECLARATION',
    Object.keys(both.invariants ?? {}).join(',') === 'idleDrivesMeshes,detached' &&
      pairs(both.invariants) === 'tgt/hem0,tgt/hem1,tgt/eye' &&
      both.invariants?.detached?.[0].why === why0 &&
      both.invariants?.detached?.[2].why.includes('"tgt" is the source of transform constraint "follow" (config.constraints[1])') === true &&
      JSON.stringify(ctlOnly.invariants) !== undefined && Object.keys(ctlOnly.invariants ?? {}).join(',') === 'detached' && pairs(ctlOnly.invariants) === 'tgt/hem1' &&
      swayOnly.invariants === undefined,
    `direct, ik reach + transform follow (over eye) + physics: invariants ${Object.keys(both.invariants ?? {}).join(', ')}, detached ${pairs(both.invariants)}; first why "${both.invariants?.detached?.[0].why ?? ''}"; ctl, ik aim + physics: ${pairs(ctlOnly.invariants)}; physics alone: ${swayOnly.invariants === undefined ? 'no invariants' : JSON.stringify(swayOnly.invariants)}`,
    'rule 5 of issue #92: what rigc can already check about a scene target — that it is not under the chain it drives — is declared for it, as rigc\'s A25 reads it (bone, notUnder); a physics constraint follows nothing, so it declares nothing',
  );

  // RG61 — issue #95: the line names the flag on the command that ran, and only that one (issue #103: now
  // beside rigc's refusal). The lines are rigc's sentence as rig-c 2.15.0 writes it for the rig fixture's
  // pair under ctl (ikShapeFault, src/assertions/bodies/a47.ts), filled in by hand; RG56 holds it on the real rigc.
  const splitLine = 'rigc compile error: …/rig.json: ik constraint "reach": "hem1" is not a child of "hem0" ("hem1_ctl" stands between), so the two-bone solve is not of the chain drawn — name "hem1"\'s own parent as the first bone, or make "hem1" a child of "hem0"';
  const byBuild = ctlRemedies([splitLine], ['hem0', 'hem1'], 'build');
  const byRig = ctlRemedies([splitLine], ['hem0', 'hem1'], 'rig');
  const names = (d: string | undefined, cmd: string): boolean => d !== undefined && d.includes(`run \`${cmd} --idle-keys direct\``);
  say(
    'RG61_THE_IK_PAIR_REFUSAL_NAMES_THE_FLAG_ON_THE_COMMAND_THAT_RAN_AND_NOT_THE_OTHER',
    byBuild.length === 1 && byRig.length === 1 &&
      names(byBuild[0], 'build') && !names(byBuild[0], 'rig') &&
      names(byRig[0], 'rig') && !names(byRig[0], 'build') &&
      byBuild[0].replace('`build --idle-keys', '`rig --idle-keys') === byRig[0],
    `run by build -> ${byBuild.join(' / ') || 'nothing'}; run by rig -> …${byRig[0]?.slice(byRig[0].indexOf('run ')) ?? 'nothing'}`,
    'issue #95, ruling 3: build takes --idle-keys, so the line sends the author to the flag on the command they ran — the planted half is the other command, whose name must not appear — and the two lines differ in that word only',
  );

  const dir = temp('constraints-rig');
  try {
    // RG56 — rigc refuses the pair a control splits; the rig stage adds the flag only where the control alone stands between.
    const runRig = (name: string, constraints: unknown[], keys: 'ctl' | 'direct'): { status: number; fails: string[]; written: boolean } => {
      const f = writeRigFixture(join(dir, name), constraintConfig(constraints));
      const out = join(dir, name, 'out');
      const r = runCli(['rig', '--config', f.config, '--parts', f.parts, '--out', out, '--idle-keys', keys]);
      return { status: r.status, fails: r.out.split('\n').filter((l) => l.includes('FAIL')), written: existsSync(out) };
    };
    const split = runRig('split-ctl', [reach], 'ctl');
    const wide = runRig('wide-ctl', [{ name: 'reach', type: 'ik', bones: ['body', 'hem1'], target: 'tgt' }], 'ctl');
    const kept = runRig('kept-direct', [reach], 'direct');
    const remedy = '"hem1_ctl" is the control this stage keys "hem1" through under --idle-keys ctl, and a config cannot name it: run `rig --idle-keys direct`, which keys "hem1" in place, so no control stands between "hem1" and its parent';
    const pure = {
      multi: ctlRemedies(['ik constraint "reach": "hem1" is not a child of "body" ("hem1_ctl", "hem0", "hem0_ctl" stand between)'], ['hem0', 'hem1'], 'rig').length,
      none: ctlRemedies([splitLine], [], 'rig').length,
    };
    say(
      'RG56_RIGC_REFUSES_A_TWO_BONE_IK_A_CONTROL_SPLITS_AND_THE_RIG_STAGE_ADDS_IDLE_KEYS_DIRECT_ONLY_WHERE_THE_CONTROL_ALONE_STANDS_BETWEEN',
      split.status === 1 && split.fails.length === 1 &&
        split.fails[0].trim().startsWith('FAIL  RIG_RIGC_GREEN: ') &&
        split.fails[0].includes('ik constraint "reach": "hem1" is not a child of "hem0" ("hem1_ctl" stands between), so the two-bone solve is not of the chain drawn') &&
        split.fails[0].includes(`; ${remedy}; exit 0 is required before anything is written`) && !split.written &&
        wide.status === 1 && wide.fails.length === 1 && wide.fails[0].includes('("hem1_ctl", "hem0", "hem0_ctl" stand between)') && !wide.fails[0].includes('--idle-keys direct`') &&
        kept.status === 0 && kept.written && pure.multi === 0 && pure.none === 0,
      `ctl, ik over hem0 and hem1 -> exit ${split.status}, ${split.fails.length} FAIL line(s): …${split.fails[0]?.slice(split.fails[0].indexOf('ik constraint'), split.fails[0].indexOf('ik constraint') + 120) ?? ''}…${split.fails[0]?.includes(remedy) === true ? ' + the --idle-keys direct sentence' : ' WITHOUT the --idle-keys direct sentence'}; planted, ctl, ik over body and hem1 (a control and declared bones between) -> exit ${wide.status}, ${wide.fails[0]?.includes('--idle-keys direct`') === true ? 'the flag ADDED' : 'rigc\'s line alone'}; direct, ik over hem0 and hem1 -> exit ${kept.status}; ctlRemedies on a several-bone between: ${pure.multi}, with no control: ${pure.none}`,
      'issue #103: rig-c 2.15.0 refuses the pair a control splits by name (firejune/rigc#1205), so this package\'s own refusal of #92 is gone; rigc\'s remedy names the control, which a config cannot name, so the stage reads rigc\'s verdict — the control it added, alone between — and adds the flag; with a declared bone between too, --idle-keys direct would not make a parent and its child, so nothing is added',
    );

    // RG62 — the command moves no byte the stage writes, and only the command's name in rigc's refused line.
    const fix62 = writeRigFixture(join(dir, 'cmd'), constraintConfig([reach]));
    const green: RigcRunner = () => ({ status: 0, out: '' });
    const red: RigcRunner = () => ({ status: 1, out: `${splitLine}\n` });
    const quiet62 = (): void => {};
    const scratch62 = join(dir, 'cmd-scratch');
    rigStage({ config: fix62.config, parts: fix62.parts, out: join(dir, 'cmd-rig'), idleKeys: 'direct', command: 'rig' }, green, scratch62, quiet62);
    rigStage({ config: fix62.config, parts: fix62.parts, out: join(dir, 'cmd-build'), idleKeys: 'direct', command: 'build' }, green, scratch62, quiet62);
    rigStage({ config: fix62.config, parts: fix62.parts, out: join(dir, 'cmd-ctl'), idleKeys: 'ctl', command: 'build' }, green, scratch62, quiet62);
    const same62 = ['rig.json', 'motion.json', 'mesh_report.json'].every((f) => readFileSync(join(dir, 'cmd-rig', f), 'utf8') === readFileSync(join(dir, 'cmd-build', f), 'utf8'));
    const planted62 = readFileSync(join(dir, 'cmd-rig', 'rig.json'), 'utf8') === readFileSync(join(dir, 'cmd-ctl', 'rig.json'), 'utf8');
    const qb = refusals(() => rigStage({ config: fix62.config, parts: fix62.parts, out: join(dir, 'cmd-red-b'), command: 'build' }, red, scratch62, quiet62))?.problems[0] ?? null;
    const qr = refusals(() => rigStage({ config: fix62.config, parts: fix62.parts, out: join(dir, 'cmd-red-r'), command: 'rig' }, red, scratch62, quiet62))?.problems[0] ?? null;
    const sameButWord = qb !== null && qr !== null && qb.code === 'RIG_RIGC_GREEN' && qb.object === qr.object && qb.detail !== qr.detail && qb.detail.replace('run `build --idle-keys direct`', 'run `rig --idle-keys direct`') === qr.detail;
    say(
      'RG62_THE_COMMAND_CHANGES_ONLY_ITS_OWN_NAME_IN_THE_REFUSAL_AND_NO_BYTE_OF_RIG_OR_MOTION',
      same62 && !planted62 && sameButWord,
      `direct, ik over hem0 and hem1, gate answered green: rig.json, motion.json and mesh_report.json under rig and under build ${same62 ? 'byte-identical' : 'DIFFER'}; gate answered with rigc's split-pair line: the refusal under build with the command word swapped back ${sameButWord ? 'equals' : 'does NOT equal'} the one under rig; planted, idle keys ctl against direct on the same config: rig.json ${planted62 ? 'IDENTICAL, so the comparison sees nothing' : 'differs'}`,
      'issue #95, ruling 3\'s "smallest parameter": the stage cannot know which command ran without being told, so it is told, and the comparison holds that the telling reaches the one sentence and nothing build or rig writes',
    );

    // RG57 — the direct ik reaches its target; the ctl shape, planted by hand, does not.
    const reached = constraintRender(join(dir, 'reach-direct'), constraintConfig([reach]), 'direct');
    const linkLength = (reached.rig?.bones.find((b) => b.name === 'hem1')?.length ?? 0) as number;
    const interleave = (rig: RigSpec): RigSpec => {
      const at = rig.bones.findIndex((b) => b.name === 'hem1');
      const link = rig.bones[at];
      const bones = [...rig.bones.slice(0, at), { ...link, name: 'hem1_ctl' }, { name: 'hem1', parent: 'hem1_ctl', length: link.length, rotation: 0, x: 0, y: 0 }, ...rig.bones.slice(at + 1)];
      return { ...rig, bones };
    };
    const planted = constraintRender(join(dir, 'reach-interleaved'), constraintConfig([reach]), 'direct', interleave);
    const got = typeof reached.frames === 'string' ? null : tipGap(reached.frames, 'hem1', linkLength, 'tgt');
    // Planted on the same frames: hem1's origin read as its tip. With the tip on tgt the origin is the link's length, 8, from it.
    const originOff = typeof reached.frames === 'string' ? null : tipGap(reached.frames, 'hem1', 0, 'tgt');
    const frames = typeof reached.frames === 'string' ? 0 : reached.frames.length;
    const interleaveRefused = planted.frames === 'rigc build exit 1' && planted.build.includes('ik constraint "reach": "hem1" is not a child of "hem0" ("hem1_ctl" stands between)');
    say(
      'RG57_A_DIRECT_TWO_BONE_IK_PUTS_THE_TIP_ON_A_ROOT_PARENTED_TARGET_IN_EVERY_FRAME_AND_THE_CONTROL_BETWEEN_THE_PAIR_DOES_NOT',
      reached.status === 0 && linkLength === 8 && frames === 4 * IDLE_FPS + 1 && got !== null && got <= POSE_BAR && originOff !== null && Math.abs(originOff - 8) <= POSE_BAR && interleaveRefused,
      `rig --idle-keys direct exit ${reached.status}, hem1 length ${linkLength} (by hand 8); ${typeof reached.frames === 'string' ? reached.frames : `${frames} idle frame(s) (by hand 4 s x ${IDLE_FPS} + 1)`}; largest |tip(hem1) - tgt| ${got === null ? 'not measured' : got.toExponential(3)} (bar ${POSE_BAR}); planted, hem1's origin read as the tip: ${originOff?.toFixed(6) ?? 'not measured'} (by hand 8); the same rig with hem1_ctl put between the links by hand, as ctl writes it: ${typeof planted.frames === 'string' ? planted.frames : 'gate GREEN'}${interleaveRefused ? ', rigc naming hem1_ctl between the pair' : ''}`,
      'ruling 8 of issue #92, read from geometry.json: the target sits inside the chain\'s reach (fixtures/rig.ts, by hand), so a two-bone ik with no softness puts the tip on it exactly, and the origin read at the same frames is seen to sit a link away, so the bar discriminates; the interleave ctl writes passed rigc 2.10.1\'s gate while missing by 2.58 (#92), and rig-c 2.15.0 refuses it by name (issue #103)',
    );

    // RG58 — physics and transform on a link, under ctl and direct.
    const none = constraintRender(join(dir, 'none-ctl'), constraintConfig(), 'ctl');
    const runs = (['ctl', 'direct'] as const).flatMap((k) => [
      { k, what: 'physics', r: constraintRender(join(dir, `sway-${k}`), constraintConfig([sway]), k) },
      { k, what: 'transform', r: constraintRender(join(dir, `follow-${k}`), constraintConfig([follow]), k) },
    ]);
    const framesOf = (r: ReturnType<typeof constraintRender>): Array<Map<string, GeometryBone>> | null => (typeof r.frames === 'string' ? null : r.frames);
    const baseFrames = framesOf(none);
    const swayCtl = framesOf(runs[0].r);
    const swayDirect = framesOf(runs[2].r);
    const followGaps = runs.filter((x) => x.what === 'transform').map((x) => (framesOf(x.r) === null ? null : turnGap(framesOf(x.r) as Array<Map<string, GeometryBone>>, 'hem1', framesOf(x.r) as Array<Map<string, GeometryBone>>, 'tgt')));
    const swayMoves = baseFrames !== null && swayCtl !== null ? turnGap(swayCtl, 'hem1', baseFrames, 'hem1') : null;
    const swaySame = swayCtl !== null && swayDirect !== null ? turnGap(swayCtl, 'hem1', swayDirect, 'hem1') : null;
    say(
      'RG58_A_PHYSICS_AND_A_TRANSFORM_CONSTRAINT_ON_A_CHAIN_LINK_GATE_GREEN_AND_POSE_THE_SAME_UNDER_CTL_AND_DIRECT',
      none.status === 0 && runs.every((x) => x.r.status === 0 && framesOf(x.r) !== null) &&
        followGaps.every((g) => g !== null && g <= POSE_BAR) &&
        swayMoves !== null && swayMoves > POSE_BAR && swaySame !== null && swaySame <= POSE_BAR,
      `${runs.map((x) => `${x.what} ${x.k}: rig exit ${x.r.status}${typeof x.r.frames === 'string' ? ` (${x.r.frames})` : ''}`).join(', ')}; transform: largest |rot(hem1) - rot(tgt)| ${followGaps.map((g) => (g === null ? 'not measured' : g.toExponential(3))).join(' (ctl), ')} (direct) deg; physics against no constraint: largest |rot(hem1)| change ${swayMoves?.toFixed(6) ?? 'not measured'} deg; physics ctl against direct: ${swaySame?.toExponential(3) ?? 'not measured'} deg (bar ${POSE_BAR})`,
      'ruling 4 of issue #92, measured rather than assumed: a control is a same-origin parent the idle keys instead of the link, so a constraint on the link itself — physics reacting to its motion, a transform copying the target\'s world rotation at mix 1 — poses the link the same under both; only the two-bone ik, which reads the pair as parent and child, cannot (RG56)',
    );

    // RG59 — a field rigc refuses is refused in rigc's words.
    const typo = constraintRender(join(dir, 'typo'), constraintConfig([{ ...aim, mixx: 1 }]), 'ctl');
    const rigcLine = typo.out.split('\n').find((l) => l.includes('RIG_RIGC_GREEN')) ?? null;
    say(
      'RG59_A_FIELD_RIGC_DOES_NOT_READ_PASSES_THE_LOADER_AND_IS_REFUSED_AT_THE_GATE_IN_RIGCS_WORDS_WITH_NOTHING_WRITTEN',
      typo.status === 1 && rigcLine !== null && rigcLine.includes('constraint "aim" (ik) has a key this compiler does not read: "mixx" (did you mean "mix"?)') && !existsSync(join(dir, 'typo', 'out', 'rig.json')),
      `ik "aim" with mixx: exit ${typo.status}; ${rigcLine?.trim().slice(0, 260) ?? 'no RIG_RIGC_GREEN line'}…; rig.json written: ${existsSync(join(dir, 'typo', 'out', 'rig.json'))}`,
      'ruling 1 of issue #92: an unknown field or a bad value is rigc\'s to refuse, and its refusal is printed as it is — the loader keeps no second schema, and emit only after green holds',
    );

    // RG60 — A25 reads the declaration: PASS on the written rig, FAIL with the target re-parented under its chain.
    const a25 = (name: string, edit: (rig: RigSpec) => RigSpec): { status: number; line: string } => {
      const r = constraintRender(join(dir, name), constraintConfig([aim]), 'ctl', edit);
      return { status: typeof r.frames === 'string' ? 1 : 0, line: r.build.split('\n').find((l) => l.includes('A25_DETACHED_BONE_PARENTAGE'))?.trim() ?? 'no A25 line' };
    };
    const asWritten = a25('a25-written', (rig) => rig);
    const reparent = (rig: RigSpec): RigSpec => ({ ...rig, bones: [...rig.bones.filter((b) => b.name !== 'tgt'), { ...(rig.bones.find((b) => b.name === 'tgt') as RigSpec['bones'][number]), parent: 'hem1' }] });
    const under = a25('a25-under', reparent);
    const undeclared = a25('a25-undeclared', (rig) => {
      const { invariants: _gone, ...rest } = reparent(rig);
      return rest;
    });
    say(
      'RG60_RIGCS_A25_PASSES_THE_DECLARED_SCENE_TARGET_AND_FAILS_IT_PARENTED_UNDER_ITS_CHAIN_WHICH_UNDECLARED_IT_ONLY_SKIPS',
      asWritten.status === 0 && asWritten.line === 'PASS  A25_DETACHED_BONE_PARENTAGE' &&
        under.status === 1 && under.line === 'FAIL  A25_DETACHED_BONE_PARENTAGE: "tgt" is a descendant of "hem1"; it must not be dragged by that bone\'s motion (see rigc guide A25_DETACHED_BONE_PARENTAGE)' &&
        undeclared.status === 0 && undeclared.line.startsWith('SKIP  A25_DETACHED_BONE_PARENTAGE'),
      `as written: ${asWritten.line}; tgt moved under hem1 in rig.json by hand: ${under.line}; the same with invariants removed: ${undeclared.line}`,
      'A25 read before it is declared (rig-c 2.10.1, src/assertions/bodies/a25.ts): it fails a declared bone that descends from its notUnder, and a rig that declares nothing is a SKIP — so the declaration is what keeps a scene target measured once the rig leaves this package; from rig-c 2.48.0 every gate FAIL line ends with ` (see rigc guide <RULE>)`, which the line is held to as printed',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #73: a chain link is emitted pointing along its chain, with its
 * length, and nothing it carries moves. Every expected value is derived by
 * hand in `fixtures/rig.ts` (`TURNED_EXPECT`, a 3-4-5 triangle and a link
 * straight down); the sign convention is the rig spec's, measured through
 * rigc: `rotation` is Spine degrees, counter-clockwise in a y-up world, local
 * to the parent (a bone turned 30 with a child at local (10, 0) puts the
 * child at (10 cos 30, 10 sin 30) from it).
 */
function runTurnedChainCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: Pick<RigSuiteDependencies,
    | 'buildRig' | 'FLAT_FORM_RENDER_CEILING' | 'flatFormLine' | 'flatFormRender' | 'refusals'
    | 'rigCfg' | 'temp' | 'wrapDegrees'
  >,
): void {
  const { buildRig, FLAT_FORM_RENDER_CEILING, flatFormLine, flatFormRender, refusals, rigCfg,
    temp } = dependencies;
  const turnedCfg = (edit: (c: Record<string, unknown>) => void = () => {}): CharacterConfig => {
    const c = turnedConfig();
    edit(c);
    return parseConfig(c);
  };
  const r = buildRig(turnedCfg(), rigParts(), rigImages());
  const flatOf = (rig: RigSpec): RigSpec | null => {
    try {
      return flattenRig(rig);
    } catch (err) {
      if (err instanceof PartsError) return null;
      throw err;
    }
  };
  const flat = flatOf(r.rig);
  const byName = new Map(r.rig.bones.map((b) => [b.name, b]));
  const pick = (n: string): string => {
    const b = byName.get(n);
    return b === undefined ? 'absent' : JSON.stringify({ ...(b.length === undefined ? {} : { length: b.length }), ...(b.rotation === undefined ? {} : { rotation: b.rotation }), x: b.x, y: b.y });
  };
  const turnedOk = Object.entries(TURNED_EXPECT.oriented).every(([n, v]) => pick(n) === JSON.stringify(v));
  const byDefinition = pyRound((-Math.atan(3 / 4) * 180) / Math.PI, 6);
  const keyOrder = Object.keys(byName.get('hem0_ctl') ?? {}).join(',');
  const plainBones = ['root', 'body'].every((n) => byName.get(n)?.rotation === undefined && byName.get(n)?.length === undefined);
  const level = buildRig(rigCfg(), rigParts(), rigImages()).rig.bones.filter((b) => b.name.startsWith('hem'));
  say(
    'RG45_A_TURNED_CHAIN_PUTS_ITS_DIRECTION_AND_LENGTH_ON_EACH_CONTROL_AND_LINK_AND_PLACES_ITS_CHILDREN_IN_THE_TURNED_FRAME',
    r.rig.bones.map((b) => b.name).join(',') === TURNED_EXPECT.bones.join(',') &&
      turnedOk &&
      TURNED_EXPECT.oriented.hem0_ctl.rotation === byDefinition &&
      TURNED_EXPECT.oriented.hem1_ctl.rotation === pyRound(-90 - byDefinition, 6) &&
      keyOrder === 'name,parent,length,rotation,x,y' &&
      plainBones &&
      level.length === 4 &&
      level.every((b) => b.rotation === 0 && b.length === 8),
    `${Object.keys(TURNED_EXPECT.oriented)
      .map((n) => `${n} ${pick(n)}`)
      .join('; ')}; -atan(3/4) in degrees to 6 places ${byDefinition}; hem0_ctl keys ${keyOrder}; root and body carry no turn: ${plainBones}; the level fixture's hem links: ${level.map((b) => `${b.name} ${b.rotation}/${b.length}`).join(', ')}`,
    'issue #73: a physics constraint on a chain link reads bone.data.length as its lever, so every link and the control above it carry the link\'s direction and length; the control (same origin) holds the turn and the link sits at local rotation 0 under it; a child is placed in the turned frame — hem1_ctl lands at (10, 0), the link\'s own length along its axis, and bead, a named bone, is turned back upright (90) at (4, 0); a level chain turns by 0 and still carries its length',
  );

  const cloth = r.rig.skins.default.cloth.cloth as MeshAttachment;
  let vi = -1;
  for (let i = 0; i < cloth.uvs.length / 2; i++) if (cloth.uvs[2 * i] === TURNED_EXPECT.weighed.uv[0] && cloth.uvs[2 * i + 1] === TURNED_EXPECT.weighed.uv[1]) vi = i;
  const got = vi < 0 ? [] : cloth.weights[vi];
  say(
    'RG46_A_WEIGHT_IS_BOUND_IN_EACH_INFLUENCES_TURNED_FRAME',
    JSON.stringify(got) === JSON.stringify(TURNED_EXPECT.weighed.oriented),
    `the vertex at uv ${TURNED_EXPECT.weighed.uv.join(',')} -> ${JSON.stringify(got)}`,
    'by hand (fixtures/rig.ts): the vertex is hem0\'s origin, so (0, 0) under it; under hem1 (world turn -90) the world vector (-8, 6) reads R(90)(-8, 6) = (-6, -8); the weights are 324/388 and 64/388 at 5 places, the last one closing the sum',
  );

  const eye = r.rig.skins.default.eye.eye as RegionAttachment;
  say(
    'RG47_A_REGION_ON_A_TURNED_LINK_IS_PLACED_IN_ITS_FRAME_AND_TURNED_BACK_UPRIGHT',
    JSON.stringify(eye) === JSON.stringify(TURNED_EXPECT.region.oriented),
    `eye on hem1 -> ${JSON.stringify(eye)}`,
    'by hand: the centre is (-4, -7) from hem1 in the world, R(90)(-4, -7) = (7, -4) in its frame, and the image turned by 90 cancels the link\'s -90 so it is drawn as painted; key order image, x, y, rotation, rigc\'s own',
  );

  const flatBones = flat === null ? [] : flat.bones;
  const flatCloth = flat?.skins.default.cloth.cloth as MeshAttachment | undefined;
  const flatOk =
    flat !== null &&
    Object.entries(TURNED_EXPECT.flat).every(([n, [x, y]]) => {
      const b = flatBones.find((q) => q.name === n);
      return b !== undefined && b.x === x && b.y === y && !('rotation' in b) && !('length' in b);
    }) &&
    JSON.stringify(vi < 0 ? [] : flatCloth?.weights[vi]) === JSON.stringify(TURNED_EXPECT.weighed.flat) &&
    JSON.stringify(flat.skins.default.eye.eye) === JSON.stringify(TURNED_EXPECT.region.flat);
  const wrong = flattenRig(r.rig, -1);
  const wrongCtl = wrong.bones.find((b) => b.name === 'hem1_ctl');
  const wrongEye = wrong.skins.default.eye.eye as RegionAttachment;
  const levelRig = buildRig(rigCfg(), rigParts(), rigImages()).rig;
  const levelFlat = flattenRig(levelRig);
  const levelSame = JSON.stringify(levelFlat.bones) === JSON.stringify(levelRig.bones.map(({ length: _l, rotation: _r, ...rest }) => rest)) && JSON.stringify(levelFlat.skins) === JSON.stringify(levelRig.skins);
  say(
    'RG48_FLATTEN_OF_THE_TURNED_BUILD_IS_THE_HAND_FLAT_FORM_AND_ONE_TURNING_THE_WRONG_WAY_IS_NOT',
    flatOk && wrongCtl !== undefined && (wrongCtl.x !== 8 || wrongCtl.y !== -6) && (wrongEye.x !== -4 || wrongEye.y !== -7) && levelSame,
    `flattenRig: ${flatBones.map((b) => `${b.name} ${b.x},${b.y}`).join('; ')}; weights ${JSON.stringify(vi < 0 ? [] : flatCloth?.weights[vi])}; eye ${JSON.stringify(flat?.skins.default.eye.eye)}; planted, read with the opposite sense: hem1_ctl ${wrongCtl?.x},${wrongCtl?.y} (flat is 8,-6), eye ${wrongEye.x},${wrongEye.y} (flat is -4,-7); the level fixture flattened: ${levelSame ? 'its own numbers, length and rotation dropped' : 'DIFFERENT numbers'}`,
    'the chain suite and scripts/rig_oracle.ts hold the reference to flattenRig(built); every flat value is a plain world difference worked out in fixtures/rig.ts, and a flatten that turned the wrong way puts the turned offsets somewhere else',
  );

  const oriented = setupWorld(r.rig, dependencies);
  const reference = flat === null ? null : setupWorld(flat, dependencies);
  const landmarks = Object.entries(TURNED_EXPECT.world).every(([n, [x, y]]) => {
    const at = [oriented.bones.get(n), oriented.bones.get(`${n}${CONTROL_SUFFIX}`)].filter((p) => p !== undefined);
    return at.length > 0 && at.every((p) => Math.hypot(p[0] - x, p[1] - y) <= 1e-6);
  });
  const same = reference === null ? null : worldGaps(oriented, reference, 1e-6, dependencies);
  const plant = (edit: (bones: RigSpec['bones']) => void): { max: number; off: string[] } | null => {
    if (reference === null) return null;
    const bones = r.rig.bones.map((b) => ({ ...b }));
    edit(bones);
    return worldGaps(setupWorld({ ...r.rig, bones }, dependencies), reference, 1e-6, dependencies);
  };
  const ctlFlat = plant((bones) => {
    const c = bones.find((b) => b.name === 'hem1_ctl');
    if (c !== undefined) c.rotation = 0;
  });
  const linkToo = plant((bones) => {
    const l = bones.find((b) => b.name === 'hem1');
    if (l !== undefined) l.rotation = TURNED_EXPECT.oriented.hem1_ctl.rotation;
  });
  const named = (g: { off: string[] } | null): boolean => g !== null && g.off.some((o) => o.startsWith('bone bead ')) && g.off.some((o) => o.startsWith('region eye')) && g.off.some((o) => o.startsWith('cloth vertex '));
  say(
    'RG49_EVERY_SETUP_WORLD_POSITION_IS_THE_FLAT_FORMS_AND_A_CONTROL_OR_LINK_TURNED_WRONG_IS_NAMED',
    landmarks && same !== null && same.off.length === 0 && named(ctlFlat) && named(linkToo),
    `bone origins at their landmarks (controls at their bones'): ${landmarks}; against the flat form: ${same === null ? 'no flat form' : `${same.off.length} object(s) off, largest ${same.max.toExponential(2)}`}; planted, hem1_ctl left at rotation 0: ${ctlFlat?.off.length ?? 0} off (${ctlFlat?.off.slice(0, 3).join(', ') ?? ''}); planted, hem1 turned as well as its control: ${linkToo?.off.length ?? 0} off (${linkToo?.off.slice(0, 3).join(', ') ?? ''})`,
    'the ruling of #73: no bone, weighted vertex or region attachment moves; measured through rigc\'s own setup frames, every object of the turned build is where the flat form puts it to 1e-6, and the two ways of turning a link wrong — the turn left off the control, or put on the link as well — each move the bone under it, the weighted cloth and the region, by name',
  );

  const dir = temp('turned');
  try {
    const images = join(dir, 'images');
    mkdirSync(images, { recursive: true });
    for (const [f, img] of r.images) writeFileSync(join(images, f), encodePngBytes(img));
    const good = flat === null ? 'no flat form' : flatFormRender(join(dir, 'good'), r.rig, flat, r.motion, images);
    const upright = JSON.parse(JSON.stringify(r.rig)) as RigSpec;
    delete (upright.skins.default.eye.eye as RegionAttachment).rotation;
    const bad = flat === null ? 'no flat form' : flatFormRender(join(dir, 'unturned'), upright, flat, r.motion, images);
    say(
      'RG50_THE_TURNED_BUILD_RENDERS_AS_ITS_FLAT_FORM_AND_ONE_WITH_A_REGION_NOT_TURNED_BACK_DOES_NOT',
      typeof good !== 'string' && good.max <= FLAT_FORM_RENDER_CEILING && typeof bad !== 'string' && bad.max > FLAT_FORM_RENDER_CEILING,
      `turned vs flat: ${flatFormLine(good)}; planted, eye without its rotation vs flat: ${flatFormLine(bad)}`,
      `rendering is the instrument: rigc builds both forms as check does (a _ctl carrying a turn trips no rigc rule) and draws the setup pose and every idle frame, so the idle's rotate keys are shown to mean the same on the turned frames; the ceiling is ${FLAT_FORM_RENDER_CEILING} level(s), the one measured on the public examples (FLAT_FORM_RENDER_CEILING)`,
    );

    const refused = refusals(() => flattenRig(upright));
    const first = refused?.problems[0];
    say(
      'RG51_FLATTEN_REFUSES_A_REGION_ITS_ROTATION_DOES_NOT_TURN_UPRIGHT',
      refused !== null && refused.problems.length === 1 && first?.code === 'FLATTEN_REGION_UPRIGHT' && first.object === 'skins.default.eye.eye' && first.detail.includes('turned -90 degrees, with rotation absent'),
      refused === null ? 'flattened, no refusal' : refused.problems.map((p) => `${p.code}: ${p.object} — ${p.detail}`).join(' | '),
      'the flat form draws every region upright, so flattening a region the oriented rig draws turned would hand the oracle a picture the rig does not show; it is refused by name instead',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const track = (bone: string, prop: string): Record<string, unknown> => ({ bone, prop, amp: 0.01, period: 4, phase: 0, ...(prop.startsWith('scale') ? { base: 1 } : {}) });
  const withTrack = (cfg: () => Record<string, unknown>, bone: string, prop: string): CharacterConfig => {
    const c = cfg();
    (c.motion as { tracks: unknown[] }).tracks.push(track(bone, prop));
    return parseConfig(c);
  };
  const beadX = refusals(() => buildRig(withTrack(turnedConfig, 'bead', 'translatex'), rigParts(), rigImages()));
  const hemScale = refusals(() => buildRig(withTrack(turnedConfig, 'hem1', 'scaley'), rigParts(), rigImages()));
  const hemSlide = refusals(() => buildRig(withTrack(turnedConfig, 'hem0', 'translatey'), rigParts(), rigImages()));
  const levelScale = refusals(() => buildRig(withTrack(rigConfig, 'hem1', 'scaley'), rigParts(), rigImages()));
  const line = (e: PartsError | null): string => (e === null ? 'accepted' : e.problems.map((p) => `${p.code}: ${p.object} — ${p.detail.slice(0, 90)}…`).join(' | '));
  say(
    'RG52_A_KEY_A_TURNED_FRAME_WOULD_CHANGE_IS_REFUSED_BY_NAME_AND_ONE_ON_AN_UNTURNED_FRAME_IS_NOT',
    beadX?.problems.length === 1 &&
      beadX.problems[0].code === 'RIG_KEY_FRAME_UNTURNED' &&
      beadX.problems[0].object === 'config.motion.tracks[1] (bone "bead", translatex)' &&
      beadX.problems[0].detail.includes('its parent "hem1", which is turned -90 degrees') &&
      hemScale?.problems.length === 1 &&
      hemScale.problems[0].object === 'config.motion.tracks[1] (bone "hem1", scaley)' &&
      hemScale.problems[0].detail.includes('"hem1" is turned -90 degrees') &&
      hemSlide === null &&
      levelScale === null,
    `turned: translatex on bead -> ${line(beadX)}; scaley on hem1 -> ${line(hemScale)}; translatey on hem0 (its parent body is not turned) -> ${line(hemSlide)}; the level fixture, scaley on hem1 (turned by 0) -> ${line(levelScale)}`,
    'a rotate key turns a bone about its origin in any frame, but a translate key moves a bone along its parent\'s axes and a scale key stretches it along its own; on a turned frame those are directions the config did not write, so the key is refused rather than silently re-aimed — and the rule reads the turn, not the bone\'s kind: a level chain keeps every key',
  );

  const d = buildRig(turnedCfg(), rigParts(), rigImages(), undefined, 'direct');
  const dBy = new Map(d.rig.bones.map((b) => [b.name, b]));
  const dGap = worldGaps(setupWorld(d.rig, dependencies), oriented, 1e-6, dependencies);
  say(
    'RG53_IDLE_KEYS_DIRECT_PUTS_THE_TURN_ON_THE_LINK_AND_MOVES_NOTHING_THE_CTL_BUILD_PLACES',
    !d.rig.bones.some((b) => b.name.endsWith(CONTROL_SUFFIX)) &&
      dBy.get('hem0')?.rotation === TURNED_EXPECT.oriented.hem0_ctl.rotation &&
      dBy.get('hem0')?.length === 10 &&
      dBy.get('hem1')?.rotation === TURNED_EXPECT.oriented.hem1_ctl.rotation &&
      dBy.get('hem1')?.length === 6 &&
      dGap.off.length === 0 &&
      JSON.stringify(d.rig.skins) === JSON.stringify(r.rig.skins),
    `direct: hem0 ${dBy.get('hem0')?.rotation}/${dBy.get('hem0')?.length}, hem1 ${dBy.get('hem1')?.rotation}/${dBy.get('hem1')?.length}, ${d.rig.bones.length} bones; against ctl: ${dGap.off.length} object(s) off, largest ${dGap.max.toExponential(2)}; skins ${JSON.stringify(d.rig.skins) === JSON.stringify(r.rig.skins) ? 'identical' : 'DIFFERENT'}`,
    'under --idle-keys direct there is no control, so the link itself carries the turn and the lever; it stands where the control stood, so every weight and region is bound in the same frames and the skins are the same bytes',
  );
}

/**
 * One frame of one animation of a rig, rendered by rigc as check renders the idle (`--max` IDLE_MAX_PX), or why not.
 * `still` is the setup pose, as {@link flatFormRender} adds it.
 */
function renderFrame(
  dir: string,
  rig: RigSpec,
  motion: unknown,
  images: string,
  anim: string,
  index: number,
  { suiteRigc }: Pick<RigSuiteDependencies, 'suiteRigc'>,
): Raster | string {
  const m = JSON.parse(JSON.stringify(motion)) as { animations: Record<string, unknown> };
  m.animations.still = { duration: 0.1, loop: true, note: 'the setup pose', tracks: [{ bone: rig.bones[0].name, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.1, v: [0] }] }] };
  const rigc = suiteRigc();
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'rig.json'), rigJsonText({ ...rig, images }));
  writeFileSync(join(dir, 'motion.json'), rigJsonText(m));
  const built = spawnSync(rigc, ['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', join(dir, 'build'), ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (built.status !== 0) return `rigc build exit ${built.status}`;
  const r = spawnSync(rigc, ['render', '--candidate', join(dir, 'build'), '--animation', anim, '--fps', String(anim === 'still' ? 10 : IDLE_FPS), '--max', String(IDLE_MAX_PX), '--out', join(dir, anim)], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) return `rigc render ${anim} exit ${r.status}`;
  const sub = readdirSync(join(dir, anim)).find((n) => n === anim || n.startsWith(`${anim}@`));
  if (sub === undefined) return `rigc render ${anim} wrote no frame directory`;
  const frames = readdirSync(join(dir, anim, sub)).filter((f) => /^f\d+\.png$/.test(f)).sort();
  if (index >= frames.length) return `${frames.length} frame(s), no frame ${index}`;
  return readPng(join(dir, anim, sub, frames[index]));
}

/**
 * The direction of each of the two largest dark blobs of a frame (r, g and b all below 128, alpha above 128), by its
 * second moments, in degrees counter-clockwise with y up, inside (−90, 90]; the blobs left to right.
 */
function strokeAngles(img: Raster): number[] {
  const mask = newMask(img.width, img.height);
  for (let i = 0; i < img.width * img.height; i++) {
    const d = img.data.subarray(i * 4, i * 4 + 4);
    if (d[0] < 128 && d[1] < 128 && d[2] < 128 && d[3] > 128) mask.data[i] = 1;
  }
  const cc = connectedComponents(mask, 8);
  const big = cc.stats.slice(1).sort((a, b) => b.area - a.area).slice(0, 2).sort((a, b) => a.cx - b.cx);
  return big.map((st) => {
    let xx = 0;
    let yy = 0;
    let xy = 0;
    for (let i = 0; i < cc.labels.length; i++) {
      if (cc.labels[i] !== st.label) continue;
      const dx = (i % img.width) - st.cx;
      const dy = -(Math.floor(i / img.width) - st.cy);
      xx += dx * dx;
      yy += dy * dy;
      xy += dx * dy;
    }
    return (0.5 * Math.atan2(2 * xy, xx - yy) * 180) / Math.PI;
  });
}

/**
 * Issue #239: the five face bones stand on the eye line read off the eyewhites, the setup pose is the same picture,
 * one eye is a note, a single bone's tip turns it, and the closed blink lies along the eye line. Every expected value
 * is worked out by hand in fixtures/rig.ts (the tilted-face fixture).
 */
function runFaceAxisCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'FLAT_FORM_RENDER_CEILING' | 'flatFormLine' | 'flatFormRender'
    | 'readJsonAt' | 'refusals' | 'rigCfg' | 'runCli' | 'suiteRigc' | 'temp' | 'wrapDegrees'
    | 'writeRigFixture'
  >,
): void {
  const { buildRig, codes, FLAT_FORM_RENDER_CEILING, flatFormLine, flatFormRender, readJsonAt,
    refusals, rigCfg, runCli, suiteRigc, temp, writeRigFixture } = dependencies;
  const FACE = ['eye_r', 'eye_l', 'brow_r', 'brow_l', 'mouth'];
  const r = buildRig(parseConfig(faceConfig()), faceParts(), faceImages());
  const byName = new Map(r.rig.bones.map((b) => [b.name, b]));
  const byHand = (Math.atan2(12, 16) * 180) / Math.PI;
  const regionOf = (rig: RigSpec, part: string): RegionAttachment => rig.skins.default[part][part] as RegionAttachment;
  const moved = (dy: number): { parts: PartsFile; cfg: CharacterConfig } => {
    const parts = faceParts();
    const l = parts.parts.find((p) => p.name === 'eyewhite_l') as PartsFile['parts'][number];
    l.y += dy;
    const c = faceConfig();
    const eyeL = (c.bones as Array<{ name?: string; at?: [number, number] }>).find((b) => b.name === 'eye_l') as { at: [number, number] };
    eyeL.at = [eyeL.at[0], eyeL.at[1] + dy];
    return { parts, cfg: parseConfig(c) };
  };
  const level = moved(12);
  const levelRig = buildRig(level.cfg, level.parts, faceImages());
  const down = moved(24);
  const downRig = buildRig(down.cfg, down.parts, faceImages());
  const swapped = faceParts();
  for (const p of swapped.parts) p.from = p.from === 'head:eyewhite-r' ? 'head:eyewhite-l' : p.from === 'head:eyewhite-l' ? 'head:eyewhite-r' : p.from;
  const swappedRig = buildRig(parseConfig(faceConfig()), swapped, faceImages());
  // The line follows the eye bones, not the eyewhites' centres: eye_l's bone alone moved onto eye_r's row (its part
  // left where it is) levels the line.
  const boneOnly = faceConfig();
  (boneOnly.bones as Array<{ name?: string; at?: [number, number] }>).find((b) => b.name === 'eye_l')!.at = [36, 28];
  const boneOnlyRig = buildRig(parseConfig(boneOnly), faceParts(), faceImages());
  const rots = (rig: RigSpec): string => FACE.map((n) => `${n} ${rig.bones.find((b) => b.name === n)?.rotation ?? 'none'}`).join(', ');
  say(
    'RG76_THE_FIVE_FACE_BONES_TAKE_THE_ANGLE_OF_THE_LINE_THROUGH_THE_EYE_BONES',
    FACE.every((n) => byName.get(n)?.rotation === FACE_EXPECT.degrees && Math.abs((byName.get(n)?.rotation ?? 0) - byHand) <= 0.5) &&
      byName.get('head')?.rotation === undefined &&
      ['eyewhite_r', 'eyewhite_l', 'mouth'].every((p) => regionOf(r.rig, p).rotation === -FACE_EXPECT.degrees && regionOf(r.rig, p).x === 0 && regionOf(r.rig, p).y === 0) &&
      JSON.stringify(r.faceAxis.parts) === JSON.stringify(['eyewhite_r', 'eyewhite_l']) &&
      FACE.every((n) => !('rotation' in (levelRig.rig.bones.find((b) => b.name === n) ?? { rotation: 1 }))) &&
      FACE.every((n) => downRig.rig.bones.find((b) => b.name === n)?.rotation === -FACE_EXPECT.degrees) &&
      rots(swappedRig.rig) === rots(r.rig) &&
      FACE.every((n) => !('rotation' in (boneOnlyRig.rig.bones.find((b) => b.name === n) ?? { rotation: 1 }))),
    `tilted: ${rots(r.rig)} (by hand atan2(12, 16) = ${pyRound(byHand, 6)}); regions ${['eyewhite_r', 'eyewhite_l', 'mouth'].map((p) => JSON.stringify(regionOf(r.rig, p))).join(' ')}; ${faceAxisLine(r.faceAxis).trim()}; planted, eyewhite_l moved down 12 px onto eyewhite_r's row: ${rots(levelRig.rig)}; moved down 24 px: ${rots(downRig.rig)}; the two eyewhite tags swapped: ${rots(swappedRig.rig) === rots(r.rig) ? 'the same rotations' : rots(swappedRig.rig)}; eye_l's bone alone moved to (36, 28), its part left: ${rots(boneOnlyRig.rig)}`,
    "issue #239: the blink and the expressions scale the face bones along their own axes, so the axes are the face's — the line through the eye bones eye_r (20, 28) and eye_l (36, 16), (16, 12) in Spine's axes, a 3-4-5 triangle, 36.869898 degrees, the line rigc's A51 draws; a level line measures 0 and writes no rotation, the mirrored one -36.869898, and the line is read image-left to image-right, so which tag is which side does not enter it; the line follows the bones, so an eye bone moved off its eyewhite's centre moves it",
  );

  const flat = flattenRig(r.rig);
  const flatBones = new Map(flat.bones.map((b) => [b.name, b]));
  const handFlat: Record<string, [number, number]> = { eye_r: [-12, 22], eye_l: [4, 34], brow_r: [-15, 28], brow_l: [1, 40], mouth: [2, 12] };
  const flatOk = Object.entries(handFlat).every(([n, [x, y]]) => flatBones.get(n)?.x === x && flatBones.get(n)?.y === y) && ['eyewhite_r', 'eyewhite_l', 'mouth'].every((p) => JSON.stringify(regionOf(flat, p)) === JSON.stringify({ image: `${p}.png`, x: 0, y: 0 }));
  // flattenRig drops head_up by name (issue #250: a slotless bone carrying only a direction, nothing hangs from it), so
  // the built side is compared without it, by that name alone.
  const gap = worldGaps(setupWorld({ ...r.rig, bones: r.rig.bones.filter((b) => b.name !== HEAD_UP_BONE) }, dependencies), setupWorld(flat, dependencies), 1e-6, dependencies);
  const dir = temp('face-axis');
  try {
    const images = join(dir, 'images');
    mkdirSync(images, { recursive: true });
    for (const [f, img] of r.images) writeFileSync(join(images, f), encodePngBytes(img));
    const same = flatFormRender(join(dir, 'setup'), r.rig, flat, r.motion, images, ['still']);
    const unturned = JSON.parse(JSON.stringify(r.rig)) as RigSpec;
    delete (unturned.skins.default.eyewhite_r.eyewhite_r as RegionAttachment).rotation;
    const bad = flatFormRender(join(dir, 'planted'), unturned, flat, r.motion, images, ['still']);
    say(
      'RG77_THE_SETUP_POSE_IS_THE_PICTURE_THE_UNTURNED_BUILD_DRAWS_AND_A_REGION_NOT_TURNED_BACK_IS_NOT',
      flatOk && gap.off.length === 0 && typeof same !== 'string' && same.max === 0 && typeof bad !== 'string' && bad.max > FLAT_FORM_RENDER_CEILING,
      `the flat form (what 1.6.0 wrote: every bone unturned): ${Object.keys(handFlat).map((n) => `${n} ${flatBones.get(n)?.x},${flatBones.get(n)?.y}`).join('; ')}, regions at 0,0 unturned: ${flatOk}; setup world against it: ${gap.off.length} object(s) off, largest ${gap.max.toExponential(2)}; setup pose rendered: ${flatFormLine(same)}; planted, eyewhite_r without its rotation: ${flatFormLine(bad)}`,
      "issue #239's condition: the turn moves no pixel of the setup pose. Every flat value is a landmark difference worked out in fixtures/rig.ts; the setup pose is rendered through rigc for both forms and compared pixel by pixel, and a region left unturned on its turned bone is drawn 36.87 degrees off",
    );

    const oneR = buildRig(parseConfig(faceConfig(['r'])), faceParts(['r']), faceImages());
    const none = buildRig(parseConfig({ ...faceConfig([]), motion: { duration: 4, tracks: [] } }), faceParts([]), faceImages());
    const lineOne = faceAxisLine(oneR.faceAxis);
    const lineNone = faceAxisLine(none.faceAxis);
    say(
      'RG78_ONE_EYEWHITE_OR_NONE_IS_A_NOTE_AND_THE_FACE_BONES_KEEP_THE_PAGES_AXES',
      oneR.rig.bones.every((b) => b.rotation === undefined) &&
        none.rig.bones.every((b) => b.rotation === undefined) &&
        oneR.faceAxis.degrees === null &&
        lineOne === "  face axis: none — parts.json holds no part tagged eyewhite-l (a cut's piece is not counted), so there is no eye line; the face bones keep the page's axes" &&
        lineNone.includes('no part tagged eyewhite-r or eyewhite-l') &&
        r.rig.bones.some((b) => b.rotation !== undefined),
      `one eyewhite: rotations ${rots(oneR.rig)}; "${lineOne.trim()}" | none: "${lineNone.trim()}" | the positive, two eyewhites: ${rots(r.rig)}`,
      'issue #239: with one eye there is no line to derive, and an angle that is not derived is not written; the rig stage says so in its face-axis line and leaves every bone at world rotation 0, as 1.6.0 wrote it',
    );

    // A single bone with a tip (fixtures/rig.ts' rig fixture, by hand here): pin at rig (20, 20), Spine (0, 20), under
    // body at Spine (0, 10); its tip at rig (23, 16), Spine (3, 24): (3, 4), length 5, atan2(4, 3) = 53.130102 degrees.
    // The region eye on pin: its centre (18, 27), Spine (-2, 13), is (-2, -7) from pin; in pin's frame
    // R(-53.130102)(-2, -7) = (-2*0.6 - 7*0.8, 2*0.8 - 7*0.6) = (-6.8, -2.6), turned back by -53.130102.
    const tipCfg = (tip: [number, number]): CharacterConfig =>
      rigCfg((c) => {
        (c.bones as unknown[]).push({ name: 'pin', parent: 'body', at: [20, 20], tip });
        c.regions = { eye: 'pin' };
      });
    const tipped = buildRig(tipCfg([23, 16]), rigParts(), rigImages());
    const pin = tipped.rig.bones.find((b) => b.name === 'pin');
    const pinEye = tipped.rig.skins.default.eye.eye as RegionAttachment;
    const pinGap = worldGaps(setupWorld(tipped.rig, dependencies), setupWorld(flattenRig(tipped.rig), dependencies), 1e-6, dependencies);
    const onOrigin = refusals(() => buildRig(tipCfg([20, 20]), rigParts(), rigImages()));
    const faceTip = faceConfig();
    (faceTip.bones as Array<{ name?: string; tip?: [number, number] }>).find((b) => b.name === 'eye_r')!.tip = [20, 18];
    const faceTipped = buildRig(parseConfig(faceTip), faceParts(), faceImages());
    say(
      'RG79_A_SINGLE_BONES_TIP_TURNS_IT_TOWARDS_THE_TIP_AND_A_TIP_ON_ITS_OWN_ORIGIN_IS_REFUSED',
      JSON.stringify(pin) === JSON.stringify({ name: 'pin', parent: 'body', length: 5, rotation: 53.130102, x: 0, y: 10 }) &&
        JSON.stringify(pinEye) === JSON.stringify({ image: 'eye.png', x: -6.8, y: -2.6, rotation: -53.130102 }) &&
        pinGap.off.length === 0 &&
        onOrigin?.problems.length === 1 &&
        onOrigin.problems[0].code === 'RIG_TIP_DISTINCT' &&
        onOrigin.problems[0].object === 'config.bones[3] "pin".tip' &&
        faceTipped.rig.bones.find((b) => b.name === 'eye_r')?.rotation === 90 &&
        faceTipped.rig.bones.find((b) => b.name === 'eye_l')?.rotation === FACE_EXPECT.degrees &&
        JSON.stringify(faceTipped.faceAxis.ownTip) === JSON.stringify(['eye_r']),
      `pin ${JSON.stringify(pin)}; eye on pin ${JSON.stringify(pinEye)}; setup world against the flat form: ${pinGap.off.length} off; planted, the tip on the origin: ${onOrigin === null ? 'accepted' : onOrigin.problems.map((q) => `${q.code}: ${q.object} — ${q.detail}`).join(' | ')}; eye_r given its own tip (20, 18), straight up: eye_r ${faceTipped.rig.bones.find((b) => b.name === 'eye_r')?.rotation}, eye_l ${faceTipped.rig.bones.find((b) => b.name === 'eye_l')?.rotation}; ${faceAxisLine(faceTipped.faceAxis).trim()}`,
      "issue #239: a tip the config states was accepted and changed nothing; it is now the bone's axis — the segment its weights already run along — and a tip with no direction is refused by name rather than read as 0. A face bone's own tip is the author's statement of its axis and wins over the eye line",
    );

    const irisCfg = faceConfig();
    (irisCfg.bones as unknown[]).push({ name: 'iris_r', parent: 'eye_r', at: [21, 28] });
    (irisCfg.motion as { tracks: unknown[] }).tracks.push({ bone: 'iris_r', prop: 'translatex', amp: 0.5, period: 4, phase: 0 });
    const iris = refusals(() => buildRig(parseConfig(irisCfg), faceParts(), faceImages()));
    const irisRig = iris === null ? buildRig(parseConfig(irisCfg), faceParts(), faceImages()) : null;
    const irisBone = irisRig?.rig.bones.find((b) => b.name === 'iris_r');
    say(
      'RG80_A_BONE_UNDER_A_FACE_BONE_KEEPS_THE_FACES_AXIS_AND_ITS_TRANSLATE_KEY_IS_NOT_REFUSED',
      iris === null && JSON.stringify(irisBone) === JSON.stringify({ name: 'iris_r', parent: 'eye_r', x: 0.8, y: -0.6 }),
      iris === null ? `iris_r ${JSON.stringify(irisBone)}, its translatex track accepted` : iris.problems.map((q) => `${q.code}: ${q.object}`).join(' | '),
      "issue #239 (the consumer's iris translatex): a bone under eye_r sits at local rotation 0, so its world axis is the eye line and a translate key moves it along the eye line — the key RIG_KEY_FRAME_UNTURNED refuses under a turned chain link (RG52) means the face's axis here and is kept. By hand: iris_r is (1, 0) from eye_r in Spine's axes, R(-36.869898)(1, 0) = (0.8, -0.6)",
    );

    const shut = Math.ceil((1 + BLINK.shut) * IDLE_FPS);
    const after = renderFrame(join(dir, 'after'), r.rig, r.motion, images, 'idle', shut, dependencies);
    const before = renderFrame(join(dir, 'before'), flat, r.motion, images, 'idle', shut, dependencies);
    const aa = typeof after === 'string' ? [] : strokeAngles(after);
    const ba = typeof before === 'string' ? [] : strokeAngles(before);
    const nearer = (a: number, to: number, other: number): boolean => Math.abs(a - to) < Math.abs(a - other);
    say(
      'RG81_THE_CLOSED_BLINK_LIES_ALONG_THE_EYE_LINE_AND_THE_UNTURNED_ONES_ACROSS_THE_PAGE',
      aa.length === 2 && ba.length === 2 && aa.every((a) => nearer(a, FACE_EXPECT.degrees, FACE_EXPECT.flatClosed)) && ba.every((a) => nearer(a, FACE_EXPECT.flatClosed, FACE_EXPECT.degrees)),
      `idle frame ${shut} (t = ${pyRound(shut / IDLE_FPS, 6)} s, inside the closed hold from ${pyRound(1 + BLINK.shut, 6)} s): the turned build's closed strokes at ${typeof after === 'string' ? after : aa.map((a) => pyRound(a, 2)).join(', ')} degrees; the flat form's (1.6.0's), the planted negative, at ${typeof before === 'string' ? before : ba.map((a) => pyRound(a, 2)).join(', ')}`,
      `issue #239's defect, measured on the render: each eye is a stroke on the eye line, and the squash to ${0.12} along the eye bones' y keeps it at ${FACE_EXPECT.degrees} degrees on the face's axis, while on the page's it becomes (4, 0.36), ${FACE_EXPECT.flatClosed} degrees (fixtures/rig.ts); each stroke's direction is its pixels' second moments, judged by which of the two hand values it is nearer`,
    );

    // BLINK_NO_HOLE on the face's axes (HQ's comment on #239): the consumer's hand-stood build sat outside `check`, so
    // the line had only been measured on unturned eye bones. The tilted fixture goes through `rig` and `check` as a
    // user runs them; the same check on the flat form (1.6.0's bones, the rig.json swapped in) is the line beside it.
    const fx = writeRigFixture(join(dir, 'cli'), faceConfig(), faceImages(), faceParts());
    const rigRun = runCli(['rig', '--config', fx.config, '--parts', fx.parts, '--out', join(dir, 'cli', 'rig')]);
    const chkRun = runCli(['check', '--rig', join(dir, 'cli', 'rig'), '--parts', fx.parts, '--out', join(dir, 'cli', 'check')]);
    const flatDir = join(dir, 'cli', 'rig-flat');
    mkdirSync(flatDir, { recursive: true });
    let flatChk = { status: -1, out: 'the rig stage did not write rig.json' };
    if (rigRun.status === 0) {
      const built = readJsonAt(join(dir, 'cli', 'rig', 'rig.json')) as RigSpec;
      writeFileSync(join(flatDir, 'rig.json'), rigJsonText({ ...flattenRig(built), images: join(dir, 'cli', 'rig', 'images') }));
      cpSync(join(dir, 'cli', 'rig', 'motion.json'), join(flatDir, 'motion.json'));
      flatChk = runCli(['check', '--rig', flatDir, '--parts', fx.parts, '--out', join(dir, 'cli', 'check-flat')]);
    }
    const holeOf = (out: string): string => (out.split('\n').find((l) => l.includes('BLINK_NO_HOLE:')) ?? 'no BLINK_NO_HOLE line').trim();
    const turnedRig = rigRun.status === 0 ? (readJsonAt(join(dir, 'cli', 'rig', 'rig.json')) as RigSpec) : null;
    say(
      'RG82_BLINK_NO_HOLE_IS_MEASURED_ON_THE_FACES_AXES_THROUGH_RIG_AND_CHECK',
      rigRun.status === 0 &&
        rigRun.out.includes('face axis: 36.869898 degrees') &&
        turnedRig?.bones.find((b) => b.name === 'eye_r')?.rotation === FACE_EXPECT.degrees &&
        chkRun.status === 0 &&
        holeOf(chkRun.out).startsWith('BLINK_NO_HOLE: PASS'),
      `rig exit ${rigRun.status}, eye_r at ${turnedRig?.bones.find((b) => b.name === 'eye_r')?.rotation ?? 'not built'}; check exit ${chkRun.status}: "${holeOf(chkRun.out)}" | the flat form (1.6.0's unturned bones), check exit ${flatChk.status}: "${holeOf(flatChk.out)}"`,
      "the blink's hole line had been measured only on unturned eye bones; here it reads the closed eye squashed across a 36.87-degree eye line, the build as `rig` writes it, so a shut eye that opened a hole on the face's axes would be named here",
    );

    // rig-c 2.40.0's A51 (issue #239, rig-c/core#1351): the tilted build declares its axis and rigc's gate holds it.
    const gate = (sub: string, rig: RigSpec, motion: unknown): string => {
      const d = join(dir, 'gate', sub);
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, 'rig.json'), rigJsonText({ ...rig, images }));
      writeFileSync(join(d, 'motion.json'), rigJsonText(motion));
      const g = spawnSync(suiteRigc(), ['build', '--rig', join(d, 'rig.json'), '--motion', join(d, 'motion.json'), '--out', join(d, 'build'), ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 28 });
      return `${g.stdout ?? ''}${g.stderr ?? ''}`;
    };
    // rigc gates the compile and the packed pages, so each A51 line can print twice: the distinct lines are read.
    const a51 = (out: string): string[] => [...new Set(out.split('\n').filter((l) => l.includes('A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS')).map((l) => l.trim()))];
    const axis = r.rig.invariants?.axes ?? [];
    const green = a51(gate('tilted', r.rig, r.motion));
    const offLine = JSON.parse(JSON.stringify(r.rig)) as RigSpec;
    const browL = offLine.bones.find((b) => b.name === 'brow_l') as RigSpec['bones'][number];
    browL.rotation = pyRound((browL.rotation ?? 0) + 5, 6);
    const turnedOff = a51(gate('brow-off', offLine, r.motion));
    const tight = JSON.parse(JSON.stringify(r.rig)) as RigSpec;
    const tightAxis = (tight.invariants?.axes ?? [])[0];
    if (tightAxis !== undefined) tightAxis.tolerance = pyRound(tightAxis.tolerance / 4, 7);
    const tightLines = a51(gate('tight', tight, r.motion));
    say(
      'RG83_THE_TILTED_BUILD_DECLARES_ITS_FACE_AXIS_AND_RIGC_HOLDS_IT_A_BONE_TURNED_OFF_IT_FAILS_A51_BY_NAME',
      axis.length === 1 &&
        axis[0].name === 'face' &&
        JSON.stringify(axis[0].through) === JSON.stringify(['eye_r', 'eye_l']) &&
        JSON.stringify(axis[0].bones) === JSON.stringify(FACE) &&
        axis[0].tolerance > 0 &&
        axis[0].tolerance < 90 &&
        green.length === 1 &&
        green[0] === 'PASS  A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS' &&
        turnedOff.length === 1 &&
        turnedOff[0].startsWith('FAIL  A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS: axis "face" (through "eye_r"→"eye_l", 36.8699°): bone "brow_l" world x axis at 41.8699°, 5.0000° off') &&
        tightLines.some((l) => l.startsWith('FAIL  A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS')),
      `invariants.axes ${JSON.stringify(axis)}; rigc: ${green.join(' | ') || 'no A51 line'}; planted, brow_l turned 5 degrees off: ${turnedOff.join(' | ') || 'no A51 line'}; planted, the tolerance a quarter of the derived one: ${tightLines.length} line(s), the first "${tightLines[0] ?? ''}"`,
      "rig-c 2.40.0 holds a declared axis with A51: the line through eye_r and eye_l's setup origins, and each listed bone's world x axis within the tolerance as a line. The rig stage writes the entry whenever it turned the face bones; its tolerance is the largest gap the emitted bones (x, y, rotation through rig-c's f32) have to that line, rounded up to 6 places, plus one 6-place unit — so a bone turned 5 degrees off is refused by name, and a quarter of the derived tolerance is too tight for the build's own floats",
    );

    const oneEye = buildRig(parseConfig(faceConfig(['r'])), faceParts(['r']), faceImages());
    const skipLines = a51(gate('one-eye', oneEye.rig, oneEye.motion));
    say(
      'RG84_WITHOUT_AN_EYE_LINE_NO_AXES_ENTRY_IS_WRITTEN_AND_A51_SKIPS',
      oneEye.rig.invariants?.axes === undefined && oneEye.faceAxis.axis === null && skipLines.length === 1 && /^SKIP {2}A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS: the rig "[^"]+" declares no axes \(invariants\.axes\)$/.test(skipLines[0]),
      `one eyewhite: invariants ${JSON.stringify(oneEye.rig.invariants ?? null)}; rigc: ${skipLines.join(' | ') || 'no A51 line'}; ${faceAxisLine(oneEye.faceAxis).trim()}`,
      'issue #239: with no line the face bones keep the page\'s axes and there is nothing to hold them to; an entry written anyway would hold them to a line nobody derived, so none is written and rigc reports A51 as SKIP — never a pass',
    );

    // Issue #258: every face bone carries its own tip. On the fixture's eye line, (4, -3) as drawn (36.869898 degrees),
    // four tips lie exactly along it, (8, -6) from their origins; mouth's is (7, -5), atan2(5, 7) = 35.537678 degrees,
    // 1.332220 off, at sqrt(74) = 8.602 px, where whole-pixel rounding allows asin((sqrt(2)/2) / 8.602) = 4.715 degrees:
    // all five are held. Planted: mouth's tip straight up, (0, -8), 90 - 36.869898 = 53.130102 degrees off, past the
    // 5.07 degrees rounding allows at 8 px: not held, and the line says so by name.
    const tipAll = (mouthTip: [number, number]): Record<string, unknown> => {
      const c = faceConfig();
      const tips: Record<string, [number, number]> = { eye_r: [28, 22], eye_l: [44, 10], brow_r: [25, 16], brow_l: [41, 4], mouth: mouthTip };
      for (const b of c.bones as Array<{ name?: string; tip?: [number, number] }>) if (b.name !== undefined && b.name in tips) b.tip = tips[b.name];
      return c;
    };
    const allTipped = buildRig(parseConfig(tipAll([41, 33])), faceParts(), faceImages());
    const offTipped = buildRig(parseConfig(tipAll([34, 30])), faceParts(), faceImages());
    const tipEntry = allTipped.rig.invariants?.axes ?? [];
    const mouthGap = FACE_EXPECT.degrees - (Math.atan2(5, 7) * 180) / Math.PI;
    const tipsGreen = a51(gate('tips', allTipped.rig, allTipped.motion));
    const tipTurned = JSON.parse(JSON.stringify(allTipped.rig)) as RigSpec;
    const eyeR = tipTurned.bones.find((b) => b.name === 'eye_r') as RigSpec['bones'][number];
    eyeR.rotation = pyRound((eyeR.rotation ?? 0) + 5, 6);
    const tipsOff = a51(gate('tips-off', tipTurned, allTipped.motion));
    const offLineText = faceAxisLine(offTipped.faceAxis);
    say(
      'RG85_FACE_BONES_WITH_THEIR_OWN_TIPS_ON_THE_EYE_LINE_ARE_HELD_AND_A_TIP_OFF_IT_IS_NAMED',
      allTipped.faceAxis.turned.length === 0 &&
        allTipped.faceAxis.axis === null &&
        tipEntry.length === 1 &&
        tipEntry[0].name === FACE_TIPS_AXIS_NAME &&
        JSON.stringify(tipEntry[0].through) === JSON.stringify(['eye_r', 'eye_l']) &&
        JSON.stringify([...tipEntry[0].bones].sort()) === JSON.stringify([...FACE].sort()) &&
        tipEntry[0].tolerance > mouthGap &&
        tipEntry[0].tolerance < mouthGap + 3e-6 &&
        Math.abs((tipRoundingBound(Math.sqrt(74)) as number) - 4.715) < 5e-4 &&
        tipsGreen.length === 1 &&
        tipsGreen[0] === 'PASS  A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS' &&
        tipsOff.some((l) => l.startsWith(`FAIL  A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS: axis "${FACE_TIPS_AXIS_NAME}"`) && l.includes('bone "eye_r"')) &&
        JSON.stringify(offTipped.rig.invariants?.axes?.[0]?.bones ?? []) === JSON.stringify(['eye_r', 'eye_l', 'brow_r', 'brow_l']) &&
        offTipped.faceAxis.tipOff.length === 1 &&
        offTipped.faceAxis.tipOff[0].startsWith("mouth's tip points 53.130102 degrees off the line through eye_r and eye_l") &&
        offLineText.includes(offTipped.faceAxis.tipOff[0]),
      `all five tipped: ${JSON.stringify(tipEntry)} (mouth by hand ${pyRound(mouthGap, 6)} off); rigc: ${tipsGreen.join(' | ') || 'no A51 line'}; planted, eye_r turned 5 degrees off its tip: ${tipsOff.join(' | ') || 'no A51 line'}; mouth's tip straight up: ${offLineText.trim()}`,
      "issue #258: when every face bone carried its own tip (the 1.6.0 workaround) no axes entry was written and nothing said so — a green build with the face unguarded. A tip written in whole pixels can sit at most asin((sqrt(2)/2) / length) off the line it stands for, so a tip within that is held in an entry of its own with a measured tolerance, and one further off is the author's own axis, named with its gap and the bound",
    );

    // Issue #250: head_up. On the fixture head stands at (32, 50) and the eye midpoint at (28, 22); in Spine's axes
    // the midpoint is (-4, 28) from head. The up axis is 36.869898 + 90 = 126.869898 degrees, unit (-0.6, 0.8), so the
    // midpoint lies -4 * -0.6 + 28 * 0.8 = 24.8 px along it. head is unturned, so head_up's local rotation is its world
    // one. Planted: head moved to (32, 10), above the eyes, (-4, -12) from head, 2.4 - 9.6 = -7.2 px of reach: no head_up, and the line says why; a config
    // bone named head_up is refused by name.
    const upOf = (rr: RigOutput): RigSpec['bones'][number] | undefined => rr.rig.bones.find((b) => b.name === HEAD_UP_BONE);
    const headUp = upOf(r);
    const headAbove = faceConfig();
    (headAbove.bones as Array<{ name?: string; at?: [number, number] }>).find((b) => b.name === 'head')!.at = [32, 10];
    const above = buildRig(parseConfig(headAbove), faceParts(), faceImages());
    const named = faceConfig();
    (named.bones as unknown[]).push({ name: HEAD_UP_BONE, parent: 'head', at: [32, 40] });
    const clash = refusals(() => buildRig(parseConfig(named), faceParts(), faceImages()));
    say(
      'RG86_HEAD_UP_POINTS_ALONG_THE_FACES_UP_AXIS_AS_FAR_AS_THE_EYE_MIDPOINT_AND_HEAD_KEEPS_ITS_FRAME',
      headUp !== undefined &&
        headUp.parent === 'head' &&
        headUp.x === 0 &&
        headUp.y === 0 &&
        Math.abs((headUp.rotation ?? 0) - (FACE_EXPECT.degrees + 90)) <= 1e-6 &&
        headUp.length === 24.8 &&
        r.rig.bones.find((b) => b.name === 'head')?.rotation === undefined &&
        r.rig.bones[r.rig.bones.length - 1].name === HEAD_UP_BONE &&
        !r.rig.slots.some((sl) => sl.bone === HEAD_UP_BONE) &&
        upOf(above) === undefined &&
        (above.faceAxis.headUpNone ?? '').includes('lies 7.2 px below head') &&
        faceAxisLine(above.faceAxis).includes('no head_up:') &&
        clash?.problems.some((q) => q.code === 'RIG_HEAD_UP_NAME_FREE') === true,
      `head_up ${JSON.stringify(headUp ?? null)} (by hand rotation 126.869898, length 24.8); head ${JSON.stringify(r.rig.bones.find((b) => b.name === 'head'))}; head above the eyes: ${above.faceAxis.headUpNone ?? 'written'}; a config head_up: ${codes(clash)}`,
      "issue #250: the face's frame rides a slotless bone under head, at head's origin, along the eye line + 90 and as long as the eye midpoint lies along it, so head keeps its frame and no key on or under it changes meaning; a head above the eyes has no length toward the crown and is said, not guessed",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function boxLabelOf(b: { x0: number; y0: number; x1: number; y1: number }): string {
  return `${b.x0},${b.y0} ${b.x1 - b.x0}x${b.y1 - b.y0}`;
}
