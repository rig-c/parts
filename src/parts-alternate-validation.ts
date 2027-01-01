/** Validate registration metadata that describes how an alternate set is used. */
import { baseAnchorProblems } from './baseanchor.ts';
import type { Problem } from './errors.ts';
import { show } from './parts-records.ts';
import { recordedFocusProblems } from './setfocus.ts';
import type { PartsFailure } from './parts-boundary.ts';

export function checkAlternateMetadata(set: Record<string, unknown>, at: string, size: number[] | null,
    scale: unknown, frontSuffix: string, problems: Problem[], fail: PartsFailure): void {
  if ('base_anchor' in set) {
    const names = new Set(Array.isArray(set.records) ? set.records.flatMap(v => typeof v === 'object' && v !== null && typeof v.name === 'string' ? [v.name] : []) : []);
    const patches = new Set(Array.isArray(set.records) ? set.records.flatMap(v => typeof v === 'object' && v !== null && typeof v.name === 'string' && typeof v.from === 'string' && v.from.startsWith('painting:') ? [v.name] : []) : []);
    problems.push(...baseAnchorProblems(set.base_anchor, `${at}.base_anchor`, names, patches, undefined, 'PARTS_ALT_BASE_ANCHOR'));
  }
  if (size !== null && typeof scale === 'number') problems.push(...recordedFocusProblems(set, `${at}.focus`, size, scale));
  if ('tips' in set || 'tips_source_size' in set) {
    const sourceSize = set.tips_source_size;
    if (!('tips' in set) || !Array.isArray(sourceSize) || sourceSize.length !== 2 || !sourceSize.every((n) => typeof n === 'number' && Number.isInteger(n) && n > 0)) {
      fail('PARTS_ALT_TIPS_SOURCE', `${at} tips_source_size`, 'requires the positive integer [source_width, source_height] used to normalize the tips; re-run assemble');
    } else if (size !== null && typeof scale === 'number' && (Math.trunc(sourceSize[0] * scale) !== size[0] || Math.trunc(sourceSize[1] * scale) !== size[1])) {
      fail('PARTS_ALT_TIPS_SOURCE', `${at} tips_source_size`, 'does not produce rig_size at scale_rig_per_source; re-run assemble rather than guessing the normalization ratio');
    }
  }
  if ('tips' in set) {
    const t = set.tips;
    if (typeof t !== 'object' || t === null || Array.isArray(t) || Object.keys(t).length === 0) {
      fail('PARTS_ALT_TIPS', `${at} tips`, 'requires a non-empty bone-name map of finite [x, y] endpoints in rig-crop pixels');
    } else for (const [bone, point] of Object.entries(t)) {
      if (!Array.isArray(point) || point.length !== 2 || !point.every((n) => typeof n === 'number' && Number.isFinite(n))) {
        fail('PARTS_ALT_TIPS', `${at} tips.${bone}`, 'requires a finite [x, y] endpoint in rig-crop pixels');
      }
    }
  }
  // Issue #664: each front part is drawn on its front slot and hidden on its base slot, never both.
  if ('front' in set) {
    const slots = typeof set.slots === 'object' && set.slots !== null && !Array.isArray(set.slots) ? (set.slots as Record<string, unknown>) : {};
    const hides = Array.isArray(set.hides) ? set.hides : [];
    if (!Array.isArray(set.front) || set.front.length === 0 || !set.front.every((p) => typeof p === 'string')) {
      fail('PARTS_FIELD_TYPE', `${at} front`, `is ${show(set.front)}; a nonempty array of part names is required`);
    } else {
      for (const p of set.front as string[]) {
        if (!Object.hasOwn(slots, `${p}${frontSuffix}`) || !hides.includes(p)) {
          fail('PARTS_FIELD_TYPE', `${at} front "${p}"`, `requires slots."${p}${frontSuffix}" and "${p}" in hides; re-run assemble`);
        }
      }
    }
  }
}
