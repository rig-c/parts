import { measureBoundaryColour } from '../../src/boundarycolour.ts';
import type { counter } from '../support.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { officialRenderer } from '../../src/check.ts';
import { readRequirements } from '../../src/requirements.ts';
import { CONTROL_SUFFIX, IDLE_FPS } from '../../src/motion.ts';
import { cropToSpineY } from '../../src/coords.ts';
import type { Problem } from '../../src/errors.ts';
import { type PartsFile, readParts } from '../../src/parts.ts';
import { flattenRig, HEAD_UP_BONE, type RigSpec } from '../../src/rig.ts';
import { pyRound } from '../../src/round.ts';
import { readJsonAt, wrapDegrees } from '../../selftest.ts';
import { jsonDiffs, chainTolerance, partsDiffs, namedPartsPath, summarise } from './chain-comparison.ts';

function sampleBoneDirections(exCfg: { bones: Array<{ chain?: string; name?: string; at?: [number, number]; points?: Array<[number, number]>; tip?: [number, number] }> }, builtRig: RigSpec, rigW: number, rigH: number, builtParts: PartsFile['parts']) {
  const turnOf = new Map<string, number>();
  // A bone that does not inherit its parent's rotation (issue #348: a limb's foot, noRotationOrReflection) is turned
  // by its own rotation alone, as rig-c's poser turns it; issue #372's wind is the first example with one.
  for (const b of builtRig.bones) turnOf.set(b.name, (b.parent === undefined || b.inherit === 'noRotationOrReflection' || b.inherit === 'onlyTranslation' ? 0 : (turnOf.get(b.parent) ?? 0)) + (b.rotation ?? 0));
  const byBuilt = new Map(builtRig.bones.map((b) => [b.name, b]));
  const links = new Set<string>();
  const offAim: string[] = [];
  for (const e of exCfg.bones) {
    if (e.chain === undefined || e.points === undefined || e.tip === undefined) continue;
    const poly = [...e.points, e.tip];
    for (let k = 0; k < e.points.length; k++) {
      const n = `${e.chain}${k}`;
      const dx = poly[k + 1][0] - rigW / 2 - (poly[k][0] - rigW / 2);
      const dy = cropToSpineY(poly[k + 1][1], rigH) - cropToSpineY(poly[k][1], rigH);
      const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      const len = pyRound(Math.sqrt(dx * dx + dy * dy), 3);
      for (const m of [n, `${n}${CONTROL_SUFFIX}`]) {
        const b = byBuilt.get(m);
        if (b === undefined) continue;
        links.add(m);
        const miss = Math.abs(wrapDegrees((turnOf.get(m) ?? 0) - deg));
        if (miss > 1e-5 || b.length !== len) offAim.push(`${m} turned ${pyRound(turnOf.get(m) ?? 0, 6)} length ${b.length} (the config: ${pyRound(deg, 6)}, ${len})`);
      }
    }
  }
  // Issue #239: a single bone with a tip points at it, and the face bones stand on the eye line — read here off
  // the config and the built parts.json, by the definition (both eyewhites present; the line through the config's
  // eye_r and eye_l, image-left to image-right), not off the emitter.
  const tipped = new Set<string>();
  for (const e of exCfg.bones) {
    if (e.name === undefined || e.at === undefined || e.tip === undefined) continue;
    const dx = e.tip[0] - e.at[0];
    const dy = cropToSpineY(e.tip[1], rigH) - cropToSpineY(e.at[1], rigH);
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    const len = pyRound(Math.sqrt(dx * dx + dy * dy), 3);
    tipped.add(e.name);
    for (const m of [e.name, `${e.name}${CONTROL_SUFFIX}`]) {
      const b = byBuilt.get(m);
      if (b === undefined) continue;
      links.add(m);
      const miss = Math.abs(wrapDegrees((turnOf.get(m) ?? 0) - deg));
      if (miss > 1e-5 || b.length !== len) offAim.push(`${m} turned ${pyRound(turnOf.get(m) ?? 0, 6)} length ${b.length} (its tip: ${pyRound(deg, 6)}, ${len})`);
    }
  }
  const eyewhites = ['eyewhite-r', 'eyewhite-l'].filter((t) => builtParts.some((p) => p.from.endsWith(`:${t}`) && p.cut_from === undefined));
  const eyeCentres = ['eye_r', 'eye_l'].flatMap((n) => exCfg.bones.filter((e) => e.name === n && e.at !== undefined).map((e) => e.at as [number, number]));
  const [eyeA, eyeB] = [...eyeCentres].sort((a, b) => a[0] - b[0]);
  const eyeDeg = eyewhites.length === 2 && eyeCentres.length === 2 ? (Math.atan2(cropToSpineY(eyeB[1], rigH) - cropToSpineY(eyeA[1], rigH), eyeB[0] - eyeA[0]) * 180) / Math.PI : null;
  const faceBones: string[] = [];
  if (eyeDeg !== null) {
    for (const n of ['eye_r', 'eye_l', 'brow_r', 'brow_l', 'mouth']) {
      if (tipped.has(n)) continue;
      for (const m of [n, `${n}${CONTROL_SUFFIX}`]) {
        if (!byBuilt.has(m)) continue;
        faceBones.push(m);
        links.add(m);
        const miss = Math.abs(wrapDegrees((turnOf.get(m) ?? 0) - eyeDeg));
        if (miss > 1e-5) offAim.push(`${m} turned ${pyRound(turnOf.get(m) ?? 0, 6)} (the eye line: ${pyRound(eyeDeg, 6)})`);
      }
    }
  }
  // Issue #250: head_up, under head, points along the eye line + 90 and is as long as the eye midpoint lies from
  // head's origin along that axis, read off the config's head, eye_r and eye_l.
  const headAt = exCfg.bones.find((e) => e.name === 'head')?.at;
  if (eyeDeg !== null && headAt !== undefined) {
    const up = byBuilt.get(HEAD_UP_BONE);
    links.add(HEAD_UP_BONE);
    const a = ((eyeDeg + 90) * Math.PI) / 180;
    const reach = ((eyeA[0] + eyeB[0]) / 2 - headAt[0]) * Math.cos(a) + (cropToSpineY((eyeA[1] + eyeB[1]) / 2, rigH) - cropToSpineY(headAt[1], rigH)) * Math.sin(a);
    const miss = Math.abs(wrapDegrees((turnOf.get(HEAD_UP_BONE) ?? 0) - (eyeDeg + 90)));
    if (reach <= 0 ? up !== undefined : up === undefined || up.parent !== 'head' || miss > 1e-5 || up.length !== pyRound(reach, 3)) offAim.push(`${HEAD_UP_BONE} ${up === undefined ? 'absent' : `turned ${pyRound(turnOf.get(HEAD_UP_BONE) ?? 0, 6)} length ${up.length}`} (the eye line + 90: ${pyRound(eyeDeg + 90, 6)}, ${pyRound(reach, 3)})`);
  }
  const turnedOthers = builtRig.bones.filter((b) => !links.has(b.name) && turnOf.get(b.name) !== 0).map((b) => `${b.name} ${turnOf.get(b.name)}`);
  return { links, offAim, turnedOthers, faceBones, eyeDeg, ok: links.size > 0 && offAim.length === 0 && turnedOthers.length === 0 };
}

export function runRigControls(key: string, ex: string, exp: string, out: string, say: ReturnType<typeof counter>['say']): { expParts: PartsFile; builtRig: RigSpec } {
  const expParts = readParts(join(exp, 'parts.json'));
  const parts = partsDiffs(exp, out);
  const named = { over: parts.over.map((l) => namedPartsPath(expParts, l)), within: parts.within.map((l) => namedPartsPath(expParts, l)) };
  say(
    `CH02_PARTS_JSON_IS_THE_EXPECTED_FIELD_BY_FIELD[${key}]`,
    parts.over.length === 0,
    `${expParts.parts.length} part(s): ${summarise(named)}`,
    "Field-by-field port regression snapshot; existing numeric tolerances remain unchanged. This is not reference-implementation parity.",
  );

  // Since issue #73 a chain link is turned along its chain; the reference wrote every bone unturned, so its
  // rig.json is compared with the built one's flat form — every offset carried out of its turned frame.
  const builtRig = readJsonAt(join(out, 'rig', 'rig.json')) as RigSpec;
  const rigFiles = ['rig.json', 'motion.json', 'mesh_report.json'].map((f) => [f, jsonDiffs(f === 'rig.json' ? flattenRig(readJsonAt(join(exp, f)) as RigSpec) : readJsonAt(join(exp, f)), f === 'rig.json' ? flattenRig(builtRig) : readJsonAt(join(out, 'rig', f)), chainTolerance(f))] as const);
  say(
    `CH03_RIG_MOTION_AND_MESH_REPORT_ARE_THE_EXPECTED_AS_PARSED_VALUES[${key}]`,
    rigFiles.every(([, d]) => d.over.length === 0),
    rigFiles.map(([f, d]) => `${f}${f === 'rig.json' ? ' (flattenRig of the built one)' : ''}: ${summarise(d)}`).join(' | '),
    "The actual sample rig, motion and mesh report retain their explicit port snapshots; both rig forms pass through the same flattening transform.",
  );

  // Issue #942: the boundary colour-step bar's public positive control. An example that declares boundary_colour
  // in its tracked requirements.json (read here, not named by config.requirements, so check.json keeps its bytes)
  // is measured on this green build's gated candidate and must pass under its own declared allowance.
  const boundaryAt = join(ex, 'requirements.json');
  const boundaryDecl = existsSync(boundaryAt) ? readRequirements(boundaryAt).boundary_colour : undefined;
  if (boundaryDecl !== undefined) {
    let bOk = false;
    let bDetail = '';
    try {
      const builtRigJson = readJsonAt(join(out, 'rig', 'rig.json')) as Record<string, unknown>;
      const problems942: Problem[] = [];
      const b = measureBoundaryColour(officialRenderer(), { build: join(out, 'check', 'build'), stage: builtRigJson.skeleton as { x: number; y: number; width: number; height: number }, parts: readParts(join(out, 'parts.json')), partsDir: join(out, 'parts'), imagesDir: join(out, 'rig', 'images'), rig: builtRigJson, fps: IDLE_FPS }, boundaryDecl, problems942);
      bOk = b.status === 'PASS' && b.unmeasured.length === 0 && problems942.length === 0 && b.boundary_pairs > 0 && b.frames > 1;
      bDetail = `${b.status}: ${b.boundary_pairs} boundary pair reading(s) over ${b.frames} frame(s), worst excess ${b.worst === null ? 'none' : `${b.worst.excess} (${b.worst.parts.join('|')}, ${b.worst.frame})`}, declared max_step_excess ${boundaryDecl.max_step_excess}${problems942.length === 0 ? '' : `; ${problems942.map((p) => `${p.code} ${p.object}`).slice(0, 3).join(' | ')}`}`;
    } catch (err) {
      bDetail = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
    }
    say(`CH942_BOUNDARY_COLOUR_PASSES_UNDER_THE_DECLARED_ALLOWANCE[${key}]`, bOk, bDetail,
      "The actual gated candidate passes the declared boundary allowance. An independent wrong-reference RGB copy is rejected in CH945.");
  }

  const exCfg = readJsonAt(join(ex, 'config.json')) as { bones: Array<{ chain?: string; name?: string; at?: [number, number]; points?: Array<[number, number]>; tip?: [number, number] }> };
  const rigH = expParts.rig_size[1];
  const rigW = expParts.rig_size[0];
  const direction = sampleBoneDirections(exCfg, builtRig, rigW, rigH, readParts(join(out, 'parts.json')).parts);
  const { links, offAim, turnedOthers, faceBones, eyeDeg } = direction;
  const wrongDirection = structuredClone(builtRig);
  const wrongBone = wrongDirection.bones.find(bone => links.has(bone.name));
  if (wrongBone === undefined) throw new Error('direction defect has no aimed sample bone');
  wrongBone.rotation = (wrongBone.rotation ?? 0) + 1;
  const directionDefect = sampleBoneDirections(exCfg, wrongDirection, rigW, rigH, readParts(join(out, 'parts.json')).parts);
  say(
    `CH11_EVERY_LINK_AND_TIPPED_BONE_POINTS_AT_ITS_END_THE_FACE_BONES_ON_THE_EYE_LINE_AND_NO_OTHER_BONE_TURNED[${key}]`,
    direction.ok && !directionDefect.ok,
    `${links.size} chain link(s), tipped bone(s), face bone(s) and their controls (face: ${faceBones.length === 0 ? 'none' : `${faceBones.join(', ')} on ${pyRound(eyeDeg as number, 6)} degrees`}): ${offAim.length === 0 ? 'every world turn within 1e-5 degrees of the config\'s direction or the eye line, and every length the config\'s to 3 places' : offAim.slice(0, 3).join('; ')}; other bones turned: ${turnedOthers.length === 0 ? 'none' : turnedOthers.slice(0, 3).join(', ')}`,
    "Bone directions and lengths are derived from the config and the actual assembled eyes. A one-degree defect fails the same predicate.",
  );
  return { expParts, builtRig };
}
