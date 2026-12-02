import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { RIG_EXPECT } from '../../fixtures/rig.ts';
import { validationInput } from '../../fixtures/validation_cache.ts';
import type { MeshStatsSuiteDependencies, runValidationStatsProbe as rootValidationStatsProbe } from '../../selftest.ts';
import { counter, section } from '../support.ts';

/** The names under a directory, sorted, one level deep: what a command that writes nothing must leave as it found. */
function topNames(dir: string): string {
  return readdirSync(dir).sort().join(',');
}

export function runMeshStatsSuite(
  { ROOT, runCli, sampleBuild, temp, validationHole, writeRigFixture }: MeshStatsSuiteDependencies,
  runValidationStatsProbe: typeof rootValidationStatsProbe,
): number | null {
  section('mesh-stats: the configured meshes counted through the rig stage\'s own buildRig, without rigc (issue #566)');
  const { say, bad } = counter();
  const root = temp('mesh-stats');
  try {
    // MS01 — the positive control on the rig fixture: its one lattice, counted by hand in fixtures/rig.ts (RIG_EXPECT).
    const fx = writeRigFixture(join(root, 'pos'));
    const before = `${topNames(ROOT)}|${topNames(join(root, 'pos'))}|${topNames(fx.parts)}`;
    const pos = runCli(['mesh-stats', '--config', fx.config, '--parts', fx.parts]);
    const after = `${topNames(ROOT)}|${topNames(join(root, 'pos'))}|${topNames(fx.parts)}`;
    const want = [`mesh-stats: cloth — lattice ${RIG_EXPECT.vertices} vertices, ${RIG_EXPECT.triangles} triangles`, `mesh-stats: total ${RIG_EXPECT.triangles} triangles over 1 mesh(es)`];
    say(
      'MS01_THE_RIG_FIXTURES_LATTICE_IS_COUNTED_AS_COUNTED_BY_HAND_AND_NOTHING_IS_WRITTEN',
      pos.status === 0 && pos.out.trim() === want.join('\n') && before === after,
      `exit ${pos.status}: ${pos.out.trim().split('\n').join(' | ')}; the worktree, the fixture and its parts dir listed before and after: ${before === after ? 'the same' : 'DIFFERENT'}`,
      'issue #566: the count before a build; fixtures/rig.ts counts the 8 px lattice over the cloth block by hand (12 vertices, 12 triangles), and the command writes no file',
    );

    // MS02 — the flags: USAGE, exit 2, named, nothing written.
    const usageRuns = [
      ['no --config', ['mesh-stats', '--parts', fx.parts], 'USAGE: mesh-stats needs --config <value>'],
      ['no --parts', ['mesh-stats', '--config', fx.config], 'USAGE: mesh-stats needs --parts <value>'],
      ['an unknown flag', ['mesh-stats', '--config', fx.config, '--parts', fx.parts, '--out', join(root, 'usage')], 'mesh-stats does not take "--out"; it takes --config, --parts'],
      ['a positional word', ['mesh-stats', 'config.json', '--config', fx.config, '--parts', fx.parts], 'mesh-stats does not take "config.json"; it takes --config, --parts'],
    ] as const;
    const beforeUsage = `${topNames(ROOT)}|${topNames(root)}`;
    const usageGot = usageRuns.map(([label, args, line]) => {
      const r = runCli([...args]);
      return { label, ok: r.status === 2 && r.out.includes(line), text: `${label} -> exit ${r.status}, ${r.out.trim().split('\n')[0]}` };
    });
    const afterUsage = `${topNames(ROOT)}|${topNames(root)}`;
    say(
      'MS02_A_MISSING_CONFIG_OR_PARTS_AN_UNKNOWN_FLAG_OR_A_POSITIONAL_WORD_IS_A_USAGE_ERROR_NAMED_AND_NOTHING_IS_WRITTEN',
      usageGot.every((u) => u.ok) && beforeUsage === afterUsage,
      `${usageGot.map((u) => u.text).join(' | ')}; listings before and after: ${beforeUsage === afterUsage ? 'the same' : 'DIFFERENT'}`,
      'CL26: the refusal of a flag is read off the TAKES row, and the row holds --config and --parts alone — no --out, because the command writes nothing',
    );

    // MS03 — a refusal from the mesh stage is the rig stage's own: the fixture with the cloth PNG taken away, and
    // passing the parent directory instead of the parts directory (issue #753) names parts.json, parts/, work/rig and out.
    const gone = writeRigFixture(join(root, 'gone'));
    rmSync(join(gone.parts, 'parts', 'cloth.png'));
    const statsGone = runCli(['mesh-stats', '--config', gone.config, '--parts', gone.parts]);
    const rigGone = runCli(['rig', '--config', gone.config, '--parts', gone.parts, '--out', join(root, 'gone', 'rig')]);
    const failOf = (s: string): string => s.split('\n').find((l) => l.includes('FAIL')) ?? '';
    const wrongPartsDir = runCli(['mesh-stats', '--config', fx.config, '--parts', join(root, 'pos')]);
    const helpOut = runCli(['--help']).out.replace(/\s+/g, ' ');
    const guideMeshStats = readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8').replace(/\s+/g, ' ');
    const namesPartsForms = (s: string): boolean => ['parts.json', 'parts/', 'work/rig', 'assemble --out', 'build --out'].every((w) => s.includes(w));
    const oldPartsLine = `FAIL  PARTS_FILE_PRESENT: ${join(root, 'pos', 'parts.json')} — no such file`;
    say(
      'MS03_A_PART_WITH_NO_PNG_IS_THE_RIG_STAGES_OWN_REFUSAL_BY_NAME_EXIT_1',
      statsGone.status === 1 &&
        failOf(statsGone.out).includes('RIG_PNG_PRESENT') &&
        failOf(statsGone.out).includes('parts/cloth.png') &&
        failOf(statsGone.out) === failOf(rigGone.out) &&
        rigGone.status === 1 &&
        !statsGone.out.includes('mesh-stats: total') &&
        wrongPartsDir.status === 1 &&
        failOf(wrongPartsDir.out).includes('PARTS_FILE_PRESENT') &&
        namesPartsForms(failOf(wrongPartsDir.out)) &&
        !namesPartsForms(oldPartsLine) &&
        namesPartsForms(helpOut) &&
        namesPartsForms(guideMeshStats),
      `mesh-stats missing PNG -> exit ${statsGone.status}, ${failOf(statsGone.out).trim()}; rig on the same input -> exit ${rigGone.status}, ${failOf(rigGone.out) === failOf(statsGone.out) ? 'the same line' : `a DIFFERENT line: ${failOf(rigGone.out).trim()}`}; wrong --parts parent dir -> exit ${wrongPartsDir.status}, ${failOf(wrongPartsDir.out).replace(root, '<root>').trim()}; planted old PARTS_FILE_PRESENT line -> ${namesPartsForms(oldPartsLine) ? 'PASSES' : 'fails the bar'}`,
      'the design\'s point 3 and issue #753: what the mesh stage refuses is printed as the build prints it, and passing an assemble parent directory to --parts names the directory holding parts.json and parts/ (work/rig from assemble --out work, or out from build --out out)',
    );

    // MS04–MS06 — the public examples: demo (lattices) and reference-sample (two contour meshes).
    const input = validationInput(ROOT);
    if (input === null) { validationHole('mesh-stats sample'); return bad(); }
    const built = sampleBuild();
    if (built === null) throw new Error('sample disappeared');
    runValidationStatsProbe(input, built.out, join(root, 'sample'), say);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  return bad();
}
