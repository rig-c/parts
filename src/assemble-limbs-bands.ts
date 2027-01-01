import type { AssemblyLimb } from './assembly-reading.ts';
import { limbInputProblems } from './assemble-limbs-inputs.ts';
import type { Built } from './assemble-ownership.ts';
import type { BoneEntry, Cut } from './config.ts';
import type { Problem } from './errors.ts';
import { bonePlaces } from './limbs-bones.ts';
import { inDisc, jointLine, pastJoint, type JointLine } from './limbs-geometry.ts';
import type { CapRecord } from './parts.ts';
import { pyRound } from './round.ts';

/** The point a joint line moved `offset` px along its axis passes through, to 3 places (issue #360, `cut_band`). */
export function shiftedAt(line: JointLine, offset: number): [number, number] {
  return [pyRound(line.at[0] + offset * line.axis[0], 3), pyRound(line.at[1] + offset * line.axis[1], 3)];
}

/**
 * Issue #564: where an `assemble.cuts` entry from a part a limb takes lies
 * against that limb. The segments of a limb that take the part are a run
 * `k0 .. k1` (`CONFIG_LIMB_FROM_RUN` keeps them consecutive), and the run's
 * pixels lie between two joint lines: the line of the joint above `k0` when
 * `k0` sits below one (a joint between two layers), and the line of the joint
 * below `k1` when a segment follows it (the ankle under a shin that takes the
 * legwear). A pixel the cut takes (alpha above 0 in its piece) is outside the
 * run when it lies past the lower line, or not past the upper line and — read
 * after the limbs are cut, with `caps` — outside the disc of that joint's cap,
 * which the run's own layer fills there first. Anything else lies in a
 * segment's band, and the cut is refused: the pixels would leave a segment
 * that holds them, and the bend would open where the layer was cut. Every
 * limb taking the part is read. `past` is the segment a taken pixel lies in
 * when every one lies past the lower line — the one below that joint, or
 * below the deepest joint line all of them are past — and is what the `cut:`
 * line names. Without `caps` the lines alone are read; with them only the
 * discs, for the pixels the lines let through.
 */
export function limbBands(
  cuts: readonly Cut[],
  pieces: ReadonlyArray<Built | null>,
  limbs: Readonly<Record<string, AssemblyLimb>>,
  bones: readonly BoneEntry[],
  W: number,
  H: number,
  caps: ((limb: string, segment: number) => CapRecord | undefined) | null,
  tips?: Record<string, [number, number]>,
): { problems: Problem[]; past: Map<number, { limb: string; joint: string; part: string; bone: string }> } {
  const problems = limbInputProblems(limbs);
  const past = new Map<number, { limb: string; joint: string; part: string; bone: string }>();
  if (problems.length > 0) return { problems, past };
  const places = bonePlaces(bones, tips);
  const lineAbove = (l: string, k: number): JointLine | null => {
    const segs = limbs[l].segments;
    const up = places.get(segs[k - 1].bone);
    const me = places.get(segs[k].bone);
    if (up === undefined || me === undefined) return null;
    const end = me.end ?? (k + 1 < segs.length ? (places.get(segs[k + 1].bone)?.at ?? null) : null);
    return jointLine(up.at, me.at, end);
  };
  const fmt = (q: readonly number[]): string => `[${q.map((n) => pyRound(n, 3)).join(', ')}]`;
  cuts.forEach((q, i) => {
    const piece = pieces[i];
    if (piece === null) return;
    const taken: number[] = [];
    for (let p = 0; p < W * H; p++) if (piece.r.data[p * 4 + 3] > 0) taken.push(p);
    for (const l of Object.keys(limbs)) {
      const segs = limbs[l].segments;
      const k0 = segs.findIndex((sg) => sg.from === q.from);
      if (k0 < 0) continue;
      let k1 = k0;
      while (k1 + 1 < segs.length && segs[k1 + 1].from === q.from) k1++;
      const upper = k0 > 0 ? lineAbove(l, k0) : null;
      const lower = k1 + 1 < segs.length ? lineAbove(l, k1 + 1) : null;
      // A joint with no line is ASSEMBLE_LIMB_JOINT, refused by cutLimbs by name; nothing is read about it here.
      if ((k0 > 0 && upper === null) || (k1 + 1 < segs.length && lower === null)) continue;
      const cap = caps === null || upper === null ? undefined : caps(l, k0);
      const inside: number[] = [];
      let below = 0;
      for (const p of taken) {
        const x = p % W;
        const y = Math.floor(p / W);
        if (lower !== null && pastJoint(lower, x, y)) {
          below++;
          continue;
        }
        if (upper !== null && !pastJoint(upper, x, y)) {
          if (caps === null || cap === undefined || !inDisc(cap.at, cap.radius, x, y)) continue;
        } else if (caps !== null) continue;
        inside.push(p);
      }
      const object = `config.assemble.cuts[${i}] (part "${q.into}")`;
      const wanted = [
        ...(lower === null ? [] : [`past joint "${String(segs[k1 + 1].joint)}"'s line (through ${fmt(lower.at)}, axis ${fmt(lower.axis)})`]),
        ...(upper === null ? [] : [`before joint "${String(segs[k0].joint)}"'s line (through ${fmt(upper.at)}, axis ${fmt(upper.axis)})${cap === undefined ? '' : ` and outside its cap's disc, radius ${cap.radius} px about ${fmt(cap.at)}`}`]),
      ];
      if (inside.length > 0) {
        const f = inside[0];
        const fx = f % W;
        const fy = Math.floor(f / W);
        let k = k0;
        if (caps === null) {
          for (let ln = k < k1 ? lineAbove(l, k + 1) : null; ln !== null && pastJoint(ln, fx, fy); ln = k < k1 ? lineAbove(l, k + 1) : null) k++;
        }
        const band =
          caps !== null
            ? `the cap of joint "${String(segs[k0].joint)}" on "${segs[k0].part}" (radius ${(cap as CapRecord).radius} px about ${fmt((cap as CapRecord).at)}), which "${q.from}"'s pixels fill there`
            : `the band of "${segs[k].part}"${k > 0 ? ` below joint "${String(segs[k].joint)}"` : ''}${k + 1 < segs.length ? `${k > 0 ? ' and' : ''} above joint "${String(segs[k + 1].joint)}"` : ' to the limb\'s end'}`;
        problems.push({
          code: 'ASSEMBLE_CUT_CROSSES_LIMB',
          object,
          detail: `takes ${inside.length} of its ${taken.length} pixel(s) of "${q.from}" inside limb "${l}", the first at ${fx},${fy}, in ${band}; "${q.from}" is the layer config.limbs.${l} cuts at its joints, and a cut from it may lie only where no segment of the limb holds it — every pixel it takes ${wanted.length === 0 ? `outside the limb, and the limb has no joint before or past its segments that take "${q.from}" (they are all of it), so no pixel is` : wanted.join(', or ')} is required: move the polygon, or give the pixels to a segment of the limb instead`,
        });
      } else if (caps === null && lower !== null && below === taken.length && taken.length > 0) {
        let j = k1 + 1;
        for (let ln = j + 1 < segs.length ? lineAbove(l, j + 1) : null; ln !== null && taken.every((p) => pastJoint(ln as JointLine, p % W, Math.floor(p / W))); ln = j + 1 < segs.length ? lineAbove(l, j + 1) : null) j++;
        if (!past.has(i)) past.set(i, { limb: l, joint: String(segs[j].joint), part: segs[j].part, bone: segs[j].bone });
      }
    }
  });
  return { problems, past };
}
