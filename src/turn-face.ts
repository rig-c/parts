/** Face surface fields and their animation timelines. */
import type { Depth25DTurnRig } from './turn-setup.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { pyRound } from './round.ts';
import { FACE_DEFORM_FRACTIONS, type FaceDeformFractions, resolveFaceDeformFractions, FACE_RATED_YAW_BAND, FACE_RATED_PITCH_BAND, type TurnSpec, turnSurfaceRadius } from './turn-model.ts';
import { buildFaceGrid, evalPitchFaceSurface, evalYawFaceSurface } from './turn-face-field.ts';
import { checkFaceFractions } from './turn-face-fractions.ts';
import { Check, isPlainObject } from './config-check.ts';
import { checkSliders, type SliderAnimation } from './turn-face-slider.ts';
import { hasDeformWeights, ownValue, prepareFaceTimeline, type DeformMeshAttachment, type DeformRegionAttachment } from './turn-face-mesh.ts';
import { applyFaceTilt } from './turn-face-tilt.ts';
import { applyFaceYaw } from './turn-face-yaw.ts';
import { checkSurfaceKeys, checkSurfaceObjects, checkSurfaceWeights } from './turn-face-inputs.ts';

export { evalPitchFaceSurface, evalYawFaceSurface };

export interface FaceSurfaceDeformOptions {
  /** Padded `face.png` width in rig px (defaults to the mesh width or 114). */
  imageWidth?: number;
  /** Padded `face.png` height in rig px (defaults to the mesh height or 136). */
  imageHeight?: number;
  /** Opaque face plate width `W` in rig px (defaults to `imageWidth - 8`). */
  opaqueWidth?: number;
  /** Opaque face plate height `H` in rig px (defaults to `imageHeight - 8`). */
  opaqueHeight?: number;
  /** Recipe overrides for {@link FACE_DEFORM_FRACTIONS}. */
  overrides?: Readonly<Partial<FaceDeformFractions>> | null;
  /**
   * Issue #472: true when `assemble.alternates` declares an alternate face set
   * for the overflow beyond `±15°` yaw / `±12°` pitch. When false or absent,
   * any `yaw` / `pitch` slider constraints on the rig are preceded by clamping
   * transform constraints holding the dial bones to `[-15, 15]` and `[-12, 12]`.
   */
  hasAlternateFaceSet?: boolean;
  /** Issue #478: `config.turn` holding `pivot`, `depths` and optional `head.pivot` / `radius`. */
  turn?: TurnSpec | null;
  /** Issue #478: each part's `opaque_px` from `parts.json` for weighting the head-only pivot. */
  partAreas?: Readonly<Record<string, number>>;
  /**
   * Issue #478: when true, refuse by `CONFIG_TURN_REQUIRED` if `turn` is absent
   * or missing `depths` for attached `face`, `hair_front`, or `hair_back`.
   */
  requireTurn?: boolean;
  /**
   * Issue #478 Bar 4 negative control: when true, flip the back-layer fraction
   * sign so `hair_back` and `hairpin` move with the face instead of against it.
   */
  flipBackLayerSignMutant?: boolean;
  /**
   * Issue #479: explicit cylinder radius override in rig px (defaults to
   * `turnSurfaceRadius(turn, W)` = `W / 2`).
   */
  surfaceRadius?: number;
  /**
   * Issue #479 Bar 4 negative control: when true, restore the flat yaw table
   * instead of the cylinder projection.
   */
  flatYawTableMutant?: boolean;
}

/**
 * Promote the `face` region on `head` to a 5×5 grid mesh and populate the
 * `tilt` and `turn` slider animations with the Set B ×2.5 face and hair mesh
 * deform timelines, feature field-sampled tracks (#468) and ear/topknot tracks
 * (issues #436, #477, #478). When `motion` holds neither `tilt` nor `turn` with
 * slider `derive` keys, neither `rig` nor `motion` is touched.
 */
export function applyFaceSurfaceDeform(
  rig: {
    bones: Array<{ name: string; parent?: string; x: number; y: number; rotation?: number; length?: number; inherit?: string }>;
    slots?: Array<{ name: string; bone: string }>;
    skins: { default: Record<string, Record<string, DeformMeshAttachment | DeformRegionAttachment>> };
    constraints?: Array<Record<string, unknown>>;
    invariants?: Record<string, unknown>;
    stops?: Depth25DTurnRig['stops'];
  },
  motion: {
    groups?: Record<string, string[]>;
    animations: Record<string, unknown>;
  },
  options?: FaceSurfaceDeformOptions | Readonly<Partial<FaceDeformFractions>> | null,
): void {
  const rawTilt = motion.animations.tilt as SliderAnimation | undefined;
  const rawTurn = motion.animations.turn as SliderAnimation | undefined;
  if (rawTilt === undefined && rawTurn === undefined) return;
  const sliders = new Check();
  const hasDerive = checkSliders(sliders, rawTilt, rawTurn);
  if (!hasDerive) return;
  const check = new Check();
  checkSurfaceObjects(check, motion.animations, rig.skins.default);
  refuseIfAny(check.problems);

  const optionKeys = [
    'imageWidth', 'imageHeight', 'opaqueWidth', 'opaqueHeight', 'overrides', 'hasAlternateFaceSet',
    'turn', 'partAreas', 'requireTurn', 'flipBackLayerSignMutant', 'surfaceRadius', 'flatYawTableMutant',
  ] as const;
  const isOpts = isPlainObject(options) && optionKeys.some(key => key in options);
  if (isOpts) {
    for (const key of optionKeys) {
      if (key in options && !Object.hasOwn(options, key)) {
        check.fail('CONFIG_FIELD_PRESENT', `options.${key}`, 'is inherited; declare it on this object or omit it');
      }
    }
  }
  const opts: FaceSurfaceDeformOptions = isOpts ? (options as FaceSurfaceDeformOptions) : { overrides: options as Readonly<Partial<FaceDeformFractions>> | null | undefined };

  // Issue #477 & #478: refuse an out-of-range ear derive.depth or missing config.turn by name before touching rig or motion.
  const preProblems: Problem[] = check.problems;
  if (isOpts) {
    for (const key of Object.keys(FACE_DEFORM_FRACTIONS)) {
      if (key in options) check.fail('CONFIG_KEY_KNOWN', `options.${key}`, 'is a top-level fraction alongside surface options; put all fractions under overrides');
    }
  }
  if (opts.overrides != null) checkFaceFractions(check, opts.overrides, 'config.turn');
  if (opts.requireTurn === true) {
    if (opts.turn === undefined || opts.turn === null) {
      preProblems.push({
        code: 'CONFIG_TURN_REQUIRED',
        object: 'config.turn',
        detail: 'is absent and required when motion.animations_from carries a turn or tilt slider animation with derive keys; copy the turn block propose drafted into config.turn so the head pivot and each head part\'s depth are declared',
      });
    } else {
      for (const reqPart of ['face', 'hair_front', 'hair_back'] as const) {
        const slot = ownValue(rig.skins.default, reqPart);
        if (ownValue(slot, reqPart) !== undefined &&
            (!isPlainObject(opts.turn.depths) || !Object.hasOwn(opts.turn.depths, reqPart))) {
          preProblems.push({
            code: 'CONFIG_TURN_REQUIRED',
            object: `config.turn.depths.${reqPart}`,
            detail: `is absent and required when motion.animations_from carries a turn or tilt slider animation with derive keys and "${reqPart}" is attached; include "${reqPart}"'s See-through depth_median in config.turn.depths so the head pivot and fraction are defined`,
          });
        }
      }
    }
  }
  if (opts.turn != null && opts.turn.depths !== undefined) {
    if (!isPlainObject(opts.turn.depths)) {
      check.fail('CONFIG_FIELD_TYPE', 'config.turn.depths', 'requires a map of part names to finite depths');
    } else {
      for (const [part, depth] of Object.entries(opts.turn.depths)) check.number(`config.turn.depths.${part}`, depth);
    }
  }
  if (opts.partAreas !== undefined) {
    if (!isPlainObject(opts.partAreas)) check.fail('CONFIG_FIELD_TYPE', 'options.partAreas', 'requires a map of part names to opaque pixel counts');
    else for (const [part, area] of Object.entries(opts.partAreas)) check.number(`options.partAreas.${part}`, area, 'non-negative');
  }
  if (opts.surfaceRadius !== undefined) check.number('options.surfaceRadius', opts.surfaceRadius, 'positive');
  preProblems.push(...sliders.problems);
  checkSurfaceKeys(check, motion.groups, rawTilt, rawTurn);
  const faceSlot = ownValue(rig.skins.default, 'face');
  const faceAtt = ownValue(faceSlot, 'face');
  let faceW = opts.imageWidth ?? 114;
  let faceH = opts.imageHeight ?? 136;
  if (faceAtt !== undefined) {
    if ('type' in faceAtt) {
      if (!hasDeformWeights(faceAtt)) {
        preProblems.push({
          code: 'RIG_TURN_LEGACY_FACE_WEIGHTS',
          object: 'skins.default.face.face',
          detail: 'has no weight rows for the legacy head turn face frame; use config.turn.roles for a generated face surface',
        });
      } else {
        faceW = faceAtt.width;
        faceH = faceAtt.height;
        check.number('skins.default.face.face.width', faceW, 'positive');
        check.number('skins.default.face.face.height', faceH, 'positive');
      }
    } else {
      check.number('options.imageWidth', faceW, 'positive');
      check.number('options.imageHeight', faceH, 'positive');
      check.number('skins.default.face.face.x', faceAtt.x);
      check.number('skins.default.face.face.y', faceAtt.y);
    }
    const weightedSlots = ['face', 'hair_front', 'hair_back', 'hairpin'];
    checkSurfaceWeights(check, rig, Object.fromEntries(weightedSlots.map(slot => [slot, ownValue(ownValue(rig.skins.default, slot), slot)])));
  }
  const W = opts.opaqueWidth ?? faceW - 8;
  const H = opts.opaqueHeight ?? faceH - 8;
  if (faceAtt !== undefined) {
    check.number('options.opaqueWidth', W, 'positive');
    check.number('options.opaqueHeight', H, 'positive');
  }
  refuseIfAny(preProblems);

  const tiltAnim = rawTilt === undefined ? undefined : structuredClone(rawTilt);
  const turnAnim = rawTurn === undefined ? undefined : structuredClone(rawTurn);
  if (tiltAnim !== undefined) motion.animations.tilt = tiltAnim;
  if (turnAnim !== undefined) motion.animations.turn = turnAnim;

  const f = resolveFaceDeformFractions(opts.overrides);
  const hasFlatYawOverride =
    opts.overrides !== undefined &&
    opts.overrides !== null &&
    (opts.overrides.turn_mid_x !== undefined ||
      opts.overrides.turn_lead_compress_x !== undefined ||
      opts.overrides.turn_trail_shift_x !== undefined);
  const useFlatYaw = opts.flatYawTableMutant === true || hasFlatYawOverride;

  // Issue #472: when no alternate face set is declared, clamp dial bones to the single-plate rated band (±15° yaw, ±12° pitch).
  if (!opts.hasAlternateFaceSet && Array.isArray(rig.constraints)) {
    const nextConstraints: Array<Record<string, unknown>> = [];
    const existingNames = new Set(rig.constraints.map((c) => c.name));
    const makeClampConstraint = (name: string, bone: string, prop: unknown, band: number): Record<string, unknown> => {
      const useX = prop === 'x' || prop === 'translatex';
      const key = useX ? 'x' : 'rotate';
      const mixKey = useX ? 'mixX' : 'mixRotate';
      return {
        name,
        type: 'transform',
        source: bone,
        bones: [bone],
        localSource: true,
        localTarget: true,
        clamp: true,
        properties: {
          [key]: {
            offset: -band,
            to: {
              [key]: {
                offset: -band,
                max: band,
                scale: 1,
              },
            },
          },
        },
        [mixKey]: 1,
      };
    };
    for (const c of rig.constraints) {
      if (c.type === 'slider' && typeof c.bone === 'string') {
        const isYaw = c.name === 'yaw' || c.animation === 'turn';
        const isPitch = c.name === 'pitch' || c.animation === 'tilt';
        if (isYaw && !existingNames.has('yaw_clamp')) {
          existingNames.add('yaw_clamp');
          nextConstraints.push(makeClampConstraint('yaw_clamp', c.bone, c.property, FACE_RATED_YAW_BAND));
        } else if (isPitch && !existingNames.has('pitch_clamp')) {
          existingNames.add('pitch_clamp');
          nextConstraints.push(makeClampConstraint('pitch_clamp', c.bone, c.property, FACE_RATED_PITCH_BAND));
        }
      }
      nextConstraints.push(c);
    }
    rig.constraints = nextConstraints;
  }

  if (faceSlot === undefined || faceAtt === undefined) return;

  let faceRegX: number;
  let faceRegY: number;

  const faceBone = rig.slots?.find((s) => s.name === 'face')?.bone ?? (rig.bones.some((b) => b.name === 'turn_face_head') ? 'turn_face_head' : 'head');

  if (!('type' in faceAtt)) {
    faceRegX = faceAtt.x;
    faceRegY = faceAtt.y;
    const grid = buildFaceGrid(faceW, faceH);
    const faceWeights: DeformMeshAttachment['weights'] = grid.points.map(([px, py]) => [
      {
        bone: faceBone,
        x: pyRound(faceRegX - faceW / 2 + px, 6),
        y: pyRound(faceRegY + faceH / 2 - py, 6),
        weight: 1,
      },
    ]);
    faceSlot.face = {
      type: 'mesh',
      image: faceAtt.image,
      width: faceW,
      height: faceH,
      uvs: grid.uvs,
      triangles: grid.triangles,
      hull: grid.hull,
      weights: faceWeights,
    };
    if (rig.invariants !== undefined) {
      if (typeof rig.invariants.meshSlots === 'number') rig.invariants.meshSlots += 1;
      if (typeof rig.invariants.meshTriangles === 'number') rig.invariants.meshTriangles += grid.triangles.length / 3;
    }
  } else {
    let sumX = 0;
    let sumY = 0;
    for (const w of faceAtt.weights) {
      sumX += w[0]?.x ?? 0;
      sumY += w[0]?.y ?? 0;
    }
    faceRegX = Math.round((sumX / faceAtt.weights.length) * 2) / 2;
    faceRegY = Math.round((sumY / faceAtt.weights.length) * 2) / 2;
  }

  const X0 = faceRegX;
  const Y0 = faceRegY - 1;
  const cylRadius = opts.surfaceRadius ?? turnSurfaceRadius(opts.turn, W);

  const setup = prepareFaceTimeline(rig, motion, faceSlot.face as DeformMeshAttachment, tiltAnim, turnAnim);
  if (setup === null) return;
  const plate = { W, H, X0, Y0, f };
  if (tiltAnim !== undefined) applyFaceTilt(tiltAnim, motion.groups, plate, setup);
  if (turnAnim !== undefined) applyFaceYaw(turnAnim, rig.bones, motion.groups, plate, setup, { ...opts, cylRadius, useFlatYaw });
}
