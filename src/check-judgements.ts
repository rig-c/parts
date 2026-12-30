import type { AlternatePartsRecord, PartRecord, PartsFile } from './parts.ts';
import type { blinkTracks, ArtMask, BoneWorld, FrameMap, PosedTriangles, RigRegion, Toward, WorldBox } from './instruments.ts';
import {
  BLINK_HOLE_BAR, BLINK_PATCH_LEVEL, BREATH_FEET_MAX_CEILING, BREATH_PROPS, BREATH_TORSO_MEAN_FLOOR,
  type BreathPairRender, CHAIN_LAG_MIN_STEP, type ChainRests, type HeadBone, type Isolate, NO_CHAIN_RESTS,
  type ReadingSkip, STILL_INSTRUMENT, type SetupBone, type StillHalf, TIP_INSTRUMENT, TIP_RATIO_FLOOR,
  TIP_REST_RATIO_CEILING, TIP_TRAVEL_FLOOR, type TipExceptions, type TipUnmeasuredReason, type TorsoBreath,
  type VisibleSwayReading, breathForwardedBlock, breathPairProblem, carrierExcitation, carrierFrame,
  chainStepDetail, finishVisibleSway, fmt3, idleDrivenSlots, idleSliderDrivenSlots, quoteParts,
  requireVisibleSwayModel, ridesOnly, swayRefusal, tagWords, visibleSwayCentroidDelta,
} from './check-idle.ts';
import type { CheckInputs, FrameSet, FullInputs, StageBox } from './check-inputs.ts';
import type { EnvironmentStep } from '@rig-c/core/render-shared';
import { GEOMETRY_FILE, attachmentPoses, boneTrackOf, boundBones, isRecord, readGeometry, round3, sameViewport, skip } from './check-motion.ts';
import type { IdleGeometry } from './check-stretch.ts';
import type { JudgementLine, ReportedLine } from './check.ts';
import type { PosedAttachment, RequirementsFile, VisibleSwayRequest } from './requirements.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { RIGC_GEOMETRY_VERSION } from './check-gate.ts';
import { boxText } from './check-pixels.ts';
import { checkRow, checkSlotParts, checkSlotRow } from './checkrow.ts';
import { createHash } from 'node:crypto';
import { cropToSpineY } from './coords.ts';
import { dirname, join } from 'node:path';
import { edgeLength } from './length.ts';
import { framesInside } from './motion.ts';
import { readFileSync } from 'node:fs';
import { readPng } from './raster/png.ts';
import { sig4 } from './check-wind.ts';

type JudgementsDependencies = {
  FACE_FEATURE_TAGS: typeof import('./instruments.ts').FACE_FEATURE_TAGS;
  FACE_TAGS: typeof import('./instruments.ts').FACE_TAGS;
  FEET_TAGS: typeof import('./instruments.ts').FEET_TAGS;
  SWING_TAGS: typeof import('./instruments.ts').SWING_TAGS;
  TORSO_TAGS: typeof import('./instruments.ts').TORSO_TAGS;
} & Pick<typeof import('./instruments.ts'), 'blinkFigures' | 'boxLabel' | 'breathHeat' | 'chainFigures' | 'chainToward' | 'crossingOf' | 'frameBox' | 'halfTravels' | 'heatField' | 'partWorldBox' | 'partsTagged' | 'regionHeat' | 'setupToFrame' | 'stillReading' | 'stillTolerance' | 'sweptBox' | 'tipRootBands' | 'topmostIndex'>
  & Pick<typeof import('./check.ts'), 'chainsCarrying' | 'officialRenderer'>
  & Pick<typeof import('./parts.ts'), 'partImageReference'>
  & Pick<typeof import('./requirements.ts'), 'placedArt'>
  & Pick<typeof import('./assemble.ts'), 'scenePhrase'>;

/** Bind cyclic stage dependencies only when the caller starts a reading. */
export function bindJudgements({
  FACE_FEATURE_TAGS, FACE_TAGS, FEET_TAGS, SWING_TAGS, TORSO_TAGS, blinkFigures, boxLabel, breathHeat,
  chainFigures, chainToward, chainsCarrying, crossingOf, frameBox, halfTravels, heatField, officialRenderer,
  partImageReference, partWorldBox, partsTagged, placedArt, regionHeat, scenePhrase, setupToFrame, stillReading,
  stillTolerance, sweptBox, tipRootBands, topmostIndex,
}: JudgementsDependencies) {
  // ---------------------------------------------------------------------------
  // the judgement lines (issue #11)
  // ---------------------------------------------------------------------------

  /**
   * `RECOMPOSITE_HOLES`: `parts.json`'s `recomposite` block as a line — the
   * uncovered error pixels, how many holes they make, and the largest hole's box
   * and bordering parts. Read, not measured: the block is what assemble measured
   * on the painting, which check never sees. REPORTED, never FAIL, because no
   * bar for a hole is derivable by the rule the judgement bars follow: both
   * public examples hold hundreds of holes of a few dozen pixels along part
   * edges (453 on demo, the largest 70 px; 259 on sample, the largest 94 px),
   * and whether a hole matters depends on where it is — which the box and the
   * bordering parts say and a count cannot (AUTHORING §7).
   */
  function holesLine(parts: PartsFile): ReportedLine {
    const r = parts.recomposite;
    if (r === undefined) return { status: 'SKIP', reason: 'parts.json has no "recomposite" block (a parts.json the reference wrote has none); re-run assemble, which writes it' };
    return {
      status: 'REPORTED',
      // Issue #242: a scene's figures were read inside the figure, and the line says so first.
      ...(parts.scene === undefined ? {} : { declared_scene: scenePhrase(parts.scene, parts.rig_size[0] * parts.rig_size[1]) }),
      error_px: r.error_px,
      uncovered_error_px: r.uncovered_error_px,
      hole_count: r.hole_count,
      largest: r.holes.length === 0 ? null : { px: r.holes[0].px, box: boxText(r.holes[0]), borders: r.holes[0].borders.map((b) => `${b.part} ${b.px} px`) },
    };
  }

  /** `RECOMPOSITE_HOLES` for an alternate set (issue #454), carrying its assemble `mean_abs` and hole figures. */
  function altHolesLine(parts: PartsFile, alt: AlternatePartsRecord): ReportedLine {
    const r = alt.recomposite;
    return {
      status: 'REPORTED',
      ...(alt.scene === undefined ? {} : { declared_scene: scenePhrase(alt.scene, parts.rig_size[0] * parts.rig_size[1]) }),
      mean_abs: r.mean_abs,
      error_px: r.error_px,
      uncovered_error_px: r.uncovered_error_px,
      hole_count: r.hole_count,
      largest: r.holes.length === 0 ? null : { px: r.holes[0].px, box: boxText(r.holes[0]), borders: r.holes[0].borders.map((b) => `${b.part} ${b.px} px`) },
    };
  }

  /**
   * The scene file's three exceptions (issue #231), read against parts.json
   * before anything is built: each name must be a part parts.json lists
   * (`REQUIREMENTS_RESOLVES`), and one the bar it relaxes reads — a `footwear`
   * part for `not_planted` (`REQUIREMENTS_NOT_PLANTED`), a `handwear` or
   * `bottomwear` part for `not_swinging`, `rises` and `rests` (issue #245)
   * (`REQUIREMENTS_TIP_EXCEPTION`): an exception that excepts nothing is a miss,
   * refused by name. With no parts.json every name is refused. Whether a `rises`
   * part's chain does rise is read off the idle's geometry by `TIP_OVER_ROOT`.
   */
  function exceptionProblems(file: Pick<RequirementsFile, 'not_planted' | 'not_swinging' | 'rises' | 'rests' | 'path'>, parts: PartsFile | null, noParts: string | null): Problem[] {
    const out: Problem[] = [];
    // Issue #231: not_swinging and rises name swinging parts, the ones TIP_OVER_ROOT reads; whether a rises part's chain does rise is read off the idle's geometry, in the line. Issue #245: rests too.
    for (const key of ['not_swinging', 'rises', 'rests'] as const) {
      file[key].forEach((name, i) => {
        const object = `${file.path} field "${key}"[${i}]`;
        if (parts === null) {
          out.push({ code: 'REQUIREMENTS_TIP_EXCEPTION', object, detail: `names part "${name}", and the swinging parts are chosen by parts.json's See-through tags, of which none was read: ${noParts ?? 'no parts.json'}` });
          return;
        }
        const rec = parts.parts.find((p) => p.name === name);
        if (rec === undefined) {
          out.push({ code: 'REQUIREMENTS_RESOLVES', object, detail: `names part "${name}", which parts.json does not list; it lists ${parts.parts.map((p) => `"${p.name}"`).join(', ') || 'none'}` });
          return;
        }
        const swing = partsTagged(parts, SWING_TAGS).map((p) => p.name);
        if (!swing.includes(name)) {
          out.push({
            code: 'REQUIREMENTS_TIP_EXCEPTION',
            object,
            detail: `names part "${name}" (from "${rec.from}"), which TIP_OVER_ROOT does not read; only a part from a See-through ${tagWords(SWING_TAGS)} layer is (${swing.map((n) => `"${n}"`).join(', ') || 'none here'}), so declaring it excepts nothing`,
          });
        }
      });
    }
    file.not_planted.forEach((name, i) => {
      const object = `${file.path} field "not_planted"[${i}]`;
      if (parts === null) {
        out.push({ code: 'REQUIREMENTS_NOT_PLANTED', object, detail: `names part "${name}", and the feet are chosen by parts.json's See-through tags, of which none was read: ${noParts ?? 'no parts.json'}` });
        return;
      }
      const rec = parts.parts.find((p) => p.name === name);
      if (rec === undefined) {
        out.push({ code: 'REQUIREMENTS_RESOLVES', object, detail: `names part "${name}", which parts.json does not list; it lists ${parts.parts.map((p) => `"${p.name}"`).join(', ') || 'none'}` });
        return;
      }
      const feet = partsTagged(parts, FEET_TAGS).map((p) => p.name);
      if (!feet.includes(name)) {
        out.push({
          code: 'REQUIREMENTS_NOT_PLANTED',
          object,
          detail: `names part "${name}" (from "${rec.from}"), which is not read as a planted foot; only a part from a See-through ${tagWords(FEET_TAGS)} layer is (${feet.map((n) => `"${n}"`).join(', ') || 'none here'}), so declaring it excepts nothing`,
        });
      }
    });
    return out;
  }

  /** The feet a line holds still (issue #231): the `footwear` parts less those the scene file declares not planted, and the declared ones, in parts.json's order. */
  function plantedFeet(parts: PartsFile, notPlanted: readonly string[]): { all: PartRecord[]; held: PartRecord[]; declared: string[] } {
    const all = partsTagged(parts, FEET_TAGS);
    return { all, held: all.filter((p) => !notPlanted.includes(p.name)), declared: all.filter((p) => notPlanted.includes(p.name)).map((p) => p.name) };
  }

  /** The sentence a feet half carries when every footwear part is declared not planted (issue #231). */
  function noneHeldText(declared: readonly string[], forwardedFrom?: Readonly<Record<string, string>>): string {
    const hasForwarded = declared.some((n) => forwardedFrom?.[n] !== undefined);
    if (!hasForwarded) {
      return `every ${tagWords(FEET_TAGS)} part (${declared.map((n) => `"${n}"`).join(', ')}) is declared not planted by the scene file's not_planted, so there are no feet to hold still`;
    }
    const listed = declared.map((n) => {
      const srcBuild = forwardedFrom?.[n];
      return srcBuild !== undefined
        ? `"${n}" (forwarded from build "${srcBuild}" check/check.json)`
        : `"${n}" (scene requirements)`;
    });
    return `every ${tagWords(FEET_TAGS)} part (${listed.join(', ')}) is declared not planted, so there are no feet to hold still`;
  }

  /**
   * (1) The torso moves while the feet do not: each rendered alone, heat over
   * its own box. The feet are the `footwear` parts less those the scene file
   * declares `not_planted` (issue #231); a declaration is the line's first
   * figure, `declared_not_planted`, so the line never reads as though the feet
   * it names were held still. With every foot declared, the torso is measured
   * and the feet figures are an empty list and null.
   *
   * Issue #323: the two halves are read apart. With no `topwear` part the feet
   * half is still measured, and with no `footwear` part the torso half is; the
   * half that was measured decides the line, and the line says so first —
   * `halves_measured` `1 of 2`, then each half's own status, the unmeasured one
   * `SKIP` with its reason — so a half nobody read never passes by being silent.
   * With neither, the line is the SKIP it was. A run that measured both halves
   * writes the keys it always wrote.
   *
   * Issue #411: the torso half reads the breath alone ({@link torsoBreath}):
   * `torso_heat_mean` is the heat the breath makes, the idle rendered with and
   * without its breath tracks, on the same box and against the same floor.
   * Until #411 it was the whole idle's heat over the box, so a keyed cloth swing
   * or a physics response to the world inside the torso's box passed the bar
   * for a torso that did not breathe.
   */
  function breathLine(
    inp: FullInputs,
    isolated: Isolate,
    pair: BreathPairRender,
    problems: Problem[],
    notPlanted: readonly string[],
    skipped: ReadingSkip<'BREATH_VISIBLE'>,
    forwardedNotPlanted?: Readonly<Record<string, string>>,
  ): JudgementLine {
    const torso = partsTagged(inp.parts, TORSO_TAGS);
    const { all: allFeet, held: feet, declared } = plantedFeet(inp.parts, notPlanted);
    const fwdBlock = breathForwardedBlock(declared, forwardedNotPlanted);
    const noTorso = `no part comes from a See-through ${tagWords(TORSO_TAGS)} layer, so there is no torso to see breathe`;
    const noFeet = `no part comes from a See-through ${tagWords(FEET_TAGS)} layer, so there are no feet to hold still`;
    // Issue #323: a figure without one of the two halves still has the other read; with neither, the SKIP it always was.
    if (torso.length === 0 && feet.length === 0) {
      const declaredWords = declared.map((n) => {
        const srcBuild = forwardedNotPlanted?.[n];
        return srcBuild !== undefined ? `"${n}" (forwarded from build "${srcBuild}" check/check.json)` : `"${n}"`;
      });
      const got = skipped(`${noTorso}${declaredWords.length === 0 ? '' : `; ${declaredWords.join(', ')} declared not planted`}`, 'no-eligible-region');
      return Object.keys(fwdBlock).length === 0
        ? got
        : { ...got, ...(declared.length === 0 ? {} : { declared_not_planted: declared }), ...fwdBlock };
    }
    if (torso.length === 0) return oneHalf(inp, isolated, pair, problems, 'feet', feet, noTorso, declared, skipped, forwardedNotPlanted);
    if (allFeet.length === 0) return oneHalf(inp, isolated, pair, problems, 'torso', torso, noFeet, [], skipped, forwardedNotPlanted);
    const H = inp.parts.rig_size[1];
    const tr = torsoBreath(inp, torso, pair);
    const fs = feet.length === 0 ? null : isolated('feet', feet);
    const fb = fs === null ? null : frameBox(feet, H, inp.stage, fs.viewport);
    if ('skip' in tr || (fs !== null && fb === null)) return skipped(`the ${'skip' in tr ? 'torso' : 'feet'} box falls outside the idle frame`, 'no-reading');
    const fh = fs === null || fb === null ? null : regionHeat(heatField(fs.frames.map((f) => f.image)), fs.viewport.pixelWidth, fb);
    const mean = tr.mean;
    const ok = mean >= BREATH_TORSO_MEAN_FLOOR && (fh === null || fh.max <= BREATH_FEET_MAX_CEILING);
    if (mean < BREATH_TORSO_MEAN_FLOOR) problems.push(torsoProblem(torso, tr, ''));
    if (fh !== null && fb !== null && fh.max > BREATH_FEET_MAX_CEILING) {
      problems.push({
        code: 'CHECK_BREATH_VISIBLE',
        object: `feet ${quoteParts(feet)} rendered alone, frame box ${boxLabel(fb)}${declared.length === 0 ? '' : ` (${declared.map((n) => `"${n}"`).join(', ')} declared not planted)`}`,
        detail: `heat max ${fh.max}/255 over the idle; <= ${BREATH_FEET_MAX_CEILING} is required — the feet move: their slot rides, or their mesh is weighted to, a bone the idle keys`,
      });
    }
    return {
      status: ok ? 'PASS' : 'FAIL',
      ...(declared.length === 0 ? {} : { declared_not_planted: declared }),
      ...fwdBlock,
      torso_parts: torso.map((p) => p.name),
      torso_heat_mean: mean,
      torso_floor: BREATH_TORSO_MEAN_FLOOR,
      feet_parts: feet.map((p) => p.name),
      feet_heat_max: fh === null ? null : fh.max,
      feet_ceiling: BREATH_FEET_MAX_CEILING,
    };
  }

  /**
   * `BREATH_VISIBLE` with one half to read (issue #323): the torso with no
   * `footwear` part, or the feet with no `topwear` part. The half read decides
   * the line by the bar it always had, its figures under the names they always
   * had; the other half is `SKIP` with `reason`, and the line's first figure,
   * `halves_measured`, says `1 of 2` — after `declared_not_planted` when the scene
   * file declares some of the feet read (issue #231), which stays the first.
   */
  function oneHalf(
    inp: FullInputs,
    isolated: Isolate,
    pair: BreathPairRender,
    problems: Problem[],
    half: 'torso' | 'feet',
    ps: readonly PartRecord[],
    reason: string,
    declared: readonly string[],
    skipped: ReadingSkip<'BREATH_VISIBLE'>,
    forwardedNotPlanted?: Readonly<Record<string, string>>,
  ): JudgementLine {
    const H = inp.parts.rig_size[1];
    const fwdBlock = breathForwardedBlock(declared, forwardedNotPlanted);
    if (half === 'torso') {
      // Issue #411: the torso half is the breath alone.
      const tr = torsoBreath(inp, ps, pair);
      if ('skip' in tr) return skipped(`the ${half} box falls outside the idle frame, and ${reason}`, 'no-reading');
      const mean = tr.mean;
      const ok = mean >= BREATH_TORSO_MEAN_FLOOR;
      if (!ok) problems.push(torsoProblem(ps, tr, `; the feet half not measured: ${reason}`));
      return {
        status: ok ? 'PASS' : 'FAIL',
        halves_measured: '1 of 2',
        torso_status: ok ? 'PASS' : 'FAIL',
        torso_parts: ps.map((p) => p.name),
        torso_heat_mean: mean,
        torso_floor: BREATH_TORSO_MEAN_FLOOR,
        feet_status: 'SKIP',
        feet_reason: reason,
      };
    }
    const fs = isolated(half, ps);
    const box = frameBox(ps, H, inp.stage, fs.viewport);
    if (box === null) return skipped(`the ${half} box falls outside the idle frame, and ${reason}`, 'no-reading');
    const heat = regionHeat(heatField(fs.frames.map((f) => f.image)), fs.viewport.pixelWidth, box);
    const ok = heat.max <= BREATH_FEET_MAX_CEILING;
    if (!ok) {
      problems.push({
        code: 'CHECK_BREATH_VISIBLE',
        object: `feet ${quoteParts(ps)} rendered alone, frame box ${boxLabel(box)}${declared.length === 0 ? '' : ` (${declared.map((n) => `"${n}"`).join(', ')} declared not planted)`}; the torso half not measured: ${reason}`,
        detail: `heat max ${heat.max}/255 over the idle; <= ${BREATH_FEET_MAX_CEILING} is required — the feet move: their slot rides, or their mesh is weighted to, a bone the idle keys`,
      });
    }
    return {
      status: ok ? 'PASS' : 'FAIL',
      ...(declared.length === 0 ? {} : { declared_not_planted: [...declared] }),
      ...fwdBlock,
      halves_measured: '1 of 2',
      torso_status: 'SKIP',
      torso_reason: reason,
      feet_status: ok ? 'PASS' : 'FAIL',
      feet_parts: ps.map((p) => p.name),
      feet_heat_max: heat.max,
      feet_ceiling: BREATH_FEET_MAX_CEILING,
    };
  }

  /**
   * `BREATH_VISIBLE`'s torso half (issue #411): the breath alone. The breath
   * bones are every bone an idle track translates, and the breath tracks every
   * idle track that translates or scales one of them ({@link breathTracks}).
   * The torso is rendered alone, idle at its rate and size, from one throwaway
   * build carrying every animation of the rig and, beside them, the idle with
   * its breath tracks held at rest ({@link heldTrack}: the bone as it stands
   * without them, the idle still keyed to its end) — so both renders share a
   * grid. Per pixel, the largest
   * |(with_t - with_0) - (without_t - without_0)| over the frames and the RGB
   * channels ({@link breathHeat}), meaned over the torso's frame box. Motion that
   * is not the breath's — a keyed cloth swing, physics answering the world, a
   * head turn — is in both renders and cancels; physics the breath sets moving
   * is counted. The whole idle's heat over the same box, the reading until #411,
   * is carried for the refusal's sentence only.
   *
   * With no breath track the figure is 0, by the definition (the idle with and
   * without its breath is one idle), and the bar fails naming why: a torso with
   * no breath is what the bar exists to find, so it is not a SKIP; nothing is
   * rendered.
   */
  function torsoBreath(inp: FullInputs, ps: readonly PartRecord[], pair: BreathPairRender): TorsoBreath {
    const got = pair(ps);
    if (got === null) return { none: 'no idle track translates a bone, so the rig has no breath to read (the breath bones are every bone an idle track translates); whatever else the idle moves is not counted', mean: 0 };
    const grid = breathPairProblem(got);
    if (grid !== null) refuseIfAny([grid]);
    const box = frameBox(ps, inp.parts.rig_size[1], inp.stage, got.with.viewport);
    if (box === null) return { skip: true };
    const width = got.with.viewport.pixelWidth;
    const withFrames = got.with.frames.map((f) => f.image);
    const mean = round3(regionHeat(breathHeat(withFrames, got.without.frames.map((f) => f.image)), width, box).mean);
    const whole = round3(regionHeat(heatField(withFrames), width, box).mean);
    return { box, mean, whole, tracks: got.tracks };
  }

  /** The torso half's refusal (issue #411): the breath's figure, the tracks it was read from, and the whole idle's beside it. */
  function torsoProblem(ps: readonly PartRecord[], tr: Exclude<TorsoBreath, { skip: true }>, tail: string): Problem {
    if ('none' in tr) {
      return { code: 'CHECK_BREATH_VISIBLE', object: `torso ${quoteParts(ps)}${tail}`, detail: `breath heat mean 0/255: ${tr.none}; >= ${BREATH_TORSO_MEAN_FLOOR} is required — key the chest's breath (a translate track on the bone the torso is weighted to)` };
    }
    return {
      code: 'CHECK_BREATH_VISIBLE',
      object: `torso ${quoteParts(ps)} rendered alone, frame box ${boxLabel(tr.box)}${tail}`,
      detail: `breath heat mean ${tr.mean}/255 over the idle — the idle with and without its breath tracks (${tr.tracks.join(', ')}), on one grid; the whole idle reads ${tr.whole} over the box, and what is not the breath's is not counted; >= ${BREATH_TORSO_MEAN_FLOOR} is required — the chest's breath track moves too little, or the torso is not weighted to the bone it keys`,
    };
  }

  /**
   * The bone a part hangs from (issue #987): the deepest common ancestor-or-self of the bones its attachments are
   * bound to ({@link boundBones}), walked up while it is a link — a bone of a chain `CHAIN_LAG` reads, a bone a
   * physics constraint drives, or a lone swing (a rotate-keyed bone with no child bone but its control twin) — to the first bone that is not, so a chain-hung part is read against the body that
   * carries the chain and not against its own first link (no bone is read by its name). When the common bone is a
   * link's control twin (at its origin, unturned, unscaled, keyed by no idle track), the walk starts from the link; only
   * there, so a body bone that is its own `_ctl`'s twin (`chest`) is where the walk stops. Null when the part is bound to
   * nothing or the walk leaves the tree, and the part is then read in the world.
   */
  function hangBone(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string): string | null {
    return tipHang(rig, motion, part).bone;
  }

  /** The same walk also identifies a link below the carrier for the art-grid policy. */
  function tipHang(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string, attachmentKey?: string): { bone: string | null; onLink: boolean } {
    const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
    const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
    const upFrom = (b: string): string[] => {
      const path: string[] = [];
      for (let x: string | null = b; x !== null && !path.includes(x); x = parent.get(x) ?? null) path.push(x);
      return path;
    };
    const bound = [...boundBones(rig, part, attachmentKey)];
    if (bound.length === 0) return { bone: null, onLink: false };
    const paths = bound.map(upFrom);
    const common = paths[0].find((b) => paths.every((p) => p.includes(b)));
    if (common === undefined) return { bone: null, onLink: false };
    // A link: a bone of a chain CHAIN_LAG reads, or a bone a physics constraint drives. The rig stage keys a chain's
    // `<link>_ctl` and binds the mesh to its child the physics drives, and a physics-only chain has no keys at all, so
    // both are walked up through until the body bone that carries them.
    const links = new Set(chainFigures(rig, motion).chains.filter((c) => c.length >= 2).flatMap((c) => c.map((l) => l.bone)));
    for (const c of Array.isArray(rig.constraints) ? rig.constraints : []) if (isRecord(c) && c.type === 'physics' && typeof c.bone === 'string') links.add(c.bone);
    // Every bone an idle track keys, a group track's members included (as chainFigures reads them); `rotated` keeps
    // the ones a rotate track keys.
    const idle = isRecord(motion.animations) && isRecord(motion.animations.idle) ? motion.animations.idle : {};
    const groups = isRecord(motion.groups) ? motion.groups : {};
    const keyedBones = new Set<string>();
    const rotated = new Set<string>();
    for (const t of (Array.isArray(idle.tracks) ? idle.tracks : []).filter(isRecord)) {
      const targets = typeof t.bone === 'string' ? [t.bone] : typeof t.group === 'string' && Array.isArray(groups[t.group]) ? (groups[t.group] as unknown[]).filter((m): m is string => typeof m === 'string') : [];
      for (const b of targets) {
        keyedBones.add(b);
        if (t.property === 'rotate') rotated.add(b);
      }
    }
    const setup = new Map(bones.map((b) => [String(b.name), b]));
    const children = new Map<string, string[]>();
    for (const [b, pa] of parent) if (pa !== null) children.set(pa, [...(children.get(pa) ?? []), b]);
    const kids = (b: string): string[] => children.get(b) ?? [];
    // At its parent's origin, unturned and unscaled, keyed by no idle track: the parent carries it whole.
    const atOrigin = (b: string): boolean => {
      const r = setup.get(b);
      if (r === undefined || keyedBones.has(b)) return false;
      const zero = (k: string, at: number): boolean => r[k] === undefined || r[k] === at;
      return zero('x', 0) && zero('y', 0) && zero('rotation', 0) && zero('scaleX', 1) && zero('scaleY', 1) && zero('shearX', 0) && zero('shearY', 0);
    };
    // A lone swing (#995): a rotate-keyed bone with no child bones, or whose only child is its control twin with none.
    // That is a bone that is the swing itself, and a one-link chain's control; a rotate-keyed body segment other bones
    // hang under (a pelvis carrying legs) is not one, so a part bound whole to it stays read against it.
    for (const b of rotated) {
      const k = kids(b);
      if (k.length === 0 || (k.length === 1 && atOrigin(k[0]) && kids(k[0]).length === 0)) links.add(b);
    }
    // The rig stage's control twin: a bone at its link's origin, unturned and unscaled, that nothing keys — the link carries it whole.
    const twinOfLink = (b: string): boolean => {
      const pa = parent.get(b) ?? null;
      return pa !== null && links.has(pa) && atOrigin(b);
    };
    const seen = new Set<string>();
    let at: string | null = twinOfLink(common) ? (parent.get(common) ?? null) : common;
    while (at !== null && links.has(at) && !seen.has(at)) {
      seen.add(at);
      at = parent.get(at) ?? null;
    }
    const onLink = paths.some((path) => path.slice(0, at === null ? path.length : path.indexOf(at)).some((b) => links.has(b)));
    return { bone: at, onLink };
  }

  function resolveVisibleSwaySubject(inp: Pick<CheckInputs, 'rig' | 'parts' | 'stage' | 'composedCharacters'>, request: VisibleSwayRequest, rises: readonly string[]) {
    const object = 'requirements.visible_sway ' + JSON.stringify(request);
    const fail = (detail: string): never => swayRefusal('CHECK_VISIBLE_SWAY_SUBJECT', object, detail);
    const chars = inp.composedCharacters ?? [];
    const owners = chars.filter(c => c.id === request.character);
    if (chars.length > 0 && owners.length !== 1) fail('requires exactly one composed character by its explicit instance id');
    if (chars.length === 0 && request.character !== undefined) fail('the build has no matching composed character instance');
    const owner = owners[0];
    const parts = owner?.parts ?? inp.parts;
    if (parts === null) return fail('requires a parts manifest for the selected build');
    const matches = parts.parts.filter(p => p.name === request.part);
    if (matches.length !== 1) fail('the selected part is missing or ambiguous in its manifest');
    const [part] = matches;
    const qualified = (name: string): string => owner === undefined ? name : `${owner.id}:${name}`;
    const slot = qualified(request.slot), attachment = qualified(request.attachment), partName = qualified(request.part);
    const slots = Array.isArray(inp.rig.slots) ? inp.rig.slots.filter(isRecord).filter(x => x.name === slot) : [];
    const skins = isRecord(inp.rig.skins) && isRecord(inp.rig.skins.default) ? inp.rig.skins.default : {};
    const drawings = skins[slot];
    if (slots.length !== 1 || !isRecord(drawings)) return fail('the selected slot is missing or ambiguous in the default skin');
    const images = Object.entries(drawings).filter(([key, value]) => isRecord(value) && (value.name ?? key) === attachment);
    if (images.length !== 1) return fail('the selected attachment is missing or ambiguous in the selected slot');
    const [[key, image]] = images;
    const chosen = { skins: { default: { [slot]: { [key]: image } } } };
    const mapped = checkSlotParts(chosen, parts.parts.map(p => qualified(p.name)), parts.alternates?.map(a => a.name));
    if (mapped.get(slot) !== partName) return fail('the selected default-skin attachment does not uniquely draw the selected manifest part');
    const scale = owner?.scale ?? 1;
    const stage = owner === undefined ? inp.stage : {
      x: inp.stage.x + owner.offset[0],
      y: inp.stage.y + cropToSpineY(owner.offset[1] + scale * owner.parts.rig_size[1], inp.stage.height),
      width: scale * owner.parts.rig_size[0],
      height: scale * owner.parts.rig_size[1],
    };
    const box = { x: part.x * scale, y: part.y * scale, w: part.w * scale, h: part.h * scale };
    const toward = rises.includes(partName) || owner?.forwardedExceptions?.rises.includes(partName) ? 'up' : 'down';
    return { slot, attachment, attachmentKey: key, bands: tipRootBands(box, stage, toward) };
  }

  function measureVisibleSway(inp: CheckInputs, buildDir: string, modelSha256: string, idleDir: string, idle: FrameSet | null,
    request: VisibleSwayRequest, target: ReturnType<typeof resolveVisibleSwaySubject>): VisibleSwayReading {
    const { threshold_px, ...subject } = request;
    const common = { spec: 'rig-parts-visible-sway/1', clip: 'idle', metric: 'peak_to_peak_tip_minus_root_x', unit: 'output_px',
      comparator: 'gte', subject, threshold_px, model_sha256: modelSha256 } as const;
    if (idle === null) return { ...common, sampling: null, ...finishVisibleSway([], threshold_px, 'missing_idle') };

    const model = readFileSync(join(buildDir, 'skeleton.model.json'));
    requireVisibleSwayModel(modelSha256, createHash('sha256').update(model).digest('hex'));
    const sidecar = readFileSync(join(idleDir, 'frames.json'));
    const meta = JSON.parse(sidecar.toString('utf8')) as { spec: string; physicsMode?: 'off'; skin?: string; environment?: EnvironmentStep[];
        preroll?: number; sets: { animation: string; preroll?: number }[]; slots?: string[]; hidden?: string[] };
    if (meta.spec !== 'rigc-frames/1' || meta.sets.length !== 1 || meta.sets[0].animation !== common.clip || meta.slots || meta.hidden) {
      return swayRefusal('CHECK_VISIBLE_SWAY_TAKE', 'idle_frames/frames.json', 'requires the whole packed idle frame set');
    }
    const preroll = meta.sets[0].preroll ?? meta.preroll ?? 0;
    const vp = idle.viewport;
    const viewport = { minX: vp.x, minY: vp.y, maxX: vp.x + vp.width, maxY: vp.y + vp.height, scale: vp.scale, width: vp.pixelWidth, height: vp.pixelHeight };
    const stamp = createHash('sha256').update(sidecar);
    for (const frame of idle.frames) stamp.update(readFileSync(join(idle.dir, frame.name)));
    const sampling = { start_s: 0, end_s: idle.duration, fps: idle.fps, viewport: vp,
      physics: meta.physicsMode ?? 'on', preroll, frames_sha256: stamp.digest('hex') } as const;
    if (!tipHang(inp.rig, inp.motion, target.slot, target.attachmentKey).onLink) {
      return { ...common, sampling, ...finishVisibleSway(idle.frames.map(() => null), threshold_px, 'missing_link') };
    }
    const api = officialRenderer();
    const skeleton = join(buildDir, 'skeleton.json'), atlas = join(buildDir, 'skeleton.atlas');
    const candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'),
      atlasDir: buildDir, label: 'packed visible sway' }, { skeleton, atlas }, undefined);
    const { value: frames } = api.throughPoser(candidate.choice, poser => api.sampleAnimation(poser, common.clip, idle.fps,
      { geometry: true, preroll: preroll || undefined, physicsMode: meta.physicsMode, skin: meta.skin, environment: meta.environment }));
    if (frames.length !== idle.frames.length || idle.stride !== 1) {
      return swayRefusal('CHECK_VISIBLE_SWAY_TAKE', 'packed idle', `sampled ${frames.length} frames; expected the retained ${idle.frames.length} frames at stride 1`);
    }
    const project = api.projector(viewport);
    let drawn = false;
    const values = frames.map((frame, index) => {
      const retained = idle.frames[index];
      const full = api.renderFrame(frame, candidate.pages, viewport, idle.background);
      if (frame.index !== retained.index || full.width !== retained.image.width || full.height !== retained.image.height
        || !Buffer.from(full.data).equals(Buffer.from(retained.image.data))) {
        return swayRefusal('CHECK_VISIBLE_SWAY_TAKE', retained.name, 'Core render does not match the retained packed idle sample and grid');
      }
      const shown = frame.attachments?.find(x => x.slot === target.slot);
      const ix = frame.pieces.findIndex(p => p.slot === target.slot);
      if (ix < 0 || shown?.attachment !== target.attachment) return null;
      drawn = true;
      const selected = api.renderFrame({ ...frame, pieces: frame.pieces.filter(p => p.slot === target.slot) }, candidate.pages, viewport, [0, 0, 0, 0]);
      const front = api.renderFrame({ ...frame, pieces: frame.pieces.slice(ix + 1).filter(p => p.slot !== target.slot) }, candidate.pages, viewport, [0, 0, 0, 0]);
      return visibleSwayCentroidDelta(selected, front, target.bands, viewport, project);
    });
    return { ...common, sampling, ...finishVisibleSway(values, threshold_px, drawn ? 'no_visible_regions' : 'attachment_not_drawn') };
  }

  /**
   * (4) Each swinging part's tip travels further than its root: how far the art
   * in the lower half of the part's box travels against the upper half — the
   * centroid of the art's area inside each fixed half, through the posed mesh
   * ({@link halfTravels}) — read off the idle's `geometry.json`. Until issue
   * #118 the halves were read off the part rendered alone at `--max 640`, a
   * binary-coverage centroid per half; every root half on the three examples
   * travels under a frame pixel, where that centroid scatters by up to 0.3 px
   * with the grid, so the ratio was set by the grid.
   *
   * Issue #231: the scene file's `not_swinging` parts are left out, each row
   * saying so, and its `rises` parts are read with the halves swapped once the
   * chain carrying each is measured to rise ({@link chainDirection}; refused by
   * name otherwise); both lists are the line's first figures. Without them the
   * line is the one written before. Issue #322: the chain is read at its last
   * link, and a declared row carries `tip_read`, the reading that let it rise.
   *
   * Issue #245: a part the scene declares `rests` — its tip at rest while its
   * root moves — is measured with the same halves and held to the opposite
   * relation: tip / root at most {@link TIP_REST_RATIO_CEILING}. Its row says
   * so first (`declared: "rests"`), the list is the line's first figure after
   * the other two, and the ceiling follows the floor.
   *
   * Issue #987: the halves are read against the bone the part hangs from
   * ({@link hangBone}, through {@link carrierFrame}), so a chain that trails its
   * body's carry is not scored as a tip that moves less; the row names that bone
   * (`hang_from`) and keeps the world reading (`world_*`). A half that travels 0
   * at the line's precision is 0, so a part that rides its carrier whole reads
   * 0 / 0 and fails, not a ratio of round-off. Issue #994 applies the fixed
   * 0.5 rig px art-grid policy to max(root, tip) of a link part after this guard.
   * Issue #1308 distinguishes a rigid 0 / 0 on a measured static carrier chain
   * with CHECK_CARRIER_NOT_EXCITED; incomplete excitation data keeps the prior
   * failure. Below-floor rows retain their policy and name the measured driver.
   */
  function tipLine(inp: FullInputs, geometryPath: string, frames: number, problems: Problem[], excepted: TipExceptions, skipped: ReadingSkip<'TIP_OVER_ROOT'>): JudgementLine {
    const swing = partsTagged(inp.parts, SWING_TAGS);
    if (swing.length === 0) return skipped(`no part comes from a See-through ${tagWords(SWING_TAGS)} layer, so there is no hem or sleeve to swing`, 'no-swing-parts');
    const poses = attachmentPoses(geometryPath, frames);
    const idleGeo = readGeometry(geometryPath, frames);
    // Issue #231: a part declared `rises` is read up only when the chain carrying it does rise, measured at the setup pose.
    // Issue #322: at its last link, the end the tip half is the art of; the row says what was read.
    const risesRead = new Map<string, string>();
    if (excepted.rises.length > 0) {
      const geo = readGeometry(geometryPath, frames);
      const origins = new Map<string, SetupBone>();
      for (const b of Array.isArray(geo?.setupBones) ? geo.setupBones : []) {
        if (isRecord(b) && typeof b.name === 'string' && typeof b.worldX === 'number' && typeof b.worldY === 'number') {
          origins.set(b.name, { x: b.worldX, y: b.worldY, ...(typeof b.a === 'number' && typeof b.c === 'number' ? { a: b.a, c: b.c } : {}) });
        }
      }
      const refused: Problem[] = [];
      excepted.rises.forEach((name, i) => {
        const dir = chainDirection(inp.rig, inp.motion, name, origins);
        if ('toward' in dir && dir.toward === 'up') {
          risesRead.set(name, dir.chains.join('; '));
          return;
        }
        const risesBuild = excepted.forwardedFrom?.rises?.[name];
        refused.push({
          code: 'REQUIREMENTS_TIP_EXCEPTION',
          object: risesBuild !== undefined ? `build "${risesBuild}" check/check.json field "declared_rises"` : `${excepted.path} field "rises"[${i}]`,
          detail: `names part "${name}", whose tip is not up: ${'none' in dir ? dir.none : `its chain runs ${dir.toward} — ${dir.chains.join('; ')}`}; a part declared rises must be carried by a chain whose last link runs up at the setup pose — from its origin along its length, or, a last link with no length, from the link before's origin to its own`,
        });
      });
      refuseIfAny(refused);
    }
    const rows: Array<Record<string, unknown>> = [];
    let measured = 0;
    let failed = false;
    for (const p of swing) {
      if (excepted.not_swinging.includes(p.name)) {
        const fromBuild = excepted.forwardedFrom?.not_swinging?.[p.name];
        const unmeasuredReason: TipUnmeasuredReason = 'declared_not_swinging';
        rows.push({
          ...checkRow('TIP_OVER_ROOT.parts', 'part', false, [p.name]),
          part: p.name,
          ...(fromBuild === undefined ? {} : { forwarded_from_build: fromBuild }),
          unmeasured: fromBuild !== undefined
            ? `declared not swinging by build "${fromBuild}" check/check.json (not_swinging), so it is not held to the bar`
            : "declared not swinging by the scene file's not_swinging, so it is not held to the bar",
          unmeasured_reason: unmeasuredReason,
        });
        continue;
      }
      // Issue #349: a limb segment is rigid on its one bone and turns at its joint; it does not hang, so no tip trails a root.
      if (p.limb !== undefined) {
        const unmeasuredReason: TipUnmeasuredReason = p.limb.band !== undefined ? 'hybrid_band' : 'limb_segment';
        rows.push({ ...checkRow('TIP_OVER_ROOT.parts', 'part', false, [p.name]), part: p.name, unmeasured: p.limb.band !== undefined ? `a hybrid joint band (config.limbs.${p.limb.name}): it bends between adjacent carriers, does not hang, and is not held to the tip-over-root bar` : `a limb segment (config.limbs.${p.limb.name}), rigid on its one bone "${p.limb.bone}": it turns at its joint and does not hang, so it is not held to the bar`, unmeasured_reason: unmeasuredReason });
        continue;
      }
      const rises = excepted.rises.includes(p.name);
      const rests = excepted.rests.includes(p.name);
      const [rootHalf, tipHalf] = rises ? ['lower', 'upper'] : ['upper', 'lower'];
      const art = placedArt(p.x, p.y, readPng(join(dirname(inp.partsDir), partImageReference(p).path)));
      const shown = poses.map((f) => f.get(p.name) ?? null);
      const w = halfTravels(art, p, inp.stage, shown, rises ? 'up' : 'down');
      // Issue #987: the halves are read in the frame of the bone the part hangs from; the world reading rides beside them.
      const hanging = tipHang(inp.rig, inp.motion, p.name);
      const hangFound = hanging.bone;
      const frameOf = carrierFrame(idleGeo, hangFound);
      const hang = frameOf === null ? null : hangFound;
      const toCarrier = frameOf ?? ((_i: number, posed: readonly number[]) => posed.slice());
      const held = shown.map((f, i) => (f === null ? null : { rest: f.rest, triangles: f.triangles, posed: toCarrier(i, f.posed) }));
      const c = hang === null ? w : halfTravels(art, p, inp.stage, held, rises ? 'up' : 'down');
      // A part not declared writes the row it wrote before issue #231; a declared one says which half is its tip's.
      const rowForwardedFrom = (rises ? excepted.forwardedFrom?.rises?.[p.name] : undefined) ?? (rests ? excepted.forwardedFrom?.rests?.[p.name] : undefined);
      const said = {
        ...(rests ? { declared: 'rests' } : {}),
        ...(rises ? { tip_half: tipHalf, tip_read: risesRead.get(p.name) as string } : {}),
        ...(rowForwardedFrom === undefined ? {} : { forwarded_from_build: rowForwardedFrom }),
      };
      if (w.root === null || w.tip === null || c.root === null || c.tip === null) {
        const half = w.root === null || c.root === null ? rootHalf : tipHalf;
        const unmeasuredReason: TipUnmeasuredReason = shown[0] === null ? 'no_attachment' : 'empty_half';
        rows.push({ ...checkRow('TIP_OVER_ROOT.parts', 'part', false, [p.name]), part: p.name, ...said, unmeasured: shown[0] === null ? 'its slot shows no attachment on idle frame 0' : `on idle frame 0 the ${half} half of its box holds no art its attachment draws`, unmeasured_reason: unmeasuredReason });
        continue;
      }
      // Issue #987: a half that does not move against its carrier, read at the line's precision, is 0 and not the
      // arithmetic's residue — a rigid part reads 0 / 0, not a ratio of two round-off figures.
      const t = { root: round3(c.root) === 0 ? 0 : c.root, tip: round3(c.tip) === 0 ? 0 : c.tip };
      const ratio = t.root > 0 ? round3(t.tip / t.root) : null;
      const worldRatio = w.root > 0 ? round3(w.tip / w.root) : null;
      // Issue #245: a resting tip is held to the opposite relation — no further than its root, at the line's precision.
      const rigid = t.root === 0 && t.tip === 0;
      const ok = !rigid && (rests ? (ratio === null ? t.tip === 0 : ratio <= TIP_REST_RATIO_CEILING) : ratio === null ? t.tip > 0 : ratio >= TIP_RATIO_FLOOR);
      rows.push({ ...checkRow('TIP_OVER_ROOT.parts', 'part', !ok && !(!rigid && hanging.onLink && Math.max(c.root, c.tip) < TIP_TRAVEL_FLOOR), [p.name]), part: p.name, ...said, hang_from: hang, root_rig_px: round3(t.root), tip_rig_px: round3(t.tip), ratio, world_root_rig_px: round3(w.root), world_tip_rig_px: round3(w.tip), world_ratio: worldRatio });
      // Structural 0 / 0 stays a failure before the link-only magnitude policy (issue #994).
      if (!rigid && hanging.onLink && Math.max(c.root, c.tip) < TIP_TRAVEL_FLOOR) {
        const excitation = carrierExcitation(inp.rig, idleGeo, hangFound);
        const unmeasuredReason: TipUnmeasuredReason = 'below_travel_floor';
        rows[rows.length - 1] = { ...rows[rows.length - 1], travel_floor_rig_px: TIP_TRAVEL_FLOOR,
          measured_driver: excitation === null ? 'unavailable' : excitation.driver ?? 'none',
          unmeasured: "below half a rig pixel: the motion does not show on the art's own grid",
          unmeasured_reason: unmeasuredReason };
        continue;
      }
      measured++;
      const against = hang === null ? 'in the world' : `against \`${hang}\`, the bone it hangs from`;
      const inWorld = hang === null ? '' : `; in the world ${round3(w.tip)} and ${round3(w.root)}, ratio ${worldRatio ?? 'undefined'}`;
      const travels = `the art in its ${tipHalf} half travels ${round3(t.tip)} rig px and in its ${rootHalf} half ${round3(t.root)} rig px ${against}`;
      const excitation = rigid && hang !== null ? carrierExcitation(inp.rig, idleGeo, hang) : null;
      const stillRemedy = rigid ? `; if this part is meant to stay still, list it in the requirements JSON passed to \`--requirements\` as \`"not_swinging": [${JSON.stringify(p.name)}]\` (remove this part from \`rises\` and \`rests\` if listed there)` : '';
      if (rigid && excitation !== null && excitation.driver === null) {
        failed = true;
        rows[rows.length - 1] = { ...rows[rows.length - 1], carrier_chain: excitation.chain, measured_driver: 'none' };
        problems.push({
          code: 'CHECK_CARRIER_NOT_EXCITED',
          object: `part "${p.name}", box ${p.x},${p.y} ${p.w}x${p.h} rig px, posed by the idle's geometry${rests ? ', declared rests' : ''}${rises ? ', declared rises' : ''}`,
          detail: `${travels}; root-to-carrier chain [${excitation.chain.map(name => `\`${name}\``).join(' > ')}] has no measured world translation or affine motion on the sampled idle frames; a moving carrier or ancestor is required to measure trailing motion — excite that chain and measure again${stillRemedy}`,
        });
      } else if (!ok && rests && !rigid) {
        failed = true;
        problems.push({
          code: 'CHECK_TIP_OVER_ROOT',
          object: `part "${p.name}", box ${p.x},${p.y} ${p.w}x${p.h} rig px, posed by the idle's geometry, declared rests${rises ? ' and rises' : ''}`,
          detail: `${travels} (ratio ${ratio ?? 'undefined: the root does not move'}${inWorld}); the scene file's rests declares its tip at rest, so a ratio <= ${TIP_REST_RATIO_CEILING} is required — the tip swings: the chain's amplitudes grow toward the tip, or the tip of the mesh is weighted to a bone the idle swings; re-check STRESS_OFF_CHAIN after every remedy`,
        });
      } else if (!ok) {
        failed = true;
        // Issue #262: a root the breath carries is named with its carrier, not blamed on the chain.
        // Issue #351: when the breath carries the root and the chain is also below the bar, or when the mesh is weighted
        // off its chain without a breath carrier, name that too instead of only blaming the chain's amplitudes.
        // Issue #987: only a breath under the hang bone moves the root against it; one at or above it is in the frame.
        const carry = breathCarrier(inp.rig, inp.motion, p.name, geometryPath, frames, { art, box: p, stage: inp.stage, shown, toward: rises ? 'up' : 'down', root: t.root, tip: t.tip, hang, toCarrier });
        if (carry !== null) rows[rows.length - 1] = { ...rows[rows.length - 1], carried_by: carry.bone, breath_rig_px: round3(carry.breath), root_without_breath_rig_px: round3(carry.root), tip_without_breath_rig_px: round3(carry.tip) };
        const offChain = carry === null && round3(t.tip) > 0 ? offChainClause(inp.rig, inp.motion, p.name) : null;
        const misplaced = rises || carry !== null || offChain !== null ? null : chainRootsBelowArtClause(inp.rig, inp.motion, p, inp.stage, idleGeo?.setupBones);
        const hangName = hang === null ? 'the bone the part hangs from' : `\`${hang}\`, the bone the part hangs from`;
        const held = carry === null ? '' : `the root travels with the breath (${round3(t.root)} px of ${round3(carry.breath)} px): it is carried by \`${carry.bone}\`, which moves it more than the tip; with \`${carry.keyed}\`'s translate held still the root travels ${round3(carry.root)} rig px and the tip ${round3(carry.tip)}`;
        const heldRatio = carry === null ? '' : `ratio ${carry.root > 0 ? round3(carry.tip / carry.root) : 'undefined: the root moves only with it'}`;
        const chainRemedy = carry === null || carry.link ? '' : breathingSegmentRemedy(inp.rig, inp.motion, p.name, carry.bone, carry.keyed, hangName);
        const why =
          carry === null
            ? `${t.root === 0 && t.tip === 0 && hang !== null ? `nothing in it moves against \`${hang}\`: it rides that bone whole; ` : ''}the chain's amplitudes do not grow toward the tip, or the mesh is not weighted to the chain${offChain === null ? '' : `; ${offChain}`}`
            : carry.link
              ? `${held}, which ${carry.passes ? `the bar passes (${heldRatio})` : `is still below the bar (${heldRatio}, < ${TIP_RATIO_FLOOR})`} — \`${carry.bone}\` is a link of the chain the part hangs on, so its segment stays: key \`${carry.keyed}\`'s translate on ${hangName} or a bone above it, where this reading takes it out, not under it${carry.passes ? '' : ", and grow the chain's amplitudes toward the tip"}`
              : carry.passes
                ? `${held}, which the bar passes (${heldRatio}) — bind the root to ${hangName}, not to \`${carry.bone}\``
                : `${held}, which is still below the bar (${heldRatio}, < ${TIP_RATIO_FLOOR}) — drop the segment on \`${carry.bone}\` from \`meshes.${p.name}.segments\` (or bind the root to ${hangName}, not to \`${carry.bone}\`) and grow the chain's amplitudes toward the tip`;
        problems.push({
          code: 'CHECK_TIP_OVER_ROOT',
          object: `part "${p.name}", box ${p.x},${p.y} ${p.w}x${p.h} rig px, posed by the idle's geometry${rises ? ', declared rises' : ''}`,
          detail: `${travels} (ratio ${ratio ?? (hang === null ? 'undefined: nothing moves' : `undefined: nothing moves against \`${hang}\``)}${inWorld}); a ratio >= ${TIP_RATIO_FLOOR} is required — ${misplaced ?? why}${chainRemedy}${stillRemedy}; re-check STRESS_OFF_CHAIN after every remedy`,
        });
      }
    }
    const declared = {
      ...(excepted.not_swinging.length === 0 ? {} : { declared_not_swinging: swing.filter((p) => excepted.not_swinging.includes(p.name)).map((p) => p.name) }),
      ...(excepted.rises.length === 0 ? {} : { declared_rises: swing.filter((p) => excepted.rises.includes(p.name)).map((p) => p.name) }),
      ...(excepted.rests.length === 0 ? {} : { declared_rests: swing.filter((p) => excepted.rests.includes(p.name)).map((p) => p.name) }),
    };
    const fwdNotSwinging = Object.fromEntries(swing.filter((p) => excepted.forwardedFrom?.not_swinging?.[p.name] !== undefined).map((p) => [p.name, excepted.forwardedFrom!.not_swinging![p.name]]));
    const fwdRises = Object.fromEntries(swing.filter((p) => excepted.forwardedFrom?.rises?.[p.name] !== undefined).map((p) => [p.name, excepted.forwardedFrom!.rises![p.name]]));
    const fwdRests = Object.fromEntries(swing.filter((p) => excepted.forwardedFrom?.rests?.[p.name] !== undefined).map((p) => [p.name, excepted.forwardedFrom!.rests![p.name]]));
    const forwardedMap = {
      ...(Object.keys(fwdNotSwinging).length === 0 ? {} : { not_swinging: fwdNotSwinging }),
      ...(Object.keys(fwdRises).length === 0 ? {} : { rises: fwdRises }),
      ...(Object.keys(fwdRests).length === 0 ? {} : { rests: fwdRests }),
    };
    const forwardedBlock = Object.keys(forwardedMap).length === 0 ? {} : { forwarded_from_build: forwardedMap };
    const figures = { ...declared, ...forwardedBlock, instrument: TIP_INSTRUMENT, parts: rows, ratio_floor: TIP_RATIO_FLOOR,
      ...(excepted.rests.length === 0 ? {} : { rest_ratio_ceiling: TIP_REST_RATIO_CEILING }) };
    if (measured === 0) {
      const reasons = rows.map((r) => {
        const travel = r.travel_floor_rig_px === undefined ? '' : `; root ${String(r.root_rig_px)} rig px, tip ${String(r.tip_rig_px)} rig px, floor ${String(r.travel_floor_rig_px)} rig px; measured driver ${String(r.measured_driver)}`;
        return `${String(r.part)}: ${String(r.unmeasured)}${travel}`;
      });
      const skipCode = rows.length > 0 && rows.every((r) => r.unmeasured_reason === 'below_travel_floor') ? 'below-travel-floor' : 'no-reading';
      return { ...skipped(`none of ${quoteParts(swing)} could be measured: ${reasons.join('; ')}`, skipCode),
        ...figures };
    }
    return { status: failed ? 'FAIL' : 'PASS', ...figures };
  }

  /**
   * When a failing weighted mesh rides a chain (`chainsCarrying`) and also carries positive weight on a bone off that
   * chain (neither a link nor under one, as {@link stressPlan} reads it), name the off-chain bones and their vertex
   * counts so `CHECK_TIP_OVER_ROOT` does not only blame the chain's amplitudes (issue #351).
   */
  function offChainClause(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string): string | null {
    const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
    const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
    const skins = isRecord(rig.skins) ? rig.skins : {};
    const skin = isRecord(skins.default) ? skins.default : {};
    const onSlot = skin[part];
    const atts: unknown[] = isRecord(onSlot) ? (isRecord(onSlot[part]) ? [onSlot[part]] : Object.values(onSlot)) : [];
    const weighted = atts.filter((a): a is Record<string, unknown> & { weights: unknown[] } => isRecord(a) && Array.isArray(a.weights));
    if (weighted.length === 0) return null;
    const { found } = chainsCarrying(rig, motion, part);
    if (found.length === 0) return null;
    const links = new Set(found.flat());
    const onChain = (b: string): boolean => {
      const seen = new Set<string>();
      for (let x: string | null = b; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
        if (links.has(x)) return true;
        seen.add(x);
      }
      return false;
    };
    const off = new Map<string, { vertices: number; largest: number }>();
    let of = 0;
    for (const a of weighted) {
      for (const v of a.weights) {
        of++;
        const ws = (Array.isArray(v) ? v : []).filter(isRecord).filter((w) => typeof w.bone === 'string' && typeof w.weight === 'number') as Array<{ bone: string; weight: number }>;
        for (const w of ws) {
          if (onChain(w.bone) || w.weight <= 0) continue;
          const e = off.get(w.bone) ?? { vertices: 0, largest: 0 };
          e.vertices++;
          e.largest = Math.max(e.largest, w.weight);
          off.set(w.bone, e);
        }
      }
    }
    if (off.size === 0) return null;
    const list = [...off].map(([bone, e]) => `"${bone}" (${e.vertices} of ${of} vertices, largest weight ${round3(e.largest)})`).join(', ');
    const drop = off.size === 1 ? `"${[...off.keys()][0]}"` : 'each of those bones';
    return `it is weighted off the chain to ${list} — drop the segment on ${drop} in \`meshes.${part}.segments\`, or grow the chain's amplitudes toward the tip`;
  }

  /** #752: a failing hanging part whose carrying pivots all sit below its art needs their placement named, not larger angles. */
  function chainRootsBelowArtClause(
    rig: Record<string, unknown>, motion: Record<string, unknown>, part: Pick<PartRecord, 'name' | 'y' | 'h'>,
    stage: StageBox, setupBones: unknown,
  ): string | null {
    const { found } = chainsCarrying(rig, motion, part.name);
    if (found.length === 0 || !Array.isArray(setupBones)) return null;
    const origins = new Map(setupBones.filter(isRecord).filter((b) => typeof b.name === 'string' && typeof b.worldX === 'number' && typeof b.worldY === 'number').map((b) => [String(b.name), { x: b.worldX as number, y: b.worldY as number }]));
    const roots = found.map((chain) => {
      const at = origins.get(chain[0]);
      return at === undefined ? null : { chain, x: at.x - stage.x, y: cropToSpineY(at.y - stage.y, stage.height) };
    });
    if (roots.some((r) => r === null || !Number.isFinite(r.x) || !Number.isFinite(r.y) || r.y <= part.y + part.h)) return null;
    const placed = roots.filter((r): r is NonNullable<typeof r> => r !== null);
    const list = placed.map((r) => `${r.chain.join(' > ')} at crop [${round3(r.x)}, ${round3(r.y)}]`).join('; ');
    return `the carrying chains' roots are below the art: ${list}; the part's crop y range is ${part.y}..${part.y + part.h} — re-place these chains' \`bones\` \`points\` / \`tip\` across this art, rooting them in its upper half (y ${part.y}..${part.y + part.h / 2}) and ending in its lower half (y ${part.y + part.h / 2}..${part.y + part.h}); \`propose\` on these assembled parts drafts those positions; increasing amplitudes leaves the root positions unchanged`;
  }

  /**
   * The bone a failing part's root travels with, when that is the breath's (issues #262, #351). The breath is every idle
   * track that translates a bone ({@link BREATH_PROPS}), each read on its own: `K` the bone it keys. Its motion is
   * `K`'s world origin less where `K`'s parent carries `K`'s setup position, frame by frame — what the translate keys
   * add — and the breath's travel is that, less its frame-0 value, at its largest. The part (one weighted mesh; a
   * region is carried whole and cannot stretch) is posed again with that motion taken out of every vertex in
   * proportion to its weight on `K` and the bones under it, and its halves measured as {@link halfTravels} measures
   * them. The root travels with the breath when the breath adds more to the root's travel than to the tip's and the tip
   * moves above 0 at the line's precision (round3); `passes` records whether, held still, the halves pass the bar
   * (tip >= {@link TIP_RATIO_FLOOR} x root). The carrier named is the bone the part is bound to ({@link boundBones}) at
   * or under `K` that no other such bone is above. Null otherwise.
   *
   * Issue #987: the halves are read in the frame of the bone the part hangs from (`m.hang`), so only a breath keyed
   * strictly under that bone is read, and the held pose goes through the same frame (`m.toCarrier`). Before #987 a
   * sleeve whose chain rides `chest` was named carried by the chain's own first link, and the advice told the author to
   * drop that link's segment; the breath on `chest` is now in the frame and carries nothing. `link` says the carrier
   * named is a link of a chain `CHAIN_LAG` reads, whose segment the advice must not tell the author to drop.
   */
  function breathCarrier(
    rig: Record<string, unknown>,
    motion: Record<string, unknown>,
    part: string,
    geometryPath: string,
    frames: number,
    m: {
      art: ArtMask;
      box: { x: number; y: number; w: number; h: number };
      stage: StageBox;
      shown: ReadonlyArray<PosedAttachment | null>;
      toward: 'down' | 'up';
      root: number;
      tip: number;
      hang: string | null;
      toCarrier: (i: number, posed: readonly number[]) => number[];
    },
  ): { bone: string; keyed: string; breath: number; root: number; tip: number; passes: boolean; link: boolean } | null {
    const anims = isRecord(motion.animations) ? motion.animations : {};
    const idle = isRecord(anims.idle) ? anims.idle : {};
    const keyed = [...new Set((Array.isArray(idle.tracks) ? idle.tracks : []).filter(isRecord).filter((t) => typeof t.bone === 'string' && typeof t.property === 'string' && BREATH_PROPS.includes(t.property)).map((t) => String(t.bone)))];
    if (keyed.length === 0) return null;
    const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
    const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
    const setupAt = new Map(bones.map((b) => [String(b.name), [typeof b.x === 'number' ? b.x : 0, typeof b.y === 'number' ? b.y : 0] as const]));
    const atOrUnder = (b: string, anc: string): boolean => {
      const seen = new Set<string>();
      for (let x: string | null = b; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
        if (x === anc) return true;
        seen.add(x);
      }
      return false;
    };
    // The one weighted mesh the part draws, its weights in the order of the geometry's vertices.
    const skins = isRecord(rig.skins) ? rig.skins : {};
    const skin = isRecord(skins.default) ? skins.default : {};
    const onSlot = skin[part];
    const atts = isRecord(onSlot) ? (isRecord(onSlot[part]) ? [onSlot[part]] : Object.values(onSlot)) : [];
    const first = m.shown[0];
    if (atts.length !== 1 || first === null || first === undefined) return null;
    const att = atts[0];
    if (!isRecord(att) || !Array.isArray(att.weights) || att.weights.length * 2 !== first.rest.length) return null;
    const weights = att.weights.map((v) => (Array.isArray(v) ? v.filter(isRecord).filter((w) => typeof w.bone === 'string' && typeof w.weight === 'number') : []));
    const geo = readGeometry(geometryPath, frames);
    if (geo === null) return null;
    const world = (bs: unknown, name: string): BoneWorld | null => {
      const b = Array.isArray(bs) ? bs.filter(isRecord).find((x) => x.name === name) : undefined;
      if (b === undefined) return null;
      const f = [b.a, b.b, b.c, b.d, b.worldX, b.worldY];
      if (!f.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
      return { a: b.a as number, b: b.b as number, c: b.c as number, d: b.d as number, worldX: b.worldX as number, worldY: b.worldY as number };
    };
    const bound = [...boundBones(rig, part)];
    const links = new Set(chainFigures(rig, motion).chains.filter((c) => c.length >= 2).flatMap((c) => c.map((l) => l.bone)));
    for (const k of keyed) {
      // Issue #987: a breath at or above the hang bone is in the frame the halves are read in, so it carries nothing.
      if (m.hang !== null && (k === m.hang || !atOrUnder(k, m.hang))) continue;
      const under = bound.filter((b) => atOrUnder(b, k));
      const carrier = under.find((b) => !under.some((o) => o !== b && atOrUnder(b, o)));
      if (carrier === undefined) continue;
      // What the translate keys add to K's world origin, frame by frame, less frame 0's.
      const [lx, ly] = setupAt.get(k) ?? [0, 0];
      const pk = parent.get(k) ?? null;
      const added: Array<[number, number] | null> = geo.frameBones.map((bs) => {
        const w = world(bs, k);
        if (w === null) return null;
        const pw = pk === null ? { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 } : world(bs, pk);
        if (pw === null) return null;
        return [w.worldX - (pw.a * lx + pw.b * ly + pw.worldX), w.worldY - (pw.c * lx + pw.d * ly + pw.worldY)];
      });
      const a0 = added[0];
      if (a0 === null || added.some((d) => d === null)) continue;
      const delta = (added as Array<[number, number]>).map(([x, y]) => [x - a0[0], y - a0[1]] as const);
      const breath = Math.max(...delta.map(([x, y]) => edgeLength(x, y)));
      if (!(breath > 0)) continue;
      const share = weights.map((v) => v.filter((w) => atOrUnder(String(w.bone), k)).reduce((s, w) => s + (w.weight as number), 0));
      const held = m.shown.map((f, i) => (f === null ? null : { rest: f.rest, triangles: f.triangles, posed: m.toCarrier(i, f.posed.map((v, j) => v - share[j >> 1] * delta[i][j & 1])) }));
      const t = halfTravels(m.art, m.box, m.stage, held, m.toward);
      if (t.root === null || t.tip === null) continue;
      if (!(m.root - t.root > Math.max(0, m.tip - t.tip)) || round3(t.tip) === 0) continue;
      return { bone: carrier, keyed: k, breath, root: t.root, tip: t.tip, passes: t.tip >= TIP_RATIO_FLOOR * t.root, link: links.has(carrier) };
    }
    return null;
  }

  /** Issue #1358: options for a breathing mesh carrier below one keyed chain link, without guessing a binding. */
  function breathingSegmentRemedy(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string, carrier: string, keyed: string, hangName: string): string {
    const { found, bound } = chainsCarrying(rig, motion, part);
    if (found.length !== 1) return '';
    const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
    const parent = new Map(bones.filter(b => typeof b.name === 'string').map(b => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
    const under = (bone: string, ancestor: string): boolean => {
      const seen = new Set<string>();
      for (let at: string | null = bone; at !== null && !seen.has(at); at = parent.get(at) ?? null) {
        if (at === ancestor) return true;
        seen.add(at);
      }
      return false;
    };
    const chain = found[0];
    const at = chain.findLastIndex(link => under(carrier, link));
    if (at < 0) return '';
    const next = chain[at + 1];
    const after = chain[at + 2];
    // Name only an existing bound carrier under the immediate next link, never an inferred control-twin mapping.
    const targets = next === undefined ? [] : [...bound].filter(bone => bone !== carrier && under(bone, next) && (after === undefined || !under(bone, after)));
    const rebind = targets.length === 1
      ? `try rebinding the lower segment on \`${carrier}\` to its existing carrier \`${targets[0]}\` under the next keyed link \`${next}\`, or `
      : '';
    return `; this breathing carrier is inside the keyed chain: binding it to ${hangName} can fail STRESS_OFF_CHAIN while passing TIP_OVER_ROOT; ${rebind}try moving \`${keyed}\`'s translate to ${hangName} or an ancestor; these options must be measured on this rig`;
  }

  /**
   * Which way the chain carrying a part runs at its tip (issues #231, #322), for
   * a part the scene declares `rises`: the bones its attachments are bound to in
   * the default skin (a mesh's weights, or its slot's bone); the leaves among
   * them — those with no other of them below — walked up the bone tree to the
   * first link of a chain `CHAIN_LAG` reads ({@link chainFigures}: two or more
   * rotate-keyed links, each under the one before at one period). Each chain so
   * found is read at its **last link** ({@link chainToward}), the end
   * `TIP_OVER_ROOT`'s tip half is the art of: from the link's setup-pose origin
   * along its `length` in rig.json on its world x axis — the extent the rig
   * stage turns a link to (issue #73) — or, a last link with no length, from the
   * link before's origin to its own, the last extent the skeleton states. Until
   * #322 it was the first link's origin to the last's, which reads a chain that
   * hangs and then rises — a folded arm — as down, and on a two-link chain read
   * the first link only. `{ none }`, the reason, when no leaf is under a chain,
   * when a last link runs as far across as along, or when the part's chains run
   * different ways.
   */
  function chainDirection(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string, origins: ReadonlyMap<string, SetupBone>): { toward: Toward; chains: string[] } | { none: string } {
    const { found, bound } = chainsCarrying(rig, motion, part);
    const boundText = [...bound].map((b) => `"${b}"`).join(', ') || 'no bone';
    if (found.length === 0) return { none: `it rides no chain: none of the bones it is bound to (${boundText}) is under a chain of rotate-keyed links` };
    const lengths = new Map<string, number>();
    for (const b of (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord)) if (typeof b.name === 'string' && typeof b.length === 'number' && b.length > 0) lengths.set(b.name, b.length);
    const read = found.map((c) => {
      const last = c[c.length - 1];
      const before = c[c.length - 2];
      const label = c.join(' > ');
      const z = origins.get(last);
      const len = lengths.get(last);
      if (z === undefined) return { label, toward: null, text: `${label}: no setup-pose origin for ${last} in the idle's geometry` };
      let dx: number;
      let dy: number;
      let how: string;
      if (len !== undefined) {
        if (z.a === undefined || z.c === undefined) return { label, toward: null, text: `${label}: no setup-pose axis (a, c) for its last link ${last} in the idle's geometry` };
        dx = len * z.a;
        dy = len * z.c;
        how = `its last link ${last}, from its origin along its length ${len},`;
      } else {
        const a = origins.get(before);
        if (a === undefined) return { label, toward: null, text: `${label}: no setup-pose origin for ${before} in the idle's geometry` };
        dx = z.x - a.x;
        dy = z.y - a.y;
        how = `its last link ${last}, which has no length, from ${before}'s origin to its own,`;
      }
      const toward = chainToward(dx, dy);
      return { label, toward, text: `${label}: ${how} ${toward === null ? 'runs as far across as along' : `runs ${toward}`} (${round3(dx)}, ${round3(dy)} world px)` };
    });
    const ways = [...new Set(read.map((r) => r.toward))];
    if (ways.length !== 1 || ways[0] === null) return { none: `its chains do not run one way at the tip: ${read.map((r) => r.text).join('; ')}` };
    return { toward: ways[0], chains: read.map((r) => r.text) };
  }

  function headBoneOf(inp: Pick<FullInputs, 'rig' | 'parts'>): HeadBone {
    const face = partsTagged(inp.parts, FACE_TAGS);
    if (face.length === 0) return { none: `no part comes from a See-through ${tagWords(FACE_TAGS)} layer` };
    const slotBone = new Map((Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord).map((sl) => [String(sl.name), typeof sl.bone === 'string' ? sl.bone : null]));
    const bones = [...new Set(face.map((p) => slotBone.get(p.name) ?? null))];
    if (bones.length === 1 && bones[0] !== null) return { bone: bones[0] };
    return { none: `the face parts ride ${face.map((p) => `"${p.name}" on ${JSON.stringify(slotBone.get(p.name) ?? null)}`).join(', ')}; the head frame is one bone's, so they must share a slot bone` };
  }

  /**
   * (7) Nothing moves that should hold still (issue #123), read off the idle's
   * posed geometry. The face half asks whether the face and the parts drawn
   * over it that the head carries keep their place relative to the head bone —
   * the bone the face's slot rides — over the idle; the feet half whether the
   * feet keep theirs on the screen (they ride the root, which the idle does not
   * key, so the screen is their own frame).
   *
   * The face's still set, derived from the rig and the motion, never from a
   * list: the `face` slots, and every slot drawn after the first of them whose
   * art overlaps a face part's art at the setup pose, whose every attachment the
   * head bone alone carries ({@link ridesOnly}), and which the idle does not key
   * by slot ({@link idleDrivenSlots}, reported as `driven_slots`). The features
   * the blink and the brows move ride bones of their own, so they are not in it.
   * The feet's still set is the `footwear` slots.
   *
   * Each still slot's art is carried through its posed attachment back into the
   * reference frame on every idle frame and compared with its setup position
   * ({@link stillReading}); the figure is the largest displacement, with the RMS
   * beside it, and the bar is the arithmetic's own tolerance
   * ({@link stillTolerance}) — nothing may move. How far another slot's art
   * swings into the region (`face` on top at the setup pose, clear of where the
   * features go; `footwear` on top) is reported per slot, `crossing`, with no
   * bar ({@link crossingOf}). No render grid enters either half.
   */
  function stillLine(
    inp: FullInputs,
    idle: FrameSet,
    geo: IdleGeometry | null,
    geometryPath: string,
    problems: Problem[],
    notPlanted: readonly string[] = [],
    skipped: ReadingSkip<'STILL_REGIONS_DARK'> = skip,
    forwardedNotPlanted?: Readonly<Record<string, string>>,
  ): JudgementLine {
    const slotParts = checkSlotParts(inp.rig, inp.parts.parts.map(p => p.name), inp.parts.alternates?.map(set => set.name) ?? []);
    const face = partsTagged(inp.parts, FACE_TAGS);
    const { all: allFeet, held: feet, declared } = plantedFeet(inp.parts, notPlanted);
    const eligible = face.length > 0 || feet.length > 0;
    if (face.length === 0 && allFeet.length === 0) return skipped(`no part comes from a See-through ${tagWords([...FACE_TAGS, ...FEET_TAGS])} layer, so there is no still region to read`, 'no-eligible-region');
    if (geo === null) return skipped(`${GEOMETRY_FILE} does not exist; \`rigc render --geometry\` (rig-c ${RIGC_GEOMETRY_VERSION} or later) writes it, and the still regions are read off it`, eligible ? 'no-reading' : 'no-eligible-region');
    const H = inp.parts.rig_size[1];
    const W = inp.parts.rig_size[0];
    const poses = attachmentPoses(geometryPath, idle.written);
    const top = topmostIndex(inp.parts, (i) => readPng(join(dirname(inp.partsDir), partImageReference(inp.parts.parts[i]).path)));
    const index = new Map(inp.parts.parts.map((p, i) => [p.name, i]));
    const record = new Map(inp.parts.parts.map((p) => [p.name, p]));
    const slots = (Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord).map((sl) => ({ name: String(sl.name), bone: typeof sl.bone === 'string' ? sl.bone : undefined }));
    const slotBone = new Map(slots.map((sl) => [sl.name, sl.bone]));
    const arts = new Map<string, ArtMask>();
    const artOf = (name: string): ArtMask => {
      let a = arts.get(name);
      if (a === undefined) {
        const p = record.get(name) as PartRecord;
        a = placedArt(p.x, p.y, readPng(join(dirname(inp.partsDir), partImageReference(p).path)));
        arts.set(name, a);
      }
      return a;
    };
    const shownOf = (slot: string): Array<PosedTriangles | null> => poses.map((f) => f.get(slot) ?? null);
    const frameIndex = (k: number | null): number | null => (k === null ? null : idle.frames[k].index);

    /** The still set measured in one frame, and every later slot's crossing into `region`. */
    const half = (still: readonly string[], firstSlot: number, maps: readonly FrameMap[], entryMax: number, coordFloor: number, region: RigRegion): StillHalf => {
      const rows: Array<Record<string, unknown>> = [];
      const over: StillHalf['over'] = [];
      let worst: { slot: string; max: number; frame: number | null } | null = null;
      let sumSq = 0;
      let weight = 0;
      let coordMax = coordFloor;
      const readings = still.map((slot) => ({ slot, r: stillReading(artOf(slot), inp.stage, shownOf(slot), maps) }));
      for (const { r } of readings) coordMax = Math.max(coordMax, r.coordMax);
      const tolerance = stillTolerance(coordMax, entryMax);
      for (const { slot, r } of readings) {
        if (r.max === null) {
          rows.push({ ...checkSlotRow('STILL_REGIONS_DARK.*.still_slots', false, slot, slotParts), slot, unmeasured: 'no idle frame shows it' });
          continue;
        }
        sumSq += r.sumSq;
        weight += r.weight;
        rows.push({ ...checkSlotRow('STILL_REGIONS_DARK.*.still_slots', r.max > tolerance, slot, slotParts), slot, max_rig_px: sig4(r.max), rms_rig_px: sig4(r.weight > 0 ? Math.sqrt(r.sumSq / r.weight) : 0) });
        if (worst === null || r.max > worst.max) worst = { slot, max: r.max, frame: frameIndex(r.frame) };
        if (r.max > tolerance) over.push({ slot, max: r.max, frame: frameIndex(r.frame) as number });
      }
      const crossing: Array<Record<string, unknown>> = [];
      for (const sl of slots.slice(firstSlot + 1)) {
        if (still.includes(sl.name) || !record.has(sl.name)) continue;
        const c = crossingOf(artOf(sl.name), inp.stage, shownOf(sl.name), maps, region);
        // Art that only touches the region within the arithmetic's tolerance has not entered it.
        if (c !== null && c.depth > tolerance) crossing.push({ ...checkSlotRow('STILL_REGIONS_DARK.*.crossing', true, sl.name, slotParts), slot: sl.name, depth_rig_px: round3(c.depth), area_rig_px2: round3(c.area), frame: frameIndex(c.frame) });
      }
      const rms = weight > 0 ? Math.sqrt(sumSq / weight) : 0;
      return {
        figures: {
          instrument: STILL_INSTRUMENT,
          still_slots: rows,
          max_rig_px: worst === null ? null : sig4(worst.max),
          // Where the largest displacement is, only when it is a motion: below the tolerance it is rounding, and its place is noise.
          at: worst === null || worst.max <= tolerance ? null : { slot: worst.slot, frame: worst.frame },
          rms_rig_px: sig4(rms),
          tolerance_rig_px: sig4(tolerance),
          crossing,
        },
        over,
        rms,
        tolerance,
      };
    };
    const regionOf = (idx: ReadonlySet<number>, exclude: readonly WorldBox[]): RigRegion => {
      const data = new Uint8Array(W * H);
      for (let v = 0; v < H; v++) {
        for (let u = 0; u < W; u++) {
          if (!idx.has(top[v * W + u])) continue;
          const x0 = inp.stage.x + u;
          const y1 = inp.stage.y + cropToSpineY(v, H);
          if (exclude.some((e) => x0 + 1 > e.x0 && x0 < e.x1 && y1 > e.y0 && y1 - 1 < e.y1)) continue;
          data[v * W + u] = 1;
        }
      }
      return { width: W, height: H, data };
    };
    const firstOf = (names: readonly string[]): number => Math.min(...names.map((n) => slots.findIndex((sl) => sl.name === n)).filter((i) => i >= 0));

    type FaceHalfResult =
      | { kind: 'measured'; block: Record<string, unknown> }
      | { kind: 'all-driven'; reason: string; block: Record<string, unknown> }
      | { kind: 'unmeasured'; reason: string };

    const faceHalf = (): FaceHalfResult => {
      if (face.length === 0) return { kind: 'unmeasured', reason: `no part comes from a See-through ${tagWords(FACE_TAGS)} layer` };
      const head = headBoneOf(inp);
      if (!('bone' in head)) return { kind: 'unmeasured', reason: `no head bone to measure it in: ${head.none}` };
      const track = boneTrackOf(geo, geometryPath, idle, head.bone);
      if (typeof track === 'string') return { kind: 'unmeasured', reason: track };
      const maps: FrameMap[] = [];
      for (const f of track.frames) {
        const m = setupToFrame(track.setup, f);
        if (m === null) return { kind: 'unmeasured', reason: `the head bone "${head.bone}" has a singular setup transform, so there is no head frame to carry the face into` };
        maps.push(m);
      }
      const entries = [track.setup, ...track.frames];
      const entryMax = Math.max(...entries.map((b) => Math.max(Math.abs(b.a), Math.abs(b.b), Math.abs(b.c), Math.abs(b.d))));
      const coordFloor = Math.max(...entries.map((b) => Math.max(Math.abs(b.worldX), Math.abs(b.worldY))));
      // The features are left out of the region where they go in the head's frame, not only where they sit at rest.
      const features = partsTagged(inp.parts, FACE_FEATURE_TAGS);
      const swept: WorldBox[] = [];
      for (const p of features) {
        const ft = boneTrackOf(geo, geometryPath, idle, slotBone.get(p.name) ?? '');
        if (typeof ft === 'string') return { kind: 'unmeasured', reason: `no track for feature "${p.name}"'s bone: ${ft}` };
        const sb = sweptBox(partWorldBox(p, H, inp.stage), ft, track);
        if (sb === null) return { kind: 'unmeasured', reason: `feature "${p.name}"'s bone or the head bone "${head.bone}" has a singular transform on a frame, so where the feature goes in the head's frame is not known` };
        swept.push(sb);
      }
      const faceNames = face.map((p) => p.name);
      const first = firstOf(faceNames);
      const faceArt = faceNames.map(artOf);
      const overFace = (name: string): boolean => {
        const a = artOf(name);
        return faceArt.some((f) => {
          for (let y = Math.max(a.y, f.y); y < Math.min(a.y + a.height, f.y + f.height); y++) {
            for (let x = Math.max(a.x, f.x); x < Math.min(a.x + a.width, f.x + f.width); x++) if (a.data[(y - a.y) * a.width + x - a.x] === 1 && f.data[(y - f.y) * f.width + x - f.x] === 1) return true;
          }
          return false;
        });
      };
      const directDriven = idleDrivenSlots(inp.motion);
      const sliderDriven = idleSliderDrivenSlots(inp.rig, inp.motion);
      const candidates = [...faceNames];
      for (const sl of slots.slice(first + 1)) {
        if (candidates.includes(sl.name) || !record.has(sl.name) || !ridesOnly(inp.rig, sl.name, sl.bone, head.bone) || !overFace(sl.name)) continue;
        candidates.push(sl.name);
      }
      const driven: string[] = [];
      const still: string[] = [];
      const sliderDrivenRecord: Record<string, string[]> = {};
      for (const name of candidates) {
        const dials = sliderDriven.get(name);
        if (directDriven.has(name) || dials !== undefined) {
          driven.push(name);
          if (dials !== undefined) sliderDrivenRecord[name] = dials;
        } else {
          still.push(name);
        }
      }
      const sliderBlock = Object.keys(sliderDrivenRecord).length === 0 ? {} : { slider_driven_slots: sliderDrivenRecord };
      const h = half(still, first, maps, entryMax, coordFloor, regionOf(new Set(face.map((p) => index.get(p.name) as number)), swept));
      if (still.length === 0) {
        const drivenDesc = driven.map((slot) => {
          const dials = sliderDrivenRecord[slot];
          return dials !== undefined
            ? `"${slot}" (slider dial ${dials.map((d) => `"${d}"`).join(', ')})`
            : `"${slot}" (idle slot track)`;
        }).join(', ');
        const reason = `every face still-set slot is driven on the idle: ${drivenDesc}`;
        return {
          kind: 'all-driven',
          reason,
          block: { parts: faceNames, head_bone: head.bone, unmeasured: reason, driven_slots: driven, ...sliderBlock, crossing: h.figures.crossing },
        };
      }
      for (const o of h.over) {
        problems.push({
          code: 'CHECK_STILL_REGIONS_DARK',
          object: `slot "${o.slot}" of the face's still set (${still.map((n) => `"${n}"`).join(', ')}), in the frame of its head bone "${head.bone}"`,
          detail: `its art moves ${sig4(o.max)} rig px relative to that bone at idle frame ${o.frame} (RMS over the still set ${sig4(h.rms)}); at most ${sig4(h.tolerance)} rig px is required — the arithmetic's own rounding, so nothing may move — a mesh over the face weighted to a bone the head does not carry, or the face mesh deformed by another bone`,
        });
      }
      return { kind: 'measured', block: { parts: faceNames, head_bone: head.bone, ...h.figures, driven_slots: driven, ...sliderBlock } };
    };

    const feetHalf = (): Record<string, unknown> | string => {
      if (allFeet.length === 0) return `no part comes from a See-through ${tagWords(FEET_TAGS)} layer`;
      if (feet.length === 0) return noneHeldText(declared, forwardedNotPlanted);
      const names = feet.map((p) => p.name);
      const h = half(names, firstOf(names), poses.map(() => null), 1, 0, regionOf(new Set(feet.map((p) => index.get(p.name) as number)), []));
      for (const o of h.over) {
        problems.push({
          code: 'CHECK_STILL_REGIONS_DARK',
          object: `slot "${o.slot}" of the feet (${names.map((n) => `"${n}"`).join(', ')}), in screen space`,
          detail: `its art moves ${sig4(o.max)} rig px at idle frame ${o.frame} (RMS over the feet ${sig4(h.rms)}); at most ${sig4(h.tolerance)} rig px is required — the arithmetic's own rounding — something that should hold still moves: a mesh weighted to a swinging bone, or a part that rides the wrong bone`,
        });
      }
      return { parts: names, ...h.figures };
    };

    const f = faceHalf();
    const t = feetHalf();
    const fwdFeetEntries = declared
      .filter((n) => forwardedNotPlanted?.[n] !== undefined)
      .map((n) => [n, forwardedNotPlanted![n]] as const);
    const fwdFeetBlock = fwdFeetEntries.length === 0 ? {} : { forwarded_from_build: { not_planted: Object.fromEntries(fwdFeetEntries) } };
    // Issue #231: a declaration is the feet half's first figure, measured or not.
    const said = declared.length === 0 ? {} : { declared_not_planted: declared, ...fwdFeetBlock };
    if (f.kind === 'unmeasured' && typeof t === 'string') {
      const got = skipped(`face: ${f.reason}; feet: ${t}`, eligible ? 'no-reading' : 'no-eligible-region');
      return Object.keys(fwdFeetBlock).length === 0 ? got : { ...got, feet: { ...said, unmeasured: t } };
    }
    if (f.kind === 'all-driven' && typeof t === 'string') {
      return {
        ...skipped(`face: ${f.reason}; feet: ${t}`, 'no-eligible-region'),
        face: f.block,
        feet: { ...said, unmeasured: t },
      };
    }
    const failed = problems.some((q) => q.code === 'CHECK_STILL_REGIONS_DARK');
    return {
      status: failed ? 'FAIL' : 'PASS',
      face: f.kind === 'unmeasured' ? { unmeasured: f.reason } : f.block,
      feet: typeof t === 'string' ? { ...said, unmeasured: t } : { ...said, ...t },
    };
  }

  /**
   * (3) Down every chain the phase lags and the amplitude does not shrink, read off motion.json's rotate tracks.
   *
   * Issue #245: a chain that carries a part the scene file declares `rests` ({@link chainsCarrying}) is held to the
   * opposite amplitude relation — non-increasing toward the tip, the tip moving no more than the root, as
   * `TIP_OVER_ROOT` holds the part. The lag is not relaxed: the declaration says how far the tip moves, not when.
   * The declared parts are the line's first figure (`declared_rests`), and the chains they hold, `resting_chains`,
   * follow it; a declared part no chain carries is named in neither. Without the field the line is the one written
   * before.
   */
  function chainLine(inp: Pick<CheckInputs, 'rig' | 'motion'>, problems: Problem[], declared: ChainRests = NO_CHAIN_RESTS): JudgementLine {
    const cf = chainFigures(inp.rig, inp.motion);
    const long = cf.chains.filter((c) => c.length >= 2);
    // Issue #245: each resting chain by its first link, with the declared parts that ride it, in the file's order.
    const resting = new Map<string, string[]>();
    for (const part of declared.rests) {
      for (const c of chainsCarrying(inp.rig, inp.motion, part).found) resting.set(c[0], [...(resting.get(c[0]) ?? []), part]);
    }
    const restingChains = long.filter((c) => resting.has(c[0].bone));
    const said = declared.rests.length === 0 ? {} : { declared_rests: [...declared.rests], resting_chains: restingChains.map((c) => c.map((l) => l.bone).join(' > ')) };
    if (cf.edges.length === 0 && long.length === 0) {
      return skip(`no idle "rotate" track sits under another at the same period${cf.unread.length > 0 ? ` (unread, not sampled sines: ${cf.unread.join(', ')})` : ''}, so there is no chain to lag`);
    }
    const violations: string[] = [];
    for (const e of cf.edges) {
      if (round3(e.step) < CHAIN_LAG_MIN_STEP) {
        const v = `"${e.child}" follows its keyed ancestor "${e.parent}" by ${fmt3(e.step)} cycle(s)`;
        violations.push(v);
        problems.push({ code: 'CHECK_CHAIN_LAG', object: `bone "${e.child}" under "${e.parent}"`, detail: chainStepDetail(e) });
      }
    }
    for (const c of long) {
      const rests = resting.get(c[0].bone);
      for (let i = 1; i < c.length; i++) {
        const a = round3(c[i - 1].reading.amp);
        const b = round3(c[i].reading.amp);
        if (rests !== undefined) {
          if (b > a) {
            violations.push(`"${c[i].bone}" swings ${fmt3(b)} over "${c[i - 1].bone}"'s ${fmt3(a)} in a chain declared resting`);
            problems.push({
              code: 'CHECK_CHAIN_LAG',
              object: `bone "${c[i].bone}" in the chain from "${c[0].bone}", which carries ${rests.map((n) => `"${n}"`).join(', ')}, declared rests by ${declared.path}`,
              detail: `amplitude ${fmt3(b)} above the link above's ${fmt3(a)}; non-increasing down the chain is required — the scene file's rests declares the tip at rest, so it moves no more than the root ("amps" shrink toward the tip)`,
            });
          }
          continue;
        }
        if (b < a) {
          violations.push(`"${c[i].bone}" swings ${fmt3(b)} under "${c[i - 1].bone}"'s ${fmt3(a)}`);
          problems.push({ code: 'CHECK_CHAIN_LAG', object: `bone "${c[i].bone}" in the chain from "${c[0].bone}"`, detail: `amplitude ${fmt3(b)} below the link above's ${fmt3(a)}; non-decreasing down the chain is required — "amps" grow toward the tip` });
        }
      }
    }
    const minStep = cf.edges.length === 0 ? null : round3(Math.min(...cf.edges.map((e) => e.step)));
    return {
      status: violations.length === 0 ? 'PASS' : 'FAIL',
      ...said,
      chains: long.map((c) => `${c.map((l) => l.bone).join(' > ')}: period ${round3(c[0].reading.period)}s, phase ${c.map((l) => fmt3(l.reading.phase)).join(' ')}, amp ${c.map((l) => fmt3(l.reading.amp)).join(' ')}`),
      lags: cf.edges.map((e) => `${e.parent} > ${e.child} ${e.step >= 0 ? '+' : ''}${fmt3(e.step)}`),
      min_step: minStep,
      step_floor: CHAIN_LAG_MIN_STEP,
      other_period: cf.otherPeriod.map((e) => `${e.parent} > ${e.child}`),
      unread: cf.unread,
      first_violation: violations[0] ?? null,
    };
  }

  /** (2) The setup pose with the blink tracks held at their closed value, against the setup pose, inside the eye box. */
  function blinkLine(
    inp: CheckInputs,
    eyes: readonly PartRecord[],
    shut: ReturnType<typeof blinkTracks>,
    open: FrameSet,
    closed: FrameSet,
    idle: FrameSet,
    H: number,
    problems: Problem[],
  ): JudgementLine {
    if (!sameViewport(open.viewport, closed.viewport)) return skip(`the closed-eye render's grid ${JSON.stringify(closed.viewport)} is not the setup still's ${JSON.stringify(open.viewport)}, so the two cannot be compared pixel for pixel`);
    const box = frameBox(eyes, H, inp.stage, open.viewport);
    if (box === null) return skip('the eye box falls outside the setup-pose frame');
    const b = blinkFigures(open.frames[0].image, closed.frames[0].image, open.background, box, BLINK_PATCH_LEVEL);
    // Separate closed runs on each eye target before intersecting targets.
    // An open interval between authored blinks must never count as closed.
    const byTarget = new Map<string, typeof shut>();
    for (const track of shut) {
      const key = JSON.stringify(track.target);
      const list = byTarget.get(key) ?? [];
      list.push(track);
      byTarget.set(key, list);
    }
    const targets = [...byTarget.values()];
    let windows = (targets[0] ?? []).map(t => ({ from: t.window[0], to: t.window[1] }));
    for (const target of targets.slice(1)) {
      windows = windows.flatMap(w => target.map(t => ({ from: Math.max(w.from, t.window[0]), to: Math.min(w.to, t.window[1]) })).filter(w => w.from <= w.to));
    }
    windows.sort((a, b) => a.from - b.from || a.to - b.to);
    const perBlink = windows.map(w => framesInside(w.from, w.to, idle.fps, idle.sampled));
    const frames = [...new Set(perBlink.flat())].sort((a, b) => a - b);
    if (b.holePx > BLINK_HOLE_BAR) {
      // A missing common interval must not suppress a measured hole refusal.
      (targets[0] ?? [null]).forEach((_, i) => problems.push({
        code: 'CHECK_BLINK_NO_HOLE',
        object: `the eye box ${boxLabel(box)} (${quoteParts(eyes)}) with the eyes shut${(targets[0]?.length ?? 0) > 1 ? ` at ${i === 0 ? 'blink.t' : `blink.more[${i - 1}]`}` : ''}`,
        detail: `${b.holePx} px show the background where the open eye had art; ${BLINK_HOLE_BAR} is required — the layer under the eye has no art there (See-through left it empty), so a closed eye opens a hole`,
      }));
    }
    return {
      status: b.holePx > BLINK_HOLE_BAR ? 'FAIL' : 'PASS',
      eye_parts: eyes.map((p) => p.name),
      closed: shut.map((s) => `${'bone' in s.target ? `bone ${s.target.bone}` : `group ${s.target.group}`} scaley ${s.closed} from ${s.window[0]}s to ${s.window[1]}s`),
      idle_frames_closed: frames,
      ...(windows.length > 1 ? { idle_frames_closed_per_blink: perBlink } : {}),
      box_px: b.px,
      hole_px: b.holePx,
      hole_bar: BLINK_HOLE_BAR,
      patch_max: b.patchMax,
      patch_px_over_40: b.patchOver,
    };
  }

  return {
    holesLine, altHolesLine, exceptionProblems, hangBone, resolveVisibleSwaySubject, chainRootsBelowArtClause,
    chainDirection, headBoneOf, stillLine, chainLine, breathLine, tipLine, blinkLine, measureVisibleSway,
  };
}
