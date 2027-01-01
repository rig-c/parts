import { type CharacterConfig, parseConfig } from '../../src/config.ts';
import type { PartsError } from '../../src/errors.ts';
import { block, rigImages, rigParts } from '../../fixtures/rig.ts';
import type { RigOutput } from '../../src/rig.ts';
import { type ContourContext, lines } from './contour-wiring-config.ts';

export function checkContourOutline({ say, load, contourRigConfig, contourCloth, buildRig }: ContourContext): void {
  // CW88 — issue #265: contour.maxEdge loads as a length, and anything else is refused by name.
  const edge88 = (v: unknown): PartsError | null => load(contourRigConfig((c) => (contourCloth(c).maxEdge = v as number)));
  const bad88 = [0, -1, '4'].map((v) => ({ v, e: edge88(v) }));
  say(
    'CW88_CONTOUR_MAXEDGE_LOADS_AS_A_LENGTH_ABOVE_0_AND_ANYTHING_ELSE_IS_REFUSED_BY_NAME',
    edge88(4) === null && bad88.every(({ e }) => e !== null && e.problems.length === 1 && e.problems[0].code === 'CONFIG_FIELD_TYPE' && e.problems[0].object === 'config.meshes.cloth.contour.maxEdge'),
    `4: ${lines(edge88(4))}; ${bad88.map(({ v, e }) => `${JSON.stringify(v)}: ${lines(e)}`).join(' | ')}`,
    'issue #265: the outline\'s longest edge is an authored length like spacing, optional and with no default — absent cuts nothing',
  );

  // CW89 — the rig stage hands maxEdge to the contour mesh and echoes it in the row only when declared.
  const rowOf89 = (r: RigOutput): Record<string, unknown> => r.meshReport.find((m) => m.part === 'cloth') as unknown as Record<string, unknown>;
  const with89 = rowOf89(buildRig(parseConfig(contourRigConfig((c) => (contourCloth(c).maxEdge = 4))), rigParts(), rigImages()));
  const without89 = rowOf89(buildRig(parseConfig(contourRigConfig()), rigParts(), rigImages()));
  const params89 = (row: Record<string, unknown>): Record<string, unknown> => row.params as Record<string, unknown>;
  const cut89 = (row: Record<string, unknown>): unknown => (row.contour as Record<string, unknown>).outlineCut;
  say(
    'CW89_THE_RIG_STAGE_CUTS_THE_OUTLINE_AT_MAXEDGE_AND_ECHOES_IT_ONLY_WHEN_DECLARED',
    params89(with89).maxEdge === 4 &&
      cut89(with89) === 8 &&
      (with89.hull as number) === (without89.hull as number) + 8 &&
      Object.keys(params89(without89)).join() === 'tolerance,margin,spacing,budget,stray' &&
      cut89(without89) === undefined,
    `with: params ${JSON.stringify(params89(with89))}, hull ${String(with89.hull)}, outlineCut ${String(cut89(with89))}; without: params ${JSON.stringify(params89(without89))}, hull ${String(without89.hull)}`,
    "by hand: the fixture's cloth (16x8 at margin 1, tolerance 0) traces CT01's outline at 16x8 — two 16-px edges cut in 4 (3 points each) and two 8-px edges in 2 (1 each) at maxEdge 4: 8 points, none where the pinch region's support (radius 4 round part px (12, 8)) reaches the outline; a mesh that does not declare it writes the row it always wrote",
  );

  // CW90 — issue #326: contour.bridges loads as true only, and the rig stage hands it to the mesh and echoes it only when declared.
  const bridges90 = (v: unknown): PartsError | null => load(contourRigConfig((c) => (contourCloth(c).bridges = v as true)));
  const bad90 = [false, 'yes', 1].map((v) => ({ v, e: bridges90(v) }));
  const with90 = rowOf89(buildRig(parseConfig(contourRigConfig((c) => (contourCloth(c).bridges = true))), rigParts(), rigImages()));
  const att90 = (r: RigOutput): unknown => (r.rig.skins.default.cloth as Record<string, unknown>).cloth;
  const meshWith90 = att90(buildRig(parseConfig(contourRigConfig((c) => (contourCloth(c).bridges = true))), rigParts(), rigImages()));
  const meshWithout90 = att90(buildRig(parseConfig(contourRigConfig()), rigParts(), rigImages()));
  const bridgesRow90 = (row: Record<string, unknown>): unknown => (row.contour as Record<string, unknown>).bridges;
  say(
    'CW90_CONTOUR_BRIDGES_LOADS_AS_TRUE_ONLY_AND_THE_RIG_STAGE_ECHOES_IT_ONLY_WHEN_DECLARED',
    bridges90(true) === null &&
      bad90.every(({ e }) => e !== null && e.problems.length === 1 && e.problems[0].code === 'CONFIG_FIELD_TYPE' && e.problems[0].object === 'config.meshes.cloth.contour.bridges') &&
      params89(with90).bridges === true &&
      JSON.stringify(bridgesRow90(with90)) === JSON.stringify({ islands: [128], units: [[128]], joins: [] }) &&
      JSON.stringify(meshWith90) === JSON.stringify(meshWithout90) &&
      !('bridges' in params89(without89)) &&
      bridgesRow90(without89) === undefined,
    `true: ${lines(bridges90(true))}; ${bad90.map(({ v, e }) => `${JSON.stringify(v)}: ${lines(e)}`).join(' | ')}; declared: params ${JSON.stringify(params89(with90))}, bridges ${JSON.stringify(bridgesRow90(with90))}, attachment as undeclared ${JSON.stringify(meshWith90) === JSON.stringify(meshWithout90)}`,
    "issue #326: bridges has one value, true, and no default; the fixture's cloth is one 16x8 island (128 art px), so declaring it writes the attachment it always wrote and only the row says it was read",
  );
}

export function checkBridgeWeights({ say, contourRigConfig, contourCloth, buildRig }: ContourContext): void {
  // CW100 — issue #570: what a bridge's corners bind. islandImages (fixtures/rig.ts) clears the cloth's unpadded
  // columns 4..11, leaving two 4x8 islands of 32 px at rig x 10..13 and 22..25, rows 10..17 — the left one under
  // hem0 (14, 14) -> (22, 14), the right one under hem1 (22, 14) -> (30, 14). Tolerance 0, margin 1 and no region:
  // each grown silhouette is CT01's 12-vertex outline, and one bridge joins them. By hand, the bridged mesh is the two
  // one-island meshes' vertices and no other, and every vertex — a bridge corner like the rest — weighs each segment
  // by 1 / (d + 8)^2 over its distance d, normalised: the corner at rig (15, 10) lies 4 px from hem0 (at (15, 14)) and
  // sqrt(65) from hem1's origin, so hem0 1/144 against hem1 1/(8 + sqrt 65)^2, written 0.64179 and 0.35821. The planted
  // weighting is the one the sentence says does not exist: each vertex on the bone over its own island alone.
  const cfg100 = (): CharacterConfig =>
    parseConfig(
      contourRigConfig((c) => {
        contourCloth(c).bridges = true;
        delete contourCloth(c).regions;
      }),
    );
  const mesh100 = (gap: [number, number]): { att: Record<string, unknown>; row: Record<string, unknown> } => {
    const p = rigParts();
    p.parts[0].opaque_px = (16 - (gap[1] - gap[0])) * 8;
    const r = buildRig(cfg100(), p, new Map([['cloth', block(16, 8, gap)], ['eye', block(4, 2)]]));
    return { att: (r.rig.skins.default.cloth as Record<string, unknown>).cloth as Record<string, unknown>, row: r.meshReport.find((m) => m.part === 'cloth') as unknown as Record<string, unknown> };
  };
  const bridged100 = mesh100([4, 12]);
  const leftAlone100 = mesh100([4, 16]);
  const rightAlone100 = mesh100([0, 12]);
  const uvPairs100 = (att: Record<string, unknown>): string[] => {
    const uv = att.uvs as number[];
    return Array.from({ length: uv.length / 2 }, (_, i) => `${uv[2 * i]},${uv[2 * i + 1]}`);
  };
  const joins100 = ((bridged100.row.contour as Record<string, unknown>).bridges as { joins: Array<{ vertices: number[] }> }).joins;
  const corners100 = joins100.length === 1 ? joins100[0].vertices : [];
  type W100 = Array<Array<{ bone: string; weight: number }>>;
  const written100 = bridged100.att.weights as W100;
  const rigAt100 = (i: number): [number, number] => {
    const uv = bridged100.att.uvs as number[];
    return [uv[2 * i] * 24 + 6, uv[2 * i + 1] * 16 + 6];
  };
  const toSeg100 = ([x, y]: [number, number], ax: number, bx: number): number => {
    const cx = Math.min(Math.max(x, ax), bx);
    return Math.sqrt((x - cx) ** 2 + (y - 14) ** 2);
  };
  const byHand100 = (i: number): Record<string, number> => {
    const p = rigAt100(i);
    const w0 = 1 / (toSeg100(p, 14, 22) + 8) ** 2;
    const w1 = 1 / (toSeg100(p, 22, 30) + 8) ** 2;
    return { hem0: w0 / (w0 + w1), hem1: w1 / (w0 + w1) };
  };
  const followsDistance100 = (w: W100): boolean =>
    w.length === uvPairs100(bridged100.att).length && w.every((vw, i) => vw.length === 2 && vw.every((q) => Math.abs(q.weight - byHand100(i)[q.bone]) <= 1.5e-5));
  const leftOnes100 = written100.map((_, i) => i).filter((i) => rigAt100(i)[0] < 18);
  const fromOther100 = (w: W100, i: number): number => w[i].find((q) => q.bone === 'hem1')?.weight ?? 0;
  const ownIslandOnly100: W100 = written100.map((_, i) => [{ bone: rigAt100(i)[0] < 18 ? 'hem0' : 'hem1', weight: 1 }]);
  const leftCorners100 = corners100.filter((i) => leftOnes100.includes(i));
  const union100 = [...uvPairs100(leftAlone100.att), ...uvPairs100(rightAlone100.att)].sort();
  say(
    'CW100_A_BRIDGE_ADDS_NO_VERTEX_AND_ITS_CORNERS_ARE_WEIGHTED_BY_DISTANCE_TO_EVERY_SEGMENT_THE_OTHER_ISLAND_S_BONE_INCLUDED',
    corners100.length === 4 &&
      JSON.stringify(uvPairs100(bridged100.att).sort()) === JSON.stringify(union100) &&
      corners100.every((i) => i < (bridged100.att.hull as number)) &&
      followsDistance100(written100) &&
      JSON.stringify(rigAt100(corners100[0])) === '[15,10]' &&
      JSON.stringify(written100[corners100[0]]) === JSON.stringify([{ bone: 'hem0', x: 1, y: 4, weight: 0.64179 }, { bone: 'hem1', x: -7, y: 4, weight: 0.35821 }]) &&
      leftCorners100.length === 2 &&
      leftCorners100.every((i) => fromOther100(written100, i) === 0.35821) &&
      Math.min(...leftOnes100.map((i) => fromOther100(written100, i))) === 0.30431 &&
      !followsDistance100(ownIslandOnly100) &&
      leftCorners100.every((i) => fromOther100(ownIslandOnly100, i) === 0),
    `the bridged mesh: ${uvPairs100(bridged100.att).length} vertices, the left island alone ${uvPairs100(leftAlone100.att).length} and the right alone ${uvPairs100(rightAlone100.att).length}, the same uv set: ${JSON.stringify(uvPairs100(bridged100.att).sort()) === JSON.stringify(union100)}; the bridge's corners ${JSON.stringify(corners100)} at rig ${corners100.map((i) => JSON.stringify(rigAt100(i))).join(' ')} (hull ${String(bridged100.att.hull)}), weighted ${corners100.map((i) => written100[i].map((q) => `${q.bone} ${q.weight}`).join(' + ')).join('; ')}; every vertex by 1/(d + 8)^2 over both segments: ${followsDistance100(written100)}; the left island's least weight from hem1 ${Math.min(...leftOnes100.map((i) => fromOther100(written100, i)))}; planted (each vertex on its own island's bone alone): ${followsDistance100(ownIslandOnly100) ? 'ACCEPTED' : 'refused'}`,
    "issue #570: the sentence under contour.bridges says a bridge adds no vertex and that its corners bind by distance to every bone the segments name, reading no island — so on two legs in one layer each leg's vertices take the other leg's bones too. The two one-island meshes hand-check the first, the distance rule from its definition the second, and the planted island-bound weighting is what the sentence would say if it were wrong",
  );
}
