import { type Check, DOORS, isPlainObject, isRecordKey, type Json, show } from './config-check.ts';
import { GROUNDS, PROJECT_RULES } from './projectrule.ts';
import { SEAM_RULES } from './seamrule.ts';
import { acceptedTagNames, AUTHOR_LABEL_RULE, AUTHOR_PREFIX, readLayerTag } from './tags.ts';

export function checkAssembleRules(c: Check, a: Record<string, Json>): void {
  if ('seam' in a && !(SEAM_RULES as readonly unknown[]).includes(a.seam)) {
    c.fail('CONFIG_FIELD_TYPE', 'config.assemble.seam', `is ${show(a.seam)}; one of ${SEAM_RULES.join(', ')} is required`);
  }
  if ('project' in a && !(PROJECT_RULES as readonly unknown[]).includes(a.project)) {
    c.fail('CONFIG_FIELD_TYPE', 'config.assemble.project', `is ${show(a.project)}; one of ${PROJECT_RULES.join(', ')} is required`);
  }
  if ('ground' in a && !(GROUNDS as readonly unknown[]).includes(a.ground)) {
    c.fail('CONFIG_FIELD_TYPE', 'config.assemble.ground', `is ${show(a.ground)}; one of ${GROUNDS.join(', ')} is required (busy for an opaque ground of many colours, issue #996)`);
  }
}

/**
 * Issue #354: `propose` records `parts.json`'s `scale_rig_per_source` on the
 * proposal as `proposed_rig_scale`, and pasting the proposal into `config.json`
 * carries it. When present, `assemble`, `rig` and `build` compare it against
 * `assemble.rig_scale` and refuse a mismatch: the bones, mesh spacings, segment
 * coordinates and motion amplitudes are in the proposed rig canvas's pixels and
 * do not scale when `assemble.rig_scale` changes. A hand-authored config with
 * no `proposed_rig_scale` is not refused.
 */
export function checkProposedRigScale(c: Check, t: Record<string, Json>): void {
  if (!('proposed_rig_scale' in t)) return;
  if (!c.number('config.proposed_rig_scale', t.proposed_rig_scale, 'positive')) return;
  const a = isPlainObject(t.assemble) ? t.assemble : null;
  if (a === null || !('rig_scale' in a) || !(typeof a.rig_scale === 'number' && Number.isFinite(a.rig_scale) && a.rig_scale > 0)) return;
  if (t.proposed_rig_scale !== a.rig_scale) {
    c.fail(
      'CONFIG_PROPOSED_RIG_SCALE',
      'config.proposed_rig_scale',
      `is ${t.proposed_rig_scale}, and config.assemble.rig_scale is ${a.rig_scale} — the bones, meshes, limbs and motion were proposed at rig_scale ${t.proposed_rig_scale} and are in that rig canvas's pixels, so they do not scale when assemble.rig_scale changes; re-run assemble and propose at rig_scale ${a.rig_scale} and paste the new proposal, or restore config.assemble.rig_scale to ${t.proposed_rig_scale}`,
    );
  }
}

export function checkHeadBox(c: Check, path: string, b: Json): void {
  const ints = Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === 'number' && Number.isInteger(n));
  if (!ints) c.fail('CONFIG_FIELD_TYPE', path, `is ${show(b)}; [x0, y0, x1, y1] in integer source pixels is required`);
  else {
    const [x0, y0, x1, y1] = b as number[];
    if (!(x1 > x0 && y1 > y0 && x1 - x0 === y1 - y0)) {
      c.fail('CONFIG_HEAD_BOX_SQUARE', path, `is ${x1 - x0}x${y1 - y0}; a non-empty square is required (the head run is fed a square crop)`);
    }
  }
}

export function checkRunTag(c: Check, path: string, run: Json, tag: Json): void {
  if (run !== 'full' && run !== 'head') c.fail('CONFIG_FIELD_TYPE', `${path} run`, `is ${show(run)}; "full" or "head" is required`);
  // Issue #256: an author-made layer's `author:<label>` is a tag the readers admit, with no role.
  if (typeof tag !== 'string' || readLayerTag(tag) === null) {
    const label = typeof tag === 'string' && tag.startsWith(AUTHOR_PREFIX) ? `; after "${AUTHOR_PREFIX}", ${AUTHOR_LABEL_RULE}` : '';
    c.fail('CONFIG_TAG_KNOWN', `${path} tag`, `is ${show(tag)}; a See-through v3 tag is required — one of ${acceptedTagNames().join(', ')} — or "${AUTHOR_PREFIX}<label>" for a layer the author made${label}`);
  }
}

export function checkKeepUnderOccluders(c: Check, a: Record<string, Json>, plan: readonly string[] | null): void {
  if (!('keep_under_occluders' in a)) return;
  const at = 'config.assemble.keep_under_occluders';
  if (!c.array(at, a.keep_under_occluders, false)) return;
  const seen = new Set<string>();
  (a.keep_under_occluders as Json[]).forEach((name, i) => {
    if (!c.string(`${at}[${i}]`, name)) return;
    if (seen.has(name)) c.fail('CONFIG_PART_UNIQUE', `${at}[${i}]`, `names "${name}" again; each part is named once`);
    seen.add(name);
    if (plan !== null && !plan.includes(name)) c.fail('CONFIG_NAME_RESOLVES', `${at}[${i}]`, `names "${name}"; a part named in assemble.plan is required — name the source part before cuts or limb splitting`);
  });
}

/**
 * `config.scene` (issue #242): an object, and today one with no field — a key
 * that is not a record (`x-…`) or an annotation (`note`, `…_note`) is
 * `CONFIG_KEY_KNOWN`, naming the key and saying the object is the whole
 * declaration. Not `true`: an object is what a later field can be added to
 * without changing what an existing config means.
 */
export function checkScene(c: Check, v: Json): void {
  if (!isPlainObject(v)) {
    c.fail('CONFIG_FIELD_TYPE', 'config.scene', `is ${show(v)}; an object is required — {} declares the painting a scene`);
    return;
  }
  for (const key of Object.keys(v)) {
    if (isRecordKey(key)) continue;
    if (key === 'note' || key.endsWith('_note')) {
      if (typeof v[key] !== 'string') c.fail('CONFIG_FIELD_TYPE', `config.scene.${key}`, `is ${show(v[key])}; an annotation is a string`);
      continue;
    }
    c.fail('CONFIG_KEY_KNOWN', `config.scene.${key}`, `is not a field here; scene takes no field — {} is the whole declaration (the figure and its threshold are derived, not chosen) — ${DOORS}`);
  }
}
