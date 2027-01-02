/**
 * Pure report-line formatters for `rigStage`. Returns exact `string[]` lines
 * without touching the filesystem or running rigc.
 */
import { join } from 'node:path';
import { residualClause } from './autoenvelope.ts';
import { allocationClause, stageBClause, unboundedClause } from './automesh.ts';
import { motionClause } from './automotion.ts';
import { type MultiIntervalRow, readingText, type ReplayRow, roleReadings } from './autoreplay.ts';
import { type GateRun, type MotionGateRun, type ReplaySearchRun } from './build-gates.ts';
import { faceAxisLine, strayClause, turnLine } from './build-lines.ts';
import { type RigOutput } from './rig.ts';

export interface RigReportLinesInput {
  cfgKey: string;
  rigSize: readonly [number, number];
  partCount: number;
  rig: RigOutput;
  fromFile: string | null;
  importedClipNames: readonly string[];
  motion: readonly MotionGateRun[];
  replays: ReadonlyMap<string, ReplayRow | MultiIntervalRow>;
  firstGate: readonly GateRun[];
  firstMotion: readonly MotionGateRun[];
  searches: readonly ReplaySearchRun[];
  finalGate: readonly GateRun[] | null;
  finalMotion: readonly MotionGateRun[];
}

export function rigReportLines(args: RigReportLinesInput): string[] {
  const { cfgKey, rigSize, partCount, rig, fromFile, importedClipNames, motion, replays, firstGate, firstMotion, searches, finalGate, finalMotion } = args;
  const lines: string[] = [];
  const log = (line: string): void => { lines.push(line); };
  log(`rig-parts rig: ${cfgKey}, rig ${rigSize[0]}x${rigSize[1]}, ${partCount} part(s)`);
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
  if (fromFile !== null) log(`  animations beside the idle, from ${fromFile} as written: ${importedClipNames.join(', ') || 'none'}`);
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
  return lines;
}

export function rigOutputHintLines(rig: RigOutput, out: string, importedClipNames: readonly string[]): string[] {
  const lines: string[] = [];
  if (importedClipNames.length > 0 || Object.keys(rig.motion.animations).some((name) => name !== 'idle')) {
    lines.push('  Side clips have not been measured for texture stretch. Run rig-parts check --clip-stretch <scene.json> to measure them.');
  }
  if (rig.rig.constraints?.some((constraint) => constraint.type === 'slider') === true) {
    lines.push('  Slider dial ranges have not been measured for texture stretch. Run rig-parts check on this rig or rig-parts check --clip-stretch <scene.json>.');
  }
  lines.push(`rig-parts rig: wrote ${join(out, 'rig.json')}, motion.json, mesh_report.json and ${rig.images.length} image(s) under ${join(out, 'images')}`);
  return lines;
}
