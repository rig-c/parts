import { type Check, type Json, isPlainObject } from './config-check.ts';
import { turnBindingChecks } from './config-turn-bindings.ts';
import { checkBand, checkBoundaryDepths, checkCounter, checkGridField, checkUnitDepthsField, type TurnReaders } from './config-turn-fields.ts';
import { checkLegacyPivots, checkTurnDepths } from './config-turn-legacy.ts';
import { checkBodyRoles, checkHeadRoles } from './config-turn-roles.ts';
import { checkFaceFractions } from './turn-face-fractions.ts';
import { TURN_BONE } from './turn-model.ts';

export { checkAnimationSetKeys, checkFaceAnimationBand, hasAlternateFaceSet } from './config-turn-animation.ts';
export { checkContourBandCovers } from './config-turn-covers.ts';
export type { TurnReaders } from './config-turn-fields.ts';

/** The parts `meshes` and `regions` attach, read off whatever they hold; `turn.depths` may name only these. */
export function attachedParts(meshes: Json, regions: Json): Set<string> {
  const out = new Set<string>();
  for (const v of [meshes, regions]) if (isPlainObject(v)) for (const k of Object.keys(v)) out.add(k);
  return out;
}

/**
 * `config.turn` (issue #251, `src/turn.ts`): `pivot`, the depth that stays put
 * when the control moves, and `depths`, each carried part's See-through
 * `depth_median` as `propose` read it. Neither has a default: a config without
 * `turn` gets no control, and one with it states both.
 *
 * - `CONFIG_FIELD_TYPE` / `CONFIG_FIELD_PRESENT` / `CONFIG_KEY_KNOWN`: not an
 *   object; `pivot` or `depths` absent; another key (records and annotations
 *   aside); a pivot or a depth that is not a finite number; `depths` not an
 *   object or empty.
 * - `CONFIG_NAME_RESOLVES`: a `depths` key that names no part `meshes` or
 *   `regions` attaches. Its keys are part names, so no annotation or record
 *   door is open there.
 * - `CONFIG_TURN_PIVOT_BEHIND_NEAREST`: a pivot at or in front of the nearest
 *   part's depth. The law divides by `pivot − nearest`, so at the nearest depth
 *   it has no value, and in front of it every part would travel against the
 *   dial — no part would be nearer than what stays put.
 * - `CONFIG_TURN_BONE_FREE`: `bones` declares a bone named {@link TURN_BONE},
 *   the control the rig stage adds.
 */

export function checkTurn(
  read: TurnReaders,
  c: Check,
  v: Json,
  attached: Set<string>,
  bones: Set<string>,
  hasAltFace: boolean,
  parts: readonly string[] = [],
  declaredSliders: ReadonlySet<string> = new Set(),
  meshParts: ReadonlySet<string> = new Set(),
  rawMeshes: Json = undefined,
  chains: ReadonlyMap<string, number> = new Map(),
  parents: ReadonlyMap<string, string> = new Map(),
): void {
  const at = 'config.turn';
  const hasRoles = isPlainObject(v) && 'roles' in v;
  const hasBody = isPlainObject(v) && 'body' in v;
  const hasDepths = isPlainObject(v) && 'depths' in v;
  const o = hasRoles
    ? read.roles(c, at, v)
    : hasBody && !hasDepths
      ? read.bodyOnly(c, at, v)
      : read.depths(c, at, v);
  if (o === null) return;
  const pivot = 'pivot' in o && c.number(`${at}.pivot`, o.pivot) ? (o.pivot as number) : null;
  if ('boundaryDepths' in o) checkBoundaryDepths(read, c, attached, `${at}.boundaryDepths`, o.boundaryDepths, o.roles);
  checkCounter(c, at, o);
  if ('grid' in o) checkGridField(c, attached, `${at}.grid`, o.grid);
  if ('unitDepths' in o) checkUnitDepthsField(c, attached, bones, `${at}.unitDepths`, o.unitDepths);
  const bindings = turnBindingChecks({ c, bones, rawMeshes, chains, parents });
  const context = { c, attached, bones, meshParts, bindings };
  if ('roles' in o) checkHeadRoles(context, at, o.roles, parts);
  if ('body' in o) checkBodyRoles(context, read, `${at}.body`, o.body, pivot, declaredSliders);
  if ('radius' in o) c.number(`${at}.radius`, o.radius, 'positive');
  if ('surface' in o) {
    const so = read.surface(c, `${at}.surface`, o.surface);
    if (so !== null && 'radius' in so) c.number(`${at}.surface.radius`, so.radius, 'positive');
  }
  let headPivot: number | null = null;
  if ('head' in o) {
    const ho = read.head(c, `${at}.head`, o.head);
    if (ho !== null) {
      if ('pivot' in ho && c.number(`${at}.head.pivot`, ho.pivot)) {
        headPivot = ho.pivot as number;
      }
      if ('radius' in ho) c.number(`${at}.head.radius`, ho.radius, 'positive');
    }
  }
  const depths = 'depths' in o ? checkTurnDepths(c, `${at}.depths`, o.depths, attached) : null;
  if ('band' in o) checkBand(read, c, at, o.band, hasAltFace);
  if ('deform' in o) checkFaceFractions(c, o.deform, at);
  if (!hasRoles && depths !== null) checkLegacyPivots(c, at, depths, pivot, headPivot);
  if (!hasRoles && (!hasBody || hasDepths) && bones.has(TURN_BONE)) {
    c.fail('CONFIG_TURN_BONE_FREE', `bone "${TURN_BONE}"`, `is the control the rig stage adds under root for config.turn, and config.bones already declares a bone of that name; rename it`);
  }
}
