/** Pre-rig pair domains and actual textured setup observations (#998, #1634). */
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { readModel } from '@rig-c/core/core';
import { sourceSupportFigure as supportFigure } from './assemble.ts';
import { officialRenderer, sourceSizeProblem, type CheckInputs } from './check.ts';
import { setupSeamTransmission, supportReport, unownedSupport, SUPPORT_GRID_CODE, type SetupSeamPiece, type SetupSeamTransmissionReport, type SupportPart, type SupportReport } from './coincide.ts';
import { refuseIfAny } from './errors.ts';
import { partImageReference } from './parts.ts';
import { readPng } from './raster/png.ts';
import { resize } from './raster/resize.ts';
import { assertBinary, type Mask } from './raster/types.ts';
import { readSupportDomains } from './supportdomains.ts';

/** The setup candidate is already built by check. Only alpha callbacks are
 * sampled here; no additional rigc build/render or renderFrame is run. */
export function observeSupport(build: string, input: CheckInputs, supportSource?: string, nativeFigure?: Mask): SupportReport {
  const width = input.stage.width, height = input.stage.height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 ||
    (input.parts !== null && (input.parts.rig_size[0] !== width || input.parts.rig_size[1] !== height))) refuseIfAny([{ code: SUPPORT_GRID_CODE, object: 'support native canvas', detail: `stage ${width}x${height} must match the positive integer parts.json grid ${JSON.stringify(input.parts?.rig_size)}` }]);
  const ordered = input.parts === null ? [] : [...input.parts.parts];
  const slots = new Map((Array.isArray(input.rig.slots) ? input.rig.slots : []).flatMap((s, i) =>
    typeof s === 'object' && s !== null && 'name' in s && typeof s.name === 'string' ? [[s.name, i] as const] : []));
  for (const part of ordered) if (!slots.has(part.name)) refuseIfAny([{ code: 'CHECK_PART_SLOT_PRESENT', object: `part "${part.name}"`, detail: 'support report requires the named setup slot; no draw order is guessed' }]);
  ordered.sort((a, b) => slots.get(a.name)! - slots.get(b.name)!);
  const art = ordered.map<SupportPart>(part => {
    const image = readPng(join(input.partsDir, basename(partImageReference(part).path)));
    if (image.width !== part.w || image.height !== part.h) refuseIfAny([{ code: SUPPORT_GRID_CODE, object: `part "${part.name}"`, detail: `PNG is ${image.width}x${image.height}; parts.json requires ${part.w}x${part.h}` }]);
    const mask: Mask = { width, height, data: new Uint8Array(width * height) };
    for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
      const u = part.x + x, v = part.y + y;
      if (u >= 0 && v >= 0 && u < width && v < height && image.data[(y * image.width + x) * 4 + 3] >= 128) mask.data[v * width + u] = 1;
    }
    return { name: part.name, mask };
  });
  const domains = input.parts === null ? [] : readSupportDomains(input.partsPath, input.partsDir, input.parts);
  const report = supportReport(width, height, art, domains, null);
  report.pair_registration = 'pre-rig parts.json placements, setup slot order';
  report.unowned_registration = 'official renderer setup, native stage grid';
  const api = officialRenderer(), skeleton = join(build, 'skeleton.json'), atlas = join(build, 'skeleton.atlas');
  const candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'), atlasDir: build, label: 'part support report' }, { skeleton, atlas }, undefined);
  const pose = api.throughPoser(candidate.choice, p => api.sampleSetupPose(p, { geometry: true, texture: true })).value[0];
  if (pose === undefined || pose.pieces.some(p => 'source' in p)) {
    report.unowned.reason = 'actual setup textured pieces are unavailable or clipped';
    return report;
  }
  const viewport = { minX: input.stage.x, minY: input.stage.y, maxX: input.stage.x + width, maxY: input.stage.y + height, scale: 1, width, height };
  const project = api.projector(viewport), union: Mask = { width, height, data: new Uint8Array(width * height) };
  for (const piece of pose.pieces) api.rasterisePiece(api.pageFor(candidate.pages, piece), piece, project, viewport,
    (x, y, _r, _g, _b, a) => { if (a >= 128) union.data[y * width + x] = 1; });
  if (nativeFigure !== undefined && (nativeFigure.width !== width || nativeFigure.height !== height || nativeFigure.data.length !== width * height)) refuseIfAny([{ code: SUPPORT_GRID_CODE, object: 'transient support figure', detail: `requires ${width}x${height} native cells` }]);
  if (nativeFigure !== undefined) assertBinary('transient support figure', nativeFigure);
  const source = nativeFigure !== undefined ? null : input.source?.painting ?? (supportSource === undefined ? null : readPng(supportSource));
  let figure: Mask | null = nativeFigure ?? null;
  if (source !== null) {
    const mismatch = sourceSizeProblem(source.width, source.height, input.stage, input.parts?.scale_rig_per_source ?? null);
    if (mismatch !== null) refuseIfAny([{ code: SUPPORT_GRID_CODE, object: 'support painting', detail: mismatch }]);
    figure = supportFigure(source, width, height);
  }
  report.unowned = unownedSupport(width, height, [{ name: 'setup union', mask: union }], figure);
  report.status = report.pairs.some(p => (p.boundary_length_px ?? 0) > 0) || (report.unowned.area_px ?? 0) > 0 ? 'WARN' : report.coverage.measured > 0 ? 'REPORTED' : 'UNCLASSIFIED';
  return report;
}

/**
 * Observe setup seam transmission (#1634) on the accepted gated build when a
 * painting is registered on the setup grid (a hash-bound `painting_in_rig` or a
 * declared `setup_painting` source); returns `null` when no painting is registered.
 */
export function observeSetupSeamTransmission(
  build: string, input: CheckInputs, declaredSetupPainting: boolean,
): SetupSeamTransmissionReport | null {
  const W = input.stage.width, H = input.stage.height;
  let painting = null;
  if (input.parts?.painting_in_rig !== undefined) {
    painting = readPng(join(dirname(input.partsPath), input.parts.painting_in_rig.path));
  } else if (declaredSetupPainting && input.source !== null) {
    painting = resize(input.source.painting, W, H, 'lanczos3');
  }
  if (painting === null) return null;
  const modelPath = join(build, 'skeleton.model.json');
  const skeleton = join(build, 'skeleton.json'), atlas = join(build, 'skeleton.atlas');
  const skeletonText = readFileSync(skeleton, 'utf8');
  const isNormalBlend = (blend: unknown): boolean => blend === undefined || (typeof blend === 'string' && blend.toLowerCase() === 'normal');
  let normalSlots: Set<string>;
  if (existsSync(modelPath)) {
    const model = readModel(readFileSync(modelPath, 'utf8'));
    normalSlots = new Set(model.slots.filter(s => isNormalBlend(s.blend)).map(s => s.name));
  } else {
    const raw = JSON.parse(skeletonText) as { slots?: Array<{ name?: unknown; blend?: unknown }> };
    normalSlots = new Set((raw.slots ?? []).filter(s => typeof s.name === 'string' && isNormalBlend(s.blend)).map(s => String(s.name)));
  }
  const api = officialRenderer();
  const candidate = api.loadCandidate({
    skeletonText,
    atlasText: existsSync(atlas) ? readFileSync(atlas, 'utf8') : null,
    atlasDir: build,
    label: 'setup seam transmission',
  }, { skeleton, atlas }, undefined);
  const pose = api.throughPoser(candidate.choice, p => api.sampleSetupPose(p)).value[0];
  if (pose === undefined) return setupSeamTransmission(input.stage, [], { width: W, height: H, data: new Uint8Array(W * H * 4) }, painting);
  const vp = { minX: input.stage.x, minY: input.stage.y, maxX: input.stage.x + W, maxY: input.stage.y + H, scale: 1, width: W, height: H };
  const composite = api.renderFrame(pose, candidate.pages, vp, [232, 232, 232, 255]);
  const n = W * H;
  const pieces: SetupSeamPiece[] = [];
  for (const piece of pose.pieces) {
    if (!normalSlots.has(piece.slot)) continue;
    const isolated = api.renderFrame({ ...pose, pieces: [piece] }, candidate.pages, vp, [0, 0, 0, 0]);
    const alpha = new Uint8Array(n);
    for (let p = 0; p < n; p++) alpha[p] = isolated.data[p * 4 + 3];
    pieces.push({ slot: piece.slot, alpha });
  }
  return setupSeamTransmission(input.stage, pieces, composite, painting);
}

export { sourceSupportFigure as supportFigure } from './assemble.ts';
