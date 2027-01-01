import type { ContourBustSpec, ContourSpec, Limb, Point, Segment } from './config.ts';
import { PartsError } from './errors.ts';
import { bonePlaces, jointLine, limbPolyline, nearestLimb, segmentOf } from './limbs.ts';
import { ART_ALPHA, dustOf, isDust } from './mesh.ts';
import type { PartRecord } from './parts.ts';
import { connectedComponents } from './raster/components.ts';
import { alphaAbove, type Raster } from './raster/types.ts';
import { type BoneBasis, type DraftContext, placement } from './propose-basis.ts';
import { type BustDraft, bustCleavage } from './propose-bust.ts';
import { fmtAt } from './propose-joints.ts';
import { type figureGrid, isOn, rnd } from './propose-measure.ts';

interface TorsoDraft extends Pick<DraftContext, 'P' | 'recipeOf' | 'clothMeshed' | 'bones' | 'meshes' | 'regions' | 'notes' | 'gridR'> {
  figPart: PartRecord | null;
  fig: ReturnType<typeof figureGrid>;
  tw: readonly PartRecord[];
  chest: Point;
  neckAt: Point;
  hip: Point;
  bust: BustDraft;
  records: BoneBasis[];
  limbs: Record<string, Limb>;
}

/** Upgrade the chest carrier to a contour and attach the declared bust when present. */
export function draftContourTorso({
  P, figPart, fig, tw, chest, neckAt, hip, recipeOf, clothMeshed, bust, bones, records, meshes, limbs, regions, notes, gridR,
}: TorsoDraft): void {
  // Issue #986: only the chest carrier changes mode. Other garments retain their drafting rules.
  const chestCarriers = figPart === null
    ? tw.filter(p => isOn(P.alpha(p), chest[0], chest[1]))
    : [];
  if (figPart === null && chestCarriers.length > 1) {
    throw new PartsError([{ code: 'PROPOSE_BUST_INPUT', object: 'chest carrier', detail: `chest at ${fmtAt(chest)} lies on ${chestCarriers.map(p => p.name).join(', ')}. Separate the chest-holding topwear so exactly one part covers it` }]);
  }
  const torsoName = figPart === null ? chestCarriers[0]?.name : 'trunk_chest';
  if (torsoName !== undefined) {
    const source = figPart ?? chestCarriers[0];
    const lattice = meshes[torsoName];
    const recipeTag = clothMeshed.get(torsoName);
    if (recipeTag !== undefined && recipeOf(recipeTag)?.influence !== undefined) {
      throw new PartsError([{
        code: 'PROPOSE_BUST_INPUT', object: `config.cloth.${JSON.stringify(recipeTag)}.influence`,
        detail: `declares an influence mesh for chest-holding topwear "${torsoName}". This draft requires a contour torso. Remove influence from this recipe or separate the torso from its cloth part`,
      }]);
    }
    let torsoImage = P.images.get(source.name) as Raster;
    if (figPart !== null) {
      // Read the future trunk segment, using the same ownership and joint cuts as assemble.
      const places = bonePlaces(bones);
      const sharing = Object.entries(limbs).filter(([, limb]) => limb.segments.some(segment => segment.from === source.name));
      const trunkIndex = sharing.findIndex(([name]) => name === 'trunk');
      const polylines = sharing.map(([, limb]) => limbPolyline(limb, places));
      const trunkPoints = polylines[trunkIndex];
      const lines = [null, jointLine(trunkPoints[0], trunkPoints[1], trunkPoints[2]), jointLine(trunkPoints[1], trunkPoints[2], null)];
      const data = new Uint8ClampedArray(torsoImage.data);
      for (let y = 0; y < torsoImage.height; y++) {
        for (let x = 0; x < torsoImage.width; x++) {
          const alpha = (y * torsoImage.width + x) * 4 + 3;
          if (data[alpha] === 0) continue;
          const wx = source.x + x;
          const wy = source.y + y;
          if (nearestLimb(polylines, wx, wy) !== trunkIndex || segmentOf(lines, 0, 2, wx, wy) !== 1) data[alpha] = 0;
        }
      }
      torsoImage = { ...torsoImage, data };
    }
    const dust = dustOf(torsoImage);
    let torsoStray: number | undefined;
    if ('keep' in dust) {
      const cellArea = fig.grid * fig.grid;
      const components = connectedComponents(alphaAbove(torsoImage, ART_ALPHA), 4);
      const islands = components.stats.slice(1).sort((a, b) => b.area - a.area || a.label - b.label);
      const art = islands.reduce((sum, island) => sum + island.area, 0);
      const extra = islands.slice(1);
      // One drafted sampling cell supplies the area policy, not a geometric claim that a smaller island
      // cannot contain a sample point. Dust retains its independent, existing limits.
      if (islands.length === 0 || islands[0].area === islands[1]?.area ||
          extra.some(island => !isDust(island.area, art) && island.area >= cellArea)) {
        throw new PartsError([{ code: 'PROPOSE_TORSO_ISLANDS', object: `chest carrier "${torsoName}"`, detail: `${dust.keep}. Non-dust islands must hold fewer than spacing squared = ${fig.grid} * ${fig.grid} = ${cellArea} art px. Separate the real pieces before drafting a contour torso` }]);
      }
      torsoStray = extra[0]?.area;
      for (const island of extra) {
        if (isDust(island.area, art)) continue;
        const code = 'PROPOSE_TORSO_ISLAND_LEFT_OUT';
        notes.push(`WARN  ${code}: chest carrier "${torsoName}" — ${island.area} art px at box [${source.x + island.left}, ${source.y + island.top}, ${island.width}, ${island.height}] rig px left out of the contour; below spacing squared ${fig.grid} * ${fig.grid} = ${cellArea} art px; contour.stray=${torsoStray}`);
      }
      const small = extra.filter(island => isDust(island.area, art));
      if (small.length > 0) notes.push(`${torsoName}: contour dust rule leaves out ${small.length} island(s), ${small.reduce((sum, island) => sum + island.area, 0)} px; contour.stray=${torsoStray}`);
    } else {
      torsoStray = dust.stray;
      if (dust.stray !== undefined) notes.push(`${torsoName}: contour dust rule leaves out ${dust.dust.length} island(s), ${dust.dust.reduce((sum, pixels) => sum + pixels, 0)} px; contour.stray=${dust.stray}`);
    }
    const [, radius] = gridR(source);
    const segments: Segment[] = lattice !== undefined && 'grid' in lattice ? lattice.segments : [['chest', rnd(neckAt), rnd(hip)]];
    // Same figure formulas as mesh-draft's figureRules (issue #265). Importing meshdraft here would cycle through propose.
    const tolerance = Math.max(1, Math.round(fig.height / 554));
    const contour: ContourSpec = {
      tolerance,
      margin: tolerance,
      spacing: fig.grid,
      maxEdge: fig.grid,
      ...(torsoStray === undefined ? {} : { stray: torsoStray }),
    };
    if (bust.noBust !== undefined) {
      notes.push(`${torsoName}: contour bust omitted for the declared reason: ${bust.noBust}`);
    } else if (bust.landmarks === undefined) {
      throw new PartsError([{ code: 'PROPOSE_BUST_INPUT', object: `chest-holding torso "${torsoName}"`,
        detail: 'needs a declared bust: give --bust-landmarks <file> or --no-bust "<reason>"' }]);
    } else {
      const { apex_r, apex_l } = bust.landmarks;
      const cleavage = bust.landmarks.cleavage ?? bustCleavage(apex_r, apex_l, neckAt, hip);
      const landmarks: ContourBustSpec = { apex_r, apex_l, cleavage };
      contour.bust = landmarks;
      for (const side of ['r', 'l'] as const) {
        const name = `boob_${side}`;
        const apex = landmarks[`apex_${side}`];
        // Unlike ratio placements, declared landmarks retain their subpixel coordinates.
        bones.push({ name, parent: 'chest', at: [apex[0], apex[1]] });
        records.push({ bone: name, entry: name, origin: placement('derived', `declared bust landmark apex_${side} in rig pixels`, {
          parts: [source.name], bones: ['chest'],
        }), tip: null });
      }
      notes.push(`${torsoName}: contour.bust from declared apex_r/apex_l. Cleavage ${bust.landmarks.cleavage === undefined ? 'derived at the apex segment crossing of the neck-to-hip midline' : bust.cleavageFrom ?? 'declared'}. Bones boob_r/boob_l are parented to chest`);
    }
    const chains = new Set(bones.flatMap(b => 'chain' in b
      ? [b.chain, ...b.points.map((_, index) => `${b.chain}${index}`)]
      : []));
    const onChain = segments.some(segment => chains.has(typeof segment === 'string' ? segment : segment[0]));
    meshes[torsoName] = {
      ...(lattice?.fixed_above === undefined ? {} : { fixed_above: lattice.fixed_above }),
      contour,
      r: lattice !== undefined && 'grid' in lattice ? lattice.r : radius,
      segments,
      ...(onChain ? { influences: { maxInfluences: null, floor: 'continuous' as const } } : {}),
    };
    delete regions[torsoName];
    if (onChain) notes.push(`${torsoName}: contour segments name a chain. Drafted influences.maxInfluences=null and floor=continuous to avoid the influence cut's weight step across short outline edges (issue #991)`);
  } else if (bust.landmarks !== undefined) {
    throw new PartsError([{ code: 'PROPOSE_BUST_INPUT', object: 'chest carrier', detail: `no topwear art covers chest at ${fmtAt(chest)}. A chest-holding topwear part is required for the declared bust input` }]);
  }
}
