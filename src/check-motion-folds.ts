import { checkSlotRow } from './checkrow.ts';
import { join } from 'node:path';
import { type Problem, refuseIfAny } from './errors.ts';
import type { MayFold } from './requirements.ts';
import type { LoopPhysics, WeightStepContext } from './check.ts';
import { isRecord, readJson } from './check-motion-frames.ts';
import { FOLD_LINE } from './check-motion-bars.ts';

// ---------------------------------------------------------------------------
// every animation, the idle included, read for folds (issues #320, #333)
// ---------------------------------------------------------------------------

/**
 * The fold render's `--max`, rigc's smallest: `--folds` reads posed vertices
 * in world units, which the frame size does not change (rig-c AUTHORING §8.3),
 * so the frames are drawn as small as rigc draws them and thrown away. On
 * `scarf` the `hop` folds.json was byte-identical at `--max` 16 and 640
 * [measured for issue #320, a scratch run].
 */
export const FOLD_RENDER_MAX = 16;

/** The fold render, under `--out`; removed before the stage returns. */
export const FOLD_SCRATCH = '_folds';

/** One side of a mesh's fold reading (with physics on or off): rigc's figures and its printed line. */
export interface FoldSide {
  /** How many frames show a folded triangle. */
  frames: number;
  /** The frame with the most, the earliest on a tie (rigc's `worst`). */
  worst_frame: number;
  /** How many triangles are folded on that frame. */
  worst_triangles: number;
  /** rigc's printed line for the mesh, verbatim (`rigc render --folds`). */
  line: string;
}

/** One mesh that folds in one animation: rigc's figures, with physics on and off side by side, its physics constraints when only physics folds it, the declaration that takes it if any, and rigc's own line. */
export interface FoldRow {
  animation: string;
  slot: string;
  attachment: string;
  /** How many frames show a folded triangle (the active reading, physics on when the rig has physics). */
  frames: number;
  /** The frame with the most, the earliest on a tie (rigc's `worst`). */
  worst_frame: number;
  /** How many triangles are folded on that frame. */
  worst_triangles: number;
  /** How many triangles the mesh has. */
  triangles: number;
  /** The reading with physics on, or null when the mesh folds only with physics off. */
  physics_on: FoldSide | null;
  /** The reading with physics off, or null when that side found no fold or skipped this animation. */
  physics_off: FoldSide | null;
  /** When physics on found a fold and physics off measured none, the physics constraints on the mesh's bones (`<name> on <bone>`); empty otherwise. */
  physics_constraints: string[];
  /** The `may_fold` entry's why when the requirements file declares this slot and animation; null when nothing does. */
  declared: string | null;
  /** rigc's printed line for the mesh, verbatim (`rigc render --folds`). */
  line: string;
}

/** `check.json`'s `ANIMATIONS_DO_NOT_FOLD`: written whenever the motion holds an animation, the idle included. */
export interface FoldsLine {
  status: 'PASS' | 'FAIL';
  /** Every animation read on the original build, the idle included, in motion.json's order. */
  animations: string[];
  fps: number;
  /** How many physics constraints the rig declares ({@link withoutPhysics}) — stepped in `physics_on` and left out in `physics_off`; 0 when the rig has none. */
  physics_left_out: number;
  /** Animations omitted from the keyed build when stripping physics removed their last timeline. */
  physics_off_skipped?: string[];
  /** Every mesh that folds in an animation read, in that animation's order and rigc's mesh order. */
  folding: FoldRow[];
  /** The rows no `may_fold` entry takes: the bar's figure. */
  folding_undeclared: number;
  /** The `may_fold` entries no row matches, each a FAIL — an exception that excepts nothing. */
  declared_not_folding: Array<{ slot: string; animation: string }>;
  /** The bar: undeclared folds, at most this many. */
  bar: number;
}

/** One folding mesh as the reading states it. */
export interface FoldingMesh {
  slot: string;
  attachment: string;
  triangleCount: number;
  frames: number;
  worstFrame: number;
  worstTriangles: number;
  /** The worst frame's folded triangles, by index into the mesh's triangle table, as rigc lists them (issue #567). */
  worstTriangleList: number[];
  line: string;
}

/** The marker rigc prints before each fold line (`rigc render --folds`). */
const FOLD_PRINTED = /^\s*\.\.\s+folds\s+(.*)$/;

/**
 * The folding meshes of each named animation, read off a `rigc render
 * --folds` run over every animation: `frames.json` names each set's
 * directory, each `folds.json` (`rigc-folds/1`) its meshes, and each folding
 * mesh's line is the one rigc printed for it. Refuses (`CHECK_FOLDS_READ`),
 * every problem at once, a set or file that is missing, a file that is not
 * the animation's or not at the rate asked, a field of the wrong shape, and a
 * folding mesh rigc printed no line for.
 */
export function readFoldSets(dir: string, named: readonly string[], fps: number, printed: string): Map<string, FoldingMesh[]> {
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => {
    problems.push({ code: 'CHECK_FOLDS_READ', object, detail });
  };
  const lines = printed.split('\n').map((l) => FOLD_PRINTED.exec(l)?.[1]).filter((l): l is string => l !== undefined);
  const out = new Map<string, FoldingMesh[]>();
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  for (const name of named) {
    const set = sets.find((x) => x.animation === name);
    if (set === undefined || typeof set.dir !== 'string') {
      bad(join(dir, 'frames.json'), `names no frame set for animation ${JSON.stringify(name)}; \`rigc render --folds\` over the build writes one per animation`);
      continue;
    }
    const path = join(dir, set.dir, 'folds.json');
    const file = readJson(path, problems);
    if (file === null) continue;
    if (file.spec !== 'rigc-folds/1') bad(path, `spec is ${JSON.stringify(file.spec)}; "rigc-folds/1" is required`);
    if (file.animation !== name) bad(path, `animation is ${JSON.stringify(file.animation)}; ${JSON.stringify(name)} is required`);
    if (file.fps !== fps) bad(path, `fps is ${JSON.stringify(file.fps)}; ${fps}, the rate asked for, is required`);
    if (!Array.isArray(file.meshes)) {
      bad(path, `meshes is ${JSON.stringify(file.meshes)?.slice(0, 40)}; an array is required`);
      continue;
    }
    const rows: FoldingMesh[] = [];
    file.meshes.forEach((m, i) => {
      const at = `${path} meshes[${i}]`;
      if (!isRecord(m) || typeof m.slot !== 'string' || typeof m.attachment !== 'string' || typeof m.triangleCount !== 'number' || !Array.isArray(m.frames)) {
        bad(at, 'is not { slot, attachment, triangleCount, frames, worst } as rigc-folds/1 writes it');
        return;
      }
      if (m.worst === null) return;
      const worst = isRecord(m.worst) ? m.worst : null;
      if (worst === null || typeof worst.index !== 'number' || !Array.isArray(worst.triangles)) {
        bad(at, `worst is ${JSON.stringify(m.worst)?.slice(0, 40)}; null or { index, triangles, … } is required`);
        return;
      }
      const list = worst.triangles;
      const notIndex = list.findIndex((t) => typeof t !== 'number' || !Number.isInteger(t) || t < 0);
      if (notIndex >= 0) {
        bad(at, `worst.triangles[${notIndex}] is ${JSON.stringify(list[notIndex])}; a triangle index, a whole number from 0, is required`);
        return;
      }
      const prefix = `${JSON.stringify(name)}: mesh "${m.attachment}" (slot "${m.slot}") folds on `;
      const line = lines.find((l) => l.startsWith(prefix));
      if (line === undefined) {
        bad(at, `folds on ${m.frames.length} frame(s), and rigc printed no line beginning ${prefix.trim()}`);
        return;
      }
      rows.push({ slot: m.slot, attachment: m.attachment, triangleCount: m.triangleCount, frames: m.frames.length, worstFrame: worst.index, worstTriangles: list.length, worstTriangleList: list as number[], line });
    });
    out.set(name, rows);
  }
  refuseIfAny(problems);
  return out;
}

/**
 * The physics constraints on the bones a mesh attachment is bound to (or their
 * ancestors, or `<bone>` when a stopped link is bound as `<bone>_d`), in
 * {@link withoutPhysics} order, formatted `"<name> on <bone>"`.
 */
export function meshPhysicsConstraints(rig: Record<string, unknown>, slot: string, attachment: string, physics: readonly LoopPhysics[]): string[] {
  if (physics.length === 0) return [];
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
  const att = isRecord(onSlot[attachment]) ? onSlot[attachment] : null;
  const bound = new Set<string>();
  const addWithAncestors = (start: string): void => {
    for (let b: string | null = start; b !== null && !bound.has(b); b = parent.get(b) ?? null) {
      bound.add(b);
      if (b.endsWith('_d')) bound.add(b.slice(0, -2));
    }
  };
  if (att !== null && Array.isArray(att.weights)) {
    for (const v of att.weights) {
      if (!Array.isArray(v)) continue;
      for (const w of v) if (isRecord(w) && typeof w.bone === 'string' && typeof w.weight === 'number' && w.weight > 0) addWithAncestors(w.bone);
    }
  }
  if (bound.size === 0) {
    const slotRec = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).find((s) => s.name === slot);
    if (slotRec !== undefined && typeof slotRec.bone === 'string') addWithAncestors(slotRec.bone);
  }
  const direct = physics.filter((p) => bound.has(p.bone));
  return (direct.length > 0 ? direct : physics).map((p) => `${p.name} on ${p.bone}`);
}

/** How many groups of folded triangles {@link foldBonesText} spells out before it counts the rest (issue #567). */
export const FOLD_GROUPS_SHOWN = 3;
/** How many triangle indices one group lists before it counts the rest (issue #567). */
export const FOLD_TRIANGLES_SHOWN = 6;

/**
 * Issue #567: what the folded triangles of a mesh's worst frame hang on, read off rig.json and motion.json, in the
 * stretch line's shape ({@link edgeBonesText}, issue #314) — so the cause reads off the line rather than off a hand
 * decoding of the weight runs. Each folded triangle's vertices are its three entries in the attachment's `triangles`
 * (rigc names a triangle by that index); each vertex's dominant bone is its largest weight (equal weights in rig.json's
 * order, as {@link edgeBonesText} ranks them); the triangles whose vertices share one set of dominant bones are one
 * group, in the order of their first triangle, the set written in rig.json's bone order. Each group lists its first
 * {@link FOLD_TRIANGLES_SHOWN} triangles and counts the rest, and spells out its first triangle's vertices with
 * {@link edgeBonesText}; the first {@link FOLD_GROUPS_SHOWN} groups are written and the rest counted. An attachment
 * the skin does not hold, a mesh with no triangle table, or a triangle the table does not reach is said rather than
 * guessed.
 */
export function foldBonesTextWith(
  edgeBonesText: typeof import('./check.ts').edgeBonesText,
  weightStepText: typeof import('./check.ts').weightStepText,
  rig: Record<string, unknown>, motion: Record<string, unknown>, slot: string, attachment: string, frame: number, triangles: readonly number[], context?: WeightStepContext): string {
  const head = `at worst frame ${frame}`;
  if (triangles.length === 0) return `${head} rigc lists no folded triangle`;
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
  const att = onSlot[attachment];
  if (!isRecord(att)) return `${head} the folded triangles' bones are not read: rig.json's default skin holds no attachment "${attachment}" on slot "${slot}"`;
  const table = att.triangles;
  if (!Array.isArray(table) || !table.every((x) => typeof x === 'number' && Number.isInteger(x) && x >= 0)) return `${head} the folded triangles' bones are not read: rig.json's mesh "${attachment}" holds no triangle table of vertex indices`;
  const count = Math.floor(table.length / 3);
  const outside = triangles.filter((t) => t >= count);
  if (outside.length > 0) return `${head} the folded triangles' bones are not read: rig.json's mesh "${attachment}" lists ${count} triangle(s), and rigc names triangle ${outside.join(', ')}`;
  const verticesOf = (t: number): number[] => [table[3 * t] as number, table[3 * t + 1] as number, table[3 * t + 2] as number];
  const weights = Array.isArray(att.weights) ? att.weights : null;
  if (weights === null || verticesOf(triangles[0]).some((v) => !Array.isArray(weights[v]))) return `${head}, triangle ${triangles[0]} (vertices ${verticesOf(triangles[0]).join(' ')}): ${edgeBonesText(rig, motion, slot, attachment, verticesOf(triangles[0]))}`;
  const order = new Map((Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).map((b, i) => [String(b.name), i]));
  // Adjacent folded triangles share vertices. Resolve each referenced vertex once per mesh reading.
  const dominantOf = new Map<number, string | null>();
  const dominant = (v: number): string | null => {
    const cached = dominantOf.get(v);
    if (cached !== undefined) return cached;
    const raw = weights[v];
    const list = Array.isArray(raw)
      ? raw.filter(isRecord).filter((w) => typeof w.bone === 'string' && typeof w.weight === 'number') as Array<{ bone: string; weight: number }>
      : [];
    const bone = list.sort((a, b) => b.weight - a.weight)[0]?.bone ?? null;
    dominantOf.set(v, bone);
    return bone;
  };
  const groups: Array<{ key: string; bones: string[]; triangles: number[] }> = [];
  for (const t of triangles) {
    const vs = verticesOf(t);
    const doms = vs.map(dominant);
    if (doms.some((d) => d === null)) {
      groups.push({ key: `\u0000${t}`, bones: [], triangles: [t] });
      continue;
    }
    const bones = [...new Set(doms as string[])].sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity) || (a < b ? -1 : a > b ? 1 : 0));
    const key = bones.join('\u0000');
    const g = groups.find((x) => x.key === key);
    if (g === undefined) groups.push({ key, bones, triangles: [t] });
    else g.triangles.push(t);
  }
  const quoted = (l: readonly string[]): string => l.map((n) => `"${n}"`).join(', ');
  const shown = groups.slice(0, FOLD_GROUPS_SHOWN).map((g) => {
    const first = g.triangles[0];
    const vs = verticesOf(first);
    const more = g.triangles.length - FOLD_TRIANGLES_SHOWN;
    const which = g.triangles.length === 1 ? `triangle ${first}` : `triangles ${g.triangles.slice(0, FOLD_TRIANGLES_SHOWN).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
    const by = g.bones.length === 0 ? '' : ` dominated by ${quoted(g.bones)}`;
    const spelled = g.triangles.length === 1 ? `vertices ${vs.join(' ')}` : `triangle ${first}, vertices ${vs.join(' ')}`;
    const step = weightStepText(rig, slot, attachment, vs, context);
    return `${which}${by} (${spelled}: ${edgeBonesText(rig, motion, slot, attachment, vs)}${step === '' ? '' : `; ${step}`})`;
  });
  const rest = groups.slice(FOLD_GROUPS_SHOWN);
  const restText = rest.length === 0 ? '' : `; … and ${rest.length} more group(s), ${rest.reduce((n, g) => n + g.triangles.length, 0)} triangle(s)`;
  return `${head} the ${triangles.length} folded triangle(s) hang on, by the bone each vertex weighs most: ${shown.join('; ')}${restText}`;
}

/**
 * The fold line (issues #320, #333, #363) from the reading: posed with physics
 * stepping on the render clock (`readings`, and `readingsWithoutPhysics`
 * beside it when the rig declares physics constraints), every folding mesh a
 * row reporting `physics_on` and `physics_off` side by side, a row no
 * `may_fold` entry takes a `CHECK_ANIMATIONS_DO_NOT_FOLD` problem naming the
 * animation, the slot, the physics constraint(s) on its bones and the worst
 * frame when the fold appears only with physics on, and rigc's line, and an
 * entry no row matches a problem of its own — a declaration that excepts
 * nothing. Since issue #567 the problem also names, for the worst frame's
 * folded triangles, the bones their vertices weigh most ({@link foldBonesText},
 * read off `rig` and `motion`).
 */
export function foldsLineWith(
  foldBonesText: typeof import('./check.ts').foldBonesText,
  named: readonly string[],
  fps: number,
  physicsLeftOut: number,
  readings: ReadonlyMap<string, readonly FoldingMesh[]>,
  mayFold: readonly MayFold[],
  requirementsPath: string | null,
  problems: Problem[],
  readingsWithoutPhysics: ReadonlyMap<string, readonly FoldingMesh[]> = readings,
  rig: Record<string, unknown> = {},
  physicsList: readonly LoopPhysics[] = [],
  motion: Record<string, unknown> = {},
  context?: WeightStepContext,
  slotParts?: ReadonlyMap<string, string>,
  physicsOffSkipped: readonly string[] = [],
): FoldsLine {
  const offSkipped = new Set(physicsOffSkipped);
  const toSide = (m: FoldingMesh | undefined): FoldSide | null =>
    m === undefined ? null : { frames: m.frames, worst_frame: m.worstFrame, worst_triangles: m.worstTriangles, line: m.line };
  const folding: FoldRow[] = [];
  // Issue #567: each row's worst triangles, kept beside the row rather than in it, so check.json's row is unchanged.
  const worstOf = new Map<FoldRow, readonly number[]>();
  for (const name of named) {
    const onList = readings.get(name) ?? [];
    const offList = readingsWithoutPhysics.get(name) ?? [];
    const seen = new Set<string>();
    const keys: Array<{ slot: string; attachment: string }> = [];
    for (const m of [...onList, ...offList]) {
      const k = `${m.slot}\0${m.attachment}`;
      if (!seen.has(k)) {
        seen.add(k);
        keys.push({ slot: m.slot, attachment: m.attachment });
      }
    }
    for (const { slot, attachment } of keys) {
      const on = onList.find((m) => m.slot === slot && m.attachment === attachment);
      const off = offList.find((m) => m.slot === slot && m.attachment === attachment);
      const primary = (on ?? off) as FoldingMesh;
      const entry = mayFold.find((e) => e.slot === slot && e.animation === name);
      const onlyPhysicsOn = on !== undefined && off === undefined && !offSkipped.has(name);
      const constraints = onlyPhysicsOn ? meshPhysicsConstraints(rig, slot, attachment, physicsList) : [];
      const row: FoldRow = {
        ...checkSlotRow('ANIMATIONS_DO_NOT_FOLD.folding', entry === undefined, slot, slotParts),
        animation: name,
        slot,
        attachment,
        frames: primary.frames,
        worst_frame: primary.worstFrame,
        worst_triangles: primary.worstTriangles,
        triangles: primary.triangleCount,
        physics_on: toSide(on),
        physics_off: toSide(off),
        physics_constraints: constraints,
        declared: entry === undefined ? null : entry.why,
        line: primary.line,
      };
      folding.push(row);
      worstOf.set(row, primary.worstTriangleList);
    }
  }
  const physics = (name: string): string =>
    physicsLeftOut === 0
      ? ''
      : `, with its ${physicsLeftOut} physics constraint(s) ${offSkipped.has(name) ? 'on' : 'on and off'}`;
  for (const r of folding) {
    if (r.declared !== null) continue;
    const sideClause =
      offSkipped.has(r.animation)
        ? ' (physics off: SKIP — removing physics leaves no timeline)'
        : r.physics_on !== null && r.physics_off === null && physicsLeftOut > 0
        ? ` (physics on: ${r.physics_on.frames} frame(s), worst frame ${r.physics_on.worst_frame} (${r.physics_on.worst_triangles}/${r.triangles} triangle(s)); physics off: 0 frame(s); physics constraint(s) on mesh "${r.attachment}": ${r.physics_constraints.join(', ')})`
        : r.physics_on !== null && r.physics_off !== null && physicsLeftOut > 0
          ? ` (physics on: ${r.physics_on.frames} frame(s), worst frame ${r.physics_on.worst_frame}; physics off: ${r.physics_off.frames} frame(s), worst frame ${r.physics_off.worst_frame})`
          : r.physics_on === null && r.physics_off !== null && physicsLeftOut > 0
            ? ` (physics on: 0 frame(s); physics off: ${r.physics_off.frames} frame(s), worst frame ${r.physics_off.worst_frame})`
            : '';
    problems.push({
      code: `CHECK_${FOLD_LINE}`,
      object: `animation "${r.animation}", mesh "${r.attachment}" (slot "${r.slot}")`,
      detail: `rigc render --folds at ${fps} fps${physics(r.animation)}${sideClause}: ${r.line}; ${foldBonesText(rig, motion, r.slot, r.attachment, r.worst_frame, worstOf.get(r) ?? [], context)}; no triangle turned over against the setup pose is required — a fold the art means is declared in the --requirements file's may_fold, { "slot": "${r.slot}", "animation": "${r.animation}", "why": … }`,
    });
  }
  const declaredNotFolding = mayFold.filter((e) => !folding.some((r) => r.slot === e.slot && r.animation === e.animation)).map((e) => ({ ...checkSlotRow('ANIMATIONS_DO_NOT_FOLD.declared_not_folding', true, e.slot, slotParts), slot: e.slot, animation: e.animation }));
  for (const e of declaredNotFolding) {
    problems.push({
      code: `CHECK_${FOLD_LINE}`,
      object: `${requirementsPath ?? 'the requirements file'} may_fold (slot "${e.slot}", animation "${e.animation}")`,
      detail: `declares a fold, and rigc render --folds at ${fps} fps${physics(e.animation)} reads no folded triangle on slot "${e.slot}" in animation "${e.animation}"; an exception that excepts nothing is taken out of the file`,
    });
  }
  const undeclared = folding.filter((r) => r.declared === null).length;
  return {
    status: undeclared === 0 && declaredNotFolding.length === 0 ? 'PASS' : 'FAIL',
    animations: [...named],
    fps,
    physics_left_out: physicsLeftOut,
    ...(physicsOffSkipped.length === 0 ? {} : { physics_off_skipped: [...physicsOffSkipped] }),
    folding,
    folding_undeclared: undeclared,
    declared_not_folding: declaredNotFolding,
    bar: 0,
  };
}
