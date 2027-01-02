import { readSceneAnimations, readSceneCamera } from '../../src/sceneclips.ts';
import { counter, section } from '../support.ts';
import { composePublicExample } from '../../tools/regenerate_examples.ts';
import { COMPOSE_RUN_FILE, type ComposeRun } from '../../src/runstamp.ts';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { writeRequirements } from '../../fixtures/reqrig.ts';
import { type MotionSpec } from '../../src/motion.ts';
import { PartsError, type Problem, problemLine } from '../../src/errors.ts';
import { encodePngBytes, newRaster } from '../../src/raster/index.ts';
import { type MeshAttachment, type RegionAttachment, rigJsonText, type RigSpec } from '../../src/rig.ts';
import { readEditorReceipts } from '../../src/editreceipt.ts';
import {
  type ComposedScene,  composeFromFiles, composeScene, loadScene,  readCharacterBuild, PLATE, PLATE_IMAGE,
  SCENE_REPORT_FILE, SCENE_SPEC, scaledConstraint,  unprefixedNames,
} from '../../src/scene.ts';
import {
  sceneCharacterRig,   sceneText,  writeFlatPlate,
  writeSceneBuild,  } from '../../fixtures/scene.ts';
import type { SceneSuiteDependencies } from '../../selftest.ts';
import { REFUSAL_FILE,  composeFail } from './scene-support.ts';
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

import { runSceneAcceptControls } from './scene-accept.ts';
import { runSceneStopsControls } from './scene-stops.ts';
import { runSceneTurnControls } from './scene-turn.ts';
import { runScenePageSizeControls } from './scene-page-size.ts';
import { runSceneConsumerPathControls } from './scene-consumer-paths.ts';
export {
  runSceneAddressControls, runSceneOwnershipControls, runPlacementPivotSceneControls,
  runSceneRepeatControls, runSceneSharedRootControl,
};

export function runSceneSuite(deps: SceneSuiteDependencies): number {
  const {
    codes, compiledSlots, entries, failLine, firstLineDiff,
    lastLines, readJsonAt, readJsonFile, refusals, runCli, sceneBarLines, sceneUnrenamed,
    suiteRigc, temp,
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

    runSceneAcceptControls({ dir, scene, two, has, say }, good.ok as ComposedScene | null, deps);
    runSceneStopsControls({ dir, scene, two, compose, has, say }, deps);
    runSceneTurnControls({ dir, scene, two, compose, has, say }, deps);
    const bin = suiteRigc();
    const { relFiles, byteMatches } = runScenePageSizeControls({ dir, scene, two, sceneFile, out, has, say }, deps);
    runSceneConsumerPathControls({ dir, bin, scene, two, compose, has, sceneFile, byteMatches, relFiles, say }, deps);
    {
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
