import { type Segment } from './config.ts';
import { headAxes } from './headframe.ts';
import { connectedComponents } from './raster/components.ts';
import { newMask } from './raster/types.ts';
import { pyFixed, pyInt } from './pyfmt.ts';
import { chainConstraints, clothNote, type ClothTarget, treeConstraints } from './cloth.ts';
import { pySlice, bandX, rnd } from './propose-measure.ts';
import { headRollOf, FRINGE_STEP_PX, columnRuns, boxEntry } from './propose-head.ts';
import { type DraftContext, type Placement, placement, konst } from './propose-basis.ts';

interface FrontContext extends DraftContext {
  eyeY: number;
  head: [number, number];
  fx0: number;
  fw: number;
  clothUsed: Set<ClothTarget>;
  chin: number;
}

export function draftFrontHair(context: FrontContext): void {
  const {
    P, axis, fh, recipeOf, gridR, eyeY, T, clothConstraints, head, meshes,
    clothMeshed, multiPartClaimed, notes, tracks, orSaid, C, bones, fx0, fw, clothUsed,
    chin,
  } = context;
  // ---- front hair: fringe + locks
  // Issue #249: the fringe's columns stand in the head's frame — the roll read once, off the eye bones as written
  // (headRollOf, the one derivation) — and each column's root sits on the part's own art. With no eye pair the
  // frame is the page's, said in a note.
  const roll = headRollOf(bones, P.H);
  const ax = headAxes('none' in roll ? 0 : roll.degrees, P.H);
  const eyeMid: [number, number] = [axis, eyeY];
  const turned = 'none' in roll ? 'on the page' : `along the head's down axis (the eye line's perpendicular, roll ${pyFixed(roll.degrees, 3)} degrees)`;
  const rollBones = 'none' in roll ? [] : ['eye_r', 'eye_l'];
  for (const p of P.headFirst('front hair')) {
    if (multiPartClaimed.has(p.name)) continue;
    const [g, r] = gridR(p);
    const mask = P.alpha(p);
    const top = p.y;
    const segs: Segment[] = [['head', rnd(head), rnd([axis, top])]];
    // Depths along the face's down axis from the eye line (through the eye midpoint): the brow line and the tip's.
    const browD = -0.18 * fh;
    const tipD = browD + 19;
    const columns: string[] = [];
    for (const [tag, f, dx] of [
      ['bang_r', 0.25, -FRINGE_STEP_PX],
      ['bang_c', 0.5, 0],
      ['bang_l', 0.75, FRINGE_STEP_PX],
    ] as const) {
      const foot = ax.at(eyeMid, fx0 + f * fw - axis, 0);
      // The root is 13 px into a run of the column's art and above the brow line: the lowest run that holds such a
      // point. A strand's end under the fringe (demo's centre column has one, 7 px below it) or a lock that starts
      // at the brow line is not where the fringe's lock starts.
      const runs = columnRuns(mask, p, ax, foot);
      const held = runs.filter(([s0, s1]) => s0 + 13 < browD && s0 + 13 <= s1);
      const artD = held.length === 0 ? null : held[held.length - 1][0];
      const d0 = (artD ?? boxEntry(p, ax, foot)) + 13;
      const d1 = (d0 + browD) / 2 + 6;
      const rootWhy = placement(
        'mask',
        `link 0: on the column at ${f} of the face box's width from its left, ${turned}, 13 px below where ${p.name}'s art starts on that column — the lowest run of its art there that holds a point 13 px in and above the brow line (0.18 face heights above the eye line)`,
        {
          parts: [p.name],
          bones: rollBones,
          frame: ['face_box', 'eye_axis', 'eye_line'],
          constants: [konst('of_face_width', f), konst('px_below_art_start', 13)],
          fallback: artD === null ? `no run of ${p.name}'s art on the column holds a point 13 px in above the brow line: 13 px below the top of its box along the column` : null,
        },
      );
      C(
        tag,
        'head',
        [ax.at(foot, 0, d0), ax.at(foot, dx, d1)],
        ax.at(foot, dx * 1.8, tipD),
        [
          rootWhy,
          placement('ratio', `link 1: ${dx} px across the column from link 0, 6 px below half way from link 0 to the brow line (0.18 face heights above the eye line), ${turned}`, {
            parts: [p.name],
            bones: rollBones,
            frame: ['face_box', 'eye_line'],
            constants: [konst('px_across', dx), konst('px_below_half_way', 6), konst('brow_line_face_heights_above_eye_line', 0.18)],
          }),
        ],
        placement('ratio', `${dx * 1.8} px across the column (1.8 times link 1's step), 19 px below the brow line (0.18 face heights above the eye line), ${turned}`, {
          bones: rollBones,
          frame: ['face_box', 'eye_line'],
          constants: [konst('times_link_1_offset', 1.8), konst('px_below_brow_line', 19), konst('brow_line_face_heights_above_eye_line', 0.18)],
        }),
      );
      segs.push(tag);
      columns.push(tag);
      const fringeRecipe = recipeOf('front hair');
      if (fringeRecipe !== null) {
        // Issue #364: under the recipe the fringe's two links carry physics, an outer column the edge's, and no key.
        clothConstraints.push(...chainConstraints(tag, 2, columns.length - 1, tag !== 'bang_c', fringeRecipe));
        clothUsed.add('front hair');
        continue;
      }
      const a = tag === 'bang_c' ? 0.8 : 1.0;
      tracks.push({ chain: tag, amps: [a, Number((a * 2.2).toFixed(4))], period: 4.0, phase: 0.18, lag: 0.1 });
    }
    notes.push(
      `${p.name} (${p.from}): ${columns.join(', ')} are a template, not its locks — columns at 0.25, 0.5 and 0.75 of the face box's width, ${turned}, each rooted on the part's art; ` +
        `the opaque shape does not separate the locks painted inside one mass of hair, so a lock that runs elsewhere is not followed — move the chains onto the locks` +
        ('none' in roll ? `; no head frame to turn the columns to: ${roll.none}` : ''),
    );
    if (recipeOf('front hair') !== null) {
      notes.push(
        `${p.name} (${p.from}): config.cloth."front hair" -> ${columns.join(', ')} carry physics on both links (bang_r and bang_l the edge's strength, bang_c the trunk's; wind and gravity on the recipe's root-to-tip ramp over their two links) and no idle key; the recipe's chains, links and split shape the hanging strands, not the fringe`,
      );
    }
    const below = newMask(P.W, P.H);
    below.data.set(mask.data);
    const [c0, c1] = pySlice(0, pyInt(chin) + 4, P.H);
    below.data.fill(0, c0 * P.W, c1 * P.W);
    const cc = connectedComponents(below, 8);
    let k = 0;
    for (let i = 1; i < cc.count; i++) {
      const st = cc.stats[i];
      if (st.height < 0.3 * fh) continue;
      const comp = newMask(P.W, P.H);
      for (let j = 0; j < comp.data.length; j++) comp.data[j] = cc.labels[j] === i ? 1 : 0;
      const bot = st.top + st.height;
      const y0 = eyeY - 0.22 * fh;
      const span = bot + 5 - y0;
      const cm = newMask(P.W, P.H);
      for (let y = 0; y < P.H; y++) {
        for (let x = 0; x < P.W; x++) {
          const j = y * P.W + x;
          cm.data[j] = comp.data[j] | (mask.data[j] & (Math.abs(x - st.cx) < 25 ? 1 : 0));
        }
      }
      const name = k === 0 ? 'lock' : `lock${k}_`;
      const lockRecipe = recipeOf('front hair');
      if (lockRecipe !== null) {
        // Issue #364: the strand hangs as the recipe's trees, across its own art, from the same root row to 5 px below it.
        const trees = T(p, 'front hair', lockRecipe, {
          prefix: `${name.replace(/_$/, '')}t`,
          parent: 'head',
          rootY: y0,
          tipY: bot + 5,
          xAt: (y, f) => bandX(cm, y, { frac: f }),
          fallbackX: () => st.cx,
          frame: `the strand of ${p.name} that hangs below the chin (with ${p.name}'s art within 25 px of its centre x; no art in the band: the strand's centre x)`,
          edges: 'both',
        });
        for (const t of trees) segs.push(t.chain);
        const made = treeConstraints(trees, lockRecipe, null);
        clothConstraints.push(...made);
        notes.push(clothNote(p.name, 'front hair', trees, lockRecipe, made.length, ` on the strand at x ${pyFixed(st.cx, 0)}, from head, rooted 0.22 face heights above the eye line and tipped 5 px below the strand`));
        k++;
        continue;
      }
      const why: Placement[] = [];
      const pts: Array<[number, number]> = [0, 1, 2, 3].map((j) => {
        const w = placement(
          'mask',
          `link ${j}: the centroid x of the strand of ${p.name} that hangs below the chin (with ${p.name}'s art within 25 px of the strand's centre x), in the 24-row band at ${j}/4 of the way from 0.22 face heights above the eye line to 5 px below the strand's bottom`,
          { parts: [p.name], frame: ['face_box', 'eye_line'], constants: [konst('share_of_span', j / 4), konst('face_heights_above_eye_line', 0.22)] },
        );
        why.push(w);
        return [orSaid(bandX(cm, y0 + (j * span) / 4), st.cx, "no art in the band: the strand's centre x", w), y0 + (j * span) / 4];
      });
      const lockTip = placement('mask', `5 px below the strand's bottom, at the strand's centroid x in the band 6 px above its bottom`, { parts: [p.name] });
      C(name, 'head', pts, [orSaid(bandX(comp, bot - 6), pts[pts.length - 1][0], "no art in the band: the last link's x", lockTip), bot + 5], why, lockTip);
      segs.push(name);
      tracks.push({ chain: name, amps: [0.8, 1.6, 2.6, 3.6], period: 4.0, phase: 0.16, lag: 0.07 });
      k++;
    }
    const frontRcp = recipeOf('front hair');
    meshes[p.name] = { grid: g, r: frontRcp?.split?.hold_tip === true && k > 0 ? Math.max(r, g) : r, segments: segs };
    if (frontRcp !== null && clothUsed.has('front hair')) clothMeshed.set(p.name, 'front hair');
  }
}
