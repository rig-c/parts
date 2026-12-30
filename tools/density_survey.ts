#!/usr/bin/env bun
/**
 * Issue #265 Stage A: mesh density over the whole figure, measured on three
 * arms, by two commands per example and one for the page:
 *
 *     bun run fetch-examples                                     # once: examples/{demo,scarf}/inputs
 *     bun tools/density_survey.ts --run --key demo --config examples/demo/config.json \
 *       --inputs examples/demo/inputs --work <dir> > demo.json
 *     bun tools/density_survey.ts --run --key trailer --config <trailer>/inputs/config.json \
 *       --inputs <trailer>/inputs --requirements <trailer>/inputs/requirements.json \
 *       --chain-rows neck,handwear_l,legwear --work <dir> > trailer.json
 *     bun tools/density_survey.ts --page demo.json scarf.json trailer.json > docs/evidence/density-survey.md
 *
 * `<trailer>` is a checkout of https://github.com/rig-c/trailer (its `inputs/`
 * are the painting, both See-through layer sets, the config and the
 * requirements; nothing of it enters this tree).
 *
 * **The arms**, every one through the real `rig-parts build` of this checkout
 * (assemble, rig, rig-c's gate, check) or, for arm 2, the real `rig-parts
 * check` over a rig whose three meshes were replaced:
 *
 * - **arm 0** — the config as tracked.
 * - **arm 1** — one spacing for the figure. B = round(H / c), H the figure's
 *   height in rig px (the union of every assembled part's box, arm 0's
 *   `parts.json`), at c ∈ {@link FIGURE_DIVISORS}. Every `grid` mesh takes
 *   `grid: B`; every `contour` mesh takes background `spacing: B` and keeps its
 *   regions as declared. Nothing else in the config moves ({@link armOneConfig}).
 * - **arm 2** — rows across the chain, on the parts `--chain-rows` names, k ∈
 *   {@link ROW_STATIONS}: arm 0's rig with each named mesh replaced by one built
 *   here ({@link rowMesh}) — the lattice's own outline as arm 0 wrote it, and
 *   interior vertices only on rows across each bound segment at its origin and
 *   at k stations along it, the rule of the contour mode's ribs (issue #188,
 *   `docs/AUTHORING.md` "Ribs along a chain"), each row cut at {@link ROW_SPACING_DIVISOR}'s
 *   spacing; triangulated as a constrained Delaunay triangulation of the outline
 *   and the rows; weighted by the rig stage's own distance rule
 *   (`influences`, `src/weights.ts`) at the mesh's own `r` and segments. A
 *   comparison arm, not a feature: nothing under `src/` builds it.
 *
 * **What each arm reports**: per mesh its triangles, its area (the setup pose's
 * triangles, world units = rig px) and its density relative to the figure's
 * (Σ triangles / Σ area over every mesh); every `check` bar as `check.json`
 * holds it; and the largest posed displacement against arm 0 over the idle
 * ({@link displacement}): every arm-0 and arm-n setup vertex and triangle
 * centroid that lies inside both meshes, carried through both meshes' skinning
 * at every idle frame (`rigc render --geometry`, 12 fps), the largest distance.
 *
 * `--arm3 <group>;<group>…` (Stage A2) runs arm 0 and then arm 3 instead of arms 1 and 2: each group — a
 * comma-separated list of parts, or `grid` for every lattice mesh — switched together
 * ({@link armThreeConfig}) at every T in {@link ARM3_TOLERANCES} and every stations count in
 * {@link ARM3_STATIONS}. Arm 0 then also reports each mesh's art area, for overdraw.
 *
 * `--islands <key> <build dir> <config>` prints, as a Markdown section, per `grid` mesh, its art's 4-connected islands ({@link islandCensus}).
 *
 * `--draft` (Stage B) runs arm 0 and then the drafted figure ({@link draftConfig}); `--page-draft` renders it.
 *
 * `--insert` (Stage C) runs arm 0, the draft and arm 5 at every bound in {@link INSERT_BOUNDS} ({@link insertRig});
 * `--page-insert` renders it.
 *
 * `--auto-table --evidence <dir> --key <k> --work <dir> [--arms base,trace4]` reads `tools/auto_policy_survey.ts`'s kept
 * builds with this tool's instruments ({@link autoTable}); `--page-auto` renders the table.
 *
 * `--reuse` reads back a stage whose output, log and exit a previous run left in
 * `--work` instead of running it again (arm 2's rows are always rebuilt).
 *
 * Output: `--run` prints one JSON document; `--page` prints Markdown. Exit 1 when
 * an input is missing or a control in {@link rowMesh} disagrees with the rig
 * stage; a refused build is a result, recorded with its refusal.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ART_ALPHA } from '../src/mesh.ts';
import { alphaAbove, connectedComponents, readPng } from '../src/raster/index.ts';
import { pyRound } from '../src/round.ts';
import {
  ROOT,
  FIGURE_DIVISORS,
  ROW_STATIONS,
  ROW_SPACING_DIVISOR,
  ARM3_TOLERANCES,
  ARM3_STATIONS,
  ARM3_SPACING,
  type Json,
  type Obj,
  obj,
  arr,
  num,
  str,
  readJson,
  partBoxes,
  figureHeight,
  armOneConfig,
  armThreeConfig,
  draftConfig,
  type RunResult,
  stage,
  stageConfig,
  buildArgs,
  refusals,
  type Geometry,
  renderGeometry,
  meshFigures,
  type DisplacementRow,
  displacement,
  resolveSegments,
} from './density_survey_inputs.ts';
import { type ArmTwoPart, armTwoRig } from './density_survey_rows.ts';
import { INSERT_BOUNDS, INSERT_CAP, JOINT_PX, type InsertPart, insertRig } from './density_survey_insert.ts';
export {
  FIGURE_DIVISORS,
  ROW_STATIONS,
  ROW_SPACING_DIVISOR,
  ARM3_TOLERANCES,
  ARM3_STATIONS,
  ARM3_SPACING,
  type Json,
  type Obj,
  type PartBox,
  partBoxes,
  figureHeight,
  armOneConfig,
  armThreeConfig,
  draftConfig,
  stage,
  type BoneMatrix,
  type RestMesh,
  type Geometry,
  readGeometry,
  renderGeometry,
  locate,
  at,
  type DisplacementRow,
  displacement,
  type P2,
  resolveSegments,
} from './density_survey_inputs.ts';
export {
  orient,
  delaunay,
  type Row,
  type RowMesh,
  rowMesh,
  fitAffine,
  type WeightEntry,
  weightsAt,
  armTwoRig,
  skin,
} from './density_survey_rows.ts';
export { INSERT_BOUNDS, INSERT_CAP, type Insertion, type InsertPart, type ExtraCriterion, insertRig } from './density_survey_insert.ts';

// ---------------------------------------------------------------------------
// one arm, measured
// ---------------------------------------------------------------------------

export interface ArmResult {
  arm: string;
  B: number | null;
  exit: number;
  refusals: string[];
  moved: string[];
  meshes: Array<{ slot: string; triangles: number; vertices: number; hull: number; area: number; art?: number }>;
  gaps?: string[];
  check: Obj | null;
  checkLines: string[];
  displacement: DisplacementRow[];
  armTwo: ArmTwoPart[];
  insert?: InsertPart[];
  error: string | null;
}

function checkLines(log: string): string[] {
  return log
    .split('\n')
    .filter((l) => /^\[check\] {3}(loop:|seam:|[A-Z_]+: )|^\[check\] check:|^check:/.test(l))
    .map((l) => l.replace(/^\[check\] +/, '').slice(0, 400));
}

export function measured(arm: string, B: number | null, dir: string, r: RunResult, moved: string[], base: Geometry | null, armTwo: ArmTwoPart[], art = false, gaps: string[] = []): { result: ArmResult; geometry: Geometry | null } {
  const checkJson = join(dir, 'check', 'check.json');
  const check = existsSync(checkJson) ? obj(readJson(checkJson), checkJson) : null;
  const candidate = join(dir, 'check', 'build');
  let geometry: Geometry | null = null;
  let error: string | null = null;
  if (existsSync(join(candidate, 'skeleton.json'))) {
    const g = renderGeometry(candidate, join(dir, 'render'));
    if (typeof g === 'string') error = g;
    else geometry = g;
  } else error = 'no compiled build to render';
  return {
    result: {
      arm,
      B,
      exit: r.exit,
      refusals: r.exit === 0 ? [] : refusals(r.log).slice(0, 12),
      moved,
      meshes: geometry === null ? [] : meshFigures(geometry, art ? join(dir, 'rig', 'images') : null),
      ...(gaps.length > 0 ? { gaps } : {}),
      check,
      checkLines: checkLines(r.log),
      displacement: geometry === null || base === null ? [] : displacement(base, geometry),
      armTwo,
      error,
    },
    geometry,
  };
}

function runExample(key: string, configPath: string, inputs: string, requirements: string | null, work: string, chainRows: string[], reuse: boolean, arm3: ReadonlyArray<readonly string[] | 'grid'> | null = null, draft = false, insert = false): Obj {
  for (const p of [configPath, join(inputs, 'painting.png'), join(inputs, 'layers', 'full', 'layers.json'), join(inputs, 'layers', 'head', 'layers.json'), ...(requirements === null ? [] : [requirements])]) {
    if (!existsSync(p)) {
      console.error(`density_survey: ${p} is not there`);
      process.exit(1);
    }
  }
  mkdirSync(work, { recursive: true });
  const config = obj(readJson(configPath), configPath);
  const arms: ArmResult[] = [];
  const log = (s: string): void => void process.stderr.write(`[${key}] ${s}\n`);

  const dir0 = join(work, 'arm0');
  log('arm 0 build');
  const r0 = stage(dir0, reuse, 'bun', buildArgs(configPath, inputs, requirements, dir0));
  const m0 = measured('0', null, dir0, r0, [], null, [], arm3 !== null || draft);
  arms.push(m0.result);
  if (m0.geometry === null || r0.exit !== 0) {
    log(`arm 0 did not build (exit ${r0.exit}); nothing else runs`);
    return { key, figure: null, arms: arms as unknown as Json };
  }
  const base = m0.geometry;
  const parts = partBoxes(join(dir0, 'parts.json'));
  const fig = figureHeight(parts);

  let drafted: Json = null;
  if (draft) {
    const { config: cfg, rows, T } = draftConfig(config, join(dir0, 'parts'), parts, fig.height);
    drafted = { T, rows } as unknown as Json;
    const dir = join(work, 'draft');
    const at = stageConfig(configPath, cfg, join(work, 'cfg-draft'));
    writeFileSync(join(work, 'draft-config.json'), `${JSON.stringify(cfg, null, 2)}\n`);
    log(`draft T ${T} build`);
    const r = stage(dir, reuse, 'bun', buildArgs(at, inputs, requirements, dir));
    const md = measured(`draft (T ${T})`, null, dir, r, rows.map((x) => `${x.part} -> ${x.mode}`), base, [], true);
    arms.push(md.result);
    if (insert && md.geometry !== null && r.exit === 0) {
      for (const bound of INSERT_BOUNDS) {
        const idir = join(work, `insert-${bound}`);
        rmSync(idir, { recursive: true, force: true });
        mkdirSync(idir, { recursive: true });
        log(`arm 5 bound ${bound}: insertion, check`);
        const ins = insertRig(dir, join(idir, 'rig'), cfg, parts, md.geometry, base, bound, new Set(rows.filter((x) => x.mode === 'contour').map((x) => x.part)));
        const args = [join(ROOT, 'cli.ts'), 'check', '--rig', join(idir, 'rig'), '--out', join(idir, 'check'), '--parts', dir0];
        if (requirements !== null) args.push('--requirements', requirements);
        const rc = stage(join(idir, 'check'), false, 'bun', args);
        const mi = measured(`5 (bound ${bound})`, null, idir, { exit: rc.exit, log: rc.log.split('\n').map((l) => `[check] ${l}`).join('\n') }, [], base, [], true);
        arms.push({ ...mi.result, insert: ins });
      }
    }
  }
  if (arm3 !== null) {
    const gridParts = Object.entries(obj(config.meshes, 'meshes')).filter(([, m]) => 'grid' in obj(m, 'mesh')).map(([n]) => n);
    arm3.forEach((group, gi) => {
      const names = group === 'grid' ? gridParts : group;
      const label = group === 'grid' ? 'every grid part' : names.join('+');
      for (const T of ARM3_TOLERANCES) {
        for (const st of ARM3_STATIONS) {
          const dir = join(work, `arm3-g${gi}-t${T}-s${st}`);
          const { config: cfg, moved, gaps } = armThreeConfig(config, names, T, st);
          const at = stageConfig(configPath, cfg, join(work, `cfg-g${gi}-t${T}-s${st}`));
          log(`arm 3 ${label} T ${T} stations ${st} build`);
          const r = stage(dir, reuse, 'bun', buildArgs(at, inputs, requirements, dir));
          arms.push(measured(`3 ${label} (T ${T}, st ${st})`, null, dir, r, moved, base, [], true, gaps).result);
        }
      }
    });
  }
  for (const c of arm3 === null && !draft ? FIGURE_DIVISORS : []) {
    const B = Math.round(fig.height / c);
    const dir = join(work, `arm1-c${c}`);
    const { config: cfg, moved } = armOneConfig(config, B);
    const at = stageConfig(configPath, cfg, join(work, `cfg-c${c}`));
    log(`arm 1 c ${c} B ${B} build`);
    const r = stage(dir, reuse, 'bun', buildArgs(at, inputs, requirements, dir));
    arms.push(measured(`1 (c ${c})`, B, dir, r, moved, base, []).result);
  }

  if (chainRows.length > 0 && arm3 === null && !draft) {
    const spacing = fig.height / ROW_SPACING_DIVISOR;
    for (const k of ROW_STATIONS) {
      const dir = join(work, `arm2-k${k}`);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      log(`arm 2 k ${k} rows, check`);
      const two = armTwoRig(dir0, join(dir, 'rig'), config, parts, base, chainRows, k, spacing);
      const args = [join(ROOT, 'cli.ts'), 'check', '--rig', join(dir, 'rig'), '--out', join(dir, 'check'), '--parts', dir0];
      if (requirements !== null) args.push('--requirements', requirements);
      const r = stage(join(dir, 'check'), false, 'bun', args);
      arms.push(measured(`2 (k ${k})`, null, dir, { exit: r.exit, log: r.log.split('\n').map((l) => `[check] ${l}`).join('\n') }, [`${chainRows.join(', ')}: rows at k ${k}, cut at ${pyRound(spacing, 3)} px`], base, two).result);
    }
  }
  return {
    key,
    figure: { height: fig.height, top: fig.top, bottom: fig.bottom, row_spacing: chainRows.length > 0 ? pyRound(fig.height / ROW_SPACING_DIVISOR, 3) : null },
    config_meshes: Object.fromEntries(Object.entries(obj(config.meshes, 'meshes')).map(([n, m]) => [n, (() => {
      const o = obj(m, n);
      if ('grid' in o) return `grid ${num(o.grid, 'grid')}`;
      if ('contour' in o) return `contour spacing ${num(obj(o.contour, 'contour').spacing, 'spacing')}${arr(obj(o.contour, 'contour').regions ?? [], 'regions').length > 0 ? ' + region' : ''}`;
      return Object.keys(o).join('/');
    })()])) as Json,
    part_sizes: Object.fromEntries(parts.map((p) => [p.name, `${p.w}x${p.h}`])) as Json,
    mesh_bones: Object.fromEntries(Object.keys(obj(config.meshes, 'meshes')).map((n) => [n, new Set(resolveSegments(config, n).map((s) => s.bone)).size])) as Json,
    ...(draft ? { draft: drafted } : {}),
    arms: arms as unknown as Json,
  };
}

// ---------------------------------------------------------------------------
// the page
// ---------------------------------------------------------------------------

const fx = (v: number, n: number): string => v.toFixed(n);

export function armsOf(doc: Obj): ArmResult[] {
  return arr(doc.arms, 'arms') as unknown as ArmResult[];
}

function figureDensity(a: ArmResult): number {
  const t = a.meshes.reduce((s, m) => s + m.triangles, 0);
  const ar = a.meshes.reduce((s, m) => s + m.area, 0);
  return t / ar;
}

export const BARS = ['BREATH_VISIBLE', 'BLINK_NO_HOLE', 'CHAIN_LAG', 'TIP_OVER_ROOT', 'STILL_REGIONS_DARK', 'TEXTURE_STRETCH'] as const;

export function barCell(check: Obj | null, bar: string): string {
  if (check === null) return '—';
  const v = check[bar];
  if (v === undefined || v === null || typeof v !== 'object' || Array.isArray(v)) return '—';
  const s = typeof v.status === 'string' ? v.status : '?';
  if (bar === 'TEXTURE_STRETCH' && typeof v.severity === 'number') return `${s} ${v.severity}`;
  if (bar === 'TIP_OVER_ROOT' && Array.isArray(v.parts)) {
    const ratios = v.parts.map((p) => (p !== null && typeof p === 'object' && !Array.isArray(p) && typeof p.ratio === 'number' ? p.ratio : NaN)).filter((x) => !Number.isNaN(x));
    return ratios.length > 0 ? `${s} min ${Math.min(...ratios)}` : s;
  }
  return s;
}

export function seamCell(check: Obj | null): string {
  if (check === null) return '—';
  const m = check.seam_mean;
  const p = check.seam_px_over_40;
  return typeof m === 'number' ? `${m} / ${String(p)}` : '—';
}

function renderPage(docs: Obj[]): string {
  const L: string[] = [];
  L.push('# Mesh density over the figure (issue #265, Stage A)');
  L.push('');
  L.push('Generated by `tools/density_survey.ts` (its header states the arms, the divisors and the displacement rule, all fixed before the run); this page is its `--page` output over the three examples\' `--run` documents. Every figure is read from the build\'s own files: triangles and areas from `rigc render --geometry`\'s setup pose (world units = rig px), the bars from `check.json`.');
  L.push('');
  L.push(`Arm 1: B = round(H / c), c ∈ {${FIGURE_DIVISORS.join(', ')}}, H the figure's height. Arm 2: rows at k ∈ {${ROW_STATIONS.join(', ')}} stations, cut at H / ${ROW_SPACING_DIVISOR}.`);
  L.push('');
  L.push('The pictures (trailer, setup pose, every mesh drawn over the dimmed art) are drawn by rig-c 2.43.0\'s `rigc inspect`, newer than the 2.40.0 this tree pins, installed beside it for the pictures only; they read the builds `--run` writes under `--work`:');
  L.push('');
  L.push('- `density-arm0.png` — arm 0: `rigc inspect --candidate <work>/arm0/check/build --show art,mesh --dim --max 1400`');
  L.push('- `density-arm1.png` — arm 1 at c 26 (B 43), the one B at which the trailer\'s line is met: the same over `<work>/arm1-c26/check/build`');
  L.push('- `density-arm2.png` — arm 2 at k 2, neck, handwear_l and legwear, each arm 0 (left, A) beside arm 2 (right, B): `rigc inspect --candidate <work>/arm0/check/build --compare <work>/arm2-k2/check/build --show art,mesh --dim --overlay-slot <part> --zoom slot:<part>:10 --max 700`, the three placed side by side');
  L.push('');
  L.push('![arm 0](density-arm0.png) ![arm 1, B 43](density-arm1.png)');
  L.push('');
  L.push('![arm 2, k 2](density-arm2.png)');
  for (const doc of docs) {
    const key = str(doc.key, 'key');
    const fig = doc.figure === null ? null : obj(doc.figure, 'figure');
    const arms = armsOf(doc);
    L.push('');
    L.push(`## ${key}`);
    L.push('');
    if (fig !== null) L.push(`Figure height H = ${num(fig.height, 'height')} rig px (rows ${num(fig.top, 'top')} to ${num(fig.bottom, 'bottom')}).`);
    L.push('');
    L.push('| arm | B | build | Σ triangles | vs arm 0 | parts above 3x the figure | loop | seam mean / px>40 | ' + BARS.join(' | ') + ' | recomposite error px | largest displacement vs arm 0 (rig px) |');
    L.push('| --- | ---: | --- | ---: | ---: | --- | --- | --- | ' + BARS.map(() => '---').join(' | ') + ' | ---: | --- |');
    const t0 = arms[0].meshes.reduce((s, m) => s + m.triangles, 0);
    for (const a of arms) {
      const T = a.meshes.reduce((s, m) => s + m.triangles, 0);
      const fd = a.meshes.length > 0 ? figureDensity(a) : NaN;
      const over = a.meshes.filter((m) => m.triangles / m.area / fd > 3).map((m) => `${m.slot} ${fx(m.triangles / m.area / fd, 1)}x${String(obj(doc.config_meshes, 'config_meshes')[m.slot] ?? '').includes('region') ? ' (declared: soft region)' : ''}`);
      const worst = [...a.displacement].sort((p, q) => q.max - p.max)[0];
      const build = a.exit === 0 ? 'PASS' : `exit ${a.exit}`;
      const rc = a.check !== null && a.check.RECOMPOSITE_HOLES !== undefined ? String(obj(a.check.RECOMPOSITE_HOLES, 'rh').error_px) : '—';
      const loop = a.check !== null ? String(a.check.loop_max_diff) : '—';
      L.push(
        `| ${a.arm} | ${a.B ?? '—'} | ${build} | ${a.meshes.length > 0 ? T : '—'} | ${a.meshes.length > 0 ? `${fx((100 * T) / t0, 1)} %` : '—'} | ${over.length > 0 ? over.join(', ') : 'none'} | ${loop} | ${seamCell(a.check)} | ${BARS.map((b) => barCell(a.check, b)).join(' | ')} | ${rc} | ${worst === undefined ? '—' : `${fx(worst.max, 3)} (${worst.slot}, frame ${worst.frame})`} |`,
      );
    }
    for (const a of arms) {
      if (a.exit !== 0 || a.error !== null) {
        L.push('');
        L.push(`Arm ${a.arm}${a.B === null ? '' : ` (B ${a.B})`}: ${a.exit !== 0 ? `exit ${a.exit}` : ''}${a.error !== null ? ` ${a.error}` : ''}`);
        for (const r of a.refusals) L.push(`- \`${r}\``);
        for (const c of a.checkLines.filter((l) => /FAIL/.test(l))) L.push(`- \`${c}\``);
      }
    }
    // per-part density table, every arm side by side
    const sizes = obj(doc.part_sizes, 'part_sizes');
    const bones = obj(doc.mesh_bones, 'mesh_bones');
    const modes = obj(doc.config_meshes, 'config_meshes');
    L.push('');
    L.push(`Per mesh: triangles, and density relative to the figure's (Σ triangles / Σ area over every mesh). Arm 0's mode is the config's.`);
    L.push('');
    L.push(`| part | box px (parts.json) | bones | arm 0 mode | ${arms.map((a) => `arm ${a.arm} tri`).join(' | ')} | ${arms.map((a) => `arm ${a.arm} density`).join(' | ')} | ${arms.slice(1).map((a) => `arm ${a.arm} displ.`).join(' | ')} |`);
    L.push(`| --- | --- | ---: | --- | ${arms.map(() => '---:').join(' | ')} | ${arms.map(() => '---:').join(' | ')} | ${arms.slice(1).map(() => '---:').join(' | ')} |`);
    const order = [...arms[0].meshes].sort((p, q) => q.triangles / q.area - p.triangles / p.area).map((m) => m.slot);
    for (const slot of order) {
      const cells = arms.map((a) => a.meshes.find((m) => m.slot === slot));
      const dens = arms.map((a, i) => {
        const m = cells[i];
        return m === undefined || a.meshes.length === 0 ? '—' : `${fx(m.triangles / m.area / figureDensity(a), 2)}x`;
      });
      const disp = arms.slice(1).map((a) => {
        const d = a.displacement.find((x) => x.slot === slot);
        return d === undefined ? '—' : fx(d.max, 3);
      });
      L.push(`| ${slot} | ${String(sizes[slot] ?? '?')} | ${String(bones[slot] ?? '?')} | ${String(modes[slot] ?? '?')} | ${cells.map((m) => (m === undefined ? '—' : String(m.triangles))).join(' | ')} | ${dens.join(' | ')} | ${disp.join(' | ')} |`);
    }
    L.push('');
    L.push('Per mesh: `TEXTURE_STRETCH`\'s severity for that mesh over the idle (`check.json` `per_mesh`; the bar is the figure\'s largest, against its ceiling).');
    L.push('');
    L.push(`| part | ${arms.map((a) => `arm ${a.arm}`).join(' | ')} |`);
    L.push(`| --- | ${arms.map(() => '---:').join(' | ')} |`);
    for (const slot of order) {
      const cells = arms.map((a) => {
        const ts = a.check === null ? undefined : a.check.TEXTURE_STRETCH;
        if (ts === undefined || ts === null || typeof ts !== 'object' || Array.isArray(ts) || !Array.isArray(ts.per_mesh)) return '—';
        const row = ts.per_mesh.find((r) => r !== null && typeof r === 'object' && !Array.isArray(r) && r.slot === slot);
        return row !== undefined && row !== null && typeof row === 'object' && !Array.isArray(row) && typeof row.severity === 'number' ? String(row.severity) : '—';
      });
      L.push(`| ${slot} | ${cells.join(' | ')} |`);
    }
    const two = arms.filter((a) => a.armTwo.length > 0);
    if (two.length > 0) {
      L.push('');
      L.push('Arm 2, per part: the mesh built, its rows (vertices on each, ends included) and the rows the rule dropped. The controls (arm 0\'s lattice recomputed, and its weights recomputed to within the largest difference shown) passed before any row was placed.');
      L.push('');
      L.push('| arm | part | vertices | hull | triangles | weight control | rows kept | rows dropped |');
      L.push('| --- | --- | ---: | ---: | ---: | ---: | --- | --- |');
      for (const a of two) {
        for (const p of a.armTwo) {
          L.push(`| ${a.arm} | ${p.part} | ${p.vertices} | ${p.hull} | ${p.triangles} | ${p.weightControl.toExponential(1)} | ${p.rows.map((r) => `${r.name} (${r.vertices})`).join('; ')} | ${p.dropped.length > 0 ? p.dropped.join('; ') : 'none'} |`);
        }
      }
    }
    L.push('');
    L.push('Every arm\'s `check` lines, as the build printed them:');
    for (const a of arms) {
      L.push('');
      L.push(`<details><summary>arm ${a.arm}${a.B === null ? '' : ` (B ${a.B})`}</summary>`);
      L.push('');
      L.push('```');
      for (const l of a.moved) L.push(`moved: ${l}`);
      for (const l of a.checkLines) L.push(l);
      L.push('```');
      L.push('');
      L.push('</details>');
    }
  }
  L.push('');
  return L.join('\n');
}

/** Σ mesh area over Σ art area, over the meshes that carry an art count; null when none does. */
export function overdrawOf(meshes: ArmResult['meshes'], only: ReadonlySet<string> | null = null): number | null {
  const rows = meshes.filter((m) => m.art !== undefined && (only === null || only.has(m.slot)));
  if (rows.length === 0) return null;
  return rows.reduce((a, m) => a + m.area, 0) / rows.reduce((a, m) => a + (m.art as number), 0);
}

export function stretchOf(check: Obj | null, slot: string): string {
  const ts = check === null ? undefined : check.TEXTURE_STRETCH;
  if (ts === undefined || ts === null || typeof ts !== 'object' || Array.isArray(ts) || !Array.isArray(ts.per_mesh)) return '—';
  const row = ts.per_mesh.find((r) => r !== null && typeof r === 'object' && !Array.isArray(r) && r.slot === slot);
  return row !== undefined && row !== null && typeof row === 'object' && !Array.isArray(row) && typeof row.severity === 'number' ? String(row.severity) : '—';
}

/** The parts an arm-3 row switched, read off its `moved` lines. */
function switchedOf(a: ArmResult): string[] {
  return a.moved.filter((l) => l.includes('-> contour')).map((l) => l.split(' ')[0]);
}

/** Stage A2's page: arm 0 and every arm-3 cell, per example. */
function renderArmThree(docs: Obj[]): string {
  const L: string[] = [];
  L.push('# Arm 3: a blunt contour outline with ribs only (issue #265, Stage A2)');
  L.push('');
  L.push(`Generated by \`tools/density_survey.ts --page-arm3\` over \`--run … --arm3 …\` documents; every figure is the tool's. Each named \`grid\` mesh becomes a \`contour\` mesh at tolerance T ∈ {${ARM3_TOLERANCES.join(', ')}} rig px and margin T (matched to the tolerance, not a guarantee of coverage: T 8 fails \`CONTOUR_COVERAGE\` on scarf handwear_r, 1 of 21,404 art px, while T 2 and T 4 cover; the stage's own check holds every cell), background spacing ${ARM3_SPACING} (no lattice point survives), and \`ribs\` at stations ∈ {${ARM3_STATIONS.join(', ')}} on every chain its segments name. Nothing else moves; no \`stray\` is added. A refusal is the cell's result. "Overdraw" is the mesh's setup-pose area over its art area (alpha above 8, the mesh's own threshold); "displacement" is the largest posed distance against arm 0 over the idle (the Stage A rule). Bars: the nine of \`check\`.`);
  L.push('');
  L.push('The pictures (trailer; rig-c 2.43.0\'s `rigc inspect --show art,mesh --dim`, installed beside this tree for the pictures only), read before the tables:');
  L.push('');
  L.push('- `density-arm3-parts.png` — neck (left pair) and legwear (right pair) at T 2, 4 and 8, stations 0, each arm 0 (A) beside arm 3 (B), from the cells that switch that part alone: `rigc inspect --candidate <work>/arm0/check/build --compare <cell>/check/build --show art,mesh --dim --overlay-slot <part> --zoom slot:<part>:10 --max 520`. handwear_l has no arm-3 build (below).');
  L.push('- `density-arm3-figure.png` — the whole figure of the legwear cell at T 2, stations 0: `rigc inspect --candidate <cell>/check/build --show art,mesh --dim --max 1400`.');
  L.push('');
  L.push('![arm 3, the parts](density-arm3-parts.png)');
  L.push('');
  L.push('![arm 3, legwear at T 2, the figure](density-arm3-figure.png)');
  for (const doc of docs) {
    const key = str(doc.key, 'key');
    const arms = armsOf(doc);
    const a0 = arms[0];
    const t0 = a0.meshes.reduce((x, m) => x + m.triangles, 0);
    L.push('');
    L.push(`## ${key}`);
    L.push('');
    L.push('| arm | build | refused by | Σ triangles | vs arm 0 | triangles on the switched parts (arm 0) | overdraw, figure | overdraw, switched parts (arm 0) | ' + BARS.join(' | ') + ' | largest displacement on the switched parts (rig px) |');
    L.push('| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ' + BARS.map(() => '---').join(' | ') + ' | --- |');
    for (const a of arms) {
      const sw = new Set(a === a0 ? [] : switchedOf(a));
      const T = a.meshes.reduce((x, m) => x + m.triangles, 0);
      const on = a.meshes.filter((m) => sw.has(m.slot)).reduce((x, m) => x + m.triangles, 0);
      const on0 = a0.meshes.filter((m) => sw.has(m.slot)).reduce((x, m) => x + m.triangles, 0);
      const codes = [...new Set(a.refusals.map((r) => (/\b([A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+):/.exec(r) ?? ['', '?'])[1]))];
      const od = overdrawOf(a.meshes);
      const ods = overdrawOf(a.meshes, sw);
      const ods0 = overdrawOf(a0.meshes, sw);
      const disp = a.displacement.filter((d) => sw.has(d.slot)).sort((p, q) => q.max - p.max)[0];
      const built = a.meshes.length > 0;
      L.push(
        `| ${a.arm} | ${a.exit === 0 ? 'PASS' : `exit ${a.exit}`} | ${codes.length > 0 ? codes.join(', ') : '—'} | ${built ? T : '—'} | ${built ? `${fx((100 * T) / t0, 1)} %` : '—'} | ${built && sw.size > 0 ? `${on} (${on0})` : '—'} | ${od === null ? '—' : fx(od, 3)} | ${ods === null || sw.size === 0 ? '—' : `${fx(ods, 3)} (${ods0 === null ? '—' : fx(ods0, 3)})`} | ${BARS.map((b) => barCell(a.check, b)).join(' | ')} | ${disp === undefined ? '—' : `${fx(disp.max, 3)} (${disp.slot}, frame ${disp.frame})`} |`,
      );
    }
    L.push('');
    L.push('Per switched part (arm 0\'s own row first):');
    L.push('');
    L.push('| arm | part | vertices | hull | triangles | mesh area px² | art px | overdraw | displacement vs arm 0 | TEXTURE_STRETCH severity |');
    L.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    const all = [...new Set(arms.flatMap((a) => switchedOf(a)))];
    for (const part of all) {
      const m0 = a0.meshes.find((m) => m.slot === part);
      if (m0 !== undefined) L.push(`| 0 | ${part} | ${m0.vertices} | ${m0.hull} | ${m0.triangles} | ${fx(m0.area, 1)} | ${m0.art ?? '—'} | ${m0.art === undefined ? '—' : fx(m0.area / m0.art, 3)} | — | ${stretchOf(a0.check, part)} |`);
      for (const a of arms.slice(1)) {
        if (!switchedOf(a).includes(part)) continue;
        const m = a.meshes.find((x) => x.slot === part);
        const d = a.displacement.find((x) => x.slot === part);
        if (m === undefined) L.push(`| ${a.arm} | ${part} | — | — | — | — | — | — | — | — |`);
        else L.push(`| ${a.arm} | ${part} | ${m.vertices} | ${m.hull} | ${m.triangles} | ${fx(m.area, 1)} | ${m.art ?? '—'} | ${m.art === undefined ? '—' : fx(m.area / m.art, 3)} | ${d === undefined ? '—' : fx(d.max, 3)} | ${stretchOf(a.check, part)} |`);
      }
    }
    const refused = arms.filter((a) => a.exit !== 0);
    if (refused.length > 0) {
      L.push('');
      L.push('Refusals, as the stage printed them:');
      for (const a of refused) {
        L.push('');
        L.push(`- arm ${a.arm}:`);
        for (const r of a.refusals) L.push(`  - \`${r}\``);
        for (const c of a.checkLines.filter((l) => /FAIL/.test(l))) L.push(`  - \`${c}\``);
      }
    }
    const gaps = [...new Set(arms.flatMap((a) => a.gaps ?? []))];
    if (gaps.length > 0) {
      L.push('');
      L.push('What `ribs` cannot express (no row is placed; the mesh is weighted as declared):');
      L.push('');
      for (const g of gaps) L.push(`- ${g}`);
    }
    L.push('');
    L.push('Every arm\'s `check` lines, as the build printed them:');
    for (const a of arms) {
      L.push('');
      L.push(`<details><summary>arm ${a.arm}</summary>`);
      L.push('');
      L.push('```');
      for (const l of a.moved) L.push(`moved: ${l}`);
      for (const l of a.checkLines) L.push(l);
      L.push('```');
      L.push('');
      L.push('</details>');
    }
  }
  L.push('');
  return L.join('\n');
}

/**
 * The island census (Stage A2): for every `grid` mesh of a config, the 4-connected islands of its part image's art
 * (alpha above 8) in a build's `rig/images` — the count the contour mode refuses above one without a declared `stray`
 * (`CONTOUR_ONE_ISLAND`, `src/contour.ts`), so a whole-figure arm 3 builds only if every row reads 1.
 */
export function islandCensus(build: string, config: Obj): Array<{ part: string; islands: number[] }> {
  return Object.entries(obj(config.meshes, 'meshes'))
    .filter(([, m]) => 'grid' in obj(m, 'mesh'))
    .map(([part]) => {
      const c = connectedComponents(alphaAbove(readPng(join(build, 'rig', 'images', `${part}.png`)), ART_ALPHA), 4);
      return { part, islands: c.stats.slice(1).map((st) => st.area).sort((a, b) => b - a) };
    });
}

/** Stage B's page: arm 0 against the drafted figure, per example, with the line's three readings. */
function renderDraft(docs: Obj[]): string {
  const L: string[] = [];
  L.push('# The drafted outline mesh on the whole figure (issue #265, Stage B)');
  L.push('');
  L.push('Generated by `tools/density_survey.ts --page-draft` over `--run … --draft` documents; every figure is the tool\'s. The draft is `tools/contourdraft.ts` (`draftContourMesh`) applied to every `grid` mesh of each example\'s config on arm 0\'s own part images: a contour outline at T = max(1, round(H / 554)) with margin T, interior from `ribs` only, dust dropped by a drafted `stray`, ribs lowered or dropped where the rig stage refuses them, and a part with real pieces or any other refusal kept on `grid`. Overdraw is the mesh\'s setup-pose area over its art (alpha above 8); displacement is the largest posed distance against arm 0 over the idle.');
  L.push('');
  L.push('The pictures (rig-c 2.43.0\'s `rigc inspect --show art,mesh --dim`, installed beside this tree for the pictures only; the drafted builds were rebuilt on macOS with the same triangle totals), read before the tables:');
  L.push('');
  L.push('- `density-draft-figure.png` — demo, scarf and the trailer, each drafted figure whole (`--max 1200`).');
  L.push('- `density-draft-fringe-skirt.png` — per example, the fringe (`hair_front`) and the skirt (`bottomwear`; scarf: `topwear`, which carries its robe chains), arm 0 (A) beside the draft (B): `--compare <draft build> --overlay-slot <part> --zoom slot:<part>:10 --max 560`.');
  L.push('');
  L.push('![the drafted figures](density-draft-figure.png)');
  L.push('');
  L.push('![fringe and skirt](density-draft-fringe-skirt.png)');
  for (const doc of docs) {
    const key = str(doc.key, 'key');
    const arms = armsOf(doc);
    const [a0, ad] = [arms[0], arms[1]];
    const d = obj(doc.draft, 'draft');
    const rows = arr(d.rows, 'rows').map((r) => obj(r, 'row'));
    const t0 = a0.meshes.reduce((x, m) => x + m.triangles, 0);
    L.push('');
    L.push(`## ${key}`);
    L.push('');
    L.push(`T = ${num(d.T, 'T')}.`);
    L.push('');
    L.push('| arm | build | Σ triangles | vs arm 0 | overdraw, figure | ' + BARS.join(' | ') + ' | seam mean / px>40 | largest displacement vs arm 0 (rig px) |');
    L.push('| --- | --- | ---: | ---: | ---: | ' + BARS.map(() => '---').join(' | ') + ' | --- | --- |');
    for (const a of [a0, ad]) {
      if (a === undefined) continue;
      const T = a.meshes.reduce((x, m) => x + m.triangles, 0);
      const od = overdrawOf(a.meshes);
      const disp = [...a.displacement].sort((p, q) => q.max - p.max)[0];
      L.push(`| ${a.arm} | ${a.exit === 0 ? 'PASS' : `exit ${a.exit}`} | ${a.meshes.length > 0 ? T : '—'} | ${a.meshes.length > 0 ? `${fx((100 * T) / t0, 1)} %` : '—'} | ${od === null ? '—' : fx(od, 3)} | ${BARS.map((b) => barCell(a.check, b)).join(' | ')} | ${seamCell(a.check)} | ${disp === undefined ? '—' : `${fx(disp.max, 3)} (${disp.slot}, frame ${disp.frame})`} |`);
    }
    if (ad !== undefined && ad.exit !== 0) {
      L.push('');
      for (const r of ad.refusals) L.push(`- \`${r}\``);
      for (const c of ad.checkLines.filter((l) => /FAIL/.test(l))) L.push(`- \`${c}\``);
    }
    L.push('');
    L.push('| part | drafted | ribs: N of M chains, S stations | triangles arm 0 → draft | overdraw arm 0 → draft | displacement vs arm 0 | TEXTURE_STRETCH arm 0 → draft |');
    L.push('| --- | --- | --- | ---: | ---: | ---: | ---: |');
    for (const r of rows) {
      const part = str(r.part, 'part');
      const m0 = a0.meshes.find((m) => m.slot === part);
      const m1 = ad === undefined ? undefined : ad.meshes.find((m) => m.slot === part);
      const dsp = ad === undefined ? undefined : ad.displacement.find((x) => x.slot === part);
      const o = (m: ArmResult['meshes'][number] | undefined): string => (m === undefined || m.art === undefined ? '—' : fx(m.area / m.art, 3));
      const ribs = str(r.mode, 'mode') === 'grid' ? '—' : `${num(r.ribbed, 'ribbed')} of ${num(r.chains, 'chains')}, ${str(r.stations, 'stations')}`;
      L.push(`| ${part} | ${str(r.mode, 'mode')} | ${ribs} | ${m0?.triangles ?? '—'} → ${m1?.triangles ?? '—'} | ${o(m0)} → ${o(m1)} | ${dsp === undefined ? '—' : fx(dsp.max, 3)} | ${stretchOf(a0.check, part)} → ${ad === undefined ? '—' : stretchOf(ad.check, part)} |`);
    }
    L.push('');
    L.push('The draft\'s note per part, as written:');
    L.push('');
    for (const r of rows) L.push(`- ${str(r.note, 'note')}`);
    L.push('');
    L.push('Every arm\'s `check` lines, as the build printed them:');
    for (const a of arms) {
      L.push('');
      L.push(`<details><summary>arm ${a.arm}</summary>`);
      L.push('');
      L.push('```');
      for (const l of a.checkLines) L.push(l);
      L.push('```');
      L.push('');
      L.push('</details>');
    }
  }
  L.push('');
  return L.join('\n');
}

/**
 * The #265/#266 table: `tools/auto_policy_survey.ts`'s kept builds read with this tool's instruments. Under
 * `<evidence>` the policy survey left `<key>-tracked/` (the lattice build: its packed skeleton, `check.json` and
 * `parts/`) and, per arm, `<key>-<arm>/` (the example with every part `auto` built switched at once) and
 * `<key>-<arm>.json` (its per-part cells). Each build's idle is rendered (`rigc render --geometry`, 12 fps) and read
 * as Stage B's table reads it: triangles and setup-pose area per mesh, overdraw against the part's art (alpha above
 * 8, off the tracked `parts/`), every `check` bar off the kept `check.json`, and the posed displacement of each mesh
 * against the lattice's (the dense reference) over the idle. Per part, the cell's verdict, what refused it, and the
 * cell's wall seconds (its own `assemble` and `rig` stages with that one part switched, the reduction and its
 * acceptance loop inside) come from the policy survey's own rows.
 */
export function autoTable(evidence: string, key: string, arms: readonly string[], work: string): Obj {
  mkdirSync(work, { recursive: true });
  const read = (name: string, build: string): { meshes: ArmResult['meshes']; check: Obj | null; geometry: Geometry | string } => {
    const g = renderGeometry(build, join(work, `${key}-${name}-render`));
    return {
      meshes: typeof g === 'string' ? [] : meshFigures(g, join(evidence, `${key}-tracked`, 'parts')),
      check: existsSync(join(build, 'check.json')) ? obj(readJson(join(build, 'check.json')), 'check.json') : null,
      geometry: g,
    };
  };
  const lattice = read('lattice', join(evidence, `${key}-tracked`));
  if (typeof lattice.geometry === 'string') throw new Error(`autoTable: the lattice build of ${key} did not render: ${lattice.geometry}`);
  const base = lattice.geometry;
  const out: Obj[] = [{ arm: 'lattice', meshes: lattice.meshes as unknown as Json, check: lattice.check, displacement: [], cells: [] }];
  for (const arm of arms) {
    const doc = obj(readJson(join(evidence, `${key}-${arm}.json`)), `${key}-${arm}.json`);
    const cells = arr(doc.cells, 'cells').map((c0) => {
      const c = obj(c0, 'cell');
      return { part: str(c.part, 'part'), verdict: str(c.verdict, 'verdict'), problems: arr(c.problems, 'problems').map((x) => str(x, 'problem')), wallS: num(c.wallS, 'wallS'), figures: c.figures as Json, residual: c.residual as Json, step: c.step as Json };
    });
    const ex = doc.example === null || doc.example === undefined ? null : obj(doc.example, 'example');
    const r = read(arm, join(evidence, `${key}-${arm}`));
    out.push({
      arm,
      stoppedAt: ex === null ? 'not run' : (ex.stoppedAt as Json),
      problems: ex === null ? [] : (ex.problems as Json),
      meshes: r.meshes as unknown as Json,
      check: r.check,
      displacement: typeof r.geometry === 'string' ? [] : (displacement(base, r.geometry) as unknown as Json),
      cells: cells as unknown as Json,
      error: typeof r.geometry === 'string' ? r.geometry : null,
    });
  }
  return { key, arms: out };
}

/** Stage C's page: arm 0, the draft, and arm 5 at each bound, per example. */
function renderInsert(docs: Obj[]): string {
  const L: string[] = [];
  L.push('# Insertion where the motion says (issue #265, Stage C, arm 5)');
  L.push('');
  L.push(`Generated by \`tools/density_survey.ts --page-insert\` over \`--run … --insert\` documents; every figure is the tool's. Arm 5 starts from Stage B's draft (\`tools/contourdraft.ts\`: outline, surviving ribs) and, on every part the draft turned to \`contour\`, inserts one vertex at a time where the posed displacement against the dense reference — arm 0's own lattice, posed by \`rigc render --geometry\` — is largest, weighted by the part's rule, re-triangulated with the outline and ribs locked, until the largest displacement is within the bound (${INSERT_BOUNDS.join(' and ')} rig px) or ${INSERT_CAP} vertices were inserted (the cap; reaching it is the part's refusal); an insertion that leaves the reading worse above the bound is undone and its site skipped, and ${4 * INSERT_CAP} undone stop the part (\"attempts\"). An author's own contour mesh (a soft region's) and a part the draft kept on \`grid\` are not touched. "Where" classifies each inserted vertex by its two heaviest bones: at a joint (within ${JOINT_PX} px of a bound segment's end), inside one bone (second weight under 0.25), along one chain, between two chains, on a crossing of two bone segments, or between a chain and a bone segment. Time is the insertion loop's wall time on the run's machine (not reproducible to the byte).`);
  L.push('');
  L.push('The pictures, read before the tables: `density-stageC-figure.png` — each example\'s figure (its arm-0 recomposite, faded) with every vertex Stage C inserted marked (circles: at the idle bound; squares: on idle ∪ bend, red for an idle site and blue for a bend site); `density-stageC-film.png` — the trailer\'s skirt, legs and long hair at the film\'s bends, lattice, auto base, Stage B and Stage C at the idle side by side, each mesh drawn over its own texture (`tools/bend_survey.ts` poses, this tool\'s skinning). The bend set is `docs/evidence/density-bend.md`.');
  L.push('');
  L.push('![Stage C, the inserted vertices](density-stageC-figure.png)');
  L.push('');
  L.push('![the film bends](density-stageC-film.png)');
  for (const doc of docs) {
    const key = str(doc.key, 'key');
    const arms = armsOf(doc);
    const a0 = arms[0];
    const t0 = a0.meshes.reduce((x, m) => x + m.triangles, 0);
    const od0 = overdrawOf(a0.meshes);
    L.push('');
    L.push(`## ${key}`);
    L.push('');
    L.push('| arm | build | Σ triangles | vs arm 0 | inserted | parts at the cap | overdraw, figure | parts above their arm-0 overdraw by more than 5 % | ' + BARS.join(' | ') + ' | largest displacement vs arm 0 (rig px) | insertion time (ms) |');
    L.push('| --- | --- | ---: | ---: | ---: | --- | ---: | --- | ' + BARS.map(() => '---').join(' | ') + ' | --- | ---: |');
    for (const a of arms) {
      const T = a.meshes.reduce((x, m) => x + m.triangles, 0);
      const od = overdrawOf(a.meshes);
      const over = a.meshes.filter((m) => {
        const z = a0.meshes.find((q) => q.slot === m.slot);
        return z !== undefined && z.art !== undefined && m.art !== undefined && m.area / m.art > 1.05 * (z.area / z.art);
      }).map((m) => {
        const z = a0.meshes.find((q) => q.slot === m.slot) as ArmResult['meshes'][number];
        return `${m.slot} ${fx(z.area / (z.art as number), 3)} → ${fx(m.area / (m.art as number), 3)}`;
      });
      const disp = [...a.displacement].sort((p, q) => q.max - p.max)[0];
      const ins = a.insert ?? [];
      L.push(`| ${a.arm} | ${a.exit === 0 ? 'PASS' : `exit ${a.exit}`} | ${T} | ${fx((100 * T) / t0, 1)} % | ${a.insert === undefined ? '—' : ins.reduce((x, r) => x + r.inserted, 0)} | ${a.insert === undefined ? '—' : ins.filter((r) => r.capped).map((r) => r.part).join(', ') || 'none'} | ${od === null ? '—' : fx(od, 3)}${od !== null && od0 !== null ? (od <= od0 ? '' : ' (above arm 0)') : ''} | ${a === a0 ? '—' : over.join(', ') || 'none'} | ${BARS.map((b) => barCell(a.check, b)).join(' | ')} | ${disp === undefined ? '—' : `${fx(disp.max, 3)} (${disp.slot}, frame ${disp.frame})`} | ${a.insert === undefined ? '—' : ins.reduce((x, r) => x + r.ms, 0)} |`);
    }
    const fives = arms.filter((a) => a.insert !== undefined);
    const parts = [...new Set(fives.flatMap((a) => (a.insert as InsertPart[]).map((r) => r.part)))];
    L.push('');
    L.push(`Per drafted part: triangles (arm 0 / draft / ${fives.map((a) => a.arm).join(' / ')}), vertices inserted, and the largest displacement against arm 0 before and after.`);
    L.push('');
    L.push(`| part | triangles | ${fives.map((a) => `${a.arm}: inserted, displacement before → after`).join(' | ')} | TEXTURE_STRETCH arm 0 / draft / ${fives.map((a) => a.arm).join(' / ')} |`);
    L.push(`| --- | --- | ${fives.map(() => '---').join(' | ')} | --- |`);
    for (const part of parts) {
      const tri = arms.map((a) => a.meshes.find((m) => m.slot === part)?.triangles ?? '—').join(' / ');
      const cells = fives.map((a) => {
        const r = (a.insert as InsertPart[]).find((x) => x.part === part);
        return r === undefined ? '—' : `${r.inserted}${r.stopped !== undefined && r.stopped !== 'bound' ? ` (stopped: ${r.stopped}${r.rejected !== undefined ? `, ${r.rejected} undone` : ''})` : r.capped ? ' (cap)' : ''}, ${fx(r.before, 3)} → ${fx(r.after, 3)}`;
      });
      L.push(`| ${part} | ${tri} | ${cells.join(' | ')} | ${arms.map((a) => stretchOf(a.check, part)).join(' / ')} |`);
    }
    for (const a of fives) {
      const rows = (a.insert as InsertPart[]).filter((r) => r.inserted > 0);
      if (rows.length === 0) continue;
      L.push('');
      L.push(`Inserted vertices, arm ${a.arm} (rig px, in insertion order; the displacement there before it went in, its frame, its two heaviest bones):`);
      L.push('');
      for (const r of rows) L.push(`- ${r.part}: ${r.insertions.map((i) => `(${i.at[0]}, ${i.at[1]}) ${i.displacement} f${i.frame} [${i.bones}] ${i.where}`).join('; ')}`);
    }
    for (const a of fives) {
      const ctl = (a.insert as InsertPart[]).reduce((x, r) => Math.max(x, r.skinControl, r.weightControl), 0);
      L.push('');
      L.push(`Controls, arm ${a.arm}: the draft's own weights recomputed and its posed vertices re-skinned from the frames' bone transforms agree to ${ctl.toExponential(1)} (largest of either, over every part).`);
    }
    L.push('');
    L.push('Every arm\'s `check` lines, as the build printed them:');
    for (const a of arms) {
      L.push('');
      L.push(`<details><summary>arm ${a.arm}</summary>`);
      L.push('');
      L.push('```');
      for (const l of a.checkLines) L.push(l);
      L.push('```');
      L.push('');
      L.push('</details>');
    }
  }
  L.push('');
  return L.join('\n');
}

/** The #265/#266 table, per example. */
function renderAutoTable(docs: Obj[]): string {
  const L: string[] = [];
  L.push('# The automatic path against the lattice, with Stage B\'s instruments (issues #265, #266)');
  L.push('');
  L.push('Generated by `tools/density_survey.ts --page-auto` over `--auto-table` documents; every figure is the tool\'s, read off the builds `tools/auto_policy_survey.ts` keeps (its `--tracked` lattice build and its `--run` builds under `base` and `trace4`, every part the automatic path builds switched at once). Displacement is the largest posed distance of the mesh against the lattice\'s (the dense reference) over the idle — Stage A\'s rule; overdraw is the mesh\'s setup-pose area over its art (alpha above 8). A part `auto` refuses keeps its tracked mesh in that arm\'s build, so its figures are the lattice\'s (displacement 0). Wall time is the policy survey\'s cell: that part\'s own `assemble` and `rig` stages with the part switched, its reduction and acceptance loop inside, on the run\'s machine.');
  for (const doc of docs) {
    const key = str(doc.key, 'key');
    const arms = arr(doc.arms, 'arms').map((a) => obj(a, 'arm'));
    const meshesOf = (a: Obj): ArmResult['meshes'] => arr(a.meshes, 'meshes') as unknown as ArmResult['meshes'];
    const dispOf = (a: Obj): DisplacementRow[] => arr(a.displacement, 'displacement') as unknown as DisplacementRow[];
    const cellsOf = (a: Obj): Array<{ part: string; verdict: string; problems: string[]; wallS: number }> => arr(a.cells, 'cells') as unknown as Array<{ part: string; verdict: string; problems: string[]; wallS: number }>;
    const l = arms[0];
    const t0 = meshesOf(l).reduce((x, m) => x + m.triangles, 0);
    const od0 = overdrawOf(meshesOf(l));
    L.push('');
    L.push(`## ${key}`);
    L.push('');
    L.push('| arm | build | Σ triangles | vs lattice | Σ on the parts auto built (lattice) | overdraw, figure | ' + BARS.join(' | ') + ' | seam mean / px>40 | largest displacement vs lattice (rig px) | parts over 1.0 px | parts auto refuses |');
    L.push('| --- | --- | ---: | ---: | --- | ---: | ' + BARS.map(() => '---').join(' | ') + ' | --- | --- | --- | --- |');
    for (const a of arms) {
      const ms = meshesOf(a);
      const T = ms.reduce((x, m) => x + m.triangles, 0);
      const built = new Set(cellsOf(a).filter((c) => c.verdict === 'accepted').map((c) => c.part));
      const on = ms.filter((m) => built.has(m.slot)).reduce((x, m) => x + m.triangles, 0);
      const on0 = meshesOf(l).filter((m) => built.has(m.slot)).reduce((x, m) => x + m.triangles, 0);
      const od = overdrawOf(ms);
      const d = [...dispOf(a)].sort((p, q) => q.max - p.max);
      const refused = cellsOf(a).filter((c) => c.verdict !== 'accepted').map((c) => `${c.part} (${[...new Set(c.problems.map((p) => p.split(':')[0]))].join(', ')})`);
      const check = a.check === null || a.check === undefined ? null : obj(a.check, 'check');
      L.push(`| ${str(a.arm, 'arm')} | ${a.stoppedAt === null || a.stoppedAt === undefined ? 'PASS' : String(a.stoppedAt)} | ${T} | ${fx((100 * T) / t0, 1)} % | ${a === l ? '—' : `${on} (${on0}), ${on0 > 0 ? fx((100 * on) / on0, 1) : '—'} %`} | ${od === null ? '—' : fx(od, 3)}${a !== l && od !== null && od0 !== null && od > od0 ? ' (above the lattice)' : ''} | ${BARS.map((b) => barCell(check, b)).join(' | ')} | ${seamCell(check)} | ${d.length === 0 ? '—' : `${fx(d[0].max, 3)} (${d[0].slot})`} | ${a === l ? '—' : d.filter((x) => x.max > 1.0).map((x) => `${x.slot} ${fx(x.max, 3)}`).join(', ') || 'none'} | ${a === l ? '—' : refused.join('; ') || 'none'} |`);
    }
    const parts = meshesOf(l).map((m) => m.slot);
    const rest = arms.slice(1);
    L.push('');
    L.push(`Per mesh: triangles, overdraw, displacement against the lattice, and the cell (verdict, wall s) — lattice / ${rest.map((a) => str(a.arm, 'arm')).join(' / ')}.`);
    L.push('');
    L.push(`| part | triangles | overdraw | ${rest.map((a) => `${str(a.arm, 'arm')} displacement`).join(' | ')} | ${rest.map((a) => `${str(a.arm, 'arm')} cell`).join(' | ')} | TEXTURE_STRETCH |`);
    L.push(`| --- | --- | --- | ${rest.map(() => '---:').join(' | ')} | ${rest.map(() => '---').join(' | ')} | --- |`);
    for (const part of parts) {
      const m = arms.map((a) => meshesOf(a).find((x) => x.slot === part));
      const tri = m.map((x) => (x === undefined ? '—' : String(x.triangles))).join(' / ');
      const od = m.map((x) => (x === undefined || x.art === undefined ? '—' : fx(x.area / x.art, 3))).join(' / ');
      const disp = rest.map((a) => {
        const d = dispOf(a).find((x) => x.slot === part);
        return d === undefined ? '—' : fx(d.max, 3);
      });
      const cell = rest.map((a) => {
        const c = cellsOf(a).find((x) => x.part === part);
        return c === undefined ? '— (not a mesh it switches)' : `${c.verdict}, ${c.wallS} s${c.verdict === 'accepted' ? '' : `: ${[...new Set(c.problems.map((p) => p.split(':')[0]))].join(', ')}`}`;
      });
      const st = arms.map((a) => stretchOf(a.check === null || a.check === undefined ? null : obj(a.check, 'check'), part)).join(' / ');
      L.push(`| ${part} | ${tri} | ${od} | ${disp.join(' | ')} | ${cell.join(' | ')} | ${st} |`);
    }
    for (const a of rest) {
      const refused = cellsOf(a).filter((c) => c.verdict !== 'accepted');
      if (refused.length === 0) continue;
      L.push('');
      L.push(`Refused under ${str(a.arm, 'arm')}, as the stage printed it:`);
      L.push('');
      for (const c of refused) L.push(`- ${c.part}: ${c.problems.map((p) => `\`${p.slice(0, 400)}\``).join('; ')}`);
    }
  }
  L.push('');
  return L.join('\n');
}

// ---------------------------------------------------------------------------
// the command
// ---------------------------------------------------------------------------

function main(argv: string[]): void {
  const flag = (name: string): string | null => {
    const i = argv.indexOf(name);
    return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null;
  };
  if (argv.includes('--islands')) {
    const [key, build, config] = argv.slice(argv.indexOf('--islands') + 1);
    const rows = islandCensus(resolve(build), obj(readJson(resolve(config)), config));
    process.stdout.write(`\n### ${key}: ${rows.filter((r) => r.islands.length === 1).length} of ${rows.length} grid parts are one island\n\n`);
    for (const row of rows) process.stdout.write(`- ${row.part}: ${row.islands.length} island(s)${row.islands.length > 1 ? ` — ${row.islands.join(', ')} px` : ''}\n`);
    return;
  }
  if (argv.includes('--page-insert')) {
    const files = argv.slice(argv.indexOf('--page-insert') + 1);
    process.stdout.write(renderInsert(files.map((f) => obj(readJson(f), f))));
    return;
  }
  if (argv.includes('--auto-table')) {
    const evidence = flag('--evidence');
    const key = flag('--key');
    const work = flag('--work');
    if (evidence === null || key === null || work === null) {
      console.error('density_survey --auto-table needs --evidence, --key and --work');
      process.exit(2);
    }
    process.stdout.write(`${JSON.stringify(autoTable(resolve(evidence), key, (flag('--arms') ?? 'base,trace4').split(','), resolve(work)))}\n`);
    return;
  }
  if (argv.includes('--page-auto')) {
    const files = argv.slice(argv.indexOf('--page-auto') + 1);
    process.stdout.write(renderAutoTable(files.map((f) => obj(readJson(f), f))));
    return;
  }
  if (argv.includes('--page-draft')) {
    const files = argv.slice(argv.indexOf('--page-draft') + 1);
    process.stdout.write(renderDraft(files.map((f) => obj(readJson(f), f))));
    return;
  }
  if (argv.includes('--page-arm3')) {
    const files = argv.slice(argv.indexOf('--page-arm3') + 1);
    process.stdout.write(renderArmThree(files.map((f) => obj(readJson(f), f))));
    return;
  }
  if (argv.includes('--page')) {
    const files = argv.slice(argv.indexOf('--page') + 1);
    process.stdout.write(renderPage(files.map((f) => obj(readJson(f), f))));
    return;
  }
  if (argv.includes('--run')) {
    const key = flag('--key');
    const config = flag('--config');
    const inputs = flag('--inputs');
    const work = flag('--work');
    if (key === null || config === null || inputs === null || work === null) {
      console.error('density_survey --run needs --key, --config, --inputs and --work');
      process.exit(2);
    }
    const chain = flag('--chain-rows');
    const doc = runExample(key, resolve(config), resolve(inputs), flag('--requirements') === null ? null : resolve(flag('--requirements') as string), resolve(work), chain === null ? [] : chain.split(','), argv.includes('--reuse'), flag('--arm3') === null ? null : (flag('--arm3') as string).split(';').map((g) => (g === 'grid' ? 'grid' : g.split(','))), argv.includes('--draft') || argv.includes('--insert'), argv.includes('--insert'));
    process.stdout.write(`${JSON.stringify(doc)}\n`);
    return;
  }
  console.error('usage: density_survey --run --key <k> --config <path> --inputs <dir> --work <dir> [--requirements <path>] [--chain-rows a,b,c | --arm3 <a,b,c | grid>] | --page <doc.json>… | --page-arm3 <doc.json>…');
  process.exit(2);
}

if (import.meta.main) main(process.argv.slice(2));
