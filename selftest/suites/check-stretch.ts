import { counter } from '../support.ts';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { checkStage } from '../../src/build.ts';
import { CHECK_PARTS } from '../../fixtures/checkrig.ts';
import {
  edgeBonesText, GEOMETRY_FILE, type JudgementLine, readGeometry, rigcRunnerAt, inputFileRecord, weightStepText,
  contourBandText, stretchLine, TEXTURE_STRETCH_CEILING,
} from '../../src/check.ts';
import { edgeLength, type GeometryPose, type MeshRest, stretchFigures } from '../../src/instruments.ts';
import { IDLE_FPS, sineTrack } from '../../src/motion.ts';
import { deriveBustRegions, type SkeletonSections } from '../../src/config.ts';
import { PartsError, type Problem } from '../../src/errors.ts';
import { type PartsFile } from '../../src/parts.ts';
import { type Raster } from '../../src/raster/index.ts';
import { lint, PartSet } from '../../src/propose.ts';
import { chainSqueezes } from '../../src/squeeze.ts';
import { squeezeConfig, squeezeImages, squeezeParts } from '../../fixtures/squeeze.ts';
import { block, rigParts } from '../../fixtures/rig.ts';
import { type RigSpec } from '../../src/rig.ts';
import { clipStretchReading } from '../../src/clipstretch.ts';
import { regionBandSite } from '../../src/localweights.ts';
import {
  PRINTED_LINE_LIMIT, checkBuildMatchesModel, codes, failLine, fixtureChildDiagnostics, lineStatus,
  onlyFailedCheckBar, readJsonAt, readJsonFile, refusals, runCli, spawnRigc, suiteRigc, writeCheckRig,
  writeRigFixture,
} from '../../selftest.ts';
import { checkFixtureLine } from './check-fixture-line.ts';

function runCheckStretchCases(dir: string, say: ReturnType<typeof counter>['say']): void {
  const readChild = (parent: string): ReturnType<typeof chainSqueezes> => {
    const bones: Parameters<typeof chainSqueezes>[0]['bones'] = [
      { chain: 'a', parent: 'root', points: [[28, 3], [28, 96]], tip: [28, 190] },
      { chain: 'b', parent: 'root', points: [[40, 3], [40, 96]], tip: [40, 190] },
      { name: 'child', parent, at: [28, 96], tip: [28, 190] },
    ];
    return chainSqueezes({
      bones,
      meshes: { panel: { grid: 12, r: 2, segments: ['child', 'a', 'b'], influences: { maxInfluences: null, floor: 'continuous' } } },
      motion: { duration: 2, tracks: [
        { chain: 'a', amps: [2, 12], period: 2, phase: 0.2, lag: 0.08 },
        { chain: 'b', amps: [-2, -12], period: 2, phase: 0.2, lag: 0.08 },
      ] },
    }, new Map([['panel', { x: 0, y: 0, image: block(84, 192) }]]));
  };
  const carried = readChild('a1').findings[0];
  const stationary = readChild('root').findings[0];
  say('CK1873C_CHAIN_SQUEEZE_CARRIES_A_WEIGHTED_CHILD_THROUGH_ITS_PARENT',
    carried !== undefined && stationary !== undefined &&
      carried.vertices.some(v => v.weights.some(w => w.bone === 'child')) &&
      carried.both.severity > stationary.both.severity,
    `carried severity ${carried?.both.severity}; reparented severity ${stationary?.both.severity}`,
    'a child with no track of its own moves with its weighted parent link, and reparenting it to the root removes that motion');

  const makeRest = (slot: string, vertices = [0, 0, 1, 0, 0, 1]) => ({ slot, attachment: slot, kind: 'mesh' as const, vertices, triangles: [0, 1, 2] });
  const posed = (slot: string, scale: number) => ({ slot, attachment: slot, vertices: [0, 0, scale, 0, 0, scale], color: [1, 1, 1, 1] as [number, number, number, number] });
  const take = 'side clip "probe"';
  const meshes = [makeRest('first'), makeRest('greater')];
  const frame = (scale: number) => ({ index: 0, time: 0, pieces: [], attachments: [posed('first', 1.92645), posed('greater', scale)] });
  const tieFrame = frame(1.92649);
  const stock = stretchLine({ meshes, frames: [tieFrame], viewport: null, setupBones: null, frameBones: [], times: [0] }, 'geometry.json', []);
  const stockWorst = 'worst' in stock ? stock.worst as { slot?: string } | undefined : undefined;
  const tie: string[] = [], roundedRed: string[] = [], degenerate: string[] = [], empty: string[] = [];
  const tiePass = clipStretchReading(take, meshes, [tieFrame], {}, {}, line => tie.push(line));
  const roundedPass = clipStretchReading(take, meshes, [frame(1.92652)], {}, {}, line => roundedRed.push(line));
  const flatMesh = makeRest('flat', [0, 0, 0, 0, 0, 0]);
  const emptyFrame = { ...tieFrame, attachments: [] };
  const flatPass = clipStretchReading(take, [flatMesh], [emptyFrame], {}, {}, line => degenerate.push(line));
  const emptyPass = clipStretchReading(take, [], [emptyFrame], {}, {}, line => empty.push(line));
  say('CK1623_CLIP_STRETCH_SELECTS_RAW_PEAK_AND_USES_STOCK_ROUNDING_WITH_UNMEASURED_AND_DEGENERATE_CONTROLS',
    stock.status === 'PASS' && stockWorst?.slot === 'first' &&
      tiePass && tie[0]?.includes('peak 1.926490x (gate 1.926x, limit 1.926544x), 1 frame at 12 fps, mesh "greater"') &&
      !roundedPass && roundedRed[0]?.startsWith('  FAIL  CHECK_CLIP_STRETCH: side clip "probe" — peak 1.926520x (gate 1.927x, limit 1.926544x)') &&
      !flatPass && degenerate.join('\n') === '  FAIL  CHECK_CLIP_STRETCH: side clip "probe" — mesh "flat" attachment "flat" has 3 rest edge(s) of length 0. First is triangle 0, edge 0-1, with no stretch ratio (see rig-parts guide CHECK_CLIP_STRETCH)' &&
      !emptyPass && empty.join('\n') === '  SKIP  CHECK_CLIP_STRETCH: side clip "probe" — no sampled frame shows a measurable mesh triangle edge',
    `rounded tie stock ${JSON.stringify(stockWorst)}; diagnostic ${tie.join(' | ')}; rounded refusal ${roundedRed.join(' | ')}; degenerate ${degenerate.join(' | ')}; empty ${empty.join(' | ')}`,
    'issue #1623: the new text names the largest unrounded peak, keeps the stock rounded threshold and never returns green for a zero-length rest edge');

  const stretchRun = (label: string, by: number): { status: number; out: string; fig: Record<string, unknown> | null; geo: string; checkFile: string } => {
    const r = join(dir, label);
    writeCheckRig(r, { stretchMesh: by });
    const res = runCli(['check', '--rig', r, '--out', join(dir, `${label}-out`)]);
    return { ...res, fig: readJsonFile(join(dir, `${label}-out`, 'check.json')), geo: join(dir, `${label}-out`, 'idle_frames', 'idle', GEOMETRY_FILE), checkFile: join(dir, `${label}-out`, 'check.json') };
  };
  type StretchFig = { status?: string; severity?: number; max_ratio?: number; min_ratio?: number; frames?: number; worst?: { slot: string; triangle: number; vertices: number[]; edge: number[]; frame: number; ratio: number } };
  const rest = CHECK_PARTS[0].h;
  const stretchBy = 8;
  const mild = stretchRun('stretch-mild', stretchBy);
  const mf = mild.fig?.TEXTURE_STRETCH as StretchFig | undefined;
  const want = Number(((rest + stretchBy) / rest).toFixed(3));
  say(
    'CK30_A_MESH_THE_IDLE_STRETCHES_READS_THE_HAND_COMPUTED_RATIO_ON_THE_NAMED_TRIANGLE_AND_FRAME',
    mild.status === 0 &&
      mild.fig?.PASS === true &&
      mf?.status === 'PASS' &&
      mf.severity === want &&
      mf.max_ratio === want &&
      mf.min_ratio === 1 &&
      mf.frames === IDLE_FPS + 1 &&
      JSON.stringify(mf.worst) === JSON.stringify({ slot: CHECK_PARTS[0].name, triangle: 0, vertices: [0, 1, 2], edge: [1, 2], frame: IDLE_FPS / 2, ratio: want }) &&
      existsSync(mild.geo) &&
      mild.out.includes(`  TEXTURE_STRETCH: PASS — `),
    `exit ${mild.status}; ${checkFixtureLine(mild.out, 'TEXTURE_STRETCH').slice(0, 260)}…; geometry.json ${existsSync(mild.geo) ? 'written' : 'ABSENT'}`,
    `the positive control through the real render: the fixture's back part is a four-vertex mesh whose bottom edge the idle lowers ${stretchBy} units at t = 0.5 s, so its ${rest}-unit sides read (${rest} + ${stretchBy}) / ${rest} = ${want} at frame ${IDLE_FPS / 2} of ${IDLE_FPS + 1}, on triangle 0 (vertices 0 1 2, edge 1-2) — the first of the two that tie — and no edge ever shortens`,
  );

  // The same file forged: frame 3 put back at rest, then vertex 1 moved along edge 0-1 by its own length — that edge doubles, 1-2 grows to sqrt(w^2 + h^2)/h, and triangle 1 (2 3 0) does not hold vertex 1.
  const forgedGeo = join(dir, 'forged-geometry.json');
  let forgeNote = 'CK30 wrote no geometry.json to forge';
  let forgedLine: Record<string, unknown> | null = null;
  const forgedProblems: Problem[] = [];
  if (existsSync(mild.geo)) {
    const g = JSON.parse(readFileSync(mild.geo, 'utf8')) as { rest: Array<{ slot: string; kind: string; vertices: number[] }>; frames: Array<{ index: number; attachments: Array<{ slot: string; vertices: number[] }> }> };
    const r0 = g.rest.find((r) => r.slot === CHECK_PARTS[0].name && r.kind === 'mesh');
    const f3 = g.frames.find((f) => f.index === 3)?.attachments.find((a) => a.slot === CHECK_PARTS[0].name);
    if (r0 !== undefined && f3 !== undefined) {
      const v = [...r0.vertices];
      v[2] = v[2] + (v[2] - v[0]);
      v[3] = v[3] + (v[3] - v[1]);
      f3.vertices = v;
      writeFileSync(forgedGeo, JSON.stringify(g));
      forgedLine = stretchLine(readGeometry(forgedGeo, g.frames.length), forgedGeo, forgedProblems) as Record<string, unknown>;
      forgeNote = `${JSON.stringify(forgedLine.worst)}; ${forgedProblems.map((p) => `FAIL  ${p.code}: ${p.object} — ${p.detail.slice(0, 80)}`).join(' | ') || 'no problem'}`;
    }
  }
  say(
    'CK31_A_FORGED_GEOMETRY_WITH_ONE_EDGE_DOUBLED_FAILS_NAMING_THE_SLOT_TRIANGLE_EDGE_AND_FRAME',
    forgedLine !== null &&
      forgedLine.status === 'FAIL' &&
      forgedLine.severity === 2 &&
      forgedProblems.length === 1 &&
      forgedProblems[0].code === 'CHECK_TEXTURE_STRETCH' &&
      forgedProblems[0].object === `mesh "${CHECK_PARTS[0].name}" triangle 0 (vertices 0 1 2), edge 0-1, idle frame 3` &&
      forgedProblems[0].detail.startsWith(`the edge is 2 times its rest length (max(ratio, 1/ratio) 2); <= ${TEXTURE_STRETCH_CEILING} is required`),
    forgeNote,
    "the brief's mutant: the frame the stretch is forged into is not the one the idle itself stretches most (6), so a line that named the idle's own worst, or the frame of the file's last change, would name the wrong one",
  );

  const hard = stretchRun('stretch-hard', rest);
  const hardFail = failLine(hard.out, 'CHECK_TEXTURE_STRETCH');
  const others = hard.out.split('\n').filter((l) => l.startsWith('  FAIL  ') && !l.startsWith('  FAIL  CHECK_TEXTURE_STRETCH'));
  say(
    'CK32_A_MESH_THE_IDLE_STRETCHES_TO_TWICE_ITS_LENGTH_FAILS_THE_CHECK_END_TO_END_AND_NOTHING_ELSE_DOES',
    hard.status === 1 &&
      onlyFailedCheckBar(hard.fig, 'TEXTURE_STRETCH') &&
      hard.fig?.PASS === false &&
      lineStatus(hard.fig, 'TEXTURE_STRETCH') === 'FAIL' &&
      hardFail === `  FAIL  CHECK_TEXTURE_STRETCH: mesh "${CHECK_PARTS[0].name}" triangle 0 (vertices 0 1 2), edge 1-2, idle frame ${IDLE_FPS / 2} — the edge is 2 times its rest length (max(ratio, 1/ratio) 2); <= ${TEXTURE_STRETCH_CEILING} is required; vertex 1 is weighted to "yoke" 1 and vertex 2 to "hem" 1; none of these bones hangs on a chain of the idle; weight step edge 1-2 bone "yoke": vertex 1 share 1, vertex 2 share 0; pre-cut shares unavailable; if the influence cut made this step: meshes.back.influences {"maxInfluences": null, "floor": "continuous"} — the texture on it is stretched: the bones this mesh is weighted to move apart (amplitudes too large down a chain), or a vertex blends bones that move against each other (see rig-parts guide CHECK_TEXTURE_STRETCH)` &&
      others.length === 0,
    `exit ${hard.status}; ${hardFail?.trim().slice(0, 200) ?? 'no CHECK_TEXTURE_STRETCH line'}…; other FAIL lines: ${others.length}`,
    `the side lowered by its own length (${rest} units) doubles; the gate passes it, the loop closes and the seam is the setup pose, so this line is the only one that sees it — and, since issue #314, it names the edge's bones off rig.json: vertex 1 (top-right) is weighted wholly to yoke and vertex 2 (bottom-right) to hem, and the idle keys hem_ctl's translatey and the root's translatex, no rotate, so there is no chain to name`,
  );

  const stretchAgain = stretchRun('stretch-mild-2', stretchBy);
  // Issue #1378: the model file carries image paths relative to the check's output folder, so build is set aside while both reports' build.model_sha256 are held to their model files.
  const withoutBuildRecord = (bytes: Buffer | null): Buffer | null => {
    if (bytes === null) return null;
    const { build: _build, ...rest } = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
    return Buffer.from(`${JSON.stringify(rest, null, 1)}\n`);
  };
  const { build: _mildBuild, ...mildWithoutBuild } = mild.fig ?? {};
  const { build: _againBuild, ...againWithoutBuild } = stretchAgain.fig ?? {};
  const sameGeo = existsSync(mild.geo) && existsSync(stretchAgain.geo) && Buffer.compare(readFileSync(mild.geo), readFileSync(stretchAgain.geo)) === 0;
  const sameCheck = mild.fig !== null && stretchAgain.fig !== null && JSON.stringify(mildWithoutBuild) === JSON.stringify(againWithoutBuild);
  const firstCheckBytes = existsSync(mild.checkFile) ? readFileSync(mild.checkFile) : null;
  const secondCheckBytes = existsSync(stretchAgain.checkFile) ? readFileSync(stretchAgain.checkFile) : null;
  const firstWithoutBuild = withoutBuildRecord(firstCheckBytes);
  const secondWithoutBuild = withoutBuildRecord(secondCheckBytes);
  const sameCheckBytes = firstWithoutBuild !== null && secondWithoutBuild !== null && Buffer.compare(firstWithoutBuild, secondWithoutBuild) === 0;
  const bothBuildMatch =
    checkBuildMatchesModel(mild.checkFile, join(dir, 'stretch-mild-out', 'build', 'skeleton.model.json')) &&
    checkBuildMatchesModel(stretchAgain.checkFile, join(dir, 'stretch-mild-2-out', 'build', 'skeleton.model.json'));
  say(
    'CK33_TWO_RUNS_ON_A_STRETCHED_MESH_WRITE_THE_SAME_GEOMETRY_AND_BYTE_IDENTICAL_CHECK_JSON',
    stretchAgain.status === 0 && sameGeo && sameCheck && sameCheckBytes && bothBuildMatch,
    `second run exit ${stretchAgain.status}; geometry.json ${sameGeo ? 'byte-identical' : 'DIFFERS'}; check.json ${sameCheck ? 'identical' : 'DIFFERS'}; actual bytes ${sameCheckBytes ? 'byte-identical' : 'DIFFERS'}; build.model_sha256 ${bothBuildMatch ? 'matches both model files' : 'MISMATCH'} (TEXTURE_STRETCH ${JSON.stringify((stretchAgain.fig?.TEXTURE_STRETCH as StretchFig | undefined)?.worst ?? null)})` +
      (stretchAgain.status === 0 && sameGeo && sameCheck && sameCheckBytes && bothBuildMatch ? '' : `; exact comparison ${JSON.stringify({ firstLabel: 'stretch-mild', firstRawSHA256: firstCheckBytes === null ? null : createHash('sha256').update(firstCheckBytes).digest('hex'), first: mild.fig, secondLabel: 'stretch-mild-2', secondRawSHA256: secondCheckBytes === null ? null : createHash('sha256').update(secondCheckBytes).digest('hex'), second: stretchAgain.fig })}`),
    "CK02 compares two runs of the fixture with no mesh, where this line is a SKIP; determinism of a figure has to be shown where there is a figure",
  );

  // Issue #270's CH04 on Linux: the edge length is sqrt(dx * dx + dy * dy), which rounds the same everywhere, not
  // Math.hypot, which Bun rounds one way on macOS and another on Linux. Planted (a): the demo earring's edge 11-10 at
  // idle frame 10, (dx, dy) = (34.26716181006313, 0.5713103861783111) over a rest edge of 34: its length must be
  // 34.27192399143071 to the bit (Linux's Math.hypot gives 34.27192399143072, measured). Planted (b): an exact tie —
  // two triangles on the same three points (vertices 0-2 and 3-5) stretched alike on two frames, listed either way round — names the earliest frame and
  // the lowest triangle index.
  const tieRest = (order: 'ab' | 'ba'): MeshRest => ({ slot: 's', attachment: 's', vertices: [0, 0, 34, 0, 0, 10, 0, 0, 34, 0, 0, 10], triangles: order === 'ab' ? [0, 1, 2, 3, 4, 5] : [3, 4, 5, 0, 1, 2] });
  const tiePose = (index: number): GeometryPose => ({ index, attachments: [{ slot: 's', attachment: 's', vertices: [0, 0, 34.26716181006313, 0.5713103861783111, 0, 10, 0, 0, 34.26716181006313, 0.5713103861783111, 0, 10] }] });
  const [ab] = stretchFigures([tieRest('ab')], [tiePose(0), tiePose(1)]);
  const [ba] = stretchFigures([tieRest('ba')], [tiePose(0), tiePose(1)]);
  const want117 = 34.27192399143071 / 34;
  say(
    'CK117_AN_EDGE_LENGTH_ROUNDS_THE_SAME_ON_EVERY_PLATFORM_AND_A_TIE_NAMES_THE_EARLIEST_FRAME_AND_LOWEST_TRIANGLE',
    edgeLength(34.26716181006313, 0.5713103861783111) === 34.27192399143071 &&
      ab.max?.ratio === want117 &&
      ab.max.triangle === 0 &&
      ab.max.frame === 0 &&
      JSON.stringify(ab.max.edge) === '[0,1]' &&
      ba.max?.ratio === want117 &&
      ba.max.triangle === 0 &&
      ba.max.frame === 0 &&
      JSON.stringify(ba.max.edge) === '[3,4]',
    `edgeLength ${edgeLength(34.26716181006313, 0.5713103861783111)} (Math.hypot here ${Math.hypot(34.26716181006313, 0.5713103861783111)}); listed a, b: max ${ab.max?.ratio} triangle ${ab.max?.triangle} edge ${JSON.stringify(ab.max?.edge)} frame ${ab.max?.frame}; listed b, a: max ${ba.max?.ratio} triangle ${ba.max?.triangle} edge ${JSON.stringify(ba.max?.edge)} frame ${ba.max?.frame}`,
    "issue #270: demo's check.json named triangle 85 for the earring's largest stretch on macOS and 22 on Linux from bit-identical vertices, because Math.hypot's last bit differs between the two; a figure the tree holds to bytes is computed with operations that round one way, and an exact tie is broken by position, never by the platform",
  );

  // Issue #314: the FAIL line names the bones the edge's two vertices hang on and the idle chains they hang on.
  // fixtures/squeeze.ts through the rig stage (its default control bones) and check: the proposer's mirror fails, and
  // the line names hairback_r2 and hairback_l2 on two chains, by their first links; the edge is the one propose's
  // squeeze lint predicted off the same lattice (PR120); one sign passes.
  const { say: squeezeSay, runCli: squeezeCli } = fixtureChildDiagnostics(say);
  const squeezeRun = (label: string, sign: 1 | -1): { rig: { status: number; out: string }; check: { status: number; out: string }; fig: Record<string, unknown> | null } => {
    const d = join(dir, label);
    const fx = writeRigFixture(d, squeezeConfig(sign), squeezeImages(), squeezeParts());
    const rig = squeezeCli(['rig', '--config', fx.config, '--parts', fx.parts, '--out', join(d, 'rig')]);
    const check = squeezeCli(['check', '--rig', join(d, 'rig'), '--parts', fx.parts, '--out', join(d, 'out')]);
    return { rig, check, fig: readJsonFile(join(d, 'out', 'check.json')) };
  };
  const mirrored = squeezeRun('squeeze-mirrored', -1);
  const oneSign = squeezeRun('squeeze-one-sign', 1);
  const predicted = lint(new PartSet(squeezeParts(), squeezeImages()), squeezeConfig(-1) as unknown as SkeletonSections).findings.find((x) => x.kind === 'squeeze');
  const sqFail = failLine(mirrored.check.out, 'CHECK_TEXTURE_STRETCH');
  const sqOthers = mirrored.check.out.split('\n').filter((l) => l.startsWith('  FAIL  ') && !l.startsWith('  FAIL  CHECK_TEXTURE_STRETCH'));
  const sqWorst = (mirrored.fig?.TEXTURE_STRETCH as StretchFig | undefined)?.worst;
  const sqWhere = predicted === undefined || predicted.kind !== 'squeeze' ? null : predicted.both.at;
  const vertexText = (v: { vertex: number; weights: Array<{ bone: string; weight: number }>; of: number }, first: boolean): string =>
    `${first ? `vertex ${v.vertex} is weighted to` : `vertex ${v.vertex} to`} ${v.weights.map((w) => `"${w.bone}" ${w.weight}`).join(', ')}${v.of > 2 ? ` (the largest 2 of ${v.of})` : ''}`;
  const sqBones =
    predicted === undefined || predicted.kind !== 'squeeze'
      ? null
      : `; ${predicted.vertices.map((v, i) => vertexText(v, i === 0)).join(' and ')}; on the idle's chains, the chain from "hairback_r0_ctl" carries "hairback_r2" and the chain from "hairback_l0_ctl" carries "hairback_l2"; weight step edge ${sqWhere!.edge.join('-')} bone "`;
  squeezeSay(
    'CK241_A_STRETCH_FAIL_NAMES_THE_BONES_ITS_EDGE_HANGS_ON_AND_THEIR_TWO_CHAINS_AND_ONE_SIGN_PASSES',
    mirrored.rig.status === 0 &&
      mirrored.check.status === 1 &&
      lineStatus(mirrored.fig, 'TEXTURE_STRETCH') === 'FAIL' &&
      sqOthers.length === 0 &&
      sqFail !== null &&
      sqWhere !== null &&
      sqWorst !== undefined &&
      sqWorst.triangle === sqWhere.triangle &&
      JSON.stringify(sqWorst.edge) === JSON.stringify(sqWhere.edge) &&
      sqWorst.frame === sqWhere.frame &&
      sqFail.startsWith(`  FAIL  CHECK_TEXTURE_STRETCH: mesh "hair" triangle ${sqWhere.triangle} (vertices ${sqWhere.vertices.join(' ')}), edge ${sqWhere.edge.join('-')}, idle frame ${sqWhere.frame} — `) &&
      sqBones !== null &&
      sqFail.includes(sqBones) &&
      sqFail.includes('pre-cut shares unavailable; if the influence cut made this step: meshes.hair.influences {"maxInfluences": null, "floor": "continuous"} — the texture on it is squeezed') &&
      oneSign.rig.status === 0 &&
      oneSign.check.status === 0 &&
      lineStatus(oneSign.fig, 'TEXTURE_STRETCH') === 'PASS',
    `mirrored: rig exit ${mirrored.rig.status}, check exit ${mirrored.check.status}; ${sqFail?.trim().slice(0, 520) ?? 'no CHECK_TEXTURE_STRETCH line'}…; check's worst ${JSON.stringify(sqWorst ?? null)}, lint's ${JSON.stringify(sqWhere)}; other FAIL lines ${sqOthers.length}; one sign: check exit ${oneSign.check.status}, TEXTURE_STRETCH ${lineStatus(oneSign.fig, 'TEXTURE_STRETCH')} ${(oneSign.fig?.TEXTURE_STRETCH as StretchFig | undefined)?.severity ?? ''}`,
    "issue #314: the examinee found which bones squeezed the edge by decoding rig.json's weight runs by hand; the line now carries that lookup — each vertex's two largest weights and the idle chains (CHAIN_LAG's) the bones hang on, each named once — and the weights it prints are the rig stage's, the same the squeeze lint rebuilt (the vertex text is composed from the lint's own weights)",
  );

  // edgeBonesText by hand: a chain a0_ctl > a1_ctl (two rotate-keyed links at one period), `tail` under a1, `body` on
  // root. One chain named once however many of its bones are named; a bone on no chain said; no chain at all; a mesh
  // with no weights rides its slot's bone; an attachment or a vertex the skin does not hold is said, not guessed.
  const hb = {
    bones: [
      { name: 'root' },
      { name: 'a0_ctl', parent: 'root' },
      { name: 'a0', parent: 'a0_ctl' },
      { name: 'a1_ctl', parent: 'a0' },
      { name: 'a1', parent: 'a1_ctl' },
      { name: 'tail', parent: 'a1' },
      { name: 'body', parent: 'root' },
    ],
    slots: [
      { name: 'm', bone: 'root', attachment: 'm' },
      { name: 'plain', bone: 'body', attachment: 'plain' },
    ],
    skins: {
      default: {
        m: {
          m: {
            type: 'mesh',
            weights: [
              [{ bone: 'a1', weight: 0.2 }, { bone: 'a0', weight: 0.7 }, { bone: 'body', weight: 0.1 }],
              [{ bone: 'tail', weight: 1 }],
              [{ bone: 'body', weight: 1 }],
            ],
          },
        },
        plain: { plain: { type: 'mesh' } },
      },
    },
  };
  const hm = { animations: { idle: { duration: 4, tracks: [sineTrack('a0_ctl', 'rotate', 1, 4, 0, 0, 4), sineTrack('a1_ctl', 'rotate', 2, 4, 0.1, 0, 4)] } } };
  const unkeyed = { animations: { idle: { duration: 4, tracks: [] } } };
  const ebt = [
    edgeBonesText(hb, hm, 'm', 'm', [0, 1]),
    edgeBonesText(hb, hm, 'm', 'm', [1, 2]),
    edgeBonesText(hb, unkeyed, 'm', 'm', [0, 1]),
    edgeBonesText(hb, hm, 'plain', 'plain', [0, 1]),
    edgeBonesText(hb, hm, 'm', 'other', [0, 1]),
    edgeBonesText(hb, hm, 'm', 'm', [2, 3]),
  ];
  const ebtWant = [
    'vertex 0 is weighted to "a0" 0.7, "a1" 0.2 (the largest 2 of 3) and vertex 1 to "tail" 1; on the idle\'s chains, the chain from "a0_ctl" carries "a0", "a1", "tail"',
    'vertex 1 is weighted to "tail" 1 and vertex 2 to "body" 1; on the idle\'s chains, the chain from "a0_ctl" carries "tail", and "body" hangs on none',
    'vertex 0 is weighted to "a0" 0.7, "a1" 0.2 (the largest 2 of 3) and vertex 1 to "tail" 1; none of these bones hangs on a chain of the idle',
    'the mesh carries no weights, so vertex 0 and vertex 1 ride slot "plain"\'s bone "body"',
    'its weights are not read: rig.json\'s default skin holds no attachment "other" on slot "m"',
    'its weights are not read: rig.json\'s mesh "m" weights 3 vertices, and vertex 3 is not among them',
  ];
  say(
    'CK242_THE_EDGE_BONES_TEXT_NAMES_ONE_CHAIN_ONCE_A_BONE_ON_NONE_AND_WHAT_IT_COULD_NOT_READ',
    ebt.every((t, i) => t === ebtWant[i]),
    ebt.map((t, i) => (t === ebtWant[i] ? `ok ${i}` : `${i}: ${JSON.stringify(t)}`)).join('; '),
    "the card's second line: where the edge's vertices hang on one chain's bones, that chain is named once (by its first link, CHAIN_LAG's chain); a bone under a link (tail) hangs on its chain; with no rotate track there is no chain to name, and saying so is not a pass; a vertex's weights are taken largest first, not in rig.json's order",
  );

  // The reader refuses a half-written export, and a rest edge of length 0 fails the line by name rather than dividing by it.
  const bad1 = join(dir, 'bad-count.json');
  const bad2 = join(dir, 'bad-frames.json');
  const flat = join(dir, 'flat-rest.json');
  let malformed = 'CK30 wrote no geometry.json';
  let flatLine: JudgementLine | null = null;
  const flatProblems: Problem[] = [];
  let short: PartsError | null = null;
  let fewer: PartsError | null = null;
  if (existsSync(mild.geo)) {
    const text = readFileSync(mild.geo, 'utf8');
    const g1 = JSON.parse(text) as { rest: Array<{ slot: string; vertices: number[] }>; frames: Array<{ index: number; attachments: Array<{ slot: string; vertices: number[] }> }> };
    const target = g1.frames[5].attachments.find((a) => a.slot === CHECK_PARTS[0].name);
    if (target !== undefined) target.vertices = target.vertices.slice(0, -2);
    writeFileSync(bad1, JSON.stringify(g1));
    short = refusals(() => readGeometry(bad1, g1.frames.length));
    const g2 = JSON.parse(text) as { frames: unknown[] };
    writeFileSync(bad2, JSON.stringify(g2));
    fewer = refusals(() => readGeometry(bad2, g2.frames.length + 1));
    const g3 = JSON.parse(text) as { rest: Array<{ slot: string; kind: string; vertices: number[] }> };
    const r3 = g3.rest.find((r) => r.slot === CHECK_PARTS[0].name && r.kind === 'mesh');
    if (r3 !== undefined) {
      r3.vertices[2] = r3.vertices[0];
      r3.vertices[3] = r3.vertices[1];
    }
    writeFileSync(flat, JSON.stringify(g3));
    flatLine = stretchLine(readGeometry(flat, (g3 as unknown as { frames: unknown[] }).frames.length), flat, flatProblems);
    malformed = `vertex dropped in frame 5: ${codes(short)} — ${short?.problems[0].detail.slice(0, 110) ?? ''}; one frame fewer than written: ${fewer?.problems[0].detail.slice(0, 80) ?? 'accepted'}; vertex 1 on vertex 0 at rest: ${flatLine.status} — ${flatProblems[0]?.detail.slice(0, 90) ?? 'no problem'}`;
  }
  say(
    'CK36_A_HALF_WRITTEN_GEOMETRY_FILE_IS_REFUSED_BY_NAME_AND_A_ZERO_REST_EDGE_FAILS_THE_LINE',
    short !== null &&
      short.problems[0].code === 'CHECK_GEOMETRY_FILE' &&
      short.problems[0].detail === `frame 5 mesh "${CHECK_PARTS[0].name}" attachment "${CHECK_PARTS[0].name}" has 6 vertex number(s); its rest entry has 8` &&
      fewer !== null &&
      fewer.problems[0].detail === `holds ${IDLE_FPS + 1} frame(s); the frame set beside it wrote ${IDLE_FPS + 2}` &&
      flatLine !== null &&
      flatLine.status === 'FAIL' &&
      flatProblems.some((p) => p.code === 'CHECK_TEXTURE_STRETCH' && p.detail.startsWith('1 rest edge(s) of length 0, the first triangle 0 edge 0-1')),
    malformed,
    'a figure read off a truncated export would be a wrong number printed as a measurement, and a rest edge of length 0 has no ratio — each is named, neither is divided through',
  );

  // Issue #1598: when a vertex of a failing TEXTURE_STRETCH edge lies inside a declared contour band or at its cutoff,
  // the detail names the governing contour band (its region, its target bone, its declared width `band` and each
  // vertex's band position and share), and every failure off every band keeps its existing text byte for byte.
  const bandStretchParts = (): PartsFile => {
    const p = rigParts();
    p.rig_size = [64, 64];
    p.scale_rig_per_source = 1;
    p.parts = [{ ...p.parts[0], name: 'scarf', from: 'full:neckwear', x: 20, y: 16, w: 28, h: 16, opaque_px: 28 * 16 }];
    return p;
  };
  const bandStretchImages = (): Map<string, Raster> => new Map([['scarf', block(28, 16)]]);
  const bandRegions = [
    { name: 'collar', shape: 'polygon' as const, points: [[0, 12], [8, 12], [8, 36], [0, 36]] as [number, number][], bone: 'neck_band', spacing: 8, band: 16 },
    { name: 'pin', shape: 'circle' as const, cx: 32, cy: 16, r: 1, bone: 'torso', spacing: 8, band: 0 },
  ];
  const shareBandRegions = [
    { name: 'collar', shape: 'polygon' as const, points: [[0, 12], [12, 12], [12, 36], [0, 36]] as [number, number][], bone: 'neck_band', spacing: 8, band: 16 },
    bandRegions[1],
  ];
  const bustBandSpec = {
    apex_r: [4, 16] as [number, number],
    apex_l: [4, 58] as [number, number],
    cleavage: [4, 37] as [number, number],
    alpha: 0.2,
    clearance: 1,
    spacing: 8,
    bone_r: 'neck_band',
    bone_l: 'hem',
  };
  const bandStretchConfig = (mode: 'cutoff' | 'off-band' | 'share' | 'bust'): Record<string, unknown> => ({
    key: `band_stretch_${mode}`,
    assemble: { rig_scale: 1, plan: [['scarf', 'full', 'neckwear']] },
    bones: [
      { name: 'chest', parent: 'root', at: [32, 48] },
      { name: 'torso', parent: 'chest', at: [32, 24] },
      { name: 'head', parent: 'chest', at: [32, 12] },
      { name: 'neck_band', parent: 'head', at: [20, 24] },
      { name: 'hem', parent: 'chest', at: [48, 24] },
    ],
    regions: {},
    meshes: {
      scarf: {
        r: mode === 'off-band' ? 1 : 4,
        segments: mode !== 'off-band'
          ? [['torso', [20, 24], [48, 24]]]
          : [
              ['torso', [20, 16], [44, 16]],
              ['torso', [20, 24], [44, 24]],
              ['torso', [20, 32], [44, 32]],
              ['torso', [44, 16], [44, 32]],
              ['hem', [48, 16], [48, 32]],
            ],
        contour: {
          tolerance: 0,
          margin: 0,
          spacing: 8,
          maxEdge: 4,
          ...(mode === 'bust'
            ? { regions: [bandRegions[1]], bust: bustBandSpec }
            : { regions: mode === 'share' ? shareBandRegions : bandRegions }),
        },
      },
    },
    motion: {
      duration: 1,
      tracks: mode === 'off-band'
        ? [{ bone: 'hem', prop: 'translatex', amp: -2.4, period: 1, phase: 0 }]
        : [{ bone: 'neck_band', prop: 'translatex', amp: mode === 'share' ? -7 : -11, period: 1, phase: 0 }],
    },
  });
  const bin1598 = suiteRigc();
  const runner1598 = rigcRunnerAt(bin1598, spawnRigc);
  const cutoffHome = join(dir, 'band-cutoff-1598');
  const cutoffFx = writeRigFixture(cutoffHome, bandStretchConfig('cutoff'), bandStretchImages(), bandStretchParts());
  const cutoffRigCli = squeezeCli(['rig', '--config', cutoffFx.config, '--parts', cutoffFx.parts, '--out', join(cutoffHome, 'rig')]);
  const cutoffCliCheck = squeezeCli(['check', '--rig', join(cutoffHome, 'rig'), '--parts', cutoffFx.parts, '--no-extremes', '--out', join(cutoffHome, 'check-cli')]);
  const cutoffCfgBytes = readFileSync(cutoffFx.config);
  const cutoffStageReport = checkStage(
    { rig: join(cutoffHome, 'rig'), parts: cutoffFx.parts, out: join(cutoffHome, 'check-stage'), config: inputFileRecord(cutoffCfgBytes, cutoffFx.config), noExtremes: true },
    runner1598,
    bin1598,
    () => {},
  );
  const cutoffProblem = cutoffStageReport.problems.find((p) => p.code === 'CHECK_TEXTURE_STRETCH');
  const cutoffCliFail = failLine(cutoffCliCheck.out, 'CHECK_TEXTURE_STRETCH');
  const cutoffStageFail = cutoffProblem === undefined ? null : `  FAIL  CHECK_TEXTURE_STRETCH: ${cutoffProblem.object} — ${cutoffProblem.detail} (see rig-parts guide CHECK_TEXTURE_STRETCH)`;
  const cutoffWorst = (cutoffStageReport.figures.TEXTURE_STRETCH as StretchFig | undefined)?.worst;
  const cutoffRigJson = readJsonAt(join(cutoffHome, 'rig', 'rig.json')) as RigSpec;
  const cutoffMotionJson = readJsonAt(join(cutoffHome, 'rig', 'motion.json')) as Record<string, unknown>;
  const cutoffExpectedStep = cutoffWorst === undefined ? '' : weightStepText({ ...cutoffRigJson }, 'scarf', 'scarf', cutoffWorst.edge, { stage: cutoffRigJson.skeleton, config: inputFileRecord(cutoffCfgBytes, cutoffFx.config) });
  const cutoffBeforeDetail = cutoffWorst === undefined ? '' : `the edge is ${cutoffWorst.ratio} times its rest length (max(ratio, 1/ratio) ${(cutoffStageReport.figures.TEXTURE_STRETCH as StretchFig).severity}); <= ${TEXTURE_STRETCH_CEILING} is required; ${edgeBonesText({ ...cutoffRigJson }, cutoffMotionJson, 'scarf', 'scarf', cutoffWorst.edge)}${cutoffExpectedStep === '' ? '' : `; ${cutoffExpectedStep}`} — the texture on it is ${cutoffWorst.ratio >= 1 ? 'stretched' : 'squeezed'}: the bones this mesh is weighted to move apart (amplitudes too large down a chain), or a vertex blends bones that move against each other`;
  const cutoffStaleText = cutoffWorst === undefined ? 'skipped' : contourBandText({ ...cutoffRigJson }, 'scarf', 'scarf', cutoffWorst.edge, { stage: cutoffRigJson.skeleton, config: { path: cutoffFx.config, sha256: '0'.repeat(64) } });
  const siteInside = regionBandSite([20, 16], bandRegions[0]);
  const siteCutoff = regionBandSite([24, 16], bandRegions[0]);
  const siteOutside = regionBandSite([28, 16], bandRegions[0]);
  const siteZeroBand = regionBandSite([34, 16], bandRegions[1]);
  squeezeSay(
    'CK1598_BAND_CUTOFF_STRETCH_NAMES_GOVERNING_CONTOUR_BAND_TARGET_AND_WIDTH',
    cutoffRigCli.status === 0 &&
      cutoffCliCheck.status === 1 &&
      onlyFailedCheckBar(cutoffStageReport.figures as unknown as Record<string, unknown>, 'TEXTURE_STRETCH') &&
      cutoffProblem !== undefined &&
      cutoffWorst !== undefined &&
      cutoffWorst.ratio === 0.484 &&
      (cutoffStageReport.figures.TEXTURE_STRETCH as StretchFig).severity === 2.065 &&
      cutoffCliFail === cutoffStageFail &&
      Buffer.byteLength(cutoffStageFail ?? '', 'utf8') < PRINTED_LINE_LIMIT &&
      cutoffProblem.detail.includes('contour band region "collar" (target bone "neck_band", width 16 px at meshes.scarf.contour.regions[0].band): ') &&
      cutoffProblem.detail.includes('is inside the band (share 0.1875)') &&
      cutoffProblem.detail.includes('is at its cutoff (share 0), so the band\'s falloff governs this edge') &&
      !cutoffProblem.detail.includes('"pin"') &&
      cutoffProblem.detail !== cutoffBeforeDetail &&
      cutoffStaleText === '' &&
      siteInside === 'band' &&
      siteCutoff === 'cutoff' &&
      siteOutside === 'outside' &&
      siteZeroBand === 'outside',
    `rig exit ${cutoffRigCli.status}, cli check exit ${cutoffCliCheck.status}; worst ${JSON.stringify(cutoffWorst ?? null)}; detail: ${cutoffProblem?.detail ?? 'none'}; cli===stage: ${cutoffCliFail === cutoffStageFail}; stale: ${JSON.stringify(cutoffStaleText)}`,
    'issue #1598 planted control: on a contour mesh whose failing edge spans x=20 (4 px inside collar band width 16 px, eased share 0.1875) to x=24 (exact band cutoff, share 0), both standalone check (via run.json) and build-bound checkStage name region "collar", target bone "neck_band", width 16 px at meshes.scarf.contour.regions[0].band, both vertex shares and the governing falloff while ignoring zero-width region "pin" and stale config hashes',
  );

  const offBandHome = join(dir, 'band-off-1598');
  const offBandFx = writeRigFixture(offBandHome, bandStretchConfig('off-band'), bandStretchImages(), bandStretchParts());
  const offBandRigCli = squeezeCli(['rig', '--config', offBandFx.config, '--parts', offBandFx.parts, '--out', join(offBandHome, 'rig')]);
  const offBandCfgBytes = readFileSync(offBandFx.config);
  const offBandReport = checkStage(
    { rig: join(offBandHome, 'rig'), parts: offBandFx.parts, out: join(offBandHome, 'check'), config: inputFileRecord(offBandCfgBytes, offBandFx.config), noExtremes: true },
    runner1598,
    bin1598,
    () => {},
  );
  const offBandProblem = offBandReport.problems.find((p) => p.code === 'CHECK_TEXTURE_STRETCH');
  const offBandWorst = (offBandReport.figures.TEXTURE_STRETCH as StretchFig | undefined)?.worst;
  const offBandRigJson = readJsonAt(join(offBandHome, 'rig', 'rig.json')) as RigSpec;
  const offBandMotionJson = readJsonAt(join(offBandHome, 'rig', 'motion.json')) as Record<string, unknown>;
  const offBandStep = offBandWorst === undefined ? '' : weightStepText({ ...offBandRigJson }, 'scarf', 'scarf', offBandWorst.edge, { stage: offBandRigJson.skeleton, config: inputFileRecord(offBandCfgBytes, offBandFx.config) });
  const offBandUnchangedWant = offBandWorst === undefined ? '' : `the edge is ${offBandWorst.ratio} times its rest length (max(ratio, 1/ratio) ${(offBandReport.figures.TEXTURE_STRETCH as StretchFig).severity}); <= ${TEXTURE_STRETCH_CEILING} is required; ${edgeBonesText({ ...offBandRigJson }, offBandMotionJson, 'scarf', 'scarf', offBandWorst.edge)}${offBandStep === '' ? '' : `; ${offBandStep}`} — the texture on it is ${offBandWorst.ratio >= 1 ? 'stretched' : 'squeezed'}: the bones this mesh is weighted to move apart (amplitudes too large down a chain), or a vertex blends bones that move against each other`;
  squeezeSay(
    'CK1598_OFF_BAND_STRETCH_KEEPS_EXISTING_REFUSAL_TEXT_BYTE_FOR_BYTE',
    offBandRigCli.status === 0 &&
      onlyFailedCheckBar(offBandReport.figures as unknown as Record<string, unknown>, 'TEXTURE_STRETCH') &&
      offBandProblem !== undefined &&
      offBandWorst !== undefined &&
      !offBandProblem.detail.includes('contour band') &&
      offBandProblem.detail === offBandUnchangedWant,
    `rig exit ${offBandRigCli.status}; worst ${JSON.stringify(offBandWorst ?? null)}; detail matches pre-#1598 byte-for-byte: ${offBandProblem?.detail === offBandUnchangedWant}; detail: ${offBandProblem?.detail ?? 'none'}`,
    'issue #1598 negative control: on the same contour mesh with collar band width 16 px still declared, a failing edge outside every band (driven by hem at x=48, past the x=24 cutoff) emits no contour-band clause and keeps its pre-#1598 detail byte for byte',
  );

  // Issue #1602: planted controls for every silent branch of the standalone `run.json` verification route and the
  // target-bone share check, each paired with its matched positive control (the planted copy with only that one fault
  // removed), plus a positive control for a derived `contour.bust` band and its linear falloff share.
  const sha256File1602 = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');
  const offBandFormWant1602 = (rigDoc: RigSpec, motionDoc: Record<string, unknown>, fig: StretchFig | undefined): string => {
    if (fig?.worst === undefined) return '';
    const step = weightStepText({ ...rigDoc }, 'scarf', 'scarf', fig.worst.edge, { stage: rigDoc.skeleton });
    return `the edge is ${fig.worst.ratio} times its rest length (max(ratio, 1/ratio) ${fig.severity}); <= ${TEXTURE_STRETCH_CEILING} is required; ${edgeBonesText({ ...rigDoc }, motionDoc, 'scarf', 'scarf', fig.worst.edge)}${step === '' ? '' : `; ${step}`} — the texture on it is ${fig.worst.ratio >= 1 ? 'stretched' : 'squeezed'}: the bones this mesh is weighted to move apart (amplitudes too large down a chain), or a vertex blends bones that move against each other`;
  };
  const runStandaloneStretch1602 = (rigDir: string, partsPath: string, outDir: string) => {
    const report = checkStage({ rig: rigDir, parts: partsPath, out: outDir, noExtremes: true }, runner1598, bin1598, () => {});
    const problem = report.problems.find((p) => p.code === 'CHECK_TEXTURE_STRETCH');
    const fig = report.figures.TEXTURE_STRETCH as StretchFig | undefined;
    const onlyStretch = onlyFailedCheckBar(report.figures as unknown as Record<string, unknown>, 'TEXTURE_STRETCH');
    const fail = problem === undefined ? null : `  FAIL  CHECK_TEXTURE_STRETCH: ${problem.object} — ${problem.detail} (see rig-parts guide CHECK_TEXTURE_STRETCH)`;
    return { report, problem, fig, onlyStretch, withinLimit: Buffer.byteLength(fail ?? '', 'utf8') < PRINTED_LINE_LIMIT };
  };
  const cutoffOrigStampText = readFileSync(join(cutoffHome, 'rig', 'run.json'), 'utf8');
  const cutoffBandClausePrefix = 'contour band region "collar" (target bone "neck_band", width 16 px at meshes.scarf.contour.regions[0].band): ';
  const stampSilentPairs1602: ReadonlyArray<{
    slug: string;
    silentName: string;
    positiveName: string;
    plant: (rigDir: string) => void;
    removeFault: (rigDir: string) => void;
    why: string;
  }> = [
    {
      slug: 'bad-rig-sha',
      silentName: 'CK1602_STAMP_RIG_SHA256_MISMATCH_SILENCES_BAND_CLAUSE_KEEPING_LINE_BYTE_FOR_BYTE',
      positiveName: 'CK1602_STAMP_RIG_SHA256_RESTORED_NAMES_GOVERNING_CONTOUR_BAND',
      plant: (rigDir) => {
        const stamp = JSON.parse(readFileSync(join(rigDir, 'run.json'), 'utf8')) as { outputs: Array<{ path: string; sha256: string }> };
        const entry = stamp.outputs.find((e) => e.path === 'rig.json');
        if (entry !== undefined) entry.sha256 = '0'.repeat(64);
        writeFileSync(join(rigDir, 'run.json'), `${JSON.stringify(stamp, null, 2)}\n`);
      },
      removeFault: (rigDir) => {
        const stamp = JSON.parse(readFileSync(join(rigDir, 'run.json'), 'utf8')) as { outputs: Array<{ path: string; sha256: string }> };
        const entry = stamp.outputs.find((e) => e.path === 'rig.json');
        if (entry !== undefined) entry.sha256 = sha256File1602(join(rigDir, 'rig.json'));
        writeFileSync(join(rigDir, 'run.json'), `${JSON.stringify(stamp, null, 2)}\n`);
      },
      why: 'issue #1602 silent branch 1: when run.json records a mismatched rig.json sha256, standalone check omits the contour-band clause and keeps the off-band line byte for byte; restoring only that sha256 names the band again',
    },
    {
      slug: 'bad-cfg-sha',
      silentName: 'CK1602_STAMP_CONFIG_SHA256_MISMATCH_SILENCES_BAND_CLAUSE_KEEPING_LINE_BYTE_FOR_BYTE',
      positiveName: 'CK1602_STAMP_CONFIG_SHA256_RESTORED_NAMES_GOVERNING_CONTOUR_BAND',
      plant: (rigDir) => {
        const stamp = JSON.parse(readFileSync(join(rigDir, 'run.json'), 'utf8')) as { config: { path: string; sha256: string } };
        stamp.config.sha256 = '0'.repeat(64);
        writeFileSync(join(rigDir, 'run.json'), `${JSON.stringify(stamp, null, 2)}\n`);
      },
      removeFault: (rigDir) => {
        const stamp = JSON.parse(readFileSync(join(rigDir, 'run.json'), 'utf8')) as { config: { path: string; sha256: string } };
        stamp.config.sha256 = sha256File1602(cutoffFx.config);
        writeFileSync(join(rigDir, 'run.json'), `${JSON.stringify(stamp, null, 2)}\n`);
      },
      why: 'issue #1602 silent branch 2: when run.json records a mismatched config sha256, standalone check omits the contour-band clause and keeps the off-band line byte for byte; restoring only that sha256 names the band again',
    },
    {
      slug: 'missing-run-json',
      silentName: 'CK1602_MISSING_RUN_STAMP_SILENCES_BAND_CLAUSE_KEEPING_LINE_BYTE_FOR_BYTE',
      positiveName: 'CK1602_RESTORED_RUN_STAMP_NAMES_GOVERNING_CONTOUR_BAND',
      plant: (rigDir) => {
        rmSync(join(rigDir, 'run.json'));
      },
      removeFault: (rigDir) => {
        writeFileSync(join(rigDir, 'run.json'), cutoffOrigStampText);
      },
      why: 'issue #1602 silent branch 3: when run.json is absent from the rig directory, standalone check omits the contour-band clause and keeps the off-band line byte for byte; restoring run.json names the band again',
    },
    {
      slug: 'assemble-command',
      silentName: 'CK1602_ASSEMBLE_RUN_STAMP_SILENCES_BAND_CLAUSE_KEEPING_LINE_BYTE_FOR_BYTE',
      positiveName: 'CK1602_RIG_COMMAND_RUN_STAMP_NAMES_GOVERNING_CONTOUR_BAND',
      plant: (rigDir) => {
        const stamp = JSON.parse(readFileSync(join(rigDir, 'run.json'), 'utf8')) as { command: string };
        stamp.command = 'assemble';
        writeFileSync(join(rigDir, 'run.json'), `${JSON.stringify(stamp, null, 2)}\n`);
      },
      removeFault: (rigDir) => {
        const stamp = JSON.parse(readFileSync(join(rigDir, 'run.json'), 'utf8')) as { command: string };
        stamp.command = 'rig';
        writeFileSync(join(rigDir, 'run.json'), `${JSON.stringify(stamp, null, 2)}\n`);
      },
      why: 'issue #1602 silent branch 4: when run.json carries command "assemble" instead of "rig", standalone check omits the contour-band clause and keeps the off-band line byte for byte; restoring command "rig" names the band again',
    },
  ];
  for (const c of stampSilentPairs1602) {
    const plantedRigDir = join(cutoffHome, `rig-${c.slug}`);
    cpSync(join(cutoffHome, 'rig'), plantedRigDir, { recursive: true });
    c.plant(plantedRigDir);
    const positiveRigDir = join(cutoffHome, `rig-${c.slug}-pos`);
    cpSync(plantedRigDir, positiveRigDir, { recursive: true });
    c.removeFault(positiveRigDir);
    const plantedRun = runStandaloneStretch1602(plantedRigDir, cutoffFx.parts, join(cutoffHome, `check-${c.slug}`));
    const positiveRun = runStandaloneStretch1602(positiveRigDir, cutoffFx.parts, join(cutoffHome, `check-${c.slug}-pos`));
    const plantedWant = offBandFormWant1602(cutoffRigJson, cutoffMotionJson, plantedRun.fig);
    squeezeSay(
      c.silentName,
      plantedRun.onlyStretch &&
        plantedRun.withinLimit &&
        plantedRun.problem !== undefined &&
        !plantedRun.problem.detail.includes('contour band') &&
        plantedRun.problem.detail === cutoffBeforeDetail &&
        plantedRun.problem.detail === plantedWant,
      `slug ${c.slug}; silent matches off-band form byte-for-byte: ${plantedRun.problem?.detail === cutoffBeforeDetail}; detail: ${plantedRun.problem?.detail ?? 'none'}`,
      c.why,
    );
    squeezeSay(
      c.positiveName,
      positiveRun.onlyStretch &&
        positiveRun.withinLimit &&
        positiveRun.problem !== undefined &&
        cutoffProblem !== undefined &&
        positiveRun.problem.detail.includes(cutoffBandClausePrefix) &&
        positiveRun.problem.detail === cutoffProblem.detail,
      `slug ${c.slug}-pos; restored matches band-clause detail byte-for-byte: ${positiveRun.problem?.detail === cutoffProblem?.detail}; detail: ${positiveRun.problem?.detail ?? 'none'}`,
      `${c.why} (matched positive control)`,
    );
  }

  const shareHome = join(dir, 'band-share-1602');
  const shareFx = writeRigFixture(shareHome, bandStretchConfig('share'), bandStretchImages(), bandStretchParts());
  const shareRigCli = squeezeCli(['rig', '--config', shareFx.config, '--parts', shareFx.parts, '--out', join(shareHome, 'rig')]);
  const shareBaseRigText = readFileSync(join(shareHome, 'rig', 'rig.json'), 'utf8');
  const shareBaseRigDoc = JSON.parse(shareBaseRigText) as RigSpec;
  const shareMotionDoc = readJsonAt(join(shareHome, 'rig', 'motion.json')) as Record<string, unknown>;
  const sharePreCheck = runStandaloneStretch1602(join(shareHome, 'rig'), shareFx.parts, join(shareHome, 'check-pre'));
  const shareEdge = sharePreCheck.fig?.worst?.edge ?? [];
  const sharePlantedRigDir = join(shareHome, 'rig-zero-share');
  cpSync(join(shareHome, 'rig'), sharePlantedRigDir, { recursive: true });
  const sharePlantedDoc = JSON.parse(shareBaseRigText) as {
    skins: { default: { scarf: { scarf: { weights: Array<Array<{ bone: string; x: number; y: number; weight: number }>> } } } };
  };
  const shareWeights = sharePlantedDoc.skins.default.scarf.scarf.weights;
  const zeroedVertex = shareEdge.find((v) => shareWeights[v]?.some((b) => b.bone === 'neck_band' && b.weight === 0.1875));
  if (zeroedVertex !== undefined) {
    shareWeights[zeroedVertex] = shareWeights[zeroedVertex]
      .filter((b) => b.bone !== 'neck_band')
      .map((b) => (b.bone === 'torso' ? { ...b, weight: 1 } : b));
  }
  writeFileSync(join(sharePlantedRigDir, 'rig.json'), `${JSON.stringify(sharePlantedDoc, null, 2)}\n`);
  const sharePlantedStamp = JSON.parse(readFileSync(join(sharePlantedRigDir, 'run.json'), 'utf8')) as { outputs: Array<{ path: string; sha256: string }> };
  const shareRigStampEntry = sharePlantedStamp.outputs.find((e) => e.path === 'rig.json');
  if (shareRigStampEntry !== undefined) shareRigStampEntry.sha256 = sha256File1602(join(sharePlantedRigDir, 'rig.json'));
  writeFileSync(join(sharePlantedRigDir, 'run.json'), `${JSON.stringify(sharePlantedStamp, null, 2)}\n`);

  const sharePositiveRigDir = join(shareHome, 'rig-restored-share');
  cpSync(sharePlantedRigDir, sharePositiveRigDir, { recursive: true });
  writeFileSync(join(sharePositiveRigDir, 'rig.json'), shareBaseRigText);
  const shareRestoredStamp = JSON.parse(readFileSync(join(sharePositiveRigDir, 'run.json'), 'utf8')) as { outputs: Array<{ path: string; sha256: string }> };
  const shareRestoredEntry = shareRestoredStamp.outputs.find((e) => e.path === 'rig.json');
  if (shareRestoredEntry !== undefined) shareRestoredEntry.sha256 = sha256File1602(join(sharePositiveRigDir, 'rig.json'));
  writeFileSync(join(sharePositiveRigDir, 'run.json'), `${JSON.stringify(shareRestoredStamp, null, 2)}\n`);

  const sharePlantedRun = runStandaloneStretch1602(sharePlantedRigDir, shareFx.parts, join(shareHome, 'check-zero-share'));
  const sharePositiveRun = runStandaloneStretch1602(sharePositiveRigDir, shareFx.parts, join(shareHome, 'check-restored-share'));
  const sharePlantedRigDoc = readJsonAt(join(sharePlantedRigDir, 'rig.json')) as RigSpec;
  const sharePlantedWant = offBandFormWant1602(sharePlantedRigDoc, shareMotionDoc, sharePlantedRun.fig);
  squeezeSay(
    'CK1602_ZERO_TARGET_SHARE_IN_BAND_SILENCES_BAND_CLAUSE_KEEPING_LINE_BYTE_FOR_BYTE',
    shareRigCli.status === 0 &&
      zeroedVertex !== undefined &&
      sharePlantedRun.onlyStretch &&
      sharePlantedRun.withinLimit &&
      sharePlantedRun.problem !== undefined &&
      !sharePlantedRun.problem.detail.includes('contour band') &&
      sharePlantedRun.problem.detail === sharePlantedWant,
    `rig exit ${shareRigCli.status}; zeroed vertex ${zeroedVertex ?? 'none'} on edge ${JSON.stringify(sharePlantedRun.fig?.worst?.edge ?? null)}; matches off-band form byte-for-byte: ${sharePlantedRun.problem?.detail === sharePlantedWant}; detail: ${sharePlantedRun.problem?.detail ?? 'none'}`,
    'issue #1602 silent branch 5: when an edge vertex sits inside the collar band (x=24, d=12 < 16, effective share 0.1875 >= 1e-4) with a verified run.json stamp yet carries 0 share on target bone "neck_band", check omits the contour-band clause and keeps the off-band line byte for byte',
  );
  squeezeSay(
    'CK1602_MATCHED_TARGET_SHARE_IN_BAND_NAMES_GOVERNING_CONTOUR_BAND',
    shareRigCli.status === 0 &&
      sharePositiveRun.onlyStretch &&
      sharePositiveRun.withinLimit &&
      sharePositiveRun.problem !== undefined &&
      sharePreCheck.problem !== undefined &&
      sharePositiveRun.problem.detail.includes(cutoffBandClausePrefix) &&
      sharePositiveRun.problem.detail.includes('is inside the band (share 0.5)') &&
      sharePositiveRun.problem.detail.includes('is inside the band (share 0.1875), so the band\'s falloff governs this edge') &&
      sharePositiveRun.problem.detail === sharePreCheck.problem.detail &&
      sharePositiveRun.problem.detail !== offBandFormWant1602(shareBaseRigDoc, shareMotionDoc, sharePositiveRun.fig),
    `restored vertex ${zeroedVertex ?? 'none'}; detail: ${sharePositiveRun.problem?.detail ?? 'none'}`,
    'issue #1602 silent branch 5 matched positive control: restoring only that vertex\'s target-bone share (0.1875 on "neck_band") names region "collar" and both vertices\' shares on the same failing edge',
  );

  const bustHome = join(dir, 'band-bust-1602');
  const bustFx = writeRigFixture(bustHome, bandStretchConfig('bust'), bandStretchImages(), bandStretchParts());
  const bustRigCli = squeezeCli(['rig', '--config', bustFx.config, '--parts', bustFx.parts, '--out', join(bustHome, 'rig')]);
  const bustCliCheck = squeezeCli(['check', '--rig', join(bustHome, 'rig'), '--parts', bustFx.parts, '--no-extremes', '--out', join(bustHome, 'check-cli')]);
  const bustCfgBytes = readFileSync(bustFx.config);
  const bustStageReport = checkStage(
    { rig: join(bustHome, 'rig'), parts: bustFx.parts, out: join(bustHome, 'check-stage'), config: inputFileRecord(bustCfgBytes, bustFx.config), noExtremes: true },
    runner1598,
    bin1598,
    () => {},
  );
  const bustProblem = bustStageReport.problems.find((p) => p.code === 'CHECK_TEXTURE_STRETCH');
  const bustCliFail = failLine(bustCliCheck.out, 'CHECK_TEXTURE_STRETCH');
  const bustStageFail = bustProblem === undefined ? null : `  FAIL  CHECK_TEXTURE_STRETCH: ${bustProblem.object} — ${bustProblem.detail} (see rig-parts guide CHECK_TEXTURE_STRETCH)`;
  const bustDerived = deriveBustRegions(bustBandSpec);
  squeezeSay(
    'CK1602_DERIVED_BUST_BAND_STRETCH_NAMES_CONTOUR_BUST_AND_LINEAR_FALLOFF_SHARE',
    bustRigCli.status === 0 &&
      bustCliCheck.status === 1 &&
      onlyFailedCheckBar(bustStageReport.figures as unknown as Record<string, unknown>, 'TEXTURE_STRETCH') &&
      bustProblem !== undefined &&
      bustCliFail === bustStageFail &&
      Buffer.byteLength(bustStageFail ?? '', 'utf8') < PRINTED_LINE_LIMIT &&
      bustDerived[0].name === 'bust_r' &&
      bustDerived[0].shape === 'circle' &&
      bustDerived[0].r === 4 &&
      bustDerived[0].band === 16 &&
      bustProblem.detail.includes('contour band region "bust_r" (target bone "neck_band", width 16 px at meshes.scarf.contour.bust): ') &&
      bustProblem.detail.includes('is inside the band (share 0.25)') &&
      bustProblem.detail.includes('is at its cutoff (share 0)') &&
      bustProblem.detail.includes(', so the band\'s falloff governs this edge — ') &&
      !bustProblem.detail.includes('"bust_l"') &&
      !bustProblem.detail.includes('"pin"'),
    `rig exit ${bustRigCli.status}, cli check exit ${bustCliCheck.status}; cli===stage: ${bustCliFail === bustStageFail}; detail: ${bustProblem?.detail ?? 'none'}`,
    'issue #1602 derived bust-band positive control: a failing edge spanning x=20 (d=12 px in bust_r width 16 px, un-eased linear ramp share 0.25 vs 0.1875 cubic) to x=24 (cutoff, share 0) names region "bust_r", target bone "neck_band", width 16 px at meshes.scarf.contour.bust, the linear share 0.25 and the governing falloff on both standalone check and build-bound checkStage',
  );
}

export { runCheckStretchCases };
