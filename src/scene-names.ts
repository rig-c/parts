/** Check character prefixes in requirement references and composed output. */
import { type Problem } from './errors.ts';
import { type MotionSpec } from './motion.ts';
import { type RequirementsFile } from './requirements.ts';
import { type RigSpec } from './rig.ts';
import type { CharacterBuild } from './scene-character.ts';

interface RequirementNames {
  ROOT_BONE: typeof import('./config.ts').ROOT_BONE;
  PLATE: typeof import('./scene-input.ts').PLATE;
  prefixed: typeof import('./scene-input.ts').prefixed;
}

interface ComposedNames {
  ROOT_BONE: typeof import('./config.ts').ROOT_BONE;
  CONSTRAINT_BONE_FIELDS: typeof import('./config.ts').CONSTRAINT_BONE_FIELDS;
  PREFIX_SEP: typeof import('./scene-input.ts').PREFIX_SEP;
  IMAGE_SEP: typeof import('./scene-input.ts').IMAGE_SEP;
  PLATE: typeof import('./scene-input.ts').PLATE;
  PLATE_IMAGE: typeof import('./scene-input.ts').PLATE_IMAGE;
  plateImageName: typeof import('./scene-input.ts').plateImageName;
  isRecord: typeof import('./scene-input.ts').isRecord;
  show: typeof import('./scene-input.ts').show;
  animationsOf: typeof import('./scene-character.ts').animationsOf;
}

type Attachment = Record<string, unknown>;

// ---------------------------------------------------------------------------
// requirements across characters
// ---------------------------------------------------------------------------

/**
 * `SCENE_NAME_PREFIXED` for a `--requirements` file read against the composed
 * rig: a bone, constraint, slot or attachment the file names that the composed
 * rig does not hold, but that some character holds under that bare name, is
 * refused naming the prefixed names it could have meant. Any other miss is
 * left to `check`'s own `REQUIREMENTS_RESOLVES`, which names it in its words.
 */
export function checkRequirementPrefixes(
  { ROOT_BONE, PLATE, prefixed }: RequirementNames,
  file: RequirementsFile, builds: readonly CharacterBuild[], plate: boolean, plates: readonly string[] = []): Problem[] {
  const out: Problem[] = [];
  const bare = {
    bone: (b: CharacterBuild) => b.rig.bones.map((x) => x.name).filter((n) => n !== ROOT_BONE),
    constraint: (b: CharacterBuild) => (b.rig.constraints ?? []).map((c) => String(c.name)),
    slot: (b: CharacterBuild) => b.rig.slots.map((s) => s.name),
    attachment: (b: CharacterBuild) => Object.values(b.rig.skins.default).flatMap((a) => Object.keys(a)),
  } as const;
  // What the composed rig will hold, by kind: each character's names under its prefix, and the shared root and plate.
  const own = (kind: keyof typeof bare): Set<string> => new Set([...builds.flatMap((b) => bare[kind](b).map((n) => prefixed(b.id, n))), ...(kind === 'bone' ? [ROOT_BONE] : []), ...(plate && kind !== 'constraint' ? [PLATE] : []), ...(kind !== 'constraint' ? plates : [])]);
  const kinds = {
    bone: { have: own('bone'), bare: bare.bone },
    constraint: { have: own('constraint'), bare: bare.constraint },
    slot: { have: own('slot'), bare: bare.slot },
    attachment: { have: own('attachment'), bare: bare.attachment },
  } as const;
  const look = (kind: keyof typeof kinds, name: unknown, where: string): void => {
    if (typeof name !== 'string' || kinds[kind].have.has(name)) return;
    const who = builds.filter((b) => kinds[kind].bare(b).includes(name)).map((b) => b.id);
    if (who.length === 0) return;
    out.push({
      code: 'SCENE_NAME_PREFIXED',
      object: `${file.path} ${where}`,
      detail: `names the ${kind} "${name}", which the composed rig holds only with a character's prefix: ${who.map((x) => `"${prefixed(x, name)}"`).join(' or ')}; a name crosses characters only with its prefix`,
    });
  };
  file.targets.forEach((t, i) => look('bone', t.bone, `targets[${i}].bone`));
  for (const r of file.requirements) {
    const at = `requirement "${r.name}"`;
    if ('bone' in r) look('bone', r.bone, `${at} bone`);
    if ('target' in r && 'bone' in r.target) look('bone', r.target.bone, `${at} target.bone`);
    if (r.kind === 'follow') look('constraint', r.constraint, `${at} constraint`);
    if (r.kind === 'stretch') {
      look('slot', r.slot, `${at} slot`);
      look('attachment', r.attachment, `${at} attachment`);
    }
    if (r.kind === 'seam') {
      look('slot', r.part, `${at} part`);
      look('slot', r.neighbour, `${at} neighbour`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// what is left unprefixed
// ---------------------------------------------------------------------------

/**
 * Every name in a composed rig and motion that is neither `root`, the plate's
 * (when `plate`), nor prefixed by one of `ids` — the grep the prefix-totality
 * control runs over what `compose` wrote. Each entry is `<where> "<name>"`.
 * Images are held to `<id>.` the same way.
 */
export function findUnprefixedNames(
  { ROOT_BONE, CONSTRAINT_BONE_FIELDS, PREFIX_SEP, IMAGE_SEP, PLATE, PLATE_IMAGE, plateImageName, isRecord, show, animationsOf }: ComposedNames,
  rig: RigSpec, motion: MotionSpec, ids: readonly string[], plate: boolean, plates: readonly string[] = [], sceneAnimations: readonly string[] = []): string[] {
  const bad: string[] = [];
  const hasPrefix = (n: unknown): boolean => typeof n === 'string' && ids.some((id) => n.startsWith(`${id}${PREFIX_SEP}`) && n.length > id.length + 1);
  const ok = (n: string, allowPlate: boolean): boolean => n === ROOT_BONE || (allowPlate && ((plate && n === PLATE) || plates.includes(n))) || hasPrefix(n);
  const name = (where: string, n: unknown, allowPlate = true): void => {
    if (typeof n !== 'string' || !ok(n, allowPlate)) bad.push(`${where} ${show(n)}`);
  };
  for (const b of rig.bones) {
    name('bone', b.name);
    if (b.parent !== undefined) name(`bone ${b.name} parent`, b.parent);
  }
  for (const s of rig.slots) {
    name('slot', s.name);
    name(`slot ${s.name} bone`, s.bone);
    // Issue #664: a front slot shows nothing at setup; null names nothing.
    if (s.attachment !== null) name(`slot ${s.name} attachment`, s.attachment);
  }
  for (const [slot, atts] of Object.entries(rig.skins.default)) {
    name('skin slot', slot);
    for (const [a, att] of Object.entries(atts)) {
      name(`skin ${slot} attachment`, a);
      const img = (att as unknown as Attachment).image;
      if (typeof img !== 'string' || !((plate && img === PLATE_IMAGE) || plates.some((_, i) => img === plateImageName(i)) || ids.some((id) => img.startsWith(`${id}${IMAGE_SEP}`)))) bad.push(`skin ${slot} ${a} image ${show(img)}`);
      const generator = (att as unknown as Attachment).generator;
      if (isRecord(generator) && isRecord(generator.depth)) {
        const image = generator.depth.image;
        if (typeof image !== 'string' || !ids.some(id => image.startsWith(`${id}${IMAGE_SEP}`))) bad.push(`skin ${slot} ${a} depth image ${show(image)}`);
      }
      const w = (att as unknown as Attachment).weights;
      if (Array.isArray(w)) for (const v of w as Array<Array<{ bone: string }>>) for (const e of v) name(`skin ${slot} ${a} weight bone`, e.bone, false);
    }
  }
  for (const c of rig.constraints ?? []) {
    name('constraint', c.name, false);
    for (const [field, arity] of CONSTRAINT_BONE_FIELDS[c.type as keyof typeof CONSTRAINT_BONE_FIELDS] ?? []) {
      const v = c[field];
      if (arity === 'one') name(`constraint ${String(c.name)} ${field}`, v, false);
      else if (Array.isArray(v)) for (const n of v) name(`constraint ${String(c.name)} ${field}`, n, false);
    }
    if (c.type === 'path') name(`constraint ${String(c.name)} slot`, c.slot, false);
    if (c.type === 'slider' && c.animation !== 'idle') name(`constraint ${String(c.name)} animation`, c.animation, false);
  }
  for (const s of rig.stops ?? []) {
    name('stop chain', s.chain, false);
    for (const l of s.links) name(`stop ${s.chain} link`, l, false);
    name(`stop ${s.chain} against`, s.against, false);
  }
  for (const entry of rig.invariants?.deformMayFold ?? []) name('invariants.deformMayFold slot', entry.slot, false);
  for (const { inputs } of rig.invariants?.deformSliderCombinations ?? []) {
    for (const { slider } of inputs) if (!hasPrefix(slider)) bad.push(`invariants.deformSliderCombinations slider ${show(slider)}`);
  }
  for (const d of rig.invariants?.detached ?? []) {
    name('invariants.detached bone', d.bone, false);
    name('invariants.detached notUnder', d.notUnder, false);
  }
  for (const ax of rig.invariants?.axes ?? []) {
    name('invariants.axes name', ax.name, false);
    for (const n of [...ax.through, ...ax.bones]) name(`invariants.axes ${ax.name} bone`, n, false);
  }
  for (const k of Object.keys(motion.easings)) name('easing', k, false);
  for (const [g, members] of Object.entries(motion.groups)) {
    name('group', g, false);
    for (const m of members) name(`group ${g} member`, m, false);
  }
  for (const [animation, a] of Object.entries(animationsOf(motion))) for (const t of a.tracks) {
    const tr = t as unknown as Record<string, unknown>;
    if ('bone' in tr) name('track bone', tr.bone, sceneAnimations.includes(animation));
    if ('group' in tr) name('track group', tr.group, false);
    if ('physics' in tr) name('track physics', tr.physics, false);
    for (const k of (tr.keys as Array<Record<string, unknown>>) ?? []) {
      if (typeof k.ease === 'string') name('key ease', k.ease, false);
      for (const map of [k.v, isRecord(k.derive) ? k.derive.depth : undefined]) if (isRecord(map)) for (const member of Object.keys(map)) name('key member', member, false);
    }
  }
  for (const [animation, a] of Object.entries(animationsOf(motion))) {
    if (animation !== 'idle' && !sceneAnimations.includes(animation)) name('animation', animation, false);
    for (const d of a.deform ?? []) {
      name('deform slot', d.slot, false);
      name('deform attachment', d.attachment, false);
      if (d.skin !== undefined && d.skin !== 'default') bad.push(`deform skin ${show(d.skin)}`);
    }
  }
  return bad;
}
