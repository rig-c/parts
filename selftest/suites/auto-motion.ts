import { counter, section } from '../support.ts';
import { rmSync } from 'node:fs';
import type { AutoMotionSuiteDependencies } from '../../selftest.ts';
import { runAutoMotionGateCases } from './auto-motion-gates.ts';
import { runAutoReplayCases } from './auto-motion-replay.ts';
import { runAutoStageBCases } from './auto-motion-stage-b.ts';
import { runAutoSelectionCases } from './auto-motion-selection.ts';
import { runAutoResidualCases } from './auto-motion-residual.ts';

export function runAutoMotionSuite(dependencies: AutoMotionSuiteDependencies): number {
  const {
    autoRigConfig, buildRig, motionCaseOf, motionStage, refusals, ROOT, temp,
  } = dependencies;
  section('auto-motion: the automatic mesh against its unreduced source on the idle (rig-c compareMeshesInMotion)');
  const { say, bad } = counter();
  const root = temp('auto-motion');
  try {
    const pos = runAutoMotionGateCases(say, root, { autoRigConfig, buildRig, motionCaseOf, motionStage, refusals, ROOT });
    runAutoReplayCases(say, root, pos, dependencies);
    runAutoStageBCases(say, root, pos, dependencies);
    runAutoSelectionCases(say, root, pos, dependencies);
    runAutoResidualCases(say, root, pos, dependencies);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  return bad();
}
