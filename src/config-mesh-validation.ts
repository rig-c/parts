import { FLOOR_FORMS, type FloorForm } from './weights.ts';
import { type Json, type Check, show } from './config-check.ts';
import { type WeightRule, WEIGHT_RULES } from './config-model.ts';
import { explicitBoneNames } from './config-binding.ts';
import { isDoorKey } from './config-constraints.ts';
import { checkGather } from './config-coverage.ts';
import { checkLatticeStray } from './config-mesh.ts';
import type { ObjectReaders } from './config-object-readers.ts';
import { type MeshShapeReaders, checkContour, checkAuto } from './config-mesh-shape.ts';

export interface MeshReaders extends ObjectReaders<
  'mesh' | 'fixedAbove' | 'vertexWeight' | 'explicit' | 'island' | 'influence' | 'stimulus' | 'influenceLimit' | 'rib'
> {
  shape: MeshShapeReaders;
  foreignInfluenceFields: readonly string[];
}

export function checkMeshes(readers: MeshReaders, c: Check, v: Json, bones: Set<string>, chains: Map<string, number>, stops: Json): void {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    c.fail('CONFIG_FIELD_TYPE', 'config.meshes', `is ${show(v)}; an object of part name -> mesh is required`);
    return;
  }
  for (const [part, spec] of Object.entries(v as Record<string, Json>)) {
    const at = `config.meshes.${part}`;
    // The known keys keep their old order (grid, r, segments) with contour after them, and `r` and `segments` are
    // required in the place and words the object check uses, so a lattice mesh's refusals read as they did.
    const m = readers.mesh(c, at, spec);
    if (m === null) continue;
    checkGather(c, at, m);
    if ('fixed_above' in m) {
      const path = `${at}.fixed_above`;
      const hold = readers.fixedAbove(c, path, m.fixed_above);
      if ('auto' in m || 'explicit' in m || m.rule === 'heat') {
        c.fail('CONFIG_FIELD_TYPE', path, 'requires a distance lattice, distance contour, or influence mesh');
      }
      if (hold !== null) {
        if ('row' in hold) c.number(`${path}.row`, hold.row);
        if ('bones' in hold && c.array(`${path}.bones`, hold.bones, true)) {
          const segments = Array.isArray(m.segments) ? m.segments : [];
          for (const bone of hold.bones as Json[]) {
            if (typeof bone !== 'string' || !bones.has(bone) || !segments.some((segment) => segment === bone || (Array.isArray(segment) && segment[0] === bone))) {
              c.fail('CONFIG_NAME_RESOLVES', `${path}.bones`, `names ${show(bone)}, which must be a fixed bone in this mesh's segments`);
            }
          }
        }
      }
    }
    if ('explicit' in m) {
      checkExplicit(readers, c, at, m, explicitBoneNames(bones, chains, stops), part);
      continue;
    }
    // issue #378: the influence mode weights by rig-c's own pull, so `r` (the distance rule's softening) is not one of its
    // fields — it is refused there below, and required in every other mode as it always was.
    for (const key of 'influence' in m ? ['segments'] : ['r', 'segments']) if (!(key in m)) c.fail('CONFIG_FIELD_PRESENT', `${at}.${key}`, 'is absent and required');
    const modes = ['grid', 'contour', 'auto', 'influence'].filter((k) => k in m);
    if (modes.length === 2 && !modes.includes('auto') && !modes.includes('influence')) {
      c.fail('CONFIG_MESH_MODE', at, 'has both grid (the lattice) and contour; exactly one is required — a mesh is one or the other');
    } else if (modes.length > 1) {
      c.fail('CONFIG_MESH_MODE', at, `has ${modes.join(' and ')}; exactly one of grid (the lattice), contour (the outline mode), auto (the automatic mode) and influence (rig-c's segments lattice and pull) is required — a mesh is one of them`);
    } else if (modes.length === 0) {
      c.fail('CONFIG_MESH_MODE', at, 'has neither grid (the lattice cell size, px) nor contour (the outline mode) nor auto (the automatic mode) nor influence (rig-c\'s segments lattice and pull); exactly one is required');
    }
    if ('influence' in m) checkInfluence(readers, c, at, m);
    if ('grid' in m) c.int(`${at}.grid`, m.grid, 1);
    if ('contour' in m) checkContour(readers.shape, c, `${at}.contour`, m.contour, bones);
    if ('auto' in m) checkAuto(readers.shape, c, `${at}.auto`, m.auto, bones);
    if ('r' in m) c.number(`${at}.r`, m.r, 'non-negative');
    // issue #161: the distance rule's exponent, in every mode; absent is 2 (src/weights.ts), nothing is filled in here.
    if ('exponent' in m) c.number(`${at}.exponent`, m.exponent, 'positive');
    if ('rule' in m && !WEIGHT_RULES.includes(m.rule as WeightRule)) {
      c.fail('CONFIG_FIELD_TYPE', `${at}.rule`, `is ${show(m.rule)}; "distance" (the distance rule, what an absent rule means) or "heat" (bone heat over the part's silhouette) is required`);
    }
    // issue #161: the exponent is the distance rule's; bone heat has none, so declaring both is refused rather than ignored.
    if ('exponent' in m && m.rule === 'heat') {
      c.fail('CONFIG_FIELD_TYPE', `${at}.exponent`, `is ${show(m.exponent)} on a mesh that declares rule "heat"; the exponent belongs to the distance rule (w = 1/(d + r)^exponent) and bone heat reads none — remove exponent, or declare rule "distance"`);
    }
    if ('segments' in m && c.array(`${at}.segments`, m.segments, true)) {
      (m.segments as Json[]).forEach((s, i) => {
        const sp = `${at}.segments[${i}]`;
        if (typeof s === 'string') {
          if (!chains.has(s) && !bones.has(s)) c.fail('CONFIG_NAME_RESOLVES', sp, `names "${s}", which is neither a chain nor a bone`);
          return;
        }
        if (!(Array.isArray(s) && s.length === 3 && typeof s[0] === 'string')) {
          c.fail('CONFIG_FIELD_TYPE', sp, `is ${show(s)}; a chain name, a bone name, or [bone, [x, y], [x, y]] is required`);
          return;
        }
        if (!bones.has(s[0] as string)) c.fail('CONFIG_NAME_RESOLVES', `${sp}[0]`, `names "${String(s[0])}", which is not a bone`);
        c.point(`${sp}[1]`, s[1]);
        c.point(`${sp}[2]`, s[2]);
      });
    }
    if ('ribs' in m) checkRibs(readers, c, `${at}.ribs`, m, chains);
    if ('influences' in m) checkMeshInfluences(readers, c, `${at}.influences`, m);
    if ('stray' in m) checkLatticeStray(c, `${at}.stray`, m);
    if ('auto' in m && typeof m.auto === 'object' && m.auto !== null && !Array.isArray(m.auto) && 'stimulus' in m.auto) {
      checkStimulus(readers, c, `${at}.auto.stimulus`, (m.auto as Record<string, Json>).stimulus, m, chains);
    }
  }
}

/** Checks one explicit mesh payload (`uvs`, `triangles`, `hull`, `weights`), either on `explicit` or on `explicit.islands[i]`. */
function checkExplicitPayload(readers: MeshReaders, c: Check, where: string, o: Record<string, Json>, m: Record<string, Json>, bones: Set<string>): void {
  const uvs = Array.isArray(o.uvs) ? o.uvs : [];
  if ('uvs' in o && c.array(`${where}.uvs`, o.uvs, true)) {
    uvs.forEach((v, i) => c.number(`${where}.uvs[${i}]`, v));
    if (uvs.length % 2 !== 0) c.fail('CONFIG_EXPLICIT_SHAPE', `${where}.uvs`, `has ${uvs.length} numbers; x/y pairs are required`);
  }
  if ('triangles' in o && c.array(`${where}.triangles`, o.triangles, true)) {
    o.triangles.forEach((v, i) => {
      if (c.int(`${where}.triangles[${i}]`, v, 0) && v >= uvs.length / 2) c.fail('CONFIG_EXPLICIT_SHAPE', `${where}.triangles[${i}]`, `is ${v}; the payload has ${uvs.length / 2} vertices`);
    });
    if (o.triangles.length % 3 !== 0) c.fail('CONFIG_EXPLICIT_SHAPE', `${where}.triangles`, `has ${o.triangles.length} indices; triples are required`);
  }
  if ('hull' in o && c.int(`${where}.hull`, o.hull, 1) && o.hull > uvs.length / 2) c.fail('CONFIG_EXPLICIT_SHAPE', `${where}.hull`, `is ${o.hull}; the payload has ${uvs.length / 2} vertices`);
  if ('weights' in o && c.array(`${where}.weights`, o.weights, true)) {
    if (o.weights.length !== uvs.length / 2) c.fail('CONFIG_EXPLICIT_SHAPE', `${where}.weights`, `has ${o.weights.length} rows for ${uvs.length / 2} vertices; one row per vertex is required`);
    o.weights.forEach((row, i) => {
      const atRow = `${where}.weights[${i}]`;
      if (!c.array(atRow, row, true)) return;
      row.forEach((v, j) => {
        const atWeight = `${atRow}[${j}]`, w = readers.vertexWeight(c, atWeight, v);
        if (w === null) return;
        if ('bone' in w && c.string(`${atWeight}.bone`, w.bone)) {
          if (!bones.has(w.bone)) c.fail('CONFIG_NAME_RESOLVES', `${atWeight}.bone`, `names "${w.bone}", which is not a bone`);
          else if (Array.isArray(m.segments) && !m.segments.includes(w.bone)) c.fail('CONFIG_NAME_RESOLVES', `${atWeight}.bone`, `names "${w.bone}", which this explicit mesh's segments do not declare`);
        }
        for (const k of ['x', 'y', 'weight']) if (k in w) c.number(`${atWeight}.${k}`, w[k]);
      });
    });
  }
}

/** The loader checks the payload's shape and names; rig-c's mandatory gate owns mesh validity. */
function checkExplicit(readers: MeshReaders, c: Check, at: string, m: Record<string, Json>, bones: Set<string>, part: string): void {
  for (const k of ['grid', 'r', 'contour', 'auto', 'exponent', 'rule', 'ribs', 'influences', 'stray', 'influence']) {
    if (k in m) c.fail('CONFIG_EXPLICIT_MODE', `${at}.${k}`, 'is declared beside explicit, which transfers an accepted payload without generation; remove the generator field');
  }
  if (!('segments' in m)) c.fail('CONFIG_FIELD_PRESENT', `${at}.segments`, 'is absent and required: direct bone names, first the slot bone');
  else if (c.array(`${at}.segments`, m.segments, true)) m.segments.forEach((bone, i) => {
    if (c.string(`${at}.segments[${i}]`, bone) && !bones.has(bone)) c.fail('CONFIG_NAME_RESOLVES', `${at}.segments[${i}]`, `names "${bone}", which is not a bone; explicit segments name bones directly, not chains`);
  });
  const where = `${at}.explicit`;
  const o = readers.explicit(c, where, m.explicit);
  if (o === null) return;
  for (const k of ['image_sha256', 'region_sha256']) if (k in o && !(typeof o[k] === 'string' && /^[0-9a-f]{64}$/.test(o[k] as string))) {
    c.fail('CONFIG_EXPLICIT_HASH', `${where}.${k}`, 'requires exactly 64 lowercase hexadecimal SHA-256 digits; derive it from the accepted part image and region');
  }
  const singleKeys = ['uvs', 'triangles', 'hull', 'weights'].filter((k) => k in o);
  if ('islands' in o) {
    for (const k of singleKeys) {
      c.fail('CONFIG_EXPLICIT_ISLANDS', `${where}.${k}`, 'is declared beside islands; state either a single-slot payload (uvs, triangles, hull, weights) or islands, not both');
    }
    if (!Array.isArray(o.islands)) {
      c.fail('CONFIG_FIELD_TYPE', `${where}.islands`, `is ${show(o.islands)}; an array of at least 2 island payloads is required`);
      return;
    }
    if (o.islands.length < 2) {
      c.fail('CONFIG_EXPLICIT_ISLANDS', `${where}.islands`, `has ${o.islands.length} entry; at least 2 islands ("${part}", "${part}__island2", ...) are required — use uvs, triangles, hull, weights directly for a single-slot part`);
    }
    o.islands.forEach((entry, i) => {
      const atIsl = `${where}.islands[${i}]`;
      const isl = readers.island(c, atIsl, entry);
      if (isl === null) return;
      const expectedSlot = i === 0 ? part : `${part}__island${i + 1}`;
      if ('slot' in isl && c.string(`${atIsl}.slot`, isl.slot) && isl.slot !== expectedSlot) {
        c.fail('CONFIG_EXPLICIT_ISLAND_SLOT', `${atIsl}.slot`, `is "${isl.slot}"; island ${i + 1} of "${part}" must be named "${expectedSlot}"`);
      }
      if ('bone' in isl && c.string(`${atIsl}.bone`, isl.bone)) {
        if (!bones.has(isl.bone)) c.fail('CONFIG_NAME_RESOLVES', `${atIsl}.bone`, `names "${isl.bone}", which is not a bone`);
        else if (Array.isArray(m.segments) && !m.segments.includes(isl.bone)) c.fail('CONFIG_NAME_RESOLVES', `${atIsl}.bone`, `names "${isl.bone}", which this explicit mesh's segments do not declare`);
      }
      if ('before' in isl) {
        if (i === 0) c.fail('CONFIG_EXPLICIT_ISLANDS', `${atIsl}.before`, `is declared on island 1 ("${part}"), which takes its draw position from assemble.plan; only "${part}__island2" and later may declare before`);
        else c.string(`${atIsl}.before`, isl.before);
      }
      checkExplicitPayload(readers, c, atIsl, isl, m, bones);
    });
    return;
  }
  for (const k of ['uvs', 'triangles', 'hull', 'weights']) if (!(k in o)) c.fail('CONFIG_FIELD_PRESENT', `${where}.${k}`, 'is absent and required');
  checkExplicitPayload(readers, c, where, o, m, bones);
}

/**
 * `meshes.<part>.influence` (issue #378): rig-c's `segments` lattice over the part (`cell`, px) and its `influence`
 * pull (`radius` px, `across`, `max`, `shape`, AUTHORING §3.4.7 in rig-c), every field required and none defaulted.
 * A field of the distance rule or of another mode beside it is refused by name (`CONFIG_INFLUENCE_MODE`) rather
 * than read by nothing. Whether `radius` reaches the part's farthest vertex is the rig stage's to measure, against
 * the lattice it builds (`RIG_INFLUENCE_REACH`, `src/rig.ts`).
 */
function checkInfluence(readers: MeshReaders, c: Check, at: string, m: Record<string, Json>): void {
  for (const k of readers.foreignInfluenceFields) {
    if (k in m) c.fail('CONFIG_INFLUENCE_MODE', `${at}.${k}`, `is ${show(m[k])} on an influence mesh; it pulls each vertex by rig-c's influence (radius, across, max, shape), which reads no ${k} — remove ${k}`);
  }
  const o = readers.influence(c, `${at}.influence`, m.influence);
  if (o === null) return;
  // Issue #615: one spelling — true smooths the held fork, absent leaves the shares as pulled; false would be a second
  // spelling of absent, and a mesh_report row that echoes it would differ from the one written before the field existed.
  if ('hold_tip' in o && o.hold_tip !== true) c.fail('CONFIG_FIELD_TYPE', `${at}.influence.hold_tip`, `is ${show(o.hold_tip)}; true (the pulled shares smoothed across the held fork, capped at max) is required — remove hold_tip to keep the shares as rig-c pulls them`);
  if ('cell' in o) c.int(`${at}.influence.cell`, o.cell, 1);
  if ('radius' in o) c.number(`${at}.influence.radius`, o.radius, 'positive');
  if ('across' in o && typeof o.across !== 'boolean') c.fail('CONFIG_FIELD_TYPE', `${at}.influence.across`, `is ${show(o.across)}; true (every link within radius pulls, across the segments entries) or false (only the links of the entry nearest the vertex) is required`);
  if ('max' in o) c.int(`${at}.influence.max`, o.max, 1);
  if ('shape' in o && o.shape !== 'linear' && o.shape !== 'smooth') c.fail('CONFIG_FIELD_TYPE', `${at}.influence.shape`, `is ${show(o.shape)}; "linear" (1 - x) or "smooth" (1 - x²(3 - 2x)) is required`);
}

/**
 * `meshes.<part>.auto.stimulus` (issue #196): a declared bend, `{ chain,
 * degrees }` or a non-empty list of them, for a part no idle key deforms (a
 * part only a physics constraint moves). Each `chain` must be one this mesh's
 * `segments` name — the bend is measured on the bones the part is weighted to
 * — and named once; `degrees` a number above 0, the rotation each link of the
 * chain takes about its joint, both signs measured (`src/automotion.ts`).
 * Nothing is defaulted: absent, no stimulus is declared and the stage is the
 * one it was before the field existed.
 */
function checkStimulus(readers: MeshReaders, c: Check, at: string, v: Json, m: Record<string, Json>, chains: Map<string, number>): void {
  const list = Array.isArray(v) ? v : [v];
  if (Array.isArray(v) && v.length === 0) {
    c.fail('CONFIG_FIELD_TYPE', at, 'is []; { chain, degrees } or a non-empty list of them is required — remove stimulus to declare none');
    return;
  }
  const named = new Set((Array.isArray(m.segments) ? m.segments : []).filter((s): s is string => typeof s === 'string' && chains.has(s)));
  const seen = new Set<string>();
  list.forEach((e, i) => {
    const eat = Array.isArray(v) ? `${at}[${i}]` : at;
    const o = readers.stimulus(c, eat, e);
    if (o === null) return;
    if ('chain' in o) {
      if (typeof o.chain !== 'string') {
        c.fail('CONFIG_FIELD_TYPE', `${eat}.chain`, `is ${show(o.chain)}; the name of a chain this mesh's segments name is required`);
      } else if (!named.has(o.chain)) {
        c.fail(
          'CONFIG_NAME_RESOLVES',
          `${eat}.chain`,
          `names "${o.chain}", which ${chains.has(o.chain) ? "is a chain this mesh's segments do not name" : 'is not a chain config.bones declares'}; a chain among this mesh's segments is required${named.size > 0 ? ` (${[...named].join(', ')})` : ' (it names none)'} — a bend of bones the part is not weighted to moves none of it`,
        );
      } else if (seen.has(o.chain)) {
        c.fail('CONFIG_FIELD_TYPE', `${eat}.chain`, `names "${o.chain}" a second time; each chain is bent once, by its one declared degrees`);
      } else seen.add(o.chain);
    }
    if ('degrees' in o) c.number(`${eat}.degrees`, o.degrees, 'positive');
  });
}

/**
 * `meshes.<part>.influences` (issue #284): the lattice and contour modes' cut, the author's per mesh —
 * `maxInfluences`, a whole number 1 or more or `null` (no cap), and `floor`, `"cut"` or `"continuous"` (`FloorForm`,
 * `src/weights.ts`). Either may be absent (4, and the cut); an object naming neither is refused, since it would
 * declare nothing. The automatic mode states its cap and floor in `auto.influences`, which rig-c's reduction is
 * handed, so this field beside `auto` is refused by name (`CONFIG_INFLUENCES_MODE`) rather than read by nothing.
 */
function checkMeshInfluences(readers: MeshReaders, c: Check, at: string, m: Record<string, Json>): void {
  if ('auto' in m) {
    c.fail('CONFIG_INFLUENCES_MODE', at, `is ${show(m.influences)} on an automatic mesh (auto); the automatic mode states its cap and floor in auto.influences (maxInfluences, minWeight), which rig-c's reduction is handed — declare them there, or remove influences`);
    return;
  }
  const l = readers.influenceLimit(c, at, m.influences);
  if (l === null) return;
  if (!('maxInfluences' in l) && !('floor' in l)) c.fail('CONFIG_FIELD_TYPE', at, `is ${show(m.influences)}, which names neither maxInfluences nor floor; remove influences to keep the cap of 4 and the cut at 0.03`);
  if ('maxInfluences' in l && l.maxInfluences !== null && !(typeof l.maxInfluences === 'number' && Number.isInteger(l.maxInfluences) && l.maxInfluences >= 1)) {
    c.fail('CONFIG_FIELD_TYPE', `${at}.maxInfluences`, `is ${show(l.maxInfluences)}; an integer at or above 1, or null (no cap: every bone the mesh's segments name), is required`);
  }
  if ('floor' in l && !FLOOR_FORMS.includes(l.floor as FloorForm)) {
    c.fail('CONFIG_FIELD_TYPE', `${at}.floor`, `is ${show(l.floor)}; "cut" (shares under 0.03 dropped, what an absent floor means) or "continuous" (0.03 subtracted from every share, those at or below 0 dropped) is required`);
  }
}

/**
 * `meshes.<part>.ribs` (issue #188): an object of chain name → `{ stations }`.
 * Each key must be a chain this mesh's `segments` name (a rib is placed along
 * a chain the mesh is weighted to), `stations` a whole number, 0 or more, and
 * the mesh one of the two modes that place vertices where declared; a lattice
 * that declares ribs is refused (`CONFIG_RIBS_MODE`), and so is an object that
 * names no chain, which would place nothing. Where a rib falls is decided at
 * the rig stage, against the part's art (`src/contour.ts`, `placeRibs`).
 */
function checkRibs(readers: MeshReaders, c: Check, at: string, m: Record<string, Json>, chains: Map<string, number>): void {
  if ('grid' in m) {
    c.fail('CONFIG_RIBS_MODE', at, "is declared on a lattice mesh (grid); ribs are placed by the contour and auto modes, whose vertices go where they are declared — a lattice's vertices are its grid's corners, which no row can move; declare contour or auto, or remove ribs");
  }
  const v = m.ribs;
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    c.fail('CONFIG_FIELD_TYPE', at, `is ${show(v)}; an object of chain name -> { stations } is required`);
    return;
  }
  const named = new Set((Array.isArray(m.segments) ? m.segments : []).filter((s): s is string => typeof s === 'string' && chains.has(s)));
  const keys = Object.keys(v).filter((k) => !isDoorKey(k));
  if (keys.length === 0) c.fail('CONFIG_FIELD_TYPE', at, 'names no chain; one or more chains this mesh\'s segments name are required — remove ribs to place none');
  for (const k of keys) {
    const kat = `${at}.${k}`;
    if (!named.has(k)) {
      c.fail('CONFIG_NAME_RESOLVES', kat, `names "${k}", which ${chains.has(k) ? "is a chain this mesh's segments do not name" : 'is not a chain config.bones declares'}; a chain among this mesh's segments is required${named.size > 0 ? ` (${[...named].join(', ')})` : ' (it names none)'}`);
    }
    const r = readers.rib(c, kat, (v as Record<string, Json>)[k]);
    if (r !== null && 'stations' in r) c.int(`${kat}.stations`, r.stations, 0);
  }
}
