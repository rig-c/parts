import { isAbsolute, join } from 'node:path';
import type { RigSpec as RigcRigSpec } from '@rig-c/core/rig';
import { expandStops } from '@rig-c/core/stop';
import { seamPoseFrame, seamStaticRange } from './motionseampose.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { PartsFile } from './parts.ts';
import type { FrameSet, IdleGeometry } from './check.ts';
import { GEOMETRY_FILE, isRecord, readJson, readFrameSet } from './check-motion-frames.ts';
import { SEAM_READING_FILE, type MotionSeamPair, type MotionSeamRow } from './check-motion-cells-model.ts';
import { boneTrackOf, geometryProblem, readGeometry } from './check-motion-geometry.ts';

/** Enrich active non-root WARNs only, using the SAME seam render and raw hit time. */
export function enrichMotionSeamPoses(dir: string, rig: Record<string, unknown>, parts: PartsFile | null, pairs: readonly MotionSeamPair[], rows: MotionSeamRow[]): void {
  const wanted = rows.filter(row => row.opens.length > 0 && pairs.some(pair => pair.pair === row.pair && pair.root === undefined));
  if (wanted.length === 0) return;
  const problems: Problem[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  refuseIfAny(problems);
  const sets = Array.isArray(sidecar?.sets) ? sidecar.sets.filter(isRecord) : [];
  // Slots/weights already bind drawn stop links; resolve their ancestry in the same graph rig-c compiles.
  const expanded = Array.isArray(rig.stops) ? (expandStops(rig as unknown as RigcRigSpec, 'rig.json') as unknown as Record<string, unknown>) : rig;
  const bones = (Array.isArray(expanded.bones) ? expanded.bones : []).filter(isRecord);
  const skin = isRecord(rig.skins) && isRecord(rig.skins.default) ? rig.skins.default : {};
  const cache = new Map<string, { geometry: Record<string, unknown>; seam: Record<string, unknown>; cohort: FrameSet; parsed: IdleGeometry }>();
  for (const row of wanted) {
    const h = row.worst;
    if (h === undefined) geometryProblem(row.pair, 'above-floor WARN has no worst raw hit');
    const matches = sets.filter(set => set.animation === row.animation);
    const set = matches[0];
    if (matches.length !== 1 || typeof set.dir !== 'string' || isAbsolute(set.dir) || set.dir.split(/[\\/]/).includes('..')) geometryProblem(row.animation, 'one local same-animation frame set required for WARN pose');
    let data = cache.get(row.animation);
    if (data === undefined) {
      const geometry = readJson(join(dir, String(set.dir), GEOMETRY_FILE), problems);
      const seam = readJson(join(dir, String(set.dir), SEAM_READING_FILE), problems);
      refuseIfAny(problems);
      if (geometry === null || seam === null || !Array.isArray(geometry.frames) || geometry.frames.length !== set.written) geometryProblem(row.animation, 'stock seam geometry frame count differs from frames.json');
      const cohort = readFrameSet(join(dir, String(set.dir)));
      const parsed = readGeometry(join(dir, String(set.dir), GEOMETRY_FILE), cohort.written);
      if (parsed === null) geometryProblem(row.animation, 'same-render geometry is missing');
      data = { geometry, seam, cohort, parsed };
      cache.set(row.animation, data);
    }
    const rawPairs = Array.isArray(data.seam.pairs) ? data.seam.pairs.filter(isRecord) : [];
    const pair = pairs.find(p => p.pair === row.pair);
    const raw = rawPairs.find(p => p.a === pair?.a && p.b === pair?.b);
    const kind = raw?.[h.kind];
    const hits = isRecord(kind) && Array.isArray(kind.frames) ? kind.frames.filter(isRecord) : [];
    const hitsAt = hits.filter(hit => hit.index === h.index && hit.px === h.px && hit.cell === h.cell && JSON.stringify(hit.box) === JSON.stringify(h.box));
    const time = hitsAt[0]?.time;
    if (hitsAt.length !== 1 || typeof time !== 'number' || !Number.isFinite(time)) geometryProblem(row.pair, 'one matching worst raw hit with actual finite time required');
    const rawFrames = (data.geometry.frames as unknown[]).filter(isRecord);
    const frame = rawFrames.find(f => f.index === h.index);
    const shown = Array.isArray(frame?.attachments) ? frame.attachments.filter(isRecord) : [];
    const carriers = new Set<string>();
    for (const name of [pair?.a, pair?.b]) {
      const active = shown.filter(a => a.slot === name);
      const onValue = typeof name === 'string' ? skin[name] : undefined;
      const on = isRecord(onValue) ? onValue : {};
      const attachment = active.length === 1 && typeof active[0].attachment === 'string' ? on[active[0].attachment] : undefined;
      if (!isRecord(attachment)) geometryProblem(row.pair, `slot "${String(name)}": active default-skin drawing unavailable at worst frame`);
      if (Array.isArray(attachment.weights)) {
        const weights = attachment.weights.flatMap(v => Array.isArray(v) ? v.filter(isRecord) : []);
        for (const w of weights) if (typeof w.bone === 'string' && typeof w.weight === 'number' && w.weight > 0) carriers.add(w.bone);
      } else {
        const slot = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).find(sl => sl.name === name);
        if (typeof slot?.bone !== 'string') geometryProblem(row.pair, `slot "${String(name)}": no declared bone`);
        carriers.add(slot.bone);
      }
    }
    if (carriers.size === 0) geometryProblem(row.pair, 'no positive-weight or rigid carrier at worst frame');
    const ancestry = new Set<string>();
    for (const carrier of carriers) {
      const seen = new Set<string>();
      let next: string | undefined = carrier;
      while (next !== undefined) {
        if (seen.has(next)) geometryProblem(row.pair, `cycle in carrier path at "${next}"`);
        seen.add(next);
        ancestry.add(next);
        const named = bones.filter(b => b.name === next);
        if (named.length !== 1) geometryProblem(row.pair, `carrier "${next}": one declared bone required`);
        next = typeof named[0].parent === 'string' ? named[0].parent : undefined;
      }
    }
    const joints = bones.filter(b => typeof b.name === 'string' && ancestry.has(b.name)).map(b => {
      const ranges = parts?.parts.flatMap(p => {
        const limb = p.limb;
        return limb !== undefined && limb.bone === b.name && limb.range !== undefined ? [limb.range] : [];
      }) ?? [];
      return { bone: String(b.name), parent: typeof b.parent === 'string' ? b.parent : null,
        inherit: typeof b.inherit === 'string' ? b.inherit : 'normal', ...seamStaticRange(ranges) };
    });
    for (const joint of joints) {
      const track = boneTrackOf(data.parsed, join(dir, String(set.dir), GEOMETRY_FILE), data.cohort, joint.bone);
      if (typeof track === 'string') geometryProblem(row.pair, track);
    }
    row.pose_at_worst = seamPoseFrame(data.geometry, row.animation, h.index, time, data.cohort, joints);
  }
}
