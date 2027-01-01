import { type Check, type Json, isPlainObject, show } from './config-check.ts';
import { turnNearest } from './turn-model.ts';

export function checkTurnDepths(c: Check, at: string, d: Json, attached: ReadonlySet<string>): Record<string, number> | null {
  if (!isPlainObject(d) || Object.keys(d).length === 0) {
    c.fail('CONFIG_FIELD_TYPE', at, `is ${show(d)}; a non-empty object of part name -> See-through depth_median is required`);
    return null;
  }
  const depths: Record<string, number> = Object.create(null);
  let depthsOk = true;
  for (const [part, depth] of Object.entries(d)) {
    if (!attached.has(part)) {
      c.fail('CONFIG_NAME_RESOLVES', `${at}.${part}`, `names "${part}", which neither config.meshes nor config.regions attaches; a part the rig draws is required — a depth for a part nobody draws carries nothing`);
      depthsOk = false;
    }
    if (c.number(`${at}.${part}`, depth)) depths[part] = depth;
    else depthsOk = false;
  }
  return depthsOk ? depths : null;
}

export function checkLegacyPivots(
  c: Check,
  at: string,
  depths: Readonly<Record<string, number>>,
  pivot: number | null,
  headPivot: number | null,
): void {
  const nearest = turnNearest(depths);
  if (nearest === null) return;
  if (pivot !== null) {
    if (!(pivot > nearest.depth)) {
      c.fail(
        'CONFIG_TURN_PIVOT_BEHIND_NEAREST',
        `${at}.pivot`,
        `is ${pivot}; the nearest part, "${nearest.part}", lies at depth ${nearest.depth}, and a pivot above that (further back) is required — each part travels (pivot − depth) / (pivot − ${nearest.depth}) of the control's offset, which has no value at the nearest depth and turns every part against the dial in front of it`,
      );
    } else {
      const span = pivot - nearest.depth;
      if (!Number.isFinite(span)) {
        c.fail('CONFIG_FIELD_TYPE', `${at}.pivot`,
          `is ${pivot} with nearest depth ${nearest.depth}; pivot minus nearest depth must be finite to normalize turn offsets`);
      } else {
        for (const [part, depth] of Object.entries(depths)) {
          if (!Number.isFinite((pivot - depth) / span)) {
            c.fail('CONFIG_FIELD_TYPE', `${at}.depths.${part}`,
              `is ${depth} with pivot ${pivot} and nearest depth ${nearest.depth}; the normalized turn offset must be finite`);
          }
        }
      }
    }
  }
  if (headPivot !== null && !(headPivot > nearest.depth)) {
    c.fail(
      'CONFIG_TURN_PIVOT_BEHIND_NEAREST',
      `${at}.head.pivot`,
      `is ${headPivot}; the nearest part, "${nearest.part}", lies at depth ${nearest.depth}, and a head pivot above that (further back) is required`,
    );
  }
}
