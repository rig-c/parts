import { checkRow } from './checkrow.ts';
import { join } from 'node:path';
import { type Problem, refuseIfAny } from './errors.ts';
import type { StretchAt } from './instruments.ts';
import type { PartRecord } from './parts.ts';
import type { BaseTag } from './tags.ts';
import type { JudgementLine, IdleGeometry } from './check.ts';
import { GEOMETRY_FILE, isRecord, readJson, round3, skip } from './check-motion-frames.ts';
import { LIMB_LINE, SWEEP_LINE, STRESS_LINE } from './check-motion-bars.ts';
import { readGeometry } from './check-motion-geometry.ts';

// ---------------------------------------------------------------------------
// a part on one chain, posed large (issue #347)
// ---------------------------------------------------------------------------


/** The first link's turns, degrees from its setup rotation (issue #347's card: ±90° and 180°), interim until limbs are declared. */
export const STRESS_TURNS: readonly number[] = [90, -90, 180];

/** The parts the line reads (issue #347): from a See-through layer of these tags. */
export const STRESS_TAGS: readonly BaseTag[] = ['handwear'];

/** The reading a part riding its chain rigidly gives: max(ratio, 1/ratio) of 1. */
export const STRESS_RIGID = 1;

/** The places the reading is held to {@link STRESS_RIGID} at: four, where the rigid parts' float32 noise (at most 9.0e-6 measured) rounds away. */
export const STRESS_PLACES = 4;

/** The stress render, under `--out`; removed before the stage returns. */
export const STRESS_SCRATCH = '_stress';

/** The animation one turn of one first link is posed by on the throwaway copy. */
export function stressAnimationName(link: string, turn: number): string {
  return `stress ${link} ${turn}`;
}

/**
 * The stress render's geometry, by animation: `frames.json` names each set's
 * directory and how many frames it wrote, and each `geometry.json` is read by
 * {@link readGeometry}. A set or a file missing is refused
 * (`CHECK_GEOMETRY_FILE`), every one at once.
 */
export function readStressSets(dir: string, named: readonly string[]): Map<string, IdleGeometry> {
  const problems: Problem[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const out = new Map<string, IdleGeometry>();
  for (const name of named) {
    const set = sets.find((x) => x.animation === name);
    if (set === undefined || typeof set.dir !== 'string' || typeof set.written !== 'number') {
      problems.push({ code: 'CHECK_GEOMETRY_FILE', object: join(dir, 'frames.json'), detail: `names no frame set for animation ${JSON.stringify(name)} with its directory and frame count; \`rigc render --geometry\` over the turned copy writes one per animation` });
      continue;
    }
    const path = join(dir, set.dir, GEOMETRY_FILE);
    const geo = readGeometry(path, set.written);
    if (geo === null) problems.push({ code: 'CHECK_GEOMETRY_FILE', object: path, detail: 'does not exist; `rigc render --geometry` writes it, and the stress line reads the part\'s posed mesh from it' });
    else out.set(name, geo);
  }
  refuseIfAny(problems);
  return out;
}

/** A part the line reads: its chain's links from the root, and the bones it is weighted to off that chain, each with how many of its vertices carry it and the largest weight. */
export interface StressPart {
  part: string;
  chain: string[];
  off_chain: Array<{ bone: string; vertices: number; of: number; largest_weight: number }>;
}

/** The parts a handwear tag names that the line reads, and those it does not with the reason. */
export interface StressPlan {
  read: StressPart[];
  notRead: Array<{ part: string; reason: string }>;
}

/**
 * Which handwear parts the line reads (see {@link STRESS_LINE}): a weighted
 * mesh whose bones ride exactly one chain of the idle; for each, the bones
 * off that chain — neither a link nor under one — with their vertex counts
 * and largest weight, read off `rig.json`'s default skin.
 */
export function stressPlanWith(
  chainsCarrying: typeof import('./check.ts').chainsCarrying,
  rig: Record<string, unknown>, motion: Record<string, unknown>, parts: readonly PartRecord[]): StressPlan {
  const read: StressPart[] = [];
  const notRead: StressPlan['notRead'] = [];
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  for (const p of parts) {
    // Issue #349: a limb segment is held to its one bone by LIMB_ONE_BONE, read off rig.json, so it turns rigidly by construction.
    if (p.limb !== undefined) {
      notRead.push({ part: p.name, reason: p.limb.band !== undefined ? `a hybrid joint band (config.limbs.${p.limb.name}), bound to its adjacent carriers by ${LIMB_LINE}; its declared range is read by ${SWEEP_LINE}, with no rigid-stretch promise` : `a limb segment (config.limbs.${p.limb.name}), held to its one bone "${p.limb.bone}" by ${LIMB_LINE}, so it turns rigidly by construction` });
      continue;
    }
    const onSlot = skin[p.name];
    const atts: unknown[] = isRecord(onSlot) ? (isRecord(onSlot[p.name]) ? [onSlot[p.name]] : Object.values(onSlot)) : [];
    const weighted = atts.filter((a): a is Record<string, unknown> & { weights: unknown[] } => isRecord(a) && Array.isArray(a.weights));
    if (weighted.length === 0) {
      notRead.push({ part: p.name, reason: 'it is not a weighted mesh, so it rides one bone whole and cannot stretch' });
      continue;
    }
    const { found } = chainsCarrying(rig, motion, p.name);
    if (found.length !== 1) {
      notRead.push({
        part: p.name,
        reason:
          found.length === 0
            ? 'its weights ride no chain the idle keys, so there is no chain to turn'
            : `its weights ride ${found.length} chains (${found.map((c) => `"${c[0]}"`).join(', ')}): turning one stretches the part toward the other by construction; a part riding one chain is read until a limbs block names each limb`,
      });
      continue;
    }
    const chain = found[0];
    const onChain = (b: string): boolean => {
      const seen = new Set<string>();
      for (let x: string | null = b; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
        if (chain.includes(x)) return true;
        seen.add(x);
      }
      return false;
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
    read.push({ part: p.name, chain, off_chain: [...off].map(([bone, e]) => ({ bone, vertices: e.vertices, of, largest_weight: e.largest })) });
  }
  return { read, notRead };
}

/** The throwaway copy's animations: one per first link and turn, a single `rotate` key at time 0, duration 0. */
export function stressAnimations(plan: StressPlan): Record<string, { duration: number; tracks: Array<{ bone: string; property: string; keys: Array<{ t: number; v: number[] }> }> }> {
  const out: ReturnType<typeof stressAnimations> = {};
  for (const r of plan.read) {
    for (const turn of STRESS_TURNS) out[stressAnimationName(r.chain[0], turn)] = { duration: 0, tracks: [{ bone: r.chain[0], property: 'rotate', keys: [{ t: 0, v: [turn] }] }] };
  }
  return out;
}

/** {@link STRESS_PLACES} places. */
function roundStress(x: number): number {
  const k = 10 ** STRESS_PLACES;
  return Math.round(x * k) / k;
}

/**
 * The line from the renders: `geometry` maps each stress animation to its
 * `geometry.json` read by {@link readGeometry}. Per part and turn, the
 * worst edge of the part's mesh; a reading above {@link STRESS_RIGID} at
 * {@link STRESS_PLACES} places is a `CHECK_STRESS_OFF_CHAIN` problem naming
 * the part, the link and turn, the edge, and the bones off the chain. SKIP,
 * with every part's reason, when no handwear part is read.
 */
export function stressLineWith(
  stretchFigures: typeof import('./instruments.ts').stretchFigures,
  stretchSeverity: typeof import('./instruments.ts').stretchSeverity,
  plan: StressPlan, geometry: (animation: string) => IdleGeometry, problems: Problem[]): JudgementLine {
  if (plan.read.length === 0) return skip(plan.notRead.map((n) => `"${n.part}": ${n.reason}`).join('; '));
  const rows: Array<Record<string, unknown>> = [];
  let worst: { part: string; link: string; turn: number; reading: number } | null = null;
  let failed = false;
  for (const r of plan.read) {
    const poses: Array<Record<string, unknown>> = [];
    for (const turn of STRESS_TURNS) {
      const name = stressAnimationName(r.chain[0], turn);
      const geo = geometry(name);
      const m = stretchFigures(
        geo.meshes.filter((x) => x.slot === r.part),
        geo.frames,
      );
      const seen = m.filter((x) => x.max !== null && x.min !== null);
      if (seen.length === 0) {
        poses.push({ ...checkRow('STRESS_OFF_CHAIN.per_part[].poses', 'part', false, [r.part]), turn, unmeasured: `the "${name}" render shows no mesh on slot "${r.part}"` });
        failed = true;
        problems.push({ code: `CHECK_${STRESS_LINE}`, object: `mesh "${r.part}" with "${r.chain[0]}" turned ${turn}°`, detail: `the "${name}" render shows no mesh on slot "${r.part}", so its stretch was not read; a part not read is not a pass` });
        continue;
      }
      let at: StretchAt | null = null;
      let reading = 0;
      for (const x of seen) {
        for (const s of [x.max as StretchAt, x.min as StretchAt]) {
          const v = stretchSeverity(s.ratio);
          if (v > reading) {
            reading = v;
            at = s;
          }
        }
      }
      const shown = roundStress(reading);
      const a = at as StretchAt;
      poses.push({ ...checkRow('STRESS_OFF_CHAIN.per_part[].poses', 'part', shown > STRESS_RIGID, [r.part]), turn, reading: shown, worst: { triangle: a.triangle, edge: a.edge, ratio: round3(a.ratio) } });
      if (worst === null || reading > worst.reading) worst = { part: r.part, link: r.chain[0], turn, reading };
      if (shown > STRESS_RIGID) {
        failed = true;
        const bones = r.off_chain.length === 0 ? 'no vertex is weighted off the chain, so a bone under the chain or the render moves it' : r.off_chain.map((o) => `"${o.bone}" (${o.vertices} of ${o.of} vertices, largest weight ${round3(o.largest_weight)})`).join(', ');
        problems.push({
          code: `CHECK_${STRESS_LINE}`,
          object: `mesh "${r.part}" with chain link "${r.chain[0]}" turned ${turn}°`,
          detail:
            `its worst edge, triangle ${a.triangle} edge ${a.edge.join('-')}, is ${round3(a.ratio)} times its rest length (max(ratio, 1/ratio) ${shown}); ${STRESS_RIGID.toFixed(STRESS_PLACES)}, the part turning rigidly with its chain, is required — ` +
            `it is weighted off the chain to ${bones}: a segment on ${r.off_chain.length === 1 ? `"${r.off_chain[0].bone}"` : 'each of those bones'} in meshes.${r.part}.segments pins the part while the chain turns; drop it, so the part rides its chain alone`,
        });
      }
    }
    rows.push({ ...checkRow('STRESS_OFF_CHAIN.per_part', 'part', poses.some(p => typeof p.reading === 'number' && p.reading > STRESS_RIGID), [r.part]), part: r.part, link: r.chain[0], links: r.chain.length, off_chain: r.off_chain.map((o) => ({ ...o, ...checkRow('STRESS_OFF_CHAIN.per_part[].off_chain', 'part', false, [r.part]), largest_weight: round3(o.largest_weight) })), poses });
  }
  const w = worst as { part: string; link: string; turn: number; reading: number } | null;
  return {
    status: failed ? 'FAIL' : 'PASS',
    tags: [...STRESS_TAGS],
    turns: [...STRESS_TURNS],
    parts_read: plan.read.length,
    reading: w === null ? null : roundStress(w.reading),
    worst: w === null ? null : { part: w.part, link: w.link, turn: w.turn },
    bar: STRESS_RIGID,
    per_part: rows,
    not_read: plan.notRead.map(r => ({ ...r, ...checkRow('STRESS_OFF_CHAIN.not_read', 'part', false, [r.part]) })),
  };
}
