import { rmSync } from 'node:fs';
import type { BoneEntry } from '../../src/config.ts';
import { bonePlaces, poseBoneEntriesForDrawn } from '../../src/limbs.ts';
import { runFootOwnershipChecks } from '../../tools/check_foot_ownership.ts';
import { counter, section, threw } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function checkPoseInputs(say: ReturnType<typeof counter>['say']): void {
  const leg: BoneEntry = { chain: 'leg', parent: 'root', points: [[4, 2], [4, 8]], tip: [4, 14] };
  const sparse = { ...leg, points: Array<[number, number]>(2) };
  sparse.points[0] = leg.points[0];
  const malformed = threw(() => bonePlaces([sparse]));
  const duplicate = threw(() => bonePlaces([leg, { name: 'leg1', parent: 'root', at: [3, 3] }]));
  const placed = bonePlaces([leg], { leg1: [5, 14] });
  say('FO1859_DENSE_UNIQUE_BONE_PLACES',
    malformed === 'CONFIG_FIELD_TYPE: config.bones[0].points[1] — requires an own finite [x, y] point in rig pixels' &&
    duplicate === 'CONFIG_BONE_UNIQUE: config.bones[1].name — declares the bone "leg1" a second time' &&
    placed.get('leg0')?.end?.join(',') === '4,8' && placed.get('leg1')?.end?.join(',') === '5,14',
    `sparse chain: ${malformed}; duplicate link: ${duplicate}; leg1 tip: ${placed.get('leg1')?.end}`,
    'issue #1859: an absent link and a duplicate expanded name cannot become placed bones; an own alternate tip changes only its named endpoint');

  const foot: BoneEntry = { name: 'foot', parent: 'leg1', at: [4, 14], tip: [8, 14] };
  const inherited: Record<string, number> = Object.assign(Object.create({ leg0: 0 }), { foot: 0 });
  const pose = bonePlaces(poseBoneEntriesForDrawn([foot, leg], inherited));
  const cycle = threw(() => poseBoneEntriesForDrawn([{ ...foot, parent: 'foot' }], { foot: 0 }));
  const nonfinite = threw(() => poseBoneEntriesForDrawn([leg, foot], { foot: Infinity }));
  say('FO1859_OWN_ANGLES_AND_ACYCLIC_PARENT_POSE',
    pose.get('leg0')?.end?.join(',') === '4,8' && pose.get('foot')?.end?.join(',') === '8,14' &&
    cycle?.startsWith('CONFIG_NAME_RESOLVES: config.bones ("foot").parent') === true &&
    nonfinite?.startsWith('CONFIG_FIELD_TYPE: drawn.foot') === true,
    `leg0 tip: ${pose.get('leg0')?.end}; foot tip: ${pose.get('foot')?.end}; cycle: ${cycle}; nonfinite: ${nonfinite}`,
    'issue #1859: posing honours own angles and resolves valid parent references independent of entry order; circular parents and nonfinite angles are refused');
}

function runFootOwnershipSuite(): number {
  section('foot-ownership: every segment shares its own source in the set pose');
  const { say, bad } = counter();
  const dir = temp('foot-ownership');
  try {
    checkPoseInputs(say);
    runFootOwnershipChecks(dir, (name, pass, detail) => say(name, pass, detail,
      'issue #638: post-measurement alternative 3 requires zero foreign-leg components; historical own-cap controls and issue #637 connected source-bound default, never a claim that the original 1% bar passed'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runFootOwnershipSuite };
