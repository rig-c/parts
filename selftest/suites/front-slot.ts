import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { motionSeamLines } from '../../src/build.ts';
import { MOTION_SEAM_LINE, rigcRunnerAt, runCheck, type RigcSpawn } from '../../src/check.ts';
import { readParts, serializeParts } from '../../src/parts.ts';
import { runFrontSlotChecks } from '../../tools/check_front_slot.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function runFrontSlotSuite(suiteRigc: () => string, spawnRigc: RigcSpawn): number {
  section('front-slot: a gesture set draws a limb segment on its front slot');
  const { say, bad } = counter();
  const dir = temp('front-slot');
  try {
    runFrontSlotChecks(dir, (name, pass, detail) => say(name, pass, detail,
      'issue #664: an empty-at-setup front slot after its declared target, a set covering it and hiding the base slot, the set still and seam in front order, an unchanged setup render, and every new refusal by name'), rigcRunnerAt(suiteRigc(), spawnRigc));
    // Reuse the unchanged real fixture: torso x[18,44), upperarm x[9,16)
    // cannot share a setup alpha band. The gesture forearm is not segment0.
    const out = join(dir, 'front', 'out');
    // #705: reuse the produced fixture, add a second declared alternative with
    // the same drawing bytes and a distinct attachment identity on each slot.
    // No simultaneous player activation is claimed by this producer/check test.
    const shared = join(dir, 'shared-front');
    cpSync(out, shared, { recursive: true });
    const sharedParts = readParts(join(shared, 'parts.json'));
    const first = sharedParts.alternates?.find(a => a.name === 'chest');
    if (first === undefined) throw new Error('front fixture has no chest alternate');
    const second = structuredClone(first); second.name = 'second';
    second.slots = Object.fromEntries(Object.entries(first.slots).map(([slot, name]) => {
      if (!name.startsWith('chest_')) throw new Error('front fixture attachment prefix unavailable');
      return [slot, 'second_' + name.slice('chest_'.length)];
    }));
    const sharedRigPath = join(shared, 'rig', 'rig.json');
    const sharedRig = JSON.parse(readFileSync(sharedRigPath, 'utf8')) as {
      images: string; skins: Record<string, Record<string, Record<string, unknown>>>;
    };
    const originalRigPath = join(out, 'rig', 'rig.json');
    const originalRig = JSON.parse(readFileSync(originalRigPath, 'utf8')) as typeof sharedRig;
    const originalImageHome = resolve(dirname(originalRigPath), originalRig.images);
    const clonedImageHome = join(shared, 'rig', 'shared-source-images');
    cpSync(originalImageHome, clonedImageHome, { recursive: true });
    sharedRig.images = relative(dirname(sharedRigPath), clonedImageHome);
    const imageHash = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
    const originalBindings = Object.entries(originalRig.skins).flatMap(([skin, slots]) =>
      Object.entries(slots).flatMap(([slot, attachments]) => Object.entries(attachments).map(([name, value]) => {
        const attachment = value as Record<string, unknown>;
        if (typeof attachment.image !== 'string') throw new Error('front fixture source image binding unavailable');
        return { skin, slot, name, attachment: JSON.stringify(attachment), image: attachment.image, sha256: imageHash(resolve(originalImageHome, attachment.image)) };
      })));
    const { images: _originalImages, skins: _originalSkins, ...originalGeometry } = originalRig;
    for (const [slot, oldName] of Object.entries(first.slots)) {
      const next = second.slots[slot];
      const attachment = sharedRig.skins.default[slot]?.[oldName];
      if (attachment === undefined || typeof attachment !== 'object' || attachment === null || !('image' in attachment) || typeof attachment.image !== 'string') throw new Error('front fixture attachment/image binding unavailable');
      sharedRig.skins.default[slot][next] = { ...(attachment as Record<string, unknown>), image: `${next}.png` };
      // Rig images may include producer padding. The cropped reference PNG is
      // a different contract and must never replace that source image closure.
      copyFileSync(resolve(originalImageHome, attachment.image), join(clonedImageHome, `${next}.png`));
      copyFileSync(join(shared, 'parts', `${oldName}.png`), join(shared, 'parts', `${next}.png`));
    }
    const { images: _clonedImages, skins: _clonedSkins, ...clonedGeometry } = sharedRig;
    const oldSourceUnchanged = JSON.stringify(originalGeometry) === JSON.stringify(clonedGeometry) && originalBindings.every(binding =>
      JSON.stringify(sharedRig.skins[binding.skin]?.[binding.slot]?.[binding.name]) === binding.attachment && imageHash(resolve(clonedImageHome, binding.image)) === binding.sha256);
    const secondSourceExact = Object.entries(first.slots).every(([slot, oldName]) => {
      const source = sharedRig.skins.default[slot][oldName] as Record<string, unknown>;
      const next = second.slots[slot];
      return typeof source.image === 'string' && imageHash(join(clonedImageHome, `${next}.png`)) === imageHash(resolve(originalImageHome, source.image)) &&
        imageHash(join(shared, 'parts', `${next}.png`)) === imageHash(join(shared, 'parts', `${oldName}.png`));
    });
    sharedParts.alternates?.push(second);
    writeFileSync(join(shared, 'parts.json'), serializeParts(sharedParts));
    writeFileSync(sharedRigPath, JSON.stringify(sharedRig));
    const setsPath = join(shared, 'rig', 'sets.json');
    const sharedSets = JSON.parse(readFileSync(setsPath, 'utf8')) as { sets: Record<string, Record<string, unknown>> };
    sharedSets.sets.second = { ...sharedSets.sets.chest, slots: second.slots };
    writeFileSync(setsPath, JSON.stringify(sharedSets));
    const report = runCheck(join(shared, 'rig'), join(shared, 'zero-band-check'), rigcRunnerAt(suiteRigc(), spawnRigc), shared,
      undefined, undefined, undefined, false, true, undefined, true, undefined, undefined, undefined, undefined, true);
    const root = report.motionSeam.roots;
    const unmeasured = root?.unmeasured?.[0];
    const names = motionSeamLines(report.motionSeam);
    say('FS08_VALID_ZERO_SETUP_BAND_IS_A_NAMED_SKIPPED_ROOT_BAR',
      root?.status === 'SKIP' && root.pairs.length === 0 && root.unmeasured?.length === 1 &&
        unmeasured?.limb === 'arm_r' && unmeasured.part === 'upperarm_r' && unmeasured.candidates.join(',') === 'torso' &&
        unmeasured.bone.length > 0 && unmeasured.parent === 'chest' && unmeasured.reason.includes('not measured') &&
        report.figures.SEAM_OVER_MOTION === report.motionSeam && !report.bars.measured.includes(MOTION_SEAM_LINE) &&
        report.bars.skipped.some(bar => bar.bar === MOTION_SEAM_LINE && bar.reason.includes('arm_r') && bar.reason.includes('torso')) &&
        !report.problems.some(problem => problem.code === 'CHECK_MOTION_SEAM_ROOT' || problem.code === 'CHECK_SEAM_OVER_MOTION') &&
        names.some(line => line.includes('root pair for arm_r') && line.includes('SKIP') && line.includes('torso')),
      JSON.stringify({ roots: root, bars: report.bars, PASS: report.figures.PASS, lines: names }),
      'the stock setup reader must prove drawn1/banded0, keep the root block and bar SKIP, and preserve all original front-slot checks and fixture geometry.');
    say('FS09_TWO_ALTERNATIVE_SETS_REGISTER_DISTINCT_ATTACHMENTS_ON_THE_SAME_FRONT_SLOT',
      oldSourceUnchanged && secondSourceExact && originalBindings.length > 0 && second.slots.forearm_r_front !== first.slots.forearm_r_front &&
      Object.keys(report.figures.sets ?? {}).join(',') === 'chest,second' &&
      Object.values(report.figures.sets ?? {}).every(row => row.PASS && row.seam_scope?.mode === 'source-grid/affected-set' && row.seam_scope.unavailable === undefined),
      JSON.stringify({ oldSourceUnchanged, secondSourceExact, oldBindings: originalBindings, slots: [first.slots, second.slots], sets: report.figures.sets }),
      'both alternatives compile/gate on their shared front slot without a new cross-set refusal; all old source attachment definitions, geometry and original rig image bytes survive the clone, while cropped parts are copied separately. FS05 retains same-set and keyed-front negatives. setSet/setSets player selection is documented from source, not executed here.');

  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runFrontSlotSuite };
