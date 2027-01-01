import { isSkeletonName, SKELETON_NAMES } from './skeleton.ts';
import { type Json, type Check, show, isPlainObject } from './config-check.ts';
import type { ObjectReaders } from './config-object-readers.ts';

export interface ImageReaders extends ObjectReaders<'lora' | 'sampler' | 'control' | 'armSplit' | 'depthSheet' | 'depthRun'> {
  generation: (c: Check, value: Json) => ReturnType<Check['object']>;
  depth: (c: Check, value: Json) => ReturnType<Check['object']>;
}

export function checkGeneration(readers: ImageReaders, c: Check, v: Json): void {
  const g = readers.generation(c, v);
  if (g === null) return;
  const p = 'config.generation';
  for (const key of ['checkpoint', 'identity', 'costume', 'style', 'negative_pose'] as const) if (key in g) c.string(`${p}.${key}`, g[key]);
  for (const key of ['trigger', 'negative_extra'] as const) if (key in g) c.string(`${p}.${key}`, g[key], false);
  if ('pose' in g) c.string(`${p}.pose`, g.pose);
  if ('seed' in g) c.int(`${p}.seed`, g.seed, 0);
  if ('latent' in g) {
    const l = g.latent;
    if (!(Array.isArray(l) && l.length === 2 && l.every((n) => typeof n === 'number' && Number.isInteger(n) && n > 0))) {
      c.fail('CONFIG_FIELD_TYPE', `${p}.latent`, `is ${show(l)}; [width, height] in positive integers is required`);
    }
  }
  if ('loras' in g && c.array(`${p}.loras`, g.loras, false)) {
    (g.loras as Json[]).forEach((lo, i) => {
      const o = readers.lora(c, `${p}.loras[${i}]`, lo);
      if (o === null) return;
      if ('name' in o) c.string(`${p}.loras[${i}].name`, o.name);
      if ('strength' in o) c.number(`${p}.loras[${i}].strength`, o.strength);
      if ('strength_clip' in o) c.number(`${p}.loras[${i}].strength_clip`, o.strength_clip);
    });
  }
  if ('sampler' in g) {
    const s = readers.sampler(c, `${p}.sampler`, g.sampler);
    if (s !== null) {
      if ('steps' in s) c.int(`${p}.sampler.steps`, s.steps, 1);
      if ('cfg' in s) c.number(`${p}.sampler.cfg`, s.cfg, 'positive');
      if ('sampler' in s) c.string(`${p}.sampler.sampler`, s.sampler);
      if ('scheduler' in s) c.string(`${p}.sampler.scheduler`, s.scheduler);
    }
  }
  if ('control' in g) {
    const k = readers.control(c, `${p}.control`, g.control);
    if (k !== null) {
      if ('skeleton' in k && (typeof k.skeleton !== 'string' || k.skeleton === '')) {
        c.fail('CONFIG_FIELD_TYPE', `${p}.control.skeleton`, `is ${show(k.skeleton)}; ${SKELETON_NAMES.map((n) => `"${n}"`).join(' or ')}, or the path of a pose file relative to the config's directory, is required`);
      } else if ('skeleton' in k && !isSkeletonName(k.skeleton) && !('pose' in g)) {
        // A pose file is points only; the built-ins' words are theirs, and none is guessed for a file.
        c.fail('CONFIG_FIELD_PRESENT', `${p}.pose`, `is absent, and generation.control.skeleton names a pose file (${show(k.skeleton)}), which carries no words; the pose words are required from generation.pose`);
      }
      if ('strength' in k) c.number(`${p}.control.strength`, k.strength, 'non-negative');
      if ('end_percent' in k) c.number(`${p}.control.end_percent`, k.end_percent, 'unit');
      if ('model' in k) c.string(`${p}.control.model`, k.model);
    }
  }
  if (!('pose' in g) && !('control' in g)) {
    c.fail('CONFIG_FIELD_PRESENT', `${p}.pose`, 'is absent and so is generation.control; the pose words come from one of them, and neither is guessed');
  }
}

export function checkArmSplit(readers: ImageReaders, c: Check, path: string, v: Json, resolution: number | null): void {
  const a = readers.armSplit(c, path, v);
  if (a === null) return;
  if (!('x' in a) && !('line' in a)) {
    c.fail('CONFIG_FIELD_PRESENT', path, 'has neither x nor line; a split column ("x") or a polyline ("line") is required to separate the arms');
  } else if ('x' in a && 'line' in a) {
    c.fail('CONFIG_FIELD_TYPE', `${path}.line`, 'is set alongside x; give either a split column ("x") or a polyline ("line"), not both');
  }
  if ('x' in a && c.number(`${path}.x`, a.x, 'non-negative')) {
    const x = a.x as number;
    if (resolution !== null && x > resolution) {
      c.fail('CONFIG_FIELD_TYPE', `${path}.x`, `is ${x}; a column inside the ${resolution}x${resolution} run canvas (0 <= x <= ${resolution}) is required`);
    }
  }
  if ('line' in a) {
    const l = a.line;
    if (!Array.isArray(l) || l.length < 2) {
      c.fail('CONFIG_FIELD_TYPE', `${path}.line`, `is ${show(l)}; an array of at least 2 [x, y] points in run pixels is required`);
    } else {
      l.forEach((pt, i) => {
        const ok = Array.isArray(pt) && pt.length === 2 && pt.every((n) => typeof n === 'number' && Number.isFinite(n));
        if (!ok) {
          c.fail('CONFIG_FIELD_TYPE', `${path}.line[${i}]`, `is ${show(pt)}; a point [x, y] in run pixels is required`);
          return;
        }
        const [px, py] = pt as [number, number];
        if (px < 0 || py < 0 || (resolution !== null && (px > resolution || py > resolution))) {
          c.fail(
            'CONFIG_FIELD_TYPE',
            `${path}.line[${i}]`,
            `is [${px}, ${py}]; ${resolution !== null ? `a point inside the ${resolution}x${resolution} run canvas (0 <= x, y <= ${resolution})` : 'x >= 0 and y >= 0'} is required`,
          );
        }
      });
    }
  }
  if ('order' in a) {
    const o = a.order;
    const valid =
      Array.isArray(o) &&
      o.length === 2 &&
      ((o[0] === 'handwear-r' && o[1] === 'handwear-l') || (o[0] === 'handwear-l' && o[1] === 'handwear-r'));
    if (!valid) {
      c.fail('CONFIG_FIELD_TYPE', `${path}.order`, `is ${show(o)}; ["handwear-r", "handwear-l"] or ["handwear-l", "handwear-r"] (back to front) is required`);
    }
  }
}

/** #773: all scalar units and user polarity are authored, never inferred. */
export function checkDepthConfig(readers: ImageReaders, c: Check, raw: Json): void {
  const d = readers.depth(c, raw);
  if (d === null) return;
  const scale = (path: string, v: Json | undefined): void => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) c.fail('DEPTH_ZSCALE_REQUIRED', path, `is ${show(v)}; positive finite authored world units are required`);
  };
  if ('zScale' in d) scale('config.depth.zScale', d.zScale);
  const sheet = (path: string, value: Json): void => {
    const q = readers.depthSheet(c, path, value);
    if (q === null) return;
    if ('image' in q) c.string(`${path}.image`, q.image);
    if (q.near !== 'black' && q.near !== 'white') c.fail('DEPTH_NEAR_REQUIRED', `${path}.near`, `is ${show(q.near)}; a user sheet must declare black or white, with no guessed convention`);
    scale(`${path}.zScale`, q.zScale);
  };
  for (const run of ['full', 'head']) if (run in d) {
    const path = `config.depth.${run}`, q = readers.depthRun(c, path, d[run]);
    if (q === null) continue;
    if ('atlas' in q) sheet(`${path}.atlas`, q.atlas);
    if ('layers' in q) {
      if (!isPlainObject(q.layers)) c.fail('CONFIG_FIELD_TYPE', `${path}.layers`, 'requires an object keyed by exact source layer name');
      else for (const [layer, value] of Object.entries(q.layers)) sheet(`${path}.layers.${layer}`, value);
    }
    if ('atlas' in q && isPlainObject(q.layers) && Object.keys(q.layers).length > 0) c.fail('DEPTH_SOURCE_AMBIGUOUS', path, 'declares canvas and per-layer sheets together; choose one fallback explicitly');
  }
}
