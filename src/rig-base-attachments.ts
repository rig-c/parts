import { padDepthSheet, padTurnDepthSheet, depthSheetProblems, type PartDepthReference } from './depthsheets.ts';
import type { CharacterConfig, Point, RibsSpec } from './config.ts';
import { type BoneTransform, normaliseDegrees, toBoneLocal } from './coords.ts';
import { foldName, type Problem, refuseIfAny } from './errors.ts';
import type { AutoMotionCase } from './automotion.ts';
import type { Reducer } from './automesh.ts';
import type { ContourChainRibs } from './contour.ts';
import { artCoverage, ART_ALPHA, latticeMesh, latticeStray, type LatticeMesh } from './mesh.ts';
import type { MotionSpec } from './motion.ts';
import type { PartsFile } from './parts.ts';
import { preserveWaistRest, refineWaistMesh, storedWorld, type WaistMapping } from './waistmesh.ts';
import { alphaAbove, crop, newRaster, pad, type Raster } from './raster/index.ts';
import { pyRound } from './round.ts';
import { boneHeat, type HeatDust, heatInfluences, HEAT_LIMITS, heatRow, latticeSilhouette } from './heat.ts';
import { type Depth25DTurnOptions, resolveTurnGrid, TURN_GRID_MAX_TRIANGLES_PER_SLOT, turnSurfaceBone } from './turn.ts';
import { DISTANCE_EXPONENT, type Influence, influences, type InfluenceLimits, meshLimits, type Segment } from './weights.ts';
import { PAD, type RigBone, type WeightEntry, type MeshAttachment, type RegionAttachment, type RigSpec, type RigOutput, STILL_SUFFIX } from './rig-model.ts';
import { nothingKeptProblem, latticeShares, roundShares, smoothForkShares, type MeshReport, fixedTriangleRow, limbBandShares } from './rig-mesh.ts';
import { places, type Bone, type setupFrames } from './rig-frames.ts';
import type { resolveRigInputs } from './rig-inputs.ts';
import { bindAutoAttachment, type AutoMeshOps } from './rig-auto-attachment.ts';
import { bindGeneratedAttachments, type RigContour } from './rig-generated-attachments.ts';

type RigInputs = ReturnType<typeof resolveRigInputs>;
type RigFrames = ReturnType<typeof setupFrames>;

export type ReportRigProblem = (code: string, object: string, detail: string) => void;
export type WaistWeights = Pick<typeof import('./waist.ts'), 'waistBand' | 'waistInfluences'>;

/** Copy the selected rows and their side margins from art already padded with transparent pixels. */
function paddedRows(image: Raster, row: number, rows: number): Raster {
  const out = newRaster(image.width, rows + 2 * PAD);
  const stride = image.width * 4;
  out.data.set(image.data.subarray((row + PAD) * stride, (row + PAD + rows) * stride), PAD * stride);
  return out;
}

export function buildBaseAttachments(
  { cfg, parts, images, configuredAlts, resolved, frames, motion, CX, H, maxLoopPasses, problems, fail }: {
    cfg: CharacterConfig;
    parts: PartsFile;
    images: ReadonlyMap<string, Raster>;
    configuredAlts: NonNullable<CharacterConfig['assemble']['alternates']>;
    resolved: RigInputs;
    frames: RigFrames;
    motion: MotionSpec;
    CX: number;
    H: number;
    maxLoopPasses: number;
    problems: Problem[];
    fail: ReportRigProblem;
  },
  { waistPairs, waistWeights, tagOf, contourRegionsOf, rigContour, weightsABone, reduce, auto, regionBone, explicitAttachment }: {
    waistPairs: typeof import('./waist.ts').waistPairs;
    waistWeights: WaistWeights;
    tagOf: typeof import('./parts.ts').tagOf;
    contourRegionsOf: typeof import('./config.ts').contourRegionsOf;
    rigContour: RigContour;
    weightsABone: typeof import('./config.ts').weightsABone;
    reduce: Reducer;
    auto: AutoMeshOps;
    regionBone: typeof import('./config.ts').regionBone;
    explicitAttachment: typeof import('./explicitmesh.ts').explicitAttachment;
  },
) {
  const { waistBand, waistInfluences } = waistWeights;
  const { table: { B, chains, chainLines }, meshSegments, meshSegmentEntries, stills } = resolved;
  const { spineX, spineY, turn, bones, world } = frames;
  // ---- attachments -------------------------------------------------------
  const slots: RigSpec['slots'] = [];
  const slotFamilies = new Map<string, string[]>();
  const pendingIslandSlots: Array<{ part: string; index: number; prevSlot: string; before?: string; row: RigSpec['slots'][number] }> = [];
  const addSlots = (part: string, ...rows: RigSpec['slots']): void => {
    slots.push(...rows);
    slotFamilies.set(part, [...(slotFamilies.get(part) ?? []), ...rows.map((s) => s.name)]);
  };
  const skin: RigSpec['skins']['default'] = {};
  const meshReport: MeshReport[] = [];
  const contourRegionSummaries = new Map<string, NonNullable<NonNullable<Depth25DTurnOptions['surfaceMeshes']>[number]['contourRegions']>>();
  const contourBandVertices = new Map<string, Array<number | undefined>>();
  const outImages: Array<[string, Raster]> = [];
  const depthReferences: NonNullable<RigOutput['depthReferences']> = [];
  const emitDepth = (part: string, reference: PartDepthReference, scalar: Raster): void => {
    const prev = outImages.find(([file]) => foldName(file) === foldName(reference.image)); if (prev !== undefined) {
      fail('DEPTH_SHEET_UNAMBIGUOUS', reference.image, `part "${part}" sheet "${reference.image}" and "${prev[0]}" collides with an emitted asset; choose noncolliding part/sheet names`);
      return;
    }
    const art = images.get(part);
    const isTurnPart = cfg.turn?.roles?.[part] !== undefined || cfg.turn?.body?.roles?.[part] !== undefined;
    const image =
      isTurnPart && art !== undefined && art.width === scalar.width && art.height === scalar.height
        ? padTurnDepthSheet(scalar, art, PAD)
        : padDepthSheet(scalar, PAD);
    outImages.push([reference.image, image]);
    depthReferences.push({ part, size: [image.width, image.height], depth: reference });
  };

  const loopPasses: Record<string, number> = {};
  const autoMotion: AutoMotionCase[] = [];
  const waistTargets = new Map<string, WaistMapping>();
  const waistLayouts = new Map<string, { slot: string; lm: LatticeMesh; origin: [number, number] }>();
  const waistRegions = new Map<string, { slot: string; region: RegionAttachment; origin: [number, number]; size: [number, number]; bones: RigBone[] }>();
  const waistOld = (lm: LatticeMesh, file: string, w: number, h: number, ox: number, oy: number, segsAt: (y: number) => readonly Segment[], r: number, limits: InfluenceLimits, exponent: number, frames: ReadonlyMap<string, BoneTransform>): MeshAttachment => ({
    type: 'mesh', image: file, width: w, height: h, triangles: lm.triangles, hull: lm.hull,
    uvs: lm.vertices.flatMap(([x, y]) => [pyRound(x / w, 6), pyRound(y / h, 6)]),
    weights: lm.vertices.map(([x, y]) => {
      const shares = influences([x + ox, y + oy], segsAt(y + oy), r, limits, exponent);
      const rounded = limits.floor === 'continuous' ? roundShares(shares) : latticeShares(shares);
      return rounded.map(({ bone, weight }) => { const p = toBoneLocal(frames.get(bone) as BoneTransform, spineX(x + ox), spineY(y + oy)); return { bone, x: places(p[0]), y: places(p[1]), weight }; });
    }),
  });
  // A region's centre in its bone's setup frame; on a turned bone the image
  // is turned back by the bone's world rotation, so it is drawn upright.
  const region = (image: string, bone: string, cx: number, cy: number): RegionAttachment => {
    const [x, y] = toBoneLocal(world.get(bone) as BoneTransform, spineX(cx), spineY(cy));
    const deg = turn.get(bone) as number;
    return deg === 0 ? { image, x: places(x), y: places(y) } : { image, x: places(x), y: places(y), rotation: places(normaliseDegrees(-deg)) };
  };
  // issue #188: the chains a mesh declared ribs on, in the order its segments name them, each chain's points and tip
  // carried into the part image by the same translation as every other position. No ribs declared, none.
  const chainRibs = (segments: ReadonlyArray<string | readonly [string, Point, Point]>, ribs: RibsSpec | undefined, ox: number, oy: number): ContourChainRibs[] => {
    if (ribs === undefined) return [];
    const named = [...new Set(segments.filter((sp): sp is string => typeof sp === 'string'))];
    return named.flatMap((chain) => {
      const line = chainLines.get(chain);
      const declared = ribs[chain];
      if (line === undefined || declared === undefined) return [];
      return [{ chain, points: line.map(([x, y]) => [x - ox, y - oy] as [number, number]), stations: declared.stations }];
    });
  };
  // Issue #417: on a declared dress (a topwear mesh carrying chest, hip and hip-rooted skirt tree chains, as
  // cloth.bottomwear.part drafts), skirt tree links carry no weight on vertices above the hip line (wy < hip.y): the
  // bodice is weighted by the torso's own bones (chest, hip, and any local region like a bust) at any influences cap;
  // below the hip line nothing changes.
  const hipChainLinks = new Set<string>();
  for (const links of chains.values()) {
    for (const l of links) {
      let cur: string | null = B.get(l)?.parent ?? null;
      while (cur !== null && cur !== 'hip' && cur !== 'chest') cur = B.get(cur)?.parent ?? null;
      if (cur === 'hip') hipChainLinks.add(l);
    }
  }
  const dressSegsAt = (p: PartsFile['parts'][number], segs: Segment[], heldRow?: number): ((wy: number) => Segment[]) => {
    const fixed = cfg.meshes[p.name]?.fixed_above;
    const hold = fixed === undefined ? null : segs.filter((s) => fixed.bones.includes(s.bone));
    const legacy = legacyDressSegsAt(p, segs);
    return (wy) => fixed !== undefined && hold !== null && wy <= (heldRow ?? fixed.row) ? hold : legacy(wy);
  };
  const legacyDressSegsAt = (p: PartsFile['parts'][number], segs: Segment[]): ((wy: number) => Segment[]) => {
    const hipBone = B.get('hip');
    if (hipBone === undefined) return () => segs;
    const isDress =
      tagOf(p.from) === 'topwear' &&
      segs.some((s) => s.bone === 'chest') &&
      segs.some((s) => s.bone === 'hip') &&
      segs.some((s) => hipChainLinks.has(s.bone));
    if (!isDress) return () => segs;
    const torso = segs.filter((s) => !hipChainLinks.has(s.bone));
    if (torso.length === 0) return () => segs;
    return (wy: number): Segment[] => (wy < hipBone.y ? torso : segs);
  };
  const waist = cfg.waist === undefined ? { pairs: new Map<string, import('./waist.ts').WaistPair>(), problems: [] } : waistPairs(parts.parts.filter((p) => p.name === cfg.waist!.top || p.name === cfg.waist!.bottom), cfg, meshSegments, B);
  problems.push(...waist.problems);
  refuseIfAny(problems);
  const { contourAttachment, influenceAttachment } = bindGeneratedAttachments(
    cfg, frames, { contourRegionsOf, rigContour, chainRibs, dressSegsAt }, contourRegionSummaries, contourBandVertices,
  );
  const autoAttachment = bindAutoAttachment(
    { cfg, bones, motion, world, spineX, spineY, CX, H, chains }, { chainRibs, dressSegsAt, weightsABone, reduce, auto },
  );
  for (const p of parts.parts) {
    const img = pad(images.get(p.name) as Raster, PAD, PAD, PAD, PAD, [0, 0, 0, 0]);
    const file = `${p.name}.png`;
    const artIndex = outImages.length;
    outImages.push([file, img]);
    const scalar = p.depth === undefined ? undefined : images.get(p.depth.image);
    if (p.depth !== undefined) {
      if (scalar === undefined) fail('DEPTH_SHEET_PRESENT', p.depth.image, `part "${p.name}" declares a sheet; the unpadded source sheet must be handed to buildRig`);
      else {
        problems.push(...depthSheetProblems(scalar, [p.w, p.h], p.depth.image));
        const hit = parts.parts.find(q => foldName(`${q.name}.png`) === foldName(p.depth!.image)); if (hit !== undefined) fail('DEPTH_SHEET_UNAMBIGUOUS', p.depth.image, `part "${p.name}" sheet "${p.depth.image}" and part "${hit.name}" ("${hit.name}.png") collides with artwork; use noncolliding part names`);
        else if (cfg.meshes[p.name] !== undefined || stills[p.name] === undefined) emitDepth(p.name, p.depth, scalar);
      }
    }

    const headRole = cfg.turn?.roles?.[p.name];
    const isHeadSurface = headRole === 'surface';
    const isBodySurface = cfg.turn?.body?.roles?.[p.name] === 'surface';
    const headSampled = isHeadSurface || headRole === 'counter';
    if (headSampled || isBodySurface) {
      const role = headSampled ? headRole : 'surface';
      const roleField = headSampled ? `config.turn.roles.${p.name}` : `config.turn.body.roles.${p.name}`;
      if (cfg.meshes[p.name] !== undefined && configuredAlts.some((a) => (a.parts === undefined || a.parts.includes(p.name)) && !(a.hides ?? []).includes(p.name))) {
        fail('RIG_TURN_SURFACE_MESH_ATTACHMENT', roleField, `declares an alternate drawing for ${role} mesh "${p.name}"; alternate drawings need their own registered depth sampling frame`);
        continue;
      }
      if (p.depth === undefined || scalar === undefined) {
        fail(
          'RIG_TURN_SURFACE_DEPTH_REQUIRED',
          roleField,
          `declares role "${role}" for "${p.name}", which requires a depth sheet in parts.json; run assemble with config.depth or provide "${p.name}_depth.png"`,
        );
        for (const [mPart, mSpec] of Object.entries(cfg.meshes)) {
          if ('contour' in mSpec && mSpec.contour.regions !== undefined) {
            mSpec.contour.regions.forEach((rg, ri) => {
              if (rg.cover === p.name) {
                fail(
                  'CONFIG_TURN_BAND_COVER',
                  `config.meshes.${mPart}.contour.regions[${ri}].cover`,
                  `names "${p.name}", which carries no depth sheet in parts.json; run assemble with config.depth or provide "${p.name}_depth.png"`,
                );
              }
            });
          }
        }
        continue;
      }
    }

    const mesh = cfg.meshes[p.name];
    if (mesh === undefined) {
      if (isHeadSurface || isBodySurface) {
        const [cols, rows] = isHeadSurface
          ? resolveTurnGrid(cfg.turn!, p.name)
          : resolveTurnGrid(cfg.turn!.body!, p.name, cfg.turn);
        const triCount = 2 * (cols - 1) * (rows - 1);
        const gridField = isHeadSurface ? `config.turn.grid (${p.name})` : `config.turn.body.grid (${p.name})`;
        if (triCount > TURN_GRID_MAX_TRIANGLES_PER_SLOT) {
          fail(
            'RIG_TURN_GRID_BUDGET',
            gridField,
            `specifies a ${cols}x${rows} grid (${triCount} triangles), which exceeds the per-slot budget of ${TURN_GRID_MAX_TRIANGLES_PER_SLOT} triangles`,
          );
          continue;
        }
        const surfBone = turnSurfaceBone(p.name);
        const { sources: _sources, ...coreDepth } = p.depth!;
        const gridAtt: Omit<MeshAttachment, 'uvs' | 'triangles' | 'hull' | 'weights'> = {
          type: 'mesh',
          image: file,
          width: img.width,
          height: img.height,
          generator: {
            kind: 'grid',
            cols,
            rows,
            depth: coreDepth,
          },
        };
        skin[p.name] = {
          [p.name]: gridAtt as MeshAttachment,
        };
        addSlots(p.name, { name: p.name, bone: surfBone, attachment: p.name });
        continue;
      }
      const bone = B.get(regionBone(cfg.regions[p.name])) as Bone;
      const cx = p.x + p.w / 2;
      const st = stills[p.name];
      if (st !== undefined) {
        // The part cut at st.row: the lower piece keeps the part's slot and
        // blinks; the upper one is drawn right after it, by <part>_still on
        // st.bone. Each piece sits exactly where its rows sat in the part.
        const src = images.get(p.name) as Raster;
        const r = st.row - p.y;
        const still = `${p.name}${STILL_SUFFIX}`;
        const stillFile = `${still}.png`;
        // With a full-width cut, img already has the side margins for both pieces.
        // Other windows still go through crop, including its bounds checks.
        const fullRows = p.w === src.width && p.h === src.height &&
          Number.isInteger(p.w) && p.w >= 0 && Number.isInteger(p.h) && Number.isInteger(r) && r >= 0 && r <= p.h;
        const lower = fullRows ? paddedRows(img, r, p.h - r) : pad(crop(src, 0, r, p.w, p.h - r), PAD, PAD, PAD, PAD, [0, 0, 0, 0]);
        const upper = fullRows ? paddedRows(img, 0, r) : pad(crop(src, 0, 0, p.w, r), PAD, PAD, PAD, PAD, [0, 0, 0, 0]);
        const sb = B.get(st.bone) as Bone;
        outImages[artIndex] = [file, lower];
        outImages.push([stillFile, upper]);
        if (p.depth !== undefined && scalar !== undefined) {
          // The SAME source row r as the art; each drawing owns a distinct
          // padded scalar grid, while original-source provenance stays intact.
          emitDepth(p.name, p.depth, crop(scalar, 0, r, p.w, p.h - r));
          emitDepth(still, { ...p.depth, image: `${still}_depth.png` }, crop(scalar, 0, 0, p.w, r));
        }

        const cyLow = st.row + (p.h - r) / 2;
        const cyUp = p.y + r / 2;
        skin[p.name] = { [p.name]: region(file, bone.name, cx, cyLow) };
        waistRegions.set(p.name, { slot: p.name, region: skin[p.name][p.name] as RegionAttachment, origin: [p.x - PAD, st.row - PAD], size: [lower.width, lower.height], bones });
        skin[still] = { [still]: region(stillFile, sb.name, cx, cyUp) };
        addSlots(p.name, { name: p.name, bone: bone.name, attachment: p.name }, { name: still, bone: sb.name, attachment: still });
        continue;
      }
      const cy = p.y + p.h / 2;
      skin[p.name] = { [p.name]: region(file, bone.name, cx, cy) };
      waistRegions.set(p.name, { slot: p.name, region: skin[p.name][p.name] as RegionAttachment, origin: [p.x - PAD, p.y - PAD], size: [img.width, img.height], bones });
      addSlots(p.name, { name: p.name, bone: bone.name, attachment: p.name });
      continue;
    }
    if ('explicit' in mesh) {
      const row = explicitAttachment(p, images.get(p.name) as Raster, parts.rig_size, mesh);
      if (Array.isArray(row)) { problems.push(...row); continue; }
      for (const isl of row.islandSlots) skin[isl.slot] = { [isl.slot]: isl.attachment };
      const first = row.islandSlots[0];
      addSlots(p.name, { name: first.slot, bone: first.bone, attachment: first.slot });
      for (let i = 1; i < row.islandSlots.length; i++) {
        const isl = row.islandSlots[i];
        pendingIslandSlots.push({
          part: p.name,
          index: i,
          prevSlot: row.islandSlots[i - 1].slot,
          before: isl.before,
          row: { name: isl.slot, bone: isl.bone, attachment: isl.slot },
        });
      }
      meshReport.push(row.report);
      continue;
    }
    const segs = meshSegments.get(p.name) as Segment[];
    if ('auto' in mesh) {
      const row = autoAttachment(p, img, file, mesh.auto, mesh.r, mesh.exponent, segs, mesh.rule ?? 'distance', mesh, problems);
      if (row === null) continue;
      skin[p.name] = { [p.name]: row.attachment };
      addSlots(p.name, { name: p.name, bone: segs[0].bone, attachment: p.name });
      meshReport.push(row.report);
      autoMotion.push(row.motion);
      continue;
    }
    if ('contour' in mesh) {
      const row = contourAttachment(p, img, file, mesh.contour, mesh.r, mesh.exponent, segs, mesh.rule ?? 'distance', mesh, mesh.influences, problems);
      if (row === null) continue;
      skin[p.name] = { [p.name]: row.attachment };
      addSlots(p.name, { name: p.name, bone: segs[0].bone, attachment: p.name });
      meshReport.push(row.report);
      continue;
    }
    if ('influence' in mesh) {
      const row = influenceAttachment(p, img, file, mesh, segs, meshSegmentEntries.get(p.name) as number[], problems);
      if (row === null) continue;
      skin[p.name] = { [p.name]: row.attachment };
      addSlots(p.name, { name: p.name, bone: segs[0].bone, attachment: p.name });
      meshReport.push(row.report);
      continue;
    }
    const allArt = alphaAbove(img, ART_ALPHA);
    // issue #303: under a declared `stray`, the islands it leaves out are cleared from the art the lattice and its heat
    // silhouette are built over; absent, `art` is `allArt` itself and nothing downstream moves.
    const stray = mesh.stray === undefined ? null : latticeStray(allArt, mesh.stray);
    const art = stray === null ? allArt : stray.art;
    const ox = p.x - PAD;
    const oy = p.y - PAD;
    const pair = waist.pairs.get(p.name);
    const band = pair === undefined ? null : waistBand(pair, art, (B.get(pair.upper) as Bone).y - oy);
    if (band !== null && 'code' in band) { problems.push(band); continue; }
    const originalLm = latticeMesh(p.name, art, mesh.grid, maxLoopPasses);
    const lm = band === null || 'code' in originalLm ? originalLm : refineWaistMesh(originalLm, [band.anchor, band.plateau, band.hem]);
    if ('code' in lm) {
      problems.push(lm);
      continue;
    }
    loopPasses[p.name] = lm.passes;
    // issue #161: under rule "heat", the field over the lattice's art (alpha above 8) with its holes filled.
    // issue #303: an island no bone reaches is worded against the lattice's own `stray` when it is dust.
    const dust = (): HeatDust => {
      const read = stray ?? latticeStray(allArt, 0);
      return { field: `config.meshes.${p.name}.stray`, declared: mesh.stray ?? null, artPixels: read.artPixels, largest: read.largest };
    };
    const heat = mesh.rule === 'heat' ? boneHeat(`config.meshes.${p.name}`, latticeSilhouette(art), segs, ox, oy, HEAT_LIMITS, dust) : null;
    if (Array.isArray(heat)) {
      problems.push(...heat);
      continue;
    }
    const w = img.width;
    const h = img.height;
    const weights: WeightEntry[][] = [];
    let infl = 0;
    let maxInfl = 0;
    // issue #284: the mesh's declared cap and floor form, or DEFAULT_LIMITS itself when it declares none.
    const limits: InfluenceLimits = meshLimits(mesh.influences);
    const fixed = mesh.fixed_above;
    const heldRow = fixed === undefined ? undefined : fixedTriangleRow(fixed.row, oy, lm.vertices, lm.triangles);
    const segsAt = dressSegsAt(p, segs, heldRow);
    let emptied: { vertex: number; at: Point; capped: Influence[] } | null = null;
    let emptiedMore = 0;
    const rawShares: Influence[][] = [];
    for (const [vi, [vx0, vy0]] of lm.vertices.entries()) {
      const wx = vx0 + ox;
      const wy = vy0 + oy;
      const vSegs = segsAt(wy);
      const hybrid = limbBandShares(p, [wx, wy]);
      const shares = hybrid ?? (band !== null ? waistInfluences([wx, wy], vy0, band, vSegs, mesh.r, limits, mesh.exponent ?? DISTANCE_EXPONENT) : heat === null ? influences([wx, wy], vSegs, mesh.r, limits, mesh.exponent ?? DISTANCE_EXPONENT) : heatInfluences(heat, [vx0, vy0], limits));
      if ('code' in shares) { problems.push(shares); continue; }
      if (shares.length === 0) {
        // issue #284: a declared cut that keeps no bone (nothingKeptProblem says when that can be).
        if (emptied === null) emptied = { vertex: vi, at: [wx, wy], capped: heat === null ? influences([wx, wy], vSegs, mesh.r, { maxInfluences: limits.maxInfluences, minWeight: 0 }, mesh.exponent ?? DISTANCE_EXPONENT) : heatInfluences(heat, [vx0, vy0], { maxInfluences: limits.maxInfluences, minWeight: 0 }) };
        else emptiedMore++;
        continue;
      }
      rawShares.push(hybrid !== null || limits.floor === 'continuous' ? roundShares(shares) : latticeShares(shares));
    }
    if (emptied !== null) {
      problems.push(nothingKeptProblem(p.name, limits.floor, emptied, emptiedMore));
      continue;
    }
    if (rawShares.length !== lm.vertices.length) continue; // named waist binding problems already collected
    const allChainLinks = new Set([...chains.values()].flat());
    const forkCounts = new Map<string, number>();
    for (const sp of mesh.segments) {
      if (typeof sp !== 'string') continue;
      const links = chains.get(sp);
      const par = links !== undefined && links.length > 0 ? (B.get(links[0])?.parent ?? null) : null;
      if (par !== null && allChainLinks.has(par)) forkCounts.set(par, (forkCounts.get(par) ?? 0) + 1);
    }
    const heldFork = band === null && heat === null && mesh.r >= mesh.grid && mesh.influences === undefined && [...forkCounts.values()].some((c) => c >= 2);
    const finalShares = heldFork ? smoothForkShares(rawShares, lm.triangles) : rawShares;
    for (const [vi, [vx0, vy0]] of lm.vertices.entries()) {
      const wx = vx0 + ox;
      const wy = vy0 + oy;
      const row = heldRow !== undefined && wy <= heldRow ? rawShares[vi] : finalShares[vi];
      const ent: WeightEntry[] = row.map(({ bone, weight }) => {
        const [x, y] = toBoneLocal(world.get(bone) as BoneTransform, spineX(wx), spineY(wy));
        return { bone, x: places(x), y: places(y), weight };
      });
      weights.push(ent);
      infl += ent.length;
      maxInfl = Math.max(maxInfl, ent.length);
    }
    const uvs: number[] = [];
    for (const [x, y] of lm.vertices) uvs.push(pyRound(x / w, 6), pyRound(y / h, 6));
    skin[p.name] = { [p.name]: { type: 'mesh', image: file, width: w, height: h, uvs, triangles: lm.triangles, hull: lm.hull, weights } };
    if (band !== null && !('code' in originalLm)) {
      const att = skin[p.name][p.name] as MeshAttachment;
      const old = waistOld(originalLm, file, w, h, ox, oy, segsAt, mesh.r, limits, mesh.exponent ?? DISTANCE_EXPONENT, world);
      waistTargets.set(`default/${p.name}/${p.name}`, preserveWaistRest(old, originalLm, att, lm, storedWorld(bones), band.anchor));
      waistLayouts.set(p.name, { slot: p.name, lm, origin: [ox, oy] });
    }
    addSlots(p.name, { name: p.name, bone: segs[0].bone, attachment: p.name });
    meshReport.push({
      part: p.name,
      vertices: lm.vertices.length,
      triangles: lm.triangles.length / 3,
      hull: lm.hull,
      bones: [...new Set(segs.map((s) => s.bone))].sort(),
      max_influences: maxInfl,
      mean_influences: pyRound(infl / lm.vertices.length, 2),
      art_coverage: pyRound(artCoverage(lm, allArt), 5),
      grid: mesh.grid,
      ...(mesh.exponent === undefined ? {} : { exponent: mesh.exponent }),
      ...(mesh.influences === undefined ? {} : { influences: mesh.influences }),
      ...(stray === null ? {} : { stray: mesh.stray as number, stray_cleared: { islands: stray.islands, pixels: stray.pixels, art_pixels: stray.artPixels } }),
      ...(heat === null ? {} : { heat: heatRow(heat) }),
    });
  }
  const basePartNames = new Set(parts.parts.map((p) => p.name));
  for (const item of pendingIslandSlots) {
    if (item.before !== undefined) {
      if (item.before === item.part || !basePartNames.has(item.before)) {
        fail(
          'RIG_NAME_RESOLVES',
          `config.meshes.${item.part}.explicit.islands[${item.index}].before`,
          `names "${item.before}", which is ${item.before === item.part ? `the part "${item.part}" itself` : 'not a part slot in the rig'}; name another part slot in the rig`,
        );
        continue;
      }
      const targetIdx = slots.findIndex((s) => s.name === item.before);
      slots.splice(targetIdx, 0, item.row);
    } else {
      const prevIdx = slots.findIndex((s) => s.name === item.prevSlot);
      slots.splice(prevIdx + 1, 0, item.row);
    }
    slotFamilies.set(item.part, [...(slotFamilies.get(item.part) ?? []), item.row.name]);
  }
  refuseIfAny(problems);
  return {
    slots, slotFamilies, skin, meshReport, contourRegionSummaries, contourBandVertices, outImages, depthReferences,
    loopPasses, autoMotion, waist, waistTargets, waistLayouts, waistRegions, waistOld, dressSegsAt, hipChainLinks, emitDepth,
  };
}
