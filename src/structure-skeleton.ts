import type { RigSpec } from '@rig-c/core/rig';
import type { Point, SkeletonSections } from './config.ts';
import { ROOT_BONE } from './config-model.ts';
import { computeExactFrameTransforms, cropToSpineY, toWorld } from './coords.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { NormalBone, RoleOf, SideFrame, Skeleton } from './structure-comparison.ts';

function same(a: Point, b: Point): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

/** The core reader consumes declarations from parsed JSON. */
export function checkRigDeclarations(raw: object, where: string): void {
  const problems: Problem[] = [];
  const seen = new WeakSet<object>();
  const check = (value: unknown, path: string): void => {
    if (typeof value !== 'object' || value === null || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        const at = `${path}[${i}]`;
        if (Object.hasOwn(value, i)) check(value[i], at);
        else problems.push({ code: 'STRUCTURE_FORM', object: at, detail: 'has no own array element; an explicit JSON value is required' });
      }
      return;
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== null && prototype !== Object.prototype) {
      problems.push({ code: 'STRUCTURE_FORM', object: path, detail: 'has a custom prototype; a JSON object with its own fields is required' });
      return;
    }
    for (const [key, item] of Object.entries(value)) check(item, path === where ? `${where} ${key}` : `${path}.${key}`);
  };
  check(raw, where);
  refuseIfAny(problems);
}

export function configSkeleton(s: SkeletonSections, form: 'config' | 'proposal', label: string, rigScale: number | null, roles: Map<string, RoleOf>): Skeleton {
  const bones: NormalBone[] = [
    {
      name: ROOT_BONE,
      parent: null,
      origin: null,
      originWhy: `the ${form} states no position for "${ROOT_BONE}" (the rig stage stands it at the bottom centre of the parts' canvas, whose size the ${form} does not state)`,
      tip: null,
      tipWhy: `the ${form} states no position for "${ROOT_BONE}"`,
    },
  ];
  const add = (name: string, parent: string, origin: Point, tip: Point | undefined, none: string): void => {
    const o: Point = [origin[0], origin[1]];
    if (tip === undefined) bones.push({ name, parent, origin: o, originWhy: null, tip: null, tipWhy: none });
    else if (same(origin, tip)) bones.push({ name, parent, origin: o, originWhy: null, tip: null, tipWhy: `its tip is its origin, [${tip[0]}, ${tip[1]}]: length 0` });
    else bones.push({ name, parent, origin: o, originWhy: null, tip: [tip[0], tip[1]], tipWhy: null });
  };
  for (const e of s.bones) {
    if ('chain' in e) e.points.forEach((q, k) => add(`${e.chain}${k}`, k === 0 ? e.parent : `${e.chain}${k - 1}`, q, k + 1 < e.points.length ? e.points[k + 1] : e.tip, ''));
    else add(e.name, e.parent, e.at, e.tip, 'states no tip');
  }
  const rule = form === 'config' ? `rig px, y down, as the config writes them${rigScale === null ? '' : ` (rig_scale ${rigScale})`}` : 'rig px, y down, as the proposal writes them (a proposal states no rig_scale)';
  return { form, label, frame: { kind: 'rig-px', rule, rigScale }, bones, byName: new Map(bones.map((b) => [b.name, b])), roles };
}

interface Stage {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function rigSkeleton(rig: RigSpec, where: string, roles: Map<string, RoleOf>): Skeleton {
  const h = rig.skeleton;
  const stage: Stage | null = typeof h?.width === 'number' && typeof h.height === 'number' ? { x: h.x ?? 0, y: h.y ?? 0, width: h.width, height: h.height } : null;
  const frame: SideFrame =
    stage === null
      ? {
          kind: 'world',
          rule:
            h?.width === null
              ? 'its world, y turned down: the rig declares no stage (skeleton width and height null), so nothing relates it to rig px'
              : 'its world, y turned down: the rig states no stage (no skeleton.width and skeleton.height; rigc would take one from a cut manifest, which is not read here), so nothing relates it to rig px',
        }
      : {
          kind: 'rig-px',
          rule: `rig px, y down, through the stage (skeleton x ${stage.x}, y ${stage.y}, ${stage.width}x${stage.height}): x - (${stage.x}), cropToSpineY(y - (${stage.y}), ${stage.height})`,
          rigScale: null,
        };
  const toNormal = (wx: number, wy: number): Point => (stage === null ? [wx, cropToSpineY(wy, 0)] : [wx - stage.x, cropToSpineY(wy - stage.y, stage.height)]);
  const world = computeExactFrameTransforms(rig.bones);
  const unstated = new Map<string, string>();
  const problems: Problem[] = [];
  const finite = (p: Point, name: string, field: string): void => {
    if (p.every(Number.isFinite)) return;
    problems.push({
      code: 'STRUCTURE_GEOMETRY', object: `${where} bone "${name}" ${field}`,
      detail: `evaluates to [${p.join(', ')}]; the normalized ${field} must be finite`,
    });
  };
  const bones: NormalBone[] = rig.bones.map((b) => {
    const parent = b.parent ?? null;
    const above = parent === null ? undefined : unstated.get(parent);
    const why = b.from !== undefined ? 'takes its position from a cut manifest (bone.from), which is not read here' : above !== undefined ? `sits under "${parent}", whose position is not stated here` : undefined;
    if (why !== undefined) {
      unstated.set(b.name, why);
      return { name: b.name, parent, origin: null, originWhy: why, tip: null, tipWhy: why };
    }
    const m = world.get(b.name);
    if (m === undefined) throw new Error(`structure: rigc's frame transforms hold no "${b.name}"`);
    const origin = toNormal(m.worldX, m.worldY);
    finite(origin, b.name, 'origin');
    const length = b.length ?? 0;
    if (length === 0) {
      return { name: b.name, parent, origin, originWhy: null, tip: null, tipWhy: b.length === undefined ? 'states no length (rigc\'s default, 0)' : 'length 0' };
    }
    const [tx, ty] = toWorld(m, length, 0);
    const tip = toNormal(tx, ty);
    finite(tip, b.name, 'tip');
    if (same(origin, tip)) return { name: b.name, parent, origin, originWhy: null, tip: null, tipWhy: `length ${length} carries its tip nowhere in the world (its frame is scaled to 0)` };
    return { name: b.name, parent, origin, originWhy: null, tip, tipWhy: null };
  });
  refuseIfAny(problems);
  return { form: 'rig', label: `rig.json "${rig.name}"`, frame, bones, byName: new Map(bones.map((b) => [b.name, b])), roles };
}
