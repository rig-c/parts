import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { COINCIDE_LINE } from '../../src/coincide.ts';
import { selftestCliArgs } from '../../fixtures/check_options.ts';
import { SETUP_PAINTING_LINE as SETUP_PAINTING_LINE978 } from '../../src/setuppainting.ts';
import { assembleConfig, EXPECTED_PARTS } from '../../fixtures/assemble_fixture.ts';
import { SOURCE_LINE } from '../../src/check.ts';
import { type RegionAttachment, type RigSpec } from '../../src/rig.ts';
import { withoutConfigRecord } from './build-records.ts';
import type { BuildContext } from './build-context.ts';

export function runBuildRequirementsCases({
  torsoTop, moving, dir, runBuildCli, buildArgs, say, readJsonFile, treeDiff, treeProductFiles,
  entries, ROOT, out, checkBuildMatchesModel,
}: Pick<BuildContext,
  'torsoTop' | 'moving' | 'dir' | 'runBuildCli' | 'buildArgs' | 'say' | 'readJsonFile' | 'treeDiff' |
  'treeProductFiles' | 'entries' | 'ROOT' | 'out' | 'checkBuildMatchesModel'
>) {
    // Issue #73 through the whole build: the green build's swinging skirt bone as a one-link chain. The link
    // hangs straight down from the top of the skirt's box, so by hand it is turned -90 with the box's height
    // as its length, and the skirt's region is turned back by 90.
    const hang = assembleConfig();
    const skirtBox = EXPECTED_PARTS.parts.find((p) => p.name === 'bottomwear') as { x: number; y: number; w: number; h: number };
    hang.bones = [
      { name: 'anchor', parent: 'root', at: [0, 0] },
      { name: 'chest', parent: 'root', at: [torsoTop.x + torsoTop.w / 2, torsoTop.y] },
      { chain: 'skirt', parent: 'root', points: [[skirtBox.x + skirtBox.w / 2, skirtBox.y]], tip: [skirtBox.x + skirtBox.w / 2, skirtBox.y + skirtBox.h] },
    ];
    hang.regions = { ...(moving.regions as Record<string, string>), bottomwear: 'skirt0' };
    hang.motion = {
      duration: 1,
      tracks: [
        { bone: 'chest', prop: 'translatey', amp: 1, period: 1, phase: 0 },
        { chain: 'skirt', amps: [2], period: 1, phase: 0, lag: 0 },
      ],
    };
    writeFileSync(join(dir, 'hang.json'), `${JSON.stringify(hang, null, 2)}\n`);
    const hangOut = join(dir, 'hang');
    const hung = runBuildCli(buildArgs(dir, hangOut, 'hang.json'));
    const hangRig = existsSync(join(hangOut, 'rig', 'rig.json')) ? (JSON.parse(readFileSync(join(hangOut, 'rig', 'rig.json'), 'utf8')) as RigSpec) : null;
    const link = hangRig?.bones.find((b) => b.name === 'skirt0');
    const skirtRegion = hangRig?.skins.default.bottomwear?.bottomwear as RegionAttachment | undefined;
    const hangCheck = existsSync(join(hangOut, 'check', 'check.json')) ? (JSON.parse(readFileSync(join(hangOut, 'check', 'check.json'), 'utf8')) as Record<string, unknown>) : null;
    say(
      'BU09_A_BUILD_TURNS_A_CHAIN_LINK_ALONG_ITS_CHAIN_TURNS_ITS_REGION_BACK_AND_CHECKS_GREEN',
      hung.status === 0 && link?.rotation === -90 && link.length === skirtBox.h && skirtRegion?.rotation === 90 && hangCheck?.PASS === true && hangCheck.loop_max_diff === 0 && hangCheck.gate_spine_html_green === true,
      `exit ${hung.status}; skirt0 ${JSON.stringify(link ?? null)} (by hand: rotation -90, length ${skirtBox.h}); bottomwear ${JSON.stringify(skirtRegion ?? null)}; check.json PASS ${String(hangCheck?.PASS)}, loop_max_diff ${String(hangCheck?.loop_max_diff)}, gate ${String(hangCheck?.gate_spine_html_green)}`,
      'the turned emitter end to end: assemble, rig, rigc\'s gate on a turned link and a turned-back region, the render, and every line check reads — a chain\'s link straight down is turned -90 and carries the distance to its tip, and its region is drawn upright',
    );

    const keyed = JSON.parse(JSON.stringify(hang)) as typeof hang & { motion: { tracks: unknown[] } };
    keyed.motion.tracks.push({ bone: 'skirt0', prop: 'scalex', amp: 0.01, period: 1, phase: 0, base: 1 });
    writeFileSync(join(dir, 'keyed.json'), `${JSON.stringify(keyed, null, 2)}\n`);
    const keyedOut = join(dir, 'keyed');
    const stretched = runBuildCli(buildArgs(dir, keyedOut, 'keyed.json'));
    const keyFail = stretched.out.split('\n').find((l) => l.startsWith('[rig]   FAIL  RIG_KEY_FRAME_UNTURNED: ')) ?? null;
    say(
      'BU10_A_SCALE_KEY_ON_A_TURNED_LINK_STOPS_THE_BUILD_AT_RIG_BY_NAME_AND_NOTHING_AFTER_IT',
      stretched.status === 1 &&
        keyFail !== null &&
        keyFail.includes('config.motion.tracks[2] (bone "skirt0", scalex)') &&
        keyFail.includes('"skirt0" is turned -90 degrees') &&
        stretched.out.includes('build: stopped at rig; no later stage ran') &&
        !stretched.out.includes('[check]') &&
        !existsSync(join(keyedOut, 'rig', 'rig.json')),
      `exit ${stretched.status}; ${keyFail ?? 'no [rig] FAIL line'}; rig.json written: ${existsSync(join(keyedOut, 'rig', 'rig.json'))}`,
      'a scalex key on a link turned -90 would stretch the skirt along its length, not across it; the rig stage refuses it before rigc runs, and emit-only-after-green holds across stages',
    );

    // Issue #92 through the whole build: BU09's hanging skirt with a scene target under root and a
    // transform constraint holding the chest at the target's world rotation (0, which is the chest's
    // own: the pose does not move), carrying a record and a note; the same without them; and a field
    // rigc does not read. A physics constraint on the swinging link builds green too; check failed it on
    // CHECK_LOOP_CLOSES (75/255 at t = 1 s, measured) until issue #183, which reads the loop with every
    // physics constraint left out (CK511-CK513): physics carries state from one frame to the next.
    const sceneCfg = (constraint: Record<string, unknown>): Record<string, unknown> => {
      const c = JSON.parse(JSON.stringify(hang)) as Record<string, unknown>;
      c.bones = [...(c.bones as unknown[]), { name: 'tgt', parent: 'root', at: [skirtBox.x + skirtBox.w, skirtBox.y + skirtBox.h] }];
      c.constraints = [constraint];
      return c;
    };
    const level = { name: 'level', type: 'transform', bones: ['chest'], source: 'tgt', properties: { rotate: { to: { rotate: {} } } } };
    writeFileSync(join(dir, 'scene-noted.json'), `${JSON.stringify(sceneCfg({ ...level, note: 'the chest stays level with the scene', 'x-tuned': { mixRotate: [0.5, 1] } }), null, 2)}\n`);
    writeFileSync(join(dir, 'scene.json'), `${JSON.stringify(sceneCfg(level), null, 2)}\n`);
    writeFileSync(join(dir, 'scene-half.json'), `${JSON.stringify(sceneCfg({ ...level, mixRotate: 0.5 }), null, 2)}\n`);
    const notedOut = join(dir, 'scene-noted');
    const plainOut = join(dir, 'scene');
    const halfOut = join(dir, 'scene-half');
    const noted = runBuildCli(buildArgs(dir, notedOut, 'scene-noted.json'));
    const plain = runBuildCli(buildArgs(dir, plainOut, 'scene.json'));
    const half = runBuildCli(buildArgs(dir, halfOut, 'scene-half.json'));
    const sceneRig = readJsonFile(join(notedOut, 'rig', 'rig.json'));
    const sceneCheck = readJsonFile(join(notedOut, 'check', 'check.json'));
    say(
      'BU13_A_CONFIG_WITH_A_SCENE_TARGET_AND_A_TRANSFORM_CONSTRAINT_BUILDS_AND_CHECKS_GREEN_WITH_THE_CONSTRAINT_AND_ITS_DETACHED_RULE_IN_RIG_JSON',
      noted.status === 0 && JSON.stringify(sceneRig?.constraints) === JSON.stringify([level]) && JSON.stringify(sceneRig?.invariants) === JSON.stringify({ detached: [{ bone: 'tgt', notUnder: 'chest', why: 'rig-parts: "tgt" is the source of transform constraint "level" (config.constraints[0]), and "chest" is a bone it drives; under it, driving it would move what it follows' }] }) && sceneCheck?.PASS === true && sceneCheck.gate_spine_html_green === true,
      `exit ${noted.status}; rig.json constraints ${JSON.stringify(sceneRig?.constraints ?? null)}, invariants ${JSON.stringify(sceneRig?.invariants ?? null)}; check.json PASS ${String(sceneCheck?.PASS)}, gate ${String(sceneCheck?.gate_spine_html_green)}${noted.status === 0 ? '' : `; ${noted.out.split('\n').filter((l) => l.includes('FAIL')).slice(0, 3).join(' | ')}`}`,
      'issue #92 end to end: the constraint goes to rigc as written but its note and record, the scene target is declared detached from the bone it drives, rigc\'s gate passes both (RG60 shows A25 reading the declaration), and every line check reads stays green',
    );

    // Issue #607: two config files, so each check.json names its own; the record is set aside (withoutConfigRecord).
    const sameTree = treeDiff(notedOut, plainOut, withoutConfigRecord);
    const halfTree = treeDiff(plainOut, halfOut, withoutConfigRecord);
    const plainRigFile = join(plainOut, 'rig', 'rig.json');
    const halfRigFile = join(halfOut, 'rig', 'rig.json');
    const rigFilesPresent = [plainRigFile, halfRigFile].every((file) => existsSync(file) && statSync(file).isFile());
    const rigBytesDiffer = rigFilesPresent && !readFileSync(plainRigFile).equals(readFileSync(halfRigFile));
    const constraintValues = rigFilesPresent &&
      JSON.stringify(readJsonFile(plainRigFile)?.constraints) === JSON.stringify([level]) &&
      JSON.stringify(readJsonFile(halfRigFile)?.constraints) === JSON.stringify([{ ...level, mixRotate: 0.5 }]);
    say(
      'BU14_A_RECORD_AND_A_NOTE_ON_A_CONSTRAINT_LEAVE_EVERY_FILE_THE_BUILD_WRITES_BYTE_IDENTICAL_AND_ONE_VALUE_DOES_NOT',
      plain.status === 0 && half.status === 0 && sameTree.length === 0 && rigBytesDiffer && constraintValues,
      `with the note and record against without: ${sameTree.length === 0 ? `${treeProductFiles(plainOut).length} file(s), byte-identical` : sameTree.slice(0, 3).join('; ')}; mixRotate 0.5 against none written (1): ${halfTree.length} file(s) differ (${halfTree.slice(0, 2).join('; ')}); rig.json file bytes differ: ${rigBytesDiffer}, constraint values preserved: ${constraintValues}`,
      'issue #70\'s door holds on a constraint too: a record and a note are read by nothing, so they move no byte; the planted value is the witness that the comparison sees a change in the constraint',
    );

    writeFileSync(join(dir, 'scene-typo.json'), `${JSON.stringify(sceneCfg({ ...level, mixRotatee: 1 }), null, 2)}\n`);
    const typoOut = join(dir, 'scene-typo');
    const typo = runBuildCli(buildArgs(dir, typoOut, 'scene-typo.json'));
    const typoLine = typo.out.split('\n').find((l) => l.startsWith('[rig]   FAIL  RIG_RIGC_GREEN: ')) ?? null;
    say(
      'BU15_A_CONSTRAINT_FIELD_RIGC_DOES_NOT_READ_STOPS_THE_BUILD_AT_RIG_IN_RIGCS_WORDS',
      typo.status === 1 && typoLine !== null && typoLine.includes('constraint "level" (transform) has a key this compiler does not read: "mixRotatee"') && typo.out.includes('build: stopped at rig; no later stage ran') && !existsSync(join(typoOut, 'rig', 'rig.json')),
      `exit ${typo.status}; ${typoLine?.slice(0, 260) ?? 'no [rig] RIG_RIGC_GREEN line'}…; rig.json written: ${existsSync(join(typoOut, 'rig', 'rig.json'))}`,
      'the loader keeps no second schema: a field rigc does not read is rigc\'s refusal, printed as rigc wrote it, and nothing after the rig stage runs',
    );

    // Issue #93: --requirements through build.
    const reqFile = (name: string, body: Record<string, unknown>): string => {
      const pth = join(dir, `${name}.json`);
      writeFileSync(pth, `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 4, ...body }, null, 2)}\n`);
      return pth;
    };
    const badOut = join(dir, 'req-bad');
    const badReq = runBuildCli([...buildArgs(dir, badOut), '--requirements', reqFile('req-bad', { spec: 'spine-parts-requirements/0', requirements: [] })]);
    say(
      'BU17_A_REQUIREMENTS_FILE_CHECK_WOULD_REFUSE_STOPS_BUILD_BEFORE_ASSEMBLE_WRITES_ANYTHING',
      badReq.status === 1 && badReq.out.includes('[assemble]   FAIL  REQUIREMENTS_FIELD: ') && badReq.out.includes('build: stopped at assemble; no later stage ran') && entries(badOut).length === 0,
      `exit ${badReq.status}; ${(badReq.out.split('\n').find((l) => l.includes('REQUIREMENTS_FIELD')) ?? 'no REQUIREMENTS_FIELD line').trim().slice(0, 140)}; --out holds [${entries(badOut).join(', ')}]`,
      "the file's own shape needs no rig, so build reads it with the config, before assemble: a malformed file costs no build, as a config rig would refuse costs none",
    );
    const reqOut = join(dir, 'req-out');
    const swingReq = runBuildCli([...buildArgs(dir, reqOut), '--requirements', reqFile('req-skirt', { requirements: [{ name: 'SKIRT_RANGE', kind: 'range', animation: 'idle', bone: 'skirt', lo_degrees: -3, hi_degrees: 3 }] })]);
    const skirtFig = readJsonFile(join(reqOut, 'check', 'check.json'));
    const skirtLine = ((skirtFig?.requirements as { lines?: Record<string, Record<string, unknown>> } | undefined)?.lines?.SKIRT_RANGE ?? {}) as Record<string, unknown>;
    const lo = Number(skirtLine.least_degrees);
    const hi = Number(skirtLine.greatest_degrees);
    say(
      'BU18_BUILD_FORWARDS_REQUIREMENTS_TO_CHECK_WHICH_MEASURES_AND_PRINTS_THEM_UNDER_ITS_PREFIX',
      swingReq.status === 0 &&
        swingReq.out.includes('[check]   SKIRT_RANGE: PASS — ') &&
        swingReq.out.includes('[check]   requirements: 1 declared — 1 measured (1 PASS, 0 FAIL), 0 NOT MEASURABLE; not declared: contact, follow, aim, stretch, seam') &&
        existsSync(join(reqOut, 'check', 'requirements', 'as-declared', 'idle', 'frames.json')) &&
        skirtLine.status === 'PASS' &&
        hi > 0 &&
        lo < 0 &&
        Math.max(Math.abs(lo), Math.abs(hi)) <= 2 + 1e-4,
      `exit ${swingReq.status}; ${(swingReq.out.split('\n').find((l) => l.includes('SKIRT_RANGE:')) ?? 'no SKIRT_RANGE line').trim().slice(0, 200)}`,
      "build runs the same check stage with the same flag: the fixture's idle swings the skirt as a sine of amplitude 2 degrees, so its rotation from setup stays within ±2 by hand and goes both ways",
    );
    const unknownOut = join(dir, 'req-unknown');
    const unknownReq = runBuildCli([...buildArgs(dir, unknownOut), '--requirements', reqFile('req-unknown', { requirements: [{ name: 'TAIL_RANGE', kind: 'range', animation: 'idle', bone: 'tail', lo_degrees: -3, hi_degrees: 3 }] })]);
    say(
      'BU19_A_NAME_THE_BUILT_RIG_DOES_NOT_HAVE_STOPS_BUILD_AT_CHECK_BEFORE_THE_CHECK_BUILDS',
      unknownReq.status === 1 && unknownReq.out.includes('[check]   FAIL  REQUIREMENTS_RESOLVES: requirement "TAIL_RANGE" (range)') && unknownReq.out.includes('build: stopped at check; no later stage ran') && !existsSync(join(unknownOut, 'check', 'build')) && existsSync(join(unknownOut, 'rig', 'rig.json')),
      `exit ${unknownReq.status}; ${(unknownReq.out.split('\n').find((l) => l.includes('REQUIREMENTS_RESOLVES')) ?? 'no REQUIREMENTS_RESOLVES line').trim().slice(0, 160)}; check/build ${existsSync(join(unknownOut, 'check', 'build')) ? 'WRITTEN' : 'not written'}`,
      'names resolve against the rig the rig stage wrote, so a bone it does not hold is refused in the check, by name, before rigc builds there',
    );

    // BU178–BU180 — issue #556: the requirements file a build needed is recorded where a rebuild finds it. The fixture is
    // BU18's skirt range, written as reqs.json beside the config. A is built with the flag typed relative to the run's
    // directory, which is the config's; B from a copy of the config that declares the same relative path, no flag.
    const reqBody = { requirements: [{ name: 'SKIRT_RANGE', kind: 'range', animation: 'idle', bone: 'skirt', lo_degrees: -3, hi_degrees: 3 }] };
    const reqsPath = reqFile('reqs', reqBody);
    const reqsSha = createHash('sha256').update(readFileSync(reqsPath)).digest('hex');
    const declaring = (name: string, declared: string): string => {
      writeFileSync(join(dir, name), `${JSON.stringify({ ...moving, requirements: declared }, null, 2)}\n`);
      return name;
    };
    const runIn = (args: string[]): { status: number; out: string } => {
      const r = spawnSync('bun', [join(ROOT, 'cli.ts'), ...selftestCliArgs(args)], { cwd: dir, encoding: 'utf8' });
      return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
    };
    const flagOut = join(dir, 'req-flag');
    const byFlag = runIn([...buildArgs(dir, flagOut), '--requirements', 'reqs.json']);
    const configOut = join(dir, 'req-config');
    const byConfig = runIn(buildArgs(dir, configOut, declaring('config-reqs.json', 'reqs.json')));
    const recordOf = (out: string): Record<string, unknown> | null => ((readJsonFile(join(out, 'check', 'check.json'))?.requirements as Record<string, unknown> | undefined)?.file ?? null) as Record<string, unknown> | null;
    // Issue #607: the rebuild reads another config file (the one that declares the requirements), and check.json names
    // the config each build read, so that record is set aside here; BU211 holds both records.
    const rebuildDiff = treeDiff(flagOut, configOut, withoutConfigRecord);
    const flagRecord = recordOf(flagOut);
    const showRecord = (r: Record<string, unknown> | null): string => (r === null ? 'none' : `{path ${JSON.stringify(r.path)}, sha256 ${String(r.sha256).slice(0, 16)}, keys ${JSON.stringify(r.keys)}}`);
    say(
      'BU178_A_BUILD_WITH_REQUIREMENTS_REBUILT_FROM_A_CONFIG_THAT_DECLARES_THEM_IS_BYTE_IDENTICAL_AND_RECORDS_THE_FILE',
      byFlag.status === 0 &&
        byConfig.status === 0 &&
        byConfig.out.includes('[check]   SKIRT_RANGE: PASS — ') &&
        rebuildDiff.length === 0 &&
        treeProductFiles(flagOut).length > 0 &&
        JSON.stringify(flagRecord) === JSON.stringify({ path: '../../reqs.json', sha256: reqsSha, keys: ['spec', 'fps', 'requirements'] }),
      `--requirements reqs.json: exit ${byFlag.status}; config.requirements "reqs.json", no flag: exit ${byConfig.status}; ${rebuildDiff.length === 0 ? `${treeProductFiles(flagOut).length} file(s) under out/, byte-identical` : rebuildDiff.slice(0, 3).join('; ')}; check.json requirements.file ${showRecord(flagRecord)} (file sha256 ${reqsSha.slice(0, 16)})`,
      "issue #556, bar 1: a rig built with the flag rebuilds byte for byte from its config alone once the config names the file; the record is the path as the caller wrote it, never resolved, so the two writings of one relative path are the same bytes, and its digest and keys say what the file asked without opening it",
    );

    const otherPath = reqFile('reqs-other', { ...reqBody, not_swinging: ['bottomwear'] });
    const conflictOut = join(dir, 'req-conflict');
    const conflict = runIn([...buildArgs(dir, conflictOut, 'config-reqs.json'), '--requirements', otherPath]);
    const conflictLine = conflict.out.split('\n').find((l) => l.startsWith('[assemble]   FAIL  BUILD_REQUIREMENTS_CONFLICT: ')) ?? null;
    say(
      'BU179_A_FLAG_NAMING_OTHER_BYTES_THAN_THE_CONFIG_S_REQUIREMENTS_IS_REFUSED_BY_NAME_BEFORE_ASSEMBLE_WRITES',
      conflict.status === 1 &&
        conflictLine !== null &&
        conflictLine.includes(`--requirements ${otherPath} and config.requirements "reqs.json"`) &&
        conflictLine.includes(`(sha256 ${createHash('sha256').update(readFileSync(otherPath)).digest('hex').slice(0, 16)})`) &&
        conflictLine.includes(`${reqsPath} (sha256 ${reqsSha.slice(0, 16)})`) &&
        conflict.out.includes('build: stopped at assemble; no later stage ran') &&
        entries(conflictOut).length === 0,
      `exit ${conflict.status}; ${conflictLine?.trim().slice(0, 240) ?? 'no BUILD_REQUIREMENTS_CONFLICT line'}; --out holds [${entries(conflictOut).join(', ')}]`,
      'issue #556, bar 2: a build reads one requirements file and records it; a flag and a declaration that disagree leave no way to tell which the author meant, so both are named and nothing is built',
    );

    const copyPath = join(dir, 'reqs-copy.json');
    writeFileSync(copyPath, readFileSync(reqsPath));
    const sameOut = join(dir, 'req-same');
    const same = runIn([...buildArgs(dir, sameOut, 'config-reqs.json'), '--requirements', reqsPath]);
    const copyOut = join(dir, 'req-copy');
    const copy = runIn([...buildArgs(dir, copyOut, 'config-reqs.json'), '--requirements', copyPath]);
    const sameDiff = treeDiff(configOut, sameOut);
    const copyDiff = treeDiff(configOut, copyOut);
    say(
      'BU180_THE_CONFIG_S_REQUIREMENTS_FILE_NAMED_BY_THE_FLAG_TOO_OR_ITS_BYTES_COPIED_BUILDS_THE_CONFIG_S_BYTES_WITH_ONE_RECORD',
      same.status === 0 &&
        copy.status === 0 &&
        sameDiff.length === 0 &&
        copyDiff.length === 0 &&
        JSON.stringify(recordOf(sameOut)) === JSON.stringify(recordOf(configOut)),
      `the same file by its absolute path: exit ${same.status}, ${sameDiff.length === 0 ? 'compared files byte-identical to the config-only build' : sameDiff.slice(0, 2).join('; ')}; a copy of its bytes: exit ${copy.status}, ${copyDiff.length === 0 ? 'byte-identical' : copyDiff.slice(0, 2).join('; ')}; record ${showRecord(recordOf(sameOut))}`,
      "issue #556, bar 2's other half: one file named twice is one input — the declaration is read and recorded, so a build given both writes what the config alone writes; the record names the file once",
    );

    // BU978–BU980 — issue #978: build's --source is the painting assemble reads; a requirements file that declares
    // setup_painting needs that painting in the check, so build hands it on then, and only then. The verdict is held to
    // check --source run by hand on the build's own rig and parts, not to a figure written here.
    const paintReqPath = reqFile('req-setup-painting', { requirements: [], setup_painting: { rgb_tolerance: 60, regions: [{ name: 'corner', box: [0, 0, 1, 1], max_pixels: 0 }] } });
    const paintOut = join(dir, 'req-setup-painting-build');
    const paintBuild = runBuildCli([...buildArgs(dir, paintOut), '--requirements', paintReqPath]);
    const paintFig = readJsonFile(join(paintOut, 'check', 'check.json'));
    const paintByHandOut = join(dir, 'req-setup-painting-check');
    const paintByHand = runBuildCli(['check', '--rig', join(paintOut, 'rig'), '--parts', paintOut, '--source', join(dir, 'painting.png'), '--requirements', paintReqPath, '--out', paintByHandOut]);
    const paintByHandFig = readJsonFile(join(paintByHandOut, 'check.json'));
    const verdictOf = (fig: Record<string, unknown> | null): string => JSON.stringify(fig === null ? null : { PASS: fig.PASS, [SETUP_PAINTING_LINE978]: fig[SETUP_PAINTING_LINE978], [SOURCE_LINE]: fig[SOURCE_LINE] });
    const refusedFor = (text: string): string => text.split('\n').find((l) => l.includes('CHECK_SETUP_PAINTING_SOURCE'))?.trim().slice(0, 160) ?? 'no CHECK_SETUP_PAINTING_SOURCE line';
    say(
      'BU978_A_REQUIREMENTS_FILE_DECLARING_SETUP_PAINTING_READS_THE_SAME_VERDICT_UNDER_BUILD_AS_UNDER_CHECK_SOURCE',
      paintFig !== null &&
        paintByHandFig !== null &&
        paintBuild.status === paintByHand.status &&
        !paintBuild.out.includes('CHECK_SETUP_PAINTING_SOURCE') &&
        (paintFig[SETUP_PAINTING_LINE978] as { status?: string } | undefined)?.status !== undefined &&
        verdictOf(paintFig) === verdictOf(paintByHandFig),
      `build exit ${paintBuild.status}, check --source exit ${paintByHand.status}; build ${verdictOf(paintFig)}; check ${verdictOf(paintByHandFig)}; ${refusedFor(paintBuild.out)}`,
      'issue #978 bar 1: build forwarded --requirements but not the painting, so a declared setup_painting refused CHECK_SETUP_PAINTING_SOURCE under build while check --source on the same output measured it; one painting, one verdict',
    );

    // Without a source: build cannot be run without one (--source is assemble's), so the case is check's on the same
    // output, which keeps its refusal by name; and build without --source still stops at its own usage line.
    const paintNoSource = runBuildCli(['check', '--rig', join(paintOut, 'rig'), '--parts', paintOut, '--requirements', paintReqPath, '--out', join(dir, 'req-setup-painting-nosource')]);
    const paintNoSourceBuild = runBuildCli(['build', '--config', join(dir, 'config.json'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', join(dir, 'req-setup-painting-nosource-build'), '--requirements', paintReqPath]);
    say(
      'BU979_WITHOUT_A_SOURCE_A_DECLARED_SETUP_PAINTING_IS_STILL_REFUSED_CHECK_SETUP_PAINTING_SOURCE_BY_NAME',
      paintNoSource.status === 1 &&
        paintNoSource.out.includes('FAIL  CHECK_SETUP_PAINTING_SOURCE: requirements.setup_painting') &&
        paintNoSourceBuild.status === 2 &&
        paintNoSourceBuild.out.split('\n')[0] === '  FAIL  USAGE: build needs --source (see rig-parts guide USAGE)',
      `check without --source: exit ${paintNoSource.status}, ${refusedFor(paintNoSource.out)}; build without --source: exit ${paintNoSourceBuild.status}, "${paintNoSourceBuild.out.split('\n')[0]?.trim()}"`,
      'issue #978 bar 2: the forward does not stand in for a painting nobody gave; the refusal keeps its name',
    );

    // No requirements file, or one that does not declare setup_painting: the check is given no painting, as before, so
    // check.json carries neither line. The green build above (BU01) and BU18's are the two cases.
    const noPaintingLines = (fig: Record<string, unknown> | null): boolean => fig !== null && !Object.hasOwn(fig, SOURCE_LINE) && !Object.hasOwn(fig, SETUP_PAINTING_LINE978);
    const greenFig = readJsonFile(join(out, 'check', 'check.json'));
    say(
      'BU980_A_BUILD_WHOSE_REQUIREMENTS_DO_NOT_DECLARE_SETUP_PAINTING_HANDS_THE_CHECK_NO_PAINTING',
      noPaintingLines(greenFig) && noPaintingLines(skirtFig) && paintFig !== null && Object.hasOwn(paintFig, SOURCE_LINE),
      `no requirements: ${noPaintingLines(greenFig) ? 'neither line' : 'A LINE'}; requirements without setup_painting: ${noPaintingLines(skirtFig) ? 'neither line' : 'A LINE'}; with it: ${SOURCE_LINE} ${paintFig !== null && Object.hasOwn(paintFig, SOURCE_LINE) ? 'written' : 'absent'}`,
      'issue #978 bar 3: the painting reaches the check only where a declaration needs it, so a build without one writes the bytes it wrote before',
    );

    // BU210–BU212 — issue #607: build records the config it read in check.json, beside #556's requirements record and
    // in its shape: the path as --config was typed (never resolved) and the sha256 of the bytes the full loader parsed.
    // The expected digests are sha256 of the fixture's own files, taken here; nothing is copied from a run.
    const shaOf = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
    const configSha = shaOf(join(dir, 'config.json'));
    const configRecordOf = (out: string): Record<string, unknown> | null => (readJsonFile(join(out, 'check', 'check.json'))?.config ?? null) as Record<string, unknown> | null;
    const namesFile = (r: Record<string, unknown> | null, typed: string, file: string): boolean => JSON.stringify(r) === JSON.stringify({ path: typed, sha256: shaOf(file) });
    const keysOf = (out: string): string[] => Object.keys(readJsonFile(join(out, 'check', 'check.json')) ?? {});
    const relOut = join(dir, 'config-relative');
    const relArgs = buildArgs(dir, relOut);
    relArgs[relArgs.indexOf('--config') + 1] = 'config.json';
    const byRel = runIn(relArgs);
    const relRecord = configRecordOf(relOut);
    const showConfig = (r: Record<string, unknown> | null): string => (r === null ? 'none' : `{path ${JSON.stringify(r.path)}, sha256 ${String(r.sha256).slice(0, 16)}}`);
    // The planted negative: the same record held to another file's bytes — the requirements file beside it, and a
    // copy of the config one newline longer, which loads to the same config — must not match.
    const longer = join(dir, 'config-longer.json');
    writeFileSync(longer, `${readFileSync(join(dir, 'config.json'), 'utf8')}\n`);
    const plantedOther = namesFile(relRecord, 'config.json', reqsPath);
    const plantedLonger = namesFile(relRecord, 'config.json', longer);
    say(
      'BU210_BUILD_RECORDS_THE_CONFIG_IT_READ_AS_TYPED_WITH_THE_SHA256_OF_ITS_BYTES_AND_ANOTHER_FILE_S_DIGEST_DOES_NOT_MATCH',
      byRel.status === 0 &&
        namesFile(relRecord, 'config.json', join(dir, 'config.json')) &&
        Object.keys(relRecord ?? {}).join(',') === 'path,sha256' &&
        keysOf(relOut).slice(-2).join(',') === 'config,PASS' &&
        !plantedOther &&
        !plantedLonger,
      `--config config.json typed relative to the run's directory: exit ${byRel.status}; check.json config ${showConfig(relRecord)} (the file's sha256 ${configSha.slice(0, 16)}), keys ending [${keysOf(relOut).slice(-2).join(', ')}]; planted, the record held to reqs.json's bytes: ${plantedOther ? 'MATCHES' : 'refused'}, to a copy one newline longer: ${plantedLonger ? 'MATCHES' : 'refused'}`,
      "issue #607's bar: a consumer ties a build to its config by hash rather than by where the files sit, so the record is the argument as typed — a relative path stays relative, so the bytes do not move with the directory — and the digest of the bytes read, which a file of other bytes, even one that loads to the same config, does not match",
    );

    const flagConfig = configRecordOf(flagOut);
    const declaringConfig = configRecordOf(configOut);
    say(
      'BU211_BESIDE_A_REQUIREMENTS_RECORD_THE_CONFIG_RECORD_COMES_FIRST_AND_EACH_BUILD_NAMES_ITS_OWN_CONFIG',
      namesFile(flagConfig, join(dir, 'config.json'), join(dir, 'config.json')) &&
        namesFile(declaringConfig, join(dir, 'config-reqs.json'), join(dir, 'config-reqs.json')) &&
        keysOf(flagOut).slice(-3).join(',') === 'config,requirements,PASS' &&
        keysOf(configOut).slice(-3).join(',') === 'config,requirements,PASS' &&
        JSON.stringify(recordOf(flagOut)) === JSON.stringify({ path: '../../reqs.json', sha256: reqsSha, keys: ['spec', 'fps', 'requirements'] }),
      `BU178's flag build: config ${showConfig(flagConfig)}, keys ending [${keysOf(flagOut).slice(-3).join(', ')}], requirements.file ${showRecord(recordOf(flagOut))}; its rebuild from config-reqs.json: config ${showConfig(declaringConfig)}, keys ending [${keysOf(configOut).slice(-3).join(', ')}]`,
      'issue #607: the record sits just before #556\'s requirements block, and #556\'s record keeps its path, digest and keys; two builds from two config files are tied each to its own (an absolute --config is recorded absolute, as typed), so BU178 sets this one record aside and compares every other byte',
    );

    const aloneOut = join(dir, 'config-check-alone');
    const alone = runIn(['check', '--rig', join(relOut, 'rig'), '--parts', relOut, '--out', aloneOut]);
    const aloneText = existsSync(join(aloneOut, 'check.json')) ? readFileSync(join(aloneOut, 'check.json')) : Buffer.from('');
    const aloneFig = readJsonFile(join(aloneOut, 'check.json'));
    // Issue #1378: the model file carries image paths relative to the check's output folder, so build is set aside here while both reports' build.model_sha256 are held to their model files.
    const { [COINCIDE_LINE]: _buildSupport, build: _buildModel, ...buildLegacy } = readJsonFile(join(relOut, 'check', 'check.json')) ?? {};
    const { [COINCIDE_LINE]: _aloneSupport, build: _aloneModel, ...aloneLegacy } = aloneFig ?? {};
    const aloneBuildMatches =
      checkBuildMatchesModel(join(relOut, 'check', 'check.json'), join(relOut, 'check', 'build', 'skeleton.model.json')) &&
      checkBuildMatchesModel(join(aloneOut, 'check.json'), join(aloneOut, 'build', 'skeleton.model.json'));
    const sameAsBuild = aloneText.length > 0 && aloneBuildMatches && withoutConfigRecord(Buffer.from(JSON.stringify(buildLegacy)), join('check', 'check.json')).equals(Buffer.from(JSON.stringify(aloneLegacy, null, 1)));
    say(
      'BU212_CHECK_ALONE_READS_NO_CONFIG_AND_WRITES_NO_CONFIG_RECORD_AND_OTHERWISE_THE_BUILD_S_CHECK_JSON',
      alone.status === 0 && aloneFig !== null && !('config' in aloneFig) && sameAsBuild,
      `check --rig <build>/rig --parts <build>: exit ${alone.status}; config ${aloneFig !== null && 'config' in aloneFig ? 'WRITTEN' : 'absent'}; against the build's check.json without its config record: ${sameAsBuild ? 'identical' : 'DIFFERS'}`,
      'issue #607: check takes no --config, so it has none to record, as #556 records a requirements file only where one was read; the build adds the one key and moves nothing else in the file',
    );

    return { skirtBox, reqFile, hang };
}
