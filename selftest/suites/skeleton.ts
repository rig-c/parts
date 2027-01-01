import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPaintConfig } from '../../src/config.ts';
import type { PartsError } from '../../src/errors.ts';
import { encodePngBytes, type Raster } from '../../src/raster/index.ts';
import { COLORS, KEYPOINT_NAMES, renderSkeleton, scaledPoints, SKELETON_BASE, stickScale } from '../../src/skeleton.ts';
import { px } from '../raster-fixtures.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

type Refusals = (run: () => unknown) => PartsError | null;

function sameColour(r: Raster, x: number, y: number, rgb: readonly number[]): boolean {
  const i = (y * r.width + x) * 4;
  return r.data[i] === rgb[0] && r.data[i + 1] === rgb[1] && r.data[i + 2] === rgb[2];
}

/** The horizontal run of `rgb` on row `y`: how many pixels of the row hold it. */
function rowRun(r: Raster, y: number, rgb: readonly number[]): number {
  let n = 0;
  for (let x = 0; x < r.width; x++) if (sameColour(r, x, y, rgb)) n++;
  return n;
}

function runSkeletonSuite(fixtureGeneration: () => Record<string, unknown>, refusals: Refusals): number {
  section('skeleton: the OpenPose body-18 control image');
  const { say, bad } = counter();
  const scales = [[400, 1], [499, 1], [500, 2], [832, 2], [1000, 3], [1216, 3], [2048, 4], [5000, 7], [99999, 7]] as const;
  const wrong = scales.filter(([side, want]) => stickScale(side) !== want);
  say(
    'SK01_THE_STICK_SCALE_IS_XINSIRS_RULE',
    wrong.length === 0,
    `${scales.map(([s]) => `${s}->${stickScale(s)}`).join(', ')}; expected 1 below 500, then min(2 + side // 1000, 7)`,
    "xinsir's controlnet-openpose-sdxl-1.0 was trained on sticks scaled this way; the canonical 4 px width is three times too thin at the painting latent",
  );

  const [W, H] = SKELETON_BASE;
  const failedKp: string[] = [];
  for (const name of ['stand_sides', 'stand_clasp'] as const) {
    const r = renderSkeleton(name, W, H);
    const pts = scaledPoints(name, W, H);
    KEYPOINT_NAMES.forEach((k, i) => {
      const [x, y] = pts[k];
      if (!sameColour(r, x, y, COLORS[i])) failedKp.push(`${name}.${k} at ${x},${y} is ${px(r, x, y).slice(0, 3).join(',')}, not ${COLORS[i].join(',')}`);
    });
    if (!(pts.r_shoulder[0] < pts.l_shoulder[0])) failedKp.push(`${name}: r_shoulder is not on the image left`);
    if (px(r, 0, 0).join(',') !== '0,0,0,255') failedKp.push(`${name}: the background is ${px(r, 0, 0).join(',')}, not opaque black`);
  }
  const scaledOk = scaledPoints('stand_sides', 416, 608).nose.join(',') === '208,88';
  say(
    'SK02_EVERY_KEYPOINT_IS_ITS_COLOUR_AT_ITS_POINT_ON_BLACK',
    failedKp.length === 0 && scaledOk,
    `${KEYPOINT_NAMES.length} keypoints x 2 skeletons at ${W}x${H}: ${failedKp.length === 0 ? 'every centre pixel is its full colour' : failedKp.join('; ')}; stand_sides at 416x608 puts the nose at ${scaledPoints('stand_sides', 416, 608).nose.join(',')} (208,88 by hand)`,
    'the keypoints are drawn last, at full colour, so each centre pixel is its own colour whatever the limbs under it; r/l are the subject\'s sides',
  );

  // stand_sides' shin r_knee (384,862) -> r_ankle (388,1100) is limb 8, drawn at 0.6 x COLORS[8]; at its middle row it is
  // all but vertical, so the row crosses the stick where it is widest: 2 x the half-width, within one pixel either side.
  const shin = COLORS[8].map((c) => Math.trunc(c * 0.6));
  const row = 981;
  const half = 4 * stickScale(Math.max(W, H));
  const run = rowRun(renderSkeleton('stand_sides', W, H), row, shin);
  const thin = rowRun(renderSkeleton('stand_sides', W, H, 4), row, shin);
  const widthOk = (n: number): boolean => Math.abs(n - 2 * half) <= 1;
  say(
    'SK03_THE_STICK_IS_DRAWN_AT_THE_XINSIR_WIDTH_AND_A_CANONICAL_ONE_IS_CAUGHT',
    widthOk(run) && !widthOk(thin),
    `the right shin crosses row ${row} ${run} px wide (2 x ${half} +-1 required); planted at the canonical half-width 4 it is ${thin} px, and the check refuses it`,
    'a skeleton drawn at the canonical width is a different conditioning image, and only the width says which one was drawn',
  );

  const a = encodePngBytes(renderSkeleton('stand_clasp', W, H));
  const b = encodePngBytes(renderSkeleton('stand_clasp', W, H));
  say(
    'SK04_THE_SAME_SKELETON_IS_THE_SAME_BYTES',
    a.length === b.length && a.every((v, i) => v === b[i]),
    `two renders of stand_clasp at ${W}x${H}: ${a.length} bytes each, identical`,
    'the skeleton is uploaded as the ControlNet image, and determinism is a contract',
  );

  // An odd-sized canvas exercises every background pixel, including the last word.
  const odd = renderSkeleton('stand_sides', 13, 17);
  const upperLeft = px(odd, 0, 0).join(',');
  const lowerRight = px(odd, 12, 16).join(',');
  const transparent = odd.data.filter((channel, i) => i % 4 === 3 && channel !== 255).length;
  say(
    'SK1876_OPAQUE_BLACK_FILLS_THE_UNPAINTED_ODD_CANVAS',
    upperLeft === '0,0,0,255' && lowerRight === '0,0,0,255' && transparent === 0,
    `top-left ${upperLeft}; bottom-right ${lowerRight}; ${transparent} pixels with alpha below 255`,
    'the untouched corners are opaque black, and every pixel, including those drawn over the background, has alpha 255',
  );

  // SK05–SK08 — issue #198: generation.control.skeleton names a pose file beside the config, read by comfy paint's loader.
  const dir = temp('pose-file');
  try {
    mkdirSync(join(dir, 'poses'));
    /** A paint-door config whose control names `skeleton`, at latent `w`x`h`; written beside the poses, its path returned. */
    const paintCfg = (skeleton: unknown, w: number, h: number, extra: Record<string, unknown> = {}): string => {
      const at = join(dir, `config-${String(skeleton).replace(/[^a-z0-9]/gi, '')}-${w}x${h}.json`);
      writeFileSync(at, JSON.stringify({ key: 'k', generation: { ...fixtureGeneration(), latent: [w, h], control: { skeleton, strength: 0.8, end_percent: 0.7 }, ...extra } }));
      return at;
    };
    const poseFile = (name: string, body: unknown): string => {
      writeFileSync(join(dir, 'poses', name), typeof body === 'string' ? body : JSON.stringify(body));
      return `poses/${name}`;
    };
    /** A built-in's points as the pose file would hold them at `w`x`h`: `scaledPoints`, which JSON round-trips exactly (a double prints and parses to itself). */
    const builtinPose = (name: 'stand_sides' | 'stand_clasp', w: number, h: number): Record<string, number[]> =>
      Object.fromEntries(KEYPOINT_NAMES.map((k) => [k, [...scaledPoints(name, w, h)[k]]]));
    const sameBytes = (x: Uint8Array, y: Uint8Array): boolean => x.length === y.length && x.every((v, i) => v === y[i]);
    const shown = (e: PartsError | null): string => (e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object.replace(dir, '<dir>')}`).join('; '));

    // SK05 — at the base canvas the scale is 1 and the points are the authored integers; at 600x900 they are the
    // scaled doubles (stand_clasp's r_elbow x = 318 * 600 / 832 = 229.326…), so both the integer and the fractional
    // path are held. The planted pose moves r_wrist one pixel right and must change the bytes.
    const cases = [['stand_sides', W, H], ['stand_clasp', W, H], ['stand_clasp', 600, 900]] as const;
    const same = cases.map(([name, w, h]) => {
      const { pose } = loadPaintConfig(paintCfg(poseFile(`${name}-${w}.json`, { width: w, height: h, points: builtinPose(name, w, h) }), w, h));
      const want = encodePngBytes(renderSkeleton(name, w, h));
      const got = pose === null ? new Uint8Array(0) : encodePngBytes(renderSkeleton(pose.points, w, h));
      return { label: `${name} at ${w}x${h}`, ok: pose !== null && sameBytes(got, want), bytes: want.length };
    });
    const moved = builtinPose('stand_sides', W, H);
    moved.r_wrist = [moved.r_wrist[0] + 1, moved.r_wrist[1]];
    const mp = loadPaintConfig(paintCfg(poseFile('moved.json', { width: W, height: H, points: moved }), W, H)).pose;
    const movedDiffers = mp !== null && !sameBytes(encodePngBytes(renderSkeleton(mp.points, W, H)), encodePngBytes(renderSkeleton('stand_sides', W, H)));
    say(
      'SK05_A_POSE_FILE_EQUAL_TO_A_BUILT_IN_RENDERS_THE_BUILT_IN_S_CONTROL_IMAGE_BYTE_FOR_BYTE',
      same.every((c) => c.ok) && movedDiffers,
      `${same.map((c) => `${c.label}: ${c.ok ? `${c.bytes} bytes, identical` : 'DIFFERS'}`).join('; ')}; planted r_wrist +1 px -> ${movedDiffers ? 'different bytes' : 'the same bytes'}`,
      'issue #198: a pose file is drawn by the same renderer as a built-in, at the latent size, from its points as given; the two built-ins are untouched',
    );

    // SK06 — the file itself: absent, a misspelt built-in (a path to no file), not JSON, not an object. Each is one problem.
    const F = 'config.generation.control.skeleton';
    const missing = refusals(() => loadPaintConfig(paintCfg('poses/none.json', W, H)));
    const misspelt = refusals(() => loadPaintConfig(paintCfg('stand_side', W, H)));
    const broken = refusals(() => loadPaintConfig(paintCfg(poseFile('broken.json', '{"width": '), W, H)));
    const list = refusals(() => loadPaintConfig(paintCfg(poseFile('list.json', []), W, H)));
    const one = (e: PartsError | null, code: string, object: string, part?: string): boolean =>
      e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object && (part === undefined || e.problems[0].detail.includes(part));
    say(
      'SK06_A_POSE_FILE_THAT_IS_ABSENT_NOT_JSON_OR_NOT_AN_OBJECT_IS_REFUSED_BY_NAME',
      one(missing, 'CONFIG_FILE_PRESENT', F, 'which is neither a built-in skeleton nor a file; "stand_sides" or "stand_clasp", or a pose file') &&
        one(misspelt, 'CONFIG_FILE_PRESENT', F, `names ${join(dir, 'stand_side')}, which is neither a built-in skeleton nor a file`) &&
        one(broken, 'CONFIG_IS_JSON', `${F} (${join(dir, 'poses', 'broken.json')})`) &&
        one(list, 'CONFIG_FIELD_TYPE', `${F} (${join(dir, 'poses', 'list.json')})`, 'is []; an object is required'),
      `no such file -> ${shown(missing)}; "stand_side" -> ${shown(misspelt)}; '{"width": ' -> ${shown(broken)}; [] -> ${shown(list)}`,
      'issue #198: a string that is not a built-in name is a path, so a misspelt built-in is a missing file — and the refusal names both built-ins, since that is the likelier slip',
    );

    // SK07 — five faults counted by hand, one refusal: generation.seed -1 (the config's own), "nose" written twice, a
    // 832x1216 canvas against a 600x900 latent, points holding 17 names (r_ear and l_ear dropped, "hand" added: 16 + 1),
    // and r_wrist at x 900, past the file's 832 px width.
    const bad = builtinPose('stand_sides', W, H);
    delete bad.r_ear;
    delete bad.l_ear;
    bad.hand = [10, 10];
    bad.r_wrist = [900, 640];
    const badText = JSON.stringify({ width: W, height: H, points: bad }).replace('"points":{', '"points":{"nose":[1,1],');
    const pf = join(dir, 'poses', 'bad.json');
    const all = refusals(() => loadPaintConfig(paintCfg(poseFile('bad.json', badText), 600, 900, { seed: -1 })));
    const want = [
      ['CONFIG_FIELD_TYPE', 'config.generation.seed'],
      ['CONFIG_KEY_UNIQUE', `${F} (${pf}).points`],
      ['CONFIG_POSE_CANVAS', `${F} (${pf})`],
      ['CONFIG_POSE_KEYPOINTS', `${F} (${pf}).points`],
      ['CONFIG_POSE_IN_CANVAS', `${F} (${pf}).points.r_wrist`],
    ];
    const got = all === null ? [] : all.problems.map((q) => [q.code, q.object]);
    const detail = (code: string): string => all?.problems.find((q) => q.code === code)?.detail ?? '';
    say(
      'SK07_A_POSE_FILE_S_COUNT_CANVAS_AND_POINTS_ARE_REFUSED_BY_NAME_ALL_AT_ONCE_WITH_THE_CONFIG_S_OWN',
      got.length === want.length &&
        want.every(([code, object]) => got.some(([c2, o2]) => c2 === code && o2 === object)) &&
        detail('CONFIG_POSE_KEYPOINTS').startsWith('holds 17 keypoint(s); the 18 body-18 keypoints are required') &&
        detail('CONFIG_POSE_KEYPOINTS').includes('missing: r_ear, l_ear — not body-18: hand') &&
        detail('CONFIG_POSE_IN_CANVAS') === 'is [900, 640]; a point inside the 832x1216 canvas is required, 0 <= x <= 832 and 0 <= y <= 1216' &&
        detail('CONFIG_POSE_CANVAS').startsWith("states a 832x1216 canvas; generation.latent's 600x900 is required"),
      `${shown(all)} (by hand ${want.length}); count: "${detail('CONFIG_POSE_KEYPOINTS').slice(0, 60)}…"`,
      'issue #198: every fault of the file is named beside the config\'s own in one refusal, and the point is named with the canvas it left',
    );

    // SK08 — the canvas's edges are inside (continuous coordinates, as src/keypoints.ts reads a joint): nose at [0, 0] and
    // r_ankle at [832, 1216] load; half a pixel past either edge does not.
    const edge = builtinPose('stand_sides', W, H);
    edge.nose = [0, 0];
    edge.r_ankle = [W, H];
    const onEdge = refusals(() => loadPaintConfig(paintCfg(poseFile('edge.json', { width: W, height: H, points: edge }), W, H)));
    const past = { ...edge, nose: [-0.5, 0], r_ankle: [W, H + 0.5] };
    const pastErr = refusals(() => loadPaintConfig(paintCfg(poseFile('past.json', { width: W, height: H, points: past }), W, H)));
    const pp = join(dir, 'poses', 'past.json');
    say(
      'SK08_THE_CANVAS_EDGES_ARE_INSIDE_AND_HALF_A_PIXEL_PAST_THEM_IS_REFUSED',
      onEdge === null &&
        pastErr !== null &&
        pastErr.problems.length === 2 &&
        pastErr.problems.every((q) => q.code === 'CONFIG_POSE_IN_CANVAS') &&
        pastErr.problems.map((q) => q.object).join() === `${F} (${pp}).points.nose,${F} (${pp}).points.r_ankle`,
      `[0, 0] and [${W}, ${H}] -> ${shown(onEdge)}; [-0.5, 0] and [${W}, ${H + 0.5}] -> ${shown(pastErr)}`,
      'issue #198: a keypoint at the edge is drawn half on the canvas, which is where an author may put a hand that leaves the frame; the bound is the one src/keypoints.ts holds a joint to, so the package reads one canvas one way',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runSkeletonSuite };
