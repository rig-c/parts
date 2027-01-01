import type { Problem } from './errors.ts';
import {
  REQUIREMENT_KINDS, type RequirementKind, type BonePoint, type TargetRef, type Requirement,
  type TargetPoint, type SceneTarget, isRecord, finite, freeKey,
} from './requirements-schema.ts';

/** The fields each kind declares, in the order they are read; every one is required. */
const KIND_FIELDS: Record<RequirementKind, readonly string[]> = {
  contact: ['bone', 'point', 'target', 'within_px'],
  follow: ['constraint', 'constraint_type', 'bone', 'property', 'fraction', 'tolerance', 'least_drive'],
  aim: ['bone', 'target', 'within_degrees'],
  range: ['bone', 'lo_degrees', 'hi_degrees'],
  stretch: ['slot', 'attachment', 'within_ratio'],
  seam: ['part', 'neighbour', 'within_px'],
};

const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

// Read both sets of declarations in file order. The caller collects these faults with the file's other bars.
export function readDeclarations(raw: Record<string, unknown>, at: string, problems: Problem[]): { requirements: Requirement[]; targets: SceneTarget[] } {
  const field = (object: string, detail: string): void => {
    problems.push({ code: 'REQUIREMENTS_FIELD', object, detail });
  };
  const selfTarget = (label: string, detail: string): void => {
    problems.push({ code: 'REQUIREMENTS_SELF_TARGET', object: `${label} field "target"`, detail });
  };
  const requirements: Requirement[] = [];
  if (!Array.isArray(raw.requirements)) field(`${at} field "requirements"`, `is ${JSON.stringify(raw.requirements)}; an array of requirements is required (an empty one declares none)`);
  else {
    const seen = new Set<string>();
    raw.requirements.forEach((r, i) => {
      const where = `requirements[${i}]`;
      if (!isRecord(r)) {
        field(where, `is ${JSON.stringify(r)?.slice(0, 40)}; an object is required`);
        return;
      }
      const name = typeof r.name === 'string' && NAME.test(r.name) ? r.name : null;
      const label = name === null ? where : `${where} "${name}"`;
      if (name === null) field(`${where} field "name"`, `is ${JSON.stringify(r.name)}; a name of letters, digits and underscores, starting with a letter, is required — it names the line`);
      else if (seen.has(name)) field(`${where} field "name"`, `"${name}" is used by an earlier requirement; each line is named once`);
      else seen.add(name);
      const kind = (REQUIREMENT_KINDS as readonly string[]).includes(r.kind as string) ? (r.kind as RequirementKind) : null;
      if (kind === null) field(`${label} field "kind"`, `is ${JSON.stringify(r.kind)}; one of ${REQUIREMENT_KINDS.join(', ')} is required`);
      if (typeof r.animation !== 'string' || r.animation.length === 0) field(`${label} field "animation"`, `is ${JSON.stringify(r.animation)}; the name of the animation it is measured over is required`);
      if (kind === null) return;
      const known = ['name', 'kind', 'animation', ...KIND_FIELDS[kind]];
      for (const k of Object.keys(r)) if (!known.includes(k) && !freeKey(k, r[k])) field(`${label} field "${k}"`, `is not a field a ${kind} requirement reads (${KIND_FIELDS[kind].join(', ')})`);
      const before = problems.length;
      const str = (k: string): string => {
        const v = r[k];
        if (typeof v !== 'string' || v.length === 0) field(`${label} field "${k}"`, `is ${JSON.stringify(v)}; a name is required`);
        return typeof v === 'string' ? v : '';
      };
      const bar = (k: string, rule: (v: number) => boolean, what: string): number => {
        const v = r[k];
        if (!finite(v) || !rule(v)) field(`${label} field "${k}"`, `is ${JSON.stringify(v)}; ${what} is required — the bar is the author's, and there is no default`);
        return finite(v) ? v : NaN;
      };
      const point = (k: string, v: unknown): BonePoint => {
        if (v !== 'origin' && v !== 'tip') field(`${label} field "${k}"`, `is ${JSON.stringify(v)}; "origin" or "tip" is required`);
        return v === 'tip' ? 'tip' : 'origin';
      };
      const target = (): TargetRef => {
        const t = r.target;
        if (isRecord(t) && 'stage' in t && !('bone' in t)) {
          const s = t.stage;
          if (!(Array.isArray(s) && s.length === 2 && s.every(finite)) || Object.keys(t).length !== 1) field(`${label} field "target"`, `is ${JSON.stringify(t)}; { "stage": [x, y] } in stage px (y down) is required for a stage point`);
          return { stage: Array.isArray(s) && s.length === 2 && s.every(finite) ? [s[0] as number, s[1] as number] : [NaN, NaN] };
        }
        if (isRecord(t) && typeof t.bone === 'string' && t.bone.length > 0 && Object.keys(t).every((k) => k === 'bone' || k === 'point')) return { bone: t.bone, point: point('target.point', t.point) };
        field(`${label} field "target"`, `is ${JSON.stringify(t)}; { "bone": <name>, "point": "origin" | "tip" } or { "stage": [x, y] } is required`);
        return { stage: [NaN, NaN] };
      };
      const common = { name: name ?? '', animation: typeof r.animation === 'string' ? r.animation : '' };
      let req: Requirement;
      if (kind === 'contact') {
        req = { ...common, kind, bone: str('bone'), point: point('point', r.point), target: target(), within_px: bar('within_px', (v) => v >= 0, 'a distance in stage px, 0 or more,') };
        // Issue #540: a point against itself is 0 apart on every frame; the bone's other point is a reading (its length).
        if ('bone' in req.target && req.bone.length > 0 && req.target.bone === req.bone && req.target.point === req.point) {
          const other = req.point === 'tip' ? 'origin' : 'tip';
          selfTarget(label, `contact of bone "${req.bone}" ${req.point} against bone "${req.target.bone}" ${req.target.point}, the same point: it measures 0 by construction, so a PASS says nothing — a different bone is required, or the bone's other point ("${other}")`);
        }
      } else if (kind === 'follow') {
        const type = r.constraint_type;
        if (type !== 'ik' && type !== 'transform') field(`${label} field "constraint_type"`, `is ${JSON.stringify(type)}; "ik" or "transform" is required — a constraint resolves by name AND type, as in rig-c`);
        const prop = r.property;
        if (prop !== 'rotate' && prop !== 'translate') field(`${label} field "property"`, `is ${JSON.stringify(prop)}; "rotate" or "translate" is required`);
        req = {
          ...common,
          kind,
          constraint: str('constraint'),
          constraint_type: type === 'transform' ? 'transform' : 'ik',
          bone: str('bone'),
          property: prop === 'translate' ? 'translate' : 'rotate',
          fraction: bar('fraction', () => true, 'a number, the fraction of the drive the bone takes,'),
          tolerance: bar('tolerance', (v) => v >= 0, 'a number 0 or more'),
          least_drive: bar('least_drive', (v) => v > 0, 'a number above 0 (degrees for rotate, stage px for translate): at 0 a frame where the constraint asks nothing would count'),
        };
      } else if (kind === 'aim') {
        req = { ...common, kind, bone: str('bone'), target: target(), within_degrees: bar('within_degrees', (v) => v >= 0 && v <= 180, 'an angle in degrees from 0 to 180') };
        // Issue #540: the aimed bone's own tip lies on its axis (0 degrees on every frame) and its own origin gives no line at all.
        if ('bone' in req.target && req.bone.length > 0 && req.target.bone === req.bone) {
          const why = req.target.point === 'tip' ? 'its tip lies on its own axis, so the angle measures 0 by construction and a PASS says nothing' : 'its origin is where the line starts, so there is no line to aim along on any frame and nothing is measured';
          selfTarget(label, `aim of bone "${req.bone}" axis against bone "${req.target.bone}" ${req.target.point}, a point of the aimed bone itself: ${why} — a different bone or a stage point is required`);
        }
      } else if (kind === 'range') {
        const lo = bar('lo_degrees', () => true, 'an angle in degrees');
        const hi = bar('hi_degrees', () => true, 'an angle in degrees');
        if (finite(lo) && finite(hi) && lo > hi) field(`${label} fields "lo_degrees", "hi_degrees"`, `are ${lo} and ${hi}; lo_degrees <= hi_degrees is required`);
        req = { ...common, kind, bone: str('bone'), lo_degrees: lo, hi_degrees: hi };
      } else if (kind === 'stretch') {
        req = { ...common, kind, slot: str('slot'), attachment: str('attachment'), within_ratio: bar('within_ratio', (v) => v >= 1, 'a ratio 1 or more (the figure is max(ratio, 1/ratio), never below 1)') };
      } else {
        const part = str('part');
        const neighbour = str('neighbour');
        if (part.length > 0 && part === neighbour) field(`${label} fields "part", "neighbour"`, `both name "${part}"; two different parts are required — a seam is where one part's art meets another's`);
        req = { ...common, kind, part, neighbour, within_px: bar('within_px', (v) => v >= 0, 'a distance in stage px, 0 or more,') };
      }
      if (problems.length === before && name !== null) requirements.push(req);
    });
  }

  const targets: SceneTarget[] = [];
  if (raw.targets !== undefined) {
    if (!Array.isArray(raw.targets)) field(`${at} field "targets"`, `is ${JSON.stringify(raw.targets)}; an array of scene targets is required when the field is given`);
    else {
      raw.targets.forEach((t, i) => {
        const where = `targets[${i}]`;
        if (!isRecord(t)) {
          field(where, `is ${JSON.stringify(t)?.slice(0, 40)}; an object is required`);
          return;
        }
        const before = problems.length;
        for (const k of Object.keys(t)) if (!['bone', 'animation', 'at', 'keys'].includes(k) && !freeKey(k, t[k])) field(`${where} field "${k}"`, 'is not a field a scene target reads (bone, animation, and at or keys)');
        if (typeof t.bone !== 'string' || t.bone.length === 0) field(`${where} field "bone"`, `is ${JSON.stringify(t.bone)}; the name of a bone whose parent is the root is required`);
        if (typeof t.animation !== 'string' || t.animation.length === 0) field(`${where} field "animation"`, `is ${JSON.stringify(t.animation)}; the animation it is placed for is required`);
        const pair = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(finite);
        const points: TargetPoint[] = [];
        if (('at' in t) === ('keys' in t)) field(where, `has ${'at' in t ? 'both "at" and "keys"' : 'neither "at" nor "keys"'}; exactly one is required — "at": [x, y], a fixed stage point, or "keys": [{ "t": <s>, "at": [x, y] }, …]`);
        else if ('at' in t) {
          if (!pair(t.at)) field(`${where} field "at"`, `is ${JSON.stringify(t.at)}; [x, y] in stage px (y down) is required`);
          else points.push({ t: null, x: t.at[0], y: t.at[1] });
        } else if (!Array.isArray(t.keys) || t.keys.length === 0) field(`${where} field "keys"`, `is ${JSON.stringify(t.keys)}; at least one { "t": <s>, "at": [x, y] } is required`);
        else {
          t.keys.forEach((k, j) => {
            if (!isRecord(k) || !finite(k.t) || !pair(k.at) || Object.keys(k).length !== 2) {
              field(`${where} field "keys[${j}]"`, `is ${JSON.stringify(k)}; { "t": <seconds>, "at": [x, y] } is required`);
              return;
            }
            const prev = points[points.length - 1];
            if (prev !== undefined && !((k.t as number) > (prev.t as number))) field(`${where} field "keys[${j}].t"`, `is ${k.t}, not after the key before it (${prev.t}); times strictly increasing are required`);
            points.push({ t: k.t as number, x: k.at[0], y: k.at[1] });
          });
        }
        if (problems.length === before) targets.push({ bone: t.bone as string, animation: t.animation as string, points });
      });
    }
  }
  return { requirements, targets };
}
