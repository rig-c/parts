import { withoutCheckRows } from './checkrow.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { CLOTH_LINE, type ClothLine, clothWarnText, frameRuns, MOTION_SEAM_LINE, type MotionSeamLine, type MotionSeamPlant, motionSeamWarnText, motionJointContactLines, FOLD_LINE, type FoldsLine, LEVEL_LINE, type LevelLine, LIMB_LINE, type LimbLine, SWEEP_LINE, type SweepLine, REQUIREMENTS_DIR, type CheckReport, type JudgementLine, type ReportedLine, SEAM_DIR, SEAM_PX_LEVEL_HIGH, SPINEBOY_YARDSTICK, STILL_DIR } from './check.ts';
import { type RequirementLine } from './requirements.ts';
import { type FaceAxis, type StrayCleared, type TurnRow } from './rig.ts';
import { TURN_BONE } from './turn.ts';
import { pyRound } from './round.ts';

/**
 * What a declared `source.stray` cleared, as the rig stage prints it on the part's mesh line (issue #172): empty when
 * nothing was declared or nothing was left out, so such a line prints what it always printed.
 */
export function strayClause(cleared: StrayCleared | undefined): string {
  if (cleared === undefined || cleared.islands === 0) return '';
  return `; stray cleared ${cleared.islands} island(s), ${cleared.pixels} of ${cleared.art_pixels} art px, from the art every reader of the mesh takes (the image is drawn as assembled)`;
}

/** The pack line as it is printed: rigc's own, then the page's opaque share beside the spineboy yardstick. */
export function packLines(r: CheckReport): string[] {
  if (r.pack.length === 0) return ['pack: no pack line in the build output'];
  return r.pack.map((p) => {
    const op = r.packOpaque.find((o) => o.page === p.page);
    return `${p.line}; page opaque ${op === undefined ? 'not measured (page not on disk)' : `${(op.share * 100).toFixed(1)}%`} (alpha > 0) — spineboy yardstick ${SPINEBOY_YARDSTICK}, a reference and not a bar`;
  });
}

function showFigure(v: unknown): string {
  if (Array.isArray(v)) return v.length === 0 ? 'none' : v.map(showFigure).join(' | ');
  if (typeof v === 'object' && v !== null) return Object.entries(v).filter(([key]) => !['row_scope', 'row_kind', 'row_subjects'].includes(key)).map(([k, x]) => `${k} ${showFigure(x)}`).join(', ');
  return String(v);
}

/**
 * The rig stage's face-axis line (issue #239): the eye line's angle, the parts it runs between and the face bones
 * turned to it, or why there is no line and the face bones keep the page's axes — the note a one-eyed painting gets.
 * With a line it also names the `invariants.axes` entry written for rigc's A51, its tolerance, or why none was; and
 * the entry holding the face bones whose own tip lies along the line, or each such bone with why it is not held
 * (issue #258) — a face with no entry is never silent.
 */
export function faceAxisLine(f: FaceAxis): string {
  const own = f.ownTip.length === 0 ? '' : `; ${f.ownTip.join(', ')} ${f.ownTip.length === 1 ? 'takes its' : 'take their'} own tip`;
  if (f.degrees === null) return `  face axis: none — ${f.none}; ${f.ownTip.length === 0 ? 'the face bones keep' : 'the other face bones keep'} the page's axes${own}`;
  const turned = f.turned.length === 0 ? 'no face bone to turn' : `${f.turned.join(', ')} turned to it`;
  const held =
    f.axis !== null
      ? `; invariants.axes "${f.axis.name}" holds ${f.axis.bones.join(', ')} to the line through ${f.axis.through.join(' -> ')}, tolerance ${f.axis.tolerance} degrees (rigc's A51)`
      : f.noAxis !== null
        ? `; no invariants.axes entry: ${f.noAxis}`
        : '';
  // Issue #258: the tipped face bones are held in an entry of their own, or each is named with why it is not.
  const tips =
    f.noAxis !== null && f.turned.length === 0
      ? ''
      : `${f.tipAxis === null ? '' : `; invariants.axes "${f.tipAxis.name}" holds ${f.tipAxis.bones.join(', ')}, whose own tips lie along the line within whole-pixel rounding, tolerance ${f.tipAxis.tolerance} degrees (rigc's A51)`}${f.tipOff.map((t) => `; ${t}`).join('')}`;
  // Issue #250: the slotless bone carrying the face's up axis under head, or why there is none.
  const up = f.headUp !== null ? `; head_up under head along the face's up axis, ${f.headUp.rotation} degrees, ${f.headUp.length} px (head's origin to the eye midpoint along it)` : f.headUpNone !== null ? `; no head_up: ${f.headUpNone}` : '';
  return `  face axis: ${pyRound(f.degrees, 6)} degrees, the line through the eye bones eye_r and eye_l (on ${f.parts[0]} and ${f.parts[1]}); ${turned}${own}${held}${tips}${up}`;
}

/**
 * The rig stage's turn line (issue #251): the control, and per carried part its fraction, the depth it came from and
 * how many twins carry it — a part at the pivot depth said to stay. Printed only when the config has `turn`.
 */
export function turnLine(rows: readonly TurnRow[]): string {
  const carried = rows.filter((r) => r.twins.length > 0);
  const twins = carried.reduce((n, r) => n + r.twins.length, 0);
  const parts = rows.map((r) => (r.twins.length === 0 ? `${r.part} stays (depth ${r.depth}, the pivot's)` : `${r.part} ${r.fraction} (depth ${r.depth}, ${r.twins.length} twin(s))`));
  return `  turn: control "${TURN_BONE}" under root, keyed by nothing; ${carried.length} part(s) carried by ${carried.length} transform constraint(s) over ${twins} twin bone(s), each part's x a fraction of the control's: ${parts.join(', ')}`;
}

/** A judgement line as the console prints it: its name, its status, then its figures and bars as check.json holds them (a SKIP prints its reason). */
export function judgementLine(name: string, line: JudgementLine | ReportedLine): string {
  if (line.status === 'SKIP') return `${name}: SKIP — ${String(line.reason)}`;
  return `${name}: ${line.status} — ${Object.entries(line)
    .filter(([k]) => k !== 'status')
    .map(([k, v]) => `${k} ${showFigure(v)}`)
    .join('; ')}`;
}

/**
 * The fold line (issues #320, #333, #363) as the console prints it: the status,
 * what was read and at what rate, and then each folding mesh on a line of its
 * own, with physics on and off side by side (and its physics constraints named
 * when only physics folds it), rigc's own words, and the declaration's why
 * where `may_fold` takes it.
 */
export function foldsLines(line: FoldsLine): string[] {
  const skipped = new Set(line.physics_off_skipped);
  const sides = skipped.size === 0 ? 'on and off' : skipped.size === line.animations.length ? 'on' : 'on and off where a keyed animation remains';
  const physics = line.physics_left_out === 0 ? '' : `, with its ${line.physics_left_out} physics constraint(s) ${sides}`;
  const head =
    `${FOLD_LINE}: ${line.status} — ${line.animations.length} animation(s) read by rigc render --folds at ${line.fps} fps${physics} (${line.animations.join(', ')}): ` +
    `${line.folding.length} folding mesh(es), ${line.folding_undeclared} not declared in may_fold (<= ${line.bar})` +
    (line.declared_not_folding.length === 0 ? '' : `; may_fold declares ${line.declared_not_folding.map((d) => `slot "${d.slot}" in "${d.animation}"`).join(', ')}, which do(es) not fold`);
  return [
    head,
    ...[...skipped].map(name => `  folds physics off: SKIP — ${JSON.stringify(name)} has no timeline after removing physics tracks`),
    ...line.folding.map((r) => {
      const off = skipped.has(r.animation) ? 'SKIP' : r.physics_off === null ? '0 frame(s)' : `${r.physics_off.frames} frame(s), worst frame ${r.physics_off.worst_frame} (${r.physics_off.worst_triangles}/${r.triangles} triangle(s))`;
      const side =
        line.physics_left_out === 0
          ? ''
          : ` — physics on: ${r.physics_on === null ? '0 frame(s)' : `${r.physics_on.frames} frame(s), worst frame ${r.physics_on.worst_frame} (${r.physics_on.worst_triangles}/${r.triangles} triangle(s))`}; physics off: ${off}` +
            (r.physics_constraints.length === 0 ? '' : `; physics constraint(s): ${r.physics_constraints.join(', ')}`);
      return `  folds  ${r.line}${side}${r.declared === null ? '' : ` — declared in may_fold: ${r.declared}`}`;
    }),
  ];
}

/**
 * The feet-level line (issue #348) as the console prints it: the status, what was read, the bar and whose it is, then
 * each foot on a line of its own — its bone, what that hangs from, how many frames posed it, and the worst turn with
 * the bone that was turned and the bones it came through. A SKIP prints its reason.
 */
export function levelLines(line: LevelLine): string[] {
  const physics = line.physics_left_out === 0 ? '' : `, its ${line.physics_left_out} physics constraint(s) left out`;
  const read = `${line.animations.length} animation(s) read by rigc render --folds --geometry at ${line.fps} fps${physics} (${line.animations.join(', ')})`;
  const head =
    line.status === 'SKIP'
      ? `${LEVEL_LINE}: SKIP — ${String(line.reason)}; ${read}`
      : `${LEVEL_LINE}: ${line.status} — ${read}: each foot's drawing within ±${line.bar_degrees} degrees of its setup pose while a bone above it is turned, ${line.bar}`;
  return [
    head,
    ...line.feet.map((f) => {
      const at = `foot  "${f.part}" on "${f.bone}" (hangs from "${f.hangs_from}"): ${f.status}, ${f.frames_posed} posed frame(s)`;
      if (f.worst === null) return `${at}, so nothing was measured`;
      const w = f.worst;
      return `${at}; worst ${w.degrees} degrees in "${w.animation}" frame ${w.frame} (t = ${w.time}s), "${w.turned}" turned ${w.turned_degrees}, through ${w.through.map((x) => `${x.bone} (inherit ${x.inherit})`).join(', ')}`;
    }),
  ];
}

/**
 * The limb line (issue #349) as the console prints it: the status and the bar, then each limb part on a line of its
 * own — its limb, its bone, and on a FAIL every other bone it is bound to.
 */
export function limbCheckLines(line: LimbLine): string[] {
  const carriers = line.parts.some(row => row.region_bones !== undefined)
    ? 'its segment carrier or its declared contour region bones'
    : 'its one bone with weight 1 (a region on it, or a mesh weighted to it alone)';
  return [
    `${LIMB_LINE}: ${line.status} — ${line.parts.length} limb part(s), each bound in rig.json to ${carriers}`,
    ...line.parts.map((r) => `limb  "${r.part}" (${r.limb}) on "${r.bone}": ${r.status}${r.region_bones === undefined ? '' : `, declared contour region bones [${r.region_bones.join(', ')}]`}${r.others.length === 0 ? '' : `, also weighted to ${r.others.map((b) => `"${b}"`).join(', ')}`}`),
  ];
}

/**
 * The seam over the range (issue #360) as the console prints it: the status, what was posed and the bar, then each
 * joint at each angle on a line of its own — its status and the seam figures there — or, not read, why.
 */
export function sweepCheckLines(line: SweepLine, steps: ReadonlyMap<string, { left: number; right: number }> = new Map()): string[] {
  const s = line.frame_scale;
  return [
    `${SWEEP_LINE}: ${line.status} — ${line.joints.length} joint(s) bent to their declared range's ends and middle${line.physics_left_out === 0 ? '' : `, ${line.physics_left_out} physics constraint(s) left out`}; at each, the pose against the same pose with the joint's own art drawn under the limb, on the rest-pose seam's bar (mean |d| <= ${line.bar.mean.toFixed(1)}, <= ${line.bar.rig_px_over_40} rig px over ${line.bar.level})${s === null ? '' : ` at frame scale ${s}`}`,
    ...line.joints.flatMap((j) => {
      const head = `joint "${j.joint}" (${j.limb}, "${j.part}" on "${j.bone}", range [${j.range.join(', ')}]${j.shape === undefined ? '' : `, cap_shape "${j.shape}": no pixel over ${line.bar.level} in the disc`})`;
      if (j.unread !== undefined) return [`${head}: FAIL — not read: ${j.unread}`];
      // Issue #557: the contour step, a reading on every row (check.json carries it only for a short cap).
      return j.poses.map((p) => {
        const st = p.step_px ?? steps.get(`${j.part} ${p.degrees}`);
        return `${head} at ${p.degrees}°: ${p.status} — mean |d| ${p.mean}/255, ${p.px_over_40} frame px over ${line.bar.level} (${p.px_over_80} over ${SEAM_PX_LEVEL_HIGH}), ${p.rig_px_over_40.toFixed(2)} rig px${st === undefined ? '' : `; contour step ${st.left} px left, ${st.right} px right (a reading)`}`;
      });
    }),
  ];
}

/**
 * The seam over every animation (issue #493) as the console prints it: the status, what was read, the floor and that
 * it is not a bar, then one WARN line per pair and animation with a frame over the floor, and a line per pair rigc
 * read nothing of (its SKIP) or the line could not read. A SKIP with nothing declared prints its reason alone.
 */
export function motionSeamLines(line: MotionSeamLine, plant: MotionSeamPlant = {}): string[] {
  const unmeasured = (line.roots?.unmeasured ?? []).map(root => `root pair for ${root.limb} (${root.part}, bone "${root.bone}", parent "${root.parent}", candidates ${root.candidates.join('/')}): SKIP — ${root.reason}`);
  const rootStatus = line.roots === undefined ? '' : '; body-root gap-open+under-ghost gate ' + line.roots.status + ' (' + line.roots.pairs.length + ' pair(s)); ghost ownership from resolved draw order' + (line.roots.reason === undefined ? '' : ' — ' + line.roots.reason);
  const barSkipClause = line.roots === undefined && line.required === undefined ? ', bar SKIP (no-root-gate)' : '';
  if (line.worlds === undefined && line.status === 'SKIP' && line.rows.length === 0 && line.pairs.every((p) => p.unread === undefined)) return [`${MOTION_SEAM_LINE}: SKIP — ${String(line.reason)}${unmeasured.length === 0 ? '' : rootStatus}`, ...unmeasured, ...motionJointContactLines(line)];
  const read = `${line.pairs.length} declared pair(s) in ${line.animations.length} animation(s) (${line.animations.join(', ')}), read by rigc render --seam at ${line.fps} fps on the build as played`;
  const head =
    line.status === 'SKIP'
      ? `${MOTION_SEAM_LINE}: SKIP — ${String(line.reason)}; ${read}${unmeasured.length === 0 ? '' : rootStatus}`
      : `${MOTION_SEAM_LINE}: ${line.status} — ${read}: ${line.warnings} warning(s), never a bar${rootStatus}${barSkipClause}; ${line.floor}`;
  return [
    head,
    ...motionJointContactLines(line),
    ...unmeasured,
    ...line.pairs.filter((p) => p.unread !== undefined).map((p) => `seam "${p.pair}" (${p.declared.join('; ')}): not read — ${String(p.unread)}`),
    ...line.rows.filter((r) => r.status === 'skip' || r.banded <= 0).map((r) =>
      `seam "${r.pair}" in "${r.animation}": SKIP — rigc read no band on any of the ${r.drawn} frame(s) both slots draw, so there is no seam to read`),
    ...(plant.silent === true ? [] : line.rows.filter((r) => r.opens.length > 0).map(r => line.pairs.some(p => p.pair === r.pair && p.root !== undefined)
      ? `FAIL seam "${r.pair}" opens on ${r.opens.length} frame(s) ${frameRuns(r.opens)} max ${r.max_px} px in "${r.animation}" — body-root gapOpen + UNDER-owned ghost over the one-cell floor`
      : motionSeamWarnText(r))),
    ...line.rows.flatMap(r => (r.cells ?? []).map(h =>
      `INFO seam "${r.pair}" in "${r.animation}" frame ${h.index}: gapOpen ${h.gapOpen}, gapCovered ${h.gapCovered}, ghost ${h.ghostA + h.ghostB}; UNDER ${h.under ?? 'none'} ghost ${h.underGhost}, OVER ghost ${h.overGhost}; counted ${h.counted}`)),
    ...line.rows.filter((r) => r.opens.length === 0 && r.under_floor.length > 0).map((r) => `seam "${r.pair}" in "${r.animation}": under the floor — rigc names ${r.under_floor.length} frame(s) open ${frameRuns(r.under_floor)}, each opening one cell thick`),
    ...(line.worlds === undefined ? [] : (['default', 'still'] as const).flatMap(name => {
      const w = line.worlds?.[name];
      if (w === undefined) return [];
      const label = 'seam world "' + name + '"';
      const header = label + ' wind [' + w.wind.join(', ') + '], gravity [' + w.gravity.join(', ') + ']: ' + w.status +
        (w.status === 'SKIP' ? ' — ' + String(w.reason) : ' — raw gap/ghost cell counts, informational, not judged') +
        (w.dir === undefined ? '' : '; raw render: ' + w.dir);
      return [header, ...w.rows.map(r => {
        const head = label + ' "' + r.pair + '" in "' + r.animation + '": ';
        if (r.status === 'skip') return head + 'SKIP — rigc read no band';
        const at = (kind: typeof r.gap) => kind.worst === null ? 'none' : 'frame ' + kind.worst.index + ' (t = ' + kind.worst.index / line.fps + 's)';
        return head + 'gap ' + r.gap.max_px + ' cell(s), worst ' + at(r.gap) + '; ghost ' + r.ghost.max_px + ' cell(s), worst ' + at(r.ghost);
      })];
    })),
  ];
}

/**
 * The cloth reading (issue #501) as the console prints it: the status, what was read, the floor, the levers and that it
 * is not a bar, then one WARN line per chain that settles. A SKIP prints its reason alone. `silent` is the mutant that
 * removes the reading's lines.
 */
export function clothLines(line: ClothLine, plant: { silent?: boolean } = {}): string[] {
  if (plant.silent === true) return [];
  if (line.status === 'SKIP') return [`${CLOTH_LINE}: SKIP — ${String(line.reason)}`];
  const read = `${line.rows.length} physics chain(s) read by their tip on the idle as rendered (${line.frames} frame(s) at ${line.fps} fps over ${line.duration} s, physics on)`;
  return [
    `${CLOTH_LINE}: ${line.status} — ${read}: ${line.warnings} of them settle before the loop's length — ${line.warnings} warning(s), never a bar; ${line.floor}; ${line.levers}`,
    ...line.rows.filter((r) => r.settles_at !== null).map((r) => clothWarnText(r, line.duration)),
  ];
}

/** A requirement's line as the console prints it: its name and status, the reason first when NOT MEASURABLE, then its figures as check.json holds them. */
export function requirementText(name: string, line: RequirementLine): string {
  const rest = Object.entries(withoutCheckRows(line) as Record<string, unknown>).filter(([k]) => k !== 'status' && k !== 'reason');
  return `${name}: ${line.status} — ${[...(line.status === 'NOT MEASURABLE' ? [String(line.reason)] : []), ...rest.map(([k, v]) => `${k} ${showFigure(v)}`)].join('; ')}`;
}

/**
 * What a completed check wrote under its `--out`, as its `wrote` line names it: the report files in the order the
 * check wrote them, then the directories it wrote whole (`build`, and `idle_frames`, the requirements, seam and
 * setup-still directories when they were written). The `check-run.json` record lists the files under these.
 */
export function checkWrote(r: CheckReport, out: string, previewIdle = false): { written: string[]; dirs: string[] } {
  return {
    written: r.written,
    dirs: ['build', ...(r.idle === null || previewIdle ? [] : ['idle_frames']), ...(r.requirements === null ? [] : [REQUIREMENTS_DIR]),
      ...(r.figures.seam_pairs === undefined ? [] : [SEAM_DIR]), ...(existsSync(join(out, STILL_DIR)) ? [STILL_DIR] : [])],
  };
}
