import {
  DEFAULT_BUST_ALPHA,
  DEFAULT_BUST_CLEARANCE,
  deriveBustRegions,
  type Point,
  parseConfig,
} from '../../src/config.ts';
import {
  BUST_FIT_ALPHA,
  BUST_FIT_CLEARANCE,
  BUST_RESIDUAL_BOUND_PX,
  CALIBRATED_BUST_FIXTURES,
  midlineFallbackCleavage,
} from '../../fixtures/bust.ts';
import { configRoles } from '../../src/structure.ts';
import { rigImages, rigParts } from '../../fixtures/rig.ts';
import { rigJsonText, type RigOutput } from '../../src/rig.ts';
import { type ContourContext, hasCode, lines } from './contour-wiring-config.ts';

export function checkContourBust(
  { say, contourRigConfig, contourCloth, buildRig, load, refusals }: ContourContext,
  { r13, again20 }: { r13: RigOutput; again20: RigOutput },
): void {
  // CW91 — issue #475 (Bars 1 & 2): the 5 calibrated example characters (15 outfit configs) are reproduced within <= 6 px
  // on outer radius R_s (max |dR| = 5 px) and <= 3 px on core radius r_s by alpha = 0.22 and clearance = 3.8 px, while
  // the torso-midline fallback (projecting chest or intersecting neck->hip onto apex_r->apex_l) misses all 5 (0/5 within 6 px).
  const fit91 = CALIBRATED_BUST_FIXTURES.map((f) => {
    const [br, bl] = deriveBustRegions({
      apex_r: f.landmarks.apex_r,
      apex_l: f.landmarks.apex_l,
      cleavage: f.landmarks.cleavage,
    });
    const Rr = (br.shape === 'circle' ? br.r : 0) + br.band;
    const Rl = (bl.shape === 'circle' ? bl.r : 0) + bl.band;
    const dR_r = Rr - f.calibrated.bust_r.R;
    const dR_l = Rl - f.calibrated.bust_l.R;
    const dr_r = (br.shape === 'circle' ? br.r : 0) - f.calibrated.bust_r.r;
    const dr_l = (bl.shape === 'circle' ? bl.r : 0) - f.calibrated.bust_l.r;
    const dband_r = br.band - f.calibrated.bust_r.band;
    const dband_l = bl.band - f.calibrated.bust_l.band;
    const fb = midlineFallbackCleavage(f);
    return {
      id: f.id,
      outfits: f.outfits.length,
      matchDerived:
        br.shape === 'circle' &&
        bl.shape === 'circle' &&
        br.cx === f.calibrated.bust_r.cx &&
        br.cy === f.calibrated.bust_r.cy &&
        bl.cx === f.calibrated.bust_l.cx &&
        bl.cy === f.calibrated.bust_l.cy &&
        Rr === f.derived.bust_r.R &&
        Rl === f.derived.bust_l.R &&
        br.r === f.derived.bust_r.r &&
        bl.r === f.derived.bust_l.r &&
        br.band === f.derived.bust_r.band &&
        bl.band === f.derived.bust_l.band &&
        dR_r === f.residual.dR_r &&
        dR_l === f.residual.dR_l &&
        dr_r === f.residual.dr_r &&
        dr_l === f.residual.dr_l &&
        dband_r === f.residual.dband_r &&
        dband_l === f.residual.dband_l,
      withinBound: Math.abs(dR_r) <= BUST_RESIDUAL_BOUND_PX && Math.abs(dR_l) <= BUST_RESIDUAL_BOUND_PX && Math.abs(dr_r) <= 3 && Math.abs(dr_l) <= 3,
      maxAbsDR: Math.max(Math.abs(dR_r), Math.abs(dR_l)),
      maxAbsDr: Math.max(Math.abs(dr_r), Math.abs(dr_l)),
      fbMatch:
        fb.chestProjection.dR_r === f.midlineFallbackResidual.chestProjection[0] &&
        fb.chestProjection.dR_l === f.midlineFallbackResidual.chestProjection[1] &&
        fb.neckHipIntersection.dR_r === f.midlineFallbackResidual.neckHipIntersection[0] &&
        fb.neckHipIntersection.dR_l === f.midlineFallbackResidual.neckHipIntersection[1],
      fbWithin6:
        (Math.abs(fb.chestProjection.dR_r) <= BUST_RESIDUAL_BOUND_PX && Math.abs(fb.chestProjection.dR_l) <= BUST_RESIDUAL_BOUND_PX) ||
        (Math.abs(fb.neckHipIntersection.dR_r) <= BUST_RESIDUAL_BOUND_PX && Math.abs(fb.neckHipIntersection.dR_l) <= BUST_RESIDUAL_BOUND_PX),
      summary: `${f.id}: dR=(${dR_r},${dR_l}) dr=(${dr_r},${dr_l}) fb=(${fb.chestProjection.dR_r},${fb.chestProjection.dR_l})`,
    };
  });
  const maxDR91 = Math.max(...fit91.map((x) => x.maxAbsDR));
  const maxDr91 = Math.max(...fit91.map((x) => x.maxAbsDr));
  const outfits91 = fit91.reduce((s, x) => s + x.outfits, 0);
  say(
    'CW91_CALIBRATED_BUST_REGIONS_ARE_REPRODUCED_WITHIN_6_PX_BY_ALPHA_022_AND_CLEARANCE_38_AND_MIDLINE_FALLBACK_MISSES_ALL_5',
    BUST_FIT_ALPHA === DEFAULT_BUST_ALPHA &&
      BUST_FIT_CLEARANCE === DEFAULT_BUST_CLEARANCE &&
      fit91.length === 5 &&
      outfits91 === 15 &&
      fit91.every((x) => x.matchDerived && x.withinBound && x.fbMatch && !x.fbWithin6) &&
      maxDR91 === 5 &&
      maxDr91 === 3,
    `5 characters (${outfits91} outfit sets) at alpha=${BUST_FIT_ALPHA}, clearance=${BUST_FIT_CLEARANCE} px: max |dR|=${maxDR91} px (<= ${BUST_RESIDUAL_BOUND_PX}), max |dr|=${maxDr91} px, midline fallback 0/5 within 6 px (${fit91.map((x) => x.summary).join('; ')})`,
    'issue #475: one alpha (0.22) and one clearance (3.8 px) reproduce all 5 calibrated characters within <= 6 px on outer radius R_s and <= 3 px on core radius r_s, whereas projecting the torso midline onto apex_r->apex_l misses cleavage by 14-93 px on 3/4-yaw characters (0/5), so all three landmarks are required',
  );

  // CW92 — issue #475 (Bars 3 & 4): contour.bust builds byte-identically to explicitly linear circles and wires
  // through configRoles; moving apex_r/apex_l by 20 px moves cx/cy by 20 px; clearance = 0 is
  // refused by CONFIG_BUST_CLEARANCE across all 5 calibrated characters (and bypassing CONFIG_BUST_CLEARANCE lets an
  // epsilon = 0 collinear build pass RIG_CONTOUR_REGIONS_OVERLAP); and an overlapping vertex names contour.bust.clearance.
  const bustSpec92 = { apex_r: [14, 14] as Point, apex_l: [22, 14] as Point, cleavage: [18, 14] as Point, alpha: 0.5, clearance: 1, spacing: 2 };
  const bustCfg92 = (bust: unknown, regions?: unknown): Record<string, unknown> =>
    contourRigConfig((c) => {
      (c.bones as Array<Record<string, unknown>>).push(
        { name: 'boob_r', parent: 'body', at: [14, 14] },
        { name: 'boob_l', parent: 'body', at: [22, 14] },
      );
      const cl = contourCloth(c);
      if (regions === undefined) delete cl.regions;
      else cl.regions = regions;
      if (bust !== undefined) cl.bust = bust;
    });
  const builtBust92 = buildRig(parseConfig(bustCfg92(bustSpec92)), rigParts(), rigImages());
  const authoredBustRegions92 = deriveBustRegions(bustSpec92);
  const linearBustRegions92 = authoredBustRegions92.map(region => ({ ...region, falloff: 'linear' }));
  const builtEquiv92 = buildRig(parseConfig(bustCfg92(undefined, linearBustRegions92)), rigParts(), rigImages());
  const authoredDefault92 = buildRig(parseConfig(bustCfg92(undefined, authoredBustRegions92)), rigParts(), rigImages());
  const roles92 = configRoles(parseConfig(bustCfg92(bustSpec92)));
  const moved20 = deriveBustRegions({
    apex_r: [CALIBRATED_BUST_FIXTURES[0].landmarks.apex_r[0] + 20, CALIBRATED_BUST_FIXTURES[0].landmarks.apex_r[1] - 20],
    apex_l: [CALIBRATED_BUST_FIXTURES[0].landmarks.apex_l[0] - 20, CALIBRATED_BUST_FIXTURES[0].landmarks.apex_l[1] + 20],
    cleavage: CALIBRATED_BUST_FIXTURES[0].landmarks.cleavage,
  });
  const baseDerived92 = deriveBustRegions(CALIBRATED_BUST_FIXTURES[0].landmarks);
  const shiftedBust92 = buildRig(parseConfig(bustCfg92({ ...bustSpec92, apex_r: [13, 14] as Point })), rigParts(), rigImages());
  const zeroClearanceAll5 = CALIBRATED_BUST_FIXTURES.map((f) =>
    load(bustCfg92({ apex_r: f.landmarks.apex_r, apex_l: f.landmarks.apex_l, cleavage: f.landmarks.cleavage, clearance: 0 })),
  );
  // Mutant: if CONFIG_BUST_CLEARANCE is bypassed by feeding deriveBustRegions({ ...bustSpec92, clearance: 0 }) directly
  // as contour.regions, collinear touching circles (R_r + R_l = D) pass RIG_CONTOUR_REGIONS_OVERLAP because regionWeight
  // is strictly > 0 only inside < R.
  const bypassedZeroClearance92 = refusals(() =>
    buildRig(parseConfig(bustCfg92(undefined, deriveBustRegions({ ...bustSpec92, clearance: 0 }))), rigParts(), rigImages()),
  );
  const overlapWithBustHint92 = refusals(() =>
    buildRig(
      parseConfig(bustCfg92(bustSpec92, [{ name: 'pinch', shape: 'circle', cx: 14, cy: 14, r: 2, spacing: 2, band: 2, bone: 'soft' }])),
      rigParts(),
      rigImages(),
    ),
  );
  say(
    'CW92_CONTOUR_BUST_WIRES_PROPOSE_ROLES_AND_RIG_MOVES_WITH_LANDMARKS_AND_GATES_ZERO_CLEARANCE',
    rigJsonText(builtBust92.rig) === rigJsonText(builtEquiv92.rig) &&
      rigJsonText(builtBust92.meshReport) === rigJsonText(builtEquiv92.meshReport) &&
      rigJsonText(builtBust92.rig) !== rigJsonText(authoredDefault92.rig) &&
      rigJsonText(r13.rig) === rigJsonText(again20.rig) &&
      roles92.get('boob_r')?.role === 'deforms' &&
      roles92.get('boob_l')?.role === 'deforms' &&
      moved20[0].shape === 'circle' &&
      moved20[1].shape === 'circle' &&
      baseDerived92[0].shape === 'circle' &&
      baseDerived92[1].shape === 'circle' &&
      moved20[0].cx - baseDerived92[0].cx === 20 &&
      moved20[0].cy - baseDerived92[0].cy === -20 &&
      moved20[1].cx - baseDerived92[1].cx === -20 &&
      moved20[1].cy - baseDerived92[1].cy === 20 &&
      rigJsonText(shiftedBust92.rig) !== rigJsonText(builtBust92.rig) &&
      zeroClearanceAll5.every((e) => hasCode(e, 'CONFIG_BUST_CLEARANCE', 'config.meshes.cloth.contour.bust.clearance')) &&
      bypassedZeroClearance92 === null &&
      hasCode(overlapWithBustHint92, 'RIG_CONTOUR_REGIONS_OVERLAP', 'config.meshes.cloth.contour.regions', 'contour.bust.clearance >='),
    `bust == explicit linear: ${rigJsonText(builtBust92.rig) === rigJsonText(builtEquiv92.rig)}; authored default differs: ${rigJsonText(builtBust92.rig) !== rigJsonText(authoredDefault92.rig)}; roles boob_r=${roles92.get('boob_r')?.role}, boob_l=${roles92.get('boob_l')?.role}; +20 px shift -> d_cx=(${moved20[0].shape === 'circle' && baseDerived92[0].shape === 'circle' ? moved20[0].cx - baseDerived92[0].cx : 0},${moved20[1].shape === 'circle' && baseDerived92[1].shape === 'circle' ? moved20[1].cx - baseDerived92[1].cx : 0}); clearance=0 on all 5 sets -> ${zeroClearanceAll5.map((e) => e?.problems[0]?.code ?? 'none').join(',')}; mutant (CONFIG_BUST_CLEARANCE bypassed at clearance=0) -> ${lines(bypassedZeroClearance92)}; vertex overlap hint -> ${lines(overlapWithBustHint92)}`,
    'contour.bust keeps the linear ramp, is read by propose and rig, moves cx/cy with apex_r/apex_l, refuses clearance <= 0 or R_r + R_l >= D with CONFIG_BUST_CLEARANCE, and names contour.bust.clearance when a vertex overlaps',
  );
}
