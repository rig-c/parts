import type { AttachmentRest, Candidate } from '@rig-c/core/render-shared';
import {
  CONTOUR_GRID_TOLERANCE, type IdleGeometry, RIG_RUN_STAMP_FILE, RIG_RUN_STAMP_SPEC, type SliderMeshFacts,
  type SliderPose, type SliderStretchBinding, type SliderStretchBlock, type SliderStretchPeak,
  type SliderStretchProvider, type SliderStretchRow, TEXTURE_STRETCH_CEILING, type WeightStepContext,
  bandSiteLabel, bandTargetShare, finiteSliderNumber, sliderDialGrid, sliderLastPassingDial, sliderMeshFacts,
  sliderMeshGeometry, sliderSampleLabel, sliderStretchRefusal, stretchAtText,
} from './check-stretch.ts';
import type { CharacterConfig, Point } from './config.ts';
import type { CheckInputs } from './check-inputs.ts';
import { GRID } from './contour.ts';
import type { GeometryPose, MeshRest, StretchAt } from './instruments.ts';
import { IDLE_FPS, TIME_SLACK } from './motion.ts';
import type { JudgementLine } from './check.ts';
import type { OfficialRenderer } from './check-pixels.ts';
import type { Problem } from './errors.ts';
import { RIGC_GEOMETRY_VERSION } from './check-gate.ts';
import type { ReadingSkip } from './check-idle.ts';
import { type StepBinding, inputFileRecord, isRecord, numberArray, round3, round6, setupWorld, skip } from './check-motion.ts';
import { checkRow, checkSlotRow } from './checkrow.ts';
import { createHash } from 'node:crypto';
import { cropToSpineY } from './coords.ts';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { poseSlider, readModel, underNoSkin } from '@rig-c/core/core';
import { regionBandSite, regionWeight } from './localweights.ts';

type TextureDependencies = Pick<typeof import('./config.ts'), 'contourRegionsOf' | 'loadConfigWithBytes'>
  & Pick<typeof import('./check.ts'), 'edgeBonesText' | 'officialRenderer' | 'weightStepText'>
  & Pick<typeof import('./instruments.ts'), 'stretchFigures' | 'stretchSeverity'>;

/** Bind cyclic stage dependencies only when the caller starts a reading. */
export function bindTexture({
  contourRegionsOf, edgeBonesText, loadConfigWithBytes, officialRenderer, stretchFigures, stretchSeverity,
  weightStepText,
}: TextureDependencies) {
  /** Load a hash-verified config from an explicit record (`build`) or the rig directory's `rig-run/1` stamp (`check`). */
  function loadVerifiedContourConfig(context?: WeightStepContext): CharacterConfig | null {
    if (context === undefined) return null;
    try {
      if (context.config !== undefined) {
        const loaded = loadConfigWithBytes(context.config.path);
        return inputFileRecord(loaded.bytes, context.config.path).sha256 === context.config.sha256 ? loaded.config : null;
      }
      if (context.rigDir !== undefined) {
        const stampPath = join(context.rigDir, RIG_RUN_STAMP_FILE);
        if (!existsSync(stampPath)) return null;
        const stamp: unknown = JSON.parse(readFileSync(stampPath, 'utf8'));
        if (!isRecord(stamp) || stamp.spec !== RIG_RUN_STAMP_SPEC || stamp.command !== 'rig' ||
          !isRecord(stamp.config) || typeof stamp.config.path !== 'string' || typeof stamp.config.sha256 !== 'string' ||
          !Array.isArray(stamp.outputs)) return null;
        const rigEntry = stamp.outputs.find((e): e is Record<string, unknown> => isRecord(e) && e.path === 'rig.json');
        const rigPath = join(context.rigDir, 'rig.json');
        if (rigEntry === undefined || typeof rigEntry.sha256 !== 'string' || !existsSync(rigPath)) return null;
        if (createHash('sha256').update(readFileSync(rigPath)).digest('hex') !== rigEntry.sha256) return null;
        const cfgPath = resolve(realpathSync(context.rigDir), stamp.config.path);
        const loaded = loadConfigWithBytes(cfgPath);
        return inputFileRecord(loaded.bytes, cfgPath).sha256 === stamp.config.sha256 ? loaded.config : null;
      }
    } catch {
      return null;
    }
    return null;
  }

  /**
   * Issue #1598: when a vertex of a failing `TEXTURE_STRETCH` edge lies inside a declared contour band (`0 < d < band`)
   * or at its cutoff (`d === band`), name the governing contour band — its region, its target bone, its declared width
   * (`band`), and each vertex's band position and written share — from the verified config declaration and `rig.json`'s
   * weights alone. Empty for every other edge so unrelated failures keep their text byte for byte.
   */
  function contourBandText(
    rig: Record<string, unknown>,
    slot: string,
    attachment: string,
    edge: readonly number[],
    context?: WeightStepContext,
    slotParts?: ReadonlyMap<string, string>,
  ): string {
    if (context?.stage === undefined || edge.length === 0) return '';
    const cfg = loadVerifiedContourConfig(context);
    if (cfg === null) return '';
    const part = slotParts?.get(slot) ?? slot;
    const meshPart = part in cfg.meshes ? part : slot in cfg.meshes ? slot : null;
    if (meshPart === null) return '';
    const mesh = cfg.meshes[meshPart];
    if (!('contour' in mesh)) return '';
    const regions = contourRegionsOf(mesh.contour);
    if (!regions.some((rg) => rg.band > 0)) return '';
    const skins = isRecord(rig.skins) ? rig.skins : {};
    const skin = isRecord(skins.default) ? skins.default : {};
    const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
    const att = onSlot[attachment];
    if (!isRecord(att) || !Array.isArray(att.weights)) return '';
    const transforms = setupWorld(rig);
    const vertices: Array<{ index: number; point: Point; bindings: StepBinding[] }> = [];
    for (const v of edge) {
      const row = att.weights[v];
      if (!Array.isArray(row) || row.length === 0 || row.some((b) => !isRecord(b) || typeof b.bone !== 'string' ||
        typeof b.x !== 'number' || typeof b.y !== 'number' || typeof b.weight !== 'number')) return '';
      const bindings = (row as StepBinding[]).filter((b) => b.weight > 0);
      const first = bindings[0];
      if (first === undefined) return '';
      const transform = transforms.get(first.bone);
      if (transform === undefined) return '';
      const rx = transform.a * first.x + transform.b * first.y + transform.worldX - context.stage.x;
      const ry = cropToSpineY(transform.c * first.x + transform.d * first.y + transform.worldY - context.stage.y, context.stage.height);
      const ux = Math.round(rx * GRID);
      const uy = Math.round(ry * GRID);
      if (!Number.isFinite(ux) || !Number.isFinite(uy) ||
        Math.abs(rx * GRID - ux) > CONTOUR_GRID_TOLERANCE || Math.abs(ry * GRID - uy) > CONTOUR_GRID_TOLERANCE) return '';
      vertices.push({ index: v, point: [ux / GRID, uy / GRID], bindings });
    }
    const explicitCount = mesh.contour.regions?.length ?? 0;
    const clauses: string[] = [];
    for (const [k, reg] of regions.entries()) {
      if (reg.band <= 0) continue;
      const sites = vertices.map((v) => ({ ...v, site: regionBandSite(v.point, reg), share: bandTargetShare(meshPart, reg.bone, v.bindings) }));
      if (!sites.some((s) => s.site === 'band' || s.site === 'cutoff')) continue;
      if (sites.some((s) => {
        if (s.site !== 'band' && s.site !== 'region') return false;
        const g = regionWeight(s.point, reg);
        const effective = k < explicitCount && reg.falloff !== 'linear' && g < 0.5 ? 4 * g * g * (1 - g) : g;
        return effective >= 1e-4 && s.share <= 0;
      })) continue;
      const atField = k < explicitCount ? `meshes.${meshPart}.contour.regions[${k}].band` : `meshes.${meshPart}.contour.bust`;
      const perVertex = sites.map((s) => `vertex ${s.index} is ${bandSiteLabel(s.site)} (share ${s.share})`).join(' and ');
      clauses.push(`contour band region "${reg.name}" (target bone "${reg.bone}", width ${reg.band} px at ${atField}): ${perVertex}, so the band's falloff governs this edge`);
    }
    return clauses.join('; ');
  }

  /** The stock bar and the clip diagnostic use the same ratios, peak per mesh, rounding and limit. */
  function measureTextureStretch(meshes: readonly MeshRest[], frames: readonly GeometryPose[]) {
    return stretchFigures(meshes, frames).map(mesh => {
      if (mesh.max === null || mesh.min === null) return { mesh, peak: null };
      const sMax = stretchSeverity(mesh.max.ratio);
      const sMin = stretchSeverity(mesh.min.ratio);
      const at = sMin > sMax ? mesh.min : mesh.max;
      const raw = Math.max(sMax, sMin);
      const rounded = round3(raw);
      return { mesh, peak: { at, raw, rounded, exceeds: rounded > TEXTURE_STRETCH_CEILING } };
    });
  }

  function measureSliderStretch(api: OfficialRenderer, candidate: Candidate, binding: SliderStretchBinding, range: [number, number], provide: SliderStretchProvider): SliderStretchRow {
    const dials = sliderDialGrid(range);
    const poses: SliderPose[] = [];
    const missed = new Set<number>();
    const sampleExceeds = new Set<number>();
    let incomplete: { sample: number; reason: string } | undefined;
    const miss = (sample: number, dial: number, detail: string) => {
      missed.add(sample);
      if (incomplete === undefined || sample < incomplete.sample) incomplete = { sample, reason: `${sliderSampleLabel(sample, dial)}: ${detail}` };
    };
    for (const [sample, dial] of dials.entries()) {
      try {
        const { attachments, time } = provide(candidate, binding, dial);
        if (!finiteSliderNumber(time) || time < 0) {
          miss(sample, dial, `applied clip time is ${String(time)}; requires a finite nonnegative time`);
        } else if (!Array.isArray(attachments) || attachments.some(a => !isRecord(a) || typeof a.slot !== 'string' ||
          typeof a.attachment !== 'string' || !numberArray(a.vertices) || a.vertices.length === 0 || a.vertices.length % 2 !== 0)) {
          miss(sample, dial, `clip time ${time} s: requires named attachment geometry with finite x/y vertex pairs`);
        } else {
          poses.push({ sample, dial, attachments, time });
        }
      } catch (err) {
        miss(sample, dial, sliderStretchRefusal(api, err));
      }
    }

    let peak: SliderStretchPeak | undefined;
    let worstSeverity = 0;
    let exceeds = false;
    if (poses.length > 0) {
      let rest: AttachmentRest[] = [];
      try {
        rest = api.throughPoser(candidate.choice, poser => {
          const setup = poser.setup(undefined).attachments();
          return poser.rest(undefined, [setup, ...poses.map(p => [...p.attachments])]);
        }).value;
      } catch (err) {
        const { sample, dial } = poses[0];
        if (!(err instanceof Error)) throw err;
        miss(sample, dial, `setup geometry: ${err.message}`);
      }
      const byAttachment = new Map(rest.map(mesh => [JSON.stringify([mesh.slot, mesh.attachment]), mesh]));
      const byFacts = new Map<string, SliderMeshFacts | null>();
      for (const { sample, dial, time, attachments } of poses) {
        const meshes: MeshRest[] = [];
        const seen = new Set<string>();
        const unmeasured = (detail: string) => miss(sample, dial, `clip time ${time} s: ${detail}`);
        for (const attachment of attachments) {
          const key = JSON.stringify([attachment.slot, attachment.attachment]);
          const object = `slot ${JSON.stringify(attachment.slot)} attachment ${JSON.stringify(attachment.attachment)}`;
          const mesh = byAttachment.get(key);
          if (seen.has(key) || mesh === undefined) {
            unmeasured(`${object} ${seen.has(key) ? 'appears more than once' : 'has no setup geometry'}`);
            continue;
          }
          seen.add(key);
          if (mesh.kind !== 'mesh') continue;
          const bad = sliderMeshGeometry(mesh, attachment);
          if (bad !== undefined) unmeasured(`${object}: ${bad}`);
          else meshes.push(mesh);
        }
        let measurable = false;
        const figures = measureTextureStretch(meshes, [{ index: sample, attachments }]);
        for (const [meshIndex, { mesh, peak: hit }] of figures.entries()) {
          const restMesh = meshes[meshIndex];
          const object = `mesh ${JSON.stringify(mesh.slot)} attachment ${JSON.stringify(mesh.attachment)}`;
          const degenerate = mesh.degenerate[0];
          if (degenerate !== undefined) unmeasured(`${object} triangle ${degenerate.triangle} edge ${degenerate.edge.join('-')} has zero setup length`);
          if (hit === null) continue;
          const { at, raw, rounded } = hit;
          if (!Number.isFinite(raw) || !Number.isFinite(rounded) || !Number.isFinite(at.ratio) || at.ratio <= 0) {
            unmeasured(`${object} triangle ${at.triangle} edge ${at.edge.join('-')} has no finite stretch severity (ratio ${at.ratio})`);
            continue;
          }
          const key = JSON.stringify([restMesh.slot, restMesh.attachment]);
          let facts = byFacts.get(key);
          if (facts === undefined) {
            facts = sliderMeshFacts(restMesh);
            byFacts.set(key, facts);
          }
          if (facts === null) {
            unmeasured(`${object} has zero or non-finite rest area`);
            continue;
          }
          measurable = true;
          exceeds ||= hit.exceeds;
          if (hit.exceeds) sampleExceeds.add(sample);
          if (peak !== undefined && raw <= worstSeverity) continue;
          worstSeverity = raw;
          const frame = Math.round(time * IDLE_FPS);
          const { area_share, on_hull } = facts.triangle(at.triangle);
          peak = {
            severity: round6(raw), gate: rounded, dial_value: dial === 0 ? 0 : dial, sample,
            clip_frame: Number.isSafeInteger(frame) && Math.abs(time - frame / IDLE_FPS) <= TIME_SLACK ? frame : null,
            clip_time_s: time, slot: mesh.slot, attachment: mesh.attachment, triangle: at.triangle, vertices: at.vertices, edge: at.edge,
            area_share, on_hull,
          };
        }
        if (!measurable) unmeasured('no posed mesh triangle edge could be measured');
      }
    }
    return {
      slider: binding.slider,
      clip: binding.clip,
      status: incomplete !== undefined || exceeds ? 'FAIL' : 'PASS',
      range,
      sample_count: dials.length - missed.size,
      ...(peak === undefined ? {} : {
        last_passing_dial: sliderLastPassingDial(dials, s => !missed.has(s) && !sampleExceeds.has(s)),
        peak,
      }),
      ...(incomplete === undefined ? {} : { reason: incomplete.reason }),
    };
  }

  /** Measure each slider binding on the pre-gated build. Stock check never votes these rows into its verdict. */
  function readSliderStretch(buildDir: string, bindings: readonly SliderStretchBinding[], provide?: SliderStretchProvider): SliderStretchBlock | undefined {
    if (bindings.length === 0) return undefined;
    const rows: SliderStretchRow[] = [];
    let source: { api: OfficialRenderer; candidate: Candidate; provider: SliderStretchProvider } | { reason: string } | undefined;
    for (const binding of bindings) {
      const { slider, clip, bone, max } = binding;
      const from = finiteSliderNumber(binding.from) ? (binding.from === 0 ? 0 : binding.from) : 0;
      const base = { slider, clip, range: null, sample_count: 0 };
      const bad = (['from', 'max'] as const).find(key => Object.hasOwn(binding, key) && !finiteSliderNumber(binding[key]));
      if (bad !== undefined) {
        rows.push({ ...base, status: 'FAIL', reason: `declared dial bound ${bad} is ${String(binding[bad])}; requires a finite number` });
      } else if (finiteSliderNumber(max) && from > max) {
        rows.push({ ...base, status: 'FAIL', reason: `declared dial range [${from}, ${max === 0 ? 0 : max}] is reversed; requires from <= max` });
      } else if (Object.hasOwn(binding, 'bone') && (typeof bone !== 'string' || bone.length === 0)) {
        rows.push({ ...base, status: 'FAIL', reason: `declared driving bone is ${String(bone)}; requires a bone name` });
      } else if (bone === undefined || !finiteSliderNumber(max)) {
        const reason = bone === undefined ? 'no declared dial range; the slider is time-driven' : 'no declared dial range; declare max to measure texture stretch';
        rows.push({ ...base, status: 'SKIP', reason });
      } else if (from === max) {
        rows.push({ ...base, status: 'SKIP', range: [from, from], reason: `declared dial range [${from}, ${from}] has equal endpoints` });
      } else {
        const range: [number, number] = [from, max === 0 ? 0 : max];
        if (source === undefined) {
          const api = officialRenderer();
          const skeleton = join(buildDir, 'skeleton.json'), atlas = join(buildDir, 'skeleton.atlas');
          if (!existsSync(skeleton)) source = { reason: 'gated skeleton.json is missing' };
          else {
            try {
              const candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: existsSync(atlas) ? readFileSync(atlas, 'utf8') : null,
                atlasDir: buildDir, label: 'slider stretch' }, { skeleton, atlas }, undefined);
              let provider = provide;
              if (provider === undefined) {
                const modelPath = join(buildDir, 'skeleton.model.json');
                const doc = underNoSkin(readModel(readFileSync(modelPath, 'utf8'), modelPath));
                provider = (_candidate, target, value) => {
                  const { pose, appliedTime } = poseSlider(doc, target.slider, value);
                  return {
                    attachments: pose.drawn.map(({ slot, attachment, vertices, colour }) => ({ slot, attachment, vertices, color: colour })),
                    time: appliedTime,
                  };
                };
              }
              source = { api, candidate, provider };
            } catch (err) {
              source = { reason: sliderStretchRefusal(api, err) };
            }
          }
        }
        if ('reason' in source) {
          rows.push({ slider, clip, status: 'FAIL', range, sample_count: 0,
            reason: `${sliderSampleLabel(0, from)}: ${source.reason}` });
        } else {
          rows.push(measureSliderStretch(source.api, source.candidate, binding, range, source.provider));
        }
      }
    }
    return {
      fps: IDLE_FPS,
      limit: TEXTURE_STRETCH_CEILING,
      rows: rows.map(row => ({ ...row, ...checkRow('slider_stretch.rows', 'rig', row.status === 'FAIL', []) })),
    };
  }

  /**
   * (6) No visible texture stretch: for every mesh triangle, each edge's length
   * in each idle frame over its rest length (the setup pose's bones, no deform —
   * which on both examples is the art's own proportions, the attachment's `uvs`
   * times its size, to 2.4e-5). The figure is the rig's worst max(ratio,
   * 1/ratio); each mesh's largest and smallest ratio, and where, are the detail.
   * SKIP when the render wrote no geometry file or the rig draws no mesh. With
   * `bound`, the rig and motion `check` read, a failing edge's line also names the
   * bones its two vertices hang on and their chains ({@link edgeBonesText}, issue
   * #314).
   */
  function stretchLine(geo: IdleGeometry | null, path: string, problems: Problem[], bound?: Pick<CheckInputs, 'rig' | 'motion'> & WeightStepContext, slotParts?: ReadonlyMap<string, string>, skipped: ReadingSkip<'TEXTURE_STRETCH'> = skip): JudgementLine {
    if (geo === null) return skipped(`${path} does not exist; \`rigc render --geometry\` (rig-c ${RIGC_GEOMETRY_VERSION} or later) writes it, and the skinned mesh vertices are read from it`, 'no-reading');
    if (geo.meshes.length === 0) return skipped('the rig draws no mesh attachment (every slot is a region), so there is no triangle to stretch', 'no-meshes');
    const figures = measureTextureStretch(geo.meshes, geo.frames);
    const rows: Array<Record<string, unknown>> = [];
    let worst: { mesh: (typeof figures)[number]['mesh']; at: StretchAt; severity: number } | null = null;
    let maxAll: number | null = null;
    let minAll: number | null = null;
    let failed = false;
    for (const { mesh: m, peak } of figures) {
      if (m.degenerate.length > 0) {
        failed = true;
        problems.push({
          code: 'CHECK_TEXTURE_STRETCH',
          object: `mesh "${m.slot}" attachment "${m.attachment}"`,
          detail: `${m.degenerate.length} rest edge(s) of length 0, the first triangle ${m.degenerate[0].triangle} edge ${m.degenerate[0].edge.join('-')}; no stretch ratio can be read off an edge with no rest length — two of the mesh's vertices coincide at the setup pose`,
        });
      }
      if (peak === null || m.max === null || m.min === null) {
        rows.push({ ...checkSlotRow('TEXTURE_STRETCH.per_mesh', false, m.slot, slotParts), slot: m.slot, triangles: m.triangles, unmeasured: 'no idle frame shows this attachment' });
        continue;
      }
      const { at, rounded: severity, exceeds } = peak;
      if (worst === null || severity > worst.severity) worst = { mesh: m, at, severity };
      maxAll = maxAll === null ? m.max.ratio : Math.max(maxAll, m.max.ratio);
      minAll = minAll === null ? m.min.ratio : Math.min(minAll, m.min.ratio);
      rows.push({ ...checkSlotRow('TEXTURE_STRETCH.per_mesh', exceeds, m.slot, slotParts), slot: m.slot, triangles: m.triangles, max_ratio: round3(m.max.ratio), max_at: stretchAtText(m.max), min_ratio: round3(m.min.ratio), min_at: stretchAtText(m.min), severity });
      if (exceeds) {
        failed = true;
        const step = bound === undefined ? '' : weightStepText(bound.rig, m.slot, m.attachment, at.edge, bound);
        const band = bound === undefined ? '' : contourBandText(bound.rig, m.slot, m.attachment, at.edge, bound, slotParts);
        problems.push({
          code: 'CHECK_TEXTURE_STRETCH',
          object: `mesh "${m.slot}" ${stretchAtText(at)}`,
          detail: `the edge is ${round3(at.ratio)} times its rest length (max(ratio, 1/ratio) ${severity}); <= ${TEXTURE_STRETCH_CEILING} is required${bound === undefined ? '' : `; ${edgeBonesText(bound.rig, bound.motion, m.slot, m.attachment, at.edge)}${step === '' ? '' : `; ${step}`}${band === '' ? '' : `; ${band}`}`} — the texture on it is ${at.ratio >= 1 ? 'stretched' : 'squeezed'}: the bones this mesh is weighted to move apart (amplitudes too large down a chain), or a vertex blends bones that move against each other`,
        });
      }
    }
    if (worst === null) return skipped(`no idle frame shows any of the rig's ${figures.length} mesh(es): ${figures.map(({ mesh }) => `"${mesh.slot}"`).join(', ')}`, 'no-visible-meshes');
    return {
      status: failed ? 'FAIL' : 'PASS',
      meshes: figures.length,
      triangles: figures.reduce((n, m) => n + m.mesh.triangles, 0),
      frames: geo.frames.length,
      severity: worst.severity,
      severity_ceiling: TEXTURE_STRETCH_CEILING,
      worst: { slot: worst.mesh.slot, triangle: worst.at.triangle, vertices: worst.at.vertices, edge: worst.at.edge, frame: worst.at.frame, ratio: round3(worst.at.ratio) },
      max_ratio: round3(maxAll as number),
      min_ratio: round3(minAll as number),
      per_mesh: rows,
    };
  }

  return { contourBandText, measureTextureStretch, readSliderStretch, stretchLine };
}
