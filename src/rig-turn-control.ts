import { turnRidersByBone } from './config-binding.ts';
import { ROOT_BONE, type ConfigConstraint } from './config-model.ts';
import type { CharacterConfig } from './config.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { PartsFile } from './parts.ts';
import { type RigBone, type RigSpec, type DetachedRule, type TurnRow, STILL_SUFFIX } from './rig-model.ts';
import { signed4 } from './rig-turn-diagnostics.ts';
import { pyRound } from './round.ts';
import { readTag } from './tags.ts';
import {
  TURN_BONE, TURN_CARRIER_TAG, TURN_PLACES, TURN_RIDER_APART, TURN_RIDER_TAGS,
  turnRiderDepth, type TurnSpec, turnConstraintName, turnFractions, turnNearest, turnTwin,
} from './turn-model.ts';

/** Keep the parts reader and its assembly dependencies at the rig entry. */
export function bindTurnControl(tagOf: (from: string) => string | null, frontSuffix: () => string) {
  /**
   * Issue #535: `CONFIG_TURN_RIDER_DEPTH` — an authored `turn.depths` entry for a
   * rider by bone ({@link turnRidersByBone}: a part every ownable bone of which
   * another carried part hosts, the host being the one binding it with the most
   * `opaque_px`) whose fraction differs from its host's by more than
   * {@link TURN_RIDER_APART} of the dial: the ornament would float off what it is
   * pinned to. Read here, not by the config loader, because the host is chosen by
   * `opaque_px`, which only parts.json holds. The candidates are the parts
   * `turn.depths` carries, in parts.json order; a face rider (issue #271: a part
   * from an eye-group, nose or mouth layer beside exactly one part from a `face`
   * layer) is read by its tag, never by its bones, as `propose` reads it.
   */
  function turnRiderProblems(turn: TurnSpec, cfg: CharacterConfig, recs: PartsFile['parts']): Problem[] {
    if (turn.depths === undefined || turn.pivot === undefined) return [];
    const depths = turn.depths;
    const pivot = turn.pivot;
    const baseOf = (from: string): string | null => {
      const t = tagOf(from);
      return t === null ? null : (readTag(t)?.base ?? null);
    };
    const faces = recs.filter((r) => baseOf(r.from) === TURN_CARRIER_TAG && r.cut_from === undefined);
    const tagRider = (from: string): boolean => {
      const b = baseOf(from);
      return faces.length === 1 && b !== null && TURN_RIDER_TAGS.includes(b);
    };
    const carried = recs.filter((r) => Object.hasOwn(depths, r.name) && !tagRider(r.from));
    const { riders } = turnRidersByBone(cfg, carried.map((r) => ({ part: r.name, area: r.opaque_px })));
    if (riders.size === 0) return [];
    const nearest = turnNearest(depths);
    if (nearest === null) return [];
    const span = pivot - nearest.depth;
    const order = recs.map((r) => r.name);
    const frac = new Map(turnFractions(turn, order).map((f) => [f.part, f.fraction]));
    const problems: Problem[] = [];
    for (const [part, ride] of riders) {
      const fp = frac.get(part) as number;
      const fh = frac.get(ride.host) as number;
      const diff = Math.abs(fp - fh);
      if (!(diff > TURN_RIDER_APART)) continue;
      const above = order.indexOf(part) > order.indexOf(ride.host);
      const want = pyRound(turnRiderDepth(depths[ride.host], above), TURN_PLACES + 3);
      problems.push({
        code: 'CONFIG_TURN_RIDER_DEPTH',
        object: `config.turn.depths.${part}`,
        detail:
          `is ${depths[part]}, fraction ${signed4(fp)} of the dial; "${part}" rides "${ride.host}" by bone — every ownable bone it binds (${ride.bones.join(', ')}) is hosted by "${ride.host}", the carried part binding it with the most opaque px — ` +
          `whose depth ${depths[ride.host]} travels ${signed4(fh)}: the difference ${pyRound(diff, 4)} is more than ${TURN_RIDER_APART} of pivot − nearest (${pivot} − ${nearest.depth} = ${pyRound(span, TURN_PLACES)}), so at the dial's x the part leaves what it rides by ${pyRound(diff, 4)} of it; ` +
          `the host's depth ${above ? '−' : '+'} 0.001 (${want}, drawn ${above ? 'above' : 'under'} it) is required, or redraft the turn with propose --full/--head`,
      });
    }
    return problems;
  }

  /**
   * The turn control (issue #251, `src/turn.ts`), added to a built rig in place:
   * the control {@link TURN_BONE} under `root` at its origin, nothing keying it;
   * for each part `config.turn.depths` lists, in parts.json order, a leaf twin of
   * every bone the part's slots bind (its region's bone, a blink.still piece's
   * bone, a mesh's slot bone and every bone its weights name), in `bones`
   * declaration order (issue #746) — an identity child,
   * x 0, y 0, no rotation, so its world transform is its bone's exactly and every
   * idle key, physics step or constraint on the bone reaches it — the part's
   * slots and weights moved onto the twins, and one transform constraint per part
   * that adds `fraction · turn.x` to each twin's world x (`localSource`, read
   * off the control's local x; world target; `additive`).
   *
   * Why its own twins and not the `<bone>_ctl` controls: a control is a parent,
   * keyed by the idle, and carries every part on its bone and every bone under
   * it, so it cannot hold two parts at two depths; a leaf twin per part and bone
   * moves that part and nothing else, and nothing else keys or constrains it. A
   * mesh moves as a whole because its weights sum to 1 and every twin it binds
   * moves by the same world offset.
   *
   * At rest the control's x is 0, so each constraint adds `0 · fraction` to
   * world x. At rest: with `turn` declared, no pixel differs by more than 1
   * level at dial 0 (not byte-identical; the cause is float noise in the
   * identity child bones, and the constraints add nothing); without `turn`,
   * byte-identical. The constraints come
   * after the config's own, so a physics constraint on a bone has run before its
   * twin is moved. A part at the pivot depth (fraction 0) gets no twin and no
   * constraint. A name the turn needs that is taken is refused by name
   * (`RIG_TURN_NAME_FREE`).
   */
  function applyTurn(
    turn: TurnSpec,
    order: readonly string[],
    bones: RigBone[],
    slots: RigSpec['slots'],
    skin: RigSpec['skins']['default'],
    constraints: readonly ConfigConstraint[],
    frontSlots: ReadonlySet<string> = new Set(),
    slotFamilies: ReadonlyMap<string, readonly string[]> = new Map(),
    stops: ReadonlyArray<{ links: readonly string[] }> | null = null,
    orderByDeclaration: boolean = true,
  ): { constraints: Array<Record<string, unknown>>; detached: DetachedRule[]; rows: TurnRow[] } {
    // parts.ts can load this entry before its suffix has initialized.
    const FRONT_SUFFIX = frontSuffix();
    const problems: Problem[] = [];
    const undrawn = new Map<string, string>();
    for (const s of stops ?? []) for (const l of s.links) undrawn.set(`${l}_d`, l);
    const boneOrder = new Map(bones.map((b, i) => [b.name, i * 2]));
    const orderOf = (b: string): number => {
      const direct = boneOrder.get(b);
      if (direct !== undefined) return direct;
      const base = undrawn.get(b);
      const baseIdx = base === undefined ? undefined : boneOrder.get(base);
      if (baseIdx === undefined) throw new Error(`applyTurn: bound bone "${b}" is not in bones`);
      return baseIdx + 1;
    };
    const taken = new Set(bones.map((b) => b.name));
    const transforms = new Set(constraints.filter((c) => c.type === 'transform').map((c) => c.name));
    if (taken.has(TURN_BONE)) problems.push({ code: 'RIG_TURN_NAME_FREE', object: `bone "${TURN_BONE}"`, detail: 'is the control the rig stage adds for config.turn, and the rig already has a bone of that name; rename it' });
    const rows: TurnRow[] = [];
    for (const f of turnFractions(turn, order)) {
      const row: TurnRow = { ...f, twins: [] };
      rows.push(row);
      if (f.fraction === 0) continue;
      const family = new Set(slotFamilies.get(f.part) ?? [f.part]);
      // A declared front slot (issue #664) rides its part; a part merely named `<part>_front` is a part of its own.
      const mine = slots.filter((sl) => family.has(sl.name) || sl.name === `${f.part}${STILL_SUFFIX}` || (sl.name === `${f.part}${FRONT_SUFFIX}` && frontSlots.has(sl.name)));
      const bound: string[] = [];
      const bind = (b: string): void => {
        if (!bound.includes(b)) bound.push(b);
      };
      for (const sl of mine) {
        bind(sl.bone);
        for (const att of Object.values(skin[sl.name] ?? {})) if ('type' in att && att.weights !== undefined) for (const v of att.weights) for (const w of v) bind(w.bone);
      }
      for (const b of bound) orderOf(b);
      if (orderByDeclaration) bound.sort((a, b) => orderOf(a) - orderOf(b));
      for (const b of bound) {
        const twin = turnTwin(f.part, b);
        if (taken.has(twin)) problems.push({ code: 'RIG_TURN_NAME_FREE', object: `bone "${twin}"`, detail: `is the twin that carries part "${f.part}" on "${b}" under config.turn, and the rig already has a bone of that name; rename it` });
        taken.add(twin);
        row.twins.push({ bone: b, twin });
      }
      const cname = turnConstraintName(f.part);
      if (transforms.has(cname)) problems.push({ code: 'RIG_TURN_NAME_FREE', object: `transform constraint "${cname}"`, detail: `is the constraint that carries part "${f.part}" under config.turn, and config.constraints already names a transform constraint so; rename it` });
    }
    refuseIfAny(problems);
    bones.push({ name: TURN_BONE, parent: ROOT_BONE, x: 0, y: 0 });
    const out: Array<Record<string, unknown>> = [];
    const detached: DetachedRule[] = [];
    for (const row of rows) {
      if (row.twins.length === 0) continue;
      const family = new Set(slotFamilies.get(row.part) ?? [row.part]);
      const twinOf = new Map(row.twins.map((t) => [t.bone, t.twin]));
      for (const t of row.twins) bones.push({ name: t.twin, parent: t.bone, x: 0, y: 0 });
      for (const sl of slots) {
        if (!family.has(sl.name) && sl.name !== `${row.part}${STILL_SUFFIX}` && !(sl.name === `${row.part}${FRONT_SUFFIX}` && frontSlots.has(sl.name))) continue;
        sl.bone = twinOf.get(sl.bone) as string;
        const atts = skin[sl.name] ?? {};
        for (const [k, att] of Object.entries(atts)) {
          if ('type' in att && att.weights !== undefined) atts[k] = { ...att, weights: att.weights.map((v) => v.map((w) => ({ ...w, bone: twinOf.get(w.bone) as string }))) };
        }
      }
      const cname = turnConstraintName(row.part);
      out.push({ type: 'transform', name: cname, bones: row.twins.map((t) => t.twin), source: TURN_BONE, localSource: true, additive: true, properties: { x: { to: { x: { scale: row.fraction } } } } });
      for (const t of row.twins) {
        detached.push({ bone: TURN_BONE, notUnder: t.twin, why: `rig-parts: "${TURN_BONE}" is the source of transform constraint "${cname}" (config.turn, issue #251), and "${t.twin}" is a bone it drives; under it, driving it would move what it follows` });
      }
    }
    return { constraints: out, detached, rows };
  }

  return { turnRiderProblems, applyTurn };
}
