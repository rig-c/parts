/**
 * Check outcome, bar-contract, loop-seam, build-report, and planted-feet
 * recipe helpers extracted from selftest.ts.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD_REPORT_FILE } from '../src/check.ts';
import { IDLE_FPS } from '../src/motion.ts';
import type { counter } from './support.ts';

type FixtureCaseReporter = ReturnType<typeof counter>['say'];

export function isDriveRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function readJsonFile(path: string): Record<string, unknown> | null {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>) : null;
}

// The signed wire contract, independent of the producer's classifier and legacy reader.
export const CHECK_SKIP_REASONS = {
  gate: [],
  loop: ['no-idle', 'physics-omitted'],
  seam: ['no-parts'],
  BREATH_VISIBLE: ['no-idle', 'no-parts', 'no-eligible-region', 'no-reading'],
  BLINK_NO_HOLE: ['no-idle', 'no-parts', 'no-eye-parts', 'no-blink-track', 'no-reading'],
  CHAIN_LAG: ['no-idle', 'no-comparable-tracks'],
  TIP_OVER_ROOT: ['no-idle', 'no-parts', 'no-swing-parts', 'below-travel-floor', 'no-reading'],
  STILL_REGIONS_DARK: ['no-idle', 'no-parts', 'no-eligible-region', 'no-reading'],
  TEXTURE_STRETCH: ['no-idle', 'no-reading', 'no-meshes', 'no-visible-meshes'],
  ANIMATIONS_DO_NOT_FOLD: ['no-animation'],
  FEET_STAY_LEVEL: ['no-animation', 'no-parts', 'no-hanging-footwear', 'no-posed-footwear'],
  STRESS_OFF_CHAIN: ['no-idle', 'no-parts', 'no-handwear', 'no-readable-binding'],
  LIMB_ONE_BONE: ['no-parts', 'no-limb-segments'],
  SEAM_OVER_RANGE: ['no-parts', 'no-joint-range'],
  ART_JOINT_DISTANCE: ['undeclared', 'no-limit'],
  CUT_JOINT_MATERIAL: ['undeclared'],
  SETUP_MATCHES_PAINTING: ['undeclared', 'no-limit'],
  BOUNDARY_COLOUR_STEP: ['undeclared'],
  BEHIND_PART_SEAMS: ['undeclared', 'no-complete-threshold-reading'],
  SEAM_OVER_MOTION: ['no-parts', 'no-root-gate', 'no-animation', 'no-complete-root-reading'],
} as const satisfies Record<string, readonly string[]>;
export type CheckBarId = keyof typeof CHECK_SKIP_REASONS;

export function checkBarOutcomes(fig: Record<string, unknown> | null): Record<string, unknown> {
  return isDriveRecord(fig?.bar_outcomes) ? fig.bar_outcomes : {};
}

export function checkBarIs<Id extends CheckBarId>(fig: Record<string, unknown> | null, id: Id, wanted: 'PASS' | 'FAIL' | (typeof CHECK_SKIP_REASONS)[Id][number]): boolean {
  const outcome = wanted === 'PASS' || wanted === 'FAIL' ? { status: wanted } : { status: 'SKIP', reason: wanted };
  return JSON.stringify(checkBarOutcomes(fig)[id]) === JSON.stringify(outcome);
}

/** Compare the reported Core object and its endpoints to the take shipped by check or compose. */
export function shippedLoopSeamFaults(checkDir: string, fig: Record<string, unknown> | null, cap: number): string[] {
  const idleDir = join(checkDir, 'idle_frames');
  const frames = readJsonFile(join(idleDir, 'frames.json'));
  const sets: unknown[] = Array.isArray(frames?.sets) ? frames.sets : [];
  const [set] = sets;
  if (sets.length !== 1 || !isDriveRecord(set) || typeof set.dir !== 'string') return ['missing shipped idle set'];
  const seam = fig?.loop_seam;
  if (!isDriveRecord(seam)) return ['missing check.json loop_seam'];
  const core = readJsonFile(join(idleDir, set.dir, 'loop-seam.json'));
  const faults: string[] = [];
  if (JSON.stringify(seam) !== JSON.stringify(core)) faults.push('differs from shipped Core report');
  const expectedLastIndex =
    typeof seam.period === 'number' && Number.isFinite(seam.period) && seam.period > 0 ? Math.round(seam.period * IDLE_FPS) : -1;
  if (seam.spec !== 'rigc-loop-seam/1' || seam.status !== 'met' || seam.animation !== 'idle' || set.animation !== 'idle' ||
      seam.fps !== IDLE_FPS || seam.fps !== set.fps || typeof seam.period !== 'number' || !Number.isFinite(seam.period) || seam.period <= 0 ||
      !Number.isSafeInteger(expectedLastIndex) || set.sampled !== expectedLastIndex + 1 || set.duration !== expectedLastIndex * (1 / IDLE_FPS) ||
      JSON.stringify(seam.viewport) !== JSON.stringify(frames?.viewport)) faults.push('schema, verdict or take identity');
  const bar = seam.bar;
  if (!isDriveRecord(bar) || bar.channelDelta !== 255 || bar.pixelsAbove !== 0 || seam.cap !== cap) faults.push('declared bar or cap');
  const series: unknown[] = Array.isArray(seam.series) ? seam.series : [];
  const [row] = series;
  if (series.length !== 1 || !isDriveRecord(row) || seam.warmup !== 0 || row.warmup !== 0 ||
      seam.pixelsAbove !== 0 || row.pixelsAbove !== 0 || seam.differingPixels !== row.differingPixels ||
      seam.maxChannelDelta !== row.maxChannelDelta) faults.push('first passing warm-up or series');
  for (const [name, filename, time] of [['first', 'f0000.png', 0], ['wrap', 'loop-wrap.png', seam.period]] as const) {
    const endpoint = seam[name];
    const filenameOnDisk = join(idleDir, set.dir, filename);
    if (!isDriveRecord(endpoint) || endpoint.path !== `${set.dir}/${filename}` || endpoint.time !== time ||
        (name === 'wrap' && endpoint.encoding !== 'png') || !existsSync(filenameOnDisk) ||
        endpoint.sha256 !== createHash('sha256').update(readFileSync(filenameOnDisk)).digest('hex')) faults.push(`${name} path, time or SHA-256`);
  }
  return faults;
}

export function failedCheckBars(fig: Record<string, unknown> | null): string[] {
  return Object.entries(checkBarOutcomes(fig)).filter(([, outcome]) => isDriveRecord(outcome) && outcome.status === 'FAIL').map(([id]) => id);
}

export function checkRequirementStatuses(fig: Record<string, unknown> | null): Record<string, unknown> {
  const requirements = fig?.requirements;
  if (!isDriveRecord(requirements) || !isDriveRecord(requirements.lines)) return {};
  return Object.fromEntries(Object.entries(requirements.lines).map(([id, line]) => [id, isDriveRecord(line) ? line.status : undefined]));
}

export function checkBuildMatchesModel(reportPath: string, modelPath: string): boolean {
  const fig = readJsonFile(reportPath);
  if (!isDriveRecord(fig?.build) || typeof fig.build.model_sha256 !== 'string' || !existsSync(modelPath)) return false;
  return fig.build.model_sha256 === createHash('sha256').update(readFileSync(modelPath)).digest('hex');
}

export function buildReportForwardProblem(checkOut: string, rigDir: string): string | null {
  const reportPath = join(checkOut, BUILD_REPORT_FILE);
  if (!existsSync(reportPath)) return `BUILD_REPORT_FORWARD: ${reportPath} — file does not exist; rigc build --report ${BUILD_REPORT_FILE} is required`;
  const report = readJsonFile(reportPath);
  if (report?.spec !== 'build-report/1' || report.command !== 'build') {
    return `BUILD_REPORT_FORWARD: ${reportPath} — spec=${JSON.stringify(report?.spec)} command=${JSON.stringify(report?.command)}; spec "build-report/1" and command "build" are required`;
  }
  const gates = Array.isArray(report.gates) ? report.gates.filter(isDriveRecord) : [];
  if (gates.length !== 2 || !gates.every((g) => Array.isArray(g.passed) && g.passed.length > 0 && Array.isArray(g.failures) && g.failures.length === 0)) {
    return `BUILD_REPORT_FORWARD: ${reportPath} gates[] — ${gates.length} gate(s) (${gates.map((g) => `passed=${Array.isArray(g.passed) ? g.passed.length : 'invalid'},failures=${Array.isArray(g.failures) ? g.failures.length : 'invalid'}`).join('; ')}); 2 passing gates (compile and packed) are required`;
  }
  if (!Array.isArray(report.pack) || report.pack.length === 0) {
    return `BUILD_REPORT_FORWARD: ${reportPath} pack[] — non-empty packed page list is required`;
  }
  const reportSha = createHash('sha256').update(readFileSync(reportPath)).digest('hex');
  const runPath = join(checkOut, 'build', 'run.json');
  if (!existsSync(runPath)) return `BUILD_REPORT_FORWARD: ${runPath} — file does not exist`;
  const run = readJsonFile(runPath);
  if (run?.spec !== 'rigc-run/1' || run.command !== 'build') {
    return `BUILD_REPORT_FORWARD: ${runPath} — spec=${JSON.stringify(run?.spec)} command=${JSON.stringify(run?.command)}; spec "rigc-run/1" and command "build" are required`;
  }
  const inputs = Array.isArray(run.inputs) ? run.inputs.filter(isDriveRecord) : [];
  const rigSha = createHash('sha256').update(readFileSync(join(rigDir, 'rig.json'))).digest('hex');
  const motionSha = createHash('sha256').update(readFileSync(join(rigDir, 'motion.json'))).digest('hex');
  const rigEntry = inputs.find((entry) => entry.role === 'rig');
  const motionEntry = inputs.find((entry) => entry.role === 'motion');
  if (rigEntry?.sha256 !== rigSha || motionEntry?.sha256 !== motionSha) {
    return `BUILD_REPORT_FORWARD: ${runPath} inputs[] — rig=${String(rigEntry?.sha256)} motion=${String(motionEntry?.sha256)}; expected rig=${rigSha} motion=${motionSha}`;
  }
  const outputs = Array.isArray(run.outputs) ? run.outputs.filter(isDriveRecord) : [];
  const reportOut = outputs.find((entry) => entry.path === `../${BUILD_REPORT_FILE}`);
  if (reportOut === undefined) {
    return `BUILD_REPORT_FORWARD: ${runPath} outputs[] — lacks ../${BUILD_REPORT_FILE}; --report was not forwarded to rigc build`;
  }
  if (reportOut.sha256 !== reportSha) {
    return `BUILD_REPORT_FORWARD: ${runPath} outputs[../${BUILD_REPORT_FILE}].sha256 — ${String(reportOut.sha256)} found; ${reportSha} on disk is required`;
  }
  return null;
}

export function checkOutcomeFaults(fig: Record<string, unknown> | null): string[] {
  if (fig === null) return ['missing completed report'];
  const faults: string[] = [];
  const keys = Object.keys(fig);
  if (fig.spec !== 'rig-parts-check/1' || keys.slice(0, 3).join(',') !== 'spec,bar_outcomes,build' || keys.at(-1) !== 'PASS') faults.push('version or top-level order');
  if (!isDriveRecord(fig.build) || Object.keys(fig.build).join(',') !== 'model_sha256' || typeof fig.build.model_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(fig.build.model_sha256)) faults.push('build.model_sha256');
  const bars = checkBarOutcomes(fig);
  if (Object.keys(bars).join(',') !== Object.keys(CHECK_SKIP_REASONS).join(',')) faults.push('bar ids or order');
  for (const [id, reasons] of Object.entries(CHECK_SKIP_REASONS)) {
    const outcome = bars[id];
    if (!isDriveRecord(outcome)) { faults.push(`${id}: missing outcome`); continue; }
    const fields = Object.keys(outcome).join(',');
    const allowed: readonly string[] = reasons;
    if (outcome.status === 'SKIP' && fields === 'status,reason' && typeof outcome.reason === 'string' && allowed.includes(outcome.reason)) continue;
    if ((outcome.status === 'PASS' || outcome.status === 'FAIL') && fields === 'status') continue;
    faults.push(`${id}: ${JSON.stringify(outcome)}`);
  }
  const statuses = Object.values(checkRequirementStatuses(fig));
  if (statuses.some(status => status !== 'PASS' && status !== 'FAIL' && status !== 'NOT MEASURABLE')) faults.push('requirement status');
  const passes = failedCheckBars(fig).length === 0 && statuses.every(status => status === 'PASS');
  if (fig.PASS !== passes) faults.push('overall verdict');
  return faults;
}

export function onlyFailedCheckBar(fig: Record<string, unknown> | null, id: CheckBarId): boolean {
  return fig?.PASS === false && failedCheckBars(fig).join(',') === id &&
    Object.values(checkRequirementStatuses(fig)).every(status => status === 'PASS');
}

export function reportCheckBarPlant<Id extends CheckBarId>(
  say: FixtureCaseReporter, name: string, id: Id, failed: string, control: string, expected: 'PASS' | (typeof CHECK_SKIP_REASONS)[Id][number],
): void {
  const red = readJsonFile(failed);
  const green = readJsonFile(control);
  say(name, onlyFailedCheckBar(red, id) && checkBarIs(green, id, expected) && green?.PASS === true,
    JSON.stringify({ control: checkBarOutcomes(green)[id], failed: failedCheckBars(red) }),
    'Compare the completed reports from the existing positive control and the isolated bar defect.');
}

export function checkLegacyProjection(fig: Record<string, unknown>): Record<string, unknown> {
  const { spec: _spec, bar_outcomes: _outcomes, build: _build, ...legacy } = fig;
  return legacy;
}

/** A judgement line's status in a check.json read back, or null. */
export function lineStatus(fig: Record<string, unknown> | null, name: string): string | null {
  const l = fig?.[name];
  return typeof l === 'object' && l !== null && 'status' in l ? String((l as { status: unknown }).status) : null;
}

export function failLine(out: string, code: string): string | null {
  return out.split('\n').find((l) => l.startsWith(`  FAIL  ${code}`)) ?? null;
}

/** The public synthetic recipe CK540 builds; TY21 holds the guide's parsed payloads to these values. */
export function plantedFeetRecipeFixture(): [Record<string, unknown>, Record<string, unknown>, Record<string, unknown>] {
  return [
    {
      "bones": [
        { "name": "hip", "parent": "root", "at": [41, 4] },
        { "chain": "leg_r", "parent": "hip", "points": [[34, 6], [34, 28]], "tip": [34, 50] },
        { "chain": "leg_l", "parent": "hip", "points": [[48, 6], [48, 28]], "tip": [48, 50] },
        { "name": "foot_r", "parent": "root", "at": [34, 50] },
        { "name": "foot_l", "parent": "root", "at": [48, 50] }
      ],
      "constraints": [
        { "type": "ik", "name": "leg_r_ik", "bones": ["leg_r0", "leg_r1"], "target": "foot_r", "bendPositive": true },
        { "type": "ik", "name": "leg_l_ik", "bones": ["leg_l0", "leg_l1"], "target": "foot_l", "bendPositive": false }
      ],
      "meshes": {
        "legwear": { "contour": { "tolerance": 1, "margin": 1, "spacing": 4, "maxEdge": 4 }, "r": 4, "segments": ["leg_r", "leg_l"] }
      },
      "regions": { "shoes": "root" },
      "motion": {
        "duration": 1,
        "tracks": [{ "bone": "hip", "prop": "translatey", "amp": 0.5, "period": 1, "phase": 0, "base": 0.5 }],
        "animations_from": "dance.json"
      },
      "requirements": "feet.json"
    },
    {
      "spec": "rigc-motion/1",
      "animations": {
        "dance": {
          "duration": 4,
          "loop": true,
          "tracks": [
            { "bone": "hip", "property": "translatex", "keys": [{ "t": 0, "v": [0] }, { "t": 1, "v": [3] }, { "t": 2, "v": [0] }, { "t": 3, "v": [-3] }, { "t": 4, "v": [0] }] },
            { "bone": "hip", "property": "translatey", "keys": [{ "t": 0, "v": [0] }, { "t": 0.5, "v": [-3] }, { "t": 1, "v": [0] }, { "t": 1.5, "v": [-3] }, { "t": 2, "v": [0] }, { "t": 2.5, "v": [-3] }, { "t": 3, "v": [0] }, { "t": 3.5, "v": [-3] }, { "t": 4, "v": [0] }] }
          ]
        }
      }
    },
    {
      "spec": "spine-parts-requirements/1",
      "fps": 12,
      "requirements": [
        { "name": "RIGHT_ANKLE_STAYS", "kind": "contact", "animation": "dance", "bone": "leg_r1", "point": "tip", "target": { "stage": [34, 50] }, "within_px": 0.5 },
        { "name": "LEFT_ANKLE_STAYS", "kind": "contact", "animation": "dance", "bone": "leg_l1", "point": "tip", "target": { "stage": [48, 50] }, "within_px": 0.5 }
      ]
    }
  ];
}
