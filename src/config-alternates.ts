import { baseAnchorProblems } from './baseanchor.ts';
import { foldName } from './errors.ts';
import { setFocusProblems } from './setfocus.ts';
import { KEYPOINT_NAMES } from './skeleton.ts';
import { AUTHOR_LABEL_RULE, AUTHOR_PREFIX, readLayerTag } from './tags.ts';
import { type Json, type Check, show, partNameOk, isPlainObject } from './config-check.ts';
import { DEFAULT_BUST_BONE_R, DEFAULT_BUST_BONE_L, ROOT_BONE } from './config-model.ts';
import { rawRegionBone } from './config-binding.ts';
import { checkHeadBox } from './config-assembly.ts';
import { explicitIslandSlotNames, type LimbNames } from './config-coverage.ts';
import type { ObjectReaders } from './config-object-readers.ts';
import { checkCuts, type CutReaders } from './config-assembly-plan.ts';

export interface AlternateReaders extends ObjectReaders<'alternate'> {
  cuts: CutReaders;
}

export function checkAlternates(
  readers: AlternateReaders,
  c: Check,
  v: Json,
  made: { parts: string[]; patches: string[]; cuts: string[] },
  limbs: LimbNames | null,
  bones: Set<string> | null = null,
  chains: Map<string, number> | null = null,
  regions: Json = undefined,
  meshes: Json = undefined,
): void {
  const p = 'config.assemble.alternates';
  if (!c.array(p, v, true)) return;
  const baseSlots = new Set<string>([
    ...made.parts.filter((n) => !(limbs?.consumed.has(n) ?? false)),
    ...made.patches,
    ...made.cuts,
    ...(limbs?.parts.keys() ?? []),
  ]);
  const allSlots = new Set<string>([
    ...baseSlots,
    ...explicitIslandSlotNames(baseSlots, meshes),
  ]);
  const seenNames = new Map<string, { index: number; name: string }>();
  (v as Json[]).forEach((entry, i) => {
    const at = `${p}[${i}]`;
    const e = readers.alternate(c, at, entry);
    if (e === null) return;
    if ('name' in e && c.string(`${at}.name`, e.name)) {
      if (!partNameOk(e.name)) c.fail('CONFIG_PART_NAME', `${at}.name`, `names the set ${show(e.name)}; a set name is a file prefix, so it may not be empty, start with "." or hold a slash`);
      if (seenNames.has(foldName(e.name))) c.fail('CONFIG_PART_UNIQUE', `${at}.name`, `names the set "${e.name}" again (first at alternates[${seenNames.get(foldName(e.name))!.index}] ("${seenNames.get(foldName(e.name))!.name}"))`);
      else seenNames.set(foldName(e.name), { index: i, name: e.name });
    }
    for (const k of ['source', 'full', 'head', 'skeleton'] as const) {
      if (k in e) c.string(`${at}.${k}`, e[k]);
    }
    if ('focus' in e) c.problems.push(...setFocusProblems(e.focus, `${at} (set ${show(e.name)}).focus`));
    if ('anchor' in e) {
      if (!('skeleton' in e)) c.fail('CONFIG_FIELD_PRESENT', `${at}.skeleton`, 'is absent; anchor registers a skeleton set and requires its skeleton file');
      const a = e.anchor;
      if (!isPlainObject(a) || Object.keys(a).length < 1 || Object.keys(a).length > 2) {
        c.fail('CONFIG_FIELD_TYPE', `${at}.anchor`, `is ${show(a)}; one or two keypoint name -> declared base bone entries are required`);
      } else for (const [keypoint, bone] of Object.entries(a)) {
        if (!(KEYPOINT_NAMES as readonly string[]).includes(keypoint)) c.fail('CONFIG_KEY_KNOWN', `${at}.anchor.${keypoint}`, `is not a body-18 keypoint; one of ${KEYPOINT_NAMES.join(', ')} is required`);
        if (typeof bone !== 'string' || (bones !== null && !bones.has(bone))) c.fail('CONFIG_NAME_RESOLVES', `${at}.anchor.${keypoint}`, `names ${show(bone)}; a bone config.bones declares is required`);
      }
    }
    if ('drawn' in e) {
      const d = e.drawn;
      if (!isPlainObject(d) || Object.keys(d).length === 0) {
        c.fail('CONFIG_FIELD_TYPE', `${at}.drawn`, `is ${show(d)}; a non-empty object of bone name -> drawn world angle in Spine degrees is required`);
      } else {
        for (const [bName, deg] of Object.entries(d)) {
          if (bones !== null && !bones.has(bName)) {
            c.fail('CONFIG_NAME_RESOLVES', `${at}.drawn.${bName}`, `names "${bName}", which config.bones does not declare`);
          }
          c.number(`${at}.drawn.${bName}`, deg);
        }
      }
    }
    if ('tips' in e) {
      if (!isPlainObject(e.tips) || Object.keys(e.tips).length === 0) {
        c.fail('CONFIG_FIELD_TYPE', `${at}.tips`, `is ${show(e.tips)}; a non-empty object of declared bone name -> [x, y] in full source-crop pixels is required`);
      } else for (const [bone, point] of Object.entries(e.tips)) {
        const path = `${at}.tips.${bone}`;
        if (bones !== null && (bone === ROOT_BONE || !bones.has(bone))) c.fail('CONFIG_NAME_RESOLVES', path, `names "${bone}", which config.bones does not declare as a single bone or expanded chain link`);
        if (!Array.isArray(point) || point.length !== 2 || !point.every((n) => typeof n === 'number' && Number.isFinite(n))) {
          c.fail('CONFIG_FIELD_TYPE', path, `is ${show(point)}; a finite point [x, y] in full source-crop pixels is required`);
        }
      }
    }
    if ('head_box' in e) checkHeadBox(c, `${at}.head_box`, e.head_box);
    const altCuts = 'cuts' in e ? checkCuts(readers.cuts, c, e.cuts, made.parts, [], `${at}.cuts`) : [];
    let cutsConsumedLimb = false;
    if (limbs !== null && 'cuts' in e && Array.isArray(e.cuts)) {
      e.cuts.forEach((ce, ci) => {
        if (!isPlainObject(ce) || typeof ce.from !== 'string') return;
        const byLimb = limbs.consumed.get(ce.from);
        if (byLimb !== undefined) {
          cutsConsumedLimb = true;
          const segList = (limbs.chains.get(byLimb)?.parts ?? []).map((s) => `"${s}"`).join(', ');
          c.fail(
            'CONFIG_LIMB_SET_JOINTS',
            `${at}.cuts[${ci}].from`,
            `cuts "${ce.from}", which config.limbs.${byLimb} cuts at the base's joints into ${segList}; a gesture set over a limb chain is cut at the base's joints and may not declare its own polygon cuts for that layer`,
          );
        }
      });
    }
    const validParts = new Set<string>([...allSlots, ...altCuts]);
    const seenParts = new Set<string>();
    if ('parts' in e && c.array(`${at}.parts`, e.parts, true)) {
      (e.parts as Json[]).forEach((pn, k) => {
        if (!c.string(`${at}.parts[${k}]`, pn)) return;
        const byLimb = limbs?.consumed.get(pn);
        if (byLimb !== undefined) {
          const segList = (limbs?.chains.get(byLimb)?.parts ?? []).map((s) => `"${s}"`).join(', ');
          c.fail(
            'CONFIG_LIMB_SET_JOINTS',
            `${at}.parts[${k}]`,
            `names "${pn}", which config.limbs.${byLimb} cuts at the base's joints into ${segList}; a gesture set covers the limb chain's segment parts at the base's joints, not the unsplit layer`,
          );
        } else if (!validParts.has(pn)) {
          c.fail('CONFIG_NAME_RESOLVES', `${at}.parts[${k}]`, `is ${show(pn)}; a slot of the base rig (or a part made by this alternate's cuts) is required`);
        } else if (seenParts.has(pn)) {
          c.fail('CONFIG_PART_UNIQUE', `${at}.parts[${k}]`, `repeats "${pn}"; each covered part is named once`);
        } else seenParts.add(pn);
      });
    }
    const seenHides = new Set<string>();
    if ('hides' in e && c.array(`${at}.hides`, e.hides, false)) {
      (e.hides as Json[]).forEach((hn, k) => {
        if (!c.string(`${at}.hides[${k}]`, hn)) return;
        const byLimb = limbs?.consumed.get(hn);
        if (byLimb !== undefined) {
          const segList = (limbs?.chains.get(byLimb)?.parts ?? []).map((s) => `"${s}"`).join(', ');
          c.fail(
            'CONFIG_LIMB_SET_JOINTS',
            `${at}.hides[${k}]`,
            `names "${hn}", which config.limbs.${byLimb} cuts at the base's joints into ${segList}; a gesture set covers the limb chain's segment parts at the base's joints, not the unsplit layer`,
          );
        } else if (!allSlots.has(hn)) {
          c.fail('CONFIG_NAME_RESOLVES', `${at}.hides[${k}]`, `is ${show(hn)}; a slot of the base rig is required`);
        } else if (seenHides.has(hn)) {
          c.fail('CONFIG_PART_UNIQUE', `${at}.hides[${k}]`, `repeats "${hn}"; each hidden slot is named once`);
        } else seenHides.add(hn);
      });
    }
    if ('layers' in e) {
      if (!isPlainObject(e.layers)) c.fail('CONFIG_FIELD_TYPE', `${at}.layers`, `is ${show(e.layers)}; an object of covered part -> layer name is required`);
      else for (const [part, layer] of Object.entries(e.layers)) {
        const path = `${at}.layers.${part}`;
        const covered = ('parts' in e ? seenParts : allSlots).has(part) && !seenHides.has(part);
        if (!covered) c.fail('CONFIG_SET_LAYERS', path, `names "${part}", which the set does not cover; name a covered, nonhidden part`);
        if (limbs?.parts.get(part)?.band !== undefined) c.fail('CONFIG_SET_LAYERS', path, `names generated band "${part}"; select the shared layer through its rigid segment parts, not a separate band layer`);
        if (made.patches.includes(part)) c.fail('CONFIG_SET_LAYERS', path, `names the painting patch "${part}", which has no run layer source; declare a layer-backed plan part instead`);
        if (typeof layer !== 'string' || readLayerTag(layer) === null) c.fail('CONFIG_TAG_KNOWN', path, `is ${show(layer)}; a See-through v3 tag or "${AUTHOR_PREFIX}<label>" is required; ${AUTHOR_LABEL_RULE}`);
      }
    }
    if ('base_anchor' in e) c.problems.push(...baseAnchorProblems(e.base_anchor, `${at}.base_anchor`, new Set([...('parts' in e ? seenParts : baseSlots)].filter(n => !seenHides.has(n))), new Set(made.patches), isPlainObject(regions) ? new Set(Object.keys(regions).filter(n => !isPlainObject(meshes) || !Object.hasOwn(meshes, n))) : undefined));
    // Issue #664: a part the set draws on its front slot is one the set covers and a limb declares a front slot for.
    if ('front' in e) {
      if (!Array.isArray(e.front) || e.front.length === 0) {
        c.fail('CONFIG_SET_FRONT', `${at}.front`, `is ${show(e.front)}; a nonempty list of covered limb segment parts with a declared front slot is required`);
      } else {
        const seenFront = new Set<string>();
        (e.front as Json[]).forEach((fn, k) => {
          if (!c.string(`${at}.front[${k}]`, fn)) return;
          const declaredBy = limbs?.front.get(fn);
          const covered = 'parts' in e && seenParts.has(fn) && !seenHides.has(fn);
          if (seenFront.has(fn)) c.fail('CONFIG_SET_FRONT', `${at}.front[${k}]`, `repeats "${fn}"; each front part is named once`);
          else if (!covered) {
            c.fail('CONFIG_SET_FRONT', `${at}.front[${k}]`, `names "${fn}", which this set does not cover${'parts' in e ? ` (its parts less its hides: ${[...seenParts].filter((q) => !seenHides.has(q)).map((q) => `"${q}"`).join(', ') || 'none'})` : ' (a set without parts is a full set; front slots are for a subset set over a limb)'}; a set draws on a front slot only the parts it covers`);
          } else if (declaredBy === undefined) {
            const declared = [...(limbs?.front.keys() ?? [])].map((q) => `"${q}"`).join(', ') || 'none';
            c.fail('CONFIG_SET_FRONT', `${at}.front[${k}]`, `names "${fn}", which no config.limbs.<limb>.front.parts lists (front slots declared: ${declared}); declare the front slot on its limb first`);
          }
          seenFront.add(fn);
        });
      }
    }
    if ('parts' in e && limbs !== null) {
      for (const [limbName, chain] of limbs.chains) {
        const coveredSegs = chain.parts.filter((sp) => seenParts.has(sp) && !seenHides.has(sp));
        const hiddenSegs = chain.parts.filter((sp) => seenHides.has(sp));
        const bands = [...limbs.parts].filter(([, p]) => p.band?.limb === limbName).map(([name]) => name);
        const selectedBands = bands.filter((n) => seenParts.has(n)), hiddenBands = bands.filter((n) => seenHides.has(n));
        if ((coveredSegs.length > 0 || hiddenSegs.length > 0 || selectedBands.length > 0 || hiddenBands.length > 0) && (coveredSegs.length !== chain.parts.length || hiddenBands.length > 0)) {
          c.fail(
            'CONFIG_LIMB_SET_JOINTS',
            `${at}.parts`,
            `covers [${coveredSegs.map((s) => `"${s}"`).join(', ')}]${hiddenSegs.length > 0 ? ` (and hides [${hiddenSegs.map((s) => `"${s}"`).join(', ')}])` : ''} of config.limbs.${limbName}, which cuts at the base's joints into [${chain.parts.map((s) => `"${s}"`).join(', ')}]; a gesture set over a limb chain must cover all ${chain.parts.length} of its segment parts so it is cut at the base's joints${hiddenBands.length === 0 ? '' : `; generated bands [${hiddenBands.join(', ')}] cannot be hidden independently`}`,
          );
        } else if (coveredSegs.length === chain.parts.length && !cutsConsumedLimb && 'cuts' in e && Array.isArray(e.cuts) && e.cuts.length > 0) {
          c.fail(
            'CONFIG_LIMB_SET_JOINTS',
            `${at}.cuts`,
            `declares custom polygon cuts on a gesture set covering config.limbs.${limbName}; a gesture set is cut at the base's joints and declares no cuts of its own`,
          );
        }
      }
    }
    if ('parts' in e && 'drawn' in e && isPlainObject(e.drawn)) {
      const activeParts = [...seenParts].filter((pn) => !seenHides.has(pn));
      const coveredBones = new Set<string>();
      let allPartsResolved = activeParts.length > 0;
      for (const pn of activeParts) {
        const limbSeg = limbs?.parts.get(pn);
        if (limbSeg !== undefined) {
          coveredBones.add(limbSeg.bone);
          if (limbSeg.band !== undefined) coveredBones.add(limbSeg.band.upper);
        } else if (isPlainObject(regions) && typeof rawRegionBone(regions[pn]) === 'string') {
          coveredBones.add(rawRegionBone(regions[pn]) as string);
        } else if (isPlainObject(meshes) && isPlainObject(meshes[pn])) {
          const m = meshes[pn] as Record<string, Json>;
          if (Array.isArray(m.segments)) {
            for (const s of m.segments) {
              if (typeof s === 'string') {
                const links = chains?.get(s);
                if (links !== undefined) {
                  for (let lk = 0; lk < links; lk++) coveredBones.add(`${s}${lk}`);
                } else {
                  coveredBones.add(s);
                }
              } else if (Array.isArray(s) && typeof s[0] === 'string') {
                coveredBones.add(s[0]);
              }
            }
          }
          if (isPlainObject(m.contour)) {
            if (Array.isArray(m.contour.regions)) {
              for (const rg of m.contour.regions) if (isPlainObject(rg) && typeof rg.bone === 'string') coveredBones.add(rg.bone);
            }
            if (isPlainObject(m.contour.bust)) {
              coveredBones.add(typeof m.contour.bust.bone_r === 'string' ? m.contour.bust.bone_r : DEFAULT_BUST_BONE_R);
              coveredBones.add(typeof m.contour.bust.bone_l === 'string' ? m.contour.bust.bone_l : DEFAULT_BUST_BONE_L);
            }
          }
          if (isPlainObject(m.auto) && Array.isArray(m.auto.regions)) {
            for (const rg of m.auto.regions) if (isPlainObject(rg) && typeof rg.bone === 'string') coveredBones.add(rg.bone);
          }
        } else {
          allPartsResolved = false;
        }
      }
      if (allPartsResolved) {
        const coveredList = [...coveredBones].map((b) => `"${b}"`).join(', ') || 'none';
        for (const bName of Object.keys(e.drawn)) {
          if ((bones === null || bones.has(bName)) && !coveredBones.has(bName)) {
            c.fail(
              'CONFIG_SET_COVERS_BONE',
              `${at}.drawn.${bName}`,
              `names "${bName}", which alternate set "${String(e.name ?? '')}" does not cover (covered bones: ${coveredList}); a subset set may state drawn angles only for the bones its covered parts ride`,
            );
          }
        }
      }
    }
  });
}
