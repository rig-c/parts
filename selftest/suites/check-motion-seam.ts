import { withoutCheckRows } from '../../src/checkrow.ts';
import { runMotionSeamContractCases, runStoppedMotionSeamCase } from '../../tools/fixtures/motion_seam_controls.ts';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assembleConfig, C, FRAMED_HEAD, flatPainting, writeRun, type RunLayerSpec } from '../../fixtures/assemble_fixture.ts';
import { motionSeamLines } from '../../src/build.ts';
import {
  barsNotMet, DEFAULT_PACK_MODE, frameRuns, MOTION_SEAM_FLOOR, MOTION_SEAM_LINE, type MotionSeamLine,
  motionSeamPairs, motionSeamLine, motionSeamWorlds, type MotionSeamWorldRow, readMotionSeamWorldRows,
  publishMotionSeamWorlds, motionSeamWarnText, openingOverFloor, readCheckEnvironment, readMotionSeams,
  type RigcRunner, rigcRunnerAt, runCheck,
} from '../../src/check.ts';
import { readParts } from '../../src/parts.ts';
import { encodePngBytes } from '../../src/raster/index.ts';
import {
  checkBarIs, codes, failedCheckBars, fixtureChildDiagnostics, readJsonFile, refusals, spawnRigc, suiteRigc,
  temp, type FixtureCaseReporter,
} from '../../selftest.ts';
import { listing } from './check-shared.ts';
import { runMotionRootSeamCases } from './check-motion-seam-root.ts';
import { runMotionRootRendererCases } from './check-motion-seam-renderer.ts';
import { runRequirementsMotionSeamCases, runSeamRequiredCases } from './check-motion-seam-required.ts';
import { runMotionSeamCoverageCases } from './check-motion-seam-coverage.ts';
import { runFigureOpeningCases } from './check-motion-seam-openings.ts';

/**
 * Issue #493: SEAM_OVER_MOTION, every declared neighbour pair read in every animation by rig-c's seam reading — a
 * warning, never a bar. One arm on the 64x64 flat painting at scale 1 (a run pixel is a rig pixel, rigc's cell one
 * texel, one rig px), one layer `handwear-r` of colour C: the upper arm x 17..36, y 4..31 (20 px wide) over a forearm
 * x 12..41, y 32..60 (30 px wide). Chain `sleeve_r` (27, 4) -> (27, 32), tip (27, 60): the elbow at (27, 32), the
 * width across its line 30, so the cap is the disc of radius 15 about the elbow on the upper side — the layer's art
 * there, x 17..36, y 17..31, the forearm's piece; the rest of that half-disc (past the upper arm's outline) is
 * missing. The idle turns `hip`, which carries both pieces: a rigid turn, read closed by rigc's construction.
 * `bend` turns the elbow (`sleeve_r1`) from 0 to 90 degrees over 1 s, linearly; at 12 fps frame k is 7.5 k degrees.
 *
 * By hand at frame 12 (90 degrees, counter-clockwise on screen, which maps a cell centre to a cell centre): a ghost
 * cell is drawn by one piece and not the other, carried back into the band (the cap, the only art the two share at
 * rest), and the other piece's carry-back finds no drawing there at rest ({@link soGhostAt90}). Both pieces'
 * contributions are counted by that loop, from the definition, not by the code under test.
 */
const SO_FULL: RunLayerSpec[] = [{ name: 'handwear-r', depth: 0.5, rects: [{ x0: 17, y0: 4, x1: 37, y1: 32, colour: C }, { x0: 12, y0: 32, x1: 42, y1: 61, colour: C }] }];
const SO_ELBOW: [number, number] = [27, 32];
const SO_R = 15;
const SO_BEND = { spec: 'rigc-motion/1', animations: { bend: { duration: 1, loop: false, tracks: [{ bone: 'sleeve_r1', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [90] }] }] } } };

/**
 * The cut arm (`limbs`), or the same art uncut for SO03: one part on a `neckwear` layer, which no judgement line reads
 * (an uncut `handwear` part is held to swing by TIP_OVER_ROOT), with an idle that turns a bone nothing rides.
 */
function soConfig(limbs: boolean): Record<string, unknown> {
  const cfg = assembleConfig({ plan: [['arm', 'full', limbs ? 'handwear-r' : 'neckwear']], extend: [] });
  return {
    ...cfg,
    ...(limbs
      ? {
          limbs: { arm_r: { segments: [{ part: 'upperarm_r', from: 'arm', bone: 'sleeve_r0' }, { part: 'forearm_r', from: 'arm', bone: 'sleeve_r1', joint: 'elbow' }] } },
          regions: { upperarm_r: 'sleeve_r0', forearm_r: 'sleeve_r1' },
        }
      : { regions: { arm: 'sleeve_r1' } }),
    bones: [
      ...(limbs ? [] : [{ name: 'anchor', parent: 'root', at: [0, 0] }]),
      { name: 'hip', parent: 'root', at: [27, 2] },
      { chain: 'sleeve_r', parent: 'hip', points: [[27, 4], [27, 32]], tip: [27, 60] },
    ],
    motion: { duration: 1, tracks: [{ bone: limbs ? 'hip' : 'anchor', prop: 'rotate', amp: 2, period: 1, phase: 0 }], animations_from: 'animations.json' },
  };
}

/** The ghost cells at frame 12 of `bend`, from the definition: both pieces' views, every cell centre of the 64x64 grid. */
function soGhostAt90(): number {
  const [ex, ey] = SO_ELBOW;
  const upper = (x: number, y: number): boolean => x >= 17 && x < 37 && y >= 4 && y < 32;
  const fore = (x: number, y: number): boolean => x >= 12 && x < 42 && y >= 32 && y < 61;
  const cap = (x: number, y: number): boolean => upper(x, y) && y + 0.5 < ey && (x + 0.5 - ex) ** 2 + (y + 0.5 - ey) ** 2 <= SO_R * SO_R;
  const atRest = (x: number, y: number): boolean => upper(x, y) || fore(x, y) || cap(x, y);
  // Turned 90 degrees counter-clockwise on screen (y down) about the elbow: (dx, dy) -> (dy, -dx); back: (dx, dy) -> (-dy, dx).
  const back = (x: number, y: number): [number, number] => {
    const dx = x + 0.5 - ex;
    const dy = y + 0.5 - ey;
    return [ex - dy - 0.5, ey + dx - 0.5];
  };
  let n = 0;
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const [bx, by] = back(x, y);
      const foreDraws = fore(bx, by) || cap(bx, by);
      const upperDraws = upper(x, y);
      // the forearm draws it from the band, and the upper arm's view (it does not move) finds nothing there at rest
      if (foreDraws && !upperDraws && cap(bx, by) && !atRest(x, y)) n++;
      // the upper arm draws it from the band, and the forearm's view finds nothing there at rest
      else if (upperDraws && !foreDraws && cap(x, y) && !atRest(bx, by)) n++;
    }
  }
  return n;
}

/** Issue #591: hand-computable sidecars fix the environment contract. */
function runMotionSeamWorldCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('seam-world-controls');
  try {
    const pairs = [{ pair: 'a|b', a: 'a', b: 'b', declared: ['fixture declaration'] }];
    const hit = (index: number, px: number, w: number, h: number) => ({ index, px, cell: 1, box: [0, 0, w, h] });
    const raw = (world: 'default' | 'still'): MotionSeamWorldRow[] => {
      const home = join(dir, world);
      mkdirSync(join(home, 'idle'), { recursive: true });
      writeFileSync(join(home, 'frames.json'), JSON.stringify({ sets: [{ animation: 'idle', dir: 'idle' }] }));
      const gap = world === 'default' ? [hit(0, 1, 1, 1)] : [hit(1, 6, 3, 2)];
      const ghost = world === 'default' ? [hit(1, 2, 2, 1)] : [hit(2, 9, 3, 3)];
      writeFileSync(join(home, 'idle', 'seam.json'), JSON.stringify({ spec: 'rigc-seam/1', animation: 'idle', fps: 12,
        pairs: [{ a: 'a', b: 'b', status: 'read', drawn: 3, banded: 3, opens: world === 'default' ? [0, 1] : [1, 2],
          gap: { frames: gap }, ghost: { frames: ghost } }] }));
      return readMotionSeamWorldRows(home, ['idle'], 12, pairs);
    };
    const calls: string[] = [];
    const worlds = motionSeamWorlds(true, true, (world) => { calls.push(world); return raw(world); });
    const holds = (w: typeof worlds): boolean => w !== undefined &&
      JSON.stringify(w.default.wind) === '[1,0]' && JSON.stringify(w.still.wind) === '[0,0]' &&
      JSON.stringify(w.default.gravity) === '[0,1]' && JSON.stringify(w.still.gravity) === '[0,1]' &&
      w.default.rows[0]?.gap.max_px === 1 && w.default.rows[0]?.ghost.max_px === 2 &&
      w.still.rows[0]?.gap.max_px === 6 && w.still.rows[0]?.gap.worst?.index === 1 && w.still.rows[0]?.ghost.max_px === 9;
    say('SO05_PHYSICS_WORLDS_KEEP_RAW_GAP_AND_GHOST_COUNTS_EVEN_UNDER_THE_WARNING_FLOOR',
      holds(worlds) && calls.join(',') === 'default,still' && Object.keys(worlds?.default.rows[0].gap ?? {}).join(',') === 'max_px,worst',
      JSON.stringify(worlds),
      'issue #591: default has a one-cell gap and a two-cell line ghost; still has a 3x2 gap and a 3x3 ghost, by hand. Raw cell counts, not distances or new bars.');
    const missing = motionSeamWorlds(true, true, () => raw('default'));
    const swapped = worlds === undefined ? undefined : { default: worlds.still, still: worlds.default };
    const base = motionSeamLine(pairs, ['idle'], 12, []);
    const beforeBytes = JSON.stringify(base);
    const withWorlds = { ...base, worlds };
    const printed = motionSeamLines(withWorlds);
    say('SO06_MISSING_OR_SWAPPED_STILL_AND_SUPPRESSED_OUTPUT_FAIL_THE_SAME_READING',
      !holds(missing) && !holds(swapped) && printed.some(l => l.includes('world "default"') && l.includes('gap 1')) &&
        printed.some(l => l.includes('world "still"') && l.includes('gap 6')) &&
        !motionSeamLines(base).some(l => l.includes('world "still"')) &&
        barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: withWorlds }).length === 0 && base.warnings === withWorlds.warnings && JSON.stringify(base) === beforeBytes,
      'missing still ' + holds(missing) + ', swapped ' + holds(swapped) + '; ' + printed.join(' | '),
      'planted: both callbacks reading default, labels swapped, world lines suppressed; adding a reading cannot add a bar or alter existing warning counts.');
    let untouched = 0;
    const absent = motionSeamWorlds(false, true, () => { untouched++; return raw('default'); });
    const noWind = motionSeamWorlds(true, false, raw);
    const noBand = motionSeamWorlds(true, true, () => raw('default').map(r => ({ ...r, status: 'skip' as const, banded: 0 })));
    say('SO07_NONPHYSICS_CALLS_NOTHING_AND_UNAVAILABLE_WORLDS_ARE_NAMED_SKIPS',
      absent === undefined && untouched === 0 && noWind?.still.status === 'SKIP' && noWind.still.reason?.includes('no physics constraint answers wind') === true &&
        noWind.still.rows.length === 0 && noBand?.default.status === 'SKIP' && noBand.default.reason?.includes('no band') === true,
      'nonphysics ' + String(absent) + ', calls ' + untouched + '; no wind ' + JSON.stringify(noWind?.still),
      'no physics adds no key or call; a physics rig with no wind response cannot pass a schedule rigc refuses, and no band is not a measured zero.');
    if (worlds !== undefined) {
      const kept = join(dir, 'published');
      const saved = { default: { ...worlds.default, dir: 'seam_motion/default' }, still: { ...worlds.still, dir: 'seam_motion/still' } };
      const refsHold = (w: typeof saved): boolean => (['default', 'still'] as const).every(name =>
        w[name].dir === 'seam_motion/' + name && existsSync(join(kept, w[name].dir, 'frames.json')) &&
        existsSync(join(kept, w[name].dir, 'idle', 'seam.json')));
      publishMotionSeamWorlds(kept, dir, saved, () => writeFileSync(join(kept, 'check.json'), JSON.stringify(saved)));
      const keptRaw = JSON.parse(readFileSync(join(kept, saved.still.dir, 'idle', 'seam.json'), 'utf8')) as { pairs: Array<{ gap: { frames: unknown[] } }> };
      const broken = { ...saved, still: { ...saved.still, dir: 'seam_motion/missing' } };
      say('SO10_COMPACT_WORLDS_KEEP_MAX_AND_WORST_AND_REFERENCE_REAL_RAW_SIDECARS',
        refsHold(saved) && !refsHold(broken) && keptRaw.pairs[0].gap.frames.length === 1 &&
          Object.keys(saved.still.rows[0].gap).join(',') === 'max_px,worst' && saved.still.rows[0].gap.worst?.index === 1,
        'raw references ' + refsHold(saved) + '; planted missing reference ' + refsHold(broken) + '; still raw hits ' + keptRaw.pairs[0].gap.frames.length,
        'full per-frame hits remain in the referenced rigc seam.json; adding frames to the compact kind or pointing at an absent directory fails this reading.');
      const oldCheck = readFileSync(join(kept, 'check.json'), 'utf8');
      raw('default'); raw('still');
      rmSync(join(dir, 'still', 'idle', 'seam.json'));
      const missingRaw = refusals(() => publishMotionSeamWorlds(kept, dir, saved, () => { throw new Error('must not publish missing raw'); }));
      raw('still');
      writeFileSync(join(dir, 'still', 'frames.json'), JSON.stringify({ sets: [{ animation: 'idle', dir: join(dir, 'still', 'idle') }] }));
      const absoluteRaw = refusals(() => publishMotionSeamWorlds(kept, dir, saved, () => { throw new Error('must not publish absolute frame dir'); }));
      raw('still');
      let rolledBack = false;
      try { publishMotionSeamWorlds(kept, dir, saved, () => { writeFileSync(join(kept, 'check.json'), 'partial'); throw new Error('planted publication refusal'); }); }
      catch (err) { rolledBack = (err as Error).message === 'planted publication refusal'; }
      say('SO11_MISSING_RAW_AND_FAILED_CHECK_PUBLICATION_CANNOT_LEAVE_BROKEN_REFERENCES',
        missingRaw?.problems.some(p => p.code === 'FRAMES_SIDECAR') === true && absoluteRaw?.problems.some(p => p.code === 'FRAMES_SIDECAR') === true && rolledBack && refsHold(saved) &&
          readFileSync(join(kept, 'check.json'), 'utf8') === oldCheck,
        'missing raw ' + codes(missingRaw) + '; absolute raw ' + codes(absoluteRaw) + '; rolled back ' + rolledBack + '; original check and raw references restored',
        'planted missing seam.json and an absolute frame-set directory refuse before publication; a failed check writer restores the prior directory and check bytes.');
      raw('still');
    }
    writeFileSync(join(dir, 'still', 'idle', 'seam.json'), '{}');
    const refused = refusals(() => readMotionSeamWorldRows(join(dir, 'still'), ['idle'], 12, pairs));
    say('SO08_MALFORMED_WORLD_SIDECARS_ARE_REFUSED_BY_NAME',
      refused !== null && refused.problems.some(p => p.code === 'FRAMES_SIDECAR'), codes(refused),
      'informational readings must not turn a malformed sidecar into a successful zero.');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Issue #591: the injected runner observes the actual orchestration, including custom schedules. */
function runMotionSeamWorldIntegration(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void, original: MotionSeamLine | null): void {
  if (original === null) { say('SO09_SEAM_WORLDS_REACH_RIGC_WITHOUT_REPLACING_THE_CUSTOM_READING', false, 'no cut fixture', 'the positive fixture must build'); return; }
  const spec = join(dir, 'physics-spec');
  cpSync(join(dir, 'cut', 'rig'), spec, { recursive: true });
  const rigPath = join(spec, 'rig.json');
  const rig = JSON.parse(readFileSync(rigPath, 'utf8')) as Record<string, unknown>;
  rig.constraints = [{ type: 'physics', name: 'seam_spring', bone: 'sleeve_r1', rotate: 1, wind: 1, strength: 100, damping: 0.85, inertia: 0.5, mass: 1, mix: 1 }];
  writeFileSync(rigPath, JSON.stringify(rig));
  const env = join(dir, 'custom-world.json');
  writeFileSync(env, JSON.stringify({ spec: 'rigc-environment/1', steps: [{ t: 0, wind: [2, 0] }] }));
  const actual = rigcRunnerAt(suiteRigc(), spawnRigc);
  const calls: Array<{ world: string; rows: MotionSeamWorldRow[]; files: string[] }> = [];
  const tap: RigcRunner = args => {
    const r = actual(args);
    if (args[0] === 'render' && args.includes('--seam') && r.status === 0) {
      const given = args[args.indexOf('--environment') + 1];
      const world = !args.includes('--environment') ? 'default' : given === env ? 'custom' :
        JSON.stringify((readJsonFile(given)?.steps as Array<Record<string, unknown>> | undefined)?.[0]?.wind) === '[0,0]' ? 'still' : 'wrong';
      const dest = args[args.indexOf('--out') + 1];
      calls.push({ world, rows: readMotionSeamWorldRows(dest, ['idle', 'bend'], 12, original.pairs), files: listing(dest) });
    }
    return r;
  };
  const defaults = runCheck(spec, join(dir, 'world-default'), tap, join(dir, 'cut'), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, true);
  const defaultCalls = calls.splice(0);
  const custom = runCheck(spec, join(dir, 'world-custom'), tap, join(dir, 'cut'), DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, env, undefined, undefined, undefined, true);
  const customCalls = calls.splice(0);
  const plain = runCheck(join(dir, 'cut', 'rig'), join(dir, 'world-plain'), tap, join(dir, 'cut'), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, true);
  const plainCalls = calls.splice(0);
  const worlds = custom.motionSeam.worlds;
  const sourceMatches = worlds !== undefined && JSON.stringify(worlds.default.rows) === JSON.stringify(customCalls[1]?.rows) && JSON.stringify(worlds.still.rows) === JSON.stringify(customCalls[2]?.rows);
  const rawReferencesHold = (home: string, value: typeof worlds, reads: typeof calls): boolean => value !== undefined && (['default', 'still'] as const).every((name, i) => {
    const w = value[name];
    return w.dir === 'seam_motion/' + name && existsSync(join(home, w.dir, 'frames.json')) &&
      JSON.stringify(listing(join(home, w.dir))) === JSON.stringify(reads[i]?.files) &&
      JSON.stringify(readMotionSeamWorldRows(join(home, w.dir), ['idle', 'bend'], 12, original.pairs)) === JSON.stringify(w.rows);
  });
  say('SO09_SEAM_WORLDS_REACH_RIGC_WITHOUT_REPLACING_THE_CUSTOM_READING',
    defaultCalls.map(c => c.world).join(',') === 'default,still' && customCalls.map(c => c.world).join(',') === 'custom,default,still' && sourceMatches &&
      JSON.stringify(defaults.motionSeam.worlds) === JSON.stringify(worlds) &&
      plainCalls.map(c => c.world).join(',') === 'default' && JSON.stringify(plain.motionSeam) === JSON.stringify(original) &&
      rawReferencesHold(join(dir, 'world-default'), defaults.motionSeam.worlds, defaultCalls) &&
      rawReferencesHold(join(dir, 'world-custom'), worlds, customCalls.slice(1)) &&
      !existsSync(join(dir, 'world-plain', 'seam_motion')) && !existsSync(join(dir, 'world-custom', '_seam_motion')) &&
      JSON.stringify(custom.figures.environment) === JSON.stringify({ ...readCheckEnvironment(env), path: '../custom-world.json' }),
    'default calls ' + defaultCalls.map(c => c.world) + '; custom calls ' + customCalls.map(c => c.world) + '; plain calls ' + plainCalls.map(c => c.world) + '; raw worlds match ' + sourceMatches,
    'the current custom reading remains first, default is reused without a schedule, complete raw render files survive at deterministic relative references after scratch cleanup, and nonphysics has no extra file, call or serialized byte in the seam block.');
}

function runMotionSeamCases(report: FixtureCaseReporter): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  runMotionSeamContractCases(say, temp);
  runMotionRootSeamCases(say);
  const dir = temp('motion-seam');
  try {
    runRequirementsMotionSeamCases(dir, say);
    writeRun(join(dir, 'full'), SO_FULL);
    writeRun(join(dir, 'full-uncut'), SO_FULL.map((l) => ({ ...l, name: 'neckwear' })));
    writeRun(join(dir, 'head'), FRAMED_HEAD);
    writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
    writeFileSync(join(dir, 'animations.json'), JSON.stringify(SO_BEND));
    const built = (label: string, limbs: boolean, patch: Record<string, unknown> = {}, fullRun?: string): { status: number; out: string; fig: Record<string, unknown> | null; stage: string } => {
      const cfg = join(dir, `${label}.json`);
      writeFileSync(cfg, JSON.stringify({ ...soConfig(limbs), ...patch }));
      const r = runCli(['build', '--config', cfg, '--source', join(dir, 'painting.png'), '--full', join(dir, fullRun ?? (limbs ? 'full' : 'full-uncut')), '--head', join(dir, 'head'), '--out', join(dir, label)]);
      return { ...r, stage: join(dir, label), fig: readJsonFile(join(dir, label, 'check', 'check.json')) };
    };
    const cut = built('cut', true);
    const whole = built('whole', false);
    // Independent authored pieces declare a seam without config.limbs' distinct one-source-bone contract.
    writeRun(join(dir, 'full-stopped'), [
      { name: 'author:upperarm', depth: 0.5, rects: [SO_FULL[0].rects[0]] },
      { name: 'author:forearm', depth: 0.6, rects: [SO_FULL[0].rects[1], { x0: 17, y0: 17, x1: 37, y1: 32, colour: C }] },
    ]);
    runStoppedMotionSeamCase(say, patch => built('stopped', true, {
      ...patch,
      limbs: undefined,
      motion_seams: [{ part: 'upperarm_r', neighbour: 'forearm_r' }],
      assemble: { ...(soConfig(true).assemble as Record<string, unknown>), plan: [['upperarm_r', 'full', 'author:upperarm'], ['forearm_r', 'full', 'author:forearm']] },
    }, 'full-stopped'));
    const lines = (out: string): string[] => out.split('\n').map((l) => l.replace(/^\[check\] /, ''));
    const line = (fig: Record<string, unknown> | null): MotionSeamLine | null => (fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined) ?? null;
    const ln = line(cut.fig);
    const bendRow = ln?.rows.find((r) => r.animation === 'bend');
    const idleRow = ln?.rows.find((r) => r.animation === 'idle');
    const warns = (ls: readonly string[]): string[] => ls.filter((l) => l.trimStart().startsWith('WARN seam '));

    // rigc's own reading of the same build, read again here with the floor's definition written out a second time.
    const again = join(dir, 'again');
    const r = spawnRigc(suiteRigc(), ['render', '--candidate', join(dir, 'cut', 'check', 'build'), '--seam', 'upperarm_r:forearm_r', '--fps', '12', '--max', '16', '--out', again]);
    const seamOf = (anim: string): Record<string, unknown> | null => {
      const fr = readJsonFile(join(again, 'frames.json'));
      const set = (Array.isArray(fr?.sets) ? fr.sets : []).find((s: Record<string, unknown>) => s.animation === anim) as Record<string, unknown> | undefined;
      return set === undefined ? null : readJsonFile(join(again, String(set.dir), 'seam.json'));
    };
    type Hit = { index: number; px: number; cell: number; box: number[] };
    const hitsOf = (anim: string): Hit[] => {
      const p = (seamOf(anim)?.pairs as Array<Record<string, { frames: Hit[] }>> | undefined)?.[0];
      return p === undefined ? [] : [...p.gap.frames, ...p.ghost.frames];
    };
    const bendHits = hitsOf('bend');
    const thick = (h: Hit): boolean => h.px > Math.round(Math.max(h.box[2] - h.box[0], h.box[3] - h.box[1]) / h.cell);
    const byHand = [...new Set(bendHits.filter(thick).map((h) => h.index))].sort((a, b) => a - b);
    const named = [...new Set(bendHits.map((h) => h.index))].sort((a, b) => a - b);
    const at12 = Math.max(0, ...bendHits.filter((h) => h.index === 12).map((h) => h.px));
    const ghost90 = soGhostAt90();
    const wantWarn = bendRow === undefined ? '' : motionSeamWarnText(bendRow);
    const cutWarns = warns(lines(cut.out));
    say(
      'SO01_A_LIMB_BENT_PAST_ITS_PAINTED_CAP_WARNS_WITH_ITS_FRAMES_AND_CELLS_AND_CHECK_STILL_PASSES',
      r.status === 0 &&
        cut.status === 0 &&
        cut.fig?.PASS === true &&
        checkBarIs(cut.fig, MOTION_SEAM_LINE, 'no-root-gate') && failedCheckBars(cut.fig).length === 0 &&
        ln !== null &&
        ln.status === 'WARN' &&
        ln.warnings === 1 &&
        JSON.stringify(withoutCheckRows(ln.pairs)) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', a: 'upperarm_r', b: 'forearm_r', declared: ['config.limbs.arm_r segment 1, joint "elbow"'], joints: ['elbow'] }]) &&
        JSON.stringify(ln.animations) === '["idle","bend"]' &&
        idleRow !== undefined &&
        idleRow.status === 'read' &&
        idleRow.opens.length === 0 &&
        idleRow.under_floor.length === 0 &&
        bendRow !== undefined &&
        byHand.length > 0 &&
        !named.includes(0) &&
        byHand.includes(12) &&
        at12 === ghost90 &&
        JSON.stringify(bendRow.opens) === JSON.stringify(byHand) &&
        JSON.stringify(bendRow.under_floor) === JSON.stringify(named.filter((f) => !byHand.includes(f))) &&
        bendRow.px[bendRow.opens.indexOf(12)] === ghost90 &&
        bendRow.max_px === Math.max(...bendRow.px) &&
        cutWarns.length === 1 &&
        cutWarns[0].trim() === wantWarn &&
        wantWarn.startsWith(`WARN seam "upperarm_r|forearm_r" opens on ${byHand.length} frame(s) [`) &&
        wantWarn.includes(` max ${bendRow.max_px} px in "bend" — over the one-cell floor`) &&
        lines(cut.out).some((l) => l.startsWith(`  ${MOTION_SEAM_LINE}: WARN — 1 declared pair(s) in 2 animation(s) (idle, bend)`) && l.includes('1 warning(s), never a bar') && l.includes(MOTION_SEAM_FLOOR)) &&
        lines(cut.out).some((l) => l.startsWith('check: PASS; ') && l.endsWith('; 1 warning(s) (SEAM_OVER_MOTION, not a bar)')) &&
        barsNotMet(cut.fig ?? {}).length === 0,
      `check exit ${cut.status}, PASS ${String(cut.fig?.PASS)}; ${ln === null ? 'no line' : `${ln.status}, ${ln.warnings} warning(s)`}; idle ${idleRow === undefined ? 'absent' : `opens ${JSON.stringify(idleRow.opens)}, under ${JSON.stringify(idleRow.under_floor)}`}; bend rigc names ${JSON.stringify(named)}, over the floor by the definition ${JSON.stringify(byHand)}, the line ${JSON.stringify(bendRow?.opens)} px ${JSON.stringify(bendRow?.px)}; frame 12 rigc ${at12} cells, by hand ${ghost90}; ${cutWarns[0]?.trim() ?? 'no WARN line'}`,
      "issue #493 bar 1: the cap the layer paints is the upper arm's 20 px of a 30 px half-disc, so a bend swings it clear of the upper arm's outline and the upper arm's band clear of the forearm — a ghost both ways, the warning names the frames and the cells, and check passes, since a seam opening in motion may be intended (the owner's ruling, 2026-10-18). The idle turns both pieces together, which reads closed",
    );

    // The two mutants: the line silenced (the warning suppressed), and the floor removed.
    const silent = ln === null ? [] : motionSeamLines(ln, { silent: true });
    const loud = ln === null ? [] : motionSeamLines(ln);
    const floorless = r.status === 0 && ln !== null ? readMotionSeams(again, ['idle', 'bend'], 12, ln.pairs, { noFloor: true }) : [];
    const floorlessBend = floorless.find((x) => x.animation === 'bend');
    say(
      'SO02_THE_WARNING_SUPPRESSED_PRINTS_NOTHING_AND_THE_FLOOR_REMOVED_REPORTS_EVERY_FRAME_RIGC_NAMES',
      warns(loud).length === 1 &&
        warns(loud)[0] === wantWarn &&
        warns(silent).length === 0 &&
        silent.length === loud.length - 1 &&
        floorlessBend !== undefined &&
        JSON.stringify(floorlessBend.opens) === JSON.stringify(named) &&
        floorlessBend.under_floor.length === 0 &&
        (bendRow?.under_floor.length ?? 0) === named.length - byHand.length,
      `the line as printed: ${warns(loud).length} WARN line(s); silenced: ${warns(silent).length}; the floor removed: bend opens ${JSON.stringify(floorlessBend?.opens)} against rigc's ${JSON.stringify(named)} (the floor holds back ${bendRow?.under_floor.length ?? 'none'})`,
      "issue #493 bar 2, the planted negatives of SO01: a line that prints its head and no WARN is what a dropped warning looks like, and SO01's predicate finds no WARN in it; with the floor removed every frame rigc names open is reported, which is what the floor exists to keep from the one-cell cracks — so the floor is seen to move something",
    );

    const wl = lines(whole.out).filter((l) => l.startsWith(`  ${MOTION_SEAM_LINE}:`));
    say(
      'SO03_WITH_NO_NEIGHBOUR_PAIR_DECLARED_THE_LINE_IS_A_SKIP_NAMING_WHY_AND_CHECK_JSON_HAS_NO_KEY',
      whole.status === 0 &&
        whole.fig?.PASS === true &&
        whole.fig !== null &&
        !(MOTION_SEAM_LINE in whole.fig) &&
        wl.length === 1 &&
        wl[0] === `  ${MOTION_SEAM_LINE}: SKIP — no neighbour pair is declared: parts.json holds no limb segment below a joint (config.limbs) and no --requirements seam names two parts` &&
        !lines(whole.out).some((l) => l.startsWith('check: ') && l.includes('warning(s)')),
      `exit ${whole.status}; check.json ${whole.fig !== null && MOTION_SEAM_LINE in whole.fig ? 'HAS' : 'has no'} ${MOTION_SEAM_LINE}; printed ${JSON.stringify(wl)}`,
      'issue #493 bar 3: the same art uncut, with no limbs and no requirements, declares no pair, so there is nothing to read — a SKIP by name, never a pass, with no key in check.json and no warning count in the summary',
    );

    // The pairs and the floor on their own, by hand.
    const parts = readParts(join(dir, 'cut', 'parts.json'));
    const both = motionSeamPairs(parts, [{ name: 'elbow seam', part: 'forearm_r', neighbour: 'upperarm_r' }, { name: 'other', part: 'upperarm_r', neighbour: 'hand' }]);
    const box = (w: number, h: number): [number, number, number, number] => [0, 0, w, h];
    say(
      'SO04_THE_PAIRS_ARE_THE_DECLARED_ONES_ONCE_EACH_AND_THE_FLOOR_IS_ONE_CELL_OF_THICKNESS',
      JSON.stringify(both) ===
        JSON.stringify([
          { pair: 'upperarm_r|forearm_r', a: 'upperarm_r', b: 'forearm_r', declared: ['config.limbs.arm_r segment 1, joint "elbow"', 'requirement "elbow seam" (seam)'], joints: ['elbow'] },
          { pair: 'upperarm_r|hand', a: 'upperarm_r', b: 'hand', declared: ['requirement "other" (seam)'] },
        ]) &&
        !openingOverFloor({ px: 1, cell: 1, box: box(1, 1) }) &&
        !openingOverFloor({ px: 5, cell: 1, box: box(5, 1) }) &&
        !openingOverFloor({ px: 5, cell: 1, box: box(15, 15) }) &&
        openingOverFloor({ px: 4, cell: 1, box: box(2, 2) }) &&
        openingOverFloor({ px: 3, cell: 0.5, box: box(1, 0.5) }) &&
        !openingOverFloor({ px: 2, cell: 0.5, box: box(1, 0.5) }) &&
        frameRuns([0, 1, 2, 4, 6, 7]) === '[0-2, 4, 6-7]' &&
        frameRuns([]) === '[]',
      `pairs ${JSON.stringify(both.map((p) => `${p.pair} <- ${p.declared.join(' + ')}`))}; floor: 1 in 1 ${openingOverFloor({ px: 1, cell: 1, box: box(1, 1) })}, 5 in a line of 5 ${openingOverFloor({ px: 5, cell: 1, box: box(5, 1) })}, a 2x2 block ${openingOverFloor({ px: 4, cell: 1, box: box(2, 2) })}; runs ${frameRuns([0, 1, 2, 4, 6, 7])}`,
      "a pair is a limb's two segments at a joint, or a seam requirement's two parts, and one pair however many declare it, in either order; the floor counts in rig-c's cells — a line one cell deep holds at most as many cells as its box is long, a 2x2 hole already more — so it reads the same at any cell size",
    );
    runMotionRootRendererCases(dir, cut, say, { layers: SO_FULL, radius: SO_R, animations: SO_BEND.animations, config: soConfig });
    runMotionSeamWorldIntegration(dir, say, ln);
    runSeamRequiredCases(dir, built, say, runCli, soConfig);
    runMotionSeamCoverageCases(dir, say, runCli);
    runFigureOpeningCases(dir, say);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export { SO_BEND, SO_FULL, runMotionSeamCases, runMotionSeamWorldCases, soConfig };
