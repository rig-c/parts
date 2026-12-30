import { edgeLength } from './length.ts';

// ---------------------------------------------------------------------------
// sines and chains, off motion.json
// ---------------------------------------------------------------------------

export interface SineReading {
  period: number;
  /** |amplitude|: a sine's sign is a half-cycle of phase, and the keys cannot tell the two apart. */
  amp: number;
  /** Cycles, in [0, 1): `v = base + amp sin(2 pi (t / period - phase))`. */
  phase: number;
}

interface Key {
  t: number;
  v: number[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function sampledKey(k: unknown): k is Key {
  return isRecord(k) && Object.hasOwn(k, 't') && Number.isFinite(k.t) &&
    Object.hasOwn(k, 'v') && Array.isArray(k.v) && Object.hasOwn(k.v, 0) && Number.isFinite(k.v[0]);
}

function keysOf(track: Record<string, unknown>): Key[] | null {
  if (!Object.hasOwn(track, 'keys')) return null;
  const ks = track.keys;
  if (!Array.isArray(ks)) return null;
  const out: Key[] = [];
  for (const k of ks) {
    if (!sampledKey(k)) return null;
    out.push(k);
  }
  return out;
}

/**
 * Read a track as the sampled sine `src/motion.ts` writes: keys at equal steps
 * from 0 to the idle's duration, last equal to first. The fundamental is the
 * strongest bin of the discrete Fourier transform of the first n keys; its
 * magnitude is the amplitude and its argument the phase. Null for a track that
 * is not sampled that way (a hand-authored curve) — it is listed as unread,
 * never guessed at.
 */
export function readSine(keys: readonly Key[], duration: number): SineReading | null {
  const n = keys.length - 1;
  if (n < 3 || !Number.isFinite(duration) || duration <= 0) return null;
  for (let k = 0; k <= n; k++) {
    if (!Object.hasOwn(keys, k) || !sampledKey(keys[k]) || Math.abs(keys[k].t - (duration * k) / n) > 1e-6) return null;
  }
  if (keys[0].t !== 0) return null;
  const v = keys.slice(0, n).map((k) => k.v[0]);
  let best = { j: 0, a: 0, b: 0, mag: 0 };
  for (let j = 1; j < n / 2; j++) {
    let a = 0;
    let b = 0;
    for (let k = 0; k < n; k++) {
      a += v[k] * Math.sin((2 * Math.PI * j * k) / n);
      b += v[k] * Math.cos((2 * Math.PI * j * k) / n);
    }
    a *= 2 / n;
    b *= 2 / n;
    const mag = edgeLength(a, b);
    if (mag > best.mag) best = { j, a, b, mag };
  }
  if (best.j === 0) return null;
  // v = A sin(x - psi) = A cos(psi) sin x - A sin(psi) cos x, so a = A cos psi and b = -A sin psi.
  const psi = Math.atan2(-best.b, best.a);
  const phase = (((psi / (2 * Math.PI)) % 1) + 1) % 1;
  return { period: duration / best.j, amp: best.mag, phase };
}

/** A phase difference in cycles, folded into (-1/4, 1/4]: the sign of a sine is half a cycle, so a lag is only readable modulo half a cycle. */
export function lagStep(from: number, to: number): number {
  let d = (((to - from) % 0.5) + 0.5) % 0.5;
  if (d > 0.25) d -= 0.5;
  return d;
}

export interface ChainLink {
  bone: string;
  reading: SineReading;
}

export interface ChainEdge {
  parent: string;
  child: string;
  /** {@link lagStep} of the two phases below. */
  step: number;
  /** The phases the step was folded from, as {@link readSine} returns them (issue #580): a negative amplitude already read as amplitude > 0 at phase + 0.5. */
  parentPhase: number;
  childPhase: number;
}

export interface ChainFigures {
  /** Unbranched runs of rotate-keyed bones, each link the keyed child of the one before at the same period. */
  chains: ChainLink[][];
  /** Every keyed bone under a keyed ancestor of the same period: the lag from that ancestor. */
  edges: ChainEdge[];
  /** Keyed bones under a keyed ancestor of another period: their phases are not comparable. */
  otherPeriod: Array<{ parent: string; child: string }>;
  /** Rotate-keyed bones whose track is not a sampled sine, or that carry more than one rotate track. */
  unread: string[];
}

/**
 * The rotate channels of the idle, read as sines and arranged by the rig's
 * bone tree. Only bone tracks and group tracks with property `rotate` are
 * read; a group track keys each of its members.
 */
export function chainFigures(rig: Record<string, unknown>, motion: Record<string, unknown>): ChainFigures {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string') as Array<Record<string, unknown> & { name: string }>;
  const order = new Map(bones.map((b, i) => [b.name, i]));
  const parent = new Map(bones.map((b) => [b.name, typeof b.parent === 'string' ? b.parent : null]));
  const anims = isRecord(motion.animations) ? motion.animations : {};
  const idle = isRecord(anims.idle) ? anims.idle : {};
  const duration = typeof idle.duration === 'number' ? idle.duration : 0;
  const groups = isRecord(motion.groups) ? motion.groups : {};
  const tracksOn = new Map<string, Key[][]>();
  const unreadable = new Set<string>();
  for (const t of Array.isArray(idle.tracks) ? idle.tracks.filter(isRecord) : []) {
    if (t.property !== 'rotate') continue;
    const targets = typeof t.bone === 'string' ? [t.bone] : typeof t.group === 'string' && Array.isArray(groups[t.group]) ? (groups[t.group] as unknown[]).filter((m): m is string => typeof m === 'string') : [];
    const keys = keysOf(t);
    for (const b of targets) {
      if (keys === null) unreadable.add(b);
      else tracksOn.set(b, [...(tracksOn.get(b) ?? []), keys]);
    }
  }
  const reading = new Map<string, SineReading>();
  for (const [b, ts] of tracksOn) {
    const r = ts.length === 1 ? readSine(ts[0], duration) : null;
    if (r === null) unreadable.add(b);
    else reading.set(b, r);
  }
  const byOrder = (a: string, b: string): number => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity) || (a < b ? -1 : a > b ? 1 : 0);
  const keyed = [...reading.keys()].sort(byOrder);
  const keyedParent = new Map<string, string | null>();
  for (const b of keyed) {
    let p = parent.get(b) ?? null;
    const seen = new Set<string>();
    while (p !== null && !reading.has(p) && !seen.has(p)) {
      seen.add(p);
      p = parent.get(p) ?? null;
    }
    keyedParent.set(b, p !== null && reading.has(p) ? p : null);
  }
  const kids = new Map<string, string[]>();
  for (const b of keyed) {
    const p = keyedParent.get(b) ?? null;
    if (p !== null) kids.set(p, [...(kids.get(p) ?? []), b]);
  }
  const samePeriod = (a: string, b: string): boolean => Math.abs((reading.get(a) as SineReading).period - (reading.get(b) as SineReading).period) < 1e-9;
  const edges: ChainEdge[] = [];
  const otherPeriod: Array<{ parent: string; child: string }> = [];
  for (const b of keyed) {
    const p = keyedParent.get(b) ?? null;
    if (p === null) continue;
    if (samePeriod(p, b)) {
      const from = (reading.get(p) as SineReading).phase;
      const to = (reading.get(b) as SineReading).phase;
      edges.push({ parent: p, child: b, step: lagStep(from, to), parentPhase: from, childPhase: to });
    } else otherPeriod.push({ parent: p, child: b });
  }
  const continues = (b: string): string | null => {
    const k = kids.get(b) ?? [];
    return k.length === 1 && samePeriod(b, k[0]) ? k[0] : null;
  };
  const chains: ChainLink[][] = [];
  for (const b of keyed) {
    const p = keyedParent.get(b) ?? null;
    if (p !== null && continues(p) === b) continue;
    const links: ChainLink[] = [];
    let cur: string | null = b;
    while (cur !== null) {
      links.push({ bone: cur, reading: reading.get(cur) as SineReading });
      cur = continues(cur);
    }
    chains.push(links);
  }
  return { chains, edges, otherPeriod, unread: [...unreadable].sort(byOrder) };
}

// ---------------------------------------------------------------------------
// the blink
// ---------------------------------------------------------------------------

export interface BlinkTrack {
  /** How the track names what it keys, as motion.json spells it. */
  target: { bone: string } | { group: string };
  /** The smallest `scaley` it keys — the closed eye. */
  closed: number;
  /** One contiguous run of keys at that value, never spanning an open interval. */
  window: [number, number];
}

/**
 * The bones an eye part's slot is moved by through `scaley` without changing
 * shape: the slot's bone, and each ancestor it sits at the origin of (local
 * x = y = 0) — which is how a control bone is attached, so a blink moved to a
 * control is found without reading its name.
 */
export function eyeBones(rig: Record<string, unknown>, slotBones: readonly string[]): Set<string> {
  const bones = new Map((Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).map((b) => [String(b.name), b]));
  const out = new Set<string>();
  for (const s of slotBones) {
    let cur: string | null = s;
    while (cur !== null && !out.has(cur)) {
      out.add(cur);
      const b = bones.get(cur);
      if (b === undefined || (b.x ?? 0) !== 0 || (b.y ?? 0) !== 0) break;
      cur = typeof b.parent === 'string' ? b.parent : null;
    }
  }
  return out;
}

/** The idle's `scaley` tracks on the eye bones (directly or through a group) that go below their first key: the blink. */
export function blinkTracks(motion: Record<string, unknown>, eyes: ReadonlySet<string>): BlinkTrack[] {
  const anims = isRecord(motion.animations) ? motion.animations : {};
  const idle = isRecord(anims.idle) ? anims.idle : {};
  const groups = isRecord(motion.groups) ? motion.groups : {};
  const out: BlinkTrack[] = [];
  for (const t of Array.isArray(idle.tracks) ? idle.tracks.filter(isRecord) : []) {
    if (t.property !== 'scaley') continue;
    let target: BlinkTrack['target'] | null = null;
    if (typeof t.bone === 'string' && eyes.has(t.bone)) target = { bone: t.bone };
    else if (typeof t.group === 'string' && Array.isArray(groups[t.group]) && (groups[t.group] as unknown[]).some((m) => typeof m === 'string' && eyes.has(m))) target = { group: t.group };
    const keys = keysOf(t);
    if (target === null || keys === null || keys.length === 0) continue;
    const closed = Math.min(...keys.map((k) => k.v[0]));
    if (!(closed < keys[0].v[0])) continue;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].v[0] !== closed) continue;
      const from = keys[i].t;
      while (i + 1 < keys.length && keys[i + 1].v[0] === closed) i++;
      out.push({ target, closed, window: [from, keys[i].t] });
    }
  }
  return out;
}
