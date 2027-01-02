import { type AssemblyRules } from './assembly-reading.ts';
import { withoutCheckRows } from './checkrow.ts';
import { COINCIDE_LINE, SETUP_SEAM_TRANSMISSION_LINE, setupSeamTransmissionLine, supportLines } from './coincide.ts';
import { SETUP_PAINTING_LINE, setupPaintingLines } from './setuppainting.ts';
import { boundaryColourLines } from './boundarycolour.ts';
import { SOURCE_EXPOSURE_LINE, sourceExposureLines } from './sourceexposure.ts';
import { behindSeamLines } from './behindseams.ts';
import { CUT_MATERIAL_LINE, materialLines } from './cutmaterial.ts';
import { ART_JOINT_LINE, artJointLines } from './artjoints.ts';
import { join } from 'node:path';
import { physicsLines } from './physicscontrib.ts';
import { besideIdleLine, checkSummaryLine, type ComposedCharacterInput, type InputFileRecord, figureOpeningLines, type LoopSeamRequest, motionSeamRequiredLine, FOLD_LINE, LEVEL_LINE, LIMB_LINE, sliderStretchLine, STRESS_LINE, SWEEP_LINE, environmentLine, type CheckReport, DEFAULT_PACK_SHAPE, DEFAULT_PAGE_EDGES, JUDGEMENT_LINES, packedBuildLabel, type PackMode, parsePageSize, type PackShape, type PageEdges, rigcIdentity, REPORTED_LINES, type RigcRunner, runCheck, SEAM_MEAN_BAR, seamPairText, seamRigPxText, SOURCE_LINE, SEAM_PX_BAR, SEAM_PX_LEVEL, SEAM_PX_LEVEL_HIGH, WIND_BAND_LINE, windBandLines } from './check.ts';
import { failLine } from './errors.ts';
import { type Mask } from './raster/types.ts';
import { summaryText } from './requirements.ts';
import { packLines, judgementLine, foldsLines, levelLines, limbCheckLines, sweepCheckLines, motionSeamLines, clothLines, requirementText, checkWrote } from './build-lines.ts';
import { loopCheckLine } from './build-loop.ts';
import { type Log } from './build-inputs.ts';

export interface CheckStageInput {
  assemblyRules?: AssemblyRules;
  /** The directory holding rig.json and motion.json. */
  rig: string;
  /**
   * The directory holding parts.json and parts/ (`--parts`). Absent, it is the
   * rig directory, where a missing parts.json is measured without (issue #77);
   * named, a missing one is refused.
   */
  parts?: string;
  out: string;
  /** The painting `--source` names (issue #77): adds the setup pose against it. */
  source?: string;
  /** Internal build painting for the report only; does not enable source gates. */
  supportSource?: string;
  /** Transient source observation passed by assembly, never a public output. */
  supportFigure?: Mask;
  /** The packed build's `--page-edges`; {@link DEFAULT_PAGE_EDGES} when absent. */
  pageEdges?: PageEdges;
  /** The packed build's `--pack-shape`; {@link DEFAULT_PACK_SHAPE} when absent. */
  packShape?: PackShape;
  /** The packed build's `--page-size`; rigc's default when absent (issue #1273). */
  pageSize?: number;
  /** The scene's declared requirements (`--requirements`, issue #93); absent, nothing is read, written or printed for them. */
  requirements?: string;
  /** The path `check.json`'s `requirements.file` records (issue #556): `config.requirements` as declared when build read it from the config; absent, `requirements` as given. */
  requirementsAs?: string;
  /** The config `build` read (issue #607), recorded as `check.json`'s `config`; absent, no key is written, as `check` alone writes none. */
  config?: InputFileRecord;
  /**
   * `check --seam-pairs` (issue #202): split the seam's counted pixels by pair
   * and draw each pair's picture even when the bar passes. A failing seam is
   * always split; absent and passing, nothing is written or printed for it.
   */
  seamPairs?: boolean;
  /** `check --keep-stills` (issue #209): leave the setup-pose still and its `frames.json` under {@link STILL_DIR}. */
  keepStills?: boolean;
  /** Skip the extra extremes renders and remove stale extremes outputs (issue #829). */
  noExtremes?: boolean;
  /** Use the stock idle render as scratch for compose preview. */
  previewIdle?: boolean;
  /** Declared RGBA loop seam bar and warm-up cap for the shipped idle render (issue #1590). */
  loopSeam?: LoopSeamRequest;
  /** `check --set <name>` (issue #454): measure one declared alternate set's setup-pose seam and recomposite figures. */
  set?: string;
  /** `check --all-sets` (issue #454): measure every declared alternate set's setup-pose seam and recomposite figures. */
  allSets?: boolean;
  /**
   * `check --environment <file>` (issue #538): a `rigc-environment/1` schedule every render a bar or a warning reads
   * with the physics on is posed under; absent, no render argument and no byte of `check.json` moves.
   */
  environment?: string;
  /**
   * `check --wind-band <spec.json>` (issue #590): a `rig-parts-wind-band/1` steady-wind sweep specification;
   * absent, no sweep runs and no byte of `check.json` moves.
   */
  windBand?: string;
  /** Bound character manifests when checking a composed rig (issue #1679). */
  characters?: readonly ComposedCharacterInput[];
}

/**
 * Run the check and print its report. Returns the report; `figures.PASS` says
 * whether every bar was met, and each one that was not is printed as a FAIL
 * line here. Throws a PartsError when the check could not measure at all.
 */
export function checkStage(input: CheckStageInput, rigc: RigcRunner, bin: string, log: Log): CheckReport {
  const pageSize = parsePageSize(input.pageSize);
  const v = rigc(['--version']);
  log(`rig-parts check: ${input.rig} -> ${input.out}`);
  const versionLines = v.out.trim().split('\n');
  const entryLine = versionLines.find((l) => l.startsWith('entry:'));
  log(`  ${rigcIdentity(bin, v)}${entryLine === undefined ? '' : `; ${entryLine}`}`);
  const mode: PackMode = { pageEdges: input.pageEdges ?? DEFAULT_PAGE_EDGES, packShape: input.packShape ?? DEFAULT_PACK_SHAPE, ...(pageSize === undefined ? {} : { pageSize }) };
  const r = runCheck(
    input.rig, input.out, rigc, input.parts, mode, input.source, input.requirements, input.seamPairs === true,
    input.keepStills === true, input.set, input.allSets === true, input.environment, input.requirementsAs, input.config,
    input.windBand, input.noExtremes === true, input.supportSource, input.supportFigure, input.assemblyRules, input.loopSeam, input.previewIdle,
    input.characters,
  );
  if (r.figures.environment !== undefined) log(`  ${environmentLine(r.figures.environment)}`);
  log(`  gate rig-play (rigc ${packedBuildLabel(mode)}), verbatim:`);
  for (const l of r.gateHtml) log(l);
  for (const l of packLines(r)) log(`  ${l}`);
  for (const line of r.extremes ?? []) log(`  ${line}`);
  const fig = r.figures;
  const seam = fig.loop_seam;
  if (seam?.status === 'met') {
    const reading = `warm-up ${seam.warmup}/${seam.cap}, ${seam.pixelsAbove} px over ${seam.bar.channelDelta} (<= ${seam.bar.pixelsAbove}), ` +
      `${seam.differingPixels} differing px, max RGBA delta ${seam.maxChannelDelta}`;
    log(fig.bar_outcomes.loop.status === 'PASS'
      ? `  loop: PASS — physics-on idle, ${reading}`
      : `  loop: FAIL — physics-on bar met, keyed RGB max |d| ${fig.loop_max_diff} (0 required), ${reading}`);
  } else if (r.idle === null) log(`  loop: SKIP — ${fig.skipped?.loop ?? ''}`);
  else log(`  ${loopCheckLine(r.idle, fig.loop_max_diff, fig.loop_physics?.length ?? 0)}`);
  if (r.loopPhysics !== null) log(`  ${r.loopPhysics}`);
  const beside = besideIdleLine(r.besideIdle, fig[LEVEL_LINE] !== undefined, (fig[FOLD_LINE]?.physics_off_skipped?.length ?? 0) > 0);
  if (beside !== null) log(`  ${beside}`);
  if (r.seamViewport === null || fig.seam_mean === null) log(`  seam: SKIP — ${fig.skipped?.seam ?? ''}`);
  else {
    log(
      `  seam${fig.seam_border === undefined ? '' : ` (config.scene: ${fig.seam_border.frame_px_left_out} frame px on the painting's border rows and columns left out, ${fig.seam_border.px_over_40_left_out} of them over ${SEAM_PX_LEVEL})`}: setup pose at ${r.seamViewport.pixelWidth}x${r.seamViewport.pixelHeight}, scale ${(fig.seam_frame_scale ?? r.seamViewport.scale).toFixed(4)}: mean |d| ${fig.seam_mean} (<= ${SEAM_MEAN_BAR.toFixed(1)}), ` +
        `${fig.seam_px_over_40} px over ${SEAM_PX_LEVEL}, ${fig.seam_frame_scale === null || fig.seam_px_over_40 === null ? '' : seamRigPxText(fig.seam_px_over_40, fig.seam_frame_scale)} rig px (the count / s²; <= ${SEAM_PX_BAR}), ${fig.seam_px_over_80} px over ${SEAM_PX_LEVEL_HIGH} (reported)`,
    );
    if (fig.seam_scope !== undefined) log(`  seam scope: ${fig.seam_scope.mode}, denominator ${fig.seam_scope.denominator_px} source cells; union ${fig.seam_scope.domain?.viewport.pixelWidth}x${fig.seam_scope.domain?.viewport.pixelHeight}, numerator ${fig.seam_scope.domain?.numerator}; auto-frame raw mean ${fig.seam_scope.auto_frame_raw.mean}, ${fig.seam_scope.auto_frame_raw.px_over_40} px over ${SEAM_PX_LEVEL} at scale ${fig.seam_scope.auto_frame_raw.frame_scale} (diagnostic only)`);
    const pairs = fig.seam_pairs ?? [];
    pairs.forEach((row, i) => log(`  seam pair ${i + 1} of ${pairs.length}: ${seamPairText(row)}`));
    if (fig.sets !== undefined) {
      for (const [setName, setFig] of Object.entries(fig.sets)) {
        log(
          `  seam (${setName})${setFig.seam_border === undefined ? '' : ` (config.scene: ${setFig.seam_border.frame_px_left_out} frame px on the painting's border rows and columns left out, ${setFig.seam_border.px_over_40_left_out} of them over ${SEAM_PX_LEVEL})`}: setup pose at ${setFig.render_px}, scale ${setFig.seam_frame_scale.toFixed(4)}: mean |d| ${setFig.seam_mean} (<= ${SEAM_MEAN_BAR.toFixed(1)}), ` +
            `${setFig.seam_px_over_40} px over ${SEAM_PX_LEVEL}, ${seamRigPxText(setFig.seam_px_over_40, setFig.seam_frame_scale)} rig px (the count / s²; <= ${SEAM_PX_BAR}), ${setFig.seam_px_over_80} px over ${SEAM_PX_LEVEL_HIGH} (reported)`,
        );
        if (setFig.seam_scope !== undefined) {
          const scope = setFig.seam_scope;
          log(`  seam scope (${setName}): ${scope.mode}, denominator ${scope.denominator_px} base source cells; union ${scope.domain?.viewport.pixelWidth}x${scope.domain?.viewport.pixelHeight}, numerator ${scope.domain?.numerator}; whole canonical ${scope.whole.px_over_40} px over ${SEAM_PX_LEVEL}, mean ${scope.whole.mean}; auto-frame raw ${scope.auto_frame_raw.px_over_40} at scale ${scope.auto_frame_raw.frame_scale} (diagnostic only); effects ${JSON.stringify(scope.effects)}, changes ${JSON.stringify(withoutCheckRows(scope.changes))}${scope.unavailable === undefined ? '' : `; ${JSON.stringify(scope.unavailable)}`}`);
          for (const pair of scope.pairs ?? []) log(`  seam inheritance (${setName}): ${JSON.stringify(pair.parts)}, whole ${pair.whole_px_over_40}, affected ${pair.affected_px_over_40}, inherited from base ${pair.inherited_px_over_40} px over ${SEAM_PX_LEVEL}`);
        }
        const setPairs = setFig.seam_pairs ?? [];
        setPairs.forEach((row, i) => log(`  seam pair (${setName}) ${i + 1} of ${setPairs.length}: ${seamPairText(row)}`));
      }
    }
  }
  for (const name of JUDGEMENT_LINES) log(`  ${judgementLine(name, fig[name])}`);
  for (const row of fig.slider_stretch?.rows ?? []) log(sliderStretchLine(row, true));
  const noPartsMap = new Map((r.noPartsBars ?? []).map(b => [b.bar, b.reason]));
  const folds = fig[FOLD_LINE];
  if (folds !== undefined) for (const l of foldsLines(folds)) log(`  ${l}`);
  const level = fig[LEVEL_LINE];
  if (level !== undefined) for (const [i, l] of levelLines(level).entries()) log(`  ${i === 0 ? '' : '  '}${l}`);
  else if (noPartsMap.has(LEVEL_LINE)) log(`  ${LEVEL_LINE}: SKIP — ${noPartsMap.get(LEVEL_LINE)}`);
  const stress = fig[STRESS_LINE];
  if (stress !== undefined) log(`  ${judgementLine(STRESS_LINE, stress)}`);
  else if (noPartsMap.has(STRESS_LINE)) log(`  ${STRESS_LINE}: SKIP — ${noPartsMap.get(STRESS_LINE)}`);
  const limbs = fig[LIMB_LINE];
  if (limbs !== undefined) for (const [i, l] of limbCheckLines(limbs).entries()) log(`  ${i === 0 ? '' : '  '}${l}`);
  else if (noPartsMap.has(LIMB_LINE)) log(`  ${LIMB_LINE}: SKIP — ${noPartsMap.get(LIMB_LINE)}`);
  const sweep = fig[SWEEP_LINE];
  if (sweep !== undefined) for (const [i, l] of sweepCheckLines(sweep, r.sweepSteps).entries()) log(`  ${i === 0 ? '' : '  '}${l}`);
  else if (noPartsMap.has(SWEEP_LINE)) log(`  ${SWEEP_LINE}: SKIP — ${noPartsMap.get(SWEEP_LINE)}`);
  for (const [i, l] of motionSeamLines(r.motionSeam).entries()) log(`  ${i === 0 ? '' : '  '}${l}`);
  if (r.motionSeam.required !== undefined) log(`  ${motionSeamRequiredLine(r.motionSeam.required)}`);
  if ((r.characterReports?.length ?? 0) > 1) {
    for (const cr of r.characterReports!) {
      const cf = cr.figures;
      log(`  character "${cr.id}" (offset [${cr.offset.join(', ')}], scale ${cr.scale}):`);
      if (cr.seamViewport !== null && cf.seam_mean !== null) {
        log(`    seam (${cr.id}): setup pose at ${cr.seamViewport.pixelWidth}x${cr.seamViewport.pixelHeight}, scale ${(cf.seam_frame_scale ?? cr.seamViewport.scale).toFixed(4)}: mean |d| ${cf.seam_mean} (<= ${SEAM_MEAN_BAR.toFixed(1)}), ${cf.seam_px_over_40} px over ${SEAM_PX_LEVEL}, ${cf.seam_frame_scale === null || cf.seam_px_over_40 === null ? '' : seamRigPxText(cf.seam_px_over_40, cf.seam_frame_scale)} rig px (<= ${SEAM_PX_BAR}), ${cf.seam_px_over_80} px over ${SEAM_PX_LEVEL_HIGH} (reported)`);
      }
      for (const name of ['BREATH_VISIBLE', 'BLINK_NO_HOLE', 'TIP_OVER_ROOT', 'STILL_REGIONS_DARK'] as const) {
        log(`    ${judgementLine(`${name} (${cr.id})`, cf[name])}`);
      }
      if (cf[LEVEL_LINE] !== undefined) log(`    ${LEVEL_LINE} (${cr.id}): ${cf[LEVEL_LINE].status}`);
      if (cf[STRESS_LINE] !== undefined) log(`    ${judgementLine(`${STRESS_LINE} (${cr.id})`, cf[STRESS_LINE])}`);
      if (cf[LIMB_LINE] !== undefined) log(`    ${LIMB_LINE} (${cr.id}): ${cf[LIMB_LINE].status} — ${cf[LIMB_LINE].parts.length} limb part(s)`);
      if (cf[SWEEP_LINE] !== undefined) log(`    ${SWEEP_LINE} (${cr.id}): ${cf[SWEEP_LINE].status} — ${cf[SWEEP_LINE].joints.length} joint(s)`);
      for (const l of motionSeamLines(cr.motionSeam)) log(`    (${cr.id}) ${l}`);
      log(`    ${judgementLine(`RECOMPOSITE_HOLES (${cr.id})`, cf.RECOMPOSITE_HOLES)}`);
    }
  }
  for (const [i, l] of figureOpeningLines(r.figureOpenings).entries()) log(`  ${i === 0 ? '' : '  '}${l}`);
  for (const [i, l] of clothLines(r.cloth).entries()) log(`  ${i === 0 ? '' : '  '}${l}`);
  if (r.physics !== undefined) for (const [i, l] of physicsLines(r.physics).entries()) log(`  ${i === 0 ? '' : '  '}${l}`);
  for (const name of REPORTED_LINES) log(`  ${judgementLine(name, fig[name])}`);
  if (fig.sets !== undefined) {
    for (const [setName, setFig] of Object.entries(fig.sets)) {
      log(`  ${judgementLine(`RECOMPOSITE_HOLES (${setName})`, setFig.RECOMPOSITE_HOLES)}`);
    }
  }
  const vsSource = fig[SOURCE_LINE];
  if (vsSource !== undefined) log(`  ${judgementLine(SOURCE_LINE, vsSource)}`);
  const windBand = fig[WIND_BAND_LINE];
  if (windBand !== undefined) for (const l of windBandLines(windBand)) log(`  ${l}`);
  const cutMaterial = fig[CUT_MATERIAL_LINE];
  if (cutMaterial !== undefined) for (const line of materialLines(cutMaterial)) log(`  ${line}`);
  const artJoints = fig[ART_JOINT_LINE];
  if (artJoints !== undefined) for (const line of artJointLines(artJoints)) log(`  ${line}`);
  const partSupport = fig[COINCIDE_LINE];
  if (partSupport !== undefined) for (const line of supportLines(partSupport)) log(`  ${line}`);
  const seamTransmission = fig[SETUP_SEAM_TRANSMISSION_LINE];
  if (seamTransmission !== undefined) log(setupSeamTransmissionLine(seamTransmission));
  const setupPainting = fig[SETUP_PAINTING_LINE];
  if (setupPainting !== undefined) for (const line of setupPaintingLines(setupPainting)) log(`  ${line}`);
  for (const line of boundaryColourLines(r.boundaryColour)) log(`  ${line}`);
  for (const line of behindSeamLines(r.behindSeams)) log(`  ${line}`);
  const sourceExposure = fig[SOURCE_EXPOSURE_LINE];
  if (sourceExposure !== undefined) for (const line of sourceExposureLines(sourceExposure)) log(`  ${line}`);
  if (r.requirements !== null) {
    for (const [name, line] of Object.entries(r.requirements.lines)) log(`  ${requirementText(name, line)}`);
    log(`  ${summaryText(r.requirements.summary)}`);
  }
  log(`  gate: rig-play ${fig.gate_spine_html_green ? 'green' : 'RED'} (${fig.rigc_entry.entry}${fig.rigc_entry.spine_core === null ? ', rigc\'s own validator' : `, the spine-core ${fig.rigc_entry.spine_core} round trip`})`);
  const wrote = checkWrote(r, input.out, input.previewIdle);
  log(`  wrote ${[...wrote.written.map((w) => join(input.out, w)), ...wrote.dirs.map((d) => `${join(input.out, d)}/`)].join(', ')}`);
  for (const p of r.problems) log(failLine(p));
  log(checkSummaryLine(r));
  return r;
}
