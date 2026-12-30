import type { OtherLimbs } from './assemble.ts';
import type { AssemblyLimb } from './assembly-reading.ts';
import type { BoneEntry } from './config.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import type { PartRecord } from './parts.ts';
import { type Mask, newMask, type Raster } from './raster/types.ts';

/**
 * Issue #664: `items` (in parts.json's order) with each part named in `front`
 * moved to just after the part `after` maps it to — where its front slot draws
 * it. Several front parts after one target keep `items`' order. A part whose
 * target is not among `items` stays where it is. With `front` empty, `items`.
 */
export function frontOrdered<T extends { record: { name: string } }>(items: readonly T[], front: ReadonlySet<string>, after: ReadonlyMap<string, string>): T[] {
  if (front.size === 0) return [...items];
  const names = new Set(items.map((x) => x.record.name));
  const moving = items.filter((x) => front.has(x.record.name) && names.has(after.get(x.record.name) ?? '') && after.get(x.record.name) !== x.record.name);
  const out: T[] = [];
  const place = (x: T): void => {
    if (out.includes(x)) return;
    out.push(x);
    for (const m of moving) if (after.get(m.record.name) === x.record.name) place(m);
  };
  for (const x of items) if (!moving.includes(x)) place(x);
  // Front parts whose targets form a cycle have no anchor: they are appended at the end, in items' order.
  for (const x of items) place(x);
  return out;
}

/**
 * Issue #609: what a subset set says of the limbs of its shared layers it does not carry ({@link OtherLimbs}). A bone
 * is placed by the set when the set places it (`setPlaced`: its skeleton's table bones, its drawn bones) or an
 * ancestor of it — the rule `placeBoneEntriesForSkeleton` and `poseBoneEntriesForDrawn` move a child by; any other
 * bone keeps the base's place, which is not the set's, so a limb with one is `unposed`. The base art is each limb's
 * base parts at alpha above `OPAQUE_ALPHA_ABOVE`, at their `parts.json` x, y.
 */
export function otherLimbsOf(
  limbs: Readonly<Record<string, AssemblyLimb>>,
  setPlaced: ReadonlySet<string>,
  bones: readonly BoneEntry[],
  base: ReadonlyArray<{ record: PartRecord; image: Raster }>,
  rigSize: readonly [number, number],
  pose: OtherLimbs['pose'],
): OtherLimbs {
  const parent = new Map<string, string>();
  for (const b of bones) {
    if ('chain' in b) b.points.forEach((_, k) => parent.set(`${b.chain}${k}`, k === 0 ? b.parent : `${b.chain}${k - 1}`));
    else parent.set(b.name, b.parent);
  }
  const placed = (b: string): boolean => {
    for (let at: string | undefined = b, n = 0; at !== undefined && n <= parent.size; at = parent.get(at), n++) if (setPlaced.has(at)) return true;
    return false;
  };
  const [W, H] = rigSize;
  const unposed: Record<string, string[]> = {};
  const baseArt: Record<string, Mask> = {};
  for (const [ln, l] of Object.entries(limbs)) {
    unposed[ln] = l.segments.map((sg) => sg.bone).filter((b) => !placed(b));
    const names = new Set(l.segments.map((sg) => sg.part));
    const m = newMask(W, H);
    for (const { record, image } of base) {
      if (!names.has(record.name)) continue;
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const rx = record.x + x;
          const ry = record.y + y;
          if (rx >= 0 && ry >= 0 && rx < W && ry < H && image.data[(y * image.width + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE) m.data[ry * W + rx] = 1;
        }
      }
    }
    baseArt[ln] = m;
  }
  return { limbs, unposed, baseArt, drawOrder: base.map((q) => q.record.name), pose };
}
