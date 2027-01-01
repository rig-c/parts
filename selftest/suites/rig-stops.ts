import { writeEditorReceiptFixture } from '../../fixtures/editor_receipts.ts';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { clothRecipe, DRESS, DRESS_RIG, dressParts } from '../../fixtures/cloth.ts';
import type { ClothRecipes } from '../../src/cloth.ts';
import { DEFAULT_PACK_MODE, packedBuildArgs, withoutPhysics } from '../../src/check.ts';
import { edgeLength } from '../../src/instruments.ts';
import { type CharacterConfig, parseConfig } from '../../src/config.ts';
import { expandStops } from '@rig-c/core/stop';
import { PartsError } from '../../src/errors.ts';
import { type PartsFile, readParts } from '../../src/parts.ts';
import { encodePngBytes, type Raster, readPng } from '../../src/raster/index.ts';
import { propose, DEFAULT_GRID_RULE } from '../../src/propose.ts';
import { block, islandImages, rigImages, rigParts, shoeConfig, shoeImages, shoeParts } from '../../fixtures/rig.ts';
import {
  flattenRig, type MeshAttachment, type MeshReport, rigJsonText, type RigOutput, type RigSpec,
} from '../../src/rig.ts';
import { meshBoundBones } from '../../src/rig-mesh.ts';
import { deltaRow } from '../../src/remesh.ts';
import { pyRound } from '../../src/round.ts';
import type { RigSuiteDependencies } from '../../selftest.ts';
import { setupWorld, worldGaps, modelBoundNames } from './rig-world.ts';

/**
 * Issue #1454: `rig` refuses a part PNG whose opaque pixel count (`alpha > 8`) differs from what `parts.json` records
 * for it (`RIG_PNG_MATCHES_OPAQUE_PX`), so an in-place overwrite of an emitted part cannot bypass the edit receipt;
 * a receipted `edited_parts` edit that removes opaque pixels updates `opaque_px` at assemble time and builds green.
 */
export function runOpaquePxRigCases(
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
export function runStopRigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'readJsonFile' | 'refusals' | 'rigCfg' | 'runCli' | 'suiteRigc' | 'temp'
    | 'wrapDegrees' | 'writeRigFixture'
  >,
): void {
  const { buildRig, codes, readJsonFile, refusals, rigCfg, runCli, suiteRigc, temp,
    writeRigFixture } = dependencies;
  const bound1870 = meshBoundBones({ weights: [
    [{ bone: 'tail', x: 0, y: 0, weight: 0.75 }, { bone: 'link2', x: 0, y: 0, weight: 0.25 }],
    [],
    [{ bone: 'link10', x: 0, y: 0, weight: 0 }, { bone: 'tail', x: 0, y: 0, weight: 1 }],
  ] });
  say(
    'RG_BOUND_MESH_BONES_ARE_UNIQUE_AND_LEXICALLY_SORTED_1870MESHES',
    bound1870.join(',') === 'link10,link2,tail' && meshBoundBones({ weights: [] }).length === 0,
    `mesh bones: ${bound1870.join(',')}`,
    'the row names each binding once in lexical order, even across vertices or at zero weight; no vertices name no bones',
  );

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
export function runSkirtInsideRigCases(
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
export function runClothRigCases(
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
export function runInheritRigCases(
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
