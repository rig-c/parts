import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Plate, type RGBA } from '@rig-c/core/plate';
import { pageFor, projector, rasterisePiece, renderFrame, type AttachmentRest, type Frame, type Piece } from '@rig-c/core/render-shared';
import { seamGridOf, seamsOf, setupCellReader, type SeamFrame, type SeamGrid, type SeamPair } from '@rig-c/core/seam';
import {
  measureBehindSeamFrames,
  behindSeamLines,
  type BehindSeams,
  type BehindSeamsFramesInput,
  type BehindSeamsStockPair,
  type BehindSeamsCount,
  type BehindSeamsMeasured,
  type BehindSeamsFrame,
} from '../src/behindseams.ts';
import { type Problem } from '../src/errors.ts';
import { CHECK_PARTS, writeCheckRig } from '../fixtures/checkrig.ts';
import { cropToSpineY } from '../src/coords.ts';
import { readParts, serializeParts } from '../src/parts.ts';
import { writePng } from '../src/raster/png.ts';
import { newRaster } from '../src/raster/types.ts';

export type Say = (name: string, ok: boolean, detail: string) => void;
export type RGB = [number, number, number];
export const FRONT: RGB = [24, 48, 72];
export const REAR: RGB = [224, 232, 240];

/** Explicit poses, not an animation implementation or a substitute renderer. */
export interface BehindSeamFixture {
  pair: SeamPair;
  pages: Map<string, Plate>;
  rest: AttachmentRest[];
  setup: SeamFrame;
  frames: SeamFrame[];
  recomposite?: SeamFrame | null;
}

export function rectangle(slot: string, x: number, y: number, width: number, height: number): Piece {
  return { kind: 'region', slot, page: slot, tint: [1, 1, 1, 1],
    world: [x, y, x, y + height, x + width, y + height, x + width, y],
    uvs: [0, 1, 0, 0, 1, 0, 1, 1] };
}

export function plate(width: number, height: number, rgb: RGB, alpha = 255): Plate {
  const page = new Plate(width, height);
  page.rect(0, 0, width, height, [...rgb, alpha]);
  return page;
}

export function shifted(piece: Piece, x: number, y: number): Piece {
  return { ...piece, world: piece.world.map((value, index) => value + (index % 2 === 0 ? x : y)) };
}

export function frame(pieces: readonly Piece[], index: number): SeamFrame {
  return { index, time: index / 12, pieces: [...pieces], attachments: pieces.map(piece => ({
    slot: piece.slot, attachment: piece.slot, vertices: [...piece.world], color: piece.tint,
  })) };
}

export function fixture(pages: Map<string, Plate>, setup: Piece[], poses: Piece[][]): BehindSeamFixture {
  return { pair: { a: 'a', b: 'b' }, pages,
    rest: setup.map((piece): AttachmentRest => ({ slot: piece.slot, attachment: piece.slot, kind: 'region',
      vertices: [...piece.world], triangles: [0, 1, 2, 2, 3, 0] })),
    setup: frame(setup, 0), frames: poses.map(frame) };
}

/** Width six, setup overlap one, peak separation two: 6 * 2 = 12 cells. */
export function behindMotionFixture(sharedTranslation = false): BehindSeamFixture {
  const rear = rectangle('rear', -8, -8, 24, 24);
  const a = rectangle('a', 0, 3, 6, 4), b = rectangle('b', 0, 0, 6, 4);
  const pages = new Map([['rear', plate(24, 24, REAR)], ['a', plate(6, 4, FRONT)], ['b', plate(6, 4, FRONT)]]);
  const peak = sharedTranslation ? [rear, shifted(a, 5, 3), shifted(b, 5, 3)] : [rear, shifted(a, 0, 3), b];
  return fixture(pages, [rear, a, b], [[rear, a, b], peak, [rear, a, b]]);
}

export interface StandingFixtureOptions {
  gap?: number;
  a?: RGB;
  b?: RGB;
  rear?: RGB;
  /** Two touching edge texels below half alpha; callback RGB remains straight. */
  edgeAlpha?: number;
  stackedRear?: boolean;
  occluderAlpha?: number;
  /** Peak moves b by one extra cell; trough returns to the standing setup gap. */
  widen?: boolean;
}

/** Four rows: a one/two-cell vertical line contains 4/8 distinct cells. */
export function behindStandingFixture(options: StandingFixtureOptions = {}): BehindSeamFixture {
  const gap = options.gap ?? 1;
  const a = rectangle('a', 0, 0, 4, 4), b = rectangle('b', 4 + gap, 0, 4, 4);
  const rear = rectangle('rear', -1, -1, 12, 6);
  const pages = new Map([['rear', plate(12, 6, options.rear ?? REAR)],
    ['a', plate(4, 4, options.a ?? FRONT)], ['b', plate(4, 4, options.b ?? FRONT)]]);
  if (options.edgeAlpha !== undefined) {
    for (let y = 0; y < 4; y++) {
      pages.get('a')!.set(3, y, [...(options.a ?? FRONT), options.edgeAlpha]);
      pages.get('b')!.set(0, y, [...(options.b ?? FRONT), options.edgeAlpha]);
    }
  }
  const behind = [rear];
  if (options.stackedRear) {
    behind.unshift(rectangle('deep', -1, -1, 12, 6));
    pages.set('deep', plate(12, 6, [144, 160, 176]));
  }
  const later: Piece[] = [];
  if (options.occluderAlpha !== undefined) {
    later.push(rectangle('occluder', -1, -1, 12, 6));
    pages.set('occluder', plate(12, 6, [96, 112, 128], options.occluderAlpha));
  }
  const setup = [...behind, a, b, ...later];
  return fixture(pages, setup, [setup,
    [...behind, a, options.widen ? shifted(b, 1, 0) : b, ...later], setup]);
}

/** Same cells are bracketed on rows AND columns: the cross centre counts once. */
export function behindCrossFixture(): BehindSeamFixture {
  const base = behindStandingFixture();
  const a = rectangle('a', 0, 0, 5, 5), b = rectangle('b', 0, 0, 5, 5);
  const pa = new Plate(5, 5), pb = new Plate(5, 5);
  // Centre (2.5,2.5) has A immediately left/above and B right/below.
  pa.set(1, 2, [...FRONT, 255]); pa.set(2, 1, [...FRONT, 255]);
  pb.set(3, 2, [...FRONT, 255]); pb.set(2, 3, [...FRONT, 255]);
  base.pages.set('a', pa); base.pages.set('b', pb);
  const setup = [base.setup.pieces[0], a, b];
  return fixture(base.pages, setup, [setup, setup, setup]);
}

/** Four one-cell row gaps. An owner-0/3 endpoint makes one or all rows unread. */
export function behindAmbiguousFixture(owner: 0 | 3, side: 'left' | 'right', mixed = false): BehindSeamFixture {
  const rear = rectangle('rear', -1, -1, 12, 6);
  const a = rectangle('a', 0, 0, 9, 4), b = rectangle('b', 0, 0, 9, 4);
  const pa = new Plate(9, 4), pb = new Plate(9, 4);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) pa.set(x, y, [...FRONT, 255]);
    for (let x = 5; x < 9; x++) pb.set(x, y, [...FRONT, 255]);
    if (!mixed || y === 0) {
      // Two 96/255 alphas composite above half, although neither alone reaches it.
      const alpha = owner === 0 ? 96 : 255, x = side === 'left' ? 3 : 5;
      pa.set(x, y, [...FRONT, alpha]); pb.set(x, y, [...FRONT, alpha]);
    }
  }
  const setup = [rear, a, b];
  return fixture(new Map([['rear', plate(12, 6, REAR)], ['a', pa], ['b', pb]]), setup, [setup, setup, setup]);
}

/** By hand from {@link behindAmbiguousFixture} (issue #1405): one one-cell row corridor per
 * ambiguous row, each with one ambiguous endpoint cell at world x 3.5 (left) or 5.5 (right);
 * the top row (world y 3.5) is first in scan order; alpha is 96 (owner 0) or 255 (owner 3). */
export function ambiguousFixtureReason(owner: 0 | 3, x: number, rows: number): string {
  const alpha = owner === 0 ? 96 : 255;
  return `standing endpoints include ambiguous half-alpha owners: ${rows} unread corridor(s), ${rows} cell(s); ` +
    `${owner === 0 ? 'neither "a" nor "b" reaches' : 'both "a" and "b" reach'} 128/255 at ${rows} endpoint cell(s), ` +
    `first at world (${x}, 3.5) ("a" ${alpha}/255, "b" ${alpha}/255); each endpoint requires exactly one member at 128/255 or more; unread corridors are not zero`;
}

/** Change actual frame order: rear, then intervening, then in front of both. */
export function behindOrderFixture(): BehindSeamFixture {
  const out = behindStandingFixture();
  const [rear, a, b] = out.setup.pieces;
  out.frames = [[rear, a, b], [a, rear, b], [a, b, rear]].map(frame);
  return out;
}

/** No endpoint support: b is above a, with neither common rows nor columns. */
export function behindNoSupportFixture(): BehindSeamFixture {
  const out = behindStandingFixture();
  const [rear, a, b] = out.setup.pieces;
  const setup = [rear, a, shifted(b, 0, 6)];
  return fixture(out.pages, setup, [setup, setup, setup]);
}

/** Each slot's real callbacks, on the grid core derived; no bilinear copy. */
export function behindFixtureSamples(input: BehindSeamFixture, pose: SeamFrame, grid: SeamGrid): Map<string, Map<string, RGBA>> {
  const out = new Map<string, Map<string, RGBA>>();
  const project = projector(grid.viewport);
  for (const piece of pose.pieces) {
    const samples = out.get(piece.slot) ?? new Map<string, RGBA>();
    out.set(piece.slot, samples);
    rasterisePiece(pageFor(input.pages, piece), piece, project, grid.viewport,
      (x, y, r, g, b, alpha) => samples.set(`${x},${y}`, [r, g, b, alpha]));
  }
  return out;
}

export function behindFixtureGrid(input: BehindSeamFixture, pose: SeamFrame): SeamGrid {
  const grid = seamGridOf(input.pair, input.rest, pose, input.pages);
  if (grid === null) throw new Error('synthetic named pair must have an official seam grid');
  return grid;
}

/** Substrate controls run beside the detector controls, never as their substitute. */
export function runBehindSeamFixtureChecks(say: Say): void {
  const moving = behindMotionFixture(), shared = behindMotionFixture(true);
  const raw = (input: BehindSeamFixture) => seamsOf([input.pair], input.rest, input.frames, input.pages, {},
    { cells: setupCellReader(() => input.setup.pieces, input.pages) })[0];
  const opened = raw(moving), translated = raw(shared);
  say('BHS01_OFFICIAL_GAP_COVERED_IS_THE_HAND_COUNTED_RECTANGLE',
    opened.gapCovered?.worst?.px === 12 && opened.gapOpen?.frames.length === 0 &&
      opened.gapCovered.frames.length === 1 && opened.gapCovered.frames[0].index === 1 &&
      opened.gapCovered.frames[0].cells?.length === 12,
    JSON.stringify({ gapCovered: opened.gapCovered, gapOpen: opened.gapOpen }));
  say('BHS02_SHARED_TRANSLATION_HAS_NO_TRANSPORTED_OPENING',
    translated.gapCovered?.frames.length === 0 && translated.gapOpen?.frames.length === 0,
    JSON.stringify({ gapCovered: translated.gapCovered, gapOpen: translated.gapOpen }));
  for (const gap of [1, 2]) {
    const input = behindStandingFixture({ gap });
    const grid = behindFixtureGrid(input, input.setup);
    const full = renderFrame(asFrame(input.setup), input.pages, grid.viewport, [0, 0, 0, 0]);
    const hidden = renderFrame({ ...asFrame(input.setup), pieces: input.setup.pieces.filter(piece => piece.slot !== 'rear') }, input.pages, grid.viewport, [0, 0, 0, 0]);
    const exposed: number[] = [];
    for (let y = 0; y < grid.viewport.height; y++) for (let x = 0; x < grid.viewport.width; x++) {
      const wx = grid.viewport.minX + (x + 0.5) * grid.cell;
      const wy = grid.viewport.maxY - (y + 0.5) * grid.cell;
      // The analytic rectangle only; core pads the grid with exterior cells.
      if (wx > 4 && wx < 4 + gap && wy > 0 && wy < 4 &&
          full.get(x, y)[3] > 0 && hidden.get(x, y)[3] === 0) exposed.push(y * grid.viewport.width + x);
    }
    say(`BHS03_STANDING_FIXTURE_HAS_EXACTLY_FOUR_TIMES_GAP_OFFICIAL_CELLS[${gap}]`,
      grid.cell === 1 && exposed.length === 4 * gap && raw(input).banded === 0,
      JSON.stringify({ gap, cell: grid.cell, exposed: exposed.length, banded: raw(input).banded }));
  }
  for (const alpha of [1, 32, 64, 127]) {
    const input = behindStandingFixture({ gap: 0, rear: FRONT, edgeAlpha: alpha });
    const grid = behindFixtureGrid(input, input.setup);
    const samples = [...behindFixtureSamples(input, input.setup, grid).get('a')!.values()];
    const edge = samples.filter(rgba => rgba[3] === alpha);
    say(`BHS04_OFFICIAL_PARTIAL_ALPHA_CALLBACK_RGB_IS_STRAIGHT[${alpha}]`,
      edge.length === 4 && edge.every(rgba => rgba.slice(0, 3).every((channel, i) => channel === FRONT[i])),
      JSON.stringify({ alpha, edge }));
  }
}

export const API = { pageFor, projector, rasterisePiece, renderFrame };
export const asFrame = (pose: SeamFrame): Frame => ({ ...pose, pieces: [...pose.pieces], attachments: [...pose.attachments] });

/** Actual stock transport and attribution; no fabricated gapCovered records. */
export function stockOf(input: BehindSeamFixture): BehindSeamsStockPair[] {
  const read = seamsOf([input.pair], input.rest, input.frames, input.pages, {},
    { cells: setupCellReader(() => input.setup.pieces, input.pages) })[0];
  return [{ pair: 'a|b', frames: input.frames.length, drawn: read.drawn, banded: read.banded,
    gapCovered: read.gapCovered.frames.map(hit => ({ index: hit.index, time: hit.time, cell: hit.cell, cells: hit.cells ?? [] })) }];
}

/** Closed-gap recomposite over the fixture canvas: any rear colour exposed in a planted setup gap differs from FRONT. */
const CLOSED_RECOMPOSITE_PAGE = 'fixture:closed-recomposite';
const CLOSED_RECOMPOSITE_FRAME: Frame = asFrame(frame([{ ...rectangle('recomposite', -8, -8, 64, 32), page: CLOSED_RECOMPOSITE_PAGE }], 0));

export function inputOf(input: BehindSeamFixture): BehindSeamsFramesInput {
  const recomposite = input.recomposite === undefined ? CLOSED_RECOMPOSITE_FRAME : input.recomposite === null ? null : asFrame(input.recomposite);
  const pages = input.recomposite === undefined ? new Map([...input.pages, [CLOSED_RECOMPOSITE_PAGE, plate(64, 32, FRONT)]]) : input.pages;
  return { pairs: [{ pair: 'a|b', a: 'a', b: 'b', declared: ['synthetic explicit seam'] }],
    setup: asFrame(input.setup), idle: input.frames.map(asFrame), rest: input.rest,
    pages, stock: stockOf(input), fps: 12, recomposite };
}

export function measured(input: BehindSeamFixture, declaration: BehindSeams = { threshold: 0 },
  change: Partial<BehindSeamsFramesInput> = {}) {
  const problems: Problem[] = [];
  const reading = measureBehindSeamFrames(API, { ...inputOf(input), ...change }, declaration, problems);
  return { reading, problems, pair: reading.pairs[0], lines: behindSeamLines(reading) };
}

export const equal = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);
export const counts = (count: BehindSeamsCount | undefined, expected: number): boolean => count !== undefined && count.px === expected;
export const unchangedInput = (input: BehindSeamFixture): string => JSON.stringify({ setup: input.setup, frames: input.frames,
  rest: input.rest, pages: [...input.pages].map(([name, page]) => [name, page.width, page.height, [...page.data]]) });

/** Evidence stays bounded: never stringify every raster sample or row metadata. */
export function summary(reading: BehindSeamsMeasured) {
  const count = (value: BehindSeamsCount) => ({ status: value.status, support: value.boundary_cells,
    geometric: value.geometric_px, raw: value.raw_px, px: value.px, spatial: value.max_spatial_run_cells,
    sample_count: value.samples.length, first: value.samples[0] === undefined ? null : {
      rgb: value.samples[0].rear_rgb, weight: value.samples[0].rear_weight, distances: value.samples[0].distances,
    } });
  const frame = (value: BehindSeamsFrame) => ({ index: value.index, behind: value.behind_slots,
    motion: count(value.motion_opened), standing: count(value.standing) });
  return { status: reading.status, fps: reading.fps, pairs: reading.pairs.map(pair => ({ pair: pair.pair,
    threshold: pair.threshold, allowance: pair.allowance, setup: pair.setup === null ? null : frame(pair.setup),
    frames: pair.frames.map(frame), motion: { status: pair.motion_opened.status, max: pair.motion_opened.max_px,
      hits: pair.motion_opened.hit_frames, worst: pair.motion_opened.worst?.index },
    standing: { status: pair.standing.status, max: pair.standing.max_px, hits: pair.standing.hit_frames,
      worst: pair.standing.worst?.index, run: pair.standing.max_run, spatial: pair.standing.max_spatial_run_cells },
  })), unmeasured: reading.unmeasured };
}
export const brief = (...results: ReturnType<typeof measured>[]): string => JSON.stringify(results.map(result => ({
  reading: summary(result.reading), problems: result.problems.map(problem => ({ code: problem.code, object: problem.object })),
})));

/** A three-block variant of the established check fixture, generated only in this suite's temp directory.
 * When asymmetricSetupGap is true, images/back.png leaves a 2-row setup gap (y 38..39) across 10 overlap columns
 * (x 16..25, crop sx 20..29 -> 20 geometric cells) while keeping a 2x2 setup overlap on x 26..27 (crop sx 30..31);
 * parts/back.png closes the left 6 of those gap columns (x 16..21, crop sx 20..25 -> 12 counted cells, world box
 * [-4, 40, 2, 42]) and leaves the right 4 gap columns (x 22..25, crop sx 26..29 -> 8 excused cells) open in the
 * flat recomposite. */
/** contactOnly (issue #1409): back stops at crop row 40 where front starts, so the pair touches with no overlap band. */
export function writeBehindSeamCheckRig(dir: string, asymmetricSetupGap = true, contactOnly = false): void {
  writeCheckRig(dir, { peak: 0, duration: 1 / 6 });
  const rigPath = join(dir, 'rig.json');
  const rig = JSON.parse(readFileSync(rigPath, 'utf8')) as {
    bones: Array<Record<string, unknown>>;
    slots: Array<{ name: string; bone: string; attachment: string }>;
    skins: Record<string, Record<string, Record<string, Record<string, unknown>>>>;
  };
  rig.bones.push({ name: 'carrier_ctl', parent: 'root', x: 0, y: 0 }, { name: 'carrier', parent: 'carrier_ctl', x: 0, y: 0 });
  rig.slots.find(slot => slot.name === 'back')!.bone = 'carrier';
  rig.slots.unshift({ name: 'rear', bone: 'root', attachment: 'rear' });
  const back = CHECK_PARTS[0];
  rig.skins.default.rear = { rear: { image: 'rear.png', x: -24 + back.x + back.w / 2,
    y: cropToSpineY(back.y + back.h / 2, 80) } };
  writeFileSync(rigPath, JSON.stringify(rig) + '\n');
  const parts = readParts(join(dir, 'parts.json'));
  parts.parts.unshift({ ...parts.parts[0], name: 'rear' });
  parts.motion_seams = [{ part: 'back', neighbour: 'front' }];
  for (const part of parts.parts) {
    const rigImage = newRaster(part.w, part.h);
    const partImage = newRaster(part.w, part.h);
    let opaque = 0;
    // The back's bottom is at crop y42; front starts at crop y40: two rows overlap.
    // Carrier translation +4 opens two rows over rear at peak; trough returns closed.
    for (let y = 2; y < part.h - 2; y++) for (let x = 2; x < part.w - 2; x++) {
      if ((part.name === 'back' && y >= (contactOnly ? 40 : 42)) || (part.name === 'front' && y < 20)) continue;
      const rgb = part.name === 'rear' ? REAR : FRONT;
      const inSetupGap = asymmetricSetupGap && part.name === 'back' && y >= 38 && x >= 16 && x < 26;
      const inRecompositeGap = asymmetricSetupGap && part.name === 'back' && y >= 38 && x >= 22 && x < 26;
      if (!inSetupGap) rigImage.data.set([...rgb, 255], (y * part.w + x) * 4);
      if (!inRecompositeGap) {
        partImage.data.set([...rgb, 255], (y * part.w + x) * 4);
        opaque++;
      }
    }
    part.opaque_px = opaque;
    writePng(join(dir, 'images', part.name + '.png'), rigImage);
    writePng(join(dir, 'parts', part.name + '.png'), partImage);
  }
  writeFileSync(join(dir, 'parts.json'), serializeParts(parts));
  const motionPath = join(dir, 'motion.json');
  const motion = JSON.parse(readFileSync(motionPath, 'utf8')) as {
    animations: { idle: { tracks: unknown[] } };
  };
  motion.animations.idle.tracks.push({ bone: 'carrier_ctl', property: 'translatey',
    keys: [{ t: 0, v: [0] }, { t: 1 / 12, v: [4] }, { t: 1 / 6, v: [0] }] });
  writeFileSync(motionPath, JSON.stringify(motion) + '\n');
}

/** Bounded diagnostics: full native samples remain in check.json, not one case line. */
export function turnBrief(turn: BehindSeamsMeasured['turn']) {
  return turn === undefined ? null : { status: turn.status, poses: turn.poses, unmeasured: turn.unmeasured,
    pairs: turn.pairs.map(p => ({ pair: p.pair, sampled: p.sampled_poses, read: p.read_poses, unread: p.unmeasured_poses,
      motion: p.motion_opened, standing: p.standing,
      frames: p.frames.map(f => ({ pose: f.pose, motion: { status: f.motion_opened.status, px: f.motion_opened.px },
        standing: { status: f.standing.status, px: f.standing.px, unread_cells: f.standing.unread_cells } })) })) };
}

/** Issue #1405, "neither" case: plate columns 0..3 of a are opaque and 6..9 of b; both
 * paint column 4 below 128/255 (a 100, b 90; together 1 - (155/255)(165/255) >= 1/2), so column 4 is
 * an owner-0 endpoint and column 5 the one-cell corridor, on each of four rows. */
export function behindNeitherFixture(aEdge: number, bEdge: number | null, frontRgb: RGB = FRONT): BehindSeamFixture {
  const rear = rectangle('rear', -2, -2, 26, 8);
  const a = rectangle('a', 0, 0, 10, 4), b = rectangle('b', 0, 0, 10, 4);
  const pa = new Plate(10, 4), pb = new Plate(10, 4);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) pa.set(x, y, [...frontRgb, 255]);
    for (let x = 6; x < 10; x++) pb.set(x, y, [...frontRgb, 255]);
    pa.set(4, y, [...frontRgb, aEdge]);
    if (bEdge !== null) pb.set(4, y, [...frontRgb, bEdge]);
  }
  const setup = [rear, a, b];
  return fixture(new Map([['rear', plate(26, 8, REAR)], ['a', pa], ['b', pb]]), setup, [setup, setup, setup]);
}

/** Issue #1405, "both" case: a covers columns 0..aEnd-1; b covers 4..5 and 8..11 with a
 * hole at 6..7. With aEnd 6 the overlap reaches the hole: column 5 is an owner-3 endpoint
 * and columns 6..7 the corridor, on each of four rows. */
export function behindBothFixture(aEnd: number, bColumns: (x: number) => boolean): BehindSeamFixture {
  const rear = rectangle('rear', -2, -2, 26, 8);
  const a = rectangle('a', 0, 0, 12, 4), b = rectangle('b', 0, 0, 12, 4);
  const pa = new Plate(12, 4), pb = new Plate(12, 4);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 12; x++) {
    if (x < aEnd) pa.set(x, y, [...FRONT, 255]);
    if (bColumns(x)) pb.set(x, y, [...FRONT, 255]);
  }
  const setup = [rear, a, b];
  return fixture(new Map([['rear', plate(26, 8, REAR)], ['a', pa], ['b', pb]]), setup, [setup, setup, setup]);
}

export const MID: RGB = [150, 40, 40];

/** Build a fixture whose default recomposite is its own setup pose ("matches its recomposite" by construction). */
export function matchingFixture(pages: Map<string, Plate>, setup: Piece[], poses: Piece[][], recompositePieces: Piece[] = setup): BehindSeamFixture {
  return { ...fixture(pages, setup, poses), recomposite: frame(recompositePieces, 0) };
}

/** Issue #1408, 7a: a and b do not touch; third part c is painted between them on every row. */
export function behind7aFixture(cOrder: 'behind' | 'between' = 'behind'): BehindSeamFixture {
  const rear = rectangle('rear', -2, -2, 26, 8);
  const a = rectangle('a', 0, 0, 4, 4), b = rectangle('b', 14, 0, 4, 4), c = rectangle('c', 6, 0, 6, 4);
  const pages = new Map([['rear', plate(26, 8, REAR)], ['a', plate(4, 4, FRONT)], ['b', plate(4, 4, FRONT)], ['c', plate(6, 4, MID)]]);
  const setup = cOrder === 'behind' ? [rear, c, a, b] : [rear, a, c, b];
  return matchingFixture(pages, setup, [setup, setup, setup]);
}

/** Issue #1408, 7b: a and b touch on 3 top rows (or overlap 1 col when overlapped=true); b's foot sits 6 cells away on 7 bottom rows. */
export function behind7bFixture(overlapped = false): BehindSeamFixture {
  const rear = rectangle('rear', -2, -2, 20, 14);
  const aWidth = overlapped ? 5 : 4;
  const a = rectangle('a', 0, 0, aWidth, 10), b = rectangle('b', 4, 0, 10, 10);
  const pb = new Plate(10, 10);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) if (y < 3 || x >= 6) pb.set(x, y, [...FRONT, 255]);
  const pages = new Map([['rear', plate(20, 14, REAR)], ['a', plate(aWidth, 10, FRONT)], ['b', pb]]);
  const setup = [rear, a, b];
  return matchingFixture(pages, setup, [setup, setup, setup]);
}

/** Issue #1408, 7c / 7c-widen: plain contact at setup; when widen=true, b moves one cell right on idle frame 1. */
export function behind7cFixture(widen = false): BehindSeamFixture {
  const rear = rectangle('rear', -2, -2, 26, 8);
  const a = rectangle('a', 0, 0, 4, 4), b = rectangle('b', 4, 0, 4, 4);
  const pages = new Map([['rear', plate(26, 8, REAR)], ['a', plate(4, 4, FRONT)], ['b', plate(4, 4, FRONT)]]);
  const setup = [rear, a, b];
  const peak = widen ? [rear, a, shifted(b, 1, 0)] : setup;
  return matchingFixture(pages, setup, [setup, peak, setup]);
}

/** Issue #1408, 8-apart: painted touching in recomposite (b at x=4), assembled one cell apart at setup (b at x=5). */
export function behind8ApartFixture(): BehindSeamFixture {
  const rear = rectangle('rear', -2, -2, 26, 8);
  const a = rectangle('a', 0, 0, 4, 4), bAssembled = rectangle('b', 5, 0, 4, 4), bPainted = rectangle('b', 4, 0, 4, 4);
  const pages = new Map([['rear', plate(26, 8, REAR)], ['a', plate(4, 4, FRONT)], ['b', plate(4, 4, FRONT)]]);
  const setup = [rear, a, bAssembled];
  return matchingFixture(pages, setup, [setup, setup, setup], [rear, a, bPainted]);
}

export function shiftAllPieces(fx: BehindSeamFixture, dx: number, dy = 0): BehindSeamFixture {
  const moved = fx.setup.pieces.map(p => shifted(p, dx, dy));
  return { ...fx, frames: [frame(fx.setup.pieces, 0), frame(moved, 1), frame(fx.setup.pieces, 2)] };
}

/** Issue #1409: 7c with b moved dx cells right on idle frame 1 (a [0,4)x[0,4), b [4,8)x[0,4); contact only at setup). */
export function contactMovedFixture(dx: number): BehindSeamFixture {
  const rear = rectangle('rear', -2, -2, 26, 8);
  const a = rectangle('a', 0, 0, 4, 4), b = rectangle('b', 4, 0, 4, 4);
  const pages = new Map([['rear', plate(26, 8, REAR)], ['a', plate(4, 4, FRONT)], ['b', plate(4, 4, FRONT)]]);
  const setup = [rear, a, b];
  return matchingFixture(pages, setup, [setup, [rear, a, shifted(b, dx, 0)], setup]);
}
