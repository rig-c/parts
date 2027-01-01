import type { BoneEntry, MeshSpec } from './config.ts';
import { refuseIfAny, type Problem } from './errors.ts';
import type { PartRecord } from './parts.ts';
import { pointIssue } from './propose-joints-geometry.ts';

/** Check the geometry declarations before lint expands names or reads pixels. */
export function checkLintInput(
  bones: readonly BoneEntry[],
  meshes: Readonly<Record<string, MeshSpec>>,
  parts: ReadonlyMap<string, PartRecord>,
): void {
  const problems: Problem[] = [];
  const bonePaths = new Map<string, string>();
  const chainPaths = new Map<string, string>();
  const checkName = (paths: Map<string, string>, name: string, object: string): void => {
    const previous = paths.get(name);
    if (previous === undefined) paths.set(name, object);
    else problems.push({ code: 'PROPOSE_LINT_BONE_UNIQUE', object, detail: `declares "${name}" again; it is already declared at ${previous}` });
  };
  const checkPoint = (point: unknown, object: string): void => {
    const detail = pointIssue(point);
    if (detail !== null) problems.push({ code: 'PROPOSE_LINT_POINT', object, detail });
  };
  const eachSlot = <T>(list: readonly T[], object: string, visit?: (value: T, path: string, i: number) => void): void => {
    if (!Array.isArray(list)) {
      problems.push({ code: 'PROPOSE_LINT_SLOT', object, detail: `is ${String(list)}; an array is required` });
      return;
    }
    for (let i = 0; i < list.length; i++) {
      const path = `${object}[${i}]`;
      if (Object.hasOwn(list, i)) visit?.(list[i], path, i);
      else problems.push({ code: 'PROPOSE_LINT_SLOT', object: path, detail: 'is absent; every array slot must be declared' });
    }
  };
  eachSlot(bones, 'bones', (bone, path) => {
    if (typeof bone !== 'object' || bone === null) {
      problems.push({ code: 'PROPOSE_LINT_SLOT', object: path, detail: `is ${String(bone)}; a bone or chain is required` });
      return;
    }
    if ('chain' in bone) {
      checkName(chainPaths, bone.chain, `${path}.chain`);
      eachSlot(bone.points, `${path}.points`, (point, at, i) => {
        checkName(bonePaths, `${bone.chain}${i}`, at);
        checkPoint(point, at);
      });
      checkPoint(bone.tip, `${path}.tip`);
    } else {
      checkName(bonePaths, bone.name, `${path}.name`);
      checkPoint(bone.at, `${path}.at`);
      if (bone.tip !== undefined) checkPoint(bone.tip, `${path}.tip`);
    }
  });
  for (const [name, mesh] of Object.entries(meshes)) {
    if (!parts.has(name)) continue;
    const object = `meshes[${JSON.stringify(name)}]`;
    if (mesh === null || typeof mesh !== 'object') {
      problems.push({ code: 'PROPOSE_LINT_SLOT', object, detail: `is ${String(mesh)}; a mesh declaration is required` });
      continue;
    }
    eachSlot(mesh.segments, `${object}.segments`);
  }
  refuseIfAny(problems);
}
