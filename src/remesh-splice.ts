import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Problem } from './errors.ts';
import { jsonValueSpan } from './meshdraft.ts';
import { rigJsonText } from './rig.ts';
import { type FileTree, type MeshCounts, type Json, isRecord, sha256, bytesEqual, text, bytesOf } from './remesh-tree.ts';

/** The first leaf at which `a` and `b` differ, as `path: a vs b`, or null when they are equal as JSON. */
export function firstDifference(a: unknown, b: unknown, at = ''): string | null {
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (i >= a.length || i >= b.length) return `${at}[${i}]: ${i >= a.length ? 'absent' : JSON.stringify(a[i])} vs ${i >= b.length ? 'absent' : JSON.stringify(b[i])}`;
      const d = firstDifference(a[i], b[i], `${at}[${i}]`);
      if (d !== null) return d;
    }
    return null;
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    for (const k of keys) {
      const p = at === '' ? k : `${at}.${k}`;
      const hasA = Object.hasOwn(a, k), hasB = Object.hasOwn(b, k);
      if (!hasA || !hasB) return `${p}: ${hasA ? JSON.stringify(a[k]) : 'absent'} vs ${hasB ? JSON.stringify(b[k]) : 'absent'}`;
      const d = firstDifference(a[k], b[k], p);
      if (d !== null) return d;
    }
    return null;
  }
  return JSON.stringify(a) === JSON.stringify(b) ? null : `${at === '' ? 'the value' : at}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
}

/** The target's attachment in a rig, or undefined: the rig stage names a part's slot and attachment after the part. */
export function targetAttachment(rig: Json, part: string): unknown {
  const skins = rig.skins;
  if (!isRecord(skins) || !isRecord(skins.default) || !Object.hasOwn(skins.default, part) || !isRecord(skins.default[part])) return undefined;
  const slot = skins.default[part];
  return Object.hasOwn(slot, part) ? slot[part] : undefined;
}

export function meshCounts(att: unknown): MeshCounts {
  const a = att as { uvs: number[]; triangles: number[]; hull: number };
  return { vertices: a.uvs.length / 2, triangles: a.triangles.length / 3, hull: a.hull };
}

/**
 * Step 2: the part is a mesh of the rig and an entry of the config, and nothing in the rig is bound to its vertex
 * list — no `linkedmesh` borrowing it, no `deform` timeline on it. A physics constraint drives bones, which the remesh
 * does not change,, so it is not a closure here; what check reads of it is check's to state ({@link checkScope}).
 */
export function targetProblems(rig: Json, motion: Json, configMeshes: Readonly<Record<string, unknown>>, part: string): Problem[] {
  const out: Problem[] = [];
  const att = targetAttachment(rig, part);
  if (!isRecord(att) || att.type !== 'mesh') {
    out.push({ code: 'REMESH_TARGET_MESH', object: `rig.json skins.default.${part}.${part}`, detail: `is ${att === undefined ? 'absent' : isRecord(att) ? `a ${typeof att.type === 'string' ? att.type : 'region'} attachment` : 'not an attachment'}; a mesh attachment is required — only a mesh is remeshed` });
  }
  if (!Object.hasOwn(configMeshes, part)) {
    out.push({ code: 'REMESH_TARGET_MESH', object: `config meshes.${part}`, detail: `is absent (the config meshes ${Object.keys(configMeshes).join(', ') || 'nothing'}); the input's target must be a mesh the config states, so the baseline can reproduce it` });
  }
  const skins = isRecord(rig.skins) ? rig.skins : {};
  for (const [skin, slots] of Object.entries(skins)) {
    if (!isRecord(slots)) continue;
    for (const [slot, atts] of Object.entries(slots)) {
      if (!isRecord(atts)) continue;
      for (const [name, a] of Object.entries(atts)) {
        if (!isRecord(a) || a.source !== part || (a.type !== 'linkedmesh' && a.type !== 'mesh')) continue;
        const from = typeof a.slot === 'string' ? a.slot : slot;
        const fromSkin = typeof a.skin === 'string' ? a.skin : 'default';
        if (from === part && fromSkin === 'default') {
          out.push({ code: 'REMESH_TARGET_CLOSED', object: `rig.json skins.${skin}.${slot}.${name}`, detail: `is a linked mesh whose source is "${part}"; it borrows the vertex list the remesh replaces, so the request is refused rather than leaving it pointing into a mesh it no longer describes` });
        }
      }
    }
  }
  const animations = isRecord(motion.animations) ? motion.animations : {};
  for (const [anim, a] of Object.entries(animations)) {
    const deform = isRecord(a) && Array.isArray(a.deform) ? a.deform : [];
    deform.forEach((t: unknown, i: number) => {
      if (isRecord(t) && t.slot === part && t.attachment === part && (t.skin === undefined || t.skin === 'default')) {
        out.push({ code: 'REMESH_TARGET_CLOSED', object: `motion.json animations.${anim}.deform[${i}]`, detail: `keys a deform timeline on "${part}"; its vertices are indexed into the mesh the remesh replaces, so the request is refused rather than leaving the timeline indexing a different mesh` });
      }
    });
  }
  return out;
}

/** A rig build's files, read off the directory `rigStage` wrote. */
export interface Built {
  rig: Json;
  rigText: string;
  motionText: string;
  report: Json[];
  image: Uint8Array | null;
}

export function readBuilt(dir: string, part: string): Built {
  const rigText = readFileSync(join(dir, 'rig.json'), 'utf8');
  const png = join(dir, 'images', `${part}.png`);
  return {
    rig: JSON.parse(rigText) as Json,
    rigText,
    motionText: readFileSync(join(dir, 'motion.json'), 'utf8'),
    report: JSON.parse(readFileSync(join(dir, 'mesh_report.json'), 'utf8')) as Json[],
    image: existsSync(png) ? new Uint8Array(readFileSync(png)) : null,
  };
}

export const rowOf = (report: readonly Json[], part: string): Json | undefined => report.find((r) => r.part === part);

/**
 * Step 3: what the config as written reproduces of the input — the target's attachment, image and report row, the
 * bones, and (for an `auto` request, whose motion gate reads the config's idle) the motion. Each difference names
 * its first leaf.
 */
export function baselineProblems(input: { rig: Json; motionText: string; report: readonly Json[]; image: Uint8Array | undefined }, base: Built, part: string, auto: boolean): Problem[] {
  const out: Problem[] = [];
  const miss = (object: string, what: string): void => {
    out.push({ code: 'REMESH_BASELINE_MISMATCH', object, detail: `the config as written does not reproduce the input here (${what}); a target the producer cannot reproduce is not one it can re-fit with every other byte kept, so the input is refused rather than spliced` });
  };
  const att = firstDifference(targetAttachment(input.rig, part), targetAttachment(base.rig, part));
  if (att !== null) miss(`rig.json skins.default.${part}.${part}`, `input vs rebuilt: ${att}`);
  if (!bytesEqual(input.image, base.image)) miss(`images/${part}.png`, `input ${input.image === undefined ? 'absent' : `${input.image.length} bytes`} vs rebuilt ${base.image === null ? 'absent' : `${base.image.length} bytes`}${input.image !== undefined && base.image !== null ? ', not the same bytes' : ''}`);
  const row = firstDifference(rowOf(input.report, part), rowOf(base.report, part));
  if (row !== null) miss(`mesh_report.json row "${part}"`, `input vs rebuilt: ${row}`);
  const bones = firstDifference(input.rig.bones, base.rig.bones, 'bones');
  if (bones !== null) miss('rig.json bones', `input vs rebuilt: ${bones} — the target's weights bind to these bones`);
  if (auto && input.motionText !== base.motionText) miss('motion.json', `input vs rebuilt: ${firstDifference(JSON.parse(input.motionText), JSON.parse(base.motionText)) ?? 'the same value, different bytes'} — an auto request's motion gate is measured on the config's idle, which must be the input's`);
  return out;
}

/** Step 4's second half: what the request may not change beside the target's mesh. */
export function requestHeldProblems(base: Built, cand: Built, part: string): Problem[] {
  const out: Problem[] = [];
  const held = (object: string, what: string): void => {
    out.push({ code: 'REMESH_REQUEST_HELD', object, detail: `the request changes it (${what}); a remesh changes one part's mesh and nothing else, so the request is refused — state it as a config change and rebuild instead` });
  };
  const bones = firstDifference(base.rig.bones, cand.rig.bones, 'bones');
  if (bones !== null) held('rig.json bones', `rebuilt vs requested: ${bones}`);
  if (base.motionText !== cand.motionText) held('motion.json', `rebuilt vs requested: ${firstDifference(JSON.parse(base.motionText), JSON.parse(cand.motionText)) ?? 'the same value, different bytes'}`);
  if (!bytesEqual(base.image, cand.image)) held(`images/${part}.png`, 'the requested build draws the part from different bytes');
  return out;
}

/**
 * Step 5: the revision — the input tree with `rig.json`'s target attachment and `mesh_report.json`'s target row
 * replaced. Every other entry is the input's own bytes, by reference.
 */
export function splice(input: FileTree, part: string, attachment: unknown, row: Json): FileTree {
  const rig = JSON.parse(text(input.get('rig.json') as Uint8Array)) as { skins: { default: Record<string, Record<string, unknown>> } };
  rig.skins.default[part] = { ...rig.skins.default[part], [part]: attachment };
  const report = (JSON.parse(text(input.get('mesh_report.json') as Uint8Array)) as Json[]).map((r) => (r.part === part ? row : r));
  const out: FileTree = new Map(input);
  out.set('rig.json', bytesOf(rigJsonText(rig)));
  out.set('mesh_report.json', bytesOf(rigJsonText(report)));
  return out;
}

/** The selftest's plant: the first uv of `part`'s attachment in the revision nudged by 1/1024. */
export function perturbed(tree: FileTree, part: string): FileTree {
  const rig = JSON.parse(text(tree.get('rig.json') as Uint8Array)) as Json;
  const att = targetAttachment(rig, part) as { uvs: number[] } | undefined;
  if (att === undefined) throw new Error(`perturbed: the rig has no attachment "${part}"`);
  att.uvs[0] += 1 / 1024;
  return new Map(tree).set('rig.json', bytesOf(rigJsonText(rig)));
}

/**
 * Where a rig's text differs outside the target attachment, by attachment (`skins.<skin>.<slot>.<attachment>`) or by
 * top-level key, so a moved neighbour is named as the part it is.
 */
function movedOutside(a: Json, b: Json, part: string): Array<{ where: string; diff: string }> {
  const strip = (r: Json): Json => {
    const c = JSON.parse(JSON.stringify(r)) as Json;
    const def = (c.skins as Json | undefined)?.default as Record<string, Json> | undefined;
    if (def?.[part] !== undefined) delete def[part][part];
    return c;
  };
  const x = strip(a);
  const y = strip(b);
  const out: Array<{ where: string; diff: string }> = [];
  for (const k of [...new Set([...Object.keys(x), ...Object.keys(y)])]) {
    if (k !== 'skins') {
      const d = firstDifference(x[k], y[k], k);
      if (d !== null) out.push({ where: k, diff: d });
      continue;
    }
    const sx = isRecord(x.skins) ? x.skins : {};
    const sy = isRecord(y.skins) ? y.skins : {};
    for (const skin of [...new Set([...Object.keys(sx), ...Object.keys(sy)])]) {
      const px = isRecord(sx[skin]) ? (sx[skin] as Json) : {};
      const py = isRecord(sy[skin]) ? (sy[skin] as Json) : {};
      for (const slot of [...new Set([...Object.keys(px), ...Object.keys(py)])]) {
        const ax = isRecord(px[slot]) ? (px[slot] as Json) : {};
        const ay = isRecord(py[slot]) ? (py[slot] as Json) : {};
        for (const name of [...new Set([...Object.keys(ax), ...Object.keys(ay)])]) {
          const where = `skins.${skin}.${slot}.${name}`;
          const d = firstDifference(ax[name], ay[name], where);
          if (d !== null) out.push({ where, diff: d });
        }
      }
    }
  }
  return out;
}

/**
 * Step 6, the preserve assertion: every file of the input but `rig.json` and `mesh_report.json` byte-identical in the
 * revision and none added or dropped; `rig.json` byte-identical outside the target attachment's text, every moved
 * attachment named; every row of `mesh_report.json` but the target's identical, the moved part named.
 */
export function preservedProblems(input: FileTree, revision: FileTree, part: string): Problem[] {
  const out: Problem[] = [];
  const moved = (object: string, detail: string): void => {
    out.push({ code: 'REMESH_PRESERVED', object, detail: `${detail}; a remesh carries every byte but the target's mesh over from the input, so nothing is written` });
  };
  for (const path of [...new Set([...input.keys(), ...revision.keys()])].sort()) {
    const a = input.get(path);
    const b = revision.get(path);
    if (a === undefined || b === undefined) {
      moved(path, a === undefined ? 'is in the revision and not in the input' : 'is in the input and not in the revision');
      continue;
    }
    if (path === 'rig.json') {
      const ta = text(a);
      const tb = text(b);
      const sa = jsonValueSpan(ta, ['skins', 'default', part, part]);
      const sb = jsonValueSpan(tb, ['skins', 'default', part, part]);
      if (ta.slice(0, sa.start) === tb.slice(0, sb.start) && ta.slice(sa.end) === tb.slice(sb.end)) continue;
      const where = movedOutside(JSON.parse(ta) as Json, JSON.parse(tb) as Json, part);
      if (where.length === 0) moved('rig.json', `differs from the input outside skins.default.${part}.${part} in its bytes, though not in its value`);
      for (const w of where) moved(`rig.json ${w.where}`, `differs from the input outside the target — input vs revision at ${w.diff}`);
      continue;
    }
    if (path === 'mesh_report.json') {
      const ra = JSON.parse(text(a)) as Json[];
      const rb = JSON.parse(text(b)) as Json[];
      const names = (r: Json[]): string => r.map((x) => String(x.part)).join(',');
      if (names(ra) !== names(rb)) {
        moved('mesh_report.json', `holds rows ${names(rb)} where the input holds ${names(ra)}`);
        continue;
      }
      ra.forEach((x, i) => {
        if (x.part === part) return;
        const d = firstDifference(x, rb[i]);
        if (d !== null) moved(`mesh_report.json row "${String(x.part)}"`, `differs from the input — input vs revision at ${d}`);
      });
      continue;
    }
    if (!bytesEqual(a, b)) moved(path, `is not the input's bytes (input ${a.length} bytes ${sha256(a).slice(0, 12)}…, revision ${b.length} bytes ${sha256(b).slice(0, 12)}…)`);
  }
  return out;
}
