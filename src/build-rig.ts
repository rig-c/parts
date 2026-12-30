import { refuseStaleAssembly, type AssemblyRules } from './assembly-reading.ts';
import { readSourceDepth } from './depthsheets.ts';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allocationClause, type Reducer, stageBClause, unboundedClause } from './automesh.ts';
import { residualClause } from './autoenvelope.ts';
import { type AutoMotionCase, motionClause } from './automotion.ts';
import { finalVerdict, type MultiIntervalRow, readingText, type ReplayRow, roleReadings, rolesProblem, splitSchedule } from './autoreplay.ts';
import { DEFAULT_PACK_SHAPE, DEFAULT_PAGE_EDGES, type PackMode, parsePageSize, type PackShape, type PageEdges, rigcRanClause, type RigcRunner } from './check.ts';
import { loadConfigAndAnimations } from './config.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { withAnimations } from './motion.ts';
import { partImageReference, depthImageReference, readParts } from './parts.ts';
import { encodePngBytes, readPng, writePng } from './raster/png.ts';
import { verifyReplacementRecord } from './replaceparts.ts';
import { type Raster } from './raster/types.ts';
import { buildRig, DEFAULT_IDLE_KEYS, type IdleKeys, rebindRigMotion, type RigCommand, rigJsonText, type RigOutput, type RigSpec, SETS_FILE } from './rig.ts';
import { BODY_TURN_ANIM } from './turn.ts';
import { LAYOUT_FILE, layoutCompanion, refreshLimbLayout } from './limblayout.ts';
import { type GateRun, gateThroughRigc, ctlRemedies, contourBodyTurnRemedies, type MotionGateRun, motionGates, withMotion, replaySearch, modelAt } from './build-gates.ts';
import { strayClause, faceAxisLine, turnLine } from './build-lines.ts';
import { type Log } from './build.ts';

export interface RigStageInput {
  assemblyRules?: AssemblyRules;
  config: string;
  /** The directory holding parts.json and parts/<name>.png. */
  parts: string;
  out: string;
  /** Where the idle's keys on mesh-driving bones go; `ctl` when absent. See `IDLE_KEYS` in `src/rig.ts`. */
  idleKeys?: IdleKeys;
  /** The gate build's `--page-edges`; {@link DEFAULT_PAGE_EDGES} when absent. The pack is scratch here; the gate is what it is for. */
  pageEdges?: PageEdges;
  /** The gate build's `--pack-shape`; {@link DEFAULT_PACK_SHAPE} when absent. */
  packShape?: PackShape;
  /** The gate build's `--page-size`; rigc's default when absent (issue #1273). */
  pageSize?: number;
  /** The command running the stage, which {@link ctlRemedies} names beside the flag; `rig` when absent. It moves no byte written. */
  command?: RigCommand;
  /**
   * How `buildRig` runs each automatic part's reduction (`src/automesh.ts`);
   * `runReduction` when absent. A caller that already ran the reduction on the
   * same input hands `reuseReductions` over it (`tools/auto_matrix.ts`), so the
   * same `reduceMesh` call is not run twice (issue #135). It moves no byte
   * written: the same input is the same result.
   */
  reduce?: Reducer;
}

/**
 * Author the rig, gate it through rigc in `scratch`, and write `out` only when
 * the gate is green — and, for every automatic mesh, only when its motion gate
 * accepted it (issue #126 item 3; {@link motionGates}).
 */
/** What the rig stage reads before it builds anything: the config with its `animations_from` table, parts.json, and each part's PNG (and each alternate set's) that exists. */
export interface RigInputs {
  cfg: ReturnType<typeof loadConfigAndAnimations>['config'];
  from: ReturnType<typeof loadConfigAndAnimations>['animations'];
  parts: ReturnType<typeof readParts>;
  images: Map<string, Raster>;
}

/**
 * The rig stage's inputs, read as {@link rigStage} reads them: `rigStage` and `mesh-stats` (issue #566,
 * `src/meshstats.ts`) both start here, so the two read the same config, the same parts and the same images, and a
 * PNG that is missing is left out of the map for `buildRig` to refuse by name (`RIG_PNG_PRESENT`).
 */
export function readRigInputs(config: string, partsDir: string, assemblyRules?: AssemblyRules): RigInputs {
  const { config: cfg, animations: from } = loadConfigAndAnimations(config);
  const parts = readParts(join(partsDir, 'parts.json'));
  verifyReplacementRecord(partsDir, parts);
  refuseStaleAssembly(config, parts, cfg, assemblyRules);
  const images = new Map<string, Raster>();
  const depthProblems: Problem[] = [];
  for (const p of parts.parts) {
    const png = join(partsDir, partImageReference(p).path);
    if (existsSync(png)) images.set(p.name, readPng(png));
    if (p.depth !== undefined && images.has(p.name)) { try { images.set(p.depth.image, readSourceDepth(join(partsDir, depthImageReference(p.depth).path), images.get(p.name) as Raster, null).pixels); } catch (error) { if (error instanceof PartsError) depthProblems.push(...error.problems); else throw error; } }
  }
  for (const alt of parts.alternates ?? []) {
    for (const p of alt.records) {
      const attName = `${alt.name}_${p.name}`;
      const png = join(partsDir, partImageReference(p, alt.name).path);
      if (existsSync(png)) images.set(attName, readPng(png));
      if (p.depth !== undefined && images.has(attName)) { try { images.set(p.depth.image, readSourceDepth(join(partsDir, depthImageReference(p.depth).path), images.get(attName) as Raster, null).pixels); } catch (error) { if (error instanceof PartsError) depthProblems.push(...error.problems); else throw error; } }
    }
  }
  refuseIfAny(depthProblems);
  return { cfg, from, parts, images };
}

/** Final candidate serialization shared by initial and settled motion replay. */
export function rigOutputTexts(r: RigOutput, animations: Parameters<typeof withAnimations>[1]): Array<[string, string]> {
    const mergedMotion = withAnimations(r.motion, animations);
    if (r.layout !== undefined) r.layout = refreshLimbLayout(r.layout, r.rig);
    return [
      ['rig.json', rigJsonText(r.rig)],
      ['motion.json', rigJsonText(mergedMotion)],
      ['mesh_report.json', rigJsonText(r.meshReport)],
      ...(r.depthReferences === undefined ? [] : [['depth_sheets.json', rigJsonText({ spec: 'rig-parts-depth-sheets/1', parts: r.depthReferences })] as [string, string]]),
      ...(r.sets === undefined ? [] : [[SETS_FILE, rigJsonText(r.sets)] as [string, string]]),
    ];
}

export function rigStage(input: RigStageInput, rigc: RigcRunner, scratch: string, log: Log): RigOutput {
  const pageSize = parsePageSize(input.pageSize);
  const { cfg, from, parts, images } = readRigInputs(input.config, input.parts, input.assemblyRules);
  const first = buildRig(cfg, parts, images, undefined, input.idleKeys ?? DEFAULT_IDLE_KEYS, input.reduce);
  const textsOf = (r: RigOutput): Array<[string, string]> => rigOutputTexts(r, from === null ? null : from.table);
  const firstTexts = textsOf(first);
  // The gate runs before the lines are printed, and its lines print where they always did: an automatic part's motion
  // gate compares the model document of this very build, the one written (issue #126 item 3). mesh_report.json is staged
  // as buildRig wrote it; rigc reads only rig.json, motion.json and images/.
  const pngs = first.images.map(([file, img]) => [file, encodePngBytes(img)] as const);
  const mode: PackMode = { pageEdges: input.pageEdges ?? DEFAULT_PAGE_EDGES, packShape: input.packShape ?? DEFAULT_PACK_SHAPE, ...(pageSize === undefined ? {} : { pageSize }) };
  let firstModel: string | null = null;
  const firstGate = gateThroughRigc(pngs, firstTexts, rigc, scratch, mode, first.autoMotion.length === 0 ? undefined : (dir) => (firstModel = modelAt(dir)));
  const firstRed = firstGate.filter((g) => g.status !== 0);
  const firstMotion = firstRed.length > 0 ? [] : motionGates(first, pngs, firstTexts, firstModel, rigc, scratch);
  // The acceptance loop (src/autoreplay.ts): a part whose full result the motion gate refused, and only such a part, is
  // searched for a replayed step. Where no part is, nothing below runs and the stage is the one it always was.
  const searches = firstMotion
    .filter((r) => r.report !== null && r.problems.some((p) => p.code === 'AUTO_MESH_MOTION'))
    .map((r) => replaySearch(first, first.autoMotion.find((c) => c.part === r.part) as AutoMotionCase, r, pngs, firstTexts, rigc, scratch));
  const searched = new Set(searches.map((s) => s.part));
  const chosen = searches.flatMap((s) => (s.chosen === null ? [] : [{ part: s.part, ...s.chosen }]));
  const settled = searches.length > 0 && chosen.length === searches.length && firstMotion.every((r) => searched.has(r.part) || r.problems.length === 0);
  // Every part's search chose a step: the rig with those steps in place goes through the gate again, as written, and
  // each automatic part through the motion gate again — a chosen one on the whole idle with its grid frames as selection.
  let rig = first;
  let texts = firstTexts;
  let gate = firstGate;
  let motion: MotionGateRun[] = firstMotion.map((r) => (searched.has(r.part) ? { ...r, problems: searches.find((s) => s.part === r.part)?.problems ?? r.problems } : r));
  let finalGate: GateRun[] | null = null;
  let finalMotion: MotionGateRun[] = [];
  const replays = new Map<string, ReplayRow | MultiIntervalRow>();
  if (settled) {
    const swapped = JSON.parse(rigJsonText(first.rig)) as RigSpec;
    for (const k of chosen) swapped.skins.default[k.part] = { ...swapped.skins.default[k.part], [k.part]: k.candidate.attachment };
    rig = { ...first, rig: swapped, meshReport: first.meshReport.map((m) => chosen.find((k) => k.part === m.part)?.candidate.row ?? m) };
    // The staged contour rows survive an automatic-mesh replacement. Rebind
    // only when the first gate actually received adjusted shared-band keys.
    if (first.meshReport.some(row => row.coupled_turn_bands?.some(band => band.outcome === 'adjusted'))) {
      rebindRigMotion(rig);
    }
    texts = textsOf(rig);
    let model: string | null = null;
    finalGate = gateThroughRigc(pngs, texts, rigc, scratch, mode, (dir) => (model = modelAt(dir)));
    gate = finalGate;
    finalMotion = gate.some((g) => g.status !== 0) ? [] : motionGates(rig, pngs, texts, model, rigc, scratch, new Map(chosen.map((k) => [k.part, splitSchedule(k.grid)])));
    motion = finalMotion.map((r) => {
      const k = chosen.find((x) => x.part === r.part);
      if (k === undefined || r.report === null) return r;
      const roles = roleReadings(r.report);
      replays.set(r.part, { ...k.row, selection: roles.selection, held_out: roles.held_out });
      // issue #148: a multi-interval choice holds its roles — no probe read a frame the final comparison holds out.
      const c = rig.autoMotion.find((x) => x.part === r.part) as AutoMotionCase;
      const leaked = k.probeFrames === undefined ? null : rolesProblem(c.object, k.row.chosen_step, k.probeFrames, r.report);
      if (leaked !== null) return { ...r, problems: [leaked] };
      if (!r.problems.some((p) => p.code === 'AUTO_MESH_MOTION')) return r;
      const held = finalVerdict(c.object, k.row.chosen_step, k.row.accepted_steps, r.report);
      return { ...r, problems: held === null ? [] : [held] };
    });
  }
  const red = gate.filter((g) => g.status !== 0);
  log(`rig-parts rig: ${cfg.key}, rig ${parts.rig_size[0]}x${parts.rig_size[1]}, ${parts.parts.length} part(s)`);
  let vertices = 0;
  for (const m of rig.meshReport) {
    vertices += m.vertices;
    const head = `  mesh ${m.part.padEnd(12)} v=${String(m.vertices).padStart(4)} t=${String(m.triangles).padStart(4)} hull=${String(m.hull).padStart(3)} `;
    const infl = `bones=${m.bones.length} infl max ${m.max_influences} mean ${m.mean_influences.toFixed(2)} cover ${m.art_coverage.toFixed(5)}`;
    if ('mode' in m && m.mode === 'auto') {
      const s = m.source.counts;
      const r = m.result.counts;
      const t = m.termination;
      const tried = t.reason === 'no-further-valid-reduction' || t.reason === 'budget-exhausted' || t.reason === 'replayed-to-accepted-step' ? ` after ${t.candidatesTried} candidate(s)` : '';
      const worst = m.worst_residual === null ? 'none declared' : `${m.worst_residual.code}${m.worst_residual.region === null ? '' : `[${m.worst_residual.region}]`} ${m.worst_residual.value} ${m.worst_residual.bound?.op} ${m.worst_residual.bound?.value}`;
      const from = s === null ? 'unread' : `${s.boundaryVertices}+${s.interiorVertices}`;
      const run = motion.find((x) => x.part === m.part);
      const moved = run === undefined ? 'motion not compared (the gate is red)' : run.report !== null ? motionClause(run.report) : `motion not compared (${run.notCompared ?? 'refused'})`;
      const rp = replays.get(m.part);
      const replayed =
        rp === undefined || run?.report === null || run === undefined
          ? ''
          : `; replayed to accepted step ${rp.chosen_step} of ${rp.accepted_steps} after ${rp.replays} replay(s); selection ${readingText(rp.selection, roleReadings(run.report).bound)}; held out ${readingText(rp.held_out, roleReadings(run.report).bound)}`;
      log(`${head}auto ${from} -> ${r.boundaryVertices}+${r.interiorVertices} (hull+interior) bindings ${r.bindings} ${infl} ${t.reason}${tried}; worst ${worst}${unboundedClause(m.residuals, m.settings.targets.artFit)}${allocationClause(m.residuals)}${stageBClause(m.settings, m.result)}${residualClause(m.skinning_residual)}${strayClause(m.stray_cleared)}; ${moved}${replayed}`);
    } else if ('mode' in m && m.mode === 'explicit') {
      log(`${head}explicit ${infl} image sha256 ${m.image_sha256} region sha256 ${m.region_sha256}`);
    } else if ('mode' in m && m.mode === 'influence') {
      // issue #378: rig-c's segments lattice and pull, the figures its own build prints for the generator (AUTHORING §3.4.7).
      const i = m.influence;
      const l = m.lattice;
      log(`${head}influence cell=${i.cell} radius=${i.radius} ${i.shape} ${i.across ? 'across entries' : 'within the nearest entry'} max ${i.max} ${infl}`);
      log(`        reach      farthest vertex ${m.reach.farthest}px from its nearest link "${m.reach.nearest}" at (${m.reach.at.join(', ')}), radius ${i.radius}px: ${m.reach.capped} of ${m.vertices} vertices had more links in reach than max (widest ${m.reach.widest})`);
      log(`        lattice    cell ${i.cell}px, ${l.cols}x${l.rows} cells, ${l.artCells} with art, ${l.keptCells} kept${l.islands > 1 ? ` (${l.islands} island(s) joined into one outline)` : ''}`);
    } else if ('mode' in m) {
      const c = m.contour;
      const stray = c.strayIslands === 0 ? '' : ` left out ${c.strayIslands} island(s), ${c.strayPixels} px`;
      const regions = m.regions.map((rg) => ` region ${rg.name}->${rg.bone} reaches ${rg.reached} (${rg.whole} whole)`).join('');
      log(`${head}contour tol=${m.params.tolerance} margin=${m.params.margin} spacing=${m.params.spacing}${m.params.maxEdge === undefined ? '' : ` maxEdge=${m.params.maxEdge} (outline +${c.outlineCut ?? 0})`} ${infl} overshoot ${c.overshoot} min angle ${c.smallestAngle.value}${stray}${regions}`);
    } else {
      // issue #303: only beside a declared stray, so a lattice line without one reads as it always did.
      const stray = m.stray_cleared === undefined ? '' : ` stray ${m.stray} left out ${m.stray_cleared.islands} island(s), ${m.stray_cleared.pixels} of ${m.stray_cleared.art_pixels} art px`;
      log(`${head}grid=${m.grid} ${infl} loop passes ${rig.loopPasses[m.part]}${stray}`);
    }
    for (const band of m.coupled_turn_bands ?? []) {
      const target = `${band.slot ?? m.part}/${band.attachment ?? m.part}`;
      log(`  RIG_TURN_COUPLED_BAND: "${target}" region "${band.region}" ${band.outcome}, ${band.vertices_adjusted} adjusted vertices, largest share change ${band.largest_share_change}`);
      for (const tuple of band.triggering_tuples) log(`    mesh triggering tuple: ${tuple.map(({ slider, value }) => `${slider}=${value}`).join(', ')}`);
    }
  }
  const regions = rig.rig.slots.length - rig.meshReport.length;
  const tracks = rig.motion.animations.idle.tracks;
  const keys = tracks.reduce((n, t) => n + t.keys.length, 0);
  log(
    `  bones ${rig.rig.bones.length} (${rig.controls.length} control) slots ${rig.rig.slots.length} meshes ${rig.meshReport.length} regions ${regions} vertices ${vertices}; idle ${rig.motion.animations.idle.duration} s, ${tracks.length} track(s), ${keys} key(s)`,
  );
  const importedClipNames = from === null ? [] : Object.keys(from.table);
  if (from !== null) log(`  animations beside the idle, from ${from.file} as written: ${importedClipNames.join(', ') || 'none'}`);
  log(faceAxisLine(rig.faceAxis));
  if (rig.turn !== null) log(turnLine(rig.turn));
  for (const w of rig.turnWarnings ?? []) log(`  WARN  ${w.code}: ${w.object} — ${w.detail}`);
  log(
    rig.idleKeys === 'ctl'
      ? `  idle keys ctl: ${rig.meshKeyed.length} mesh-driving bone(s) keyed by the idle, each keyed through a same-origin <bone>_ctl parent`
      : `  idle keys direct: ${rig.meshKeyed.length} mesh-driving bone(s) keyed in place, ${rig.rig.invariants === undefined ? 'so no invariants.idleDrivesMeshes is declared (it would switch nothing off)' : 'invariants.idleDrivesMeshes declared'}`,
  );
  for (const g of firstGate) {
    log(`  rigc ${g.label}: exit ${g.status}`);
    for (const l of g.lines) log(`    ${l.trim()}`);
  }
  for (const r of firstMotion) {
    if (r.candidate !== undefined) {
      log(`  rigc ${r.candidate.label}, candidate "${r.part}" with its declared stimulus: exit ${r.candidate.status}`);
      for (const l of r.candidate.lines) log(`    ${l.trim()}`);
    }
    if (r.reference === null) continue;
    log(`  rigc ${r.reference.label}, reference "${r.part}" (its unreduced source mesh): exit ${r.reference.status}`);
    for (const l of r.reference.lines) log(`    ${l.trim()}`);
  }
  for (const s of searches) for (const l of s.lines) log(`  ${l}`);
  if (finalGate !== null) {
    for (const g of finalGate) {
      log(`  rigc ${g.label}, the rig with its replayed step(s): exit ${g.status}`);
      for (const l of g.lines) log(`    ${l.trim()}`);
    }
    for (const r of finalMotion) {
      if (r.candidate !== undefined) {
        log(`  rigc ${r.candidate.label}, candidate "${r.part}" with its declared stimulus and replayed step(s): exit ${r.candidate.status}`);
        for (const l of r.candidate.lines) log(`    ${l.trim()}`);
      }
      if (r.reference === null) continue;
      log(`  rigc ${r.reference.label}, reference "${r.part}" against the rig with its replayed step(s): exit ${r.reference.status}`);
      for (const l of r.reference.lines) log(`    ${l.trim()}`);
    }
  }
  if (red.length > 0) {
    const problems: Problem[] = red.map((g) => ({
      code: 'RIG_RIGC_GREEN',
      object: `rigc ${g.label}`,
      detail: `exited ${g.status}${g.lines.length > 0 ? `: ${g.lines.map((l) => l.trim()).join(' | ')}` : ', and it printed nothing'}${rigcRanClause(g)}; ${[...ctlRemedies(g.lines, rig.controls, input.command ?? 'rig'), ...(from?.table[BODY_TURN_ANIM] === undefined ? contourBodyTurnRemedies(g.lines, cfg, rig) : [])].map((s) => `${s}; `).join('')}exit 0 is required before anything is written, and nothing was`,
    }));
    throw new PartsError(problems);
  }
  // Emit only after green: a part the motion gate did not accept refuses the stage, every part's problem named at once.
  refuseIfAny(motion.flatMap((r) => r.problems));
  if (motion.length > 0) {
    const rows = withMotion(rig.meshReport, motion, rig.autoMotion, replays);
    rig.meshReport.splice(0, rig.meshReport.length, ...rows);
    texts[2] = ['mesh_report.json', rigJsonText(rig.meshReport)];
  }
  const layout = rig.layout === undefined ? undefined : layoutCompanion(rig.layout, rig.rig, texts[0][1], texts.find(([n]) => n === SETS_FILE)?.[1]);
  // This stage owns the companion. A red run reaches neither cleanup nor emit.
  if (layout === undefined) rmSync(join(input.out, LAYOUT_FILE), { force: true });
  mkdirSync(join(input.out, 'images'), { recursive: true });
  for (const [file, img] of rig.images) writePng(join(input.out, 'images', file), img);
  for (const [file, text] of texts) writeFileSync(join(input.out, file), text);
  if (layout !== undefined) writeFileSync(join(input.out, LAYOUT_FILE), rigJsonText(layout));
  if (importedClipNames.length > 0 || Object.keys(rig.motion.animations).some(name => name !== 'idle')) {
    log('  Side clips have not been measured for texture stretch. Run rig-parts check --clip-stretch <scene.json> to measure them.');
  }
  if (rig.rig.constraints?.some(constraint => constraint.type === 'slider') === true) {
    log('  Slider dial ranges have not been measured for texture stretch. Run rig-parts check on this rig or rig-parts check --clip-stretch <scene.json>.');
  }
  log(`rig-parts rig: wrote ${join(input.out, 'rig.json')}, motion.json, mesh_report.json and ${rig.images.length} image(s) under ${join(input.out, 'images')}`);
  return rig;
}
