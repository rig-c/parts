/**
 * Pure report-line formatters for `assembleStage`. Returns exact `string[]`
 * lines so `assembleStage` stays focused on staging, verification, and writes.
 */
import { type AssembleResult, capOwnershipLines, cutLines, driftLine, edgeSplitLines, ERROR_LIMIT, type ExcludedCount, excludedLines, figureMaskLines, figuresLine, groundWarning, hiddenLines, holeKindsLine, holeLines, type IslandCount, islandLines, limbLines, pinholesLine, scenePhrase, SINGLE_RUN_FACE_TAGS, softOcclusionLine, type SplitCount, splitLines, uncoveredLine } from './assemble.ts';
import { driftShare, fringeLines, singleRunPadLine } from './build-assembly-lines.ts';
import { type AssembleOutputs, type AssembleStageInput } from './build-inputs.ts';
import { materialLines } from './cutmaterial.ts';
import { edgeResidualLines } from './edgeresidual.ts';
import { editedPartFrontColourLines } from './editedparts.ts';
import { EDGE_CONTRAST, PAINTING_ALLOCATION_FILE, PAINTING_EDGE_COVERAGE_TRANSFER } from './paintingedges.ts';
import { type AlternatePartsRecord, type PartRecord, tagOf } from './parts.ts';
import { ownershipLines, provenanceLines } from './provenance.ts';
import { AUTHOR_NO_ROLE, isAuthorTag } from './tags.ts';

export const ASSEMBLE_YIELD_NOTHING = 'ASSEMBLE_YIELD_NOTHING';

/**
 * One line per part whose layer the author made (issue #256), in draw order:
 * `  author-made: part "hand" (full:author:hand) — an author-made layer, …`.
 * No line when no part came from one, so a plan of See-through layers prints
 * what it printed before.
 */
export function authorPartLines(parts: readonly PartRecord[]): string[] {
  return parts.filter((p) => isAuthorTag(tagOf(p.from) ?? '')).map((p) => `  author-made: part "${p.name}" (${p.from}) — ${AUTHOR_NO_ROLE}`);
}

export interface AlternateBuiltSummary {
  record: AlternatePartsRecord;
  excluded: ExcludedCount[];
  islands: IslandCount[];
  splits: SplitCount[];
  capSplits: SplitCount[];
}

export interface AssembleReportInput {
  result: AssembleResult;
  input: Pick<AssembleStageInput, 'full'>;
  outs: AssembleOutputs;
  ground: 'plain' | 'busy' | undefined;
  singleRun: boolean;
  materialAsked: boolean;
  pinholes: Parameters<typeof pinholesLine>[0];
  altBuilt: readonly AlternateBuiltSummary[];
  scopedYield: readonly string[];
  yieldedParts: ReadonlySet<string>;
  figurePath: string | null;
}

export function assembleReportLines(args: AssembleReportInput): string[] {
  const { result, input, outs, ground, singleRun, materialAsked, pinholes, altBuilt, scopedYield, yieldedParts, figurePath } = args;
  const lines: string[] = [];
  const log = (line: string): void => { lines.push(line); };
  const [W, H] = result.parts.rig_size;
  log(`rig-parts assemble: ${result.images.length} part(s) on a ${W}x${H} rig (${result.parts.scale_rig_per_source} rig px per source px), seam rule ${result.seamRule}, projection rule ${result.projectRule}`);
  // Issue #996: a ground declared or defaulted plain whose border ring is not one colour, under project: visible only.
  const groundWarn = groundWarning(result.groundShare, ground, result.projectRule);
  if (groundWarn !== null) log(`  WARN  ${groundWarn.code}: ${groundWarn.object} — ${groundWarn.detail}`);
  // Issue #953: what the painting's edges resolved, under the visible rule only.
  if (result.paintingEdges !== undefined) {
    const e = result.paintingEdges;
    log(`painting edges: ${e.resolved} edge px resolved from the painting (${e.unseparated} against the two reference colours where the window's far sides overlap), ${e.changed} part px changed; left as they were: ${e.skipped.cover} under a part the two-layer model does not carry, ${e.skipped.contrast} where the painting draws no edge (contrast below ${EDGE_CONTRAST}), ${e.skipped.locked} kept, feathered, a patch or a turn's moving pair, ${e.skipped.noBehind} with no behind pixel in the window; ${e.skipped.pieces} part px not written so a part's art keeps its pieces`);
    const a = e.allocation;
    log(`painting owner: ${a.supplier}; ${a.fallbackHeld} clean-fallback part px held by piece preservation`);
    log(`${PAINTING_EDGE_COVERAGE_TRANSFER}: ${a.coverageTransfers.reduce((n, row) => n + row.pixels.count, 0)} native rig px; membership in ${PAINTING_ALLOCATION_FILE}`);
    for (const [reason, px] of Object.entries(a.refused)) log(`  painting owner refused: ${reason}, ${px} edge px`);
    for (const fault of a.lineage) log(`  painting receiver refused: "${fault.receiver}", ${fault.reason}; one declared raw-plan ancestor is required`);
    // Issue #996: under a declared busy ground, what the two ground rules left.
    if (ground === 'busy') log(`  busy ground (assemble.ground): ${e.skipped.mix} behind-side px left that are not a mix of the two reference colours, ${e.skipped.support} part px not raised outside the part's own support`);
  }
  if (result.edgeResiduals !== undefined) for (const line of edgeResidualLines(result.edgeResiduals)) log(line);
  // Issue #359: one run, said, so a reader of the lines knows no head run was placed.
  if (singleRun) log(`  one run: ${input.full} holds the face (${SINGLE_RUN_FACE_TAGS.join(', ')}), so no head run is read; every part comes from the full run`);
  // Issue #366: a file that is not the resolution square was padded to it; said, with where parts.json records it. None for a square file.
  const pad = result.parts.single_run_pad;
  if (pad !== undefined) log(singleRunPadLine(input.full, pad));
  for (const p of result.parts.parts) {
    const underfillSuffix = p.from === 'head:face' && (result.headFaceUnderfillPx ?? 0) > 0 ? ` underfill=${result.headFaceUnderfillPx}px(full:face)` : '';
    log(
      `  ${p.name.padEnd(11)} ${p.from.padEnd(16)} ${`${p.w}x${p.h}`.padEnd(9)} @${String(p.x).padStart(4)},${String(p.y).padStart(4)} ` +
        `op=${String(p.opaque_px).padStart(6)} vis=${String(p.visible_px).padStart(6)} src=${String(p.source_px_taken).padStart(6)}/${String(p.projected_core_px).padStart(6)} ` +
        `unproj=${String(p.visible_not_projected_px).padStart(5)} drift=${String(p.refused_drift_px).padStart(5)} ${driftShare(p.refused_drift_px, p.projected_core_px)} merged=${p.merged_px} seam=${p.seam_override_px}${underfillSuffix}`,
    );
  }
  for (const line of provenanceLines(result.parts.parts)) log(line);
  for (const line of editedPartFrontColourLines(result.editedPartFrontColours ?? [], ERROR_LIMIT)) log(line);
  for (const line of ownershipLines(result.parts.cut_ownership ?? [])) log(line);
  for (const alt of altBuilt) for (const line of [...provenanceLines(alt.record.records), ...ownershipLines(alt.record.cut_ownership ?? [])]) log(`  set "${alt.record.name}" ${line.trimStart()}`);
  // Issue #256: one line per part from an author-made layer, so it never reads as See-through's. None without one.
  for (const l of authorPartLines(result.parts.parts)) log(l);
  for (const l of edgeSplitLines(result.edgeSplits)) log(l);
  // One line per plan part an assemble.cuts entry cut, before the fringe lines: the cut is made first. None without cuts.
  for (const l of cutLines(result.cuts)) log(l);
  if (materialAsked) for (const line of materialLines({ status: 'SKIP', rows: result.cutMaterial, reason: 'assemble source readings only; check --requirements judges declared joint material' })) log(`  ${line}`);
  // Issue #349: one line per part a limb took, and one per joint with its cap's pixels. None without limbs.
  for (const l of limbLines(result.limbs)) log(l);
  for (const l of fringeLines(result.parts.parts)) log(l);
  // Issue #359: one line per hidden-art layer and what read it. None without one.
  for (const l of hiddenLines(result.hidden)) log(l);
  const total = (k: 'opaque_px' | 'visible_px' | 'occluded_px' | 'source_px_taken' | 'visible_not_projected_px'): number => result.parts.parts.reduce((a, p) => a + (p[k] ?? 0), 0);
  const [op, vis, occ, taken, unproj] = (['opaque_px', 'visible_px', 'occluded_px', 'source_px_taken', 'visible_not_projected_px'] as const).map(total);
  const pct = (n: number): string => `${((100 * n) / op).toFixed(1)}%`;
  log(
    `  pixels: opaque ${op} = visible ${vis} + occluded ${occ} (${pct(occ)}); taken from the painting ${taken} (${pct(taken)}); ` +
      `visible but not projected ${unproj} (${pct(unproj)})`,
  );
  const ghosts = Object.values(result.parts.ghost_px).reduce((a, b) => a + b, 0);
  log(`  ghost px removed: ${ghosts} over ${Object.keys(result.parts.ghost_px).length} layer(s)`);
  const scene = result.parts.scene === undefined ? null : scenePhrase(result.parts.scene, W * H);
  log(figuresLine(result.figures, scene));
  for (const l of holeLines(result.figures, scene)) log(l);
  if (result.figures.uncoveredErrorPx > 0) log(holeKindsLine(result.holeKinds, scene));
  for (const u of result.uncovered) log(uncoveredLine(u, scene));
  if (result.figureMask !== undefined) for (const l of figureMaskLines(result.figureMask, scene)) log(l);
  log(pinholesLine(pinholes, altBuilt.map((b) => b.record.name)));
  for (const d of result.drift) log(driftLine(d));
  for (const part of scopedYield) {
    if (!yieldedParts.has(part)) log(`${ASSEMBLE_YIELD_NOTHING}: part ${JSON.stringify(part)} — no eligible projection refusal to yield in the base or alternate sets`);
  }
  for (const d of result.softOcclusion ?? []) log(softOcclusionLine(d));
  for (const line of result.cropClipped ?? []) log(line);
  // Issue #588: per subset set, one line per limb part cut from a layer of more than one island, then (issue #587) one
  // per limb part and base part over it that took a pixel. None otherwise.
  // Issue #609: then one per limb part cut from a layer of one island that also holds a limb the set does not carry.
  for (const b of altBuilt) for (const l of [...islandLines(b.record.name, b.islands), ...splitLines(b.record.name, b.splits), ...capOwnershipLines(b.record.name, b.capSplits), ...excludedLines(b.record.name, b.excluded)]) log(l);
  log(`wrote ${outs.partsJson}, ${result.images.length} PNG(s) in ${outs.partsDir}, ${outs.recomposite}, ${outs.errorMap} (uncovered error px red, covered error px blue, the painting grey)${figurePath === null ? '' : `, ${figurePath} (the figure, white, the recomposite was read inside)`}`);
  return lines;
}
