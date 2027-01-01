import { orderedBaseAnchor, baseAnchorMoves, type AnchorRegion } from './baseanchor.ts';
import { depthSheetProblems } from './depthsheets.ts';
import type { CharacterConfig, Point } from './config.ts';
import { type BoneTransform, computeExactFrameTransforms, cropToSpineY, normaliseDegrees, paintingToSetupPoint, toBoneLocal, toWorld } from './coords.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { skeletonLimbJoints } from './limbs.ts';
import { ART_ALPHA, latticeCells, latticeMesh, latticeStray } from './mesh.ts';
import type { AlternateSetMap, PartsFile } from './parts.ts';
import { preserveWaistRest, refineWaistMesh, storedWorld } from './waistmesh.ts';
import { alphaAbove, pad, type Raster } from './raster/index.ts';
import { pyRound } from './round.ts';
import { FACE_RATED_BAND } from './turn.ts';
import { DISTANCE_EXPONENT, type Influence, influences, type InfluenceLimits, meshLimits, type Segment } from './weights.ts';
import { PAD, type WeightEntry, type MeshAttachment, type RegionAttachment, SETS_SPEC, type AttachmentSetsFile, STILL_SUFFIX } from './rig-model.ts';
import { latticeShares, roundShares, fixedTriangleRow, limbBandShares } from './rig-mesh.ts';
import { places, type Bone, type setupFrames } from './rig-frames.ts';
import { poseRigBonesForDrawn, deriveAlternateDrawn } from './rig-sets.ts';
import type { buildBaseAttachments, ReportRigProblem, WaistWeights } from './rig-base-attachments.ts';
import type { resolveRigInputs } from './rig-inputs.ts';

type BaseAttachments = ReturnType<typeof buildBaseAttachments>;

export function buildAlternateAttachments(
  { cfg, parts, images, resolved, frames, CX, H, declaredFront, maxLoopPasses, problems, fail }: {
    cfg: CharacterConfig;
    parts: PartsFile;
    images: ReadonlyMap<string, Raster>;
    resolved: ReturnType<typeof resolveRigInputs>;
    frames: ReturnType<typeof setupFrames>;
    CX: number;
    H: number;
    declaredFront: ReadonlySet<string>;
    maxLoopPasses: number;
    problems: Problem[];
    fail: ReportRigProblem;
  },
  {
    skin, slotFamilies, outImages, emitDepth, waist, waistOld, waistRegions, waistLayouts, waistTargets, hipChainLinks, dressSegsAt,
  }: BaseAttachments,
  { frontSuffix: FRONT_SUFFIX, rootBone: ROOT_BONE, regionBone, explicitSlotBones, explicitWeightRows, contourRegionsOf, weightsABone, waistWeights }: {
    frontSuffix: typeof import('./parts.ts').FRONT_SUFFIX;
    rootBone: typeof import('./config.ts').ROOT_BONE;
    regionBone: typeof import('./config.ts').regionBone;
    explicitSlotBones: typeof import('./config.ts').explicitSlotBones;
    explicitWeightRows: typeof import('./config.ts').explicitWeightRows;
    contourRegionsOf: typeof import('./config.ts').contourRegionsOf;
    weightsABone: typeof import('./config.ts').weightsABone;
    waistWeights: WaistWeights;
  },
): AttachmentSetsFile | undefined {
  const { B } = resolved.table;
  const { meshSegments, meshSegmentEntries, stills } = resolved;
  const { spineX, spineY, turn, bones, world } = frames;
  const { waistBand, waistInfluences } = waistWeights;
  // ---- alternate painting sets (issues #454, #465) ------------------------
  // Only when `parts.alternates` is present: each alternate set's `<set>_<part>`
  // attachments are added to `skins.default[<part>]` on the existing bones and
  // slots before `applyStops` and `applyTurn`, so stopped links and turn twins
  // carry the alternate attachments alongside the base ones. When the alternate
  // carries a skeleton read (`alt.skeleton`) or explicit `drawn` angles, its
  // attachments are bound in the posed bone frames (`altWorld`) and `sets.json`
  // records `drawn` so a retarget does not pose the art a second time.
  let sets: AttachmentSetsFile | undefined;
  if (parts.alternates !== undefined && parts.alternates.length > 0) {
    const setEntries: Record<string, AlternateSetMap> = {};
    for (const [altIdx, alt] of parts.alternates.entries()) {
      for (const [bone, tip] of Object.entries(alt.tips ?? {})) {
        if (bone === ROOT_BONE || !B.has(bone)) fail('RIG_NAME_RESOLVES', `parts.json alternates[${altIdx}].tips.${bone}`, `names "${bone}", which config.bones does not declare; re-run assemble with declared bone names`);
        if (!Array.isArray(tip) || tip.length !== 2 || !tip.every((n) => typeof n === 'number' && Number.isFinite(n))) {
          fail('RIG_ALT_TIP_POINT', `parts.json alternates[${altIdx}].tips.${bone}`, 'requires a finite [x, y] endpoint in rig-crop pixels');
        }
      }
      // Issue #664: one segment is drawn by one slot of a set, its base slot or its front slot, never both.
      for (const slotName of Object.keys(alt.slots)) {
        if (declaredFront.has(`${slotName}${FRONT_SUFFIX}`) && Object.hasOwn(alt.slots, `${slotName}${FRONT_SUFFIX}`)) {
          fail('RIG_SET_FRONT_BOTH', `parts.json alternates[${altIdx}] (set "${alt.name}") part "${slotName}"`, `maps both slot "${slotName}" and its front slot "${slotName}${FRONT_SUFFIX}"; a set draws a segment on its base slot or on its front slot, not both — re-run assemble`);
        }
      }
      const altFront = new Set(alt.front ?? []);
      refuseIfAny(problems);
      const explicitDrawn = alt.drawn;
      const isSubsetSet = alt.parts !== undefined;
      let coveredBones: Set<string> | null = null;
      if (isSubsetSet) {
        coveredBones = new Set<string>();
        for (const slotName of Object.keys(alt.slots)) {
          const pName = declaredFront.has(slotName) && altFront.has(slotName.slice(0, -FRONT_SUFFIX.length)) ? slotName.slice(0, -FRONT_SUFFIX.length) : slotName;
          if (pName in cfg.regions) coveredBones.add(regionBone(cfg.regions[pName]));
          for (const s of meshSegments.get(pName) ?? []) coveredBones.add(s.bone);
          const m = cfg.meshes[pName];
          if (m !== undefined) {
            if ('explicit' in m) {
              if (m.explicit.islands !== undefined) for (const bName of explicitSlotBones(m)) coveredBones.add(bName);
              for (const row of explicitWeightRows(m)) for (const w of row) coveredBones.add(w.bone);
            }
            if ('contour' in m) for (const rg of contourRegionsOf(m.contour)) coveredBones.add(rg.bone);
            if ('auto' in m) for (const rg of m.auto.regions ?? []) if (weightsABone(rg)) coveredBones.add(rg.bone);
          }
        }
      }
      if (explicitDrawn !== undefined) {
        for (const boneName of Object.keys(explicitDrawn)) {
          if (!B.has(boneName)) {
            fail('RIG_NAME_RESOLVES', `parts.json alternates[${altIdx}].drawn.${boneName}`, `names the bone "${boneName}", which config.bones does not declare`);
          } else if (coveredBones !== null && !coveredBones.has(boneName)) {
            const coveredList = [...coveredBones].map((b) => `"${b}"`).join(', ') || 'none';
            fail(
              'RIG_SET_COVERS_BONE',
              `config.assemble.alternates[${altIdx}].drawn.${boneName}`,
              `names "${boneName}", which alternate set "${alt.name}" does not cover (covered bones: ${coveredList}); a subset set may state drawn angles only for the bones its covered parts ride`,
            );
          }
        }
      }
      refuseIfAny(problems);
      const rawDerived = alt.skeleton === undefined ? undefined : deriveAlternateDrawn(alt.skeleton, B, turn, CX, H);
      const derived =
        rawDerived === undefined
          ? undefined
          : coveredBones === null
            ? rawDerived
            : Object.fromEntries(Object.entries(rawDerived).filter(([k]) => coveredBones.has(k)));
      const drawn: Record<string, number> | undefined =
        (derived === undefined || Object.keys(derived).length === 0) && explicitDrawn === undefined
          ? undefined
          : {
              ...(derived ?? {}),
              ...Object.fromEntries(Object.entries(explicitDrawn ?? {}).map(([k, v]) => [k, places(normaliseDegrees(v))])),
            };
      const posedBones = drawn === undefined ? null : poseRigBonesForDrawn(bones, drawn);
      const altWorld = posedBones === null ? world : computeExactFrameTransforms(posedBones);
      const altTurn = new Map<string, number>();
      if (posedBones !== null) {
        for (const b of posedBones) {
          altTurn.set(b.name, places(normaliseDegrees((altWorld.get(b.name) as BoneTransform).worldRotation)));
        }
      } else {
        for (const [k, v] of turn) altTurn.set(k, v);
      }
      const altRegion = (image: string, bone: string, cx: number, cy: number): RegionAttachment => {
        const [x, y] = toBoneLocal(altWorld.get(bone) as BoneTransform, spineX(cx), spineY(cy));
        const deg = altTurn.get(bone) as number;
        return deg === 0 ? { image, x: places(x), y: places(y) } : { image, x: places(x), y: places(y), rotation: places(normaliseDegrees(-deg)) };
      };
      for (const p of alt.records) {
        const attName = `${alt.name}_${p.name}`;
        const rawImg = images.get(attName);
        if (rawImg === undefined) continue;
        // Issue #664: a part the set draws on its front slot files its attachment under that slot; bones are shared.
        const skinSlot = altFront.has(p.name) ? `${p.name}${FRONT_SUFFIX}` : p.name;
        skin[skinSlot] ??= {};
        const img = pad(rawImg, PAD, PAD, PAD, PAD, [0, 0, 0, 0]);
        const file = `${attName}.png`;
        outImages.push([file, img]);
        if (p.depth !== undefined) {
          const scalar = images.get(p.depth.image);
          if (scalar === undefined) fail('DEPTH_SHEET_PRESENT', p.depth.image, `alternate "${attName}" requires its declared source sheet`);
          else { problems.push(...depthSheetProblems(scalar, [p.w, p.h], p.depth.image)); emitDepth(attName, p.depth, scalar); }
        }

        const mesh = cfg.meshes[p.name];
        if (mesh === undefined) {
          const bone = B.get(regionBone(cfg.regions[p.name])) as Bone;
          skin[skinSlot][attName] = altRegion(file, bone.name, p.x + p.w / 2, p.y + p.h / 2);
          waistRegions.set(attName, { slot: skinSlot, region: skin[skinSlot][attName] as RegionAttachment, origin: [p.x - PAD, p.y - PAD], size: [img.width, img.height], bones: posedBones ?? bones });
          continue;
        }
        if ('explicit' in mesh) {
          fail('RIG_EXPLICIT_ALTERNATE', `config.meshes.${p.name}.explicit`, `set "${alt.name}" replaces this part; an accepted payload is bound to one image and region, not alternate artwork or bind poses — use a generated mesh for this alternate part`);
          continue;
        }
        const fullSegs = meshSegments.get(p.name) as Segment[];
        const explicitSegments = new Map(fullSegs.map((s, k) => [s, typeof mesh.segments[(meshSegmentEntries.get(p.name) as number[])[k]] !== 'string']));
        const baseAtt = skin[p.name]?.[p.name];
        const baseBones = baseAtt !== undefined && 'type' in baseAtt ? new Set((baseAtt.weights ?? []).flatMap((v) => v.map((e) => e.bone))) : null;
        const filteredSegs = baseBones !== null && baseBones.size > 0 ? fullSegs.filter((s) => baseBones.has(s.bone)) : fullSegs;
        let segs = waist.pairs.has(p.name) ? fullSegs : filteredSegs.length > 0 ? filteredSegs : fullSegs;
        let waistSegs = segs;
        if (drawn !== undefined) {
          const movePt = (bone: string, pt0: Point): Point => {
            const m0 = world.get(bone) as BoneTransform;
            const m1 = altWorld.get(bone) as BoneTransform;
            const [lx, ly] = toBoneLocal(m0, spineX(pt0[0]), spineY(pt0[1]));
            const [wx, wy] = toWorld(m1, lx, ly);
            return [wx + CX, cropToSpineY(wy, H)];
          };
          const pt = (q: readonly [number, number]): Point => [q[0], q[1]];
          const skSegs: Map<string, readonly [Point, Point]> | null =
            alt.skeleton === undefined ? null : new Map(skeletonLimbJoints(alt.skeleton).map(([bone, a, b]) => [bone, [pt(a), pt(b)] as const]));
          segs = segs.map((s) => {
            const skPair = skSegs?.get(s.bone);
            const moved = skPair !== undefined ? { bone: s.bone, a: skPair[0], b: skPair[1] } : { bone: s.bone, a: movePt(s.bone, s.a), b: movePt(s.bone, s.b) };
            explicitSegments.set(moved, explicitSegments.get(s) === true);
            return moved;
          });
        }
        if (alt.tips !== undefined) {
          segs = segs.map((s) => {
            // Coordinate tuples are independent authored geometry. Only a named
            // bone/chain endpoint takes the explicit alternate tip.
            const explicit = explicitSegments.get(s) === true;
            const end = alt.tips?.[s.bone];
            return explicit || end === undefined ? s : { ...s, b: [end[0], end[1]] };
          });
        }
        waistSegs = segs;
        // Select against final endpoints, retaining each original entry's
        // tuple/named provenance through the preceding pose and base filters.
        if (drawn !== undefined) {
          const nonSkirt = segs.filter((s) => !hipChainLinks.has(s.bone));
          if (nonSkirt.length > 0) segs = nonSkirt;
          const yOverlapping = segs.filter((s) => Math.max(s.a[1], s.b[1]) >= p.y && Math.min(s.a[1], s.b[1]) <= p.y + p.h);
          segs = yOverlapping.length > 0 ? yOverlapping : [segs[0]];
        }
        const allArt = alphaAbove(img, ART_ALPHA);
        const strayVal = 'auto' in mesh ? mesh.auto.source.stray : 'contour' in mesh ? mesh.contour.stray : 'influence' in mesh ? undefined : mesh.stray;
        const stray = strayVal === undefined ? null : latticeStray(allArt, strayVal);
        const art = stray === null ? allArt : stray.art;
        const grid = 'grid' in mesh ? mesh.grid : 28;
        const r = 'r' in mesh ? mesh.r : 80;
        const ox = p.x - PAD;
        const oy = p.y - PAD;
        const pair = waist.pairs.get(p.name);
        const band = pair === undefined ? null : waistBand(pair, art, cropToSpineY((altWorld.get(pair.upper) as BoneTransform).worldY, H) - oy);
        if (band !== null && 'code' in band) { problems.push(band); continue; }
        if (band !== null) segs = waistSegs;
        const originalLm = latticeMesh(attName, art, grid, maxLoopPasses);
        const lm = band === null || 'code' in originalLm ? originalLm : refineWaistMesh(originalLm, [band.anchor, band.plateau, band.hem]);
        if ('code' in lm) {
          if (band !== null) { problems.push(lm); continue; }
          skin[skinSlot][attName] = altRegion(file, segs[0].bone, p.x + p.w / 2, p.y + p.h / 2);
          continue;
        }
        const w = img.width;
        const h = img.height;
        const limits: InfluenceLimits = meshLimits('influences' in mesh ? mesh.influences : undefined);
        const fixed = mesh.fixed_above;
        const heldRow = fixed === undefined ? undefined : fixedTriangleRow(fixed.row, oy, lm.vertices, lm.triangles);
        const segsAt = dressSegsAt(p, segs, heldRow);
        const exponent = ('exponent' in mesh ? mesh.exponent : undefined) ?? DISTANCE_EXPONENT;
        let touchesArt: boolean[] | null = null;
        if (band === null && drawn !== undefined && limits.maxInfluences === 1) {
          const lc = latticeCells(art, grid);
          touchesArt = lm.vertices.map(([vx0, vy0]) => {
            const ii = Math.round(vx0 / grid);
            const jj = Math.round(vy0 / grid);
            for (const di of [-1, 0]) {
              for (const dj of [-1, 0]) {
                const ci = ii + di;
                const cj = jj + dj;
                if (ci >= 0 && ci < lc.nx && cj >= 0 && cj < lc.ny && lc.cells.data[cj * lc.nx + ci] === 1) return true;
              }
            }
            return false;
          });
        }
        const rawShares: Influence[][] = [];
        for (const [vx0, vy0] of lm.vertices) {
          const wx = vx0 + ox;
          const wy = vy0 + oy;
          const vSegs = segsAt(wy);
          const hybrid = limbBandShares(p, [wx, wy]);
          let shares = hybrid ?? (band === null ? influences([wx, wy], vSegs, r, limits, exponent) : waistInfluences([wx, wy], vy0, band, vSegs, r, limits, exponent));
          if ('code' in shares) { problems.push(shares); continue; }
          if (shares.length === 0 && band === null) {
            shares = influences([wx, wy], vSegs, Infinity, { maxInfluences: 1, minWeight: 0 }, exponent);
          }
          rawShares.push(hybrid !== null || limits.floor === 'continuous' ? roundShares(shares) : latticeShares(shares));
        }
        if (rawShares.length !== lm.vertices.length) continue;
        if (touchesArt !== null) {
          let firstArtBone: string | null = null;
          for (let vi = 0; vi < lm.vertices.length; vi++) {
            if (touchesArt[vi] && rawShares[vi].length > 0) {
              firstArtBone = rawShares[vi][0].bone;
              break;
            }
          }
          if (firstArtBone !== null) {
            for (let vi = 0; vi < lm.vertices.length; vi++) {
              if (!touchesArt[vi]) rawShares[vi] = [{ bone: firstArtBone, weight: 1 }];
            }
          }
        }
        const weights: WeightEntry[][] = [];
        for (const [vi, [vx0, vy0]] of lm.vertices.entries()) {
          const wx = vx0 + ox;
          const wy = vy0 + oy;
          const ent: WeightEntry[] = rawShares[vi].map(({ bone, weight }) => {
            const [x, y] = toBoneLocal(altWorld.get(bone) as BoneTransform, spineX(wx), spineY(wy));
            return { bone, x: places(x), y: places(y), weight };
          });
          weights.push(ent);
        }
        const uvs: number[] = [];
        for (const [x, y] of lm.vertices) uvs.push(pyRound(x / w, 6), pyRound(y / h, 6));
        skin[skinSlot][attName] = { type: 'mesh', image: file, width: w, height: h, uvs, triangles: lm.triangles, hull: lm.hull, weights };
        if (band !== null && !('code' in originalLm)) {
          const att = skin[skinSlot][attName] as MeshAttachment;
          const old = waistOld(originalLm, file, w, h, ox, oy, segsAt, r, limits, exponent, altWorld);
          waistTargets.set(`default/${skinSlot}/${attName}`, preserveWaistRest(old, originalLm, att, lm, storedWorld(posedBones ?? bones), band.anchor));
          waistLayouts.set(attName, { slot: skinSlot, lm, origin: [ox, oy] });
        }
      }
      if (alt.base_anchor !== undefined) {
        const baseRegions = new Map<string, AnchorRegion>(), altRegions = new Map<string, AnchorRegion>();
        for (const p of alt.records) {
          if (cfg.meshes[p.name] !== undefined || cfg.regions[p.name] === undefined) continue;
          const bone = regionBone(cfg.regions[p.name]), slot = altFront.has(p.name) ? `${p.name}${FRONT_SUFFIX}` : p.name;
          const original = skin[p.name]?.[p.name], art = skin[slot]?.[`${alt.name}_${p.name}`];
          if (original !== undefined && !('type' in original)) baseRegions.set(p.name, { bone, x: original.x, y: original.y });
          if (art !== undefined && !('type' in art)) altRegions.set(p.name, { bone, x: art.x, y: art.y });
        }
        const moves = baseAnchorMoves(alt.base_anchor, baseRegions, altRegions, altWorld);
        for (const [name, move] of moves) {
          const slot = altFront.has(name) ? `${name}${FRONT_SUFFIX}` : name;
          const attachment = skin[slot][`${alt.name}_${name}`] as RegionAttachment;
          skin[slot][`${alt.name}_${name}`] = { ...attachment, x: places(attachment.x + move.local[0]), y: places(attachment.y + move.local[1]) };
        }
      }
      const slotMap: Record<string, string> = {};
      for (const [slotName, att] of Object.entries(alt.slots)) slotMap[slotName] = att;
      const hideList: string[] = [];
      for (const h of alt.hides ?? []) {
        for (const member of slotFamilies.get(h) ?? [h]) {
          if (!hideList.includes(member)) hideList.push(member);
        }
        if (stills[h] !== undefined && !hideList.includes(`${h}${STILL_SUFFIX}`)) hideList.push(`${h}${STILL_SUFFIX}`);
      }
      for (const slotName of Object.keys(alt.slots)) {
        if (stills[slotName] !== undefined && !hideList.includes(`${slotName}${STILL_SUFFIX}`)) hideList.push(`${slotName}${STILL_SUFFIX}`);
      }
      const coversFace = Object.hasOwn(slotMap, 'face');
      setEntries[alt.name] = {
        slots: slotMap,
        ...(alt.base_anchor === undefined ? {} : { base_anchor: orderedBaseAnchor(alt.base_anchor) }),
        ...(alt.focus === undefined ? {} : { focus: paintingToSetupPoint(alt.focus, alt.focus_source_size as [number, number], parts.rig_size) }),
        ...(hideList.length > 0 ? { hides: hideList } : {}),
        ...(drawn === undefined ? {} : { drawn }),
        ...(alt.drawnLength === undefined ? {} : { drawnLength: { ...alt.drawnLength } }),
        ...(alt.registration === undefined ? {} : { registration: { offset: [alt.registration.offset[0], alt.registration.offset[1]], scale: alt.registration.scale } }),
        ...(coversFace && cfg.turn !== undefined ? { threshold: { ...FACE_RATED_BAND } } : {}),
      };
    }
    const anyCoversFace = Object.values(setEntries).some((e) => Object.hasOwn(e.slots, 'face'));
    sets = {
      spec: SETS_SPEC,
      ...(anyCoversFace ? { threshold: { ...FACE_RATED_BAND } } : {}),
      sets: setEntries,
    };
  }
  refuseIfAny(problems);
  return sets;
}
