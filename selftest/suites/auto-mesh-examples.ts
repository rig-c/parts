import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { examplePolicy } from '../../fixtures/automesh.ts';
import { withPolicyMotion } from '../../fixtures/automotion.ts';
import { validationInput } from '../../fixtures/validation_cache.ts';
import { rigStage } from '../../src/build.ts';
import type { RigcRunner } from '../../src/check.ts';
import { problemLine } from '../../src/errors.ts';
import { readParts } from '../../src/parts.ts';
import type { AutoMeshReport, MeshReport } from '../../src/rig.ts';
import type { AutoMeshExamplesSuiteDependencies } from '../../selftest.ts';
import { counter, section } from '../support.ts';

/**
 * The automatic mode on a public example (issue #126 item 2, Part 3): the reference demo's `neck` — the smallest mesh
 * part that is one island at alpha 1 and above — switched to auto under tools/auto_survey.ts's POLICY, through
 * assemble, the rig stage and the installed rig-c's gate. No fetched inputs: a SKIP and a HOLE.
 */
export function runAutoMeshExamplesSuite(
  { refusals, ROOT, sampleBuild, sampleProduction, sampleScratchConfig, suiteRigc, temp, validationHole }: AutoMeshExamplesSuiteDependencies,
): number | null {
  section('auto-mesh: the original validation neck through the real gate');
  const demo = validationInput(ROOT);
  if (demo === null) return validationHole('automatic mesh');
  const cached = sampleBuild('standard');
  if (cached === null) throw new Error('validation automatic-mesh input disappeared');
  const { say, bad } = counter();
  const dir = temp('auto-demo');
  try {
    const out = cached.out;
    const raw = sampleScratchConfig(cached.config, dir);
    const regions = raw.regions as Record<string, unknown>;
    const carrier = regions.neck;
    if (typeof carrier !== 'string') throw new Error('validation neck has no declared region carrier');
    const rec = readParts(join(out, 'parts.json')).parts.find(p => p.name === 'neck');
    if (rec === undefined) throw new Error('validation has no neck part');
    (raw.meshes as Record<string, unknown>).neck = { auto: withPolicyMotion(examplePolicy(4)), r: 4,
      segments: [[carrier, [rec.x + rec.w / 2, rec.y], [rec.x + rec.w / 2, rec.y + rec.h / 2]], ['chest', [rec.x + rec.w / 2, rec.y + rec.h / 2], [rec.x + rec.w / 2, rec.y + rec.h]]] };
    delete regions.neck;
    writeFileSync(join(dir, 'config.json'), JSON.stringify(raw));
    const rigc = suiteRigc();
    const runner: RigcRunner = (args) => {
      const r = spawnSync(rigc, [...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
      return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
    };
    const log: string[] = [];
    const e = sampleProduction('auto-mesh:rig-and-source-gates', () => refusals(() => rigStage({ config: join(dir, 'config.json'), parts: out, out: join(dir, 'rig') }, runner, join(dir, 'scratch'), (l) => log.push(l))));
    const rows = e === null ? (JSON.parse(readFileSync(join(dir, 'rig', 'mesh_report.json'), 'utf8')) as MeshReport[]) : [];
    const row = rows.find((r) => r.part === 'neck') as AutoMeshReport | undefined;
    const gate = log.filter((l) => l.includes('rigc ') && l.includes('exit'));
    const accepted = (row: AutoMeshReport | undefined): boolean =>
e === null &&
        row?.mode === 'auto' &&
        gate.length > 0 &&
        gate.every((l) => l.includes('exit 0')) &&
        row.source.counts !== null &&
        row.vertices < row.source.counts.boundaryVertices + row.source.counts.interiorVertices &&
        row.residuals.filter((q) => q.bound !== null).every((q) => q.state === 'pass') &&
        typeof row.deformation !== 'string' &&
        row.deformation.verdict === 'pass';
    const sourceVertices = row?.source.counts === null || row?.source.counts === undefined ? 0 : row.source.counts.boundaryVertices + row.source.counts.interiorVertices;
    const unreduced = row === undefined ? undefined : { ...row, vertices: sourceVertices };
    say(
      'AX01_THE_DEMOS_NECK_IN_AUTO_UNDER_THE_STATED_POLICY_IS_ACCEPTED_AND_GATED_GREEN_WITH_FEWER_VERTICES_THAN_ITS_SOURCE',
      accepted(row) && !accepted(unreduced),
      e !== null ? e.problems.map(problemLine).join('; ').slice(0, 1500) : `${log.find((l) => l.includes('mesh neck'))?.trim() ?? 'no mesh line'}; ${gate.map((l) => l.trim()).join(' | ')}; AX01 planted unreduced vertex count ${sourceVertices}: accepted ${accepted(unreduced)}`,
      "The actual sample neck passes the automatic mesh policy, source/candidate gates and motion bounds with fewer vertices. The unreduced-count defect is rejected.",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}
