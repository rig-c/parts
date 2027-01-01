import { type AutoSpec, type CharacterConfig, parseConfig } from '../../src/config.ts';
import { contourMesh } from '../../src/contour.ts';
import { ART_ALPHA, latticeStray } from '../../src/mesh.ts';
import { autoSource } from '../../src/automesh.ts';
import { syntheticPolicy } from '../../fixtures/automesh.ts';
import { withPolicyMotion } from '../../fixtures/automotion.ts';
import { capAndFloor, DEFAULT_LIMITS, influences, meshLimits } from '../../src/weights.ts';
import { PartsError } from '../../src/errors.ts';
import { type Raster } from '../../src/raster/index.ts';
import {
  dustImages, dustParts, HEAT_STRIP_EXPECT, heatStripConfig, islandImages, islandParts, rigConfig,
  rigImages, rigParts,
} from '../../fixtures/rig.ts';
import { type MeshAttachment, rigJsonText, roundShares, writtenShares } from '../../src/rig.ts';
import { localInfluences } from '../../src/localweights.ts';
import {
  boneHeat as solveBoneHeat, HEAT_MAX_ITERATIONS, HEAT_SOURCE_BAND, HEAT_TOLERANCE, latticeSilhouette,
} from '../../src/heat.ts';
import type { RigSuiteDependencies } from '../../selftest.ts';

/**
 * Issue #161, unit 1: the distance rule's declared exponent, `w = 1/(d + r)^exponent`, in all three mesh modes.
 * The fixture is the rig fixture's (fixtures/rig.ts): `cloth` weighted to the chain `hem`, whose segments are
 * hem0 (14, 14)->(22, 14) and hem1 (22, 14)->(30, 14), r 8, and the vertex at uv (0.333333, 0.5) is rig (14, 14):
 * d = 0 to hem0, d = 8 to hem1.
 */
export function runExponentCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { autoRigConfig, buildRig, clothMask, rigCfg }: Pick<RigSuiteDependencies,
    | 'autoRigConfig' | 'buildRig' | 'clothMask' | 'rigCfg'
  >,
): void {
  const segs = [
    { bone: 'hem0', a: [14, 14] as [number, number], b: [22, 14] as [number, number] },
    { bone: 'hem1', a: [22, 14] as [number, number], b: [30, 14] as [number, number] },
  ];
  const contourCloth = (extra: Record<string, unknown>): Record<string, unknown> => ({ contour: { tolerance: 0, margin: 1, spacing: 4 }, r: 8, segments: ['hem'], ...extra });
  const lattice = (extra: Record<string, unknown>): ReturnType<typeof buildRig> => buildRig(rigCfg((c) => Object.assign((c.meshes as Record<string, Record<string, unknown>>).cloth, extra)), rigParts(), rigImages());
  const contour = (extra: Record<string, unknown>): ReturnType<typeof buildRig> => buildRig(rigCfg((c) => ((c.meshes as Record<string, unknown>).cloth = contourCloth(extra))), rigParts(), rigImages());
  const auto = (extra: Record<string, unknown>): ReturnType<typeof buildRig> => buildRig(parseConfig(autoRigConfig((c) => Object.assign((c.meshes as Record<string, Record<string, unknown>>).cloth, extra))), rigParts(), rigImages());
  const texts = (r: ReturnType<typeof buildRig>): string => [rigJsonText(r.rig), rigJsonText(r.motion), rigJsonText(r.meshReport)].join('\n');
  const cloth = (r: ReturnType<typeof buildRig>): MeshAttachment => r.rig.skins.default.cloth.cloth as MeshAttachment;
  const at = (r: ReturnType<typeof buildRig>): string => {
    const m = cloth(r);
    for (let i = 0; i < m.uvs.length / 2; i++) if (m.uvs[2 * i] === 0.333333 && m.uvs[2 * i + 1] === 0.5) return JSON.stringify(m.weights[i].map((e) => [e.bone, e.weight]));
    return 'no vertex at uv (0.333333, 0.5)';
  };
  const echo = (r: ReturnType<typeof buildRig>): string => {
    const row = r.meshReport.find((m) => m.part === 'cloth') as Record<string, unknown> | undefined;
    return row === undefined ? 'no row' : 'exponent' in row ? `exponent ${String(row.exponent)}` : 'no exponent key';
  };
  const runs = { lattice, contour, auto };
  const absent = Object.fromEntries(Object.entries(runs).map(([k, f]) => [k, f({})])) as Record<keyof typeof runs, ReturnType<typeof buildRig>>;
  const two = Object.fromEntries(Object.entries(runs).map(([k, f]) => [k, f({ exponent: 2 })])) as Record<keyof typeof runs, ReturnType<typeof buildRig>>;
  const four = Object.fromEntries(Object.entries(runs).map(([k, f]) => [k, f({ exponent: 4 })])) as Record<keyof typeof runs, ReturnType<typeof buildRig>>;
  const modes = Object.keys(runs) as Array<keyof typeof runs>;

  // RG63 — absent: the weight RG01 derives by hand, and no mode's row carries the key.
  say(
    'RG63_A_MESH_THAT_DECLARES_NO_EXPONENT_IS_WEIGHTED_BY_THE_SQUARE_AND_ITS_ROW_CARRIES_NO_EXPONENT_IN_EVERY_MODE',
    at(absent.lattice) === '[["hem0",0.8],["hem1",0.2]]' && modes.every((k) => echo(absent[k]) === 'no exponent key'),
    `lattice vertex at rig (14, 14): ${at(absent.lattice)}; rows: ${modes.map((k) => `${k} ${echo(absent[k])}`).join(', ')}`,
    'the positive control: by hand, w = 1/(0 + 8)^2 = 1/64 against 1/(8 + 8)^2 = 1/256, normalised 0.8 / 0.2 (fixtures/rig.ts); a row with a key nobody declared would change the bytes of every build that declares nothing',
  );

  // RG64 — a declared exponent moves the hand-computed weight, in the lattice; 1.5 takes Math.pow off the integers.
  const half = lattice({ exponent: 1.5 });
  say(
    'RG64_A_DECLARED_EXPONENT_GIVES_THE_WEIGHT_COMPUTED_BY_HAND_AND_IS_ECHOED_IN_THE_ROW',
    at(four.lattice) === '[["hem0",0.94118],["hem1",0.05882]]' && echo(four.lattice) === 'exponent 4' && at(half) === '[["hem0",0.7388],["hem1",0.2612]]' && echo(half) === 'exponent 1.5' && texts(four.lattice) !== texts(absent.lattice),
    `exponent 4: ${at(four.lattice)}, row ${echo(four.lattice)}; exponent 1.5: ${at(half)}, row ${echo(half)}; bytes against absent: ${texts(four.lattice) === texts(absent.lattice) ? 'the SAME' : 'different'}`,
    'by hand: at exponent 4, 1/8^4 : 1/16^4 = 16 : 1, so hem0 16/17 = 0.941176... -> 0.94118 and hem1 1 - 0.94118 = 0.05882; at 1.5, 8^1.5 = 16 sqrt 2 and 16^1.5 = 64, so 64 : 16 sqrt 2 = 2 sqrt 2 : 1, hem0 2 sqrt 2 / (2 sqrt 2 + 1) = 0.738796... -> 0.7388 (5 places, written 0.7388) and hem1 1 - 0.7388 = 0.2612',
  );

  // RG65 — the contour and automatic modes read the declaration: every vertex is the definition at exponent 4.
  const cm = contourMesh('cloth', clothMask(), { threshold: ART_ALPHA, tolerance: 0, margin: 1, spacing: 4, regions: [] });
  let contourMiss = 'the contour mesh was refused';
  if (!Array.isArray(cm)) {
    const got = cloth(four.contour).weights.map((v) => JSON.stringify(v.map((e) => [e.bone, e.weight])));
    const want = cm.vertices.map(([x, y]) => {
      const li = localInfluences([x + 6, y + 6], segs, 8, [], DEFAULT_LIMITS, 4);
      return 'first' in li ? 'overlap' : JSON.stringify(writtenShares(li).map((e) => [e.bone, e.weight]));
    });
    contourMiss = got.length !== want.length ? `${got.length} vertices written, ${want.length} traced` : `${got.filter((g, i) => g !== want[i]).length} of ${got.length} vertices off the definition`;
  }
  const spec = (parseConfig(autoRigConfig()).meshes.cloth as { auto: AutoSpec }).auto;
  const src = autoSource('cloth', clothMask(), spec);
  let autoMiss = 'the source was refused';
  if (!Array.isArray(src)) {
    const ref = four.auto.autoMotion[0]?.reference.weights ?? [];
    const got = ref.map((v) => JSON.stringify(v.map((e) => [e.bone, e.weight])));
    const want = src.vertices.map(([x, y]) => JSON.stringify(roundShares(influences([x + 6, y + 6], segs, 8, spec.influences, 4)).map((e) => [e.bone, e.weight])));
    autoMiss = got.length !== want.length ? `${got.length} source vertices bound, ${want.length} traced` : `${got.filter((g, i) => g !== want[i]).length} of ${got.length} source vertices off the definition`;
  }
  say(
    'RG65_THE_CONTOUR_AND_AUTOMATIC_MODES_WEIGHT_EVERY_VERTEX_BY_THE_DECLARED_EXPONENT',
    contourMiss.startsWith('0 of ') && autoMiss.startsWith('0 of ') && echo(four.contour) === 'exponent 4' && echo(four.auto) === 'exponent 4' && texts(four.contour) !== texts(absent.contour) && texts(four.auto) !== texts(absent.auto),
    `contour at exponent 4: ${contourMiss}, row ${echo(four.contour)}; auto at exponent 4: ${autoMiss}, row ${echo(four.auto)}; planted (absent) against exponent 4: contour ${texts(four.contour) === texts(absent.contour) ? 'the SAME bytes' : 'different bytes'}, auto ${texts(four.auto) === texts(absent.auto) ? 'the SAME bytes' : 'different bytes'}`,
    'a mode that ran at 2 while the config said 4 would be the silent default the doctrine forbids; the definition is influences() at exponent 4 at each traced vertex (rig = part + 6, the box less the pad), rounded as each mode writes it — the contour mode by writtenShares, the automatic mode\'s source (the reference its motion gate reads) by roundShares under the author\'s cap and floor',
  );

  // RG66 — 2 declared is absent, byte for byte, in every mode.
  const same = modes.map((k) => {
    const strip = (t: string): string => t.replace(/,\n? *"exponent": 2/g, '');
    return { k, weights: JSON.stringify(cloth(two[k]).weights) === JSON.stringify(cloth(absent[k]).weights), rest: strip(texts(two[k])) === texts(absent[k]) };
  });
  say(
    'RG66_EXPONENT_2_DECLARED_WRITES_THE_WEIGHTS_AND_FILES_OF_NO_EXPONENT_BUT_FOR_THE_ECHO',
    same.every((x) => x.weights && x.rest) && modes.every((k) => echo(two[k]) === 'exponent 2'),
    same.map((x) => `${x.k}: weights ${x.weights ? 'identical' : 'DIFFERENT'}, every other byte ${x.rest ? 'identical' : 'DIFFERENT'}, row ${echo(two[x.k])}`).join('; '),
    'at 2 the weight is the multiply (d + r) * (d + r), never Math.pow (src/weights.ts, DISTANCE_EXPONENT), so declaring today\'s rule moves no weight; the only byte that differs is the row\'s echo of what was declared',
  );
}

/**
 * Issue #284: the cut made the author's — `meshes.<part>.influences`, a cap (`maxInfluences`, a whole number or
 * `"none"`) and the floor's form (`"cut"` or `"continuous"`), in the lattice and contour modes. The fixture is the rig
 * fixture's cloth (fixtures/rig.ts) with six single bones under `body` and six explicit segments round its vertex at
 * uv (0.333333, 0.5), rig (14, 14), each ending one or two px from it: w1 at (15, 14) and w2 at (13, 14), d = 1; w3 at
 * (16, 14), w4 at (12, 14), w5 at (14, 16), w6 at (14, 12), d = 2 (each segment runs away from the vertex, so its
 * nearest point is its origin). With r 0 the raw weights are 1/d^2: 1, 1, 1/4, 1/4, 1/4, 1/4, and the stable sort
 * keeps that order.
 */
export function runInfluencesCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, clothMask, rigCfg }: Pick<RigSuiteDependencies, 'buildRig' | 'clothMask' | 'rigCfg'>,
): void {
  const SIX: Array<[string, [number, number], [number, number]]> = [
    ['w1', [15, 14], [16, 14]],
    ['w2', [13, 14], [12, 14]],
    ['w3', [16, 14], [17, 14]],
    ['w4', [12, 14], [11, 14]],
    ['w5', [14, 16], [14, 17]],
    ['w6', [14, 12], [14, 11]],
  ];
  const sixBones = (c: Record<string, unknown>): void => {
    c.bones = [...(c.bones as unknown[]), ...SIX.map(([name]) => ({ name, parent: 'body', at: [20, 30] }))];
  };
  type Built = ReturnType<typeof buildRig>;
  const lattice = (influences?: unknown, r = 0): Built =>
    buildRig(rigCfg((c) => {
      sixBones(c);
      (c.meshes as Record<string, unknown>).cloth = { grid: 8, r, segments: SIX, ...(influences === undefined ? {} : { influences }) };
    }), rigParts(), rigImages());
  const contour = (influences?: unknown, extra: Record<string, unknown> = {}): Built =>
    buildRig(rigCfg((c) => {
      sixBones(c);
      (c.meshes as Record<string, unknown>).cloth = { contour: { tolerance: 0, margin: 1, spacing: 4 }, r: 1, segments: SIX, ...extra, ...(influences === undefined ? {} : { influences }) };
    }), rigParts(), rigImages());
  const cloth = (b: Built): MeshAttachment => b.rig.skins.default.cloth.cloth as MeshAttachment;
  const texts = (b: Built): string => [rigJsonText(b.rig), rigJsonText(b.motion), rigJsonText(b.meshReport)].join('\n');
  const at = (b: Built): string => {
    const m = cloth(b);
    for (let i = 0; i < m.uvs.length / 2; i++) if (m.uvs[2 * i] === 0.333333 && m.uvs[2 * i + 1] === 0.5) return JSON.stringify(m.weights[i].map((e) => [e.bone, e.weight]));
    return 'no vertex at uv (0.333333, 0.5)';
  };
  const echo = (b: Built): string => {
    const row = b.meshReport.find((m) => m.part === 'cloth') as Record<string, unknown> | undefined;
    return row === undefined ? 'no row' : 'influences' in row ? JSON.stringify(row.influences) : 'no influences key';
  };
  const w = (pairs: Array<[string, number]>): string => JSON.stringify(pairs);

  // RG90 — the lattice, by hand: the cap and the floor form each move the vertex's weights as the definition says.
  const absent = lattice();
  const runs90: Array<[string, Built, string]> = [
    ['absent (4, cut)', absent, w([['w1', 0.4], ['w2', 0.4], ['w3', 0.1], ['w4', 0.1]])],
    ['cap 5', lattice({ maxInfluences: 5 }), w([['w1', 0.36364], ['w2', 0.36364], ['w3', 0.09091], ['w4', 0.09091], ['w5', 0.0909]])],
    ['cap none', lattice({ maxInfluences: null }), w([['w1', 0.33333], ['w2', 0.33333], ['w3', 0.08333], ['w4', 0.08333], ['w5', 0.08333], ['w6', 0.08335]])],
    ['cap 4, continuous', lattice({ floor: 'continuous' }), w([['w1', 0.42045], ['w2', 0.42045], ['w3', 0.07955], ['w4', 0.07955]])],
    ['cap 5, continuous', lattice({ maxInfluences: 5, floor: 'continuous' }), w([['w1', 0.39251], ['w2', 0.39251], ['w3', 0.07166], ['w4', 0.07166], ['w5', 0.07166]])],
    ['cap none, continuous', lattice({ maxInfluences: null, floor: 'continuous' }), w([['w1', 0.36992], ['w2', 0.36992], ['w3', 0.06504], ['w4', 0.06504], ['w5', 0.06504], ['w6', 0.06504]])],
  ];
  say(
    'RG90_A_DECLARED_CAP_AND_FLOOR_FORM_GIVE_THE_LATTICE_WEIGHTS_COMPUTED_BY_HAND_AND_ARE_ECHOED_IN_THE_ROW',
    runs90.every(([, b, want]) => at(b) === want) &&
      echo(absent) === 'no influences key' &&
      echo(runs90[5][1]) === '{"maxInfluences":null,"floor":"continuous"}' &&
      echo(runs90[1][1]) === '{"maxInfluences":5}' &&
      runs90.slice(1).every(([, b]) => texts(b) !== texts(absent)),
    runs90.map(([name, b]) => `${name}: ${at(b)}, row ${echo(b)}`).join('; '),
    'by hand from the raw 1, 1, 1/4 x 4: the cut at cap 4 keeps 1 : 1 : 1/4 : 1/4 = 0.4, 0.4, 0.1, 0.1; at cap 5 over 2.75, 1/2.75 = 0.363636 -> 0.36364 and 0.25/2.75 = 0.090909 -> 0.09091, the last 1 - 0.9091 = 0.0909; with no cap over 3, 0.33333 and 0.08333, the last 1 - 0.91665 = 0.08335. The continuous floor subtracts 0.03 from each capped share and normalises again: at cap 4 0.37 : 0.37 : 0.07 : 0.07 over 0.88 = 0.420455 and 0.079545; at cap 5 0.333636 and 0.060909 over 0.85 = 0.392513 and 0.071658; with no cap 0.303333 and 0.053333 over 0.82 = 0.369919 and 0.065041 — each rounded to 5 places with the remainder to the heaviest entry, the first of equals (roundShares), which here leaves each as rounded',
  );

  // RG91 — today's values declared are absence, byte for byte, but for the row's echo, in both modes.
  const strip = (t: string): string => t.replace(/,\n? *"influences": \{[^}]*\}/g, '');
  const pairs91: Array<[string, Built, Built]> = [
    ['lattice', lattice({ maxInfluences: 4, floor: 'cut' }), absent],
    ['contour', contour({ maxInfluences: 4, floor: 'cut' }), contour()],
  ];
  const same91 = pairs91.map(([k, d, a]) => ({ k, weights: JSON.stringify(cloth(d).weights) === JSON.stringify(cloth(a).weights), rest: strip(texts(d)) === texts(a), echoed: echo(d) === '{"maxInfluences":4,"floor":"cut"}' }));
  say(
    'RG91_A_CAP_OF_4_AND_THE_CUT_DECLARED_WRITE_THE_WEIGHTS_AND_FILES_OF_NO_DECLARATION_BUT_FOR_THE_ECHO',
    same91.every((x) => x.weights && x.rest && x.echoed) && texts(pairs91[0][1]) !== texts(absent),
    same91.map((x) => `${x.k}: weights ${x.weights ? 'identical' : 'DIFFERENT'}, every other byte ${x.rest ? 'identical' : 'DIFFERENT'}, row ${x.echoed ? 'echoes the declaration' : 'does NOT echo it'}`).join('; '),
    'absent, a mesh runs at DEFAULT_LIMITS itself (meshLimits), so a declaration of today\'s values moves no weight; the only byte that differs is the row\'s echo of what was declared, as with exponent 2 (RG66)',
  );

  // RG92 — the contour mode reads the declaration at every vertex: the definition under the declared limits, rounded as
  // that mode writes a mesh with the continuous floor.
  const decl92 = { maxInfluences: null, floor: 'continuous' } as const;
  const lim92 = meshLimits(decl92);
  const segs92 = SIX.map(([bone, a, b]) => ({ bone, a, b }));
  const cm = contourMesh('cloth', clothMask(), { threshold: ART_ALPHA, tolerance: 0, margin: 1, spacing: 4, regions: [] });
  const got92 = contour(decl92);
  let miss92 = 'the contour mesh was refused';
  if (!Array.isArray(cm)) {
    const got = cloth(got92).weights.map((v) => JSON.stringify(v.map((e) => [e.bone, e.weight])));
    const want = cm.vertices.map(([x, y]) => {
      const li = localInfluences([x + 6, y + 6], segs92, 1, [], lim92);
      return 'first' in li ? 'overlap' : JSON.stringify(roundShares(li.influences).map((e) => [e.bone, e.weight]));
    });
    miss92 = got.length !== want.length ? `${got.length} vertices written, ${want.length} traced` : `${got.filter((g, i) => g !== want[i]).length} of ${got.length} vertices off the definition`;
  }
  const most92 = Math.max(...cloth(got92).weights.map((v) => v.length));
  say(
    'RG92_THE_CONTOUR_MODE_WEIGHTS_EVERY_VERTEX_BY_THE_DECLARED_CAP_AND_FLOOR_FORM',
    miss92.startsWith('0 of ') && most92 > 4 && echo(got92) === JSON.stringify(decl92) && texts(got92) !== texts(contour()),
    `contour, no cap and the continuous floor: ${miss92}; the most bones on one vertex ${most92}; row ${echo(got92)}; planted (absent) against it: ${texts(got92) === texts(contour()) ? 'the SAME bytes' : 'different bytes'}`,
    'a contour mesh that ran at 4 and the cut while its config said otherwise would be the silent default the doctrine forbids; the definition is localInfluences at the declared limits (meshLimits: null is a count no vertex reaches) at each traced vertex (rig = part + 6), rounded by roundShares, since under the continuous floor a share may round to 0',
  );

  // RG93 — bone heat takes the same cap: with a cap of 1 every vertex is one bone at weight 1, in both modes.
  const heatL = (influences?: unknown): Built =>
    buildRig(rigCfg((c) => Object.assign((c.meshes as Record<string, Record<string, unknown>>).cloth, { rule: 'heat', ...(influences === undefined ? {} : { influences }) })), rigParts(), rigImages());
  const heatC = (influences?: unknown): Built =>
    buildRig(rigCfg((c) => ((c.meshes as Record<string, unknown>).cloth = { contour: { tolerance: 0, margin: 1, spacing: 4 }, r: 8, segments: ['hem'], rule: 'heat', ...(influences === undefined ? {} : { influences }) })), rigParts(), rigImages());
  const counts = (b: Built): string => {
    const ws = cloth(b).weights;
    return `${ws.filter((v) => v.length === 1 && v[0].weight === 1).length} of ${ws.length} at one bone, weight 1; the most bones ${Math.max(...ws.map((v) => v.length))}`;
  };
  const one93 = (b: Built): boolean => cloth(b).weights.every((v) => v.length === 1 && v[0].weight === 1);
  const runs93 = { 'lattice heat': [heatL({ maxInfluences: 1 }), heatL()], 'contour heat': [heatC({ maxInfluences: 1 }), heatC()], 'contour distance': [contour({ maxInfluences: 1 }), contour()] } as const;
  say(
    'RG93_A_CAP_OF_1_LEAVES_EVERY_VERTEX_ONE_BONE_UNDER_BONE_HEAT_AND_THE_CONTOUR_MODE',
    Object.values(runs93).every(([capped, free]) => one93(capped) && !one93(free)),
    Object.entries(runs93).map(([k, [capped, free]]) => `${k}: cap 1 -> ${counts(capped)}; planted (absent) -> ${counts(free)}`).join('; '),
    'by definition: the cap keeps the largest share alone, and one share normalised is 1 — the floor in either form leaves it whole (1 - 0.03 normalised is 1); bone heat ends in the same capAndFloor (src/heat.ts), so a cap the heat rule ignored would show as a vertex holding two bones',
  );

  // RG94 — a declared cut that keeps no bone is refused by name, in both modes and under both forms. By hand: k bones
  // on one identical segment, d = 1 from the vertex, give k equal raw weights, so every capped share is 1/k. With no
  // cap, 34 bones give 1/34 = 0.029412, below 0.03: the cut drops all, and the continuous floor leaves none above 0.
  // 33 bones give 1/33 = 0.030303: kept under both forms (the positive control), and so are 34 at the default cap
  // (1/4 each). nothingKeptProblem's comment is the arithmetic: the largest of k shares is at least 1/k.
  const many = (k: number): Array<[string, [number, number], [number, number]]> => Array.from({ length: k }, (_, i) => [`m${i}`, [15, 14], [16, 14]]);
  const pile = (k: number, mesh: Record<string, unknown>): Built | PartsError =>
    ((): Built | PartsError => {
      try {
        return buildRig(rigCfg((c) => {
          c.bones = [...(c.bones as unknown[]), ...many(k).map(([name]) => ({ name, parent: 'body', at: [20, 30] }))];
          (c.meshes as Record<string, unknown>).cloth = { r: 0, segments: many(k), ...mesh };
        }), rigParts(), rigImages());
      } catch (err) {
        if (err instanceof PartsError) return err;
        throw err;
      }
    })();
  const GRID8 = { grid: 8 };
  const CONTOUR = { contour: { tolerance: 0, margin: 1, spacing: 4 } };
  const shown = (b: Built | PartsError): string => (b instanceof PartsError ? b.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join('; ') : `builds, at most ${Math.max(...cloth(b).weights.map((v) => v.length))} bone(s) a vertex`);
  const refused94 = {
    'lattice, cut': pile(34, { ...GRID8, influences: { maxInfluences: null } }),
    'lattice, continuous': pile(34, { ...GRID8, influences: { maxInfluences: null, floor: 'continuous' } }),
    'contour, cut': pile(34, { ...CONTOUR, influences: { maxInfluences: null } }),
    'contour, continuous': pile(34, { ...CONTOUR, influences: { maxInfluences: 40, floor: 'continuous' } }),
  };
  const kept94 = {
    'lattice, 33, cut': pile(33, { ...GRID8, influences: { maxInfluences: null } }),
    'lattice, 33, continuous': pile(33, { ...GRID8, influences: { maxInfluences: null, floor: 'continuous' } }),
    'contour, 33, cut': pile(33, { ...CONTOUR, influences: { maxInfluences: null } }),
    'lattice, 34, absent': pile(34, GRID8),
  };
  const named94 = (b: Built | PartsError): boolean =>
    b instanceof PartsError &&
    b.problems.length === 1 &&
    b.problems[0].code === 'RIG_INFLUENCES_KEPT' &&
    b.problems[0].object === 'config.meshes.cloth.influences' &&
    /^vertex \d+ at rig \([\d.]+, [\d.]+\) and \d+ more keeps no bone: its 34 capped share\(s\) have the largest 0\.029412, and /.test(b.problems[0].detail) &&
    b.problems[0].detail.includes('a largest share above 0.03 is required');
  say(
    'RG94_A_DECLARED_CUT_THAT_KEEPS_NO_BONE_IS_REFUSED_BY_NAME_WITH_THE_VERTEX_AND_ITS_LARGEST_SHARE',
    Object.values(refused94).every(named94) && Object.values(kept94).every((b) => !(b instanceof PartsError)) && !(kept94['lattice, 34, absent'] instanceof PartsError) && Math.max(...cloth(kept94['lattice, 34, absent'] as Built).weights.map((v) => v.length)) === 4,
    `planted: ${Object.entries(refused94).map(([k, b]) => `${k}, 34 bones, no cap -> ${shown(b)}`).join(' | ')}; positive: ${Object.entries(kept94).map(([k, b]) => `${k} -> ${shown(b)}`).join(' | ')}`,
    'by hand: k equal raw weights normalise to 1/k each; 1/34 = 0.029412 is under the floor in both forms, 1/33 = 0.030303 is not, and the default cap keeps 4 at 0.25. A vertex with no bone has no weight to write — the rounding would crash on it — so the rule, the mesh, the first vertex, its largest share and what is required are named instead',
  );

  // RG202: the cap keeps the first two tied bones, and the cut includes a share equal to its floor.
  const tied = capAndFloor([['weak', 1], ['first', 4], ['second', 4], ['third', 4]], { maxInfluences: 2, minWeight: 0.5 });
  say(
    'RG202_CUT_KEEPS_TIES_IN_ORDER_AT_THE_FLOOR',
    JSON.stringify(tied) === JSON.stringify([{ bone: 'first', weight: 0.5 }, { bone: 'second', weight: 0.5 }]),
    JSON.stringify(tied),
    'the first two ties sum to 8, giving 4/8 each; the cut keeps both at the inclusive floor of 1/2',
  );

  // RG203: below-floor shares vanish in both forms, and an equal share vanishes under the continuous floor.
  const raw = [['below', 1], ['edge', 2], ['leader', 5]] as const;
  const limits = { maxInfluences: 3, minWeight: 0.25 };
  const cut = capAndFloor(raw, limits);
  const continuous = capAndFloor(raw, { ...limits, floor: 'continuous' });
  say(
    'RG203_BOTH_FLOORS_COMPACT_AND_RENORMALISE_SURVIVORS',
    JSON.stringify(cut) === JSON.stringify([{ bone: 'leader', weight: 5 / 7 }, { bone: 'edge', weight: 2 / 7 }]) &&
      JSON.stringify(continuous) === JSON.stringify([{ bone: 'leader', weight: 1 }]),
    `cut ${JSON.stringify(cut)}, continuous ${JSON.stringify(continuous)}`,
    'of the raw sum 8, the cut keeps 5 and 2 (sum 7); subtracting 2/8 leaves only 3/8, which renormalises to 1',
  );
}

/**
 * Issue #161: bone heat as an opt-in per-mesh rule (src/heat.ts). Every expected weight is fixtures/rig.ts's
 * strip, derived there by hand; the tolerance a control allows is the one the rule declares.
 */
export function runHeatRuleCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, codes, refusals }: Pick<RigSuiteDependencies, 'buildRig' | 'codes' | 'refusals'>,
): void {
  const texts = (cfg: CharacterConfig, images: Map<string, Raster> = rigImages()): string[] => {
    const built = buildRig(cfg, rigParts(), images);
    return [rigJsonText(built.rig), rigJsonText(built.motion), rigJsonText(built.meshReport)];
  };
  const files3 = ['rig.json', 'motion.json', 'mesh_report.json'];
  const sameAs = (x: string[], y: string[]): string => (x.every((t, i) => t === y[i]) ? 'byte-identical' : `${files3.filter((_, i) => x[i] !== y[i]).join(', ')} DIFFER`);
  const withRule = (c: Record<string, unknown>, rule: string): Record<string, unknown> => {
    const m = (c.meshes as Record<string, Record<string, unknown>>).cloth;
    m.rule = rule;
    return c;
  };
  const contourOf = (c: Record<string, unknown>): Record<string, unknown> => {
    const m = (c.meshes as Record<string, Record<string, unknown>>).cloth;
    delete m.grid;
    m.contour = { tolerance: 0, margin: 0, spacing: 4 };
    return c;
  };
  const autoOf = (c: Record<string, unknown>): Record<string, unknown> => {
    const m = (c.meshes as Record<string, Record<string, unknown>>).cloth;
    delete m.grid;
    m.auto = withPolicyMotion(syntheticPolicy(4));
    return c;
  };

  // RG67 — absent and "distance" are one rule: every byte of the three files, on the rig fixture and on the strip, in
  // the lattice and the contour mode. Planted: "heat" on the strip moves bytes.
  const pairs: Array<[string, () => Record<string, unknown>]> = [
    ['the rig fixture (lattice, the hem chain)', () => rigConfig()],
    ['the strip (lattice)', () => heatStripConfig()],
    ['the strip (contour, margin 0)', () => contourOf(heatStripConfig())],
  ];
  const absentVsDistance = pairs.map(([what, make]) => ({ what, verdict: sameAs(texts(parseConfig(make())), texts(parseConfig(withRule(make(), 'distance')))) }));
  const plantedHeat = sameAs(texts(parseConfig(heatStripConfig())), texts(parseConfig(withRule(heatStripConfig(), 'heat'))));
  say(
    'RG67_RULE_ABSENT_AND_RULE_DISTANCE_WRITE_THE_SAME_BYTES_AND_RULE_HEAT_DOES_NOT',
    absentVsDistance.every((o) => o.verdict === 'byte-identical') && plantedHeat.includes('rig.json') && plantedHeat.includes('mesh_report.json'),
    `${absentVsDistance.map((o) => `${o.what}: absent vs "distance" -> ${o.verdict}`).join('; ')}; planted, the strip under "heat" -> ${plantedHeat}`,
    'issue #161: the rule is a declaration an author turns on — absent, every build is byte-identical, and "distance" is what absent means, so declaring it moves nothing',
  );

  // RG68 — the strip's equilibrium is linear, so a vertex's weight is its column's fractional position (fixtures/rig.ts).
  const strip = buildRig(parseConfig(withRule(heatStripConfig(), 'heat')), rigParts(), rigImages());
  const cloth = strip.rig.skins.default.cloth.cloth as MeshAttachment;
  const at = HEAT_STRIP_EXPECT.at.map((e) => {
    let vi = -1;
    for (let i = 0; i < cloth.uvs.length / 2; i++) if (cloth.uvs[2 * i] === e.uv[0] && cloth.uvs[2 * i + 1] === e.uv[1]) vi = i;
    const got = vi < 0 ? [] : cloth.weights[vi].map((w) => [w.bone, w.weight]);
    return { uv: e.uv, got, ok: JSON.stringify(got) === JSON.stringify(e.weights) };
  });
  const row = strip.meshReport[0] as { heat?: { rule: string; tolerance: number; max_iterations: number; source_band: number; bones: Array<{ bone: string; sources: number; iterations: number }>; residual: number } };
  const echoed =
    row.heat !== undefined &&
    row.heat.rule === 'heat' &&
    row.heat.tolerance === HEAT_TOLERANCE &&
    row.heat.max_iterations === HEAT_MAX_ITERATIONS &&
    row.heat.source_band === HEAT_SOURCE_BAND &&
    row.heat.bones.map((b) => `${b.bone}:${b.sources}`).join() === `hem0:${HEAT_STRIP_EXPECT.sources},hem1:${HEAT_STRIP_EXPECT.sources}`;
  // The contour mode at margin 0 reads the same 16x8 silhouette: every vertex, wherever the outline and the spacing put
  // it, reads the column whose centre is nearest it (a vertex on a column edge, the one to its left), clamped to the art.
  const contour = buildRig(parseConfig(withRule(contourOf(heatStripConfig()), 'heat')), rigParts(), rigImages());
  const cm = contour.rig.skins.default.cloth.cloth as MeshAttachment;
  let worst = 0;
  for (let i = 0; i < cm.uvs.length / 2; i++) {
    const x = Math.round(cm.uvs[2 * i] * cm.width * 256) / 256;
    const col = Math.min(19, Math.max(4, Number.isInteger(x) ? x - 1 : Math.floor(x)));
    const hem1 = cm.weights[i].find((w) => w.bone === 'hem1')?.weight ?? 0;
    worst = Math.max(worst, Math.abs(hem1 - (col - 4) / 15));
  }
  // The written weight is rounded to 5 places (half a unit, 5e-6) after a solve stopped within HEAT_TOLERANCE.
  const allowed = 5e-6 + HEAT_TOLERANCE;
  say(
    'RG68_HEAT_ON_A_STRIP_BETWEEN_TWO_BONES_IS_EACH_VERTEXS_FRACTIONAL_POSITION_IN_THE_LATTICE_AND_THE_CONTOUR_MODE',
    at.every((o) => o.ok) && echoed && cm.weights.length > 0 && worst <= allowed,
    `lattice: ${at.map((o) => `uv ${o.uv.join(',')} -> ${JSON.stringify(o.got)}`).join('; ')}; row heat ${JSON.stringify(row.heat)}; contour (margin 0): ${cm.weights.length} vertices, largest |hem1 − (column − 4)/15| ${worst} (allowed ${allowed})`,
    'issue #161: a heat fixture whose answer is derivable by hand — a 1-D strip between two bone sources is linear, so the weight is the fractional position; the row echoes the rule, its tolerance, its iteration bound and the sources each bone held',
  );

  // RG69 — determinism is the rule's contract: two runs, identical bytes, in the lattice and in the automatic mode
  // (whose source weights come off the same field; the auto build under "distance" is the witness that heat reached it).
  const autoHeat = () => parseConfig(withRule(autoOf(heatStripConfig()), 'heat'));
  const lat1 = texts(parseConfig(withRule(heatStripConfig(), 'heat')));
  const lat2 = texts(parseConfig(withRule(heatStripConfig(), 'heat')));
  const auto1 = texts(autoHeat());
  const auto2 = texts(autoHeat());
  const autoDistance = texts(parseConfig(autoOf(heatStripConfig())));
  const autoRow = JSON.parse(auto1[2]) as Array<{ heat?: unknown }>;
  say(
    'RG69_TWO_HEAT_BUILDS_WRITE_THE_SAME_BYTES_IN_THE_LATTICE_AND_THE_AUTOMATIC_MODE',
    sameAs(lat1, lat2) === 'byte-identical' && sameAs(auto1, auto2) === 'byte-identical' && sameAs(auto1, autoDistance) !== 'byte-identical' && autoRow[0]?.heat !== undefined,
    `lattice twice -> ${sameAs(lat1, lat2)}; automatic twice -> ${sameAs(auto1, auto2)}; automatic under "heat" vs under the distance rule -> ${sameAs(auto1, autoDistance)}; the automatic row ${autoRow[0]?.heat === undefined ? 'lacks' : 'carries'} the heat row`,
    'issue #161: a fixed sweep order, a fixed tolerance and iteration bound and float64 arithmetic make the solve a function of its input; rig-c compares a second compile byte for byte (A18)',
  );

  // RG70 — a bound bone with no source pixel is refused by name, never weighted 0: a zero-length segment off the art.
  const offArt = (rule: string | null): Record<string, unknown> => {
    const c = heatStripConfig();
    const m = (c.meshes as Record<string, Record<string, unknown>>).cloth;
    (m.segments as unknown[]).push(['eye', [2, 2], [2, 2]]);
    if (rule !== null) m.rule = rule;
    return c;
  };
  const noSource = refusals(() => buildRig(parseConfig(offArt('heat')), rigParts(), rigImages()));
  const underDistance = refusals(() => buildRig(parseConfig(offArt(null)), rigParts(), rigImages()));
  const ns = noSource?.problems[0];
  say(
    'RG70_A_BOUND_BONE_WITH_NO_SOURCE_PIXEL_IS_REFUSED_BY_NAME_NOT_WEIGHTED_ZERO',
    noSource?.problems.length === 1 && ns?.code === 'RIG_HEAT_BONE_SOURCE' && ns.object === 'config.meshes.cloth' && ns.detail.includes('bone "eye"') && ns.detail.includes('(2, 2)->(2, 2)') && ns.detail.includes(`${HEAT_SOURCE_BAND} px`) && underDistance === null,
    `the strip plus ["eye", [2, 2], [2, 2]] under "heat" -> ${noSource === null ? 'no refusal' : noSource.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ')}; the same segments under the distance rule -> ${underDistance === null ? 'builds' : codes(underDistance)}`,
    'issue #161 (HQ): a bone named in segments is one the author said may pull the layer; weighting it 0 everywhere answers that silently, so the rule refuses it and names what a source pixel would need',
  );

  // RG71 — the other two refusals: an island no bone has a source in, and a solve that does not converge within its bound.
  const islands = heatStripConfig({ rule: 'heat', segments: [['hem0', [10.5, 10.5], [10.5, 17.5]], ['hem1', [11.5, 10.5], [11.5, 17.5]]] });
  const noIsland = refusals(() => buildRig(parseConfig(islands), islandParts(), islandImages()));
  const ni = noIsland?.problems[0];
  const segsOf = (c: Record<string, unknown>) => {
    const raw = (c.meshes as Record<string, { segments: Array<[string, [number, number], [number, number]]> }>).cloth.segments;
    return raw.map(([bone, a, b]) => ({ bone, a, b }));
  };
  const stripArt = latticeSilhouette({ width: 24, height: 16, data: Uint8Array.from({ length: 24 * 16 }, (_, i) => (i % 24 >= 4 && i % 24 < 20 && Math.floor(i / 24) >= 4 && Math.floor(i / 24) < 12 ? 1 : 0)) });
  const oneSweep = solveBoneHeat('config.meshes.cloth', stripArt, segsOf(heatStripConfig()), 6, 6, { tolerance: HEAT_TOLERANCE, maxIterations: 1 });
  const fullSolve = solveBoneHeat('config.meshes.cloth', stripArt, segsOf(heatStripConfig()), 6, 6);
  const cv = Array.isArray(oneSweep) ? oneSweep : [];
  say(
    'RG71_AN_ISLAND_WITH_NO_SOURCE_AND_A_SOLVE_PAST_ITS_BOUND_ARE_REFUSED_BY_NAME',
    noIsland?.problems.length === 1 &&
      ni?.code === 'RIG_HEAT_ISLAND_SOURCE' &&
      ni.detail.includes('island of 32 px at rig (22, 10)') &&
      cv.length === 2 &&
      cv.every((q) => q.code === 'RIG_HEAT_CONVERGED' && q.detail.includes('within 1 sweeps')) &&
      !Array.isArray(fullSolve),
    `the two-island cloth with both bones' segments in the left island -> ${noIsland === null ? 'no refusal' : noIsland.problems.map((q) => `${q.code}: ${q.detail}`).join(' | ')}; the strip solved with an iteration bound of 1 -> ${cv.map((q) => `${q.code}: ${q.detail}`).join(' | ') || 'no refusal'}; with the declared bound -> ${Array.isArray(fullSolve) ? 'refused' : 'solved'}`,
    'issue #161: with no fixed temperature an island has no answer, and a field stopped short of its tolerance is not the rule — both are refused rather than borrowed or written half-solved. By hand: islandImages clears unpadded columns 4..11, so the right island is padded columns 16..19 by rows 4..11, 32 px, its corner rig (16 + 6, 4 + 6)',
  );

  // RG95 — issue #303: the lattice's `stray` leaves a dust island out of the mesh and of heat's silhouette, and the
  // island refusal names that field when the island is dust (fixtures/rig.ts, the dust fixture, every figure by hand).
  type Row303 = { vertices: number; triangles: number; art_coverage: number; stray?: number; stray_cleared?: { islands: number; pixels: number; art_pixels: number }; heat?: unknown };
  const dust303 = (mesh: Record<string, unknown>, runs: Array<[number, number, number]>): { row: Row303 | null; err: PartsError | null } => {
    let row: Row303 | null = null;
    const err = refusals(() => {
      row = buildRig(parseConfig(heatStripConfig(mesh)), dustParts(runs), dustImages(runs)).meshReport[0] as unknown as Row303;
    });
    return { row, err };
  };
  const one303 = (e: PartsError | null, detail: string): boolean => e !== null && e.problems.length === 1 && e.problems[0].code === 'RIG_HEAT_ISLAND_SOURCE' && e.problems[0].object === 'config.meshes.cloth' && e.problems[0].detail === detail;
  const show303 = (o: { row: Row303 | null; err: PartsError | null }): string =>
    o.err !== null ? o.err.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ') : `v ${o.row?.vertices} t ${o.row?.triangles} cover ${o.row?.art_coverage} stray ${JSON.stringify(o.row?.stray ?? null)} cleared ${JSON.stringify(o.row?.stray_cleared ?? null)} heat ${o.row?.heat === undefined ? 'absent' : 'solved'}`;
  const DUST_HEAD = (px: number) => `the silhouette's 4-connected island of ${px} px at rig (63, 30) holds no bound bone's source pixel, so the heat equation has no fixed temperature there and no answer; `;
  const latticeOnDust = dust303({}, [[53, 20, 1]]);
  const latticeStrayed = dust303({ stray: 1 }, [[53, 20, 1]]);
  const heatOnDust = dust303({ rule: 'heat' }, [[53, 20, 1]]);
  const heatStrayed = dust303({ rule: 'heat', stray: 1 }, [[53, 20, 1]]);
  const oneAbove = dust303({ rule: 'heat', stray: 1 }, [[53, 20, 2]]);
  const realPiece = dust303({ rule: 'heat' }, [[53, 20, 3]]);
  say(
    'RG95_A_LATTICE_STRAY_LEAVES_A_DUST_ISLAND_OUT_AND_THE_HEAT_REFUSAL_NAMES_IT_ONLY_WHERE_THE_ISLAND_IS_DUST',
    latticeOnDust.row?.vertices === 58 &&
      latticeOnDust.row.triangles === 86 &&
      latticeOnDust.row.stray === undefined &&
      latticeOnDust.row.stray_cleared === undefined &&
      latticeStrayed.row?.vertices === 56 &&
      latticeStrayed.row.triangles === 84 &&
      latticeStrayed.row.art_coverage === 0.9995 &&
      latticeStrayed.row.stray === 1 &&
      JSON.stringify(latticeStrayed.row.stray_cleared) === '{"islands":1,"pixels":1,"art_pixels":2001}' &&
      one303(heatOnDust.err, `${DUST_HEAD(1)}the island is dust — at most 4 px and at most 0.1 % of the part's 2001 art px, mesh-draft's dust line — which no bone is meant to sit on: declare config.meshes.cloth.stray at 1 or more (it is absent), which leaves an island that small out of the mesh and the silhouette heat solves over`) &&
      heatStrayed.err === null &&
      heatStrayed.row?.vertices === 56 &&
      heatStrayed.row.heat !== undefined &&
      one303(oneAbove.err, `${DUST_HEAD(2)}the island is dust — at most 4 px and at most 0.1 % of the part's 2002 art px, mesh-draft's dust line — which no bone is meant to sit on: declare config.meshes.cloth.stray at 2 or more (it is 1), which leaves an island that small out of the mesh and the silhouette heat solves over`) &&
      one303(realPiece.err, `${DUST_HEAD(3)}under rule "heat" every island needs a segment within ${HEAT_SOURCE_BAND} px of one of its pixel centres — nothing is borrowed from the nearest island`),
    `a 1-px run beside the 2000-px block, lattice: ${show303(latticeOnDust)}; with stray 1: ${show303(latticeStrayed)}; under "heat": ${show303(heatOnDust)}; under "heat" with stray 1: ${show303(heatStrayed)}; planted, a 2-px run under "heat" with stray 1 (one pixel above the figure): ${show303(oneAbove)}; planted, a 3-px run under "heat" (not dust: 3 > 0.1 % of 2003): ${show303(realPiece)}`,
    'issue #303: an island of antialiasing dust is refused under heat asking for a bone nobody would place on it; the lattice gains the contour mode\'s stray, the refusal names it — field, figure and the declared value — only where the island is dust by mesh-draft\'s line, and a real piece keeps the segment remedy. By hand (fixtures/rig.ts): 58/86 with the dust cell, 56/84 without; cover 2000/2001 = 0.9995',
  );

  // RG96 — issue #303: absent, no byte moves; a stray that leaves nothing out moves no byte of rig.json or motion.json
  // and only echoes itself in the row. Planted: a stray that leaves the dust out moves rig.json.
  const rigTexts303 = (mesh: Record<string, unknown>, parts: () => ReturnType<typeof rigParts>, images: Map<string, Raster>): string[] => {
    const b = buildRig(parseConfig(heatStripConfig(mesh)), parts(), images);
    return [rigJsonText(b.rig), rigJsonText(b.motion), rigJsonText(b.meshReport)];
  };
  const oneIsland = rigTexts303({}, rigParts, rigImages());
  const oneIslandStray = rigTexts303({ stray: 4 }, rigParts, rigImages());
  const dustAbsent = rigTexts303({}, () => dustParts([[53, 20, 1]]), dustImages([[53, 20, 1]]));
  const dustZero = rigTexts303({ stray: 0 }, () => dustParts([[53, 20, 1]]), dustImages([[53, 20, 1]]));
  const dustOne = rigTexts303({ stray: 1 }, () => dustParts([[53, 20, 1]]), dustImages([[53, 20, 1]]));
  const echoOnly = (a: string, b: string): boolean => {
    const x = JSON.parse(a) as Array<Record<string, unknown>>;
    const y = JSON.parse(b) as Array<Record<string, unknown>>;
    const { stray, stray_cleared, ...rest } = y[0];
    return JSON.stringify([rest]) === JSON.stringify(x) && typeof stray === 'number' && (stray_cleared as { islands: number }).islands === 0;
  };
  say(
    'RG96_A_STRAY_THAT_LEAVES_NOTHING_OUT_MOVES_NO_BYTE_OF_THE_RIG_AND_ONE_THAT_LEAVES_DUST_OUT_DOES',
    sameAs(oneIsland.slice(0, 2), oneIslandStray.slice(0, 2)) === 'byte-identical' &&
      echoOnly(oneIsland[2], oneIslandStray[2]) &&
      sameAs(dustAbsent.slice(0, 2), dustZero.slice(0, 2)) === 'byte-identical' &&
      echoOnly(dustAbsent[2], dustZero[2]) &&
      dustAbsent[0] !== dustOne[0],
    `the strip (one island), stray 4 vs absent -> rig.json, motion.json ${sameAs(oneIsland.slice(0, 2), oneIslandStray.slice(0, 2))}, the row ${echoOnly(oneIsland[2], oneIslandStray[2]) ? 'differs by the echo only' : 'DIFFERS beyond the echo'}; the dust fixture, stray 0 vs absent -> ${sameAs(dustAbsent.slice(0, 2), dustZero.slice(0, 2))}, the row ${echoOnly(dustAbsent[2], dustZero[2]) ? 'differs by the echo only' : 'DIFFERS beyond the echo'}; planted, stray 1 vs absent -> rig.json ${dustAbsent[0] === dustOne[0] ? 'IDENTICAL' : 'moves'}`,
    'issue #303: absent, the lattice is the one it always was; a declaration that leaves no island out changes no vertex, and the examples\' expected/ bytes (the chain suite) hold the absent case on real parts',
  );

  // RG97 — issue #303: the rule is chosen per mesh, so a bone with no source names the remedy that exists without moving
  // a bone or dropping it — this part keeps the distance rule — and that remedy, taken, builds.
  const offArtMesh = (rule: string | null): Record<string, unknown> => offArt(rule);
  const bs = refusals(() => buildRig(parseConfig(offArtMesh('heat')), rigParts(), rigImages()));
  const keptDistance = refusals(() => buildRig(parseConfig(offArtMesh('distance')), rigParts(), rigImages()));
  const BS_DETAIL = `bone "eye" — its segment (2, 2)->(2, 2) (rig px) reaches no pixel of the silhouette, so it holds no source pixel; under rule "heat" every bound bone needs at least one: a silhouette pixel (128 px) whose centre lies within ${HEAT_SOURCE_BAND} px of the segment and nearer it than any other bound bone's. A bone with no source is not weighted 0 — move its segment onto the art, take the bone out of segments, or keep this part on the distance rule (rule "distance", or no rule, on this mesh: the rule is chosen per mesh)`;
  say(
    'RG97_A_BONE_WITH_NO_SOURCE_NAMES_THE_DISTANCE_RULE_FOR_THIS_PART_AND_THAT_REMEDY_BUILDS',
    bs !== null && bs.problems.length === 1 && bs.problems[0].code === 'RIG_HEAT_BONE_SOURCE' && bs.problems[0].object === 'config.meshes.cloth' && bs.problems[0].detail === BS_DETAIL && keptDistance === null && underDistance === null,
    `the strip plus ["eye", [2, 2], [2, 2]] under "heat" -> ${bs === null ? 'no refusal' : bs.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ')}; the remedy taken, rule "distance" -> ${keptDistance === null ? 'builds' : codes(keptDistance)}; no rule -> ${underDistance === null ? 'builds' : codes(underDistance)}`,
    'issue #303: a torso bone that anchors a neck lies below the neck\'s art by construction; moving it moves a bone another part placed, and dropping it drops the anchor the author meant, so the refusal also names the remedy the per-mesh rule gives — this part keeps the distance rule',
  );

  // RG98 — issue #303: the lattice's stray rule on islands counted by hand: every island at or under the figure is left
  // out but one as large as the largest, and an island above the figure stays (the lattice bridges it).
  const mask303 = (w: number, on: number[]): { width: number; height: number; data: Uint8Array } => {
    const data = new Uint8Array(w * 4);
    for (const i of on) data[i] = 1;
    return { width: w, height: 4, data };
  };
  // A 10x4 mask, four 4-connected islands: 5 px (row 0, x 0..4), 2 px (row 2, x 0..1), 2 px (row 2, x 5..6) and 3 px
  // (row 2, x 9, and row 3, x 8..9).
  const mixed = mask303(10, [0, 1, 2, 3, 4, 20, 21, 25, 26, 29, 38, 39]);
  const m3 = latticeStray(mixed, 2);
  const tied = latticeStray(mask303(10, [0, 1, 20, 21]), 2);
  const none = latticeStray(mixed, 1);
  const kept = (r: ReturnType<typeof latticeStray>): string => [...r.art.data].map((v, i) => (v === 1 ? i : -1)).filter((i) => i >= 0).join(',');
  say(
    'RG98_THE_LATTICE_STRAY_LEAVES_OUT_EVERY_ISLAND_AT_OR_UNDER_THE_FIGURE_BUT_ONE_AS_LARGE_AS_THE_LARGEST',
    m3.islands === 2 && m3.pixels === 4 && m3.artPixels === 12 && m3.largest === 5 && kept(m3) === '0,1,2,3,4,29,38,39' && tied.islands === 0 && kept(tied) === '0,1,20,21' && none.islands === 0 && none.art === mixed,
    `islands 5, 2, 2, 3 at stray 2 -> left out ${m3.islands} island(s), ${m3.pixels} px of ${m3.artPixels}, kept pixels ${kept(m3)}; two 2-px islands at stray 2 (a tie for the largest) -> left out ${tied.islands}, kept ${kept(tied)}; stray 1 on the first -> left out ${none.islands}, art ${none.art === mixed ? 'the same object' : 'A COPY'}`,
    'issue #303: the contour mode\'s meaning on the lattice — the largest island in art px that may be left out — over the same 4-connected islands; the largest is never left out, and a tie for it leaves both, since keeping one of two equal pieces is a choice the declaration does not make; with nothing left out the art is the input itself, so nothing downstream moves',
  );
}
