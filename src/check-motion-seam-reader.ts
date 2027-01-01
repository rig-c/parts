import { join } from 'node:path';
import { checkRow } from './checkrow.ts';
import { jointContactReading } from './jointcontact.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { GEOMETRY_FILE, isRecord, readJson } from './check-motion-frames.ts';
import { SEAM_READING_FILE, SEAM_READING_SPEC, type MotionSeamPair, type MotionRootSetupRow, type MotionSeamRow, type MotionSeamHit, type MotionRootCells, type MotionSeamWorldKind, type MotionSeamWorldRow } from './check-motion-cells-model.ts';
import { localSeamSetDir, openingOverFloor, seamPairProblems, stockSeamCounts, stockSeamHit } from './check-motion-seam-input.ts';
import { motionSeamFinding } from './check-motion-seam-report.ts';

/**
 * A planted defect, for the suite's mutants only (`SO` controls in `selftest.ts`). Every caller in `src/` passes none.
 */
export interface MotionSeamPlant {
  /** Report every frame rigc names open, the one-cell cracks included: the floor removed. */
  noFloor?: true;
  /** Print the line's head and none of its WARN lines: the warning suppressed. */
  silent?: true;
}

export type RootDrawOrderReader = (pair: MotionSeamPair, animation: string, index: number, time: number | undefined) => 'a' | 'b';

/** Geometry attachments are the stock poser's resolved draw order on that frame, back to front. */
export function motionRootDrawOrderReader(rendered: string): RootDrawOrderReader {
  const animations = new Map<string, Map<number, { time: number; slots: string[] }>>();
  return (pair, animation, index, time) => {
    const fail = (detail: string): never => {
      refuseIfAny([{ code: 'FRAMES_SIDECAR', object: pair.pair + ' in ' + animation + ' frame ' + index,
        detail: 'body-root resolved draw order unavailable: ' + detail }]);
      throw new Error('unreachable');
    };
    let frames = animations.get(animation);
    if (frames === undefined) {
      const problems: Problem[] = [];
      const sidecar = readJson(join(rendered, 'frames.json'), problems);
      const sets = Array.isArray(sidecar?.sets) ? sidecar.sets.filter(isRecord).filter(v => v.animation === animation) : [];
      const set = sets[0];
      if (sets.length !== 1 || !localSeamSetDir(set.dir)) return fail('one local animation directory required');
      const geometry = readJson(join(rendered, set.dir, GEOMETRY_FILE), problems);
      refuseIfAny(problems);
      if (geometry?.animation !== animation || !Array.isArray(geometry.frames)) return fail('same-animation geometry required');
      frames = new Map();
      for (const value of geometry.frames) {
        if (!isRecord(value) || typeof value.index !== 'number' || !Number.isSafeInteger(value.index) || value.index < 0 ||
          typeof value.time !== 'number' || !Number.isFinite(value.time) || value.time < 0 ||
          !Array.isArray(value.attachments) || value.attachments.some(v => !isRecord(v) || typeof v.slot !== 'string')) return fail('finite frame identity and attachment roster required');
        const slots = value.attachments.map(v => String((v as Record<string, unknown>).slot));
        if (new Set(slots).size !== slots.length || frames.has(Number(value.index))) return fail('duplicate frame or slot');
        frames.set(Number(value.index), { time: value.time, slots });
      }
      animations.set(animation, frames);
    }
    const frame = frames.get(index);
    if (frame === undefined || frame.time !== time) return fail('raw and geometry frame time differ');
    const a = frame.slots.indexOf(pair.a), b = frame.slots.indexOf(pair.b);
    if (a < 0 || b < 0 || a === b) return fail('both named pair slots required exactly once');
    return a < b ? 'a' : 'b';
  };
}

type SeamHitRead = MotionSeamHit;

/**
 * The rows of one `rigc render --seam` run over every animation: `frames.json`
 * names each set's directory, each `seam.json` (`rigc-seam/1`) its pairs in
 * the flag's order. Refuses (`FRAMES_SIDECAR`), every problem at once, a set or
 * file that is missing, a file that is not the animation's or not at the rate
 * asked, a pair out of the flag's order, and a field of the wrong shape.
 */
export function readMotionSeams(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[], plant: MotionSeamPlant = {}, worldRows?: MotionSeamWorldRow[], drawOrderReader?: RootDrawOrderReader): MotionSeamRow[] {
  return readSeamRows(dir, animations, fps, pairs, plant, worldRows, false, drawOrderReader);
}

/** The same stock seam reader, restricted to one canonical setup-only frame. */
export function readMotionRootSetup(dir: string, fps: number, pairs: readonly MotionSeamPair[]): MotionRootSetupRow[] {
  const problems: Problem[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const set = sets[0];
  if (sidecar?.spec !== 'rigc-frames/1' || !Array.isArray(sidecar.sets) || sidecar.sets.length !== 1 ||
    sets.length !== 1 || set.animation !== null || set.fps !== fps || set.sampled !== 1 || set.written !== 1 ||
    set.stride !== 1 || set.duration !== 0 || !localSeamSetDir(set.dir)) {
    problems.push({ code: 'FRAMES_SIDECAR', object: join(dir, 'frames.json'),
      detail: 'requires exactly one stock setup-only set: animation null, sampled/written/stride 1, duration 0, the requested fps and a local directory; unavailable is not zero overlap' });
  }
  refuseIfAny(problems);
  const rows = readSeamRows(dir, ['setup'], fps, pairs, {}, undefined, true);
  for (const row of rows) if (row.drawn !== 1 || (row.banded !== 0 && row.banded !== 1) || row.status !== (row.banded === 1 ? 'read' : 'skip')) {
    problems.push({ code: 'FRAMES_SIDECAR', object: row.pair,
      detail: 'setup seam requires both drawings on its one frame, banded 0/1 and matching skip/read; an absent drawing is not zero overlap' });
  }
  refuseIfAny(problems);
  return rows.map(({ pair, drawn, banded, status }) => ({ pair, drawn, banded, status }));
}

function readSeamRows(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[], plant: MotionSeamPlant = {}, worldRows?: MotionSeamWorldRow[], setup = false, drawOrderReader?: RootDrawOrderReader): MotionSeamRow[] {
  const problems = seamPairProblems(pairs);
  refuseIfAny(problems);
  const bad = (object: string, detail: string): void => {
    problems.push({ code: 'FRAMES_SIDECAR', object, detail });
  };
  const rows: MotionSeamRow[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  for (const animation of animations) {
    const rawAnimation = setup ? null : animation;
    const matches = sets.filter(x => x.animation === rawAnimation);
    const set = matches[0];
    if (set === undefined || typeof set.dir !== 'string') {
      bad(join(dir, 'frames.json'), `names no frame set for animation ${JSON.stringify(animation)}; \`rigc render --seam\` over the build writes one per animation`);
      continue;
    }
    if (matches.length !== 1 || !localSeamSetDir(set.dir)) {
      bad(join(dir, 'frames.json'), `animation ${JSON.stringify(animation)} requires one frame set with a relative local directory; found ${matches.length} set(s), directory ${JSON.stringify(set.dir)}`);
      continue;
    }
    const path = join(dir, set.dir, SEAM_READING_FILE);
    const file = readJson(path, problems);
    if (file === null) continue;
    if (file.spec !== SEAM_READING_SPEC) bad(path, `spec is ${JSON.stringify(file.spec)}; "${SEAM_READING_SPEC}" is required`);
    if (file.animation !== rawAnimation) bad(path, `animation is ${JSON.stringify(file.animation)}; ${JSON.stringify(rawAnimation)} is required`);
    if (file.fps !== fps) bad(path, `fps is ${JSON.stringify(file.fps)}; ${fps}, the rate asked for, is required`);
    const read = Array.isArray(file.pairs) ? file.pairs : [];
    if (read.length !== pairs.length) bad(path, `holds ${read.length} pair(s); the ${pairs.length} asked for, in the flag's order, are required`);
    pairs.forEach((want, i) => {
      const p = read[i];
      const at = `${path} pairs[${i}]`;
      if (!isRecord(p) || p.a !== want.a || p.b !== want.b) {
        bad(at, `is ${JSON.stringify(isRecord(p) ? `${String(p.a)}|${String(p.b)}` : p)}; "${want.pair}", the flag's entry ${i}, is required`);
        return;
      }
      const opensRaw = p.opens;
      if (!stockSeamCounts(p) || !Array.isArray(opensRaw) ||
          !opensRaw.every((v): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) ||
          new Set(opensRaw).size !== opensRaw.length) {
        bad(at, 'is not { a, b, drawn, banded, status, opens, maxPx, gap, ghost } as rigc-seam/1 writes it');
        return;
      }
      const over = new Map<number, number>();
      let rootWorst: MotionSeamRow['worst'];
      let warnWorst: MotionSeamRow['worst'];
      const rootFrames = new Set<number>();
      const cells: MotionRootCells[] = [];
      const kinds: Record<'gap' | 'ghost', MotionSeamWorldKind> = { gap: { max_px: 0, worst: null }, ghost: { max_px: 0, worst: null } };
      for (const kind of ['gap', 'ghost'] as const) {
        const k = p[kind];
        const frames = isRecord(k) && Array.isArray(k.frames) ? k.frames.map(stockSeamHit) : null;
        if (frames === null || frames.some(h => h === null) || new Set(frames.map(h => h?.index)).size !== frames.length) {
          bad(`${at} ${kind}`, 'is not { frames: [{ index, px, cell, box }…], spans, worst } as rigc-seam/1 writes it');
          return;
        }
        const hits = frames as SeamHitRead[];

        const worst = hits.reduce<MotionSeamHit | null>((best, h) => best === null || h.px > best.px || (h.px === best.px && h.index < best.index) ? h : best, null);
        kinds[kind] = { max_px: worst?.px ?? 0, worst };
        // Existing internal pairs retain their original maximum-kind warning and floor.
        for (const h of hits) if (want.root === undefined && (plant.noFloor === true || openingOverFloor(h))) {
          over.set(h.index, Math.max(over.get(h.index) ?? 0, h.px));
          if (warnWorst === undefined || h.px > warnWorst.px || (h.px === warnWorst.px && h.index < warnWorst.index)) warnWorst = { ...h, kind };
        }
      }
      if (want.root !== undefined && !setup) {
        const partitions = new Map<string, SeamHitRead[]>();
        for (const name of ['gap', 'ghost', 'gapOpen', 'gapCovered', 'ghostA', 'ghostB']) {
          const value = p[name];
          const hits = isRecord(value) && Array.isArray(value.frames) ? value.frames.map(stockSeamHit) : null;
          if (hits === null || hits.some(h => h === null)) { bad(at + ' ' + name, 'requires stock per-frame cell partitions from rig-c >=2.69.0'); return; }
          if (new Set(hits.map(h => h?.index)).size !== hits.length) {
            bad(at + ' ' + name, 'requires unique nonnegative frame indices, positive whole counts and finite boxes'); return;
          }
          if (!isRecord(value) || !Array.isArray(value.frames) || value.frames.some(v => !isRecord(v) || typeof v.time !== 'number' || !Number.isFinite(v.time) || v.time < 0)) {
            bad(at + ' ' + name, 'requires the actual finite stock frame time'); return;
          }
          partitions.set(name, hits as SeamHitRead[]);
        }
        for (const hits of partitions.values()) for (const h of hits) rootFrames.add(h.index);
        for (const index of [...rootFrames].sort((a, b) => a - b)) {
          const hit = (name: string): SeamHitRead | undefined => partitions.get(name)?.find(h => h.index === index);
          const count = (name: string): number => hit(name)?.px ?? 0;
          if (count('gapOpen') + count('gapCovered') !== count('gap') || count('ghostA') + count('ghostB') !== count('ghost')) {
            bad(at + ' frame ' + index, 'gapOpen + gapCovered must equal gap and ghostA + ghostB must equal ghost'); continue;
          }
          const raw = hit('gap') ?? hit('ghost');
          const source = ['gap', 'ghost'].flatMap(name => {
            const value = p[name]; return isRecord(value) && Array.isArray(value.frames) ? value.frames.filter(v => isRecord(v) && v.index === index) : [];
          })[0];
          const time = isRecord(source) && typeof source.time === 'number' ? source.time : undefined;
          const coherent = [...partitions].every(([name, hits]) => {
            const h = hits.find(h => h.index === index);
            if (h === undefined) return true;
            const value = p[name];
            const record = isRecord(value) && Array.isArray(value.frames) ? value.frames.find(v => isRecord(v) && v.index === index) : undefined;
            return isRecord(record) && record.time === time && h.cell === raw?.cell;
          });
          if (!coherent) { bad(at + ' frame ' + index, 'all raw and partition hits must share the actual frame time and stock cell size'); continue; }

          const hasGhost = count('ghost') > 0;
          const under = hasGhost ? drawOrderReader?.(want, animation, index, time) ?? null : null;
          if (hasGhost && under !== 'a' && under !== 'b') { bad(at + ' frame ' + index, 'resolved per-frame draw-order reader required for ghost ownership'); continue; }
          const underHit = under === null ? undefined : hit(under === 'a' ? 'ghostA' : 'ghostB');
          // Visibility changes the count, not the existing raw kind's floor.
          // With both kinds contributing, their original raw boxes are united.
          const counted = count('gapOpen') + (underHit?.px ?? 0);
          const bounds = [count('gapOpen') > 0 ? hit('gap') : undefined, underHit === undefined ? undefined : hit('ghost')].filter((h): h is SeamHitRead => h !== undefined);
          const cell = raw?.cell ?? 0;
          const box: MotionSeamHit['box'] | undefined = bounds.length === 0 ? undefined : [Math.min(...bounds.map(h => h.box[0])), Math.min(...bounds.map(h => h.box[1])), Math.max(...bounds.map(h => h.box[2])), Math.max(...bounds.map(h => h.box[3]))];
          const floor = box === undefined ? undefined : Math.round(Math.max(box[2] - box[0], box[3] - box[1]) / cell);
          if (!Number.isSafeInteger(counted) || (floor !== undefined && !Number.isFinite(floor))) {
            bad(at + ' frame ' + index, 'combined root count and box floor must be finite, with a safe whole cell count'); continue;
          }
          cells.push({ index, gap: count('gap'), gapOpen: count('gapOpen'), gapCovered: count('gapCovered'), ghostA: count('ghostA'), ghostB: count('ghostB'),
            under, underGhost: underHit?.px ?? 0, overGhost: count('ghost') - (underHit?.px ?? 0), counted,
            ...(box === undefined ? {} : { floor, floor_box: box }) });
          if (box === undefined || raw === undefined) continue;
          const h = { index, px: counted, cell, box };
          if (plant.noFloor === true || openingOverFloor(h)) {
            over.set(index, counted);
            if (rootWorst === undefined || counted > rootWorst.px || (counted === rootWorst.px && index < rootWorst.index)) rootWorst = { ...h, kind: underHit === undefined ? 'gapOpen' : hit('gapOpen') === undefined ? 'underGhost' : 'gapOpen+underGhost' };
          }
        }
      }
      const contact = setup ? undefined : jointContactReading(p.jointContact, want.joints ?? [], set.written ?? set.sampled, at, problems);
      if (contact === null) return;
      worldRows?.push({ ...checkRow('SEAM_OVER_MOTION.worlds.*.rows', 'pair', false, [want.a, want.b]), pair: want.pair, animation, status: p.status, drawn: p.drawn, banded: p.banded, gap: kinds.gap, ghost: kinds.ghost });
      const opens = [...over.keys()].sort((x, y) => x - y);
      rows.push({
        ...checkRow('SEAM_OVER_MOTION.rows', 'pair', motionSeamFinding(want.root !== undefined, p.status, p.banded, opens.length), [want.a, want.b]),
        pair: want.pair,
        animation,
        ...(setup ? {} : { joint_contact: contact === undefined ? undefined : { ...contact, reasons: contact.reasons.map(r => ({ ...r, ...checkRow('SEAM_OVER_MOTION.rows[].joint_contact.reasons', 'pair', false, [want.a, want.b]) })) } }),
        status: p.status,
        drawn: p.drawn,
        banded: p.banded,
        opens,
        px: opens.map((f) => over.get(f) ?? 0),
        max_px: opens.reduce((m, f) => Math.max(m, over.get(f) ?? 0), 0),
        under_floor: (want.root === undefined ? opensRaw : [...rootFrames].filter(f => cells.some(c => c.index === f && c.counted > 0))).filter((f) => !over.has(f)),
        ...(rootWorst === undefined ? {} : { worst: rootWorst }),
        ...(warnWorst === undefined || setup ? {} : { worst: warnWorst }),
        ...(want.root === undefined ? {} : { cells: cells.map(r => ({ ...r, ...checkRow('SEAM_OVER_MOTION.rows[].cells', 'pair', false, [want.a, want.b]) })) }),
      });
    });
  }
  refuseIfAny(problems);
  return rows;
}
