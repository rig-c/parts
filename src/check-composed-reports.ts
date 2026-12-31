import type { SeamFigures, SeamPairRow, SeamScope } from './check-pixels.ts';
import {
  type ComposedCharacterCheckFigures, type ComposedCharacterReport, type ResolvedComposedCharacter,
  aggregateCharacterBarOutcome, mergeMultiCharacterJudgementDeclarations,
} from './check-character.ts';
import type { CheckBarSkipReasons, JudgementLine, ReportedLine } from './check.ts';
import type { CheckEnvironment } from './check-wind.ts';
import type { CheckInputs, FrameSet, Viewport } from './check-inputs.ts';
import {
  LEVEL_LINE, LIMB_LINE, type LevelLine, type LimbLine, MOTION_SEAM_LINE, type MotionCellSidecar,
  type MotionSeamLine, type MotionSeamRequired, STRESS_LINE, SWEEP_LINE, type SweepLine, motionSeamLine,
  motionSeamRequired, seamRigPx,
} from './check-motion.ts';
import { IDLE_FPS } from './motion.ts';
import { type PhysicsContributionLine, physicsLine } from './physicscontrib.ts';
import type { PackLine, PackMode, RigcRunner } from './check-gate.ts';
import type { RequirementsFile, SeamPair } from './requirements.ts';
import type { Problem } from './errors.ts';

export type MeasureCharacter = (
  c: ResolvedComposedCharacter,
  ctx: {
    inp: CheckInputs;
    out: string;
    buildDir: string;
    pack: readonly PackLine[];
    mode: PackMode;
    rigc: RigcRunner;
    measured: RigcRunner;
    env: CheckEnvironment | null;
    idle: FrameSet | null;
    reqFile: RequirementsFile | null;
    seams: Map<string, SeamPair[]> | null;
    seamPairsAsked: boolean;
    seamRequired: boolean;
    keepStills: boolean;
    meshReport: unknown;
    multiCharacter: boolean;
  },
) => { report: ComposedCharacterReport; problems: Problem[] };

/** Combine per-character readings and retain the evidence for each instance. */
export function bindCharacterReports(measureOneComposedCharacter: MeasureCharacter, readMeshReport: (rigDir: string) => unknown) {
  function runComposedCharacters(ctx: {
    characters: readonly ResolvedComposedCharacter[];
    inp: CheckInputs;
    out: string;
    buildDir: string;
    pack: readonly PackLine[];
    mode: PackMode;
    rigc: RigcRunner;
    measured: RigcRunner;
    env: CheckEnvironment | null;
    idle: FrameSet | null;
    reqFile: RequirementsFile | null;
    seams: Map<string, SeamPair[]> | null;
    seamPairsAsked: boolean;
    seamRequired: boolean;
    motionCellEvidence: MotionCellSidecar;
    keepStills: boolean;
  }): {
    reports: ComposedCharacterReport[];
    charactersMap: Record<string, ComposedCharacterCheckFigures>;
    problems: Problem[];
    seam: SeamFigures | null;
    seamViewport: Viewport | null;
    seamFrameScale: number | null;
    seamScope: SeamScope | undefined;
    seamPairs: SeamPairRow[] | null;
    breath: JudgementLine;
    blink: JudgementLine;
    tip: JudgementLine;
    still: JudgementLine;
    level: LevelLine | null;
    stress: JudgementLine | null;
    limbs: LimbLine | null;
    sweep: SweepLine | null;
    sweepSteps: Map<string, { left: number; right: number }>;
    motionSeam: MotionSeamLine;
    physics: PhysicsContributionLine;
    sourceRead: ReportedLine | null;
    skipReasons: CheckBarSkipReasons;
  } {
    const meshReport = readMeshReport(ctx.inp.rigDir);
    const multiCharacter = ctx.characters.length > 1;
    const reports: ComposedCharacterReport[] = [];
    const problems: Problem[] = [];
    const charactersMap: Record<string, ComposedCharacterCheckFigures> = {};
    const sweepSteps = new Map<string, { left: number; right: number }>();

    for (const c of ctx.characters) {
      const res = measureOneComposedCharacter(c, { ...ctx, meshReport, multiCharacter });
      reports.push(res.report);
      problems.push(...res.problems);
      charactersMap[c.id] = res.report.figures;
      for (const [k, v] of res.report.sweepSteps) sweepSteps.set(k, v);
    }

    const pickJudgement = <Id extends 'BREATH_VISIBLE' | 'BLINK_NO_HOLE' | 'TIP_OVER_ROOT' | 'STILL_REGIONS_DARK'>(id: Id, skipReasons: CheckBarSkipReasons): JudgementLine => {
      const agg = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[id]));
      if (agg.status !== 'SKIP') return reports.find(r => r.figures[id].status === agg.status)!.figures[id];
      const skipReason = agg.reason;
      const chosen = reports.find(r => {
        const o = r.figures.bar_outcomes[id];
        return o.status === 'SKIP' && o.reason === skipReason;
      }) ?? reports[0];
      if (skipReason !== 'no-idle' && skipReason !== 'no-parts') {
        skipReasons[id] = skipReason as NonNullable<CheckBarSkipReasons[Id]>;
      }
      return chosen.figures[id];
    };

    const skipReasons: CheckBarSkipReasons = {};
    const breath = mergeMultiCharacterJudgementDeclarations('BREATH_VISIBLE', pickJudgement('BREATH_VISIBLE', skipReasons), reports);
    const blink = pickJudgement('BLINK_NO_HOLE', skipReasons);
    const tip = mergeMultiCharacterJudgementDeclarations('TIP_OVER_ROOT', pickJudgement('TIP_OVER_ROOT', skipReasons), reports);
    const still = mergeMultiCharacterJudgementDeclarations('STILL_REGIONS_DARK', pickJudgement('STILL_REGIONS_DARK', skipReasons), reports);

    // Seam representative (worst failing character if any failed, else worst rig-px error).
    const worstSeamReport = [...reports].sort((a, b) => {
      const aFail = a.figures.bar_outcomes.seam.status === 'FAIL' ? 1 : 0;
      const bFail = b.figures.bar_outcomes.seam.status === 'FAIL' ? 1 : 0;
      if (aFail !== bFail) return bFail - aFail;
      const aRigPx = seamRigPx(a.figures.seam_px_over_40 ?? 0, a.figures.seam_frame_scale ?? 1);
      const bRigPx = seamRigPx(b.figures.seam_px_over_40 ?? 0, b.figures.seam_frame_scale ?? 1);
      if (aRigPx !== bRigPx) return bRigPx - aRigPx;
      return (b.figures.seam_mean ?? 0) - (a.figures.seam_mean ?? 0);
    })[0];
    const seam: SeamFigures = {
      mean: worstSeamReport.figures.seam_mean ?? 0,
      over40: worstSeamReport.figures.seam_px_over_40 ?? 0,
      over80: worstSeamReport.figures.seam_px_over_80 ?? 0,
      border: worstSeamReport.figures.seam_border === undefined ? null : { framePx: worstSeamReport.figures.seam_border.frame_px_left_out, over40: worstSeamReport.figures.seam_border.px_over_40_left_out },
      counted: [],
      countedDiff: [],
      map: { sx: 1, sy: 1, tx: 0, ty: 0 },
    };
    const seamViewport = worstSeamReport.seamViewport;
    const seamFrameScale = worstSeamReport.figures.seam_frame_scale;
    const seamScope = !multiCharacter ? worstSeamReport.figures.seam_scope : undefined;
    const allSeamPairs = reports.flatMap(r => r.figures.seam_pairs ?? []);
    const seamPairs = allSeamPairs.length > 0 ? allSeamPairs : null;

    // FEET_STAY_LEVEL
    const withLevel = reports.map(r => r.figures[LEVEL_LINE]).filter((l): l is LevelLine => l !== undefined);
    let level: LevelLine | null = null;
    if (withLevel.length === 1) level = withLevel[0];
    else if (withLevel.length > 1) {
      const agg = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[LEVEL_LINE]));
      level = {
        ...withLevel[0],
        status: agg.status,
        ...(agg.status === 'SKIP' ? { reason: withLevel.find(l => l.status === 'SKIP')?.reason ?? agg.reason } : {}),
        animations: [...new Set(withLevel.flatMap(l => l.animations))],
        physics_left_out: withLevel.reduce((n, l) => n + l.physics_left_out, 0),
        feet: withLevel.flatMap(l => l.feet),
      };
      if (agg.status !== 'SKIP') delete (level as { reason?: string }).reason;
    }

    // STRESS_OFF_CHAIN
    const withStress = reports.filter(r => r.figures[STRESS_LINE] !== undefined);
    let stress: JudgementLine | null = null;
    if (withStress.length === 1) stress = withStress[0].figures[STRESS_LINE]!;
    else if (withStress.length > 1) {
      const agg = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[STRESS_LINE]));
      stress = agg.status === 'FAIL'
        ? withStress.find(r => r.figures[STRESS_LINE]!.status === 'FAIL')!.figures[STRESS_LINE]!
        : agg.status === 'PASS'
          ? withStress.find(r => r.figures[STRESS_LINE]!.status === 'PASS')!.figures[STRESS_LINE]!
          : withStress[0].figures[STRESS_LINE]!;
    }

    // LIMB_ONE_BONE
    const withLimbs = reports.map(r => r.figures[LIMB_LINE]).filter((l): l is LimbLine => l !== undefined);
    const limbs: LimbLine | null = withLimbs.length === 0 ? null : {
      status: withLimbs.some(l => l.status === 'FAIL') ? 'FAIL' : 'PASS',
      parts: withLimbs.flatMap(l => l.parts),
    };

    // SEAM_OVER_RANGE
    const withSweep = reports.map(r => r.figures[SWEEP_LINE]).filter((l): l is SweepLine => l !== undefined);
    const sweep: SweepLine | null = withSweep.length === 0 ? null : withSweep.length === 1 ? withSweep[0] : {
      status: withSweep.some(l => l.status === 'FAIL') ? 'FAIL' : 'PASS',
      frame_scale: withSweep[0].frame_scale,
      physics_left_out: withSweep.reduce((n, l) => n + l.physics_left_out, 0),
      bar: withSweep[0].bar,
      joints: withSweep.flatMap(l => l.joints),
    };

    // SEAM_OVER_MOTION
    let motionSeam: MotionSeamLine;
    if (reports.length === 1) motionSeam = reports[0].motionSeam;
    else {
      const allPairs = reports.flatMap(r => r.motionSeam.pairs);
      const allRows = reports.flatMap(r => r.motionSeam.rows);
      const allAnims = [...new Set(reports.flatMap(r => r.motionSeam.animations))];
      const rootsList = reports.map(r => r.motionSeam.roots).filter((rt): rt is NonNullable<MotionSeamLine['roots']> => rt !== undefined);
      const unmeasuredRoots = rootsList.flatMap(rt => rt.unmeasured ?? []);
      if (allPairs.length === 0 && rootsList.length === 0) {
        motionSeam = reports[0].motionSeam;
      } else {
        const dummyProblems: Problem[] = [];
        motionSeam = motionSeamLine(allPairs, allAnims, IDLE_FPS, allRows, undefined, dummyProblems, unmeasuredRoots);
        if (rootsList.length > 0 && motionSeam.roots === undefined) {
          const rootFail = rootsList.some(rt => rt.status === 'FAIL');
          const rootPass = !rootFail && rootsList.some(rt => rt.status === 'PASS');
          motionSeam.roots = {
            ...rootsList[0],
            status: rootFail ? 'FAIL' : rootPass ? 'PASS' : 'SKIP',
            pairs: rootsList.flatMap(rt => rt.pairs),
            failed: rootsList.reduce((n, rt) => n + rt.failed, 0),
            ...(unmeasuredRoots.length === 0 ? {} : { unmeasured: unmeasuredRoots }),
            ...(!rootFail && !rootPass ? { reason: rootsList.find(rt => rt.reason !== undefined)?.reason } : {}),
          };
          if (rootFail || rootPass) delete motionSeam.roots.reason;
        } else if (rootsList.length > 0 && motionSeam.roots !== undefined) {
          // When one character has measured PASS roots and another has unmeasured roots without FAIL, aggregate bar rule says PASS if any character passed and none failed.
          const aggSeamMotion = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[MOTION_SEAM_LINE]));
          if (aggSeamMotion.status === 'PASS' && motionSeam.roots.status === 'SKIP') {
            motionSeam.roots = { ...motionSeam.roots, status: 'PASS' };
            delete motionSeam.roots.reason;
          }
        }
      }
    }
    if (ctx.seamRequired && ctx.reqFile !== null) {
      const allBgRows = reports.flatMap(r => r.backgroundRows);
      const reqBlock = motionSeamRequired(
        reports.length === 1 ? { ...motionSeam } : motionSeam,
        allBgRows,
        ctx.reqFile.path,
        problems,
        ctx.motionCellEvidence,
      );
      motionSeam = { ...motionSeam, required: reqBlock };
      for (const r of reports) {
        const prefix = `${r.id}:`;
        const charReqPairs = reqBlock.pairs.filter(p => p.pair.startsWith(prefix));
        if (charReqPairs.length === 0 && reports.length > 1) continue;
        const charFailed = charReqPairs.reduce((n, p) => n + (p.background_frames > 0 ? 1 : 0), 0) +
          r.motionSeam.pairs.filter(p => p.unread !== undefined).length +
          (reports.length === 1 && reqBlock.pairs.length === 0 ? reqBlock.failed : 0);
        const charReq: MotionSeamRequired = reports.length === 1
          ? reqBlock
          : {
              status: charFailed === 0 ? 'PASS' : 'FAIL',
              mode: 'gap-open',
              bar_px: 0,
              pairs: charReqPairs,
              failed: charFailed,
              ...(charReqPairs.some(p => (p.open_frames?.length ?? 0) > 0) && reqBlock.cells !== undefined ? { cells: reqBlock.cells } : {}),
            };
        r.motionSeam = { ...r.motionSeam, required: charReq };
        r.figures[MOTION_SEAM_LINE] = r.motionSeam;
        r.figures.bar_outcomes[MOTION_SEAM_LINE] = {
          status: r.motionSeam.roots?.status === 'FAIL' || charReq.status === 'FAIL' ? 'FAIL' : 'PASS',
        };
      }
    }

    // PHYSICS_CONTRIBUTES
    const activePhysics = reports.map(r => r.physics).filter(p => p.status !== 'SKIP');
    const physics: PhysicsContributionLine = activePhysics.length === 0
      ? reports[0].physics
      : activePhysics.length === 1
        ? activePhysics[0]
        : physicsLine(
            activePhysics.flatMap(p => p.rows),
            activePhysics[0].fps,
            activePhysics[0].frames,
            activePhysics[0].poser,
            activePhysics[0].world,
          );

    const sourceRead = reports.length === 1 ? (reports[0].figures.SETUP_POSE_VS_SOURCE ?? null) : null;

    return {
      reports,
      charactersMap,
      problems,
      seam,
      seamViewport,
      seamFrameScale,
      seamScope,
      seamPairs,
      breath,
      blink,
      tip,
      still,
      level,
      stress,
      limbs,
      sweep,
      sweepSteps,
      motionSeam,
      physics,
      sourceRead,
      skipReasons,
    };
  }

  return runComposedCharacters;
}
