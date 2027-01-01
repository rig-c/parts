import { explicitFixture } from '../../fixtures/explicitmesh.ts';
import { boundaryDepthSamplers, type BoundaryDepths } from '../../src/boundarydepth.ts';
import { writePng } from '../../src/raster/png.ts';
import { abuttingSurfaceFixture, sleeveSurfaceFixture } from '../../fixtures/turn_surface.ts';
import { compile as compileBoundaryRig } from '@rig-c/core/compile';
import { modelDocument as boundaryModelDocument } from '@rig-c/core/model';
import {
  poseRawAnimation as boundaryAnimation, poseRawSetup as boundarySetup, readModel as readBoundaryModel,
} from '@rig-c/core/core';
import { runTurnUnitPrecedenceChecks } from '../../tools/check_turn_unit_precedence.ts';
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
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { rigOutputTexts, rigStage } from '../../src/build.ts';
import { cutPatch } from '../../src/assemble.ts';
import {
  stretchLine as boundaryStretchLine, DEFAULT_PACK_MODE, packedBuildArgs, readBoneTrack, readFrameSet,
} from '../../src/check.ts';
import { type BoneTrack, type MeshRest, stretchFigures } from '../../src/instruments.ts';
import { BLINK, blinkHoldMisses, framesInside, IDLE_FPS, type MotionKey, TIME_SLACK } from '../../src/motion.ts';
import { type CharacterConfig, type Patch, parseConfig } from '../../src/config.ts';
import { buildDepth25DTurn, type Depth25DTurnOptions, type TurnSpec } from '../../src/turn.ts';
import { PartsError, type Problem } from '../../src/errors.ts';
import { type PartsFile } from '../../src/parts.ts';
import { encodePngBytes, newRaster, type Raster } from '../../src/raster/index.ts';
import {
  block, islandImages, islandParts, lashConfig, lashImages, lashParts, RIG_CANVAS, RIG_EXPECT, rigConfig,
  rigImages, rigParts,
} from '../../fixtures/rig.ts';
import {
  blinkHoldProblems, type MeshAttachment, type RegionAttachment, rigJsonText, type RigOutput,
  turnNeighbourMeshes,
} from '../../src/rig.ts';
import { pyRound } from '../../src/round.ts';
import type { RigSuiteDependencies } from '../../selftest.ts';
import { runContourBodyTurnRigCases, runContourFalloffTurnRigCases, runTurnWindingRigCases } from './rig-contour.ts';
import {
  runOpaquePxRigCases, runStopRigCases, runSkirtInsideRigCases, runClothRigCases, runInheritRigCases,
} from './rig-stops.ts';
import { runAnimationsFromCases, runIdleKeysCases, lashCfg, runBlinkStillCases } from './rig-motion.ts';
import { runExponentCases, runInfluencesCases, runHeatRuleCases } from './rig-weights.ts';
import { runTurnRiderRigCases, runTurnRigCases } from './rig-turn.ts';
import { runConstraintRigCases, runTurnedChainCases } from './rig-constraints.ts';
import { runFaceAxisCases } from './rig-face.ts';

/** The same edit applied without the loader — for the rig stage's own checks on a caller that skipped it. */
function rawRigCfg(edit: (c: Record<string, unknown>) => void): CharacterConfig {
  const c = rigConfig();
  edit(c);
  return c as unknown as CharacterConfig;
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
  {
    const images = lashImages();
    const lash = images.get('lash') as Raster;
    const storage = new Uint8ClampedArray(lash.data.length + 8);
    const data = storage.subarray(4, 4 + lash.data.length);
    data.set(lash.data);
    images.set('lash', { ...lash, data });
    const actual = new Map(buildRig(parseConfig(lashConfig()), lashParts(), images).images);
    const rowsMatch = (name: string, start: number, rows: number): boolean => {
      const image = actual.get(name);
      if (image === undefined || image.width !== lash.width + 8 || image.height !== rows + 8) return false;
      return image.data.every((byte, i) => {
        const pixel = Math.floor(i / 4);
        const x = pixel % image.width - 4;
        const y = Math.floor(pixel / image.width) - 4;
        return byte === (x >= 0 && x < lash.width && y >= 0 && y < rows ? data[((start + y) * lash.width + x) * 4 + i % 4] : 0);
      });
    };
    const lower = rowsMatch('lash.png', 3, 6), upper = rowsMatch('lash_still.png', 0, 3), shifted = rowsMatch('lash.png', 2, 6);
    say('RG1873_STILL_COPIES_EXACT_PADDED_ROWS', lower && upper && !shifted,
      `lower ${lower}, upper ${upper}, shifted lower ${shifted}`,
      'the lash starts at row 17 and splits at 20, leaving three rows above the cut and six below, each with four pixels of padding');
  }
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

  {
    const plants: [string, (cfg: CharacterConfig, parts: PartsFile) => void, string, string][] = [
      ['PARENT', cfg => {
        Object.setPrototypeOf(cfg.bones[0], { parent: 'root' });
        Reflect.deleteProperty(cfg.bones[0], 'parent');
      }, 'CONFIG_FIELD_PRESENT', 'config.bones[0].parent'],
      ['HOLE', cfg => { cfg.bones.length++; }, 'CONFIG_FIELD_PRESENT', 'config.bones[3]'],
      ['POINT', cfg => {
        if ('points' in cfg.bones[1]) Reflect.deleteProperty(cfg.bones[1].points, '1');
      }, 'CONFIG_FIELD_PRESENT', 'config.bones[1].points[1]'],
      ['ORIGIN', cfg => { Reflect.deleteProperty(cfg.bones[0], 'at'); }, 'RIG_BONE_FINITE', 'config.bones[0].at'],
      ['MESH', cfg => { Reflect.set(cfg.meshes, 'cloth', null); }, 'CONFIG_FIELD_TYPE', 'config.meshes.cloth'],
      ['TRACK', cfg => {
        cfg.motion.tracks.push({ bone: 'hem0', prop: 'rotate', amp: 3, period: 4, phase: 0 });
      }, 'CONFIG_BONE_PROPERTY_KEYED_ONCE', 'bone property "hem0.rotate"'],
      ['RANGE', cfg => {
        cfg.bones.push({ name: 'far', parent: 'root', at: [-Number.MAX_VALUE, 20] });
        cfg.bones.push({ name: 'child', parent: 'far', at: [Number.MAX_VALUE, 20] });
      }, 'RIG_BONE_FINITE', 'config.bones[4].at'],
      ['BOX', (_, parts) => { parts.parts[1].x = Number.MAX_VALUE; }, 'PARTS_BOX_INSIDE_RIG', 'part "eye"'],
    ];
    for (const [name, plant, code, object] of plants) {
      const cfg = rigCfg(), parts = rigParts();
      plant(cfg, parts);
      const error = refusals(() => buildRig(cfg, parts, rigImages()));
      say(`RG1843_DIRECT_${name}`, r.rig.bones.some(b => b.name === 'hem0_ctl') &&
        error !== null && error.problems.some(p => p.code === code && p.object === object),
        `${name} -> ${codes(error)}`, 'post-parse edits must fail by name before a rig with invalid geometry or duplicate timelines escapes');
    }
  }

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

  {
    const cfg = rigCfg();
    const follow = { type: 'transform' as const, name: 'track', bones: ['eye'], source: 'body' };
    cfg.constraints = [follow];
    const valid = buildRig(cfg, rigParts(), rigImages());
    const plant = { ...follow };
    Reflect.deleteProperty(plant, 'source');
    Object.setPrototypeOf(plant, { source: follow.source });
    cfg.constraints = [plant];
    const inherited = refusals(() => buildRig(cfg, rigParts(), rigImages()));
    Reflect.deleteProperty(cfg.constraints, '0');
    const sparse = refusals(() => buildRig(cfg, rigParts(), rigImages()));
    say('RG1817_OWN_CONSTRAINT_FIELDS',
      valid.rig.constraints?.[0].source === follow.source &&
      inherited?.problems.some(p => p.code === 'CONFIG_FIELD_PRESENT' && p.object === 'config.constraints[0].source') === true &&
      sparse?.problems.some(p => p.code === 'CONFIG_FIELD_PRESENT' && p.object === 'config.constraints[0]') === true,
      `inherited -> ${codes(inherited)}, hole -> ${codes(sparse)}`,
      'Constraint resolution must see the same own values as the serialized rig.');
  }
  {
    const cfg = parseConfig(explicitFixture().config);
    const mesh = cfg.meshes.cloth;
    if (!('explicit' in mesh) || !mesh.explicit.weights) throw new Error('expected explicit cloth bindings');
    const valid = buildRig(cfg, rigParts(), rigImages());
    Reflect.deleteProperty(mesh.explicit.weights[0], '0');
    const error = refusals(() => buildRig(cfg, rigParts(), rigImages()));
    say('RG1817_DENSE_WEIGHTS', valid.rig.slots.some(s => s.name === 'cloth') &&
      error?.problems.some(p => p.code === 'CONFIG_FIELD_PRESENT' && p.object === 'config.meshes.cloth.explicit.weights[0][0]') === true,
      codes(error), 'A hole must be named before binding reads its bone.');
  }
  const directPlants: Array<[string, (cfg: CharacterConfig) => void, string, string]> = [
    ['EMPTY_NAME', cfg => { cfg.bones.push({ name: '', parent: 'root', at: [1, 2] }); }, 'CONFIG_FIELD_TYPE', 'config.bones[3].name'],
    ['INHERITED_REGION', cfg => { cfg.regions = Object.create(cfg.regions); }, 'RIG_PART_ATTACHED', 'part "eye"'],
    ['IK_BONES', cfg => { Object.assign(cfg, { constraints: [{ type: 'ik', name: 'follow', bones: 'eye', target: 'body' }] }); }, 'CONFIG_FIELD_TYPE', 'config.constraints[0].bones'],
  ];
  for (const [name, plant, code, field] of directPlants) {
    const cfg = rigCfg();
    plant(cfg);
    const error = refusals(() => buildRig(cfg, rigParts(), rigImages()));
    say(`RG1799_DIRECT_${name}`, r.rig.slots.some(s => s.name === 'eye') &&
      error?.problems.some(p => p.code === code && p.object === field) === true,
      `${field} -> ${codes(error)}`, 'a direct call must refuse malformed declarations even after loading');
  }
  for (const [name, suffix] of [['EMPTY', ''], ['NAN', '[0].weight'], ['INFINITE', '[0].x']]) {
    const cfg = parseConfig(explicitFixture().config);
    const mesh = cfg.meshes.cloth;
    if (!('explicit' in mesh) || !mesh.explicit.weights) throw new Error('expected explicit cloth bindings');
    const valid = buildRig(cfg, rigParts(), rigImages());
    const rows = mesh.explicit.weights;
    if (name === 'EMPTY') rows[0] = [];
    else if (name === 'NAN') rows[0][0].weight = NaN;
    else rows[0][0].x = -Infinity;
    const error = refusals(() => buildRig(cfg, rigParts(), rigImages()));
    const field = `config.meshes.cloth.explicit.weights[0]${suffix}`;
    say(`RG1799_DIRECT_WEIGHT_${name}`, valid.rig.slots.some(s => s.name === 'cloth') &&
      error?.problems.some(p => p.code === 'CONFIG_FIELD_TYPE' && p.object === field) === true,
      `${field} -> ${codes(error)}`, 'bindings copied directly into the rig need a nonempty row of finite values');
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
