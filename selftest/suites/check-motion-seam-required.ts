import { runSeamCellChecks } from '../../tools/check_seam_cells.ts';
import { withoutCheckRows } from '../../src/checkrow.ts';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  barsNotMet, MOTION_SEAM_LINE, type MotionSeamLine, type MotionSeamPair, motionSeamPairs,
  motionSeamSelection, readMotionSeamBackground, readMotionSeamCellSidecar, motionSeamRequired,
  MOTION_SEAM_REQUIRED_CODE, type MotionSeamRequired,
} from '../../src/check.ts';
import { readRequirements, REQUIREMENTS_SPEC, type RequirementLine, type RequirementsSummary } from '../../src/requirements.ts';
import { PartsError, type Problem } from '../../src/errors.ts';
import { type PartsFile, partImageReference, readParts, serializeParts } from '../../src/parts.ts';
import {
  checkBarIs, checkBarOutcomes, checkLegacyProjection, codes, onlyFailedCheckBar, readJsonFile, refusals,
  spawnRigc, suiteRigc,
} from '../../selftest.ts';

/** Issue #1269: independent inventories, with no source mutation or inferred pair. */
export function runRequirementsMotionSeamCases(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const parts: PartsFile = { rig_size: [8, 8], scale_rig_per_source: 1, ghost_px: {}, parts: ['cloth', 'arm', 'trim'].map(name => ({
    name, from: 'full:neckwear', x: 0, y: 0, w: 2, h: 2, opaque_px: 4, projected_core_px: 4,
    source_px_taken: 4, refused_drift_px: 0, merged_px: 0, seam_override_px: 0,
  })) };
  parts.parts.forEach(Object.freeze);
  Object.freeze(parts.parts);
  Object.freeze(parts);
  const before = serializeParts(parts);
  const path = join(dir, 'motion-only-contract.json');
  const declarations = [{ part: 'cloth', neighbour: 'arm' }];
  writeFileSync(path, JSON.stringify({ spec: REQUIREMENTS_SPEC, requirements: [], motion_seams: declarations }));
  const file = readRequirements(path);
  const selected = motionSeamSelection(parts, [], undefined, undefined, file.motion_seams).pairs;
  const pairsWrapper = motionSeamPairs(parts, [], undefined, undefined, file.motion_seams);
  const dropped = motionSeamSelection(parts, []).pairs;
  const readsDeclared = (pairs: readonly MotionSeamPair[]): boolean => pairs.length === 1 &&
    pairs[0].a === 'cloth' && pairs[0].b === 'arm' && pairs[0].declared.some(source => source.includes('requirements') && source.includes('motion_seams'));
  say('SO32_REQUIREMENTS_ONLY_MOTION_SEAMS_SELECT_FROZEN_PARTS_AND_DROPPING_THE_SOURCE_FAILS',
    readsDeclared(selected) && readsDeclared(pairsWrapper) && !readsDeclared(dropped) && dropped.length === 0 && serializeParts(parts) === before,
    `selected ${JSON.stringify(selected)}; dropped-source mutant ${JSON.stringify(dropped)}; parts bytes unchanged ${serializeParts(parts) === before}`,
    'issue #1269 premise: frozen parts select zero pairs until an external declaration is passed; config is carried only through assembly (SO31). Both selection APIs read the requirements source, and dropping it fails this predicate');

  const manifest = { ...parts, motion_seams: declarations };
  const distance = [{ name: 'old_seam', part: 'arm', neighbour: 'trim' }];
  const external = [{ part: 'arm', neighbour: 'cloth' }, { part: 'cloth', neighbour: 'trim' }];
  const union = motionSeamSelection(manifest, distance, undefined, undefined, external).pairs;
  const canonical = (pair: MotionSeamPair): string => JSON.stringify([pair.a, pair.b].sort());
  const expected = [JSON.stringify(['arm', 'cloth']), JSON.stringify(['arm', 'trim']), JSON.stringify(['cloth', 'trim'])].sort();
  const unionHolds = (pairs: readonly MotionSeamPair[]): boolean => JSON.stringify(pairs.map(canonical).sort()) === JSON.stringify(expected) &&
    pairs.find(pair => canonical(pair) === expected[0])?.declared.length === 2 &&
    pairs.some(pair => pair.declared.includes('requirement "old_seam" (seam)'));
  const duplicateMutant = [...union, { pair: 'arm|cloth', a: 'arm', b: 'cloth', declared: ['requirements.motion_seams[0]'] }];
  const lostProvenanceMutant = union.map(pair => canonical(pair) === expected[0] ? { ...pair, declared: pair.declared.slice(0, 1) } : pair);
  say('SO33_MOTION_SEAM_SOURCES_UNION_AND_REVERSED_DUPLICATES_KEEP_ALL_PROVENANCE_ONCE',
    unionHolds(union) && !unionHolds(duplicateMutant) && !unionHolds(lostProvenanceMutant) &&
      JSON.stringify(motionSeamPairs(parts, [], undefined, undefined, [])) === JSON.stringify(dropped) &&
      JSON.stringify(motionSeamPairs(manifest, [], undefined, undefined, [])) === JSON.stringify(motionSeamPairs(manifest, [])) && serializeParts(parts) === before,
    `union ${JSON.stringify(union)}; duplicate mutant accepted ${unionHolds(duplicateMutant)}; provenance mutant accepted ${unionHolds(lostProvenanceMutant)}`,
    'issue #1269 tower ruling: explicit declarations and distance requirements form a union; reversed cross-source pairs count once with both sources, [] adds nothing and inventories need not match');

  const missing = [{ part: 'cloth', neighbour: 'absent' }];
  const rejected = refusals(() => motionSeamSelection(parts, [], undefined, undefined, missing));
  const refusesMissing = (error: PartsError | null): boolean => error?.problems.some(problem => problem.code === 'REQUIREMENTS_RESOLVES' && problem.detail.includes('absent')) === true;
  say('SO34_REQUIREMENTS_MOTION_SEAMS_CANNOT_ACCEPT_A_PART_MISSING_FROM_THE_FROZEN_MANIFEST',
    refusesMissing(rejected) && !refusesMissing(null) && serializeParts(parts) === before,
    `missing-part declaration ${codes(rejected)}; accepting mutant refused ${refusesMissing(null)}`,
    'issue #1269: accepting a disagreeing name is a missing-part error under the shared declaration rules, not a new inventory-conflict rule; an accepting mutant fails the refusal predicate');
}

/**
 * Issue #941: an animation that tears the elbow on frame 7 of 13 alone — the forearm's bone translated 20 rig px
 * along the arm on that key and on no other, so frames 6 and 8 are the setup pose. A sampler that reads every
 * second, third or fourth frame from 0 never reads frame 7. `hold` keys the same bone at 0 throughout: the clean twin.
 */
const SO_TEAR_FRAME = 7;
function soTearMotion(along: number): Record<string, unknown> {
  return { spec: 'rigc-motion/1', animations: { tear: { duration: 1, loop: false, tracks: [{ bone: 'sleeve_r1', property: 'translate', keys: [
    { t: 0, v: [0, 0] }, { t: (SO_TEAR_FRAME - 1) / 12, v: [0, 0] }, { t: SO_TEAR_FRAME / 12, v: [along, 0] }, { t: (SO_TEAR_FRAME + 1) / 12, v: [0, 0] }, { t: 1, v: [0, 0] }] }] } } };
}

type SoBuilt = (label: string, limbs: boolean, patch?: Record<string, unknown>, fullRun?: string) => { status: number; out: string; fig: Record<string, unknown> | null; stage: string };

/** Issue #941: `seam_over_motion.required` — every declared pair, every frame, 0 background cells; planted, clean, undeclared and malformed. */
export function runSeamRequiredCases(dir: string, built: SoBuilt, say: (name: string, ok: boolean, detail: string, why: string) => void, runCli: (args: string[]) => { status: number; out: string },
  soConfig: (limbs: boolean) => Record<string, unknown>): void {
  runSeamCellChecks(join(dir, 'cell-evidence'), say);
  writeFileSync(join(dir, 'anim-tear.json'), JSON.stringify(soTearMotion(20)));
  writeFileSync(join(dir, 'anim-hold.json'), JSON.stringify(soTearMotion(0)));
  const reqAt = (name: string, block: unknown): string => {
    writeFileSync(join(dir, `${name}.json`), `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], ...(block === undefined ? {} : { seam_over_motion: block }) })}\n`);
    return `${name}.json`;
  };
  const required = reqAt('seam-required', { required: true });
  const motion = (file: string): Record<string, unknown> => ({ motion: { ...(soConfig(true).motion as Record<string, unknown>), animations_from: file } });
  const explicit = {
    limbs: undefined,
    motion_seams: [{ part: 'upperarm_r', neighbour: 'forearm_r' }],
    assemble: { ...(soConfig(true).assemble as Record<string, unknown>), plan: [['upperarm_r', 'full', 'author:upperarm'], ['forearm_r', 'full', 'author:forearm']] },
  };
  const fails = (out: string): string[] => out.split('\n').map((l) => l.replace(/^\[check\] /, '').trim()).filter((l) => l.startsWith(`FAIL  ${MOTION_SEAM_REQUIRED_CODE}: `));
  const lineOf = (fig: Record<string, unknown> | null): MotionSeamLine | null => (fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined) ?? null;
  // The figure the refusal must quote, read off a fresh stock render of the undeclared build, not off the code under test.
  const gapOpenOf = (stage: string, label: string): Array<{ index: number; px: number }> => {
    const again = join(dir, `${label}-again`);
    const r = spawnRigc(suiteRigc(), ['render', '--candidate', join(stage, 'check', 'build'), '--seam', 'upperarm_r:forearm_r', '--fps', '12', '--max', '16', '--out', again]);
    if (r.status !== 0) return [];
    const fr = readJsonFile(join(again, 'frames.json'));
    const set = (Array.isArray(fr?.sets) ? fr.sets : []).find((s: Record<string, unknown>) => s.animation === 'tear') as Record<string, unknown> | undefined;
    const seam = set === undefined ? null : readJsonFile(join(again, String(set.dir), 'seam.json'));
    const pair = (seam?.pairs as Array<{ gapOpen: { frames: Array<{ index: number; px: number }> } }> | undefined)?.[0];
    return pair === undefined ? [] : pair.gapOpen.frames.map((h) => ({ index: h.index, px: h.px }));
  };
  const sampled = (frames: readonly number[]): boolean => [2, 3, 4].some((k) => frames.some((f) => f % k === 0));
  for (const [cls, label, patch, run] of [['internal-joint', 'tear-joint', {}, undefined], ['explicit', 'tear-explicit', explicit, 'full-stopped']] as const) {
    const plain = built(`${label}-plain`, true, { ...patch, ...motion('anim-tear.json') }, run);
    const planted = built(label, true, { ...patch, ...motion('anim-tear.json'), requirements: required }, run);
    const hits = gapOpenOf(plain.stage, label);
    const worst = hits.find((h) => h.index === SO_TEAR_FRAME);
    const f = fails(planted.out);
    const want = `FAIL  ${MOTION_SEAM_REQUIRED_CODE}: ${cls} seam "upperarm_r|forearm_r" in "tear" at frame ${SO_TEAR_FRAME} (t = ${SO_TEAR_FRAME * (1 / 12)}s) — background on 1 of 13 frame(s) read [${SO_TEAR_FRAME}]: found ${worst?.px ?? 'NONE'} px (rigc gapOpen cells of `;
    const req = lineOf(planted.fig)?.required;
    say(
      `SO27_REQUIRED_REFUSES_BACKGROUND_ON_ONE_UNSAMPLED_FRAME_OF_AN_${cls === 'explicit' ? 'EXPLICIT' : 'INTERNAL_JOINT'}_PAIR_BY_NAME`,
      plain.status === 0 && plain.fig?.PASS === true && lineOf(plain.fig)?.required === undefined &&
        hits.length === 1 && worst !== undefined && worst.px > 0 && !sampled(hits.map((h) => h.index)) &&
        planted.status === 1 && onlyFailedCheckBar(planted.fig, MOTION_SEAM_LINE) && f.length === 1 && f[0].startsWith(want) && f[0].includes('declares seam_over_motion.required: true') &&
        req?.status === 'FAIL' && req.failed === 1 && readMotionSeamCellSidecar(join(planted.stage, 'check'), req)?.frames.length === 1 && JSON.stringify(withoutCheckRows(req.pairs.map(({ open_frames: _evidence, ...pair }) => pair))) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', class: cls, frames: 26, background_frames: 1, max_px: worst.px }]) &&
        barsNotMet(planted.fig ?? {}).includes(MOTION_SEAM_LINE) && planted.out.includes('build: stopped at check'),
      `undeclared: exit ${plain.status}, PASS ${String(plain.fig?.PASS)}, required ${lineOf(plain.fig)?.required === undefined ? 'absent' : 'PRESENT'}; stock gapOpen frames ${JSON.stringify(hits)}; declared: exit ${planted.status}, ${f[0] ?? 'no refusal'}; block ${JSON.stringify(req)}`,
      `issue #941: the defect the card names, background inside the band in motion, on frame ${SO_TEAR_FRAME} of 13 alone — a frame no every-2nd, 3rd or 4th sampler reads. Undeclared it is accepted (today's warning, exit 0); under seam_over_motion.required the ${cls} pair is refused by name with the frame and the cells a fresh stock render finds there, and build emits no artifact`,
    );
    if (cls === 'explicit') {
      const clean = built('required-explicit-hold', true, { ...explicit, ...motion('anim-hold.json'), requirements: required }, run);
      const cleanLine = lineOf(clean.fig);
      const cleanRequired = cleanLine?.required;
      const cleanRequirements = clean.fig?.requirements as { summary: RequirementsSummary; lines: Record<string, RequirementLine> } | undefined;
      const summary = cleanRequirements?.summary;
      const rows = cleanLine?.rows ?? [];
      const source = readRequirements(join(dir, required));
      const parts = readParts(join(clean.stage, 'parts.json'));
      say(
        'SO31_MOTION_SEAMS_REQUIRED_READS_EVERY_FRAME_WITH_ZERO_REQUIREMENT_PASSES',
        clean.status === 0 && clean.fig?.PASS === true && source.requirements.length === 0 && source.seam_over_motion?.required === true &&
          JSON.stringify(parts.motion_seams) === JSON.stringify(explicit.motion_seams) &&
          summary?.declared === 0 && summary.measured === 0 && summary.pass === 0 && summary.fail === 0 && summary.not_measurable === 0 &&
          Object.keys(cleanRequirements?.lines ?? {}).length === 0 && cleanLine?.animations.length === 2 &&
          rows.length === 2 && rows.every(row => row.pair === 'upperarm_r|forearm_r' && row.status === 'read' && row.drawn === 13 && row.banded === 13) &&
          cleanRequired?.status === 'PASS' && cleanRequired.failed === 0 &&
          JSON.stringify(withoutCheckRows(cleanRequired.pairs)) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', class: 'explicit', frames: 26, background_frames: 0, max_px: 0 }]) &&
          planted.status === 1 && req?.status === 'FAIL' && req.failed === 1 && req.pairs[0]?.frames === 26 && req.pairs[0]?.background_frames === 1,
        `clean exit ${clean.status}, requirements ${JSON.stringify(summary)}, required ${JSON.stringify(cleanRequired)}, rows ${JSON.stringify(rows.map(row => ({ animation: row.animation, drawn: row.drawn, banded: row.banded })))}; planted tear exit ${planted.status}, required ${JSON.stringify(req)}`,
        'issue #982: config.motion_seams carries an explicit pair with requirements: [] through assemble and build into the required background reading. Both animations are read on every frame with 0 declared requirements and 0 PASS. The existing frame-7 tear is refused through the same carrier.',
      );
      // Prepare the synthetic copy before freezing its bytes. No assembly or rig stage runs after this point.
      const frozen = join(dir, 'frozen-motion-parts');
      cpSync(clean.stage, frozen, { recursive: true, filter: source => source !== join(clean.stage, 'check') });
      const frozenPath = join(frozen, 'parts.json');
      const frozenParts = readParts(frozenPath);
      delete frozenParts.motion_seams;
      for (const part of frozenParts.parts) delete part.limb;
      writeFileSync(frozenPath, serializeParts(frozenParts));
      const frozenBytes = readFileSync(frozenPath);
      const frozenHash = createHash('sha256').update(frozenBytes).digest('hex');
      const frozenImages = frozenParts.parts.map(part => ({ path: join(frozen, partImageReference(part).path),
        bytes: readFileSync(join(frozen, partImageReference(part).path)) }));
      const frozenUnchanged = (): boolean => readFileSync(frozenPath).equals(frozenBytes) &&
        createHash('sha256').update(readFileSync(frozenPath)).digest('hex') === frozenHash &&
        frozenImages.every(image => readFileSync(image.path).equals(image.bytes));
      const declaredFile = join(dir, 'frozen-motion-requirements.json');
      const declaredBody = { spec: REQUIREMENTS_SPEC, fps: 12, requirements: [], seam_over_motion: { required: true } };
      const checkFrozen = (label: string, motionSeams?: Array<{ part: string; neighbour: string }>) => {
        writeFileSync(declaredFile, JSON.stringify({ ...declaredBody, ...(motionSeams === undefined ? {} : { motion_seams: motionSeams }) }));
        const out = join(dir, `frozen-motion-${label}`);
        const answer = runCli(['check', '--rig', join(frozen, 'rig'), '--parts', frozen, '--requirements', declaredFile, '--out', out]);
        return { ...answer, fig: readJsonFile(join(out, 'check.json')), unchanged: frozenUnchanged() };
      };
      const absent = checkFrozen('absent');
      const empty = checkFrozen('empty', []);
      const covered = checkFrozen('covered', explicit.motion_seams);
      const coveredLine = lineOf(covered.fig);
      const coveredRequired = coveredLine?.required;
      const coveredRequirements = covered.fig?.requirements as { summary: RequirementsSummary; lines: Record<string, RequirementLine> } | undefined;
      const coverageHolds = (answer: typeof covered): boolean => {
        const line = lineOf(answer.fig);
        return answer.status === 0 && answer.fig?.PASS === true && line?.pairs.length === 1 && line.pairs[0].pair === 'upperarm_r|forearm_r' &&
          line.pairs[0].declared.join(',') === 'requirements.motion_seams[0]' &&
          JSON.stringify(line.animations) === '["idle","tear"]' && line.rows.length === 2 &&
          line.rows.every(row => row.status === 'read' && row.drawn === 13 && row.banded === 13) &&
          line.required?.status === 'PASS' && line.required.failed === 0 &&
          JSON.stringify(withoutCheckRows(line.required.pairs)) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', class: 'explicit', frames: 26, background_frames: 0, max_px: 0 }]);
      };
      say('SO35_STANDALONE_CHECK_READS_REQUIREMENTS_ONLY_COVERAGE_WITH_FROZEN_PARTS_BYTES',
        coverageHolds(covered) && !coverageHolds(absent) && !coverageHolds(empty) &&
          frozenParts.motion_seams === undefined && frozenParts.parts.every(part => part.limb === undefined) &&
          coveredRequirements?.summary.declared === 0 && coveredRequirements.summary.measured === 0 && coveredRequirements.summary.pass === 0 &&
          Object.keys(coveredRequirements.lines).length === 0 && absent.unchanged && empty.unchanged && covered.unchanged && frozenUnchanged(),
        `absent exit ${absent.status}; empty exit ${empty.status}; declared exit ${covered.status}, required ${JSON.stringify(coveredRequired)}; parts sha256 ${frozenHash}; unchanged ${frozenUnchanged()}`,
        'issue #1269: standalone check reads the requirements-only source through runCheck, with no assembly, manifest declarations, limb metadata or distance carrier; dropping the orchestration source fails the same full pair-frame coverage predicate and leaves manifest and PNG bytes intact');
      const absentFailure = fails(absent.out);
      const emptyFailure = fails(empty.out);
      say('SO36_ZERO_AND_EMPTY_REQUIREMENTS_MOTION_SEAMS_KEEP_THE_EXACT_EXISTING_REQUIRED_REFUSAL',
        absent.status === 1 && empty.status === 1 && absentFailure.length === 1 && JSON.stringify(absentFailure) === JSON.stringify(emptyFailure) &&
          absentFailure[0].startsWith(`FAIL  ${MOTION_SEAM_REQUIRED_CODE}: ${MOTION_SEAM_LINE} — is SKIP — no neighbour pair is declared`) &&
          JSON.stringify(lineOf(absent.fig)?.required) === JSON.stringify(lineOf(empty.fig)?.required) &&
          lineOf(absent.fig)?.required?.status === 'FAIL' && lineOf(absent.fig)?.pairs.length === 0 && lineOf(empty.fig)?.pairs.length === 0 &&
          absent.unchanged && empty.unchanged,
        `absent ${JSON.stringify(absentFailure)}; [] ${JSON.stringify(emptyFailure)}; required blocks identical ${JSON.stringify(lineOf(absent.fig)?.required) === JSON.stringify(lineOf(empty.fig)?.required)}`,
        'issue #1269: [] adds no pair, so the zero-source refusal and required block remain exactly the absent-source result, never a successful zero reading');

    }
  }

  // The clean twin changes the motion-seam outcome and adds the declared evidence.
  const holdPlain = built('hold-plain', true, motion('anim-hold.json'));
  const hold = built('hold', true, { ...motion('anim-hold.json'), requirements: required });
  const strip = (fig: Record<string, unknown> | null): string => {
    if (fig === null) return 'null';
    const copy = checkLegacyProjection(structuredClone(fig));
    delete copy.requirements;
    delete copy.config;
    const ln = copy[MOTION_SEAM_LINE] as Record<string, unknown> | undefined;
    if (ln !== undefined) delete ln.required;
    return JSON.stringify(copy);
  };
  const otherBars = (fig: Record<string, unknown> | null): string =>
    JSON.stringify(Object.entries(checkBarOutcomes(fig)).filter(([id]) => id !== MOTION_SEAM_LINE));
  const holdReq = lineOf(hold.fig)?.required;
  say(
    'SO28_REQUIRED_PASSES_A_SEAM_THAT_HOLDS_ON_EVERY_FRAME_AND_MOVES_NOTHING_ELSE',
    hold.status === 0 && hold.fig?.PASS === true && fails(hold.out).length === 0 &&
      holdReq?.status === 'PASS' && holdReq.failed === 0 && JSON.stringify(withoutCheckRows(holdReq.pairs)) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', class: 'internal-joint', frames: 26, background_frames: 0, max_px: 0 }]) &&
      hold.out.includes(`${MOTION_SEAM_LINE} required: PASS — 1 declared pair(s) (0 body-root, 1 internal-joint, 0 explicit), 26 pair-frame(s) read`) &&
      holdPlain.status === 0 && strip(hold.fig) === strip(holdPlain.fig) && !holdPlain.out.includes(`${MOTION_SEAM_LINE} required`) &&
      checkBarIs(holdPlain.fig, MOTION_SEAM_LINE, 'no-root-gate') && checkBarIs(hold.fig, MOTION_SEAM_LINE, 'PASS') &&
      otherBars(hold.fig) === otherBars(holdPlain.fig),
    `declared: exit ${hold.status}, ${JSON.stringify(holdReq)}; undeclared twin: exit ${holdPlain.status}; legacy projection ${strip(hold.fig) === strip(holdPlain.fig) ? 'identical' : 'DIFFERENT'}; ${MOTION_SEAM_LINE} ${JSON.stringify(checkBarOutcomes(holdPlain.fig)[MOTION_SEAM_LINE])} -> ${JSON.stringify(checkBarOutcomes(hold.fig)[MOTION_SEAM_LINE])}`,
    'The required seam holds on all 26 pair-frames and changes the motion-seam outcome from SKIP to PASS. All other bar outcomes and the existing projection retain their values.',
  );

  // Nothing declared to read, and the declaration's own shape.
  const nothing = built('required-uncut', false, { requirements: required });
  const f0 = fails(nothing.out);
  const yes = built('required-yes', true, { ...motion('anim-hold.json'), requirements: reqAt('seam-yes', { required: 'yes' }) });
  const off = built('required-false', true, { ...motion('anim-tear.json'), requirements: reqAt('seam-false', { required: false }) });
  say(
    'SO29_REQUIRED_REFUSES_A_LINE_THAT_MEASURED_NOTHING_AND_ITS_SHAPE_IS_REFUSED_BY_NAME',
    nothing.status === 1 && f0.length === 1 && f0[0].startsWith(`FAIL  ${MOTION_SEAM_REQUIRED_CODE}: ${MOTION_SEAM_LINE} — is SKIP — no neighbour pair is declared`) && lineOf(nothing.fig)?.required?.status === 'FAIL' &&
      yes.status !== 0 && yes.out.includes('REQUIREMENTS_FIELD') && yes.out.includes('seam_over_motion.required') && !existsSync(join(yes.stage, 'parts.json')) &&
      off.status === 0 && off.fig?.PASS === true && lineOf(off.fig)?.required === undefined,
    `nothing declared: exit ${nothing.status}, ${f0[0] ?? 'no refusal'}; required "yes": exit ${yes.status}, ${yes.out.split('\n').find((l) => l.includes('REQUIREMENTS_FIELD'))?.trim() ?? 'no refusal'}; required false over the tear: exit ${off.status}, required ${lineOf(off.fig)?.required === undefined ? 'absent' : 'PRESENT'}`,
    'issue #941: a SKIP is never a pass, so a declared bar over a rig with no pair to read is refused naming the SKIP; "yes" is not a boolean and is refused before anything is built; false is the same as no declaration, so the tear passes as it does today',
  );

  // The reader itself: a strided set and an absent gapOpen are refused by name, never read as zero background.
  const again = join(dir, 'tear-joint-again');
  const pairs: MotionSeamPair[] = [{ pair: 'upperarm_r|forearm_r', a: 'upperarm_r', b: 'forearm_r', declared: ['config.limbs.arm_r segment 1, joint "elbow"'] }];
  const refusalOf = (read: () => unknown): string => { try { read(); return 'accepted'; } catch (e) { return e instanceof PartsError ? e.problems.map((p) => `${p.code} ${p.object} ${p.detail}`).join(' | ') : String(e); } };
  const whole = refusalOf(() => readMotionSeamBackground(again, ['idle', 'tear'], 12, pairs));
  const framesPath = join(again, 'frames.json');
  const framesText = existsSync(framesPath) ? readFileSync(framesPath, 'utf8') : '{}';
  const frames = JSON.parse(framesText) as { sets?: Array<Record<string, unknown>> };
  writeFileSync(framesPath, JSON.stringify({ ...frames, sets: (frames.sets ?? []).map((s) => s.animation === 'tear' ? { ...s, written: 7, stride: 2 } : s) }));
  const strided = refusalOf(() => readMotionSeamBackground(again, ['idle', 'tear'], 12, pairs));
  writeFileSync(framesPath, framesText);
  const tearSet = (frames.sets ?? []).find((s) => s.animation === 'tear');
  const seamPath = join(again, String(tearSet?.dir), 'seam.json');
  const seamText = existsSync(seamPath) ? readFileSync(seamPath, 'utf8') : '{}';
  const seam = JSON.parse(seamText) as { pairs?: Array<Record<string, unknown>> };
  writeFileSync(seamPath, JSON.stringify({ ...seam, pairs: (seam.pairs ?? []).map(({ gapOpen: _g, ...p }) => p) }));
  const noGapOpen = refusalOf(() => readMotionSeamBackground(again, ['idle', 'tear'], 12, pairs));
  writeFileSync(seamPath, seamText);
  const rows = whole === 'accepted' ? readMotionSeamBackground(again, ['idle', 'tear'], 12, pairs) : [];
  const line: MotionSeamLine = { status: 'CLEAR', fps: 12, floor: '', pairs, animations: ['idle', 'tear'], warnings: 0, rows: [] };
  const problems: Problem[] = [];
  const block: MotionSeamRequired = motionSeamRequired(line, rows, 'req.json', problems);
  say(
    'SO30_THE_BACKGROUND_READER_REFUSES_A_STRIDED_SET_AND_AN_ABSENT_GAPOPEN_AND_READS_EVERY_FRAME',
    whole === 'accepted' && rows.length === 2 && rows.every((r) => r.frames === 13) && JSON.stringify(rows.find((r) => r.animation === 'tear')?.hits.map((h) => h.index)) === `[${SO_TEAR_FRAME}]` &&
      block.status === 'FAIL' && problems.length === 1 && problems[0].object === `internal-joint seam "upperarm_r|forearm_r" in "tear" at frame ${SO_TEAR_FRAME} (t = ${SO_TEAR_FRAME * (1 / 12)}s)` &&
      strided.startsWith('FRAMES_SIDECAR ') && strided.includes('a sample is not every frame') &&
      noGapOpen.startsWith('FRAMES_SIDECAR ') && noGapOpen.includes('unavailable is not zero background'),
    `as rendered: ${whole}, ${rows.length} row(s), frames ${JSON.stringify(rows.map((r) => r.frames))}, tear hits ${JSON.stringify(rows.find((r) => r.animation === 'tear')?.hits.map((h) => h.index))}, block ${block.status}; stride 2: ${strided.slice(0, 160)}; no gapOpen: ${noGapOpen.slice(0, 160)}`,
    'issue #941: the bar reads every frame or refuses — a set rendered at a stride (a sample) and a pair with no gapOpen are FRAMES_SIDECAR refusals, never a zero; the stock render of the planted rig reads 13 frames per animation and names frame 7 alone',
  );
}
