import {
  BLACK_RIG, SEAM_DIR, STILL_DIR, blackRig, canonicalDenominator, createSeamPopulation, placedFrameToRigMap,
  placedRigToFrameMap, resolvePlacedAlpha, seamCanonicalViewport, seamPairText, seamPicture, seamReading,
  seamUnionViewport,
} from './check-pixels.ts';
import {
  BLINK_ANIMATION, BREATH_ANIMATION, BREATH_SCRATCH, type BreathPair, NO_TIP_EXCEPTIONS, type ReadingSkip,
  type TipExceptions, breathTracks, heldTrack, isBreathTrack, quoteParts, tagWords,
} from './check-idle.ts';
import {
  COMPOSED_CHARACTER_BAR_IDS, type ComposedCharacterBarOutcomes, type ComposedCharacterCheckFigures,
  stripCharacterSlotPrefixForSeam, unplaceGeometryFile,
} from './check-character.ts';
import type { CheckBarSkipReasons, JudgementLine } from './check.ts';
import {
  type FrameSet, type FullInputs, IDLE_MAX_PX, STILL_FPS, type StageBox, withoutPhysics, withoutSliders,
} from './check-inputs.ts';
import {
  FOLD_LINE, FOLD_RENDER_MAX, GEOMETRY_FILE, LEVEL_LINE, LIMB_LINE, type LevelLine, type LevelReading,
  MOTION_SEAM_LINE, PLACEMENT_BONE_NAME, STRESS_LINE, STRESS_TAGS, SWEEP_LINE, type SweepJoint,
  type SweepLine, attachmentPoses, boundBones, contourStep, enrichMotionSeamPoses, isRecord, levelLine,
  limbLine, motionRootDrawOrderReader, motionSeamLine, readFrameSet, readGeometry, readMotionRootSetup,
  readMotionSeamBackground, readMotionSeams, readStressSets, sameViewport, skip, stressAnimations,
  sweepAngles, sweepAnimationName, sweepAxis, sweepCopy, sweepJoints, sweepLine, sweepUnderlay, sweepUnread,
} from './check-motion.ts';
import { IDLE_FPS } from './motion.ts';
import type { IdleGeometry } from './check-stretch.ts';
import { PHYSICS_CONTRIBUTES_LINE, type PhysicsContributionLine, measurePhysicsContribution, physicsLine } from './physicscontrib.ts';
import {
  buildGateLines, packedBuildArgs, packedBuildLabel, rigcFailed,
} from './check-gate.ts';
import type { PartRecord, PartsFile } from './parts.ts';
import type { PosedAttachment } from './requirements.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { Raster } from './raster/types.ts';
import { dirname, join, resolve } from 'node:path';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { cropToSpineY } from './coords.ts';
import { diagnosticSegment } from './outputpaths.ts';
import { readPng, writePng } from './raster/png.ts';
import { bindCharacterScope } from './check-composed-scope.ts';
import { bindCharacterReports, type MeasureCharacter } from './check-composed-reports.ts';
import { bindComposedMotion } from './check-composed-motion.ts';
import { bindComposedSetup } from './check-composed-setup.ts';
import { composedFrameDirectory, readComposedStill } from './check-composed-frames.ts';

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
  const { prefixCharacterParts, scopeCharacterRig, unplaceCharacterRig, levelFeetForCharacter } = bindCharacterScope(ROOT_BONE, levelFeet);
  const measureMotion = bindComposedMotion({
    FOLD_RENDER_MAX, enrichMotionSeamPoses, motionRootDrawOrderReader, motionSeamLine, readMotionRootSetup,
    readMotionSeamBackground, readMotionSeams, stripCharacterSlotPrefixForSeam, motionSeamSelection,
  });
  const measureSetup = bindComposedSetup({
    BLACK_RIG, SEAM_DIR, STILL_DIR, blackRig, canonicalDenominator, createSeamPopulation, placedFrameToRigMap,
    placedRigToFrameMap, resolvePlacedAlpha, seamCanonicalViewport, seamPairText, seamPicture, seamReading,
    seamUnionViewport, basePlacements, flatComposite, seamStateBounds, sourceFigures, sourceLine, BLINK_ANIMATION,
    quoteParts, tagWords, STILL_FPS, withoutSliders, sameViewport, EYE_TAGS, blinkTracks, eyeBones, partsTagged,
    blinkLine, sourceInRig,
  });

  const measureOneComposedCharacter: MeasureCharacter = (c, ctx) => {
    const { inp, out, mode, rigc, measured, reqFile, meshReport } = ctx;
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
          const frameDirectory = composedFrameDirectory(levelScratch);
          const levelReadings = charAnimNames.map(name => {
            const dir = frameDirectory(name);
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
            const frameDirectory = composedFrameDirectory(join(keyedDir, 'render'));
            levelReadings = keyedNames.map(name => {
              const dir = frameDirectory(name);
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
          const underDirectory = composedFrameDirectory(join(sweepDir, 'under'));
          const bareDirectory = composedFrameDirectory(join(sweepDir, 'bare'));
          joints.forEach((j, i) => {
            if (unread[i] !== null) return;
            for (const a of sweepAngles(j.range)) {
              const name = sweepAnimationName(j.part, a);
              sets.set(name, { under: readComposedStill(underDirectory(name)), bare: readComposedStill(bareDirectory(name)) });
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

      const { motionSeam, backgroundRows, motionRootProblems } = measureMotion(c, ctx, charRig, charMotion, charAnimNames, prefParts, charStripped, images, scratchDir);

      const { seam, seamMean, seamFrameScale, seamScope, seamPairs, sourceRead, blink, seamViewport } = measureSetup(
        c, ctx, { charStage, origStage, charW, charH }, charRig, charMotion, prefParts, charInputsScaled, images,
        scratchDir, seg, problems, lacking, readingSkip('BLINK_NO_HOLE'),
      );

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
          seamViewport,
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
  };

  function readMeshReport(rigDir: string): unknown {
    const meshReportPath = join(rigDir, 'mesh_report.json');
    let meshReport: unknown = [];
    if (existsSync(meshReportPath)) {
      try {
        meshReport = JSON.parse(readFileSync(meshReportPath, 'utf8')) as unknown;
      } catch (err) {
        refuseIfAny([{ code: 'CHECK_INPUT_IS_JSON', object: meshReportPath, detail: `does not parse as JSON: ${(err as Error).message}` }]);
      }
      if (!Array.isArray(meshReport)) refuseIfAny([{ code: 'CHECK_INPUT_IS_JSON', object: meshReportPath, detail: 'an array of per-part mesh reports is required' }]);
    }
    return meshReport;
  }

  return { prefixCharacterParts, runComposedCharacters: bindCharacterReports(measureOneComposedCharacter, readMeshReport) };
}
