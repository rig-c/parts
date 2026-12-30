import { cropToSpineY } from './coords.ts';
import type { Point } from './config.ts';
import { influences, meshLimits, type Segment, type Influence, type InfluenceLimits } from './weights.ts';
import type { WeightStepContext } from './check.ts';
import { isRecord, round6, inputFileRecord } from './check-motion-frames.ts';
import { setupWorld } from './check-motion-limbs.ts';

export type StepBinding = { bone: string; x: number; y: number; weight: number };

/** Recover only a replay that reproduces every written share on the named vertices. */
function weightCutReplay(loadConfigWithBytes: typeof import('./config.ts').loadConfigWithBytes, writtenShares: typeof import('./rig.ts').writtenShares, rig: Record<string, unknown>, part: string, rows: ReadonlyMap<number, StepBinding[]>, context?: WeightStepContext): { raw: Map<number, Influence[]>; limits: InfluenceLimits } | null {
  if (context?.config === undefined || context.stage === undefined) return null;
  try {
    const loaded = loadConfigWithBytes(context.config.path);
    if (inputFileRecord(loaded.bytes, context.config.path).sha256 !== context.config.sha256) return null;
    const mesh = loaded.config.meshes[part];
    if (mesh === undefined || !('grid' in mesh || 'contour' in mesh) || (mesh.rule !== undefined && mesh.rule !== 'distance')) return null;
    const named = new Map<string, Segment[]>();
    const chains = new Map<string, Segment[]>();
    for (const bone of loaded.config.bones) {
      if ('chain' in bone) {
        const chain = bone.points.map((point, i): Segment => ({ bone: `${bone.chain}${i}`, a: point, b: bone.points[i + 1] ?? bone.tip }));
        chains.set(bone.chain, chain);
        for (const segment of chain) named.set(segment.bone, [segment]);
      } else if (bone.tip !== undefined) named.set(bone.name, [{ bone: bone.name, a: bone.at, b: bone.tip }]);
    }
    const segments: Segment[] = [];
    for (const entry of mesh.segments) {
      if (typeof entry !== 'string') segments.push({ bone: entry[0], a: entry[1], b: entry[2] });
      else {
        const found = chains.get(entry) ?? named.get(entry);
        if (found === undefined) return null;
        segments.push(...found);
      }
    }
    const transforms = setupWorld(rig);
    const limits = meshLimits(mesh.influences);
    const raw = new Map<number, Influence[]>();
    for (const [vertex, bindings] of rows) {
      const first = bindings[0];
      if (first === undefined) return null;
      const transform = transforms.get(first.bone);
      if (transform === undefined) return null;
      const point: Point = [transform.a * first.x + transform.b * first.y + transform.worldX - context.stage.x,
        cropToSpineY(transform.c * first.x + transform.d * first.y + transform.worldY - context.stage.y, context.stage.height)];
      const cut = influences(point, segments, mesh.r, limits, mesh.exponent);
      const written = writtenShares({ influences: cut, region: -1, g: 0 }, limits.floor);
      const actual = new Map(bindings.map((binding) => [binding.bone, binding.weight]));
      if (written.length !== actual.size || written.some((binding) => actual.get(binding.bone) !== binding.weight)) return null;
      raw.set(vertex, influences(point, segments, mesh.r, { maxInfluences: Number.MAX_SAFE_INTEGER, minWeight: 0 }, mesh.exponent));
    }
    return { raw, limits };
  } catch {
    // A missing, stale or unsupported config cannot prove the cause of emitted weights.
    return null;
  }
}

/** Show the first differing bone per edge in written-share order; a cut cause needs a matching production replay. */
export function weightStepTextWith(
  loadConfigWithBytes: typeof import('./config.ts').loadConfigWithBytes,
  writtenShares: typeof import('./rig.ts').writtenShares,
  rig: Record<string, unknown>, slot: string, attachment: string, vertices: readonly number[], context?: WeightStepContext): string {
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
  const att = onSlot[attachment];
  if (!isRecord(att) || !Array.isArray(att.weights)) return '';
  const rows = new Map<number, StepBinding[]>();
  for (const vertex of vertices) {
    const row = att.weights[vertex];
    if (!Array.isArray(row) || row.some((binding) => !isRecord(binding) || typeof binding.bone !== 'string' ||
      typeof binding.x !== 'number' || typeof binding.y !== 'number' || typeof binding.weight !== 'number')) return '';
    rows.set(vertex, (row as StepBinding[]).filter((binding) => binding.weight > 0));
  }
  const steps: Array<{ a: number; b: number; bone: string; aShare: number; bShare: number }> = [];
  const ordered = [...rows.keys()];
  for (let i = 0; i < ordered.length; i++) {
    for (let j = i + 1; j < ordered.length; j++) {
      const a = ordered[i], b = ordered[j];
      const left = new Map(rows.get(a)!.map((binding) => [binding.bone, binding.weight]));
      const right = new Map(rows.get(b)!.map((binding) => [binding.bone, binding.weight]));
      for (const bone of new Set([...left.keys(), ...right.keys()])) {
        if (left.has(bone) !== right.has(bone)) {
          steps.push({ a, b, bone, aShare: left.get(bone) ?? 0, bShare: right.get(bone) ?? 0 });
          break;
        }
      }
    }
  }
  if (steps.length === 0) return '';
  const replay = weightCutReplay(loadConfigWithBytes, writtenShares, rig, slot, rows, context);
  let madeByCut = false;
  const text = steps.map((step) => {
    const observed = `edge ${step.a}-${step.b} bone "${step.bone}": vertex ${step.a} share ${step.aShare}, vertex ${step.b} share ${step.bShare}`;
    if (replay === null) return observed;
    const missing = step.aShare === 0 ? step.a : step.b;
    const raw = replay.raw.get(missing)!;
    const rank = raw.findIndex((binding) => binding.bone === step.bone);
    if (rank < 0 || raw[rank].weight <= 0) return observed;
    const before = `pre-cut share ${round6(raw[rank].weight)} on vertex ${missing}`;
    if (rank >= replay.limits.maxInfluences) {
      madeByCut = true;
      return `${observed}, made by the influence cut (maxInfluences ${replay.limits.maxInfluences}; ${before})`;
    }
    const total = raw.slice(0, replay.limits.maxInfluences).reduce((sum, binding) => sum + binding.weight, 0);
    const capped = raw[rank].weight / total;
    if ((replay.limits.floor ?? 'cut') === 'cut' && capped < replay.limits.minWeight) {
      madeByCut = true;
      return `${observed}, made by the influence cut (floor ${replay.limits.minWeight}; capped share ${round6(capped)}; ${before})`;
    }
    return `${observed}, replayed floor "${replay.limits.floor ?? 'cut'}"; ${before}`;
  });
  const fix = `meshes.${slot}.influences {"maxInfluences": null, "floor": "continuous"}`;
  const remedy = replay === null ? `; pre-cut shares unavailable; if the influence cut made this step: ${fix}` : madeByCut ? `; use ${fix}` : '';
  return `weight step ${text.join('; ')}${remedy}`;
}

/**
 * Issue #314: what a failing edge's two vertices hang on, read off rig.json and motion.json — so the cause reads off
 * the line rather than off a hand decoding of the weight runs. Each vertex's bones from the default skin's weights,
 * the largest two by weight (equal weights in rig.json's order), with how many it has; then every bone named, grouped
 * by the idle chain it hangs on — the nearest link at or above it of a chain `CHAIN_LAG` reads
 * ({@link chainFigures}: two or more rotate-keyed links at one period), each chain named once, by its first link — and
 * the bones on none. A mesh with no weights rides its slot's bone, and an attachment the skin does not hold, or a
 * vertex its weights do not reach, is said rather than guessed.
 */
export function edgeBonesTextWith(
  chainFigures: typeof import('./instruments.ts').chainFigures,
  rig: Record<string, unknown>, motion: Record<string, unknown>, slot: string, attachment: string, edge: readonly number[]): string {
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
  const att = onSlot[attachment];
  if (!isRecord(att)) return `its weights are not read: rig.json's default skin holds no attachment "${attachment}" on slot "${slot}"`;
  if (!Array.isArray(att.weights)) {
    const sl = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).find((x) => x.name === slot);
    return `the mesh carries no weights, so vertex ${edge.join(' and vertex ')} ride slot "${slot}"'s bone ${sl !== undefined && typeof sl.bone === 'string' ? `"${sl.bone}"` : '(rig.json names none)'}`;
  }
  const weights = att.weights;
  const missing = edge.filter((v) => !Array.isArray(weights[v]));
  if (missing.length > 0) return `its weights are not read: rig.json's mesh "${attachment}" weights ${weights.length} vertices, and vertex ${missing.join(' and ')} is not among them`;
  const named: string[] = [];
  const parts = edge.map((v, i) => {
    const list = (weights[v] as unknown[]).filter(isRecord).filter((w) => typeof w.bone === 'string' && typeof w.weight === 'number') as Array<{ bone: string; weight: number }>;
    const top = [...list].sort((a, b) => b.weight - a.weight).slice(0, 2);
    for (const w of top) if (!named.includes(w.bone)) named.push(w.bone);
    const shown = top.map((w) => `"${w.bone}" ${w.weight}`).join(', ');
    return `${i === 0 ? `vertex ${v} is weighted to` : `vertex ${v} to`} ${shown}${list.length > 2 ? ` (the largest 2 of ${list.length})` : ''}`;
  });
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const parent = new Map(bones.filter((b) => typeof b.name === 'string').map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const firstLink = new Map<string, string>();
  for (const c of chainFigures(rig, motion).chains) if (c.length >= 2) for (const l of c) firstLink.set(l.bone, c[0].bone);
  const carries = new Map<string, string[]>();
  const none: string[] = [];
  for (const b of named) {
    let chain: string | null = null;
    const seen = new Set<string>();
    for (let x: string | null = b; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
      const f = firstLink.get(x);
      if (f !== undefined) {
        chain = f;
        break;
      }
      seen.add(x);
    }
    if (chain === null) none.push(b);
    else carries.set(chain, [...(carries.get(chain) ?? []), b]);
  }
  const quoted = (l: readonly string[]): string => l.map((n) => `"${n}"`).join(', ');
  const chains =
    carries.size === 0
      ? 'none of these bones hangs on a chain of the idle'
      : `on the idle's chains, ${[...carries].map(([c, l]) => `the chain from "${c}" carries ${quoted(l)}`).join(' and ')}${none.length === 0 ? '' : `, and ${quoted(none)} ${none.length === 1 ? 'hangs' : 'hang'} on none`}`;
  return `${parts.join(' and ')}; ${chains}`;
}
