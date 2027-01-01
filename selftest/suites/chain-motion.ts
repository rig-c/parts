import type { counter } from '../support.ts';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { clothLines } from '../../src/build.ts';
import {
  attachmentPoses,
  boneTrackOf,
  CLOTH_LINE,
  clothChains,
  type ClothLine,
  clothRow,
  GEOMETRY_FILE,
  IDLE_MAX_PX,
  MOTION_SEAM_LINE,
  type MotionSeamLine,
  readFrameSet,
  readGeometry,
  readMotionSeamBackground,
  motionSeamRequired,
  rigcRunnerAt,
  TIP_RATIO_FLOOR,
  TIP_TRAVEL_FLOOR,
  TIP_INSTRUMENT,
  withoutPhysics,
} from '../../src/check.ts';
import { halfTravels } from '../../src/instruments.ts';
import { placedArt } from '../../src/requirements.ts';
import { IDLE_FPS } from '../../src/motion.ts';
import { PartsError, type Problem } from '../../src/errors.ts';
import { type PartRecord, readParts } from '../../src/parts.ts';
import { readPng } from '../../src/raster/index.ts';
import type { RigSpec } from '../../src/rig.ts';
import { ROOT, isDriveRecord, lastLines, readJsonAt, readJsonFile, spawnRigc, suiteRigc } from '../../selftest.ts';

/** The worked environment schedule AUTHORING quotes (issue #502), beside wind's config. */
const BREEZE_FILE = 'breeze.json';

/**
 * Issue #502's fact on a built rig: the bones the idle keys (a bone track, or a group track's members), whether one of
 * them is `hip` or a bone above it, and the chains no keyed bone drives — no keyed bone at or above the leaf. The
 * block is held to it: a chain settles exactly when it is undriven, and the status is WARN exactly when one is.
 */
function idleDriveFacts(rig: Record<string, unknown>, motion: Record<string, unknown>, block: ClothLine): { undriven: string[]; problems: string[] } {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isDriveRecord);
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const anims = isDriveRecord(motion.animations) ? motion.animations : {};
  const idle = isDriveRecord(anims.idle) ? anims.idle : {};
  const groups = isDriveRecord(motion.groups) ? motion.groups : {};
  const keyed = new Set<string>();
  for (const t of Array.isArray(idle.tracks) ? idle.tracks.filter(isDriveRecord) : []) {
    if (typeof t.bone === 'string') keyed.add(t.bone);
    else if (typeof t.group === 'string' && Array.isArray(groups[t.group])) for (const m of groups[t.group] as unknown[]) if (typeof m === 'string') keyed.add(m);
  }
  const upFrom = (b: string): string[] => {
    const out: string[] = [];
    for (let p: string | null = b; p !== null && !out.includes(p); p = parent.get(p) ?? null) out.push(p);
    return out;
  };
  const problems: string[] = [];
  const hipKeys = upFrom('hip').filter((b) => keyed.has(b));
  if (!parent.has('hip')) problems.push('the rig has no bone "hip"');
  if (hipKeys.length > 0) problems.push(`the idle keys ${hipKeys.map((b) => `"${b}"`).join(', ')}, at or above "hip"`);
  const undriven = block.rows.filter((row) => !upFrom(row.tip).some((b) => keyed.has(b))).map((row) => row.tip);
  for (const row of block.rows) {
    const free = undriven.includes(row.tip);
    if (free !== (row.settles_at !== null)) problems.push(`chain "${row.tip}" ${free ? 'has no idle-keyed bone at or above it' : 'hangs under an idle-keyed bone'} and ${row.settles_at === null ? 'does not settle' : `settles at ${String(row.settles_at)} s`}`);
  }
  const status = undriven.length > 0 ? 'WARN' : 'CLEAR';
  if (block.status !== status) problems.push(`status ${block.status}; ${status} is what ${undriven.length} undriven chain(s) print`);
  return { undriven, problems };
}

/** A copy of `motion` whose idle also turns `hip` (issue #502's plant): a rotate track of two keys. */
function withIdleHipKey(motion: Record<string, unknown>): Record<string, unknown> {
  const anims = isDriveRecord(motion.animations) ? motion.animations : {};
  const idle = isDriveRecord(anims.idle) ? anims.idle : {};
  const tracks = Array.isArray(idle.tracks) ? idle.tracks : [];
  return { ...motion, animations: { ...anims, idle: { ...idle, tracks: [...tracks, { bone: 'hip', property: 'rotate', keys: [{ time: 0, value: 0 }, { time: 0.5, value: 0.2 }] }] } } };
}

export function runTravelControls(key: string, out: string, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  if (key === 'standard' || key === 'travel') {
    const vFig = readJsonAt(join(out, 'check', 'check.json')) as Record<string, unknown>;
    const vTip = vFig.TIP_OVER_ROOT as { status: string; instrument: string; parts: Array<{ part: string; hang_from?: string; ratio?: number | null; world_ratio?: number | null; root_rig_px?: number; tip_rig_px?: number; unmeasured?: string; unmeasured_reason?: string; travel_floor_rig_px?: number; measured_driver?: string }> };
    const row = vTip.parts.find(p => p.part === 'bottomwear');
    const rec = readParts(join(out, 'parts.json')).parts.find(p => p.name === 'bottomwear') as PartRecord;
    const stage = (readJsonAt(join(out, 'rig', 'rig.json')) as RigSpec).skeleton;
    const art = placedArt(rec.x, rec.y, readPng(join(out, 'parts', 'bottomwear.png')));
    const maxima = key === 'standard' ? [16, 20] : [620, 660];
    const atMax = maxima.map(max => {
      const dest = join(dir, `${key}-geometry-${max}`);
      const result = spawnSync(suiteRigc(), ['render', '--candidate', join(out, 'check', 'build'), '--animation', 'idle',
        '--fps', String(IDLE_FPS), '--max', String(max), '--geometry', ...(key === 'standard' ? ['--viewport', `${stage.x - stage.width / 2},${stage.y - stage.height / 2},${stage.width * 2},${stage.height * 2}`] : []), '--out', dest], { encoding: 'utf8', maxBuffer: 1 << 28 });
      if (result.status !== 0) { console.error(`validation travel render ${key} max ${max}: ${result.stdout ?? ''}${result.stderr ?? ''}`); return null; }
      const frames = readFrameSet(dest);
      return { travel: halfTravels(art, rec, stage, attachmentPoses(join(frames.dir, GEOMETRY_FILE), frames.written).map(f => f.get('bottomwear') ?? null)),
        scale: frames.viewport.scale };
    });
    const travels = atMax.map(r => r?.travel ?? null);
    const accepts = (row: typeof vTip.parts[number] | undefined): boolean => {
      const ratios = travels.map(t => t === null || t.root === null || t.tip === null ? null : Math.round(t.tip / t.root * 1000) / 1000);
      const same = travels.every(t => t !== null) && travels[0]?.root === travels[1]?.root && travels[0]?.tip === travels[1]?.tip && ratios.every(r => r === row?.world_ratio);
      const skip = key === 'travel';
      const other = vTip.parts.find(p => p.part === 'sleeve');
      const expected = skip
        ? row?.unmeasured === "below half a rig pixel: the motion does not show on the art's own grid" &&
          row.unmeasured_reason === 'below_travel_floor' && row.travel_floor_rig_px === TIP_TRAVEL_FLOOR &&
          row.measured_driver === 'none' &&
          typeof row.ratio === 'number' && row.ratio < TIP_RATIO_FLOOR && travels.every(t => t !== null && t.root !== null && t.tip !== null && Math.max(t.root, t.tip) < TIP_TRAVEL_FLOOR) &&
          other?.unmeasured === undefined && other?.unmeasured_reason === undefined && typeof other?.ratio === 'number' && other.ratio >= TIP_RATIO_FLOOR
        : typeof row?.ratio === 'number' && row.ratio >= TIP_RATIO_FLOOR && atMax.every(r => r !== null && r.travel.tip !== null && r.travel.tip * r.scale < 0.2);
      return same && expected && vTip.status === 'PASS' && vTip.instrument === TIP_INSTRUMENT && row?.hang_from === 'hip';
    };
    const skip = key === 'travel';
    const other = vTip.parts.find(p => p.part === 'sleeve');
    say(`${skip ? 'CH906_A_PART_BELOW_HALF_A_RIG_PIXEL_SKIPS_AT_EVERY_RENDER_SIZE_WITH_IDENTICAL_GEOMETRY' : 'CH905_A_HEM_UNDER_A_FIFTH_OF_A_FRAME_PIXEL_READS_ONE_TIP_OVER_ROOT_AT_EVERY_RENDER_SIZE_AND_PASSES_BY_THE_BAR'}[${key}]`,
      accepts(row),
      `max ${maxima.join(', ')}; geometry ${JSON.stringify(travels)}; hem ${JSON.stringify(row)}; other sleeve ${JSON.stringify(other)}`,
      'the same posed geometry at two raster sizes; a below-bar link under the fixed art-grid floor is explicitly unmeasured while an independent sleeve keeps the block measured');
    const broken = row === undefined ? undefined : { ...row };
    if (broken !== undefined) {
      if (skip) delete broken.unmeasured;
      else broken.world_ratio = (broken.world_ratio ?? 0) + 1;
    }
    say(`CH944_SAMPLE_FEATURE_DEFECT_IS_NAMED[${skip ? 'CH906:missing-art-grid-reason' : 'CH905:wrong-world-ratio'}]`,
      accepts(row) && !accepts(broken), `positive ${accepts(row)}; planted row ${JSON.stringify(broken)} accepted ${accepts(broken)}`,
      'the positive and defect go through exactly the same travel/geometry predicate');
    if (skip) for (const defect of ['missing-measured-driver', 'wrong-measured-driver', 'missing-unmeasured-reason', 'wrong-unmeasured-reason'] as const) {
      const brokenDriver = row === undefined ? undefined : { ...row };
      if (brokenDriver !== undefined) {
        if (defect === 'missing-measured-driver') delete brokenDriver.measured_driver;
        else if (defect === 'wrong-measured-driver') brokenDriver.measured_driver = 'unavailable';
        else if (defect === 'missing-unmeasured-reason') delete brokenDriver.unmeasured_reason;
        else brokenDriver.unmeasured_reason = 'limb_segment';
      }
      say(`CH944_SAMPLE_FEATURE_DEFECT_IS_NAMED[CH906:${defect}]`,
        accepts(row) && !accepts(brokenDriver), `positive ${accepts(row)}; planted row ${JSON.stringify(brokenDriver)} accepted ${accepts(brokenDriver)}`,
        'the actual travel row requires measured driver none and unmeasured_reason below_travel_floor; missing or wrong values are refused by the same geometry predicate without changing numeric expectations');
    }
  }
}

export function runMotionControls(key: string, out: string, dir: string, input: string, r: { out: string }, say: ReturnType<typeof counter>['say']): void {
  // Issue #501: the cloth reading on real art — the console's lines are check.json's block as printed, with figures.
  const clothBlock = (readJsonAt(join(out, 'check', 'check.json')) as Record<string, unknown>)[CLOTH_LINE] as ClothLine | undefined;
  const clothPrinted = r.out
    .split('\n')
    .map((l) => l.replace(/^\[check\] /, '').trim())
    .filter((l) => l.startsWith(`${CLOTH_LINE}:`) || l.startsWith('WARN chain '));
  const hasPhysics = withoutPhysics(readJsonAt(join(out, 'rig', 'rig.json')) as Record<string, unknown>, readJsonAt(join(out, 'rig', 'motion.json')) as Record<string, unknown>) !== null;
  say(
    `CH19_CLOTH_SETTLES_PRINTS_ITS_BLOCK_WITH_REAL_FIGURES_OR_A_SKIP_NAMING_WHY[${key}]`,
    hasPhysics
      ? clothBlock !== undefined &&
          clothBlock.status !== 'SKIP' &&
          clothBlock.rows.length > 0 &&
          clothBlock.rows.every((row) => Number.isFinite(row.max_rig_px_per_s) && Number.isFinite(row.min_rig_px_per_s) && row.min_rig_px_per_s >= 0 && row.max_rig_px_per_s >= row.min_rig_px_per_s) &&
          JSON.stringify(clothPrinted) === JSON.stringify(clothLines(clothBlock)) && JSON.stringify([...clothPrinted.slice(0, -1), 'corrupted sample cloth line']) !== JSON.stringify(clothLines(clothBlock))
      : clothBlock === undefined && clothPrinted.length === 1 && clothPrinted[0].startsWith(`${CLOTH_LINE}: SKIP — the rig declares no physics constraint`),
    clothBlock === undefined
      ? `no physics constraint: ${clothPrinted.join(' | ')}`
      : `${clothBlock.status}, ${clothBlock.warnings} of ${clothBlock.rows.length} chain(s) settle on the ${clothBlock.duration} s idle${clothBlock.warnings === 0 ? '' : `: ${clothBlock.rows.filter((row) => row.settles_at !== null).map((row) => `${row.tip} at ${String(row.settles_at)} s`).join(', ')}`}; slowest tip that does not settle ${Math.min(...clothBlock.rows.filter((row) => row.settles_at === null).map((row) => row.min_rig_px_per_s))} rig px/s; printed ${clothPrinted.length} line(s)${JSON.stringify(clothPrinted) === JSON.stringify(clothLines(clothBlock)) ? ', the block as printed' : ', DIFFERENT from the block'}`,
    "The actual physics block and its printed figures must agree exactly; no-physics must print its named SKIP. CLEAR and WARN are not PASS aliases.",
  );

  // Issue #502, decided (b): the drafted idle keys no hip, so a chain no idle key drives comes to rest, and the line
  // says so rather than staying silent. Read off the build's own rig.json and motion.json, with two plants on the
  // same data: a hip key put into the idle, and the block with one chain's settling turned over.
  const builtRigDoc = readJsonAt(join(out, 'rig', 'rig.json')) as Record<string, unknown>;
  const builtMotion = readJsonAt(join(out, 'rig', 'motion.json')) as Record<string, unknown>;
  if (clothBlock !== undefined && clothBlock.status !== 'SKIP') {
    const truth = idleDriveFacts(builtRigDoc, builtMotion, clothBlock);
    const hipKeyed = idleDriveFacts(builtRigDoc, withIdleHipKey(builtMotion), clothBlock);
    const turned = idleDriveFacts(builtRigDoc, builtMotion, { ...clothBlock, rows: clothBlock.rows.map((row, i) => (i === 0 ? { ...row, settles_at: row.settles_at === null ? 0 : null } : row)) });
    say(
      `CH20_THE_IDLE_KEYS_NO_HIP_AND_EXACTLY_THE_CHAINS_NO_IDLE_KEY_DRIVES_SETTLE[${key}]`,
      truth.problems.length === 0 && hipKeyed.problems.length > 0 && turned.problems.length > 0,
      `${truth.undriven.length} of ${clothBlock.rows.length} chain(s) under no idle-keyed bone (${truth.undriven.join(', ') || 'none'}), status ${clothBlock.status}: ${truth.problems.join('; ') || 'as read'}; plants — a hip key in the idle: ${hipKeyed.problems[0] ?? 'accepted'}; the first chain's settling turned over: ${turned.problems[0] ?? 'accepted'}`,
      "Idle ownership and settling are read from actual rig and motion. A hip key and a flipped settling record must each fail the same predicate.",
    );
  }

  // Issue #502: AUTHORING's worked schedule, held on the build it names. wind's build rendered under
  // examples/wind/breeze.json through rigc render --environment, and every chain read by CLOTH_SETTLES's own
  // definition: the skirt that settles under rigc's default world settles under the schedule nowhere; the guide
  // quotes the file as tracked.
  if (key === 'cloth' && clothBlock !== undefined && clothBlock.status !== 'SKIP') {
    const breezeFile = join(input, BREEZE_FILE);
    const breezeDir = join(dir, `${key}-breeze`);
    const er = rigcRunnerAt(suiteRigc(), spawnRigc)(['render', '--candidate', join(out, 'check', 'build'), '--animation', 'idle', '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--geometry', '--environment', breezeFile, '--out', breezeDir]);
    const physics = withoutPhysics(builtRigDoc, builtMotion);
    let breezeRows: ReturnType<typeof clothRow>[] = [];
    let unread = er.status === 0 ? '' : `render exit ${er.status}: ${lastLines(er.out, 2).join(' | ')}`;
    if (unread === '' && physics !== null) {
      const set = readFrameSet(breezeDir);
      const geoPath = join(set.dir, GEOMETRY_FILE);
      const geo = readGeometry(geoPath, set.written);
      for (const c of clothChains(builtRigDoc, physics.physics)) {
        const track = boneTrackOf(geo, geoPath, set, c.tip);
        if (typeof track === 'string') {
          unread = track;
          break;
        }
        breezeRows.push(clothRow(c, track));
      }
    }
    if (unread !== '') breezeRows = [];
    const guide = readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8');
    const quoted = existsSync(breezeFile) && guide.includes('rigc render --environment');
    const stillSettling = breezeRows.filter((row) => row.settles_at !== null);
    const settledCalm = clothBlock.rows.filter((row) => row.settles_at !== null);
    // The plant: the same predicate over check.json's rows, the idle with no schedule, must refuse.
    const keepsMoving = (rows: readonly ClothLine['rows'][number][]): boolean => rows.length === clothBlock.rows.length && settledCalm.length > 0 && rows.every((row) => row.settles_at === null);
    const plantRefused = !keepsMoving(clothBlock.rows);
    say(
      `CH21_THE_GUIDES_BREEZE_KEEPS_EVERY_CHAIN_THE_DEFAULT_WORLD_LETS_SETTLE_MOVING[${key}]`,
      unread === '' && keepsMoving(breezeRows) && plantRefused && quoted,
      unread !== ''
        ? unread
        : `${settledCalm.length} of ${clothBlock.rows.length} chain(s) settle under rigc's default world (check.json); under ${BREEZE_FILE}, ${stillSettling.length} settle${stillSettling.length === 0 ? '' : ` (${stillSettling.map((row) => `${row.tip} at ${String(row.settles_at)} s`).join(', ')})`}, the least of those chains' peaks under it ${settledCalm.length === 0 ? '-' : Math.min(...breezeRows.filter((row) => settledCalm.some((c) => c.tip === row.tip)).map((row) => row.max_rig_px_per_s))} rig px/s; plant — the same predicate over check.json's rows (no schedule): ${plantRefused ? 'refused' : 'ACCEPTED'}; AUTHORING quotes the file ${quoted ? 'verbatim' : 'NOT verbatim'}`,
      "The declared synthetic breeze keeps every calm-settling chain moving under the real environment renderer. Calm rows are the named negative.",
    );
  }

  // Issue #941, the public positive control: every pair wind's check declares — its four body roots and six limb
  // joints — re-read by the stock seam render over its build, every frame of every animation, through the required
  // bar's own reader and judgement: 0 background cells on every frame, and the block PASS.
  if (key === 'standard') {
    const windLine = (readJsonFile(join(out, 'check', 'check.json'))?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined) ?? null;
    const bgDir = join(dir, `${key}-seam-required`);
    const list = (windLine?.pairs ?? []).map((p) => `${p.a}:${p.b}`).join(',');
    const br = windLine === null ? null : rigcRunnerAt(suiteRigc(), spawnRigc)(['render', '--candidate', join(out, 'check', 'build'), '--seam', list, '--fps', String(IDLE_FPS), '--max', '16', '--out', bgDir]);
    let bgRows: ReturnType<typeof readMotionSeamBackground> = [];
    let bgError = windLine === null ? 'check.json holds no SEAM_OVER_MOTION' : br?.status === 0 ? '' : `render exit ${br?.status}: ${lastLines(br?.out ?? '', 2).join(' | ')}`;
    try { if (bgError === '' && windLine !== null) bgRows = readMotionSeamBackground(bgDir, windLine.animations, IDLE_FPS, windLine.pairs); }
    catch (e) { bgError = e instanceof PartsError ? e.problems.map((p) => `${p.code} ${p.object}`).join('; ') : String(e); }
    const bgProblems: Problem[] = [];
    const block = windLine === null || bgError !== '' ? null : motionSeamRequired(windLine, bgRows, 'a requirements file', bgProblems);
    const count = (c: string): number => block === null ? 0 : block.pairs.filter((p) => p.class === c).length;
    say(
      `CH913_EVERY_DECLARED_SEAM_PAIR_HOLDS_ZERO_BACKGROUND_ON_EVERY_FRAME[${key}]`,
      block !== null && block.status === 'PASS' && bgProblems.length === 0 && count('body-root') === 1 && count('internal-joint') === 1 && count('explicit') === 0 &&
        bgRows.length === block.pairs.length * (windLine?.animations.length ?? 0) && bgRows.every((r) => r.status === 'read' && r.hits.length === 0 && r.frames === r.banded),
      bgError !== '' ? bgError : `${block?.pairs.length ?? 0} pair(s) (${count('body-root')} body-root, ${count('internal-joint')} internal-joint, ${count('explicit')} explicit) over ${windLine?.animations.join(', ')}: frames read ${JSON.stringify(bgRows.map((r) => r.frames))}, background frames ${bgRows.reduce((n, r) => n + r.hits.length, 0)}, block ${block?.status}; ${bgProblems.map((p) => p.object).join('; ') || 'no refusal'}`,
      "Stock rendered seam readings cover every declared sample pair and frame with zero background cells. The single-cell defect is exercised in CH945.",
    );
  }
}
