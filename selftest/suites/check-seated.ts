import { counter } from '../support.ts';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeSeatedCheckRig } from '../../fixtures/checkrig.ts';
import { barsNotMet, chainDirection, chainRootsBelowArtClause, TIP_RATIO_FLOOR } from '../../src/check.ts';
import { failLine, readJsonFile, runCli } from '../../selftest.ts';

function runCheckSeatedCases(dir: string, say: ReturnType<typeof counter>['say']): void {
  const seatedRun = (label: string, req: Record<string, unknown> | null, opts: { armHangs?: boolean; armFolds?: 'up' | 'down' } = {}): { status: number; out: string; fig: Record<string, unknown> | null } => {
    const rigDir = join(dir, `seated-${label}-rig`);
    writeSeatedCheckRig(rigDir, opts);
    const args = ['check', '--rig', rigDir, '--out', join(dir, `seated-${label}`)];
    if (req !== null) {
      const reqPath = join(dir, `seated-${label}.json`);
      writeFileSync(reqPath, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], ...req }));
      args.push('--requirements', reqPath);
    }
    const r = runCli(args);
    return { ...r, fig: readJsonFile(join(dir, `seated-${label}`, 'check.json')) };
  };
  type TipRow = { row_scope: string; row_kind: string; row_subjects: string[]; part: string; tip_half?: string; hang_from?: string | null; root_rig_px?: number; tip_rig_px?: number; ratio?: number | null; world_ratio?: number | null; unmeasured?: string };
  const tipOf = (fig: Record<string, unknown> | null): Record<string, unknown> => (fig?.TIP_OVER_ROOT ?? {}) as Record<string, unknown>;
  const tipRowOf = (fig: Record<string, unknown> | null, part: string): TipRow | undefined => ((tipOf(fig).parts ?? []) as TipRow[]).find((r) => r.part === part);
  const consoleOf = (o: string, name: string): string => o.split('\n').find((l) => l.startsWith(`  ${name}: `)) ?? '';
  const bare = seatedRun('bare', null);
  const bArm = tipRowOf(bare.fig, 'arm');
  const bUnder = tipRowOf(bare.fig, 'under');
  const tipFails = bare.out.split('\n').filter((l) => l.startsWith('  FAIL  CHECK_TIP_OVER_ROOT'));
  say(
    'CK109_A_SEATED_FIGURE_WITHOUT_A_DECLARATION_FAILS_THE_FOUR_STANDING_BARS_AS_BEFORE',
    bare.status === 1 &&
      JSON.stringify(barsNotMet(bare.fig ?? {})) === JSON.stringify(['BREATH_VISIBLE', 'TIP_OVER_ROOT', 'STILL_REGIONS_DARK']) &&
      (failLine(bare.out, 'CHECK_BREATH_VISIBLE') ?? '').includes('feet "shoes"') &&
      (failLine(bare.out, 'CHECK_STILL_REGIONS_DARK') ?? '').includes('slot "shoes" of the feet') &&
      tipFails.length === 2 &&
      tipFails[0].includes('part "under"') &&
      tipFails[0].includes('(ratio undefined: nothing moves against `root`; in the world ') &&
      tipFails[1].includes('part "arm"') &&
      typeof bArm?.ratio === 'number' &&
      bArm.ratio < 1 &&
      JSON.stringify(Object.keys(tipOf(bare.fig))) === JSON.stringify(['status', 'instrument', 'parts', 'ratio_floor']) &&
      JSON.stringify(Object.keys(bArm)) === JSON.stringify(['row_scope', 'row_kind', 'row_subjects', 'part', 'hang_from', 'root_rig_px', 'tip_rig_px', 'ratio', 'world_root_rig_px', 'world_tip_rig_px', 'world_ratio']) &&
      bArm.row_scope === 'part' && bArm.row_kind === 'finding' && JSON.stringify(bArm.row_subjects) === '["arm"]' &&
      bUnder?.ratio === null &&
      bUnder?.world_ratio === 1 &&
      !bare.out.includes('declared_'),
    `exit ${bare.status}; bars not met ${JSON.stringify(barsNotMet(bare.fig ?? {}))}; ${tipFails.map((l) => l.trim().slice(0, 170)).join(' | ')}`,
    'issue #231: the four bars hold a standing figure, and the issue puts lowering them out of scope — so a figure that sits fails exactly the four the issue reports until the scene says otherwise: feet that move (twice), a forearm whose upper half out-travels its lower (read down the screen, ratio under 1), and a cut piece slid whole with the root (both halves travel alike, ratio 1 by construction)',
  );
  const seatedDecl = { not_planted: ['shoes'], not_swinging: ['under'], rises: ['arm'] };
  const declared = seatedRun('declared', seatedDecl);
  const dBreath = (declared.fig?.BREATH_VISIBLE ?? {}) as Record<string, unknown>;
  const dFeet = ((declared.fig?.STILL_REGIONS_DARK as { feet?: Record<string, unknown> } | undefined)?.feet ?? {}) as Record<string, unknown>;
  const bBreath = (bare.fig?.BREATH_VISIBLE ?? {}) as Record<string, unknown>;
  const dTip = tipOf(declared.fig);
  const dArm = tipRowOf(declared.fig, 'arm');
  const dUnder = tipRowOf(declared.fig, 'under');
  say(
    'CK110_THE_SAME_FIGURE_WITH_ITS_THREE_EXCEPTIONS_DECLARED_PASSES_AND_EVERY_LINE_NAMES_THEM_FIRST',
    declared.status === 0 &&
      declared.fig?.PASS === true &&
      barsNotMet(declared.fig ?? {}).length === 0 &&
      Object.keys(dBreath)[1] === 'declared_not_planted' &&
      JSON.stringify(dBreath.declared_not_planted) === '["shoes"]' &&
      JSON.stringify(dBreath.feet_parts) === '[]' &&
      dBreath.feet_heat_max === null &&
      dBreath.torso_heat_mean === bBreath.torso_heat_mean &&
      Object.keys(dFeet)[0] === 'declared_not_planted' &&
      String(dFeet.unmeasured).includes('declared not planted') &&
      JSON.stringify(Object.keys(dTip).slice(0, 3)) === JSON.stringify(['status', 'declared_not_swinging', 'declared_rises']) &&
      JSON.stringify(dTip.declared_not_swinging) === '["under"]' &&
      JSON.stringify(dTip.declared_rises) === '["arm"]' &&
      (dUnder?.unmeasured ?? '').startsWith('declared not swinging') &&
      dArm?.tip_half === 'upper' &&
      dArm.root_rig_px === bArm?.tip_rig_px &&
      dArm.tip_rig_px === bArm?.root_rig_px &&
      typeof dArm.ratio === 'number' &&
      dArm.ratio >= TIP_RATIO_FLOOR &&
      consoleOf(declared.out, 'BREATH_VISIBLE').startsWith('  BREATH_VISIBLE: PASS — declared_not_planted shoes;') &&
      consoleOf(declared.out, 'TIP_OVER_ROOT').startsWith('  TIP_OVER_ROOT: PASS — declared_not_swinging under; declared_rises arm;') &&
      consoleOf(declared.out, 'STILL_REGIONS_DARK').includes('feet declared_not_planted shoes'),
    `exit ${declared.status}, PASS ${String(declared.fig?.PASS)}; ${consoleOf(declared.out, 'BREATH_VISIBLE').trim().slice(0, 110)}; ${consoleOf(declared.out, 'TIP_OVER_ROOT').trim().slice(0, 260)}; STILL feet ${JSON.stringify(dFeet).slice(0, 120)}`,
    "issue #231: each exception is the author's, by name and per part, and a relaxed bar must never read as a passed one — so the declaration is the first figure of each line it relaxes, in check.json and on the console; the torso is still measured, and the raised forearm's two halves are the same two travels as undeclared, swapped",
  );
  const refusedNp = seatedRun('refused', { not_planted: ['boots', 'body'], not_swinging: ['skirt_x'] });
  say(
    'CK111_AN_EXCEPTION_NAMING_AN_UNKNOWN_PART_OR_A_PART_ITS_BAR_DOES_NOT_READ_IS_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_BUILT',
    refusedNp.status === 1 &&
      refusedNp.fig === null &&
      refusedNp.out.includes('names part "boots", which parts.json does not list') &&
      refusedNp.out.includes('REQUIREMENTS_NOT_PLANTED') &&
      refusedNp.out.includes('names part "body" (from "full:topwear"), which is not read as a planted foot') &&
      refusedNp.out.includes('field "not_swinging"[0]') &&
      refusedNp.out.includes('names part "skirt_x", which parts.json does not list') &&
      !existsSync(join(dir, 'seated-refused', 'build')),
    `exit ${refusedNp.status}; check.json ${refusedNp.fig === null ? 'not written' : 'WRITTEN'}; ${refusedNp.out.split('\n').filter((l) => l.includes('REQUIREMENTS_')).map((l) => l.trim().slice(0, 140)).join(' | ')}`,
    'issue #231: everything resolves by name and a miss is refused by name — an exception naming a part parts.json does not list, or one its bar never reads, excepts nothing, and one refusal names every one',
  );

  const risesUnknown = seatedRun('rises-unknown', { rises: ['sleeve', 'shoes'] });
  say(
    'CK113_A_RISES_NAMING_AN_UNKNOWN_PART_OR_ONE_TIP_OVER_ROOT_DOES_NOT_READ_IS_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_BUILT',
    risesUnknown.status === 1 &&
      risesUnknown.fig === null &&
      risesUnknown.out.includes('field "rises"[0]') &&
      risesUnknown.out.includes('REQUIREMENTS_RESOLVES') &&
      risesUnknown.out.includes('names part "sleeve", which parts.json does not list') &&
      risesUnknown.out.includes('REQUIREMENTS_TIP_EXCEPTION') &&
      risesUnknown.out.includes('names part "shoes" (from "full:footwear"), which TIP_OVER_ROOT does not read') &&
      !existsSync(join(dir, 'seated-rises-unknown', 'build')),
    `exit ${risesUnknown.status}; check.json ${risesUnknown.fig === null ? 'not written' : 'WRITTEN'}; ${risesUnknown.out.split('\n').filter((l) => l.includes('REQUIREMENTS_')).map((l) => l.trim().slice(0, 140)).join(' | ')}`,
    'issue #231: rises is resolved by name like every other declaration — a part parts.json does not list, or a part TIP_OVER_ROOT never reads, is a miss, refused before the build',
  );
  const risesHung = seatedRun('rises-hung', seatedDecl, { armHangs: true });
  const hungLine = risesHung.out.split('\n').find((l) => l.includes('REQUIREMENTS_TIP_EXCEPTION')) ?? '';
  say(
    'CK114_A_RISES_ON_A_PART_WHOSE_CHAIN_HANGS_IS_REFUSED_WITH_THE_MEASURED_DIRECTION',
    risesHung.status === 1 &&
      risesHung.fig === null &&
      hungLine.includes('field "rises"[0]') &&
      hungLine.includes("names part \"arm\", whose tip is not up: its chain runs down — arm0_ctl > arm1_ctl: its last link arm1_ctl, which has no length, from arm0_ctl's origin to its own, runs down (0, -15 world px)"),
    `exit ${risesHung.status}; check.json ${risesHung.fig === null ? 'not written' : 'WRITTEN'}; ${hungLine.trim().slice(0, 260) || 'no REQUIREMENTS_TIP_EXCEPTION line'}`,
    'issue #231: rises swaps which half is the tip\'s, so it is held to the chain it describes — the arm chain moved below the elbow (crop y 36 to 51, 15 px down, by hand) runs down at the setup pose, and the declaration is refused naming that direction rather than read up on the author\'s word',
  );

  // Issue #322: a folded arm — the first link hangs from the shoulder (crop y 21) to the elbow (crop y 36), the second
  // is turned up from the elbow with length 30 to crop y 6, longer than half the art, and carries it. Undeclared, the
  // bar reads it down the screen and fails; declared rises, the chain is read at its last link, which runs up.
  const foldBare = seatedRun('fold-bare', { not_planted: ['shoes'], not_swinging: ['under'] }, { armFolds: 'up' });
  const foldUp = seatedRun('fold-up', seatedDecl, { armFolds: 'up' });
  const fbArm = tipRowOf(foldBare.fig, 'arm');
  const fuArm = tipRowOf(foldUp.fig, 'arm') as (TipRow & { tip_read?: string }) | undefined;
  const foldRead = 'arm0_ctl > arm1_ctl: its last link arm1_ctl, from its origin along its length 30, runs up (0, 30 world px)';
  say(
    'CK282_A_FOLDED_ARM_DECLARED_RISES_IS_READ_AT_ITS_LAST_LINK_WHICH_RUNS_UP_AND_ITS_HALVES_ARE_SWAPPED',
    foldBare.status === 1 &&
      (failLine(foldBare.out, 'CHECK_TIP_OVER_ROOT') ?? '').includes('part "arm"') &&
      typeof fbArm?.ratio === 'number' &&
      fbArm.ratio < 1 &&
      foldUp.status === 0 &&
      foldUp.fig?.PASS === true &&
      !foldUp.out.includes('REQUIREMENTS_TIP_EXCEPTION') &&
      JSON.stringify(tipOf(foldUp.fig).declared_rises) === '["arm"]' &&
      fuArm !== undefined &&
      JSON.stringify(Object.keys(fuArm)) === JSON.stringify(['row_scope', 'row_kind', 'row_subjects', 'part', 'tip_half', 'tip_read', 'hang_from', 'root_rig_px', 'tip_rig_px', 'ratio', 'world_root_rig_px', 'world_tip_rig_px', 'world_ratio']) &&
      fuArm.row_scope === 'part' && fuArm.row_kind === 'evidence' && JSON.stringify(fuArm.row_subjects) === '["arm"]' &&
      fuArm.tip_half === 'upper' &&
      fuArm.tip_read === foldRead &&
      fuArm.root_rig_px === fbArm.tip_rig_px &&
      fuArm.tip_rig_px === fbArm.root_rig_px &&
      typeof fuArm.ratio === 'number' &&
      fuArm.ratio >= TIP_RATIO_FLOOR &&
      consoleOf(foldUp.out, 'TIP_OVER_ROOT').includes(`tip_half upper, tip_read ${foldRead}`),
    `undeclared: exit ${foldBare.status}, arm ratio ${String(fbArm?.ratio)}; declared rises: exit ${foldUp.status}, PASS ${String(foldUp.fig?.PASS)}; arm row ${JSON.stringify(fuArm)}`,
    "issue #322: the tip half TIP_OVER_ROOT reads is the art of the chain's last link, so that is the link rises is held to. Before #322 this declaration was refused — `names part \"arm\", whose tip is not up: its chain runs down — arm0_ctl > arm1_ctl down (0, -15 world px); a part declared rises must be carried by a chain whose last link's origin is above its first's at the setup pose` [observed on this fixture at the parent commit, a scratch run] — because the first link's origin to the last's is the shoulder to the elbow. Read at the last link (length 30 along its world x axis, turned 90 degrees: (0, 30) by hand), it rises; the row says which reading let it, and its two travels are the undeclared row's, swapped",
  );
  const foldDown = seatedRun('fold-down', seatedDecl, { armFolds: 'down' });
  const downLine = foldDown.out.split('\n').find((l) => l.includes('REQUIREMENTS_TIP_EXCEPTION')) ?? '';
  say(
    'CK283_A_RISES_ON_A_FOLDED_CHAIN_WHOSE_LAST_LINK_RUNS_DOWN_IS_STILL_REFUSED_NAMING_THE_LINK_AND_THE_DIRECTION',
    foldDown.status === 1 &&
      foldDown.fig === null &&
      downLine.includes('field "rises"[0]') &&
      downLine.includes('names part "arm", whose tip is not up: its chain runs down — arm0_ctl > arm1_ctl: its last link arm1_ctl, from its origin along its length 30, runs down (0, -30 world px)') &&
      downLine.includes('a part declared rises must be carried by a chain whose last link runs up at the setup pose'),
    `exit ${foldDown.status}; check.json ${foldDown.fig === null ? 'not written' : 'WRITTEN'}; ${downLine.trim().slice(0, 320) || 'no REQUIREMENTS_TIP_EXCEPTION line'}`,
    "issue #322's planted negative: the same art and the same first link, the last link turned -90 degrees instead (length 30, (0, -30) by hand) — a declared tip that does not rise is refused by name, so reading the last link relaxes the declaration only where the tip half's link does point up",
  );
  // The rule itself, on hand-made setup poses over the folded rig (its last link has length 30): the last link's axis
  // decides, the first link's direction does not enter; with the length gone it is the link before's origin to its own.
  const foldRigDir = join(dir, 'seated-fold-up-rig');
  const foldRig = readJsonFile(join(foldRigDir, 'rig.json')) ?? {};
  const foldMotion = readJsonFile(join(foldRigDir, 'motion.json')) ?? {};
  const rootBox752 = { name: 'arm', y: 20, h: 40 };
  const rootStage752 = { x: -5, y: 10, width: 100, height: 100 };
  const below752 = chainRootsBelowArtClause(foldRig, foldMotion, rootBox752, rootStage752, [{ name: 'arm0_ctl', worldX: 7, worldY: 10 }]);
  say('CK752_BELOW_ART_CHAIN_ROOTS_NAME_THE_INPUT_AND_THE_ART_HALVES_IN_CROP_COORDINATES',
    below752 !== null && below752.includes('arm0_ctl > arm1_ctl at crop [12, 100]') &&
    below752.includes('crop y range is 20..60') && below752.includes('`bones` `points` / `tip`') &&
    below752.includes('upper half (y 20..40)') && below752.includes('lower half (y 40..60)') &&
    below752.includes('increasing amplitudes leaves the root positions unchanged'),
    below752 ?? 'no placement clause',
    'a translated stage is inverted through the shared coordinate door: the carrying root is below the part; the message names the chain placement input and the two halves already used by TIP_OVER_ROOT, without changing its arithmetic');
  const unchanged752 = [
    chainRootsBelowArtClause(foldRig, foldMotion, rootBox752, rootStage752, [{ name: 'arm0_ctl', worldX: 7, worldY: 90 }]),
    chainRootsBelowArtClause(foldRig, foldMotion, rootBox752, rootStage752, [{ name: 'arm0_ctl', worldX: 7, worldY: 50 }]),
    chainRootsBelowArtClause(foldRig, foldMotion, rootBox752, rootStage752, []),
    chainRootsBelowArtClause(foldRig, foldMotion, rootBox752, rootStage752, [{ name: 'arm0_ctl', worldX: 7, worldY: NaN }]),
    chainRootsBelowArtClause(foldRig, foldMotion, { ...rootBox752, name: 'missing' }, rootStage752, [{ name: 'arm0_ctl', worldX: 7, worldY: 10 }]),
  ];
  say('CK753_IN_BOX_BOUNDARY_UNREAD_AND_UNBOUND_ROOTS_KEEP_THE_EXISTING_DIAGNOSTIC',
    unchanged752.every((r) => r === null), JSON.stringify(unchanged752),
    'placement advice is not guessed for a root inside or exactly on the box, missing/nonfinite setup origins, or a part that rides no chain; PASS and declared-rises rows do not call this failing-row clause');
  const unlengthed = {
    ...foldRig,
    bones: (Array.isArray(foldRig.bones) ? (foldRig.bones as Array<Record<string, unknown>>) : []).map((b) => (b.name === 'arm1_ctl' ? Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'length')) : b)),
  };
  const poseOf = (a: number, c: number): Map<string, { x: number; y: number; a: number; c: number }> =>
    new Map([
      ['arm0_ctl', { x: 0, y: 0, a: 1, c: 0 }],
      ['arm1_ctl', { x: 0, y: -15, a, c }],
    ]);
  const dirText = (r: ReturnType<typeof chainDirection>): string => ('none' in r ? `none: ${r.none}` : `${r.toward}: ${r.chains.join('; ')}`);
  const ruleUp = dirText(chainDirection(foldRig, foldMotion, 'arm', poseOf(0, 1)));
  const ruleLeft = dirText(chainDirection(foldRig, foldMotion, 'arm', poseOf(-1, 0.5)));
  const ruleEven = dirText(chainDirection(foldRig, foldMotion, 'arm', poseOf(0.6, 0.6)));
  const ruleNoLen = dirText(chainDirection(unlengthed, foldMotion, 'arm', poseOf(0, 1)));
  const ruleNoAxis = dirText(chainDirection(foldRig, foldMotion, 'arm', new Map([['arm0_ctl', { x: 0, y: 0 }], ['arm1_ctl', { x: 0, y: -15 }]])));
  say(
    'CK284_A_CHAIN_IS_READ_AT_ITS_LAST_LINK_ALONG_ITS_LENGTH_OR_WITHOUT_ONE_FROM_THE_LINK_BEFORE_AND_A_MISSING_AXIS_IS_NAMED',
    ruleUp === 'up: arm0_ctl > arm1_ctl: its last link arm1_ctl, from its origin along its length 30, runs up (0, 30 world px)' &&
      ruleLeft === 'left: arm0_ctl > arm1_ctl: its last link arm1_ctl, from its origin along its length 30, runs left (-30, 15 world px)' &&
      ruleEven.startsWith('none: its chains do not run one way at the tip: arm0_ctl > arm1_ctl: its last link arm1_ctl, from its origin along its length 30, runs as far across as along (18, 18 world px)') &&
      ruleNoLen === "down: arm0_ctl > arm1_ctl: its last link arm1_ctl, which has no length, from arm0_ctl's origin to its own, runs down (0, -15 world px)" &&
      ruleNoAxis === "none: its chains do not run one way at the tip: arm0_ctl > arm1_ctl: no setup-pose axis (a, c) for its last link arm1_ctl in the idle's geometry",
    [ruleUp, ruleLeft, ruleEven, ruleNoLen, ruleNoAxis].join(' | '),
    'issue #322: every figure by hand — length 30 times the axis (0, 1), (-1, 0.5) and (0.6, 0.6); the same chain with the length removed reads the only extent the skeleton states for its end, the shoulder to the elbow, 15 px down; and a geometry that gives an origin but no axis is a named miss, never a direction guessed from the origins',
  );

  const restsUnknown = seatedRun('rests-unknown', { rests: ['sleeve', 'shoes'] });
  const restsStill = seatedRun('rests-still', { not_swinging: ['under'], rests: ['under'] });
  say(
    'CK239_A_RESTS_NAMING_AN_UNKNOWN_PART_A_PART_TIP_OVER_ROOT_DOES_NOT_READ_OR_A_PART_DECLARED_NOT_SWINGING_IS_REFUSED_BEFORE_ANYTHING_IS_BUILT',
    restsUnknown.status === 1 &&
      restsUnknown.fig === null &&
      restsUnknown.out.includes('field "rests"[0]') &&
      restsUnknown.out.includes('names part "sleeve", which parts.json does not list') &&
      restsUnknown.out.includes('REQUIREMENTS_TIP_EXCEPTION') &&
      restsUnknown.out.includes('names part "shoes" (from "full:footwear"), which TIP_OVER_ROOT does not read') &&
      !existsSync(join(dir, 'seated-rests-unknown', 'build')) &&
      restsStill.status === 1 &&
      restsStill.fig === null &&
      restsStill.out.includes('field "rests"[0]') &&
      restsStill.out.includes('names "under", which "not_swinging" names too'),
    `unknown: exit ${restsUnknown.status}; ${restsUnknown.out.split('\n').filter((l) => l.includes('REQUIREMENTS_')).map((l) => l.trim().slice(0, 140)).join(' | ')} | both: exit ${restsStill.status}; ${restsStill.out.split('\n').filter((l) => l.includes('REQUIREMENTS_')).map((l) => l.trim().slice(0, 160)).join(' | ')}`,
    'issue #245: rests resolves by name like its siblings — a part parts.json does not list, or one TIP_OVER_ROOT never reads, excepts nothing and is refused before the build; and not_swinging stays the declaration for a piece with no reading, so a part in both is refused rather than read one way',
  );
}

export { runCheckSeatedCases };
