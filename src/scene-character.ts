import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { deformSliderCombinationProblem } from '@rig-c/core/rig';
import { barsNotMet, CHECK_SPEC, requirementsNotPass } from './check.ts';
import { ROOT_BONE } from './config.ts';
import { PartsError, type Problem } from './errors.ts';
import { readParts } from './parts.ts';
import { type MotionSpec } from './motion.ts';
import { type RunStampFileEntry } from './runstamp.ts';
import { type RigSpec } from './rig.ts';
import { prefixed, type SceneCharacter, isRecord, show } from './scene-input.ts';

/** Declared part exceptions read from one character build's hash-bound `check/check.json` (issue #1679). */
export interface ForwardedCharacterExceptions {
  build: string;
  not_swinging: string[];
  rises: string[];
  rests: string[];
  not_planted: string[];
}

/** What `compose` reads from one character's `build --out`. */
export interface CharacterBuild {
  id: string;
  dir: string;
  rig: RigSpec;
  motion: MotionSpec;
  /** `parts.json`'s `rig_size`, `scale_rig_per_source`, and the union of its part boxes (rig px, [x0, y0, x1, y1], x1 and y1 exclusive). */
  rigSize: [number, number];
  rigScale: number;
  artBox: [number, number, number, number];
  /** Every image the build's skin names, as `rig/images/<file>` holds it, in the order the skin names them. */
  images: Array<[string, Uint8Array]>;
  /** Build-relative paths and hashes of the JSON and image bytes consumed here. */
  files: RunStampFileEntry[];
  /** Exact parsed input texts for the opted-in pre-emission source gate. */
  repeatSource?: Array<[string, string]>;
  /** `rig/mesh_report.json` when the build holds one, so `compose` forwards contour `region_bones` to `LIMB_ONE_BONE`. */
  meshReport?: Array<Record<string, unknown>>;
  /** Prefixed part exceptions forwarded from the build's hash-bound `check/check.json` when present. */
  forwardedExceptions?: ForwardedCharacterExceptions;
  /** Whether `<build>/parts/` is present alongside `parts.json` so composed `check` can measure the manifest. */
  hasPartsDir: boolean;
  /** The bars its own check failed that were accepted (issue #203), in check's order; empty for a green build. */
  accepted: string[];
}

const BONE_KEYS = ['name', 'parent', 'length', 'rotation', 'x', 'y', 'inherit'];
const SLOT_KEYS = ['name', 'bone', 'attachment'];
const ATTACHMENT_KEYS = ['type', 'path', 'image', 'width', 'height', 'uvs', 'triangles', 'hull', 'weights', 'x', 'y', 'rotation', 'generator'];
const RIG_KEYS = ['spec', 'name', 'images', 'skeleton', 'bones', 'slots', 'skins', 'constraints', 'stops', 'invariants'];
const STOP_KEYS = ['chain', 'links', 'against', 'at', 'inward', 'outward', 'lower'];
const STOP_LOWER_KEYS = ['inward', 'outward'];
const INVARIANT_KEYS = ['idleDrivesMeshes', 'detached', 'axes', 'meshSlots', 'meshTriangles', 'deformMayFold', 'deformSliderCombinations'];
const MOTION_KEYS = ['spec', 'archetype', 'cut', 'easings', 'groups', 'animations'];
const IDLE_KEYS = ['duration', 'loop', 'note', 'tracks', 'deform'];
const TRACK_KEYS = ['bone', 'group', 'physics', 'property', 'keys'];
const KEY_KEYS = ['t', 'v', 'curve', 'ease', 'derive'];
// Only the turn producer's models, not Core's general transform vocabulary.
const DERIVE_KEYS = ['kind', 'degrees', 'depth', 'carried', 'about', 'narrowing'];
const DEFORM_KEYS = ['skin', 'slot', 'attachment', 'keys'];
const DEFORM_KEY_KEYS = ['t', 'vertices', 'transform'];
const TURN_TRANSFORM_KEYS = ['kind', 'degrees', 'depth', 'narrowing'];
export type SceneDeform = { skin?: string; slot: string; attachment: string; keys: Array<{ t: number } & Record<string, unknown>> };

/** One animation of a motion.json: the idle, or one beside it as the file `motion.animations_from` named it (issue #183). */
export type SceneAnimation = { duration: number; loop?: boolean; note?: string; tracks: MotionSpec['animations']['idle']['tracks']; deform?: SceneDeform[] };

/** Every animation a motion.json holds, the idle first, in its own order. */
export function animationsOf(motion: MotionSpec): Record<string, SceneAnimation> {
  return motion.animations as unknown as Record<string, SceneAnimation>;
}

function readJson(path: string, what: string, problems: Problem[], consumed: (bytes: Uint8Array) => void): unknown {
  if (!existsSync(path)) {
    problems.push({ code: 'SCENE_BUILD_PRESENT', object: path, detail: `no such file; ${what}` });
    return undefined;
  }
  try {
    const bytes = readFileSync(path);
    const parsed: unknown = JSON.parse(bytes.toString('utf8'));
    consumed(bytes);
    return parsed;
  } catch (err) {
    problems.push({ code: 'SCENE_BUILD_PRESENT', object: path, detail: `${(err as Error).message}; ${what}` });
    return undefined;
  }
}

export function readCharacterParts(c: SceneCharacter, problems: Problem[], consumed: (bytes: Uint8Array) => void = () => {}): unknown {
  const path = join(c.buildDir, 'parts.json');
  const parts = readJson(path, "assemble's parts.json, which holds the rig_scale and the art's place", problems, consumed);
  // Legacy scene records keep their existing checks; a declared package raster
  // goes through the same file binding reader as rig, check, sheet and propose.
  if (isRecord(parts) && 'painting_in_rig' in parts) {
    try { readParts(path); }
    catch (err) {
      if (!(err instanceof PartsError)) throw err;
      problems.push(...err.problems);
    }
  }
  return parts;
}

// Compose measures the boxes after reading the rig and motion files, so this
// stays separate from the parts and painting reads above.
export function measureCharacterParts(parts: unknown, who: string, problems: Problem[]) {
  if (parts === undefined) return null;
  const p = isRecord(parts) ? parts : {};
  const list = Array.isArray(p.parts) ? (p.parts as unknown[]).filter(isRecord) : [];
  if (typeof p.scale_rig_per_source !== 'number' || !Array.isArray(p.rig_size) || list.length === 0) {
    problems.push({ code: 'SCENE_BUILD_PRESENT', object: `${who} parts.json`, detail: 'needs scale_rig_per_source, rig_size and at least one part; assemble writes all three' });
    return null;
  }
  const rigSize: CharacterBuild['rigSize'] = [Number(p.rig_size[0]), Number(p.rig_size[1])];
  const xs = list.map((q) => Number(q.x));
  const ys = list.map((q) => Number(q.y));
  const artBox: CharacterBuild['artBox'] = [Math.min(...xs), Math.min(...ys), Math.max(...list.map((q) => Number(q.x) + Number(q.w))), Math.max(...list.map((q) => Number(q.y) + Number(q.h)))];
  return { rigSize, rigScale: p.scale_rig_per_source, artBox, list };
}

/**
 * The bars a character's `check/check.json` says failed: on a versioned
 * {@link CHECK_SPEC} report, the declared `bar_outcomes` ids whose outcome
 * status is `'FAIL'` in the report's order (issue #1373); on a report without
 * that spec, {@link barsNotMet}'s legacy figure reading.
 */
export function checkBarsFailed(ck: Readonly<Record<string, unknown>>): string[] {
  if (ck.spec === CHECK_SPEC) {
    const outcomes = isRecord(ck.bar_outcomes) ? ck.bar_outcomes : {};
    return Object.entries(outcomes)
      .filter(([, outcome]) => isRecord(outcome) && outcome.status === 'FAIL')
      .map(([id]) => id);
  }
  return barsNotMet(ck);
}

/**
 * Read one character's build, collecting every problem: the files `build`
 * writes (`SCENE_BUILD_PRESENT`), its own check green (`SCENE_BUILD_GREEN`:
 * `check/check.json` with `PASS` and `gate_spine_html_green` both true — a
 * build stopped at check has a check.json saying so), and every key of its
 * rig and motion one this module knows (`SCENE_BUILD_FIELD_KNOWN`).
 *
 * `accept` (issue #203) is `compose --accept`, joined with the character's own
 * `accept`: a check that is not green is taken when every bar it failed is
 * named in that join, its gate green and every declared requirement PASS;
 * otherwise it is `SCENE_BUILD_GREEN`, naming the bars not accepted. When the
 * report declares `spec: "rig-parts-check/1"`, the failing bars are read from
 * `bar_outcomes` ({@link checkBarsFailed}, issue #1373); without that spec,
 * from {@link barsNotMet}. Without an accept list the refusal reads as it
 * always did.
 */
export function readCharacterBuild(c: SceneCharacter, problems: Problem[], accept: readonly string[] = [], checkBuild = true): CharacterBuild | null {
  const before = problems.length;
  const dir = c.buildDir;
  const who = `character "${c.id}" (${c.build})`;
  const files: RunStampFileEntry[] = [];
  const repeatSource: Array<[string, string]> = [];
  const repeating = c.idle_repeats !== undefined;
  const consumed = (path: string, bytes: Uint8Array): void => {
    files.push({ path, sha256: createHash('sha256').update(bytes).digest('hex') });
    if (repeating && (path === 'rig/rig.json' || path === 'rig/motion.json')) {
      const text = Buffer.from(bytes).toString('utf8');
      if (!Buffer.from(text).equals(bytes)) problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${path}`, detail: 'is not UTF-8; the source gate must read the exact input bytes' });
      repeatSource.push([path.slice('rig/'.length), text]);
    }
  };
  const json = (path: string, what: string): unknown => readJson(join(dir, path), what, problems, bytes => consumed(path, bytes));
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    const required = checkBuild ? 'the --out of a green `rig-parts build`' : 'a directory holding parts.json and rig/';
    problems.push({ code: 'SCENE_BUILD_PRESENT', object: who, detail: `${dir} is not a directory; ${required} is required` });
    return null;
  }
  const check = checkBuild ? json('check/check.json', "the build's own check; a build that ran its check writes it") : undefined;
  const joined = new Set([...accept, ...c.accept]);
  let accepted: string[] = [];
  let forwardedExceptions: ForwardedCharacterExceptions | undefined;
  if (check !== undefined) {
    const ck = isRecord(check) ? check : {};
    const stringList = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : [];
    const tipObj = isRecord(ck.TIP_OVER_ROOT) ? ck.TIP_OVER_ROOT : {};
    const breathObj = isRecord(ck.BREATH_VISIBLE) ? ck.BREATH_VISIBLE : {};
    const stillObj = isRecord(ck.STILL_REGIONS_DARK) ? ck.STILL_REGIONS_DARK : {};
    const stillFeetObj = isRecord(stillObj.feet) ? stillObj.feet : {};
    const notSwinging = stringList(tipObj.declared_not_swinging).map(n => prefixed(c.id, n));
    const rises = stringList(tipObj.declared_rises).map(n => prefixed(c.id, n));
    const rests = stringList(tipObj.declared_rests).map(n => prefixed(c.id, n));
    const notPlanted = [...new Set([...stringList(breathObj.declared_not_planted), ...stringList(stillFeetObj.declared_not_planted)])].map(n => prefixed(c.id, n));
    if (notSwinging.length > 0 || rises.length > 0 || rests.length > 0 || notPlanted.length > 0) {
      forwardedExceptions = {
        build: c.build,
        not_swinging: notSwinging,
        rises,
        rests,
        not_planted: notPlanted,
      };
    }
    if ((ck.PASS !== true || ck.gate_spine_html_green !== true) && joined.size > 0) {
      const failed = checkBarsFailed(ck);
      // A versioned report can omit the gate row or contradict the gate flag.
      if (ck.gate_spine_html_green !== true && !failed.includes('gate')) failed.unshift('gate');
      const reqs = requirementsNotPass(ck);
      const not = failed.filter((b) => b === 'gate' || !joined.has(b));
      if (not.length === 0 && reqs.length === 0 && failed.length > 0) accepted = failed;
      else {
        const why = [
          ...(not.length === 0 ? [] : [`${not.join(', ')} ${not.length === 1 ? 'is' : 'are'} not accepted${not.includes('gate') ? ' (the gate never is)' : ''}`]),
          ...(reqs.length === 0 ? [] : [`declared requirement(s) ${reqs.map((r) => `"${r}"`).join(', ')} not PASS, which no accept list takes`]),
          ...(failed.length === 0 && reqs.length === 0 ? ['it names no failing bar, so there is nothing an accept list could name'] : []),
        ];
        problems.push({
          code: 'SCENE_BUILD_GREEN',
          object: who,
          detail: `check/check.json says PASS ${show(ck.PASS)}, gate_spine_html_green ${show(ck.gate_spine_html_green)}, the bar(s) not met ${failed.length === 0 ? 'none' : failed.join(', ')}; accepted ${[...joined].join(', ')}, and ${why.join('; ')} — a build whose own check fails only accepted bars is required`,
        });
      }
    } else if (ck.PASS !== true || ck.gate_spine_html_green !== true) {
      problems.push({
        code: 'SCENE_BUILD_GREEN',
        object: who,
        detail: `check/check.json says PASS ${show(ck.PASS)}, gate_spine_html_green ${show(ck.gate_spine_html_green)}; a build whose own check is green on both is required — compose binds finished characters, it does not finish them`,
      });
    }
  }
  const parts = readCharacterParts(c, problems, bytes => consumed('parts.json', bytes));
  const rigRaw = json('rig/rig.json', "the rig stage's rig.json");
  const motionRaw = json('rig/motion.json', "the rig stage's motion.json");
  let meshReport: Array<Record<string, unknown>> | undefined;
  if (existsSync(join(dir, 'rig', 'mesh_report.json'))) {
    const rawReport = json('rig/mesh_report.json', "the rig stage's mesh_report.json");
    if (rawReport !== undefined) {
      if (!Array.isArray(rawReport) || rawReport.some(row => !isRecord(row) || typeof row.part !== 'string')) {
        problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} rig/mesh_report.json`, detail: `is ${show(rawReport)}; an array of mesh report rows with string "part" is required` });
      } else meshReport = rawReport;
    }
  }
  const hasPartsDir = existsSync(join(dir, 'parts')) && statSync(join(dir, 'parts')).isDirectory();
  const unknown = (where: string, obj: unknown, keys: readonly string[]): void => {
    if (!isRecord(obj)) {
      problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}`, detail: `is ${show(obj)}; an object is required` });
      return;
    }
    for (const k of Object.keys(obj)) {
      if (!keys.includes(k)) problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.${k}`, detail: `is a key compose does not know how to prefix or place (it knows ${keys.join(', ')}); what build writes is composed, and a key nobody prefixes could name a bone of the wrong character` });
    }
  };
  const measured = measureCharacterParts(parts, who, problems);
  if (measured !== null && check !== undefined && isRecord(check) && isRecord(check.TIP_OVER_ROOT) &&
      check.TIP_OVER_ROOT.status === 'SKIP' && check.TIP_OVER_ROOT.declared_not_swinging === undefined &&
      typeof check.TIP_OVER_ROOT.reason === 'string') {
    const tipSkipReason = check.TIP_OVER_ROOT.reason;
    const legacyNotSwinging = measured.list
      .map((q) => (typeof q.name === 'string' ? q.name : ''))
      .filter((name) => name !== '' && tipSkipReason.includes(`${name}: declared not swinging by `))
      .map((name) => prefixed(c.id, name));
    if (legacyNotSwinging.length > 0) {
      forwardedExceptions = {
        build: c.build,
        not_swinging: legacyNotSwinging,
        rises: forwardedExceptions?.rises ?? [],
        rests: forwardedExceptions?.rests ?? [],
        not_planted: forwardedExceptions?.not_planted ?? [],
      };
    }
  }
  const images: Array<[string, Uint8Array]> = [];
  if (rigRaw !== undefined) {
    unknown('rig.json', rigRaw, RIG_KEYS);
    const r = rigRaw as Record<string, unknown>;
    if (isRecord(r)) {
      const bones = Array.isArray(r.bones) ? r.bones : [];
      bones.forEach((b, i) => unknown(`rig.json bones[${i}]`, b, BONE_KEYS));
      const root = bones[0] as Record<string, unknown> | undefined;
      if (root === undefined || root.name !== ROOT_BONE || root.x !== 0 || root.y !== 0 || Object.keys(root).length !== 3) {
        problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} rig.json bones[0]`, detail: `is ${show(root)}; {"name": "${ROOT_BONE}", "x": 0, "y": 0}, as the rig stage writes it, is required — the composed root is shared, so a character's root must carry no transform of its own` });
      }
      (Array.isArray(r.slots) ? r.slots : []).forEach((s, i) => unknown(`rig.json slots[${i}]`, s, SLOT_KEYS));
      if ('stops' in r) {
        if (!Array.isArray(r.stops)) {
          problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} rig.json stops`, detail: `is ${show(r.stops)}; an array of stop entries is required` });
        } else {
          r.stops.forEach((st, i) => {
            const where = `rig.json stops[${i}]`;
            unknown(where, st, STOP_KEYS);
            if (!isRecord(st)) return;
            if (typeof st.chain !== 'string' || st.chain === '') {
              problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.chain`, detail: `is ${show(st.chain)}; a non-empty chain name is required` });
            }
            if (!(Array.isArray(st.links) && st.links.length > 0 && st.links.every((l) => typeof l === 'string' && l !== ''))) {
              problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.links`, detail: `is ${show(st.links)}; a non-empty list of bone names is required` });
            }
            if (!('against' in st)) {
              problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.against`, detail: 'is absent; a bone name is required' });
            }
            if (!(Array.isArray(st.at) && st.at.length === 2 && st.at.every((n) => typeof n === 'number' && Number.isFinite(n)))) {
              problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.at`, detail: `is ${show(st.at)}; [x, y], two finite numbers in against's local frame, is required` });
            }
            const checkBounds = (bWhere: string, bObj: Record<string, unknown>): void => {
              const inOk = typeof bObj.inward === 'number' && Number.isFinite(bObj.inward);
              const outOk = typeof bObj.outward === 'number' && Number.isFinite(bObj.outward);
              if (!inOk) problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${bWhere}.inward`, detail: `is ${show(bObj.inward)}; a finite number of degrees is required` });
              if (!outOk) problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${bWhere}.outward`, detail: `is ${show(bObj.outward)}; a finite number of degrees is required` });
              if (inOk && outOk && (bObj.inward as number) > (bObj.outward as number)) {
                problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${bWhere}.inward`, detail: `is ${String(bObj.inward)}, above outward ${String(bObj.outward)}; inward <= outward is required` });
              }
            };
            checkBounds(where, st);
            if ('lower' in st) {
              unknown(`${where}.lower`, st.lower, STOP_LOWER_KEYS);
              if (isRecord(st.lower)) checkBounds(`${where}.lower`, st.lower);
              if (Array.isArray(st.links) && st.links.length === 1) {
                problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.lower`, detail: `is ${show(st.lower)} on a 1-link stop; lower holds the links below the first, so leave lower out when links has 1 bone` });
              }
            } else if (Array.isArray(st.links) && st.links.length > 1) {
              problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.lower`, detail: `is absent and required when the stop holds ${st.links.length} links (more than 1); state lower: { inward, outward } for the links below the first` });
            }
          });
        }
      }
      if (isRecord(r.invariants)) {
        unknown('rig.json invariants', r.invariants, INVARIANT_KEYS);
        for (const key of ['meshSlots', 'meshTriangles']) if (key in r.invariants && !(typeof r.invariants[key] === 'number' && Number.isSafeInteger(r.invariants[key]) && r.invariants[key] >= 0)) {
          problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} rig.json invariants.${key}`, detail: `is ${show(r.invariants[key])}; a non-negative integer mesh budget is required` });
        }
        if ('deformMayFold' in r.invariants) {
          if (!Array.isArray(r.invariants.deformMayFold)) unknown('rig.json invariants.deformMayFold', r.invariants.deformMayFold, []);
          else r.invariants.deformMayFold.forEach((entry, i) => unknown(`rig.json invariants.deformMayFold[${i}]`, entry, ['slot', 'why']));
        }
        const combinationProblem = deformSliderCombinationProblem(r.invariants.deformSliderCombinations, 'rig.json invariants.deformSliderCombinations');
        if (combinationProblem !== undefined) {
          problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: who, detail: combinationProblem });
        }
      }
      const skins = isRecord(r.skins) ? r.skins : {};
      unknown('rig.json skins', skins, ['default']);
      const seen = new Set<string>();
      for (const [slot, atts] of Object.entries(isRecord(skins.default) ? skins.default : {})) {
        for (const [name, att] of Object.entries(isRecord(atts) ? atts : {})) {
          unknown(`rig.json skins.default.${slot}.${name}`, att, ATTACHMENT_KEYS);
          const at = `rig.json skins.default.${slot}.${name}`;
          let depthImage: unknown;
          if (isRecord(att) && 'generator' in att) {
            const g = att.generator;
            unknown(`${at}.generator`, g, ['kind', 'cols', 'rows', 'depth']);
            const shape = (field: string, detail: string): void => { problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${at}.generator.${field}`, detail }); };
            if (isRecord(g)) {
              if (g.kind !== 'grid') shape('kind', `is ${show(g.kind)}; only the rig producer's depth grid is supported`);
              for (const key of ['cols', 'rows']) if (!(typeof g[key] === 'number' && Number.isSafeInteger(g[key]) && g[key] >= 2)) shape(key, `is ${show(g[key])}; an integer grid count of at least two is required`);
              unknown(`${at}.generator.depth`, g.depth, ['image', 'near', 'zScale']);
              if (isRecord(g.depth)) {
                depthImage = g.depth.image;
                if (typeof depthImage !== 'string' || depthImage === '') shape('depth.image', `is ${show(depthImage)}; a depth PNG name is required`);
                if (g.depth.near !== 'white' && g.depth.near !== 'black') shape('depth.near', `is ${show(g.depth.near)}; white or black is required`);
                if (!(typeof g.depth.zScale === 'number' && Number.isFinite(g.depth.zScale) && g.depth.zScale > 0)) shape('depth.zScale', `is ${show(g.depth.zScale)}; a positive finite depth scale is required`);
              }
            }
          }
          for (const file of [isRecord(att) ? att.image : undefined, depthImage]) {
            if (typeof file !== 'string' || seen.has(file)) continue;
            seen.add(file);
            const png = join(dir, 'rig', 'images', file);
            if (!existsSync(png)) problems.push({ code: 'SCENE_BUILD_PRESENT', object: `${who} skins.default.${slot}.${name}`, detail: `names the image "${file}", and ${png} does not exist` });
            else {
              const bytes = new Uint8Array(readFileSync(png));
              images.push([file, bytes]);
              consumed(`rig/images/${file}`, bytes);
            }
          }
        }
      }
    }
  }
  if (motionRaw !== undefined) {
    unknown('motion.json', motionRaw, MOTION_KEYS);
    const m = motionRaw as Record<string, unknown>;
    if (isRecord(m)) {
      const anims = isRecord(m.animations) ? m.animations : {};
      // Every animation beside the idle (motion.animations_from, issue #183) is read with the idle's own key lists,
      // so each name it carries is one compose prefixes; its loop is the file's, not the rig stage's.
      for (const [n, a] of Object.entries(anims)) {
        if (n === 'idle') continue;
        unknown(`motion.json animations.${n}`, a, IDLE_KEYS);
        const tracks = isRecord(a) && Array.isArray(a.tracks) ? a.tracks : [];
        tracks.forEach((t, i) => {
          unknown(`motion.json animations.${n}.tracks[${i}]`, t, TRACK_KEYS);
          const keys = isRecord(t) && Array.isArray(t.keys) ? t.keys : [];
          keys.forEach((k, j) => unknown(`motion.json animations.${n}.tracks[${i}].keys[${j}]`, k, KEY_KEYS));
        });
      }
      if (isRecord(anims.idle)) {
        unknown('motion.json animations.idle', anims.idle, IDLE_KEYS);
        if (anims.idle.loop !== true && !repeating) problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} motion.json animations.idle.loop`, detail: `is ${show(anims.idle.loop)}; the rig stage writes true` });
        const tracks = Array.isArray(anims.idle.tracks) ? anims.idle.tracks : [];
        tracks.forEach((t, i) => {
          unknown(`motion.json animations.idle.tracks[${i}]`, t, repeating ? [...TRACK_KEYS, 'lag', 'stagger'] : TRACK_KEYS);
          const keys = isRecord(t) && Array.isArray(t.keys) ? t.keys : [];
          keys.forEach((k, j) => unknown(`motion.json animations.idle.tracks[${i}].keys[${j}]`, k, KEY_KEYS));
        });
      } else problems.push({ code: 'SCENE_BUILD_PRESENT', object: `${who} motion.json animations.idle`, detail: 'is absent; the rig stage writes one idle, which the scene holds every character\'s tracks in' });
    }
  }
  if (isRecord(motionRaw) && isRecord(motionRaw.animations)) {
    const shape = (where: string, detail: string): void => { problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}`, detail }); };
    const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const turn = (v: unknown, at: string, model: 'derive' | 'transform'): void => {
      unknown(at, v, model === 'derive' ? DERIVE_KEYS : TURN_TRANSFORM_KEYS);
      if (!isRecord(v)) return;
      if (v.kind !== 'yaw' && v.kind !== 'pitch') shape(`${at}.kind`, `is ${show(v.kind)}; the turn producer's yaw or pitch is required`);
      if (!finite(v.degrees)) shape(`${at}.degrees`, `is ${show(v.degrees)}; finite degrees are required`);
      if (model === 'derive') {
        if (!finite(v.depth) && !(isRecord(v.depth) && Object.values(v.depth).every(finite))) shape(`${at}.depth`, `is ${show(v.depth)}; a finite depth or a map of bone to finite depth is required`);
        for (const k of ['carried', 'about']) if (k in v && !finite(v[k])) shape(`${at}.${k}`, `is ${show(v[k])}; a finite length is required`);
      } else if (v.depth !== true) shape(`${at}.depth`, `is ${show(v.depth)}; the turn producer's depth: true is required`);
      if ('narrowing' in v && typeof v.narrowing !== 'boolean') shape(`${at}.narrowing`, `is ${show(v.narrowing)}; a boolean is required`);
    };
    for (const [name, anim] of Object.entries(motionRaw.animations)) {
      if (!isRecord(anim)) continue;
      const at = `motion.json animations.${name}`;
      for (const [i, tr] of (Array.isArray(anim.tracks) ? anim.tracks : []).entries()) {
        if (!isRecord(tr) || !Array.isArray(tr.keys)) continue;
        for (const [j, key] of tr.keys.entries()) if (isRecord(key) && 'derive' in key) {
          const where = `${at}.tracks[${i}].keys[${j}]`;
          turn(key.derive, `${where}.derive`, 'derive');
          if ('v' in key) shape(where, 'carries both v and derive; one source of values is required');
        }
      }
      if (!('deform' in anim)) continue;
      if (!Array.isArray(anim.deform)) { shape(`${at}.deform`, `is ${show(anim.deform)}; a list of turn deform timelines is required`); continue; }
      for (const [i, deform] of anim.deform.entries()) {
        const where = `${at}.deform[${i}]`;
        unknown(where, deform, DEFORM_KEYS);
        if (!isRecord(deform)) continue;
        for (const k of ['slot', 'attachment']) if (typeof deform[k] !== 'string' || deform[k] === '') shape(`${where}.${k}`, `is ${show(deform[k])}; a non-empty name is required`);
        if (!Array.isArray(deform.keys)) { shape(`${where}.keys`, `is ${show(deform.keys)}; a list of turn deform keys is required`); continue; }
        for (const [j, key] of deform.keys.entries()) {
          const keyAt = `${where}.keys[${j}]`;
          unknown(keyAt, key, repeating && name === 'idle' ? [...DEFORM_KEY_KEYS, 'ease', 'curve'] : DEFORM_KEY_KEYS);
          if (!isRecord(key)) continue;
          if (!finite(key.t)) shape(`${keyAt}.t`, `is ${show(key.t)}; a finite time is required`);
          if ('vertices' in key && !(Array.isArray(key.vertices) && key.vertices.every(finite))) shape(`${keyAt}.vertices`, `is ${show(key.vertices)}; finite offset pairs are required`);
          if ('transform' in key) turn(key.transform, `${keyAt}.transform`, 'transform');
          if ('vertices' in key && 'transform' in key) shape(keyAt, 'carries both vertices and transform; one source of offsets is required');
        }
      }
    }
  }
  if (problems.length > before || measured === null) return null;
  const { rigSize, rigScale, artBox } = measured;
  files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return {
    id: c.id, dir, rig: rigRaw as RigSpec, motion: motionRaw as MotionSpec, rigSize, rigScale, artBox, images, files, hasPartsDir, accepted,
    ...(meshReport === undefined ? {} : { meshReport }),
    ...(forwardedExceptions === undefined ? {} : { forwardedExceptions }),
    ...(repeating ? { repeatSource } : {}),
  };
}
