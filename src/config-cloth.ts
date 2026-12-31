import { CLOTH_TARGETS, isSleeveCloth, RECIPE_STRENGTH, RIGC_DEFAULT_DAMPING, springStable } from './cloth.ts';
import { pyRound } from './round.ts';
import { type Check, type Json, DOORS, isPlainObject, isRecordKey, show } from './config-check.ts';

/** Field lists live at the loader so the stability check can read them. */
type ClothReaders = Record<'recipe' | 'split' | 'influence' | 'strength' | 'swing',
  (path: string, value: Json) => Record<string, Json> | null>;

/**
 * `config.cloth` (issue #364): a recipe per tag `propose --cloth` drafts trees
 * for. Every field is checked here, and every combination that would draft
 * something other than what it says is refused by name:
 *
 * - a tag that is not one of {@link CLOTH_TARGETS} (`CONFIG_KEY_KNOWN`);
 * - `split.at` at or past `links` — no link would be left for the branches
 *   (`CONFIG_CLOTH_SPLIT_BEFORE_TIP`);
 * - a `wind` or `gravity` pair whose tip is below its root: the response is
 *   growing toward the tip (`CONFIG_CLOTH_RESPONSE_GROWS_TO_TIP`);
 * - `alternate_damping` without `damping`, or equal to it: neighbouring trees
 *   are declared out of phase, and an alternate that alternates nothing is
 *   not a declaration (`CONFIG_CLOTH_ALTERNATE_DIFFERS`);
 * - `swing` on a tag other than `bottomwear`, or `swing.scales` not one per
 *   tree (`CONFIG_CLOTH_SWING_SCALE_PER_TREE`);
 * - `part` on a tag other than `bottomwear` (`CONFIG_CLOTH_PART_ON_BOTTOMWEAR`):
 *   the field hands the skirt's recipe to a part of another tag (issue #402),
 *   and only the skirt has a recipe that part can take; whether the part
 *   exists, and is a `topwear` part or its cut piece hanging below the hip, is read off the assembled parts
 *   by `propose` (`PROPOSE_CLOTH_PART`);
 * - a strength, declared or the recipe's default, whose spring is unstable at
 *   a damping the recipe runs at — k = strength·massInverse·step² at or past
 *   2(1 + damping^(60·step)), rig-c's default fps 60 and mass 1, the damping
 *   `damping`, `alternate_damping` or rig-c's default 0.85
 *   (`CONFIG_CLOTH_SPRING_STABLE`, {@link springStable}).
 */
export function validateCloth(c: Check, v: Json, read: ClothReaders): void {
  const at = 'config.cloth';
  if (!isPlainObject(v)) {
    c.fail('CONFIG_FIELD_TYPE', at, `is ${show(v)}; an object is required — one recipe per tag, ${CLOTH_TARGETS.map((t) => `"${t}"`).join(', ')}`);
    return;
  }
  // The keys are tags, not fields: read here rather than by c.object, whose lists are field names.
  for (const key of Object.keys(v)) {
    if (isRecordKey(key) || (CLOTH_TARGETS as readonly string[]).includes(key)) continue;
    if (key === 'note' || key.endsWith('_note')) {
      if (typeof v[key] !== 'string') c.fail('CONFIG_FIELD_TYPE', `${at}.${key}`, `is ${show(v[key])}; an annotation is a string`);
      continue;
    }
    c.fail('CONFIG_KEY_KNOWN', `${at}.${JSON.stringify(key)}`, `is not a tag a recipe is drafted for; known: ${CLOTH_TARGETS.map((t) => `"${t}"`).join(', ')} — ${DOORS}`);
  }
  if (Object.keys(v).filter((k) => (CLOTH_TARGETS as readonly string[]).includes(k)).length === 0) {
    c.fail('CONFIG_FIELD_PRESENT', at, `names no tag; one recipe per tag, ${CLOTH_TARGETS.map((t) => `"${t}"`).join(', ')}, is required (leave cloth out for none)`);
  }
  for (const tag of CLOTH_TARGETS) {
    if (!(tag in v)) continue;
    if (!Object.hasOwn(v, tag)) {
      c.fail('CONFIG_FIELD_PRESENT', `${at}.${JSON.stringify(tag)}`, 'is inherited; declare it on this object or omit it');
      continue;
    }
    const path = `${at}.${JSON.stringify(tag)}`;
    const r = read.recipe(path, v[tag]);
    if (r === null) continue;
    const sleeve = isSleeveCloth(tag);
    if (sleeve && (!('part' in r) || Array.isArray(r.part) || 'parts' in r)) {
      c.fail('CONFIG_CLOTH_SLEEVE_PART', `${path}.part`, 'one sleeve carrier name is required in part; leave parts out');
    }
    if (tag !== 'back hair' && !('chains' in r)) c.fail('CONFIG_FIELD_PRESENT', `${path}.chains`, 'is absent and required');
    const chains = 'chains' in r && c.int(`${path}.chains`, r.chains, 1) ? (r.chains as number) : null;
    const links = 'links' in r && c.int(`${path}.links`, r.links, 1) ? (r.links as number) : null;
    if ('split' in r) {
      const sp = read.split(`${path}.split`, r.split);
      if (sp !== null) {
        const sAt = 'at' in sp && c.int(`${path}.split.at`, sp.at, 1) ? (sp.at as number) : null;
        if ('into' in sp) c.int(`${path}.split.into`, sp.into, 2);
        if ('hold_tip' in sp && typeof sp.hold_tip !== 'boolean') c.fail('CONFIG_FIELD_TYPE', `${path}.split.hold_tip`, `is ${show(sp.hold_tip)}; true or false is required`);
        if (sAt !== null && links !== null && sAt >= links) {
          c.fail('CONFIG_CLOTH_SPLIT_BEFORE_TIP', `${path}.split.at`, `is ${sAt} and links is ${links}; the trunk's ${sAt} link(s) would leave no link for the branches — split.at below links is required`);
        }
      }
    }
    if ('length_ratio' in r) c.number(`${path}.length_ratio`, r.length_ratio, 'positive');
    if ('extent' in r) {
      const extent = `${path}.extent`;
      if ((tag !== 'bottomwear' && !sleeve) || 'parts' in r || Array.isArray(r.part)) {
        c.fail('CONFIG_CLOTH_EXTENT', extent, 'is supported on a single bottomwear or sleeve carrier only');
      } else if (typeof r.extent !== 'number' || !Number.isFinite(r.extent) || r.extent <= 0 || r.extent > 1) {
        c.fail('CONFIG_CLOTH_EXTENT', extent, `is ${show(r.extent)}; a finite fraction above 0 and at most 1 is required`);
      }
    }
    // Issue #518: the influence mode for the parts this recipe meshes; the three fields #513 did not vary are the
    // author's, each required, and radius, when stated, is kept as stated (the rig stage holds it to the reach).
    if ('influence' in r) {
      const o = read.influence(`${path}.influence`, r.influence);
      if (o !== null) {
        if ('across' in o && typeof o.across !== 'boolean') c.fail('CONFIG_FIELD_TYPE', `${path}.influence.across`, `is ${show(o.across)}; true (every link within radius pulls, across the segments entries) or false (only the links of the entry nearest the vertex) is required`);
        if ('max' in o) c.int(`${path}.influence.max`, o.max, 1);
        if ('shape' in o && o.shape !== 'linear' && o.shape !== 'smooth') c.fail('CONFIG_FIELD_TYPE', `${path}.influence.shape`, `is ${show(o.shape)}; "linear" (1 - x) or "smooth" (1 - x²(3 - 2x)) is required`);
        if ('radius' in o) c.number(`${path}.influence.radius`, o.radius, 'positive');
      }
    }
    if ('strength' in r) {
      const st = read.strength(`${path}.strength`, r.strength);
      if (st !== null) for (const k of ['trunk', 'branch', 'edge'] as const) if (k in st) c.number(`${path}.strength.${k}`, st[k], 'positive');
    }
    const damping = 'damping' in r && c.number(`${path}.damping`, r.damping, 'unit') ? (r.damping as number) : null;
    if ('alternate_damping' in r && c.number(`${path}.alternate_damping`, r.alternate_damping, 'unit')) {
      if (!('damping' in r)) c.fail('CONFIG_CLOTH_ALTERNATE_DIFFERS', `${path}.alternate_damping`, 'is declared and damping is absent; the odd trees take alternate_damping in place of the even trees\' damping, so damping is required beside it');
      else if (damping !== null && damping === r.alternate_damping) c.fail('CONFIG_CLOTH_ALTERNATE_DIFFERS', `${path}.alternate_damping`, `is ${damping}, the same as damping; neighbouring trees are declared out of phase, so a different value is required (or leave alternate_damping out)`);
    }
    const st = isPlainObject(r.strength) ? r.strength : null;
    const strengths = (['trunk', 'branch', 'edge'] as const).map((k) => [k, st === null ? RECIPE_STRENGTH[k] : st[k]] as const).filter((e): e is readonly ['trunk' | 'branch' | 'edge', number] => typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] > 0);
    const dampings = [damping ?? RIGC_DEFAULT_DAMPING, ...(typeof r.alternate_damping === 'number' && r.alternate_damping >= 0 && r.alternate_damping <= 1 ? [r.alternate_damping] : [])];
    for (const [k, value] of strengths) {
      for (const d of dampings) {
        const b = springStable(value, d);
        if (!b.ok) {
          c.fail(
            'CONFIG_CLOTH_SPRING_STABLE',
            `${path}.strength.${k}`,
            `is ${value}${st === null ? " (the recipe's default)" : ''}; at damping ${d}, rig-c's default fps 60 and mass 1, k = strength·massInverse·step² = ${pyRound(b.k, 6)}, and a spring is stable only below 2(1 + damping^(60·step)) = ${pyRound(b.bound, 6)} — lower the strength`,
          );
        }
      }
    }
    for (const k of ['wind', 'gravity'] as const) {
      if (!(k in r)) continue;
      const pair = r[k];
      if (!Array.isArray(pair) || pair.length !== 2 || !Object.hasOwn(pair, 0) || !Object.hasOwn(pair, 1) || !pair.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) {
        c.fail('CONFIG_FIELD_TYPE', `${path}.${k}`, `is ${show(pair)}; [root, tip], two numbers at or above 0 — the ${k} response of a path's first link and of its last — is required`);
        continue;
      }
      if ((pair[1] as number) < (pair[0] as number)) {
        c.fail('CONFIG_CLOTH_RESPONSE_GROWS_TO_TIP', `${path}.${k}`, `is [${pair[0]}, ${pair[1]}]; the response grows from the root to the tip, where the motion accumulates down the chain, so tip >= root is required`);
      }
    }
    if ('translate' in r && c.number(`${path}.translate`, r.translate, 'unit') && r.translate === 0) {
      c.fail('CONFIG_FIELD_TYPE', `${path}.translate`, 'is 0; a mix above 0 and at most 1 is required (leave translate out for none)');
    }
    const checkPartList = (fieldPath: string, list: Json): void => {
      if (!c.array(fieldPath, list, true)) return;
      const seen = new Set<string>();
      (list as Json[]).forEach((item, i) => {
        if (c.string(`${fieldPath}[${i}]`, item)) {
          const s = item as string;
          if (seen.has(s)) {
            c.fail('CONFIG_CLOTH_PARTS_UNIQUE', `${fieldPath}[${i}]`, `repeats "${s}"; each part in the list must be named once, in order from root to tip`);
          }
          seen.add(s);
        }
      });
    };
    if ('part' in r && 'parts' in r) {
      c.fail('CONFIG_CLOTH_PARTS_UNIQUE', `${path}.parts`, 'is declared beside part; declare either parts (a list of parts from root to tip) or part, not both');
    }
    if ('part' in r) {
      if (Array.isArray(r.part)) {
        checkPartList(`${path}.part`, r.part);
      } else if (tag !== 'bottomwear' && !sleeve) {
        c.fail('CONFIG_CLOTH_PART_ON_BOTTOMWEAR', `${path}.part`, `is declared on "${tag}"; part hands the skirt's recipe (bottomwear) to a topwear part or its cut skirt piece (a dress) — leave it out here`);
      } else c.string(`${path}.part`, r.part);
    }
    if ('parts' in r) {
      checkPartList(`${path}.parts`, r.parts);
    }
    if ('swing' in r) {
      if (tag !== 'bottomwear') {
        c.fail('CONFIG_CLOTH_SWING_SCALE_PER_TREE', `${path}.swing`, `is declared on "${tag}"; the shared swing is the skirt's (bottomwear) — leave it out here`);
      } else {
        const sw = read.swing(`${path}.swing`, r.swing);
        if (sw !== null && 'scales' in sw && c.array(`${path}.swing.scales`, sw.scales, true)) {
          const scales = sw.scales as Json[];
          scales.forEach((n, i) => c.number(`${path}.swing.scales[${i}]`, n, 'positive'));
          if (chains !== null && scales.length !== chains) {
            c.fail('CONFIG_CLOTH_SWING_SCALE_PER_TREE', `${path}.swing.scales`, `holds ${scales.length} scale(s) and chains is ${chains}; one scale per tree, in tree order across the piece, is required`);
          }
        }
      }
    }
  }
}
