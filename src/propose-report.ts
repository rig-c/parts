import { TEXTURE_STRETCH_CEILING } from './check-stretch.ts';
import { offLineFigure } from './limbs.ts';
import { FRINGE_STEP_PX } from './propose-head.ts';
import { fmtAt } from './propose-joints.ts';
import type { LintBasis, LintFinding, SqueezeLintFinding } from './propose-lint.ts';
import { FIGURE_GRID_DIVISOR, FIGURE_GRID_IDLE_PX, HIP_MIN_FRACTION } from './propose-measure.ts';
import { pyFixed, pyIntList, pyRepr } from './pyfmt.ts';
import type { BranchSqueezeFinding } from './squeeze.ts';

/**
 * The note the `figure` grid rule writes (issue #265): the spacing and where it came from, per lattice part its own
 * spacing and the one drafted, what it costs and what it was calibrated on.
 */
export function gridNote(fig: { top: number; bottom: number; height: number; grid: number }, parts: ReadonlyArray<readonly [string, number]>): string {
  const took = parts.filter(([, g]) => g < fig.grid).map(([m, g]) => `${m} ${g} -> ${fig.grid}`);
  const kept = parts.filter(([, g]) => g >= fig.grid).map(([m, g]) => `${m} ${g}`);
  return (
    `mesh spacing: grid ${fig.grid} = round(H / ${FIGURE_GRID_DIVISOR}), H ${fig.height} rig px the height of every part's box together (rows ${fig.top} to ${fig.bottom}), in place of a tenth of each part's short side (${took.length > 0 ? took.join(', ') : 'none'}; kept, already as coarse: ${kept.length > 0 ? kept.join(', ') : 'none'}); r is the part's own. ` +
    `Calibrated on three figures of similar size (H 1106-1185 rig px, issue #265 Stage A), where every check bar passed at this divisor and the idle moved by up to ${FIGURE_GRID_IDLE_PX} rig px against the finer lattice — no bar reads that. propose --grid-rule part drafts the part's own spacing`
  );
}

/**
 * The lines `propose --keypoints` prints before its LINT lines: which rule set
 * read the torso and on what basis, and which chains were read against which
 * joints. Without `--keypoints` nothing is printed, and the rule set is the
 * screen's, as it always was.
 */
export function basisLines(b: LintBasis): string[] {
  const out: string[] = [];
  if (b.torso.read) {
    out.push(
      `lint rule set: joints (person "${b.person}") — the torso is read along the line from the neck joint ${fmtAt(b.torso.neck)} to the midpoint of r_hip and l_hip ${fmtAt(b.torso.hips)}: ` +
        'the chest strictly between them, the hip past the chest, and the hip nearer the hips than the neck; the two screen-y torso rules do not run, and the off-art check is unchanged',
    );
  } else out.push(`lint rule set: screen — the torso joints do not declare a line (${b.torso.why}), so the hip is read by screen y as without keypoints; the off-art check is unchanged`);
  for (const c of b.chains) {
    out.push(c.line === null ? `lint chain ${c.chain}: not read against the joints (${c.why})` : `lint chain ${c.chain}: each link and the tip must advance from ${c.joints[0]} ${fmtAt(c.line.from)} toward ${c.joints[1]} ${fmtAt(c.line.to)}`);
  }
  return out;
}

/**
 * The LINT line. The off-art line is the reference's, verbatim:
 * `LINT sleeve_r0 at [335, 330] is off the art of mesh 'sleeves'`; the
 * torso and chain lines keep its shape, `LINT <bone> at [x, y] …`.
 */
export function lintLine(f: LintFinding): string {
  switch (f.kind) {
    case 'chain-left-behind':
      return (
        `LINT ${f.bone} under ${f.above}: amplitude ${f.amp.toFixed(3)} below the link above's ${f.aboveAmp.toFixed(3)} in the keyed chain ${f.chain.join(' > ')}, which check reads only now that the recipe took the idle keys off ${f.above}'s other keyed children (${f.siblings.join(', ')}), ` +
        `so CHECK_CHAIN_LAG refuses the build ("amps" grow toward the tip; check names a bone by its control, <bone>_ctl, where --idle-keys ctl gives it one) — ${f.field} at ${f.aboveAmp.toFixed(3)} or more in size passes; the draft leaves it as keyed, the amplitude is the author's`
      );
    case 'influence-radius':
      return (
        `LINT ${f.part} on mesh ${pyRepr(f.part)}: influence radius ${f.radius} = farthest ${f.farthest} + ${f.cells} × cell ${f.cell} — drafted by config.cloth.${JSON.stringify(f.tag)}.influence, ` +
        `the farthest lattice vertex from its nearest link (the figure RIG_INFLUENCE_REACH holds the radius above) plus ${f.cells} cells; a radius at the floor folds more than the lattice and a larger one is not safer (AUTHORING, influence.radius) — state influence.radius in the recipe to keep your own`
      );
    case 'limb-joint-off-art':
      return (
        `LINT ${f.part} at ${pyIntList(f.at)}, the ${f.keypoint} joint and ${f.link}'s tip, lies on none of ${f.limb}'s art within 1 px along its joint line (${offLineFigure(f.nearest)}), ` +
        `so assemble could not size the ankle's cap (ASSEMBLE_LIMB_JOINT_ON_ART): ${f.limb} is drafted without its ankle cut and ${f.from} stays one part — move the ${f.keypoint} keypoint onto the art of the leg or of ${f.from}, then re-run propose`
      );
    case 'off-art':
      return `LINT ${f.bone} at ${pyIntList(f.at)} is off the art of mesh ${pyRepr(f.mesh)}`;
    case 'off-lock':
      return (
        `LINT ${f.bone} at ${pyIntList(f.from)} runs to ${pyIntList(f.to)} ${pyFixed(f.degrees, 1)} degrees off the head's down axis (the eye line's perpendicular, roll ${pyFixed(f.roll, 1)}), ` +
        (f.limit === null
          ? 'and does not reach down it at all'
          : `more than the ${pyFixed(f.limit, 1)} its reach allows (a drift of ${FRINGE_STEP_PX} px across, the fringe template's widest step, and a pixel's rounding at each end)`) +
        `: a lock of mesh ${pyRepr(f.mesh)} the head carries runs along the head, and this link leaves it`
      );
    case 'hip-not-below-chest':
      return `LINT hip at ${pyIntList(f.hip)} is not below chest at ${pyIntList(f.chest)}: the hip must have the larger y, or breathing and the skirt hang from the shoulders`;
    case 'hip-too-high':
      return `LINT hip at ${pyIntList(f.hip)} is above ${HIP_MIN_FRACTION} of the figure height (figure y ${f.figure.top}..${f.figure.bot}, so hip y must be at least ${pyFixed(f.limit, 1)}): a hip at the shoulders`;
    case 'chest-not-between':
      return `LINT chest at ${pyIntList(f.chest)} is not between the neck joint ${fmtAt(f.neck)} and the midpoint of the hip joints ${fmtAt(f.hips)}: it falls at ${pyFixed(f.t, 2)} of the way from one to the other, and strictly between 0 and 1 is required`;
    case 'hip-not-past-chest':
      return `LINT hip at ${pyIntList(f.hip)} is not past chest at ${pyIntList(f.chest)} on the way from the neck joint to the hip joints (hip at ${pyFixed(f.tHip, 2)}, chest at ${pyFixed(f.tChest, 2)} of the way): breathing and the skirt hang from the wrong end of the torso`;
    case 'hip-nearer-neck':
      return `LINT hip at ${pyIntList(f.hip)} is nearer the neck joint ${fmtAt(f.neck)} (${pyFixed(f.dNeck, 1)} px) than the midpoint of the hip joints ${fmtAt(f.hips)} (${pyFixed(f.dHips, 1)} px): a hip at the shoulders`;
    case 'squeeze':
      return squeezeLine(f);
    case 'near-empty-hand': {
      const why =
        f.basis.kind === 'other-hand'
          ? `${f.basis.share} of ${f.basis.otherPart} (${f.basis.otherFrom}), ${f.basis.otherPx} px`
          : `forearm width ${pyFixed(f.basis.width, 1)} px squared`;
      return `LINT ${f.part} (${f.from}) holds ${f.opaquePx} opaque px while ${f.wrist} at ${fmtAt(f.wristAt)} says a hand is there — below the bar of ${f.bar} px (${why}): the hands may overlap in the other layer and leave finger slivers here`;
    }
    case 'overlapping-arms':
      return `LINT ${f.part} (${f.from}) holds both arms in one ${f.opaquePx} px component (r_wrist at ${fmtAt(f.rAt)}, l_wrist at ${fmtAt(f.lAt)}): declare config.seethrough.arm_split (x or line, and order: ["handwear-r", "handwear-l"] or ["handwear-l", "handwear-r"]) to separate the overlapping arms into two layers`;
    case 'crossed-limbs':
      return `LINT ${f.a} and ${f.b} on ${f.part}${f.from === '' ? '' : ` (${f.from})`} cross at ${fmtAt(f.at)} with no per-limb split: nearest-bone splitting cuts a straight line through the crossing; declare config.limbs.<covering>.split (line: [[x, y], ...] or edge: "painting") on the covering limb so the seam follows the limb`;
    case 'stop-touch-above-root':
      return `LINT stop on ${f.chain} (${f.firstLink} at ${fmtAt(f.rootAt)}) against ${f.against} (at ${fmtAt(f.at)}) places ${f.chain}_touch at ${fmtAt(f.touchAt)}, above ${f.firstLink}'s root (rest ${pyFixed(f.rest, 2)} deg, |rest| + outward ${pyFixed(Math.abs(f.rest) + f.outward, 2)} deg): stop against the descending limb bone below ${f.firstLink}, set links to start at a link below ${f.chain}_touch, or omit the stop on a rising limb`;
    case 'back-hair-masses': {
      const massDesc =
        f.masses.length === 0
          ? 'none'
          : f.masses.map((m, i) => `mass ${i} columns x=${m.minX}..${m.maxX}, y=${m.minY}..${m.maxY}`).join('; ');
      const outDesc =
        f.outside.length === 0
          ? ''
          : `; outside mass columns: ${f.outside.map((o) => `${o.point} at ${pyIntList(o.at)} (outside x=${o.minX}..${o.maxX})`).join(', ')}`;
      return `LINT ${f.trunks.join(', ')} on mesh ${pyRepr(f.mesh)} (side ${f.side}): ${f.trunks.length} tree(s) for ${f.masses.length} visible hair mass(es) (${massDesc})${outDesc} — draft one tree per visible hair mass, rooted at that mass's top row and inside its columns`;
    }
    case 'chain-not-advancing':
      return `LINT ${f.point} at ${pyIntList(f.at)} does not advance from ${f.fromJoint} toward ${f.toJoint}: it falls ${pyFixed(f.t, 1)} px along that line and ${f.previous} ${pyFixed(f.tPrevious, 1)} px, and each must fall further than the one before`;
  }
}

/**
 * The squeeze LINT line (issue #314): the pair and the mesh, the worst edge with both swinging and the bone each of
 * its two vertices rides most, the bar it is held to (check's), each chain swung alone, the tips' distance and the
 * amplitudes, and the remedies whose figure passes the bar — one sign when the amplitudes are opposed, dropping a
 * chain when the other alone passes — or, when none does, that the amplitudes are too large for this lattice.
 */
function squeezeLine(f: SqueezeLintFinding): string {
  const e = f.both.at;
  const C = TEXTURE_STRETCH_CEILING;
  const rides = f.vertices.map((v) => (v.weights.length === 0 ? `vertex ${v.vertex} rides no bone` : `vertex ${v.vertex} rides ${v.weights[0].bone} ${v.weights[0].weight}`)).join(', ');
  const amps = (c: { amps: readonly number[] }): string => `[${c.amps.join(', ')}]`;
  const remedies: string[] = [];
  if (f.turned !== null && f.turned <= C) remedies.push(`give both the same sign (then ${pyFixed(f.turned, 3)})`);
  if (f.aloneA <= C && f.aloneB <= C) remedies.push('drop one chain');
  else if (f.aloneA <= C) remedies.push(`drop ${f.b.chain}, which alone is past the bar too`);
  else if (f.aloneB <= C) remedies.push(`drop ${f.a.chain}, which alone is past the bar too`);
  const said =
    f.turned !== null
      ? `their amplitudes are opposed (${f.a.chain} ${amps(f.a)}, ${f.b.chain} ${amps(f.b)}), so their tips swing towards each other and apart`
      : `their amplitudes are ${f.a.chain} ${amps(f.a)} and ${f.b.chain} ${amps(f.b)}`;
  const remedy = remedies.length > 0 ? remedies.join(', or ') : 'neither one sign nor either chain alone passes the bar: lower the amplitudes';
  return (
    `LINT ${f.a.chain} and ${f.b.chain} on mesh ${pyRepr(f.mesh)} ${e.ratio >= 1 ? 'stretch' : 'squeeze'} it: swung together, every other bone held, ` +
    `edge ${e.edge.join('-')} of triangle ${e.triangle} ${e.ratio >= 1 ? 'opens' : 'closes'} to ${pyFixed(e.ratio, 3)} times its rest length at idle frame ${e.frame} (max(ratio, 1/ratio) ${pyFixed(f.both.severity, 3)}; ` +
    `<= ${C} is required, check's TEXTURE_STRETCH bar) — ${rides}; alone, ${f.a.chain} reads ${pyFixed(f.aloneA, 3)} and ${f.b.chain} ${pyFixed(f.aloneB, 3)}. ` +
    `Their tips are ${pyFixed(f.tipGap, 1)} px apart and ${said}: ${remedy}`
  );
}

/**
 * Issue #403: the note line naming a branch tip's squeezed triangle, the bones (`a` and `b` forked from `parent`),
 * the mechanism (`the weights where two branches' cells meet` and, when present, unequal spring strength on the fork),
 * and the setting (`split.hold_tip: true`) that holds the tip.
 */
export function branchSqueezeLine(f: BranchSqueezeFinding): string {
  const stiff =
    f.strengthA !== null && f.strengthB !== null && f.strengthA !== f.strengthB
      ? ` and unequal spring strength on the fork (${f.a} ${f.strengthA} vs ${f.b} ${f.strengthB})`
      : '';
  return (
    `LINT ${f.a} and ${f.b} (forked from ${f.parent}) on mesh ${pyRepr(f.mesh)} squeeze their tip: triangle ${f.triangle} across edge ${f.edge[0]}-${f.edge[1]} (tips ${pyFixed(f.tipGap, 1)} px apart) ` +
    `is squeezed by the weights where two branches' cells meet (vertex ${f.edge[0]} rides ${f.a} ${pyFixed(f.weightA, 5)}, vertex ${f.edge[1]} rides ${f.b} ${pyFixed(f.weightB, 5)} at r=${f.r} on a ${f.grid} px lattice)${stiff} — ` +
    `set split.hold_tip: true to hold the branch tips (keeps branch strength across the fork and raises r to grid)`
  );
}
