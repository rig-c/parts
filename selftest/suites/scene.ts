import { readSceneAnimations, readSceneCamera } from '../../src/sceneclips.ts';
import { BOUNDARY_COLOUR_LINE, UNDECLARED_BOUNDARY_COLOUR_REASON } from '../../src/boundarycolour.ts';
import { BEHIND_SEAM_LINE, UNDECLARED_BEHIND_SEAM_REASON } from '../../src/behindseams.ts';
import { counter, section } from '../support.ts';
import { UNDECLARED_SETUP_PAINTING_REASON } from '../../src/setuppainting.ts';
import { composePublicExample } from '../../tools/regenerate_examples.ts';
import { COMPOSE_RUN_FILE, type ComposeRun } from '../../src/runstamp.ts';
import fs, { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { checkStage } from '../../src/build.ts';
import { COMPOSE_SEAMS_REQUEST } from '../../src/compose-seams.ts';
import {
  barsNotMet, DEFAULT_PACK_MODE, findRigc, GATE_PROFILE, MOTION_SEAM_LINE, motionSeamLine,
  packedBuildArgs, PACK_PAGE_SIZE, type RigcRunner, rigcRunnerAt,
} from '../../src/check.ts';
import { writeRequirements } from '../../fixtures/reqrig.ts';
import { type MotionSpec } from '../../src/motion.ts';
import { parseConfig } from '../../src/config.ts';
import { failLine as printedFailLine, PartsError, type Problem, problemLine } from '../../src/errors.ts';
import { serializeParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster } from '../../src/raster/index.ts';
import { constraintConfig, rigImages, rigParts } from '../../fixtures/rig.ts';
import { type MeshAttachment, type RegionAttachment, rigJsonText, type RigSpec } from '../../src/rig.ts';
import { readEditorReceipts } from '../../src/editreceipt.ts';
import {
  type ComposedScene, checkBarsFailed, composeFromFiles, composeScene, loadScene, composeStage, readCharacterBuild, PLATE, PLATE_IMAGE,
  SCENE_REPORT_FILE, SCENE_SPEC, scaledConstraint, scaledStop, unprefixedNames,
} from '../../src/scene.ts';
import { compareSceneBytes } from '../../scripts/scene_parity.ts';
import {
  sceneCharacterRig, sceneFoldProducerFixture, sceneOutputFiles, sceneText, sceneTurnFixture, writeFlatPlate,
  writeSceneBuild, writeSceneProducerInput, writeTurnSceneBuild,
} from '../../fixtures/scene.ts';
import type { SceneSuiteDependencies } from '../../selftest.ts';
import { REFUSAL_FILE, readComposeRefusal, composeFail } from './scene-support.ts';
import { runSceneAddressControls, runSceneOwnershipControls } from './scene-ownership.ts';
import { runCanvasClipSceneControls } from './scene-canvas.ts';
import { runPlacementPivotSceneControls, runSceneSharedRootControl } from './scene-placement.ts';
import { runSceneRepeatControls } from './scene-repeat.ts';
import { runSceneWindControls } from './scene-wind.ts';
import { runClipStretchSceneControls } from './scene-stretch.ts';
import { runSceneCameraControls } from './scene-camera.ts';
import { runSceneReceiptControls } from './scene-receipts.ts';
import { runSceneDialControls } from './scene-dial.ts';
import { runSceneClipControls } from './scene-clips.ts';
import { runScenePlateControls } from './scene-plates.ts';
import { runScenePhysicsControls } from './scene-physics.ts';
import { runSceneManifestControls } from './scene-manifest.ts';

export {
  runSceneAddressControls, runSceneOwnershipControls, runPlacementPivotSceneControls,
  runSceneRepeatControls, runSceneSharedRootControl,
};

export function runSceneSuite(deps: SceneSuiteDependencies): number {
  const {
    ROOT, buildRig, checkBarIs, checkBarOutcomes, codes, compiledSlots, entries, failLine, firstLineDiff,
    lastLines, readJsonAt, readJsonFile, refusals, runCli, sceneBarLines, sceneUnrenamed,
    spawnRigc, suiteRigc, temp,
  } = deps;
  section('scene: finished builds composed into one rig, a plate and a declared order (issue #74)');
  const { say, bad } = counter();
  {
    const clip = { duration: 1, tracks: [{ bone: 'x', property: 'rotate', keys: [{ t: 0, v: [1] }] }] };
    const camera = { backdrop: 'plate', tracks: { x: [{ t: 0, pan: [0, 0], zoom: 1 }] } };
    const cases: Array<[string, () => unknown]> = [
      ['scene.animations', () => readSceneAnimations(Object.create({ x: clip }), 'scene')],
      ['scene.animations["x"]', () => readSceneAnimations({ x: Object.create(clip) }, 'scene')],
      ['scene.camera', () => readSceneCamera(Object.create(camera))],
    ];
    const missed = cases.filter(([field, run]) => {
      try { run(); return true; }
      catch (err) { return !(err instanceof PartsError && err.problems.some(p => p.code === 'SCENE_FIELD_TYPE' && p.object === field)); }
    });
    say('SC1813_CLIPS_AND_CAMERAS_REQUIRE_OWN_FIELDS',
      readSceneAnimations({ x: clip }, 'scene').x.duration === 1 && readSceneCamera(camera).tracks.x.length === 1 && missed.length === 0,
      `missed fields: ${missed.map(([field]) => field).join(', ')}`, 'Inherited takes must neither disappear nor supply required fields.');
  }
  const dir = temp('scene');
  try {
    const plain = writeSceneBuild(join(dir, 'plain'), 'plain');
    writeSceneBuild(join(dir, 'reach'), 'reach');
    writeFlatPlate(join(dir, 'plate.png'), 100, 60, [96, 112, 128]);
    writeFlatPlate(join(dir, 'plate-short.png'), 100, 59, [96, 112, 128]);
    let n = 0;
    const scene = (body: Record<string, unknown>): string => {
      const p = join(dir, `scene-${n++}.json`);
      writeFileSync(p, sceneText(body));
      return p;
    };
    {
      const direct = loadScene(scene({
        canvas: { width: 100, height: 60 },
        characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }],
        order: ['plain'],
      }));
      const build = readCharacterBuild(direct.characters[0], []);
      const run = (over: Partial<typeof direct>) => composeScene({ ...direct, ...over }, [build], null, []);
      const sparse = [...direct.order];
      sparse.length++;
      const cases: Array<[Partial<typeof direct>, string, string]> = [
        [{ canvas: Object.create(direct.canvas) }, 'SCENE_FIELD_PRESENT', 'scene.canvas.width'],
        [{ order: sparse }, 'SCENE_FIELD_TYPE', 'scene.order[1]'],
        // A too-small canvas already fails containment before the extent check.
        [{ canvas: { ...direct.canvas, width: 1.5 } }, 'SCENE_CHARACTER_INSIDE_CANVAS', 'scene.characters[0] "plain"'],
      ];
      for (const width of [NaN, Infinity, 100.5, '100' as unknown as number]) {
        cases.push([{ canvas: { ...direct.canvas, width } }, 'SCENE_FIELD_TYPE', 'scene.canvas.width']);
      }
      const missed = cases.filter(([over, code, object]) =>
        !refusals(() => run(over))?.problems.some(p => p.code === code && p.object === object));
      say('SC1823_DIRECT_CANVAS_AND_ORDER', build !== null && run({}).rig.skeleton.width === 100 && missed.length === 0,
        `${missed.length} missed of ${cases.length}: ${missed.map(([, code, field]) => code + " " + field).join(", ")}`, 'The stage needs explicit dimensions and the order walk needs an entry at every index.');
      const namedRefusal = (err: PartsError | null, code: string, object: string): boolean =>
        err?.problems.some(p => p.code === code && p.object === object) === true;
      const char = direct.characters[0];
      const sparseOffset = [, 20] as unknown as typeof char.offset;
      const inheritedOffset = Object.setPrototypeOf([, 20],
        Object.assign(Object.create(Array.prototype), { 0: 0 })) as typeof char.offset;
      const malformed: Array<[Partial<typeof direct>, string]> = [
        [{ characters: new Array<typeof char>(1) }, 'scene.characters[0]'],
        [{ characters: [{ ...char, offset: sparseOffset }] }, 'scene.characters[0].offset'],
        [{ characters: [{ ...char, offset: inheritedOffset }] }, 'scene.characters[0].offset'],
        [{ characters: [{ ...char, offset: [NaN, 20] }] }, 'scene.characters[0].offset'],
        [{ characters: [{ ...char, scale: NaN }] }, 'scene.characters[0].scale'],
      ];
      const shapeMisses = malformed.filter(([over, at]) => !namedRefusal(refusals(() => run(over)), 'SCENE_FIELD_TYPE', at));
      const placed = build === null ? null : run({ characters: [{ ...char, offset: [0, 20], scale: 0.75 }] });
      say('SC1884A_CHARACTER_COORDINATES_REQUIRE_OWN_FINITE_VALUES',
        placed?.report.characters[0]?.scale === 0.75 && placed.report.characters[0].offset[1] === 20 && shapeMisses.length === 0,
        `missed fields: ${shapeMisses.map(([, at]) => at).join(', ')}`,
        'placements require own finite coordinates and scale');

      const sparseBuilds = new Array<typeof build>(1);
      const absentBuild = refusals(() => composeScene(direct, sparseBuilds, null, []));
      const readFinding: Problem = { code: 'SCENE_BUILD_PRESENT', object: 'fixture build', detail: 'failed to read' };
      const readFailure = refusals(() => composeScene(direct, [null], null, [readFinding]));
      say('SC1884B_MISSING_DIRECT_BUILD_PRESERVES_READER_FINDINGS',
        build !== null && run({}).report.characters[0]?.id === 'plain' &&
          namedRefusal(absentBuild, 'SCENE_BUILD_PRESENT', 'scene.characters[0]') &&
          readFailure?.problems.length === 1 && readFailure.problems[0] === readFinding,
        `missing: ${codes(absentBuild)}; reader: ${codes(readFailure)}`,
        'missing build slots must not mask existing reader errors');

      const glass = { name: 'glass', image: 'glass.png', imagePath: join(dir, 'glass.png'), provenance: 'generated', note: null, at: [-2, 4] } as const;
      const layer = { ...glass, at: [...glass.at] as [number, number] };
      const pixels = { bytes: encodePngBytes(newRaster(4, 3)), width: 4, height: 3 };
      const withLayer = (plates: typeof layer[], image: typeof pixels | null) =>
        composeScene({ ...direct, plates, order: ['glass', 'plain'] }, [build], null, [], undefined, null, [image]);
      const legacy = { ...direct, plate: glass };
      const legacyPixels = { bytes: new Uint8Array(readFileSync(join(dir, 'plate.png'))), width: 100, height: 60 };
      const goodLayer = build === null ? null : withLayer([layer], pixels);
      const goodLegacy = build === null ? null : composeScene(legacy, [build], legacyPixels, []);
      const plateCases: Array<[() => unknown, string, string]> = [
        [() => withLayer(new Array<typeof layer>(1), pixels), 'SCENE_FIELD_TYPE', 'scene.plates[0]'],
        [() => withLayer([{ ...layer, at: sparseOffset }], pixels), 'SCENE_PLATE_AT', 'scene.plates[0] ("glass").at'],
        [() => withLayer([{ ...layer, at: inheritedOffset }], pixels), 'SCENE_PLATE_AT', 'scene.plates[0] ("glass").at'],
        [() => withLayer([layer], { ...pixels, bytes: Uint8Array.of(0) }), 'SCENE_PLATE_PRESENT', 'scene.plates[0] ("glass").image'],
        [() => composeScene(legacy, [build], null, []), 'SCENE_PLATE_PRESENT', 'scene.plate.image (glass.png)'],
      ];
      const plateMisses = plateCases.filter(([call, code, at]) => !namedRefusal(refusals(call), code, at));
      say('SC1884C_PLATES_REQUIRE_OWN_COORDINATES_AND_DECODED_IMAGES',
        goodLayer?.report.plates?.[0]?.at[0] === -2 && goodLayer.rig.slots[0]?.name === 'glass' &&
          goodLegacy?.report.plate?.bone === PLATE && plateMisses.length === 0,
        `missed fields: ${plateMisses.map(([, code, at]) => `${code} ${at}`).join(', ')}`,
        'plate coordinates and bytes must be valid before composition');
    }
    const two = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
      canvas: { width: 100, height: 60 },
      plate: { image: 'plate.png', provenance: 'generated' },
      characters: [
        { id: 'plain', build: 'plain', offset: [0, 20] },
        { id: 'reach', build: 'reach', offset: [50, 10] },
      ],
      order: ['plain', 'reach'],
      ...over,
    });
    const compose = (body: Record<string, unknown>, req?: string): { ok: ReturnType<typeof composeFromFiles> | null; err: PartsError | null } => {
      let ok: ReturnType<typeof composeFromFiles> | null = null;
      const err = refusals(() => {
        ok = composeFromFiles(scene(body), req);
      });
      return { ok, err };
    };
    const has = (err: PartsError | null, code: string, text = ''): boolean => err !== null && err.problems.some((p) => p.code === code && problemLine(p).includes(text));
    {
      const raw = {
        canvas: { width: 100, height: 60 },
        characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }],
        order: ['plain'],
      };
      const direct = loadScene(scene(raw));
      const build = readCharacterBuild(direct.characters[0], []);
      if (build === null) throw new Error('expected the plain scene build fixture');
      const name = 'toString';
      const [slot, attachments] = Object.entries(build.rig.skins.default)[0];
      const attachment = Object.values(attachments)[0];
      const idle = {
        ...build.motion.animations.idle,
        tracks: [{ group: name, property: 'rotate', keys: [{ t: 0, v: [0] }] }],
        deform: [{ slot, attachment: name, keys: [{ t: 0, vertices: [0, 0] }] }],
      };
      const rig: RigSpec = { ...build.rig, constraints: [{ type: 'slider', name: 'slider', animation: name }] };
      const red = refusals(() => composeScene(direct, [{
        ...build, rig, motion: { ...build.motion, groups: {}, animations: { idle } },
      }], null, []));
      const declaredRig = {
        ...rig, skins: { default: { ...rig.skins.default, [slot]: { ...attachments, [name]: attachment } } },
      };
      const side = { ...build.motion.animations.idle };
      const animations = { idle, [name]: side };
      const green = composeScene(direct, [{
        ...build, rig: declaredRig,
        motion: { ...build.motion, groups: { ...build.motion.groups, [name]: ['eye'] }, animations },
      }], null, []);
      const prefix = `plain:${name}`;
      say('SC1884D_SOURCE_NAMES_REQUIRE_OWN_DECLARATIONS',
        ['animations.idle.tracks[0].group', 'animations.idle.deform[0].attachment', 'constraints[0].animation']
          .every(field => has(red, 'SCENE_NAME_RESOLVES', field + ' — names "toString"')) &&
          green.motion.animations.idle.tracks[0]?.group === prefix &&
          green.rig.constraints?.[0].animation === prefix &&
          Object.hasOwn(green.rig.skins.default[`plain:${slot}`], prefix),
        codes(red),
        'only explicitly declared motion and rig names resolve');
    }

    runSceneCameraControls({ scene, two, dir, say }, deps);
    runSceneReceiptControls({ scene, two, has, dir, say }, deps);
    runSceneDialControls({ scene, dir, say }, deps);

    // Scene animation controls (#1346): names allocated after the live SC01..SC75 scan.
    const legacyOut = join(dir, 'clips-legacy-parity');
    runSceneClipControls({ scene, two, compose, has, dir, legacyOut, say }, deps);
    runScenePlateControls({ scene, two, compose, has, dir, say }, deps);

    // Receipt checks use the public generated scene fixture, never artwork.
    const plateSha = createHash('sha256').update(readFileSync(join(dir, 'plate.png'))).digest('hex');
    const receipt = { file: 'plate.png', sha256: plateSha, from_sha256: '0'.repeat(64), editor: 'image editor' };
    const receipted = (ledger: unknown): Record<string, unknown> => two({ plate: { image: 'plate.png', provenance: 'generated', editor_receipts: ledger } });
    const missingOut = join(dir, 'receipt-missing');
    const missingReceipt = runCli(['compose', '--scene', scene(receipted({ required: true, receipts: [] })), '--out', missingOut]);
    say('SC47_A_REQUIRED_PLATE_RECEIPT_IS_REFUSED_BEFORE_WRITING',
      missingReceipt.status === 1 && missingReceipt.out.includes('SCENE_EDITOR_RECEIPT_MISSING') && missingReceipt.out.includes('scene.plate.image') && missingReceipt.out.includes('scene.plate.editor_receipts.required') && isDeepStrictEqual(entries(missingOut), [REFUSAL_FILE]),
      `exit ${missingReceipt.status}; missing named ${missingReceipt.out.includes('SCENE_EDITOR_RECEIPT_MISSING')}; output exists ${existsSync(missingOut)}`,
      'issue #966: required is opt-in, and a missing plate receipt must refuse before any output');
    const wrongOut = join(dir, 'receipt-wrong');
    const wrong = runCli(['compose', '--scene', scene(receipted({ receipts: [{ ...receipt, sha256: '1'.repeat(64) }] })), '--out', wrongOut]);
    say('SC48_A_PLATE_RECEIPT_HASH_MISMATCH_IS_REFUSED_WITHOUT_REQUIRED',
      wrong.status === 1 && wrong.out.includes('SCENE_EDITOR_RECEIPT_SHA256') && wrong.out.includes(plateSha) && wrong.out.includes('1'.repeat(64)) && isDeepStrictEqual(entries(wrongOut), [REFUSAL_FILE]),
      `exit ${wrong.status}; mismatch named ${wrong.out.includes('SCENE_EDITOR_RECEIPT_SHA256')}; output exists ${existsSync(wrongOut)}`,
      'issue #966: a declared receipt is verified even without required');
    const matching = compose(receipted({ required: true, receipts: [receipt] }));
    const undeclared = compose(two());
    // Compare the legacy composition payload; each input has its own path and raw-byte binding.
    const compositionPayload = (value: ReturnType<typeof composeFromFiles> | null): ComposedScene | null => {
      if (value === null) return null;
      const { runRecord: _runRecord, ...payload } = value;
      return { ...payload, report: { ...payload.report, scene: undeclared.ok?.report.scene ?? payload.report.scene } };
    };
    const receiptBytesEqual = rigJsonText(compositionPayload(matching.ok)) === rigJsonText(compositionPayload(undeclared.ok));
    const bindsSceneBytes = (binding: ComposeRun['scene']): boolean =>
      binding.sha256 === createHash('sha256').update(readFileSync(binding.path)).digest('hex');
    const matchingRecord = matching.ok?.runRecord, undeclaredRecord = undeclared.ok?.runRecord;
    const distinctSceneBinding = matchingRecord !== undefined && undeclaredRecord !== undefined &&
      matchingRecord.scene.path === matching.ok?.report.scene && undeclaredRecord.scene.path === undeclared.ok?.report.scene &&
      matchingRecord.scene.path !== undeclaredRecord.scene.path && matchingRecord.scene.sha256 !== undeclaredRecord.scene.sha256 &&
      bindsSceneBytes(matchingRecord.scene) && bindsSceneBytes(undeclaredRecord.scene) &&
      !bindsSceneBytes({ ...matchingRecord.scene, sha256: undeclaredRecord.scene.sha256 }) &&
      rigJsonText({ ...matchingRecord, scene: undeclaredRecord.scene }) === rigJsonText(undeclaredRecord);
    say('SC49_A_MATCHING_RECEIPT_PRESERVES_THE_UNDECLARED_COMPOSITION',
      matching.err === null && matching.ok !== null && undeclared.err === null && undeclared.ok !== null && receiptBytesEqual && distinctSceneBinding,
      `matching ${codes(matching.err)}; omitted ${codes(undeclared.err)}; legacy composed bytes equal ${receiptBytesEqual}; distinct exact scene binding ${distinctSceneBinding}`,
      'issue #966/#1348: receipt metadata preserves the legacy composition, while each distinct scene input binds its own exact path and bytes; swapping its hash is a planted miss');
    const malformedReceipts = [null, { receipts: [{ ...receipt, from_sha256: plateSha }] }, { required: 'true', receipts: [] }, { receipts: [{ ...receipt, editor: '' }] }, { receipts: [receipt, receipt] }, { receipts: [{ ...receipt, sha256: 'bad' }] }].map((ledger) => compose(receipted(ledger)));
    say('SC50_MALFORMED_PLATE_RECEIPTS_USE_THE_SHARED_SHAPE_CHECKER',
      malformedReceipts.every((r) => has(r.err, 'SCENE_EDITOR_RECEIPT', 'scene.plate.editor_receipts')),
      `${malformedReceipts.filter((r) => has(r.err, 'SCENE_EDITOR_RECEIPT')).length}/${malformedReceipts.length} malformed ledgers refused`,
      'issue #966: shape, hashes, changed source, nonempty editor and unique files follow the assemble reader');
    const absentReceipt = compose(receipted({ receipts: [{ ...receipt, file: 'absent.png' }] }));
    const wrongRequired = compose(receipted({ required: true, receipts: [{ ...receipt, sha256: '1'.repeat(64) }] }));
    say('SC51_ABSENT_RECEIPT_FILES_AND_REQUIRED_HASH_MISSES_ARE_NAMED',
      has(absentReceipt.err, 'SCENE_EDITOR_RECEIPT_FILE', 'absent.png') && has(wrongRequired.err, 'SCENE_EDITOR_RECEIPT_SHA256', plateSha) && has(wrongRequired.err, 'SCENE_EDITOR_RECEIPT_MISSING', plateSha),
      `absent ${codes(absentReceipt.err)}; required mismatch ${codes(wrongRequired.err)}`,
      'issue #966: verified receipts match by content, with all problems collected');

    const absentPath = join(dir, 'absent.png');
    const sceneFileProblem = absentReceipt.err?.problems.find((p) => p.code === 'SCENE_EDITOR_RECEIPT_FILE');
    const assembleFileProblem = readEditorReceipts({ receipts: [{ ...receipt, file: 'absent.png' }] }, join(dir, 'config.json')).problems;
    const expectedFileProblem = (code: string, location: string, owner: string): Problem => ({
      code,
      object: `${location}.receipts[0] (file "absent.png")`,
      detail: `names ${absentPath}, which is no such file; the edited image, its path relative to the ${owner}'s directory, is required`,
    });
    say('SC52_MISSING_RECEIPT_FILE_MESSAGES_NAME_THE_SCENE_OR_CONFIG_DIRECTORY_EXACTLY',
      JSON.stringify(sceneFileProblem) === JSON.stringify(expectedFileProblem('SCENE_EDITOR_RECEIPT_FILE', 'scene.plate.editor_receipts', 'scene file')) &&
        JSON.stringify(assembleFileProblem) === JSON.stringify([expectedFileProblem('ASSEMBLE_EDITOR_RECEIPT_FILE', 'config.assemble.editor_receipts', 'config')]),
      `scene directory named ${sceneFileProblem?.detail.includes("scene file's directory")}; assemble default text unchanged ${JSON.stringify(assembleFileProblem) === JSON.stringify([expectedFileProblem('ASSEMBLE_EDITOR_RECEIPT_FILE', 'config.assemble.editor_receipts', 'config')])}`,
      'issue #966: missing files name their declaring input directory, and the assemble diagnostic remains byte-identical');

    // ---- the file ---------------------------------------------------------
    const good = compose(two());
    const shape = compose({ ...two(), spec: 'spine-parts-scene/0', canvas: { width: 0, height: 60 }, plate: { image: 'plate.png', provenance: 'painted' }, characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'reach', build: 'reach' }], order: 'plain', z: 1 });
    const shapeCodes = ['SCENE_SPEC', 'SCENE_FIELD_TYPE', 'SCENE_PLATE_PROVENANCE', 'SCENE_FIELD_PRESENT', 'SCENE_KEY_KNOWN'];
    say(
      'SC01_A_WELL_FORMED_SCENE_COMPOSES_AND_EVERY_SHAPE_FAULT_IS_NAMED_IN_ONE_REFUSAL',
      good.err === null && good.ok !== null && shape.err !== null && shapeCodes.every((c) => has(shape.err, c)) && has(shape.err, 'SCENE_FIELD_TYPE', 'scene.canvas.width') && has(shape.err, 'SCENE_FIELD_TYPE', 'scene.order') && has(shape.err, 'SCENE_FIELD_PRESENT', 'scene.characters[1].offset'),
      `the two-character scene: ${good.err === null ? 'composes' : codes(good.err)}; planted spec, canvas.width 0, provenance "painted", an offset left out, order a string and a key "z" -> ${shape.err?.problems.length ?? 0} problem(s) in one refusal: ${codes(shape.err)}`,
      "readers collect every problem and throw once: an agent that wrote six faults reads six lines from one run; an offset is never assumed (0, 0) when it is left out",
    );
    const ids = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'plain', build: 'reach', offset: [50, 10] }, { id: '', build: 'reach', offset: [0, 0] }, { id: 'a:b', build: 'reach', offset: [0, 0] }, { id: 'a/b', build: 'reach', offset: [0, 0] }] }));
    say(
      'SC02_AN_ID_REPEATED_EMPTY_OR_HOLDING_A_COLON_IS_REFUSED_BY_NAME',
      has(ids.err, 'SCENE_ID_UNIQUE', 'characters[1].id') && has(ids.err, 'SCENE_ID_FORM', 'characters[2].id') && has(ids.err, 'SCENE_ID_FORM', '"a:b" holds ":"') && has(ids.err, 'SCENE_ID_FORM', '"a/b" begins every image file'),
      codes(ids.err),
      "issue #74 §2: the id is the prefix that keeps a name to one character; repeated it names two, empty it names none, and with a colon \"a:b:x\" splits two ways; a \"/\" would put its images in a folder, where rigc keeps only the basename",
    );

    // ---- the builds ---------------------------------------------------------
    writeSceneBuild(join(dir, 'red'), 'reach', { pass: false });
    writeSceneBuild(join(dir, 'unchecked'), 'reach', { noCheck: true });
    const notGreen = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'red', build: 'red', offset: [50, 10] }, { id: 'unchecked', build: 'unchecked', offset: [50, 10] }, { id: 'gone', build: 'no-such-build', offset: [50, 10] }], order: ['plain', 'red', 'unchecked', 'gone'] }));
    say(
      'SC03_A_BUILD_WITHOUT_ITS_OWN_GREEN_CHECK_OR_ITS_FILES_IS_REFUSED',
      has(notGreen.err, 'SCENE_BUILD_GREEN', 'character "red"') && has(notGreen.err, 'SCENE_BUILD_PRESENT', 'unchecked/check/check.json') && has(notGreen.err, 'SCENE_BUILD_PRESENT', 'character "gone"') && !has(notGreen.err, 'SCENE_BUILD_GREEN', 'character "plain"'),
      codes(notGreen.err),
      "issue #74 §1: compose binds characters that already ran the single-character path to green; a list of PNGs, or a build whose own check failed, is not evidence that one did",
    );
    writeSceneBuild(join(dir, 'quarter'), 'reach', { rigScale: 0.25 });
    const scales = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'reach', build: 'quarter', offset: [50, 10] }] }));
    say(
      'SC04_CHARACTERS_BUILT_AT_DIFFERENT_RIG_SCALES_ARE_REFUSED_NAMING_EACH',
      has(scales.err, 'SCENE_RIG_SCALE_AGREES', '"plain" 0.5, "reach" 0.25') && scales.err?.problems.length === 1,
      codes(scales.err) + ` — ${scales.err?.problems[0]?.detail.slice(0, 120) ?? ''}`,
      "an offset is canvas px and a character's rig px are canvas px at scale 1, so a second scale would be a scaling nobody declared; scaling a character in composition is not offered",
    );
    // The fixture's parts span rig [10, 10] to [26, 28] (fixtures/rig.ts). At offset [74, 32] that is [84, 42, 100, 60] on the 100x60 canvas: on its edge.
    const edge = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [74, 32] }, { id: 'reach', build: 'reach', offset: [-10, 10] }] }));
    const off = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [75, 32] }, { id: 'reach', build: 'reach', offset: [-11, 10] }] }));
    say(
      'SC05_A_CHARACTER_WHOSE_PLACED_PARTS_LEAVE_THE_CANVAS_IS_REFUSED_AND_ONE_ON_ITS_EDGE_IS_NOT',
      edge.err === null && has(off.err, 'SCENE_CHARACTER_INSIDE_CANVAS', '[85, 42, 101, 60]') && has(off.err, 'SCENE_CHARACTER_INSIDE_CANVAS', '[-1, 20, 15, 38]'),
      `parts at [84, 42, 100, 60] and [0, 20, 16, 38]: ${edge.err === null ? 'composes' : codes(edge.err)}; one px further each way -> ${codes(off.err)}`,
      "issue #74 §2: the bounds are the union of the character's part boxes, placed — computed by hand from fixtures/rig.ts — and x1, y1 exclusive, so a box ending on the canvas edge is inside",
    );
    runCanvasClipSceneControls(dir, legacyOut, say, deps);
    runPlacementPivotSceneControls(join(dir, 'placement-pivot'), say, deps);
    runSceneAddressControls(join(dir, 'scene-addresses'), say);
    runSceneOwnershipControls(join(dir, 'scene-ownership'), say, deps);
    runSceneSharedRootControl(join(dir, 'shared-root'), say, deps);
    runSceneRepeatControls(join(dir, 'idle-repeat'), say, deps);
    runClipStretchSceneControls(join(dir, 'clip-stretch'), say, deps);
    runSceneWindControls(join(dir, 'scene-wind'), say, deps);

    // ---- the order -----------------------------------------------------------
    const unresolved = compose(two({ order: ['plain', 'reach', 'ghost', 'plain:nose', 'ghost:cloth'] }));
    say(
      'SC06_AN_ORDER_ENTRY_NAMING_NO_CHARACTER_OR_NO_SLOT_IS_REFUSED',
      has(unresolved.err, 'SCENE_ORDER_RESOLVES', 'scene.order[2]') && has(unresolved.err, 'SCENE_ORDER_RESOLVES', 'has no slot "nose"') && has(unresolved.err, 'SCENE_ORDER_RESOLVES', 'id "ghost" names no character') && unresolved.err?.problems.length === 3,
      codes(unresolved.err),
      'everything resolves by name, and a miss is refused by name: an order entry is a character id or "<id>:<slot>", and either must exist',
    );
    const twiceId = compose(two({ order: ['plain', 'plain', 'reach'] }));
    const twiceSlot = compose(two({ order: ['plain:eye', 'plain:eye', 'plain', 'reach'] }));
    const missing = compose(two({ order: ['plain'] }));
    const allNamed = compose(two({ order: ['plain:cloth', 'plain:eye', 'reach'] }));
    const front = compose(two({ order: ['plain:eye', 'reach', 'plain'] }));
    const frontSlots = front.ok === null ? [] : (front.ok as ComposedScene).rig.slots.map((s) => s.name);
    say(
      'SC07_A_SLOT_NAMED_TWICE_OR_NEVER_IS_REFUSED_AND_AN_ID_DRAWS_ONLY_ITS_SLOTS_NOT_NAMED_ELSEWHERE',
      has(twiceId.err, 'SCENE_ORDER_ONCE', 'character "plain" again') &&
        has(twiceSlot.err, 'SCENE_ORDER_ONCE', 'slot "plain:eye" again') &&
        has(missing.err, 'SCENE_ORDER_COMPLETE', '"reach:cloth", "reach:eye"') &&
        allNamed.err === null &&
        frontSlots.join(',') === 'plate,plain:eye,reach:cloth,reach:eye,plain:cloth',
      `id twice -> ${codes(twiceId.err)}; slot twice -> ${codes(twiceSlot.err)}; reach never -> ${codes(missing.err)}; plain's two slots named and no "plain" -> ${allNamed.err === null ? 'composes' : codes(allNamed.err)}; ["plain:eye", "reach", "plain"] -> ${frontSlots.join(', ')}`,
      'issue #74 §1: every slot of every character is drawn exactly once, named explicitly or through its id; an id draws its remaining slots in its own order, which is what makes ["a", "b:arm_l", "b"] mean what it says',
    );

    // ---- names across characters -----------------------------------------------
    writeSceneBuild(join(dir, 'grabber'), 'plain', { rig: (r) => (r.constraints = [{ type: 'ik', name: 'grab', bones: ['hem0', 'hem1'], target: 'tgt' }, { type: 'transform', name: 'lost', bones: ['body'], source: 'nobody' }]) });
    const cross = compose(two({ characters: [{ id: 'plain', build: 'grabber', offset: [0, 20] }, { id: 'reach', build: 'reach', offset: [50, 10] }] }));
    say(
      'SC08_A_CONSTRAINT_NAMING_ANOTHER_CHARACTERS_BONE_WITHOUT_ITS_PREFIX_IS_REFUSED',
      has(cross.err, 'SCENE_NAME_PREFIXED', '"reach:tgt"') && has(cross.err, 'SCENE_NAME_RESOLVES', 'names the bone "nobody"') && good.err === null,
      `a build of "plain" whose ik follows "tgt" (only "reach" declares one) and whose transform reads "nobody" -> ${codes(cross.err)}; ${cross.err?.problems.find((p) => p.code === 'SCENE_NAME_PREFIXED')?.detail.slice(0, 140) ?? ''}`,
      "issue #74 §2: nothing resolves across characters without its prefix — prefixing a bare cross reference with its own character's id would turn it into a reference to a bone that character does not have, or worse, one it has under the same name",
    );
    const reqBare = join(dir, 'req-bare.json');
    const reqPrefixed = join(dir, 'req-prefixed.json');
    writeRequirements(reqBare, { requirements: [{ name: 'SWAY', kind: 'range', animation: 'idle', bone: 'body', lo_degrees: -1, hi_degrees: 1 }] });
    writeRequirements(reqPrefixed, { requirements: [{ name: 'SWAY', kind: 'range', animation: 'idle', bone: 'plain:body', lo_degrees: -1, hi_degrees: 1 }, { name: 'REACH', kind: 'follow', animation: 'idle', constraint: 'reach:reach', constraint_type: 'ik', bone: 'reach:hem0', property: 'rotate', fraction: 1, tolerance: 1, least_drive: 1 }] });
    const reqB = compose(two(), reqBare);
    const reqP = compose(two(), reqPrefixed);
    say(
      'SC09_A_REQUIREMENT_NAMING_A_BONE_WITHOUT_ITS_PREFIX_IS_REFUSED_AND_THE_PREFIXED_ONE_IS_NOT',
      has(reqB.err, 'SCENE_NAME_PREFIXED', '"plain:body" or "reach:body"') && reqP.err === null,
      `range on "body" -> ${codes(reqB.err)}; on "plain:body", and a follow of "reach:reach" on "reach:hem0" -> ${reqP.err === null ? 'composes' : codes(reqP.err)}`,
      'issue #74 §3: --requirements can name a:bone and b:bone (#93); a bare name both characters hold could mean either, so it is refused naming both rather than resolved to one',
    );
    const shortPlate = compose(two({ plate: { image: 'plate-short.png', provenance: 'generated' } }));
    const noPlate = compose(two({ plate: { image: 'nowhere.png', provenance: 'unknown' } }));
    say(
      'SC10_A_PLATE_NOT_THE_CANVAS_SIZE_OR_NOT_ON_DISK_IS_REFUSED',
      has(shortPlate.err, 'SCENE_PLATE_SIZE', 'is 100x59; the canvas\'s size, 100x60') && has(noPlate.err, 'SCENE_PLATE_PRESENT', 'nowhere.png'),
      `${codes(shortPlate.err)}; ${codes(noPlate.err)}`,
      'issue #74 §2: the plate is drawn at canvas (0, 0) and never scaled, so its size is the canvas or it is not the plate',
    );
    writeSceneBuild(join(dir, 'short'), 'reach', { motion: (m) => ((m.animations as { idle: { duration: number } }).idle.duration = 2) });
    const durations = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'reach', build: 'short', offset: [50, 10] }] }));
    say(
      'SC11_IDLES_OF_DIFFERENT_DURATIONS_ARE_REFUSED_NAMING_EACH',
      has(durations.err, 'SCENE_DURATION_AGREES', '"plain" 4 s, "reach" 2 s'),
      codes(durations.err),
      'issue #74 §3: one idle holds every character\'s tracks; a shorter idle would hold or wrap at a time its author did not write',
    );
    writeSceneBuild(join(dir, 'odd'), 'reach', { rig: (r) => ((r.bones as Array<Record<string, unknown>>)[1].scaleX = 2), motion: (m) => (m.physics = {}) });
    const odd = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'reach', build: 'odd', offset: [50, 10] }] }));
    say(
      'SC12_A_KEY_IN_A_BUILDS_RIG_OR_MOTION_COMPOSE_DOES_NOT_KNOW_IS_REFUSED',
      has(odd.err, 'SCENE_BUILD_FIELD_KNOWN', 'bones[1].scaleX') && has(odd.err, 'SCENE_BUILD_FIELD_KNOWN', 'motion.json.physics'),
      codes(odd.err),
      'a key nobody prefixes could name a bone of the wrong character after composition; compose reads what build writes, and a rig written by something else is check\'s to measure (#77), not compose\'s to merge',
    );
    // "x" with an image "y.cloth.png" and "x.y" with "cloth.png" both compose to "x.y.cloth.png".
    writeSceneBuild(join(dir, 'dotted'), 'plain', { rig: (r) => (((r.skins as { default: Record<string, Record<string, { image: string }>> }).default.cloth.cloth.image = 'y.cloth.png')) });
    cpSync(join(dir, 'dotted', 'rig', 'images', 'cloth.png'), join(dir, 'dotted', 'rig', 'images', 'y.cloth.png'));
    const clash = compose(two({ characters: [{ id: 'x', build: 'dotted', offset: [0, 20] }, { id: 'x.y', build: 'plain', offset: [50, 10] }], order: ['x', 'x.y'] }));
    say(
      'SC13_TWO_IMAGES_THAT_COMPOSE_TO_ONE_FILE_NAME_ARE_REFUSED',
      has(clash.err, 'SCENE_IMAGE_NAME_FREE', '"x.y.cloth.png"'),
      codes(clash.err),
      "rig-c names an atlas region by its PNG's basename and refuses a repeat; an image is <id>.<file> because a region name cannot hold \":\", and the one collision that rule allows is named rather than aliased",
    );
    const many = compose(two({ plate: { image: 'plate-short.png', provenance: 'generated' }, characters: [{ id: 'plain', build: 'plain', offset: [75, 20] }, { id: 'reach', build: 'quarter', offset: [50, 10] }, { id: 'reach2', build: 'short', offset: [50, 10] }], order: ['plain', 'reach', 'nobody'] }));
    const manyCodes = ['SCENE_PLATE_SIZE', 'SCENE_RIG_SCALE_AGREES', 'SCENE_DURATION_AGREES', 'SCENE_CHARACTER_INSIDE_CANVAS', 'SCENE_ORDER_RESOLVES', 'SCENE_ORDER_COMPLETE'];
    say(
      'SC14_EVERY_PROBLEM_OF_ONE_SCENE_IS_NAMED_IN_ONE_REFUSAL',
      manyCodes.every((c) => has(many.err, c)),
      `${many.err?.problems.length ?? 0} problem(s): ${many.err?.problems.map((p) => p.code).join(', ') ?? 'none'}`,
      'issue #74 §2, last sentence: every problem is collected and refused at once',
    );

    // ---- what is composed ------------------------------------------------------
    const order = ['plain:cloth', 'reach:cloth', 'plain', 'reach'];
    const inter = compose(two({ order }));
    const C = inter.ok as ComposedScene | null;
    const left = C === null ? ['not composed'] : unprefixedNames(C.rig, C.motion, ['plain', 'reach'], true);
    const planted = C === null ? [] : unprefixedNames({ ...C.rig, skins: { default: { ...C.rig.skins.default, 'reach:cloth': { 'reach:cloth': { ...(C.rig.skins.default['reach:cloth']['reach:cloth'] as MeshAttachment), weights: [[{ bone: 'hem0', x: 0, y: 0, weight: 1 }]] } } } } }, { ...C.motion, groups: { ...C.motion.groups, 'reach:eyes': ['eye'] } }, ['plain', 'reach'], true);
    const kinds = C === null ? '' : `${C.rig.bones.length} bones, ${C.rig.slots.length} slots, ${(C.rig.constraints ?? []).length} constraint(s), ${(C.rig.invariants?.detached ?? []).length} detached rule(s), ${Object.keys(C.motion.groups).length} group(s), ${Object.keys(C.motion.easings).length} easing(s), ${C.motion.animations.idle.tracks.length} track(s)`;
    say(
      'SC15_EVERY_NAME_THE_COMPOSED_RIG_HOLDS_IS_PREFIXED_BUT_ROOT_AND_THE_PLATE',
      C !== null && left.length === 0 && planted.some((l) => l.includes('weight bone "hem0"')) && planted.some((l) => l.includes('group reach:eyes member "eye"')) && C.rig.invariants?.idleDrivesMeshes !== undefined,
      `${kinds}: unprefixed ${left.length === 0 ? 'none' : left.join('; ')}; planted, a weight on bare "hem0" and a group member bare "eye" -> ${planted.join('; ') || 'not named'}`,
      'prefixing is total: bones, slots, attachments, weights, constraints and their bones, invariants.detached, groups, easings and every track — the grep is unprefixedNames over the composed values, the same one the public scenes run over the written rig.json',
    );
    const slotsInter = C === null ? [] : C.rig.slots.map((s) => s.name);
    say(
      'SC16_THE_DECLARED_SLOT_IS_DRAWN_BETWEEN_THE_OTHER_CHARACTERS_SLOTS_BY_INDEX',
      slotsInter.indexOf('plain:cloth') === 1 && slotsInter.indexOf('reach:cloth') === 2 && slotsInter.indexOf('plain:eye') === 3 && slotsInter.indexOf('reach:eye') === 4 && slotsInter[0] === PLATE,
      `order ${JSON.stringify(order)} -> ${slotsInter.map((s, i) => `${i} ${s}`).join(', ')}`,
      'issue #74: interleaving is expressed by naming slots — reach\'s first mesh slot, cloth, sits between plain\'s first and second slots; a single z per character could not say this',
    );
    // By hand (fixtures/rig.ts: a 40x40 rig, root at its bottom centre, body at rig (20, 30) = Spine (0, 10); the scene target tgt at rig (26, 20) = (6, 20)).
    // Canvas 100x60, Spine origin at canvas (50, 60). plain at [0, 20]: its root, rig (20, 40), lands on canvas (20, 60) = Spine (-30, 0).
    // reach at [50, 10]: its root lands on canvas (70, 50) = Spine (20, 10). So plain:body (-30, 10), reach:body (20, 20), reach:tgt (26, 30).
    const want: Record<string, [number, number]> = { 'plain:body': [-30, 10], 'reach:body': [20, 20], 'reach:tgt': [26, 30] };
    const original = new Map<string, { x: number; y: number }>();
    for (const [id, kind] of [['plain', 'plain'], ['reach', 'reach']] as const) for (const b of sceneCharacterRig(kind).rig.bones) original.set(`${id}:${b.name}`, b);
    const offWant = (rig: RigSpec): string[] =>
      rig.bones.flatMap((b) => {
        if (b.name === 'root' || b.name === PLATE) return [];
        const w = want[b.name];
        if (w !== undefined) return b.x === w[0] && b.y === w[1] ? [] : [`${b.name} (${b.x}, ${b.y}) not (${w[0]}, ${w[1]})`];
        const o = original.get(b.name);
        return o !== undefined && o.x === b.x && o.y === b.y ? [] : [`${b.name} (${b.x}, ${b.y}) moved from (${o?.x}, ${o?.y})`];
      });
    const offsetMiss = C === null ? ['not composed'] : offWant(C.rig);
    const twice = C === null ? [] : offWant({ ...C.rig, bones: C.rig.bones.map((b) => (b.name === 'reach:hem0_ctl' ? b : b.parent === 'reach:body' ? { ...b, x: b.x + 20, y: b.y + 10 } : b)) });
    const firstLevel = C === null ? [] : C.rig.bones.filter((b) => b.parent === 'root').map((b) => b.name);
    say(
      'SC17_THE_OFFSET_MOVES_ONLY_THE_FIRST_LEVEL_BONES_BY_THE_HAND_COMPUTED_SHIFT',
      C !== null && offsetMiss.length === 0 && twice.length > 0 && C.report.characters.map((c) => c.shift.join(',')).join(' ') === '-30,0 20,10',
      `first-level ${firstLevel.join(', ')}: ${offsetMiss.length === 0 ? 'plain:body (-30, 10), reach:body (20, 20), reach:tgt (26, 30) as computed, every other bone as its build wrote it' : offsetMiss.join('; ')}; scene.json shifts ${C?.report.characters.map((c) => `${c.id} [${c.shift.join(', ')}]`).join(', ')}; planted, the shift applied again under reach:body -> ${twice.join('; ') || 'not named'}`,
      'issue #74 §1 and §3: the offset is a translation applied at each character\'s first-level bones (and, SC23, at whatever else sits in root\'s own frame) and nowhere else — every other offset, weight bind and region is local to a bone it already moved, so adding it there too would move the character twice',
    );
    const plateSkin = C === null ? undefined : (C.rig.skins.default[PLATE]?.[PLATE] as RegionAttachment | undefined);
    const plateBone = C?.rig.bones.find((b) => b.name === PLATE);
    const plateBytes = C?.images.find(([f]) => f === PLATE_IMAGE)?.[1];
    say(
      'SC18_THE_PLATE_IS_THE_FIRST_SLOT_ON_ITS_BONE_UNDER_ROOT_ITS_IMAGE_AT_THE_CANVAS_ORIGIN',
      C !== null &&
        C.rig.slots[0]?.name === PLATE &&
        C.rig.slots[0]?.bone === PLATE &&
        plateBone?.parent === 'root' &&
        plateBone.x === 0 &&
        plateBone.y === 0 &&
        plateSkin?.image === PLATE_IMAGE &&
        plateSkin.x === 0 &&
        plateSkin.y === 30 &&
        plateBytes !== undefined &&
        Buffer.from(plateBytes).equals(readFileSync(join(dir, 'plate.png'))) &&
        C.report.plate?.provenance === 'generated' &&
        C.report.plate.judged_by === 'nothing',
      `slot 0 ${C?.rig.slots[0]?.name} on bone ${plateBone?.name} (parent ${plateBone?.parent}, ${plateBone?.x}, ${plateBone?.y}); region ${JSON.stringify(plateSkin)}; image bytes the file's: ${plateBytes !== undefined && Buffer.from(plateBytes).equals(readFileSync(join(dir, 'plate.png')))}; scene.json plate ${JSON.stringify(C?.report.plate)}`,
      'issue #74 §1: a 100x60 image centred at canvas (50, 30) is at canvas (0, 0); in Spine axes that centre is (0, 30), by hand — and the provenance is copied, never judged',
    );
    const reportSha = createHash('sha256').update(readFileSync(join(dir, 'plate.png'))).digest('hex');
    const plantedSha = createHash('sha256').update(Buffer.concat([readFileSync(join(dir, 'plate.png')), Buffer.from([0])])).digest('hex');
    say(
      'SC18B_THE_SCENE_REPORT_CARRIES_THE_PLATE_SHA256_OF_THE_BYTES_COMPOSE_READ',
      C !== null && reportSha !== '' && C.report.plate?.sha256 === reportSha && C.report.plate.sha256 !== plantedSha && Object.keys(C.report.plate).join(',') === 'image,provenance,note,bone,slot,size,sha256,judged_by',
      `scene.json plate.sha256 ${C?.report.plate?.sha256}; the file's ${reportSha}; one byte appended gives ${plantedSha}, which it is not; keys ${C === null || C.report.plate === null ? 'none' : Object.keys(C.report.plate).join(',')}`,
      'issue #1183 item 6: a verdict binds to the plate\'s bytes, so the report names them by hash; the plate stays judged by nothing',
    );
    // Root's own frame (issue #74 as built: both public examples' shoes ride root). The plain build with its eye region
    // moved onto root at its own place — the eye's centre, rig (18, 27), is Spine (-2, 13) on the 40x40 stage — and the
    // cloth's first vertex bound to root alone at (1, 2). plain's shift on the 100x60 canvas is (-30, 0) (SC17), so by
    // hand the eye region composes to (-32, 13) and that bind to (-29, 2); the fixture's other weights are all on the
    // hem links, which the shift moves as bones.
    writeSceneBuild(join(dir, 'rooted'), 'plain', {
      rig: (r) => {
        const slots = r.slots as Array<{ name: string; bone: string }>;
        (slots.find((x) => x.name === 'eye') as { bone: string }).bone = 'root';
        const skins = (r.skins as { default: Record<string, Record<string, Record<string, unknown>>> }).default;
        skins.eye.eye = { image: 'eye.png', x: -2, y: 13 };
        (skins.cloth.cloth.weights as unknown[])[0] = [{ bone: 'root', x: 1, y: 2, weight: 1 }];
      },
    });
    const rooted = compose(two({ characters: [{ id: 'plain', build: 'rooted', offset: [0, 20] }, { id: 'reach', build: 'reach', offset: [50, 10] }] }));
    const R = rooted.ok as ComposedScene | null;
    const eyeAt = R === null ? null : (R.rig.skins.default['plain:eye']?.['plain:eye'] as RegionAttachment | undefined);
    const bind = R === null ? null : (R.rig.skins.default['plain:cloth']?.['plain:cloth'] as MeshAttachment | undefined)?.weights[0];
    const otherBinds = R === null ? [] : ((R.rig.skins.default['plain:cloth']?.['plain:cloth'] as MeshAttachment | undefined)?.weights.slice(1).flat() ?? []);
    const plainRow = R?.report.characters.find((c) => c.id === 'plain');
    say(
      'SC23_A_REGION_ON_ROOT_AND_A_WEIGHT_BOUND_TO_ROOT_MOVE_WITH_THEIR_CHARACTER',
      eyeAt?.x === -32 && eyeAt.y === 13 && bind?.length === 1 && bind[0].bone === 'root' && bind[0].x === -29 && bind[0].y === 2 && otherBinds.every((w) => w.bone !== 'root') && JSON.stringify(plainRow?.shifted) === JSON.stringify({ bones: ['plain:body'], root_regions: ['plain:eye'], root_weights: 1 }),
      `the eye region on root at (-2, 13) -> ${JSON.stringify(eyeAt)}; the bind on root at (1, 2) -> ${JSON.stringify(bind)}; scene.json shifted ${JSON.stringify(plainRow?.shifted)}`,
      "the root is shared, so whatever a character places in root's own frame — not only its first-level bones — sits at the character's place only if the shift is added to it too; found on the public examples, whose shoes ride root and were left at the canvas centre by a shift applied to bones alone, with rigc's gate green",
    );
    writeSceneBuild(join(dir, 'rootkeyed'), 'plain', { motion: (m) => (m.animations as { idle: { tracks: Array<Record<string, unknown>> } }).idle.tracks.push({ bone: 'root', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 4, v: [0] }] }) });
    writeSceneBuild(join(dir, 'rootik'), 'reach', { rig: (r) => (((r.constraints as Array<Record<string, unknown>>)[0].target = 'root')) });
    const shared = compose(two({ characters: [{ id: 'plain', build: 'rootkeyed', offset: [0, 20] }, { id: 'reach', build: 'rootik', offset: [50, 10] }] }));
    say(
      'SC24_A_CHARACTER_THAT_KEYS_OR_CONSTRAINS_THE_SHARED_ROOT_IS_REFUSED',
      has(shared.err, 'SCENE_ROOT_SHARED', 'character "plain" motion.json') && has(shared.err, 'SCENE_ROOT_SHARED', 'character "reach" rig.json constraints[0]') && good.err === null,
      codes(shared.err),
      "one root holds every character, so a key on it, or an ik following it, would move or reach them all; the scene refuses rather than give one character the root",
    );

    // Issue #183: a build whose motion.json holds an animation beside the idle (motion.animations_from) composes; the
    // animation rides along under its character's prefix, its tracks prefixed as the idle's are, and nothing else.
    // The expected composed animation is written out by hand from the planted one: the bone and the easing gain
    // "plain:", every other value is as planted.
    const hop = { duration: 0.5, loop: false, tracks: [{ bone: 'body', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: 0.25, v: [0, 3], ease: 'shut' }, { t: 0.5, v: [0, 0] }] }] };
    const hopWant = { duration: 0.5, loop: false, tracks: [{ bone: 'plain:body', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: 0.25, v: [0, 3], ease: 'plain:shut' }, { t: 0.5, v: [0, 0] }] }] };
    writeSceneBuild(join(dir, 'hopper'), 'plain', { motion: (m) => ((m.animations as Record<string, unknown>).hop = JSON.parse(JSON.stringify(hop))) });
    writeSceneBuild(join(dir, 'hopslot'), 'plain', { motion: (m) => ((m.animations as Record<string, unknown>).hop = { ...hop, tracks: [{ ...hop.tracks[0], slot: 'eye' }] }) });
    const withHop = compose(two({ characters: [{ id: 'plain', build: 'hopper', offset: [0, 20] }, { id: 'reach', build: 'reach', offset: [50, 10] }] }));
    const slotted = compose(two({ characters: [{ id: 'plain', build: 'hopslot', offset: [0, 20] }, { id: 'reach', build: 'reach', offset: [50, 10] }] }));
    const hopMotion = (withHop.ok as ComposedScene | null)?.motion;
    const plainMotion = (good.ok as ComposedScene | null)?.motion;
    const hopAnims = (hopMotion?.animations ?? {}) as Record<string, unknown>;
    const { ['plain:hop']: carried, ...rest } = hopAnims;
    const sameElse = hopMotion !== undefined && plainMotion !== undefined && rigJsonText({ ...hopMotion, animations: rest }) === rigJsonText(plainMotion) && rigJsonText((withHop.ok as ComposedScene | null)?.rig ?? {}) === rigJsonText((good.ok as ComposedScene | null)?.rig ?? {});
    say(
      'SC25_AN_ANIMATION_BESIDE_THE_IDLE_RIDES_ALONG_UNDER_ITS_CHARACTER_S_PREFIX_AND_A_BUILD_WITHOUT_ONE_IS_UNCHANGED',
      withHop.err === null &&
        Object.keys(hopAnims).join(',') === 'idle,plain:hop' &&
        JSON.stringify(carried) === JSON.stringify(hopWant) &&
        sameElse &&
        Object.keys(plainMotion?.animations ?? {}).join(',') === 'idle' &&
        has(slotted.err, 'SCENE_BUILD_FIELD_KNOWN', 'motion.json animations.hop.tracks[0].slot') &&
        slotted.err?.problems.length === 1,
      `plain with a "hop" beside its idle: ${withHop.err === null ? 'composes' : codes(withHop.err)}, animations ${Object.keys(hopAnims).join(', ')}, "plain:hop" ${JSON.stringify(carried) === JSON.stringify(hopWant) ? 'is the planted animation with its bone and easing prefixed' : `is ${JSON.stringify(carried)?.slice(0, 160)}`}; the rest of the motion and the rig ${sameElse ? 'byte-identical to' : 'differ from'} the scene whose plain has no hop, which holds ${Object.keys(plainMotion?.animations ?? {}).join(', ')}; a hop track carrying "slot" -> ${codes(slotted.err)}`,
      "issue #183: build writes the animations motion.animations_from names after the idle, and compose refused any of them; the scene schedules none — each rides along for the consumer, named under its character as the idle's tracks are, and read with the idle's own key lists so no name in it goes unprefixed",
    );

    const rootHopper = writeSceneBuild(join(dir, 'root-hopper'), 'plain', { motion: (m) => {
      (m.animations as Record<string, unknown>).hop = { ...hop, tracks: [{ ...hop.tracks[0], bone: 'root' }] };
    } });
    composePublicExample('local-hop', join(dir, 'hopper'), dir);
    let rootRefusal = '';
    try { composePublicExample('root-hop', rootHopper, dir); }
    catch (e) { rootRefusal = (e as Error).message; }
    say('SC122_PUBLIC_EXAMPLE_GATE_REQUIRES_GREEN_COMPOSE',
      existsSync(join(dir, 'local-hop-compose', COMPOSE_RUN_FILE)) &&
        !existsSync(join(dir, 'root-hop-compose', COMPOSE_RUN_FILE)) &&
        rootRefusal.startsWith('Example root-hop compose exit 1:') &&
        rootRefusal.includes('SCENE_ROOT_SHARED: character "root-hop" motion.json animations.hop.tracks[0]'),
      `character-local hop receipt; shared-root hop: ${rootRefusal.includes('SCENE_ROOT_SHARED') ? 'SCENE_ROOT_SHARED' : rootRefusal || 'accepted'}`,
      'issue #1500: CI composes each public example through the CLI; a failing example must fail the gate by name');

    // A one-character scene at its own stage: canvas 40x40, offset (0, 0), no plate.
    const solo: string[] = [];
    for (const kind of ['plain', 'reach'] as const) {
      const S = compose({ canvas: { width: 40, height: 40 }, characters: [{ id: kind, build: kind, offset: [0, 0] }], order: [kind] }).ok as ComposedScene | null;
      const name = sceneCharacterRig(kind).rig.name;
      for (const f of ['rig.json', 'motion.json'] as const) {
        const want = readFileSync(join(dir, kind, 'rig', f), 'utf8');
        const got = S === null ? '' : rigJsonText(sceneUnrenamed(f === 'rig.json' ? S.rig : S.motion, kind, name, false));
        if (want !== got) solo.push(`${kind} ${f}: ${firstLineDiff(want, got) ?? 'differs'}`);
      }
    }
    const nudged = compose({ canvas: { width: 40, height: 40 }, characters: [{ id: 'plain', build: 'plain', offset: [1, 0] }], order: ['plain'] }).ok as ComposedScene | null;
    const nudgedDiff = nudged === null ? 'not composed' : firstLineDiff(readFileSync(join(plain, 'rig', 'rig.json'), 'utf8'), rigJsonText(sceneUnrenamed(nudged.rig, 'plain', 'fixture_painting', false)));
    say(
      'SC19_ONE_CHARACTER_AT_ITS_OWN_STAGE_COMPOSES_TO_ITS_OWN_RIG_AND_MOTION_RENAMED_ONLY',
      solo.length === 0 && nudgedDiff !== null && nudgedDiff.includes('built "   \\"x\\": 1,"'),
      `plain and reach (constraints, invariants, direct idle keys) alone: rig.json and motion.json ${solo.length === 0 ? 'byte-identical to the build\'s once <id>: and <id>. are taken off' : solo.join('; ')}; planted, offset (1, 0): ${nudgedDiff ?? 'IDENTICAL, so the comparison sees nothing'}`,
      'issue #74 §4: a scene of one character at (0, 0) and no plate composes to that character\'s own build outputs renamed only; the public examples hold the same through the gate and the render (the chain suite)',
    );

    // ---- a character's scale (issue #197) -------------------------------------------
    // By hand, plain at offset [0, 20] and scale 0.5 on the 100x60 canvas: its stage corner (Spine (-20, 40) on its 40x40
    // stage) goes to canvas (0, 20) = Spine (-50, 40), so the shift is (-50 - 0.5 * -20, 40 - 0.5 * 40) = (-40, 20).
    // body (0, 10) under root -> (0.5 * 0 - 40, 0.5 * 10 + 20) = (-40, 25); hem0_ctl (-6, 16), length 8 -> (-3, 8), 4;
    // eye (-3, 2) -> (-1.5, 1); the eye region (1, 1) -> (0.5, 0.5) drawn at scaleX = scaleY = 0.5; cloth's first vertex
    // binds hem0 (-8, 8) and hem1 (-16, 8) -> (-4, 4) and (-8, 4), weights as written; the brow key -1 -> -0.5. The eye's
    // centre, rig px (18, 27), must land at canvas (0 + 0.5 * 18, 20 + 0.5 * 27) = (9, 33.5) = Spine (-41, 26.5), and the
    // chain body + eye + region gives (-40 - 1.5 + 0.5, 25 + 1 + 0.5) = (-41, 26.5). Bounds: the part boxes' union, rig
    // px [10, 10, 26, 28], -> [5, 25, 13, 34].
    const halfBody = two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20], scale: 0.5 }, { id: 'reach', build: 'reach', offset: [50, 10] }] });
    const half = compose(halfBody);
    const H = half.ok as ComposedScene | null;
    const hb = (n: string): RigSpec['bones'][number] | undefined => H?.rig.bones.find((b) => b.name === n);
    const hEye = H === null ? undefined : (H.rig.skins.default['plain:eye']?.['plain:eye'] as (RegionAttachment & { scaleX?: number; scaleY?: number }) | undefined);
    const hBind = H === null ? undefined : (H.rig.skins.default['plain:cloth']?.['plain:cloth'] as MeshAttachment | undefined)?.weights[0];
    const hBrow = H?.motion.animations.idle.tracks.find((t) => t.group === 'plain:brows')?.keys.map((k) => k.v[0]);
    const hRotate = H?.motion.animations.idle.tracks.find((t) => t.bone === 'plain:hem0_ctl');
    const gRotate = (good.ok as ComposedScene | null)?.motion.animations.idle.tracks.find((t) => t.bone === 'plain:hem0_ctl');
    const reachSame = H !== null && good.ok !== null && rigJsonText(H.rig.bones.filter((b) => b.name.startsWith('reach:'))) === rigJsonText((good.ok as ComposedScene).rig.bones.filter((b) => b.name.startsWith('reach:')));
    const eyeWorld = [(hb('plain:body')?.x ?? NaN) + (hb('plain:eye')?.x ?? NaN) + (hEye?.x ?? NaN), (hb('plain:body')?.y ?? NaN) + (hb('plain:eye')?.y ?? NaN) + (hEye?.y ?? NaN)];
    const hRow = H?.report.characters.find((c) => c.id === 'plain');
    const halfOut = join(dir, 'composed-half');
    const halfRun = runCli(['compose', '--scene', scene(halfBody), '--out', halfOut]);
    const halfLine = halfRun.out.split('\n').find((l) => l.startsWith('[compose]   plain: '));
    say(
      'SC35_A_CHARACTER_AT_SCALE_0_5_HAS_EVERY_LENGTH_HALVED_ABOUT_ITS_STAGE_CORNER_AND_GATES_GREEN',
      half.err === null &&
        hb('plain:body')?.x === -40 && hb('plain:body')?.y === 25 &&
        hb('plain:hem0_ctl')?.x === -3 && hb('plain:hem0_ctl')?.y === 8 && hb('plain:hem0_ctl')?.length === 4 &&
        hb('plain:eye')?.x === -1.5 && hb('plain:eye')?.y === 1 &&
        hEye?.x === 0.5 && hEye.y === 0.5 && hEye.scaleX === 0.5 && hEye.scaleY === 0.5 &&
        JSON.stringify(hBind) === JSON.stringify([{ bone: 'plain:hem0', x: -4, y: 4, weight: 0.64244 }, { bone: 'plain:hem1', x: -8, y: 4, weight: 0.35756 }]) &&
        hBrow?.join(',') === '0,0,-0.5,-0.5,0,0' &&
        hRotate !== undefined && gRotate !== undefined && JSON.stringify(hRotate) === JSON.stringify(gRotate) &&
        reachSame &&
        eyeWorld[0] === -41 && eyeWorld[1] === 26.5 &&
        hRow?.scale === 0.5 && hRow.shift.join(',') === '-40,20' && hRow.bounds.join(',') === '5,25,13,34' &&
        halfRun.status === 0 && halfLine !== undefined && halfLine.includes('at offset [0, 20], scale 0.5, bounds [5, 25, 13, 34], shift [-40, 20]'),
      `body (${hb('plain:body')?.x}, ${hb('plain:body')?.y}); hem0_ctl (${hb('plain:hem0_ctl')?.x}, ${hb('plain:hem0_ctl')?.y}) length ${hb('plain:hem0_ctl')?.length}; eye (${hb('plain:eye')?.x}, ${hb('plain:eye')?.y}); region ${JSON.stringify(hEye)}; first bind ${JSON.stringify(hBind)}; brow keys ${hBrow?.join(', ')}; rotate track ${JSON.stringify(hRotate) === JSON.stringify(gRotate) ? 'as at scale 1' : 'changed'}; reach's bones ${reachSame ? 'as in the unscaled scene' : 'moved'}; eye centre at Spine (${eyeWorld.join(', ')}); scene.json scale ${hRow?.scale}, shift [${hRow?.shift.join(', ')}], bounds [${hRow?.bounds.join(', ')}]; through the CLI: exit ${halfRun.status}, ${halfLine?.slice(12, 110) ?? 'no line'}; ${sceneBarLines(halfRun.out, join(halfOut, 'check'))}`,
      "issue #197: size on the shared stage is placement, like the offset — the composed character is the built one at that size, every length scaled about its stage corner and nothing else (degrees, weights, the other character), rigc's gate green on a region drawn through scaleX/scaleY",
    );
    const one = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20], scale: 1 }, { id: 'reach', build: 'reach', offset: [50, 10], scale: 1 }] }));
    const G = good.ok as ComposedScene | null;
    const O = one.ok as ComposedScene | null;
    const bytes = (c: ComposedScene | null): string => (c === null ? '' : rigJsonText(c.rig) + rigJsonText(c.motion) + rigJsonText({ ...c.report, scene: '' }));
    say(
      'SC36_SCALE_1_DECLARED_COMPOSES_TO_THE_BYTES_OF_A_SCENE_THAT_DECLARES_NONE_AND_0_5_DOES_NOT',
      G !== null && O !== null && bytes(G) === bytes(O) && !bytes(G).includes('"scale"') && H !== null && bytes(H) !== bytes(G),
      `both characters at "scale": 1 -> rig.json, motion.json and scene.json (its path aside) ${G !== null && O !== null && bytes(G) === bytes(O) ? 'byte-identical to' : 'differ from'} the scene without the key, which writes no "scale" anywhere: ${G !== null && !bytes(G).includes('"scale"')}; planted, plain at 0.5 -> ${H !== null && bytes(H) !== bytes(G) ? 'differs' : 'the same'} (${H === null ? 'not composed' : firstLineDiff(bytes(G), bytes(H))?.slice(0, 120)})`,
      'issue #197: scale 1 or absent is byte-identical to today, so every scene written before the field composes as it did; the planted 0.5 shows the comparison would see a change',
    );
    const badScales = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20], scale: 0 }, { id: 'reach', build: 'reach', offset: [50, 10], scale: -1 }, { id: 'a', build: 'plain', offset: [0, 0], scale: '0.5' }, { id: 'b', build: 'plain', offset: [0, 0], scale: null }], order: ['plain', 'reach', 'a', 'b'] }));
    const scaleAt = [0, 1, 2, 3].filter((i) => has(badScales.err, 'SCENE_FIELD_TYPE', `scene.characters[${i}].scale`));
    say(
      'SC37_A_SCALE_OF_0_A_NEGATIVE_ONE_OR_ONE_NOT_A_NUMBER_IS_REFUSED_BY_NAME',
      scaleAt.length === 4 && badScales.err?.problems.length === 4 && has(badScales.err, 'SCENE_FIELD_TYPE', 'a positive finite number is required') && half.err === null,
      `scale 0, -1, "0.5" and null on four characters -> ${badScales.err?.problems.length ?? 0} problem(s) in one refusal, at characters[${scaleAt.join('], [')}]: ${badScales.err === null ? 'none' : problemLine(badScales.err.problems[0]).slice(0, 160)}; scale 0.5 (SC35): ${half.err === null ? 'composes' : codes(half.err)}`,
      'a size of 0 draws nothing and a negative one flips the character, which #197 leaves out of scope; a string is not a number — each is named at its field, never read as 1',
    );
    // By hand at s = 0.5, each as SkeletonJson.js (spine-core 4.3) multiplies by its scale: ik softness 3 -> 1.5;
    // transform x 4, y -2 -> 2, -1; its properties x -> {rotate, y}: from-offset 2 -> 1, to rotate's scale 3 times
    // (1 / 0.5) -> 6, to y's offset 4 -> 2, its max (absent, Spine's 1) -> 0.5, its scale x->y unchanged (absent);
    // path Fixed position 10 -> 5 and spacing (Length, the default) 6 -> 3, Percent position 0.25 stays; physics limit
    // (absent, Spine's 5000) -> 2500, x and y mixes stay; a slider on bone x: from 8 -> 4, scale (absent, 1) -> 2; one
    // on rotate: stays. A declared x maximum uses the same units as from.
    const sc = (con: Record<string, unknown>): string => JSON.stringify(scaledConstraint(con, 0.5));
    const conWant: Array<[Record<string, unknown>, Record<string, unknown>]> = [
      [{ type: 'ik', name: 'k', bones: ['a'], target: 't', softness: 3, mix: 0.5 }, { type: 'ik', name: 'k', bones: ['a'], target: 't', softness: 1.5, mix: 0.5 }],
      [
        { type: 'transform', name: 't', bones: ['a'], source: 's', x: 4, y: -2, rotation: 30, properties: { x: { offset: 2, to: { rotate: { scale: 3 }, y: { offset: 4 } } } } },
        { type: 'transform', name: 't', bones: ['a'], source: 's', x: 2, y: -1, rotation: 30, properties: { x: { offset: 1, to: { rotate: { scale: 6 }, y: { offset: 2, max: 0.5 } } } } },
      ],
      [{ type: 'path', name: 'p', bones: ['a'], slot: 'q', positionMode: 'fixed', position: 10, spacing: 6 }, { type: 'path', name: 'p', bones: ['a'], slot: 'q', positionMode: 'fixed', position: 5, spacing: 3 }],
      [{ type: 'path', name: 'p', bones: ['a'], slot: 'q', position: 0.25, spacingMode: 'percent', spacing: 0.1 }, { type: 'path', name: 'p', bones: ['a'], slot: 'q', position: 0.25, spacingMode: 'percent', spacing: 0.1 }],
      [{ type: 'physics', name: 'f', bone: 'a', x: 0.5, y: 1, strength: 120 }, { type: 'physics', name: 'f', bone: 'a', x: 0.5, y: 1, strength: 120, limit: 2500 }],
      [{ type: 'slider', name: 's', animation: 'n', bone: 'a', property: 'x', from: 8, to: 1 }, { type: 'slider', name: 's', animation: 'n', bone: 'a', property: 'x', from: 4, to: 1, scale: 2 }],
      [{ type: 'slider', name: 's', animation: 'n', bone: 'a', property: 'x', from: -8, max: 12 }, { type: 'slider', name: 's', animation: 'n', bone: 'a', property: 'x', from: -4, max: 6, scale: 2 }],
      [{ type: 'slider', name: 's', animation: 'n', bone: 'a', property: 'rotate', from: 8 }, { type: 'slider', name: 's', animation: 'n', bone: 'a', property: 'rotate', from: 8 }],
    ];
    const conMiss = conWant.filter(([c, w]) => sc(c) !== JSON.stringify(w)).map(([c]) => `${String(c.type)} ${sc(c)}`);
    const atOne = conWant.every(([c]) => scaledConstraint(c, 1) === c);
    writeSceneBuild(join(dir, 'windy'), 'reach', { rig: (r) => (r.constraints as Array<Record<string, unknown>>).push({ type: 'physics', name: 'sway', bone: 'hem1', rotate: 1, wind: 2 }) });
    writeSceneBuild(join(dir, 'oddtrack'), 'plain', { motion: (m) => (m.animations as { idle: { tracks: Array<Record<string, unknown>> } }).idle.tracks.push({ bone: 'body', property: 'translatez', keys: [{ t: 0, v: [0] }, { t: 4, v: [0] }] }) });
    const windy = compose(two({ characters: [{ id: 'plain', build: 'oddtrack', offset: [0, 20], scale: 0.5 }, { id: 'reach', build: 'windy', offset: [50, 10], scale: 0.5 }] }));
    const windyAtOne = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'reach', build: 'windy', offset: [50, 10], scale: 1 }] }));
    say(
      'SC38_CONSTRAINT_LENGTHS_ARE_SCALED_WHERE_SPINE_S_LOADER_SCALES_THEM_AND_WHAT_CANNOT_BE_SCALED_IS_REFUSED',
      conMiss.length === 0 && atOne && has(windy.err, 'SCENE_SCALE_EXACT', 'physics "sway"') && has(windy.err, 'SCENE_SCALE_EXACT', 'tracks[4].property') && windy.err?.problems.length === 2 && windyAtOne.err === null,
      `${conWant.length} constraints at 0.5: ${conMiss.length === 0 ? 'each as computed by hand' : conMiss.join('; ')}; at 1 each returned as given: ${atOne}; planted, a physics with wind 2 and a translatez track at 0.5 -> ${codes(windy.err)} (${windy.err?.problems.length ?? 0}); the windy build at scale 1 -> ${windyAtOne.err === null ? 'composes' : codes(windyAtOne.err)}`,
      "issue #197's list — physics and constraint distances, path spacing — is read off Spine's own loader, the one place that says which fields are lengths; Spine scales wind and gravity through the skeleton-wide referenceScale, so a per-character value cannot reproduce them and the refusal says so rather than guessing",
    );

    // ---- through the gate --------------------------------------------------------
    const out = join(dir, 'composed');
    const sceneFile = scene(two({ order }));
    const run = runCli(['compose', '--scene', sceneFile, '--out', out]);
    const written = ['rig/rig.json', 'rig/motion.json', `rig/images/${PLATE_IMAGE}`, 'rig/images/plain.cloth.png', SCENE_REPORT_FILE, 'check/check.json', 'check/build/skeleton.json'].filter((f) => !existsSync(join(out, f)));
    const compiled = compiledSlots(join(out, 'check', 'build'));
    const report = readJsonFile(join(out, SCENE_REPORT_FILE));
    const legacyRows = report?.characters as Array<Record<string, unknown>> | undefined;
    const legacyCharacterLogs = run.out.split('\n').filter(line => /^\[compose\]   (plain|reach):/.test(line));
    const legacyClipAbsent = legacyRows?.length === 2 && legacyRows.every(row => !('canvas_clip' in row || 'clipped_bounds' in row)) &&
      legacyCharacterLogs.length === 2 && legacyCharacterLogs.every(line => !line.includes('clipped'));
    const writtenRig = existsSync(join(out, 'rig', 'rig.json')) ? (readJsonAt(join(out, 'rig', 'rig.json')) as RigSpec) : null;
    const writtenLeft = writtenRig === null ? ['no rig.json'] : unprefixedNames(writtenRig, readJsonAt(join(out, 'rig', 'motion.json')) as MotionSpec, ['plain', 'reach'], true);
    say(
      'SC20_THE_COMPOSED_SCENE_GATES_GREEN_THROUGH_RIGC_AND_ITS_CHECK_REPORTS_EVERY_BAR',
      run.status === 0 && written.length === 0 && compiled.join(',') === 'plate,plain:cloth,reach:cloth,plain:eye,reach:eye' && (report?.order as { slots?: string[] } | undefined)?.slots?.join(',') === compiled.join(',') && (report?.plate as { provenance?: string } | undefined)?.provenance === 'generated' && writtenLeft.length === 0 && run.out.includes('[compose]   rigc build --profile rig-play --pack') && legacyClipAbsent,
      `exit ${run.status}; missing ${written.length === 0 ? 'none' : written.join(', ')}; the compiled skeleton draws ${compiled.join(', ')}; written rig.json unprefixed: ${writtenLeft.length === 0 ? 'none' : writtenLeft.join('; ')}; legacy clip metadata absent ${legacyClipAbsent}; ${sceneBarLines(run.out, join(out, 'check'))}`,
      'issue #74 §3: the same path build uses — rigc\'s gate on the compile and on the packed pages, emit only after green — then check over a rig it did not build (#77); the order is read off the compiled skeleton, where rigc put it, not off what compose meant',
    );
    writeSceneBuild(join(dir, 'ungated'), 'reach', { rig: (r) => ((r.slots as Array<Record<string, unknown>>)[0].attachment = 'ghost') });
    const redOut = join(dir, 'composed-red');
    const red = runCli(['compose', '--scene', scene(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'reach', build: 'ungated', offset: [50, 10] }] })), '--out', redOut]);
    say(
      'SC21_A_SCENE_RIGC_REFUSES_EXITS_1_AND_WRITES_NOTHING',
      red.status === 1 && composeFail(red.out, 'COMPOSE_RIGC_GREEN') !== null && !existsSync(join(redOut, 'rig')) && !existsSync(join(redOut, SCENE_REPORT_FILE)) && !existsSync(join(redOut, 'check')),
      `the reach build's first slot set up with an attachment "ghost" its skin does not hold (compose prefixes it and does not judge it) -> exit ${red.status}; ${(composeFail(red.out, 'COMPOSE_RIGC_GREEN') ?? lastLines(red.out, 2).join(' | ')).slice(0, 220)}; rig/ ${existsSync(join(redOut, 'rig'))}, scene.json ${existsSync(join(redOut, SCENE_REPORT_FILE))}, check/ ${existsSync(join(redOut, 'check'))}`,
      'emit only after green: a field compose does not judge is rigc\'s, refused in rigc\'s words, and nothing is written beside the refusal',
    );
    const noScene = runCli(['compose', '--out', join(dir, 'x')]);
    const twiceFlag = runCli(['compose', '--scene', sceneFile, '--scene', sceneFile, '--out', join(dir, 'x')]);
    const refusedOut = join(dir, 'composed-refused');
    const refused = runCli(['compose', '--scene', scene(two({ order: ['plain'] })), '--out', refusedOut]);
    const help = runCli(['--help']).out;
    const helpWords = ['rig-parts compose --scene <scene.json> --out <dir> [--requirements <file.json>]', SCENE_SPEC, 'judged by nothing', 'not a person', '"<id>:<name>"', "root's own frame", 'whose idle keys it'];
    say(
      'SC22_COMPOSE_EXITS_2_ON_USAGE_1_ON_A_REFUSAL_AND_THE_HELP_NAMES_IT',
      noScene.status === 2 && twiceFlag.status === 2 && refused.status === 1 && composeFail(refused.out, 'SCENE_ORDER_COMPLETE') !== null && !existsSync(join(refusedOut, 'rig')) && helpWords.every((w) => help.includes(w)),
      `no --scene: exit ${noScene.status} ${failLine(noScene.out, 'USAGE') ?? ''}; --scene twice: exit ${twiceFlag.status}; a scene missing reach's slots: exit ${refused.status}, ${composeFail(refused.out, 'SCENE_ORDER_COMPLETE')?.slice(0, 100) ?? 'no line'}, rig/ written ${existsSync(join(refusedOut, 'rig'))}; help: ${helpWords.map((w) => `${JSON.stringify(w.slice(0, 30))} ${help.includes(w)}`).join(', ')}`,
      'the messages are the UI and exit codes are part of it: 2 usage, 1 refused (every FAIL line printed), as every other command',
    );

    // ---- a failing bar, accepted by name (issue #203) ------------------------------
    // check.json is the fixture's hand-written file (fixtures/scene.ts); each planted one names the bars as check writes
    // them: the loop by loop_max_diff (7, not the 0 LOOP_MAX_BAR requires), CHAIN_LAG by its status FAIL, the seam by a
    // mean of 2 (over SEAM_MEAN_BAR 1.0). By hand, a build red on the loop alone is taken under "loop" and its row
    // records ["loop"]; red on the loop and CHAIN_LAG under "loop" alone leaves CHAIN_LAG not accepted.
    const redOn = (fields: Record<string, unknown>, gate = true): { pass: boolean; checkFields: Record<string, unknown> } => ({ pass: false, checkFields: { gate_spine_html_green: gate, ...fields } });
    // The loop is opened for real in this build (its first idle track's last key moved off its first), so the composed
    // rig's own check measures it red too (SC41).
    const openLoop = (m: Record<string, unknown>): void => {
      const keys = ((m.animations as { idle: { tracks: Array<{ keys: Array<{ v: number[] }> }> } }).idle.tracks[0]).keys;
      keys[keys.length - 1].v = [0.5];
    };
    writeSceneBuild(join(dir, 'loopy'), 'plain', { ...redOn({ loop_max_diff: 7 }), motion: openLoop });
    writeSceneBuild(join(dir, 'twobars'), 'plain', redOn({ loop_max_diff: 7, CHAIN_LAG: { status: 'FAIL' } }));
    writeSceneBuild(join(dir, 'gatered'), 'plain', redOn({ loop_max_diff: 7 }, false));
    writeSceneBuild(join(dir, 'reqred'), 'plain', redOn({ loop_max_diff: 7, requirements: { lines: { reach_tip: { status: 'FAIL' } } } }));
    writeSceneBuild(join(dir, 'seamy'), 'plain', redOn({ seam_mean: 2, seam_px_over_40: 0 }));
    const composeA = (body: Record<string, unknown>, accept: string[] = []): { ok: ComposedScene | null; err: PartsError | null } => {
      let ok: ComposedScene | null = null;
      const err = refusals(() => {
        ok = composeFromFiles(scene(body), undefined, undefined, accept);
      });
      return { ok, err };
    };
    const withPlain = (build: string, accept?: unknown): Record<string, unknown> => two({ characters: [{ id: 'plain', build, offset: [0, 20], ...(accept === undefined ? {} : { accept }) }, { id: 'reach', build: 'reach', offset: [50, 10] }] });
    const rowOf = (c: ComposedScene | null, id: string): Record<string, unknown> | undefined => c?.report.characters.find((x) => x.id === id) as Record<string, unknown> | undefined;
    const sceneBytes = (c: ComposedScene | null): string => (c === null ? '' : rigJsonText(c.rig) + rigJsonText(c.motion) + rigJsonText({ ...c.report, scene: '' }));

    const loopBare = composeA(withPlain('loopy'));
    const loopCli = composeA(withPlain('loopy'), ['loop']);
    const loopFile = composeA(withPlain('loopy', ['loop']));
    const greenAccepting = composeA(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20], accept: ['loop'] }, { id: 'reach', build: 'reach', offset: [50, 10], accept: ['seam', 'CHAIN_LAG'] }] }), ['TEXTURE_STRETCH']);
    const cliRow = rowOf(loopCli.ok, 'plain');
    const G0 = good.ok as ComposedScene | null;
    say(
      'SC39_A_BUILD_RED_ON_ONE_NAMED_BAR_COMPOSES_UNDER_ACCEPT_IS_REFUSED_WITHOUT_AND_GREEN_BUILDS_WRITE_THE_SAME_BYTES',
      has(loopBare.err, 'SCENE_BUILD_GREEN', 'character "plain"') &&
        loopCli.err === null && JSON.stringify(cliRow?.accepted) === '["loop"]' && rowOf(loopCli.ok, 'reach')?.accepted === undefined &&
        loopFile.err === null && sceneBytes(loopFile.ok) === sceneBytes(loopCli.ok) &&
        greenAccepting.err === null && G0 !== null && sceneBytes(greenAccepting.ok) === sceneBytes(G0) && !sceneBytes(G0).includes('"accepted"'),
      `red on the loop alone: no accept -> ${codes(loopBare.err)}; --accept loop -> ${loopCli.err === null ? 'composes' : codes(loopCli.err)}, plain's row accepted ${JSON.stringify(cliRow?.accepted)}, reach's ${JSON.stringify(rowOf(loopCli.ok, 'reach')?.accepted)}; the character's own "accept": ["loop"] -> ${loopFile.err === null ? 'composes' : codes(loopFile.err)}, ${sceneBytes(loopFile.ok) === sceneBytes(loopCli.ok) ? 'the same bytes as' : 'different bytes from'} --accept; green builds under accept lists on both characters and --accept TEXTURE_STRETCH -> ${greenAccepting.err === null ? 'composes' : codes(greenAccepting.err)}, rig, motion and scene.json (its path aside) ${G0 !== null && sceneBytes(greenAccepting.ok) === sceneBytes(G0) ? 'byte-identical to' : 'differ from'} the scene without one`,
      'issue #203: an author mid-trial has builds that pose and play but fail a bar they are still working on, and could not look at the scene at all; the build is taken when every failing bar is named, the row says which, and a list that accepts nothing changes no byte',
    );

    const twoOne = composeA(withPlain('twobars'), ['loop']);
    const twoBoth = composeA(withPlain('twobars', ['CHAIN_LAG']), ['loop']);
    const gateRed = composeA(withPlain('gatered'), ['loop']);
    const reqRed = composeA(withPlain('reqred'), ['loop']);
    say(
      'SC40_RED_ON_TWO_BARS_WITH_ONE_NAMED_IS_REFUSED_AND_THE_GATE_AND_A_REQUIREMENT_ARE_NEVER_ACCEPTED',
      has(twoOne.err, 'SCENE_BUILD_GREEN', 'CHAIN_LAG is not accepted') &&
        twoBoth.err === null && JSON.stringify(rowOf(twoBoth.ok, 'plain')?.accepted) === '["loop","CHAIN_LAG"]' &&
        has(gateRed.err, 'SCENE_BUILD_GREEN', 'gate is not accepted (the gate never is)') &&
        has(reqRed.err, 'SCENE_BUILD_GREEN', 'declared requirement(s) "reach_tip" not PASS'),
      `red on the loop and CHAIN_LAG, --accept loop -> ${twoOne.err === null ? 'composes' : problemLine(twoOne.err.problems[0]).slice(0, 220)}; --accept loop joined with the character's "accept": ["CHAIN_LAG"] -> ${twoBoth.err === null ? `composes, accepted ${JSON.stringify(rowOf(twoBoth.ok, 'plain')?.accepted)}` : codes(twoBoth.err)}; the gate red beside the loop -> ${codes(gateRed.err)}; a requirement FAIL beside the loop -> ${codes(reqRed.err)}`,
      'issue #203: a build failing only the named bars is taken, anything else is refused as before and by name; the two lists are joined, so the command line applies to every character and a character adds its own',
    );

    const acceptOut = join(dir, 'composed-accepted');
    const openLoopScene = scene(withPlain('loopy'));
    const accepted = runCli(['compose', '--scene', openLoopScene, '--out', acceptOut, '--accept', 'loop']);
    const refusedLoopOut = join(dir, 'composed-loop-refused');
    const refusedLoop = runCli(['compose', '--scene', scene(withPlain('loopy')), '--out', refusedLoopOut]);
    const seamOut = join(dir, 'composed-seam');
    const seamTaken = runCli(['compose', '--scene', scene(withPlain('seamy')), '--out', seamOut, '--accept', 'seam']);
    const aFig = readJsonFile(join(acceptOut, 'check', 'check.json'));
    const aRep = readJsonFile(join(acceptOut, SCENE_REPORT_FILE));
    const sFig = readJsonFile(join(seamOut, 'check', 'check.json'));
    const sRep = readJsonFile(join(seamOut, SCENE_REPORT_FILE));
    const plainLine = accepted.out.split('\n').find((l) => l.startsWith('[compose]   plain: ')) ?? '';
    const loopFail = accepted.out.split('\n').find((l) => l.startsWith('[check]   FAIL  CHECK_LOOP_CLOSES'));
    const aRow = (aRep?.characters as Array<Record<string, unknown>> | undefined)?.find((c) => c.id === 'plain');
    const sRow = (sRep?.characters as Array<Record<string, unknown>> | undefined)?.find((c) => c.id === 'plain');
    const noComposeReceipt = (out: string) => [REFUSAL_FILE, COMPOSE_RUN_FILE].every(file => !existsSync(join(out, file)));
    say(
      'SC41_THE_COMPOSED_CHECK_STAYS_RED_ON_THE_ACCEPTED_BAR_AND_AN_ACCEPTED_RUN_NEVER_EXITS_0',
      accepted.status === 1 && plainLine.includes('FAILED loop, accepted') && JSON.stringify(aRow?.accepted) === '["loop"]' &&
        typeof aFig?.loop_max_diff === 'number' && aFig.loop_max_diff !== 0 && aFig.PASS === false && loopFail !== undefined &&
        refusedLoop.status === 1 && composeFail(refusedLoop.out, 'SCENE_BUILD_GREEN') !== null && !existsSync(join(refusedLoopOut, 'rig')) &&
        seamTaken.status === 1 && sFig?.PASS === true && seamTaken.out.includes('not green, whatever the composed check reads'),
      `--accept loop on the build whose loop is open -> exit ${accepted.status}; "${plainLine.slice(plainLine.indexOf('; its own check'))}"; scene.json accepted ${JSON.stringify(aRow?.accepted)}; the composed check: loop max |d| ${String(aFig?.loop_max_diff)}, PASS ${String(aFig?.PASS)}, ${(loopFail ?? 'no CHECK_LOOP_CLOSES line').slice(0, 120)}; without --accept -> exit ${refusedLoop.status}, ${composeFail(refusedLoop.out, 'SCENE_BUILD_GREEN') === null ? 'no SCENE_BUILD_GREEN line' : 'SCENE_BUILD_GREEN'}, rig/ written ${existsSync(join(refusedLoopOut, 'rig'))}; --accept seam on a build red on the seam, which the composed rig (no parts.json) cannot measure -> composed check PASS ${String(sFig?.PASS)}, exit ${seamTaken.status}: ${lastLines(seamTaken.out, 1).join('').slice(0, 160)}`,
      'issue #203: nothing is hidden — the composed rig is measured again and reports the bar as it finds it, and a scene taken with a failing bar is a picture to look at, never a green, even where the composed check cannot see the bar',
    );
    say('SC1690_FAILED_CHECK_KEEPS_ITS_VERDICT_WITHOUT_A_COMPOSE_RECEIPT',
      accepted.status === 1 && aFig?.PASS === false && noComposeReceipt(acceptOut),
      `exit ${accepted.status}; check PASS ${aFig?.PASS}; compose receipts absent ${noComposeReceipt(acceptOut)}`,
      'issue #1690: a completed failing check has its own on-disk verdict');
    say('SC1690_ACCEPTED_CHARACTER_KEEPS_ITS_RECORD_WITHOUT_A_COMPOSE_RECEIPT',
      seamTaken.status === 1 && sFig?.PASS === true && isDeepStrictEqual(sRow?.accepted, ['seam']) && noComposeReceipt(seamOut),
      `exit ${seamTaken.status}; check PASS ${sFig?.PASS}; accepted ${JSON.stringify(sRow?.accepted)}; compose receipts absent ${noComposeReceipt(seamOut)}`,
      'issue #203: an accepted failing bar prevents a green receipt even if the composed check passes');

    const seamSource = scene(two());
    const missingTake = 'never-authored';
    const missingTakeRequest = join(dir, 'missing-take-request.json');
    writeFileSync(missingTakeRequest, rigJsonText({ spec: COMPOSE_SEAMS_REQUEST, animation: missingTake, fps: 12 }));
    const missingTakeOut = join(dir, 'missing-take-out');
    const missingTakeRun = runCli(['compose', '--scene', seamSource, '--out', missingTakeOut, '--motion-seams', missingTakeRequest]);
    const missingTakeReport = readComposeRefusal(missingTakeOut);
    const missingTakeCheck = readJsonFile(join(missingTakeOut, 'check', 'check.json'));
    const missingTakeFinding = missingTakeReport?.findings[0];
    say('SC1690_MOTION_SEAMS_REFUSAL_KEEPS_COMPLETED_CHECK_WITHOUT_GREEN_RECEIPT',
      missingTakeRun.status === 1 && missingTakeReport?.stage === 'motion-seams' && missingTakeReport.count === 1 &&
        missingTakeFinding?.code === 'COMPOSE_MOTION_SEAMS_ANIMATION' && missingTakeFinding.object === missingTake &&
        missingTakeFinding.data === null && missingTakeCheck?.PASS === true &&
        existsSync(join(missingTakeOut, 'rig', 'rig.json')) && existsSync(join(missingTakeOut, SCENE_REPORT_FILE)) &&
        !existsSync(join(missingTakeOut, COMPOSE_RUN_FILE)) &&
        missingTakeRun.out.includes(`[compose] ${printedFailLine(missingTakeFinding)}\n`) &&
        missingTakeRun.out.includes('compose: stopped at motion-seams; the composed rig and its check were written'),
      `exit ${missingTakeRun.status}; stage ${missingTakeReport?.stage}; finding ${missingTakeFinding?.code}; take ${missingTakeFinding?.object}; check PASS ${missingTakeCheck?.PASS}`,
      'issue #1690: a missing requested take refuses after check and records a distinct stage');

    const malformedRequest = join(dir, 'malformed-motion-seams-request.json');
    writeFileSync(malformedRequest, rigJsonText({ spec: COMPOSE_SEAMS_REQUEST, animation: 'idle', fps: 0 }));
    const malformedOut = join(dir, 'malformed-motion-seams-out');
    const malformedRun = runCli(['compose', '--scene', seamSource, '--out', malformedOut, '--motion-seams', malformedRequest]);
    say('SC1690_MALFORMED_MOTION_SEAMS_REQUEST_LEAVES_NO_OUTPUT_DIRECTORY',
      malformedRun.status === 1 && malformedRun.out.includes('FAIL  COMPOSE_MOTION_SEAMS_FPS:') && !existsSync(malformedOut),
      `exit ${malformedRun.status}; output directory exists ${existsSync(malformedOut)}`,
      'issue #1690: request validation precedes composition and receipt creation');

    const openPreview = runCli(['compose', '--scene', openLoopScene, '--out', acceptOut, '--accept', 'loop', '--output-profile', 'preview']);
    const previewLoopReport = readJsonFile(join(acceptOut, 'check', 'check.json'));
    const previewLoopFail = openPreview.out.split('\n').find(line => line.startsWith('[check]   FAIL  CHECK_LOOP_CLOSES'));
    say('SC1610_PREVIEW_STILL_FAILS_THE_MEASURED_OPEN_LOOP',
      accepted.status === 1 && aFig?.PASS === false && checkBarIs(aFig, 'loop', 'FAIL') &&
        typeof aFig.loop_max_diff === 'number' && aFig.loop_max_diff > 0 && loopFail !== undefined &&
        openPreview.status === 1 && previewLoopReport?.PASS === false && checkBarIs(previewLoopReport, 'loop', 'FAIL') &&
        previewLoopReport.loop_max_diff === aFig.loop_max_diff && previewLoopFail === loopFail &&
        !existsSync(join(acceptOut, 'check', 'idle_frames')),
      `full/preview exit ${accepted.status}/${openPreview.status}; loop max ${aFig?.loop_max_diff}/${previewLoopReport?.loop_max_diff}; ` +
        (previewLoopFail ?? lastLines(openPreview.out, 3).join(' | ')),
      'issue #1610: the accepted source build has a genuinely open idle; the composed check measures the same failure in preview');

    const baseOutcomes = { ...checkBarOutcomes(aFig), loop: { status: 'PASS' } };
    const versionedWith = (over: Record<string, unknown>, extra: Record<string, unknown> = {}, gate = true) =>
      redOn({ spec: 'rig-parts-check/1', bar_outcomes: { ...baseOutcomes, ...(gate ? {} : { gate: { status: 'FAIL' } }), ...over }, ...extra }, gate);
    writeSceneBuild(join(dir, 'loopy-versioned'), 'plain', versionedWith({ loop: { status: 'FAIL' } }, { loop_max_diff: 7 }));
    writeSceneBuild(join(dir, 'reqred-versioned'), 'plain', versionedWith({ loop: { status: 'FAIL' } }, { loop_max_diff: 7, requirements: { lines: { reach_tip: { status: 'FAIL' } } } }));
    writeSceneBuild(join(dir, 'gatered-versioned'), 'plain', versionedWith({ loop: { status: 'FAIL' } }, { loop_max_diff: 7 }, false));
    const versionedLoop = composeA(withPlain('loopy-versioned'), ['loop']);
    const versionedRequirement = composeA(withPlain('reqred-versioned'), ['loop']);
    const versionedGate = composeA(withPlain('gatered-versioned'), ['loop']);
    say('SC1372_COMPOSE_KEEPS_LEGACY_ACCEPTANCE_ON_VERSIONED_REPORTS',
      checkBarIs(aFig, 'loop', 'FAIL') && aFig?.spec === 'rig-parts-check/1' &&
        versionedLoop.err === null && JSON.stringify(rowOf(versionedLoop.ok, 'plain')?.accepted) === '["loop"]' &&
        has(versionedRequirement.err, 'SCENE_BUILD_GREEN', 'declared requirement(s) "reach_tip" not PASS') &&
        has(versionedGate.err, 'SCENE_BUILD_GREEN', 'gate is not accepted (the gate never is)'),
      JSON.stringify({ accepted: rowOf(versionedLoop.ok, 'plain')?.accepted, gate: codes(versionedGate.err), requirement: codes(versionedRequirement.err) }),
      'On a rig-parts-check/1 report declaring loop FAIL, compose accepts the named loop failure and refuses a failed gate or a named requirement.');

    // Call the reader directly so SCENE_ACCEPT_KNOWN cannot mask a gate bypass.
    const gateProbe = (gate: unknown, row: 'PASS' | 'FAIL' | 'absent' | 'legacy', accept: string[], own: string[] = []) => {
      const build = 'gate-probe';
      const buildDir = join(dir, build);
      const bar_outcomes = { loop: { status: 'FAIL' }, ...(row === 'absent' ? {} : { gate: { status: row } }) };
      writeSceneBuild(buildDir, 'plain', redOn({
        loop_max_diff: 7, gate_spine_html_green: gate,
        ...(row === 'legacy' ? {} : { spec: 'rig-parts-check/1', bar_outcomes }),
      }));
      const problems: Problem[] = [];
      const result = readCharacterBuild({ id: 'plain', build, buildDir, offset: [0, 20], scale: 1, accept: own }, problems, accept);
      return result === null ? problems.map(p => p.code).join(',') : result.accepted.join(',');
    };
    const bothBars = ['gate', 'loop'];
    for (const row of ['PASS', 'absent', 'FAIL', 'legacy'] as const) {
      const control = gateProbe(true, row, ['loop']);
      const probes = [false, undefined, 'true', 1].map(value => gateProbe(value, row, ['loop']));
      probes.push(gateProbe(false, row, bothBars), gateProbe(false, row, [], bothBars));
      say(`SC1779_GATE_${row.toUpperCase()}_REQUIRES_TRUE`,
        control === (row === 'FAIL' ? 'SCENE_BUILD_GREEN' : 'loop') && probes.every(code => code === 'SCENE_BUILD_GREEN'),
        JSON.stringify({ control, probes }),
        'Only a green gate permits accepting loop. Neither accept list can waive the gate.');
    }

    // Issue #1373: compose reads bar_outcomes on rig-parts-check/1 reports and keeps barsNotMet on unversioned reports.
    const setupFailBlock = { status: 'FAIL', rgb_tolerance: 0, regions: [{ name: 'face', box: [0, 0, 10, 10], pixels: 100, diff_pixels: 5, max_pixels: 0, status: 'FAIL' }] };
    const stretchSkipBlock = { status: 'SKIP', reason: 'no idle frame shows any of the rig\'s 1 mesh(es): "cloth"' };
    writeSceneBuild(join(dir, 'setup-fail-alone'), 'plain', versionedWith({ SETUP_MATCHES_PAINTING: { status: 'FAIL' } }, { SETUP_MATCHES_PAINTING: setupFailBlock }));
    writeSceneBuild(join(dir, 'setup-fail-beside'), 'plain', versionedWith({ loop: { status: 'FAIL' }, SETUP_MATCHES_PAINTING: { status: 'FAIL' } }, { loop_max_diff: 7, SETUP_MATCHES_PAINTING: setupFailBlock }));
    writeSceneBuild(join(dir, 'stretch-skip-fail-alone'), 'plain', versionedWith({ TEXTURE_STRETCH: { status: 'FAIL' } }, { TEXTURE_STRETCH: stretchSkipBlock }));
    writeSceneBuild(join(dir, 'stretch-skip-fail-beside'), 'plain', versionedWith({ loop: { status: 'FAIL' }, TEXTURE_STRETCH: { status: 'FAIL' } }, { loop_max_diff: 7, TEXTURE_STRETCH: stretchSkipBlock }));
    const setupAlone = composeA(withPlain('setup-fail-alone'), ['loop']);
    const setupBeside = composeA(withPlain('setup-fail-beside'), ['loop']);
    const stretchAlone = composeA(withPlain('stretch-skip-fail-alone'), ['loop']);
    const stretchBeside = composeA(withPlain('stretch-skip-fail-beside'), ['loop']);
    const stretchAcceptedAlone = composeA(withPlain('stretch-skip-fail-alone'), ['TEXTURE_STRETCH']);
    const wantRefusal = (failedList: string, notAccepted: string): string =>
      `SCENE_BUILD_GREEN: character "plain" (${failedList.includes('loop') ? (failedList.includes('SETUP') ? 'setup-fail-beside' : 'stretch-skip-fail-beside') : (failedList.includes('SETUP') ? 'setup-fail-alone' : 'stretch-skip-fail-alone')}) — check/check.json says PASS false, gate_spine_html_green true, the bar(s) not met ${failedList}; accepted loop, and ${notAccepted} is not accepted — a build whose own check fails only accepted bars is required`;
    // Plant that restores the legacy reading (removing spec so compose falls back to barsNotMet): before #1373,
    // setup-fail-beside and stretch-skip-fail-beside were both accepted under --accept loop without naming the second red bar.
    writeSceneBuild(join(dir, 'setup-fail-beside-legacy-plant'), 'plain', redOn({ loop_max_diff: 7, SETUP_MATCHES_PAINTING: setupFailBlock }));
    writeSceneBuild(join(dir, 'stretch-skip-fail-beside-legacy-plant'), 'plain', redOn({ loop_max_diff: 7, TEXTURE_STRETCH: stretchSkipBlock }));
    const plantSetupLegacy = composeA(withPlain('setup-fail-beside-legacy-plant'), ['loop']);
    const plantStretchLegacy = composeA(withPlain('stretch-skip-fail-beside-legacy-plant'), ['loop']);
    const setupBesideCheck = readJsonFile(join(dir, 'setup-fail-beside', 'check', 'check.json')) ?? {};
    const stretchBesideCheck = readJsonFile(join(dir, 'stretch-skip-fail-beside', 'check', 'check.json')) ?? {};
    const wantLegacyTwoOne = 'SCENE_BUILD_GREEN: character "plain" (twobars) — check/check.json says PASS false, gate_spine_html_green true, the bar(s) not met loop, CHAIN_LAG; accepted loop, and CHAIN_LAG is not accepted — a build whose own check fails only accepted bars is required';
    say('SC1373_VERSIONED_BAR_OUTCOMES_REFUSE_UNACCEPTED_DECLARED_FAIL_BARS_AND_KEEP_LEGACY_WITHOUT_SPEC',
      setupAlone.err?.problems.length === 1 && problemLine(setupAlone.err.problems[0]) === wantRefusal('SETUP_MATCHES_PAINTING', 'SETUP_MATCHES_PAINTING') &&
        setupBeside.err?.problems.length === 1 && problemLine(setupBeside.err.problems[0]) === wantRefusal('loop, SETUP_MATCHES_PAINTING', 'SETUP_MATCHES_PAINTING') &&
        stretchAlone.err?.problems.length === 1 && problemLine(stretchAlone.err.problems[0]) === wantRefusal('TEXTURE_STRETCH', 'TEXTURE_STRETCH') &&
        stretchBeside.err?.problems.length === 1 && problemLine(stretchBeside.err.problems[0]) === wantRefusal('loop, TEXTURE_STRETCH', 'TEXTURE_STRETCH') &&
        stretchAcceptedAlone.err === null && JSON.stringify(rowOf(stretchAcceptedAlone.ok, 'plain')?.accepted) === '["TEXTURE_STRETCH"]' &&
        JSON.stringify(checkBarsFailed(setupBesideCheck)) === '["loop","SETUP_MATCHES_PAINTING"]' && JSON.stringify(barsNotMet(setupBesideCheck)) === '["loop"]' &&
        JSON.stringify(checkBarsFailed(stretchBesideCheck)) === '["loop","TEXTURE_STRETCH"]' && JSON.stringify(barsNotMet(stretchBesideCheck)) === '["loop"]' &&
        plantSetupLegacy.err === null && JSON.stringify(rowOf(plantSetupLegacy.ok, 'plain')?.accepted) === '["loop"]' &&
        plantStretchLegacy.err === null && JSON.stringify(rowOf(plantStretchLegacy.ok, 'plain')?.accepted) === '["loop"]' &&
        twoOne.err?.problems.length === 1 && problemLine(twoOne.err.problems[0]) === wantLegacyTwoOne,
      `setup alone: ${setupAlone.err?.problems[0] ? problemLine(setupAlone.err.problems[0]) : 'accepted'}; setup beside loop: ${setupBeside.err?.problems[0] ? problemLine(setupBeside.err.problems[0]) : 'accepted'}; stretch (legacy SKIP) alone: ${stretchAlone.err?.problems[0] ? problemLine(stretchAlone.err.problems[0]) : 'accepted'}; stretch beside loop: ${stretchBeside.err?.problems[0] ? problemLine(stretchBeside.err.problems[0]) : 'accepted'}; stretch accepted alone: ${JSON.stringify(rowOf(stretchAcceptedAlone.ok, 'plain')?.accepted)}; legacy plant accepted=${plantSetupLegacy.err === null && plantStretchLegacy.err === null}; unversioned twobars exact=${twoOne.err?.problems[0] ? problemLine(twoOne.err.problems[0]) === wantLegacyTwoOne : false}`,
      'issue #1373: on rig-parts-check/1 reports compose reads bar_outcomes (catching SETUP_MATCHES_PAINTING and degenerate-edge TEXTURE_STRETCH with legacy status SKIP), while reports without the spec keep barsNotMet byte-for-byte');

    const badCli = composeA(two(), ['LOOP', 'gate', '']);
    const badFile = composeA(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20], accept: ['CHECK_LOOP_CLOSES'] }, { id: 'reach', build: 'reach', offset: [50, 10], accept: 'loop' }] }));
    const badRun = runCli(['compose', '--scene', scene(two()), '--out', join(dir, 'composed-bad-accept'), '--accept', 'loop,nope']);
    say(
      'SC42_AN_ACCEPT_NAME_THAT_IS_NO_BAR_CHECK_HOLDS_A_BUILD_TO_IS_REFUSED_BY_NAME',
      has(badCli.err, 'SCENE_ACCEPT_KNOWN', '--accept[0] — is "LOOP"') && has(badCli.err, 'SCENE_ACCEPT_KNOWN', "--accept[1] — is \"gate\", rig-c's gate") && has(badCli.err, 'SCENE_ACCEPT_KNOWN', '--accept[2] — is ""') &&
        has(badFile.err, 'SCENE_ACCEPT_KNOWN', 'scene.characters[0].accept[0] — is "CHECK_LOOP_CLOSES"') && has(badFile.err, 'SCENE_FIELD_TYPE', 'scene.characters[1].accept') &&
        badRun.status === 1 && (composeFail(badRun.out, 'SCENE_ACCEPT_KNOWN') ?? '').includes('--accept[1] — is "nope"'),
      `--accept LOOP,gate,"" -> ${badCli.err?.problems.length ?? 0} problem(s): ${badCli.err === null ? 'none' : problemLine(badCli.err.problems[0]).slice(0, 200)}; a character's accept ["CHECK_LOOP_CLOSES"] and another's "loop" -> ${codes(badFile.err)}; on the command line, --accept loop,nope -> exit ${badRun.status}, ${(composeFail(badRun.out, 'SCENE_ACCEPT_KNOWN') ?? 'no line').slice(0, 120)}`,
      "issue #203: never invent a value — a misspelt bar, a problem code in place of the bar's name, or the gate would otherwise accept nothing, or everything, silently; the names are check's own BARS list less the gate",
    );

    // The source check is planted, as in SC39-42; compose still gates and checks the actual composed rig.
    // A 10x6 root GAP is 60 cells, above its longer-side floor10. No new seam rendering is claimed here.
    const rootLine = motionSeamLine([{
      pair: 'coat|upperarm_r', a: 'coat', b: 'upperarm_r', declared: ['body root arm_r'],
      root: { limb: 'arm_r', bone: 'arm_r0', parent: 'chest' },
    }], ['idle'], 12, [{ pair: 'coat|upperarm_r', animation: 'idle', status: 'read', drawn: 13, banded: 13,
      opens: [12], px: [60], max_px: 60, under_floor: [],
      worst: { kind: 'gap', index: 12, px: 60, cell: 1, box: [37, 4, 47, 10] },
    }]);
    const rootFields = { [MOTION_SEAM_LINE]: rootLine };
    writeSceneBuild(join(dir, 'root-red'), 'plain', redOn(rootFields));
    writeSceneBuild(join(dir, 'root-gate-red'), 'plain', redOn(rootFields, false));
    writeSceneBuild(join(dir, 'root-ungated'), 'plain', {
      ...redOn(rootFields), rig: r => ((r.slots as Array<Record<string, unknown>>)[0].attachment = 'ghost'),
    });
    const rootSource = join(dir, 'root-red', 'check', 'check.json');
    const rootBefore = readFileSync(rootSource, 'utf8');
    const rootOut = join(dir, 'composed-root-accepted');
    const rootAccepted = runCli(['compose', '--scene', scene(withPlain('root-red')), '--out', rootOut, '--accept', MOTION_SEAM_LINE]);
    const rootBareOut = join(dir, 'composed-root-refused');
    const rootBare = runCli(['compose', '--scene', scene(withPlain('root-red')), '--out', rootBareOut]);
    const rootGateOut = join(dir, 'composed-root-gate-red');
    const rootGate = runCli(['compose', '--scene', scene(withPlain('root-gate-red')), '--out', rootGateOut, '--accept', MOTION_SEAM_LINE]);
    const rootGateNameOut = join(dir, 'composed-root-gate-name');
    const rootGateName = runCli(['compose', '--scene', scene(withPlain('root-red')), '--out', rootGateNameOut, '--accept', MOTION_SEAM_LINE + ',gate']);
    const rootUngatedOut = join(dir, 'composed-root-ungated');
    const rootUngated = runCli(['compose', '--scene', scene(withPlain('root-ungated')), '--out', rootUngatedOut, '--accept', MOTION_SEAM_LINE]);
    const rootReport = readJsonFile(join(rootOut, SCENE_REPORT_FILE));
    const rootAcceptedRow = (rootReport?.characters as Array<Record<string, unknown>> | undefined)?.find(c => c.id === 'plain');
    const rootComposedCheck = readJsonFile(join(rootOut, 'check', 'check.json'));
    say(
      'SC46_ROOT_SEAM_FAIL_CAN_BE_PREVIEWED_BY_NAME_BUT_NEVER_GREEN_OR_WITHOUT_RIGC_GATE',
      rootLine.roots?.status === 'FAIL' &&
        rootAccepted.status === 1 && rootAccepted.out.includes('FAILED SEAM_OVER_MOTION, accepted') &&
        rootAccepted.out.includes('not green, whatever the composed check reads') &&
        /^\[compose\]   rigc build --profile rig-play --pack\b[^\n]*: exit 0$/m.test(rootAccepted.out) &&
        JSON.stringify(rootAcceptedRow?.accepted) === JSON.stringify([MOTION_SEAM_LINE]) && rootComposedCheck?.PASS === true &&
        readFileSync(rootSource, 'utf8') === rootBefore && readJsonFile(rootSource)?.PASS === false &&
        barsNotMet(readJsonFile(rootSource) ?? {}).join(',') === MOTION_SEAM_LINE &&
        rootBare.status === 1 && composeFail(rootBare.out, 'SCENE_BUILD_GREEN') !== null && !existsSync(join(rootBareOut, 'rig')) &&
        rootGate.status === 1 && (composeFail(rootGate.out, 'SCENE_BUILD_GREEN') ?? '').includes('gate is not accepted (the gate never is)') && !existsSync(join(rootGateOut, 'rig')) &&
        rootGateName.status === 1 && (composeFail(rootGateName.out, 'SCENE_ACCEPT_KNOWN') ?? '').includes('rig-c\'s gate, which is never accepted') && !existsSync(join(rootGateNameOut, 'rig')) &&
        rootUngated.status === 1 && composeFail(rootUngated.out, 'COMPOSE_RIGC_GREEN') !== null && !existsSync(join(rootUngatedOut, 'rig')) && !existsSync(join(rootUngatedOut, SCENE_REPORT_FILE)),
      JSON.stringify({ accepted: { exit: rootAccepted.status, row: rootAcceptedRow?.accepted, composedPASS: rootComposedCheck?.PASS, output: rootAccepted.out },
        sourceUnchanged: readFileSync(rootSource, 'utf8') === rootBefore, withoutAccept: { exit: rootBare.status, refusal: composeFail(rootBare.out, 'SCENE_BUILD_GREEN') },
        sourceGate: { exit: rootGate.status, refusal: composeFail(rootGate.out, 'SCENE_BUILD_GREEN') },
        gateName: { exit: rootGateName.status, refusal: composeFail(rootGateName.out, 'SCENE_ACCEPT_KNOWN') },
        actualGate: { exit: rootUngated.status, refusal: composeFail(rootUngated.out, 'COMPOSE_RIGC_GREEN') } }),
      'issue #686: the documented compose --accept SEAM_OVER_MOTION path previews a root FAIL, preserves its source check and records acceptance; even a green composed check exits1. Neither a failed source gate, accepting gate by name, nor an actual composed rig-c gate refusal can emit a preview rig.',
    );

    // ---- stops on composed characters (issue #431) -------------------------
    {
      const stopPhys = [
        {
          type: 'physics',
          name: 'hem0_phys',
          bone: 'hem0',
          rotate: 1,
          inertia: 0.5,
          strength: 50,
          damping: 0.85,
          wind: 0,
          gravity: 0,
          mass: 1,
          mix: 1,
        },
        {
          type: 'physics',
          name: 'hem1_phys',
          bone: 'hem1',
          rotate: 1,
          inertia: 0.5,
          strength: 50,
          damping: 0.85,
          wind: 0,
          gravity: 0,
          mass: 1,
          mix: 1,
        },
      ];
      const stop1Entry = {
        chain: 'hem',
        links: ['hem0'] as [string],
        against: 'tgt',
        at: [4, 12] as [number, number],
        inward: 0,
        outward: 45,
      };
      const stop2Entry = {
        chain: 'hem',
        links: ['hem0', 'hem1'] as [string, string],
        against: 'tgt',
        at: [4, 12] as [number, number],
        inward: 0,
        outward: 45,
        lower: { inward: 0, outward: 30 },
      };
      const applyStopMotion = (m: Record<string, unknown>): void => {
        const tracks = (
          m.animations as {
            idle: {
              tracks: Array<{
                bone?: string;
                property: string;
                keys: Array<{ t: number; v: number[] }>;
              }>;
            };
          }
        ).idle.tracks;
        for (const t of tracks) {
          if ((t.bone === 'hem0' || t.bone === 'hem0_ctl') && t.property === 'rotate') {
            for (const k of t.keys) k.v = [(k.v[0] ?? 0) * 35];
          } else if ((t.bone === 'hem1' || t.bone === 'hem1_ctl') && t.property === 'rotate') {
            for (const k of t.keys) k.v = [(k.v[0] ?? 0) * 15];
          }
        }
        tracks.push({
          bone: 'tgt',
          property: 'translatex',
          keys: [
            { t: 0, v: [0] },
            { t: 1, v: [8] },
            { t: 2, v: [0] },
            { t: 3, v: [-8] },
            { t: 4, v: [0] },
          ],
        });
      };
      const writeStopBuild = (
        outDir: string,
        stops: unknown[] | undefined,
        constraints: unknown[],
      ): void => {
        const raw = {
          ...constraintConfig(constraints),
          ...(stops === undefined ? {} : { stops }),
        };
        const out = buildRig(
          parseConfig(raw as Parameters<typeof parseConfig>[0]),
          rigParts(),
          rigImages(),
        );
        const rig = JSON.parse(rigJsonText(out.rig)) as Record<string, unknown>;
        const motion = JSON.parse(rigJsonText(out.motion)) as Record<string, unknown>;
        applyStopMotion(motion);
        mkdirSync(join(outDir, 'rig', 'images'), { recursive: true });
        for (const [file, img] of out.images) {
          writeFileSync(join(outDir, 'rig', 'images', file), encodePngBytes(img));
        }
        writeFileSync(join(outDir, 'rig', 'rig.json'), rigJsonText(rig));
        writeFileSync(join(outDir, 'rig', 'motion.json'), rigJsonText(motion));
        writeFileSync(
          join(outDir, 'parts.json'),
          serializeParts({ ...rigParts(), scale_rig_per_source: 0.5 }),
        );
        mkdirSync(join(outDir, 'check'), { recursive: true });
        writeFileSync(
          join(outDir, 'check', 'check.json'),
          `${JSON.stringify({ gate_spine_html_green: true, PASS: true }, null, 1)}\n`,
        );
      };
      writeStopBuild(join(dir, 'stop1'), [stop1Entry], stopPhys.slice(0, 1));
      writeStopBuild(join(dir, 'stop2'), [stop2Entry], stopPhys);
      writeStopBuild(join(dir, 'nostop'), undefined, stopPhys.slice(0, 1));

      const stopSceneBody = two({
        characters: [
          { id: 'a', build: 'stop1', offset: [0, 20], scale: 0.5 },
          { id: 'b', build: 'stop2', offset: [50, 10], scale: 1 },
        ],
        order: ['a', 'b'],
      });
      const stopComp = compose(stopSceneBody);
      const stopOut = join(dir, 'composed-stops');
      const stopCli = runCli(['compose', '--scene', scene(stopSceneBody), '--out', stopOut]);
      const stopUnpref =
        stopComp.ok === null
          ? ['not-composed']
          : unprefixedNames(stopComp.ok.rig, stopComp.ok.motion, ['a', 'b'], true);
      const soloStop = compose({
        canvas: { width: 40, height: 40 },
        characters: [{ id: 'solo', build: 'stop2', offset: [0, 0], scale: 1 }],
        order: ['solo'],
      }).ok;
      const soloStopWant = readFileSync(join(dir, 'stop2', 'rig', 'rig.json'), 'utf8');
      const soloStopGot =
        soloStop === null
          ? ''
          : rigJsonText(
              sceneUnrenamed(soloStop.rig, 'solo', sceneCharacterRig('reach').rig.name, false),
            );
      const expectedStops = [
        {
          chain: 'a:hem',
          links: ['a:hem0'],
          against: 'a:tgt',
          at: [2, 6],
          inward: 0,
          outward: 45,
        },
        {
          chain: 'b:hem',
          links: ['b:hem0', 'b:hem1'],
          against: 'b:tgt',
          at: [4, 12],
          inward: 0,
          outward: 45,
          lower: { inward: 0, outward: 30 },
        },
      ];
      say(
        'SC43_COMPOSE_CARRIES_1_LINK_AND_2_LINK_STOPS_WITH_PREFIXED_NAMES_AND_SCALED_AGAINST_LOCAL_OFFSET',
        stopComp.err === null &&
          stopCli.status === 0 &&
          stopUnpref.length === 0 &&
          scaledStop(stop1Entry, 1) === stop1Entry &&
          JSON.stringify(stopComp.ok?.rig.stops) === JSON.stringify(expectedStops) &&
          soloStopWant === soloStopGot,
        `compose exit ${stopCli.status}; unprefixed: ${stopUnpref.length === 0 ? 'none' : stopUnpref.join(', ')}; stops: ${JSON.stringify(stopComp.ok?.rig.stops)}; solo identity: ${soloStopWant === soloStopGot ? 'byte-identical' : firstLineDiff(soloStopWant, soloStopGot) ?? 'differs'}`,
        'issue #431: stops are part of rig-c RigInput and must compose with prefixed chain/links/against names and against-local contact offsets scaled by the character scale',
      );

      // SC44: pose verification across the idle cycle — each composed member's
      // stop-driven bone world rotation matches its standalone build at every
      // frame, differs from the unclamped build, and diverges when stop.at is
      // left unscaled at scale 0.5.
      interface PoseGeom {
        frames: Array<{
          bones: Array<{
            name: string;
            a: number;
            c: number;
          }>;
        }>;
      }
      const rigcBin = findRigc(ROOT, process.env.PATH ?? '');
      const renderGeom = (rigDir: string, label: string): PoseGeom => {
        const bDir = join(dir, `build-${label}`);
        const rDir = join(dir, `render-${label}`);
        const bRes = spawnSync(
          rigcBin,
          [
            'build',
            '--rig',
            join(rigDir, 'rig.json'),
            '--motion',
            join(rigDir, 'motion.json'),
            '--out',
            bDir,
            ...packedBuildArgs(DEFAULT_PACK_MODE),
          ],
          { encoding: 'utf8', maxBuffer: 1 << 26 },
        );
        if (bRes.status !== 0) {
          throw new Error(`rigc build (${label}) failed: ${bRes.stdout}\n${bRes.stderr}`);
        }
        const rRes = spawnSync(
          rigcBin,
          [
            'render',
            '--candidate',
            bDir,
            '--animation',
            'idle',
            '--fps',
            '12',
            '--geometry',
            '--out',
            rDir,
          ],
          { encoding: 'utf8', maxBuffer: 1 << 26 },
        );
        if (rRes.status !== 0) {
          throw new Error(`rigc render (${label}) failed: ${rRes.stdout}\n${rRes.stderr}`);
        }
        return JSON.parse(readFileSync(join(rDir, 'idle', 'geometry.json'), 'utf8')) as PoseGeom;
      };
      const g1 = renderGeom(join(dir, 'stop1', 'rig'), 'g1');
      const g2 = renderGeom(join(dir, 'stop2', 'rig'), 'g2');
      const gNo = renderGeom(join(dir, 'nostop', 'rig'), 'gno');
      const gComp = JSON.parse(
        readFileSync(join(stopOut, 'check', 'idle_frames', 'idle', 'geometry.json'), 'utf8'),
      ) as PoseGeom;
      const rotSeries = (g: PoseGeom, boneName: string): number[] =>
        g.frames.map((f) => {
          const b = f.bones.find((x) => x.name === boneName);
          if (!b) throw new Error(`missing bone ${boneName}`);
          return (Math.atan2(b.c, b.a) * 180) / Math.PI;
        });
      const maxDiff = (xs: number[], ys: number[]): number =>
        xs.reduce((m, x, i) => Math.max(m, Math.abs(x - (ys[i] ?? 0))), 0);
      const s1Rot = rotSeries(g1, 'hem0_d');
      const s2Rot0 = rotSeries(g2, 'hem0_d');
      const s2Rot1 = rotSeries(g2, 'hem1_d');
      const noRot = rotSeries(gNo, 'hem0');
      const compARot = rotSeries(gComp, 'a:hem0_d');
      const compBRot0 = rotSeries(gComp, 'b:hem0_d');
      const compBRot1 = rotSeries(gComp, 'b:hem1_d');
      const diffA = maxDiff(s1Rot, compARot);
      const diffB0 = maxDiff(s2Rot0, compBRot0);
      const diffB1 = maxDiff(s2Rot1, compBRot1);
      const clampDelta = maxDiff(s1Rot, noRot);

      const unscaledRigDir = join(dir, 'composed-stops-unscaled');
      cpSync(join(stopOut, 'rig'), unscaledRigDir, { recursive: true });
      const unscaledRig = JSON.parse(
        readFileSync(join(unscaledRigDir, 'rig.json'), 'utf8'),
      ) as RigSpec;
      if (unscaledRig.stops?.[0]) {
        unscaledRig.stops[0].at = [4, 12];
      }
      writeFileSync(join(unscaledRigDir, 'rig.json'), rigJsonText(unscaledRig));
      const gUnscaled = renderGeom(unscaledRigDir, 'gunscaled');
      const unscaledDelta = maxDiff(s1Rot, rotSeries(gUnscaled, 'a:hem0_d'));

      say(
        'SC44_COMPOSED_STOP_CLAMPING_MATCHES_STANDALONE_WORLD_ROTATIONS_UNDER_OFFSET_AND_SCALE_AND_DIVERGES_IF_AT_IS_UNSCALED',
        diffA < 1e-3 &&
          diffB0 < 1e-3 &&
          diffB1 < 1e-3 &&
          clampDelta > 5 &&
          unscaledDelta > 2,
        `max |d rot|: a:hem0_d vs standalone ${diffA.toFixed(6)} deg, b:hem0_d ${diffB0.toFixed(6)} deg, b:hem1_d ${diffB1.toFixed(6)} deg; clamped vs unclamped ${clampDelta.toFixed(2)} deg; unscaled at [4, 12] on scale 0.5 character -> ${unscaledDelta.toFixed(2)} deg error`,
        'issue #431: stop.at is in the against bone local frame, so scaling by character scale (and not shifting by scene offset) preserves the stop aim geometry across every posed frame',
      );

      // SC45: planted malformed stops and unresolvable/other-character/root
      // references in stops are all collected and refused by name.
      writeSceneBuild(join(dir, 'stop-bad-shape'), 'reach', {
        rig: (r) => {
          r.stops = [
            {
              chain: 'hem',
              links: ['hem0'],
              against: 'tgt',
              at: [4, 12],
              inward: 30,
              outward: 10,
              extra: 1,
              lower: { inward: 0, outward: 10 },
            },
            {
              chain: 'hem2',
              links: ['hem0', 'hem1'],
              against: 'tgt',
              at: [4, 12],
              inward: 0,
              outward: 20,
            },
          ];
        },
      });
      writeSceneBuild(join(dir, 'stop-bad-ref'), 'plain', {
        rig: (r) => {
          r.stops = [
            {
              chain: 'hem',
              links: ['root'],
              against: 'tgt',
              at: [4, 12],
              inward: 0,
              outward: 45,
            },
            {
              chain: 'hem2',
              links: ['ghost_link'],
              against: 'ghost_against',
              at: [4, 12],
              inward: 0,
              outward: 45,
            },
          ];
        },
      });
      const badStopShape = compose(
        two({
          characters: [
            { id: 'a', build: 'stop-bad-shape', offset: [0, 20] },
            { id: 'b', build: 'reach', offset: [50, 10] },
          ],
          order: ['a', 'b'],
        }),
      );
      const badStopRef = compose(
        two({
          characters: [
            { id: 'a', build: 'stop-bad-ref', offset: [0, 20] },
            { id: 'b', build: 'reach', offset: [50, 10] },
          ],
          order: ['a', 'b'],
        }),
      );
      say(
        'SC45_MALFORMED_STOP_FIELDS_OTHER_CHARACTER_STOP_BONES_UNKNOWN_STOP_BONES_AND_ROOT_IN_STOPS_ARE_REFUSED_BY_NAME',
        has(badStopShape.err, 'SCENE_BUILD_FIELD_KNOWN', 'stops[0].extra') &&
          has(badStopShape.err, 'SCENE_BUILD_FIELD_KNOWN', 'is 30, above outward 10; inward <= outward is required') &&
          has(badStopShape.err, 'SCENE_BUILD_FIELD_KNOWN', 'on a 1-link stop; lower holds the links below the first') &&
          has(badStopShape.err, 'SCENE_BUILD_FIELD_KNOWN', 'is absent and required when the stop holds 2 links') &&
          has(badStopRef.err, 'SCENE_NAME_PREFIXED', 'character "a" rig.json stops[0] (stop "hem").against') &&
          has(badStopRef.err, 'SCENE_ROOT_SHARED', 'character "a" rig.json stops[0] (stop "hem")') &&
          has(badStopRef.err, 'SCENE_NAME_RESOLVES', 'character "a" rig.json stops[1] (stop "hem2").links[0]') &&
          has(badStopRef.err, 'SCENE_NAME_RESOLVES', 'character "a" rig.json stops[1] (stop "hem2").against'),
        `bad shape -> ${codes(badStopShape.err)} (${badStopShape.err?.problems.length ?? 0}); bad refs -> ${codes(badStopRef.err)} (${badStopRef.err?.problems.length ?? 0})`,
        'issue #431: every stop shape fault, bone belonging to another character, unresolvable bone reference, and shared-root reference in stops is collected and refused with its rule and field name',
      );
    }
    // #1344: only turn-emitted models are admitted; all plants alter generated JSON, never source.
    {
      const turn = writeTurnSceneBuild(join(dir, 'turn'), { motion: (m) => {
        const a = (m.animations as Record<string, { tracks: Array<{ group?: string; keys: Array<Record<string, unknown>> }>; deform?: Array<{ skin?: string }> }>).turn;
        const group = a.tracks.find(t => t.group === 'turn_units');
        if (group !== undefined) group.keys.find(k => k.t !== undefined && Array.isArray(k.v))!.v = { ear_r: [0], ear_l: [0] };
        if (a.deform !== undefined) a.deform[0].skin = 'default';
      } });
      const body = { canvas: { width: 160, height: 80 }, characters: [{ id: 'a', build: 'turn', offset: [0, 0] }, { id: 'b', build: 'turn', offset: [80, 0], scale: 0.5 }], order: ['a', 'b'] };
      const files = ['rig/rig.json', 'rig/motion.json', 'parts.json'];
      const before = files.map(p => createHash('sha256').update(readFileSync(join(turn, p))).digest('hex'));
      const composed = compose(body), C = composed.ok;
      const out = join(dir, 'turn-composed');
      const run = runCli(['compose', '--scene', scene(body), '--out', out]);
      const motion = C?.motion as unknown as { animations: Record<string, { tracks: Array<{ group?: string; keys: Array<{ v?: unknown; derive?: { depth: number | Record<string, number>; carried?: number; degrees: number } }> }>; deform?: Array<{ skin?: string; slot: string; attachment: string; keys: Array<{ vertices?: number[] }> }> }> } | undefined;
      const a = motion?.animations['a:turn'], b = motion?.animations['b:turn'];
      const leftovers = C === null ? ['not composed'] : unprefixedNames(C.rig, C.motion, ['a', 'b'], false);
      const gate = readJsonFile(join(out, 'check', 'check.json'));
      const turnRig = JSON.parse(readFileSync(join(turn, 'rig', 'rig.json'), 'utf8')) as RigSpec;
      const sourceCombinations = turnRig.invariants?.deformSliderCombinations ?? [];
      const expectedCombinations = ['a', 'b'].flatMap(id => sourceCombinations.map(({ inputs }) => ({
        inputs: inputs.map(({ slider, value }) => ({ slider: `${id}:${slider}`, value })),
      })));
      const sceneCombinations = C?.rig.invariants?.deformSliderCombinations;
      say('SC53_TWO_TURN_CHARACTERS_GATE_WITH_PREFIXED_NESTED_REFERENCES',
        run.status === 0 && gate?.PASS === true && C !== null && leftovers.length === 0 &&
          (C.rig.constraints ?? []).filter(c => c.type === 'slider').every(c => String(c.animation).startsWith(String(c.name).startsWith('a:') ? 'a:' : 'b:')) && a?.deform?.[0].skin === 'default' &&
          sourceCombinations.length > 0 && JSON.stringify(sceneCombinations) === JSON.stringify(expectedCombinations),
        `exit ${run.status}; gate ${String(gate?.gate_spine_html_green)}; entry ${JSON.stringify(gate?.rigc_entry)}; unprefixed ${leftovers.join('; ') || 'none'}; shared skin ${a?.deform?.[0].skin}; ${sourceCombinations.length} source tuples, ${sceneCombinations?.length ?? 0} scene tuples`,
        'Turn references stay inside each character, including the slider combinations and their original input angles.');
      const da = a?.tracks.find(t => t.group === 'a:turn_units')?.keys.find(k => k.derive)?.derive;
      const db = b?.tracks.find(t => t.group === 'b:turn_units')?.keys.find(k => k.derive)?.derive;
      const va = a?.deform?.find(d => d.slot === 'a:hair_back')?.keys.find(k => k.vertices)?.vertices;
      const vb = b?.deform?.find(d => d.slot === 'b:hair_back')?.keys.find(k => k.vertices)?.vertices;
      const values = a?.tracks.find(t => t.group === 'a:turn_units')?.keys.find(k => k.v !== undefined && !Array.isArray(k.v))?.v;
      say('SC54_TURN_DEPTHS_CARRIED_LENGTHS_AND_DEFORM_OFFSETS_SCALE_BUT_DEGREES_DO_NOT',
        da !== undefined && db !== undefined && typeof da.depth === 'object' && typeof db.depth === 'object' &&
          db.depth['b:ear_r'] === da.depth['a:ear_r'] / 2 && db.carried === (da.carried ?? 0) / 2 && db.degrees === da.degrees &&
          va !== undefined && vb !== undefined && va.length === vb.length && va.some(v => v !== 0) && va.every((v, i) => Math.abs(v / 2 - vb[i]) <= 0.000001) &&
          JSON.stringify(values) === JSON.stringify({ 'a:ear_r': [0], 'a:ear_l': [0] }),
        `depth ${JSON.stringify(da?.depth)} -> ${JSON.stringify(db?.depth)}; carried ${da?.carried} -> ${db?.carried}; offsets ${va?.length ?? 0}; member values ${JSON.stringify(values)}`,
        'issue #1344: scalar depths and carried are lengths; map keys are names; angles and times stay');
      const planted = (name: string, opts: Parameters<typeof writeTurnSceneBuild>[1]) => {
        writeTurnSceneBuild(join(dir, name), opts);
        return { ...body, characters: [{ id: 'a', build: name, offset: [0, 0] }] , order: ['a'] };
      };
      const unknownBody = planted('turn-unknown', { motion: (m) => {
        const a = (m.animations as Record<string, { tracks: Array<{ keys: Array<{ derive?: { depth: unknown } }> }> }>).turn;
        const d = a.tracks.flatMap(t => t.keys).find(k => k.derive !== undefined && typeof k.derive.depth === 'object')!.derive!;
        (d.depth as Record<string, number>).ghost = 1;
      } });
      const unknownOut = join(dir, 'turn-unknown-out');
      const unknown = runCli(['compose', '--scene', scene(unknownBody), '--out', unknownOut]);
      say('SC55_UNKNOWN_TURN_MEMBER_IS_REFUSED_BEFORE_EMIT', unknown.status === 1 && unknown.out.includes('SCENE_NAME_RESOLVES') && unknown.out.includes('ghost') && !existsSync(join(unknownOut, 'rig')) && !existsSync(join(unknownOut, SCENE_REPORT_FILE)),
        `exit ${unknown.status}; named ghost ${unknown.out.includes('ghost')}; rig written ${existsSync(join(unknownOut, 'rig'))}`,
        'issue #1344: an unknown nested reference cannot reach emitted output');
      const unsupported = compose(planted('turn-unsupported', { motion: (m) => {
        const a = (m.animations as Record<string, { tracks: Array<{ keys: Array<Record<string, unknown>> }>; deform: Array<{ keys: Array<Record<string, unknown>> }> }>).turn;
        const d = a.tracks.flatMap(t => t.keys).find(k => k.derive !== undefined)!.derive as Record<string, unknown>; d.extra = 1;
        a.deform[0].keys[0] = { t: 0, transform: { kind: 'affine', degrees: 0, depth: true, scale: [1, 1] } };
      } }));
      say('SC56_UNSUPPORTED_DERIVE_AND_DEFORM_TRANSFORM_FIELDS_STILL_REFUSE',
        has(unsupported.err, 'SCENE_BUILD_FIELD_KNOWN', '.derive.extra') && has(unsupported.err, 'SCENE_BUILD_FIELD_KNOWN', '.transform.scale') && has(unsupported.err, 'SCENE_BUILD_FIELD_KNOWN', '.transform.kind'),
        codes(unsupported.err), 'issue #1344: accepting turn does not admit Core models or unknown nested fields');
      const missing = compose(planted('turn-missing', { rig: r => {
        const c = (r.constraints as Array<Record<string, unknown>>).find(c => c.type === 'slider')!; c.animation = 'ghost_animation';
      }, motion: m => {
        const d = (m.animations as Record<string, { deform: Array<Record<string, unknown>> }>).turn.deform[0]; d.slot = 'ghost_slot'; d.attachment = 'ghost_attachment'; d.skin = 'ghost_skin';
      } }));
      say('SC57_SLIDER_ANIMATION_AND_DEFORM_TARGET_MISSES_ARE_NAMED', ['ghost_animation', 'ghost_slot', 'ghost_attachment', 'ghost_skin'].every(n => has(missing.err, 'SCENE_NAME_RESOLVES', n)),
        codes(missing.err), 'issue #1344: animations, slots, attachments and the shared default skin resolve before emit');
      const mutant = C === null ? null : structuredClone(C);
      if (mutant !== null) {
        const comboInput = mutant.rig.invariants?.deformSliderCombinations?.[0]?.inputs[0];
        if (comboInput !== undefined) comboInput.slider = comboInput.slider.slice('a:'.length);
        (mutant.rig.constraints ?? []).find(c => c.type === 'slider')!.animation = 'turn';
        const ma = (mutant.motion.animations as unknown as Record<string, { deform: Array<{ slot: string; attachment: string }>; tracks: Array<{ keys: Array<{ derive?: { depth: unknown } }> }> }> )['a:turn'];
        ma.deform[0].attachment = 'hair_back';
        const d = ma.tracks.flatMap(t => t.keys).find(k => k.derive !== undefined && typeof k.derive.depth === 'object')!.derive!; (d.depth as Record<string, number>).ear_r = 1;
      }
      const caught = mutant === null ? [] : unprefixedNames(mutant.rig, mutant.motion, ['a', 'b'], false);
      say('SC58_PREFIX_TOTALITY_DETECTS_BARE_SLIDER_DEFORM_AND_MEMBER_REFERENCES',
        caught.some(x => x.includes('animation')) && caught.some(x => x.includes('deform attachment')) && caught.some(x => x.includes('key member')) &&
          caught.some(x => x.startsWith('invariants.deformSliderCombinations slider ')),
        caught.join('; '), 'The prefix check reads references inside tracks and slider combinations.');
      const mismatch = compose(planted('turn-wrong-member', { motion: m => {
        const a = (m.animations as Record<string, { tracks: Array<{ keys: Array<{ derive?: { depth: unknown } }> }> }>).turn;
        const d = a.tracks.flatMap(t => t.keys).find(k => k.derive !== undefined && typeof k.derive.depth === 'object')!.derive!; (d.depth as Record<string, number>).head = 1;
      } }));
      const after = files.map(p => createHash('sha256').update(readFileSync(join(turn, p))).digest('hex'));
      say('SC59_A_KNOWN_BONE_OUTSIDE_THE_TRACK_MEMBERS_REFUSES_AND_INPUT_BYTES_STAY', has(mismatch.err, 'SCENE_NAME_RESOLVES', 'not a member') && JSON.stringify(before) === JSON.stringify(after),
        `wrong member ${codes(mismatch.err)}; input hashes unchanged ${JSON.stringify(before) === JSON.stringify(after)}`,
        'issue #1344: a bone existing elsewhere is not a member of this track, and composition never mutates its checked input');
    }
    // #1344 review regression: idle is shared, including when a slider targets it.
    {
      writeSceneBuild(join(dir, 'idle-slider'), 'plain', { rig: r => {
        r.constraints = [{ type: 'slider', name: 'idle_dial', animation: 'idle', bone: 'body', property: 'rotate', from: 0, to: 1, local: true }];
      } });
      const body = two({ characters: [{ id: 'plain', build: 'idle-slider', offset: [0, 20] }], order: ['plain'] });
      const out = join(dir, 'idle-slider-out');
      const run = runCli(['compose', '--scene', scene(body), '--out', out]);
      const C = compose(body).ok;
      const mutant = C === null ? null : structuredClone(C);
      if (mutant !== null) (mutant.rig.constraints ?? []).find(c => c.type === 'slider')!.animation = 'bare_animation';
      const caught = mutant === null ? [] : unprefixedNames(mutant.rig, mutant.motion, ['plain'], true);
      say('SC63_SLIDER_IDLE_STAYS_SHARED_AND_COMPOSES_THROUGH_THE_GATE',
        run.status === 0 && C !== null && (C.rig.constraints ?? []).find(c => c.type === 'slider')?.animation === 'idle' &&
          Object.keys(C.motion.animations).join(',') === 'idle' && unprefixedNames(C.rig, C.motion, ['plain'], true).length === 0 && caught.some(x => x.includes('animation')),
        `compose ${run.status}; slider ${String(C?.rig.constraints?.find(c => c.type === 'slider')?.animation)}; planted bare reference ${caught.join('; ')}; ${sceneBarLines(run.out, join(out, 'check'))}`,
        'issue #1344: idle is the shared scene animation; only other animation names are prefixed, and a bare non-idle reference still fails totality');
    }
    // #1344 widened: invoke the real rig command on the synthetic depth producer inputs.
    {
      const f = sceneTurnFixture(true);
      const input = writeSceneProducerInput(join(dir, 'producer-input'), f);
      const build = join(dir, 'producer-build');
      mkdirSync(build, { recursive: true });
      const rig = runCli(['rig', '--config', input.config, '--parts', input.parts, '--out', join(build, 'rig')]);
      const body = { canvas: { width: 160, height: 80 }, characters: [{ id: 'a', build, offset: [0, 0] }, { id: 'b', build, offset: [80, 0] }], order: ['a', 'b'] };
      const uncheckedBuild = join(dir, 'producer-unchecked');
      if (rig.status === 0) fs.cpSync(join(build, 'rig'), join(uncheckedBuild, 'rig'), { recursive: true });
      mkdirSync(uncheckedBuild, { recursive: true });
      writeFileSync(join(uncheckedBuild, 'parts.json'), serializeParts(f.parts));
      const unchecked = compose({ ...body, characters: [{ id: 'a', build: uncheckedBuild, offset: [0, 0] }], order: ['a'] });
      const checked = rig.status === 0 ? runCli(['check', '--rig', join(build, 'rig'), '--out', join(build, 'check')]) : { status: null, out: 'rig failed' };
      writeFileSync(join(build, 'parts.json'), serializeParts(f.parts));
      const out = join(dir, 'producer-composed');
      const run = checked.status === 0 ? runCli(['compose', '--scene', scene(body), '--out', out]) : { status: null, out: 'check failed' };
      const C = checked.status === 0 ? compose(body).ok : null;
      const source = readJsonFile(join(build, 'rig', 'rig.json')) as unknown as RigSpec | null;
      const generator = C?.rig.skins.default['a:face']?.['a:face'];
      const depth = generator !== undefined && 'generator' in generator ? generator.generator?.depth : undefined;
      say('SC60_REAL_RIG_DEPTH_TURN_PRODUCER_REQUIRES_CHECK_THEN_COMPOSES',
        rig.status === 0 && checked.status === 0 && run.status === 0 && C !== null && source !== null &&
          has(unchecked.err, 'SCENE_BUILD_PRESENT', 'check.json') && unprefixedNames(C.rig, C.motion, ['a', 'b'], false).length === 0 &&
          C.rig.invariants?.meshSlots === (source.invariants?.meshSlots ?? 0) * 2 && C.rig.invariants?.meshTriangles === source.invariants?.meshTriangles && depth?.image === 'a.face_depth.png' &&
          readFileSync(join(out, 'rig', 'images', 'a.face_depth.png')).equals(readFileSync(join(build, 'rig', 'images', 'face_depth.png'))),
        `rig ${rig.status}; unchecked ${codes(unchecked.err)}; check ${checked.status}; compose ${run.status}; budget ${JSON.stringify(C?.rig.invariants)}; depth ${JSON.stringify(depth)}; ${sceneBarLines(run.out, join(out, 'check'))}`,
        'issue #1344: real CLI producer and Core gate, then real check; no hand-written PASS receipt admits this input');
      // Reuse SC60's producer; a generator's named depth image is an input too.
      const recordScene = scene({ ...body, characters: [{ id: 'a', build, offset: [0, 0] }], order: ['a'] });
      const depthPath = join(build, 'rig', 'images', 'face_depth.png');
      let depthBound = false, depthMoved = false, depthMissing = false;
      if (checked.status === 0 && existsSync(depthPath)) {
        const saved = readFileSync(depthPath);
        try {
          const original = composeFromFiles(recordScene).runRecord;
          const entry = original.characters[0].files.find(f => f.path === 'rig/images/face_depth.png');
          depthBound = entry?.sha256 === createHash('sha256').update(saved).digest('hex');
          const changed = Buffer.concat([saved, Buffer.from([1])]);
          writeFileSync(depthPath, changed);
          const next = composeFromFiles(recordScene).runRecord;
          const expected = structuredClone(original);
          const expectedDepth = expected.characters[0].files.find(f => f.path === 'rig/images/face_depth.png');
          if (expectedDepth !== undefined) expectedDepth.sha256 = createHash('sha256').update(changed).digest('hex');
          depthMoved = rigJsonText(expected) === rigJsonText(next) && rigJsonText(original) !== rigJsonText(next);
          rmSync(depthPath);
          const error = refusals(() => composeFromFiles(recordScene));
          depthMissing = has(error, 'SCENE_BUILD_PRESENT', 'face_depth.png');
        } finally { writeFileSync(depthPath, saved); }
      }
      say('SC115_GENERATOR_DEPTH_IMAGE_IS_BOUND_AND_ITS_MUTATION_AND_MISSING_INPUT_ARE_ISOLATED',
        run.status === 0 && depthBound && depthMoved && depthMissing,
        `depth bound ${depthBound}; isolated added byte ${depthMoved}; missing named ${depthMissing}`,
        'issue #1348: reuse the real SC60 producer; the depth filename comes from its skin generator, not a directory inventory');
      const scaled = checked.status === 0 ? compose({ ...body, characters: [{ id: 'a', build, offset: [0, 0], scale: 0.5 }], order: ['a'] }) : { err: null };
      say('SC61_DEPTH_GRID_SCALE_WITHOUT_A_GEOMETRY_SCALE_CONTRACT_IS_REFUSED',
        has(scaled.err, 'SCENE_SCALE_EXACT', 'image-sized depth grid'), codes(scaled.err),
        'issue #1344: a grid is generated in image-sized bind units; scaling its offsets alone is not exact; rebuild at assemble.rig_scale');
      const fold = sceneFoldProducerFixture();
      const foldInput = writeSceneProducerInput(join(dir, 'fold-input'), fold);
      const foldBuild = join(dir, 'fold-build'); mkdirSync(foldBuild, { recursive: true });
      const folded = runCli(['rig', '--config', foldInput.config, '--parts', foldInput.parts, '--out', join(foldBuild, 'rig')]);
      const foldCheck = folded.status === 0 ? runCli(['check', '--rig', join(foldBuild, 'rig'), '--out', join(foldBuild, 'check')]) : { status: null, out: 'rig failed' };
      writeFileSync(join(foldBuild, 'parts.json'), serializeParts(fold.parts));
      const permitted = foldCheck.status === 0 ? compose({ ...body, characters: [{ id: 'a', build: foldBuild, offset: [0, 0] }], order: ['a'] }) : { ok: null, err: null };
      say('SC62_REAL_PRODUCER_INHERIT_AND_FOLD_EXEMPTION_NAMES_ARE_PRESERVED',
        folded.status === 0 && foldCheck.status === 0 && permitted.err === null && permitted.ok?.rig.bones.some(b => b.name === 'a:body' && b.inherit === 'normal') === true && permitted.ok?.rig.invariants?.deformMayFold?.[0]?.slot === 'a:cloth',
        `rig ${folded.status}; check ${foldCheck.status}; refusal ${codes(permitted.err)}; exemption ${JSON.stringify(permitted.ok?.rig.invariants?.deformMayFold)}`,
        'issue #1344: the actual automatic mesh producer emits inherit and the declared fold exemption; no input rig is hand patched');

    }
    // #1352: compose accepts --page-size <px>, forwards it to both packed rigc builds, records pack_mode.page_size
    // only when given, and leaves argv and output bytes unchanged when absent.
    {
      const why = 'issue #1352: compose accepts --page-size <px>, forwards it to rigc build --pack in both the compose gate and check, records pack_mode.page_size in scene.json and check/check.json only when given, and preserves every argv and output byte when absent';
      const widePng = 'wide-plate-2100.png';
      writeFlatPlate(join(dir, widePng), 2100, 60, [48, 64, 80]);
      const wideBody = two();
      delete wideBody.plate;
      const wideScene = scene({
        ...wideBody,
        plates: [{ name: 'backdrop', image: widePng, provenance: 'generated', at: [0, 0], opaque_backdrop: true }],
        order: ['backdrop', 'plain', 'reach'],
      });
      const wideRedOut = join(dir, 'wide-red');
      const wideRed = runCli(['compose', '--scene', wideScene, '--out', wideRedOut]);
      const wideGreenOut = join(dir, 'wide-green-4096');
      const wideGreen = runCli(['compose', '--scene', wideScene, '--out', wideGreenOut, '--page-size', '4096']);
      const wideSceneReport = readJsonFile(join(wideGreenOut, SCENE_REPORT_FILE));
      const wideCheckReport = readJsonFile(join(wideGreenOut, 'check', 'check.json'));
      say(
        'SC97_OVERSIZED_NAMED_PLATE_REFUSES_AT_DEFAULT_PAGE_AND_COMPOSES_WITH_PAGE_SIZE',
        wideRed.status === 1 &&
          composeFail(wideRed.out, 'COMPOSE_RIGC_GREEN') !== null &&
          wideRed.out.includes('CE_ATLAS_REGION_EXCEEDS_PAGE') &&
          !existsSync(join(wideRedOut, 'rig')) &&
          !existsSync(join(wideRedOut, SCENE_REPORT_FILE)) &&
          !existsSync(join(wideRedOut, 'check')) &&
          wideGreen.status === 0 &&
          wideCheckReport?.gate_spine_html_green === true &&
          wideCheckReport?.PASS === true &&
          JSON.stringify(wideSceneReport?.pack_mode) === '{"page_edges":"free","pack_shape":"polygon","page_size":4096}' &&
          JSON.stringify(wideCheckReport?.pack_mode) === '{"page_edges":"free","pack_shape":"polygon","page_size":4096}',
        `2100x60 plate without --page-size -> exit ${wideRed.status}, ${(composeFail(wideRed.out, 'COMPOSE_RIGC_GREEN') ?? '').slice(0, 180)}; with --page-size 4096 -> exit ${wideGreen.status}, scene.json pack_mode=${JSON.stringify(wideSceneReport?.pack_mode)}, check.json pack_mode=${JSON.stringify(wideCheckReport?.pack_mode)}, PASS=${String(wideCheckReport?.PASS)}`,
        why,
      );

      const bin = suiteRigc();
      const runRecordedCompose = (pageSize?: number): { rigArgv: string[][]; checkArgv: string[][]; outDir: string; result: ReturnType<typeof composeStage> } => {
        const rigArgv: string[][] = [];
        const checkArgv: string[][] = [];
        const rec = (sink: string[][]): RigcRunner =>
          rigcRunnerAt(bin, (b, a) => {
            if (a[0] === 'build' && a.includes('--pack')) sink.push([...a]);
            return spawnRigc(b, a);
          });
        const outDir = join(dir, `compose-ps-${pageSize ?? 'default'}`);
        const scratchDir = join(dir, `compose-ps-scratch-${pageSize ?? 'default'}`);
        const result = composeStage(
          { scene: sceneFile, out: outDir, ...(pageSize === undefined ? {} : { pageSize }) },
          { rig: rec(rigArgv), check: rec(checkArgv), checkBin: bin, scratch: scratchDir },
          () => {},
        );
        return { rigArgv, checkArgv, outDir, result };
      };
      const withoutPs = runRecordedCompose(undefined);
      const withPs4096 = runRecordedCompose(4096);
      const tailWithout = ['--profile', GATE_PROFILE, '--pack', '--page-edges', 'free', '--pack-shape', 'polygon'];
      const tailWith = [...tailWithout, '--page-size', '4096'];
      const stripPaths = (a: readonly string[]): string[] => a.map((x, i) => (a[i - 1] === '--out' || a[i - 1] === '--rig' || a[i - 1] === '--motion' || a[i - 1] === '--report' ? '<path>' : x));
      say(
        'SC98_COMPOSE_STAGE_THREADS_PAGE_SIZE_TO_RIGC_ARGV_AND_OMITS_IT_WHEN_ABSENT',
        withoutPs.result.stoppedAt === null &&
          withPs4096.result.stoppedAt === null &&
          withoutPs.rigArgv.length === 1 &&
          withoutPs.checkArgv.length === 1 &&
          withoutPs.checkArgv[0].includes('--report') &&
          [...withoutPs.rigArgv, ...withoutPs.checkArgv].every((a) => !a.includes('--page-size') && JSON.stringify(a.slice(-tailWithout.length)) === JSON.stringify(tailWithout)) &&
          withPs4096.rigArgv.length === 1 &&
          withPs4096.checkArgv.length === 1 &&
          withPs4096.checkArgv[0].includes('--report') &&
          [...withPs4096.rigArgv, ...withPs4096.checkArgv].every((a) => JSON.stringify(a.slice(-tailWith.length)) === JSON.stringify(tailWith)) &&
          withoutPs.rigArgv.every((a, i) => JSON.stringify([...stripPaths(a), '--page-size', '4096']) === JSON.stringify(stripPaths(withPs4096.rigArgv[i]))) &&
          withoutPs.checkArgv.every((a, i) => JSON.stringify([...stripPaths(a), '--page-size', '4096']) === JSON.stringify(stripPaths(withPs4096.checkArgv[i]))) &&
          JSON.stringify(withoutPs.result.composed?.report.pack_mode) === '{"page_edges":"free","pack_shape":"polygon"}' &&
          !('page_size' in (withoutPs.result.composed?.report.pack_mode ?? {})) &&
          JSON.stringify(withPs4096.result.composed?.report.pack_mode) === '{"page_edges":"free","pack_shape":"polygon","page_size":4096}' &&
          JSON.stringify(withoutPs.result.check?.figures.pack_mode) === '{"page_edges":"free","pack_shape":"polygon"}' &&
          JSON.stringify(withPs4096.result.check?.figures.pack_mode) === '{"page_edges":"free","pack_shape":"polygon","page_size":4096}',
        `without flag (rig ${withoutPs.rigArgv.length}, check ${withoutPs.checkArgv.length}): tail ${JSON.stringify(withoutPs.rigArgv[0]?.slice(-tailWithout.length))}; with --page-size 4096 (rig ${withPs4096.rigArgv.length}, check ${withPs4096.checkArgv.length}): tail ${JSON.stringify(withPs4096.rigArgv[0]?.slice(-tailWith.length))}; scene.json pack_mode without=${JSON.stringify(withoutPs.result.composed?.report.pack_mode)}, with=${JSON.stringify(withPs4096.result.composed?.report.pack_mode)}`,
        why,
      );

      const relFiles = [
        'rig/rig.json',
        'rig/motion.json',
        ...readdirSync(join(out, 'rig', 'images')).sort().map((f) => `rig/images/${f}`),
        SCENE_REPORT_FILE,
        'check/check.json',
        'check/build/skeleton.json',
        'check/build/skeleton.atlas',
        'check/build/skeleton.png',
      ];
      const sc20Snapshot = new Map(relFiles.map((rel) => [rel, readFileSync(join(out, rel))]));
      const sameAtOtherOut = relFiles.every((rel) => {
        if (!existsSync(join(withoutPs.outDir, rel))) return false;
        return readFileSync(join(withoutPs.outDir, rel)).equals(sc20Snapshot.get(rel)!);
      });
      composeStage(
        { scene: sceneFile, out },
        { rig: rigcRunnerAt(bin, spawnRigc), check: rigcRunnerAt(bin, spawnRigc), checkBin: bin, scratch: join(dir, 'compose-ps-same-out-scratch') },
        () => {},
      );
      const byteMatches = sameAtOtherOut && relFiles.every((rel) => existsSync(join(out, rel)) && readFileSync(join(out, rel)).equals(sc20Snapshot.get(rel)!));
      say(
        'SC99_COMPOSE_WITHOUT_PAGE_SIZE_WRITES_BYTE_IDENTICAL_OUTPUTS',
        byteMatches && !readFileSync(join(withoutPs.outDir, SCENE_REPORT_FILE), 'utf8').includes('"page_size"') && !readFileSync(join(withoutPs.outDir, 'check', 'check.json'), 'utf8').includes('"page_size"'),
        `checked ${relFiles.length} output files (${relFiles.join(', ')}) against SC20 baseline: byte-identical=${byteMatches}`,
        why,
      );

      const badVals = ['0', 'abc', '-1', '1.5', ''] as const;
      const badRuns = badVals.map((val, i) => {
        const badOut = join(dir, `compose-bad-ps-${i}`);
        const r = runCli(['compose', '--scene', sceneFile, '--out', badOut, '--page-size', val]);
        const wantLine = `  FAIL  ${PACK_PAGE_SIZE}: --page-size — ${JSON.stringify(val)} found; a positive integer is required (see rig-parts guide ${PACK_PAGE_SIZE})`;
        return { val, r, badOut, wantLine, ok: r.status === 1 && r.out.split('\n').includes(wantLine) && !existsSync(badOut) };
      });
      const stageBadOut = join(dir, 'compose-bad-stage-0');
      const stageBadErr = refusals(() =>
        composeStage(
          { scene: sceneFile, out: stageBadOut, pageSize: 0 },
          { rig: rigcRunnerAt(bin, spawnRigc), check: rigcRunnerAt(bin, spawnRigc), checkBin: bin, scratch: join(dir, 'compose-bad-stage-scratch') },
          () => {},
        ),
      );
      const barePs = runCli(['compose', '--scene', sceneFile, '--out', join(dir, 'compose-bare-ps'), '--page-size']);
      const twicePs = runCli(['compose', '--scene', sceneFile, '--out', join(dir, 'compose-twice-ps'), '--page-size', '1024', '--page-size', '2048']);
      say(
        'SC100_BAD_PAGE_SIZE_IS_REFUSED_AS_PACK_PAGE_SIZE_THROUGH_COMPOSE',
        badRuns.every((b) => b.ok) &&
          has(stageBadErr, PACK_PAGE_SIZE, '0 found; a positive integer is required') &&
          !existsSync(stageBadOut) &&
          barePs.status === 2 &&
          barePs.out.includes('USAGE: --page-size needs a value') &&
          twicePs.status === 2 &&
          twicePs.out.includes('USAGE: --page-size is given twice'),
        `${badRuns.map((b) => `${JSON.stringify(b.val)}:exit=${b.r.status}`).join(', ')}; composeStage(pageSize:0): ${codes(stageBadErr)}; bare: exit ${barePs.status}; twice: exit ${twicePs.status}`,
        why,
      );

      // Issue #1350: consumer path controls (SC117–SC121).
      const req1350 = join(dir, 'req-1350.json');
      writeRequirements(req1350, {
        requirements: [
          { name: 'SWAY', kind: 'range', animation: 'idle', bone: 'body', lo_degrees: -5, hi_degrees: 5 },
        ],
        motion_seams: [{ part: 'cloth', neighbour: 'eye' }],
        boundary_colour: { max_step_excess: 255 },
        behind_seams: { threshold: 255, allowance: 100, pairs: [{ part: 'cloth', neighbour: 'eye' }] },
      });
      const checkBuild1350 = writeSceneBuild(join(dir, 'check-1350-build'), 'plain');
      const incompletePartsErr = refusals(() =>
        checkStage(
          { rig: join(checkBuild1350, 'rig'), parts: checkBuild1350, out: join(dir, 'check-1350-incomplete'), noExtremes: true },
          rigcRunnerAt(bin, spawnRigc),
          bin,
          () => {},
        ),
      );
      mkdirSync(join(checkBuild1350, 'parts'), { recursive: true });
      for (const [name, img] of rigImages()) {
        writeFileSync(join(checkBuild1350, 'parts', `${name}.png`), encodePngBytes(img));
      }
      const noReqLines: string[] = [];
      const noReqOut = join(dir, 'check-1350-no-req');
      const noReqReport = checkStage(
        { rig: join(checkBuild1350, 'rig'), parts: checkBuild1350, out: noReqOut, noExtremes: true },
        rigcRunnerAt(bin, spawnRigc),
        bin,
        (l) => noReqLines.push(l),
      );
      const withReqLines: string[] = [];
      const withReqOut = join(dir, 'check-1350-with-req');
      const withReqReport = checkStage(
        { rig: join(checkBuild1350, 'rig'), parts: checkBuild1350, requirements: req1350, out: withReqOut, noExtremes: true },
        rigcRunnerAt(bin, spawnRigc),
        bin,
        (l) => withReqLines.push(l),
      );
      const authoring1350 = readFileSync(join(ROOT, 'docs/AUTHORING.md'), 'utf8');
      const stability1350 = readFileSync(join(ROOT, 'docs/STABILITY.md'), 'utf8');
      const canonicalCheckCmd = 'rig-parts check --rig <build>/rig --parts <build> --source <painting.png> --requirements <requirements.json> --out <build>/check';
      const seamMotionSkipLine = 'SEAM_OVER_MOTION: SKIP — no neighbour pair is declared: parts.json holds no limb segment below a joint (config.limbs) and no --requirements seam names two parts';
      const docsMatch1350 =
        authoring1350.includes(canonicalCheckCmd) &&
        !authoring1350.includes('--parts <assembled-inputs>') &&
        authoring1350.includes(UNDECLARED_BOUNDARY_COLOUR_REASON) &&
        authoring1350.includes(UNDECLARED_BEHIND_SEAM_REASON) &&
        authoring1350.includes(UNDECLARED_SETUP_PAINTING_REASON) &&
        authoring1350.includes('no neighbour pair is declared: parts.json holds no limb segment below a joint (config.limbs) and no --requirements seam names two parts') &&
        authoring1350.includes('complete assemble folder') &&
        authoring1350.includes('<out>/check/build/') &&
        authoring1350.includes('the same filename as a typical input `--scene scene.json` file') &&
        authoring1350.includes('Size is the only check on `opaque_backdrop`') &&
        authoring1350.includes('reordering `plates[]` renames the `scene-plate.<index>` atlas regions') &&
        stability1350.includes('<N> named plate(s): <name>, ...');
      say(
        'SC117_PRE_COMPOSE_CHECK_WITHOUT_REQUIREMENTS_SKIPS_DECLARED_REQUIREMENTS_WITH_DOCUMENTED_REASONS',
        has(incompletePartsErr, 'CHECK_PART_PNG_PRESENT', 'cloth.png') &&
          noReqReport.requirements === null &&
          noReqReport.figures.requirements === undefined &&
          noReqReport.boundaryColour === null &&
          noReqReport.behindSeams === null &&
          noReqReport.motionSeam.status === 'SKIP' &&
          noReqLines.includes(`  ${BOUNDARY_COLOUR_LINE}: SKIP — ${UNDECLARED_BOUNDARY_COLOUR_REASON}`) &&
          noReqLines.includes(`  ${BEHIND_SEAM_LINE}: SKIP — ${UNDECLARED_BEHIND_SEAM_REASON}`) &&
          noReqLines.includes(`  ${seamMotionSkipLine}`) &&
          withReqReport.requirements !== null &&
          withReqReport.requirements.lines.SWAY?.status === 'PASS' &&
          withReqReport.boundaryColour !== null &&
          withReqReport.behindSeams !== null &&
          withReqReport.motionSeam.pairs.length === 1 &&
          withReqLines.some((l) => l.startsWith(`  ${BOUNDARY_COLOUR_LINE}: PASS`)) &&
          withReqLines.some((l) => l.startsWith(`  ${BEHIND_SEAM_LINE}: FAIL`)) &&
          docsMatch1350,
        `incomplete folder: ${codes(incompletePartsErr)}; without --requirements: requirements=${String(noReqReport.requirements)}, boundaryColour=${String(noReqReport.boundaryColour)}, behindSeams=${String(noReqReport.behindSeams)}, motionSeam=${noReqReport.motionSeam.status}; with --requirements: requirements=${Object.keys(withReqReport.requirements?.lines ?? {}).join(',')}, boundaryColour=${withReqReport.boundaryColour?.status}, behindSeams=${withReqReport.behindSeams?.status}, motionSeamPairs=${withReqReport.motionSeam.pairs.length}; docsMatch=${docsMatch1350}`,
        'issue #1350 items 1–2: check needs the assemble folder beside parts.json, and without --requirements skips declared requirements and prints the documented SKIP reasons; AUTHORING gives one canonical pre-compose check command',
      );

      const composeHelp = runCli(['compose', '--help']);
      const composeShortHelp = runCli(['compose', '-h']);
      const composeBogus = runCli(['compose', '--bogus']);
      const composeHelpBogus = runCli(['compose', '--help', '--bogus']);
      const bogusFlags = /^  FAIL  USAGE: compose does not take "--bogus"; it takes (.+) \(see rig-parts guide USAGE\)$/.exec(failLine(composeBogus.out, 'USAGE:') ?? '')?.[1];
      const composeFlags = ['--scene', '--out', '--requirements', '--accept', '--page-size', '--loop-seam-bar', '--loop-seam-cap', '--no-extremes', '--output-profile', '--motion-seams', '--verify-motion-seams', '--help'];
      const unpairedOut = join(dir, 'compose-unpaired-loop-seam');
      const unpaired = runCli(['compose', '--scene', sceneFile, '--out', unpairedOut, '--loop-seam-cap', '2']);
      const unpairedLine = failLine(unpaired.out, 'USAGE');
      say(
        'SC118_COMPOSE_HELP_EXITS_ZERO_WITH_USAGE_AND_BOGUS_FLAG_STILL_EXITS_TWO',
        composeHelp.status === 0 &&
          composeShortHelp.status === 0 &&
          composeHelp.out === composeShortHelp.out &&
          composeHelp.out.startsWith('  rig-parts compose --scene <scene.json> --out <dir> [--requirements <file.json>] [--accept <bar>[,<bar>...]] [--page-size <px>]') &&
          ['--loop-seam-bar <channel-delta,pixels>', '--loop-seam-cap <loops>', '--no-extremes', '--output-profile', 'preview', '--motion-seams <request.json>', '--verify-motion-seams <compose-out>'].every(flag => composeHelp.out.includes(flag)) &&
          composeHelp.out.replace(/\s+/g, ' ').includes('scene.json (spec "spine-parts-scene-report/1" without a camera, "spine-parts-scene-report/2" with a camera)') &&
          composeHelp.out.trimEnd().endsWith('Exit 0 when the check is PASS and nothing was accepted, 1 otherwise.') &&
          composeBogus.status === 2 &&
          bogusFlags?.split(', ').sort().join(', ') === composeFlags.sort().join(', ') &&
          composeHelpBogus.status === 2 &&
          composeHelpBogus.out.includes('FAIL  USAGE: compose does not take "--bogus"') &&
          unpaired.status === 2 && unpairedLine?.includes('--loop-seam-bar and --loop-seam-cap must be given together') === true && !existsSync(unpairedOut),
        `--help exit ${composeHelp.status} (${composeHelp.out.split('\n').length} lines); -h exit ${composeShortHelp.status} (equal=${composeHelp.out === composeShortHelp.out}); ` +
          `--bogus exit ${composeBogus.status} (${bogusFlags ?? 'no flag list'}); unpaired exit ${unpaired.status} ${unpairedLine?.trim() ?? 'no usage line'}`,
        'Compose help advertises output profiles and both loop seam flags, keeps the #1350 help contract and names the report version selected by the camera.',
      );

      const headerOf = (sceneBody: Record<string, unknown>, tag: string): string => {
        const lines: string[] = [];
        const rejectGate: RigcRunner = () => ({ status: 1, out: 'planted header stop' });
        composeStage(
          { scene: scene(sceneBody), out: join(dir, `header-1350-${tag}`) },
          { rig: rejectGate, check: rejectGate, checkBin: bin, scratch: join(dir, `header-1350-scratch-${tag}`) },
          (l) => lines.push(l),
        );
        return lines.find((l) => l.startsWith('[compose] ') && l.includes('character(s) on a')) ?? '';
      };
      const noPlateBody = two();
      delete noPlateBody.plate;
      const namedOnlyBody = {
        ...noPlateBody,
        plates: [
          { name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true },
          { name: 'middle', image: 'middle.png', provenance: 'observed', at: [40, 18] },
          { name: 'foreground', image: 'front.png', provenance: 'unknown', at: [-30, 4] },
        ],
        order: ['backdrop', 'plain', 'middle', 'reach', 'foreground'],
      };
      const bothPlatesBody = two({
        plates: [
          { name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true },
          { name: 'middle', image: 'middle.png', provenance: 'observed', at: [40, 18] },
        ],
        order: ['backdrop', 'plain', 'middle', 'reach'],
      });
      const headerNamed = headerOf(namedOnlyBody, 'named');
      const headerNone = headerOf(noPlateBody, 'none');
      const headerLegacy = headerOf(two(), 'legacy');
      const headerBoth = headerOf(bothPlatesBody, 'both');
      const wantHeaderNamed = '[compose] 2 character(s) on a 100x60 canvas, rig "plain+reach", 3 named plate(s): backdrop, middle, foreground';
      const wantHeaderNone = '[compose] 2 character(s) on a 100x60 canvas, rig "plain+reach", no plate';
      const wantHeaderLegacy = '[compose] 2 character(s) on a 100x60 canvas, rig "plain+reach", plate plate.png (provenance generated, judged by nothing)';
      const wantHeaderBoth = '[compose] 2 character(s) on a 100x60 canvas, rig "plain+reach", plate plate.png (provenance generated, judged by nothing), 2 named plate(s): backdrop, middle';
      say(
        'SC119_COMPOSE_HEADER_NAMES_DECLARED_PLATES_IN_ORDER_AND_PRINTS_NO_PLATE_WHEN_ABSENT',
        headerNamed === wantHeaderNamed &&
          headerNone === wantHeaderNone &&
          headerLegacy === wantHeaderLegacy &&
          headerBoth === wantHeaderBoth,
        `named="${headerNamed}"; none="${headerNone}"; legacy="${headerLegacy}"; both="${headerBoth}"`,
        'issue #1350 item 8: the [compose] header names composed plates[] in declaration order and prints "no plate" only when neither plate nor plates[] is present',
      );

      const collideIdOrder = compose({
        ...noPlateBody,
        plates: [{ name: 'plain', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['plain', 'reach'],
      });
      const collideIdExplicitSlots = compose({
        ...noPlateBody,
        plates: [{ name: 'plain', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['plain:cloth', 'plain:eye', 'reach'],
      });
      const collideSlotOrder = compose({
        ...noPlateBody,
        plates: [{ name: 'plain:cloth', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['plain:cloth', 'plain:eye', 'reach'],
      });
      const duplicatePlateOmittedOrder = compose({
        ...noPlateBody,
        plates: [
          { name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true },
          { name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true },
        ],
        order: ['plain', 'reach'],
      });
      const validPlateOmittedOrder = compose({
        ...noPlateBody,
        plates: [{ name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['plain', 'reach'],
      });
      const validPlatePresentOrder = compose({
        ...noPlateBody,
        plates: [{ name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['backdrop', 'plain', 'reach'],
      });
      say(
        'SC120_PLATE_NAMED_LIKE_CHARACTER_ID_YIELDS_EXACTLY_ONE_SCENE_PLATE_NAME_FREE_REFUSAL',
        collideIdOrder.err !== null &&
          collideIdOrder.err.problems.length === 1 &&
          collideIdOrder.err.problems[0].code === 'SCENE_PLATE_NAME_FREE' &&
          !has(collideIdOrder.err, 'SCENE_ORDER_COMPLETE') &&
          collideIdExplicitSlots.err !== null &&
          collideIdExplicitSlots.err.problems.length === 1 &&
          collideIdExplicitSlots.err.problems[0].code === 'SCENE_PLATE_NAME_FREE' &&
          !has(collideIdExplicitSlots.err, 'SCENE_ORDER_COMPLETE') &&
          collideSlotOrder.err !== null &&
          collideSlotOrder.err.problems.length === 1 &&
          collideSlotOrder.err.problems[0].code === 'SCENE_PLATE_NAME_FREE' &&
          !has(collideSlotOrder.err, 'SCENE_ORDER_COMPLETE') &&
          has(duplicatePlateOmittedOrder.err, 'SCENE_PLATE_NAME_UNIQUE') &&
          !has(duplicatePlateOmittedOrder.err, 'SCENE_ORDER_COMPLETE') &&
          validPlateOmittedOrder.err !== null &&
          validPlateOmittedOrder.err.problems.length === 1 &&
          validPlateOmittedOrder.err.problems[0].code === 'SCENE_ORDER_COMPLETE' &&
          validPlatePresentOrder.err === null,
        `id collision (order ['plain','reach']): ${codes(collideIdOrder.err)} (${collideIdOrder.err?.problems.length ?? 0}); id collision (explicit slots): ${codes(collideIdExplicitSlots.err)} (${collideIdExplicitSlots.err?.problems.length ?? 0}); slot collision: ${codes(collideSlotOrder.err)} (${collideSlotOrder.err?.problems.length ?? 0}); duplicate plate omitted: ${codes(duplicatePlateOmittedOrder.err)}; valid plate omitted: ${codes(validPlateOmittedOrder.err)}; valid plate present: ${codes(validPlatePresentOrder.err)}`,
        'issue #1350 item 9: a plate name refused by SCENE_PLATE_NAME_FREE or SCENE_PLATE_NAME_UNIQUE suppresses the cascaded SCENE_ORDER_COMPLETE',
      );

      const namedOutDir = join(dir, 'named-plates-out');
      const namedSnapshot = new Map(sceneOutputFiles(namedOutDir).map((p) => [p, readFileSync(join(namedOutDir, p))]));
      composeStage(
        { scene: scene(namedOnlyBody), out: namedOutDir },
        { rig: rigcRunnerAt(bin, spawnRigc), check: rigcRunnerAt(bin, spawnRigc), checkBin: bin, scratch: join(dir, 'named-plates-rerun-scratch') },
        () => {},
      );
      const namedAfter = new Map(sceneOutputFiles(namedOutDir).map((p) => [p, readFileSync(join(namedOutDir, p))]));
      // scene.json and compose-run.json record the scene file's path; normalise the fresh scene filename before comparing bytes.
      const prevNamedScene = (JSON.parse(namedSnapshot.get(SCENE_REPORT_FILE)!.toString('utf8')) as { scene: string }).scene;
      const nextNamedScene = (JSON.parse(namedAfter.get(SCENE_REPORT_FILE)!.toString('utf8')) as { scene: string }).scene;
      for (const f of [SCENE_REPORT_FILE, COMPOSE_RUN_FILE]) {
        const buf = namedAfter.get(f);
        if (buf !== undefined) namedAfter.set(f, Buffer.from(buf.toString('utf8').replaceAll(nextNamedScene, prevNamedScene)));
      }
      const namedParity = compareSceneBytes(namedSnapshot, namedAfter);
      say(
        'SC121_EXISTING_COMPOSE_CONTROLS_WRITE_BYTE_IDENTICAL_OUTPUTS',
        byteMatches && namedParity.stableEqual && namedSnapshot.size > 0,
        `SC20 byteMatches=${byteMatches} (${relFiles.length} files); SC64 named-plates files=${namedSnapshot.size}, stableEqual=${namedParity.stableEqual}, differences=${JSON.stringify(namedParity.differences)}`,
        'issue #1350 bar 4: built bytes of existing scenes do not move',
      );

      // Issue #1485: physics-keyed tracks in an animation beside the idle (the #1461 route) or in the idle
      // are prefixed and placed under their character, scale-checked (nonzero wind/gravity refused at scale !== 1;
      // dimensionless physics properties allowed), and play with the same physics response as the standalone build.
      {
        runScenePhysicsControls({ dir, bin, scene, two, compose, has, say }, deps);

        runSceneManifestControls(dir, bin, say, deps);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}
