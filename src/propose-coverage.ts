import { type BoneEntry, type ConfigConstraint, type MeshSpec, type RegionSpec, type SkeletonSections } from './config.ts';
import { type LintFinding, type LintBasis, type BoneCoverage } from './propose-lint.ts';
import { type ExpandedBone } from './propose-landmarks.ts';

/** The bones a finding names: the off-art link; hip and chest for a relation between them; a chain's last link for its tip. */
function findingBones(f: LintFinding, bones: readonly BoneEntry[]): string[] {
  switch (f.kind) {
    case 'off-art':
    case 'off-lock':
      return [f.bone];
    case 'limb-joint-off-art':
      return [f.link];
    case 'influence-radius':
    case 'chain-left-behind':
      return [];
    case 'hip-not-below-chest':
    case 'hip-not-past-chest':
      return ['hip', 'chest'];
    case 'hip-too-high':
    case 'hip-nearer-neck':
      return ['hip'];
    case 'chest-not-between':
      return ['chest'];
    case 'squeeze':
      return [...new Set(f.vertices.map((v) => v.weights[0]?.bone).filter((n): n is string => n !== undefined))];
    case 'near-empty-hand':
    case 'overlapping-arms':
    case 'crossed-limbs':
    case 'stop-touch-above-root':
      return [];
    case 'back-hair-masses': {
      const out = new Set<string>();
      for (const o of f.outside) {
        if (!o.point.endsWith(' tip')) out.add(o.point);
        else {
          const chain = o.point.slice(0, -' tip'.length);
          const e = bones.find((b) => 'chain' in b && b.chain === chain);
          if (e !== undefined && 'chain' in e) out.add(`${chain}${e.points.length - 1}`);
        }
      }
      if (out.size === 0) for (const t of f.trunks) out.add(`${t}0`);
      return [...out];
    }
    case 'chain-not-advancing': {
      if (!f.point.endsWith(' tip')) return [f.point];
      const chain = f.point.slice(0, -' tip'.length);
      const e = bones.find((b) => 'chain' in b && b.chain === chain);
      return e !== undefined && 'chain' in e ? [`${chain}${e.points.length - 1}`] : [];
    }
  }
}

/**
 * Per bone: the checks that read it (recorded in `lint` as each check ran),
 * the LINT lines naming it, and — for a bone no check read — why, from what
 * names it in the spec. The off-art check reads only the links of a chain a
 * string segment names, so a single bone named as a segment (it has no
 * links) and an explicit `[bone, from, to]` segment (a line, not an origin)
 * are not read, and a region or a still piece binds its bone rigidly with
 * nothing to read. A control or a target binds nothing, so may sit off the
 * art by design: its role is the reason, never a finding.
 */
export function lintCoverageWith(
  configRoles: typeof import('./structure.ts').configRoles,
  explicitWeightRows: typeof import('./config.ts').explicitWeightRows,
  regionBone: typeof import('./config.ts').regionBone,
  spec: { bones: readonly BoneEntry[]; meshes: Readonly<Record<string, MeshSpec>>; regions?: Readonly<Record<string, RegionSpec>>; motion?: SkeletonSections['motion']; constraints?: readonly ConfigConstraint[] },
  byName: ReadonlyMap<string, ExpandedBone>,
  read: ReadonlyMap<string, string[]>,
  findings: readonly LintFinding[],
  unknownMeshes: readonly string[],
  basis: LintBasis | undefined,
): BoneCoverage[] {
  const roles =
    spec.regions !== undefined && spec.motion !== undefined ? configRoles({ bones: [...spec.bones], meshes: { ...spec.meshes }, regions: { ...spec.regions }, motion: spec.motion, constraints: spec.constraints }) : null;
  const chains = new Map<string, number>();
  for (const e of spec.bones) if ('chain' in e) chains.set(e.chain, e.points.length);
  const linked = (n: string): string | null => {
    for (const [c, k] of chains) if (n.startsWith(c) && /^[0-9]+$/.test(n.slice(c.length)) && Number(n.slice(c.length)) < k) return c;
    return null;
  };
  const named = new Map<string, number>();
  for (const f of findings) for (const b of findingBones(f, spec.bones)) named.set(b, (named.get(b) ?? 0) + 1);
  const out: BoneCoverage[] = [];
  for (const bone of byName.keys()) {
    const r = read.get(bone) ?? [];
    const role = roles === null ? null : (roles.get(bone) ?? null);
    const why: string[] = [];
    if (r.length === 0) {
      const chain = linked(bone);
      if (role === null) why.push('its role is not read: the spec handed to lint carries no regions and motion');
      else if (role.role !== 'deforms') {
        const byDesign = role.role === 'control' || role.role === 'target' ? `, and a ${role.role} may sit off the art by design` : '';
        why.push(`its role is ${role.role} (${role.why}): it binds nothing, so there is no art to hold it to${byDesign}`);
      }
      // What names it, grouped by kind: one reason per kind, every place named.
      const explicit: string[] = [];
      const single: string[] = [];
      const partless: string[] = [];
      for (const [mname, m] of Object.entries(spec.meshes)) {
        if ('explicit' in m) {
          if (explicitWeightRows(m).some(row => row.some(w => w.bone === bone))) why.push(`bound by meshes.${mname}.explicit.weights: the segment-origin checks do not read an accepted payload`);
          continue;
        }
        m.segments.forEach((sp, i) => {
          const at = `meshes.${mname}.segments[${i}]`;
          if (typeof sp !== 'string') {
            if (sp[0] === bone) explicit.push(at);
          } else if (sp === bone && chain === null) single.push(at);
          else if (chain !== null && sp === chain && unknownMeshes.includes(mname)) partless.push(`${at} (mesh ${JSON.stringify(mname)})`);
        });
      }
      const regions = Object.entries(spec.regions ?? {}).filter(([, b]) => regionBone(b) === bone).map(([part]) => `regions.${part}`);
      const stills = Object.entries(spec.motion?.blink?.still ?? {}).filter(([, st]) => st.bone === bone).map(([part]) => `motion.blink.still.${part}`);
      const s = (list: readonly string[], one: string, many: string): string => (list.length === 1 ? one : many);
      if (single.length > 0) why.push(`named as a single bone by ${single.join(', ')}: a single bone has no links, and the off-art check reads only the links <segment><digits> of a chain`);
      if (explicit.length > 0) {
        why.push(`bound by the explicit [bone, from, to] ${s(explicit, 'segment', 'segments')} ${explicit.join(', ')}: a segment is a line, not an origin, and the off-art check reads origins`);
      }
      if (partless.length > 0) why.push(`its chain is named by ${partless.join(', ')}, which ${s(partless, 'names', 'name')} no part in parts.json`);
      if (regions.length > 0) why.push(`bound rigidly by ${regions.join(', ')}: no check reads a region's bone`);
      if (stills.length > 0) why.push(`bound rigidly by ${stills.join(', ')}: no check reads a still piece's bone`);
      if (bone === 'chest' && !byName.has('hip')) why.push('the torso checks read chest beside a single bone "hip", which the bones do not hold');
      const c = basis?.chains.find((x) => x.chain === chain && x.line === null);
      if (c !== undefined) why.push(`lint chain ${c.chain}: not read against the joints (${c.why})`);
      if (why.length === 0) why.push('no mesh segment names it as a chain link of a mesh with a part, and no torso check reads it');
    }
    out.push({ bone, role, read: [...r], lint: named.get(bone) ?? 0, why });
  }
  return out;
}
