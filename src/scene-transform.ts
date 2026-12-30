import { type RigStop } from '@rig-c/core/rig';
import { cropToSpineY } from './coords.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { OFFSET_PLACES, type RigSpec } from './rig.ts';
import { pyRound } from './round.ts';
import { FORCE_PHYSICS_TRACK_PROPERTIES, UNSCALED_PHYSICS_TRACK_PROPERTIES } from './sceneclips.ts';
import { type SceneCharacter, type SceneFile, loadScene, isRecord, show } from './scene-input.ts';
import { type CharacterBuild, animationsOf, readCharacterParts, measureCharacterParts } from './scene-character.ts';

/**
 * The translation, in Spine's axes, that carries a character's first-level
 * bones from its own stage to the canvas: its stage's top-left corner
 * (`skeleton.x`, `skeleton.y + height`) is placed at canvas px `offset`,
 * whose Spine point is (`canvas.x + offset[0]`, `cropToSpineY(offset[1], H)`).
 * Zero for a character at (0, 0) on a canvas of its own stage's size.
 */
export function rootShift(stage: RigSpec['skeleton'], scene: RigSpec['skeleton'], offset: readonly [number, number], scale = 1): [number, number] {
  // At scale 1 the expressions are the ones this function always computed (1 * v is v in float64, but the code says so).
  if (scale === 1) {
    const dx = scene.x + offset[0] - stage.x;
    const dy = scene.y + cropToSpineY(offset[1], scene.height) - (stage.y + cropToSpineY(0, stage.height));
    return [dx, dy];
  }
  // A point p of the character's root frame lands at scale * p + shift, so its stage corner c lands at scale * c +
  // shift, which must be the canvas point of offset: shift = corner on the canvas - scale * c.
  const dx = scene.x + offset[0] - scale * stage.x;
  const dy = scene.y + cropToSpineY(offset[1], scene.height) - scale * (stage.y + cropToSpineY(0, stage.height));
  return [dx, dy];
}

// ---------------------------------------------------------------------------
// a character's scale (issue #197)
// ---------------------------------------------------------------------------

/**
 * Spine's own defaults for the two scaled fields whose default is not 0 —
 * `SkeletonJson.js` (spine-core 4.3), `getValue(constraintMap, "limit", 5000)`
 * on a physics constraint, `getValue(toEntry, "max", 1)` on a transform
 * constraint's `to` entry, and `getValue(constraintMap, "scale", 1)` on a
 * slider. An absent field loads as the default times the loader's scale (or
 * over it), so a scaled character writes that product: leaving the key out
 * would load the unscaled default.
 */
export const SPINE_PHYSICS_LIMIT_DEFAULT = 5000;
export const SPINE_TRANSFORM_TO_MAX_DEFAULT = 1;
export const SPINE_SLIDER_SCALE_DEFAULT = 1;

/** A bone track's properties whose values are lengths (`readTimeline1/2(..., scale)` in `SkeletonJson.js`), and the ones that are not. */
export const SCALED_TRACK_PROPERTIES: readonly string[] = ['translate', 'translatex', 'translatey'];
export const UNSCALED_TRACK_PROPERTIES: readonly string[] = ['rotate', 'scale', 'scalex', 'scaley', 'shear', 'shearx', 'sheary', 'inherit'];

/*
 * A physics track's properties (`SkeletonJson.js:1063-1094`): the six rate/ratio/event
 * timelines Spine loads with `scale = 1` and steps independently of `referenceScale`
 * (bone `length` is already scaled by `characters[].scale` at {@link composeScene}),
 * and the two force timelines (`wind`, `gravity`) whose values Spine multiplies by
 * `referenceScale` in translation (`wind * f`, `gravity * f`) and by `length / referenceScale`
 * in rotation (`(ax * sn + ay * c) * (l / f)`), so a nonzero keyed force on a scaled
 * character cannot be reproduced by a single timeline value when the constraint drives
 * both or when `referenceScale` is shared across characters (issue #1485; see {@link physicsForce}).
 */
/** The two properties a transform constraint or a slider reads or drives in length (`propertyScale` in `SkeletonJson.js`). */
function lengthProperty(name: string): boolean {
  return name === 'x' || name === 'y';
}

/** A value scaled by `s`, at the places the rig stage writes an offset to; `s` 1 leaves the number as written. */
export function scaledBy(v: number, s: number): number {
  if (s === 1) return v;
  const r = pyRound(v * s, OFFSET_PLACES);
  return r === 0 ? 0 : r;
}

/** One character's placed part bounds in canvas pixels, with y down. */
export interface ScenePlacement {
  id: string;
  /** [x0, y0, x1, y1], with x1 and y1 exclusive. */
  bounds: [number, number, number, number];
  overflow: boolean;
  clip: 'unused' | 'empty' | 'ok';
}

type CalculatedPlacement = Pick<ScenePlacement, 'bounds' | 'overflow'> & (
  | { clip: 'nonfinite'; problem: Problem }
  | { clip: 'unused' }
  | { clip: 'empty' }
  | { clip: 'ok'; clippedBounds: ScenePlacement['bounds'] }
);

export function describePlacement(c: SceneCharacter, [x0, y0, x1, y1]: CharacterBuild['artBox'], bounds: ScenePlacement['bounds']): string {
  const s = c.scale;
  return `its parts' boxes (rig px [${x0}, ${y0}, ${x1}, ${y1}]) at offset [${c.offset.join(', ')}]${s === 1 ? '' : ` and scale ${s}`} cover canvas px [${bounds.join(', ')}]`;
}

export function calculatePlacement(c: SceneCharacter, i: number, artBox: CharacterBuild['artBox'], canvas: SceneFile['canvas']): CalculatedPlacement {
  const [x0, y0, x1, y1] = artBox;
  const s = c.scale;
  const bounds: ScenePlacement['bounds'] = [scaledBy(x0, s) + c.offset[0], scaledBy(y0, s) + c.offset[1], scaledBy(x1, s) + c.offset[0], scaledBy(y1, s) + c.offset[1]];
  const overflow = bounds[0] < 0 || bounds[1] < 0 || bounds[2] > canvas.width || bounds[3] > canvas.height;
  if (!bounds.every(Number.isFinite)) {
    return { bounds, overflow, clip: 'nonfinite', problem: {
      code: 'SCENE_CHARACTER_CLIP_BOUNDS',
      object: `scene.characters[${i}] "${c.id}"`,
      detail: `${describePlacement(c, artBox, bounds)}; canvas_clip requires four finite bounds`,
    } };
  }
  if (!overflow) return { bounds, overflow, clip: 'unused' };
  const left = Math.max(0, bounds[0]);
  const top = Math.max(0, bounds[1]);
  const right = Math.min(canvas.width, bounds[2]);
  const bottom = Math.min(canvas.height, bounds[3]);
  if (left >= right || top >= bottom) return { bounds, overflow, clip: 'empty' };
  return { bounds, overflow, clip: 'ok', clippedBounds: [left, top, right, bottom] };
}

/** Read a scene and its assembled character parts for placement preflight. */
export function queryScenePlacement(scenePath: string): ScenePlacement[] {
  const scene = loadScene(scenePath);
  const problems: Problem[] = [];
  const artBoxes = scene.characters.map(c => {
    const before = problems.length;
    const parts = readCharacterParts(c, problems);
    const measured = measureCharacterParts(parts, `character "${c.id}" (${c.build})`, problems);
    return problems.length === before ? measured?.artBox : undefined;
  });
  const rows: ScenePlacement[] = [];
  scene.characters.forEach((c, i) => {
    const artBox = artBoxes[i];
    if (artBox === undefined) return;
    const placement = calculatePlacement(c, i, artBox, scene.canvas);
    if (placement.clip === 'nonfinite') problems.push(placement.problem);
    else rows.push({ id: c.id, bounds: placement.bounds, overflow: placement.overflow, clip: placement.clip });
  });
  refuseIfAny(problems);
  return rows;
}

/** A nonzero `wind` or `gravity` on a physics constraint: Spine multiplies it by the skeleton-wide `referenceScale` (translation) and by bone length over it (rotation), so no per-constraint value reproduces a scaled character. */
function physicsForce(con: Record<string, unknown>): string[] {
  return ['wind', 'gravity'].filter((k) => typeof con[k] === 'number' && con[k] !== 0);
}

/**
 * Why a character at `scale` other than 1 cannot be written exactly, each a
 * `SCENE_SCALE_EXACT` problem: a track whose property this module does not
 * know to be a length or not, a key whose `v` is neither a list of numbers
 * nor a map of them, a physics constraint carrying a wind or a gravity
 * (see {@link physicsForce}), and a physics track keying `wind` or `gravity`
 * with a nonzero key or curve value (issue #1485). Nothing when `scale` is 1.
 */
export function scaleProblems(c: SceneCharacter, b: CharacterBuild): Problem[] {
  if (c.scale === 1) return [];
  const out: Problem[] = [];
  const who = `character "${c.id}" at scale ${c.scale}`;
  for (const [an, anim] of Object.entries(animationsOf(b.motion))) {
    anim.tracks.forEach((t, k) => {
      const where = `${who} motion.json animations.${an}.tracks[${k}]`;
      const tr = t as unknown as Record<string, unknown>;
      const prop = String(t.property);
      const isPhysics = 'physics' in tr;
      if (isPhysics) {
        if (!UNSCALED_PHYSICS_TRACK_PROPERTIES.includes(prop) && !FORCE_PHYSICS_TRACK_PROPERTIES.includes(prop)) {
          out.push({ code: 'SCENE_SCALE_EXACT', object: `${where}.property`, detail: `is ${show(t.property)}, which compose does not know to be a scale-free physics timeline or a force; it leaves ${UNSCALED_PHYSICS_TRACK_PROPERTIES.join(', ')} and refuses nonzero ${FORCE_PHYSICS_TRACK_PROPERTIES.join(', ')} — compose this character at scale 1, or rebuild it at another assemble.rig_scale` });
          return;
        }
        if (FORCE_PHYSICS_TRACK_PROPERTIES.includes(prop)) {
          const nonzero = (t.keys as unknown as Array<Record<string, unknown>>).some((key) => {
            const v = key.v;
            const hasNonzero = (xs: unknown): boolean => Array.isArray(xs) && xs.some((n) => typeof n === 'number' && n !== 0);
            const curveNonzero = Array.isArray(key.curve) && (key.curve as unknown[]).some((n, i) => i % 2 === 1 && typeof n === 'number' && n !== 0);
            return hasNonzero(v) || (isRecord(v) && Object.values(v).some(hasNonzero)) || curveNonzero;
          });
          if (nonzero) {
            out.push({
              code: 'SCENE_SCALE_EXACT',
              object: `${where} (physics "${String(tr.physics)}" ${prop})`,
              detail: `keys ${prop} with a nonzero value; Spine applies ${prop} times the skeleton's referenceScale to the bone's position and times its length over referenceScale to its rotation, and the composed skeleton has one referenceScale for every character, so no value written here draws the character at ${c.scale} — compose it at scale 1, or rebuild it at another assemble.rig_scale`,
            });
          }
        }
        return;
      }
      if (!SCALED_TRACK_PROPERTIES.includes(prop) && !UNSCALED_TRACK_PROPERTIES.includes(prop)) {
        out.push({ code: 'SCENE_SCALE_EXACT', object: `${where}.property`, detail: `is ${show(t.property)}, which compose does not know to be a length or not; it scales ${SCALED_TRACK_PROPERTIES.join(', ')} and leaves ${UNSCALED_TRACK_PROPERTIES.join(', ')} — compose this character at scale 1, or rebuild it at another assemble.rig_scale` });
        return;
      }
      if (!SCALED_TRACK_PROPERTIES.includes(prop)) return;
      (t.keys as unknown as Array<Record<string, unknown>>).forEach((key, j) => {
        const v = key.v;
        const numbers = (x: unknown): boolean => Array.isArray(x) && x.every((n) => typeof n === 'number');
        if (!isRecord(key.derive) && !numbers(v) && !(isRecord(v) && Object.values(v).every(numbers))) {
          out.push({ code: 'SCENE_SCALE_EXACT', object: `${where}.keys[${j}].v`, detail: `is ${show(v)}; a ${prop} key's value is a length, which compose scales in a list of numbers or a map of member to list, and this is neither` });
        }
      });
    });
  }
  for (const [slot, atts] of Object.entries(b.rig.skins.default)) for (const [name, att] of Object.entries(atts)) {
    if ('generator' in att) out.push({ code: 'SCENE_SCALE_EXACT', object: `${who} rig.json skins.default.${slot}.${name}.generator`, detail: 'is an image-sized depth grid; scaling its bone offsets and zScale does not scale its generated bind geometry — compose it at scale 1, or rebuild it at another assemble.rig_scale' });
  }
  (b.rig.constraints ?? []).forEach((con, k) => {
    const forces = con.type === 'physics' ? physicsForce(con as Record<string, unknown>) : [];
    if (forces.length > 0) {
      out.push({
        code: 'SCENE_SCALE_EXACT',
        object: `${who} rig.json constraints[${k}] (physics "${String(con.name)}")`,
        detail: `declares ${forces.map((f) => `${f} ${String((con as Record<string, unknown>)[f])}`).join(' and ')}; Spine applies it times the skeleton's referenceScale to the bone's position and times its length over referenceScale to its rotation, and the composed skeleton has one referenceScale for every character, so no value written here draws the character at ${c.scale} — compose it at scale 1, or rebuild it at another assemble.rig_scale`,
      });
    }
  });
  return out;
}

/**
 * A constraint of a character at scale `s`, its every length scaled as
 * Spine's own loader scales a skeleton (`SkeletonJson.readSkeletonData`, the
 * `* scale` sites): an ik's `softness`; a transform's `x`, `y`, and in its
 * `properties` a length `from`'s `offset`, a length `to`'s `offset` and
 * `max`, and each `to`'s `scale` by the to-unit over the from-unit; a path's
 * `position` under `positionMode` Fixed and its `spacing` under `spacingMode`
 * Length (the default) or Fixed; a physics `limit`; a slider driven by a
 * bone's `x` or `y`: its `from` scaled and its `scale` divided. An absent
 * field whose Spine default is not 0 is written as that default scaled. Every
 * other field — mixes, degrees, ratios, physics rates — is not a length and
 * is copied. `s` 1 returns `con` as given.
 */
export function scaledConstraint(con: Record<string, unknown>, s: number): Record<string, unknown> {
  if (s === 1) return con;
  const out: Record<string, unknown> = { ...con };
  const len = (k: string): void => {
    if (typeof out[k] === 'number') out[k] = scaledBy(out[k] as number, s);
  };
  const lower = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback).toLowerCase();
  switch (con.type) {
    case 'ik':
      len('softness');
      break;
    case 'transform': {
      len('x');
      len('y');
      if (isRecord(con.properties)) {
        const props: Record<string, unknown> = {};
        for (const [from, entry] of Object.entries(con.properties)) {
          if (!isRecord(entry)) {
            props[from] = entry;
            continue;
          }
          const fs = lengthProperty(from) ? s : 1;
          const e: Record<string, unknown> = { ...entry };
          if (typeof e.offset === 'number') e.offset = scaledBy(e.offset, fs);
          if (isRecord(entry.to)) {
            const tos: Record<string, unknown> = {};
            for (const [to, te] of Object.entries(entry.to)) {
              if (!isRecord(te)) {
                tos[to] = te;
                continue;
              }
              const ts = lengthProperty(to) ? s : 1;
              const t: Record<string, unknown> = { ...te };
              if (typeof t.offset === 'number') t.offset = scaledBy(t.offset, ts);
              if (ts !== 1) t.max = scaledBy(typeof t.max === 'number' ? t.max : SPINE_TRANSFORM_TO_MAX_DEFAULT, ts);
              if (ts !== fs) t.scale = scaledBy(typeof t.scale === 'number' ? t.scale : 1, ts / fs);
              tos[to] = t;
            }
            e.to = tos;
          }
          props[from] = e;
        }
        out.properties = props;
      }
      break;
    }
    case 'path':
      if (lower(con.positionMode, 'percent') === 'fixed') len('position');
      if (['length', 'fixed'].includes(lower(con.spacingMode, 'length'))) len('spacing');
      break;
    case 'physics':
      out.limit = scaledBy(typeof con.limit === 'number' ? con.limit : SPINE_PHYSICS_LIMIT_DEFAULT, s);
      break;
    case 'slider':
      if (sliderInputIsLength(con)) {
        len('from');
        len('max');
        out.scale = scaledBy(typeof con.scale === 'number' ? con.scale : SPINE_SLIDER_SCALE_DEFAULT, 1 / s);
      }
      break;
  }
  return out;
}

/** A bone-driven slider's input may be a length, just like its mapping's `from`. */
export function sliderInputIsLength(con: Record<string, unknown> | undefined): boolean {
  return typeof con?.bone === 'string' && typeof con.property === 'string' && lengthProperty(con.property);
}

/** A stop of a character at scale `s` (issue #431): its `at` offset in `against`'s local frame scaled by `s`, its degree bounds unchanged; `s` 1 returns `stop` as given. */
export function scaledStop(stop: RigStop, s: number): RigStop {
  if (s === 1) return stop;
  return { ...stop, at: [scaledBy(stop.at[0], s), scaledBy(stop.at[1], s)] };
}

/** A bone track's keys at scale `s`: a length property's values, and its curve's value control points, scaled; any other track as given. */
export function scaledTrack<T extends { property: string; keys: unknown[] }>(t: T, s: number): T {
  if (s === 1 || !SCALED_TRACK_PROPERTIES.includes(t.property)) return t;
  const list = (v: unknown): unknown => (Array.isArray(v) ? v.map((n) => scaledBy(n as number, s)) : v);
  const keys = (t.keys as Array<Record<string, unknown>>).map((k) => {
    const out: Record<string, unknown> = { ...k, v: isRecord(k.v) ? Object.fromEntries(Object.entries(k.v).map(([m, x]) => [m, list(x)])) : list(k.v) };
    if (isRecord(k.derive)) {
      const d = { ...k.derive };
      for (const field of ['depth', 'carried', 'about']) {
        const v = d[field];
        if (typeof v === 'number') d[field] = scaledBy(v, s);
        else if (isRecord(v)) d[field] = Object.fromEntries(Object.entries(v).map(([name, n]) => [name, scaledBy(n as number, s)]));
      }
      out.derive = d;
    }
    // A raw curve is four numbers per channel, (time, value, time, value): the values are at the odd places.
    if (Array.isArray(k.curve)) out.curve = (k.curve as number[]).map((n, i) => (i % 2 === 1 ? scaledBy(n, s) : n));
    return out;
  });
  return { ...t, keys };
}

/** The composed rig's stage: the canvas, x measured from its centre and y up from its bottom, as the rig stage writes a character's. */
export function sceneStage(canvas: SceneFile['canvas']): RigSpec['skeleton'] {
  return { x: -canvas.width / 2, y: 0, width: canvas.width, height: canvas.height };
}
