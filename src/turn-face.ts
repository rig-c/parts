/** Face surface fields and their animation timelines. */
import { type Depth25DTurnRig, surfaceSetupGraph } from './turn-setup.ts';
import { computeWorldTransforms, toBoneLocalVector, toWorld, type BoneTransform } from './coords.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { pyRound } from './round.ts';
import { FACE_DEFORM_FRACTIONS, type FaceDeformFractions, FACE_DEFORM_GRID_US, FACE_DEFORM_GRID_VS, resolveFaceDeformFractions, FACE_RATED_YAW_BAND, FACE_RATED_PITCH_BAND, EAR_DEPTH_RANGE, DEFAULT_HEAD_TURN_PARTS, type TurnSpec, turnSurfaceRadius, cylinderYawDx, headTurnFraction } from './turn-model.ts';

const FACE_DEFORM_MULT = 2.5;
const unmult = (v: number): number => pyRound(v / FACE_DEFORM_MULT, 8);

/**
 * Evaluate the pitch (`tilt`) surface deformation field `(dx, dy)` in `head`
 * space at `(hx, hy)` for `deg` degrees of pitch.
 */
export function evalPitchFaceSurface(
  hx: number,
  hy: number,
  deg: number,
  W: number,
  H: number,
  X0: number,
  Y0: number,
  f: Readonly<FaceDeformFractions> = FACE_DEFORM_FRACTIONS,
): [number, number] {
  if (deg === 0) return [0, 0];
  const ux = Math.max(-1.35, Math.min(1.35, (hx - X0) / (W / 2)));
  const uy = Math.max(-1.35, Math.min(1.35, (hy - Y0) / (H / 2)));
  const uChin = Math.min(1.2, Math.max(0, -uy));
  const uCrown = Math.min(1.2, Math.max(0, uy));
  const fracYPerDeg = unmult(f.tilt_mid_y) + unmult(f.tilt_chin_squash_y) * Math.pow(uChin, 1.25) + unmult(f.tilt_crown_drop_y) * Math.pow(uCrown, 1.25);
  const fracXPerDeg = unmult(f.tilt_taper_x) * ux * Math.max(-1.1, Math.min(1.1, uy));
  return [FACE_DEFORM_MULT * deg * W * fracXPerDeg, FACE_DEFORM_MULT * deg * H * fracYPerDeg];
}

/**
 * Evaluate the yaw (`turn`) surface deformation field `(dx, dy)` in `head`
 * space at `(hx, hy)` for `deg` degrees of yaw (issue #479: cylinder projection
 * of radius `radius`, default `W / 2`, with lower-face jaw taper so the leading
 * jaw edge holds and the trailing cheek widens; `flatYawTable: true` restores
 * the flat yaw table for the Bar 4 negative control or explicit fraction overrides).
 */
export function evalYawFaceSurface(
  hx: number,
  hy: number,
  deg: number,
  W: number,
  H: number,
  X0: number,
  Y0: number,
  f: Readonly<FaceDeformFractions> = FACE_DEFORM_FRACTIONS,
  radius?: number,
  flatYawTable = false,
): [number, number] {
  if (deg === 0) return [0, 0];
  const s = Math.sign(deg);
  const ux = Math.max(-1.35, Math.min(1.35, (hx - X0) / (W / 2)));
  const uy = Math.max(-1.35, Math.min(1.35, (hy - Y0) / (H / 2)));
  const fracYPerDeg = unmult(f.turn_cheek_arch_y) * (-s * ux) * Math.max(0, 1 - Math.abs(uy));
  const dy = FACE_DEFORM_MULT * deg * H * fracYPerDeg;
  if (flatYawTable) {
    const uLead = Math.min(1.2, Math.max(0, -s * ux));
    const uTrail = Math.min(1.2, Math.max(0, s * ux));
    const fracXPerDeg = unmult(f.turn_mid_x) + unmult(f.turn_lead_compress_x) * Math.pow(uLead, 1.2) + unmult(f.turn_trail_shift_x) * Math.pow(uTrail, 1.2);
    return [FACE_DEFORM_MULT * deg * W * fracXPerDeg, dy];
  }
  const R = radius !== undefined && radius > 0 ? radius : W / 2;
  const rawDx = cylinderYawDx(hx - X0, deg, R);
  const absUx = Math.abs((hx - X0) / (W / 2));
  const tOutline = Math.max(0, Math.min(1, (absUx - 0.7) / (1.0 - 0.7)));
  const wOutline = 1 - tOutline * tOutline * (3 - 2 * tOutline);
  const dx = rawDx * wOutline;
  return [dx, dy];
}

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

interface DeformWeight {
  bone: string;
  x: number;
  y: number;
  weight: number;
}

interface DeformMeshAttachment {
  type: 'mesh';
  image: string;
  width: number;
  height: number;
  uvs: number[];
  triangles: number[];
  hull: number;
  weights: DeformWeight[][];
}

interface DeformRegionAttachment {
  image: string;
  x: number;
  y: number;
  rotation?: number;
}

function hasDeformWeights(att: DeformMeshAttachment | DeformRegionAttachment | undefined): att is DeformMeshAttachment {
  return att !== undefined && 'type' in att && att.weights !== undefined;
}

interface DeriveSpec {
  kind: 'yaw' | 'pitch';
  degrees: number;
  about?: number;
  depth?: number | Readonly<Record<string, number>>;
  carried?: number | Readonly<Record<string, number>>;
}

interface SliderKey {
  t: number;
  v?: number[] | Record<string, number[]>;
  derive?: DeriveSpec;
}

interface SliderTrack {
  bone?: string;
  group?: string;
  property: string;
  keys: SliderKey[];
}

interface DeformTimelineEntry {
  slot: string;
  attachment: string;
  keys: Array<{ t: number; vertices?: number[] }>;
}

interface SliderAnimation {
  duration: number;
  tracks: SliderTrack[];
  deform?: DeformTimelineEntry[];
}

function buildFaceGrid(width: number, height: number): { points: Array<[number, number]>; uvs: number[]; triangles: number[]; hull: number } {
  const us = FACE_DEFORM_GRID_US;
  const vs = FACE_DEFORM_GRID_VS;
  const cols = us.length - 1;
  const rows = vs.length - 1;
  const ring: Array<[number, number]> = [];
  for (let c = 0; c <= cols; c++) ring.push([c, 0]);
  for (let r = 1; r <= rows; r++) ring.push([cols, r]);
  for (let c = cols - 1; c >= 0; c--) ring.push([c, rows]);
  for (let r = rows - 1; r >= 1; r--) ring.push([0, r]);
  const interior: Array<[number, number]> = [];
  for (let r = 1; r < rows; r++) for (let c = 1; c < cols; c++) interior.push([c, r]);
  const all = [...ring, ...interior];
  const idx = new Map<string, number>();
  all.forEach(([c, r], i) => idx.set(`${c},${r}`, i));
  const points: Array<[number, number]> = [];
  const uvs: number[] = [];
  for (const [c, r] of all) {
    const u = us[c];
    const v = vs[r];
    points.push([u * width, v * height]);
    uvs.push(pyRound(u, 6), pyRound(v, 6));
  }
  const triangles: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tl = idx.get(`${c},${r}`) as number;
      const tr = idx.get(`${c + 1},${r}`) as number;
      const bl = idx.get(`${c},${r + 1}`) as number;
      const br = idx.get(`${c + 1},${r + 1}`) as number;
      triangles.push(tl, bl, br, tl, br, tr);
    }
  }
  return { points, uvs, triangles, hull: ring.length };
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
  const hasDerive =
    (rawTilt?.tracks?.some((tr) => tr.keys?.some((k) => k.derive !== undefined)) ?? false) ||
    (rawTurn?.tracks?.some((tr) => tr.keys?.some((k) => k.derive !== undefined)) ?? false);
  if (!hasDerive) return;

  const isOpts =
    options !== undefined &&
    options !== null &&
    ('imageWidth' in options ||
      'imageHeight' in options ||
      'opaqueWidth' in options ||
      'opaqueHeight' in options ||
      'overrides' in options ||
      'hasAlternateFaceSet' in options ||
      'turn' in options ||
      'partAreas' in options ||
      'requireTurn' in options ||
      'flipBackLayerSignMutant' in options ||
      'surfaceRadius' in options ||
      'flatYawTableMutant' in options);
  const opts: FaceSurfaceDeformOptions = isOpts ? (options as FaceSurfaceDeformOptions) : { overrides: options as Readonly<Partial<FaceDeformFractions>> | null | undefined };

  // Issue #477 & #478: refuse an out-of-range ear derive.depth or missing config.turn by name before touching rig or motion.
  const preProblems: Problem[] = [];
  if (opts.requireTurn === true) {
    if (opts.turn === undefined || opts.turn === null) {
      preProblems.push({
        code: 'CONFIG_TURN_REQUIRED',
        object: 'config.turn',
        detail: 'is absent and required when motion.animations_from carries a turn or tilt slider animation with derive keys; copy the turn block propose drafted into config.turn so the head pivot and each head part\'s depth are declared',
      });
    } else if (opts.turn.depths !== undefined) {
      for (const reqPart of ['face', 'hair_front', 'hair_back'] as const) {
        if (rig.skins.default[reqPart]?.[reqPart] !== undefined && !(reqPart in opts.turn.depths)) {
          preProblems.push({
            code: 'CONFIG_TURN_REQUIRED',
            object: `config.turn.depths.${reqPart}`,
            detail: `is absent and required when motion.animations_from carries a turn or tilt slider animation with derive keys and "${reqPart}" is attached; include "${reqPart}"'s See-through depth_median in config.turn.depths so the head pivot and fraction are defined`,
          });
        }
      }
    }
  }
  const [earLo, earHi] = EAR_DEPTH_RANGE;
  for (const [animName, anim] of [
    ['tilt', rawTilt],
    ['turn', rawTurn],
  ] as const) {
    if (anim === undefined) continue;
    anim.tracks.forEach((tr, ti) => {
      const isEarTrack = tr.group === 'ears' || tr.bone === 'ear_r' || tr.bone === 'ear_l';
      if (!isEarTrack) return;
      tr.keys.forEach((k, ki) => {
        const d = k.derive?.depth;
        if (typeof d === 'number') {
          if (d < earLo || d > earHi) {
            preProblems.push({
              code: 'CONFIG_TURN_EAR_DEPTH_RANGE',
              object: `animations.${animName}.tracks[${ti}].keys[${ki}].derive.depth`,
              detail: `is ${d}; an ear depth in [${earLo}, ${earHi}] (at or behind the head pivot) is required`,
            });
          }
        } else if (d !== undefined && typeof d === 'object') {
          for (const [member, val] of Object.entries(d)) {
            if (typeof val === 'number' && (val < earLo || val > earHi)) {
              preProblems.push({
                code: 'CONFIG_TURN_EAR_DEPTH_RANGE',
                object: `animations.${animName}.tracks[${ti}].keys[${ki}].derive.depth.${member}`,
                detail: `is ${val}; an ear depth in [${earLo}, ${earHi}] (at or behind the head pivot) is required`,
              });
            }
          }
        }
      });
    });
  }
  const faceSlot = rig.skins.default.face;
  const faceAtt = faceSlot?.face;
  if (faceAtt !== undefined && 'type' in faceAtt && !hasDeformWeights(faceAtt)) {
    preProblems.push({
      code: 'RIG_TURN_LEGACY_FACE_WEIGHTS',
      object: 'skins.default.face.face',
      detail: 'has no weight rows for the legacy head turn face frame; use config.turn.roles for a generated face surface',
    });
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

  let faceW = opts.imageWidth ?? 114;
  let faceH = opts.imageHeight ?? 136;
  let faceRegX = -1;
  let faceRegY = 49;

  const faceBone = rig.slots?.find((s) => s.name === 'face')?.bone ?? (rig.bones.some((b) => b.name === 'turn_face_head') ? 'turn_face_head' : 'head');

  if (!('type' in faceAtt)) {
    faceRegX = faceAtt.x;
    faceRegY = faceAtt.y;
    const grid = buildFaceGrid(faceW, faceH);
    const faceWeights: DeformWeight[][] = grid.points.map(([px, py]) => [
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
    faceW = faceAtt.width;
    faceH = faceAtt.height;
    let sumX = 0;
    let sumY = 0;
    for (const w of faceAtt.weights) {
      sumX += w[0]?.x ?? 0;
      sumY += w[0]?.y ?? 0;
    }
    if (faceAtt.weights.length > 0) {
      faceRegX = Math.round((sumX / faceAtt.weights.length) * 2) / 2;
      faceRegY = Math.round((sumY / faceAtt.weights.length) * 2) / 2;
    }
  }

  const W = opts.opaqueWidth ?? faceW - 8;
  const H = opts.opaqueHeight ?? faceH - 8;
  const X0 = faceRegX;
  const Y0 = faceRegY - 1;
  const cylRadius =
    opts.surfaceRadius !== undefined && Number.isFinite(opts.surfaceRadius) && opts.surfaceRadius > 0
      ? opts.surfaceRadius
      : turnSurfaceRadius(opts.turn, W);

  const setup = surfaceSetupGraph(rig);
  // Core splices each drawn link after its source. Keep these emitted names
  // and their order in the weight rows that the deform pairs are indexed by.
  const boneOrder = new Map(rig.bones.map((b, i) => [b.name, 2 * i]));
  const orderOf = (bone: string): number => {
    const source = setup.resolve(bone);
    return (boneOrder.get(source) ?? 0) + (source === bone ? 0 : 1);
  };
  for (const slotName of ['hair_front', 'hair_back', 'hairpin']) {
    const slotObj = rig.skins.default[slotName];
    const att = slotObj?.[slotName];
    if (hasDeformWeights(att)) {
      for (const infls of att.weights) {
        infls.sort((a, b) => orderOf(a.bone) - orderOf(b.bone));
      }
    }
  }

  const tf = computeWorldTransforms(setup.bones);
  const headTf = tf.get('head') as BoneTransform | undefined;
  if (headTf === undefined) return;
  const influenceFrame = (bone: string): BoneTransform => tf.get(setup.resolve(bone)) as BoneTransform;

  interface VertexSetup {
    hx: number;
    hy: number;
    boneWeights: Record<string, number>;
    infls: DeformWeight[];
  }

  const getMeshSetup = (att: DeformMeshAttachment): VertexSetup[] =>
    att.weights.map((infls) => {
      let wx = 0;
      let wy = 0;
      const boneWeights: Record<string, number> = {};
      for (const inf of infls) {
        const bone = setup.resolve(inf.bone);
        const m = influenceFrame(inf.bone);
        const [x, y] = toWorld(m, inf.x, inf.y);
        wx += x * inf.weight;
        wy += y * inf.weight;
        boneWeights[bone] = (boneWeights[bone] ?? 0) + inf.weight;
      }
      return { hx: wx - headTf.worldX, hy: wy - headTf.worldY, boneWeights, infls };
    });

  const expandToDeform = (verts: readonly VertexSetup[], evalVertex: (v: VertexSetup) => [number, number]): number[] => {
    const out: number[] = [];
    for (const v of verts) {
      const [dx, dy] = evalVertex(v);
      for (const inf of v.infls) {
        const m = influenceFrame(inf.bone);
        const [bx, by] = toBoneLocalVector(m, dx, dy);
        out.push(pyRound(bx, 4), pyRound(by, 4));
      }
    }
    return out;
  };

  const boneMap = new Map(setup.bones.map((b) => [b.name, b]));
  const referencedGroups = new Set<string>();
  for (const anim of [tiltAnim, turnAnim]) {
    for (const tr of anim?.tracks ?? []) {
      if (tr.group !== undefined) referencedGroups.add(tr.group);
    }
  }
  const defaultGroups: Readonly<Record<string, readonly string[]>> = {
    features: ['eye_r', 'eye_l', 'brow_r', 'brow_l', 'pupil_r', 'pupil_l', 'eyelash_r', 'eyelash_l', 'eyebrow_r', 'eyebrow_l', 'nose', 'mouth'],
    ears: ['ear_r', 'ear_l'],
    bangs: ['bang_r0', 'bang_c0', 'bang_l0'].map((b) => (boneMap.has(`${b}_ctl`) ? `${b}_ctl` : b)),
    topknot: ['bun_ctl', 'hairpin', 'headwear'],
  };
  for (const g of referencedGroups) {
    if (motion.groups?.[g] === undefined && defaultGroups[g] !== undefined) {
      const members = defaultGroups[g].filter((b) => boneMap.has(b));
      if (members.length > 0) {
        motion.groups ??= {};
        motion.groups[g] = members;
      }
    }
  }

  const evalDeriveKey = (boneName: string, k: SliderKey): number => {
    if (Array.isArray(k.v)) return k.v[0] ?? 0;
    if (k.v !== undefined && typeof k.v === 'object') return k.v[boneName]?.[0] ?? 0;
    const d = k.derive;
    if (d === undefined) return 0;
    const b = boneMap.get(boneName);
    const coord = d.kind === 'yaw' ? (b?.x ?? 0) : (b?.y ?? 0);
    const rad = (d.degrees * Math.PI) / 180;
    const depth = typeof d.depth === 'number' ? d.depth : (d.depth?.[boneName] ?? 0);
    const carried = typeof d.carried === 'number' ? d.carried : (d.carried?.[boneName] ?? 0);
    const val = (coord - (d.about ?? 0)) * (Math.cos(rad) - 1) - (depth - carried) * Math.sin(rad);
    const r = Math.round(val * 1e6) / 1e6;
    return r === 0 ? 0 : r;
  };

  const mapParent: Readonly<Record<string, string>> = {
    bang_r0: boneMap.has('bang_r0_ctl') ? 'bang_r0_ctl' : 'bang_r0',
    bang_r1: boneMap.has('bang_r0_ctl') ? 'bang_r0_ctl' : 'bang_r0',
    bang_c0: boneMap.has('bang_c0_ctl') ? 'bang_c0_ctl' : 'bang_c0',
    bang_c1: boneMap.has('bang_c0_ctl') ? 'bang_c0_ctl' : 'bang_c0',
    bang_l0: boneMap.has('bang_l0_ctl') ? 'bang_l0_ctl' : 'bang_l0',
    bang_l1: boneMap.has('bang_l0_ctl') ? 'bang_l0_ctl' : 'bang_l0',
    bun: boneMap.has('bun_ctl') ? 'bun_ctl' : 'bun',
  };

  const getBoneDeltaAtTime = (tracks: readonly SliderTrack[], t: number, boneName: string): [number, number] => {
    const drivers = new Set<string>();
    let cur: string | undefined = boneName;
    const visited = new Set<string>();
    while (cur !== undefined && !visited.has(cur) && cur !== 'head' && cur !== 'turn_face_head' && cur !== 'root') {
      visited.add(cur);
      if (!cur.startsWith('turn_')) {
        drivers.add(mapParent[cur] ?? cur);
      }
      cur = boneMap.get(cur)?.parent;
    }
    if (drivers.size === 0) {
      const stripped = boneName.replace(/^turn_[^_]+_/, '');
      if (stripped !== 'head' && stripped !== 'root') {
        drivers.add(mapParent[stripped] ?? stripped);
      }
    }
    let dx = 0;
    let dy = 0;
    for (const driver of drivers) {
      for (const tr of tracks) {
        const inGroup = tr.group !== undefined && (motion.groups?.[tr.group]?.includes(driver) ?? false);
        if (tr.bone !== driver && !inGroup) continue;
        const key = tr.keys.find((k) => Math.abs(k.t - t) < 1e-6);
        if (key === undefined) continue;
        const val = evalDeriveKey(driver, key);
        if (tr.property === 'translatex') dx += val;
        if (tr.property === 'translatey') dy += val;
      }
    }
    return [dx, dy];
  };

  const getVertexBoneDelta = (v: VertexSetup, tracks: readonly SliderTrack[], t: number): [number, number] => {
    let bx = 0;
    let by = 0;
    for (const [bname, w] of Object.entries(v.boneWeights)) {
      const [dx, dy] = getBoneDeltaAtTime(tracks, t, bname);
      bx += dx * w;
      by += dy * w;
    }
    return [bx, by];
  };

  const faceMesh = faceSlot.face as DeformMeshAttachment;
  const faceVerts = getMeshSetup(faceMesh);
  const hairFrontAtt = rig.skins.default.hair_front?.hair_front;
  const hairBackAtt = rig.skins.default.hair_back?.hair_back;
  const hairpinAtt = rig.skins.default.hairpin?.hairpin;
  const hairFrontVerts = hasDeformWeights(hairFrontAtt) ? getMeshSetup(hairFrontAtt) : null;
  const hairBackVerts = hasDeformWeights(hairBackAtt) ? getMeshSetup(hairBackAtt) : null;
  const hairpinVerts = hasDeformWeights(hairpinAtt) && !boneMap.has('hairpin') ? getMeshSetup(hairpinAtt) : null;

  const hyCrown = Y0 + (67 / 128) * H;
  const hyCrownStart = Y0 + (24 / 128) * H;
  const hyCrownZero = Y0 + (48 / 128) * H;
  const hyBunSpan = (85 / 128) * H;
  const hyBangBottom = Y0 - (68 / 128) * H;
  const hyBangSpan = (130 / 128) * H;
  const hyTurnBangBottom = Y0 - (28 / 128) * H;
  const hyTurnBangSpan = (80 / 128) * H;
  const hyEar = Y0 - (16 / 128) * H;
  const earRx = boneMap.get('ear_r')?.x ?? -51;
  const earLx = boneMap.get('ear_l')?.x ?? 47.5;
  const featRx = (24 / 106) * W;
  const featRy = (12 / 128) * H;
  const featMembers = motion.groups?.features ?? [];

  const minDepthOf = (depth: number | Readonly<Record<string, number>> | undefined, fallback: number): number => {
    if (typeof depth === 'number') return depth > 0 ? depth : fallback;
    if (depth === undefined) return fallback;
    const vals = Object.values(depth).filter((v): v is number => typeof v === 'number' && v > 0);
    return vals.length > 0 ? Math.min(...vals) : fallback;
  };

  const memberDepthOf = (depth: number | Readonly<Record<string, number>> | undefined, boneName: string, zRef: number): number => {
    if (typeof depth === 'number') return depth;
    return depth?.[boneName] ?? zRef;
  };

  if (tiltAnim !== undefined) {
    const origTiltTracks = tiltAnim.tracks.map((tr) => ({ ...tr, keys: [...tr.keys] }));
    const refTiltTrack = origTiltTracks.find((tr) => tr.keys.some((k) => k.derive !== undefined)) ?? origTiltTracks[0];
    const isLegacyTilt =
      tiltAnim.duration === 2.5 &&
      Math.abs(refTiltTrack?.keys[0]?.derive?.degrees ?? 0) === 25;
    const tiltKeys: Array<{ t: number; deg: number }> = isLegacyTilt
      ? [
          { t: 0, deg: -25 },
          { t: 0.75, deg: -10 },
          { t: 1.25, deg: 0 },
          { t: 2.0, deg: 15 },
          { t: 2.5, deg: 25 },
        ]
      : (refTiltTrack?.keys ?? []).map((k) => ({ t: k.t, deg: k.derive?.degrees ?? 0 }));
    const tiltDeform: DeformTimelineEntry[] = [
      {
        slot: 'face',
        attachment: 'face',
        keys: tiltKeys.map(({ t, deg }) =>
          deg === 0 ? { t } : { t, vertices: expandToDeform(faceVerts, (v) => evalPitchFaceSurface(v.hx, v.hy, deg, W, H, X0, Y0, f)) },
        ),
      },
    ];
    if (hairFrontVerts !== null) {
      tiltDeform.push({
        slot: 'hair_front',
        attachment: 'hair_front',
        keys: tiltKeys.map(({ t, deg }) =>
          deg === 0
            ? { t }
            : {
                t,
                vertices: expandToDeform(hairFrontVerts, (v) => {
                  const [dxSurf, dySurf] = evalPitchFaceSurface(v.hx, v.hy, deg, W, H, X0, Y0, f);
                  const [bx, by] = getVertexBoneDelta(v, origTiltTracks, t);
                  const baseBangDy = (deg / 15) * (f.tilt_bang_base_y * 15 * H) * Math.max(0, Math.min(1, (v.hy - hyBangBottom) / hyBangSpan));
                  return [dxSurf - bx, baseBangDy + dySurf * f.tilt_hair_front_y - by];
                }),
              },
        ),
      });
    }
    if (hairBackVerts !== null) {
      tiltDeform.push({
        slot: 'hair_back',
        attachment: 'hair_back',
        keys: tiltKeys.map(({ t, deg }) =>
          deg === 0
            ? { t }
            : {
                t,
                vertices: expandToDeform(hairBackVerts, (v) => {
                  const [bx, by] = getVertexBoneDelta(v, origTiltTracks, t);
                  const [dxSurf, dySurf] = evalPitchFaceSurface(v.hx, Math.min(hyCrown, v.hy), deg, W, H, X0, Y0, f);
                  const uBun = Math.max(0, Math.min(1, (v.hy - hyCrown) / hyBunSpan));
                  const targetDy = (1 - uBun) * (dySurf * f.tilt_hair_back_lower_y) + uBun * (dySurf * f.tilt_hair_back_bun_y);
                  return [dxSurf * (1 - pyRound(1 - f.tilt_hair_back_bun_x, 8) * uBun) - bx, targetDy - by];
                }),
              },
        ),
      });
    }
    for (const tr of tiltAnim.tracks) {
      if (tr.group === 'features' && (tr.property === 'translatey' || tr.property === 'scaley') && featMembers.length > 0) {
        const zRef = minDepthOf(tr.keys[0]?.derive?.depth, 34);
        tr.keys = tr.keys.map((k) => {
          const deg = k.derive?.degrees ?? 0;
          if (deg === 0) return { t: k.t, v: tr.property === 'scaley' ? [1] : [0] };
          const vMap: Record<string, number[]> = {};
          for (const bname of featMembers) {
            const b = boneMap.get(bname);
            const bx = b?.x ?? 0;
            const by = b?.y ?? Y0;
            const z = memberDepthOf(k.derive?.depth, bname, zRef);
            const dFrac = zRef > 0 ? z / zRef : 1;
            const uy = Math.max(-1, Math.min(1, (by - Y0) / (H / 2)));
            const effDeg = deg * (1 + (dFrac - 1) * Math.max(0, 1 - uy * uy));
            const [, dyD] = evalPitchFaceSurface(bx, by - featRy, effDeg, W, H, X0, Y0, f);
            const [, dyU] = evalPitchFaceSurface(bx, by + featRy, effDeg, W, H, X0, Y0, f);
            if (tr.property === 'translatey') {
              vMap[bname] = [pyRound(0.5 * (dyD + dyU), 4)];
            } else {
              vMap[bname] = [pyRound(Math.max(0.2, 1 + (dyU - dyD) / (2 * featRy)), 4)];
            }
          }
          return { t: k.t, v: vMap };
        });
      }
      if (tr.group === 'ears' && tr.property === 'translatey') {
        tr.keys = tr.keys.map((k) => {
          const deg = k.derive?.degrees ?? 0;
          if (deg === 0) return { t: k.t, v: [0] };
          const [, dyEar] = evalPitchFaceSurface(0, hyEar, deg, W, H, X0, Y0, f);
          return { t: k.t, v: [pyRound(dyEar * f.tilt_ear_y, 4)] };
        });
      }
      if (tr.group === 'topknot' && tr.property === 'translatey') {
        tr.keys = tr.keys.map((k) => {
          const deg = k.derive?.degrees ?? 0;
          if (deg === 0) return { t: k.t, v: [0] };
          const [, dyCrown] = evalPitchFaceSurface(0, hyCrown, deg, W, H, X0, Y0, f);
          return { t: k.t, v: [pyRound(dyCrown * f.tilt_topknot_y, 4)] };
        });
      }
    }
    const refTiltKeys = refTiltTrack?.keys ?? [];
    for (const [earBone, earHx] of [
      ['ear_r', earRx],
      ['ear_l', earLx],
    ] as const) {
      if (!boneMap.has(earBone)) continue;
      tiltAnim.tracks.push({
        bone: earBone,
        property: 'translatex',
        keys: refTiltKeys.map((k) => {
          const deg = k.derive?.degrees ?? 0;
          if (deg === 0) return { t: k.t, v: [0] };
          const [dxEar] = evalPitchFaceSurface(earHx, hyEar, deg, W, H, X0, Y0, f);
          return { t: k.t, v: [pyRound(dxEar, 4)] };
        }),
      });
    }
    tiltAnim.deform = tiltDeform;
  }

  if (turnAnim !== undefined) {
    const origTurnTracks = turnAnim.tracks.map((tr) => ({ ...tr, keys: [...tr.keys] }));
    const refTurnTrack = origTurnTracks.find((tr) => tr.keys.some((k) => k.derive !== undefined)) ?? origTurnTracks[0];
    const isLegacyTurn =
      turnAnim.duration === 3.0 &&
      Math.abs(refTurnTrack?.keys[0]?.derive?.degrees ?? 0) === 30;
    const turnKeys: Array<{ t: number; deg: number }> = isLegacyTurn
      ? [
          { t: 0, deg: -30 },
          { t: 0.75, deg: -15 },
          { t: 1.5, deg: 0 },
          { t: 2.25, deg: 15 },
          { t: 3.0, deg: 30 },
        ]
      : (refTurnTrack?.keys ?? []).map((k) => ({ t: k.t, deg: k.derive?.degrees ?? 0 }));
    const refTurnKeys = refTurnTrack?.keys ?? [];

    // Issue #478: compute head-subtree turn fractions about the head-only pivot.
    const headParts = new Set<string>(DEFAULT_HEAD_TURN_PARTS);

    const backSign = opts.flipBackLayerSignMutant === true ? -1 : 1;
    const rawBackFrac = opts.turn != null ? headTurnFraction(opts.turn, 'hair_back', headParts, opts.partAreas) : null;
    const rawHairpinFrac = opts.turn != null ? headTurnFraction(opts.turn, 'hairpin', headParts, opts.partAreas) : null;
    const hairpinRidesBack =
      hasDeformWeights(hairpinAtt) &&
      hairpinAtt.weights.some((infls) => infls.some((w) => w.bone.includes('hairback_')));

    const dxFaceCenterAt = (deg: number): number => FACE_DEFORM_MULT * deg * W * unmult(f.turn_mid_x);
    const dxBunAt = (deg: number): number =>
      backSign * FACE_DEFORM_MULT * (deg / 15) * pyRound((f.turn_bun_counter_x * 15 * W) / FACE_DEFORM_MULT, 8);
    const dxBackAt = (deg: number): number => {
      if (rawBackFrac !== null) {
        return backSign * rawBackFrac * dxFaceCenterAt(deg);
      }
      return dxBunAt(deg);
    };
    const dxHairpinAt = (deg: number): number => {
      if (rawHairpinFrac !== null && rawHairpinFrac < 0) {
        return backSign * rawHairpinFrac * dxFaceCenterAt(deg);
      }
      if (hairpinRidesBack && rawBackFrac !== null) {
        const ratio = f.turn_bun_counter_x > 0 ? f.turn_hairpin_counter_x / f.turn_bun_counter_x : 0.75;
        return dxBackAt(deg) * ratio;
      }
      return backSign * FACE_DEFORM_MULT * (deg / 15) * pyRound((f.turn_hairpin_counter_x * 15 * W) / FACE_DEFORM_MULT, 8);
    };

    const earMembers = motion.groups?.ears ?? ['ear_r', 'ear_l'].filter((b) => boneMap.has(b));
    const hasAuthoredEarTurnTx = turnAnim.tracks.some(
      (tr) => tr.property === 'translatex' && (tr.group === 'ears' || tr.bone === 'ear_r' || tr.bone === 'ear_l'),
    );
    turnAnim.tracks = turnAnim.tracks.filter(
      (tr) => !(tr.group === 'topknot' && tr.property === 'translatex'),
    );
    for (const tr of turnAnim.tracks) {
      if (tr.group === 'features' && (tr.property === 'translatex' || tr.property === 'scalex') && featMembers.length > 0) {
        const zRef = minDepthOf(tr.keys[0]?.derive?.depth, 36);
        tr.keys = tr.keys.map((k) => {
          const deg = k.derive?.degrees ?? 0;
          if (deg === 0) return { t: k.t, v: tr.property === 'scalex' ? [1] : [0] };
          const vMap: Record<string, number[]> = {};
          const s = Math.sign(deg);
          for (const bname of featMembers) {
            const b = boneMap.get(bname);
            const bx = b?.x ?? X0;
            const by = b?.y ?? Y0;
            const z = memberDepthOf(k.derive?.depth, bname, zRef);
            const dFrac = zRef > 0 ? z / zRef : 1;
            const ux = Math.max(-1, Math.min(1, (bx - X0) / (W / 2)));
            const effDeg = deg * (1 + (dFrac - 1) * Math.max(0, 1 - ux * ux));
            const [dxL] = evalYawFaceSurface(bx - featRx, by, effDeg, W, H, X0, Y0, f, cylRadius, useFlatYaw);
            const [dxR] = evalYawFaceSurface(bx + featRx, by, effDeg, W, H, X0, Y0, f, cylRadius, useFlatYaw);
            const rawDelta = (dxR - dxL) / (2 * featRx);
            const isTrailing = s * (bx - X0) > featRx * 0.5;
            let sx: number;
            if (!useFlatYaw && isTrailing) {
              const cylL = cylinderYawDx(bx - X0 - featRx * 0.5, effDeg, cylRadius);
              const cylR = cylinderYawDx(bx - X0 + featRx * 0.5, effDeg, cylRadius);
              sx = 1 + Math.abs((cylR - cylL) / featRx);
            } else {
              sx = isTrailing ? 1 + Math.abs(rawDelta) : Math.max(0.2, 1 + rawDelta);
            }
            sx = pyRound(sx, 4);
            let dx: number;
            if (useFlatYaw) {
              dx = isTrailing
                ? (s > 0 ? dxR - featRx * (sx - 1) : dxL + featRx * (sx - 1))
                : 0.5 * (dxL + dxR);
            } else {
              const [dxCenter] = evalYawFaceSurface(bx, by, effDeg, W, H, X0, Y0, f, cylRadius, false);
              if (Math.abs(deg) > FACE_RATED_YAW_BAND) {
                const [plateLeftDx] = evalYawFaceSurface(X0 - W / 2, by, deg, W, H, X0, Y0, f, cylRadius, false);
                const [plateRightDx] = evalYawFaceSurface(X0 + W / 2, by, deg, W, H, X0, Y0, f, cylRadius, false);
                const plateMinX = X0 - W / 2 + plateLeftDx;
                const plateMaxX = X0 + W / 2 + plateRightDx;
                const minDx = Math.ceil((plateMinX - bx + featRx * sx - 1e-9) * 10000) / 10000;
                const maxDx = Math.floor((plateMaxX - bx - featRx * sx + 1e-9) * 10000) / 10000;
                dx = Math.max(minDx, Math.min(maxDx, dxCenter));
              } else {
                dx = dxCenter;
              }
            }
            if (tr.property === 'translatex') {
              vMap[bname] = [pyRound(dx, 4)];
            } else {
              vMap[bname] = [sx];
            }
          }
          return { t: k.t, v: vMap };
        });
      } else if (tr.group === 'ears' && tr.property === 'translatex' && earMembers.length > 0) {
        tr.keys = tr.keys.map((k) => {
          if (k.derive === undefined) return k;
          const deg = k.derive.degrees;
          if (deg === 0) return { t: k.t, v: [0] };
          const vMap: Record<string, number[]> = {};
          for (const bname of earMembers) {
            vMap[bname] = [evalDeriveKey(bname, k)];
          }
          return { t: k.t, v: vMap };
        });
      } else if ((tr.bone === 'ear_r' || tr.bone === 'ear_l') && tr.property === 'translatex') {
        const bname = tr.bone;
        tr.keys = tr.keys.map((k) => {
          if (k.derive === undefined) return k;
          const deg = k.derive.degrees;
          if (deg === 0) return { t: k.t, v: [0] };
          return { t: k.t, v: [evalDeriveKey(bname, k)] };
        });
      }
    }
    if (!hasAuthoredEarTurnTx) {
      for (const [earBone, earHx] of [
        ['ear_r', earRx],
        ['ear_l', earLx],
      ] as const) {
        if (!boneMap.has(earBone)) continue;
        turnAnim.tracks.push({
          bone: earBone,
          property: 'translatex',
          keys: refTurnKeys.map((k) => {
            const deg = k.derive?.degrees ?? 0;
            if (deg === 0) return { t: k.t, v: [0] };
            const [dxCheekEdge] = evalYawFaceSurface(earHx, hyEar, deg, W, H, X0, Y0, f, cylRadius, useFlatYaw);
            return { t: k.t, v: [pyRound(dxCheekEdge * f.turn_ear_x, 4)] };
          }),
        });
      }
    }
    for (const [tkBone, evalTkDx] of [
      ['bun_ctl', dxBunAt],
      ['hairpin', dxHairpinAt],
    ] as const) {
      if (!boneMap.has(tkBone)) continue;
      turnAnim.tracks.push({
        bone: tkBone,
        property: 'translatex',
        keys: refTurnKeys.map((k) => {
          const deg = k.derive?.degrees ?? 0;
          if (deg === 0) return { t: k.t, v: [0] };
          return { t: k.t, v: [pyRound(evalTkDx(deg), 4)] };
        }),
      });
    }
    // Issue #478: cloth chain roots parented to head on hair_back follow hair_back's counter-parallax fraction.
    for (const b of rig.bones) {
      if (b.parent === 'head' && b.name.startsWith('hairback_') && b.name.endsWith('_0')) {
        if (turnAnim.tracks.some((tr) => tr.bone === b.name && tr.property === 'translatex')) continue;
        turnAnim.tracks.push({
          bone: b.name,
          property: 'translatex',
          keys: refTurnKeys.map((k) => {
            const deg = k.derive?.degrees ?? 0;
            if (deg === 0) return { t: k.t, v: [0] };
            return { t: k.t, v: [pyRound(dxBackAt(deg), 4)] };
          }),
        });
      }
    }

    const turnDeform: DeformTimelineEntry[] = [
      {
        slot: 'face',
        attachment: 'face',
        keys: turnKeys.map(({ t, deg }) =>
          deg === 0 ? { t } : { t, vertices: expandToDeform(faceVerts, (v) => evalYawFaceSurface(v.hx, v.hy, deg, W, H, X0, Y0, f, cylRadius, useFlatYaw)) },
        ),
      },
    ];
    if (hairFrontVerts !== null) {
      turnDeform.push({
        slot: 'hair_front',
        attachment: 'hair_front',
        keys: turnKeys.map(({ t, deg }) =>
          deg === 0
            ? { t }
            : {
                t,
                vertices: expandToDeform(hairFrontVerts, (v) => {
                  const [dxSurf, dySurf] = evalYawFaceSurface(v.hx, v.hy, deg, W, H, X0, Y0, f, cylRadius, useFlatYaw);
                  const [bx, by] = getVertexBoneDelta(v, turnAnim.tracks, t);
                  const uBang = Math.max(0, Math.min(1, (v.hy - hyTurnBangBottom) / hyTurnBangSpan));
                  const bangParallaxX = (deg / 15) * pyRound(f.turn_bang_parallax_x * 15 * W, 8) * uBang;
                  const hyFrontCrownStart = Y0 + (36 / 128) * H;
                  const hyFrontCrownZero = Y0 + (60 / 128) * H;
                  const tCrown = Math.max(0, Math.min(1, (v.hy - hyFrontCrownStart) / (hyFrontCrownZero - hyFrontCrownStart)));
                  const wCrown = 1 - tCrown * tCrown * (3 - 2 * tCrown);
                  const absUx = Math.abs((v.hx - X0) / (W / 2));
                  const tLat = Math.max(0, Math.min(1, (absUx - 0.96) / (1.28 - 0.96)));
                  const wLat = 1 - tLat * tLat * (3 - 2 * tLat);
                  return [(bangParallaxX + dxSurf) * wCrown * wLat - bx, dySurf * wCrown * wLat - by];
                }),
              },
        ),
      });
    }
    if (hairBackVerts !== null) {
      turnDeform.push({
        slot: 'hair_back',
        attachment: 'hair_back',
        keys: turnKeys.map(({ t, deg }) =>
          deg === 0
            ? { t }
            : {
                t,
                vertices: expandToDeform(hairBackVerts, (v) => {
                  const [bx, by] = getVertexBoneDelta(v, turnAnim.tracks, t);
                  const [, dyCheek] = evalYawFaceSurface(v.hx, v.hy, deg, W, H, X0, Y0, f, cylRadius, useFlatYaw);
                  const uBun = Math.max(0, Math.min(1, (v.hy - hyCrown) / hyBunSpan));
                  const wBun =
                    (v.boneWeights.bun ?? 0) +
                    (v.boneWeights.bun_ctl ?? 0) +
                    (v.boneWeights.turn_hair_back_bun ?? 0) +
                    (v.boneWeights.turn_hair_back_bun_ctl ?? 0);
                  const wTopBun = Math.max(uBun, wBun);
                  const tCrown = Math.max(0, Math.min(1, (v.hy - hyCrownStart) / (hyCrownZero - hyCrownStart)));
                  const wCrown = 1 - tCrown * tCrown * (3 - 2 * tCrown);
                  const tCraniumY = Math.max(0, Math.min(1, (v.hy - (Y0 - (24 / 128) * H)) / ((32 / 128) * H)));
                  const absUx = Math.abs((v.hx - X0) / (W / 2));
                  const tLat = Math.max(0, Math.min(1, (absUx - 0.55) / (0.95 - 0.55)));
                  const wLatCranium = 1 - tCraniumY * (tLat * tLat * (3 - 2 * tLat));
                  const targetDx = (1 - wTopBun) * (dxBackAt(deg) * wCrown * wLatCranium) + wTopBun * dxBunAt(deg);
                  return [targetDx - bx, (1 - wTopBun) * dyCheek * wCrown - by];
                }),
              },
        ),
      });
    }
    if (hairpinVerts !== null) {
      turnDeform.push({
        slot: 'hairpin',
        attachment: 'hairpin',
        keys: turnKeys.map(({ t, deg }) =>
          deg === 0
            ? { t }
            : {
                t,
                vertices: expandToDeform(hairpinVerts, (v) => {
                  const [bx, by] = getVertexBoneDelta(v, turnAnim.tracks, t);
                  return [dxHairpinAt(deg) - bx, -by];
                }),
              },
        ),
      });
    }
    turnAnim.deform = turnDeform;
  }
}
