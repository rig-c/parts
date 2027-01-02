/** BREATH_VISIBLE judgement controls (CK09, CK10, CK302–CK306). */
import { counter } from '../support.ts';
import {    IDLE_PEAK } from '../../fixtures/checkrig.ts';
import {
   barsNotMet,  BREATH_TORSO_MEAN_FLOOR,             } from '../../src/check.ts';
import {
        failLine,
  lineStatus, onlyFailedCheckBar,      writeCheckRig,
} from '../../selftest.ts';
import { checkFixtureLine } from './check-fixture-line.ts';


type CheckSay = ReturnType<typeof counter>['say'];
type Judged = (label: string, opts: Parameters<typeof writeCheckRig>[1]) => { status: number; out: string; fig: Record<string, unknown> | null };

export function runBreathJudgementControls(judged: Judged, say: CheckSay): void {
  const still = judged('breath-still', { from: ['full:topwear', 'full:footwear'], peak: 0 });
  const stillFail = failLine(still.out, 'CHECK_BREATH_VISIBLE');
  say(
    'CK09_A_TORSO_THE_IDLE_DOES_NOT_MOVE_FAILS_BREATH_VISIBLE_BY_NAME',
    still.status === 1 && onlyFailedCheckBar(still.fig, 'BREATH_VISIBLE') && lineStatus(still.fig, 'BREATH_VISIBLE') === 'FAIL' && stillFail !== null && stillFail.includes('torso') && stillFail.includes('heat mean 0/255') && failLine(still.out, 'CHECK_LOOP_CLOSES') === null,
    `exit ${still.status}; ${checkFixtureLine(still.out, 'BREATH_VISIBLE')}; ${stillFail?.trim() ?? 'no CHECK_BREATH_VISIBLE line'}`,
    'a zero-amplitude breath is a closed loop and an exact seam — the gate and both old bars pass it — so the torso rendered alone is the only thing that sees it does not breathe',
  );
  const walk = judged('breath-feet', { from: ['full:topwear', 'full:footwear'] });
  const feetFail = walk.out.split('\n').filter((l) => l.startsWith('  FAIL  CHECK_BREATH_VISIBLE') && l.includes('feet'));
  const darkFail = failLine(walk.out, 'CHECK_STILL_REGIONS_DARK');
  say(
    'CK10_FEET_ON_A_KEYED_BONE_FAIL_BREATH_VISIBLE_AND_STILL_REGIONS_DARK',
    walk.status === 1 && feetFail.length === 1 && lineStatus(walk.fig, 'BREATH_VISIBLE') === 'FAIL' && lineStatus(walk.fig, 'STILL_REGIONS_DARK') === 'FAIL' && darkFail !== null && darkFail.includes('of the feet') && darkFail.includes(`moves ${IDLE_PEAK} rig px`),
    `exit ${walk.status}; ${feetFail[0]?.trim() ?? 'no feet CHECK_BREATH_VISIBLE line'}; ${darkFail?.trim().slice(0, 160) ?? 'no CHECK_STILL_REGIONS_DARK line'}…`,
    'the fixture\'s footwear part rides the root the idle slides: rendered alone it moves (the feet half of the breath line, bar 0) and in screen space its art moves the slide, by hand (the still-region line), and neither gate can tell',
  );
  // Issue #323: one half present, the other still read — the torso with no footwear, the feet with no topwear; each with a mutant.
  const NO_FEET = 'no part comes from a See-through "footwear" layer, so there are no feet to hold still';
  const NO_TORSO = 'no part comes from a See-through "topwear" layer, so there is no torso to see breathe';
  const breathOf = (fig: Record<string, unknown> | null): Record<string, unknown> => (fig?.BREATH_VISIBLE ?? {}) as Record<string, unknown>;
  const torsoOnly = judged('breath-torso-only', { from: ['full:topwear', 'full:topwear'] });
  const tOnly = breathOf(torsoOnly.fig);
  say(
    'CK302_WITH_NO_FOOTWEAR_THE_TORSO_HALF_IS_STILL_MEASURED_AND_DECIDES_THE_LINE_AND_THE_FEET_HALF_SAYS_SKIP_BY_NAME',
    tOnly.status === 'PASS' &&
      JSON.stringify(Object.keys(tOnly)) === JSON.stringify(['status', 'halves_measured', 'torso_status', 'torso_parts', 'torso_heat_mean', 'torso_floor', 'feet_status', 'feet_reason']) &&
      tOnly.halves_measured === '1 of 2' &&
      tOnly.torso_status === 'PASS' &&
      typeof tOnly.torso_heat_mean === 'number' &&
      tOnly.torso_heat_mean >= BREATH_TORSO_MEAN_FLOOR &&
      tOnly.feet_status === 'SKIP' &&
      tOnly.feet_reason === NO_FEET &&
      failLine(torsoOnly.out, 'CHECK_BREATH_VISIBLE') === null &&
      checkFixtureLine(torsoOnly.out, 'BREATH_VISIBLE').startsWith('BREATH_VISIBLE: PASS — halves_measured 1 of 2; torso_status PASS; torso_parts ') &&
      checkFixtureLine(torsoOnly.out, 'BREATH_VISIBLE').endsWith(`; feet_status SKIP; feet_reason ${NO_FEET}`),
    `${checkFixtureLine(torsoOnly.out, 'BREATH_VISIBLE')}`,
    'issue #323: a figure with no footwear part — feet merged into the legs, out of frame, cut at the knee — still has a torso to read; until #323 the line skipped both halves on the feet\'s absence and said nothing of the torso. Both fixture parts are topwear and ride the root the idle slides, so the torso moves',
  );
  const torsoStill = judged('breath-torso-only-still', { from: ['full:topwear', 'full:topwear'], peak: 0 });
  const tStill = breathOf(torsoStill.fig);
  const tStillFail = failLine(torsoStill.out, 'CHECK_BREATH_VISIBLE');
  say(
    'CK303_WITH_NO_FOOTWEAR_A_TORSO_THE_IDLE_DOES_NOT_MOVE_FAILS_THE_LINE_NAMING_THE_HALF_NOT_MEASURED',
    torsoStill.status === 1 &&
      tStill.status === 'FAIL' &&
      tStill.torso_status === 'FAIL' &&
      tStill.torso_heat_mean === 0 &&
      tStill.feet_status === 'SKIP' &&
      tStillFail !== null &&
      tStillFail.includes('torso "') &&
      tStillFail.includes(`the feet half not measured: ${NO_FEET}`) &&
      tStillFail.includes('heat mean 0/255') &&
      barsNotMet(torsoStill.fig ?? {}).includes('BREATH_VISIBLE'),
    `exit ${torsoStill.status}; ${checkFixtureLine(torsoStill.out, 'BREATH_VISIBLE').slice(0, 120)}; ${tStillFail?.trim() ?? 'no CHECK_BREATH_VISIBLE line'}`,
    'issue #323, the torso half\'s mutant: the same figure with a zero-amplitude idle — the half that is measured decides the line, so its failure is a FAIL by name, not hidden behind the half that is absent',
  );
  const feetOnly = judged('breath-feet-only', { from: ['full:footwear', 'full:footwear'], peak: 0 });
  const fOnly = breathOf(feetOnly.fig);
  say(
    'CK304_WITH_NO_TOPWEAR_THE_FEET_HALF_IS_STILL_MEASURED_AND_DECIDES_THE_LINE_AND_THE_TORSO_HALF_SAYS_SKIP_BY_NAME',
    fOnly.status === 'PASS' &&
      JSON.stringify(Object.keys(fOnly)) === JSON.stringify(['status', 'halves_measured', 'torso_status', 'torso_reason', 'feet_status', 'feet_parts', 'feet_heat_max', 'feet_ceiling']) &&
      fOnly.halves_measured === '1 of 2' &&
      fOnly.torso_status === 'SKIP' &&
      fOnly.torso_reason === NO_TORSO &&
      fOnly.feet_status === 'PASS' &&
      fOnly.feet_heat_max === 0 &&
      failLine(feetOnly.out, 'CHECK_BREATH_VISIBLE') === null &&
      checkFixtureLine(feetOnly.out, 'BREATH_VISIBLE').startsWith(`BREATH_VISIBLE: PASS — halves_measured 1 of 2; torso_status SKIP; torso_reason ${NO_TORSO}; feet_status PASS; feet_parts `),
    `${checkFixtureLine(feetOnly.out, 'BREATH_VISIBLE')}`,
    'issue #323, the reverse: with no topwear part the feet are still read against their bar (max heat 0); the fixture\'s idle moves nothing, so the feet hold still',
  );
  const feetWalk = judged('breath-feet-only-walk', { from: ['full:footwear', 'full:footwear'] });
  const fWalk = breathOf(feetWalk.fig);
  const fWalkFail = failLine(feetWalk.out, 'CHECK_BREATH_VISIBLE');
  say(
    'CK305_WITH_NO_TOPWEAR_FEET_ON_A_KEYED_BONE_FAIL_THE_LINE_NAMING_THE_HALF_NOT_MEASURED',
    feetWalk.status === 1 &&
      fWalk.status === 'FAIL' &&
      fWalk.feet_status === 'FAIL' &&
      typeof fWalk.feet_heat_max === 'number' &&
      fWalk.feet_heat_max > 0 &&
      fWalk.torso_status === 'SKIP' &&
      fWalkFail !== null &&
      fWalkFail.includes('feet "') &&
      fWalkFail.includes(`the torso half not measured: ${NO_TORSO}`) &&
      barsNotMet(feetWalk.fig ?? {}).includes('BREATH_VISIBLE'),
    `exit ${feetWalk.status}; ${checkFixtureLine(feetWalk.out, 'BREATH_VISIBLE').slice(0, 160)}; ${fWalkFail?.trim() ?? 'no CHECK_BREATH_VISIBLE line'}`,
    'issue #323, the feet half\'s mutant: the same figure on the idle that slides the root its parts ride — the feet move, and the half that is measured fails the line by name',
  );
  const neither = judged('breath-neither', { from: ['full:neck', 'full:neck'] });
  const nLine = breathOf(neither.fig);
  say(
    'CK306_WITH_NEITHER_TOPWEAR_NOR_FOOTWEAR_THE_LINE_IS_THE_SKIP_IT_WAS',
    JSON.stringify(nLine) === JSON.stringify({ status: 'SKIP', reason: NO_TORSO }) && checkFixtureLine(neither.out, 'BREATH_VISIBLE') === `BREATH_VISIBLE: SKIP — ${NO_TORSO}` && failLine(neither.out, 'CHECK_BREATH_VISIBLE') === null,
    `${checkFixtureLine(neither.out, 'BREATH_VISIBLE')}`,
    'issue #323: with no half to read the line says SKIP with its reason, as before — never a pass, and never a "1 of 2"',
  );
}
