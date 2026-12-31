import type { PartRecord } from './parts.ts';
import type { ArtMask, FrameMap, PosedTriangles, RigRegion, WorldBox } from './instruments.ts';
import {
  type VisibleSwayReading, finishVisibleSway, requireVisibleSwayModel, swayRefusal, visibleSwayCentroidDelta,
  type HeadBone, type ReadingSkip, STILL_INSTRUMENT, type SetupBone, type StillHalf, TIP_INSTRUMENT,
  TIP_RATIO_FLOOR, TIP_REST_RATIO_CEILING, TIP_TRAVEL_FLOOR, type TipExceptions, type TipUnmeasuredReason,
  carrierExcitation, carrierFrame, idleDrivenSlots, idleSliderDrivenSlots, quoteParts, ridesOnly, tagWords,
} from './check-idle.ts';
import type { EnvironmentStep } from '@rig-c/core/render-shared';
import type { VisibleSwayRequest } from './requirements.ts';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { CheckInputs, FrameSet, FullInputs } from './check-inputs.ts';
import { GEOMETRY_FILE, attachmentPoses, boneTrackOf, isRecord, readGeometry, round3, skip } from './check-motion.ts';
import type { IdleGeometry } from './check-stretch.ts';
import type { JudgementLine } from './check.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { RIGC_GEOMETRY_VERSION } from './check-gate.ts';
import { checkRow, checkSlotParts, checkSlotRow } from './checkrow.ts';
import { cropToSpineY } from './coords.ts';
import { dirname, join } from 'node:path';
import { readPng } from './raster/png.ts';
import { sig4 } from './check-wind.ts';
import { bindManifestLines } from './check-judgements-manifest.ts';
import { bindBreath } from './check-judgements-breath.ts';
import { bindChains } from './check-judgements-chains.ts';
import { bindSway } from './check-judgements-sway.ts';
import { bindBlink } from './check-judgements-blink.ts';

type JudgementsDependencies = {
  FACE_FEATURE_TAGS: typeof import('./instruments.ts').FACE_FEATURE_TAGS;
  FACE_TAGS: typeof import('./instruments.ts').FACE_TAGS;
  FEET_TAGS: typeof import('./instruments.ts').FEET_TAGS;
  SWING_TAGS: typeof import('./instruments.ts').SWING_TAGS;
  TORSO_TAGS: typeof import('./instruments.ts').TORSO_TAGS;
} & Pick<typeof import('./instruments.ts'), 'blinkFigures' | 'boxLabel' | 'breathHeat' | 'chainFigures' | 'chainToward' | 'crossingOf' | 'frameBox' | 'halfTravels' | 'heatField' | 'partWorldBox' | 'partsTagged' | 'regionHeat' | 'setupToFrame' | 'stillReading' | 'stillTolerance' | 'sweptBox' | 'tipRootBands' | 'topmostIndex'>
  & Pick<typeof import('./check.ts'), 'chainsCarrying' | 'officialRenderer'>
  & Pick<typeof import('./parts.ts'), 'partImageReference'>
  & Pick<typeof import('./requirements.ts'), 'placedArt'>
  & Pick<typeof import('./assemble.ts'), 'scenePhrase'>;

/** Bind cyclic stage dependencies only when the caller starts a reading. */
export function bindJudgements({
  FACE_FEATURE_TAGS, FACE_TAGS, FEET_TAGS, SWING_TAGS, TORSO_TAGS, blinkFigures, boxLabel, breathHeat,
  chainFigures, chainToward, chainsCarrying, crossingOf, frameBox, halfTravels, heatField, officialRenderer,
  partImageReference, partWorldBox, partsTagged, placedArt, regionHeat, scenePhrase, setupToFrame, stillReading,
  stillTolerance, sweptBox, tipRootBands, topmostIndex,
}: JudgementsDependencies) {
  const { holesLine, altHolesLine, exceptionProblems, plantedFeet } = bindManifestLines({ FEET_TAGS, SWING_TAGS, partsTagged, scenePhrase });
  const { breathLine } = bindBreath({ FEET_TAGS, TORSO_TAGS, boxLabel, breathHeat, frameBox, heatField, partsTagged, regionHeat, plantedFeet });
  const { hangBone, tipHang, offChainClause, chainRootsBelowArtClause, breathCarrier, breathingSegmentRemedy, chainDirection, chainLine } = bindChains({ chainFigures, chainToward, chainsCarrying, halfTravels });
  const resolveVisibleSwaySubject = bindSway(tipRootBands);
  const { blinkLine } = bindBlink({ blinkFigures, boxLabel, frameBox });

  function measureVisibleSway(inp: CheckInputs, buildDir: string, modelSha256: string, idleDir: string, idle: FrameSet | null,
    request: VisibleSwayRequest, target: ReturnType<typeof resolveVisibleSwaySubject>): VisibleSwayReading {
    const { threshold_px, ...subject } = request;
    const common = { spec: 'rig-parts-visible-sway/1', clip: 'idle', metric: 'peak_to_peak_tip_minus_root_x', unit: 'output_px',
      comparator: 'gte', subject, threshold_px, model_sha256: modelSha256 } as const;
    if (idle === null) return { ...common, sampling: null, ...finishVisibleSway([], threshold_px, 'missing_idle') };

    const model = readFileSync(join(buildDir, 'skeleton.model.json'));
    requireVisibleSwayModel(modelSha256, createHash('sha256').update(model).digest('hex'));
    const sidecar = readFileSync(join(idleDir, 'frames.json'));
    const meta = JSON.parse(sidecar.toString('utf8')) as { spec: string; physicsMode?: 'off'; skin?: string; environment?: EnvironmentStep[];
        preroll?: number; sets: { animation: string; preroll?: number }[]; slots?: string[]; hidden?: string[] };
    if (meta.spec !== 'rigc-frames/1' || meta.sets.length !== 1 || meta.sets[0].animation !== common.clip || meta.slots || meta.hidden) {
      return swayRefusal('CHECK_VISIBLE_SWAY_TAKE', 'idle_frames/frames.json', 'requires the whole packed idle frame set');
    }
    const preroll = meta.sets[0].preroll ?? meta.preroll ?? 0;
    const vp = idle.viewport;
    const viewport = { minX: vp.x, minY: vp.y, maxX: vp.x + vp.width, maxY: vp.y + vp.height, scale: vp.scale, width: vp.pixelWidth, height: vp.pixelHeight };
    const stamp = createHash('sha256').update(sidecar);
    for (const frame of idle.frames) stamp.update(readFileSync(join(idle.dir, frame.name)));
    const sampling = { start_s: 0, end_s: idle.duration, fps: idle.fps, viewport: vp,
      physics: meta.physicsMode ?? 'on', preroll, frames_sha256: stamp.digest('hex') } as const;
    if (!tipHang(inp.rig, inp.motion, target.slot, target.attachmentKey).onLink) {
      return { ...common, sampling, ...finishVisibleSway(idle.frames.map(() => null), threshold_px, 'missing_link') };
    }
    const api = officialRenderer();
    const skeleton = join(buildDir, 'skeleton.json'), atlas = join(buildDir, 'skeleton.atlas');
    const candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'),
      atlasDir: buildDir, label: 'packed visible sway' }, { skeleton, atlas }, undefined);
    const { value: frames } = api.throughPoser(candidate.choice, poser => api.sampleAnimation(poser, common.clip, idle.fps,
      { geometry: true, preroll: preroll || undefined, physicsMode: meta.physicsMode, skin: meta.skin, environment: meta.environment }));
    if (frames.length !== idle.frames.length || idle.stride !== 1) {
      return swayRefusal('CHECK_VISIBLE_SWAY_TAKE', 'packed idle', `sampled ${frames.length} frames; expected the retained ${idle.frames.length} frames at stride 1`);
    }
    const project = api.projector(viewport);
    let drawn = false;
    const values = frames.map((frame, index) => {
      const retained = idle.frames[index];
      const full = api.renderFrame(frame, candidate.pages, viewport, idle.background);
      if (frame.index !== retained.index || full.width !== retained.image.width || full.height !== retained.image.height
        || !Buffer.from(full.data).equals(Buffer.from(retained.image.data))) {
        return swayRefusal('CHECK_VISIBLE_SWAY_TAKE', retained.name, 'Core render does not match the retained packed idle sample and grid');
      }
      const shown = frame.attachments?.find(x => x.slot === target.slot);
      const ix = frame.pieces.findIndex(p => p.slot === target.slot);
      if (ix < 0 || shown?.attachment !== target.attachment) return null;
      drawn = true;
      const selected = api.renderFrame({ ...frame, pieces: frame.pieces.filter(p => p.slot === target.slot) }, candidate.pages, viewport, [0, 0, 0, 0]);
      const front = api.renderFrame({ ...frame, pieces: frame.pieces.slice(ix + 1).filter(p => p.slot !== target.slot) }, candidate.pages, viewport, [0, 0, 0, 0]);
      return visibleSwayCentroidDelta(selected, front, target.bands, viewport, project);
    });
    return { ...common, sampling, ...finishVisibleSway(values, threshold_px, drawn ? 'no_visible_regions' : 'attachment_not_drawn') };
  }

  /** The sentence a feet half carries when every footwear part is declared not planted (issue #231). */
  function noneHeldText(declared: readonly string[], forwardedFrom?: Readonly<Record<string, string>>): string {
    const hasForwarded = declared.some((n) => forwardedFrom?.[n] !== undefined);
    if (!hasForwarded) {
      return `every ${tagWords(FEET_TAGS)} part (${declared.map((n) => `"${n}"`).join(', ')}) is declared not planted by the scene file's not_planted, so there are no feet to hold still`;
    }
    const listed = declared.map((n) => {
      const srcBuild = forwardedFrom?.[n];
      return srcBuild !== undefined
        ? `"${n}" (forwarded from build "${srcBuild}" check/check.json)`
        : `"${n}" (scene requirements)`;
    });
    return `every ${tagWords(FEET_TAGS)} part (${listed.join(', ')}) is declared not planted, so there are no feet to hold still`;
  }

  /**
   * (4) Each swinging part's tip travels further than its root: how far the art
   * in the lower half of the part's box travels against the upper half — the
   * centroid of the art's area inside each fixed half, through the posed mesh
   * ({@link halfTravels}) — read off the idle's `geometry.json`. Until issue
   * #118 the halves were read off the part rendered alone at `--max 640`, a
   * binary-coverage centroid per half; every root half on the three examples
   * travels under a frame pixel, where that centroid scatters by up to 0.3 px
   * with the grid, so the ratio was set by the grid.
   *
   * Issue #231: the scene file's `not_swinging` parts are left out, each row
   * saying so, and its `rises` parts are read with the halves swapped once the
   * chain carrying each is measured to rise ({@link chainDirection}; refused by
   * name otherwise); both lists are the line's first figures. Without them the
   * line is the one written before. Issue #322: the chain is read at its last
   * link, and a declared row carries `tip_read`, the reading that let it rise.
   *
   * Issue #245: a part the scene declares `rests` — its tip at rest while its
   * root moves — is measured with the same halves and held to the opposite
   * relation: tip / root at most {@link TIP_REST_RATIO_CEILING}. Its row says
   * so first (`declared: "rests"`), the list is the line's first figure after
   * the other two, and the ceiling follows the floor.
   *
   * Issue #987: the halves are read against the bone the part hangs from
   * ({@link hangBone}, through {@link carrierFrame}), so a chain that trails its
   * body's carry is not scored as a tip that moves less; the row names that bone
   * (`hang_from`) and keeps the world reading (`world_*`). A half that travels 0
   * at the line's precision is 0, so a part that rides its carrier whole reads
   * 0 / 0 and fails, not a ratio of round-off. Issue #994 applies the fixed
   * 0.5 rig px art-grid policy to max(root, tip) of a link part after this guard.
   * Issue #1308 distinguishes a rigid 0 / 0 on a measured static carrier chain
   * with CHECK_CARRIER_NOT_EXCITED; incomplete excitation data keeps the prior
   * failure. Below-floor rows retain their policy and name the measured driver.
   */
  function tipLine(inp: FullInputs, geometryPath: string, frames: number, problems: Problem[], excepted: TipExceptions, skipped: ReadingSkip<'TIP_OVER_ROOT'>): JudgementLine {
    const swing = partsTagged(inp.parts, SWING_TAGS);
    if (swing.length === 0) return skipped(`no part comes from a See-through ${tagWords(SWING_TAGS)} layer, so there is no hem or sleeve to swing`, 'no-swing-parts');
    const poses = attachmentPoses(geometryPath, frames);
    const idleGeo = readGeometry(geometryPath, frames);
    // Issue #231: a part declared `rises` is read up only when the chain carrying it does rise, measured at the setup pose.
    // Issue #322: at its last link, the end the tip half is the art of; the row says what was read.
    const risesRead = new Map<string, string>();
    if (excepted.rises.length > 0) {
      const geo = readGeometry(geometryPath, frames);
      const origins = new Map<string, SetupBone>();
      for (const b of Array.isArray(geo?.setupBones) ? geo.setupBones : []) {
        if (isRecord(b) && typeof b.name === 'string' && typeof b.worldX === 'number' && typeof b.worldY === 'number') {
          origins.set(b.name, { x: b.worldX, y: b.worldY, ...(typeof b.a === 'number' && typeof b.c === 'number' ? { a: b.a, c: b.c } : {}) });
        }
      }
      const refused: Problem[] = [];
      excepted.rises.forEach((name, i) => {
        const dir = chainDirection(inp.rig, inp.motion, name, origins);
        if ('toward' in dir && dir.toward === 'up') {
          risesRead.set(name, dir.chains.join('; '));
          return;
        }
        const risesBuild = excepted.forwardedFrom?.rises?.[name];
        refused.push({
          code: 'REQUIREMENTS_TIP_EXCEPTION',
          object: risesBuild !== undefined ? `build "${risesBuild}" check/check.json field "declared_rises"` : `${excepted.path} field "rises"[${i}]`,
          detail: `names part "${name}", whose tip is not up: ${'none' in dir ? dir.none : `its chain runs ${dir.toward} — ${dir.chains.join('; ')}`}; a part declared rises must be carried by a chain whose last link runs up at the setup pose — from its origin along its length, or, a last link with no length, from the link before's origin to its own`,
        });
      });
      refuseIfAny(refused);
    }
    const rows: Array<Record<string, unknown>> = [];
    let measured = 0;
    let failed = false;
    for (const p of swing) {
      if (excepted.not_swinging.includes(p.name)) {
        const fromBuild = excepted.forwardedFrom?.not_swinging?.[p.name];
        const unmeasuredReason: TipUnmeasuredReason = 'declared_not_swinging';
        rows.push({
          ...checkRow('TIP_OVER_ROOT.parts', 'part', false, [p.name]),
          part: p.name,
          ...(fromBuild === undefined ? {} : { forwarded_from_build: fromBuild }),
          unmeasured: fromBuild !== undefined
            ? `declared not swinging by build "${fromBuild}" check/check.json (not_swinging), so it is not held to the bar`
            : "declared not swinging by the scene file's not_swinging, so it is not held to the bar",
          unmeasured_reason: unmeasuredReason,
        });
        continue;
      }
      // Issue #349: a limb segment is rigid on its one bone and turns at its joint; it does not hang, so no tip trails a root.
      if (p.limb !== undefined) {
        const unmeasuredReason: TipUnmeasuredReason = p.limb.band !== undefined ? 'hybrid_band' : 'limb_segment';
        rows.push({ ...checkRow('TIP_OVER_ROOT.parts', 'part', false, [p.name]), part: p.name, unmeasured: p.limb.band !== undefined ? `a hybrid joint band (config.limbs.${p.limb.name}): it bends between adjacent carriers, does not hang, and is not held to the tip-over-root bar` : `a limb segment (config.limbs.${p.limb.name}), rigid on its one bone "${p.limb.bone}": it turns at its joint and does not hang, so it is not held to the bar`, unmeasured_reason: unmeasuredReason });
        continue;
      }
      const rises = excepted.rises.includes(p.name);
      const rests = excepted.rests.includes(p.name);
      const [rootHalf, tipHalf] = rises ? ['lower', 'upper'] : ['upper', 'lower'];
      const art = placedArt(p.x, p.y, readPng(join(dirname(inp.partsDir), partImageReference(p).path)));
      const shown = poses.map((f) => f.get(p.name) ?? null);
      const w = halfTravels(art, p, inp.stage, shown, rises ? 'up' : 'down');
      // Issue #987: the halves are read in the frame of the bone the part hangs from; the world reading rides beside them.
      const hanging = tipHang(inp.rig, inp.motion, p.name);
      const hangFound = hanging.bone;
      const frameOf = carrierFrame(idleGeo, hangFound);
      const hang = frameOf === null ? null : hangFound;
      const toCarrier = frameOf ?? ((_i: number, posed: readonly number[]) => posed.slice());
      const held = shown.map((f, i) => (f === null ? null : { rest: f.rest, triangles: f.triangles, posed: toCarrier(i, f.posed) }));
      const c = hang === null ? w : halfTravels(art, p, inp.stage, held, rises ? 'up' : 'down');
      // A part not declared writes the row it wrote before issue #231; a declared one says which half is its tip's.
      const rowForwardedFrom = (rises ? excepted.forwardedFrom?.rises?.[p.name] : undefined) ?? (rests ? excepted.forwardedFrom?.rests?.[p.name] : undefined);
      const said = {
        ...(rests ? { declared: 'rests' } : {}),
        ...(rises ? { tip_half: tipHalf, tip_read: risesRead.get(p.name) as string } : {}),
        ...(rowForwardedFrom === undefined ? {} : { forwarded_from_build: rowForwardedFrom }),
      };
      if (w.root === null || w.tip === null || c.root === null || c.tip === null) {
        const half = w.root === null || c.root === null ? rootHalf : tipHalf;
        const unmeasuredReason: TipUnmeasuredReason = shown[0] === null ? 'no_attachment' : 'empty_half';
        rows.push({ ...checkRow('TIP_OVER_ROOT.parts', 'part', false, [p.name]), part: p.name, ...said, unmeasured: shown[0] === null ? 'its slot shows no attachment on idle frame 0' : `on idle frame 0 the ${half} half of its box holds no art its attachment draws`, unmeasured_reason: unmeasuredReason });
        continue;
      }
      // Issue #987: a half that does not move against its carrier, read at the line's precision, is 0 and not the
      // arithmetic's residue — a rigid part reads 0 / 0, not a ratio of two round-off figures.
      const t = { root: round3(c.root) === 0 ? 0 : c.root, tip: round3(c.tip) === 0 ? 0 : c.tip };
      const ratio = t.root > 0 ? round3(t.tip / t.root) : null;
      const worldRatio = w.root > 0 ? round3(w.tip / w.root) : null;
      // Issue #245: a resting tip is held to the opposite relation — no further than its root, at the line's precision.
      const rigid = t.root === 0 && t.tip === 0;
      const ok = !rigid && (rests ? (ratio === null ? t.tip === 0 : ratio <= TIP_REST_RATIO_CEILING) : ratio === null ? t.tip > 0 : ratio >= TIP_RATIO_FLOOR);
      rows.push({ ...checkRow('TIP_OVER_ROOT.parts', 'part', !ok && !(!rigid && hanging.onLink && Math.max(c.root, c.tip) < TIP_TRAVEL_FLOOR), [p.name]), part: p.name, ...said, hang_from: hang, root_rig_px: round3(t.root), tip_rig_px: round3(t.tip), ratio, world_root_rig_px: round3(w.root), world_tip_rig_px: round3(w.tip), world_ratio: worldRatio });
      // Structural 0 / 0 stays a failure before the link-only magnitude policy (issue #994).
      if (!rigid && hanging.onLink && Math.max(c.root, c.tip) < TIP_TRAVEL_FLOOR) {
        const excitation = carrierExcitation(inp.rig, idleGeo, hangFound);
        const unmeasuredReason: TipUnmeasuredReason = 'below_travel_floor';
        rows[rows.length - 1] = { ...rows[rows.length - 1], travel_floor_rig_px: TIP_TRAVEL_FLOOR,
          measured_driver: excitation === null ? 'unavailable' : excitation.driver ?? 'none',
          unmeasured: "below half a rig pixel: the motion does not show on the art's own grid",
          unmeasured_reason: unmeasuredReason };
        continue;
      }
      measured++;
      const against = hang === null ? 'in the world' : `against \`${hang}\`, the bone it hangs from`;
      const inWorld = hang === null ? '' : `; in the world ${round3(w.tip)} and ${round3(w.root)}, ratio ${worldRatio ?? 'undefined'}`;
      const travels = `the art in its ${tipHalf} half travels ${round3(t.tip)} rig px and in its ${rootHalf} half ${round3(t.root)} rig px ${against}`;
      const excitation = rigid && hang !== null ? carrierExcitation(inp.rig, idleGeo, hang) : null;
      const stillRemedy = rigid ? `; if this part is meant to stay still, list it in the requirements JSON passed to \`--requirements\` as \`"not_swinging": [${JSON.stringify(p.name)}]\` (remove this part from \`rises\` and \`rests\` if listed there)` : '';
      if (rigid && excitation !== null && excitation.driver === null) {
        failed = true;
        rows[rows.length - 1] = { ...rows[rows.length - 1], carrier_chain: excitation.chain, measured_driver: 'none' };
        problems.push({
          code: 'CHECK_CARRIER_NOT_EXCITED',
          object: `part "${p.name}", box ${p.x},${p.y} ${p.w}x${p.h} rig px, posed by the idle's geometry${rests ? ', declared rests' : ''}${rises ? ', declared rises' : ''}`,
          detail: `${travels}; root-to-carrier chain [${excitation.chain.map(name => `\`${name}\``).join(' > ')}] has no measured world translation or affine motion on the sampled idle frames; a moving carrier or ancestor is required to measure trailing motion — excite that chain and measure again${stillRemedy}`,
        });
      } else if (!ok && rests && !rigid) {
        failed = true;
        problems.push({
          code: 'CHECK_TIP_OVER_ROOT',
          object: `part "${p.name}", box ${p.x},${p.y} ${p.w}x${p.h} rig px, posed by the idle's geometry, declared rests${rises ? ' and rises' : ''}`,
          detail: `${travels} (ratio ${ratio ?? 'undefined: the root does not move'}${inWorld}); the scene file's rests declares its tip at rest, so a ratio <= ${TIP_REST_RATIO_CEILING} is required — the tip swings: the chain's amplitudes grow toward the tip, or the tip of the mesh is weighted to a bone the idle swings; re-check STRESS_OFF_CHAIN after every remedy`,
        });
      } else if (!ok) {
        failed = true;
        // Issue #262: a root the breath carries is named with its carrier, not blamed on the chain.
        // Issue #351: when the breath carries the root and the chain is also below the bar, or when the mesh is weighted
        // off its chain without a breath carrier, name that too instead of only blaming the chain's amplitudes.
        // Issue #987: only a breath under the hang bone moves the root against it; one at or above it is in the frame.
        const carry = breathCarrier(inp.rig, inp.motion, p.name, () => readGeometry(geometryPath, frames), { art, box: p, stage: inp.stage, shown, toward: rises ? 'up' : 'down', root: t.root, tip: t.tip, hang, toCarrier });
        if (carry !== null) rows[rows.length - 1] = { ...rows[rows.length - 1], carried_by: carry.bone, breath_rig_px: round3(carry.breath), root_without_breath_rig_px: round3(carry.root), tip_without_breath_rig_px: round3(carry.tip) };
        const offChain = carry === null && round3(t.tip) > 0 ? offChainClause(inp.rig, inp.motion, p.name) : null;
        const misplaced = rises || carry !== null || offChain !== null ? null : chainRootsBelowArtClause(inp.rig, inp.motion, p, inp.stage, idleGeo?.setupBones);
        const hangName = hang === null ? 'the bone the part hangs from' : `\`${hang}\`, the bone the part hangs from`;
        const held = carry === null ? '' : `the root travels with the breath (${round3(t.root)} px of ${round3(carry.breath)} px): it is carried by \`${carry.bone}\`, which moves it more than the tip; with \`${carry.keyed}\`'s translate held still the root travels ${round3(carry.root)} rig px and the tip ${round3(carry.tip)}`;
        const heldRatio = carry === null ? '' : `ratio ${carry.root > 0 ? round3(carry.tip / carry.root) : 'undefined: the root moves only with it'}`;
        const chainRemedy = carry === null || carry.link ? '' : breathingSegmentRemedy(inp.rig, inp.motion, p.name, carry.bone, carry.keyed, hangName);
        const why =
          carry === null
            ? `${t.root === 0 && t.tip === 0 && hang !== null ? `nothing in it moves against \`${hang}\`: it rides that bone whole; ` : ''}the chain's amplitudes do not grow toward the tip, or the mesh is not weighted to the chain${offChain === null ? '' : `; ${offChain}`}`
            : carry.link
              ? `${held}, which ${carry.passes ? `the bar passes (${heldRatio})` : `is still below the bar (${heldRatio}, < ${TIP_RATIO_FLOOR})`} — \`${carry.bone}\` is a link of the chain the part hangs on, so its segment stays: key \`${carry.keyed}\`'s translate on ${hangName} or a bone above it, where this reading takes it out, not under it${carry.passes ? '' : ", and grow the chain's amplitudes toward the tip"}`
              : carry.passes
                ? `${held}, which the bar passes (${heldRatio}) — bind the root to ${hangName}, not to \`${carry.bone}\``
                : `${held}, which is still below the bar (${heldRatio}, < ${TIP_RATIO_FLOOR}) — drop the segment on \`${carry.bone}\` from \`meshes.${p.name}.segments\` (or bind the root to ${hangName}, not to \`${carry.bone}\`) and grow the chain's amplitudes toward the tip`;
        problems.push({
          code: 'CHECK_TIP_OVER_ROOT',
          object: `part "${p.name}", box ${p.x},${p.y} ${p.w}x${p.h} rig px, posed by the idle's geometry${rises ? ', declared rises' : ''}`,
          detail: `${travels} (ratio ${ratio ?? (hang === null ? 'undefined: nothing moves' : `undefined: nothing moves against \`${hang}\``)}${inWorld}); a ratio >= ${TIP_RATIO_FLOOR} is required — ${misplaced ?? why}${chainRemedy}${stillRemedy}; re-check STRESS_OFF_CHAIN after every remedy`,
        });
      }
    }
    const declared = {
      ...(excepted.not_swinging.length === 0 ? {} : { declared_not_swinging: swing.filter((p) => excepted.not_swinging.includes(p.name)).map((p) => p.name) }),
      ...(excepted.rises.length === 0 ? {} : { declared_rises: swing.filter((p) => excepted.rises.includes(p.name)).map((p) => p.name) }),
      ...(excepted.rests.length === 0 ? {} : { declared_rests: swing.filter((p) => excepted.rests.includes(p.name)).map((p) => p.name) }),
    };
    const fwdNotSwinging = Object.fromEntries(swing.filter((p) => excepted.forwardedFrom?.not_swinging?.[p.name] !== undefined).map((p) => [p.name, excepted.forwardedFrom!.not_swinging![p.name]]));
    const fwdRises = Object.fromEntries(swing.filter((p) => excepted.forwardedFrom?.rises?.[p.name] !== undefined).map((p) => [p.name, excepted.forwardedFrom!.rises![p.name]]));
    const fwdRests = Object.fromEntries(swing.filter((p) => excepted.forwardedFrom?.rests?.[p.name] !== undefined).map((p) => [p.name, excepted.forwardedFrom!.rests![p.name]]));
    const forwardedMap = {
      ...(Object.keys(fwdNotSwinging).length === 0 ? {} : { not_swinging: fwdNotSwinging }),
      ...(Object.keys(fwdRises).length === 0 ? {} : { rises: fwdRises }),
      ...(Object.keys(fwdRests).length === 0 ? {} : { rests: fwdRests }),
    };
    const forwardedBlock = Object.keys(forwardedMap).length === 0 ? {} : { forwarded_from_build: forwardedMap };
    const figures = { ...declared, ...forwardedBlock, instrument: TIP_INSTRUMENT, parts: rows, ratio_floor: TIP_RATIO_FLOOR,
      ...(excepted.rests.length === 0 ? {} : { rest_ratio_ceiling: TIP_REST_RATIO_CEILING }) };
    if (measured === 0) {
      const reasons = rows.map((r) => {
        const travel = r.travel_floor_rig_px === undefined ? '' : `; root ${String(r.root_rig_px)} rig px, tip ${String(r.tip_rig_px)} rig px, floor ${String(r.travel_floor_rig_px)} rig px; measured driver ${String(r.measured_driver)}`;
        return `${String(r.part)}: ${String(r.unmeasured)}${travel}`;
      });
      const skipCode = rows.length > 0 && rows.every((r) => r.unmeasured_reason === 'below_travel_floor') ? 'below-travel-floor' : 'no-reading';
      return { ...skipped(`none of ${quoteParts(swing)} could be measured: ${reasons.join('; ')}`, skipCode),
        ...figures };
    }
    return { status: failed ? 'FAIL' : 'PASS', ...figures };
  }

  function headBoneOf(inp: Pick<FullInputs, 'rig' | 'parts'>): HeadBone {
    const face = partsTagged(inp.parts, FACE_TAGS);
    if (face.length === 0) return { none: `no part comes from a See-through ${tagWords(FACE_TAGS)} layer` };
    const slotBone = new Map((Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord).map((sl) => [String(sl.name), typeof sl.bone === 'string' ? sl.bone : null]));
    const bones = [...new Set(face.map((p) => slotBone.get(p.name) ?? null))];
    if (bones.length === 1 && bones[0] !== null) return { bone: bones[0] };
    return { none: `the face parts ride ${face.map((p) => `"${p.name}" on ${JSON.stringify(slotBone.get(p.name) ?? null)}`).join(', ')}; the head frame is one bone's, so they must share a slot bone` };
  }

  /**
   * (7) Nothing moves that should hold still (issue #123), read off the idle's
   * posed geometry. The face half asks whether the face and the parts drawn
   * over it that the head carries keep their place relative to the head bone —
   * the bone the face's slot rides — over the idle; the feet half whether the
   * feet keep theirs on the screen (they ride the root, which the idle does not
   * key, so the screen is their own frame).
   *
   * The face's still set, derived from the rig and the motion, never from a
   * list: the `face` slots, and every slot drawn after the first of them whose
   * art overlaps a face part's art at the setup pose, whose every attachment the
   * head bone alone carries ({@link ridesOnly}), and which the idle does not key
   * by slot ({@link idleDrivenSlots}, reported as `driven_slots`). The features
   * the blink and the brows move ride bones of their own, so they are not in it.
   * The feet's still set is the `footwear` slots.
   *
   * Each still slot's art is carried through its posed attachment back into the
   * reference frame on every idle frame and compared with its setup position
   * ({@link stillReading}); the figure is the largest displacement, with the RMS
   * beside it, and the bar is the arithmetic's own tolerance
   * ({@link stillTolerance}) — nothing may move. How far another slot's art
   * swings into the region (`face` on top at the setup pose, clear of where the
   * features go; `footwear` on top) is reported per slot, `crossing`, with no
   * bar ({@link crossingOf}). No render grid enters either half.
   */
  function stillLine(
    inp: FullInputs,
    idle: FrameSet,
    geo: IdleGeometry | null,
    geometryPath: string,
    problems: Problem[],
    notPlanted: readonly string[] = [],
    skipped: ReadingSkip<'STILL_REGIONS_DARK'> = skip,
    forwardedNotPlanted?: Readonly<Record<string, string>>,
  ): JudgementLine {
    const slotParts = checkSlotParts(inp.rig, inp.parts.parts.map(p => p.name), inp.parts.alternates?.map(set => set.name) ?? []);
    const face = partsTagged(inp.parts, FACE_TAGS);
    const { all: allFeet, held: feet, declared } = plantedFeet(inp.parts, notPlanted);
    const eligible = face.length > 0 || feet.length > 0;
    if (face.length === 0 && allFeet.length === 0) return skipped(`no part comes from a See-through ${tagWords([...FACE_TAGS, ...FEET_TAGS])} layer, so there is no still region to read`, 'no-eligible-region');
    if (geo === null) return skipped(`${GEOMETRY_FILE} does not exist; \`rigc render --geometry\` (rig-c ${RIGC_GEOMETRY_VERSION} or later) writes it, and the still regions are read off it`, eligible ? 'no-reading' : 'no-eligible-region');
    const H = inp.parts.rig_size[1];
    const W = inp.parts.rig_size[0];
    const poses = attachmentPoses(geometryPath, idle.written);
    const top = topmostIndex(inp.parts, (i) => readPng(join(dirname(inp.partsDir), partImageReference(inp.parts.parts[i]).path)));
    const index = new Map(inp.parts.parts.map((p, i) => [p.name, i]));
    const record = new Map(inp.parts.parts.map((p) => [p.name, p]));
    const slots = (Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord).map((sl) => ({ name: String(sl.name), bone: typeof sl.bone === 'string' ? sl.bone : undefined }));
    const slotBone = new Map(slots.map((sl) => [sl.name, sl.bone]));
    const arts = new Map<string, ArtMask>();
    const artOf = (name: string): ArtMask => {
      let a = arts.get(name);
      if (a === undefined) {
        const p = record.get(name) as PartRecord;
        a = placedArt(p.x, p.y, readPng(join(dirname(inp.partsDir), partImageReference(p).path)));
        arts.set(name, a);
      }
      return a;
    };
    const shownOf = (slot: string): Array<PosedTriangles | null> => poses.map((f) => f.get(slot) ?? null);
    const frameIndex = (k: number | null): number | null => (k === null ? null : idle.frames[k].index);

    /** The still set measured in one frame, and every later slot's crossing into `region`. */
    const half = (still: readonly string[], firstSlot: number, maps: readonly FrameMap[], entryMax: number, coordFloor: number, region: RigRegion): StillHalf => {
      const rows: Array<Record<string, unknown>> = [];
      const over: StillHalf['over'] = [];
      let worst: { slot: string; max: number; frame: number | null } | null = null;
      let sumSq = 0;
      let weight = 0;
      let coordMax = coordFloor;
      const readings = still.map((slot) => ({ slot, r: stillReading(artOf(slot), inp.stage, shownOf(slot), maps) }));
      for (const { r } of readings) coordMax = Math.max(coordMax, r.coordMax);
      const tolerance = stillTolerance(coordMax, entryMax);
      for (const { slot, r } of readings) {
        if (r.max === null) {
          rows.push({ ...checkSlotRow('STILL_REGIONS_DARK.*.still_slots', false, slot, slotParts), slot, unmeasured: 'no idle frame shows it' });
          continue;
        }
        sumSq += r.sumSq;
        weight += r.weight;
        rows.push({ ...checkSlotRow('STILL_REGIONS_DARK.*.still_slots', r.max > tolerance, slot, slotParts), slot, max_rig_px: sig4(r.max), rms_rig_px: sig4(r.weight > 0 ? Math.sqrt(r.sumSq / r.weight) : 0) });
        if (worst === null || r.max > worst.max) worst = { slot, max: r.max, frame: frameIndex(r.frame) };
        if (r.max > tolerance) over.push({ slot, max: r.max, frame: frameIndex(r.frame) as number });
      }
      const crossing: Array<Record<string, unknown>> = [];
      for (const sl of slots.slice(firstSlot + 1)) {
        if (still.includes(sl.name) || !record.has(sl.name)) continue;
        const c = crossingOf(artOf(sl.name), inp.stage, shownOf(sl.name), maps, region);
        // Art that only touches the region within the arithmetic's tolerance has not entered it.
        if (c !== null && c.depth > tolerance) crossing.push({ ...checkSlotRow('STILL_REGIONS_DARK.*.crossing', true, sl.name, slotParts), slot: sl.name, depth_rig_px: round3(c.depth), area_rig_px2: round3(c.area), frame: frameIndex(c.frame) });
      }
      const rms = weight > 0 ? Math.sqrt(sumSq / weight) : 0;
      return {
        figures: {
          instrument: STILL_INSTRUMENT,
          still_slots: rows,
          max_rig_px: worst === null ? null : sig4(worst.max),
          // Where the largest displacement is, only when it is a motion: below the tolerance it is rounding, and its place is noise.
          at: worst === null || worst.max <= tolerance ? null : { slot: worst.slot, frame: worst.frame },
          rms_rig_px: sig4(rms),
          tolerance_rig_px: sig4(tolerance),
          crossing,
        },
        over,
        rms,
        tolerance,
      };
    };
    const regionOf = (idx: ReadonlySet<number>, exclude: readonly WorldBox[]): RigRegion => {
      const data = new Uint8Array(W * H);
      for (let v = 0; v < H; v++) {
        for (let u = 0; u < W; u++) {
          if (!idx.has(top[v * W + u])) continue;
          const x0 = inp.stage.x + u;
          const y1 = inp.stage.y + cropToSpineY(v, H);
          if (exclude.some((e) => x0 + 1 > e.x0 && x0 < e.x1 && y1 > e.y0 && y1 - 1 < e.y1)) continue;
          data[v * W + u] = 1;
        }
      }
      return { width: W, height: H, data };
    };
    const firstOf = (names: readonly string[]): number => Math.min(...names.map((n) => slots.findIndex((sl) => sl.name === n)).filter((i) => i >= 0));

    type FaceHalfResult =
      | { kind: 'measured'; block: Record<string, unknown> }
      | { kind: 'all-driven'; reason: string; block: Record<string, unknown> }
      | { kind: 'unmeasured'; reason: string };

    const faceHalf = (): FaceHalfResult => {
      if (face.length === 0) return { kind: 'unmeasured', reason: `no part comes from a See-through ${tagWords(FACE_TAGS)} layer` };
      const head = headBoneOf(inp);
      if (!('bone' in head)) return { kind: 'unmeasured', reason: `no head bone to measure it in: ${head.none}` };
      const track = boneTrackOf(geo, geometryPath, idle, head.bone);
      if (typeof track === 'string') return { kind: 'unmeasured', reason: track };
      const maps: FrameMap[] = [];
      for (const f of track.frames) {
        const m = setupToFrame(track.setup, f);
        if (m === null) return { kind: 'unmeasured', reason: `the head bone "${head.bone}" has a singular setup transform, so there is no head frame to carry the face into` };
        maps.push(m);
      }
      const entries = [track.setup, ...track.frames];
      const entryMax = Math.max(...entries.map((b) => Math.max(Math.abs(b.a), Math.abs(b.b), Math.abs(b.c), Math.abs(b.d))));
      const coordFloor = Math.max(...entries.map((b) => Math.max(Math.abs(b.worldX), Math.abs(b.worldY))));
      // The features are left out of the region where they go in the head's frame, not only where they sit at rest.
      const features = partsTagged(inp.parts, FACE_FEATURE_TAGS);
      const swept: WorldBox[] = [];
      for (const p of features) {
        const ft = boneTrackOf(geo, geometryPath, idle, slotBone.get(p.name) ?? '');
        if (typeof ft === 'string') return { kind: 'unmeasured', reason: `no track for feature "${p.name}"'s bone: ${ft}` };
        const sb = sweptBox(partWorldBox(p, H, inp.stage), ft, track);
        if (sb === null) return { kind: 'unmeasured', reason: `feature "${p.name}"'s bone or the head bone "${head.bone}" has a singular transform on a frame, so where the feature goes in the head's frame is not known` };
        swept.push(sb);
      }
      const faceNames = face.map((p) => p.name);
      const first = firstOf(faceNames);
      const faceArt = faceNames.map(artOf);
      const overFace = (name: string): boolean => {
        const a = artOf(name);
        return faceArt.some((f) => {
          for (let y = Math.max(a.y, f.y); y < Math.min(a.y + a.height, f.y + f.height); y++) {
            for (let x = Math.max(a.x, f.x); x < Math.min(a.x + a.width, f.x + f.width); x++) if (a.data[(y - a.y) * a.width + x - a.x] === 1 && f.data[(y - f.y) * f.width + x - f.x] === 1) return true;
          }
          return false;
        });
      };
      const directDriven = idleDrivenSlots(inp.motion);
      const sliderDriven = idleSliderDrivenSlots(inp.rig, inp.motion);
      const candidates = [...faceNames];
      for (const sl of slots.slice(first + 1)) {
        if (candidates.includes(sl.name) || !record.has(sl.name) || !ridesOnly(inp.rig, sl.name, sl.bone, head.bone) || !overFace(sl.name)) continue;
        candidates.push(sl.name);
      }
      const driven: string[] = [];
      const still: string[] = [];
      const sliderDrivenRecord: Record<string, string[]> = {};
      for (const name of candidates) {
        const dials = sliderDriven.get(name);
        if (directDriven.has(name) || dials !== undefined) {
          driven.push(name);
          if (dials !== undefined) sliderDrivenRecord[name] = dials;
        } else {
          still.push(name);
        }
      }
      const sliderBlock = Object.keys(sliderDrivenRecord).length === 0 ? {} : { slider_driven_slots: sliderDrivenRecord };
      const h = half(still, first, maps, entryMax, coordFloor, regionOf(new Set(face.map((p) => index.get(p.name) as number)), swept));
      if (still.length === 0) {
        const drivenDesc = driven.map((slot) => {
          const dials = sliderDrivenRecord[slot];
          return dials !== undefined
            ? `"${slot}" (slider dial ${dials.map((d) => `"${d}"`).join(', ')})`
            : `"${slot}" (idle slot track)`;
        }).join(', ');
        const reason = `every face still-set slot is driven on the idle: ${drivenDesc}`;
        return {
          kind: 'all-driven',
          reason,
          block: { parts: faceNames, head_bone: head.bone, unmeasured: reason, driven_slots: driven, ...sliderBlock, crossing: h.figures.crossing },
        };
      }
      for (const o of h.over) {
        problems.push({
          code: 'CHECK_STILL_REGIONS_DARK',
          object: `slot "${o.slot}" of the face's still set (${still.map((n) => `"${n}"`).join(', ')}), in the frame of its head bone "${head.bone}"`,
          detail: `its art moves ${sig4(o.max)} rig px relative to that bone at idle frame ${o.frame} (RMS over the still set ${sig4(h.rms)}); at most ${sig4(h.tolerance)} rig px is required — the arithmetic's own rounding, so nothing may move — a mesh over the face weighted to a bone the head does not carry, or the face mesh deformed by another bone`,
        });
      }
      return { kind: 'measured', block: { parts: faceNames, head_bone: head.bone, ...h.figures, driven_slots: driven, ...sliderBlock } };
    };

    const feetHalf = (): Record<string, unknown> | string => {
      if (allFeet.length === 0) return `no part comes from a See-through ${tagWords(FEET_TAGS)} layer`;
      if (feet.length === 0) return noneHeldText(declared, forwardedNotPlanted);
      const names = feet.map((p) => p.name);
      const h = half(names, firstOf(names), poses.map(() => null), 1, 0, regionOf(new Set(feet.map((p) => index.get(p.name) as number)), []));
      for (const o of h.over) {
        problems.push({
          code: 'CHECK_STILL_REGIONS_DARK',
          object: `slot "${o.slot}" of the feet (${names.map((n) => `"${n}"`).join(', ')}), in screen space`,
          detail: `its art moves ${sig4(o.max)} rig px at idle frame ${o.frame} (RMS over the feet ${sig4(h.rms)}); at most ${sig4(h.tolerance)} rig px is required — the arithmetic's own rounding — something that should hold still moves: a mesh weighted to a swinging bone, or a part that rides the wrong bone`,
        });
      }
      return { parts: names, ...h.figures };
    };

    const f = faceHalf();
    const t = feetHalf();
    const fwdFeetEntries = declared
      .filter((n) => forwardedNotPlanted?.[n] !== undefined)
      .map((n) => [n, forwardedNotPlanted![n]] as const);
    const fwdFeetBlock = fwdFeetEntries.length === 0 ? {} : { forwarded_from_build: { not_planted: Object.fromEntries(fwdFeetEntries) } };
    // Issue #231: a declaration is the feet half's first figure, measured or not.
    const said = declared.length === 0 ? {} : { declared_not_planted: declared, ...fwdFeetBlock };
    if (f.kind === 'unmeasured' && typeof t === 'string') {
      const got = skipped(`face: ${f.reason}; feet: ${t}`, eligible ? 'no-reading' : 'no-eligible-region');
      return Object.keys(fwdFeetBlock).length === 0 ? got : { ...got, feet: { ...said, unmeasured: t } };
    }
    if (f.kind === 'all-driven' && typeof t === 'string') {
      return {
        ...skipped(`face: ${f.reason}; feet: ${t}`, 'no-eligible-region'),
        face: f.block,
        feet: { ...said, unmeasured: t },
      };
    }
    const failed = problems.some((q) => q.code === 'CHECK_STILL_REGIONS_DARK');
    return {
      status: failed ? 'FAIL' : 'PASS',
      face: f.kind === 'unmeasured' ? { unmeasured: f.reason } : f.block,
      feet: typeof t === 'string' ? { ...said, unmeasured: t } : { ...said, ...t },
    };
  }

  return {
    holesLine, altHolesLine, exceptionProblems, hangBone, resolveVisibleSwaySubject, chainRootsBelowArtClause,
    chainDirection, headBoneOf, stillLine, chainLine, breathLine, tipLine, blinkLine, measureVisibleSway,
  };
}
