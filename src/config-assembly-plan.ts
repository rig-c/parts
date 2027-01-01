import { type Json, type Check, show, partNameOk, eachDeclared } from './config-check.ts';
import { CROP_EDGES, type CropEdge, PATCH_ALPHAS } from './config-model.ts';
import { checkAssembleRules, checkKeepUnderOccluders, checkRunTag } from './config-assembly.ts';
import type { ObjectReaders } from './config-object-readers.ts';
import {
  type AssemblySourceReaders,
  checkPaintingExtensions,
  checkEdgeSplits,
  checkRequiredHiddenExtent,
  checkOccluders,
  checkTakeLayers,
  checkEditedParts,
  checkEditorReceipts,
} from './config-assembly-sources.ts';

export type CutReaders = ObjectReaders<'cut' | 'cutUnder' | 'cutDraw'>;

export interface AssemblyPlanReaders extends CutReaders, ObjectReaders<'extendBelowCrop' | 'patch' | 'patchDraw'> {
  assemble: (c: Check, value: Json, required: readonly string[]) => ReturnType<Check['object']>;
  sources: AssemblySourceReaders;
}

/**
 * Returns the plan's part names, in plan order, the patches' names, in patch
 * order, and the names the cuts make (`into`), in cut order. `plan` is left
 * out of the generic presence check so that its absence says which command
 * writes one — the step a config without a plan has most likely skipped.
 */
export function validateAssemblePlan(readers: AssemblyPlanReaders, c: Check, v: Json, required: readonly string[]): { parts: string[]; patches: string[]; cuts: string[] } {
  const a = readers.assemble(c, v, required);
  if (a === null) return { parts: [], patches: [], cuts: [] };
  checkAssembleRules(c, a);
  if (required.includes('plan') && !('plan' in a)) {
    c.fail('CONFIG_FIELD_PRESENT', 'config.assemble.plan', 'is absent and required; `assemble --propose-plan` prints one from the two runs — paste its plan and extend_below_crop into config.assemble');
  }
  const p = 'config.assemble';
  if ('rig_scale' in a) c.number(`${p}.rig_scale`, a.rig_scale, 'positive');
  if ('head_face_underfill' in a && typeof a.head_face_underfill !== 'boolean') {
    c.fail('CONFIG_FIELD_TYPE', `${p}.head_face_underfill`, `is ${show(a.head_face_underfill)}; true or false is required`);
  }
  if ('stage_map' in a && typeof a.stage_map !== 'boolean') {
    c.fail('CONFIG_FIELD_TYPE', `${p}.stage_map`, `is ${show(a.stage_map)}; true or false is required`);
  }
  const parts: string[] = [];
  if ('plan' in a && c.array(`${p}.plan`, a.plan, true)) {
    const seenPart = new Map<string, number>();
    const seenSource = new Map<string, number>();
    eachDeclared(c, `${p}.plan`, a.plan, (entry, i) => {
      const at = `${p}.plan[${i}]`;
      if (!(Array.isArray(entry) && entry.length === 3 && typeof entry[0] === 'string')) {
        c.fail('CONFIG_FIELD_TYPE', at, `is ${show(entry)}; [part name, "full" | "head", tag] is required`);
        return;
      }
      const [name, run, tag] = entry as [string, Json, Json];
      if (!partNameOk(name)) c.fail('CONFIG_PART_NAME', at, `names the part ${show(name)}; a part name is a file name, so it may not be empty, start with "." or hold a slash`);
      checkRunTag(c, at, run, tag);
      if (seenPart.has(name)) c.fail('CONFIG_PART_UNIQUE', at, `names the part "${name}" again (first at plan[${seenPart.get(name)}]); each part is one layer`);
      else seenPart.set(name, i);
      const source = `${String(run)}:${String(tag)}`;
      if (seenSource.has(source)) c.fail('CONFIG_PART_UNIQUE', at, `takes ${source} again (first at plan[${seenSource.get(source)}]); one layer makes one part`);
      else seenSource.set(source, i);
      parts.push(name);
    });
  }
  checkKeepUnderOccluders(c, a, parts);
  checkRequiredHiddenExtent(readers.sources, c, a, parts);
  const occluderParts = checkOccluders(readers.sources, c, a, parts);
  if ('extend_painting' in a) checkPaintingExtensions(readers.sources, c, a.extend_painting);
  if ('edge_splits' in a) checkEdgeSplits(readers.sources, c, a.edge_splits, new Set(parts));
  if ('take' in a) checkTakeLayers(readers.sources, c, a.take, parts, a);
  if ('editor_receipts' in a) checkEditorReceipts(readers.sources, c, a.editor_receipts);
  if ('edited_parts' in a) checkEditedParts(readers.sources, c, a.edited_parts, a.plan);
  if ('extend_below_crop' in a && c.array(`${p}.extend_below_crop`, a.extend_below_crop, false)) {
    (a.extend_below_crop as Json[]).forEach((entry, i) => {
      const at = `${p}.extend_below_crop[${i}]`;
      const e = readers.extendBelowCrop(c, at, entry);
      if (e === null) return;
      checkRunTag(c, at, e.run, e.tag);
      if ('edges' in e && c.array(`${at}.edges`, e.edges, true)) {
        const edges = e.edges as Json[];
        edges.forEach((edge, j) => {
          if (typeof edge !== 'string' || !CROP_EDGES.includes(edge as CropEdge)) c.fail('CONFIG_FIELD_TYPE', `${at}.edges[${j}]`, `is ${show(edge)}; left, right, top or bottom is required`);
          else if (edges.indexOf(edge) !== j) c.fail('CONFIG_FIELD_TYPE', `${at}.edges[${j}]`, `repeats ${show(edge)}; each crop edge is declared once`);
        });
        const row = Array.isArray(a.plan) ? a.plan.find(row => Array.isArray(row) && row[0] === e.part) as Json[] | undefined : undefined;
        if (e.run !== 'full' || row?.[1] !== 'head' || row?.[2] !== e.tag) c.fail('CONFIG_NAME_RESOLVES', at, 'explicit crop edges require a head-run plan part and the full-run layer of the same tag');
      }
      if (typeof e.part !== 'string' || !parts.includes(e.part)) {
        c.fail('CONFIG_NAME_RESOLVES', `${at}.part`, `is ${show(e.part)}; a part named in assemble.plan is required`);
      }
    });
  }
  const patches = [...('patches' in a ? checkPatches(readers, c, a.patches, parts, occluderParts) : []), ...occluderParts];
  const cuts = 'cuts' in a ? checkCuts(readers, c, a.cuts, parts, patches) : [];
  return { parts, patches, cuts };
}

/**
 * `assemble.cuts` (issue #170): each entry `{from, into, polygon, draw, overlap}`
 * and optionally `under` (issue #193, a non-empty path string; the assemble
 * stage reads the file) and `under_fill` (issue #360, the one value
 * `"colour"`; whether the cut has an under to fill with is the assemble
 * stage's to judge, since a hidden-art layer can be one), refused field by field. `from` must be a plan part — a cut of a patch or of
 * another cut's piece is refused, so every piece's provenance is one layer and
 * one polygon. `into` is a new part name: not a plan part, not a patch, not
 * another cut's. Returns the names the cuts make, in order.
 */
export function checkCuts(readers: CutReaders, c: Check, v: Json, plan: string[], patches: string[], p = 'config.assemble.cuts'): string[] {
  const names: string[] = [];
  if (!c.array(p, v, false)) return names;
  const seen = new Map<string, number>();
  (v as Json[]).forEach((entry, i) => {
    const at = `${p}[${i}]`;
    const e = readers.cut(c, at, entry);
    if (e === null) return;
    if ('under' in e) {
      if (typeof e.under === 'object' && e.under !== null && !Array.isArray(e.under)) {
        const u = readers.cutUnder(c, `${at}.under`, e.under);
        if (u !== null && 'plate' in u) c.string(`${at}.under.plate`, u.plate);
      } else if (!(typeof e.under === 'string' && e.under !== '')) {
        c.fail('CONFIG_FIELD_TYPE', `${at}.under`, `is ${show(e.under)}; a non-empty path to a PNG or {"plate": "<dir>"} is required, relative to the config's directory — the image of what lies under the piece, in rig pixels over the polygon's bounding box, or a comfy plate --mode occluder output directory`);
      }
    }
    if ('under_fill' in e && e.under_fill !== 'colour') {
      c.fail('CONFIG_FIELD_TYPE', `${at}.under_fill`, `is ${show(e.under_fill)}; "colour" is required — the base takes the under's colour and keeps the alpha the cut removed, so its silhouette does not grow; leave under_fill out for the under's colour and alpha`);
    }
    if ('overlap' in e && !(typeof e.overlap === 'number' && Number.isInteger(e.overlap) && e.overlap >= 0)) {
      c.fail('CONFIG_FIELD_TYPE', `${at}.overlap`, `is ${show(e.overlap)}; a non-negative integer of rig pixels is required — the band inside the cut's edge the part keeps under the piece, 0 for none`);
    }
    if ('from' in e && (typeof e.from !== 'string' || !plan.includes(e.from))) {
      c.fail('CONFIG_NAME_RESOLVES', `${at}.from`, `is ${show(e.from)}; a part named in assemble.plan is required — a cut takes pixels out of one plan part's layer`);
    }
    if ('into' in e && c.string(`${at}.into`, e.into)) {
      const name = e.into;
      if (!partNameOk(name)) c.fail('CONFIG_PART_NAME', `${at}.into`, `names the part ${show(name)}; a part name is a file name, so it may not be empty, start with "." or hold a slash`);
      if (plan.includes(name)) c.fail('CONFIG_PART_UNIQUE', `${at}.into`, `names the part "${name}", which assemble.plan[${plan.indexOf(name)}] already makes; a cut makes a part of its own`);
      else if (patches.includes(name)) c.fail('CONFIG_PART_UNIQUE', `${at}.into`, `names the part "${name}", which assemble.patches[${patches.indexOf(name)}] already makes; a cut makes a part of its own`);
      else if (seen.has(name)) c.fail('CONFIG_PART_UNIQUE', `${at}.into`, `names the part "${name}" again (first at cuts[${seen.get(name)}])`);
      else seen.set(name, i);
      names.push(name);
    }
    if ('polygon' in e) {
      const g = e.polygon;
      const point = (q: Json): boolean => Array.isArray(q) && q.length === 2 && q.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0);
      if (!(Array.isArray(g) && g.length >= 3 && g.every(point))) {
        c.fail('CONFIG_FIELD_TYPE', `${at}.polygon`, `is ${show(g)}; at least three [x, y] points in non-negative integer rig pixels are required`);
      }
    }
    if ('draw' in e) {
      const d = e.draw;
      if (d === 'back' || d === 'front') return;
      if (typeof d === 'object' && d !== null && !Array.isArray(d)) {
        const o = readers.cutDraw(c, `${at}.draw`, d);
        if (o !== null && 'before' in o && (typeof o.before !== 'string' || !plan.includes(o.before))) {
          c.fail('CONFIG_NAME_RESOLVES', `${at}.draw.before`, `is ${show(o.before)}; a part named in assemble.plan is required`);
        }
        return;
      }
      c.fail('CONFIG_FIELD_TYPE', `${at}.draw`, `is ${show(d)}; "back", "front" or {"before": "<plan part>"} is required`);
    }
  });
  return names;
}

/**
 * `assemble.patches`: each entry `{name, box, alpha, draw}`, refused field by
 * field. What the config alone cannot know — whether the box lies inside the
 * rig, whether the rule leaves any pixel — the assemble stage refuses
 * (`ASSEMBLE_PATCH_BOX_INSIDE`, `ASSEMBLE_PATCH_OPAQUE`). Returns the patch
 * names, in order.
 */
function checkPatches(readers: AssemblyPlanReaders, c: Check, v: Json, plan: string[], occluderParts: readonly string[] = []): string[] {
  const p = 'config.assemble.patches';
  const names: string[] = [];
  if (!c.array(p, v, false)) return names;
  const seen = new Map<string, number>();
  (v as Json[]).forEach((entry, i) => {
    const at = `${p}[${i}]`;
    // `bone` is the field a reader expects here, and the answer is a place
    // that already exists: one place for a region's bone, not two.
    let fields = entry;
    if (typeof entry === 'object' && entry !== null && !Array.isArray(entry) && 'bone' in entry) {
      c.fail('CONFIG_KEY_KNOWN', `${at}.bone`, 'is not a field here; a patch is a region, and the bone a region rides is config.regions.<name> — write it there');
      const { bone: _bone, ...rest } = entry as Record<string, Json>;
      fields = rest;
    }
    const e = readers.patch(c, at, fields);
    if (e === null) return;
    if ('name' in e && c.string(`${at}.name`, e.name)) {
      const name = e.name;
      if (!partNameOk(name)) c.fail('CONFIG_PART_NAME', `${at}.name`, `names the part ${show(name)}; a part name is a file name, so it may not be empty, start with "." or hold a slash`);
      if (plan.includes(name)) c.fail('CONFIG_PART_UNIQUE', `${at}.name`, `names the part "${name}", which assemble.plan[${plan.indexOf(name)}] already makes; a patch is a part of its own`);
      else if (occluderParts.includes(name)) c.fail('CONFIG_PART_UNIQUE', `${at}.name`, `names the part "${name}", which assemble.occluders already makes; a patch is a part of its own`);
      else if (seen.has(name)) c.fail('CONFIG_PART_UNIQUE', `${at}.name`, `names the part "${name}" again (first at patches[${seen.get(name)}])`);
      else seen.set(name, i);
      names.push(name);
    }
    if ('box' in e) {
      const b = e.box;
      const ints = Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0);
      if (!ints) c.fail('CONFIG_FIELD_TYPE', `${at}.box`, `is ${show(b)}; [x0, y0, x1, y1] in non-negative integer rig pixels is required`);
      else {
        const [x0, y0, x1, y1] = b as number[];
        if (!(x1 > x0 && y1 > y0)) c.fail('CONFIG_PATCH_BOX', `${at}.box`, `is [${x0}, ${y0}, ${x1}, ${y1}], ${x1 - x0}x${y1 - y0}; a non-empty box is required (x1 > x0 and y1 > y0; x1 and y1 are exclusive)`);
      }
    }
    if ('alpha' in e && !(PATCH_ALPHAS as readonly Json[]).includes(e.alpha)) {
      c.fail('CONFIG_FIELD_TYPE', `${at}.alpha`, `is ${show(e.alpha)}; one of ${PATCH_ALPHAS.map((r) => `"${r}"`).join(', ')} is required — "silhouette" takes the painting's figure inside the box, "box" the whole box`);
    }
    if ('draw' in e) {
      const d = e.draw;
      if (d === 'back' || d === 'front') return;
      if (typeof d === 'object' && d !== null && !Array.isArray(d)) {
        const o = readers.patchDraw(c, `${at}.draw`, d);
        if (o !== null && 'before' in o && (typeof o.before !== 'string' || !plan.includes(o.before))) {
          c.fail('CONFIG_NAME_RESOLVES', `${at}.draw.before`, `is ${show(o.before)}; a part named in assemble.plan is required`);
        }
        return;
      }
      c.fail('CONFIG_FIELD_TYPE', `${at}.draw`, `is ${show(d)}; "back", "front" or {"before": "<plan part>"} is required`);
    }
  });
  return names;
}
