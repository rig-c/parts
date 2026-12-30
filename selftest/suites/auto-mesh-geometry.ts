import { type AutoSpec } from '../../src/config.ts';
import { type ContourMesh } from '../../src/contour.ts';
import { type AlphaMask, type MeshQualityReport, type MeshReductionInput, type ReducedMesh } from '@rig-c/core/mesh';
import { autoReductionInput, autoSource, type AutoVerdict, autoVerdict, runReduction } from '../../src/automesh.ts';
import { problemLine } from '../../src/errors.ts';

/** One geometry-only call on a mask under a spec, every step this mode takes: the source, the call, the verdict. */
function autoGeometry(name: string, mask: AlphaMask, spec: AutoSpec): { source: ContourMesh; input: MeshReductionInput; ran: { mesh: ReducedMesh | null; report: MeshQualityReport }; verdict: AutoVerdict } | string {
  const source = autoSource(name, mask, spec);
  if (Array.isArray(source)) return source.map(problemLine).join('; ');
  const input = autoReductionInput({ part: name, mask, ox: 0, oy: 0, spec, source, weights: null, boneOrder: [] });
  const ran = runReduction(name, input);
  if ('code' in ran) return problemLine(ran);
  return { source, input, ran, verdict: autoVerdict(name, ran) };
}

export { autoGeometry };
