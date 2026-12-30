import { type FrameSet, STILL_FPS, type StageBox, type Viewport } from './check-inputs.ts';
import { GEOMETRY_FILE, isRecord, rigToFrameMap } from './check-motion.ts';
import {
  type OfficialRenderer, SETUP_POSE_COVER, type SeamPlaced, SeamStacks, type SeamStateBounds, type SeamSupport,
  SeamSupportError, type SeamSupportUnavailable, boxText, frameToRigMap, seamDrawingSignature,
  seamSourceAttachment, seamSourceValue,
} from './check-pixels.ts';
import type { PartRecord } from './parts.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { type Raster, newFloatImage, newRaster } from './raster/types.ts';
import type { RecompositeFigures } from './assemble.ts';
import type { ReportedLine } from './check.ts';
import type { Viewport as RootCoverageViewport } from '@rig-c/core/render-shared';
import { SETUP_PAINTING_LINE, type SetupPainting, type SetupPaintingLine, setupPaintingLine } from './setuppainting.ts';
import { type ScaleTranslate, warpAffine } from './raster/warp.ts';
import { checkRow } from './checkrow.ts';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { readPng } from './raster/png.ts';

type SetupDependencies = Pick<typeof import('./assemble.ts'), 'figureSilhouette' | 'measureRecomposite' | 'recompositeRecord' | 'sourceInRig'>
  & Pick<typeof import('./check.ts'), 'officialRenderer'>;

/** Bind cyclic stage dependencies only when the caller starts a reading. */
export function bindSetup({ figureSilhouette, measureRecomposite, officialRenderer, recompositeRecord, sourceInRig }: SetupDependencies) {
  /** Observe the actual setup on the declared stage grid. No frame-zero motion,
   * fitted alignment, flat recomposite or duplicate core validation. */
  function measureSetupPainting(build: string, stage: StageBox, source: Raster, declared: SetupPainting, problems: Problem[], backdrop?: Raster, figureMask?: Uint8Array, slotParts?: ReadonlyMap<string, string>): SetupPaintingLine {
    const api = officialRenderer();
    const skeleton = join(build, 'skeleton.json'), atlas = join(build, 'skeleton.atlas');
    const candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'), atlasDir: build, label: 'setup versus painting' }, { skeleton, atlas }, undefined);
    const pose = api.throughPoser(candidate.choice, p => api.sampleSetupPose(p, { geometry: true, texture: true })).value[0];
    if (pose === undefined || pose.pieces.some(p => 'source' in p)) {
      refuseIfAny([{ code: 'CHECK_SETUP_PAINTING_MEASURED', object: SETUP_PAINTING_LINE, detail: 'actual textured setup pieces are unavailable or include clipping; no guessed ownership is substituted' }]);
    }
    const W = stage.width, H = stage.height;
    if (!Number.isSafeInteger(W) || !Number.isSafeInteger(H) || W <= 0 || H <= 0) refuseIfAny([{ code: 'CHECK_SETUP_PAINTING_MEASURED', object: SETUP_PAINTING_LINE, detail: 'requires positive integer stage width/height for a native source-grid observation' }]);
    const vp = { minX: stage.x, minY: stage.y, maxX: stage.x + W, maxY: stage.y + H, scale: 1, width: W, height: H };
    const project = api.projector(vp), owners = new Int32Array(W * H).fill(-1);
    pose.pieces.forEach((piece, i) => api.rasterisePiece(api.pageFor(candidate.pages, piece), piece, project, vp, (x, y, _r, _g, _b, a) => { if (a > 0) owners[y * W + x] = i; }));
    // sourceInRig intentionally reads opaque RGB, discarding source alpha before
    // resizing. This optional comparison declares source-over the plate or white:
    // flatten at ORIGINAL source resolution first, so hidden RGB cannot reach
    // Lanczos taps or the figure silhouette. Do not change the legacy helper.
    const whiteSource = newRaster(source.width, source.height);
    for (let p = 0; p < source.width * source.height; p++) {
      for (let c = 0; c < 3; c++) whiteSource.data[p * 4 + c] = Math.round(source.data[p * 4 + c] * source.data[p * 4 + 3] / 255 + (backdrop?.data[p * 4 + c] ?? 255) * (1 - source.data[p * 4 + 3] / 255));
      whiteSource.data[p * 4 + 3] = 255;
    }
    const painting = sourceInRig(whiteSource, W, H);
    const setup = api.renderFrame(pose, candidate.pages, vp, [0, 0, 0, 0]);
    return setupPaintingLine(declared, painting, { width: W, height: H, data: new Uint8ClampedArray(setup.data) }, figureSilhouette(painting).data, owners, pose.pieces.map(p => p.slot), problems, backdrop === undefined ? undefined : sourceInRig(backdrop, W, H), figureMask, slotParts);
  }

  /** One decoder/poser lifetime per state; retain only finite bounds and identities, never atlas pages or rasters. */
  function seamStateBounds(build: string, state: string): SeamStateBounds {
    try {
      type Renderer = OfficialRenderer;
      const api = officialRenderer();
      if (['loadCandidate', 'throughPoser', 'sampleAnimation'].some(k => typeof api[k as keyof Renderer] !== 'function')) throw new Error('official posed-piece API unavailable');
      const skeleton = join(build, 'skeleton.json'), atlas = join(build, 'skeleton.atlas');
      const skeletonText = readFileSync(skeleton, 'utf8'), atlasText = readFileSync(atlas, 'utf8');
      const loaded = api.loadCandidate({ skeletonText, atlasText, atlasDir: build, label: 'setup seam union' }, { skeleton, atlas }, undefined);
      const frames = api.throughPoser(loaded.choice, poser => api.sampleAnimation(poser, 'still', STILL_FPS, { geometry: true })).value;
      if (frames.length === 0) throw new Error('no actual still frames');
      let bounds: SeamStateBounds['bounds'] = null, pieces = 0;
      const digest = createHash('sha256');
      for (const frame of frames) {
        if (!Number.isSafeInteger(frame.index) || !Number.isFinite(frame.time)) throw new Error('unreadable still identity');
        digest.update(JSON.stringify([frame.index, frame.time]));
        for (const piece of frame.pieces) {
          if (piece.world.length === 0 || piece.world.length % 2 !== 0 || !piece.world.every(Number.isFinite)) throw new Error('unreadable drawn vertices');
          pieces++;
          digest.update(JSON.stringify([piece.slot, piece.world, piece.tint]));
          for (let i = 0; i < piece.world.length; i += 2) {
            const x = piece.world[i], y = piece.world[i + 1];
            if (bounds === null) bounds = { minX: x, minY: y, maxX: x, maxY: y };
            else { bounds.minX = Math.min(bounds.minX, x); bounds.minY = Math.min(bounds.minY, y); bounds.maxX = Math.max(bounds.maxX, x); bounds.maxY = Math.max(bounds.maxY, y); }
          }
        }
      }
      return { ...checkRow('seam_scope.domain.states', 'rig', false, []), state, frames: frames.length, pieces, bounds,
        pose_sha256: digest.digest('hex') };
    } catch {
      refuseIfAny([{ code: 'CHECK_SEAM_DOMAIN', object: 'setup seam union state ' + JSON.stringify(state), detail: 'official selected candidate/still drawn-piece bounds are unavailable; no guessed or empty bounds are substituted' }]);
      throw new Error('unreachable');
    }
  }

  /**
   * Reference alpha uses the same 2x2 gather as seamPairRows. Actual support is
   * rasterised by the official renderer, never by a copied triangle algorithm.
   * Full ordered stacks retain third-party occlusion and gathering dependencies,
   * including translucent layers; unchanged names alone cannot establish inheritance.
   */
  function seamSupport(build: string, rigPath: string, set: FrameSet, placed: readonly SeamPlaced[], stacks: SeamStacks, stage: StageBox): SeamSupport {
    const [W, H] = [set.viewport.pixelWidth, set.viewport.pixelHeight];
    const n = W * H;
    const support: SeamSupport = { reference: new Int32Array(n), posed: new Int32Array(n), referenceDepth: new Uint8Array(n), posedDepth: new Uint8Array(n), drawings: [] };
    const touched = new Int32Array(n);
    const map = rigToFrameMap(stage, stage.height, set.viewport);
    placed.forEach((p, i) => {
      const art = createHash('sha256').update(p.image.data).digest('hex');
      const shape = [p.x, p.y, p.image.width, p.image.height];
      const signature = JSON.stringify(['reference', p.name, shape, art]);
      support.drawings?.push({ scope: 'reference', name: p.name, identity: p.name, order: i, geometry: createHash('sha256').update(JSON.stringify(shape)).digest('hex'), art });
      for (let y = 0; y < p.image.height; y++) for (let x = 0; x < p.image.width; x++) {
        if (p.image.data[(y * p.image.width + x) * 4 + 3] === 0) continue;
        // Each integer source sample gathers its own and the next row/column.
        for (const v of [p.y + y - 1, p.y + y]) for (const u of [p.x + x - 1, p.x + x]) {
          if (u < 0 || v < 0 || u >= stage.width || v >= stage.height) continue;
          const fx = u + map.tx, fy = v + map.ty;
          if (fx < 0 || fy < 0 || fx >= W || fy >= H) continue;
          const q = fy * W + fx;
          if (touched[q] === i + 1) continue;
          touched[q] = i + 1;
          support.reference[q] = stacks.append(support.reference[q], signature);
          support.referenceDepth[q] = Math.min(255, support.referenceDepth[q] + 1);
        }
      }
    });
    let boundary: SeamSupportUnavailable = { code: 'RENDERER_API_UNAVAILABLE' };
    try {
      type Renderer = OfficialRenderer;
      const api = officialRenderer();
      if (['loadCandidate', 'throughPoser', 'sampleAnimation', 'pageFor', 'projector', 'rasterisePiece'].some(k => typeof api[k as keyof Renderer] !== 'function')) throw new SeamSupportError(boundary);
      boundary = { code: 'SOURCE_RIG_UNREADABLE' };
      const sourceRig: unknown = JSON.parse(readFileSync(rigPath, 'utf8'));
      if (!isRecord(sourceRig) || (sourceRig.images !== undefined && typeof sourceRig.images !== 'string')) throw new SeamSupportError(boundary);
      const imageHome = resolve(dirname(rigPath), typeof sourceRig.images === 'string' ? sourceRig.images : '.');
      boundary = { code: 'RASTER_READ_UNAVAILABLE' };
      const skeleton = join(build, 'skeleton.json'), atlas = join(build, 'skeleton.atlas');
      const candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'), atlasDir: build, label: 'setup seam effects' }, { skeleton, atlas }, undefined);
      const pose = api.throughPoser(candidate.choice, p => api.sampleAnimation(p, 'still', STILL_FPS, { geometry: true })).value[0];
      boundary = { code: 'POSE_EXPORT_UNREADABLE' };
      const geometry: unknown = JSON.parse(readFileSync(join(set.dir, GEOMETRY_FILE), 'utf8'));
      const captured = isRecord(geometry) && Array.isArray(geometry.frames) ? geometry.frames[0] : null;
      if (pose === undefined || !isRecord(captured) || captured.index !== pose.index || captured.time !== pose.time || JSON.stringify(captured.attachments) !== JSON.stringify(pose.attachments)) throw new SeamSupportError({ code: 'POSE_MISMATCH' });
      const vp: RootCoverageViewport = { minX: set.viewport.x, minY: set.viewport.y, maxX: set.viewport.x + W, maxY: set.viewport.y + H, scale: 1, width: W, height: H };
      const project = api.projector(vp);
      pose.pieces.forEach((piece, i) => {
        if ('source' in piece) throw new SeamSupportError({ code: 'SOURCE_MAPPING_UNSUPPORTED', slot: piece.slot, feature: 'clipping' });
        const page = api.pageFor(candidate.pages, piece);
        const matches = pose.attachments?.filter(a => a.slot === piece.slot) ?? [];
        if (matches.length !== 1) throw new SeamSupportError({ code: 'POSE_ATTACHMENT_MISSING', slot: piece.slot });
        const posed = matches[0], identity = posed.attachment;
        const source = seamSourceAttachment(sourceRig, piece.slot, identity);
        boundary = { code: 'SOURCE_IMAGE_UNREADABLE', slot: piece.slot, attachment: identity };
        const imagePath = resolve(imageHome, String(source.image));
        const own = readPng(imagePath);
        const art = createHash('sha256').update(own.data).digest('hex');
        const signature = seamDrawingSignature({ slot: piece.slot, attachment: identity, source,
          image: { width: own.width, height: own.height, rgba_sha256: art }, vertices: posed.vertices, color: posed.color });
        // Reporting may name a global draw index; it never enters the signature.
        support.drawings?.push({ scope: 'posed', name: piece.slot, identity, order: i,
          geometry: createHash('sha256').update(JSON.stringify(seamSourceValue({ source: Object.fromEntries(Object.entries(source).filter(([key]) => key !== 'image')), vertices: posed.vertices, color: posed.color }))).digest('hex'), art, source_png_sha256: createHash('sha256').update(readFileSync(imagePath)).digest('hex') });
        boundary = { code: 'RASTER_READ_UNAVAILABLE', slot: piece.slot, attachment: identity };
        api.rasterisePiece(page, piece, project, vp, (x, y, _r, _g, _b, alpha) => {
          if (alpha <= 0) return;
          const q = y * W + x;
          // A mesh may emit more than one clipped triangle from the same drawing.
          if (touched[q] === -(i + 1)) return;
          touched[q] = -(i + 1);
          support.posed[q] = stacks.append(support.posed[q], signature);
          support.posedDepth[q] = Math.min(255, support.posedDepth[q] + 1);
        });
      });
    } catch (error) {
      support.unavailable = error instanceof SeamSupportError ? error.reason : boundary;
    }
    return support;
  }

  /**
   * The setup pose against the painting with `assemble`'s recomposite figures,
   * by `assemble`'s own function (`measureRecomposite`): mean |d| and the share
   * within 8 over the mean channel, error pixels over 40 by the max channel, the
   * uncovered ones where nothing has alpha above 128, and their 8-connected
   * holes — over the stage's W x H pixels, which is assemble's population.
   *
   * What stands in for assemble's two inputs, because the setup pose is what is
   * measured and the parts are not read:
   * - **The recomposite.** assemble composites onto opaque white; rigc renders
   *   onto its opaque `background` (232 grey, rig-c's `BACKGROUND`), so the
   *   frame carries no alpha. A second still of the same pose, every slot tinted
   *   black ({@link blackRig}), is the background times what the art lets
   *   through, channel by channel: `black = bg (1 - a)`. The pose over white is
   *   then `open + (255 - bg) black / bg` — exact for every slot drawn with the
   *   normal blend, which is every slot rig-parts writes.
   * - **The coverage.** assemble's "a part has alpha above 128" becomes "the
   *   setup pose has alpha above 128", the alpha read as `255 (1 - black / bg)`
   *   on the channel that lets most through. Where two translucent parts overlap
   *   the stack's alpha exceeds either part's, so a pixel uncovered here is
   *   uncovered in assemble's reading too, never the reverse.
   *
   * Both are carried from the frame's grid onto the stage's with the seam's map
   * turned round ({@link frameToRigMap}, pixel centre to pixel centre, issue
   * #209), through the same bilinear `warpAffine` in float32, the border reading
   * as no art; then rounded to 8 bits, as assemble's composite is.
   */
  function sourceFigures(open: Raster, black: Raster, vp: Viewport, background: readonly [number, number, number, number], stage: StageBox, srcr: Raster, map?: ScaleTranslate): RecompositeFigures {
    const problems: Problem[] = [];
    for (const [label, f] of [['the setup-pose frame', open], ['the black-tinted setup-pose frame', black]] as const) {
      if (f.width !== vp.pixelWidth || f.height !== vp.pixelHeight) problems.push({ code: 'CHECK_SOURCE_GRID', object: label, detail: `is ${f.width}x${f.height}; frames.json's viewport is ${vp.pixelWidth}x${vp.pixelHeight}` });
    }
    if (background[3] !== 255 || background.slice(0, 3).some((c) => c === 0)) {
      problems.push({ code: 'CHECK_SOURCE_GRID', object: 'the render background', detail: `is ${JSON.stringify(background)}; an opaque background with no channel at 0 is required — the coverage is read as how much of it the black-tinted pose lets through` });
    }
    if (srcr.width !== stage.width || srcr.height !== stage.height) problems.push({ code: 'CHECK_SOURCE_GRID', object: 'the painting on the rig canvas', detail: `is ${srcr.width}x${srcr.height}; the stage is ${stage.width}x${stage.height}` });
    refuseIfAny(problems);
    const [W, H] = [stage.width, stage.height];
    const n = vp.pixelWidth * vp.pixelHeight;
    // Ink = 255 - the pose over white, so the warp's border 0 reads as white paper; channel 3 is the coverage alpha.
    const ink = newFloatImage(vp.pixelWidth, vp.pixelHeight, 4);
    for (let p = 0; p < n; p++) {
      let through = 0;
      for (let c = 0; c < 3; c++) {
        const t = black.data[p * 4 + c] / background[c];
        if (t > through) through = t;
        ink.data[p * 4 + c] = 255 - (open.data[p * 4 + c] + (255 - background[c]) * t);
      }
      ink.data[p * 4 + 3] = 255 * (1 - Math.min(1, through));
    }
    // The seam's map turned round, centre to centre (issue #209).
    const warped = warpAffine(ink, map ?? frameToRigMap(stage, H, vp), W, H, 'bilinear');
    const to8 = (v: number): number => Math.min(255, Math.max(0, Math.round(v)));
    const can = newRaster(W, H);
    const cover = newRaster(W, H);
    for (let p = 0; p < W * H; p++) {
      for (let c = 0; c < 3; c++) can.data[p * 4 + c] = to8(255 - warped.data[p * 4 + c]);
      can.data[p * 4 + 3] = 255;
      cover.data[p * 4 + 3] = to8(warped.data[p * 4 + 3]);
    }
    const record: PartRecord = { name: SETUP_POSE_COVER, from: SETUP_POSE_COVER, x: 0, y: 0, w: W, h: H, opaque_px: 0, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 };
    return measureRecomposite(can, srcr, [{ record, image: cover }]);
  }

  /** {@link sourceFigures} as the line `check.json` carries: assemble's `recomposite` block's figures and limits, the largest hole's box, and what was compared. */
  function sourceLine(fig: RecompositeFigures, painting: Raster, stage: StageBox, vp: Viewport): ReportedLine {
    const r = recompositeRecord(fig);
    return {
      status: 'REPORTED',
      painting_px: `${painting.width}x${painting.height}`,
      stage_px: `${stage.width}x${stage.height}`,
      render_px: `${vp.pixelWidth}x${vp.pixelHeight}`,
      render_scale: Number(vp.scale.toFixed(4)),
      mean_abs: r.mean_abs,
      within_limit: r.within_limit,
      within_share: r.within_share,
      error_limit: r.error_limit,
      error_px: r.error_px,
      covered_alpha: r.covered_alpha,
      uncovered_error_px: r.uncovered_error_px,
      hole_count: r.hole_count,
      largest: r.holes.length === 0 ? null : { px: r.holes[0].px, box: boxText(r.holes[0]) },
    };
  }

  return { measureSetupPainting, seamStateBounds, sourceFigures, sourceLine, seamSupport };
}
