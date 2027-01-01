import type { AutoSpec, CharacterConfig, Point, RibsSpec, WeightRule } from './config.ts';
import { type BoneTransform, cropToSpineY, toBoneLocal } from './coords.ts';
import type { Problem } from './errors.ts';
import type { MeshQualityReport, MeshReductionInput, ReducedMesh, Termination } from '@rig-c/core/mesh';
import { amplitudeRow, partAmplitude, withAmplitude } from './autoamplitude.ts';
import { residualRow, slotEnvelope, withSkinning } from './autoenvelope.ts';
import { type AutoMotionCase, type AutoSearch, type StimulusPose, stimulusAnimationNames } from './automotion.ts';
import type { Reducer, StageBOptIns } from './automesh.ts';
import type { MotionSpec } from './motion.ts';
import type { PartsFile } from './parts.ts';
import type { Raster } from './raster/index.ts';
import { pyRound } from './round.ts';
import { boneHeat, heatRow, tracedSilhouette } from './heat.ts';
import { DISTANCE_EXPONENT, type Segment } from './weights.ts';
import { PAD, type RigBone, type WeightEntry, type MeshAttachment } from './rig-model.ts';
import { roundShares, ribsRow, type StrayCleared, type AutoMeshReport } from './rig-mesh.ts';
import { places } from './rig-frames.ts';
import type { AttachmentFrames, ChainRibs, DressSegments } from './rig-generated-attachments.ts';

export type AutoMeshOps =
  Pick<typeof import('./automesh.ts'),
    'autoReductionInput' | 'autoSource' | 'autoVerdict' | 'legacyArtCoverage' | 'qualityDocument' |
    'residuals' | 'sourceWeights' | 'stageBResult' | 'worstRegion' | 'worstResidual'
  >
  & Pick<typeof import('./autoreplay.ts'), 'refinementSteps' | 'replayVerdict'>
  & {
    AUTO_THRESHOLD: typeof import('./automesh.ts').AUTO_THRESHOLD;
    DEFORMATION_UNMEASURED: typeof import('./automesh.ts').DEFORMATION_UNMEASURED;
  };

export function bindAutoAttachment(
  { cfg, bones, motion, world, spineX, spineY, CX, H, chains }: AttachmentFrames & {
    cfg: CharacterConfig;
    bones: RigBone[];
    motion: MotionSpec;
    CX: number;
    H: number;
    chains: ReadonlyMap<string, readonly string[]>;
  },
  { chainRibs, dressSegsAt, weightsABone, reduce, auto }: {
    chainRibs: ChainRibs;
    dressSegsAt: DressSegments;
    weightsABone: typeof import('./config.ts').weightsABone;
    reduce: Reducer;
    auto: AutoMeshOps;
  },
) {
  const {
    autoReductionInput, autoSource, autoVerdict, legacyArtCoverage, qualityDocument, residuals, sourceWeights,
    stageBResult, worstRegion, worstResidual, AUTO_THRESHOLD, DEFORMATION_UNMEASURED, refinementSteps, replayVerdict,
  } = auto;
  // An automatic mesh (issue #126, item 2): the contour source at alpha 1 and above, rig-c's reduceMesh, and
  // the result used only when accepted (`src/automesh.ts`). Its weights are rig-c's by name — a survivor's are
  // the source's bit for bit, an inserted vertex's interpolated — rounded by roundShares (the author's minWeight
  // replaces the 0.03 floor that makes the lattice's rounding safe, so every vertex closes on its heaviest entry)
  // and bound exactly as a contour vertex is.
  const boneOrder = bones.map((b) => b.name);
  // What the amplitude derivation reads (src/autoamplitude.ts), named here because autoAttachment's own `bones` and `motion` shadow them.
  const rigBones = bones;
  const idle = motion;
  // Each bone's setup joint in crop px (src/autoenvelope.ts reads it as the pivot of the skinning envelope), off the
  // rig's bones as written: x back across the root, y through the one door — cropToSpineY is its own inverse (y ↦ H − y).
  const joints = new Map<string, readonly [number, number]>(bones.map((b) => {
    const m = world.get(b.name) as BoneTransform;
    return [b.name, [m.worldX + CX, cropToSpineY(m.worldY, H)] as const];
  }));
  const autoAttachment = (
    p: PartsFile['parts'][number],
    img: Raster,
    file: string,
    spec: AutoSpec,
    r: number,
    exponent: number | undefined,
    segs: Segment[],
    rule: WeightRule,
    ribSpec: { segments: ReadonlyArray<string | readonly [string, Point, Point]>; ribs?: RibsSpec },
    out: Problem[],
  ): { attachment: MeshAttachment; report: AutoMeshReport; motion: AutoMotionCase } | null => {
    const ox = p.x - PAD;
    const oy = p.y - PAD;
    const w = img.width;
    const h = img.height;
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = img.data[i * 4 + 3];
    const mask = { width: w, height: h, alpha };
    const object = `config.meshes.${p.name}.auto`;
    const regions = spec.regions ?? [];
    // issue #196: the declared bends, as a list, each chain's links resolved (the loader held each chain to the segments).
    const segmentChains = ribSpec.segments.filter((x): x is string => typeof x === 'string' && chains.has(x));
    const stimulus: StimulusPose[] | null =
      spec.stimulus === undefined ? null : (Array.isArray(spec.stimulus) ? spec.stimulus : [spec.stimulus]).map((x) => ({ chain: x.chain, degrees: x.degrees, links: [...(chains.get(x.chain) ?? [])] }));
    const source = autoSource(p.name, mask, spec, chainRibs(ribSpec.segments, ribSpec.ribs, ox, oy));
    if (Array.isArray(source)) {
      out.push(...source.map((q) => ({ ...q, detail: `${q.detail} (the automatic mode's source, at alpha ${AUTO_THRESHOLD} and above)` })));
      return null;
    }
    // One mask for every reader of the part (issue #172): under a declared `source.stray` the islands the trace left
    // out are cleared from the art the reduction, its source bounds, the coverage and the motion gate read — the mask
    // `contourMesh` traced. Nothing left out, it is `mask` itself, so a part without stray reads what it always read.
    // The image written for the part is not touched (the reason is in docs/AUTHORING.md's `stray` row).
    const art = source.mask;
    // issue #161: under rule "heat", the field over the silhouette the source was traced from (the same mask, at the
    // automatic mode's alpha 1 and above, holes filled, grown by source.margin).
    const heat = rule === 'heat' ? boneHeat(`config.meshes.${p.name}`, tracedSilhouette(art, AUTO_THRESHOLD - 1, spec.source.margin), segs, ox, oy) : null;
    if (Array.isArray(heat)) {
      out.push(...heat);
      return null;
    }
    const sw = sourceWeights(source.vertices, ox, oy, segs, r, spec, exponent ?? DISTANCE_EXPONENT, heat, dressSegsAt(p, segs));
    if ('overlap' in sw) {
      out.push({
        code: 'RIG_CONTOUR_REGIONS_OVERLAP',
        object: `${object}.regions`,
        detail: `source vertex ${sw.vertex} at rig (${sw.at[0]}, ${sw.at[1]}) takes weight ${pyRound(sw.overlap.g1, 5)} from region "${regions[sw.overlap.first].name}" and ${pyRound(sw.overlap.g2, 5)} from region "${regions[sw.overlap.second].name}"; each vertex may be reached by one region's falloff (its region and band) — move the regions apart or narrow a band`,
      });
      return null;
    }
    // rig-c's allocation rows read an amplitude this package derives from its own idle (issue #126 Q2), with the
    // author's gradation or null (rig-c 2.29.0, rigc#1291); sent whenever every track term is derived
    // (src/autoamplitude.ts). The same amplitude goes on the motion gate's comparison (src/automotion.ts).
    const amplitude = partAmplitude({ bones: rigBones, motion: idle, constraints: cfg.constraints?.length ?? 0 }, sw.weights, spec.motion);
    // issue #126 (rig-c 2.31.0, rigc#1295): the skinning residual as a per-step veto, only when the author set
    // motion.residual — its envelope derived from the same idle (src/autoenvelope.ts), the reference the lowest common
    // ancestor of the slot's bone and every bound bone (issue #165; the slot's bone itself when every bound bone hangs
    // below it, Q4). A part whose envelope stops is sent nothing: the veto is not applied and the comparison decides alone.
    const residualSpec = spec.motion?.residual;
    const envelope = residualSpec === undefined ? null : slotEnvelope({ bones: rigBones, joints, motion: idle, constraints: cfg.constraints ?? [] }, segs[0].bone, sw.weights.flatMap((v) => v.map((e) => e.bone)), [ox, oy]);
    const input: MeshReductionInput = withSkinning(withAmplitude(autoReductionInput({ part: p.name, mask: art, ox, oy, spec, source, weights: sw.weights, boneOrder }), amplitude), envelope?.derivation ?? null, residualSpec?.maxResidual);
    const ran = reduce(object, input);
    if ('code' in ran) {
      out.push(ran);
      return null;
    }
    const verdict = autoVerdict(object, ran);
    if (!verdict.accepted) {
      out.push(verdict.problem);
      return null;
    }
    // One binding for the result and for the source the motion gate compares it with: rounded by roundShares, bound in each bone's frame.
    const bind = (points: ReadonlyArray<readonly [number, number]>, lists: ReadonlyArray<ReadonlyArray<{ bone: string; weight: number }>>) => {
      const weights: WeightEntry[][] = [];
      let infl = 0;
      let maxInfl = 0;
      let droppedAtFivePlaces = 0;
      const boundTo = regions.map(() => 0);
      points.forEach(([vx, vy], vi) => {
        const wx = vx + ox;
        const wy = vy + oy;
        const list = lists[vi];
        const shares = roundShares(list);
        droppedAtFivePlaces += list.length - shares.length;
        regions.forEach((rg, k) => {
          if (weightsABone(rg) && shares.some((s) => s.bone === rg.bone)) boundTo[k]++;
        });
        const ent: WeightEntry[] = shares.map(({ bone, weight }) => {
          const [x, y] = toBoneLocal(world.get(bone) as BoneTransform, spineX(wx), spineY(wy));
          return { bone, x: places(x), y: places(y), weight };
        });
        weights.push(ent);
        infl += ent.length;
        maxInfl = Math.max(maxInfl, ent.length);
      });
      return { weights, infl, maxInfl, droppedAtFivePlaces, boundTo };
    };
    // The reference of the motion gate (src/automotion.ts): the source exactly as reduceMesh was handed it — its UVs, its
    // triangles in that winding, its hull — and its own weights, bound as the result's are.
    const srcBound = bind(source.vertices, sw.weights);
    const reference: MeshAttachment = { type: 'mesh', image: file, width: w, height: h, uvs: [...input.source.uvs], triangles: [...input.source.triangles], hull: input.source.hull, weights: srcBound.weights };
    const reached = regions.map(() => 0);
    const whole = regions.map(() => 0);
    if ('local' in sw) {
      for (const li of sw.local) {
        if (li.region < 0) continue;
        reached[li.region]++;
        if (li.g >= 1) whole[li.region]++;
      }
    }
    const bones = new Set(segs.map((s) => s.bone));
    for (const rg of regions) if (weightsABone(rg)) bones.add(rg.bone);
    const pro = input.protect;
    // The attachment and the row of one accepted mesh and the report it came with: the full result's, or a replay's (src/autoreplay.ts).
    // The Stage B opt-ins the author set, echoed after `preset` only when set (rigc#1271): a part that sets none writes the row it always wrote.
    const stageB: StageBOptIns = {
      ...(spec.boundaryRuns === undefined ? {} : { boundaryRuns: { maxVertices: spec.boundaryRuns.maxVertices } }),
      ...(spec.retriangulate === undefined ? {} : { retriangulate: spec.retriangulate }),
      ...(spec.removalOrder === undefined ? {} : { removalOrder: spec.removalOrder }),
    };
    // What the declared stray cleared, against the part's art at alpha 1 and above with the cleared islands counted in.
    const strayCleared: StrayCleared = { islands: source.report.strayIslands, pixels: source.report.strayPixels, art_pixels: source.report.artPixels + source.report.strayPixels };
    const rowOf = (mesh: ReducedMesh, report: MeshQualityReport): { attachment: MeshAttachment; row: AutoMeshReport } => {
      const { weights, infl, maxInfl, droppedAtFivePlaces, boundTo } = bind(mesh.points, mesh.weights as Array<Array<{ bone: string; weight: number }>>);
      const candidate = report.candidates[0];
      const rows = residuals(report);
      return {
        attachment: { type: 'mesh', image: file, width: w, height: h, uvs: [...mesh.uvs], triangles: [...mesh.triangles], hull: mesh.hull, weights },
        row: {
          part: p.name,
          vertices: mesh.points.length,
          triangles: mesh.triangles.length / 3,
          hull: mesh.hull,
          bones: [...bones].sort(),
          max_influences: maxInfl,
          mean_influences: pyRound(infl / mesh.points.length, 2),
          art_coverage: pyRound(legacyArtCoverage(art, mesh.points, mesh.triangles), 5),
          mode: 'auto',
          ...(exponent === undefined ? {} : { exponent }),
          ...(ribSpec.ribs === undefined ? {} : { ribs: ribsRow(ribSpec.ribs, source.ribs ?? []) }),
          settings: {
            threshold: input.art.threshold,
            source: { tolerance: spec.source.tolerance, margin: spec.source.margin, spacing: spec.source.spacing, stray: spec.source.stray ?? null },
            sourceBounds: input.sourceBounds,
            targets: { artFit: input.targets.artFit, maxBoundaryDeviation: input.targets.maxBoundaryDeviation, minAngle: input.targets.minAngle ?? null },
            protect: { hull: pro.hull, vertices: pro.vertices, edges: pro.edges, regionBoundaries: pro.regionBoundaries, weightJump: pro.weightJump, influences: pro.influences },
            influences: input.influences as { maxInfluences: number; minWeight: number },
            budget: input.budget,
            minArtSamples: input.minArtSamples,
            regions: regions.map((rg, k) => ({
              name: rg.name,
              bone: weightsABone(rg) ? rg.bone : null,
              band: weightsABone(rg) ? rg.band : null,
              maxEdgeLength: rg.maxEdgeLength,
              transition: rg.transition,
              grade: rg.grade,
              minArtSamples: rg.minArtSamples,
              approximation: input.targets.regions[k].approximation,
            })),
            preset: null,
            ...stageB,
            // rig-c's own echo of the amplitude it read (`effective.motionAmplitude`, rigc#1287/#1291), only when one was sent.
            ...(report.effective.motionAmplitude === undefined || report.effective.motionAmplitude === null ? {} : { motionAmplitude: report.effective.motionAmplitude }),
          },
          source: { contour: source.report, counts: report.sourceCounts },
          ...(spec.source.stray === undefined ? {} : { stray_cleared: strayCleared }),
          result: { counts: mesh.counts, removedVertices: candidate.changes?.removedVertices ?? 0, insertedVertices: candidate.changes?.insertedVertices ?? 0, ...stageBResult(report, stageB) },
          residuals: rows,
          worst_residual: worstResidual(rows),
          worst_region: worstRegion(rows),
          motion_amplitude: amplitudeRow(amplitude),
          ...(stimulus === null ? {} : { stimulus: stimulus.map((x) => ({ chain: x.chain, degrees: x.degrees, links: [...x.links], animations: stimulusAnimationNames(x) })) }),
          ...(residualSpec === undefined || envelope === null ? {} : { skinning_residual: residualRow(residualSpec.maxResidual, envelope.reference, envelope.derivation, report, segs[0].bone) }),
          termination: report.termination as Termination,
          weights: { sharesDroppedOnGrid: candidate.changes?.sharesDroppedOnGrid ?? 0, sharesPruned: candidate.changes?.sharesPruned ?? 0, droppedAtFivePlaces },
          ...(heat === null ? {} : { heat: heatRow(heat) }),
          regions: regions.map((rg, k) => ({ name: rg.name, bone: weightsABone(rg) ? rg.bone : null, reached: reached[k], whole: whole[k], bound_in_result: boundTo[k] })),
          deformation: DEFORMATION_UNMEASURED,
          quality_report: qualityDocument(report),
        },
      };
    };
    const changes = ran.report.candidates[0]?.changes;
    const acceptedAt = [...(changes?.acceptedAt ?? [])];
    const search: AutoSearch = {
      acceptedAt,
      inserted: refinementSteps(acceptedAt),
      replay: (step) => {
        const replayed = reduce(object, { ...input, stopAfterAccepted: step });
        if ('code' in replayed) return replayed;
        const v = replayVerdict(object, step, acceptedAt, replayed);
        if (!v.accepted) return v.problem;
        return { ...rowOf(v.mesh, replayed.report), candidatesTried: v.candidatesTried };
      },
    };
    const motion: AutoMotionCase = {
      part: p.name,
      object,
      motion: spec.motion,
      reference,
      mask: art,
      sourceBounds: input.sourceBounds,
      artFit: input.targets.artFit,
      minArtSamples: input.minArtSamples,
      regions: input.targets.regions.map((rg, k) => ({ name: rg.name, polygon: rg.polygon.map(([x, y]) => [x, y] as [number, number]), minArtSamples: regions[k].minArtSamples })),
      boundBones: [...new Set(srcBound.weights.flatMap((v) => v.map((e) => e.bone)))].sort(),
      segmentChains,
      stimulus,
      amplitude: 'amplitude' in amplitude ? amplitude.amplitude : null,
      search,
    };
    const full = rowOf(verdict.mesh, ran.report);
    return { motion, attachment: full.attachment, report: full.row };
  };
  return autoAttachment;
}
