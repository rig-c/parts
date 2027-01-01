import { counter, section } from '../support.ts';
import { parseConfig } from '../../src/config.ts';
import type { PartsError } from '../../src/errors.ts';
import type { ContourWiringSuiteDependencies } from '../../selftest.ts';
import { checkContourConfig } from './contour-wiring-config.ts';
import { checkContourWeights } from './contour-wiring-weights.ts';
import { checkContourRig } from './contour-wiring-rig.ts';
import { checkContourBuild } from './contour-wiring-build.ts';
import { checkContourField, checkContourPixelErrors } from './contour-wiring-field.ts';
import { checkContourComparison } from './contour-wiring-comparison.ts';
import { checkBridgeWeights, checkContourOutline } from './contour-wiring-outline.ts';
import { checkContourBust } from './contour-wiring-bust.ts';

export function runContourWiringSuite({
  buildArgs, buildRig, codes, contourCloth, contourRigConfig, lastLines, refusals, rigCfg, runCli, temp,
}: ContourWiringSuiteDependencies): number {
  section('contour-wiring: the config, the local weights, the rig stage and the comparison\'s definitions');
  const { say, bad } = counter();
  const load = (c: Record<string, unknown>): PartsError | null => refusals(() => parseConfig(c));
  const context = {
    say, load, buildArgs, buildRig, codes, contourCloth, contourRigConfig, lastLines, refusals, rigCfg, runCli, temp,
  };

  const okContour = checkContourConfig(context);
  checkContourWeights(context, okContour);
  const repeatedBuilds = checkContourRig(context);
  checkContourBuild(context);
  checkContourField(say);
  checkContourComparison(context);
  checkContourPixelErrors(say);
  checkContourOutline(context);
  checkContourBust(context, repeatedBuilds);
  checkBridgeWeights(context);
  return bad();
}
