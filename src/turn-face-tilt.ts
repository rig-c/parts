import { pyRound } from './round.ts';
import { evalPitchFaceSurface } from './turn-face-field.ts';
import { type FacePlate, type FaceTimelineSetup, memberDepthOf, minDepthOf, ownValue } from './turn-face-mesh.ts';
import type { DeformTimelineEntry, SliderAnimation } from './turn-face-slider.ts';

/** Sample pitch for the face, hair and feature tracks in their setup frame. */
export function applyFaceTilt(
  tiltAnim: SliderAnimation,
  groups: Readonly<Record<string, string[]>> | undefined,
  { W, H, X0, Y0, f }: FacePlate,
  { boneMap, faceVerts, hairFrontVerts, hairBackVerts, expandToDeform, getVertexBoneDelta }: FaceTimelineSetup,
): void {
  const hyCrown = Y0 + (67 / 128) * H;
  const hyBunSpan = (85 / 128) * H;
  const hyBangBottom = Y0 - (68 / 128) * H;
  const hyBangSpan = (130 / 128) * H;
  const hyEar = Y0 - (16 / 128) * H;
  const earRx = boneMap.get('ear_r')?.x ?? -51;
  const earLx = boneMap.get('ear_l')?.x ?? 47.5;
  const featRy = (12 / 128) * H;
  const featMembers = ownValue(groups, 'features') ?? [];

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
        const vMap: [string, number[]][] = [];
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
            vMap.push([bname, [pyRound(0.5 * (dyD + dyU), 4)]]);
          } else {
            vMap.push([bname, [pyRound(Math.max(0.2, 1 + (dyU - dyD) / (2 * featRy)), 4)]]);
          }
        }
        return { t: k.t, v: Object.fromEntries(vMap) };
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
