import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { C, FRAMED_HEAD, flatPainting, writeRun, type RunLayerSpec } from '../../fixtures/assemble_fixture.ts';
import { readRuns } from '../../src/build.ts';
import {
  loadCandidate as loadRootCandidate, throughPoser as throughRootPoser,
  sampleAnimation as sampleRootAnimation,
} from '@rig-c/core/render-shared';
import {
  barsNotMet, GEOMETRY_FILE, MOTION_SEAM_LINE, type MotionSeamLine, type MotionSeamPair, motionSeamPairs,
  motionSeamSelection, motionSeamLine, motionRootDrawOrderReader,
} from '../../src/check.ts';
import { loadConfigAndAnimations } from '../../src/config.ts';
import { TURN_BONE, turnTwin, turnConstraintName } from '../../src/turn.ts';
import { failLine as printedFailLine } from '../../src/errors.ts';
import { type Layer, readLayers } from '../../src/layers.ts';
import { readParts } from '../../src/parts.ts';
import { encodePngBytes, type Raster, readPng } from '../../src/raster/index.ts';
import { draftTurn } from '../../src/propose.ts';
import { rigJsonText, type RigSpec } from '../../src/rig.ts';
import {
  buildRig, checkBarIs, codes, fixtureChildDiagnostics, onlyFailedCheckBar, readJsonFile, readPartSet,
  refusals, spawnRigc, suiteRigc, type FixtureCaseReporter,
} from '../../selftest.ts';
import { summaryMatchesBarOutcomes } from './check-shared.ts';
import { soRootDiagnostic } from './check-motion-seam-root.ts';

/** The visible 10x6 strip is outside the arm; their 20x6 rest overlap is unchanged. */
const SO_ROOT_BODY: RunLayerSpec = { name: 'topwear', depth: 0.6, rects: [{ x0: 7, y0: 4, x1: 37, y1: 10, colour: C }] };

/** Both drawings ride hip, including its breath: relative root motion remains closed on the idle. */
function soRootConfig(cfg: Record<string, unknown>): Record<string, unknown> {
  (cfg.assemble as Record<string, unknown>).plan = [['coat', 'full', 'topwear'], ['arm', 'full', 'handwear-r']];
  cfg.regions = { ...(cfg.regions as Record<string, string>), coat: 'hip' };
  const motion = cfg.motion as Record<string, unknown>;
  motion.tracks = [...motion.tracks as Array<Record<string, unknown>>, { bone: 'hip', prop: 'translatey', amp: 2, period: 1, phase: 0 }];
  return cfg;
}

/** Read a named failure, not a guessed single-space rendering of failLine. */
function soRootFailureLine(out: string): boolean {
  return out.split('\n').some(line => /^\s*(?:\[check\]\s*)?FAIL\s+CHECK_SEAM_OVER_MOTION:/.test(line) &&
    line.includes('"coat|upperarm_r"') && line.includes('"shoulder"'));
}

/**
 * Independent covered-band oracle. At t, hip moves -15t and its arm child +15t:
 * the body is x[7-15t,37-15t], the arm stays x[17,37], and their band hull
 * x[17-15t,37] is covered (the overlap width is20-15t >=5). At t=1 only
 * x[2,7), y[4,10) draws from the body's rest band outside both arm-view rest
 * drawings:5x6=30 body-owned GHOST cells. The arm-only x[22,37), y[4,10)
 * has a body-view carry-back outside both rest drawings:15x6=90 more,120 total,
 * with no GAP. No renderer output sets this count.
 */
function soRootCoveredGhostAt(t: number, radius: number): { gap: number; ghost: number; ghostA: number; ghostB: number } {
  const body = (x: number, y: number): boolean => x >= 7 && x < 37 && y >= 4 && y < 10;
  const arm = (x: number, y: number): boolean =>
    (x >= 17 && x < 37 && y >= 4 && y < 32) || (x >= 12 && x < 42 && y >= 32 && y < 61) ||
    (x >= 12 && x < 42 && y < 32 && (x - 27) ** 2 + (y - 32) ** 2 <= radius ** 2);
  const rest = (x: number, y: number): boolean => body(x, y) || arm(x, y);
  const band = (x: number, y: number): boolean => body(x, y) && arm(x, y);
  const d = 15 * t;
  let gap = 0, ghostA = 0, ghostB = 0;
  for (let y = -64; y < 128; y++) for (let x = -64; x < 128; x++) {
    const cx = x + 0.5, cy = y + 0.5;
    const a = body(cx + d, cy), b = arm(cx, cy);
    if (!a && !b && cx >= 17 - d && cx < 37 && cy >= 4 && cy < 10 && (rest(cx + d, cy) || rest(cx, cy))) gap++;
    else if (a && !b && band(cx + d, cy) && !rest(cx, cy)) ghostA++;
    else if (b && !a && band(cx, cy) && !rest(cx + d, cy)) ghostB++;
  }
  return { gap, ghost: ghostA + ghostB, ghostA, ghostB };
}

/** Explicit parent-space translations; the shoulder animation does not key rotation. */
function soRootShoulderTracks(kind: 'ghost' | 'gap'): Array<Record<string, unknown>> {
  const track = (bone: string, end: number): Record<string, unknown> =>
    ({ bone, property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 1, v: [end] }] });
  return kind === 'gap' ? [track('sleeve_r0', 30)] : [track('hip', -15), track('sleeve_r0', 15)];
}

/** Independent GAP oracle: the translated 20x6 band spans x17..67; body ends37, arm starts47. */
function soRootGapAt30(): number {
  const body = (x: number, y: number): boolean => x >= 7 && x < 37 && y >= 4 && y < 10;
  const arm = (x: number, y: number): boolean => x >= 17 && x < 37 && y >= 4 && y < 32;
  const rest = (x: number, y: number): boolean => body(x, y) || arm(x, y);
  let n = 0;
  for (let y = 4; y < 10; y++) for (let x = 17; x < 67; x++) {
    if (!body(x, y) && !arm(x - 30, y) && (rest(x, y) || rest(x - 30, y))) n++;
  }
  return n;
}

/** RGB-only negative: white cloth over skin, with the original fixture's exact alpha and rectangles. */
function soRootWhiteFixture(dir: string, inputLayers: RunLayerSpec[]): { full: string; source: string; proof: Record<string, unknown> } {
  const white: [number, number, number] = [255, 255, 255];
  const skin: [number, number, number] = [190, 135, 100];
  const full = join(dir, 'full-white');
  writeRun(full, [...inputLayers.map(layer => ({ ...layer, rects: layer.rects.map(rect => ({ ...rect, colour: skin })) })),
    { ...SO_ROOT_BODY, rects: SO_ROOT_BODY.rects.map(rect => ({ ...rect, colour: white })) }]);
  const original = readLayers(join(dir, 'full'));
  const layers = readLayers(full);
  const painting = flatPainting();
  const sx = painting.width / layers.canvas.w, sy = painting.height / layers.canvas.h;
  // The ghost variant's explicit plan draws arm then coat. Use decoded PNGs and
  // manifest coordinates at the actual run->source scale; preserve source alpha.
  const sourceOrder = ['handwear-r', 'topwear'].map(name => layers.layers.find(layer => layer.name === name)!);
  for (const layer of sourceOrder) for (let y = 0; y < painting.height; y++) for (let x = 0; x < painting.width; x++) {
    const lx = Math.floor(x / sx) - layer.left, ly = Math.floor(y / sy) - layer.top;
    if (lx < 0 || ly < 0 || lx >= layer.pixels.width || ly >= layer.pixels.height) continue;
    const from = (ly * layer.pixels.width + lx) * 4, at = (y * painting.width + x) * 4;
    const alpha = layer.pixels.data[from + 3] / 255;
    for (let channel = 0; channel < 3; channel++) painting.data[at + channel] =
      Math.round(layer.pixels.data[from + channel] * alpha + painting.data[at + channel] * (1 - alpha));
  }
  const source = join(dir, 'painting-white.png');
  writeFileSync(source, encodePngBytes(painting));
  const decodedPainting = readPng(source);
  const sample = (layer: Layer, colour: readonly number[]): { at: [number, number]; rgba: number[]; matches: boolean } | null => {
    for (let y = 0; y < layer.pixels.height; y++) for (let x = 0; x < layer.pixels.width; x++) {
      if (layer.pixels.data[(y * layer.pixels.width + x) * 4 + 3] !== 255) continue;
      const px = Math.floor((layer.left + x + 0.5) * sx), py = Math.floor((layer.top + y + 0.5) * sy);
      const at = (py * decodedPainting.width + px) * 4;
      const rgba = Array.from(decodedPainting.data.slice(at, at + 4));
      if (colour.every((v, c) => rgba[c] === v)) return { at: [px, py], rgba, matches: rgba[3] === 255 };
    }
    return null;
  };
  const whiteSource = sample(sourceOrder[1], white), skinSource = sample(sourceOrder[0], skin);
  const sameAlpha = (a: Raster, b: Raster): boolean => a.width === b.width && a.height === b.height &&
    a.data.every((v, i) => i % 4 !== 3 || v === b.data[i]);
  const literal = (name: string, colour: readonly number[]): boolean => {
    const layer = layers.layers.find(l => l.name === name);
    return layer !== undefined && layer.opaquePx > 0 && layer.pixels.data.every((v, i, data) =>
      i % 4 === 3 || data[i - i % 4 + 3] === 0 || v === colour[i % 4]);
  };
  const alphaEqual = layers.layers.every(layer => {
    const old = original.layers.find(l => l.name === layer.name);
    return old !== undefined && layer.left === old.left && layer.top === old.top &&
      layer.right === old.right && layer.bottom === old.bottom && sameAlpha(layer.pixels, old.pixels);
  });
  return { full, source, proof: { white, skin, whiteInput: literal('topwear', white), skinInput: literal('handwear-r', skin),
    alphaAndBoxesEqual: alphaEqual, paintingAlphaEqual: sameAlpha(decodedPainting, flatPainting()),
    paintingRGBSourceConsistent: whiteSource?.matches === true && skinSource?.matches === true,
    sourceSamples: { whiteSource, skinSource }, sourceOrder: sourceOrder.map(layer => layer.name),
    inputTags: layers.layers.map(layer => layer.name), runToSource: [sx, sy] } };
}

function soRootHasGhostInfo(out: string, cells: number): boolean {
  return out.split('\n').some(line => line.includes('INFO seam "coat|upperarm_r" in "shoulder" frame ') && line.includes('ghost ' + cells + ';') &&
    line.includes('UNDER b ghost '));
}

/** Issue #708: use the real producer on SO18's already assembled flat parts; no extra CLI render/build. */
function runMotionRootTurnCases(home: string, configPath: string, full: string, head: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const P = readPartSet(home);
  const cfg = loadConfigAndAnimations(configPath).config;
  const parts = readParts(join(home, 'parts.json'));
  const images = new Map(parts.parts.map(part => [part.name, readPng(join(home, 'parts', part.name + '.png'))]));
  const proposed = draftTurn(P, readRuns(full, head), cfg);
  if (proposed.turn === null) {
    say('SO22_GENERATED_BODY_TURN_CHILD_KEEPS_ITS_NAMED_ROOT_CARRIER', false, JSON.stringify(proposed),
      'the actual layer depths must produce a turn before testing its generated identity child; no substitute pivot');
    return;
  }
  const turn = proposed.turn;
  const plain = buildRig(cfg, parts, images);
  const turned = buildRig({ ...cfg, turn }, parts, images);
  const doc = (rig: RigSpec): Record<string, unknown> => JSON.parse(rigJsonText(rig)) as Record<string, unknown>;
  // These are typed setup-policy rows only. SO18 and the public #708 comparison measure stock bands.
  const setup = (candidates: readonly MotionSeamPair[]) => candidates.map(pair => ({ pair: pair.pair, drawn: 1, banded: 1, status: 'read' as const }));
  const selected = (rig: Record<string, unknown>) => motionSeamSelection(parts, [], rig, setup);
  const a = selected(doc(plain.rig));
  let b: ReturnType<typeof selected> | null = null;
  const error = refusals(() => { b = selected(doc(turned.rig)); });
  const body = parts.parts.find(part => part.name === 'coat');
  const parent = plain.rig.slots.find(slot => slot.name === 'coat')?.bone;
  const namedTwin = parent === undefined ? '' : turnTwin('coat', parent);
  const generated = turned.turn?.find(row => row.part === 'coat');
  const expectedChild = turned.rig.bones.find(bone => bone.name === namedTwin);
  const atPivot = buildRig({ ...cfg, turn: { ...turn, pivot: turn.depths.coat } }, parts, images);
  const pivotSelection = selected(doc(atPivot.rig));
  const zero = motionSeamSelection(parts, [], doc(turned.rig), candidates => setup(candidates).map(row => ({ ...row, banded: 0, status: 'skip' as const })));
  const zeroLine = motionSeamLine(zero.pairs, ['idle'], 12, [], undefined, [], zero.unmeasuredRoots);
  const expected = a.pairs.map(pair => ({ pair: pair.pair, root: pair.root }));
  // A second legitimate body on the same carrier, made by the same producer, must not be guessed away.
  const second = { ...parts, parts: [...parts.parts, { ...body!, name: 'second_coat' }] };
  const moreImages = new Map(images); moreImages.set('second_coat', images.get('coat')!);
  const moreCfg = { ...cfg, regions: { ...cfg.regions, second_coat: cfg.regions.coat } };
  const both = buildRig({ ...moreCfg, turn: { ...turn, depths: { ...turn.depths, second_coat: turn.depths.coat } } }, second, moreImages);
  const mixed = buildRig({ ...moreCfg, turn }, second, moreImages);
  const selectMore = (rig: RigSpec) => motionSeamSelection(second, [], doc(rig), setup).pairs.filter(pair => pair.root !== undefined).map(pair => pair.pair);
  const bothPairs = selectMore(both.rig), mixedPairs = selectMore(mixed.rig);
  const actual = b as ReturnType<typeof selected> | null;
  say('SO22_GENERATED_BODY_TURN_CHILD_KEEPS_ITS_NAMED_ROOT_CARRIER',
    error === null && body?.from === 'full:topwear' && parent === 'hip' && generated !== undefined && generated.fraction !== 0 &&
      generated.twins.some(twin => twin.bone === parent && twin.twin === namedTwin) &&
      expectedChild?.parent === parent && expectedChild.x === 0 && expectedChild.y === 0 &&
      turned.rig.slots.find(slot => slot.name === 'coat')?.bone === namedTwin &&
      JSON.stringify(actual?.pairs.map(pair => ({ pair: pair.pair, root: pair.root }))) === JSON.stringify(expected) &&
      JSON.stringify(pivotSelection.pairs) === JSON.stringify(a.pairs) && atPivot.rig.slots.find(slot => slot.name === 'coat')?.bone === parent &&
      bothPairs.join(',') === 'coat|upperarm_r,second_coat|upperarm_r' && JSON.stringify(bothPairs) === JSON.stringify(mixedPairs) &&
      zero.pairs.every(pair => pair.root === undefined) && zero.unmeasuredRoots.length === 1 && zeroLine.roots?.status === 'SKIP',
    JSON.stringify({ proposed, parent, namedTwin, generated, expected, actual, error: codes(error), bothPairs, mixedPairs, zero: zeroLine.roots }),
    'actual buildRig/applyTurn output, using the same real assembled SO18 parts and exported proposal depth reader: the generated body twin preserves original named carrier/pair identity. Pivot0 emits no body twin; both/mixed eligible bodies remain selected; valid zero setup bands remain named SKIP, not identity refusal.');

  const faults: Array<[string, (rig: Record<string, unknown>) => void]> = [
    ['wrong-parent', rig => { (rig.bones as Array<Record<string, unknown>>).find(bone => bone.name === namedTwin)!.parent = 'root'; }],
    ['duplicate-twin', rig => { const bones = rig.bones as Array<Record<string, unknown>>; bones.push({ ...bones.find(bone => bone.name === namedTwin)! }); }],
    ['translated-child', rig => { (rig.bones as Array<Record<string, unknown>>).find(bone => bone.name === namedTwin)!.x = 1; }],
    ['rotated-child', rig => { (rig.bones as Array<Record<string, unknown>>).find(bone => bone.name === namedTwin)!.rotation = 1; }],
    ['unknown-binding', rig => { (rig.slots as Array<Record<string, unknown>>).find(slot => slot.name === 'coat')!.bone = 'not_the_carrier'; }],
    ['missing-transform', rig => { rig.constraints = (rig.constraints as Array<Record<string, unknown>>).filter(c => c.name !== turnConstraintName('coat')); }],
    ['duplicate-transform', rig => { const cs = rig.constraints as Array<Record<string, unknown>>; cs.push({ ...cs.find(c => c.name === turnConstraintName('coat'))! }); }],
    ['wrong-transform-source', rig => { (rig.constraints as Array<Record<string, unknown>>).find(c => c.name === turnConstraintName('coat'))!.source = 'hip'; }],
    ['wrong-local-source', rig => { (rig.constraints as Array<Record<string, unknown>>).find(c => c.name === turnConstraintName('coat'))!.localSource = false; }],
    ['wrong-transform-property', rig => { (rig.constraints as Array<Record<string, unknown>>).find(c => c.name === turnConstraintName('coat'))!.properties = { y: { to: { x: { scale: 1 } } } }; }],
    ['missing-control', rig => { rig.bones = (rig.bones as Array<Record<string, unknown>>).filter(bone => bone.name !== TURN_BONE); }],
    ['wrong-control-parent', rig => { (rig.bones as Array<Record<string, unknown>>).find(bone => bone.name === TURN_BONE)!.parent = 'hip'; }],
    ['duplicate-body-slot', rig => { const slots = rig.slots as Array<Record<string, unknown>>; slots.push({ ...slots.find(slot => slot.name === 'coat')! }); }],
  ];
  const refused = faults.map(([name, plant]) => {
    const rig = doc(turned.rig); plant(rig);
    const err = refusals(() => selected(rig));
    return { name, refused: err?.problems.some(problem => problem.code === 'CHECK_MOTION_SEAM_ROOT') === true, problems: codes(err) };
  });
  const rootFree = { ...parts, parts: parts.parts.map(part => { const copy = { ...part }; delete copy.limb; return copy; }) };
  let rootFreeCalls = 0;
  const rootFreePairs = motionSeamPairs(rootFree, [], doc(turned.rig), () => { rootFreeCalls++; return []; });
  say('SO23_BODY_TURN_PROOF_REFUSES_SPOOFED_BINDINGS_AND_ROOT_FREE_READS_NOTHING',
    error === null && refused.every(row => row.refused) && rootFreeCalls === 0 && rootFreePairs.length === 0,
    JSON.stringify({ refused, rootFreeCalls, rootFreePairs }),
    'all faults mutate private in-memory copies of actual generated output, never tracked files or dependencies. Exact naming alone cannot prove a producer identity child; root-free parts still make no setup call.');
}

type ArmFixture = {
  layers: RunLayerSpec[];
  radius: number;
  animations: Record<string, unknown>;
  config: (limbs: boolean) => Record<string, unknown>;
};

/** Stock assemble/rig/render/check and both real CLI consumers; no substituted renderer or gate. */
export function runMotionRootRendererCases(home: string, legacy: { out: string; fig: Record<string, unknown> | null }, report: FixtureCaseReporter, arm: ArmFixture): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  const dir = join(home, 'shoulder-root');
  mkdirSync(dir, { recursive: true });
  writeRun(join(dir, 'full'), [...arm.layers, SO_ROOT_BODY]);
  writeRun(join(dir, 'head'), FRAMED_HEAD);
  writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
  const whiteFixture = soRootWhiteFixture(dir, arm.layers);
  const buildOne = (name: string, kind: 'normal' | 'ghost' | 'gap') => {
    const cfg = soRootConfig(arm.config(true));
    // Only the negative changes draw order: the white body is explicitly OVER the skin arm.
    if (kind === 'ghost') (cfg.assemble as Record<string, unknown>).plan = [['arm', 'full', 'handwear-r'], ['coat', 'full', 'topwear']];
    const animations = { ...arm.animations, ...(kind === 'normal' ? { draw_order_probe: { duration: 1, loop: false, tracks: [], drawOrder: [{ t: 0 }, { t: 0.5, offsets: [{ slot: 'coat', offset: 2 }] }, { t: 1 }] } } : { shoulder: { duration: 1, loop: false,
      tracks: soRootShoulderTracks(kind) } }) };
    (cfg.motion as Record<string, unknown>).animations_from = name + '.motion.json';
    const config = join(dir, name + '.json');
    writeFileSync(config, JSON.stringify(cfg));
    writeFileSync(join(dir, name + '.motion.json'), JSON.stringify({ spec: 'rigc-motion/1', animations }));
    const out = join(dir, name);
    const result = runCli(['build', '--config', config, '--source', kind === 'ghost' ? whiteFixture.source : join(dir, 'painting.png'),
      '--full', kind === 'ghost' ? whiteFixture.full : join(dir, 'full'), '--head', join(dir, 'head'), '--out', out]);
    return { ...result, home: out, fig: readJsonFile(join(out, 'check', 'check.json')) };
  };
  const normal = buildOne('normal', 'normal');
  const ghost = buildOne('ghost-only', 'ghost');
  const torn = buildOne('gap', 'gap');
  const line = torn.fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined;
  const normalLine = normal.fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined;
  const ghostLine = ghost.fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined;
  const normalBreath = (normal.fig?.BREATH_VISIBLE ?? {}) as Record<string, unknown>;
  const normalParts = existsSync(join(normal.home, 'parts.json')) ? readParts(join(normal.home, 'parts.json')) : null;
  const visibleCoat = normalParts?.parts.find(p => p.name === 'coat')?.visible_px ?? 0;
  const reread = join(dir, 'raw');
  const render = spawnRigc(suiteRigc(), ['render', '--candidate', join(torn.home, 'check', 'build'), '--seam', 'coat:upperarm_r', '--fps', '12', '--max', '16', '--geometry', '--out', reread]);
  const frames = readJsonFile(join(reread, 'frames.json'));
  const sets = Array.isArray(frames?.sets) ? frames.sets as Array<{ animation: string; dir: string }> : [];
  const shoulder = sets.find(s => s.animation === 'shoulder');
  const raw = shoulder === undefined ? null : readJsonFile(join(reread, shoulder.dir, 'seam.json'));
  const pair = (raw?.pairs as Array<{ gap: { frames: Array<{ index: number; px: number }> } }> | undefined)?.[0];
  const at30 = pair?.gap.frames.find(h => h.index === 12)?.px;
  const expectedGap = soRootGapAt30();
  const expectedUnderGapGhost = (37 - 17) * (10 - 4); // Public flat rest overlap, 20x6; body is UNDER.
  const expectedRootTotal = expectedGap + expectedUnderGapGhost;
  const ghostReread = join(dir, 'raw-ghost');
  const ghostRender = spawnRigc(suiteRigc(), ['render', '--candidate', join(ghost.home, 'check', 'build'), '--seam', 'coat:upperarm_r', '--fps', '12', '--max', '16', '--out', ghostReread]);
  const ghostFrames = readJsonFile(join(ghostReread, 'frames.json'));
  const ghostSets = Array.isArray(ghostFrames?.sets) ? ghostFrames.sets as Array<{ animation: string; dir: string }> : [];
  const ghostShoulder = ghostSets.find(s => s.animation === 'shoulder');
  const ghostRaw = ghostShoulder === undefined ? null : readJsonFile(join(ghostReread, ghostShoulder.dir, 'seam.json'));
  const ghostPair = (ghostRaw?.pairs as Array<{ gap: { frames: Array<{ index: number; px: number }> }; ghost: { frames: Array<{ index: number; px: number }> } }> | undefined)?.[0];
  const ghostAtEnd = ghostPair?.ghost.frames.find(h => h.index === 12)?.px;
  const independentCovered = Array.from({ length: 13 }, (_, index) => soRootCoveredGhostAt(index / 12, arm.radius));
  const expectedGhost = independentCovered[12].ghost;
  const rootRow = line?.rows.find(r => r.pair === 'coat|upperarm_r' && r.animation === 'shoulder');
  const ghostParts = existsSync(join(ghost.home, 'parts.json')) ? readParts(join(ghost.home, 'parts.json')) : null;
  const opaqueColours = (name: string, colour: readonly number[]): { opaque: number; literal: number; alphaEqual: boolean } => {
    if (!existsSync(join(ghost.home, 'parts', name + '.png')) || !existsSync(join(normal.home, 'parts', name + '.png'))) return { opaque: 0, literal: 0, alphaEqual: false };
    const image = readPng(join(ghost.home, 'parts', name + '.png')), old = readPng(join(normal.home, 'parts', name + '.png'));
    let opaque = 0, literal = 0;
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3] === 255) {
      opaque++; if (colour.every((v, c) => image.data[i + c] === v)) literal++;
    }
    return { opaque, literal, alphaEqual: image.width === old.width && image.height === old.height && image.data.every((v, i) => i % 4 !== 3 || v === old.data[i]) };
  };
  const whitePart = opaqueColours('coat', [255, 255, 255]), skinPart = opaqueColours('upperarm_r', [190, 135, 100]);
  const ghostRig = existsSync(join(ghost.home, 'rig', 'rig.json')) ? readJsonFile(join(ghost.home, 'rig', 'rig.json')) : null;
  const ghostSlots = Array.isArray(ghostRig?.slots) ? ghostRig.slots as Array<{ name: string }> : [];
  const overSkin = ghostSlots.findIndex(s => s.name === 'coat') > ghostSlots.findIndex(s => s.name === 'upperarm_r') && ghostSlots.some(s => s.name === 'upperarm_r');
  const keptInfo = soRootHasGhostInfo(ghost.out, expectedGhost);
  const droppedInfoRed = !soRootHasGhostInfo(ghost.out.split('\n').filter(line => !line.includes('INFO seam')).join('\n'), expectedGhost);
  const removed = line === undefined ? null : motionSeamLine(line.pairs.filter(p => p.root === undefined), line.animations, line.fps,
    line.rows.filter(r => line.pairs.some(p => p.pair === r.pair && p.root === undefined)));
  const directOut = join(dir, 'check-again');
  const direct = runCli(['check', '--rig', join(torn.home, 'rig'), '--parts', torn.home, '--out', directOut]);
  const directFig = readJsonFile(join(directOut, 'check.json'));
  say('SO18_STOCK_RENDERER_SHOULDER_GAP_AND_GHOST_MATCH_INDEPENDENT_FLAT_CELL_ORACLES',
    normal.status === 0 && normal.fig?.PASS === true && normalBreath.status === 'PASS' && visibleCoat > 0 && normalLine?.roots?.status === 'PASS' &&
      normalLine.roots.mode === 'gap-open+under-ghost' && render.status === 0 && expectedGap === 60 && at30 === expectedGap && rootRow?.opens.includes(12) === true &&
      rootRow.px[rootRow.opens.indexOf(12)] === expectedRootTotal && rootRow.worst?.kind === 'gapOpen+underGhost' && line?.roots?.status === 'FAIL' &&
      rootRow.cells?.some(c => c.index === 12 && c.gapOpen === expectedGap && c.underGhost === expectedUnderGapGhost && c.counted === expectedRootTotal) === true &&
      ghostRender.status === 0 && independentCovered.every(frame => frame.gap === 0) && expectedGhost === 120 && independentCovered[12].ghostA === 30 && independentCovered[12].ghostB === 90 && ghostAtEnd === expectedGhost &&
      ghostPair?.gap.frames.length === 0 && ghost.status === 1 && ghost.fig?.PASS === false &&
      ghostLine?.roots?.status === 'FAIL' && ghostLine.roots.mode === 'gap-open+under-ghost' &&
      ghostLine.rows.some(r => r.pair === 'coat|upperarm_r' && r.animation === 'shoulder' && r.opens.includes(12) && r.cells?.some(c => c.index === 12 && c.under === 'b' && c.underGhost === 90 && c.overGhost === 30) === true) &&
      whiteFixture.proof.whiteInput === true && whiteFixture.proof.skinInput === true &&
      whiteFixture.proof.alphaAndBoxesEqual === true && whiteFixture.proof.paintingAlphaEqual === true && whiteFixture.proof.paintingRGBSourceConsistent === true &&
      whitePart.literal > 0 && skinPart.literal > 0 && whitePart.alphaEqual && skinPart.alphaEqual && overSkin &&
      ghostParts?.parts.find(p => p.name === 'coat')?.from === 'full:topwear' &&
      ghostParts.parts.find(p => p.name === 'upperarm_r')?.from === 'full:handwear-r' && keptInfo && droppedInfoRed &&
      removed !== null && removed.roots === undefined && removed.status !== 'FAIL',
    soRootDiagnostic({ normalExit: normal.status, normalBreath, visibleCoat, normalRoot: normalLine?.roots,
      stockFrame12Gap: at30, independentGap: expectedGap, expectedUnderGapGhost, expectedRootTotal, stockFrame12Ghost: ghostAtEnd, independentGhost: expectedGhost, independentCovered, stockGhostGapFrames: ghostPair?.gap.frames,
      ghostExit: ghost.status, ghostPass: ghost.fig?.PASS, ghostRoot: ghostLine?.roots, activeRoot: rootRow, omissionMutant: removed?.status,
      whiteFixture: whiteFixture.proof, whitePart, skinPart, overSkin, keptInfo, droppedInfoRed,
      normalChild: normal.status === 0 ? undefined : normal.out, ghostChild: ghost.status === 0 ? undefined : ghost.out }),
    'translatex30 leaves an uncovered10x6 band-hull rectangle:60 GAP cells by independent integer-centre enumeration. The covered negative moves hip-15 and compensates its child+15: its hull is covered at every time, while5x6body-owned plus15x6arm-owned cells give120mixed ghost cells:90skin UNDER cells gate,30white cloth OVER cells do not; input and generated PNG readers must prove RGB/provenance and unchanged alpha. Normal remains green; the under-exposed real build must fail with the90UNDER-owned cells. Dropping the root or ghost INFO is planted red.');
  const orderOut = join(dir, 'actual-draw-order');
  const normalBuild = join(normal.home, 'check', 'build');
  const orderRender = spawnRigc(suiteRigc(), ['render', '--candidate', normalBuild, '--animation', 'draw_order_probe', '--fps', '12', '--max', '16', '--geometry', '--out', orderOut]);
  const orderManifest = readJsonFile(join(orderOut, 'frames.json'));
  const orderSet = (orderManifest?.sets as Array<{ animation: string; dir: string }> | undefined)?.find(s => s.animation === 'draw_order_probe');
  const geometry = orderSet === undefined ? null : readJsonFile(join(orderOut, orderSet.dir, GEOMETRY_FILE));
  const orderPair = normalLine?.pairs.find(p => p.pair === 'coat|upperarm_r');
  let actualOrders: string[] = [];
  let poserName = '', geometryEqualsPoser = false;
  if (orderRender.status === 0 && orderPair !== undefined && Array.isArray(geometry?.frames)) {
    const skeleton = join(normalBuild, 'skeleton.json'), atlas = join(normalBuild, 'skeleton.atlas');
    const candidate = loadRootCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'), atlasDir: normalBuild, label: 'public draw-order key control' }, { skeleton, atlas }, undefined);
    const posed = throughRootPoser(candidate.choice, p => sampleRootAnimation(p, 'draw_order_probe', 12, { geometry: true }));
    poserName = posed.poser;
    geometryEqualsPoser = JSON.stringify(geometry.frames.map(f => (f as Record<string, unknown>).attachments)) === JSON.stringify(posed.value.map(f => f.attachments));
    const reader = motionRootDrawOrderReader(orderOut);
    actualOrders = [0, 9, 12].map(index => reader(orderPair, 'draw_order_probe', index, index / 12));
  }
  say('SO25_STOCK_GEOMETRY_RESOLVES_ACTUAL_CORE_POSER_DRAW_ORDER_KEYS',
    orderRender.status === 0 && poserName === 'core' && geometryEqualsPoser && actualOrders.join(',') === 'a,b,a',
    soRootDiagnostic({ renderExit: orderRender.status, poserName, geometryEqualsPoser, actualOrders }),
    'the normal gated public fixture has a draw-order offset key moving coat from before to after upperarm_r at0.5s, then restoring at1s. Stock geometry equals actual core-poser attachments on every frame; samples0/0.75/1s give reader owners a,b,a, contradicting a static slot roster. The middle sample is inside the keyed span, not on the accumulated1/12s boundary.');
  const summary = (out: string): string =>
    out.split('\n').map(l => l.replace(/^\[check\] /, '')).find(l => l.startsWith('check: ')) ?? '';
  const reports = [legacy, normal, torn, { out: direct.out, fig: directFig }];
  const namedPlant = printedFailLine({ code: 'CHECK_SEAM_OVER_MOTION', object: 'body-root seam "coat|upperarm_r" in "shoulder"', detail: 'planted formatter witness' });
  const matcherControls = soRootFailureLine(namedPlant) && soRootFailureLine('[check] ' + namedPlant) &&
    !soRootFailureLine(namedPlant.replace('CHECK_SEAM_OVER_MOTION', 'CHECK_OTHER')) &&
    !soRootFailureLine(namedPlant.replace('coat|upperarm_r', 'coat|upperarm_l')) && !soRootFailureLine(namedPlant.replace('"shoulder"', '"idle"'));
  const rawPlant = namedPlant + '\n' + namedPlant;
  const escapedPlant = soRootDiagnostic({ child: rawPlant });
  const escapedControls = !escapedPlant.includes('\n') && rawPlant.includes('\n');
  const forwarded = matcherControls && escapedControls && torn.status === 1 && direct.status === 1 &&
    onlyFailedCheckBar(torn.fig, MOTION_SEAM_LINE) && onlyFailedCheckBar(directFig, MOTION_SEAM_LINE) &&
    JSON.stringify(barsNotMet(torn.fig ?? {})) === JSON.stringify([MOTION_SEAM_LINE]) &&
    JSON.stringify(barsNotMet(directFig ?? {})) === JSON.stringify([MOTION_SEAM_LINE]) &&
    checkBarIs(legacy.fig, MOTION_SEAM_LINE, 'no-root-gate') && checkBarIs(normal.fig, MOTION_SEAM_LINE, 'PASS') &&
    reports.every(r => summaryMatchesBarOutcomes(summary(r.out), r.fig)) &&
    [torn.out, direct.out].every(out => soRootFailureLine(out) && out.includes('check: FAIL — ') && out.includes(MOTION_SEAM_LINE + ': FAIL'));
  say('SO19_ROOT_FAILURE_REACHES_REAL_CHECK_AND_BUILD_PASS_TALLY_AND_EXIT', forwarded,
    soRootDiagnostic({ buildExit: torn.status, checkExit: direct.status, buildBars: barsNotMet(torn.fig ?? {}), checkBars: barsNotMet(directFig ?? {}),
      summaries: reports.map(r => summary(r.out)), matcherControls, escapedControls,
      children: forwarded ? undefined : { build: torn.out, check: direct.out } }),
    'real build and check both write PASS=false, retain only the new failed root bar, print its named failure and counted failed summary, and return1; escaped diagnostics cannot inject child FAIL lines into the tally.');
  runMotionRootTurnCases(normal.home, join(dir, 'normal.json'), join(dir, 'full'), join(dir, 'head'), say);
}
