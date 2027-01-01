import { type Check, type Json, isPlainObject, isRecordKey, show } from './config-check.ts';

/**
 * Issue #1548: `meshes.<part>.contour.regions[i].cover` names the `"surface"` part in the
 * other 2.5D turn group whose extended depth sheet supplies the region's other-group depth.
 * Refuses (`CONFIG_TURN_BAND_COVER`) when `part` is not a 2.5D turn surface, when the region's
 * bone is not in the other turn group (where `cover` would read nothing), when `cover` is not
 * an attached part, when `cover` lacks role `"surface"` in that other group, or when two regions
 * on one mesh share a bone with disagreeing `cover` declarations.
 */
export function checkContourBandCovers(
  c: Check,
  rawMeshes: Json,
  rawTurn: Json,
  attached: ReadonlySet<string>,
  bones: ReadonlySet<string>,
  chains: ReadonlyMap<string, number>,
  parents: ReadonlyMap<string, string>,
): void {
  if (!isPlainObject(rawMeshes)) return;
  const turnObj = isPlainObject(rawTurn) ? rawTurn : null;
  const headRoles = turnObj !== null && isPlainObject(turnObj.roles) ? turnObj.roles : null;
  const bodyObj = turnObj !== null && isPlainObject(turnObj.body) ? turnObj.body : null;
  const bodyRoles = bodyObj !== null && isPlainObject(bodyObj.roles) ? bodyObj.roles : null;
  const bodyRoot =
    bodyObj !== null && typeof bodyObj.bone === 'string' && bones.has(bodyObj.bone)
      ? bodyObj.bone
      : bones.has('chest')
        ? 'chest'
        : 'hip';
  const descends = (bone: string, root: string): boolean => {
    if (!bones.has(bone) || !bones.has(root)) return false;
    const seen = new Set<string>();
    for (let cur: string | undefined = bone; cur !== undefined && !seen.has(cur); cur = parents.get(cur)) {
      if (cur === root) return true;
      seen.add(cur);
    }
    return false;
  };
  const groupOf = (bone: string): 'head' | 'body' | null =>
    descends(bone, 'head') ? 'head' : !descends(bodyRoot, 'head') && descends(bone, bodyRoot) ? 'body' : null;

  for (const [part, spec] of Object.entries(rawMeshes)) {
    if (isRecordKey(part) || !isPlainObject(spec) || !isPlainObject(spec.contour) || !Array.isArray(spec.contour.regions)) continue;
    const headSurface = headRoles?.[part] === 'surface';
    const bodySurface = bodyRoles?.[part] === 'surface';
    const segGroups = new Set<'head' | 'body'>();
    if (Array.isArray(spec.segments)) {
      for (const s of spec.segments) {
        if (typeof s === 'string') {
          const count = chains.get(s);
          const list = count !== undefined ? Array.from({ length: count }, (_, k) => `${s}${k}`) : [s];
          for (const b of list) {
            const g = groupOf(b);
            if (g !== null) segGroups.add(g);
          }
        } else if (Array.isArray(s) && typeof s[0] === 'string') {
          const g = groupOf(s[0]);
          if (g !== null) segGroups.add(g);
        }
      }
    }
    const coverByBone = new Map<string, string | null>();
    spec.contour.regions.forEach((rv, i) => {
      if (!isPlainObject(rv)) return;
      const bone = typeof rv.bone === 'string' ? rv.bone : null;
      const hasCover = 'cover' in rv;
      if (bone !== null && bones.has(bone)) {
        const curCover = hasCover && typeof rv.cover === 'string' && rv.cover.length > 0 ? rv.cover : null;
        const prev = coverByBone.get(bone);
        if (prev !== undefined && prev !== curCover) {
          c.fail(
            'CONFIG_TURN_BAND_COVER',
            `config.meshes.${part}.contour.regions[${i}].cover`,
            `disagrees with an earlier contour region on bone "${bone}" (${prev === null ? 'absent' : `"${prev}"`} vs ${curCover === null ? 'absent' : `"${curCover}"`}); regions sharing a control bone on one mesh must agree on cover`,
          );
        } else if (prev === undefined) {
          coverByBone.set(bone, curCover);
        }
      }
      if (!hasCover || typeof rv.cover !== 'string' || rv.cover.length === 0) return;
      const cover = rv.cover;
      const at = `config.meshes.${part}.contour.regions[${i}].cover`;
      const regName = typeof rv.name === 'string' ? rv.name : String(i);
      if (!headSurface && !bodySurface) {
        c.fail(
          'CONFIG_TURN_BAND_COVER',
          at,
          `is "${cover}" on region "${regName}" of "${part}", which has no 2.5D turn "surface" role; cover reads a depth sheet only on a turn "surface" part`,
        );
        return;
      }
      if (bone === null || !bones.has(bone)) return;
      const regGroup = groupOf(bone);
      const inOtherGroup =
        headSurface && !bodySurface
          ? regGroup === 'body'
          : bodySurface && !headSurface
            ? regGroup === 'head'
            : regGroup !== null && segGroups.size === 1 && !segGroups.has(regGroup);
      if (!inOtherGroup || regGroup === null) {
        c.fail(
          'CONFIG_TURN_BAND_COVER',
          at,
          `is "${cover}" on region "${regName}" (bone "${bone}"), which is ${regGroup === null ? 'outside both 2.5D turn subtrees' : `in "${part}"'s own ${regGroup} turn group`}, so cover would read nothing; bind the region to a bone in the other turn group or remove cover`,
        );
        return;
      }
      const otherRoles = regGroup === 'head' ? headRoles : bodyRoles;
      const otherPath = regGroup === 'head' ? 'config.turn.roles' : 'config.turn.body.roles';
      if (!attached.has(cover)) {
        c.fail(
          'CONFIG_TURN_BAND_COVER',
          at,
          `names "${cover}", which config.meshes and config.regions do not attach; a declared part with role "surface" in ${otherPath} is required`,
        );
        return;
      }
      if (otherRoles?.[cover] !== 'surface') {
        c.fail(
          'CONFIG_TURN_BAND_COVER',
          at,
          `names "${cover}", which has role ${otherRoles === null || !(cover in otherRoles) ? 'none' : show(otherRoles[cover])} in ${otherPath}; role "surface" in the ${regGroup} turn group is required`,
        );
      }
    });
  }
}
