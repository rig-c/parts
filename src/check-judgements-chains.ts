import type { PartRecord } from './parts.ts';
import type { ArtMask, BoneWorld, Toward } from './instruments.ts';
import {
  BREATH_PROPS, CHAIN_LAG_MIN_STEP, type ChainRests, NO_CHAIN_RESTS, type SetupBone, TIP_RATIO_FLOOR,
  chainStepDetail, fmt3,
} from './check-idle.ts';
import type { CheckInputs, StageBox } from './check-inputs.ts';
import { boundBones, isRecord, type readGeometry, round3, skip } from './check-motion.ts';
import type { JudgementLine } from './check.ts';
import type { PosedAttachment } from './requirements.ts';
import type { Problem } from './errors.ts';
import { cropToSpineY } from './coords.ts';
import { edgeLength } from './length.ts';

type Dependencies = Pick<typeof import('./check.ts'), 'chainsCarrying'>
  & Pick<typeof import('./instruments.ts'), 'chainFigures' | 'chainToward' | 'halfTravels'>;

/** Trace hanging links, their carriers and the lag between keyed ancestors. */
export function bindChains({ chainFigures, chainToward, chainsCarrying, halfTravels }: Dependencies) {
  /**
   * The bone a part hangs from (issue #987): the deepest common ancestor-or-self of the bones its attachments are
   * bound to ({@link boundBones}), walked up while it is a link — a bone of a chain `CHAIN_LAG` reads, a bone a
   * physics constraint drives, or a lone swing (a rotate-keyed bone with no child bone but its control twin) — to the first bone that is not, so a chain-hung part is read against the body that
   * carries the chain and not against its own first link (no bone is read by its name). When the common bone is a
   * link's control twin (at its origin, unturned, unscaled, keyed by no idle track), the walk starts from the link; only
   * there, so a body bone that is its own `_ctl`'s twin (`chest`) is where the walk stops. Null when the part is bound to
   * nothing or the walk leaves the tree, and the part is then read in the world.
   */
  function hangBone(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string): string | null {
    return tipHang(rig, motion, part).bone;
  }

  /** The same walk also identifies a link below the carrier for the art-grid policy. */
  function tipHang(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string, attachmentKey?: string): { bone: string | null; onLink: boolean } {
    const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
    const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
    const upFrom = (b: string): string[] => {
      const path: string[] = [];
      for (let x: string | null = b; x !== null && !path.includes(x); x = parent.get(x) ?? null) path.push(x);
      return path;
    };
    const bound = [...boundBones(rig, part, attachmentKey)];
    if (bound.length === 0) return { bone: null, onLink: false };
    const paths = bound.map(upFrom);
    const common = paths[0].find((b) => paths.every((p) => p.includes(b)));
    if (common === undefined) return { bone: null, onLink: false };
    // A link: a bone of a chain CHAIN_LAG reads, or a bone a physics constraint drives. The rig stage keys a chain's
    // `<link>_ctl` and binds the mesh to its child the physics drives, and a physics-only chain has no keys at all, so
    // both are walked up through until the body bone that carries them.
    const links = new Set(chainFigures(rig, motion).chains.filter((c) => c.length >= 2).flatMap((c) => c.map((l) => l.bone)));
    for (const c of Array.isArray(rig.constraints) ? rig.constraints : []) if (isRecord(c) && c.type === 'physics' && typeof c.bone === 'string') links.add(c.bone);
    // Every bone an idle track keys, a group track's members included (as chainFigures reads them); `rotated` keeps
    // the ones a rotate track keys.
    const idle = isRecord(motion.animations) && isRecord(motion.animations.idle) ? motion.animations.idle : {};
    const groups = isRecord(motion.groups) ? motion.groups : {};
    const keyedBones = new Set<string>();
    const rotated = new Set<string>();
    for (const t of (Array.isArray(idle.tracks) ? idle.tracks : []).filter(isRecord)) {
      const targets = typeof t.bone === 'string' ? [t.bone] : typeof t.group === 'string' && Array.isArray(groups[t.group]) ? (groups[t.group] as unknown[]).filter((m): m is string => typeof m === 'string') : [];
      for (const b of targets) {
        keyedBones.add(b);
        if (t.property === 'rotate') rotated.add(b);
      }
    }
    const setup = new Map(bones.map((b) => [String(b.name), b]));
    const children = new Map<string, string[]>();
    for (const [b, pa] of parent) if (pa !== null) children.set(pa, [...(children.get(pa) ?? []), b]);
    const kids = (b: string): string[] => children.get(b) ?? [];
    // At its parent's origin, unturned and unscaled, keyed by no idle track: the parent carries it whole.
    const atOrigin = (b: string): boolean => {
      const r = setup.get(b);
      if (r === undefined || keyedBones.has(b)) return false;
      const zero = (k: string, at: number): boolean => r[k] === undefined || r[k] === at;
      return zero('x', 0) && zero('y', 0) && zero('rotation', 0) && zero('scaleX', 1) && zero('scaleY', 1) && zero('shearX', 0) && zero('shearY', 0);
    };
    // A lone swing (#995): a rotate-keyed bone with no child bones, or whose only child is its control twin with none.
    // That is a bone that is the swing itself, and a one-link chain's control; a rotate-keyed body segment other bones
    // hang under (a pelvis carrying legs) is not one, so a part bound whole to it stays read against it.
    for (const b of rotated) {
      const k = kids(b);
      if (k.length === 0 || (k.length === 1 && atOrigin(k[0]) && kids(k[0]).length === 0)) links.add(b);
    }
    // The rig stage's control twin: a bone at its link's origin, unturned and unscaled, that nothing keys — the link carries it whole.
    const twinOfLink = (b: string): boolean => {
      const pa = parent.get(b) ?? null;
      return pa !== null && links.has(pa) && atOrigin(b);
    };
    const seen = new Set<string>();
    let at: string | null = twinOfLink(common) ? (parent.get(common) ?? null) : common;
    while (at !== null && links.has(at) && !seen.has(at)) {
      seen.add(at);
      at = parent.get(at) ?? null;
    }
    const onLink = paths.some((path) => path.slice(0, at === null ? path.length : path.indexOf(at)).some((b) => links.has(b)));
    return { bone: at, onLink };
  }

  /**
   * When a failing weighted mesh rides a chain (`chainsCarrying`) and also carries positive weight on a bone off that
   * chain (neither a link nor under one, as {@link stressPlan} reads it), name the off-chain bones and their vertex
   * counts so `CHECK_TIP_OVER_ROOT` does not only blame the chain's amplitudes (issue #351).
   */
  function offChainClause(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string): string | null {
    const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
    const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
    const skins = isRecord(rig.skins) ? rig.skins : {};
    const skin = isRecord(skins.default) ? skins.default : {};
    const onSlot = skin[part];
    const atts: unknown[] = isRecord(onSlot) ? (isRecord(onSlot[part]) ? [onSlot[part]] : Object.values(onSlot)) : [];
    const weighted = atts.filter((a): a is Record<string, unknown> & { weights: unknown[] } => isRecord(a) && Array.isArray(a.weights));
    if (weighted.length === 0) return null;
    const { found } = chainsCarrying(rig, motion, part);
    if (found.length === 0) return null;
    const links = new Set(found.flat());
    // The same influence bone can appear on many vertices of this part.
    const onChainByBone = new Map<string, boolean>();
    const onChain = (b: string): boolean => {
      const cached = onChainByBone.get(b);
      if (cached !== undefined) return cached;
      const seen = new Set<string>();
      let on = false;
      for (let x: string | null = b; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
        if (links.has(x)) {
          on = true;
          break;
        }
        seen.add(x);
      }
      onChainByBone.set(b, on);
      return on;
    };
    const off = new Map<string, { vertices: number; largest: number }>();
    let of = 0;
    for (const a of weighted) {
      for (const v of a.weights) {
        of++;
        const ws = (Array.isArray(v) ? v : []).filter(isRecord).filter((w) => typeof w.bone === 'string' && typeof w.weight === 'number') as Array<{ bone: string; weight: number }>;
        for (const w of ws) {
          if (onChain(w.bone) || w.weight <= 0) continue;
          const e = off.get(w.bone) ?? { vertices: 0, largest: 0 };
          e.vertices++;
          e.largest = Math.max(e.largest, w.weight);
          off.set(w.bone, e);
        }
      }
    }
    if (off.size === 0) return null;
    const list = [...off].map(([bone, e]) => `"${bone}" (${e.vertices} of ${of} vertices, largest weight ${round3(e.largest)})`).join(', ');
    const drop = off.size === 1 ? `"${[...off.keys()][0]}"` : 'each of those bones';
    return `it is weighted off the chain to ${list} — drop the segment on ${drop} in \`meshes.${part}.segments\`, or grow the chain's amplitudes toward the tip`;
  }

  /** #752: a failing hanging part whose carrying pivots all sit below its art needs their placement named, not larger angles. */
  function chainRootsBelowArtClause(
    rig: Record<string, unknown>, motion: Record<string, unknown>, part: Pick<PartRecord, 'name' | 'y' | 'h'>,
    stage: StageBox, setupBones: unknown,
  ): string | null {
    const { found } = chainsCarrying(rig, motion, part.name);
    if (found.length === 0 || !Array.isArray(setupBones)) return null;
    const origins = new Map(setupBones.filter(isRecord).filter((b) => typeof b.name === 'string' && typeof b.worldX === 'number' && typeof b.worldY === 'number').map((b) => [String(b.name), { x: b.worldX as number, y: b.worldY as number }]));
    const roots = found.map((chain) => {
      const at = origins.get(chain[0]);
      return at === undefined ? null : { chain, x: at.x - stage.x, y: cropToSpineY(at.y - stage.y, stage.height) };
    });
    if (roots.some((r) => r === null || !Number.isFinite(r.x) || !Number.isFinite(r.y) || r.y <= part.y + part.h)) return null;
    const placed = roots.filter((r): r is NonNullable<typeof r> => r !== null);
    const list = placed.map((r) => `${r.chain.join(' > ')} at crop [${round3(r.x)}, ${round3(r.y)}]`).join('; ');
    return `the carrying chains' roots are below the art: ${list}; the part's crop y range is ${part.y}..${part.y + part.h} — re-place these chains' \`bones\` \`points\` / \`tip\` across this art, rooting them in its upper half (y ${part.y}..${part.y + part.h / 2}) and ending in its lower half (y ${part.y + part.h / 2}..${part.y + part.h}); \`propose\` on these assembled parts drafts those positions; increasing amplitudes leaves the root positions unchanged`;
  }

  /**
   * The bone a failing part's root travels with, when that is the breath's (issues #262, #351). The breath is every idle
   * track that translates a bone ({@link BREATH_PROPS}), each read on its own: `K` the bone it keys. Its motion is
   * `K`'s world origin less where `K`'s parent carries `K`'s setup position, frame by frame — what the translate keys
   * add — and the breath's travel is that, less its frame-0 value, at its largest. The part (one weighted mesh; a
   * region is carried whole and cannot stretch) is posed again with that motion taken out of every vertex in
   * proportion to its weight on `K` and the bones under it, and its halves measured as {@link halfTravels} measures
   * them. The root travels with the breath when the breath adds more to the root's travel than to the tip's and the tip
   * moves above 0 at the line's precision (round3); `passes` records whether, held still, the halves pass the bar
   * (tip >= {@link TIP_RATIO_FLOOR} x root). The carrier named is the bone the part is bound to ({@link boundBones}) at
   * or under `K` that no other such bone is above. Null otherwise.
   *
   * Issue #987: the halves are read in the frame of the bone the part hangs from (`m.hang`), so only a breath keyed
   * strictly under that bone is read, and the held pose goes through the same frame (`m.toCarrier`). Before #987 a
   * sleeve whose chain rides `chest` was named carried by the chain's own first link, and the advice told the author to
   * drop that link's segment; the breath on `chest` is now in the frame and carries nothing. `link` says the carrier
   * named is a link of a chain `CHAIN_LAG` reads, whose segment the advice must not tell the author to drop.
   */
  function breathCarrier(
    rig: Record<string, unknown>,
    motion: Record<string, unknown>,
    part: string,
    geometry: () => ReturnType<typeof readGeometry>,
    m: {
      art: ArtMask;
      box: { x: number; y: number; w: number; h: number };
      stage: StageBox;
      shown: ReadonlyArray<PosedAttachment | null>;
      toward: 'down' | 'up';
      root: number;
      tip: number;
      hang: string | null;
      toCarrier: (i: number, posed: readonly number[]) => number[];
    },
  ): { bone: string; keyed: string; breath: number; root: number; tip: number; passes: boolean; link: boolean } | null {
    const anims = isRecord(motion.animations) ? motion.animations : {};
    const idle = isRecord(anims.idle) ? anims.idle : {};
    const keyed = [...new Set((Array.isArray(idle.tracks) ? idle.tracks : []).filter(isRecord).filter((t) => typeof t.bone === 'string' && typeof t.property === 'string' && BREATH_PROPS.includes(t.property)).map((t) => String(t.bone)))];
    if (keyed.length === 0) return null;
    const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
    const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
    const setupAt = new Map(bones.map((b) => [String(b.name), [typeof b.x === 'number' ? b.x : 0, typeof b.y === 'number' ? b.y : 0] as const]));
    const atOrUnder = (b: string, anc: string): boolean => {
      const seen = new Set<string>();
      for (let x: string | null = b; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
        if (x === anc) return true;
        seen.add(x);
      }
      return false;
    };
    // The one weighted mesh the part draws, its weights in the order of the geometry's vertices.
    const skins = isRecord(rig.skins) ? rig.skins : {};
    const skin = isRecord(skins.default) ? skins.default : {};
    const onSlot = skin[part];
    const atts = isRecord(onSlot) ? (isRecord(onSlot[part]) ? [onSlot[part]] : Object.values(onSlot)) : [];
    const first = m.shown[0];
    if (atts.length !== 1 || first === null || first === undefined) return null;
    const att = atts[0];
    if (!isRecord(att) || !Array.isArray(att.weights) || att.weights.length * 2 !== first.rest.length) return null;
    const weights = att.weights.map((v) => (Array.isArray(v) ? v.filter(isRecord).filter((w) => typeof w.bone === 'string' && typeof w.weight === 'number') : []));
    const geo = geometry();
    if (geo === null) return null;
    const world = (bs: unknown, name: string): BoneWorld | null => {
      const b = Array.isArray(bs) ? bs.filter(isRecord).find((x) => x.name === name) : undefined;
      if (b === undefined) return null;
      const f = [b.a, b.b, b.c, b.d, b.worldX, b.worldY];
      if (!f.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
      return { a: b.a as number, b: b.b as number, c: b.c as number, d: b.d as number, worldX: b.worldX as number, worldY: b.worldY as number };
    };
    const bound = [...boundBones(rig, part)];
    const links = new Set(chainFigures(rig, motion).chains.filter((c) => c.length >= 2).flatMap((c) => c.map((l) => l.bone)));
    for (const k of keyed) {
      // Issue #987: a breath at or above the hang bone is in the frame the halves are read in, so it carries nothing.
      if (m.hang !== null && (k === m.hang || !atOrUnder(k, m.hang))) continue;
      const under = bound.filter((b) => atOrUnder(b, k));
      const carrier = under.find((b) => !under.some((o) => o !== b && atOrUnder(b, o)));
      if (carrier === undefined) continue;
      // What the translate keys add to K's world origin, frame by frame, less frame 0's.
      const [lx, ly] = setupAt.get(k) ?? [0, 0];
      const pk = parent.get(k) ?? null;
      const added: Array<[number, number] | null> = geo.frameBones.map((bs) => {
        const w = world(bs, k);
        if (w === null) return null;
        const pw = pk === null ? { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 } : world(bs, pk);
        if (pw === null) return null;
        return [w.worldX - (pw.a * lx + pw.b * ly + pw.worldX), w.worldY - (pw.c * lx + pw.d * ly + pw.worldY)];
      });
      const a0 = added[0];
      if (a0 === null || added.some((d) => d === null)) continue;
      const delta = (added as Array<[number, number]>).map(([x, y]) => [x - a0[0], y - a0[1]] as const);
      const breath = Math.max(...delta.map(([x, y]) => edgeLength(x, y)));
      if (!(breath > 0)) continue;
      const share = weights.map((v) => v.filter((w) => atOrUnder(String(w.bone), k)).reduce((s, w) => s + (w.weight as number), 0));
      const held = m.shown.map((f, i) => (f === null ? null : { rest: f.rest, triangles: f.triangles, posed: m.toCarrier(i, f.posed.map((v, j) => v - share[j >> 1] * delta[i][j & 1])) }));
      const t = halfTravels(m.art, m.box, m.stage, held, m.toward);
      if (t.root === null || t.tip === null) continue;
      if (!(m.root - t.root > Math.max(0, m.tip - t.tip)) || round3(t.tip) === 0) continue;
      return { bone: carrier, keyed: k, breath, root: t.root, tip: t.tip, passes: t.tip >= TIP_RATIO_FLOOR * t.root, link: links.has(carrier) };
    }
    return null;
  }

  /** Issue #1358: options for a breathing mesh carrier below one keyed chain link, without guessing a binding. */
  function breathingSegmentRemedy(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string, carrier: string, keyed: string, hangName: string): string {
    const { found, bound } = chainsCarrying(rig, motion, part);
    if (found.length !== 1) return '';
    const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
    const parent = new Map(bones.filter(b => typeof b.name === 'string').map(b => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
    const under = (bone: string, ancestor: string): boolean => {
      const seen = new Set<string>();
      for (let at: string | null = bone; at !== null && !seen.has(at); at = parent.get(at) ?? null) {
        if (at === ancestor) return true;
        seen.add(at);
      }
      return false;
    };
    const chain = found[0];
    const at = chain.findLastIndex(link => under(carrier, link));
    if (at < 0) return '';
    const next = chain[at + 1];
    const after = chain[at + 2];
    // Name only an existing bound carrier under the immediate next link, never an inferred control-twin mapping.
    const targets = next === undefined ? [] : [...bound].filter(bone => bone !== carrier && under(bone, next) && (after === undefined || !under(bone, after)));
    const rebind = targets.length === 1
      ? `try rebinding the lower segment on \`${carrier}\` to its existing carrier \`${targets[0]}\` under the next keyed link \`${next}\`, or `
      : '';
    return `; this breathing carrier is inside the keyed chain: binding it to ${hangName} can fail STRESS_OFF_CHAIN while passing TIP_OVER_ROOT; ${rebind}try moving \`${keyed}\`'s translate to ${hangName} or an ancestor; these options must be measured on this rig`;
  }

  /**
   * Which way the chain carrying a part runs at its tip (issues #231, #322), for
   * a part the scene declares `rises`: the bones its attachments are bound to in
   * the default skin (a mesh's weights, or its slot's bone); the leaves among
   * them — those with no other of them below — walked up the bone tree to the
   * first link of a chain `CHAIN_LAG` reads ({@link chainFigures}: two or more
   * rotate-keyed links, each under the one before at one period). Each chain so
   * found is read at its **last link** ({@link chainToward}), the end
   * `TIP_OVER_ROOT`'s tip half is the art of: from the link's setup-pose origin
   * along its `length` in rig.json on its world x axis — the extent the rig
   * stage turns a link to (issue #73) — or, a last link with no length, from the
   * link before's origin to its own, the last extent the skeleton states. Until
   * #322 it was the first link's origin to the last's, which reads a chain that
   * hangs and then rises — a folded arm — as down, and on a two-link chain read
   * the first link only. `{ none }`, the reason, when no leaf is under a chain,
   * when a last link runs as far across as along, or when the part's chains run
   * different ways.
   */
  function chainDirection(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string, origins: ReadonlyMap<string, SetupBone>): { toward: Toward; chains: string[] } | { none: string } {
    const { found, bound } = chainsCarrying(rig, motion, part);
    const boundText = [...bound].map((b) => `"${b}"`).join(', ') || 'no bone';
    if (found.length === 0) return { none: `it rides no chain: none of the bones it is bound to (${boundText}) is under a chain of rotate-keyed links` };
    const lengths = new Map<string, number>();
    for (const b of (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord)) if (typeof b.name === 'string' && typeof b.length === 'number' && b.length > 0) lengths.set(b.name, b.length);
    const read = found.map((c) => {
      const last = c[c.length - 1];
      const before = c[c.length - 2];
      const label = c.join(' > ');
      const z = origins.get(last);
      const len = lengths.get(last);
      if (z === undefined) return { label, toward: null, text: `${label}: no setup-pose origin for ${last} in the idle's geometry` };
      let dx: number;
      let dy: number;
      let how: string;
      if (len !== undefined) {
        if (z.a === undefined || z.c === undefined) return { label, toward: null, text: `${label}: no setup-pose axis (a, c) for its last link ${last} in the idle's geometry` };
        dx = len * z.a;
        dy = len * z.c;
        how = `its last link ${last}, from its origin along its length ${len},`;
      } else {
        const a = origins.get(before);
        if (a === undefined) return { label, toward: null, text: `${label}: no setup-pose origin for ${before} in the idle's geometry` };
        dx = z.x - a.x;
        dy = z.y - a.y;
        how = `its last link ${last}, which has no length, from ${before}'s origin to its own,`;
      }
      const toward = chainToward(dx, dy);
      return { label, toward, text: `${label}: ${how} ${toward === null ? 'runs as far across as along' : `runs ${toward}`} (${round3(dx)}, ${round3(dy)} world px)` };
    });
    const ways = [...new Set(read.map((r) => r.toward))];
    if (ways.length !== 1 || ways[0] === null) return { none: `its chains do not run one way at the tip: ${read.map((r) => r.text).join('; ')}` };
    return { toward: ways[0], chains: read.map((r) => r.text) };
  }

  /**
   * (3) Down every chain the phase lags and the amplitude does not shrink, read off motion.json's rotate tracks.
   *
   * Issue #245: a chain that carries a part the scene file declares `rests` ({@link chainsCarrying}) is held to the
   * opposite amplitude relation — non-increasing toward the tip, the tip moving no more than the root, as
   * `TIP_OVER_ROOT` holds the part. The lag is not relaxed: the declaration says how far the tip moves, not when.
   * The declared parts are the line's first figure (`declared_rests`), and the chains they hold, `resting_chains`,
   * follow it; a declared part no chain carries is named in neither. Without the field the line is the one written
   * before.
   */
  function chainLine(inp: Pick<CheckInputs, 'rig' | 'motion'>, problems: Problem[], declared: ChainRests = NO_CHAIN_RESTS): JudgementLine {
    const cf = chainFigures(inp.rig, inp.motion);
    const long = cf.chains.filter((c) => c.length >= 2);
    // Issue #245: each resting chain by its first link, with the declared parts that ride it, in the file's order.
    const resting = new Map<string, string[]>();
    for (const part of declared.rests) {
      for (const c of chainsCarrying(inp.rig, inp.motion, part).found) resting.set(c[0], [...(resting.get(c[0]) ?? []), part]);
    }
    const restingChains = long.filter((c) => resting.has(c[0].bone));
    const said = declared.rests.length === 0 ? {} : { declared_rests: [...declared.rests], resting_chains: restingChains.map((c) => c.map((l) => l.bone).join(' > ')) };
    if (cf.edges.length === 0 && long.length === 0) {
      return skip(`no idle "rotate" track sits under another at the same period${cf.unread.length > 0 ? ` (unread, not sampled sines: ${cf.unread.join(', ')})` : ''}, so there is no chain to lag`);
    }
    const violations: string[] = [];
    for (const e of cf.edges) {
      if (round3(e.step) < CHAIN_LAG_MIN_STEP) {
        const v = `"${e.child}" follows its keyed ancestor "${e.parent}" by ${fmt3(e.step)} cycle(s)`;
        violations.push(v);
        problems.push({ code: 'CHECK_CHAIN_LAG', object: `bone "${e.child}" under "${e.parent}"`, detail: chainStepDetail(e) });
      }
    }
    for (const c of long) {
      const rests = resting.get(c[0].bone);
      for (let i = 1; i < c.length; i++) {
        const a = round3(c[i - 1].reading.amp);
        const b = round3(c[i].reading.amp);
        if (rests !== undefined) {
          if (b > a) {
            violations.push(`"${c[i].bone}" swings ${fmt3(b)} over "${c[i - 1].bone}"'s ${fmt3(a)} in a chain declared resting`);
            problems.push({
              code: 'CHECK_CHAIN_LAG',
              object: `bone "${c[i].bone}" in the chain from "${c[0].bone}", which carries ${rests.map((n) => `"${n}"`).join(', ')}, declared rests by ${declared.path}`,
              detail: `amplitude ${fmt3(b)} above the link above's ${fmt3(a)}; non-increasing down the chain is required — the scene file's rests declares the tip at rest, so it moves no more than the root ("amps" shrink toward the tip)`,
            });
          }
          continue;
        }
        if (b < a) {
          violations.push(`"${c[i].bone}" swings ${fmt3(b)} under "${c[i - 1].bone}"'s ${fmt3(a)}`);
          problems.push({ code: 'CHECK_CHAIN_LAG', object: `bone "${c[i].bone}" in the chain from "${c[0].bone}"`, detail: `amplitude ${fmt3(b)} below the link above's ${fmt3(a)}; non-decreasing down the chain is required — "amps" grow toward the tip` });
        }
      }
    }
    const minStep = cf.edges.length === 0 ? null : round3(Math.min(...cf.edges.map((e) => e.step)));
    return {
      status: violations.length === 0 ? 'PASS' : 'FAIL',
      ...said,
      chains: long.map((c) => `${c.map((l) => l.bone).join(' > ')}: period ${round3(c[0].reading.period)}s, phase ${c.map((l) => fmt3(l.reading.phase)).join(' ')}, amp ${c.map((l) => fmt3(l.reading.amp)).join(' ')}`),
      lags: cf.edges.map((e) => `${e.parent} > ${e.child} ${e.step >= 0 ? '+' : ''}${fmt3(e.step)}`),
      min_step: minStep,
      step_floor: CHAIN_LAG_MIN_STEP,
      other_period: cf.otherPeriod.map((e) => `${e.parent} > ${e.child}`),
      unread: cf.unread,
      first_violation: violations[0] ?? null,
    };
  }

  return { hangBone, tipHang, offChainClause, chainRootsBelowArtClause, breathCarrier, breathingSegmentRemedy, chainDirection, chainLine };
}
