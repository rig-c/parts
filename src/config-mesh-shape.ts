import { GRID, MAX_SIDE } from './contour.ts';
import { type Json, type Check, show } from './config-check.ts';
import {
  type Point,
  DEFAULT_BUST_ALPHA,
  DEFAULT_BUST_CLEARANCE,
  DEFAULT_BUST_BONE_R,
  DEFAULT_BUST_BONE_L,
} from './config-model.ts';
import { bustClearanceDetail } from './config-mesh.ts';
import type { ObjectReaders } from './config-object-readers.ts';

export interface MeshShapeReaders extends ObjectReaders<
  'contour' | 'bust' | 'automatic' | 'boundaryRuns' | 'autoMotion' | 'selection' | 'autoSource' | 'fit' | 'targets'
  | 'autoInfluences' | 'protect'
> {
  contourRegion: (c: Check, path: string, value: Json, own: readonly string[]) => ReturnType<Check['object']>;
  residual: (c: Check, at: string, m: Record<string, Json>) => ReturnType<Check['object']>;
  budget: (c: Check, at: string, o: Record<string, Json>) => ReturnType<Check['object']>;
  autoRegion: (c: Check, path: string, value: Json, own: readonly string[]) => ReturnType<Check['object']>;
  shapeFields: (shape: Json) => string[];
}

/**
 * `meshes.<part>.contour` (issue #84). `tolerance`, `margin` and `spacing` are
 * required — nothing is defaulted; `maxEdge`, `budget`, `stray` and `regions` are
 * optional, and an absent one is "none", not a guessed value. What the outline
 * itself refuses (a band that folds a polygon, a spacing whose keep radius
 * snaps to nothing) is `src/contour.ts`'s, at the rig stage, in its words;
 * what is read here is the shape of the block, the bone each region names, and
 * the grid every region number must sit on.
 */
export function checkContour(readers: MeshShapeReaders, c: Check, at: string, v: Json, bones: Set<string>): void {
  const o = readers.contour(c, at, v);
  if (o === null) return;
  if ('tolerance' in o) c.number(`${at}.tolerance`, o.tolerance, 'non-negative');
  if ('margin' in o && c.number(`${at}.margin`, o.margin, 'non-negative') && (o.margin as number) > 0 && (o.margin as number) < 1) {
    c.fail('CONFIG_FIELD_TYPE', `${at}.margin`, `is ${o.margin as number}; 0, or 1 px or more, is required — the outline's silhouette grows by the pixels whose centre lies within the margin of an art pixel's centre, and none lies closer than 1 px, so a margin under 1 px would add nothing`);
  }
  if ('spacing' in o) c.number(`${at}.spacing`, o.spacing, 'positive');
  if ('maxEdge' in o) c.number(`${at}.maxEdge`, o.maxEdge, 'positive');
  if ('budget' in o) c.int(`${at}.budget`, o.budget, 3);
  if ('stray' in o) c.int(`${at}.stray`, o.stray, 0);
  if ('bridges' in o && o.bridges !== true) c.fail('CONFIG_FIELD_TYPE', `${at}.bridges`, `is ${show(o.bridges)}; true is required (every island joined into one outline by bridges, issue #326) — remove the field for the one-island rule`);
  const onGrid = (path: string, n: Json, rule: 'any' | 'positive' | 'non-negative'): void => {
    if (!c.number(path, n, rule)) return;
    const v2 = n as number;
    if (!Number.isInteger(v2 * GRID) || Math.abs(v2) > MAX_SIDE) {
      c.fail('CONFIG_FIELD_TYPE', path, `is ${v2}; a multiple of 1/${GRID} px within ±${MAX_SIDE} px is required — a region's weight is 1 inside it and 0 past its band, and those two are decided exactly on that grid`);
    }
  };
  const names = new Set<string>();
  if ('regions' in o && c.array(`${at}.regions`, o.regions, false)) {
    (o.regions as Json[]).forEach((rv, i) => {
      const rat = `${at}.regions[${i}]`;
      const shape = typeof rv === 'object' && rv !== null && !Array.isArray(rv) ? (rv as Record<string, Json>).shape : undefined;
      const own = readers.shapeFields(shape);
      const r = readers.contourRegion(c, rat, rv, own);
      if (r === null) return;
      if ('shape' in r && own.length === 0) c.fail('CONFIG_FIELD_TYPE', `${rat}.shape`, `is ${show(r.shape)}; "circle" (with cx, cy, r) or "polygon" (with points) is required`);
      if ('name' in r && c.string(`${rat}.name`, r.name)) {
        if (names.has(r.name)) c.fail('CONFIG_REGION_NAME_UNIQUE', `${rat}.name`, `"${r.name}" is declared twice in this mesh; each region needs its own name`);
        names.add(r.name);
      }
      if ('bone' in r && (typeof r.bone !== 'string' || !bones.has(r.bone))) {
        c.fail('CONFIG_NAME_RESOLVES', `${rat}.bone`, `is ${show(r.bone)}; a bone config.bones declares is required — the region's control bone`);
      }
      if ('cover' in r && (typeof r.cover !== 'string' || r.cover.length === 0)) {
        c.fail('CONFIG_FIELD_TYPE', `${rat}.cover`, `is ${show(r.cover)}; a non-empty part name is required`);
      }
      if ('falloff' in r && r.falloff !== 'linear') {
        c.fail('CONFIG_FIELD_TYPE', `${rat}.falloff`, `is ${show(r.falloff)}; "linear" is required for the legacy ramp, or leave falloff out to ease the outer half of the band`);
      }
      if ('spacing' in r) c.number(`${rat}.spacing`, r.spacing, 'positive');
      if ('band' in r) onGrid(`${rat}.band`, r.band, 'non-negative');
      if (shape === 'circle') {
        if ('cx' in r) onGrid(`${rat}.cx`, r.cx, 'any');
        if ('cy' in r) onGrid(`${rat}.cy`, r.cy, 'any');
        if ('r' in r) onGrid(`${rat}.r`, r.r, 'positive');
      }
      if (shape === 'polygon' && 'points' in r && c.array(`${rat}.points`, r.points, true)) {
        const pts = r.points as Json[];
        if (pts.length < 3) c.fail('CONFIG_FIELD_TYPE', `${rat}.points`, `has ${pts.length} point(s); 3 or more [x, y] in rig pixels are required`);
        pts.forEach((p, k) => {
          if (!c.point(`${rat}.points[${k}]`, p)) return;
          onGrid(`${rat}.points[${k}][0]`, (p as Point)[0], 'any');
          onGrid(`${rat}.points[${k}][1]`, (p as Point)[1], 'any');
        });
      }
    });
  }
  if ('bust' in o) {
    const bat = `${at}.bust`;
    const b = readers.bust(c, bat, o.bust);
    if (b === null) return;
    for (const dup of ['bust_r', 'bust_l'] as const) {
      if (names.has(dup)) {
        c.fail('CONFIG_REGION_NAME_UNIQUE', bat, `"${dup}" is declared in both ${at}.regions and ${bat}; give either ${bat} or hand-written bust_r/bust_l in ${at}.regions, not both`);
      }
    }
    let ptsOk = true;
    for (const k of ['apex_r', 'apex_l', 'cleavage'] as const) {
      if (!(k in b)) {
        ptsOk = false;
        continue;
      }
      if (!c.point(`${bat}.${k}`, b[k])) {
        ptsOk = false;
        continue;
      }
      onGrid(`${bat}.${k}[0]`, (b[k] as Point)[0], 'any');
      onGrid(`${bat}.${k}[1]`, (b[k] as Point)[1], 'any');
    }
    let alpha = DEFAULT_BUST_ALPHA;
    let alphaOk = true;
    if ('alpha' in b) {
      if (!c.number(`${bat}.alpha`, b.alpha, 'positive')) alphaOk = false;
      else if ((b.alpha as number) >= 1) {
        c.fail('CONFIG_FIELD_TYPE', `${bat}.alpha`, `is ${b.alpha as number}; a core ratio in (0, 1) is required (default ${DEFAULT_BUST_ALPHA})`);
        alphaOk = false;
      } else alpha = b.alpha as number;
    }
    let clearance = DEFAULT_BUST_CLEARANCE;
    let clearanceOk = true;
    if ('clearance' in b) {
      if (!c.number(`${bat}.clearance`, b.clearance, 'any')) clearanceOk = false;
      else clearance = b.clearance as number;
    }
    if ('spacing' in b) c.number(`${bat}.spacing`, b.spacing, 'positive');
    for (const [k, def, regName] of [
      ['bone_r', DEFAULT_BUST_BONE_R, 'bust_r'],
      ['bone_l', DEFAULT_BUST_BONE_L, 'bust_l'],
    ] as const) {
      const bone = k in b ? b[k] : def;
      if (typeof bone !== 'string' || !bones.has(bone)) {
        c.fail('CONFIG_NAME_RESOLVES', `${bat}.${k}`, `is ${show(bone)}; a bone config.bones declares is required — ${regName}'s control bone`);
      }
    }
    if (ptsOk && alphaOk && clearanceOk) {
      const detail = bustClearanceDetail({ apex_r: b.apex_r as Point, apex_l: b.apex_l as Point, cleavage: b.cleavage as Point }, alpha, clearance);
      if (detail !== null) c.fail('CONFIG_BUST_CLEARANCE', `${bat}.clearance`, detail);
    }
  }
}

/**
 * `meshes.<part>.auto` (issue #126, item 2). Every number is required and
 * read as rig-c's contract types it (docs/MESH_REDUCTION.md §1, §5, §6):
 * nothing is defaulted, nothing is read off the image. The two absences that
 * mean something are stated: `protect` and each of its fields may be left out
 * — `hull` is then false (P20, the default the agreement fixed for parts's
 * policy), each list empty and `weightJump` null (no such protection, which
 * the report echoes) — and `regions` and `source.stray` may be left out, as in
 * the contour mode. `motion` is required (issue #126 item 3), and inside it
 * `maxLocalDeformation`; `maxStretch`, `minStretch`, `deformMayFold` and
 * `gradation` may be left out (`AutoMotionSpec`). What only rig-c can judge (a region bound under one
 * texel, a region outside the art, a protected vertex index the source does
 * not have) is its refusal at the rig stage, in its words.
 */
export function checkAuto(readers: MeshShapeReaders, c: Check, at: string, v: Json, bones: Set<string>): void {
  const o = readers.automatic(c, at, v);
  if (o === null) return;
  // Stage B (rigc#1271): three opt-ins, each absent = not sent; a value is exactly one rig-c accepts, or it is refused by name.
  if ('boundaryRuns' in o) {
    const b = readers.boundaryRuns(c, `${at}.boundaryRuns`, o.boundaryRuns);
    if (b !== null && 'maxVertices' in b) c.int(`${at}.boundaryRuns.maxVertices`, b.maxVertices, 2);
  }
  if ('retriangulate' in o && o.retriangulate !== 'delaunay') {
    c.fail('CONFIG_FIELD_TYPE', `${at}.retriangulate`, `is ${show(o.retriangulate)}; "delaunay" is required (the one post-pass rig-c offers), or leave the field out for the triangles the removals leave`);
  }
  if ('removalOrder' in o && o.removalOrder !== 'deformation-load') {
    c.fail('CONFIG_FIELD_TYPE', `${at}.removalOrder`, `is ${show(o.removalOrder)}; "deformation-load" is required (the one order rig-c offers besides its default), or leave the field out for ascending source index`);
  }
  if ('motion' in o) {
    const m = readers.autoMotion(c, `${at}.motion`, o.motion);
    if (m !== null) {
      // issue #126 (rigc#1295): the skinning residual veto, opt-in; its bound is the author's number, never defaulted.
      if ('residual' in m) {
        const res = readers.residual(c, at, m);
        if (res !== null && 'maxResidual' in res) c.number(`${at}.motion.residual.maxResidual`, res.maxResidual, 'non-negative');
      }
      // issue #148: the multi-interval selection, opt-in; its budget is the author's whole number, never defaulted.
      if ('selection' in m) {
        const sel = readers.selection(c, `${at}.motion.selection`, m.selection);
        if (sel !== null) {
          if ('policy' in sel && sel.policy !== 'multi-interval') {
            c.fail('CONFIG_FIELD_TYPE', `${at}.motion.selection.policy`, `is ${show(sel.policy)}; "multi-interval" is required (the one policy besides the bisection), or leave selection out for the bisection`);
          }
          if ('maxProbes' in sel) c.int(`${at}.motion.selection.maxProbes`, sel.maxProbes, 1);
        }
      }
      // rigc#1291: the author's G, a number at or above 0, or null (sent as null: Δ not measured); never derived.
      if ('gradation' in m && m.gradation !== null) c.number(`${at}.motion.gradation`, m.gradation, 'non-negative');
      if ('maxLocalDeformation' in m) c.number(`${at}.motion.maxLocalDeformation`, m.maxLocalDeformation, 'non-negative');
      if ('maxStretch' in m) c.number(`${at}.motion.maxStretch`, m.maxStretch, 'non-negative');
      if ('minStretch' in m) c.number(`${at}.motion.minStretch`, m.minStretch, 'non-negative');
      if ('deformMayFold' in m && typeof m.deformMayFold !== 'boolean') c.fail('CONFIG_FIELD_TYPE', `${at}.motion.deformMayFold`, `is ${show(m.deformMayFold)}; true or false is required`);
    }
  }
  if ('source' in o) {
    const s = readers.autoSource(c, `${at}.source`, o.source);
    if (s !== null) {
      if ('tolerance' in s) c.number(`${at}.source.tolerance`, s.tolerance, 'non-negative');
      if ('margin' in s && c.number(`${at}.source.margin`, s.margin, 'non-negative') && (s.margin as number) > 0 && (s.margin as number) < 1) {
        c.fail('CONFIG_FIELD_TYPE', `${at}.source.margin`, `is ${s.margin as number}; 0, or 1 px or more, is required — the source's silhouette grows by the pixels whose centre lies within the margin of an art pixel's centre, and none lies closer than 1 px`);
      }
      if ('spacing' in s) c.number(`${at}.source.spacing`, s.spacing, 'positive');
      if ('stray' in s) c.int(`${at}.source.stray`, s.stray, 0);
    }
  }
  const fit = (path: string, f: Json): void => {
    const b = readers.fit(c, path, f);
    if (b === null) return;
    if ('minCoverage' in b) c.number(`${path}.minCoverage`, b.minCoverage, 'unit');
    // A bound may be declared absent with null: rig-c (from 2.21.0) measures
    // and reports it as `undeclared` and gates nothing on it. Left out, it is
    // refused above (CONFIG_FIELD_PRESENT), as rig-c refuses it too.
    for (const k of ['maxOvershoot', 'maxUndercut'] as const) {
      if (!(k in b) || b[k] === null) continue;
      const v = b[k];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
        c.fail('CONFIG_FIELD_TYPE', `${path}.${k}`, `is ${show(v)}; a number at or above 0, or null (declared absent: measured and reported, not bounded), is required`);
      }
    }
  };
  if ('sourceBounds' in o) fit(`${at}.sourceBounds`, o.sourceBounds);
  if ('targets' in o) {
    const t = readers.targets(c, `${at}.targets`, o.targets);
    if (t !== null) {
      if ('artFit' in t) fit(`${at}.targets.artFit`, t.artFit);
      if ('maxBoundaryDeviation' in t) c.number(`${at}.targets.maxBoundaryDeviation`, t.maxBoundaryDeviation, 'non-negative');
      if ('minAngle' in t) c.number(`${at}.targets.minAngle`, t.minAngle, 'non-negative');
    }
  }
  if ('influences' in o) {
    const l = readers.autoInfluences(c, `${at}.influences`, o.influences);
    if (l !== null) {
      if ('maxInfluences' in l) c.int(`${at}.influences.maxInfluences`, l.maxInfluences, 1);
      if ('minWeight' in l && c.number(`${at}.influences.minWeight`, l.minWeight, 'non-negative') && (l.minWeight as number) >= 1) {
        c.fail('CONFIG_FIELD_TYPE', `${at}.influences.minWeight`, `is ${l.minWeight as number}; a share at or above 0 and below 1 is required (0 drops only shares that are 0 on the weight grid)`);
      }
    }
  }
  if ('budget' in o) {
    const b = readers.budget(c, at, o);
    if (b !== null && 'maxCandidates' in b) c.int(`${at}.budget.maxCandidates`, b.maxCandidates, 0);
  }
  if ('minArtSamples' in o) c.int(`${at}.minArtSamples`, o.minArtSamples, 1);
  const names = new Set<string>();
  if ('regions' in o && c.array(`${at}.regions`, o.regions, false)) {
    (o.regions as Json[]).forEach((rv, i) => {
      const rat = `${at}.regions[${i}]`;
      const shape = typeof rv === 'object' && rv !== null && !Array.isArray(rv) ? (rv as Record<string, Json>).shape : undefined;
      const own = readers.shapeFields(shape);
      const r = readers.autoRegion(c, rat, rv, own);
      if (r === null) return;
      // issue #155: `bone` and `band` together are the weight-and-density form, neither is the density-only form; one alone is refused.
      if ('band' in r && !('bone' in r)) {
        c.fail('CONFIG_REGION_BAND_NEEDS_BONE', `${rat}.band`, `is ${show(r.band)} and the region names no bone; a band is the falloff of a bone's weight — add "bone", or leave "band" out for a density-only region`);
      }
      if ('bone' in r && !('band' in r)) {
        c.fail('CONFIG_REGION_BONE_NEEDS_BAND', `${rat}.bone`, `is ${show(r.bone)} and the region declares no band; a region that weights a bone needs the band its weight falls off across (0 for a hard edge) — add "band", or leave "bone" out for a density-only region`);
      }
      if ('shape' in r && own.length === 0) c.fail('CONFIG_FIELD_TYPE', `${rat}.shape`, `is ${show(r.shape)}; "circle" (with cx, cy, r) or "polygon" (with points) is required`);
      if ('name' in r && c.string(`${rat}.name`, r.name)) {
        if (names.has(r.name)) c.fail('CONFIG_REGION_NAME_UNIQUE', `${rat}.name`, `"${r.name}" is declared twice in this mesh; each region needs its own name`);
        names.add(r.name);
      }
      if ('bone' in r && (typeof r.bone !== 'string' || !bones.has(r.bone))) {
        c.fail('CONFIG_NAME_RESOLVES', `${rat}.bone`, `is ${show(r.bone)}; a bone config.bones declares is required — the region's control bone`);
      }
      const onGrid = (path: string, n: Json, rule: 'any' | 'positive' | 'non-negative'): void => {
        if (!c.number(path, n, rule)) return;
        const v2 = n as number;
        if (!Number.isInteger(v2 * GRID) || Math.abs(v2) > MAX_SIDE) {
          c.fail('CONFIG_FIELD_TYPE', path, `is ${v2}; a multiple of 1/${GRID} px within ±${MAX_SIDE} px is required — a region's weight is 1 inside it and 0 past its band, and those two are decided exactly on that grid`);
        }
      };
      if ('band' in r) onGrid(`${rat}.band`, r.band, 'non-negative');
      if ('maxEdgeLength' in r) c.number(`${rat}.maxEdgeLength`, r.maxEdgeLength, 'positive');
      if ('transition' in r) c.number(`${rat}.transition`, r.transition, 'non-negative');
      if ('grade' in r) c.number(`${rat}.grade`, r.grade, 'non-negative');
      if ('minArtSamples' in r) c.int(`${rat}.minArtSamples`, r.minArtSamples, 1);
      if (shape === 'circle') {
        if ('cx' in r) onGrid(`${rat}.cx`, r.cx, 'any');
        if ('cy' in r) onGrid(`${rat}.cy`, r.cy, 'any');
        if ('r' in r) onGrid(`${rat}.r`, r.r, 'positive');
      }
      if (shape === 'polygon' && 'points' in r && c.array(`${rat}.points`, r.points, true)) {
        const pts = r.points as Json[];
        if (pts.length < 3) c.fail('CONFIG_FIELD_TYPE', `${rat}.points`, `has ${pts.length} point(s); 3 or more [x, y] in rig pixels are required`);
        pts.forEach((p, k) => {
          if (!c.point(`${rat}.points[${k}]`, p)) return;
          onGrid(`${rat}.points[${k}][0]`, (p as Point)[0], 'any');
          onGrid(`${rat}.points[${k}][1]`, (p as Point)[1], 'any');
        });
      }
    });
  }
  if ('protect' in o) {
    const p = readers.protect(c, `${at}.protect`, o.protect);
    if (p === null) return;
    if ('hull' in p && typeof p.hull !== 'boolean') c.fail('CONFIG_FIELD_TYPE', `${at}.protect.hull`, `is ${show(p.hull)}; true or false is required`);
    if ('vertices' in p && c.array(`${at}.protect.vertices`, p.vertices, false)) (p.vertices as Json[]).forEach((n, k) => c.int(`${at}.protect.vertices[${k}]`, n, 0));
    if ('edges' in p && c.array(`${at}.protect.edges`, p.edges, false)) {
      (p.edges as Json[]).forEach((e, k) => {
        if (!(Array.isArray(e) && e.length === 2 && e.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0))) {
          c.fail('CONFIG_FIELD_TYPE', `${at}.protect.edges[${k}]`, `is ${show(e)}; a pair of source vertex indices [a, b] is required`);
        }
      });
    }
    if ('regionBoundaries' in p && c.array(`${at}.protect.regionBoundaries`, p.regionBoundaries, false)) {
      (p.regionBoundaries as Json[]).forEach((n, k) => {
        if (typeof n !== 'string' || !names.has(n)) c.fail('CONFIG_NAME_RESOLVES', `${at}.protect.regionBoundaries[${k}]`, `is ${show(n)}; the name of a region this mesh declares is required`);
      });
    }
    if ('weightJump' in p && p.weightJump !== null) c.number(`${at}.protect.weightJump`, p.weightJump, 'non-negative');
    if ('influences' in p && c.array(`${at}.protect.influences`, p.influences, false)) {
      (p.influences as Json[]).forEach((n, k) => {
        if (typeof n !== 'string' || !bones.has(n)) c.fail('CONFIG_NAME_RESOLVES', `${at}.protect.influences[${k}]`, `is ${show(n)}; a bone config.bones declares is required`);
      });
    }
  }
}
