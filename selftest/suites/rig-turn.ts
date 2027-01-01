import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { turnLine } from '../../src/build.ts';
import { parseConfig } from '../../src/config.ts';
import {
  buildDepth25DTurn, type Depth25DTurnOptions, applyFaceSurfaceDeform, cylinderYawDx, DEFAULT_HEAD_TURN_PARTS, evalYawFaceSurface, FACE_RATED_BAND,
  headTurnFraction, headTurnPivot, TURN_BONE, TURN_RIDER_APART, turnFractions, turnRiderDepth,
  type TurnSpec, turnSurfaceRadius,
} from '../../src/turn.ts';
import { PartsError } from '../../src/errors.ts';
import type { LayerSet } from '../../src/layers.ts';
import { type PartsFile } from '../../src/parts.ts';
import { newRaster, type Raster } from '../../src/raster/index.ts';
import { draftTurn } from '../../src/propose.ts';
import { block, rigConfig, rigImages, rigParts } from '../../fixtures/rig.ts';
import { type MeshAttachment, type MeshReport, rigJsonText, type RigOutput, type RigSpec } from '../../src/rig.ts';
import { deltaRow } from '../../src/remesh.ts';
import { pyRound } from '../../src/round.ts';
import { readTag, type TagReading } from '../../src/tags.ts';
import { buildDepth25DTurnGroup } from '../../src/turn-group.ts';
import { coupleTurnBand, type TurnBandDial, type TurnBandTuple } from '../../src/turnband.ts';
import type { GeometryBone, RigSuiteDependencies } from '../../selftest.ts';
import { modelBoundNames, worldDeg } from './rig-world.ts';

/**
 * Issue #535 at the rig stage and in the draft: a part that rides another
 * part's bone travels with it.
 *
 * ## By hand
 *
 * The rig fixture plus `pin` (full:headwear) at (13, 13), 2x2 = **4 px**, a
 * region on `hem0` — a chain link, so a bone a part can own, which `cloth`'s
 * mesh (16x8 = **128 px**) binds too: its host is `cloth`, and `pin`, binding
 * no other ownable bone and hosting none, rides it. parts.json draws `pin`
 * after `cloth`, so the draft puts it at cloth − 0.001 = **0.85446875**.
 *
 * The issue's table, authored: pivot 0.680647, pin 0.009765625 (the nearest),
 * cloth 0.85546875, eye 0.640625. Span 0.680647 − 0.009765625 = 0.670881375;
 * pin travels **+1**, cloth (0.680647 − 0.85546875) / 0.670881375 =
 * **−0.260585**: 1.2606 of the dial apart, past {@link TURN_RIDER_APART}.
 *
 * Drafted (runs: topwear 0.85546875, headwear 0.009765625, face 0.640625):
 * pivot (128 · 0.85546875 + 8 · 0.640625 + 4 · 0.85446875) / 140 =
 * 0.843163; nearest eye 0.640625, span 0.202538; cloth −0.060758, pin
 * −0.05582 — 0.004938 apart, 0.2963 px at a dial of 60.
 *
 * The own-host control (as RG144's `hairpin` on its own `hairpin_r`/`_l`):
 * `pin` on a leaf bone `pinbone` nothing else binds hosts that bone itself, so
 * it rides nothing and the issue's depths build.
 */
export function runTurnRiderRigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, readPartSet, refusals, runCli, temp, writeRigFixture }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'readPartSet' | 'refusals' | 'runCli' | 'temp' | 'writeRigFixture'
  >,
): void {
  const dir = temp('turn-rider');
  try {
    const DIAL = 60;
    const order = ['cloth', 'eye', 'pin'];
    const partsOf = (): PartsFile => {
      const p = rigParts();
      return { ...p, parts: [...p.parts, { ...p.parts[0], name: 'pin', from: 'full:headwear', x: 13, y: 13, w: 2, h: 2, opaque_px: 4 }] };
    };
    const imagesOf = (): Map<string, Raster> => new Map([...rigImages(), ['pin', block(2, 2)]]);
    const cfgOf = (bone: 'hem0' | 'pinbone', turn?: TurnSpec): Record<string, unknown> => {
      const c = rigConfig();
      (c.assemble as { plan: unknown[] }).plan.push(['pin', 'full', 'headwear']);
      if (bone === 'pinbone') c.bones = [...(c.bones as unknown[]), { name: 'pinbone', parent: 'body', at: [14, 13] }];
      c.regions = { ...(c.regions as Record<string, string>), pin: bone };
      if (turn !== undefined) c.turn = turn;
      return c;
    };
    const ISSUE: TurnSpec = { pivot: 0.680647, depths: { cloth: 0.85546875, eye: 0.640625, pin: 0.009765625 } };
    const run = (rows: Array<[string, number]>): LayerSet => ({
      form: 'wrapper',
      hidden: [],
      source: 'fixture layers.json',
      canvas: { w: 1, h: 1 },
      layers: rows.map(([tag, d], i) => ({ name: tag, tag: readTag(tag) as TagReading, file: null, pixels: newRaster(1, 1), left: 0, top: 0, right: 1, bottom: 1, depth: d, drawOrder: i, opaquePx: 1 })),
    });
    const runs = { full: run([['topwear', 0.85546875], ['headwear', 0.009765625]]), head: run([['face', 0.640625]]) };
    const fx = writeRigFixture(join(dir, 'hem0'), cfgOf('hem0'), imagesOf(), partsOf());
    const P = readPartSet(fx.parts);
    const drafted = draftTurn(P, runs, parseConfig(cfgOf('hem0')));
    // Bar 2's mutant: the parameter that reads the riders by bone left out — the draft before #535.
    const mutant = draftTurn(P, runs);
    const build = (bone: 'hem0' | 'pinbone', turn: TurnSpec | null): RigOutput | PartsError => {
      if (turn === null) return new PartsError([{ code: 'NO_TURN', object: 'draft', detail: 'no turn was drafted' }]);
      return refusals(() => buildRig(parseConfig(cfgOf(bone, turn)), partsOf(), imagesOf())) ?? buildRig(parseConfig(cfgOf(bone, turn)), partsOf(), imagesOf());
    };
    const scale = (r: RigOutput | PartsError, part: string): number | null => {
      if (r instanceof PartsError) return null;
      const c = (r.rig.constraints ?? []).find((k) => k.name === `turn_${part}`) as { properties?: { x?: { to?: { x?: { scale?: number } } } } } | undefined;
      return c?.properties?.x?.to?.x?.scale ?? null;
    };
    /** Bar 1's equality on a turn: the rider's fraction within TURN_RIDER_APART of its host's, the failure naming the part. */
    const rides = (turn: TurnSpec | null, rider: string, host: string): { ok: boolean; line: string } => {
      if (turn === null) return { ok: false, line: `"${rider}": no turn drafted` };
      const fr = new Map(turnFractions(turn, order).map((f) => [f.part, f.fraction]));
      const fp = fr.get(rider) ?? Number.NaN;
      const fh = fr.get(host) ?? Number.NaN;
      const ok = Math.abs(fp - fh) <= TURN_RIDER_APART;
      return { ok, line: `${ok ? '' : `FAILS for "${rider}": `}"${rider}" ${fp} (${pyRound(fp * DIAL, 4)} px at +${DIAL}) vs "${host}" ${fh} (${pyRound(fh * DIAL, 4)} px), apart ${pyRound(Math.abs(fp - fh), 6)} of the dial against ${TURN_RIDER_APART}` };
    };
    const refusalLine = (r: RigOutput | PartsError): string => (r instanceof PartsError ? r.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ') : 'built green');
    const one = (r: RigOutput | PartsError, code: string, object: string): boolean => r instanceof PartsError && r.problems.length === 1 && r.problems[0].code === code && r.problems[0].object === object;

    // (a) the draft and (b) the rig stage, on the issue's figures.
    const authored = build('hem0', ISSUE);
    const greenDraft = build('hem0', drafted.turn);
    const rideNote = drafted.notes.find((n) => n.startsWith('turn: "pin" rides "cloth" by bone')) ?? '';
    const fp = scale(greenDraft, 'pin');
    const fc = scale(greenDraft, 'cloth');
    const travelGap = fp === null || fc === null ? Number.POSITIVE_INFINITY : Math.abs(fp - fc) * DIAL;
    const refused = authored instanceof PartsError ? (authored.problems[0]?.detail ?? '') : '';
    // Nothing written on refusal: the CLI's rig stage over the authored depths.
    const cliFix = writeRigFixture(join(dir, 'cli'), cfgOf('hem0', ISSUE), imagesOf(), partsOf());
    const cliOut = join(dir, 'cli', 'out');
    const cli = runCli(['rig', '--config', cliFix.config, '--parts', cliFix.parts, '--out', cliOut]);
    say(
      'RG535_A_PART_ON_ANOTHER_PARTS_BONE_IS_DRAFTED_AT_ITS_HOSTS_DEPTH_AND_AN_AUTHORED_DEPTH_FAR_FROM_THE_HOSTS_IS_REFUSED_BY_NAME',
      drafted.turn !== null &&
        drafted.turn.depths.pin === turnRiderDepth(0.85546875, true) &&
        drafted.turn.depths.cloth === 0.85546875 &&
        rideNote.includes('drawn above it; own full:headwear 0.009765625') &&
        one(authored, 'CONFIG_TURN_RIDER_DEPTH', 'config.turn.depths.pin') &&
        refused.includes('fraction +1.0000') &&
        refused.includes('"pin" rides "cloth" by bone') &&
        refused.includes('travels -0.2606') &&
        refused.includes(`more than ${TURN_RIDER_APART} of pivot`) &&
        refused.includes('0.85446875') &&
        cli.status !== 0 &&
        cli.out.includes('CONFIG_TURN_RIDER_DEPTH') &&
        !existsSync(join(cliOut, 'rig.json')) &&
        fp !== null &&
        fc !== null &&
        travelGap <= TURN_RIDER_APART * DIAL,
      `drafted ${JSON.stringify(drafted.turn)}; "${rideNote}"; authored (the issue's table) -> ${refusalLine(authored)}; the CLI: exit ${cli.status}, rig.json ${existsSync(join(cliOut, 'rig.json')) ? 'WRITTEN' : 'not written'}; drafted -> ${refusalLine(greenDraft)}, constraint fractions pin ${fp} and cloth ${fc}, travel at +${DIAL}: pin ${fp === null ? 'none' : pyRound(fp * DIAL, 4)} px, cloth ${fc === null ? 'none' : pyRound(fc * DIAL, 4)} px, ${pyRound(travelGap, 4)} px apart against ${pyRound(TURN_RIDER_APART * DIAL, 4)}`,
      "issue #535 (HQ: both halves): the config states which bone a part rides; a part whose every ownable bone another carried part hosts is the ornament pinned to it, so the draft carries it at the host's depth by draw order, as #271's face riders, and an authored depth that sends it more than 0.1 of the dial away from its host is refused by name with both fractions — the issue's figures, derived by hand above",
    );

    // The own-host control: the ornament on a leaf bone nothing else binds is its own carrier.
    const ownDraft = draftTurn(readPartSet(writeRigFixture(join(dir, 'pinbone'), cfgOf('pinbone'), imagesOf(), partsOf()).parts), runs, parseConfig(cfgOf('pinbone')));
    const ownBuilt = build('pinbone', ISSUE);
    say(
      'RG535_A_PART_ON_A_LEAF_BONE_ONLY_IT_BINDS_IS_ITS_OWN_CARRIER_AND_THE_ISSUES_DEPTHS_BUILD',
      ownDraft.turn !== null &&
        ownDraft.turn.depths.pin === 0.009765625 &&
        !ownDraft.notes.some((n) => n.includes('by bone')) &&
        !(ownBuilt instanceof PartsError) &&
        scale(ownBuilt, 'pin') === 1 &&
        scale(ownBuilt, 'cloth') === -0.260585,
      `pin on "pinbone": drafted ${JSON.stringify(ownDraft.turn)}; the issue's depths -> ${refusalLine(ownBuilt)}, fractions pin ${scale(ownBuilt, 'pin')}, cloth ${scale(ownBuilt, 'cloth')}`,
      "issue #535: a bone only one part binds is that part's own (RG144's hairpin on hairpin_r/_l), so binding it is no rider relation and the part keeps its own See-through median — the rule never fires on a bone nobody shares",
    );

    // Bar 2: the ornament at its own layer depth again.
    const mutRides = rides(mutant.turn, 'pin', 'cloth');
    const mutBuilt = build('hem0', mutant.turn);
    const okRides = rides(drafted.turn, 'pin', 'cloth');
    say(
      'RG535_THE_MUTANT_AT_ITS_OWN_LAYER_DEPTH_FAILS_THE_EQUALITY_NAMING_THE_PART_AND_THE_RIG_STAGE_REFUSES_IT',
      okRides.ok &&
        mutant.turn !== null &&
        mutant.turn.depths.pin === 0.009765625 &&
        !mutRides.ok &&
        mutRides.line.startsWith('FAILS for "pin"') &&
        one(mutBuilt, 'CONFIG_TURN_RIDER_DEPTH', 'config.turn.depths.pin'),
      `drafted: ${okRides.line}; mutant (riders by bone not read) ${JSON.stringify(mutant.turn)}: ${mutRides.line}; its rig -> ${refusalLine(mutBuilt)}`,
      'issue #535 bar 2: take the depth from the ornament\'s own See-through layer again and the equality fails naming the part, and the refusal fires — the two halves each see the defect the issue measured',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runTurnGroupBoundaryCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
): void {
  type GroupInput = Parameters<typeof buildDepth25DTurnGroup>;
  type SurfaceMesh = NonNullable<Depth25DTurnOptions['surfaceMeshes']>[number];
  const pixel = newRaster(1, 1);
  pixel.data.set([128, 128, 128, 255]);
  const face = { name: 'face', x: 0, y: 0, w: 1, h: 1, depth: { image: 'scalar', near: 'white' as const, zScale: 8, sources: [] } };
  const mesh: SurfaceMesh = {
    part: 'face', slot: 'face', attachment: 'face', canvas: [1, 1],
    weights: [[{ bone: 'source', x: 0, y: 0, weight: 1 }]],
  };
  const run = (
    change: (opts: Depth25DTurnOptions, group: GroupInput[3]) => readonly GroupInput[4][number][] = () => [],
  ) => {
    const rig: GroupInput[0] = {
      bones: [
        { name: 'root', x: 0, y: 0 }, { name: 'faceshift', parent: 'root', x: 0, y: 0 },
        { name: 'source', parent: 'root', x: 0, y: 0 }, { name: 'badge_unit', parent: 'faceshift', x: 0, y: 0 },
        { name: 'constructor_unit', parent: 'faceshift', x: 0, y: 0 },
        { name: 'yaw_dial', parent: 'root', x: 0, y: 0 },
      ],
      slots: [{ name: 'face', bone: 'source', attachment: 'face' }],
    };
    const motion: GroupInput[1] = { animations: {} };
    const opts: Depth25DTurnOptions = {
      turn: {}, parts: [face], images: new Map([['face', pixel], ['scalar', pixel]]),
      regions: {}, stills: {},
      boneLandmarks: new Map([['source', [0, 0]], ['badge_unit', [0, 0]], ['constructor_unit', [0, 0]]]),
      hasAlternateFaceSet: false, surfaceMeshes: [mesh],
    };
    const group: GroupInput[3] = {
      fieldPrefix: 'config.turn', roles: { face: 'surface' }, pivot: 8, counter: 0,
      carrierBone: 'faceshift', rearCarrierBone: 'rear_shift', unitGroupName: 'turn_units',
      useEyeLandmarksForZRef: false, checkEarBehindCheek: false,
      axes: [{ kind: 'yaw', animName: 'turn', sliderName: 'yaw', dialBone: 'yaw_dial', maxDeg: 15 }],
    };
    const covers = change(opts, group);
    const problems: GroupInput[5] = [];
    let dials: ReturnType<typeof buildDepth25DTurnGroup> = [];
    let thrown: string | undefined;
    try {
      dials = buildDepth25DTurnGroup(rig, motion, opts, group, covers, problems);
    } catch (error) {
      thrown = error instanceof Error ? error.name : String(error);
    }
    const animation = motion.animations.turn as {
      duration: number;
      tracks: Array<{ group?: string; keys: Array<{ derive?: { depth: Record<string, number> } }> }>;
    } | undefined;
    const empty = dials.length === 0 && animation === undefined && motion.groups === undefined && rig.constraints === undefined;
    return { dials, animation, problems, empty, thrown };
  };
  const band = (cover: string): GroupInput[4] => [
    { part: 'badge', index: 0, name: 'band', bone: 'source', cover, field: 'head', canvas: [1, 1] },
  ];
  const positive = run((opts, group) => {
    const badge = { ...face, name: 'badge', depth: { ...face.depth, image: 'badge_scalar' } };
    const white = newRaster(1, 1);
    white.data.set([255, 255, 255, 255]);
    opts.parts = [face, badge];
    opts.images = new Map([...opts.images, ['badge', pixel], ['badge_scalar', white]]);
    opts.surfaceMeshes = [mesh, { ...mesh, part: 'badge', slot: 'badge', attachment: 'badge', overlapOwners: new Array(1) }];
    group.roles.badge = 'surface';
    return band('face');
  });
  const first = positive.dials[0]?.deform.find(track => track.slot === 'badge')?.keys[0].vertices;
  const coverDepth = 8 * 128 / 255;
  const expected = pyRound((8 + coverDepth - pyRound(coverDepth, 4)) * Math.sin(Math.PI / 12), 6);
  const built = positive.thrown === undefined && positive.problems.length === 0 && positive.animation?.duration === 1.875 &&
    first?.length === 2 && first[0] === expected && first[1] === 0;
  const withMesh = (weights: SurfaceMesh['weights']) => run(opts => {
    opts.surfaceMeshes = [{ ...mesh, weights }];
    return [];
  });
  const withBand = (maxDeg: number) => run((_opts, group) => {
    group.axes = [{ ...group.axes[0], maxDeg }];
    return [];
  });
  const bad: [string, ReturnType<typeof run>, string, string][] = [
    ['MISSING_VERTEX', withMesh(new Array(1)), 'RIG_TURN_SURFACE_MESH_BINDINGS', 'vertex 0'],
    ['MISSING_INFLUENCE', withMesh([new Array(1)]), 'RIG_TURN_SURFACE_MESH_BINDINGS', 'influence 0'],
    ['NULL_VERTEX', withMesh(JSON.parse('[null]')), 'RIG_TURN_SURFACE_MESH_BINDINGS', 'vertex 0'],
    ['NULL_INFLUENCE', withMesh(JSON.parse('[[null]]')), 'RIG_TURN_SURFACE_MESH_BINDINGS', 'influence 0'],
    ['NONFINITE_BINDING', withMesh([[{ ...mesh.weights[0][0], x: NaN }]]), 'RIG_TURN_SURFACE_MESH_BINDINGS', 'influence 0'],
    ['DUPLICATE_TARGET', run(opts => { opts.surfaceMeshes = [mesh, { ...mesh }]; return []; }), 'RIG_TURN_SURFACE_MESH_ATTACHMENT', 'turn mesh "face/face"'],
    ['MISSING_COVER', run(() => band('absent')), 'RIG_TURN_BAND_COVER_SUPPORT', 'regions[0].cover'],
    ['COLLAPSED_DIAL', withBand(1e-9), 'RIG_TURN_DIAL_RANGE', 'animation "turn"'],
    ['OVERFLOW_DIAL', withBand(Number.MAX_VALUE), 'RIG_TURN_DIAL_RANGE', 'animation "turn"'],
  ];
  for (const [label, result, code, suffix] of bad) {
    const diagnostic = result.problems[0];
    say(`RG1856_TURN_GROUP_${label}`, built && result.thrown === undefined && result.empty && result.problems.length === 1 &&
      diagnostic?.code === code && diagnostic.object.endsWith(suffix),
    `valid offsets [${first}] and planted ${diagnostic?.code ?? result.thrown ?? 'none'} ${diagnostic?.object ?? ''}`,
    'the synthetic dial keeps its weighted offsets and refuses malformed producer inputs before emitting motion or sliders');
  }
  const unitDepth = (part: string, unitDepths: Record<string, number>) => {
    const result = run((_opts, group) => {
      group.roles[part] = 'unit';
      group.unitDepths = unitDepths;
      return [];
    });
    return result.thrown !== undefined || result.problems.length > 0 ? undefined
      : result.animation?.tracks.find(track => track.group === 'turn_units')?.keys[0].derive?.depth[`${part}_unit`];
  };
  const zero = unitDepth('badge', { badge: 0 });
  const inherited = unitDepth('badge', Object.create({ badge: 3 }));
  const constructor = unitDepth('constructor', {});
  say('RG1856_TURN_GROUP_OWN_DEPTH', zero === 0 && inherited === 8 && constructor === 8,
    `declared zero -> ${zero}, inherited depth -> ${inherited}, part "constructor" -> ${constructor}`,
    'own depth and region lookups preserve explicit zero and use the dedicated carrier when the part has no declared region');
}

function runTurnBandSampleCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const head = (x: number, y: number, weight = 1) => ({ bone: 'head', x, y, weight });
  const mesh = {
    part: 'collar', slot: 'collar', attachment: 'collar',
    triangles: [0, 1, 2],
    weights: [[head(0, 0)], [head(4, 0, 0.5), { bone: 'body', x: 4, y: 0, weight: 0.5 }], [head(0, 4)]],
    contourBandVertices: [undefined, 0, undefined],
  };
  const frame = { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0, worldRotation: 0 };
  const groups = new Map([['head', 'head'], ['body', 'body']] as const);
  const frames = new Map([['head', frame], ['body', frame]]);
  const start = Array<number>(8).fill(0);
  const middle = start.slice();
  const end = start.slice();
  middle[4] = -0.5;
  end[4] = -12;
  const bodyKeys = [{ t: 0, vertices: start }, { t: 1.25, vertices: middle }, { t: 2, vertices: end }];
  const dials: TurnBandDial[] = [
    { slider: 'yaw', maxDeg: 2, scale: 0.5, group: 'head',
      deform: [{ slot: mesh.slot, attachment: mesh.attachment, keys: [{ t: 0, vertices: start }] }] },
    { slider: 'body', maxDeg: 2, scale: 0.5, group: 'body',
      deform: [{ slot: mesh.slot, attachment: mesh.attachment, keys: bodyKeys }] },
  ];
  const combinations = [0, 2, -2, 2].map(value => {
    const inputs: TurnBandTuple = [{ slider: 'yaw', value: 2 }, { slider: 'body', value }];
    return { inputs };
  });
  const reports = coupleTurnBand(mesh, [{ name: 'rim', bone: 'body' }], 'body', groups, frames, dials, combinations);
  const report = reports[0];
  // The target doubled area is 16 * 0.02 * 1.05. Moving x from -2 to 0.084
  // needs a body share of (4 - 0.084) / 12, applied to both authored offsets.
  say(
    'RG1874_CACHED_TURN_SAMPLES_KEEP_TIME_ORDER_AND_CANDIDATE_EDITS',
    reports.length === 1 && report?.outcome === 'adjusted' && report.region === 'rim' &&
      report.vertices_adjusted === 1 && report.triggering_tuples.length === 2 &&
      report.triggering_tuples[0] === combinations[1].inputs && report.triggering_tuples[1] === combinations[3].inputs &&
      bodyKeys[0].vertices === start && bodyKeys[1].vertices[4] === -0.326333 && bodyKeys[2].vertices[4] === -7.832 &&
      middle[4] === -0.5 && end[4] === -12,
    `${reports.map(row => row.outcome)}; hits ${report?.triggering_tuples.map(tuple => tuple[1].value)}; offsets ${bodyKeys.map(key => key.vertices[4])}`,
    'the interpolated and first poses stay clear, both endpoint folds are reported in order, and the rounded repair is checked against the edited keys',
  );
}

/**
 * Issue #251 at the rig stage: the turn control on the rig fixture, with a
 * physics constraint on `hem1` so the idle and a physics step both run on the
 * bones the twins hang from.
 *
 * ## By hand
 *
 * `turn: {pivot: 0.5, depths: {cloth: 0.6, eye: 0.2}}`. The nearest part is
 * `eye` at 0.2, so the law's denominator is 0.5 − 0.2 = 0.3: `eye` travels
 * (0.5 − 0.2) / 0.3 = **1** of the control's x and `cloth` (0.5 − 0.6) / 0.3 =
 * **−0.333333**. `cloth` is a mesh on `hem` — slot bone `hem0`, weights on
 * `hem0` and `hem1` — and `eye` a region on `eye`, so the rig gains, after its
 * own bones, **turn** (under root, at its origin), **turn_cloth_hem0**,
 * **turn_cloth_hem1** and **turn_eye_eye**, each an identity child of its bone;
 * two transform constraints after the physics one; three detached rules. With
 * the control's x at 6 the eye's twin sits 6 to the right of `eye` and each
 * cloth twin 2 to the left of its link, in every idle frame, while every other
 * bone is where the build without `turn` puts it.
 */
/** Direct legacy producer controls, with Core compilation and the rig builder outside the fixture. */
function runLegacyFaceBoundaryCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  type Rig = Parameters<typeof applyFaceSurfaceDeform>[0];
  type Options = Parameters<typeof applyFaceSurfaceDeform>[2];
  const rigOf = (): Rig => ({
    bones: [{ name: 'head', x: 0, y: 0 }, { name: 'nose', parent: 'head', x: 0, y: 0 }],
    skins: { default: { face: { face: { image: 'face.png', x: 0, y: 1 } } } },
    constraints: [{ name: 'yaw', type: 'slider', bone: 'head', animation: 'turn' }],
  });
  const run = (options?: Options, degrees = 12, group = 'features', rig = rigOf(), groups?: unknown) => {
    const animation = { duration: 1, tracks: [{ group, property: 'scalex', keys: [{ t: 0, derive: { kind: 'yaw', degrees, depth: 0 } }] }] };
    const motion: Parameters<typeof applyFaceSurfaceDeform>[1] = {
      animations: { turn: animation },
      groups: groups as Parameters<typeof applyFaceSurfaceDeform>[1]['groups'],
    };
    const before = JSON.stringify(rig);
    try { applyFaceSurfaceDeform(rig, motion, options); }
    catch (error) {
      return {
        problem: error instanceof PartsError ? error.problems.map(p => `${p.code} ${p.object}`).join(', ') : String(error),
        unchanged: JSON.stringify(rig) === before && motion.animations.turn === animation && motion.groups === groups,
      };
    }
    const result = motion.animations.turn as {
      deform: { keys: { vertices?: number[] }[] }[];
      tracks: { keys: { v?: Record<string, number[]> }[] }[];
    };
    const deltas = result.deform[0]?.keys[0]?.vertices;
    return { finite: deltas?.length === 50 && deltas.every(Number.isFinite), scale: result.tracks[0]?.keys[0]?.v?.nose?.[0] };
  };
  const meshRig = rigOf();
  meshRig.skins.default.face.face = { type: 'mesh', image: 'face.png', width: 40, height: 40, uvs: [], triangles: [], hull: 0, weights: [] };
  const sparseRig = rigOf();
  const sparseWeights: { bone: string; x: number; y: number; weight: number }[][] = [];
  sparseWeights.length = 1;
  sparseRig.skins.default.face.face = {
    type: 'mesh', image: 'face.png', width: 40, height: 40, uvs: [0, 0], triangles: [], hull: 0, weights: sparseWeights,
  };
  const good = run({ requireTurn: true, turn: { depths: { face: 0.25 } } });
  const groupNamedLikePrototype = run({}, 12, 'constructor');
  const invalid = [
    [run({ opaqueWidth: 0 }), 'CONFIG_FIELD_TYPE options.opaqueWidth'],
    [run({}, NaN), 'CONFIG_FIELD_TYPE animations.turn.tracks[0].keys[0].derive.degrees'],
    [run({ requireTurn: true, turn: { depths: Object.create({ face: 0.25 }) } }), 'CONFIG_TURN_REQUIRED config.turn.depths.face'],
    [run({}, 12, 'features', meshRig), 'RIG_TURN_LEGACY_FACE_WEIGHTS skins.default.face.face.weights'],
    [run({}, 12, 'features', sparseRig), 'CONFIG_FIELD_PRESENT skins.default.face.face.weights[0]'],
    [run({}, 12, 'features', rigOf(), { features: 'nose' }), 'CONFIG_FIELD_TYPE motion.groups.features'],
    [run({}, 12, 'features', rigOf(), { features: ['nose', ,] }), 'CONFIG_FIELD_PRESENT motion.groups.features[1]'],
  ] as const;
  say('RG1886_LEGACY_FACE_BOUNDARIES', good.finite === true && Number.isFinite(good.scale) &&
    groupNamedLikePrototype.finite === true && groupNamedLikePrototype.scale === undefined &&
    invalid.every(([result, expected]) => result.unchanged === true && result.problem === expected),
    JSON.stringify({ good, groupNamedLikePrototype, invalid }),
    'legacy surfaces sample only finite inputs from declared keys and refuse degenerate meshes before changing the rig or motion');

  const malformed = ['turn', 'keys', 'slot', 'attachment'].map(field => {
    const rig = rigOf();
    const keys = [{ t: 0, derive: { kind: 'yaw', degrees: 12, depth: 0 } }];
    const track = { group: 'features', property: 'scalex', keys };
    const turn = { duration: 1, tracks: [track] };
    const motion = { animations: { turn } };
    if (field === 'turn') {
      Reflect.deleteProperty(motion.animations, 'turn');
      Object.setPrototypeOf(motion.animations, { turn });
    } else if (field === 'keys') {
      Reflect.deleteProperty(track, 'keys');
      Object.setPrototypeOf(track, { keys });
    } else if (field === 'slot') Reflect.set(rig.skins.default, 'face', null);
    else Reflect.set(rig.skins.default.face, 'face', null);
    const before = JSON.stringify([rig, motion]);
    try { applyFaceSurfaceDeform(rig, motion); }
    catch (error) {
      if (error instanceof PartsError && before === JSON.stringify([rig, motion]) && motion.animations.turn === turn) {
        return error.problems.map(p => `${p.code} ${p.object}`).join();
      }
    }
    return 'accepted, mutated or unnamed';
  });
  say('RG1886_LEGACY_FACE_REFUSES_BEFORE_CLONING', good.finite === true && malformed.join() === [
    'CONFIG_FIELD_PRESENT animations.turn', 'CONFIG_FIELD_PRESENT animations.turn.tracks[0].keys',
    'CONFIG_FIELD_TYPE skins.default.face', 'CONFIG_FIELD_TYPE skins.default.face.face',
  ].join(), malformed.join(' | '), 'An inherited track field disappears on cloning. Refuse it and malformed attachments before any timeline is replaced.');
}

export function runTurnRigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, codes, constraintRender, POSE_BAR, readJsonFile, refusals, temp }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'constraintRender' | 'POSE_BAR' | 'readJsonFile' | 'refusals' | 'temp'
  >,
): void {
  runTurnGroupBoundaryCases(say);
  runTurnBandSampleCases(say);
  runLegacyFaceBoundaryCases(say);
  // Direct producer calls have no config or parts reader in front of them.
  {
    const key = { t: 0, derive: { kind: 'yaw', degrees: 1, depth: 0 } };
    const run = (input: unknown, keys: unknown[] = [key], extra: unknown[] = []): string => {
      const rig = { bones: [], skins: { default: {} } };
      const turn = { duration: 1, tracks: [{ bone: 'ear_r', property: 'translate', keys }, ...extra] };
      const motion = { animations: { turn } };
      const error = refusals(() => applyFaceSurfaceDeform(rig, motion, input as Parameters<typeof applyFaceSurfaceDeform>[2]));
      return error && motion.animations.turn !== turn ? 'mutated before refusal' : codes(error);
    };
    const at = 'animations.turn.tracks[0].keys';
    const results = [
      run({ overrides: Object.create({ turn_mid_x: -0.01 }) }),
      run({ overrides: { turn_mid_x: -0.01 }, turn_mid_x: 0 }),
      run({ turn_mid_x: 1e300 }),
      run({}, [key, ,]),
      run({}, [key], [{}]),
      ...[NaN, Infinity, -Infinity, 'bad'].map(turn_mid_x => run({ overrides: { turn_mid_x } })),
      ...[null, NaN, { ear_r: Infinity }].map(depth => run({}, [{ ...key, derive: { ...key.derive, depth } }])),
    ];
    say('RG1831_SURFACE_INPUTS', run({ turn_mid_x: -0.02 }) === 'nothing' &&
      results[0] === 'CONFIG_FIELD_PRESENT config.turn.deform.turn_mid_x' &&
      results[1] === 'CONFIG_KEY_KNOWN options.turn_mid_x' &&
      results[2] === 'CONFIG_TURN_DEFORM_RANGE config.turn.deform.turn_mid_x' &&
      results[3] === `CONFIG_FIELD_PRESENT ${at}[1]` &&
      results[4] === 'CONFIG_FIELD_TYPE animations.turn.tracks[1].keys' &&
      results.slice(5, 9).every(code => code === 'CONFIG_FIELD_TYPE config.turn.deform.turn_mid_x') &&
      results.slice(9).every(code => code.startsWith(`CONFIG_TURN_EAR_DEPTH_RANGE ${at}[0].derive.depth`)),
      results.join('; '), 'direct slider and recipe failures name their source before motion is replaced');
  }
  const pixel = newRaster(1, 1);
  pixel.data.set([120, 120, 120, 255]);
  const face = { name: 'face', x: 0, y: 0, w: 1, h: 1, depth: { image: 'd', near: 'white' as const, zScale: 40, sources: [] } };
  const options: Depth25DTurnOptions = {
    turn: { roles: { face: 'surface' } }, parts: [face], images: new Map([['face', pixel], ['d', pixel]]),
    regions: { face: 'head' }, stills: {}, boneLandmarks: new Map(), hasAlternateFaceSet: false,
  };
  const compile = (patch: Partial<Depth25DTurnOptions>) => refusals(() => buildDepth25DTurn(
    { bones: [{ name: 'head', x: 0, y: 0 }], slots: [{ name: 'face', bone: 'head', attachment: 'face' }] },
    { animations: {} }, { ...options, ...patch },
  ));
  const good = compile({});
  const sparse = [face];
  sparse.length = 2;
  const plants: [string, Partial<Depth25DTurnOptions>, string, string][] = [
    ['INHERITED', { turn: Object.create(options.turn) }, 'CONFIG_FIELD_TYPE', 'config.turn'],
    ['ARRAY', { turn: [] as unknown as TurnSpec }, 'CONFIG_FIELD_TYPE', 'config.turn'],
    ['ANGLE', { turn: { ...options.turn, band: { yaw: Infinity } } }, 'CONFIG_FIELD_TYPE', 'config.turn.band.yaw'],
    ['COLLAPSED_DIAL', { turn: { ...options.turn, band: 1e-9 } }, 'RIG_TURN_DIAL_RANGE', 'animation "turn"'],
    ['SCALE', { parts: [{ ...face, depth: { ...face.depth, zScale: NaN } }] }, 'PARTS_FIELD_PRESENT', 'parts[0].depth.zScale'],
    ['POSITION', { parts: [{ ...face, x: Infinity }] }, 'PARTS_FIELD_PRESENT', 'parts[0].x'],
    ['HOLE', { parts: sparse }, 'PARTS_FIELD_PRESENT', 'parts[1]'],
    ['DUPLICATE', { parts: [face, face] }, 'PARTS_NAME_UNIQUE', 'parts[1]'],
  ];
  for (const [label, patch, code, field] of plants) {
    const error = compile(patch);
    say(`RG1811_TURN_${label}`, good === null && error?.problems.some(p => p.code === code && p.object.endsWith(field)) === true,
      `valid ${codes(good)}, ${field} -> ${codes(error)}`, 'one opaque pixel and one head attachment, changing one producer input');
  }
  const dir = temp('turn-rig');
  try {
    const physics = { type: 'physics', name: 'hem1_phys', bone: 'hem1', rotate: 1, inertia: 0.5, strength: 100, damping: 0.85, mass: 1, mix: 1 };
    const base = (): Record<string, unknown> => ({ ...rigConfig(), constraints: [physics] });
    const withTurn = (turn: Record<string, unknown>, edit: (c: Record<string, unknown>) => void = () => {}): Record<string, unknown> => {
      const c = { ...base(), turn };
      edit(c);
      return c;
    };
    const TURN = { pivot: 0.5, depths: { cloth: 0.6, eye: 0.2 } };
    const plain = buildRig(parseConfig(base()), rigParts(), rigImages());
    const t = buildRig(parseConfig(withTurn(TURN)), rigParts(), rigImages());
    const added = t.rig.bones.slice(plain.rig.bones.length);
    const tc = (t.rig.constraints ?? []).slice(1);
    const clothWeights = new Set(((t.rig.skins.default.cloth.cloth as MeshAttachment).weights ?? []).flatMap((v) => v.map((w) => w.bone)));
    // Undo the turn by hand: drop what it added and put each twin's bone back. What is left must be the plain build.
    const undone = JSON.parse(JSON.stringify(t.rig)) as RigSpec;
    const back = new Map(added.filter((b) => b.parent !== undefined && b.name !== TURN_BONE).map((b) => [b.name, b.parent as string]));
    undone.bones = undone.bones.filter((b) => b.name !== TURN_BONE && !back.has(b.name));
    for (const sl of undone.slots) sl.bone = back.get(sl.bone) ?? sl.bone;
    for (const atts of Object.values(undone.skins.default)) for (const a of Object.values(atts)) if ('type' in a) for (const v of a.weights) for (const w of v) w.bone = back.get(w.bone) ?? w.bone;
    undone.constraints = (undone.constraints ?? []).filter((c) => c.type !== 'transform');
    if (undone.invariants?.detached !== undefined) {
      undone.invariants.detached = undone.invariants.detached.filter((d) => d.bone !== TURN_BONE);
      if (undone.invariants.detached.length === 0) delete undone.invariants.detached;
      if (Object.keys(undone.invariants).length === 0) delete undone.invariants;
    }
    say(
      'RG87_THE_TURN_ADDS_THE_CONTROL_A_TWIN_PER_PART_AND_BONE_AND_A_CONSTRAINT_PER_PART_WITH_THE_HAND_FRACTIONS_AND_MOVES_NOTHING_ELSE',
      JSON.stringify(added) ===
        JSON.stringify([
          { name: 'turn', parent: 'root', x: 0, y: 0 },
          { name: 'turn_cloth_hem0', parent: 'hem0', x: 0, y: 0 },
          { name: 'turn_cloth_hem1', parent: 'hem1', x: 0, y: 0 },
          { name: 'turn_eye_eye', parent: 'eye', x: 0, y: 0 },
        ]) &&
        JSON.stringify(tc) ===
          JSON.stringify([
            { type: 'transform', name: 'turn_cloth', bones: ['turn_cloth_hem0', 'turn_cloth_hem1'], source: 'turn', localSource: true, additive: true, properties: { x: { to: { x: { scale: -0.333333 } } } } },
            { type: 'transform', name: 'turn_eye', bones: ['turn_eye_eye'], source: 'turn', localSource: true, additive: true, properties: { x: { to: { x: { scale: 1 } } } } },
          ]) &&
        JSON.stringify(t.rig.slots.map((s) => s.bone)) === JSON.stringify(['turn_cloth_hem0', 'turn_eye_eye']) &&
        JSON.stringify([...clothWeights].sort()) === JSON.stringify(['turn_cloth_hem0', 'turn_cloth_hem1']) &&
        (t.rig.invariants?.detached ?? []).filter((d) => d.bone === TURN_BONE).length === 3 &&
        JSON.stringify(t.turn?.map((r) => [r.part, r.fraction, r.twins.length])) === JSON.stringify([['cloth', -0.333333, 2], ['eye', 1, 1]]) &&
        rigJsonText(undone) === rigJsonText(plain.rig) &&
        plain.turn === null &&
        plain.rig.bones.every((b) => b.name !== TURN_BONE),
      `added ${JSON.stringify(added)}; constraints ${JSON.stringify(tc)}; slots ${t.rig.slots.map((s) => `${s.name}->${s.bone}`).join(', ')}; cloth weights on ${[...clothWeights].sort().join(', ')}; ${turnLine(t.turn ?? []).trim()}; the turned rig with the turn taken back out ${rigJsonText(undone) === rigJsonText(plain.rig) ? 'is' : 'is NOT'} the plain build byte for byte`,
      'issue #251: each part is carried by leaf twins of the bones it binds — never by the <bone>_ctl parents the idle keys, which carry every part on the bone at one depth — and everything but the control, the twins, the slots and weights moved onto them, the constraints and their detached rules is the build without `turn`',
    );

    // Measured through rigc: the gate on the drafted constraints, the idle and the physics step on the bones, at rest and dialled.
    const plainR = constraintRender(join(dir, 'plain'), base(), 'ctl');
    const restR = constraintRender(join(dir, 'rest'), withTurn(TURN), 'ctl');
    constraintRender(join(dir, 'twins'), withTurn(TURN), 'ctl', (r) => ({ ...r, constraints: (r.constraints ?? []).filter((c) => c.type !== 'transform'), invariants: { ...r.invariants, detached: (r.invariants?.detached ?? []).filter((d) => d.bone !== TURN_BONE) } }));
    const DIAL = 6;
    const dialR = constraintRender(join(dir, 'dial'), withTurn(TURN), 'ctl', (r) => ({ ...r, bones: r.bones.map((b) => (b.name === TURN_BONE ? { ...b, x: DIAL } : b)) }));
    const framesOf = (r: ReturnType<typeof constraintRender>): Array<Map<string, GeometryBone>> => (typeof r.frames === 'string' ? [] : r.frames);
    const pf = framesOf(plainR);
    /** The largest |difference| over every frame and every bone of the plain build, field by field: 0 is bit-equal. */
    const offPlain = (fr: Array<Map<string, GeometryBone>>): number => {
      let worst = fr.length === pf.length && pf.length > 0 ? 0 : Number.POSITIVE_INFINITY;
      pf.forEach((m, i) => {
        for (const [n, b] of m) {
          const o = fr[i]?.get(n);
          if (o === undefined) worst = Number.POSITIVE_INFINITY;
          else for (const k of ['a', 'b', 'c', 'd', 'worldX', 'worldY'] as const) worst = Math.max(worst, Math.abs(o[k] - b[k]));
        }
      });
      return worst;
    };
    /** Per twin, the largest gap over every frame between (twin − its bone) and (dx, 0) in world units. */
    const twinGap = (fr: Array<Map<string, GeometryBone>>, twin: string, bone: string, dx: number): number => {
      let worst = fr.length > 0 ? 0 : Number.POSITIVE_INFINITY;
      for (const m of fr) {
        const a = m.get(twin);
        const b = m.get(bone);
        worst = a === undefined || b === undefined ? Number.POSITIVE_INFINITY : Math.max(worst, Math.abs(a.worldX - b.worldX - dx), Math.abs(a.worldY - b.worldY));
      }
      return worst;
    };
    const restOff = offPlain(framesOf(restR));
    const dialOff = offPlain(framesOf(dialR));
    const restTwin = Math.max(twinGap(framesOf(restR), 'turn_eye_eye', 'eye', 0), twinGap(framesOf(restR), 'turn_cloth_hem0', 'hem0', 0), twinGap(framesOf(restR), 'turn_cloth_hem1', 'hem1', 0));
    const eyeGap = twinGap(framesOf(dialR), 'turn_eye_eye', 'eye', DIAL);
    const clothGap = Math.max(twinGap(framesOf(dialR), 'turn_cloth_hem0', 'hem0', -DIAL / 3), twinGap(framesOf(dialR), 'turn_cloth_hem1', 'hem1', -DIAL / 3));
    // The physics step is running: hem1's world rotation is not the same in every frame.
    const hem1Turn = pf.map((m) => worldDeg(m.get('hem1') as GeometryBone));
    const swings = Math.max(...hem1Turn) - Math.min(...hem1Turn);
    const pngs = (sub: string): string[] => {
      const d = join(dir, sub, 'render', 'idle');
      return existsSync(d) ? readdirSync(d).filter((f) => /^f\d+\.png$/.test(f)).sort().map((f) => join(d, f)) : [];
    };
    const sameBytes = (a: string, b: string): number => {
      const x = pngs(a);
      const y = pngs(b);
      return x.length === y.length ? x.filter((f, i) => readFileSync(f).equals(readFileSync(y[i]))).length : -1;
    };
    const restFrames = pngs('rest').length;
    const greenLine = (r: ReturnType<typeof constraintRender>): string => (typeof r.frames === 'string' ? r.frames : `rigc build exit 0, ${r.frames.length} idle frame(s)`);
    say(
      'RG88_RIGC_GATES_THE_TURN_GREEN_AND_THE_DIAL_MOVES_ONLY_THE_TWINS_BY_THE_HAND_FRACTIONS_WHILE_IDLE_AND_PHYSICS_RUN_ON_THE_BONES_AS_BEFORE',
      typeof restR.frames !== 'string' &&
        typeof dialR.frames !== 'string' &&
        swings > POSE_BAR &&
        restOff === 0 &&
        dialOff === 0 &&
        restTwin === 0 &&
        eyeGap <= POSE_BAR &&
        clothGap <= POSE_BAR &&
        restFrames > 0 &&
        sameBytes('twins', 'rest') === restFrames &&
        sameBytes('dial', 'rest') === 0,
      `plain: ${greenLine(plainR)}, hem1 swings ${pyRound(swings, 6)} degrees over the idle (physics and keys); turned at rest: ${greenLine(restR)}; every plain bone in every frame off by at most ${restOff} at rest and ${dialOff} with the control at x ${DIAL}; twins at rest off their bones by ${restTwin}; dialled, eye's twin off (+${DIAL}, 0) by ${pyRound(eyeGap, 9)} and cloth's off (−${DIAL}/3, 0) by ${pyRound(clothGap, 9)}; idle PNGs byte-equal to the turned build at rest: ${sameBytes('twins', 'rest')} of ${restFrames} with the transform constraints taken out, ${sameBytes('dial', 'rest')} of ${restFrames} with the control at ${DIAL} (the planted negative)`,
      'issue #251: the control is a dial — at rest the constraints add exactly nothing (the frames are the twins-only rig\'s, byte for byte), and turned it moves each part by its fraction and nothing the idle keys or a physics constraint owns: their bones are bit-equal to the build without `turn` in every frame, so the twins ride the idle and the physics step rather than replacing them',
    );

    // RG536 — issue #536: the row names the bones the emitted model binds. The cloth's row in the turned build's
    // mesh_report.json, the delta row's reading of the same attachment (`deltaRow`, remesh --delta's) and the names in
    // the cloth's bindings in rigc's compile of that rig (skeleton.model.json) are one list: by hand (RG87) the twins
    // turn_cloth_hem0 and turn_cloth_hem1. Before the fix the row named the config's segment bones, hem0 and hem1 —
    // the list the build without `turn` binds, and the planted reading here. The counts do not move, and a build whose
    // only meshed part sits at the pivot (no twin) writes the plain build's mesh_report.json byte for byte.
    const reportRow = (sub: string, part: string): MeshReport | undefined => (readJsonFile(join(dir, sub, 'out', 'mesh_report.json')) as unknown as MeshReport[] | null)?.find((r) => r.part === part);
    const restRow = reportRow('rest', 'cloth');
    const plainRow = reportRow('plain', 'cloth');
    const restModel = modelBoundNames(join(dir, 'rest', 'build'), 'cloth');
    const plainModel = modelBoundNames(join(dir, 'plain', 'build'), 'cloth');
    const restAtt = restR.rig?.skins.default.cloth?.cloth;
    const restDelta = restRow !== undefined && restAtt !== undefined && 'type' in restAtt ? (deltaRow(restRow as unknown as Parameters<typeof deltaRow>[0], restAtt).bones as string[]) : null;
    const twins536 = ['turn_cloth_hem0', 'turn_cloth_hem1'];
    const pivot536 = buildRig(parseConfig(withTurn({ pivot: 0.6, depths: { cloth: 0.6, eye: 0.2 } })), rigParts(), rigImages());
    say(
      'RG536_THE_TURNED_ROW_NAMES_THE_TWINS_THE_MODEL_BINDS_AS_THE_DELTA_ROW_DOES_AND_A_ROW_THE_TURN_DOES_NOT_CARRY_IS_UNCHANGED',
      JSON.stringify(restRow?.bones) === JSON.stringify(twins536) &&
        JSON.stringify(restModel) === JSON.stringify(twins536) &&
        JSON.stringify(restDelta) === JSON.stringify(twins536) &&
        JSON.stringify(plainRow?.bones) === JSON.stringify(['hem0', 'hem1']) &&
        JSON.stringify(plainModel) === JSON.stringify(['hem0', 'hem1']) &&
        JSON.stringify(plainRow?.bones) !== JSON.stringify(restModel) &&
        restRow?.max_influences === plainRow?.max_influences &&
        restRow?.mean_influences === plainRow?.mean_influences &&
        rigJsonText(pivot536.meshReport) === rigJsonText(plain.meshReport) &&
        JSON.stringify(t.meshReport.map((r) => r.bones)) === JSON.stringify([twins536]),
      `turned: row ${JSON.stringify(restRow?.bones)}, delta reading ${JSON.stringify(restDelta)}, skeleton.model.json bindings ${JSON.stringify(restModel)}; plain: row ${JSON.stringify(plainRow?.bones)}, bindings ${JSON.stringify(plainModel)} (the pre-#536 reading of the turned row, ${plainRow === undefined || JSON.stringify(plainRow.bones) !== JSON.stringify(restModel) ? 'not' : 'EQUAL to'} the turned model's); influences ${restRow?.max_influences}/${restRow?.mean_influences} turned, ${plainRow?.max_influences}/${plainRow?.mean_influences} plain; cloth at the pivot: mesh_report.json ${rigJsonText(pivot536.meshReport) === rigJsonText(plain.meshReport) ? 'is' : 'is NOT'} the plain build's byte for byte`,
      'issue #536: a consumer that diffs two reports must see a bone change only when the binding changed, so every mode names what the emitted model binds — the turn\'s twins here, read off the written attachment after the turn — the reading remesh --delta already took; renaming a bone moves no count, and a rig the turn does not rebind reads back the names it always wrote',
    );

    // Names the turn needs, taken; and a part at the pivot depth, which stays.
    const twinTaken = refusals(() => buildRig(parseConfig(withTurn(TURN, (c) => (c.bones as unknown[]).push({ name: 'turn_eye_eye', parent: 'body', at: [20, 20] }))), rigParts(), rigImages()));
    const cTaken = refusals(() => buildRig(parseConfig(withTurn(TURN, (c) => (c.constraints as unknown[]).push({ type: 'transform', name: 'turn_eye', bones: ['eye'], source: 'body' }))), rigParts(), rigImages()));
    const atPivot = buildRig(parseConfig(withTurn({ pivot: 0.6, depths: { cloth: 0.6, eye: 0.2 } })), rigParts(), rigImages());
    const pivotAdded = atPivot.rig.bones.slice(plain.rig.bones.length).map((b) => b.name);
    say(
      'RG89_A_NAME_THE_TURN_NEEDS_THAT_IS_TAKEN_IS_REFUSED_BY_NAME_AND_A_PART_AT_THE_PIVOT_DEPTH_STAYS',
      twinTaken?.problems.length === 1 &&
        twinTaken.problems[0].code === 'RIG_TURN_NAME_FREE' &&
        twinTaken.problems[0].object === 'bone "turn_eye_eye"' &&
        cTaken?.problems.length === 1 &&
        cTaken.problems[0].code === 'RIG_TURN_NAME_FREE' &&
        cTaken.problems[0].object === 'transform constraint "turn_eye"' &&
        JSON.stringify(pivotAdded) === JSON.stringify(['turn', 'turn_eye_eye']) &&
        (atPivot.rig.constraints ?? []).filter((c) => c.type === 'transform').length === 1 &&
        turnLine(atPivot.turn ?? []).includes('cloth stays (depth 0.6, the pivot\'s)'),
      `a config bone "turn_eye_eye" -> ${codes(twinTaken)}: ${twinTaken?.problems[0]?.object ?? ''}; a config transform "turn_eye" -> ${codes(cTaken)}: ${cTaken?.problems[0]?.object ?? ''}; pivot 0.6 = cloth's depth -> added ${pivotAdded.join(', ')}; ${turnLine(atPivot.turn ?? []).trim()}`,
      'issue #251: a twin or a constraint the turn writes under a name the rig already holds would shadow it, so it is refused by name; a part at the pivot depth travels 0 of the dial and is said to stay rather than given a twin that does nothing',
    );

    const probeRig90 = {
      bones: [
        { name: 'root', x: 0, y: 0 },
        { name: 'head', parent: 'root', x: 2, y: 945 },
        { name: 'eye_r', parent: 'head', x: -21.9, y: 53.3 },
        { name: 'eye_l', parent: 'head', x: 21.1, y: 52.8 },
        { name: 'nose', parent: 'head', x: 0.5, y: 39.2 },
      ],
      skins: {
        default: {
          face: { face: { image: 'face.png', x: -1, y: 49 } },
        },
      },
      invariants: { meshSlots: 0, meshTriangles: 0 },
    };
    const noSliderRig90 = structuredClone(probeRig90);
    const noSliderMot90 = { animations: { idle: { duration: 1, tracks: [] } } };
    applyFaceSurfaceDeform(noSliderRig90, noSliderMot90);
    const sliderRig90 = structuredClone(probeRig90);
    const featDepthYaw90 = { eye_r: 36, eye_l: 36, nose: 50 };
    const featDepthPitch90 = { eye_r: 34, eye_l: 34, nose: 46 };
    const sliderMot90: { groups: Record<string, string[]>; animations: Record<string, unknown> } = {
      groups: { features: ['eye_r', 'eye_l', 'nose'] },
      animations: {
        tilt: {
          duration: 2.5,
          tracks: [
            { group: 'features', property: 'translatey', keys: [{ t: 0, derive: { kind: 'pitch', degrees: -25, about: 48, depth: featDepthPitch90 } }, { t: 1.25, v: [0] }, { t: 2.0, derive: { kind: 'pitch', degrees: 15, about: 48, depth: featDepthPitch90 } }, { t: 2.5, derive: { kind: 'pitch', degrees: 25, about: 48, depth: featDepthPitch90 } }] },
            { group: 'features', property: 'scaley', keys: [{ t: 0, v: [0.9] }, { t: 1.25, v: [1] }, { t: 2.0, v: [0.9] }, { t: 2.5, v: [0.85] }] },
          ],
        },
        turn: {
          duration: 3.0,
          tracks: [
            { group: 'features', property: 'translatex', keys: [{ t: 0, derive: { kind: 'yaw', degrees: -30, about: -1.5, depth: featDepthYaw90 } }, { t: 1.5, v: [0] }, { t: 2.25, derive: { kind: 'yaw', degrees: 15, about: -1.5, depth: featDepthYaw90 } }, { t: 3.0, derive: { kind: 'yaw', degrees: 30, about: -1.5, depth: featDepthYaw90 } }] },
            { group: 'features', property: 'scalex', keys: [{ t: 0, v: [0.9] }, { t: 1.5, v: [1] }, { t: 2.25, v: [0.9] }, { t: 3.0, v: [0.85] }] },
          ],
        },
      },
    };
    // Populate scalex/scaley derive metadata on the non-zero keys so applyFaceSurfaceDeform evaluates them alongside translate.
    for (const tr of (sliderMot90.animations.tilt as { tracks: Array<{ property: string; keys: Array<{ t: number; v?: unknown; derive?: unknown }> }> }).tracks) {
      if (tr.property === 'scaley') {
        tr.keys = [
          { t: 0, derive: { kind: 'pitch', degrees: -25, about: 48, depth: featDepthPitch90 } },
          { t: 1.25, v: [1] },
          { t: 2.0, derive: { kind: 'pitch', degrees: 15, about: 48, depth: featDepthPitch90 } },
          { t: 2.5, derive: { kind: 'pitch', degrees: 25, about: 48, depth: featDepthPitch90 } },
        ];
      }
    }
    for (const tr of (sliderMot90.animations.turn as { tracks: Array<{ property: string; keys: Array<{ t: number; v?: unknown; derive?: unknown }> }> }).tracks) {
      if (tr.property === 'scalex') {
        tr.keys = [
          { t: 0, derive: { kind: 'yaw', degrees: -30, about: -1.5, depth: featDepthYaw90 } },
          { t: 1.5, v: [1] },
          { t: 2.25, derive: { kind: 'yaw', degrees: 15, about: -1.5, depth: featDepthYaw90 } },
          { t: 3.0, derive: { kind: 'yaw', degrees: 30, about: -1.5, depth: featDepthYaw90 } },
        ];
      }
    }
    const rawSliderMot90 = structuredClone(sliderMot90);
    applyFaceSurfaceDeform(sliderRig90, sliderMot90);
    const faceMesh90 = sliderRig90.skins.default.face.face as unknown as { type: string; weights: unknown[]; triangles: unknown[]; hull: number };
    const tiltDef90 = (sliderMot90.animations.tilt as { deform: Array<{ slot: string; keys: Array<{ t: number; vertices?: number[] }> }> }).deform;
    const turnDef90 = (sliderMot90.animations.turn as { deform: Array<{ slot: string; keys: Array<{ t: number; vertices?: number[] }> }> }).deform;
    const turnTracks90 = (sliderMot90.animations.turn as { tracks: Array<{ group?: string; property: string; keys: Array<{ t: number; v?: number[] | Record<string, number[]> }> }> }).tracks;
    const turnTx90 = turnTracks90.find((tr) => tr.group === 'features' && tr.property === 'translatex');
    const turnSx90 = turnTracks90.find((tr) => tr.group === 'features' && tr.property === 'scalex');
    const tx30 = (turnTx90?.keys[3]?.v ?? {}) as Record<string, number[]>;
    const sx30 = (turnSx90?.keys[3]?.v ?? {}) as Record<string, number[]>;
    const eyeRSx30 = sx30.eye_r?.[0] ?? 1;
    const eyeLSx30 = sx30.eye_l?.[0] ?? 1;
    const eyeRDx30 = tx30.eye_r?.[0] ?? 0;
    const eyeLDx30 = tx30.eye_l?.[0] ?? 0;
    const noseDx30 = tx30.nose?.[0] ?? 0;
    const [plateLeftDx30] = evalYawFaceSurface(-54, 53.3, 30, 106, 128, -1, 48);
    const [plateRightDx30] = evalYawFaceSurface(52, 52.8, 30, 106, 128, -1, 48);
    const plateMinX30 = -54 + plateLeftDx30;
    const plateMaxX30 = 52 + plateRightDx30;
    const eyeRLeftEdge30 = -21.9 + eyeRDx30 - 24 * eyeRSx30;
    const eyeLRightEdge30 = 21.1 + eyeLDx30 + 24 * eyeLSx30;
    say(
      'RG90_FACE_SURFACE_DEFORM_PROMOTES_THE_FACE_REGION_TO_A_5X5_MESH_AND_KEYS_SLIDER_DEFORMS_WHILE_LEAVING_NON_SLIDER_BUILDS_BYTE_IDENTICAL',
      JSON.stringify(noSliderRig90) === JSON.stringify(probeRig90) &&
        faceMesh90.type === 'mesh' &&
        faceMesh90.weights.length === 25 &&
        faceMesh90.triangles.length === 96 &&
        faceMesh90.hull === 16 &&
        sliderRig90.invariants.meshSlots === 1 &&
        sliderRig90.invariants.meshTriangles === 32 &&
        tiltDef90[0]?.slot === 'face' &&
        tiltDef90[0]?.keys[2]?.vertices === undefined &&
        (tiltDef90[0]?.keys[3]?.vertices?.length ?? 0) === 50 &&
        turnDef90[0]?.slot === 'face' &&
        turnDef90[0]?.keys[2]?.vertices === undefined &&
        (turnDef90[0]?.keys[3]?.vertices?.length ?? 0) === 50,
      `without slider derive: rig unchanged=${JSON.stringify(noSliderRig90) === JSON.stringify(probeRig90)}; with slider derive: face mesh vertices=${faceMesh90.weights.length}, triangles=${faceMesh90.triangles.length / 3}, hull=${faceMesh90.hull}, tilt0 vertices=${String(tiltDef90[0]?.keys[2]?.vertices)}, tilt+15 floats=${tiltDef90[0]?.keys[3]?.vertices?.length ?? 0}, turn+15 floats=${turnDef90[0]?.keys[3]?.vertices?.length ?? 0}`,
      'issue #436: applyFaceSurfaceDeform promotes the face region on head to the 5x5 grid mesh and populates tilt and turn deform keys at Set B x2.5 while leaving rest (dial 0) and non-slider builds untouched',
    );
    say(
      'RG141_FACE_SURFACE_DEFORM_SAMPLES_FEATURES_FROM_THE_PLATE_FIELD_WITH_FORESHORTENING_AND_CONTAINMENT',
      JSON.stringify(turnTx90?.keys[1]) === JSON.stringify({ t: 1.5, v: [0] }) &&
        JSON.stringify(turnSx90?.keys[1]) === JSON.stringify({ t: 1.5, v: [1] }) &&
        eyeRSx30 < 0.65 &&
        eyeLSx30 > 1.0 &&
        Math.abs(noseDx30) > Math.abs(eyeRDx30) &&
        eyeRLeftEdge30 >= plateMinX30 &&
        eyeLRightEdge30 <= plateMaxX30,
      `dial 0: tx=${JSON.stringify(turnTx90?.keys[1]?.v)}, sx=${JSON.stringify(turnSx90?.keys[1]?.v)}; yaw +30: eye_r (far) dx=${eyeRDx30}, sx=${eyeRSx30} (left edge ${pyRound(eyeRLeftEdge30, 2)} >= plate ${pyRound(plateMinX30, 2)}); eye_l (near) dx=${eyeLDx30}, sx=${eyeLSx30} (right edge ${pyRound(eyeLRightEdge30, 2)} <= plate ${pyRound(plateMaxX30, 2)}); nose dx=${noseDx30}`,
      'issue #468: features ride the face plate deform field across their span, narrowing on the far side and widening slightly on the near side while staying inside the deformed plate bounds across the rated band',
    );

    // Issue #472: without an alternate face set, applyFaceSurfaceDeform prepends yaw_clamp ([-15, 15]) and pitch_clamp
    // ([-12, 12]) before the yaw and pitch slider constraints; with hasAlternateFaceSet: true, no clamp constraints are
    // added and sets.json records threshold: { yaw: 15, pitch: 12 }.
    const clampProbeRig = {
      ...structuredClone(probeRig90),
      bones: [
        ...structuredClone(probeRig90.bones),
        { name: 'yaw_dial', parent: 'root', x: 0, y: 0 },
        { name: 'pitch_dial', parent: 'root', x: 0, y: 0 },
      ],
      constraints: [
        { name: 'yaw', type: 'slider', bone: 'yaw_dial', property: 'rotate', from: -15, scale: 1 / 16, animation: 'turn' },
        { name: 'pitch', type: 'slider', bone: 'pitch_dial', property: 'rotate', from: -12, scale: 1 / 16, animation: 'tilt' },
      ] as Array<Record<string, unknown>>,
    };
    const clampRigSingle = structuredClone(clampProbeRig);
    const clampMotSingle = structuredClone(rawSliderMot90);
    applyFaceSurfaceDeform(clampRigSingle, clampMotSingle, { hasAlternateFaceSet: false });
    const clampRigAlt = structuredClone(clampProbeRig);
    const clampMotAlt = structuredClone(rawSliderMot90);
    applyFaceSurfaceDeform(clampRigAlt, clampMotAlt, { hasAlternateFaceSet: true });
    const cNamesSingle = clampRigSingle.constraints.map((c) => c.name);
    const cNamesAlt = clampRigAlt.constraints.map((c) => c.name);
    const yawClamp142 = clampRigSingle.constraints.find((c) => c.name === 'yaw_clamp') as { clamp?: boolean; properties?: { rotate?: { offset?: number; to?: { rotate?: { offset?: number; max?: number } } } } } | undefined;
    const pitchClamp142 = clampRigSingle.constraints.find((c) => c.name === 'pitch_clamp') as { clamp?: boolean; properties?: { rotate?: { offset?: number; to?: { rotate?: { offset?: number; max?: number } } } } } | undefined;
    say(
      'RG142_SINGLE_PLATE_FACE_DEFORM_CLAMPS_YAW_AND_PITCH_TO_15_AND_12_AND_ALTERNATE_FACE_SET_OMITS_CLAMPS',
      JSON.stringify(cNamesSingle) === JSON.stringify(['yaw_clamp', 'yaw', 'pitch_clamp', 'pitch']) &&
        JSON.stringify(cNamesAlt) === JSON.stringify(['yaw', 'pitch']) &&
        yawClamp142?.clamp === true &&
        yawClamp142.properties?.rotate?.offset === -15 &&
        yawClamp142.properties?.rotate?.to?.rotate?.max === 15 &&
        pitchClamp142?.clamp === true &&
        pitchClamp142.properties?.rotate?.offset === -12 &&
        pitchClamp142.properties?.rotate?.to?.rotate?.max === 12 &&
        JSON.stringify(clampMotSingle) === JSON.stringify(clampMotAlt) &&
        JSON.stringify(FACE_RATED_BAND) === JSON.stringify({ yaw: 15, pitch: 12 }),
      `single-plate constraints: ${JSON.stringify(cNamesSingle)} (yaw_clamp [-15,15], pitch_clamp [-12,12]); with alternate face set: ${JSON.stringify(cNamesAlt)}; motion inside band byte-identical: ${JSON.stringify(clampMotSingle) === JSON.stringify(clampMotAlt)}`,
      'issue #472: driving a single-plate rig past ±15° yaw or ±12° pitch clamps at the rated boundary via yaw_clamp and pitch_clamp while leaving poses inside the band byte-identical; an alternate face set omits the clamps',
    );

    // Issue #477: an authored ears translatex track in turn has its derive.depth honoured (within 1 rig px of the depth
    // rule (coord - about) * (cos(rad) - 1) - (depth - carried) * sin(rad)), dial 0 is byte-identical, an out-of-range
    // ear depth is refused by CONFIG_TURN_EAR_DEPTH_RANGE, and the mutant that drops the authored ears track fails Bar 1.
    const earProbeRig = {
      ...structuredClone(probeRig90),
      bones: [
        ...structuredClone(probeRig90.bones),
        { name: 'ear_r', parent: 'head', x: -51, y: 32 },
        { name: 'ear_l', parent: 'head', x: 47.5, y: 32 },
      ],
    };
    const earMotHonoured = structuredClone(rawSliderMot90);
    earMotHonoured.groups.ears = ['ear_r', 'ear_l'];
    (earMotHonoured.animations.turn as { tracks: Array<Record<string, unknown>> }).tracks.push({
      group: 'ears',
      property: 'translatex',
      keys: [
        { t: 0, derive: { kind: 'yaw', degrees: -15, about: -1.5, depth: { ear_r: -14, ear_l: -14 } } },
        { t: 1.5, v: [0] },
        { t: 2.25, derive: { kind: 'yaw', degrees: 15, about: -1.5, depth: { ear_r: -14, ear_l: -14 } } },
      ],
    });
    const earRigHonoured = structuredClone(earProbeRig);
    applyFaceSurfaceDeform(earRigHonoured, earMotHonoured);
    const earTrack143 = (earMotHonoured.animations.turn as { tracks: Array<{ group?: string; property: string; keys: Array<{ t: number; v?: number[] | Record<string, number[]> }> }> }).tracks.find(
      (tr) => tr.group === 'ears' && tr.property === 'translatex',
    );
    const expectedEarDepthRule = (coord: number, about: number, depth: number, deg: number): number => {
      const rad = (deg * Math.PI) / 180;
      const val = (coord - about) * (Math.cos(rad) - 1) - depth * Math.sin(rad);
      return Math.round(val * 1e6) / 1e6;
    };
    const expRM15 = expectedEarDepthRule(-51, -1.5, -14, -15);
    const expLM15 = expectedEarDepthRule(47.5, -1.5, -14, -15);
    const expRP15 = expectedEarDepthRule(-51, -1.5, -14, 15);
    const expLP15 = expectedEarDepthRule(47.5, -1.5, -14, 15);
    const gotM15 = (earTrack143?.keys[0]?.v ?? {}) as Record<string, number[]>;
    const got0 = earTrack143?.keys[1]?.v;
    const gotP15 = (earTrack143?.keys[2]?.v ?? {}) as Record<string, number[]>;
    const bar1Honoured =
      Math.abs((gotM15.ear_r?.[0] ?? 999) - expRM15) <= 1 &&
      Math.abs((gotM15.ear_l?.[0] ?? 999) - expLM15) <= 1 &&
      Math.abs((gotP15.ear_r?.[0] ?? 999) - expRP15) <= 1 &&
      Math.abs((gotP15.ear_l?.[0] ?? 999) - expLP15) <= 1;

    // Mutant: restore the dropping behaviour (remove the authored ears translatex track so the fallback runs).
    const earRigMutant = structuredClone(earProbeRig);
    const earMotMutant = structuredClone(rawSliderMot90);
    applyFaceSurfaceDeform(earRigMutant, earMotMutant);
    const mutEarLTrack = (earMotMutant.animations.turn as { tracks: Array<{ bone?: string; property: string; keys: Array<{ t: number; v?: number[] }> }> }).tracks.find(
      (tr) => tr.bone === 'ear_l' && tr.property === 'translatex',
    );
    const mutEarLP15 = mutEarLTrack?.keys[2]?.v?.[0] ?? 0;
    const bar1MutantPasses = Math.abs(mutEarLP15 - expLP15) <= 1;

    // Out-of-range ear depth handed directly to applyFaceSurfaceDeform is refused by CONFIG_TURN_EAR_DEPTH_RANGE.
    const earBadMot143 = structuredClone(rawSliderMot90);
    (earBadMot143.animations.turn as { tracks: Array<Record<string, unknown>> }).tracks.push({
      group: 'ears',
      property: 'translatex',
      keys: [{ t: 0, derive: { kind: 'yaw', degrees: -15, depth: 25 } }, { t: 1.5, v: [0] }],
    });
    const earBadRef143 = refusals(() => applyFaceSurfaceDeform(structuredClone(earProbeRig), earBadMot143));
    say(
      'RG143_TURN_HONOURS_AUTHORED_EAR_DEPTH_WITHIN_ONE_RIG_PX_AND_MUTANT_DROPPING_IT_FAILS_BAR_ONE',
      bar1Honoured &&
        JSON.stringify(got0) === JSON.stringify([0]) &&
        !bar1MutantPasses &&
        earBadRef143 !== null &&
        earBadRef143.problems.length === 1 &&
        earBadRef143.problems[0]?.code === 'CONFIG_TURN_EAR_DEPTH_RANGE',
      `honoured (-14): yaw -15 ear_r=${gotM15.ear_r?.[0]} (rule ${expRM15}), ear_l=${gotM15.ear_l?.[0]} (rule ${expLM15}); yaw +15 ear_r=${gotP15.ear_r?.[0]} (rule ${expRP15}), ear_l=${gotP15.ear_l?.[0]} (rule ${expLP15}); dial 0=${JSON.stringify(got0)}; mutant dropped ear_l at +15=${mutEarLP15} (err ${pyRound(Math.abs(mutEarLP15 - expLP15), 4)} px > 1 px, bar 1=${bar1MutantPasses}); depth 25 -> ${earBadRef143?.problems[0]?.code ?? 'none'}`,
      'issue #477: applyFaceSurfaceDeform honours the authored ears derive.depth via the depth rule, keeps dial 0 byte-identical, refuses an out-of-range ear depth by CONFIG_TURN_EAR_DEPTH_RANGE, and fails bar 1 when the dropping mutant is restored',
    );

    // Issue #478: headTurnPivot computes the opaque_px-weighted mean over the head parts (ignoring torso/skirt depths
    // that pull the whole-body turn.pivot in front of the face), hair_back behind headPivot counter-translates opposite
    // to the irises to conserve the head silhouette width (|Δw| <= 2%) while the crown of hair_front stays put, and
    // flipping the back-layer sign (flipBackLayerSignMutant) fails Bar 2 and collapses the silhouette width.
    const turnLook144 = {
      pivot: 0.436252, // whole-body pivot pulled in front of face (0.50636) by torso/arms
      depths: {
        hair_front: 0.411035,
        face: 0.50636,
        hairpin: 0.785,
        hair_back: 0.712119,
        topwear: 0.25,
      },
    };
    const opaquePx144 = {
      hair_front: 112640,
      face: 162163,
      hairpin: 18400,
      hair_back: 189440,
      topwear: 500000,
    };
    const hp144 = headTurnPivot(turnLook144, undefined, opaquePx144) ?? 0;
    const hbFrac144 = headTurnFraction(turnLook144, 'hair_back', undefined, opaquePx144) ?? 0;
    const hpFrac144 = headTurnFraction(turnLook144, 'hairpin', undefined, opaquePx144) ?? 0;

    // Build a probe rig with face, hair_front (crown + bang vertices), hair_back (extending slightly past the cheeks so
    // the combined head outline spans max(face, hair_back)), and hairpin on head.
    const headMeshWeights = (pts: Array<[number, number]>): Array<{ bone: string; weight: number; x: number; y: number }> =>
      pts.map(([x, y]) => ({ bone: 'head', weight: 1, x, y }));
    const hbRestPts144: Array<[number, number]> = [
      [-55, 80],
      [53, 80],
      [-55, 48],
      [53, 48],
      [-45, 10],
      [43, 10],
    ];
    const hfRestPts144: Array<[number, number]> = [
      [-30, 112], // top of crown (above hyCrownStart = 48 + (24/128)*128 = 72)
      [28, 112],
      [-40, 48],  // mid-face bang
      [38, 48],
    ];
    const rig144Base = {
      ...structuredClone(probeRig90),
      bones: [
        ...structuredClone(probeRig90.bones),
        { name: 'hairpin_r', parent: 'head', x: -48, y: 78 },
        { name: 'hairpin_l', parent: 'head', x: 46, y: 78 },
      ],
      skins: {
        default: {
          face: { face: { image: 'face.png', x: -1, y: 48, width: 106, height: 128 } },
          hair_front: {
            hair_front: {
              type: 'mesh' as const,
              image: 'hair_front.png',
              width: 100,
              height: 100,
              uvs: [0, 0, 1, 0, 0, 1, 1, 1],
              triangles: [0, 2, 1, 1, 2, 3],
              weights: [headMeshWeights([hfRestPts144[0]!]), headMeshWeights([hfRestPts144[1]!]), headMeshWeights([hfRestPts144[2]!]), headMeshWeights([hfRestPts144[3]!])],
              hull: 4,
            },
          },
          hair_back: {
            hair_back: {
              type: 'mesh' as const,
              image: 'hair_back.png',
              width: 108,
              height: 70,
              uvs: [0, 0, 1, 0, 0, 0.5, 1, 0.5, 0, 1, 1, 1],
              triangles: [0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5],
              weights: hbRestPts144.map((pt) => headMeshWeights([pt])),
              hull: 6,
            },
          },
          hairpin: {
            hairpin: {
              type: 'mesh' as const,
              image: 'hairpin.png',
              width: 94,
              height: 20,
              uvs: [0, 0, 1, 0, 0, 1],
              triangles: [0, 1, 2],
              weights: [
                [{ bone: 'hairpin_r', weight: 1, x: 0, y: 0 }],
                [{ bone: 'hairpin_l', weight: 1, x: 0, y: 0 }],
                [{ bone: 'head', weight: 1, x: -1, y: 78 }],
              ],
              hull: 3,
            },
          },
        },
      },
      invariants: { meshSlots: 3, meshTriangles: 7 },
    };
    const mot144Base = structuredClone(rawSliderMot90);
    // Replace turn keys with [-15, 0, +15] to measure at the rated ±15° yaw boundary.
    for (const tr of (mot144Base.animations.turn as { tracks: Array<{ property: string; keys: Array<Record<string, unknown>> }> }).tracks) {
      if (tr.property === 'translatex') {
        tr.keys = [
          { t: 0, derive: { kind: 'yaw', degrees: -15, about: -1, depth: featDepthYaw90 } },
          { t: 1.5, v: [0] },
          { t: 3.0, derive: { kind: 'yaw', degrees: 15, about: -1, depth: featDepthYaw90 } },
        ];
      } else if (tr.property === 'scalex') {
        tr.keys = [
          { t: 0, derive: { kind: 'yaw', degrees: -15, about: -1, depth: featDepthYaw90 } },
          { t: 1.5, v: [1] },
          { t: 3.0, derive: { kind: 'yaw', degrees: 15, about: -1, depth: featDepthYaw90 } },
        ];
      }
    }

    const rig144 = structuredClone(rig144Base);
    const mot144 = structuredClone(mot144Base);
    applyFaceSurfaceDeform(rig144, mot144, { turn: turnLook144, partAreas: opaquePx144, requireTurn: true });

    const rig144Mut = structuredClone(rig144Base);
    const mot144Mut = structuredClone(mot144Base);
    applyFaceSurfaceDeform(rig144Mut, mot144Mut, {
      turn: turnLook144,
      partAreas: opaquePx144,
      requireTurn: true,
      flipBackLayerSignMutant: true,
    });

    const missingTurnRef144 = refusals(() =>
      applyFaceSurfaceDeform(structuredClone(rig144Base), structuredClone(mot144Base), { requireTurn: true }),
    );

    const getTurnDeform144 = (mot: typeof mot144, slot: string) =>
      (mot.animations.turn as { deform: Array<{ slot: string; keys: Array<{ t: number; vertices?: number[] }> }> }).deform.find((d) => d.slot === slot);
    const faceWeights144 = (rig144.skins.default.face.face as unknown as { weights: Array<Array<{ x: number; y: number }>> }).weights;
    const restFaceXs144 = faceWeights144.map((w) => w[0]!.x);
    const restHbXs144 = hbRestPts144.map((p) => p[0]);
    const restMinX144 = Math.min(...restFaceXs144, ...restHbXs144);
    const restMaxX144 = Math.max(...restFaceXs144, ...restHbXs144);
    const restWidth144 = restMaxX144 - restMinX144;

    const measureHeadOutlineWidthPct = (mot: typeof mot144, keyIdx: number): number => {
      const fVerts = getTurnDeform144(mot, 'face')?.keys[keyIdx]?.vertices ?? [];
      const hbVerts = getTurnDeform144(mot, 'hair_back')?.keys[keyIdx]?.vertices ?? [];
      const fXs = restFaceXs144.map((rx, i) => rx + (fVerts[i * 2] ?? 0));
      const hbXs = restHbXs144.map((rx, i) => rx + (hbVerts[i * 2] ?? 0));
      const minX = Math.min(...fXs, ...hbXs);
      const maxX = Math.max(...fXs, ...hbXs);
      return (((maxX - minX) - restWidth144) / restWidth144) * 100;
    };
    const meanDx = (verts: number[] | undefined): number => {
      if (!verts || verts.length === 0) return 0;
      let s = 0;
      const n = verts.length / 2;
      for (let i = 0; i < n; i++) s += verts[i * 2]!;
      return s / n;
    };

    const dwM15 = measureHeadOutlineWidthPct(mot144, 0);
    const dwP15 = measureHeadOutlineWidthPct(mot144, 2);

    const featTx144 = (mot144.animations.turn as { tracks: Array<{ group?: string; property: string; keys: Array<{ v?: Record<string, number[]> }> }> }).tracks.find(
      (tr) => tr.group === 'features' && tr.property === 'translatex',
    );
    const irisDxM15 = ((featTx144?.keys[0]?.v?.eye_r?.[0] ?? 0) + (featTx144?.keys[0]?.v?.eye_l?.[0] ?? 0)) / 2;
    const irisDxP15 = ((featTx144?.keys[2]?.v?.eye_r?.[0] ?? 0) + (featTx144?.keys[2]?.v?.eye_l?.[0] ?? 0)) / 2;
    const hbDxM15 = meanDx(getTurnDeform144(mot144, 'hair_back')?.keys[0]?.vertices);
    const hbDxP15 = meanDx(getTurnDeform144(mot144, 'hair_back')?.keys[2]?.vertices);
    const hpDxM15 = meanDx(getTurnDeform144(mot144, 'hairpin')?.keys[0]?.vertices);
    const hpDxP15 = meanDx(getTurnDeform144(mot144, 'hairpin')?.keys[2]?.vertices);
    const mutHbDxM15 = meanDx(getTurnDeform144(mot144Mut, 'hair_back')?.keys[0]?.vertices);
    const mutHbDxP15 = meanDx(getTurnDeform144(mot144Mut, 'hair_back')?.keys[2]?.vertices);

    // Crown vertices are indices 0 and 1 of hair_front (at hy = 112 >= hyCrownStart = 72).
    const hfVertsM15 = getTurnDeform144(mot144, 'hair_front')?.keys[0]?.vertices ?? [];
    const crownDxM15 = ((hfVertsM15[0] ?? 0) + (hfVertsM15[2] ?? 0)) / 2;
    const bangDxM15 = ((hfVertsM15[4] ?? 0) + (hfVertsM15[6] ?? 0)) / 2;

    const dial0Empty144 =
      getTurnDeform144(mot144, 'face')?.keys[1]?.vertices === undefined &&
      getTurnDeform144(mot144, 'hair_front')?.keys[1]?.vertices === undefined &&
      getTurnDeform144(mot144, 'hair_back')?.keys[1]?.vertices === undefined &&
      getTurnDeform144(mot144, 'hairpin')?.keys[1]?.vertices === undefined;

    const bar1Pass144 = Math.abs(dwM15) <= 2.0 && Math.abs(dwP15) <= 2.0;
    const bar2Pass144 =
      irisDxM15 * hbDxM15 < 0 &&
      irisDxP15 * hbDxP15 < 0 &&
      irisDxM15 * hpDxM15 < 0 &&
      irisDxP15 * hpDxP15 < 0 &&
      Math.abs(hbDxM15) >= 3.0 &&
      Math.abs(hbDxP15) >= 3.0 &&
      Math.abs(crownDxM15) === 0 &&
      Math.abs(bangDxM15) > 3.0;
    const mutBar2Pass144 = irisDxM15 * mutHbDxM15 < 0 && irisDxP15 * mutHbDxP15 < 0;

    say(
      'RG144_HEAD_TURN_PIVOT_MOVES_HAIR_BACK_AND_HAIRPIN_AGAINST_THE_FACE_CONSERVING_HEAD_WIDTH_WHILE_MUTANT_FAILS_BAR_TWO',
      hp144 > turnLook144.depths.face &&
        hbFrac144 < -0.4 &&
        hpFrac144 < hbFrac144 &&
        bar1Pass144 &&
        bar2Pass144 &&
        dial0Empty144 &&
        !mutBar2Pass144 &&
        missingTurnRef144 !== null &&
        missingTurnRef144.problems[0]?.code === 'CONFIG_TURN_REQUIRED' &&
        DEFAULT_HEAD_TURN_PARTS.includes('hair_back'),
      `headPivot=${pyRound(hp144, 6)} (vs body pivot ${turnLook144.pivot}, face ${turnLook144.depths.face}); frac hair_back=${pyRound(hbFrac144, 4)}, hairpin=${pyRound(hpFrac144, 4)}; width Δw: -15°=${pyRound(dwM15, 2)}%, +15°=${pyRound(dwP15, 2)}%; yaw -15°: iris=${pyRound(irisDxM15, 2)}, hair_back=${pyRound(hbDxM15, 2)}, hairpin=${pyRound(hpDxM15, 2)}, crown=${pyRound(crownDxM15, 2)}, bang=${pyRound(bangDxM15, 2)}; mutant hair_back=${pyRound(mutHbDxM15, 2)} / ${pyRound(mutHbDxP15, 2)} (bar2=${mutBar2Pass144}); missing turn -> ${missingTurnRef144?.problems[0]?.code ?? 'none'}`,
      'issue #478: headTurnPivot weights only the head parts so hair_back and hairpin behind the head pivot counter-translate opposite to the irises, keeping head outline width within ±2% and the crown stationary while the sign-flip mutant fails Bar 2',
    );

    // RG145 — issue #479: cylinder projection slides irises within ±20% of cylinderYawDx, widens the trailing cheek
    // strip >= 1.10x, holds the leading jaw edge at 0 px (<= 3 px), scales with configured radius, and the flat-table
    // mutant (flatYawTableMutant: true) fails both Bar 1 and Bar 2.
    const rDefault145 = turnSurfaceRadius(turnLook144, 106);
    const rCustom145 = turnSurfaceRadius({ ...turnLook144, surface: { radius: 80 } }, 106);
    const rig145Flat = structuredClone(rig144Base);
    const mot145Flat = structuredClone(mot144Base);
    applyFaceSurfaceDeform(rig145Flat, mot145Flat, {
      turn: turnLook144,
      partAreas: opaquePx144,
      requireTurn: true,
      flatYawTableMutant: true,
    });
    const rig145Rad80 = structuredClone(rig144Base);
    const mot145Rad80 = structuredClone(mot144Base);
    applyFaceSurfaceDeform(rig145Rad80, mot145Rad80, {
      turn: { ...turnLook144, surface: { radius: 80 } },
      partAreas: opaquePx144,
      requireTurn: true,
    });

    const cylIrisM15 = 0.5 * (cylinderYawDx(-21 - (-1), -15, rDefault145) + cylinderYawDx(21 - (-1), -15, rDefault145));
    const cylIrisP15 = 0.5 * (cylinderYawDx(-21 - (-1), 15, rDefault145) + cylinderYawDx(21 - (-1), 15, rDefault145));
    const errCylM15Pct = Math.abs((irisDxM15 - cylIrisM15) / cylIrisM15) * 100;
    const errCylP15Pct = Math.abs((irisDxP15 - cylIrisP15) / cylIrisP15) * 100;

    const featTxFlat145 = (mot145Flat.animations.turn as { tracks: Array<{ group?: string; property: string; keys: Array<{ v?: Record<string, number[]> }> }> }).tracks.find(
      (tr) => tr.group === 'features' && tr.property === 'translatex',
    );
    const flatIrisDxM15 = ((featTxFlat145?.keys[0]?.v?.eye_r?.[0] ?? 0) + (featTxFlat145?.keys[0]?.v?.eye_l?.[0] ?? 0)) / 2;
    const flatIrisDxP15 = ((featTxFlat145?.keys[2]?.v?.eye_r?.[0] ?? 0) + (featTxFlat145?.keys[2]?.v?.eye_l?.[0] ?? 0)) / 2;
    const errFlatM15Pct = Math.abs((flatIrisDxM15 - cylIrisM15) / cylIrisM15) * 100;
    const errFlatP15Pct = Math.abs((flatIrisDxP15 - cylIrisP15) / cylIrisP15) * 100;

    const featTxRad80 = (mot145Rad80.animations.turn as { tracks: Array<{ group?: string; property: string; keys: Array<{ v?: Record<string, number[]> }> }> }).tracks.find(
      (tr) => tr.group === 'features' && tr.property === 'translatex',
    );
    const rad80IrisDxP15 = ((featTxRad80?.keys[2]?.v?.eye_r?.[0] ?? 0) + (featTxRad80?.keys[2]?.v?.eye_l?.[0] ?? 0)) / 2;
    const cylIrisRad80P15 = 0.5 * (cylinderYawDx(-21 - (-1), 15, 80) + cylinderYawDx(21 - (-1), 15, 80));
    const errRad80P15Pct = Math.abs((rad80IrisDxP15 - cylIrisRad80P15) / cylIrisRad80P15) * 100;

    // buildFaceGrid indices: r=2 (mid-cheek) has c=0->14, c=1->19, c=3->21, c=4->6; r=3 (jaw) has c=0->13, c=4->7.
    const measureCheekAndJaw145 = (mot: typeof mot144, keyIdx: number, yawDeg: number) => {
      const fVerts = getTurnDeform144(mot, 'face')?.keys[keyIdx]?.vertices ?? [];
      const xAt = (idx: number) => restFaceXs144[idx]! + (fVerts[idx * 2] ?? 0);
      if (yawDeg > 0) {
        const restStrip = restFaceXs144[6]! - restFaceXs144[21]!;
        const posedStrip = xAt(6) - xAt(21);
        const leadJawShift = Math.abs(xAt(13) - restFaceXs144[13]!);
        return { ratio: posedStrip / restStrip, leadJawShift };
      }
      const restStrip = restFaceXs144[19]! - restFaceXs144[14]!;
      const posedStrip = xAt(19) - xAt(14);
      const leadJawShift = Math.abs(xAt(7) - restFaceXs144[7]!);
      return { ratio: posedStrip / restStrip, leadJawShift };
    };
    const cylM15Cheek = measureCheekAndJaw145(mot144, 0, -15);
    const cylP15Cheek = measureCheekAndJaw145(mot144, 2, 15);
    const flatM15Cheek = measureCheekAndJaw145(mot145Flat, 0, -15);
    const flatP15Cheek = measureCheekAndJaw145(mot145Flat, 2, 15);

    const bar1Pass145 = errCylM15Pct <= 20 && errCylP15Pct <= 20 && errRad80P15Pct <= 20 && Math.abs(rad80IrisDxP15) > Math.abs(irisDxP15) * 1.3;
    const bar2Pass145 =
      cylM15Cheek.ratio >= 1.1 &&
      cylP15Cheek.ratio >= 1.1 &&
      cylM15Cheek.leadJawShift <= 3 &&
      cylP15Cheek.leadJawShift <= 3;
    const mutFailsBar1_145 = errFlatM15Pct > 20 && errFlatP15Pct > 20;
    const mutFailsBar2_145 = flatM15Cheek.ratio < 1.1 && flatP15Cheek.ratio < 1.1 && flatM15Cheek.leadJawShift > 3 && flatP15Cheek.leadJawShift > 3;

    say(
      'RG145_CYLINDER_FACE_SURFACE_SLIDES_IRIS_WIDENS_TRAILING_CHEEK_AND_HOLDS_LEADING_JAW_WHILE_FLAT_TABLE_MUTANT_FAILS',
      rDefault145 === 53 &&
        rCustom145 === 80 &&
        bar1Pass145 &&
        bar2Pass145 &&
        mutFailsBar1_145 &&
        mutFailsBar2_145,
      `R=${rDefault145} (custom=${rCustom145}); iris -15°=${pyRound(irisDxM15, 2)} vs cyl ${pyRound(cylIrisM15, 2)} (${pyRound(errCylM15Pct, 2)}%), +15°=${pyRound(irisDxP15, 2)} vs cyl ${pyRound(cylIrisP15, 2)} (${pyRound(errCylP15Pct, 2)}%), R=80 +15°=${pyRound(rad80IrisDxP15, 2)} vs cyl ${pyRound(cylIrisRad80P15, 2)} (${pyRound(errRad80P15Pct, 2)}%); cheek ratio=${pyRound(cylM15Cheek.ratio, 3)}x/${pyRound(cylP15Cheek.ratio, 3)}x, lead jaw=${pyRound(cylM15Cheek.leadJawShift, 2)}/${pyRound(cylP15Cheek.leadJawShift, 2)} px; mutant iris=${pyRound(flatIrisDxM15, 2)}/${pyRound(flatIrisDxP15, 2)} (${pyRound(errFlatM15Pct, 2)}%/${pyRound(errFlatP15Pct, 2)}%), cheek=${pyRound(flatM15Cheek.ratio, 3)}x, jaw=${pyRound(flatM15Cheek.leadJawShift, 2)} px`,
      'issue #479: cylinder projection moves irises within ±20% of cylinderYawDx for the configured radius, widens the trailing cheek >= 1.10x, holds the leading jaw <= 3 px, and the flat-table mutant fails both Bar 1 and Bar 2',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
