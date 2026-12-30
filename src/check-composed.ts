import {
  BLACK_RIG, SEAM_DIR, STILL_DIR, type SeamFigures, type SeamPairRow, type SeamScope, type SeamStateBounds,
  blackRig, canonicalDenominator, createSeamPopulation, placedFrameToRigMap, placedRigToFrameMap,
  resolvePlacedAlpha, seamCanonicalViewport, seamPairText, seamPicture, seamReading, seamUnionViewport,
} from './check-pixels.ts';
import {
  BLINK_ANIMATION, BREATH_ANIMATION, BREATH_SCRATCH, type BreathPair, NO_TIP_EXCEPTIONS, type ReadingSkip,
  type TipExceptions, breathTracks, heldTrack, isBreathTrack, quoteParts, tagWords,
} from './check-idle.ts';
import {
  COMPOSED_CHARACTER_BAR_IDS, type ComposedCharacterBarOutcomes, type ComposedCharacterCheckFigures,
  type ComposedCharacterReport, type ResolvedComposedCharacter, aggregateCharacterBarOutcome,
  mergeMultiCharacterJudgementDeclarations, stripCharacterSlotPrefixForSeam, unplaceGeometryFile,
} from './check-character.ts';
import type { CheckBarSkipReasons, JudgementLine, ReportedLine } from './check.ts';
import type { CheckEnvironment } from './check-wind.ts';
import {
  type CheckInputs, type FrameSet, type FullInputs, IDLE_MAX_PX, STILL_FPS, type StageBox, type Viewport,
  withoutPhysics, withoutSliders,
} from './check-inputs.ts';
import {
  FOLD_LINE, FOLD_RENDER_MAX, GEOMETRY_FILE, LEVEL_LINE, LIMB_LINE, type LevelFoot, type LevelLine,
  type LevelReading, type LimbLine, MOTION_SEAM_LINE, type MotionBackgroundRow, type MotionCellSidecar,
  type MotionSeamLine, type MotionSeamPair, type MotionSeamRequired, type MotionSeamWorldRow, PLACEMENT_BONE_NAME,
  SEAM_MEAN_BAR, SEAM_PX_BAR, SEAM_PX_LEVEL, SEAM_PX_LEVEL_HIGH, STILL_DURATION, STRESS_LINE, STRESS_TAGS,
  SWEEP_LINE, type SweepJoint, type SweepLine, attachmentPoses, boundBones, contourStep, enrichMotionSeamPoses,
  isRecord, levelLine, limbLine, motionRootDrawOrderReader, motionSeamLine, motionSeamRequired, readFrameSet,
  readGeometry, readJson, readMotionRootSetup, readMotionSeamBackground, readMotionSeams, readStressSets,
  retainCheckRender, round3, round6, sameViewport, seamFails, seamFigures, seamRigPx, seamRigPxText,
  sidecarProblem, skip, stressAnimations, sweepAngles, sweepAnimationName, sweepAxis, sweepCopy, sweepJoints,
  sweepLine, sweepUnderlay, sweepUnread,
} from './check-motion.ts';
import { IDLE_FPS } from './motion.ts';
import type { IdleGeometry } from './check-stretch.ts';
import { PHYSICS_CONTRIBUTES_LINE, type PhysicsContributionLine, measurePhysicsContribution, physicsLine } from './physicscontrib.ts';
import {
  type PackLine, type PackMode, type RigcRunner, buildGateLines, packedBuildArgs, packedBuildLabel, parsePackLines,
  rigcFailed,
} from './check-gate.ts';
import type { PartRecord, PartsFile } from './parts.ts';
import type { PosedAttachment, RequirementsFile, SeamPair } from './requirements.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { Raster } from './raster/types.ts';
import { basename, dirname, join, resolve } from 'node:path';
import { checkRow, checkSlotParts, checkSlotRow } from './checkrow.ts';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { cropToSpineY } from './coords.ts';
import { diagnosticSegment } from './outputpaths.ts';
import { readPng, writePng } from './raster/png.ts';

type CharacterJudgements = Pick<ReturnType<typeof import('./check-judgements.ts').bindJudgements>, 'blinkLine' | 'breathLine' | 'tipLine'>;
type ComposedDependencies = CharacterJudgements & {
  EYE_TAGS: typeof import('./instruments.ts').EYE_TAGS;
  ROOT_BONE: typeof import('./config.ts').ROOT_BONE;
} & Pick<typeof import('./instruments.ts'), 'blinkTracks' | 'eyeBones' | 'partsTagged'>
  & Pick<typeof import('./check.ts'),
    | 'basePlacements' | 'checkBarOutcomes' | 'flatComposite' | 'holesLine' | 'levelFeet'
    | 'motionSeamSelection' | 'officialRenderer' | 'seamStateBounds' | 'sourceFigures'
    | 'sourceLine' | 'stillLine' | 'stressLine' | 'stressPlan'>
  & Pick<typeof import('./parts.ts'), 'partImageReference'>
  & Pick<typeof import('./requirements.ts'), 'placedArt'>
  & Pick<typeof import('./assemble.ts'), 'sourceInRig'>;

/** Bind cyclic stage dependencies only when the caller starts a reading. */
export function bindComposed({
  EYE_TAGS, ROOT_BONE, basePlacements, blinkLine, blinkTracks, breathLine, checkBarOutcomes, eyeBones,
  flatComposite, holesLine, levelFeet, motionSeamSelection, officialRenderer, partImageReference, partsTagged,
  placedArt, seamStateBounds, sourceFigures, sourceInRig, sourceLine, stillLine, stressLine, stressPlan, tipLine,
}: ComposedDependencies) {
  // ---------------------------------------------------------------------------
  // composed character manifest checks (issue #1679)
  // ---------------------------------------------------------------------------

  function prefixCharacterParts(parts: PartsFile, id: string, rig: Readonly<Record<string, unknown>>): PartsFile {
    const bones = new Set((Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).map(b => String(b.name)));
    const rootTarget = bones.has(`${id}:${ROOT_BONE}`) ? `${id}:${ROOT_BONE}` : ROOT_BONE;
    const mapBone = (b: string): string => b === ROOT_BONE ? rootTarget : `${id}:${b}`;
    const mapPart = (n: string): string => `${id}:${n}`;
    const mapRecord = (p: PartRecord): PartRecord => ({
      ...p,
      name: mapPart(p.name),
      ...(p.limb === undefined
        ? {}
        : {
            limb: {
              ...p.limb,
              bone: mapBone(p.limb.bone),
              ...(p.limb.band === undefined ? {} : { band: { ...p.limb.band, upper: mapBone(p.limb.band.upper) } }),
            },
          }),
    });
    return {
      ...parts,
      parts: parts.parts.map(mapRecord),
      ...(parts.motion_seams === undefined
        ? {}
        : { motion_seams: parts.motion_seams.map(s => ({ ...s, part: mapPart(s.part), neighbour: mapPart(s.neighbour) })) }),
      ...(parts.alternates === undefined
        ? {}
        : {
            alternates: parts.alternates.map(alt => ({
              ...alt,
              slots: Object.fromEntries(Object.entries(alt.slots).map(([k, v]) => [mapPart(k), mapPart(v)])),
              ...(alt.hides === undefined ? {} : { hides: alt.hides.map(mapPart) }),
              ...(alt.front === undefined ? {} : { front: alt.front.map(mapPart) }),
              ...(alt.parts === undefined ? {} : { parts: alt.parts.map(mapPart) }),
              ...(alt.drawn === undefined ? {} : { drawn: Object.fromEntries(Object.entries(alt.drawn).map(([b, deg]) => [mapBone(b), deg])) }),
              records: alt.records.map(mapRecord),
            })),
          }),
    };
  }

  function scopeCharacterRig(
    rig: Record<string, unknown>,
    motion: Record<string, unknown>,
    id: string,
  ): { rig: Record<string, unknown>; motion: Record<string, unknown>; onlyCharacterInRig: boolean } {
    const prefix = `${id}:`;
    const allSlots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord);
    const onlyCharacterInRig = allSlots.length > 0 && allSlots.every(s => typeof s.name === 'string' && s.name.startsWith(prefix));
    if (onlyCharacterInRig) return { rig, motion, onlyCharacterInRig: true };

    const slots = allSlots.filter(s => typeof s.name === 'string' && s.name.startsWith(prefix));
    const slotNames = new Set(slots.map(s => String(s.name)));
    const skins = isRecord(rig.skins) ? rig.skins : {};
    const defaultSkin = isRecord(skins.default) ? skins.default : {};
    const scopedSkin = Object.fromEntries(Object.entries(defaultSkin).filter(([k]) => slotNames.has(k)));
    const hasMesh = Object.values(scopedSkin).some(drawings =>
      isRecord(drawings) && Object.values(drawings).some(att => isRecord(att) && att.type === 'mesh'));
    const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord)
      .filter(b => b.name === ROOT_BONE || (typeof b.name === 'string' && b.name.startsWith(prefix)));
    const constraints = (Array.isArray(rig.constraints) ? rig.constraints : []).filter(isRecord)
      .filter(c => typeof c.name === 'string' && c.name.startsWith(prefix));
    const stops = (Array.isArray(rig.stops) ? rig.stops : []).filter(isRecord)
      .filter(st => typeof st.chain === 'string' && st.chain.startsWith(prefix));

    let scopedInvariants: Record<string, unknown> | undefined;
    if (isRecord(rig.invariants)) {
      const inv: Record<string, unknown> = {};
      if (Array.isArray(rig.invariants.detached)) {
        const det = rig.invariants.detached.filter(d => isRecord(d) && typeof d.bone === 'string' && d.bone.startsWith(prefix));
        if (det.length > 0) inv.detached = det;
      }
      if ((rig.invariants.idleDrivesMeshes === true || isRecord(rig.invariants.idleDrivesMeshes)) && hasMesh) {
        inv.idleDrivesMeshes = rig.invariants.idleDrivesMeshes;
      }
      if (Array.isArray(rig.invariants.deformMayFold)) {
        const dmf = rig.invariants.deformMayFold.filter(e => isRecord(e) && typeof e.slot === 'string' && slotNames.has(e.slot));
        if (dmf.length > 0) inv.deformMayFold = dmf;
      } else if (isRecord(rig.invariants.deformMayFold)) {
        const dmf = Object.fromEntries(Object.entries(rig.invariants.deformMayFold).filter(([sl]) => slotNames.has(sl)));
        if (Object.keys(dmf).length > 0) inv.deformMayFold = dmf;
      }
      if (Array.isArray(rig.invariants.axes)) {
        const ax = rig.invariants.axes.filter(a => isRecord(a) && typeof a.name === 'string' && a.name.startsWith(prefix));
        if (ax.length > 0) inv.axes = ax;
      }
      if (Array.isArray(rig.invariants.deformSliderCombinations)) {
        const comb = rig.invariants.deformSliderCombinations.filter(cb =>
          isRecord(cb) && Array.isArray(cb.inputs) && cb.inputs.length > 0 &&
          cb.inputs.every(inp => isRecord(inp) && typeof inp.slider === 'string' && inp.slider.startsWith(prefix)));
        if (comb.length > 0) inv.deformSliderCombinations = comb;
      }
      if (rig.invariants.meshSlots !== undefined || rig.invariants.meshTriangles !== undefined) {
        let meshSlots = 0;
        let meshTriangles = 0;
        for (const drawings of Object.values(scopedSkin)) {
          if (!isRecord(drawings)) continue;
          let slotHasMesh = false;
          for (const att of Object.values(drawings)) {
            if (isRecord(att) && att.type === 'mesh') {
              slotHasMesh = true;
              const gen = isRecord(att.generator) ? att.generator : null;
              const tris = gen !== null && gen.kind === 'grid' && typeof gen.cols === 'number' && typeof gen.rows === 'number'
                ? 2 * (gen.cols - 1) * (gen.rows - 1)
                : Array.isArray(att.triangles) ? att.triangles.length / 3 : 0;
              if (tris > meshTriangles) meshTriangles = tris;
            }
          }
          if (slotHasMesh) meshSlots++;
        }
        if (rig.invariants.meshSlots !== undefined) inv.meshSlots = meshSlots;
        if (rig.invariants.meshTriangles !== undefined) inv.meshTriangles = meshTriangles;
      }
      if (Object.keys(inv).length > 0) scopedInvariants = inv;
    }

    const scopedRig: Record<string, unknown> = {
      ...rig,
      bones,
      slots,
      skins: { ...skins, default: scopedSkin },
      ...(constraints.length === 0 ? {} : { constraints }),
      ...(stops.length === 0 ? {} : { stops }),
    };
    if (constraints.length === 0) delete scopedRig.constraints;
    if (stops.length === 0) delete scopedRig.stops;
    if (scopedInvariants === undefined) delete scopedRig.invariants;
    else scopedRig.invariants = scopedInvariants;

    const rawGroups = isRecord(motion.groups) ? motion.groups : undefined;
    const scopedGroups: Record<string, string[]> = {};
    if (rawGroups !== undefined) {
      for (const [k, v] of Object.entries(rawGroups)) {
        if (!Array.isArray(v)) continue;
        if (k.startsWith(prefix)) {
          scopedGroups[k] = v.filter((m): m is string => typeof m === 'string');
        } else {
          const kept = v.filter((m): m is string => typeof m === 'string' && (m === ROOT_BONE || m.startsWith(prefix)));
          if (kept.length > 0) scopedGroups[k] = kept;
        }
      }
    }
    const keptGroupSet = new Map(Object.entries(scopedGroups).map(([k, v]) => [k, new Set(v)]));
    const easings = isRecord(motion.easings)
      ? Object.fromEntries(Object.entries(motion.easings).filter(([k]) => !k.includes(':') || k.startsWith(prefix)))
      : undefined;
    const rawAnims = isRecord(motion.animations) ? motion.animations : {};
    const scopeTrack = (t: unknown): Record<string, unknown> | null => {
      if (!isRecord(t)) return null;
      if (typeof t.bone === 'string') return t.bone === ROOT_BONE || t.bone.startsWith(prefix) ? t : null;
      if (typeof t.group === 'string') {
        const members = keptGroupSet.get(t.group);
        if (members === undefined) return null;
        if (t.group.startsWith(prefix) || !Array.isArray(t.keys)) return t;
        const filterMap = (rec: Record<string, unknown>): Record<string, unknown> =>
          Object.fromEntries(Object.entries(rec).filter(([m]) => members.has(m)));
        return {
          ...t,
          keys: t.keys.map(k => !isRecord(k) ? k : {
            ...k,
            ...(isRecord(k.v) ? { v: filterMap(k.v) } : {}),
            ...(isRecord(k.derive) && isRecord(k.derive.depth) ? { derive: { ...k.derive, depth: filterMap(k.derive.depth) } } : {}),
          }),
        };
      }
      for (const k of ['slot', 'physics', 'ik', 'transform', 'path', 'slider']) {
        if (typeof t[k] === 'string') return (t[k] as string).startsWith(prefix) ? t : null;
      }
      return null;
    };
    const scopedAnims: Record<string, unknown> = {};
    for (const [animName, anim] of Object.entries(rawAnims)) {
      if (!isRecord(anim)) continue;
      if (animName !== 'idle' && animName.includes(':') && !animName.startsWith(prefix)) continue;
      const tracks = Array.isArray(anim.tracks) ? anim.tracks.map(scopeTrack).filter((tr): tr is Record<string, unknown> => tr !== null) : [];
      const deform = Array.isArray(anim.deform) ? anim.deform.filter(d => isRecord(d) && typeof d.slot === 'string' && slotNames.has(d.slot)) : undefined;
      const sequence = Array.isArray(anim.sequence) ? anim.sequence.filter(sq => isRecord(sq) && typeof sq.slot === 'string' && slotNames.has(sq.slot)) : undefined;
      const hasContent = tracks.length > 0 || (deform !== undefined && deform.length > 0) || (sequence !== undefined && sequence.length > 0);
      if (animName !== 'idle' && !animName.startsWith(prefix) && !hasContent) continue;
      const nextAnim: Record<string, unknown> = { ...anim, tracks };
      if (deform !== undefined) {
        if (deform.length > 0) nextAnim.deform = deform;
        else delete nextAnim.deform;
      }
      if (sequence !== undefined) {
        if (sequence.length > 0) nextAnim.sequence = sequence;
        else delete nextAnim.sequence;
      }
      scopedAnims[animName] = nextAnim;
    }

    const scopedMotion: Record<string, unknown> = {
      ...motion,
      animations: scopedAnims,
    };
    if (rawGroups !== undefined) scopedMotion.groups = scopedGroups;
    if (easings !== undefined) scopedMotion.easings = easings;
    return { rig: scopedRig, motion: scopedMotion, onlyCharacterInRig: false };
  }

  function unplaceCharacterRig(
    rig: Record<string, unknown>,
    id: string,
    shiftX: number,
    shiftY: number,
    scale: number,
  ): Record<string, unknown> {
    if (shiftX === 0 && shiftY === 0 && scale === 1) return rig;
    const pivotName = `${id}:${PLACEMENT_BONE_NAME}`;
    const bones = (Array.isArray(rig.bones) ? rig.bones : []).map(b => {
      if (!isRecord(b) || typeof b.name !== 'string' || b.name === ROOT_BONE || b.name === pivotName || b.name === `${id}:${ROOT_BONE}`) return b;
      const first = b.parent === ROOT_BONE || b.parent === pivotName;
      const rawX = typeof b.x === 'number' ? b.x : 0;
      const rawY = typeof b.y === 'number' ? b.y : 0;
      return {
        ...b,
        x: (first ? rawX - shiftX : rawX) / scale,
        y: (first ? rawY - shiftY : rawY) / scale,
        ...(typeof b.length === 'number' ? { length: b.length / scale } : {}),
      };
    });
    return { ...rig, bones };
  }

  function levelFeetForCharacter(parts: PartsFile, rig: Record<string, unknown>, id: string): LevelFoot[] {
    const carriers = new Set([ROOT_BONE, `${id}:${ROOT_BONE}`, `${id}:${PLACEMENT_BONE_NAME}`]);
    return levelFeet(parts, rig).filter(f => !carriers.has(f.bone));
  }

  function measureOneComposedCharacter(
    c: ResolvedComposedCharacter,
    ctx: {
      inp: CheckInputs;
      out: string;
      buildDir: string;
      pack: readonly PackLine[];
      mode: PackMode;
      rigc: RigcRunner;
      measured: RigcRunner;
      env: CheckEnvironment | null;
      idle: FrameSet | null;
      reqFile: RequirementsFile | null;
      seams: Map<string, SeamPair[]> | null;
      seamPairsAsked: boolean;
      seamRequired: boolean;
      keepStills: boolean;
      meshReport: unknown;
      multiCharacter: boolean;
    },
  ): { report: ComposedCharacterReport; problems: Problem[] } {
    const { inp, out, mode, rigc, measured, env, reqFile, seams, seamPairsAsked, seamRequired, keepStills, meshReport, multiCharacter } = ctx;
    const prefParts = prefixCharacterParts(c.parts, c.id, inp.rig);
    const [charW, charH] = prefParts.rig_size;
    const s = c.scale;
    const [ox, oy] = c.offset;
    const charStage: StageBox = {
      x: inp.stage.x + ox,
      y: inp.stage.y + cropToSpineY(oy + s * charH, inp.stage.height),
      width: s * charW,
      height: s * charH,
    };
    const origStage: StageBox = { x: -charW / 2, y: 0, width: charW, height: charH };
    const shiftX = charStage.x - s * origStage.x;
    const shiftY = charStage.y;
    const identityPlacement = s === 1 && ox === 0 && oy === 0 && inp.stage.width === charW && inp.stage.height === charH;

    const { rig: charRig, motion: charMotion, onlyCharacterInRig } = scopeCharacterRig(inp.rig, inp.motion, c.id);
    const charAnimNames = isRecord(charMotion.animations) ? Object.keys(charMotion.animations) : [];
    const charStripped = withoutPhysics(charRig, charMotion);
    const seg = diagnosticSegment(c.id);
    const scratchDir = join(out, `_char_${seg}`);
    rmSync(scratchDir, { recursive: true, force: true });
    mkdirSync(scratchDir, { recursive: true });

    const problems: Problem[] = [];
    const charSkipReasons: CheckBarSkipReasons = {};
    const readingSkip = <Id extends keyof CheckBarSkipReasons>(id: Id): ReadingSkip<Id> => (reason, code) => {
      charSkipReasons[id] = code;
      return skip(reason);
    };
    const lacking = [inp.noIdle].filter((r): r is string => r !== null).join('; ');

    try {
      const images = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : inp.rig.images;
      // The composed idle already supplies the named bones, slots and frame
      // indices. A scoped build is only needed for another raster or animation
      // set. Keep its atlas packing because the raster checks measure pixels.
      const charIdle = ctx.idle;
      let scopedBuild: string | null = null;
      const ensureScopedBuild = (): string => {
        if (onlyCharacterInRig) return ctx.buildDir;
        if (scopedBuild !== null) return scopedBuild;
        const dir = join(scratchDir, 'build');
        const rigFile = join(scratchDir, 'rig.json');
        const motionFile = join(scratchDir, 'motion.json');
        writeFileSync(rigFile, JSON.stringify({ ...charRig, images }));
        writeFileSync(motionFile, JSON.stringify(charMotion));
        const b = rigc(['build', '--rig', rigFile, '--motion', motionFile, '--out', dir, ...packedBuildArgs(mode)]);
        if (b.status !== 0) refuseIfAny(rigcFailed(`${packedBuildLabel(mode)} (character "${c.id}")`, b, buildGateLines(b.out)));
        scopedBuild = dir;
        return dir;
      };

      const scaledParts: PartsFile = s === 1
        ? prefParts
        : { ...prefParts, rig_size: [charStage.width, charStage.height], parts: prefParts.parts.map(p => ({ ...p, x: p.x * s, y: p.y * s, w: p.w * s, h: p.h * s })) };

      const charInputsScaled: FullInputs | null = inp.idleDuration === null ? null : {
        ...inp,
        rig: charRig,
        motion: charMotion,
        partsPath: c.partsPath,
        partsDir: c.partsDir,
        parts: scaledParts,
        noParts: null,
        stage: charStage,
        idleDuration: inp.idleDuration,
        source: c.source,
      };

      const unplacedRig = unplaceCharacterRig(charRig, c.id, shiftX, shiftY, s);
      const charInputsOrig: FullInputs | null = inp.idleDuration === null ? null : {
        ...inp,
        rig: unplacedRig,
        motion: charMotion,
        partsPath: c.partsPath,
        partsDir: c.partsDir,
        parts: prefParts,
        noParts: null,
        stage: origStage,
        idleDuration: inp.idleDuration,
        source: c.source,
      };

      // 1. LIMB_ONE_BONE
      const limbProblems: Problem[] = [];
      const limbs = limbLine(prefParts, charRig, limbProblems, meshReport);

      // 2. FEET_STAY_LEVEL
      const feet = levelFeetForCharacter(prefParts, charRig, c.id);
      let level: LevelLine | null = null;
      const levelProblems: Problem[] = [];
      if (feet.length > 0 && charAnimNames.length > 0) {
        const levelScratch = join(scratchDir, 'level');
        if (charStripped === null && charIdle !== null && charAnimNames.length === 1 && charAnimNames[0] === 'idle') {
          level = levelLine(feet, charRig, [{ animation: 'idle', set: charIdle, geometryPath: join(charIdle.dir, GEOMETRY_FILE) }], IDLE_FPS, 0, levelProblems);
        } else if (charStripped === null) {
          const fr = measured(['render', '--candidate', ensureScopedBuild(), '--folds', '--geometry', '--fps', String(IDLE_FPS), '--max', String(FOLD_RENDER_MAX), '--out', levelScratch]);
          if (fr.status !== 0) refuseIfAny(rigcFailed(`render --folds --geometry --fps ${IDLE_FPS} (character "${c.id}")`, fr, fr.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
          const sets = readJson(join(levelScratch, 'frames.json'), []);
          const listed = sets !== null && Array.isArray(sets.sets) ? sets.sets.filter(isRecord) : [];
          const levelReadings = charAnimNames.map(name => {
            const dir = join(levelScratch, String((listed.find(x => x.animation === name) as Record<string, unknown>).dir));
            return { animation: name, set: readFrameSet(dir), geometryPath: join(dir, GEOMETRY_FILE) };
          });
          level = levelLine(feet, charRig, levelReadings, IDLE_FPS, 0, levelProblems);
        } else {
          const keyedNames = isRecord(charStripped.motion.animations) ? Object.keys(charStripped.motion.animations) : [];
          let levelReadings: LevelReading[] = [];
          if (keyedNames.length > 0) {
            const keyedDir = join(levelScratch, 'keyed');
            mkdirSync(keyedDir, { recursive: true });
            writeFileSync(join(keyedDir, 'rig.json'), JSON.stringify({ ...charStripped.rig, images }));
            writeFileSync(join(keyedDir, 'motion.json'), JSON.stringify(charStripped.motion));
            const kb = rigc(['build', '--rig', join(keyedDir, 'rig.json'), '--motion', join(keyedDir, 'motion.json'), '--out', join(keyedDir, 'build'), '--profile', 'spine']);
            if (kb.status !== 0) refuseIfAny(rigcFailed(`build (character "${c.id}" level physics-off)`, kb, buildGateLines(kb.out)));
            const frOff = rigc(['render', '--candidate', join(keyedDir, 'build'), '--folds', '--geometry', '--fps', String(IDLE_FPS), '--max', String(FOLD_RENDER_MAX), '--out', join(keyedDir, 'render')]);
            if (frOff.status !== 0) refuseIfAny(rigcFailed(`render --folds --geometry (character "${c.id}" level physics-off)`, frOff, frOff.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
            const sets = readJson(join(keyedDir, 'render', 'frames.json'), []);
            const listed = sets !== null && Array.isArray(sets.sets) ? sets.sets.filter(isRecord) : [];
            levelReadings = keyedNames.map(name => {
              const dir = join(keyedDir, 'render', String((listed.find(x => x.animation === name) as Record<string, unknown>).dir));
              return { animation: name, set: readFrameSet(dir), geometryPath: join(dir, GEOMETRY_FILE) };
            });
          }
          level = levelLine(feet, charRig, levelReadings, IDLE_FPS, charStripped.physics.length, levelProblems);
        }
      }

      // 3. BREATH_VISIBLE, TIP_OVER_ROOT, STILL_REGIONS_DARK, PHYSICS_CONTRIBUTES
      const fwd = c.forwardedExceptions;
      const sceneNotPlanted = reqFile === null ? [] : reqFile.not_planted.filter(n => n.startsWith(`${c.id}:`));
      const notPlanted = [...new Set([...(fwd?.not_planted ?? []), ...sceneNotPlanted])];
      const forwardedNotPlanted = fwd === undefined || fwd.not_planted.length === 0
        ? undefined
        : Object.fromEntries(fwd.not_planted.map(n => [n, fwd.build]));
      let breath: JudgementLine = skip(lacking);
      let tip: JudgementLine = skip(lacking);
      let still: JudgementLine = skip(lacking);
      let physics: PhysicsContributionLine = charIdle === null
        ? physicsLine([], IDLE_FPS, 0, 'none', "rig-c's default environment", inp.noIdle ?? 'no idle')
        : physicsLine([], IDLE_FPS, 0, 'none', "rig-c's default environment", 'no physics');

      if (charInputsScaled !== null && charInputsOrig !== null && charIdle !== null) {
        const isoDir = join(scratchDir, 'isolated');
        const isolated = (label: string, ps: readonly PartRecord[]): FrameSet => {
          const dir = join(isoDir, label);
          const r = measured(['render', '--candidate', ensureScopedBuild(), '--animation', 'idle', '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--slot', ps.map(p => p.name).join(','), '--out', dir]);
          if (r.status !== 0) refuseIfAny(rigcFailed(`render --animation idle --slot ${ps.map(p => p.name).join(',')}`, r, r.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
          return readFrameSet(dir);
        };
        const prefix = `${c.id}:`;
        const carrierExclusions = new Set([ROOT_BONE, `${prefix}${ROOT_BONE}`, `${prefix}${PLACEMENT_BONE_NAME}`]);
        const breathPair = (ps: readonly PartRecord[]): BreathPair | null => {
          const tracks = breathTracks(charMotion).filter(t => t.bone.startsWith(prefix) && !carrierExclusions.has(t.bone));
          if (tracks.length === 0) return null;
          const dir = join(isoDir, BREATH_SCRATCH);
          const anims = isRecord(charMotion.animations) ? charMotion.animations : {};
          const idleAnim = isRecord(anims.idle) ? anims.idle : {};
          let name = BREATH_ANIMATION;
          while (name in anims) name = `${name}_`;
          const kept = (Array.isArray(idleAnim.tracks) ? idleAnim.tracks : []).map(t => (isRecord(t) && isBreathTrack(t, tracks) ? heldTrack(t) : t));
          mkdirSync(dir, { recursive: true });
          writeFileSync(join(dir, 'rig.json'), JSON.stringify({ ...charRig, images }));
          writeFileSync(join(dir, 'motion.json'), JSON.stringify({ ...charMotion, animations: { ...anims, [name]: { ...idleAnim, tracks: kept } } }));
          const b = rigc(['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', join(dir, 'build'), ...packedBuildArgs(mode)]);
          if (b.status !== 0) refuseIfAny(rigcFailed(`${packedBuildLabel(mode)} (BREATH_VISIBLE's copy, character "${c.id}")`, b, buildGateLines(b.out)));
          const slots = ps.map(p => p.name).join(',');
          const render = (animation: string, label: string): FrameSet => {
            const r = measured(['render', '--candidate', join(dir, 'build'), '--animation', animation, '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--slot', slots, '--out', join(dir, label)]);
            if (r.status !== 0) refuseIfAny(rigcFailed(`render --animation ${animation} --slot ${slots} (BREATH_VISIBLE's copy)`, r, r.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
            return readFrameSet(join(dir, label));
          };
          return { with: render('idle', 'with'), without: render(name, 'without'), tracks: tracks.map(t => `${t.bone} ${t.property}`) };
        };

        breath = breathLine(charInputsScaled, isolated, breathPair, problems, notPlanted, readingSkip('BREATH_VISIBLE'), forwardedNotPlanted);

        const rawGeoPath = join(charIdle.dir, GEOMETRY_FILE);
        let geoPath = rawGeoPath;
        if (!identityPlacement && existsSync(rawGeoPath)) {
          geoPath = join(scratchDir, 'unplaced_geometry.json');
          unplaceGeometryFile(rawGeoPath, geoPath, shiftX, shiftY, s);
        }
        const sceneNotSwinging = reqFile === null ? [] : reqFile.not_swinging.filter(n => n.startsWith(prefix));
        const sceneRises = reqFile === null ? [] : reqFile.rises.filter(n => n.startsWith(prefix));
        const sceneRests = reqFile === null ? [] : reqFile.rests.filter(n => n.startsWith(prefix));
        const mergedNotSwinging = [...new Set([...(fwd?.not_swinging ?? []), ...sceneNotSwinging])];
        const mergedRises = [...new Set([...(fwd?.rises ?? []), ...sceneRises])];
        const mergedRests = [...new Set([...(fwd?.rests ?? []), ...sceneRests])];
        const tipEx: TipExceptions = mergedNotSwinging.length === 0 && mergedRises.length === 0 && mergedRests.length === 0
          ? NO_TIP_EXCEPTIONS
          : {
              path: reqFile?.path ?? `${fwd?.build ?? ''}/check/check.json`,
              not_swinging: mergedNotSwinging,
              rises: mergedRises,
              rests: mergedRests,
              ...(fwd === undefined ? {} : {
                forwardedFrom: {
                  ...(fwd.not_swinging.length === 0 ? {} : { not_swinging: Object.fromEntries(fwd.not_swinging.map(n => [n, fwd.build])) }),
                  ...(fwd.rises.length === 0 ? {} : { rises: Object.fromEntries(fwd.rises.map(n => [n, fwd.build])) }),
                  ...(fwd.rests.length === 0 ? {} : { rests: Object.fromEntries(fwd.rests.map(n => [n, fwd.build])) }),
                },
              }),
            };
        tip = tipLine(charInputsOrig, geoPath, charIdle.written, problems, tipEx, readingSkip('TIP_OVER_ROOT'));
        const unplacedGeo = readGeometry(geoPath, charIdle.written);
        still = stillLine(charInputsOrig, charIdle, unplacedGeo, geoPath, problems, notPlanted, readingSkip('STILL_REGIONS_DARK'), forwardedNotPlanted);

        const rest = attachmentPoses(geoPath, charIdle.written)[0] ?? new Map<string, PosedAttachment>();
        const baseRenderer = officialRenderer();
        const charPhysicsRenderer: typeof baseRenderer = s === 1 && shiftX === 0 && shiftY === 0
          ? baseRenderer
          : {
              ...baseRenderer,
              sampleAnimation: (poser, animation, sampleFps, opts) =>
                baseRenderer.sampleAnimation(poser, animation, sampleFps, opts).map(frame =>
                  frame.attachments === undefined
                    ? frame
                    : {
                        ...frame,
                        attachments: frame.attachments.map(att => ({
                          ...att,
                          vertices: att.vertices.map((v, idx) => ((idx % 2 === 0 ? v - shiftX : v - shiftY) / s)),
                        })),
                      }),
            };
        physics = measurePhysicsContribution(charPhysicsRenderer, ctx.buildDir, charRig, charMotion, prefParts.parts.map(p => ({
          name: p.name,
          w: p.w,
          h: p.h,
          bound: boundBones(charRig, p.name),
          rest: rest.get(p.name) === undefined ? undefined : { vertices: (rest.get(p.name) as PosedAttachment).rest, triangles: (rest.get(p.name) as PosedAttachment).triangles },
          art: () => placedArt(p.x, p.y, readPng(join(dirname(c.partsDir), partImageReference(p).path))),
        })), origStage, charIdle.fps);
      }

      // 4. STRESS_OFF_CHAIN
      let stress: JudgementLine | null = null;
      const stressProblems: Problem[] = [];
      const stressTagged = charIdle === null ? [] : partsTagged(prefParts, STRESS_TAGS);
      if (stressTagged.length > 0) {
        const plan = stressPlan(charRig, charMotion, stressTagged);
        const stressDir = join(scratchDir, 'stress');
        if (plan.read.length > 0) {
          mkdirSync(stressDir, { recursive: true });
          const base = charStripped === null ? charRig : charStripped.rig;
          const stressAnims = stressAnimations(plan);
          writeFileSync(join(stressDir, 'rig.json'), JSON.stringify({ ...withoutSliders(base, stressAnims), images }));
          writeFileSync(join(stressDir, 'motion.json'), JSON.stringify({ ...(charStripped === null ? charMotion : charStripped.motion), animations: stressAnims }));
          const sb = rigc(['build', '--rig', join(stressDir, 'rig.json'), '--motion', join(stressDir, 'motion.json'), '--out', join(stressDir, 'build'), '--profile', 'spine']);
          if (sb.status !== 0) refuseIfAny(rigcFailed(`build (${STRESS_LINE}'s turned copy, character "${c.id}")`, sb, buildGateLines(sb.out)));
          const sr = rigc(['render', '--candidate', join(stressDir, 'build'), '--fps', String(IDLE_FPS), '--max', String(FOLD_RENDER_MAX), '--geometry', '--out', join(stressDir, 'render')]);
          if (sr.status !== 0) refuseIfAny(rigcFailed(`render --geometry (${STRESS_LINE}'s turned copy, character "${c.id}")`, sr, sr.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
        }
        const sets = plan.read.length > 0 ? readStressSets(join(stressDir, 'render'), Object.keys(stressAnimations(plan))) : new Map<string, IdleGeometry>();
        stress = stressLine(plan, a => sets.get(a) as IdleGeometry, stressProblems);
      }

      // 5. SEAM_OVER_RANGE
      let sweep: SweepLine | null = null;
      const sweepProblems: Problem[] = [];
      const sweepSteps = new Map<string, { left: number; right: number }>();
      const joints = sweepJoints(prefParts);
      if (joints.length > 0) {
        const sweepDir = join(scratchDir, 'sweep');
        mkdirSync(sweepDir, { recursive: true });
        const base = charStripped === null ? charRig : charStripped.rig;
        const slotNames = (Array.isArray(base.slots) ? base.slots : []).filter(isRecord).map(sl => String(sl.name));
        const limbSlots = (limb: string): string[] => {
          const mine = new Set(prefParts.parts.filter(p => p.limb?.name === limb).map(p => p.name));
          return slotNames.filter(n => mine.has(n));
        };
        const pngs = new Map<string, Raster>();
        const png = (name: string): Raster => {
          const hit = pngs.get(name);
          if (hit !== undefined) return hit;
          const r = readPng(join(dirname(c.partsDir), partImageReference(prefParts.parts.find(p => p.name === name) as PartRecord).path));
          pngs.set(name, r);
          return r;
        };
        const under = joints.map(j => sweepUnderlay(prefParts, png, j));
        const unread = joints.map((j, i) => sweepUnread(j, base, limbSlots(j.limb), under[i].px));
        const imagesFrom = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : null;
        const imagesDir = join(sweepDir, 'images');
        mkdirSync(imagesDir, { recursive: true });
        if (imagesFrom !== null && existsSync(imagesFrom)) cpSync(imagesFrom, imagesDir, { recursive: true });
        const files = new Set(readdirSync(imagesDir).filter(f => f.endsWith('.png')).map(f => f.slice(0, -'.png'.length)));
        const copy = sweepCopy(base, charStripped === null ? charMotion : charStripped.motion, joints, under.map((u, i) => (unread[i] === null ? u : null)), limbSlots, charStage, charH, files, s);
        const sets = new Map<string, { under: FrameSet; bare: FrameSet }>();
        if (copy.slots.length > 0) {
          for (const [file, image] of copy.images) writePng(join(imagesDir, file), image);
          const sweepAnims = isRecord(copy.motion.animations) ? copy.motion.animations : {};
          writeFileSync(join(sweepDir, 'rig.json'), JSON.stringify({ ...withoutSliders(copy.rig, sweepAnims), images: imagesDir }));
          writeFileSync(join(sweepDir, 'motion.json'), JSON.stringify(copy.motion));
          const sb = rigc(['build', '--rig', join(sweepDir, 'rig.json'), '--motion', join(sweepDir, 'motion.json'), '--out', join(sweepDir, 'build'), '--profile', 'spine']);
          if (sb.status !== 0) refuseIfAny(rigcFailed(`build (${SWEEP_LINE}'s bent copy, character "${c.id}")`, sb, buildGateLines(sb.out)));
          const maxSide = Math.ceil(Math.max(charStage.width, charStage.height));
          for (const [label, hide] of [['under', []], ['bare', ['--hide', copy.slots.join(',')]]] as const) {
            const r = rigc(['render', '--candidate', join(sweepDir, 'build'), '--fps', String(STILL_FPS), '--max', String(maxSide), ...hide, '--out', join(sweepDir, label)]);
            if (r.status !== 0) refuseIfAny(rigcFailed(`render (${SWEEP_LINE}'s bent copy, character "${c.id}")`, r, r.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
          }
          const named = (label: string, animation: string): FrameSet => {
            const sidecar = join(sweepDir, label, 'frames.json');
            const raw = readJson(sidecar, []);
            const listed = raw !== null && Array.isArray(raw.sets) ? raw.sets.filter(isRecord) : [];
            const hit = listed.find(x => x.animation === animation);
            if (hit === undefined || typeof hit.dir !== 'string') return sidecarProblem(sidecar, `names no frame set for animation ${JSON.stringify(animation)}`);
            return readFrameSet(join(sweepDir, label, hit.dir));
          };
          joints.forEach((j, i) => {
            if (unread[i] !== null) return;
            for (const a of sweepAngles(j.range)) {
              const name = sweepAnimationName(j.part, a);
              sets.set(name, { under: named('under', name), bare: named('bare', name) });
            }
          });
        }
        const axes = joints.map(j => sweepAxis(base, j));
        const stepOf = (j: SweepJoint, bare: FrameSet): { left: number; right: number } | null => {
          const axis = axes[joints.indexOf(j)];
          return axis === null ? null : contourStep(bare.frames[0].image, bare.background, placedRigToFrameMap(charStage, charH, bare.viewport, s), j.at, axis, j.radius);
        };
        sweep = sweepLine(joints, under.map(u => u.px), unread, a => sets.get(a) as { under: FrameSet; bare: FrameSet }, charStripped === null ? 0 : charStripped.physics.length, sweepProblems, stepOf, sweepSteps, s);
      }

      // 6. SEAM_OVER_MOTION
      let motionSeam: MotionSeamLine;
      let backgroundRows: MotionBackgroundRow[] = [];
      const motionRootProblems: Problem[] = [];
      {
        const fps = IDLE_FPS;
        const prefix = `${c.id}:`;
        // rigc render --seam splits each entry on ":", so slot names holding "<id>:" are
        // stripped on a colon-free slot copy of this character's rig and mapped back 1-to-1.
        const uncolon = stripCharacterSlotPrefixForSeam(charRig, charMotion, c.id);
        let uncolonBuild: { dir: string; pack: readonly PackLine[] } | null = null;
        const ensureUncolonBuild = (): { dir: string; pack: readonly PackLine[] } => {
          if (uncolonBuild !== null) return uncolonBuild;
          const root = join(scratchDir, 'seam_uncolon');
          mkdirSync(root, { recursive: true });
          const dir = join(root, 'build');
          const rigFile = join(root, 'rig.json');
          const motionFile = join(root, 'motion.json');
          writeFileSync(rigFile, JSON.stringify({ ...uncolon.rig, images }));
          writeFileSync(motionFile, JSON.stringify(uncolon.motion));
          const b = rigc(['build', '--rig', rigFile, '--motion', motionFile, '--out', dir, ...packedBuildArgs(mode)]);
          if (b.status !== 0) refuseIfAny(rigcFailed(`${packedBuildLabel(mode)} (seam copy, character "${c.id}")`, b, buildGateLines(b.out)));
          uncolonBuild = { dir, pack: parsePackLines(buildGateLines(b.out)) };
          return uncolonBuild;
        };
        const seamReqs = reqFile === null || seams === null ? [] : reqFile.requirements.flatMap(r =>
          r.kind === 'seam' && seams.has(r.name) && r.part.startsWith(prefix) && r.neighbour.startsWith(prefix)
            ? [{ name: r.name, part: r.part, neighbour: r.neighbour }]
            : []);
        const reqMotionSeams = reqFile?.motion_seams?.filter(r => r.part.startsWith(prefix) && r.neighbour.startsWith(prefix));
        const selection = motionSeamSelection(prefParts, seamReqs, charRig, candidates => {
          const base = ensureUncolonBuild();
          const setupDir = join(scratchDir, 'seam_root_setup');
          rmSync(setupDir, { recursive: true, force: true });
          mkdirSync(setupDir, { recursive: true });
          let candidate = base.dir;
          if (isRecord(uncolon.motion.animations) && Object.keys(uncolon.motion.animations).length > 0) {
            const motionFile = join(setupDir, 'motion.json');
            const rigFile = join(setupDir, 'rig.json');
            writeFileSync(rigFile, JSON.stringify({ ...uncolon.rig, images }));
            writeFileSync(motionFile, JSON.stringify({ ...uncolon.motion, animations: {} }));
            candidate = join(setupDir, 'build');
            const compiled = rigc(['build', '--rig', rigFile, '--motion', motionFile, '--out', candidate, ...packedBuildArgs(mode)]);
            if (compiled.status !== 0) refuseIfAny(rigcFailed(`build (body-root setup observation, character "${c.id}")`, compiled, buildGateLines(compiled.out)));
            const checkProblems: Problem[] = [];
            const original = readJson(join(base.dir, 'skeleton.json'), checkProblems);
            const setup = readJson(join(candidate, 'skeleton.json'), checkProblems);
            const changed = ['bones', 'slots', 'skins', 'ik', 'transform', 'path', 'physics'].filter(key =>
              JSON.stringify(original?.[key]) !== JSON.stringify(setup?.[key]));
            const pages = parsePackLines(compiled.out.split('\n')).map(page => page.page);
            if (original === null || setup === null || !isRecord(setup.animations) || Object.keys(setup.animations).length > 0 || changed.length > 0 ||
              JSON.stringify(pages) !== JSON.stringify(base.pack.map(page => page.page)) ||
              pages.some(page => !existsSync(join(candidate, page)) || !readFileSync(join(base.dir, page)).equals(readFileSync(join(candidate, page))))) {
              checkProblems.push({
                code: 'CHECK_MOTION_SEAM_ROOT',
                object: `character "${c.id}" stock setup observation`,
                detail: 'requires unchanged default bones/slots/skins/constraints and atlas PNG bytes, with no animation; differing default fields: ' + changed.join(', '),
              });
            }
            refuseIfAny(checkProblems);
          }
          const renderDir = join(setupDir, 'render');
          const rawCandidates: MotionSeamPair[] = candidates.map(pair => ({
            ...pair,
            pair: `${uncolon.unprefixSlot(pair.a)}|${uncolon.unprefixSlot(pair.b)}`,
            a: uncolon.unprefixSlot(pair.a),
            b: uncolon.unprefixSlot(pair.b),
          }));
          const list = rawCandidates.map(pair => pair.a + ':' + pair.b).join(',');
          const rendered = rigc(['render', '--candidate', candidate, '--seam', list, '--fps', String(fps), '--max', String(FOLD_RENDER_MAX), '--out', renderDir]);
          if (rendered.status !== 0) refuseIfAny(rigcFailed(`render --seam (body-root setup observation, character "${c.id}")`, rendered, rendered.out.split('\n').filter(line => line.includes('FAIL') || line.includes('rigc:'))));
          const rawSetupRows = readMotionRootSetup(renderDir, fps, rawCandidates);
          const rawToPref = new Map(rawCandidates.map((rc, idx) => [rc.pair, candidates[idx].pair]));
          return rawSetupRows.map(row => ({ ...row, pair: rawToPref.get(row.pair) ?? row.pair }));
        }, reqMotionSeams);
        const { pairs, unmeasuredRoots } = selection;
        const slotNames = new Set((Array.isArray(charRig.slots) ? charRig.slots : []).filter(isRecord).map(sl => String(sl.name)));
        for (const p of pairs) {
          const missing = [p.a, p.b].filter(n => !slotNames.has(n));
          if (missing.length > 0) p.unread = `names ${missing.map(n => `slot "${n}"`).join(' and ')}, which rig.json does not have`;
        }
        const read = pairs.filter(p => p.unread === undefined);
        if (pairs.length === 0) {
          motionSeam = motionSeamLine([], charAnimNames, fps, [], unmeasuredRoots.length === 0
            ? 'no neighbour pair is declared: parts.json holds no limb segment below a joint (config.limbs) and no --requirements seam names two parts'
            : undefined, motionRootProblems, unmeasuredRoots);
        } else if (charAnimNames.length === 0) {
          motionSeam = motionSeamLine(pairs, [], fps, [], 'motion.json holds no animation to read the declared pairs in', motionRootProblems, unmeasuredRoots);
        } else if (read.length === 0) {
          motionSeam = motionSeamLine(pairs, charAnimNames, fps, [], undefined, motionRootProblems, unmeasuredRoots);
        } else {
          const base = ensureUncolonBuild();
          const activeDest = join(scratchDir, 'seam_motion');
          const rawPairs: MotionSeamPair[] = pairs.map(p => ({
            ...p,
            pair: `${uncolon.unprefixSlot(p.a)}|${uncolon.unprefixSlot(p.b)}`,
            a: uncolon.unprefixSlot(p.a),
            b: uncolon.unprefixSlot(p.b),
          }));
          const rawRead = rawPairs.filter(p => p.unread === undefined);
          const list = rawRead.map(p => `${p.a}:${p.b}`).join(',');
          const hasRoots = rawRead.some(p => p.root !== undefined);
          const r = measured(['render', '--candidate', base.dir, '--seam', list, ...(seamRequired ? ['--seam-cells'] : []), '--fps', String(fps), '--max', String(FOLD_RENDER_MAX), '--geometry', '--out', activeDest]);
          if (r.status !== 0) refuseIfAny(rigcFailed(`render --seam ${list} --fps ${fps} (character "${c.id}")`, r, r.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
          const activeWorldRows: MotionSeamWorldRow[] = [];
          const rawRows = readMotionSeams(activeDest, charAnimNames, fps, rawRead, {}, charStripped !== null && env === null ? activeWorldRows : undefined, hasRoots ? motionRootDrawOrderReader(activeDest) : undefined);
          enrichMotionSeamPoses(activeDest, uncolon.rig, prefParts, rawPairs, rawRows);
          const rawToPref = new Map(rawPairs.map((rp, idx) => [rp.pair, pairs[idx]]));
          if (seamRequired) {
            const uncolonSlotParts = checkSlotParts(uncolon.rig, c.parts.parts.map(p => p.name), c.parts.alternates?.map(set => set.name) ?? []);
            const prefSlotParts = checkSlotParts(charRig, prefParts.parts.map(p => p.name), prefParts.alternates?.map(set => set.name) ?? []);
            const rawBgRows = readMotionSeamBackground(activeDest, charAnimNames, fps, rawRead, uncolonSlotParts);
            backgroundRows = rawBgRows.map(row => {
              const prefPair = rawToPref.get(row.pair);
              return {
                ...row,
                pair: prefPair?.pair ?? row.pair,
                hits: row.hits.map(hit => hit.cells === undefined ? hit : {
                  ...hit,
                  cells: hit.cells.map(cell => {
                    const setupTop = cell.setupTop === null ? null : `${prefix}${cell.setupTop}`;
                    const setupUnder = cell.setupUnder === null ? null : `${prefix}${cell.setupUnder}`;
                    return {
                      ...checkSlotRow('seam_cells.frames[].cells', false, setupTop ?? '', prefSlotParts),
                      x: cell.x,
                      y: cell.y,
                      setupTop,
                      setupUnder,
                      class: setupTop === null ? 'background' : prefSlotParts.has(setupTop) ? 'figure' : 'other',
                    };
                  }),
                }),
              };
            });
          }
          const mappedRows = rawRows.map(row => {
            const prefPair = rawToPref.get(row.pair);
            if (prefPair === undefined) return row;
            const subjects = [prefPair.a, prefPair.b];
            return {
              ...row,
              pair: prefPair.pair,
              ...(row.joint_contact === undefined
                ? {}
                : {
                    joint_contact: {
                      ...row.joint_contact,
                      reasons: row.joint_contact.reasons.map(reason => ({
                        ...reason,
                        ...checkRow('SEAM_OVER_MOTION.rows[].joint_contact.reasons', 'pair', false, subjects),
                      })),
                    },
                  }),
              ...(row.cells === undefined
                ? {}
                : {
                    cells: row.cells.map(cell => ({
                      ...cell,
                      ...checkRow('SEAM_OVER_MOTION.rows[].cells', 'pair', false, subjects),
                    })),
                  }),
            };
          });
          motionSeam = motionSeamLine(pairs, charAnimNames, fps, mappedRows, undefined, motionRootProblems, unmeasuredRoots);
        }
      }

      // 7. Setup pose still: seam, BLINK_NO_HOLE, SETUP_POSE_VS_SOURCE
      const stillDir = join(scratchDir, 'still');
      mkdirSync(stillDir, { recursive: true });
      const eyes = partsTagged(prefParts, EYE_TAGS);
      const slotBone = new Map((Array.isArray(charRig.slots) ? charRig.slots : []).filter(isRecord).map(sl => [String(sl.name), String(sl.bone)]));
      const shut = blinkTracks(charMotion, eyeBones(charRig, eyes.map(p => slotBone.get(p.name) ?? '')));
      const animations: Record<string, unknown> = {
        still: { duration: STILL_DURATION, loop: false, tracks: [{ bone: inp.rootBone, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: STILL_DURATION, v: [0] }] }] },
      };
      if (eyes.length > 0 && shut.length > 0) {
        animations[BLINK_ANIMATION] = {
          duration: STILL_DURATION,
          loop: false,
          tracks: shut.filter((b, i) => shut.findIndex(a => JSON.stringify(a.target) === JSON.stringify(b.target)) === i).map(b => ({ ...b.target, property: 'scaley', keys: [{ t: 0, v: [b.closed] }, { t: STILL_DURATION, v: [b.closed] }] })),
        };
      }
      const stillRig = { ...withoutSliders(charRig, animations), images };
      writeFileSync(join(stillDir, 'rig.json'), JSON.stringify(stillRig));
      writeFileSync(join(stillDir, 'motion.json'), JSON.stringify({ ...charMotion, animations }));
      const sb = rigc(['build', '--rig', join(stillDir, 'rig.json'), '--motion', join(stillDir, 'motion.json'), '--out', join(stillDir, 'build'), '--profile', 'spine']);
      if (sb.status !== 0) refuseIfAny(rigcFailed(`build (the setup-pose still, character "${c.id}")`, sb, buildGateLines(sb.out)));
      const maxSide = Math.ceil(Math.max(1, Math.max(charStage.width, charStage.height)));
      const sr = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(maxSide), '--out', join(stillDir, 'render')]);
      if (sr.status !== 0) refuseIfAny(rigcFailed(`render (the setup-pose still, character "${c.id}")`, sr, sr.out.split('\n').filter(l => l.includes('FAIL'))));
      const stillSet = readFrameSet(join(stillDir, 'render'));
      if (keepStills && !multiCharacter) retainCheckRender(join(stillDir, 'render'), join(out, 'setup_still_auto'));

      const states: SeamStateBounds[] = [seamStateBounds(join(stillDir, 'build'), 'base')];
      const exactSourceGrid = s === 1 && Number.isSafeInteger(ox) && Number.isSafeInteger(oy) && Number.isSafeInteger(charStage.width) && Number.isSafeInteger(charStage.height);
      let union: Viewport;
      let canonicalSet: FrameSet;
      if (exactSourceGrid) {
        union = seamUnionViewport(charStage, states);
        const cr = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(Math.max(union.width, union.height)), '--viewport', [union.x, union.y, union.width, union.height].join(','), '--geometry', '--out', join(stillDir, 'seam')]);
        if (cr.status !== 0) refuseIfAny(rigcFailed(`render (the source-grid setup seam, character "${c.id}")`, cr, cr.out.split('\n').filter(l => l.includes('FAIL'))));
        canonicalSet = readFrameSet(join(stillDir, 'seam'));
        seamCanonicalViewport(charStage, canonicalSet.viewport, JSON.parse(readFileSync(join(stillDir, 'seam', 'frames.json'), 'utf8')) as unknown, union);
      } else {
        const b = states[0].bounds;
        const minX = Math.min(charStage.x, b?.minX ?? charStage.x);
        const minY = Math.min(charStage.y, b?.minY ?? charStage.y);
        const maxX = Math.max(charStage.x + charStage.width, b?.maxX ?? charStage.x + charStage.width);
        const maxY = Math.max(charStage.y + charStage.height, b?.maxY ?? charStage.y + charStage.height);
        const left = Math.floor(minX - charStage.x);
        const bottom = Math.floor(minY - charStage.y);
        const right = Math.max(left + 1, Math.ceil(maxX - charStage.x));
        const top = Math.max(bottom + 1, Math.ceil(maxY - charStage.y));
        const uw = right - left;
        const uh = top - bottom;
        union = { x: charStage.x + left, y: charStage.y + bottom, width: uw, height: uh, scale: 1, pixelWidth: uw, pixelHeight: uh };
        const cr = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(Math.max(uw, uh)), '--viewport', [union.x, union.y, union.width, union.height].join(','), '--geometry', '--out', join(stillDir, 'seam')]);
        if (cr.status !== 0) refuseIfAny(rigcFailed(`render (the scaled setup seam, character "${c.id}")`, cr, cr.out.split('\n').filter(l => l.includes('FAIL'))));
        canonicalSet = readFrameSet(join(stillDir, 'seam'));
      }
      if (keepStills && !multiCharacter) retainCheckRender(join(stillDir, 'seam'), join(out, STILL_DIR));

      const domain = {
        viewport: canonicalSet.viewport,
        authored: charStage,
        numerator: prefParts.scene === undefined ? 'whole-union' as const : 'authored-scene-interior' as const,
        states,
      };
      const rigSlotOrder = (Array.isArray(charRig.slots) ? charRig.slots : []).filter(isRecord).map(sl => String(sl.name));
      const composite = flatComposite(prefParts, c.partsDir, stillSet.background, rigSlotOrder);
      const autoMap = placedRigToFrameMap(charStage, charH, stillSet.viewport, s);
      const autoSeam = seamFigures(composite, stillSet.frames[0].image, charStage, stillSet.viewport, stillSet.background, autoMap, prefParts.scene !== undefined);
      const placed = resolvePlacedAlpha(basePlacements(prefParts, rigSlotOrder), c.partsDir);
      const basePopulation = createSeamPopulation(placed, prefParts.rig_size, canonicalSet.viewport);
      const canonicalMap = placedRigToFrameMap(charStage, charH, canonicalSet.viewport, s);
      const seam = seamFigures(composite, canonicalSet.frames[0].image, charStage, canonicalSet.viewport, canonicalSet.background, canonicalMap, prefParts.scene !== undefined, undefined, exactSourceGrid, basePopulation.observe);
      const seamFrameScale = round6(s * canonicalSet.viewport.scale);
      const wholeReading = seamReading(seam, canonicalSet.viewport, s);
      const seamScope: SeamScope = {
        mode: 'source-grid/base',
        domain,
        denominator_px: exactSourceGrid ? canonicalDenominator(seam) : wholeReading.denominator_px,
        auto_frame_raw: seamReading(autoSeam, stillSet.viewport, s),
        whole: wholeReading,
        population: basePopulation.finish(),
      };
      const baseRows = basePopulation.rows(seam);
      seamScope.whole_pairs = baseRows.map(({ row: { picture: _picture, ...raw } }) => raw);
      const seamMean = round3(seam.mean);
      const charSeamFailed = seamFails(seamMean, seam.over40, seamFrameScale);
      let seamPairs: SeamPairRow[] | null = null;
      if (seamPairsAsked || charSeamFailed) {
        const pairOutDir = multiCharacter ? join(out, SEAM_DIR, seg) : join(out, SEAM_DIR);
        mkdirSync(pairOutDir, { recursive: true });
        seamPairs = baseRows.map(({ row, pixels }) => {
          const picture = multiCharacter ? `${SEAM_DIR}/${seg}/${basename(row.picture)}` : row.picture;
          const mappedRow = { ...row, picture };
          writePng(join(out, picture), seamPicture(canonicalSet.frames[0].image, mappedRow, pixels));
          return mappedRow;
        });
      }
      if (charSeamFailed) {
        const worst = seamPairs === null || seamPairs.length === 0 ? null : seamPairs[0];
        problems.unshift({
          code: 'CHECK_SEAM_WITHIN_BAR',
          object: `character "${c.id}" setup-pose render vs the flat composite of parts/ (offset [${ox}, ${oy}], scale ${s})`,
          detail:
            `mean |d| ${seamMean}/255 and ${seam.over40} frame px over ${SEAM_PX_LEVEL} (${seam.over80} over ${SEAM_PX_LEVEL_HIGH}) at frame scale ${seamFrameScale}, ${seamRigPxText(seam.over40, seamFrameScale)} rig px (the count / s²); mean <= ${SEAM_MEAN_BAR.toFixed(1)} and <= ${SEAM_PX_BAR} rig px over ${SEAM_PX_LEVEL} are required` +
            (worst === null
              ? `; no pixel is over ${SEAM_PX_LEVEL}, so the mean alone fails and there is no pair to name`
              : `; worst of ${(seamPairs as SeamPairRow[]).length} pair(s): ${seamPairText(worst)}`),
        });
      }

      let sourceRead: ReportedLine | null = null;
      if (c.source !== null) {
        writeFileSync(join(stillDir, BLACK_RIG), JSON.stringify(blackRig(stillRig)));
        const kb = rigc(['build', '--rig', join(stillDir, BLACK_RIG), '--motion', join(stillDir, 'motion.json'), '--out', join(stillDir, 'black_build'), '--profile', 'spine']);
        if (kb.status !== 0) refuseIfAny(rigcFailed(`build (the setup-pose still, black-tinted, character "${c.id}")`, kb, buildGateLines(kb.out)));
        const kr = rigc(['render', '--candidate', join(stillDir, 'black_build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(maxSide), '--out', join(stillDir, 'black')]);
        if (kr.status !== 0) refuseIfAny(rigcFailed(`render (the setup-pose still, black-tinted, character "${c.id}")`, kr, kr.out.split('\n').filter(l => l.includes('FAIL'))));
        const blackSet = readFrameSet(join(stillDir, 'black'));
        if (!sameViewport(stillSet.viewport, blackSet.viewport) || stillSet.background.join(',') !== blackSet.background.join(',')) {
          refuseIfAny([{ code: 'CHECK_SOURCE_GRID', object: `character "${c.id}" black-tinted setup-pose still`, detail: `is on ${JSON.stringify(blackSet.viewport)} over ${JSON.stringify(blackSet.background)}; the setup-pose still is on ${JSON.stringify(stillSet.viewport)} over ${JSON.stringify(stillSet.background)}` }]);
        }
        const srcr = sourceInRig(c.source.painting, charW, charH);
        const invMap = placedFrameToRigMap(charStage, charH, stillSet.viewport, s);
        const fig = sourceFigures(stillSet.frames[0].image, blackSet.frames[0].image, stillSet.viewport, stillSet.background, origStage, srcr, invMap);
        sourceRead = sourceLine(fig, c.source.painting, origStage, stillSet.viewport);
      }

      let blink: JudgementLine = skip(lacking);
      if (charInputsScaled !== null && charIdle !== null) {
        const scaledEyes = eyes.map(p => ({ ...p, x: p.x * s, y: p.y * s, w: p.w * s, h: p.h * s }));
        const blinkSkip = readingSkip('BLINK_NO_HOLE');
        if (scaledEyes.length === 0) blink = blinkSkip(`no part comes from a See-through ${tagWords(EYE_TAGS)} layer, so there is no eye to look behind`, 'no-eye-parts');
        else if (shut.length === 0) blink = blinkSkip(`no idle "scaley" track on the bones of ${quoteParts(scaledEyes)} goes below its first key, so the idle has no blink`, 'no-blink-track');
        else {
          const br = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', BLINK_ANIMATION, '--fps', String(STILL_FPS), '--max', String(maxSide), '--out', join(stillDir, 'blink')]);
          if (br.status !== 0) refuseIfAny(rigcFailed(`render (the setup pose with the eyes shut, "${BLINK_ANIMATION}", character "${c.id}")`, br, br.out.split('\n').filter(l => l.includes('FAIL'))));
          blink = blinkLine(charInputsScaled, scaledEyes, shut, stillSet, readFrameSet(join(stillDir, 'blink')), charIdle, charStage.height, problems);
          if (blink.status === 'SKIP') charSkipReasons.BLINK_NO_HOLE = 'no-reading';
        }
      }

      problems.push(...levelProblems, ...stressProblems, ...limbProblems, ...sweepProblems, ...motionRootProblems);

      const charRawForOutcomes: Record<string, unknown> = {
        gate_spine_html_green: true,
        loop_max_diff: charIdle === null ? null : 0,
        seam_mean: seamMean,
        seam_px_over_40: seam.over40,
        seam_px_over_80: seam.over80,
        seam_frame_scale: seamFrameScale,
        BREATH_VISIBLE: breath,
        BLINK_NO_HOLE: blink,
        CHAIN_LAG: { status: 'PASS' },
        TIP_OVER_ROOT: tip,
        STILL_REGIONS_DARK: still,
        TEXTURE_STRETCH: { status: 'PASS' },
        ...(charAnimNames.length === 0 ? {} : { [FOLD_LINE]: { status: 'PASS' } }),
        ...(level === null ? {} : { [LEVEL_LINE]: level }),
        ...(stress === null ? {} : { [STRESS_LINE]: stress }),
        ...(limbs === null ? {} : { [LIMB_LINE]: limbs }),
        ...(sweep === null ? {} : { [SWEEP_LINE]: sweep }),
        ...(motionSeam.pairs.length === 0 && motionSeam.roots === undefined && motionSeam.required === undefined ? {} : { [MOTION_SEAM_LINE]: motionSeam }),
      };
      const fullOutcomes = checkBarOutcomes(charRawForOutcomes, charSkipReasons, false);
      const charBarOutcomes = Object.fromEntries(COMPOSED_CHARACTER_BAR_IDS.map(id => [id, fullOutcomes[id]])) as ComposedCharacterBarOutcomes;

      const charFigures: ComposedCharacterCheckFigures = {
        offset: [ox, oy],
        ...(s === 1 ? {} : { scale: s }),
        bar_outcomes: charBarOutcomes,
        seam_mean: seamMean,
        seam_px_over_40: seam.over40,
        seam_px_over_80: seam.over80,
        seam_frame_scale: seamFrameScale,
        seam_scope: seamScope,
        ...(seam.border === null ? {} : { seam_border: { frame_px_left_out: seam.border.framePx, px_over_40_left_out: seam.border.over40 } }),
        ...(seamPairs === null ? {} : { seam_pairs: seamPairs }),
        BREATH_VISIBLE: breath,
        BLINK_NO_HOLE: blink,
        TIP_OVER_ROOT: tip,
        STILL_REGIONS_DARK: still,
        ...(level === null ? {} : { [LEVEL_LINE]: level }),
        ...(stress === null ? {} : { [STRESS_LINE]: stress }),
        ...(limbs === null ? {} : { [LIMB_LINE]: limbs }),
        ...(sweep === null ? {} : { [SWEEP_LINE]: sweep }),
        ...(motionSeam.pairs.length === 0 && motionSeam.roots === undefined && motionSeam.required === undefined ? {} : { [MOTION_SEAM_LINE]: motionSeam }),
        ...(physics.status === 'SKIP' ? {} : { [PHYSICS_CONTRIBUTES_LINE]: physics }),
        RECOMPOSITE_HOLES: holesLine(prefParts),
        ...(sourceRead === null ? {} : { SETUP_POSE_VS_SOURCE: sourceRead }),
      };

      return {
        report: {
          id: c.id,
          offset: [ox, oy],
          scale: s,
          figures: charFigures,
          seamViewport: canonicalSet.viewport,
          motionSeam,
          backgroundRows,
          physics,
          sweepSteps,
        },
        problems,
      };
    } finally {
      rmSync(scratchDir, { recursive: true, force: true });
    }
  }

  function runComposedCharacters(ctx: {
    characters: readonly ResolvedComposedCharacter[];
    inp: CheckInputs;
    out: string;
    buildDir: string;
    pack: readonly PackLine[];
    mode: PackMode;
    rigc: RigcRunner;
    measured: RigcRunner;
    env: CheckEnvironment | null;
    idle: FrameSet | null;
    reqFile: RequirementsFile | null;
    seams: Map<string, SeamPair[]> | null;
    seamPairsAsked: boolean;
    seamRequired: boolean;
    motionCellEvidence: MotionCellSidecar;
    keepStills: boolean;
  }): {
    reports: ComposedCharacterReport[];
    charactersMap: Record<string, ComposedCharacterCheckFigures>;
    problems: Problem[];
    seam: SeamFigures | null;
    seamViewport: Viewport | null;
    seamFrameScale: number | null;
    seamScope: SeamScope | undefined;
    seamPairs: SeamPairRow[] | null;
    breath: JudgementLine;
    blink: JudgementLine;
    tip: JudgementLine;
    still: JudgementLine;
    level: LevelLine | null;
    stress: JudgementLine | null;
    limbs: LimbLine | null;
    sweep: SweepLine | null;
    sweepSteps: Map<string, { left: number; right: number }>;
    motionSeam: MotionSeamLine;
    physics: PhysicsContributionLine;
    sourceRead: ReportedLine | null;
    skipReasons: CheckBarSkipReasons;
  } {
    const meshReportPath = join(ctx.inp.rigDir, 'mesh_report.json');
    let meshReport: unknown = [];
    if (existsSync(meshReportPath)) {
      try {
        meshReport = JSON.parse(readFileSync(meshReportPath, 'utf8')) as unknown;
      } catch (err) {
        refuseIfAny([{ code: 'CHECK_INPUT_IS_JSON', object: meshReportPath, detail: `does not parse as JSON: ${(err as Error).message}` }]);
      }
      if (!Array.isArray(meshReport)) refuseIfAny([{ code: 'CHECK_INPUT_IS_JSON', object: meshReportPath, detail: 'an array of per-part mesh reports is required' }]);
    }

    const multiCharacter = ctx.characters.length > 1;
    const reports: ComposedCharacterReport[] = [];
    const problems: Problem[] = [];
    const charactersMap: Record<string, ComposedCharacterCheckFigures> = {};
    const sweepSteps = new Map<string, { left: number; right: number }>();

    for (const c of ctx.characters) {
      const res = measureOneComposedCharacter(c, { ...ctx, meshReport, multiCharacter });
      reports.push(res.report);
      problems.push(...res.problems);
      charactersMap[c.id] = res.report.figures;
      for (const [k, v] of res.report.sweepSteps) sweepSteps.set(k, v);
    }

    const pickJudgement = <Id extends 'BREATH_VISIBLE' | 'BLINK_NO_HOLE' | 'TIP_OVER_ROOT' | 'STILL_REGIONS_DARK'>(id: Id, skipReasons: CheckBarSkipReasons): JudgementLine => {
      const agg = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[id]));
      if (agg.status !== 'SKIP') return reports.find(r => r.figures[id].status === agg.status)!.figures[id];
      const skipReason = agg.reason;
      const chosen = reports.find(r => {
        const o = r.figures.bar_outcomes[id];
        return o.status === 'SKIP' && o.reason === skipReason;
      }) ?? reports[0];
      if (skipReason !== 'no-idle' && skipReason !== 'no-parts') {
        skipReasons[id] = skipReason as NonNullable<CheckBarSkipReasons[Id]>;
      }
      return chosen.figures[id];
    };

    const skipReasons: CheckBarSkipReasons = {};
    const breath = mergeMultiCharacterJudgementDeclarations('BREATH_VISIBLE', pickJudgement('BREATH_VISIBLE', skipReasons), reports);
    const blink = pickJudgement('BLINK_NO_HOLE', skipReasons);
    const tip = mergeMultiCharacterJudgementDeclarations('TIP_OVER_ROOT', pickJudgement('TIP_OVER_ROOT', skipReasons), reports);
    const still = mergeMultiCharacterJudgementDeclarations('STILL_REGIONS_DARK', pickJudgement('STILL_REGIONS_DARK', skipReasons), reports);

    // Seam representative (worst failing character if any failed, else worst rig-px error).
    const worstSeamReport = [...reports].sort((a, b) => {
      const aFail = a.figures.bar_outcomes.seam.status === 'FAIL' ? 1 : 0;
      const bFail = b.figures.bar_outcomes.seam.status === 'FAIL' ? 1 : 0;
      if (aFail !== bFail) return bFail - aFail;
      const aRigPx = seamRigPx(a.figures.seam_px_over_40 ?? 0, a.figures.seam_frame_scale ?? 1);
      const bRigPx = seamRigPx(b.figures.seam_px_over_40 ?? 0, b.figures.seam_frame_scale ?? 1);
      if (aRigPx !== bRigPx) return bRigPx - aRigPx;
      return (b.figures.seam_mean ?? 0) - (a.figures.seam_mean ?? 0);
    })[0];
    const seam: SeamFigures = {
      mean: worstSeamReport.figures.seam_mean ?? 0,
      over40: worstSeamReport.figures.seam_px_over_40 ?? 0,
      over80: worstSeamReport.figures.seam_px_over_80 ?? 0,
      border: worstSeamReport.figures.seam_border === undefined ? null : { framePx: worstSeamReport.figures.seam_border.frame_px_left_out, over40: worstSeamReport.figures.seam_border.px_over_40_left_out },
      counted: [],
      countedDiff: [],
      map: { sx: 1, sy: 1, tx: 0, ty: 0 },
    };
    const seamViewport = worstSeamReport.seamViewport;
    const seamFrameScale = worstSeamReport.figures.seam_frame_scale;
    const seamScope = !multiCharacter ? worstSeamReport.figures.seam_scope : undefined;
    const allSeamPairs = reports.flatMap(r => r.figures.seam_pairs ?? []);
    const seamPairs = allSeamPairs.length > 0 ? allSeamPairs : null;

    // FEET_STAY_LEVEL
    const withLevel = reports.map(r => r.figures[LEVEL_LINE]).filter((l): l is LevelLine => l !== undefined);
    let level: LevelLine | null = null;
    if (withLevel.length === 1) level = withLevel[0];
    else if (withLevel.length > 1) {
      const agg = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[LEVEL_LINE]));
      level = {
        ...withLevel[0],
        status: agg.status,
        ...(agg.status === 'SKIP' ? { reason: withLevel.find(l => l.status === 'SKIP')?.reason ?? agg.reason } : {}),
        animations: [...new Set(withLevel.flatMap(l => l.animations))],
        physics_left_out: withLevel.reduce((n, l) => n + l.physics_left_out, 0),
        feet: withLevel.flatMap(l => l.feet),
      };
      if (agg.status !== 'SKIP') delete (level as { reason?: string }).reason;
    }

    // STRESS_OFF_CHAIN
    const withStress = reports.filter(r => r.figures[STRESS_LINE] !== undefined);
    let stress: JudgementLine | null = null;
    if (withStress.length === 1) stress = withStress[0].figures[STRESS_LINE]!;
    else if (withStress.length > 1) {
      const agg = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[STRESS_LINE]));
      stress = agg.status === 'FAIL'
        ? withStress.find(r => r.figures[STRESS_LINE]!.status === 'FAIL')!.figures[STRESS_LINE]!
        : agg.status === 'PASS'
          ? withStress.find(r => r.figures[STRESS_LINE]!.status === 'PASS')!.figures[STRESS_LINE]!
          : withStress[0].figures[STRESS_LINE]!;
    }

    // LIMB_ONE_BONE
    const withLimbs = reports.map(r => r.figures[LIMB_LINE]).filter((l): l is LimbLine => l !== undefined);
    const limbs: LimbLine | null = withLimbs.length === 0 ? null : {
      status: withLimbs.some(l => l.status === 'FAIL') ? 'FAIL' : 'PASS',
      parts: withLimbs.flatMap(l => l.parts),
    };

    // SEAM_OVER_RANGE
    const withSweep = reports.map(r => r.figures[SWEEP_LINE]).filter((l): l is SweepLine => l !== undefined);
    const sweep: SweepLine | null = withSweep.length === 0 ? null : withSweep.length === 1 ? withSweep[0] : {
      status: withSweep.some(l => l.status === 'FAIL') ? 'FAIL' : 'PASS',
      frame_scale: withSweep[0].frame_scale,
      physics_left_out: withSweep.reduce((n, l) => n + l.physics_left_out, 0),
      bar: withSweep[0].bar,
      joints: withSweep.flatMap(l => l.joints),
    };

    // SEAM_OVER_MOTION
    let motionSeam: MotionSeamLine;
    if (reports.length === 1) motionSeam = reports[0].motionSeam;
    else {
      const allPairs = reports.flatMap(r => r.motionSeam.pairs);
      const allRows = reports.flatMap(r => r.motionSeam.rows);
      const allAnims = [...new Set(reports.flatMap(r => r.motionSeam.animations))];
      const rootsList = reports.map(r => r.motionSeam.roots).filter((rt): rt is NonNullable<MotionSeamLine['roots']> => rt !== undefined);
      const unmeasuredRoots = rootsList.flatMap(rt => rt.unmeasured ?? []);
      if (allPairs.length === 0 && rootsList.length === 0) {
        motionSeam = reports[0].motionSeam;
      } else {
        const dummyProblems: Problem[] = [];
        motionSeam = motionSeamLine(allPairs, allAnims, IDLE_FPS, allRows, undefined, dummyProblems, unmeasuredRoots);
        if (rootsList.length > 0 && motionSeam.roots === undefined) {
          const rootFail = rootsList.some(rt => rt.status === 'FAIL');
          const rootPass = !rootFail && rootsList.some(rt => rt.status === 'PASS');
          motionSeam.roots = {
            ...rootsList[0],
            status: rootFail ? 'FAIL' : rootPass ? 'PASS' : 'SKIP',
            pairs: rootsList.flatMap(rt => rt.pairs),
            failed: rootsList.reduce((n, rt) => n + rt.failed, 0),
            ...(unmeasuredRoots.length === 0 ? {} : { unmeasured: unmeasuredRoots }),
            ...(!rootFail && !rootPass ? { reason: rootsList.find(rt => rt.reason !== undefined)?.reason } : {}),
          };
          if (rootFail || rootPass) delete motionSeam.roots.reason;
        } else if (rootsList.length > 0 && motionSeam.roots !== undefined) {
          // When one character has measured PASS roots and another has unmeasured roots without FAIL, aggregate bar rule says PASS if any character passed and none failed.
          const aggSeamMotion = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[MOTION_SEAM_LINE]));
          if (aggSeamMotion.status === 'PASS' && motionSeam.roots.status === 'SKIP') {
            motionSeam.roots = { ...motionSeam.roots, status: 'PASS' };
            delete motionSeam.roots.reason;
          }
        }
      }
    }
    if (ctx.seamRequired && ctx.reqFile !== null) {
      const allBgRows = reports.flatMap(r => r.backgroundRows);
      const reqBlock = motionSeamRequired(
        reports.length === 1 ? { ...motionSeam } : motionSeam,
        allBgRows,
        ctx.reqFile.path,
        problems,
        ctx.motionCellEvidence,
      );
      motionSeam = { ...motionSeam, required: reqBlock };
      for (const r of reports) {
        const prefix = `${r.id}:`;
        const charReqPairs = reqBlock.pairs.filter(p => p.pair.startsWith(prefix));
        if (charReqPairs.length === 0 && reports.length > 1) continue;
        const charFailed = charReqPairs.reduce((n, p) => n + (p.background_frames > 0 ? 1 : 0), 0) +
          r.motionSeam.pairs.filter(p => p.unread !== undefined).length +
          (reports.length === 1 && reqBlock.pairs.length === 0 ? reqBlock.failed : 0);
        const charReq: MotionSeamRequired = reports.length === 1
          ? reqBlock
          : {
              status: charFailed === 0 ? 'PASS' : 'FAIL',
              mode: 'gap-open',
              bar_px: 0,
              pairs: charReqPairs,
              failed: charFailed,
              ...(charReqPairs.some(p => (p.open_frames?.length ?? 0) > 0) && reqBlock.cells !== undefined ? { cells: reqBlock.cells } : {}),
            };
        r.motionSeam = { ...r.motionSeam, required: charReq };
        r.figures[MOTION_SEAM_LINE] = r.motionSeam;
        r.figures.bar_outcomes[MOTION_SEAM_LINE] = {
          status: r.motionSeam.roots?.status === 'FAIL' || charReq.status === 'FAIL' ? 'FAIL' : 'PASS',
        };
      }
    }

    // PHYSICS_CONTRIBUTES
    const activePhysics = reports.map(r => r.physics).filter(p => p.status !== 'SKIP');
    const physics: PhysicsContributionLine = activePhysics.length === 0
      ? reports[0].physics
      : activePhysics.length === 1
        ? activePhysics[0]
        : physicsLine(
            activePhysics.flatMap(p => p.rows),
            activePhysics[0].fps,
            activePhysics[0].frames,
            activePhysics[0].poser,
            activePhysics[0].world,
          );

    const sourceRead = reports.length === 1 ? (reports[0].figures.SETUP_POSE_VS_SOURCE ?? null) : null;

    return {
      reports,
      charactersMap,
      problems,
      seam,
      seamViewport,
      seamFrameScale,
      seamScope,
      seamPairs,
      breath,
      blink,
      tip,
      still,
      level,
      stress,
      limbs,
      sweep,
      sweepSteps,
      motionSeam,
      physics,
      sourceRead,
      skipReasons,
    };
  }

  return { prefixCharacterParts, runComposedCharacters };
}
