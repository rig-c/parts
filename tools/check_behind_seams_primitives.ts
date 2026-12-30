import { renderFrame } from '@rig-c/core/render-shared';
import {
  BEHIND_SEAM_LINE,
  BEHIND_SEAM_CODE,
  BEHIND_SEAM_UNMEASURED_CODE,
  IDLE_STANDING_MOTION_READ_REASON,
  IDLE_STANDING_NO_ORACLE_REASON,
  CONTACT_MOTION_SUPPORT,
  measureBehindSeamFrames,
  behindSeamLines,
  type BehindSeamsFramesInput,
} from '../src/behindseams.ts';
import { type Problem } from '../src/errors.ts';
import { CHECK_ROW_FAMILY } from '../src/checkrow.ts';
import {
  type Say,
  type RGB,
  FRONT,
  REAR,
  type BehindSeamFixture,
  rectangle,
  plate,
  shifted,
  frame,
  behindMotionFixture,
  behindStandingFixture,
  behindCrossFixture,
  behindAmbiguousFixture,
  ambiguousFixtureReason,
  behindOrderFixture,
  behindNoSupportFixture,
  behindFixtureGrid,
  API,
  asFrame,
  stockOf,
  inputOf,
  measured,
  equal,
  counts,
  unchangedInput,
  summary,
  brief,
} from './check_behind_seams_fixtures.ts';

export function runBehindSeamPrimitiveChecks(say: Say): void {
  const moving = behindMotionFixture(), shared = behindMotionFixture(true);
  const before = unchangedInput(moving), opened = measured(moving), closed = measured(shared);
  say('BHS05_MOTION_RECTANGLE_FAILS_WITH_NO_BACKGROUND_HOLE',
    counts(opened.pair?.setup?.motion_opened, 0) &&
      equal(opened.pair?.frames.map(row => row.motion_opened.px), [0, 12, 0]) &&
      opened.pair.motion_opened.status === 'FAIL' && opened.pair.motion_opened.max_px === 12 &&
      opened.pair.motion_opened.hit_frames === 1 && opened.pair.motion_opened.worst?.index === 1 &&
      opened.reading.status === 'FAIL' && opened.problems.some(problem => problem.code === BEHIND_SEAM_CODE),
    brief(opened));
  say('BHS06_REAL_SETUP_BAND_SHARED_TRANSLATION_IS_A_COMPLETE_PASS',
    closed.reading.status === 'PASS' && closed.reading.unmeasured.length === 0 && closed.problems.length === 0 &&
      closed.pair.setup?.standing.status === 'PASS' && closed.pair.setup.standing.px === 0 &&
      closed.pair.motion_opened.status === 'PASS' && closed.pair.motion_opened.max_px === 0 &&
      closed.pair.standing.status === 'SKIP' && closed.pair.standing.reason === IDLE_STANDING_MOTION_READ_REASON &&
      closed.pair.standing.max_px === 0,
    brief(closed));
  for (const gap of [1, 2]) {
    const read = measured(behindStandingFixture({ gap }));
    const plantedMatching = measured(behindStandingFixture({ gap }), { threshold: 0 },
      { recomposite: asFrame(behindStandingFixture({ gap }).setup) });
    say(`BHS07_STANDING_LINE_COUNTS_SETUP_IDLE_AND_TROUGH[${gap}]`,
      counts(read.pair?.setup?.standing, 4 * gap) && read.pair.setup!.standing.status === 'FAIL' &&
        read.pair.setup!.standing.max_spatial_run_cells === 4 &&
        read.pair.frames.every(row => row.standing.status === 'SKIP' && row.standing.reason === IDLE_STANDING_NO_ORACLE_REASON && row.standing.px === 0) &&
        read.pair.standing.status === 'SKIP' && read.pair.standing.reason === IDLE_STANDING_NO_ORACLE_REASON &&
        read.pair.standing.max_px === 0 && read.pair.motion_opened.status === 'SKIP' &&
        read.problems.some(p => p.code === BEHIND_SEAM_CODE && p.object === 'pair "a|b" setup standing' && p.detail.includes(`setup (${4 * gap} cells)`)) &&
        read.reading.unmeasured.length > 0 && read.reading.status !== 'PASS' &&
        plantedMatching.pair.setup!.standing.px === 0, brief(read));
  }
  const narrowSetup = measured(behindStandingFixture({ gap: 1 }));
  const wideSetup = measured(behindStandingFixture({ gap: 2 }));
  say('BHS08_WIDENING_RETAINS_REST_VISIBLE_BASELINE_AND_SEPARATE_SPATIAL_RUN',
    counts(narrowSetup.pair?.setup?.standing, 4) && counts(wideSetup.pair?.setup?.standing, 8) &&
      narrowSetup.pair.setup!.standing.max_spatial_run_cells === 4 &&
      wideSetup.pair.setup!.standing.max_spatial_run_cells === 4 &&
      equal(narrowSetup.pair.setup!.standing.box, [4, 0, 5, 4]) &&
      equal(wideSetup.pair.setup!.standing.box, [4, 0, 6, 4]) &&
      wideSetup.pair.standing.status === 'SKIP' && wideSetup.pair.standing.reason === IDLE_STANDING_NO_ORACLE_REASON,
    brief(narrowSetup, wideSetup));
  // Issue #1409: the gap-0 pair touches at setup with no overlap band, so motion_opened reads its transported contact edges
  // (4 rows, nothing moves: 0 cells) and the line is PASS. plantNoContact withholds that support: the former named HOLE.
  const touching = measured(behindStandingFixture({ gap: 0 }));
  const touchingNoContact = measured(behindStandingFixture({ gap: 0 }), { threshold: 0 }, { plantNoContact: true });
  say('BHS09_ZERO_LENGTH_BRACKET_IS_CLOSED_SUPPORT_NOT_A_HOLE',
    touching.pair?.setup?.standing.status === 'PASS' && touching.pair.setup.standing.boundary_cells > 0 &&
      touching.pair.setup.standing.px === 0 && !touching.reading.unmeasured.some(u => u.frame === 'setup') &&
      touching.pair.standing.status === 'SKIP' && touching.pair.standing.reason === IDLE_STANDING_MOTION_READ_REASON &&
      touching.pair.frames.every(row => row.standing.status === 'SKIP' && row.standing.reason === IDLE_STANDING_MOTION_READ_REASON && row.standing.px === 0) &&
      touching.pair.motion_opened.status === 'PASS' && touching.pair.motion_support === CONTACT_MOTION_SUPPORT &&
      touching.reading.status === 'PASS' && touching.problems.length === 0 &&
      touchingNoContact.pair.motion_opened.status === 'SKIP' && touchingNoContact.reading.status !== 'PASS' &&
      touchingNoContact.pair.standing.reason === IDLE_STANDING_NO_ORACLE_REASON && touchingNoContact.pair.motion_support === undefined,
    brief(touching, touchingNoContact));
  const unsupported = measured(behindNoSupportFixture());
  say('BHS10_NO_BRACKET_SUPPORT_IS_UNMEASURED_NOT_CLOSED',
    unsupported.pair?.setup?.standing.status === 'SKIP' && unsupported.pair.setup.standing.boundary_cells === 0 &&
      unsupported.reading.status !== 'PASS' &&
      unsupported.reading.unmeasured.some(u => u.frame === 'setup' && u.reason.includes('no A/B boundary support was measured')) &&
      unsupported.problems.some(problem => problem.code === BEHIND_SEAM_UNMEASURED_CODE && problem.object === 'a|b (setup)'),
    brief(unsupported));
  for (const alpha of [1, 32, 64, 127]) {
    const read = measured(behindStandingFixture({ gap: 0, rear: FRONT, edgeAlpha: alpha }));
    const row = read.pair?.setup;
    say(`BHS11_IDENTICAL_STRAIGHT_RGB_REAR_NEVER_FIRES_ACROSS_ALPHA_RAMPS[${alpha}]`,
      row !== null && row !== undefined && row.standing.status === 'PASS' &&
        row.standing.geometric_px === 8 && row.standing.raw_px === 0 && row.standing.px === 0 &&
        row.standing.samples.length === 8 && row.standing.samples.every(sample =>
          sample.rear_weight > 0 && sample.rear_weight < 1 && equal(sample.rear_rgb, FRONT) &&
          equal(sample.distances, [0, 0]) && !sample.counted), brief(read));
  }
  const truth = [
    { label: 'both', a: FRONT, b: FRONT, rear: REAR, px: 4 },
    { label: 'only-a', a: FRONT, b: REAR, rear: REAR, px: 0 },
    { label: 'only-b', a: REAR, b: FRONT, rear: REAR, px: 0 },
    { label: 'neither', a: FRONT, b: FRONT, rear: FRONT, px: 0 },
  ];
  for (const row of truth) {
    const read = measured(behindStandingFixture(row));
    say(`BHS12_MAX_CHANNEL_COLOUR_MUST_DIFFER_FROM_BOTH_NEIGHBOURS[${row.label}]`,
      counts(read.pair?.setup?.standing, row.px) &&
        read.pair.setup!.standing.status === (row.px === 0 ? 'PASS' : 'FAIL') &&
        read.pair.setup!.standing.geometric_px === 4 && read.pair.setup!.standing.raw_px === row.px,
      brief(read));
  }
  // Only blue changes; an average-channel metric would incorrectly suppress 11 > 10.
  for (const distance of [10, 11]) {
    const read = measured(behindStandingFixture({ rear: [24, 48, 72 + distance] }), { threshold: 10 });
    say(`BHS13_THRESHOLD_IS_STRICT_AND_MAX_CHANNEL_NOT_CHANNEL_MEAN[${distance}]`,
      counts(read.pair?.setup?.standing, distance === 10 ? 0 : 4) && read.pair.setup!.standing.raw_px === 4 &&
        read.pair.setup!.standing.samples.every(sample => equal(sample.distances, [distance, distance])), brief(read));
  }
  for (const neighbour of ['a', 'b'] as const) {
    const neighbourRgb: RGB = [24, 48, 73];
    const equalityAtOne = measured(behindStandingFixture({ [neighbour]: neighbourRgb, rear: [24, 48, 83] }), { threshold: 10 });
    say(`BHS14_THRESHOLD_EQUALITY_AT_EITHER_NEIGHBOUR_EXCLUDES_THE_CELL[${neighbour}]`,
      equalityAtOne.pair?.setup?.standing.px === 0 && equalityAtOne.pair.setup.standing.samples.every(sample =>
        sample.distances !== null && Math.min(...sample.distances) === 10 && Math.max(...sample.distances) === 11), brief(equalityAtOne));
  }
  const allowed = measured(moving, { threshold: 0, allowance: 12 });
  const tooSmall = measured(moving, { threshold: 0, allowance: 11 });
  const setupAllowed = measured(behindStandingFixture(), { threshold: 0, allowance: 4 });
  const setupTooSmall = measured(behindStandingFixture(), { threshold: 0, allowance: 3 });
  say('BHS15_ALLOWANCE_EQUALITY_PASSES_AND_ONE_CELL_LESS_FAILS_BOTH_HALVES',
    allowed.reading.status === 'PASS' && allowed.problems.length === 0 &&
      allowed.pair.motion_opened.max_px === 12 &&
      tooSmall.pair.motion_opened.status === 'FAIL' &&
      tooSmall.problems.some(problem => problem.code === BEHIND_SEAM_CODE && problem.object === 'pair "a|b" motion_opened') &&
      setupAllowed.pair.setup?.standing.status === 'PASS' && setupAllowed.pair.setup.standing.px === 4 &&
      !setupAllowed.problems.some(problem => problem.code === BEHIND_SEAM_CODE) &&
      setupTooSmall.pair.setup?.standing.status === 'FAIL' &&
      setupTooSmall.problems.some(problem => problem.code === BEHIND_SEAM_CODE && problem.object === 'pair "a|b" setup standing'),
    brief(allowed, tooSmall, setupAllowed, setupTooSmall));
  const override = measured(moving, { threshold: 255, allowance: 0,
    pairs: [{ part: 'b', neighbour: 'a', threshold: 0, allowance: 12 }] });
  const setupOverride = measured(behindStandingFixture(), { threshold: 255, allowance: 0,
    pairs: [{ part: 'b', neighbour: 'a', threshold: 0, allowance: 4 }] });
  say('BHS16_REVERSED_PAIR_OVERRIDE_REPLACES_RIG_THRESHOLD_AND_ALLOWANCE',
    override.reading.status === 'PASS' && override.pair.threshold === 0 && override.pair.allowance === 12 &&
      override.pair.motion_opened.max_px === 12 &&
      setupOverride.pair.threshold === 0 && setupOverride.pair.allowance === 4 &&
      setupOverride.pair.setup?.standing.status === 'PASS' && setupOverride.pair.setup.standing.px === 4,
    brief(override, setupOverride));
  const pairT = measured(shared, { pairs: [{ part: 'a', neighbour: 'b', threshold: 0 }] });
  say('BHS17_PAIR_AUTHORED_THRESHOLD_NEEDS_NO_GLOBAL_DEFAULT',
    pairT.reading.status === 'PASS' && pairT.pair.threshold === 0 && pairT.pair.allowance === 0, brief(pairT));
  const stack = behindStandingFixture({ stackedRear: true }), stacked = measured(stack);
  const grid = behindFixtureGrid(stack, stack.setup);
  const hidden = (slots: string[]) => renderFrame({ ...asFrame(stack.setup), pieces: stack.setup.pieces.filter(piece => !slots.includes(piece.slot)) }, stack.pages, grid.viewport, [0, 0, 0, 0]);
  const oneHidden = hidden(['rear']), allHidden = hidden(['deep', 'rear']);
  const x = Math.floor((4.5 - grid.viewport.minX) / grid.cell), y = Math.floor((grid.viewport.maxY - 0.5) / grid.cell);
  say('BHS18_ALL_STACKED_REAR_SLOTS_ARE_HIDDEN_TOGETHER',
    equal(stacked.pair?.setup?.behind_slots, ['deep', 'rear']) && counts(stacked.pair.setup?.standing, 4) &&
      oneHidden.get(x, y)[3] === 255 && allHidden.get(x, y)[3] === 0 &&
      stacked.pair.setup!.standing.samples.every(sample => sample.contributors.some(contributor => contributor.slot === 'rear') &&
        sample.contributors.every(contributor => contributor.slot !== 'deep' || contributor.weight === 0)), brief(stacked));
  const orderBase = behindOrderFixture();
  const ordered = measured(orderBase);
  const orderedIntervening = measured({ ...orderBase, setup: orderBase.frames[1] });
  const orderedFront = measured({ ...orderBase, setup: orderBase.frames[2] });
  say('BHS19_BEHIND_SET_USES_EACH_FRAMES_DRAW_ORDER',
    equal(ordered.pair?.frames.map(frame => frame.behind_slots), [['rear'], [], []]) &&
      equal([ordered, orderedIntervening, orderedFront].map(r => r.pair.setup?.behind_slots), [['rear'], [], []]) &&
      ordered.pair.setup?.standing.px === 4 &&
      [orderedIntervening, orderedFront].every(r => r.pair.setup?.standing.geometric_px === 0 &&
        r.reading.unmeasured.some(u => u.frame === 'setup' && u.reason.includes('no eligible slot'))) &&
      ordered.reading.unmeasured.length > 0 &&
      ordered.reading.status !== 'PASS', brief(ordered, orderedIntervening, orderedFront));
  const covered = measured(behindStandingFixture({ occluderAlpha: 255 }));
  const partial = measured(behindStandingFixture({ occluderAlpha: 128 }));
  say('BHS20_OPAQUE_LATER_OCCLUDER_REMOVES_REAR_PARTIAL_ALPHA_DOES_NOT',
    covered.pair?.setup?.standing.geometric_px === 0 && covered.pair.setup.standing.px === 0 &&
      partial.pair.setup?.standing.geometric_px === 4 && partial.pair.setup.standing.px === 4 &&
      partial.pair.setup.standing.samples.every(sample => Math.abs(sample.rear_weight - 127 / 255) <= Number.EPSILON), brief(covered, partial));
  const cross = measured(behindCrossFixture());
  say('BHS21_ROW_AND_COLUMN_CORRIDORS_COUNT_THE_CROSS_CENTRE_ONCE',
    counts(cross.pair?.setup?.standing, 1) && cross.pair.setup!.standing.samples.length === 1 &&
      cross.pair.setup!.standing.status === 'FAIL', brief(cross));
  const noRear = behindMotionFixture();
  noRear.setup = frame(noRear.setup.pieces.filter(piece => piece.slot !== 'rear'), 0);
  noRear.frames = noRear.frames.map(pose => frame(pose.pieces.filter(piece => piece.slot !== 'rear'), pose.index));
  const unavailable = [
    { label: 'behind', fixture: noRear, change: {} },
    { label: 'idle', fixture: shared, change: { idle: [] } },
    { label: 'setup', fixture: shared, change: { setup: null } },
    { label: 'stock-render', fixture: shared, change: { stock: null } },
    { label: 'pair-population', fixture: shared, change: { pairs: [] } },
  ] satisfies Array<{ label: string; fixture: BehindSeamFixture; change: Partial<BehindSeamsFramesInput> }>;
  for (const row of unavailable) {
    const read = measured(row.fixture, { threshold: 0 }, row.change);
    say(`BHS22_AUTHORED_THRESHOLD_MANDATORY_UNREAD_IS_A_NAMED_FAILURE[${row.label}]`,
      read.reading.status === 'FAIL' && read.reading.unmeasured.length > 0 &&
        read.problems.some(problem => problem.code === BEHIND_SEAM_UNMEASURED_CODE) &&
        read.lines.some(line => line.includes('HOLE')), brief(read));
  }
  const missingPair = measured(shared, { threshold: 0 }, { pairs: [{ pair: 'a|missing', a: 'a', b: 'missing', declared: ['synthetic missing slot'], unread: 'slot missing is absent' }] });
  say('BHS23_DECLARED_MISSING_SLOT_NAMES_THE_UNREAD_POPULATION',
    missingPair.reading.status === 'FAIL' && missingPair.reading.unmeasured.some(row => row.pair === 'a|missing') &&
      missingPair.problems.some(problem => problem.code === BEHIND_SEAM_UNMEASURED_CODE), brief(missingPair));
  // Undeclared orchestration does not call the declared-only frame instrument.
  const absent = behindSeamLines(null);
  const missingT = measured(moving, {});
  say('BHS24_ABSENT_DECLARATION_AND_ABSENT_AUTHORED_T_ARE_SKIP_HOLES',
    absent.some(line => line.includes('SKIP')) && absent.some(line => line.includes('HOLE')) &&
      missingT.reading.status === 'SKIP' && missingT.problems.length === 0 && missingT.lines.some(line => line.includes('SKIP')) &&
      missingT.lines.some(line => line.includes('HOLE')),
    JSON.stringify({ absent, missingT: summary(missingT.reading) }));
  const noSource = behindMotionFixture();
  noSource.pages = new Map(noSource.pages); noSource.pages.delete('rear');
  // Keep core's valid stock; remove the colour source only for the production reader.
  const sourceProblems: Problem[] = [];
  let sourceRefusal: unknown = null;
  let sourceStatus: string | undefined;
  try { sourceStatus = measureBehindSeamFrames(API, { ...inputOf(moving), pages: noSource.pages }, { threshold: 0 }, sourceProblems).status; }
  catch (error) { sourceRefusal = error; }
  say('BHS25_MISSING_REAR_SOURCE_CANNOT_BECOME_A_ZERO_PASS',
    sourceStatus === 'FAIL' && sourceProblems.some(problem => problem.code === BEHIND_SEAM_UNMEASURED_CODE) ||
      sourceRefusal instanceof Error && sourceRefusal.message.includes('rear'),
    JSON.stringify({ sourceStatus, problems: sourceProblems, refusal: String(sourceRefusal) }));
  say('BHS26_READER_KEEPS_PAIR_PROVENANCE_GRID_LIMITATIONS_AND_INPUT_BYTES',
    equal(opened.pair?.declared, ['synthetic explicit seam']) && opened.pair.frames.every(row => row.grid?.cell === 1) &&
      /curv|diagonal/i.test(opened.reading.limitations) && unchangedInput(moving) === before,
    JSON.stringify({ pair: opened.pair.pair, declared: opened.pair.declared,
      cells: opened.pair.frames.map(row => row.grid?.cell), limitations: opened.reading.limitations, unchanged: unchangedInput(moving) === before }));

  const movingTear = behindMotionFixture();
  movingTear.frames[1] = frame(movingTear.frames[1].pieces.map(piece =>
    piece.slot === 'rear' ? piece : shifted(piece, 5, 3)), 1);
  const shiftedStock = stockOf(movingTear), shiftedTear = measured(movingTear);
  say('BHS30_COMMON_TRANSLATION_PLUS_TEAR_KEEPS_ALL_TWELVE_TRANSPORTED_CELLS',
    shiftedStock[0].gapCovered.length === 1 && shiftedStock[0].gapCovered[0].cells.length === 12 &&
      shiftedStock[0].gapCovered[0].cells.every(cell => cell.y > 7) &&
      equal(shiftedTear.pair?.frames.map(row => row.motion_opened.px), [0, 12, 0]) &&
      shiftedTear.pair.motion_opened.max_px === 12 && shiftedTear.pair.motion_opened.status === 'FAIL',
    JSON.stringify({ stock: shiftedStock[0].gapCovered.map(hit => ({ index: hit.index, cells: hit.cells.length })),
      detector: summary(shiftedTear.reading) }));

  const unavailableProblems: Problem[] = [];
  let rendererStatus: string | undefined, rendererRefusal: unknown = null;
  try {
    rendererStatus = measureBehindSeamFrames({ ...API, renderFrame: () => { throw new Error('synthetic renderer unavailable'); } },
      inputOf(moving), { threshold: 0 }, unavailableProblems).status;
  } catch (error) { rendererRefusal = error; }
  say('BHS31_UNAVAILABLE_OFFICIAL_RENDER_NEVER_RETURNS_ZERO_PASS',
    rendererStatus === 'FAIL' && unavailableProblems.some(problem => problem.code === BEHIND_SEAM_UNMEASURED_CODE) ||
      rendererRefusal instanceof Error && rendererRefusal.message.includes('synthetic renderer unavailable'),
    JSON.stringify({ status: rendererStatus, problems: unavailableProblems.map(problem => problem.code), refusal: String(rendererRefusal) }));

  const mixture = behindStandingFixture({ stackedRear: true });
  const topRear = mixture.pages.get('rear')!;
  for (let y = 0; y < topRear.height; y++) for (let x = 0; x < topRear.width; x++) topRear.set(x, y, [...REAR, 128]);
  const mixed = measured(mixture);
  // Opaque deep colour weighted 127/255 plus the nearer colour weighted 128/255.
  const expectedRgb: RGB = [144, 160, 176].map((channel, i) => (channel * 127 + REAR[i] * 128) / 255) as RGB;
  say('BHS32_STACKED_PARTIAL_ALPHA_REAR_USES_SURVIVING_SET_MIXTURE',
    counts(mixed.pair?.setup?.standing, 4) && mixed.pair.setup!.standing.samples.every(sample =>
      sample.rear_rgb.every((channel, i) => Math.abs(channel - expectedRgb[i]) <= 8 * Number.EPSILON * 255) &&
      Math.abs(sample.rear_weight - 1) <= Number.EPSILON &&
      sample.contributors.some(contributor => contributor.slot === 'deep' && Math.abs(contributor.weight - 127 / 255) <= Number.EPSILON) &&
      sample.contributors.some(contributor => contributor.slot === 'rear' && contributor.weight === 128 / 255)),
    brief(mixed));

  const ignoredOverride = measured(shared, { threshold: 0, pairs: [{ part: 'a', neighbour: 'unselected', threshold: 10 }] });
  say('BHS33_PAIR_OVERRIDE_CANNOT_SILENTLY_CREATE_OR_IGNORE_A_SELECTED_PAIR',
    ignoredOverride.reading.status === 'FAIL' && ignoredOverride.problems.length > 0,
    brief(ignoredOverride));

  const fragmented = behindStandingFixture();
  // One rear slot with two disjoint fragments; both fragments together cover the line.
  const fragments = [rectangle('rear', -1, -1, 12, 3), rectangle('rear', -1, 2, 12, 3)];
  fragmented.pages.set('rear', plate(12, 3, REAR));
  fragmented.setup = { ...fragmented.setup, pieces: [...fragments, ...fragmented.setup.pieces.filter(piece => piece.slot !== 'rear')] };
  fragmented.frames = fragmented.frames.map(pose => ({ ...pose, pieces: [...fragments, ...pose.pieces.filter(piece => piece.slot !== 'rear')] }));
  const fragmentsRead = measured(fragmented);
  say('BHS34_ALL_FRAGMENTS_OF_ONE_REAR_SLOT_CONTRIBUTE_WITHOUT_DUPLICATE_SLOT_NAMES',
    equal(fragmentsRead.pair?.setup?.behind_slots, ['rear']) && counts(fragmentsRead.pair.setup?.standing, 4) &&
      fragmentsRead.pair.setup!.standing.status === 'FAIL', brief(fragmentsRead));

  const missingAttachments = inputOf(shared);
  missingAttachments.idle = missingAttachments.idle.map(pose => ({ ...pose, attachments: undefined }));
  const attribution = measured(shared, { threshold: 0 }, missingAttachments);
  say('BHS35_UNREAD_ATTACHMENT_PROVENANCE_IS_NOT_A_MEASURED_ZERO',
    attribution.reading.status === 'FAIL' && attribution.reading.unmeasured.length > 0 &&
      attribution.problems.some(problem => problem.code === BEHIND_SEAM_UNMEASURED_CODE), brief(attribution));

  const occludedMotion = behindMotionFixture();
  const occluder = rectangle('occluder', -8, -8, 24, 24);
  occludedMotion.pages.set('occluder', plate(24, 24, [96, 112, 128]));
  occludedMotion.setup = frame([...occludedMotion.setup.pieces, occluder], 0);
  occludedMotion.frames = occludedMotion.frames.map(pose => frame([...pose.pieces, occluder], pose.index));
  const occluded = measured(occludedMotion);
  say('BHS36_LATER_OPAQUE_OCCLUDER_SUPPRESSES_MOTION_REAR_ATTRIBUTION',
    stockOf(occludedMotion)[0].gapCovered[0].cells.length === 12 && occluded.pair.motion_opened.max_px === 0 &&
      occluded.pair.motion_opened.status === 'PASS' && occluded.pair.frames.every(frame => frame.motion_opened.geometric_px === 0), brief(occluded));

  const standingAllowed = measured(behindStandingFixture(), { threshold: 0, allowance: 3,
    pairs: [{ part: 'a', neighbour: 'b', allowance: 4 }] });
  const standingUnallowed = measured(behindStandingFixture(), { threshold: 0, allowance: 3,
    pairs: [{ part: 'a', neighbour: 'b', allowance: 3 }] });
  say('BHS37_PAIR_ALLOWANCE_PASSES_STANDING_WITHOUT_CERTIFYING_UNREAD_MOTION',
    standingAllowed.pair?.setup?.standing.status === 'PASS' && standingAllowed.pair.setup.standing.px === 4 &&
      standingAllowed.pair.allowance === 4 && standingAllowed.pair.standing.status === 'SKIP' &&
      standingAllowed.pair.standing.reason === IDLE_STANDING_NO_ORACLE_REASON &&
      standingAllowed.pair.motion_opened.status === 'SKIP' &&
      standingAllowed.reading.status === 'FAIL' &&
      !standingAllowed.problems.some(problem => problem.code === BEHIND_SEAM_CODE) &&
      standingAllowed.problems.some(problem => problem.code === BEHIND_SEAM_UNMEASURED_CODE) &&
      standingUnallowed.pair?.setup?.standing.status === 'FAIL' &&
      standingUnallowed.problems.some(problem => problem.code === BEHIND_SEAM_CODE), brief(standingAllowed, standingUnallowed));

  const distinctSetup = behindStandingFixture();
  // Idle frame zero is widened, but setup keeps the original one-cell line.
  distinctSetup.frames[0] = frame(distinctSetup.frames[0].pieces.map(piece => piece.slot === 'b' ? shifted(piece, 1, 0) : piece), 0);
  const separate = measured(distinctSetup);
  const plantedFrameZeroSetup = measured({ ...distinctSetup, setup: distinctSetup.frames[0] });
  say('BHS38_AUTHORED_SETUP_IS_NOT_REPLACED_BY_IDLE_FRAME_ZERO',
    counts(separate.pair?.setup?.standing, 4) && counts(plantedFrameZeroSetup.pair?.setup?.standing, 8) &&
      separate.pair.frames[0].standing.status === 'SKIP' &&
      separate.pair.frames[0].standing.reason === IDLE_STANDING_NO_ORACLE_REASON, brief(separate, plantedFrameZeroSetup));

  const incomplete = stockOf(shared);
  incomplete[0] = { ...incomplete[0], drawn: 2, banded: 2 };
  const missingFrame = measured(shared, { threshold: 0 }, { stock: incomplete });
  say('BHS39_STOCK_MISSING_A_SAMPLED_FRAME_CANNOT_CERTIFY_MOTION',
    missingFrame.reading.status === 'FAIL' && missingFrame.pair.motion_opened.status === 'SKIP' &&
      missingFrame.reading.unmeasured.length > 0 && missingFrame.problems.some(problem => problem.code === BEHIND_SEAM_UNMEASURED_CODE), brief(missingFrame));
  say('BHS43_RENDERED_LINES_NAME_THE_PAIR_AND_BOTH_INDEPENDENT_HALVES',
    opened.lines.some(line => line.includes(BEHIND_SEAM_LINE) && line.includes('FAIL')) &&
      opened.lines.some(line => line.includes('a|b')) &&
      opened.lines.some(line => /motion[_ -]opened/i.test(line)) && opened.lines.some(line => /standing/i.test(line)),
    JSON.stringify({ line_count: opened.lines.length, has_pair: opened.lines.some(line => line.includes('a|b')),
      has_motion: opened.lines.some(line => /motion[_ -]opened/i.test(line)), has_standing: opened.lines.some(line => /standing/i.test(line)) }));

  const ambiguousMixed = behindAmbiguousFixture(3, 'left', true);
  const localised = measured(ambiguousMixed, { threshold: 40 });
  const mixedSetup = localised.pair.setup!;
  say('BHS44_MIXED_UNREAD_CORRIDOR_RETAINS_MEASURED_FAILURE',
    mixedSetup.standing.status === 'FAIL' && mixedSetup.standing.px === 3 &&
      mixedSetup.standing.geometric_px === 3 && mixedSetup.standing.raw_px === 3 && mixedSetup.standing.samples.length === 3 &&
      mixedSetup.standing.unread_cells === 1 && mixedSetup.standing.unread_corridors?.length === 1 &&
      localised.pair.standing.status === 'SKIP' && localised.pair.standing.reason === IDLE_STANDING_MOTION_READ_REASON &&
      localised.pair.standing.max_px === 0 &&
      localised.pair.frames.every(row => row.motion_opened.status === 'PASS' && row.standing.status === 'SKIP' && row.standing.reason === IDLE_STANDING_MOTION_READ_REASON) &&
      localised.pair.sampled_frames === 3 && localised.pair.read_frames === 3 && localised.pair.unmeasured_frames === 0 &&
      localised.reading.status === 'FAIL' &&
      localised.problems.some(problem => problem.code === BEHIND_SEAM_CODE && problem.object === 'pair "a|b" setup standing' && problem.detail.includes('setup (3 cells)')) &&
      localised.problems.some(problem => problem.code === BEHIND_SEAM_UNMEASURED_CODE && problem.object === 'a|b (setup)') &&
      localised.reading.unmeasured.some(row => row.frame === 'setup' && row.reason.includes('ambiguous half-alpha owners')),
    JSON.stringify({ measured: summary(localised.reading), problems: localised.problems,
      unread: localised.pair.setup!.standing.unread_corridors,
      read_frames: localised.pair.read_frames, unmeasured_frames: localised.pair.unmeasured_frames }));

  const mixedCorridor = localised.pair.setup!.standing.unread_corridors?.[0];
  // Native unit grid is padded one cell: x starts at -1 and top y is 5.
  say('BHS45_UNREAD_CORRIDOR_NAMES_ENDPOINT_GRID_WORLD_OWNERS_AND_CELL_CENTRES',
    mixedCorridor?.axis === 'horizontal' && mixedCorridor.cell_count === 1 &&
      equal(mixedCorridor.endpoints, [[4, 1, 3.5, 3.5, 3], [6, 1, 5.5, 3.5, 2]]) &&
      equal(mixedCorridor.cells, [[4.5, 3.5]]) &&
      CHECK_ROW_FAMILY in mixedCorridor && mixedCorridor[CHECK_ROW_FAMILY] === 'BEHIND_PART_SEAMS.unread_corridors' &&
      'row_scope' in mixedCorridor && mixedCorridor.row_scope === 'pair' &&
      'row_kind' in mixedCorridor && mixedCorridor.row_kind === 'evidence' &&
      'row_subjects' in mixedCorridor && equal(mixedCorridor.row_subjects, ['a', 'b']) &&
      equal(localised.reading, measured(ambiguousMixed, { threshold: 40 }).reading),
    JSON.stringify({ corridor: mixedCorridor, grid: localised.pair.setup!.grid }));

  for (const owner of [0, 3] as const) for (const side of ['left', 'right'] as const) {
    const onlyUnread = measured(behindAmbiguousFixture(owner, side), { threshold: 40 });
    const expectedOwners = side === 'left' ? [owner, 2] : [1, owner];
    const row = onlyUnread.pair.setup!;
    const setupSkipLines = onlyUnread.lines.filter(line => line.includes('pair "a|b" setup SKIP') && line.includes('unread corridors are not zero'));
    say(`BHS46_ONLY_AMBIGUOUS_OWNER_IS_UNREAD_WITHOUT_INFERENCE[${owner},${side}]`,
      row.standing.status === 'SKIP' && row.standing.px === 0 && row.standing.samples.length === 0 &&
        row.standing.unread_cells === 4 && row.standing.unread_corridors?.length === 4 &&
        row.standing.unread_corridors.every(corridor => corridor.axis === 'horizontal' && corridor.cell_count === 1 &&
          equal(corridor.endpoints.map(endpoint => endpoint[4]), expectedOwners)) &&
        equal(row.standing.unread_corridors.map(corridor => corridor.cells), [[[4.5, 3.5]], [[4.5, 2.5]], [[4.5, 1.5]], [[4.5, 0.5]]]) &&
        onlyUnread.pair.standing.status === 'SKIP' &&
        onlyUnread.reading.status === 'FAIL' && onlyUnread.problems.some(problem => problem.code === BEHIND_SEAM_UNMEASURED_CODE && problem.object === 'a|b (setup)') &&
        !onlyUnread.problems.some(problem => problem.code === BEHIND_SEAM_CODE) &&
        setupSkipLines.length === 1 &&
        setupSkipLines[0] === `${BEHIND_SEAM_LINE}: pair "a|b" setup SKIP — HOLE: ${ambiguousFixtureReason(owner, side === 'left' ? 3.5 : 5.5, 4)}`,
      JSON.stringify({ owner, side, reading: summary(onlyUnread.reading), unread: onlyUnread.pair.setup!.standing.unread_corridors, setupSkipLines }));
  }

  const withinBarMixed = measured(ambiguousMixed, { threshold: 40, allowance: 3 });
  const fullyUnread = measured(behindAmbiguousFixture(3, 'left', false), { threshold: 40 });
  const unmeasuredSetupLine = (line: string): boolean => line.includes('pair "a|b" setup ') && line.includes('HOLE:');
  const setupLine = (line: string): boolean => line.includes('pair "a|b" setup ');
  const mixedLogVerdict = (failLines: readonly string[], allowedLines: readonly string[], unreadLines: readonly string[]): boolean => {
    const failFrames = failLines.filter(unmeasuredSetupLine);
    const allowedFrames = allowedLines.filter(unmeasuredSetupLine);
    const unreadFrames = unreadLines.filter(unmeasuredSetupLine);
    return failFrames.length === 1 && allowedFrames.length === 1 && unreadFrames.length === 1 &&
      !failFrames[0].includes('SKIP') &&
      failFrames[0] === `${BEHIND_SEAM_LINE}: pair "a|b" setup standing FAIL, 3 cells — unread corridors: 1 (cells 1); HOLE: ${ambiguousFixtureReason(3, 3.5, 1)}` &&
      !allowedFrames[0].includes('SKIP') &&
      allowedFrames[0] === `${BEHIND_SEAM_LINE}: pair "a|b" setup standing 3 cells — unread corridors: 1 (cells 1); HOLE: ${ambiguousFixtureReason(3, 3.5, 1)}` &&
      failLines.filter(setupLine).every(line => !line.includes('SKIP') && line.includes('3 cells')) &&
      allowedLines.filter(setupLine).every(line => !line.includes('SKIP') && line.includes('3 cells')) &&
      unreadFrames[0] === `${BEHIND_SEAM_LINE}: pair "a|b" setup SKIP — HOLE: ${ambiguousFixtureReason(3, 3.5, 4)}`;
  };
  const oldTextMutant = localised.reading.unmeasured.map(u =>
    `${BEHIND_SEAM_LINE}: ${u.pair === null ? 'rig' : `pair "${u.pair}"`} ${u.frame} SKIP — ${u.reason}`);
  const fixtureReadings = [closed, opened, touching, cross, localised, withinBarMixed, fullyUnread];
  const jsonBefore = fixtureReadings.map(result => JSON.stringify(result.reading));
  const jsonAfter = fixtureReadings.map(result => {
    behindSeamLines(result.reading);
    return JSON.stringify(result.reading);
  });
  say('BHS50_MIXED_FRAME_LOG_LINE_REPORTS_COUNTED_STATUS_AND_UNREAD_CORRIDOR_CLAUSE',
    mixedLogVerdict(localised.lines, withinBarMixed.lines, fullyUnread.lines) &&
      !mixedLogVerdict(oldTextMutant, withinBarMixed.lines, fullyUnread.lines) &&
      !mixedLogVerdict(localised.lines, oldTextMutant, fullyUnread.lines) &&
      equal(jsonBefore, jsonAfter),
    JSON.stringify({ failSetup: localised.lines.find(unmeasuredSetupLine),
      allowedSetup: withinBarMixed.lines.find(unmeasuredSetupLine),
      unreadSetup: fullyUnread.lines.find(unmeasuredSetupLine),
      mutantRejected: !mixedLogVerdict(oldTextMutant, withinBarMixed.lines, fullyUnread.lines),
      jsonUnchanged: equal(jsonBefore, jsonAfter) }));

  const crossUnread = behindCrossFixture();
  crossUnread.pages.get('b')!.set(1, 2, [...FRONT, 255]);
  crossUnread.pages.get('b')!.set(2, 1, [...FRONT, 255]);
  const unreadCross = measured(crossUnread, { threshold: 40 });
  const crossRow = unreadCross.pair.setup!;
  say('BHS47_CROSS_AXIS_UNREAD_CELL_UNION_COUNTS_CENTRE_ONCE',
    crossRow.standing.status === 'SKIP' &&
      crossRow.standing.px === 0 && crossRow.standing.unread_cells === 1 && crossRow.standing.unread_corridors?.length === 2 &&
      equal(crossRow.standing.unread_corridors.map(corridor => [corridor.axis, corridor.cell_count, corridor.cells]),
        [['horizontal', 1, [[2.5, 2.5]]], ['vertical', 1, [[2.5, 2.5]]]]) &&
      equal(crossRow.standing.unread_corridors.map(corridor => corridor.endpoints),
        [[[2, 3, 1.5, 2.5, 3], [4, 3, 3.5, 2.5, 2]], [[3, 2, 2.5, 3.5, 3], [3, 4, 2.5, 1.5, 2]]]) &&
      unreadCross.reading.status === 'FAIL' && unreadCross.problems.some(problem => problem.code === BEHIND_SEAM_UNMEASURED_CODE && problem.object === 'a|b (setup)'),
    JSON.stringify({ unread: unreadCross.pair.setup!.standing.unread_corridors,
      distinct: unreadCross.pair.setup!.standing.unread_cells, status: unreadCross.reading.status }));

  say('BHS48_UNAMBIGUOUS_OFFICIAL_OUTPUTS_OMIT_UNREAD_EXTENSION_FIELDS',
    [closed, opened, touching, cross].every(result =>
      [result.pair.setup!, ...result.pair.frames].every(row => [row.standing, row.motion_opened].every(count =>
        !Object.hasOwn(count, 'unread_cells') && !Object.hasOwn(count, 'unread_corridors'))) &&
      !JSON.stringify(result.reading).includes('"unread_cells"') && !JSON.stringify(result.reading).includes('"unread_corridors"')),
    'Official shared-translation, moving-opening, touching and cross fixtures omit both optional fields in setup and idle JSON.');

  const underflowFixture = behindStandingFixture();
  // (1 - 254/255)^140 underflows float64 while symbolic rear survival stays positive.
  underflowFixture.pages.set('veil', plate(12, 6, FRONT, 254));
  const veils = Array.from({ length: 140 }, (_, i) => ({ ...rectangle(`veil-${i}`, -1, -1, 12, 6), page: 'veil' }));
  underflowFixture.setup = frame([...underflowFixture.setup.pieces, ...veils], 0);
  underflowFixture.frames = underflowFixture.frames.map(pose => frame([...pose.pieces, ...veils], pose.index));
  const numericUnread = measured(underflowFixture, { threshold: 40 });
  const underflowSetup = numericUnread.pair.setup!;
  say('BHS49_NUMERIC_REAR_UNDERFLOW_REMAINS_UNMEASURED_WITHOUT_ENDPOINT_AMBIGUITY',
    underflowSetup.standing.status === 'SKIP' && underflowSetup.standing.px === 0 &&
      !Object.hasOwn(underflowSetup.standing, 'unread_cells') && !Object.hasOwn(underflowSetup.standing, 'unread_corridors') &&
      numericUnread.pair.read_frames === 0 && numericUnread.pair.unmeasured_frames === 3 &&
      numericUnread.reading.status === 'FAIL' && numericUnread.problems.some(problem => problem.code === BEHIND_SEAM_UNMEASURED_CODE &&
        problem.object === 'a|b (setup)' && problem.detail.includes('underflowed its numeric colour weight')),
    brief(numericUnread));
}
