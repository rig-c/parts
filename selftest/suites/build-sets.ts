import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { BUILD_RUN_FILE } from '../../src/runstamp.ts';
import {
  assembleConfig, C, FULL_LAYERS, HEAD_LAYERS, writeAssembleFixture, writeRun, type RunLayerSpec,
} from '../../fixtures/assemble_fixture.ts';
import { ARTIST_PLAN, artistConfig, writeArtistFixture } from '../../fixtures/artist.ts';
import { FOLD_LINE, frameToRigMap, readFrameSet, rigcRunnerAt } from '../../src/check.ts';
import { readParts } from '../../src/parts.ts';
import type { BuildContext } from './build-context.ts';
import type { runBuildRequirementsCases } from './build-requirements.ts';

export function runBuildSetsCases({
  dir, runBuildCli, say, entries, readJsonFile, moving, buildArgs, out, torsoTop, skirtBox, checkBarIs,
  failedCheckBars, suiteRigc, spawnRigc,
}: Pick<BuildContext,
  'dir' | 'runBuildCli' | 'say' | 'entries' | 'readJsonFile' | 'moving' | 'buildArgs' | 'out' |
  'torsoTop' | 'checkBarIs' | 'failedCheckBars' | 'suiteRigc' | 'spawnRigc'
> & Pick<ReturnType<typeof runBuildRequirementsCases>,
  'skirtBox'
>) {
    // BU167 — issue #359: a single-run build. The artist fixture's PSD as --full and no --head, its config holding no
    // head_box: assemble, rig and check green, the `one run:` line under [assemble]. The same file without its face
    // layer stops at [assemble] with ASSEMBLE_SINGLE_RUN_FACE and writes nothing.
    const artDir = join(dir, 'artist');
    writeArtistFixture(artDir);
    const single = runBuildCli(['build', '--config', join(artDir, 'config.json'), '--source', join(artDir, 'painting.png'), '--full', join(artDir, 'art.psd'), '--out', join(artDir, 'out')]);
    const facelessDir = join(dir, 'artist-faceless');
    writeArtistFixture(facelessDir, { drop: ['face'], config: { ...artistConfig(), assemble: { rig_scale: 1, plan: ARTIST_PLAN.filter(([, , t]) => t !== 'face') }, regions: Object.fromEntries(ARTIST_PLAN.filter(([, , t]) => t !== 'face').map((p) => [p[0], p[0] === 'topwear' ? 'chest' : 'anchor'])) } });
    const faceless = runBuildCli(['build', '--config', join(facelessDir, 'config.json'), '--source', join(facelessDir, 'painting.png'), '--full', join(facelessDir, 'art.psd'), '--out', join(facelessDir, 'out')]);
    const facelessFail = faceless.out.split('\n').filter((l) => l.includes('FAIL  '));
    say(
      'BU167_A_SINGLE_RUN_BUILD_FROM_AN_ARTIST_PSD_IS_GREEN_AND_ONE_WITHOUT_ITS_FACE_STOPS_AT_ASSEMBLE',
      single.status === 0 &&
        single.out.includes('\n[assemble]   one run: ') &&
        single.out.includes('build: PASS') &&
        existsSync(join(artDir, 'out', 'check', 'build', 'skeleton.json')) &&
        faceless.status === 1 &&
        facelessFail.length === 1 &&
        facelessFail[0].startsWith(`[assemble]   FAIL  ASSEMBLE_SINGLE_RUN_FACE: the full run (${join(facelessDir, 'art.psd')}) — holds no layer "face"`) &&
        entries(join(facelessDir, 'out')).length === 0,
      `no --head: exit ${single.status}, ${single.out.split('\n').find((l) => l.startsWith('build: ')) ?? 'no build line'}; without the face: exit ${faceless.status}, ${facelessFail.map((l) => l.trim().slice(0, 140)).join(' | ')}, --out holds [${entries(join(facelessDir, 'out')).join(', ')}]`,
      'issue #359: the card\'s own test — an artist-style PSD with a separated face builds green as one run, and the refusal when the face is missing names the rule before anything is written',
    );
    const psdBuildRecord = readJsonFile(join(artDir, 'out', BUILD_RUN_FILE));
    const psdInputs = psdBuildRecord?.inputs;
    const routeReportOut = join(artDir, 'route-report');
    const routeCheck = runBuildCli(['check-parts', '--parts', join(artDir, 'out'), '--out', routeReportOut]);
    const routeReport = readJsonFile(join(routeReportOut, 'parts-check.json'));
    say('BU1688_ARTIST_BUILD_REPORT_BINDS_LAYERED_ROUTE_FROM_BUILD_RUN',
      single.status === 0 && psdBuildRecord?.route === 'layered-file' &&
        Object.keys(psdBuildRecord).indexOf('route') === Object.keys(psdBuildRecord).indexOf('command') + 1 &&
        routeCheck.status === 0 && JSON.stringify(routeReport?.route) === '{"value":"layered-file","source":"build-run.json"}' &&
        Array.isArray(routeReport?.not_applicable) && routeReport.not_applicable.length === 4 &&
        !existsSync(join(facelessDir, 'out', BUILD_RUN_FILE)),
      `route ${JSON.stringify(routeReport?.route)}; report exit ${routeCheck.status}; faceless exit ${faceless.status}`,
      'The authored single-run worker sends the route to the build writer and check-parts binds that record. A refused single run leaves no declaration.');
    const expectedPsdInputs = ([['source', 'painting.png'], ['full', 'art.psd']] as const).map(([role, file]) => ({
      role, path: `../${file}`, sha256: createHash('sha256').update(readFileSync(join(artDir, file))).digest('hex'),
    }));
    say('BU1556F_SINGLE_RUN_BUILD_HASHES_THE_PSD_DIRECTLY_AND_OMITS_HEAD',
      single.status === 0 && JSON.stringify(psdInputs) === JSON.stringify(expectedPsdInputs),
      `build exit ${single.status}; recorded inputs ${JSON.stringify(psdInputs ?? null)}`,
      'issue #1556: the single-run build hashes the PSD file itself and emits only the two supplied input roles');

    // BU168 — issue #366: a portrait single-run build. The artist fixture's 75x128 PSD and painting, no --head: padded
    // to the 128 square under [assemble], green through rig and check, its parts.json carrying the pad. The same file
    // with the square file's 128x128 painting stops at [assemble] with ASSEMBLE_SINGLE_RUN_SOURCE and writes nothing.
    const portDir = join(dir, 'artist-portrait');
    writeArtistFixture(portDir, { portrait: true });
    const port = runBuildCli(['build', '--config', join(portDir, 'config.json'), '--source', join(portDir, 'painting.png'), '--full', join(portDir, 'art.psd'), '--out', join(portDir, 'out')]);
    const portParts = join(portDir, 'out', 'parts.json');
    const portPad = existsSync(portParts) ? JSON.stringify(readParts(portParts).single_run_pad) : 'no parts.json';
    const wrongSizeDir = join(dir, 'artist-portrait-square-painting');
    writeArtistFixture(wrongSizeDir, { portrait: true, painting: {} });
    const wrongSize = runBuildCli(['build', '--config', join(wrongSizeDir, 'config.json'), '--source', join(wrongSizeDir, 'painting.png'), '--full', join(wrongSizeDir, 'art.psd'), '--out', join(wrongSizeDir, 'out')]);
    const wrongSizeFail = wrongSize.out.split('\n').filter((l) => l.includes('FAIL  '));
    say(
      'BU168_A_PORTRAIT_SINGLE_RUN_BUILD_IS_PADDED_AND_GREEN_AND_ONE_WITH_ANOTHER_SIZE_OF_PAINTING_STOPS_AT_ASSEMBLE',
      port.status === 0 &&
        port.out.includes(`\n[assemble]   padded: ${join(portDir, 'art.psd')} is 75x128, centred on the 128x128 run square (left 26, right 27, top 0, bottom 0)`) &&
        port.out.includes('build: PASS') &&
        existsSync(join(portDir, 'out', 'check', 'build', 'skeleton.json')) &&
        portPad === '{"file_size":[75,128],"side":128,"left":26,"top":0}' &&
        !single.out.includes('padded: ') &&
        wrongSize.status === 1 &&
        wrongSizeFail.length === 1 &&
        wrongSizeFail[0].startsWith('[assemble]   FAIL  ASSEMBLE_SINGLE_RUN_SOURCE: the painting (--source, 128x128) — is not the size of the full run\'s file') &&
        entries(join(wrongSizeDir, 'out')).length === 0,
      `portrait: exit ${port.status}, ${port.out.split('\n').find((l) => l.startsWith('build: ')) ?? 'no build line'}, padded line ${port.out.includes('[assemble]   padded: ') ? 'printed' : 'MISSING'}, parts.json single_run_pad ${portPad}; the square build prints ${single.out.includes('padded: ') ? 'A PADDED LINE' : 'no padded line'}; a 128x128 painting: exit ${wrongSize.status}, ${wrongSizeFail.map((l) => l.trim().slice(0, 140)).join(' | ')}, --out holds [${entries(join(wrongSizeDir, 'out')).join(', ')}]`,
      'issue #366: the card\'s own test — a portrait PSD builds green through the single-run path, and the one thing padding cannot reconcile, a painting of another size, is named before anything is written',
    );

    // BU169 — issue #454: alternate paintings cut and built as <set>_<part> attachment sets under the same bones, with
    // sets.json emitted beside rig.json; both subset sets (parts + hides in config.assemble.alternates) and full sets
    // (--alt on the CLI) are covered, while a build without alternates writes no sets.json, and a missing input or a
    // mismatched canvas size is refused at [assemble] with ASSEMBLE_ALT_INPUT_PRESENT or ASSEMBLE_ALT_CANVAS_SIZE.
    const altDir = join(dir, 'alt-sets');
    const altCfg = JSON.parse(JSON.stringify(moving)) as Record<string, unknown>;
    (altCfg.assemble as Record<string, unknown>).alternates = [
      {
        name: 'head_side',
        source: 'painting.png',
        full: 'full',
        head: 'head',
        parts: ['face'],
        hides: ['shoes'],
      },
    ];
    writeAssembleFixture(altDir, altCfg);
    const altOut = join(altDir, 'out');
    const altRun = runBuildCli([...buildArgs(altDir, altOut), '--alt',
      `body_side=${join(altDir, 'painting.png')}:${join(altDir, 'full')}:${join(altDir, 'head')}`,
      '--alt', `head_side=${join(dir, 'painting.png')}:${join(altDir, 'full', 'layers.json')}:${join(altDir, 'head')}`]);
    const altSetsPath = join(altOut, 'rig', 'sets.json');
    const altSets = existsSync(altSetsPath) ? readJsonFile(altSetsPath) : null;
    const altAtlas = existsSync(join(altOut, 'check', 'build', 'skeleton.atlas')) ? readFileSync(join(altOut, 'check', 'build', 'skeleton.atlas'), 'utf8') : '';
    const missingAlt = runBuildCli([...buildArgs(dir, join(dir, 'alt-missing')), '--alt', `side=${join(dir, 'no-such.png')}:${join(dir, 'full')}:${join(dir, 'head')}`]);
    const canvasAlt = runBuildCli([...buildArgs(dir, join(dir, 'alt-canvas')), '--alt', `side=${join(portDir, 'painting.png')}:${join(dir, 'full')}:${join(dir, 'head')}`]);
    say(
      'BU169_ALTERNATE_PAINTINGS_EMIT_SUBSET_AND_FULL_ATTACHMENT_SETS_AND_SETS_JSON_AND_REFUSE_MISSING_OR_MISMATCHED_INPUTS',
      altRun.status === 0 &&
        existsSync(join(altOut, 'parts', 'head_side_face.png')) &&
        !existsSync(join(altOut, 'parts', 'head_side_topwear.png')) &&
        existsSync(join(altOut, 'parts', 'body_side_topwear.png')) &&
        altSets !== null &&
        altSets.spec === 'rig-parts-sets/1' &&
        JSON.stringify(altSets.sets) === '{"head_side":{"slots":{"face":"head_side_face"},"hides":["shoes"]},"body_side":{"slots":{"hair_back":"body_side_hair_back","topwear":"body_side_topwear","bottomwear":"body_side_bottomwear","shoes":"body_side_shoes","face":"body_side_face"}}}' &&
        altAtlas.includes('\nhead_side_face\n') &&
        altAtlas.includes('\nbody_side_topwear\n') &&
        !existsSync(join(out, 'rig', 'sets.json')) &&
        missingAlt.status === 1 &&
        missingAlt.out.includes('FAIL  ASSEMBLE_ALT_INPUT_PRESENT:') &&
        entries(join(dir, 'alt-missing')).length === 0 &&
        canvasAlt.status === 1 &&
        canvasAlt.out.includes('FAIL  ASSEMBLE_ALT_CANVAS_SIZE:') &&
        entries(join(dir, 'alt-canvas')).length === 0,
      `alt build exit ${altRun.status}, sets.json ${JSON.stringify(altSets?.sets ?? null)}, plain build has sets.json: ${existsSync(join(out, 'rig', 'sets.json'))}; missing input exit ${missingAlt.status}; wrong canvas exit ${canvasAlt.status}`,
      'issue #454: a subset alternate set cuts only its declared parts and records its hides, a full alternate set cuts every plan slot, both pack into the single atlas and write sets.json, a build with no alternates is untouched, and missing inputs or mismatched canvas sizes fail before anything is written',
    );
    const altInputs = readJsonFile(join(altOut, BUILD_RUN_FILE))?.inputs;
    const altPaths = ['../painting.png', '../full/layers.json', '../head/layers.json', '../../painting.png', '../full/layers.json', '../head/layers.json'];
    const altRoles = ['source', 'full', 'head'];
    const expectedAltInputs = altPaths.map((path, i) => ({
      role: `alt[${Math.floor(i / altRoles.length)}].${altRoles[i % altRoles.length]}`,
      path, sha256: createHash('sha256').update(readFileSync(join(altOut, path))).digest('hex'),
    }));
    say('BU1556G_BUILD_CLI_RECORDS_REPEATED_ALT_TUPLES_IN_CLI_ORDER',
      altRun.status === 0 && Array.isArray(altInputs) && JSON.stringify(altInputs.slice(3)) === JSON.stringify(expectedAltInputs),
      `build exit ${altRun.status}; recorded alternate inputs ${Array.isArray(altInputs) ? JSON.stringify(altInputs.slice(3)) : 'absent'}`,
      'issue #1556: the CLI gives body_side first and head_side second, while assembly emits configured head_side first');

    // BU170 — issue #465: an alternate painted in a pose carries drawn rest angles (from drawn or skeleton) in
    // parts.json and sets.json, and its <set>_* region and mesh attachments are emitted in the bone-local frame of
    // poseRigBonesForDrawn(bones, drawn), so check --set / --all-sets passes CHECK_SEAM_WITHIN_BAR and an animation
    // posing the bones to drawn has 0 folds on the alternate mesh; a mutant that drops the compensation fails both
    // CHECK_SEAM_WITHIN_BAR and CHECK_ANIMATIONS_DO_NOT_FOLD.
    const posedDir = join(dir, 'alt-posed');
    const posedCfg = assembleConfig();
    posedCfg.bones = [
      { name: 'anchor', parent: 'root', at: [0, 0] },
      { name: 'chest', parent: 'root', at: [torsoTop.x + torsoTop.w / 2, torsoTop.y], tip: [torsoTop.x + torsoTop.w / 2, torsoTop.y + 10] },
      { chain: 'skirt', parent: 'root', points: [[skirtBox.x + skirtBox.w / 2, skirtBox.y], [skirtBox.x + skirtBox.w / 2, skirtBox.y + 12]], tip: [skirtBox.x + skirtBox.w / 2, skirtBox.y + skirtBox.h] },
    ];
    const posedRegs: Record<string, string> = { ...(posedCfg.regions as Record<string, string>), topwear: 'chest' };
    delete posedRegs.bottomwear;
    posedCfg.regions = posedRegs;
    posedCfg.meshes = {
      bottomwear: {
        grid: 6,
        r: 1,
        influences: { maxInfluences: 1 },
        segments: ['skirt'],
      },
    };
    posedCfg.motion = {
      duration: 1,
      tracks: [
        { bone: 'chest', prop: 'translatey', amp: 1, period: 1, phase: 0 },
        { chain: 'skirt', amps: [1, 2], period: 1, phase: 0, lag: 0.1 },
      ],
      animations_from: 'pose_set.json',
    };
    (posedCfg.assemble as Record<string, unknown>).alternates = [
      {
        name: 'posed',
        source: 'painting.png',
        full: 'full',
        head: 'head',
        drawn: { skirt0: -90, skirt1: 80 },
      },
    ];
    writeAssembleFixture(posedDir, posedCfg);
    writeFileSync(
      join(posedDir, 'pose_set.json'),
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          animations: {
            pose_set: {
              duration: 1,
              tracks: [
                { slot: 'bottomwear', property: 'attachment', keys: [{ t: 0, v: 'posed_bottomwear' }, { t: 1, v: 'posed_bottomwear' }] },
                { bone: 'skirt1', property: 'rotate', keys: [{ t: 0, v: [170] }, { t: 1, v: [170] }] },
              ],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const posedOut = join(posedDir, 'out');
    const posedRun = runBuildCli([...buildArgs(posedDir, posedOut), '--all-sets']);
    const posedSets = existsSync(join(posedOut, 'rig', 'sets.json')) ? readJsonFile(join(posedOut, 'rig', 'sets.json')) : null;
    const posedSetDrawn = (posedSets?.sets as Record<string, Record<string, unknown>> | undefined)?.posed?.drawn;
    const badSetRun = runBuildCli(['check', '--rig', join(posedOut, 'rig'), '--parts', posedOut, '--out', join(posedDir, 'bad-set'), '--set', 'no_such_set']);
    const posedCheck = readJsonFile(join(posedOut, 'check', 'check.json'));
    const posedRigPath = join(posedOut, 'rig', 'rig.json');
    const posedRigDoc = JSON.parse(readFileSync(posedRigPath, 'utf8')) as { skins: { default: Record<string, Record<string, unknown>> } };
    posedRigDoc.skins.default.bottomwear.posed_bottomwear = {
      ...(posedRigDoc.skins.default.bottomwear.bottomwear as Record<string, unknown>),
      image: 'posed_bottomwear.png',
    };
    writeFileSync(posedRigPath, `${JSON.stringify(posedRigDoc, null, 2)}\n`);
    const uncompRun = runBuildCli(['check', '--rig', join(posedOut, 'rig'), '--parts', posedOut, '--out', join(posedDir, 'uncomp-check'), '--set', 'posed']);
    const uncompCheck = readJsonFile(join(posedDir, 'uncomp-check', 'check.json'));
    say(
      'BU170_POSED_ALTERNATE_SET_COMPENSATES_DRAWN_BONE_ANGLES_AND_DROPPING_COMPENSATION_FAILS_SEAM_AND_FOLDS',
      posedRun.status === 0 &&
        checkBarIs(posedCheck, 'seam', 'PASS') &&
        posedRun.out.includes('[check]   seam (posed): setup pose at ') &&
        posedRun.out.includes('0 px over 40, 0.00 rig px') &&
        posedRun.out.includes('ANIMATIONS_DO_NOT_FOLD: PASS') &&
        JSON.stringify(posedSetDrawn) === '{"skirt0":-90,"skirt1":80}' &&
        badSetRun.status === 1 &&
        badSetRun.out.includes('FAIL  CHECK_INPUT_PRESENT:') &&
        uncompRun.status === 1 &&
        failedCheckBars(uncompCheck).join(',') === `seam,${FOLD_LINE}` &&
        uncompRun.out.includes('FAIL  CHECK_SEAM_WITHIN_BAR: the source-grid setup-pose render of set "posed"') &&
        uncompRun.out.includes('FAIL  CHECK_ANIMATIONS_DO_NOT_FOLD: animation "pose_set", mesh "posed_bottomwear"'),
      `compensated build --all-sets exit ${posedRun.status}, sets.json drawn ${JSON.stringify(posedSetDrawn ?? null)}; unknown --set exit ${badSetRun.status}; uncompensated mutant check --set posed exit ${uncompRun.status} (seam fail: ${uncompRun.out.includes('FAIL  CHECK_SEAM_WITHIN_BAR:')}, fold fail: ${uncompRun.out.includes('FAIL  CHECK_ANIMATIONS_DO_NOT_FOLD:')})`,
      'issue #465: an alternate set painted in a pose records its drawn bone angles in sets.json and emits its attachments in the posed bones\' local frame, so check --set / --all-sets and posed animations stay seam-clean and fold-free; dropping the compensation fails both CHECK_SEAM_WITHIN_BAR and CHECK_ANIMATIONS_DO_NOT_FOLD',
    );

    // BU171 — issue #473: subset sets covering one region (mouth visemes a, i, u with parts: ["mouth"]) cut only their
    // covered part from each alternate run, emit slots: { mouth: "<set>_mouth" } in sets.json without drawn or hides,
    // expand {"t": …, "set": "a" | "i" | "u" | null} track keys on the mouth attachment track into "<set>_mouth" / "mouth"
    // so a 12-frame render switches the three mouth shapes while changing 0 pixels outside the mouth region, refuse an
    // uncovered slot with CONFIG_SET_COVERS_SLOT or a missing covered layer with ASSEMBLE_ALT_INPUT_PRESENT, and filter
    // ANIMATIONS_DO_NOT_FOLD under check --set <subset> to the subset set's own covered slots.
    const visDir = join(dir, 'viseme-sets');
    const visCfg = JSON.parse(JSON.stringify(moving)) as Record<string, unknown>;
    const visAss = visCfg.assemble as Record<string, unknown>;
    visAss.plan = [...(visAss.plan as Array<[string, string, string]>), ['mouth', 'head', 'mouth']];
    (visCfg.regions as Record<string, string>).mouth = (visCfg.regions as Record<string, string>).face;
    visAss.alternates = [
      { name: 'a', source: 'painting.png', full: 'full', head: 'head_a', parts: ['mouth'] },
      { name: 'i', source: 'painting.png', full: 'full', head: 'head_i', parts: ['mouth'] },
      { name: 'u', source: 'painting.png', full: 'full', head: 'head_u', parts: ['mouth'] },
    ];
    (visCfg.motion as Record<string, unknown>).animations_from = 'speak.json';
    const baseMouthHead: RunLayerSpec[] = [
      ...HEAD_LAYERS.map((l) => (l.name === 'face' ? { ...l, rects: [{ x0: 0, y0: 16, x1: 24, y1: 28, colour: C }] } : l)),
      { name: 'mouth', depth: 0.4, rects: [{ x0: 6, y0: 28, x1: 18, y1: 32, colour: C }] },
    ];
    writeAssembleFixture(visDir, visCfg, undefined, { full: FULL_LAYERS, head: baseMouthHead });
    writeRun(join(visDir, 'head_a'), [{ name: 'mouth', depth: 0.4, rects: [{ x0: 0, y0: 28, x1: 24, y1: 40, colour: C }] }]);
    writeRun(join(visDir, 'head_i'), [{ name: 'mouth', depth: 0.4, rects: [{ x0: 2, y0: 28, x1: 22, y1: 36, colour: C }] }]);
    writeRun(join(visDir, 'head_u'), [{ name: 'mouth', depth: 0.4, rects: [{ x0: 4, y0: 28, x1: 20, y1: 38, colour: C }] }]);
    writeFileSync(
      join(visDir, 'speak.json'),
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          animations: {
            speak: {
              duration: 1,
              tracks: [
                {
                  slot: 'mouth',
                  property: 'attachment',
                  keys: [
                    { t: 0, set: 'a' },
                    { t: 0.24, set: 'i' },
                    { t: 0.49, set: 'u' },
                    { t: 0.74, set: null },
                    { t: 1, set: null },
                  ],
                },
              ],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const visOut = join(visDir, 'out');
    const visRun = runBuildCli([...buildArgs(visDir, visOut), '--all-sets', '--alt', `body_side=${join(visDir, 'painting.png')}:${join(visDir, 'full')}:${join(visDir, 'head')}`]);
    const visRig = existsSync(join(visOut, 'rig', 'rig.json')) ? readJsonFile(join(visOut, 'rig', 'rig.json')) : null;
    const visSets = existsSync(join(visOut, 'rig', 'sets.json')) ? readJsonFile(join(visOut, 'rig', 'sets.json')) : null;
    const visSetsMap = (visSets?.sets ?? {}) as Record<string, unknown>;
    const visMotion = existsSync(join(visOut, 'rig', 'motion.json')) ? readJsonFile(join(visOut, 'rig', 'motion.json')) : null;
    const speakKeys = (((visMotion?.animations as Record<string, Record<string, unknown>> | undefined)?.speak?.tracks as Array<Record<string, unknown>> | undefined)?.[0]?.keys ?? null);
    const speakRenderDir = join(visDir, 'speak_render');
    const liveRigc = rigcRunnerAt(suiteRigc(), spawnRigc);
    const speakRender = liveRigc(['render', '--candidate', join(visOut, 'check', 'build'), '--animation', 'speak', '--fps', '12', '--max', '64', '--out', speakRenderDir]);
    const speakSet = speakRender.status === 0 ? readFrameSet(speakRenderDir) : null;
    let mouthBoxDiffs = [0, 0, 0];
    let outsideMouthDiffMax = -1;
    if (speakSet !== null && speakSet.frames.length >= 12 && visRig !== null) {
      outsideMouthDiffMax = 0;
      const stageBox = visRig.skeleton as { x: number; y: number; width: number; height: number };
      const toRig = frameToRigMap(stageBox, stageBox.height, speakSet.viewport);
      const f0 = speakSet.frames[0].image;
      const f3 = speakSet.frames[3].image;
      const f6 = speakSet.frames[6].image;
      const f9 = speakSet.frames[9].image;
      // In rig space (64x64) the mouth visemes sit in [16, 28) x [14, 20); outside [15, 29] x [13, 21] no pixel may move across the 12 viseme frames.
      const countDiffInMouth = (aImg: typeof f0, bImg: typeof f0): number => {
        let diffPx = 0;
        for (let y = 0; y < aImg.height; y++) {
          const ry = toRig.sy * y + toRig.ty;
          for (let x = 0; x < aImg.width; x++) {
            const rx = toRig.sx * x + toRig.tx;
            const idx = (y * aImg.width + x) * 4;
            const d = Math.max(
              Math.abs(aImg.data[idx] - bImg.data[idx]),
              Math.abs(aImg.data[idx + 1] - bImg.data[idx + 1]),
              Math.abs(aImg.data[idx + 2] - bImg.data[idx + 2]),
            );
            if (rx >= 15 && rx <= 29 && ry >= 13 && ry <= 21) {
              if (d > 0) diffPx++;
            } else if (d > outsideMouthDiffMax) {
              outsideMouthDiffMax = d;
            }
          }
        }
        return diffPx;
      };
      mouthBoxDiffs = [countDiffInMouth(f0, f3), countDiffInMouth(f3, f6), countDiffInMouth(f6, f9)];
      for (let fi = 1; fi < 12; fi++) countDiffInMouth(f0, speakSet.frames[fi].image);
    }

    // Bar 3: uncovered slot on a track "set" key fails with CONFIG_SET_COVERS_SLOT; missing covered layer in a subset set fails with ASSEMBLE_ALT_INPUT_PRESENT.
    const uncovDir = join(dir, 'viseme-uncovered');
    const uncovCfg = JSON.parse(JSON.stringify(visCfg)) as Record<string, unknown>;
    (uncovCfg.motion as Record<string, unknown>).animations_from = 'uncov.json';
    writeAssembleFixture(uncovDir, uncovCfg, undefined, { full: FULL_LAYERS, head: baseMouthHead });
    writeFileSync(
      join(uncovDir, 'uncov.json'),
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          speak: {
            duration: 1,
            tracks: [{ slot: 'topwear', property: 'attachment', keys: [{ t: 0, set: 'a' }, { t: 1, set: null }] }],
          },
        },
      }),
    );
    const uncovRun = runBuildCli(buildArgs(uncovDir, join(uncovDir, 'out')));

    const missLayerDir = join(dir, 'viseme-missing-layer');
    const missLayerCfg = JSON.parse(JSON.stringify(visCfg)) as Record<string, unknown>;
    delete (missLayerCfg.motion as Record<string, unknown>).animations_from;
    (missLayerCfg.assemble as Record<string, unknown>).alternates = [
      { name: 'e', source: 'painting.png', full: 'full', head: 'head_no_mouth', parts: ['mouth'] },
    ];
    writeAssembleFixture(missLayerDir, missLayerCfg, undefined, { full: FULL_LAYERS, head: baseMouthHead });
    writeRun(join(missLayerDir, 'head_no_mouth'), HEAD_LAYERS);
    const missLayerRun = runBuildCli(buildArgs(missLayerDir, join(missLayerDir, 'out')));

    // Bar 4: on the posed rig where bottomwear folds in pose_set, a subset set covering only ["face"] passes check --set
    // because ANIMATIONS_DO_NOT_FOLD counts folds only on the subset set's own slots.
    const posedPartsPath = join(posedOut, 'parts.json');
    const posedPartsDoc = JSON.parse(readFileSync(posedPartsPath, 'utf8')) as {
      parts: Array<Record<string, unknown>>;
      alternates: Array<Record<string, unknown>>;
      recomposite: Record<string, unknown>;
    };
    const faceRec = posedPartsDoc.parts.find((p) => p.name === 'face') as Record<string, unknown>;
    copyFileSync(join(posedOut, 'parts', 'face.png'), join(posedOut, 'parts', 'a_face.png'));
    copyFileSync(join(posedOut, 'rig', 'images', 'face.png'), join(posedOut, 'rig', 'images', 'a_face.png'));
    posedPartsDoc.alternates.push({
      name: 'a',
      parts: ['face'],
      slots: { face: 'a_face' },
      records: [{ ...faceRec }],
      ghost_px: {},
      recomposite: posedPartsDoc.recomposite,
    });
    writeFileSync(posedPartsPath, `${JSON.stringify(posedPartsDoc, null, 2)}\n`);
    posedRigDoc.skins.default.face.a_face = {
      ...(posedRigDoc.skins.default.face.face as Record<string, unknown>),
      image: 'a_face.png',
    };
    writeFileSync(posedRigPath, `${JSON.stringify(posedRigDoc, null, 2)}\n`);
    const posedSetsPath = join(posedOut, 'rig', 'sets.json');
    const posedSetsDoc = JSON.parse(readFileSync(posedSetsPath, 'utf8')) as { sets: Record<string, unknown> };
    posedSetsDoc.sets.a = { slots: { face: 'a_face' } };
    writeFileSync(posedSetsPath, `${JSON.stringify(posedSetsDoc, null, 2)}\n`);
    const subsetFoldRun = runBuildCli(['check', '--rig', join(posedOut, 'rig'), '--parts', posedOut, '--out', join(posedDir, 'subset-check'), '--set', 'a']);
    say(
      'BU171_SUBSET_SETS_COVER_ONE_REGION_AND_TRACK_SET_KEYS_SWITCH_IT_WITH_ZERO_OUTSIDE_DIFF_AND_REFUSE_UNCOVERED_OR_MISSING_LAYERS',
      visRun.status === 0 &&
        existsSync(join(visOut, 'parts', 'a_mouth.png')) &&
        existsSync(join(visOut, 'parts', 'i_mouth.png')) &&
        existsSync(join(visOut, 'parts', 'u_mouth.png')) &&
        !existsSync(join(visOut, 'parts', 'a_face.png')) &&
        JSON.stringify(visSetsMap.a) === '{"slots":{"mouth":"a_mouth"}}' &&
        JSON.stringify(visSetsMap.i) === '{"slots":{"mouth":"i_mouth"}}' &&
        JSON.stringify(visSetsMap.u) === '{"slots":{"mouth":"u_mouth"}}' &&
        JSON.stringify(speakKeys) === '[{"t":0,"v":"a_mouth"},{"t":0.24,"v":"i_mouth"},{"t":0.49,"v":"u_mouth"},{"t":0.74,"v":"mouth"},{"t":1,"v":"mouth"}]' &&
        speakRender.status === 0 &&
        mouthBoxDiffs.every((d) => d > 0) &&
        outsideMouthDiffMax === 0 &&
        uncovRun.status === 1 &&
        uncovRun.out.includes('FAIL  CONFIG_SET_COVERS_SLOT:') &&
        uncovRun.out.includes('names alternate set "a" on slot "topwear", which set "a" does not cover (set "a" covers: "mouth")') &&
        entries(join(uncovDir, 'out')).length === 0 &&
        missLayerRun.status === 1 &&
        missLayerRun.out.includes('FAIL  ASSEMBLE_ALT_INPUT_PRESENT:') &&
        entries(join(missLayerDir, 'out')).length === 0 &&
        subsetFoldRun.status === 0 &&
        subsetFoldRun.out.includes('ANIMATIONS_DO_NOT_FOLD: PASS'),
      `viseme build exit ${visRun.status}, sets a/i/u ${JSON.stringify([visSetsMap.a, visSetsMap.i, visSetsMap.u])}, speak keys ${JSON.stringify(speakKeys)}, mouth diffs [a->i, i->u, u->null]=${JSON.stringify(mouthBoxDiffs)}, outside diff max=${outsideMouthDiffMax}; uncovered slot exit ${uncovRun.status}; missing layer exit ${missLayerRun.status}; subset check --set a on folding rig exit ${subsetFoldRun.status}`,
      'issue #473: subset sets in assemble.alternates cut only their covered parts, emit slots: {<part>: "<set>_<part>"} in sets.json, expand {"set": "<name>" | null} attachment track keys in motion.animations_from with 0 pixel diff outside the region, refuse uncovered slots (CONFIG_SET_COVERS_SLOT) and missing layers (ASSEMBLE_ALT_INPUT_PRESENT), and filter ANIMATIONS_DO_NOT_FOLD under check --set to the subset\'s own slots',
    );

    return { liveRigc };
}
