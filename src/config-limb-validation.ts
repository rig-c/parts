import { type Json, type Check, show, partNameOk, isPlainObject } from './config-check.ts';
import type { LimbNames } from './config-coverage.ts';
import type { ObjectReaders } from './config-object-readers.ts';

export type LimbReaders = ObjectReaders<'limb' | 'split' | 'segment' | 'hybrid' | 'front' | 'layout' | 'layoutTarget'>;

/**
 * `config.limbs` (issue #349): `{<limb>: {segments: [{part, from, bone}, {part,
 * from, bone, joint, range?, cap?}, …]}}`, upper segment first. Refused field
 * by field: `part` a new part name (`CONFIG_PART_NAME`, `CONFIG_PART_UNIQUE`
 * against the plan, the patches, the cuts and every other limb part); `from`
 * a plan part or a cut's piece (`CONFIG_NAME_RESOLVES`), the segments of one
 * limb that take one part consecutive (`CONFIG_LIMB_FROM_RUN`: the cut
 * between them is a joint line, and a joint line has two sides); `bone` a
 * declared bone, each segment's bone the child of the one before
 * (`CONFIG_LIMB_BONES_CHAIN`: a bend is a rotation of the lower bone about
 * the joint, its origin); the first segment has no joint, every other names
 * one (`CONFIG_KEY_KNOWN`, `CONFIG_FIELD_PRESENT`); `range` two finite
 * degrees `[min, max]` with `min <= 0 <= max` (`CONFIG_LIMB_RANGE`: the range
 * is measured from rest, so rest is in it); `cap` a non-empty path; `edge`
 * `"feather"` (issue #360), the one value its field takes, and `cap_shape`
 * `"disc"` (issue #360) or `"ball"` (issue #579) — absent is the hard cut and
 * the layer's half-disc (`CONFIG_FIELD_TYPE` on any other); `cut_band` a whole number of px, 1 or
 * more (`CONFIG_FIELD_TYPE`), on a segment that takes the segment above's
 * part (`CONFIG_KEY_KNOWN`: between two layers nothing is cut). A limb
 * has two segments or more. With `names` null (no `bones`), bones are not
 * resolved. Returns the limb parts and the parts the limbs take.
 */
export function checkLimbs(readers: LimbReaders, c: Check, v: Json, made: { parts: string[]; patches: string[]; cuts: string[] }, names: { bones: Set<string>; parents: Map<string, string> } | null, resolveLayoutParts = true): LimbNames {
  const out: LimbNames = { parts: new Map(), consumed: new Map(), chains: new Map(), front: new Map() };
  if (!isPlainObject(v)) {
    c.fail('CONFIG_FIELD_TYPE', 'config.limbs', `is ${show(v)}; an object of limb name -> {"segments": [...]} is required`);
    return out;
  }
  const sources = new Set([...made.parts, ...made.cuts]);
  const firstAt = new Map<string, string>();
  const limbFroms = new Map<string, Set<string>>();
  const splitLimbs: string[] = [];
  for (const [limb, spec] of Object.entries(v)) {
    const at = `config.limbs.${limb}`;
    const o = readers.limb(c, at, spec);
    if (o === null) continue;
    if ('split' in o) {
      const sp = readers.split(c, `${at}.split`, o.split);
      if (sp !== null) {
        const hasLine = 'line' in sp;
        const hasEdge = 'edge' in sp;
        if ((hasLine && hasEdge) || (!hasLine && !hasEdge)) {
          c.fail('CONFIG_FIELD_TYPE', `${at}.split`, `is ${show(o.split)}; either "line" (a polyline of two or more [x, y] points in rig px) or "edge": "painting" is required, not both and not neither`);
        } else if (hasLine) {
          const pts = sp.line;
          const ok =
            Array.isArray(pts) &&
            pts.length >= 2 &&
            pts.every((p) => Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && Number.isFinite(p[0]) && typeof p[1] === 'number' && Number.isFinite(p[1]));
          if (!ok) {
            c.fail('CONFIG_FIELD_TYPE', `${at}.split.line`, `is ${show(pts)}; an array of two or more [x, y] points in rig px is required`);
          } else {
            const typed = pts as Array<[number, number]>;
            if (typed.every((p) => p[0] === typed[0][0] && p[1] === typed[0][1])) {
              c.fail('CONFIG_FIELD_TYPE', `${at}.split.line`, `is ${show(pts)}; a polyline with non-zero length is required — all points stand on [${typed[0].join(', ')}]`);
            } else splitLimbs.push(limb);
          }
        } else if (sp.edge !== 'painting') {
          c.fail('CONFIG_FIELD_TYPE', `${at}.split.edge`, `is ${show(sp.edge)}; "painting" is required — traces the covering limb's edge across the crossing from the painting's own stroke or silhouette`);
        } else splitLimbs.push(limb);
      }
    }
    if (!('segments' in o)) continue;
    if (!Array.isArray(o.segments) || o.segments.length < 2) {
      c.fail('CONFIG_FIELD_TYPE', `${at}.segments`, `is ${show(o.segments)}; an array of two segments or more, upper first, is required — a limb is cut at a joint, and a joint has a segment on each side`);
      continue;
    }
    const segs = o.segments as Json[];
    const segParts: Array<string | null> = [];
    const froms: Array<string | null> = [];
    const bones: Array<string | null> = [];
    segs.forEach((entry, i) => {
      const sat = `${at}.segments[${i}]`;
      const e = readers.segment(c, sat, entry);
      segParts.push(null);
      froms.push(null);
      bones.push(null);
      if (e === null) return;
      // The upper segment sits below no joint; every other sits below one, which it names.
      if (i === 0) {
        for (const k of ['joint', 'range', 'cap', 'edge', 'cap_shape', 'cut_band', 'hybrid'].filter((q) => q in e)) c.fail('CONFIG_KEY_KNOWN', `${sat}.${k}`, `is not a field on the upper segment; it sits below no joint, so ${k} belongs to the segment below the joint it names (segments[1] and on)`);
      } else if (!('joint' in e)) c.fail('CONFIG_FIELD_PRESENT', `${sat}.joint`, 'is absent and required; a segment after the first sits below a joint, at its bone\'s origin, and names it');
      if ('part' in e && c.string(`${sat}.part`, e.part)) {
        const name = e.part;
        if (!partNameOk(name)) c.fail('CONFIG_PART_NAME', `${sat}.part`, `names the part ${show(name)}; a part name is a file name, so it may not be empty, start with "." or hold a slash`);
        else if (made.parts.includes(name) || made.patches.includes(name) || made.cuts.includes(name)) {
          c.fail('CONFIG_PART_UNIQUE', `${sat}.part`, `names the part "${name}", which ${made.parts.includes(name) ? 'assemble.plan' : made.patches.includes(name) ? 'assemble.patches' : 'assemble.cuts'} already makes; a limb segment makes a part of its own`);
        } else if (firstAt.has(name)) c.fail('CONFIG_PART_UNIQUE', `${sat}.part`, `names the part "${name}" again (first at ${firstAt.get(name)})`);
        else {
          firstAt.set(name, sat);
          segParts[i] = name;
          if ('bone' in e && typeof e.bone === 'string') out.parts.set(name, { bone: e.bone, at: `config.limbs.${limb} segment ${i}` });
        }
      }
      if ('hybrid' in e && i > 0) {
        const h = readers.hybrid(c, `${sat}.hybrid`, e.hybrid);
        if (h !== null) {
          if (c.string(`${sat}.hybrid.part`, h.part)) {
            if (!partNameOk(h.part)) c.fail('CONFIG_PART_NAME', `${sat}.hybrid.part`, `is ${show(h.part)}; a part filename is required`);
            else if (firstAt.has(h.part) || [...made.parts, ...made.patches, ...made.cuts].includes(h.part)) c.fail('CONFIG_PART_UNIQUE', `${sat}.hybrid.part`, `names "${h.part}", already produced; a unique band name is required`);
            else {
              firstAt.set(h.part, `${sat}.hybrid`);
              if (typeof e.bone === 'string' && typeof bones[i - 1] === 'string') out.parts.set(h.part, { bone: e.bone, at: `${sat}.hybrid`, band: { limb, upper: bones[i - 1] as string } });
            }
          }
          if ('width' in h && !(typeof h.width === 'number' && Number.isFinite(h.width) && h.width > 0)) c.fail('CONFIG_FIELD_TYPE', `${sat}.hybrid.width`, `is ${show(h.width)}; finite full axial width above 0 rig px is required`);
        }
        for (const field of ['cap', 'cap_shape', 'edge', 'cut_band']) if (field in e) c.fail('CONFIG_HYBRID_CUT', `${sat}.${field}`, 'is declared with hybrid; the band replaces the cut and cap, so remove the cut option');
        if (e.from !== froms[i - 1]) c.fail('CONFIG_HYBRID_SOURCE', `${sat}.from`, `is ${show(e.from)}; the upper source ${show(froms[i - 1])} is required for one continuous band`);
      }
      if ('from' in e) {
        if (typeof e.from !== 'string' || !sources.has(e.from)) {
          c.fail('CONFIG_NAME_RESOLVES', `${sat}.from`, `is ${show(e.from)}; a part named in assemble.plan or made by an assemble.cuts entry is required — the layer the segment's pixels are cut from`);
        } else {
          froms[i] = e.from;
          if (!out.consumed.has(e.from)) out.consumed.set(e.from, limb);
        }
      }
      if ('bone' in e && c.string(`${sat}.bone`, e.bone)) {
        if (names !== null && !names.bones.has(e.bone)) c.fail('CONFIG_NAME_RESOLVES', `${sat}.bone`, `is "${e.bone}"; a bone config.bones declares is required (a chain's links are <chain>0, <chain>1, …)`);
        else bones[i] = e.bone;
      }
      if ('joint' in e) c.string(`${sat}.joint`, e.joint);
      if ('range' in e) {
        const r = e.range;
        const ok = Array.isArray(r) && r.length === 2 && r.every((n) => typeof n === 'number' && Number.isFinite(n));
        if (!ok) c.fail('CONFIG_FIELD_TYPE', `${sat}.range`, `is ${show(r)}; [min, max], two finite numbers of degrees from rest, is required`);
        else {
          const [lo, hi] = r as [number, number];
          if (!(lo <= 0 && 0 <= hi)) c.fail('CONFIG_LIMB_RANGE', `${sat}.range`, `is [${lo}, ${hi}]; min <= 0 <= max is required — the range is the bend from rest, and rest (0) is a pose the joint takes`);
        }
      }
      if ('cap' in e && !(typeof e.cap === 'string' && e.cap !== '')) {
        c.fail('CONFIG_FIELD_TYPE', `${sat}.cap`, `is ${show(e.cap)}; a non-empty path to a PNG is required, relative to the config's directory — the cap's image over the box assemble's limb line prints`);
      }
      // Issue #360: the cut's geometry at the joint, each field one value; absent is the hard cut and the layer's half-disc.
      if ('edge' in e && e.edge !== 'feather') {
        c.fail('CONFIG_FIELD_TYPE', `${sat}.edge`, `is ${show(e.edge)}; "feather" is required — the upper piece fades out across the cap instead of stopping at the joint line; leave edge out for the hard cut`);
      }
      if ('cap_shape' in e && e.cap_shape !== 'disc' && e.cap_shape !== 'ball') {
        c.fail('CONFIG_FIELD_TYPE', `${sat}.cap_shape`, `is ${show(e.cap_shape)}; "disc" or "ball" is required — "disc" the cap a disc of the limb's half-width about the joint, filled from the art, the upper segment's included; "ball" that disc on both sides of the joint line, its lower half written into the lower piece from the cap image where the piece's layer is transparent (issue #579); leave cap_shape out for the layer's half-disc of half the limb's width`);
      }
      // Issue #360 (item 14): the band the cut is placed in, whole px, on a joint whose two segments take one part.
      if ('cut_band' in e && i > 0) {
        if (!(typeof e.cut_band === 'number' && Number.isInteger(e.cut_band) && e.cut_band >= 1)) {
          c.fail('CONFIG_FIELD_TYPE', `${sat}.cut_band`, `is ${show(e.cut_band)}; a whole number of rig px, 1 or more, is required — the half-width of the band about the joint line the cut is placed in (the line there that crosses the fewest stroke pixels); leave cut_band out to cut at the joint line`);
        } else if (typeof e.from === 'string' && typeof froms[i - 1] === 'string' && froms[i - 1] !== e.from) {
          c.fail('CONFIG_KEY_KNOWN', `${sat}.cut_band`, `is not a field on a segment whose from ("${e.from}") is not the segment above's ("${String(froms[i - 1])}"); no line is cut between two layers — each segment takes its own part whole — so there is no cut to place`);
        }
      }
    });
    out.chains.set(limb, {
      parts: segParts.filter((q): q is string => q !== null),
      bones: bones.filter((q): q is string => q !== null),
      froms: [...new Set(froms.filter((q): q is string => q !== null))],
    });
    limbFroms.set(limb, new Set(froms.filter((f): f is string => f !== null)));
    froms.forEach((f, i) => {
      if (f === null || i === 0 || froms[i - 1] === f) return;
      const back = froms.slice(0, i - 1).lastIndexOf(f);
      if (back >= 0) {
        c.fail('CONFIG_LIMB_FROM_RUN', `${at}.segments[${i}].from`, `is "${f}", which segments[${back}] takes too with another part between them; the segments that take one part must be consecutive — the cut between two of them is the joint line, and it has two sides`);
      }
    });
    if (names !== null) {
      bones.forEach((b, i) => {
        if (i === 0 || b === null || bones[i - 1] === null) return;
        const parent = names.parents.get(b);
        if (parent !== bones[i - 1]) {
          c.fail('CONFIG_LIMB_BONES_CHAIN', `${at}.segments[${i}].bone`, `is "${b}", whose parent is ${parent === undefined ? 'not declared' : `"${parent}"`}; "${bones[i - 1]}", the bone of segments[${i - 1}], is required — the lower segment turns about the joint on a bone that hangs from the upper's`);
        }
      });
    }
  }
  for (const limb of splitLimbs) {
    const myFroms = limbFroms.get(limb) ?? new Set<string>();
    if (myFroms.size === 0) continue;
    const sharers = [...limbFroms.entries()].filter(([other, fs]) => other !== limb && [...myFroms].some((f) => fs.has(f)));
    if (sharers.length === 0) {
      c.fail('CONFIG_FIELD_TYPE', `config.limbs.${limb}.split`, `is declared on "${limb}", whose from part(s) (${[...myFroms].map((f) => `"${f}"`).join(', ')}) no other limb takes; a per-limb split divides a part shared by two limbs`);
    } else {
      const otherSplit = sharers.find(([other]) => splitLimbs.includes(other));
      if (otherSplit !== undefined) {
        const sharedFrom = [...myFroms].find((f) => otherSplit[1].has(f)) as string;
        c.fail('CONFIG_FIELD_TYPE', `config.limbs.${limb}.split`, `is declared on "${limb}" and on "${otherSplit[0]}", which both take "${sharedFrom}"; declare split on the covering limb alone`);
      }
    }
  }
  checkLimbLayouts(readers, c, v, made, out, resolveLayoutParts);
  checkLimbFronts(readers, c, v, made, out, resolveLayoutParts);
  return out;
}

/**
 * Issue #664: `config.limbs.<limb>.front` — `parts` a nonempty list of this
 * limb's own segment parts, each once (`CONFIG_FRONT_SCOPE`); `after` one
 * produced part, the same notion {@link checkLimbLayouts} holds a part target
 * to, and not a part of this limb (`CONFIG_FRONT_NAME`). A front slot and an
 * explicit layout are not composed: a config declaring both, on one limb or on
 * two, is refused (`CONFIG_FRONT_LAYOUT`).
 */
function checkLimbFronts(readers: LimbReaders, c: Check, limbs: Record<string, Json>, made: { parts: string[]; patches: string[]; cuts: string[] }, names: LimbNames, resolveParts: boolean): void {
  const produced = new Set([...made.parts, ...made.patches, ...made.cuts].filter((n) => !names.consumed.has(n)));
  for (const n of names.parts.keys()) produced.add(n);
  const layouts = Object.entries(limbs).filter(([, raw]) => isPlainObject(raw) && 'layout' in raw).map(([l]) => l);
  for (const [limb, raw] of Object.entries(limbs)) {
    if (!isPlainObject(raw) || !('front' in raw)) continue;
    const at = `config.limbs.${limb}.front`;
    if (layouts.length > 0) {
      c.fail(
        'CONFIG_FRONT_LAYOUT',
        at,
        `is declared while ${layouts.map((l) => `config.limbs.${l}.layout`).join(', ')} ${layouts.length === 1 ? 'is' : 'are'} declared; version 1 of front slots does not compose with an explicit limb layout (issue #647) — the layout's adjacency proof would have to move the front slots too — so declare one or the other on a rig`,
      );
    }
    const f = readers.front(c, at, raw.front);
    if (f === null) continue;
    const own = names.chains.get(limb)?.parts ?? [];
    if ('parts' in f) {
      const ps = f.parts;
      if (!Array.isArray(ps) || ps.length === 0 || !ps.every((p) => typeof p === 'string' && own.includes(p))) {
        c.fail('CONFIG_FRONT_SCOPE', `${at}.parts`, `is ${show(ps)}; a nonempty list of this limb's own segment parts (${own.join(', ')}) is required — a front slot is a second slot for one of its segments`);
      } else if (new Set(ps).size !== ps.length) {
        c.fail('CONFIG_FRONT_SCOPE', `${at}.parts`, `is ${show(ps)}; each segment part is named once`);
      } else {
        for (const p of ps as string[]) {
          names.front.set(p, limb);
          // The front slot is named <part>_front; a part already made under that name would take the same slot name.
          if (produced.has(`${p}_front`)) c.fail('CONFIG_FRONT_NAME', `${at}.parts`, `names "${p}", whose front slot "${p}_front" is the name of a part this config already makes; rename that part, since a slot name is held once`);
        }
      }
    }
    if ('after' in f && c.string(`${at}.after`, f.after)) {
      const n = f.after;
      if (own.includes(n)) {
        c.fail('CONFIG_FRONT_NAME', `${at}.after`, `names "${n}", a segment part of this same limb; a front slot is placed after a part the limb is drawn behind, never after its own segment`);
      } else if (resolveParts && !produced.has(n)) {
        const consumed = names.consumed.get(n);
        c.fail('CONFIG_FRONT_NAME', `${at}.after`, `names "${n}"; a produced part (${[...produced].join(', ')}) is required${consumed === undefined ? '' : `; "${n}" is consumed by limb "${consumed}" into ${names.chains.get(consumed)?.parts.join(', ')}`}`);
      }
    }
  }
}

/** Validate after every limb is known; a declaration may refer forward by name. */
function checkLimbLayouts(readers: LimbReaders, c: Check, limbs: Record<string, Json>, made: { parts: string[]; patches: string[]; cuts: string[] }, names: LimbNames, resolveParts: boolean): void {
  const produced = new Set([...made.parts, ...made.patches, ...made.cuts].filter((n) => !names.consumed.has(n)));
  for (const n of names.parts.keys()) produced.add(n);
  for (const [limb, raw] of Object.entries(limbs)) {
    if (!isPlainObject(raw) || !('layout' in raw)) continue;
    const at = `config.limbs.${limb}.layout`;
    const l = readers.layout(c, at, raw.layout);
    if (l === null) continue;
    const sides = ['before', 'after'].filter((s) => s in l);
    if (sides.length !== 1) c.fail('CONFIG_LAYOUT_TARGET', at, 'exactly one of before or after is required; it means immediate setup-slot adjacency');
    for (const side of sides) {
      const t = readers.layoutTarget(c, `${at}.${side}`, l[side]);
      if (t === null) continue;
      const keys = ['limb', 'part'].filter((k) => k in t);
      if (keys.length !== 1) { c.fail('CONFIG_LAYOUT_TARGET', `${at}.${side}`, 'exactly one typed target, {limb: name} or {part: name}, is required'); continue; }
      const k = keys[0], n = t[k];
      if (!c.string(`${at}.${side}.${k}`, n)) continue;
      if (k === 'limb' ? !Object.hasOwn(limbs, n) : resolveParts && !produced.has(n)) {
        const consumed = names.consumed.get(n);
        c.fail('CONFIG_LAYOUT_NAME', `${at}.${side}.${k}`, `names "${n}"; ${k === 'limb' ? `a declared limb (${Object.keys(limbs).join(', ')})` : `a produced part (${[...produced].join(', ')})`} is required${consumed === undefined ? '' : `; "${n}" is consumed by limb "${consumed}" into ${names.chains.get(consumed)?.parts.join(', ')}`}`);
      }
    }
    if (!('parts' in l)) continue;
    const own = names.chains.get(limb)?.parts ?? [];
    if (!Array.isArray(l.parts) || l.parts.length === 0 || !l.parts.every((p) => typeof p === 'string' && own.includes(p))) {
      c.fail('CONFIG_LAYOUT_SCOPE', `${at}.parts`, `is ${show(l.parts)}; a nonempty list of this limb's source-bound segment parts (${own.join(', ')}) is required; rider names are not selectors`);
      continue;
    }
    const positions = l.parts.map((p) => own.indexOf(p as string)).sort((a, b) => a - b);
    if (new Set(positions).size !== positions.length || positions.some((p, i) => i > 0 && p !== positions[i - 1] + 1)) {
      c.fail('CONFIG_LAYOUT_SCOPE', `${at}.parts`, `is ${show(l.parts)}; distinct consecutive segment-part references in ${own.join(', ')} are required`);
    }
  }
}
