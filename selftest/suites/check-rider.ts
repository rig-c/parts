import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { clothRecipe, DRESS, DRESS_RIG, dressHipJoints, dressParts, HEM, HEM_BELOW } from '../../fixtures/cloth.ts';
import { RIDER_RIG, riderParts, riderRecipe } from '../../fixtures/rider.ts';
import type { ClothRecipes } from '../../src/cloth.ts';
import type { ProposeFixturePart } from '../../fixtures/propose.ts';
import { IDLE_FPS } from '../../src/motion.ts';
import { propose, DEFAULT_GRID_RULE } from '../../src/propose.ts';
import { pyRound } from '../../src/round.ts';
import { lastLines, proposalConfig, readJsonAt, readPartSet, runCli, suiteRigc, temp, wrapDegrees,
  writeProposeFixture, type RiderPose,
} from '../../selftest.ts';
import { barLine } from './check-shared.ts';

/**
 * Issue #416, built by rigc and read by `check`. CK510: the dress fixture with its ruffle hem (fixtures/cloth.ts,
 * HEM), proposed with `cloth.bottomwear.part: "dress"` and the hip from joints, builds through the gate with one set
 * of trees in rig.json and the hem weighted to the dress's links skirt0_1 and skirt1_1 alone, and `check` reads
 * TEXTURE_STRETCH PASS on it with the physics on; the planted negative, the hem under the dress's box (HEM_BELOW, on
 * no link), builds with its own trees beside the dress's and the hem weighted to them. The other bars `check` prints
 * on this figure are not this card's and are not read here: BREATH_VISIBLE reads the dress's idle heat (AUTHORING,
 * *A skirt inside topwear*), and TIP_OVER_ROOT reads the hem's two halves.
 */
function runDressRiderCheckCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const root = temp('dress-rider-check');
  try {
    const hair: ClothRecipes = { 'back hair': clothRecipe()['back hair'], 'front hair': clothRecipe()['front hair'] };
    const recipe: ClothRecipes = { ...hair, bottomwear: { chains: 2, links: 2, wind: [1, 4], gravity: [2, 8], part: 'dress' } };
    const build = (label: string, hem: ProposeFixturePart, checked: boolean): { rig: number; check: { status: number; out: string } | null; bones: string[]; hemBones: string[] } => {
      const fixture = [...dressParts(DRESS), hem];
      const parts = join(root, `parts-${label}`);
      writeProposeFixture(parts, fixture, DRESS_RIG);
      const prop = propose(readPartSet(parts), dressHipJoints(), null, DEFAULT_GRID_RULE, recipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
      const cfg = join(root, `${label}.json`);
      writeFileSync(cfg, JSON.stringify({ ...proposalConfig(fixture, prop), constraints: prop.constraints ?? [] }));
      const out = join(root, `rig-${label}`);
      const rig = runCli(['rig', '--config', cfg, '--parts', parts, '--out', out]);
      if (rig.status !== 0 || !existsSync(join(out, 'rig.json'))) return { rig: rig.status, check: null, bones: [], hemBones: [] };
      const r = JSON.parse(readFileSync(join(out, 'rig.json'), 'utf8')) as { bones: Array<{ name: string }>; skins: Record<string, Record<string, Record<string, { weights?: Array<Array<{ bone: string; weight: number }>> }>>> };
      const ws = r.skins.default?.hem?.hem?.weights ?? [];
      const hemBones = [...new Set(ws.flatMap((v) => v.filter((w) => w.weight > 0).map((w) => w.bone)))].sort();
      const check = checked ? runCli(['check', '--rig', out, '--parts', parts, '--out', join(root, `check-${label}`)]) : null;
      return { rig: rig.status, check, bones: r.bones.map((b) => b.name), hemBones };
    };
    const on = build('on', HEM, true);
    const below = build('below', HEM_BELOW, false);
    const trees = (bones: readonly string[]): string => [...new Set(bones.filter((b) => /^skirt.*_\d+$/.test(b)).map((b) => b.replace(/\d+$/, '')))].join(',');
    const stretch = on.check === null ? 'check not run' : barLine(on.check.out, 'TEXTURE_STRETCH', 120);
    say(
      'CK510_THE_HEM_ON_THE_DECLARED_DRESS_BUILDS_ON_ONE_SET_OF_TREES_WEIGHTED_TO_THE_DRESS_S_LINKS_AND_TEXTURE_STRETCH_PASSES',
      on.rig === 0 && trees(on.bones) === 'skirt0_,skirt1_' && on.hemBones.join(',') === 'skirt0_1,skirt1_1' && stretch.startsWith('TEXTURE_STRETCH: PASS') &&
        below.rig === 0 && trees(below.bones) === 'skirt_hem0_,skirt_hem1_,skirt_dress0_,skirt_dress1_' && below.hemBones.some((b) => b.startsWith('skirt_hem')),
      `rig exit ${on.rig}; rig.json's trees ${trees(on.bones)}; the hem's vertices weighted to ${on.hemBones.join(', ') || 'nothing'}; ${stretch}. Planted, the hem under the dress's box: rig exit ${below.rig}; trees ${trees(below.bones)}; the hem weighted to ${below.hemBones.join(', ') || 'nothing'}`,
      "issue #416's bars on its fixture: exactly one set of trees, and TEXTURE_STRETCH passes with the hem riding (the consumer read 2.143 with two sets; this fixture read 1.275 both ways when measured, its worst mesh the back hair, so the bar here is the pass, not a difference); the plant is the form #416 replaces, a bottomwear part on its own trees",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #391's fixture (fixtures/rider.ts) proposed with its recipe, written as a config whose idle keys one thing:
 * the right tail's chain, `hairback_r0_`, amplitudes 0 and 30 degrees over the idle's own period, so link 1 bends 30
 * degrees at the quarter period and link 0 and head do not move; no physics constraint is written, so the pose is the
 * keys'. `edit` changes the config before it is written. Rigged by `rig`, compiled and rendered with `--geometry` by
 * rigc at 12 fps; returns the setup pose and the frames, or why there are none.
 */
function riderGeometry(root: string, label: string, edit: (c: Record<string, unknown>) => void = () => {}): { setup: RiderPose; frames: RiderPose[] } | string {
  const parts = join(root, 'parts');
  if (!existsSync(join(parts, 'parts.json'))) writeProposeFixture(parts, riderParts(), RIDER_RIG);
  const prop = propose(readPartSet(parts), undefined, null, DEFAULT_GRID_RULE, riderRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const config = JSON.parse(JSON.stringify(proposalConfig(riderParts(), prop))) as Record<string, unknown>;
  config.motion = { ...prop.motion, tracks: [{ chain: 'hairback_r0_', amps: [0, 30], period: prop.motion.duration, phase: 0, lag: 0 }] };
  edit(config);
  const cfgPath = join(root, `${label}.json`);
  writeFileSync(cfgPath, JSON.stringify(config));
  const out = join(root, `rig-${label}`);
  const rig = runCli(['rig', '--config', cfgPath, '--parts', parts, '--out', out]);
  if (rig.status !== 0) return `rig exit ${rig.status}: ${lastLines(rig.out, 2).join(' | ')}`;
  const b = spawnSync(suiteRigc(), ['build', '--rig', join(out, 'rig.json'), '--motion', join(out, 'motion.json'), '--out', join(out, 'build')], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (b.status !== 0) return `rigc build exit ${b.status}: ${`${b.stdout}${b.stderr}`.trim().split('\n').slice(-2).join(' | ')}`;
  const r = spawnSync(suiteRigc(), ['render', '--candidate', join(out, 'build'), '--fps', String(IDLE_FPS), '--geometry', '--out', join(out, 'render')], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) return `rigc render exit ${r.status}: ${`${r.stdout}${r.stderr}`.trim().split('\n').slice(-2).join(' | ')}`;
  const g = readJsonAt(join(out, 'render', 'idle', 'geometry.json')) as { setup: RiderPose; frames: RiderPose[] };
  return { setup: g.setup, frames: g.frames };
}

/**
 * How a slot's posed vertices sit against one bone's carriage, over every frame: `dev` the largest distance from where
 * the bone would carry each setup vertex rigidly (its frame transform times the inverse of its setup transform), `move`
 * the largest distance from the setup vertex, `turn` the bone's largest turn from its setup rotation, degrees. Null
 * when the bone or the slot is not in the pose.
 */
function riderCarriage(g: { setup: RiderPose; frames: RiderPose[] }, bone: string, slot: string): { dev: number; move: number; turn: number } | null {
  const sb = g.setup.bones.find((x) => x.name === bone);
  const sv = g.setup.attachments.find((x) => x.slot === slot)?.vertices;
  if (sb === undefined || sv === undefined) return null;
  const det = sb.a * sb.d - sb.b * sb.c;
  let dev = 0;
  let move = 0;
  let turn = 0;
  for (const f of g.frames) {
    const fb = f.bones.find((x) => x.name === bone);
    const v = f.attachments.find((x) => x.slot === slot)?.vertices;
    if (fb === undefined || v === undefined || v.length !== sv.length) return null;
    turn = Math.max(turn, Math.abs(wrapDegrees(((Math.atan2(fb.c, fb.a) - Math.atan2(sb.c, sb.a)) * 180) / Math.PI)));
    for (let i = 0; i < v.length; i += 2) {
      const lx = (sb.d * (sv[i] - sb.worldX) - sb.b * (sv[i + 1] - sb.worldY)) / det;
      const ly = (-sb.c * (sv[i] - sb.worldX) + sb.a * (sv[i + 1] - sb.worldY)) / det;
      const ex = fb.a * lx + fb.b * ly + fb.worldX;
      const ey = fb.c * lx + fb.d * ly + fb.worldY;
      dev = Math.max(dev, Math.sqrt((v[i] - ex) * (v[i] - ex) + (v[i + 1] - ey) * (v[i + 1] - ey)));
      move = Math.max(move, Math.sqrt((v[i] - sv[i]) * (v[i] - sv[i]) + (v[i + 1] - sv[i + 1]) * (v[i + 1] - sv[i + 1])));
    }
  }
  return { dev, move, turn };
}

/** The largest distance between one slot's vertices in two poses of the same mesh; null when either lacks it or the counts differ. */
function riderSlotGap(a: RiderPose, b: RiderPose, slot: string): number | null {
  const va = a.attachments.find((x) => x.slot === slot)?.vertices;
  const vb = b.attachments.find((x) => x.slot === slot)?.vertices;
  if (va === undefined || vb === undefined || va.length !== vb.length) return null;
  let m = 0;
  for (let i = 0; i < va.length; i += 2) m = Math.max(m, Math.sqrt((va[i] - vb[i]) * (va[i] - vb[i]) + (va[i + 1] - vb[i + 1]) * (va[i + 1] - vb[i + 1])));
  return m;
}

/**
 * A hundredth of a rig pixel: the distance under which two posed vertices draw the same pixel at any frame scale
 * the renders use (at most about 1, `seam_frame_scale` in the examples' check.json). Not measured: a definition of
 * "the same place" for a vertex.
 */
const RIDER_SAME_PX = 0.01;

/**
 * Issue #391, posed by rigc. CK490 (bar 1 on the fixture, and its negative): with link 1 of the right tail bent 30
 * degrees, the strip that rides it is carried by it rigidly — every vertex where the link carries it, at every frame —
 * so it stays over the tail, while the knot, on no link, does not move. CK491 (the old own-chain ribbon planted, and
 * the restated bar 2): the strip given back the accessory rule's form — its own bone on head and a pendant chain under
 * it, the mesh on those — is left behind by the bend, by as far as the strip moves when it rides; and against that
 * plant, every other slot is where it was at every frame and the strip itself is where it was at the setup pose: the
 * change moves the ribbon and nothing else.
 */
function runRiderCheckCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const root = temp('rider-check');
  try {
    const good = riderGeometry(root, 'rides');
    const rides = typeof good === 'string' ? null : riderCarriage(good, 'hairback_r0_1', 'strip');
    const knot = typeof good === 'string' ? null : riderCarriage(good, 'head', 'knot');
    const f = (x: number): string => pyRound(x, 6).toString();
    say(
      'CK490_A_STRIP_ON_A_BENT_LINK_IS_CARRIED_BY_IT_AND_A_PART_ON_NO_LINK_STAYS_PUT',
      rides !== null && knot !== null && Math.abs(rides.turn - 30) < 1e-3 && rides.dev <= RIDER_SAME_PX && rides.move > RIDER_SAME_PX && knot.move <= RIDER_SAME_PX,
      typeof good === 'string'
        ? good
        : `hairback_r0_1 turns at most ${rides === null ? 'n/a' : f(rides.turn)} degrees (want 30, the key's amplitude at the quarter period, frame 10 of 40 at ${IDLE_FPS} fps); the strip: at most ${rides === null ? 'n/a' : f(rides.dev)} rig px from the link's carriage (want <= ${RIDER_SAME_PX}), moving up to ${rides === null ? 'n/a' : f(rides.move)} rig px; the knot moves at most ${knot === null ? 'n/a' : f(knot.move)} rig px (want <= ${RIDER_SAME_PX})`,
      "issue #391's bar on a synthetic fixture: a strip overlapping a two-link tail follows the tail at a bend, and one that overlaps no link stays where it is; nothing keys head, so the knot's figure is the negative's own",
    );

    const old = riderGeometry(root, 'own-chain', (c) => {
      // The accessory rule's form on this strip, as main drafted it before #391: a bone on head across the strip's
      // middle row, a two-link pendant chain under it down the tail's column, and the mesh on the two.
      (c.bones as unknown[]).push({ name: 'hairpin', parent: 'head', at: [44, 255], tip: [81, 255] }, { chain: 'hairpin_tassel', parent: 'hairpin', points: [[62, 256], [62, 258]], tip: [62, 261] });
      const meshes = c.meshes as Record<string, Record<string, unknown>>;
      meshes.strip = { ...meshes.strip, segments: [['hairpin', [44, 255], [81, 255]], 'hairpin_tassel'] };
    });
    const left = typeof old === 'string' ? null : riderCarriage(old, 'hairback_r0_1', 'strip');
    const others = ['hair_back', 'knot', 'face'];
    let otherGap: number | null = 0;
    if (typeof good !== 'string' && typeof old !== 'string') {
      if (good.frames.length !== old.frames.length) otherGap = null;
      else {
        for (let i = 0; i < good.frames.length && otherGap !== null; i++) {
          for (const s of others) {
            const gap = riderSlotGap(good.frames[i], old.frames[i], s);
            otherGap = gap === null || otherGap === null ? null : Math.max(otherGap, gap);
          }
        }
      }
    }
    const setupGap = typeof good === 'string' || typeof old === 'string' ? null : riderSlotGap(good.setup, old.setup, 'strip');
    say(
      'CK491_THE_OLD_OWN_CHAIN_RIBBON_IS_LEFT_OFF_THE_BENT_TAIL_AND_AGAINST_IT_ONLY_THE_RIBBON_MOVES_AND_NOT_AT_THE_SETUP_POSE',
      left !== null && rides !== null && left.dev > RIDER_SAME_PX && left.move <= RIDER_SAME_PX && otherGap !== null && otherGap <= RIDER_SAME_PX && setupGap !== null && setupGap <= RIDER_SAME_PX,
      typeof old === 'string'
        ? old
        : `the planted own-chain strip: up to ${left === null ? 'n/a' : f(left.dev)} rig px from the bent link's carriage (the rider: ${rides === null ? 'n/a' : f(rides.dev)}), moving ${left === null ? 'n/a' : f(left.move)} rig px — left where the tail was; ${others.join(', ')} against the rider's build at every one of ${old.frames.length} frames: at most ${otherGap === null ? 'not comparable' : f(otherGap)} rig px apart; the strip at the setup pose: ${setupGap === null ? 'not comparable' : f(setupGap)} rig px apart (each want <= ${RIDER_SAME_PX})`,
      "the plant is the form #391 replaces, which must be seen to fail CK490's reading — it survives its own mutant by naming the distance, not by crashing; and the restated bar 2 (the card's still calm does not exist: the tails move under gravity and the old ribbon swung on its own keyed pendant): every slot but the ribbon is identical in every frame, and the ribbon is identical at the setup pose",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export { runDressRiderCheckCases, runRiderCheckCases };
