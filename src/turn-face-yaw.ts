import { pyRound } from './round.ts';
import { FACE_DEFORM_MULT, evalYawFaceSurface, unmult } from './turn-face-field.ts';
import { hasDeformWeights, type FacePlate, type FaceTimelineSetup, memberDepthOf, minDepthOf, ownValue } from './turn-face-mesh.ts';
import type { DeformTimelineEntry, SliderAnimation } from './turn-face-slider.ts';
import { DEFAULT_HEAD_TURN_PARTS, FACE_RATED_YAW_BAND, cylinderYawDx, headTurnFraction, type TurnSpec } from './turn-model.ts';
import type { Depth25DTurnRig } from './turn-setup.ts';

/** Sample yaw, including the back layers' counter-parallax and feature tracks. */
export function applyFaceYaw(
  turnAnim: SliderAnimation,
  bones: Depth25DTurnRig['bones'],
  groups: Readonly<Record<string, string[]>> | undefined,
  { W, H, X0, Y0, f }: FacePlate,
  { boneMap, faceVerts, hairFrontVerts, hairBackVerts, hairpinVerts, hairpinAtt, expandToDeform, getVertexBoneDelta, evalDeriveKey }: FaceTimelineSetup,
  opts: {
    cylRadius: number;
    useFlatYaw: boolean;
    turn?: TurnSpec | null;
    partAreas?: Readonly<Record<string, number>>;
    flipBackLayerSignMutant?: boolean;
  },
): void {
  const { cylRadius, useFlatYaw } = opts;
  const hyCrown = Y0 + (67 / 128) * H;
  const hyCrownStart = Y0 + (24 / 128) * H;
  const hyCrownZero = Y0 + (48 / 128) * H;
  const hyBunSpan = (85 / 128) * H;
  const hyTurnBangBottom = Y0 - (28 / 128) * H;
  const hyTurnBangSpan = (80 / 128) * H;
  const hyEar = Y0 - (16 / 128) * H;
  const earRx = boneMap.get('ear_r')?.x ?? -51;
  const earLx = boneMap.get('ear_l')?.x ?? 47.5;
  const featRx = (24 / 106) * W;
  const featMembers = ownValue(groups, 'features') ?? [];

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
  const turn = opts.turn == null ? null : {
    ...opts.turn,
    // Validate and sample the same own depth and area entries.
    depths: opts.turn.depths === undefined ? undefined : { ...opts.turn.depths },
  };
  const partAreas = opts.partAreas === undefined ? undefined : { ...opts.partAreas };
  const rawBackFrac = turn === null ? null : headTurnFraction(turn, 'hair_back', headParts, partAreas);
  const rawHairpinFrac = turn === null ? null : headTurnFraction(turn, 'hairpin', headParts, partAreas);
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

  const earMembers = ownValue(groups, 'ears') ?? ['ear_r', 'ear_l'].filter((b) => boneMap.has(b));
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
        const vMap: [string, number[]][] = [];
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
            vMap.push([bname, [pyRound(dx, 4)]]);
          } else {
            vMap.push([bname, [sx]]);
          }
        }
        return { t: k.t, v: Object.fromEntries(vMap) };
      });
    } else if (tr.group === 'ears' && tr.property === 'translatex' && earMembers.length > 0) {
      tr.keys = tr.keys.map((k) => {
        if (k.derive === undefined) return k;
        const deg = k.derive.degrees;
        if (deg === 0) return { t: k.t, v: [0] };
        const vMap: [string, number[]][] = [];
        for (const bname of earMembers) {
          vMap.push([bname, [evalDeriveKey(bname, k)]]);
        }
        return { t: k.t, v: Object.fromEntries(vMap) };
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
  for (const b of bones) {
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
