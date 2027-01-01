import type { CharacterConfig, ContourSpec, InfluenceMeshSpec, Point, RibsSpec, WeightRule } from './config.ts';
import { type BoneTransform, toBoneLocal } from './coords.ts';
import type { Problem } from './errors.ts';
import { type EntrySegment, influenceShares, type SegmentsLattice } from '@rig-c/core/mesh';
import type { ContourChainRibs, contourMesh } from './contour.ts';
import { localInfluences } from './localweights.ts';
import { edgeLength } from './length.ts';
import { artCoverage, ART_ALPHA } from './mesh.ts';
import type { PartsFile } from './parts.ts';
import { alphaAbove, type Raster } from './raster/index.ts';
import { pyRound } from './round.ts';
import { boneHeat, heatInfluences, heatRow, tracedSilhouette } from './heat.ts';
import type { Depth25DTurnOptions } from './turn.ts';
import { DISTANCE_EXPONENT, type Influence, influences, type MeshInfluences, meshLimits, type Segment } from './weights.ts';
import { PAD, type WeightEntry, type MeshAttachment } from './rig-model.ts';
import { writtenShares, nothingKeptProblem, roundShares, smoothForkShares, type InfluenceMeshReport, influenceReach, fixedTriangleRow, rasterAlpha, influenceLattice, influenceReachHolds, influenceReachProblem, type ContourMeshReport, ribsRow } from './rig-mesh.ts';
import { places, type setupFrames } from './rig-frames.ts';

export type RigContour = (part: PartsFile['parts'][number], image: Raster, spec: ContourSpec, ribs: ContourChainRibs[]) => ReturnType<typeof contourMesh>;
export type DressSegments = (part: PartsFile['parts'][number], segments: Segment[], heldRow?: number) => (wy: number) => Segment[];
export type ChainRibs = (segments: ReadonlyArray<string | readonly [string, Point, Point]>, ribs: RibsSpec | undefined, ox: number, oy: number) => ContourChainRibs[];
export type AttachmentFrames = Pick<ReturnType<typeof setupFrames>, 'world' | 'spineX' | 'spineY'>;

export function bindGeneratedAttachments(
  cfg: CharacterConfig,
  { world, spineX, spineY }: AttachmentFrames,
  { contourRegionsOf, rigContour, chainRibs, dressSegsAt }: {
    contourRegionsOf: typeof import('./config.ts').contourRegionsOf;
    rigContour: RigContour;
    chainRibs: ChainRibs;
    dressSegsAt: DressSegments;
  },
  contourRegionSummaries: Map<string, NonNullable<NonNullable<Depth25DTurnOptions['surfaceMeshes']>[number]['contourRegions']>>,
  contourBandVertices: Map<string, Array<number | undefined>>,
) {
  // A contour mesh (issue #84): `src/contour.ts` over the padded image, every refusal collected with the others;
  // the weights by `src/localweights.ts`; slot, uvs, bind positions and by-name weights written as the lattice's.
  // The config's region numbers are rig px; the part image's are rig px less (p.x − PAD, p.y − PAD) — a
  // translation, so every length (tolerance, margin, spacing, band, r) is the same number in both.
  const contourAttachment = (
    p: PartsFile['parts'][number],
    img: Raster,
    file: string,
    spec: ContourSpec,
    r: number,
    exponent: number | undefined,
    segs: Segment[],
    rule: WeightRule,
    ribSpec: { segments: ReadonlyArray<string | readonly [string, Point, Point]>; ribs?: RibsSpec },
    declared: MeshInfluences | undefined,
    out: Problem[],
  ): { attachment: MeshAttachment; report: ContourMeshReport } | null => {
    const limits = meshLimits(declared);
    const ox = p.x - PAD;
    const oy = p.y - PAD;
    const w = img.width;
    const h = img.height;
    const regions = contourRegionsOf(spec);
    const explicitRegions = spec.regions?.length ?? 0;
    // The shorthand appends its derived circles, which keep the legacy ramp.
    const weightRegions = spec.bust === undefined ? regions : regions.map((rg, index) =>
      index < explicitRegions ? rg : { ...rg, falloff: 'linear' as const },
    );
    const ribs = chainRibs(ribSpec.segments, ribSpec.ribs, ox, oy);
    const cm = rigContour(p, img, spec, ribs);
    if (Array.isArray(cm)) {
      out.push(...cm);
      return null;
    }
    // issue #161: under rule "heat", the field over the silhouette the outline was traced from (art above 8, holes
    // filled, grown by the margin), and every vertex's segment shares read off it instead of the distance rule.
    const heat = rule === 'heat' ? boneHeat(`config.meshes.${p.name}`, tracedSilhouette(cm.mask, ART_ALPHA, spec.margin), segs, ox, oy) : null;
    if (Array.isArray(heat)) {
      out.push(...heat);
      return null;
    }
    const fixed = cfg.meshes[p.name]?.fixed_above;
    const heldRow = fixed === undefined ? undefined : fixedTriangleRow(fixed.row, oy, cm.vertices, cm.triangles);
    const segsAt = dressSegsAt(p, segs, heldRow);
    const weights: WeightEntry[][] = [];
    const reached = regions.map(() => 0);
    const whole = regions.map(() => 0);
    const weighted = regions.map(() => 0);
    const bandVertices: Array<number | undefined> = [];
    let infl = 0;
    let maxInfl = 0;
    let overlapped = false;
    let emptied: { vertex: number; at: Point; capped: Influence[] } | null = null;
    let emptiedMore = 0;
    cm.vertices.forEach(([vx, vy], vi) => {
      const wx = vx + ox;
      const wy = vy + oy;
      const vSegs = segsAt(wy);
      const li = localInfluences([wx, wy], vSegs, r, weightRegions, limits, exponent ?? DISTANCE_EXPONENT, heat === null ? undefined : heatInfluences(heat, [vx, vy], limits), 'contour');
      if ('first' in li) {
        if (!overlapped) {
          let bustHint = '';
          if (spec.bust !== undefined) {
            const need: number[] = [];
            for (const rg of [regions[li.first], regions[li.second]]) {
              if (rg.name === 'bust_r' || rg.name === 'bust_l') {
                const apex = rg.name === 'bust_r' ? spec.bust.apex_r : spec.bust.apex_l;
                const d = edgeLength(spec.bust.cleavage[0] - apex[0], spec.bust.cleavage[1] - apex[1]);
                const dist = edgeLength(wx - apex[0], wy - apex[1]);
                need.push(pyRound(d - dist, 2));
              }
            }
            if (need.length > 0) {
              bustHint = ` (contour.bust.clearance >= ${Math.min(...need)} clears vertex ${vi})`;
            }
          }
          out.push({
            code: 'RIG_CONTOUR_REGIONS_OVERLAP',
            object: `config.meshes.${p.name}.contour.regions`,
            detail: `vertex ${vi} at rig (${wx}, ${wy}) takes weight ${pyRound(li.g1, 5)} from region "${regions[li.first].name}" and ${pyRound(li.g2, 5)} from region "${regions[li.second].name}"; each vertex may be reached by one region's falloff (its region and band) — move the regions apart or narrow a band${bustHint}`,
          });
        }
        overlapped = true;
        return;
      }
      if (li.influences.length === 0) {
        // issue #284: a declared cut that keeps no bone (nothingKeptProblem says when that can be); a region's bone would be kept.
        if (emptied === null) emptied = { vertex: vi, at: [wx, wy], capped: heat === null ? influences([wx, wy], vSegs, r, { maxInfluences: limits.maxInfluences, minWeight: 0 }, exponent ?? DISTANCE_EXPONENT) : heatInfluences(heat, [vx, vy], { maxInfluences: limits.maxInfluences, minWeight: 0 }) };
        else emptiedMore++;
        return;
      }
      if (li.region >= 0) {
        reached[li.region]++;
        if (li.g >= 1) whole[li.region]++;
      }
      const shares = writtenShares(li, limits.floor);
      if (li.region >= 0 && shares.some((s) => s.bone === regions[li.region].bone && s.weight > 0)) {
        weighted[li.region]++;
        if (li.region < explicitRegions && regions[li.region].falloff !== 'linear') bandVertices[vi] = li.region;
      }
      const ent: WeightEntry[] = shares.map(({ bone, weight }) => {
        const [x, y] = toBoneLocal(world.get(bone) as BoneTransform, spineX(wx), spineY(wy));
        return { bone, x: places(x), y: places(y), weight };
      });
      weights.push(ent);
      infl += ent.length;
      maxInfl = Math.max(maxInfl, ent.length);
    });
    if (overlapped) return null;
    if (emptied !== null) {
      out.push(nothingKeptProblem(p.name, limits.floor, emptied, emptiedMore));
      return null;
    }
    const uvs: number[] = [];
    for (const [x, y] of cm.vertices) uvs.push(pyRound(x / w, 6), pyRound(y / h, 6));
    const bones = new Set(segs.map((s) => s.bone));
    for (const rg of regions) bones.add(rg.bone);
    if (explicitRegions > 0) {
      // Keep an empty map entry for all-linear contours so the solver uses
      // the authored opt-out instead of inferring regions from bone names.
      contourBandVertices.set(p.name, bandVertices);
      contourRegionSummaries.set(
        p.name,
        regions.slice(0, explicitRegions).map((rg, index) => ({
          index,
          name: rg.name,
          shape: rg.shape,
          bone: rg.bone,
          weightedVertices: weighted[index],
          ...(rg.cover === undefined ? {} : { cover: rg.cover }),
        })),
      );
    }
    const rep = cm.report;
    return {
      attachment: { type: 'mesh', image: file, width: w, height: h, uvs, triangles: cm.triangles, hull: cm.hull, weights },
      report: {
        part: p.name,
        vertices: cm.vertices.length,
        triangles: cm.triangles.length / 3,
        hull: cm.hull,
        bones: [...bones].sort(),
        max_influences: maxInfl,
        mean_influences: pyRound(infl / cm.vertices.length, 2),
        art_coverage: pyRound(rep.coveredArtPixels / (rep.artPixels + rep.strayPixels + (rep.bridges?.faint ?? []).reduce((t, f) => t + f.art, 0)), 5),
        mode: 'contour',
        ...(exponent === undefined ? {} : { exponent }),
        ...(declared === undefined ? {} : { influences: declared }),
        ...(ribSpec.ribs === undefined ? {} : { ribs: ribsRow(ribSpec.ribs, cm.ribs ?? []) }),
        params: { tolerance: spec.tolerance, margin: spec.margin, spacing: spec.spacing, ...(spec.maxEdge === undefined ? {} : { maxEdge: spec.maxEdge }), budget: spec.budget ?? null, stray: spec.stray ?? null, ...(spec.bridges === undefined ? {} : { bridges: spec.bridges }) },
        contour: rep,
        regions: regions.map((rg, k) => ({ name: rg.name, bone: rg.bone, reached: reached[k], whole: whole[k] })),
        ...(heat === null ? {} : { heat: heatRow(heat) }),
      },
    };
  };
  // An influence mesh (issue #378): rig-c's segments lattice and its influence pull, both computed by rig-c's own
  // promised functions (`buildSegmentsLattice`, `segmentDistance`, `influenceShares`, rig-c/core#1450) in the padded
  // part's pixels — the frame the generator reads — and written as explicit weights, bound exactly as a lattice
  // vertex is. Before any share is taken the radius is held to the farthest vertex's nearest link
  // (`RIG_INFLUENCE_REACH`): a vertex no link reaches would be refused by rig-c's own rule, and the figure that
  // fixes it is that distance.
  const influenceAttachment = (
    p: PartsFile['parts'][number],
    img: Raster,
    file: string,
    spec: InfluenceMeshSpec,
    segs: readonly Segment[],
    entries: readonly number[],
    out: Problem[],
  ): { attachment: MeshAttachment; report: InfluenceMeshReport } | null => {
    const ox = p.x - PAD;
    const oy = p.y - PAD;
    const w = img.width;
    const h = img.height;
    const at = `config.meshes.${p.name}.influence`;
    const alpha = rasterAlpha(img);
    let lattice: SegmentsLattice;
    try {
      lattice = influenceLattice(img, alpha, spec.influence.cell);
    } catch (err) {
      out.push({ code: 'RIG_INFLUENCE_LATTICE', object: `${at}.cell`, detail: `rig-c's segments lattice refused part "${p.name}" at cell ${spec.influence.cell}: ${(err as Error).message}` });
      return null;
    }
    const names = [...new Set(segs.map((s) => s.bone))];
    const index = new Map(names.map((n, k) => [n, k]));
    const local: EntrySegment[] = segs.map((s, k) => ({ bone: index.get(s.bone) as number, entry: entries[k], a: [s.a[0] - ox, s.a[1] - oy], b: [s.b[0] - ox, s.b[1] - oy] }));
    const reach = influenceReach(lattice.points, local, names);
    if (!influenceReachHolds(spec.influence.radius, reach.distance)) {
      out.push(influenceReachProblem(p.name, spec.influence.radius, reach, ox, oy));
      return null;
    }
    const weights: WeightEntry[][] = [];
    let infl = 0;
    let maxInfl = 0;
    let capped = 0;
    let widest = 0;
    const pulled: Influence[][] = [];
    for (const [vi, [x, y]] of lattice.points.entries()) {
      const r = influenceShares([x, y], local, spec.influence);
      if ('nearest' in r) {
        // Not reached after the reach check passed: a defect here, not an input to word.
        throw new Error(`influenceAttachment: vertex ${vi} of "${p.name}" is reached by no link after the radius held`);
      }
      if (r.inReach > spec.influence.max) capped++;
      widest = Math.max(widest, r.inReach);
      pulled.push(r.weights.map((e) => ({ bone: names[e.control ?? 0], weight: e.weight })));
    }
    // Issue #615: `hold_tip: true`, declared on the mesh (propose writes it from the recipe's `split.hold_tip`), smooths
    // the pulled shares by the lattice's held-fork passes, capped at the declared `max`; absent, the shares are rig-c's.
    const shares = spec.influence.hold_tip === true ? smoothForkShares(pulled, lattice.triangles, spec.influence.max) : pulled;
    const fixed = cfg.meshes[p.name]?.fixed_above;
    const heldRow = fixed === undefined ? undefined : fixedTriangleRow(fixed.row, oy, lattice.points, lattice.triangles);
    const segsAt = dressSegsAt(p, [...segs], heldRow);
    for (const [vi, [x, y]] of lattice.points.entries()) {
      const wx = x + ox;
      const wy = y + oy;
      const row = heldRow !== undefined && wy <= heldRow
        ? roundShares(influences([wx, wy], segsAt(wy), spec.influence.cell, { maxInfluences: spec.influence.max, minWeight: 0 }))
        : shares[vi];
      const ent: WeightEntry[] = row.map(({ bone, weight }) => {
        const [bx, by] = toBoneLocal(world.get(bone) as BoneTransform, spineX(wx), spineY(wy));
        return { bone, x: places(bx), y: places(by), weight };
      });
      weights.push(ent);
      infl += ent.length;
      maxInfl = Math.max(maxInfl, ent.length);
    }
    const vertices = lattice.points.map(([x, y]) => [x, y] as Point);
    const n = vertices.length;
    return {
      attachment: { type: 'mesh', image: file, width: w, height: h, uvs: lattice.uvs, triangles: lattice.triangles, hull: lattice.hullVertices, weights },
      report: {
        part: p.name,
        vertices: n,
        triangles: lattice.triangles.length / 3,
        hull: lattice.hullVertices,
        bones: [...names].sort(),
        max_influences: maxInfl,
        mean_influences: pyRound(infl / n, 2),
        art_coverage: pyRound(artCoverage({ vertices, triangles: lattice.triangles }, alphaAbove(img, ART_ALPHA)), 5),
        mode: 'influence',
        influence: { ...spec.influence },
        reach: { farthest: pyRound(reach.distance, 4), at: [pyRound(reach.at[0] + ox, 4), pyRound(reach.at[1] + oy, 4)], nearest: reach.bone, capped, widest },
        lattice: { ...lattice.report },
      },
    };
  };
  return { contourAttachment, influenceAttachment };
}
