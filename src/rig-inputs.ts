import { baseAnchorProblems, orderedBaseAnchor } from './baseanchor.ts';
import { type CharacterConfig, type Point } from './config.ts';
import { DEFAULT_BUST_BONE_L, DEFAULT_BUST_BONE_R, explicitSlotBones, explicitWeightRows, regionBone, weightsABone } from './config-model.ts';
import { explicitBoneNames } from './config-binding.ts';
import { foldName, type Problem, refuseIfAny } from './errors.ts';
import { recordedFocusProblems } from './setfocus.ts';
import { BLINK, blinkSpan, blinkTimes, IDLE_FPS } from './motion.ts';
import { type PartsFile } from './parts.ts';
import { type Raster } from './raster/index.ts';
import { pyRound } from './round.ts';
import { type Segment } from './weights.ts';
import { STILL_SUFFIX } from './rig-model.ts';
import { alphaCount, opaqueCount } from './rig-mesh.ts';
import { collectBones } from './rig-frames.ts';
import { blinkHoldProblems } from './rig-sets.ts';

/** Issue #671: the MIGRATION entry for 1.37.0's arm split (#490), by its heading's anchor. */
export const ARM_SPLIT_MIGRATION = 'docs/MIGRATION.md#after-1370-merged-arm-layers-are-split-issue-490';
/** Issue #671: the command that adds only what a config lacks for the arm split's parts: their plan rows and their entries. */
export const ARM_SPLIT_REMEDY = 'rig-parts propose --parts <parts> --source <painting> --out <dir> --write-config <config> --only-missing';

/** Resolve the declared bones, mesh segments and source records before posing. */
export function resolveRigInputs(
  cfg: CharacterConfig, parts: PartsFile, images: ReadonlyMap<string, Raster>,
  isPainting: (from: string) => boolean,
) {
  // Generated bands have a fixed one-pixel lattice, with their axial weights
  // below; config never supplies a second mesh policy for the same source.
  const bands = parts.parts.filter((p) => p.limb?.band !== undefined);
  if (bands.length > 0) cfg = { ...cfg, meshes: { ...cfg.meshes, ...Object.fromEntries(bands.map((p) => [p.name, { segments: [(p.limb as NonNullable<typeof p.limb>).band?.upper as string, (p.limb as NonNullable<typeof p.limb>).bone], grid: 1, r: 1 }])) } };
  const problems: Problem[] = [];
  const fail = (code: string, object: string, detail: string): void => {
    problems.push({ code, object, detail });
  };
  for (const [name, limb] of Object.entries(cfg.limbs ?? {})) limb.segments.forEach((sg, k) => {
    if (sg.hybrid === undefined) return;
    const band = parts.parts.find((p) => p.name === sg.hybrid?.part);
    const joint = parts.parts.find((p) => p.name === sg.part);
    if (band?.limb?.band === undefined || joint?.limb?.hybrid?.part !== sg.hybrid.part) fail('RIG_HYBRID_SOURCE', `config.limbs.${name}.segments[${k}].hybrid`, `declares band "${sg.hybrid.part}" for "${sg.part}"; assembled band is ${band?.limb?.band === undefined ? 'absent' : 'present'}, joint reference is ${JSON.stringify(joint?.limb?.hybrid?.part ?? null)} — re-run assemble before rig`);
  });
  for (const p of bands) {
    const b = p.limb as NonNullable<typeof p.limb>, h = b.band as NonNullable<typeof b.band>;
    const segments = cfg.limbs?.[b.name]?.segments;
    const declared = segments?.[b.segment];
    if (declared?.hybrid?.part !== p.name || declared.bone !== b.bone || segments?.[b.segment - 1]?.bone !== h.upper || (declared.hybrid.width !== undefined && declared.hybrid.width !== h.width)) fail('RIG_HYBRID_SOURCE', `part "${p.name}"`, 'does not match its declared hybrid joint and two carriers; re-run assemble with the current config');
    for (const sg of [segments?.[b.segment - 1], declared]) if (sg !== undefined && (!(sg.part in cfg.regions) || sg.part in cfg.meshes)) fail('RIG_HYBRID_RIGID', `part "${sg.part}"`, 'is beside a hybrid band; a rigid region on its own carrier is required');
  }
  refuseIfAny(problems);
  const [W, H] = parts.rig_size;
  const CX = W / 2;
  const byPart = new Map(parts.parts.map((p) => [p.name, p]));

  const configuredAlts = cfg.assemble.alternates ?? [];
  const anchorRegions = new Set(Object.keys(cfg.regions).filter(n => !(n in cfg.meshes)));
  for (const a of configuredAlts) {
    if (a.base_anchor === undefined) continue;
    const covered = new Set((a.parts ?? parts.parts.map(p => p.name)).filter(n => !(a.hides ?? []).includes(n)));
    problems.push(...baseAnchorProblems(a.base_anchor, `config alternate set "${a.name}".base_anchor`, covered, new Set((cfg.assemble.patches ?? []).map(p => p.name)), anchorRegions, 'RIG_ALT_BASE_ANCHOR'));
  }
  for (const a of parts.alternates ?? []) {
    if (a.base_anchor !== undefined) problems.push(...baseAnchorProblems(a.base_anchor, `parts.json alternate set "${a.name}".base_anchor`, new Set(a.records.map(p => p.name)), new Set(a.records.filter(p => p.from.startsWith('painting:')).map(p => p.name)), anchorRegions, 'RIG_ALT_BASE_ANCHOR'));
  }
  // Direct callers need the same shape checks as serialized readers. Collect
  // both sides before any canonical ordering can inspect their axes or pairs.
  refuseIfAny(problems);
  for (const a of parts.alternates ?? []) {
    const configured = configuredAlts.find(c => c.name === a.name)?.base_anchor;
    if (JSON.stringify(configured === undefined ? null : orderedBaseAnchor(configured)) !== JSON.stringify(a.base_anchor === undefined ? null : orderedBaseAnchor(a.base_anchor))) fail('RIG_ALT_BASE_ANCHOR_MATCH_CONFIG', `alternate set "${a.name}" base_anchor`, 'config and parts.json declare different base anchors; re-run assemble before rig');
    problems.push(...recordedFocusProblems(a, `parts.json alternate set "${a.name}".focus`, parts.rig_size, parts.scale_rig_per_source));
  }
  for (const a of cfg.assemble.alternates ?? []) {
    const record = parts.alternates?.find((p) => p.name === a.name);
    // Issue #962: assemble writes a record for every declared set or refuses, so a declared set with no record was
    // added or renamed since assemble, and the alternate map below would build without it and say nothing.
    if (record === undefined) fail('RIG_ALT_SET_ASSEMBLED', `config.assemble alternate set "${a.name}"`, `has no record in parts.json (recorded sets: ${JSON.stringify((parts.alternates ?? []).map((p) => p.name))}); re-run assemble before rig`);
    if ((a.focus !== undefined || record?.focus !== undefined)
      && JSON.stringify(a.focus) !== JSON.stringify(record?.focus)) {
      fail('CONFIG_SET_FOCUS', `config.assemble alternate set "${a.name}".focus`, 'does not match the assembled painting point; re-run assemble after changing or removing focus');
    }
  }
  // Issue #950: the alternate map below reads `drawn` and `parts` from the record only, so a config edit since
  // assemble is refused by name rather than built from the stale record. assemble copies `drawn` verbatim and
  // appends the generated hybrid band names to `parts`; only those appended names may stand beyond the config's.
  const hybridBands = new Set(Object.values(cfg.limbs ?? {}).flatMap((limb) => limb.segments.flatMap((sg) => sg.hybrid === undefined ? [] : [sg.hybrid.part])));
  const showDrawn = (d: Record<string, number> | undefined): string => d === undefined ? 'absent' : JSON.stringify(Object.fromEntries(Object.keys(d).sort().map((k) => [k, d[k]])));
  const showParts = (p: readonly string[] | undefined): string => p === undefined ? 'absent' : JSON.stringify(p);
  type AltFields = { drawn?: Record<string, number>; parts?: string[] };
  // A set on one side only is not this rule's: a direct caller may pass records with no config set, and a config
  // set with no record contributes no alternate map at all.
  for (const record of parts.alternates ?? []) {
    const configured: AltFields | undefined = configuredAlts.find((c) => c.name === record.name);
    if (configured === undefined) continue;
    if (showDrawn(configured.drawn) !== showDrawn(record.drawn)) {
      fail('RIG_ALT_DRAWN_MATCH_CONFIG', `alternate set "${record.name}" drawn`, `config declares ${showDrawn(configured.drawn)}; parts.json records ${showDrawn(record.drawn)}; re-run assemble before rig`);
    }
    const declared = configured.parts;
    const stripped = record.parts?.filter((n) => !(hybridBands.has(n) && !(declared ?? []).includes(n)));
    if (showParts(declared) !== showParts(stripped)) {
      const bands = record.parts !== undefined && stripped !== undefined && stripped.length !== record.parts.length ? `, ${showParts(stripped)} without its generated hybrid bands` : '';
      fail('RIG_ALT_PARTS_MATCH_CONFIG', `alternate set "${record.name}" parts`, `config declares ${showParts(declared)}; parts.json records ${showParts(record.parts)}${bands}; re-run assemble before rig`);
    }
  }
  refuseIfAny(problems);

  // Standalone rig checks source-bound normalization, never reconstructing
  // original dimensions from nominal scale or treating source points as rig points.
  for (const a of parts.alternates ?? []) {
    if (a.tips === undefined && a.tips_source_size === undefined) continue;
    const size = a.tips_source_size;
    if (a.tips === undefined || !Array.isArray(size) || size.length !== 2 || !size.every((n) => typeof n === 'number' && Number.isInteger(n) && n > 0)
      || Math.trunc(size[0] * parts.scale_rig_per_source) !== W || Math.trunc(size[1] * parts.scale_rig_per_source) !== H) {
      fail('RIG_ALT_TIPS_SOURCE', `parts.json alternate set "${a.name}" tips_source_size`, 'requires the original source dimensions that produce rig_size at scale_rig_per_source; re-run assemble to record normalization provenance');
    }
  }
  refuseIfAny(problems);
  for (const a of cfg.assemble.alternates ?? []) {
    const record = parts.alternates?.find((p) => p.name === a.name);
    if (a.tips === undefined) {
      if (record?.tips !== undefined) {
        fail('RIG_ALT_TIPS_MATCH_CONFIG', `parts.json alternate set "${a.name}" tips`, 'records endpoints while the matching config set has no tips; re-run assemble after removing source-crop tips');
      }
      continue;
    }
    if (record?.tips === undefined) {
      fail('RIG_ALT_TIPS_RECORDED', `parts.json alternate set "${a.name}" tips`, 'is absent while config declares source-crop tips; re-run assemble to record normalized endpoints before rig');
      continue;
    }
    const [sw, sh] = record.tips_source_size as [number, number];
    const configured = Object.keys(a.tips).sort(), recorded = Object.keys(record.tips).sort();
    if (configured.length !== recorded.length || configured.some((bone, i) => bone !== recorded[i])) {
      fail('RIG_ALT_TIPS_MATCH_CONFIG', `parts.json alternate set "${a.name}" tips`, `records bones [${recorded.join(', ')}] while config declares [${configured.join(', ')}]; re-run assemble after changing source-crop tips`);
    } else for (const bone of configured) {
      const raw = a.tips[bone], found = record.tips[bone];
      const expected: Point = [raw[0] * (W / sw), raw[1] * (H / sh)];
      if (!Array.isArray(found) || found.length !== 2 || found[0] !== expected[0] || found[1] !== expected[1]) {
        fail('RIG_ALT_TIPS_MATCH_CONFIG', `parts.json alternate set "${a.name}" tips.${bone}`, `is ${JSON.stringify(found)}; config source-crop tip ${JSON.stringify(raw)} on ${sw}x${sh} requires rig-crop ${JSON.stringify(expected)}; re-run assemble, never reinterpret or silently replace recorded endpoints`);
      }
    }
  }
  refuseIfAny(problems);

  const table = collectBones(cfg, CX, H, fail);
  const { B, tips, child, chains } = table;

  // ---- segments ----------------------------------------------------------
  const seg = (bone: string, at: string): Segment | null => {
    const b = B.get(bone);
    if (b === undefined) {
      fail('RIG_NAME_RESOLVES', at, `names the bone "${bone}", which config.bones does not declare`);
      return null;
    }
    const end = child.get(bone) ?? tips.get(bone);
    if (end === undefined) {
      fail(
        'RIG_SEGMENT_DEFINED',
        at,
        `names the bone "${bone}", which has no tip and no next chain link, so it has an origin and no segment; give config.bones "${bone}" a "tip", or write the segment out as ["${bone}", [x0, y0], [x1, y1]]`,
      );
      return null;
    }
    return { bone, a: [b.x, b.y], b: end };
  };
  const meshSegments = new Map<string, Segment[]>();
  // issue #378: which `segments` entry each resolved segment came from — rig-c's `bones` entries, which an influence
  // mesh's `across: false` keeps apart. Every mode resolves them; only the influence mode reads this.
  const meshSegmentEntries = new Map<string, number[]>();
  const explicitNames = explicitBoneNames(new Set(B.keys()), new Map([...chains].map(([k, v]) => [k, v.length])), cfg.stops);
  for (const [part, m] of Object.entries(cfg.meshes)) {
    if ('explicit' in m) {
      for (const bone of [...m.segments.map(s => typeof s === 'string' ? s : s[0]), ...explicitSlotBones(m), ...explicitWeightRows(m).flatMap(row => row.map(w => w.bone))]) {
        if (!explicitNames.has(bone)) fail('RIG_NAME_RESOLVES', `config.meshes.${part}.explicit`, `names the bone "${bone}", which config.bones does not declare`);
      }
      continue;
    }
    if ('contour' in m) {
      (m.contour.regions ?? []).forEach((rg, i) => {
        if (!B.has(rg.bone)) fail('RIG_NAME_RESOLVES', `config.meshes.${part}.contour.regions[${i}].bone`, `names the bone "${rg.bone}", which config.bones does not declare`);
      });
      if (m.contour.bust !== undefined) {
        for (const [k, bone] of [
          ['bone_r', m.contour.bust.bone_r ?? DEFAULT_BUST_BONE_R],
          ['bone_l', m.contour.bust.bone_l ?? DEFAULT_BUST_BONE_L],
        ] as const) {
          if (!B.has(bone)) fail('RIG_NAME_RESOLVES', `config.meshes.${part}.contour.bust.${k}`, `names the bone "${bone}", which config.bones does not declare`);
        }
      }
    }
    if ('auto' in m) {
      (m.auto.regions ?? []).forEach((rg, i) => {
        if (weightsABone(rg) && !B.has(rg.bone)) fail('RIG_NAME_RESOLVES', `config.meshes.${part}.auto.regions[${i}].bone`, `names the bone "${rg.bone}", which config.bones does not declare`);
      });
    }
    const out: Segment[] = [];
    const entries: number[] = [];
    m.segments.forEach((sp, i) => {
      const at = `config.meshes.${part}.segments[${i}]`;
      const push = (s: Segment | null): void => {
        if (s === null) return;
        out.push(s);
        entries.push(i);
      };
      if (typeof sp === 'string') {
        const links = chains.get(sp);
        if (links !== undefined) {
          for (const l of links) push(seg(l, `${at} (chain "${sp}" link "${l}")`));
        } else push(seg(sp, at));
      } else {
        if (!B.has(sp[0])) fail('RIG_NAME_RESOLVES', `${at}[0]`, `names the bone "${sp[0]}", which config.bones does not declare`);
        else push({ bone: sp[0], a: [sp[1][0], sp[1][1]], b: [sp[2][0], sp[2][1]] });
      }
    });
    meshSegments.set(part, out);
    meshSegmentEntries.set(part, entries);
  }

  // ---- parts ↔ config ----------------------------------------------------
  // Issue #671: a part 1.37.0's arm split (#490) makes from the full run is new to a config proposed before it.
  const armSplitHint = (from: string): string =>
    /^full:(drape|hand)-[rl]$/.test(from)
      ? ` — the full run's merged arm layer was split into this part (issue #490, from 1.37.0), which a config proposed before 1.37.0 does not name; see ${ARM_SPLIT_MIGRATION}, and add only its plan row and entry with: ${ARM_SPLIT_REMEDY}`
      : '';
  const where = (): string => `parts.json holds ${parts.parts.length} part(s): ${parts.parts.map((p) => p.name).join(', ')}`;
  for (const part of Object.keys(cfg.meshes)) if (!byPart.has(part)) fail('RIG_PART_PRESENT', `config.meshes.${part}`, `names the part "${part}", which is not in parts.json; ${where()}`);
  for (const [part, region] of Object.entries(cfg.regions)) {
    const bone = regionBone(region);
    if (!byPart.has(part)) fail('RIG_PART_PRESENT', `config.regions.${part}`, `names the part "${part}", which is not in parts.json; ${where()}`);
    if (!B.has(bone)) fail('RIG_NAME_RESOLVES', `config.regions.${part}`, `names the bone "${bone}", which config.bones does not declare`);
  }
  if (cfg.stops !== undefined) {
    cfg.stops.forEach((s, i) => {
      const at = `config.stops[${i}]`;
      if (!chains.has(s.chain)) fail('RIG_NAME_RESOLVES', `${at}.chain`, `names the chain "${s.chain}", which config.bones does not declare`);
      const links = s.links ?? chains.get(s.chain) ?? [];
      links.forEach((l, k) => {
        if (!B.has(l)) fail('RIG_NAME_RESOLVES', `${at}.links[${k}]`, `names the bone "${l}", which config.bones does not declare`);
      });
      if (!B.has(s.against)) fail('RIG_NAME_RESOLVES', `${at}.against`, `names the bone "${s.against}", which config.bones does not declare`);
    });
  }
  if (cfg.turn?.roles !== undefined) {
    for (const part of Object.keys(cfg.turn.roles)) {
      if (!byPart.has(part)) fail('RIG_PART_PRESENT', `config.turn.roles.${part}`, `names the part "${part}", which is not in parts.json; ${where()}`);
      else if (!(part in cfg.meshes) && !(part in cfg.regions)) fail('RIG_NAME_RESOLVES', `config.turn.roles.${part}`, `names "${part}", which neither config.meshes nor config.regions attaches`);
    }
  }
  if (cfg.turn?.body !== undefined) {
    for (const part of Object.keys(cfg.turn.body.roles)) {
      if (!byPart.has(part)) fail('RIG_PART_PRESENT', `config.turn.body.roles.${part}`, `names the part "${part}", which is not in parts.json; ${where()}`);
      else if (!(part in cfg.meshes) && !(part in cfg.regions)) fail('RIG_NAME_RESOLVES', `config.turn.body.roles.${part}`, `names "${part}", which neither config.meshes nor config.regions attaches`);
    }
  }
  for (const p of parts.parts) {
    const inM = p.name in cfg.meshes;
    const inR = p.name in cfg.regions;
    if (!inM && !inR) fail('RIG_PART_ATTACHED', `part "${p.name}"`, `is in parts.json and has neither a config.meshes nor a config.regions entry; exactly one is required${armSplitHint(p.from)}`);
    if (inM && inR) fail('RIG_PART_ATTACHED', `part "${p.name}"`, 'has both a config.meshes and a config.regions entry; exactly one is required');
    else if (inM && isPainting(p.from)) {
      fail('RIG_PART_ATTACHED', `part "${p.name}"`, `is a painting patch (${p.from}) and has a config.meshes entry; a patch is a region — config.regions.${p.name} names its bone`);
    }
    const img = images.get(p.name);
    if (img === undefined) fail('RIG_PNG_PRESENT', `part "${p.name}"`, `has no parts/${p.name}.png`);
    else if (img.width !== p.w || img.height !== p.h) {
      fail('RIG_PNG_MATCHES_BOX', `part "${p.name}"`, `parts/${p.name}.png is ${img.width}x${img.height}; parts.json's box is ${p.w}x${p.h}`);
    } else {
      const found = opaqueCount(img);
      if (found !== p.opaque_px) {
        fail('RIG_PNG_MATCHES_OPAQUE_PX', `part "${p.name}"`, `parts/${p.name}.png has ${found} opaque pixels; parts.json records ${p.opaque_px}`);
      }
    }
  }

  // ---- motion ------------------------------------------------------------
  const bl = cfg.motion.blink;
  const span = bl === undefined ? 0 : blinkSpan(bl);
  if (bl !== undefined) {
    const times = blinkTimes(bl);
    times.forEach((time, i) => {
      const at = i === 0 ? 'config.motion.blink.t' : `config.motion.blink.more[${i - 1}]`;
      if (!(time > 0 && Math.max(time + span, pyRound(time + span, 6)) < cfg.motion.duration)) {
        fail('RIG_BLINK_INSIDE_IDLE', at,
          `is ${time} s; the blink's keys run from t to t + ${pyRound(span, 6)} s between the idle's first key at 0 and its last at ${cfg.motion.duration} s, so 0 < t < ${pyRound(cfg.motion.duration - span, 6)} is required`);
      }
      if (i > 0 && time <= Math.max(times[i - 1] + span, pyRound(times[i - 1] + span, 6))) {
        fail('RIG_BLINK_WINDOWS_DISJOINT', at,
          `starts at ${time} s; the preceding blink ends at ${pyRound(times[i - 1] + span, 6)} s, so a later start is required to keep the blink windows disjoint`);
      }
      problems.push(...blinkHoldProblems(BLINK.shut, BLINK.hold, IDLE_FPS).map(p => bl.more === undefined ? p : { ...p, object: `${at}: ${p.object}` }));
    });
  }
  // ---- blink.still: a blinking region cut at a row ----------------------
  const stills = bl?.still ?? {};
  const partNames = new Map(parts.parts.map((p) => [foldName(p.name), p.name]));
  const stillFail = (code: string, object: string, detail: string): void => {
    if (bl?.more === undefined) { fail(code, object, detail); return; }
    blinkTimes(bl).forEach((_, i) => fail(code, `${object} (${i === 0 ? 'config.motion.blink.t' : `config.motion.blink.more[${i - 1}]`})`, detail));
  };
  for (const [part, st] of Object.entries(stills)) {
    const at = `config.motion.blink.still.${part}`;
    const p = byPart.get(part);
    if (!(part in cfg.regions)) stillFail('RIG_NAME_RESOLVES', at, `names "${part}", which config.regions does not attach; a region part is required`);
    if (!B.has(st.bone)) stillFail('RIG_NAME_RESOLVES', `${at}.bone`, `names the bone "${st.bone}", which config.bones does not declare`);
    if (p === undefined) continue;
    const still = `${part}${STILL_SUFFIX}`;
    if (partNames.has(foldName(still))) stillFail('RIG_STILL_NAME_FREE', at, `the still piece is drawn by the slot "${still}" ("${still}.png"), and parts.json already holds part "${partNames.get(foldName(still))}" ("${partNames.get(foldName(still))}.png"); rename that part`);
    if (!(st.row > p.y && st.row < p.y + p.h)) {
      stillFail('RIG_STILL_ROW_INSIDE_PART', `${at}.row`, `is ${st.row}; "${part}" spans rows ${p.y}..${p.y + p.h - 1}, so a row with part rows on both sides, ${p.y + 1}..${p.y + p.h - 1}, is required`);
      continue;
    }
    const img = images.get(part);
    if (img === undefined || img.width !== p.w || img.height !== p.h) continue;
    const r = st.row - p.y;
    const crossing: number[] = [];
    for (let x = 0; x < img.width; x++) if (img.data[(r * img.width + x) * 4 + 3] > 0) crossing.push(x);
    if (crossing.length > 0) {
      stillFail(
        'RIG_STILL_ROW_CLEAR',
        `${at}.row`,
        `is ${st.row}, and "${part}" has ${crossing.length} pixel(s) with alpha above 0 on that row (the first at x = ${p.x + crossing[0]}); a row with no art across the part's whole width is required — two pieces cut through art are each resampled against their own transparent edge, so the render changes at rest, not only while the eye moves`,
      );
      continue;
    }
    const artAbove = alphaCount(img, 0, r);
    const artBelow = alphaCount(img, r, img.height);
    if (artAbove === 0 || artBelow === 0) {
      stillFail('RIG_STILL_PIECES_HAVE_ART', `${at}.row`, `is ${st.row}; "${part}" has ${artAbove} art pixel(s) above it and ${artBelow} below; both pieces need art, or the cut holds nothing still (or nothing blinks)`);
    }
  }
  refuseIfAny(problems);

  return { cfg, table, meshSegments, meshSegmentEntries, stills };
}
