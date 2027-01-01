import { join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { type Problem, refuseIfAny } from './errors.ts';
import { type PackLine, buildGateLines, packedBuildArgs, packedBuildLabel, parsePackLines, rigcFailed } from './check-gate.ts';
import { isRecord, readJson } from './check-motion-frames.ts';
import { checkRow, checkSlotParts, checkSlotRow } from './checkrow.ts';
import { IDLE_FPS } from './motion.ts';
import type { MeasureCharacter } from './check-composed-reports.ts';
import type { MotionBackgroundRow, MotionSeamLine, MotionSeamPair, MotionSeamWorldRow } from './check-motion.ts';
import type { PartsFile } from './parts.ts';

type MotionReaders = { FOLD_RENDER_MAX: typeof import('./check-motion.ts').FOLD_RENDER_MAX } &
  Pick<typeof import('./check-motion.ts'), 'enrichMotionSeamPoses' | 'motionRootDrawOrderReader' |
  'motionSeamLine' | 'readMotionRootSetup' | 'readMotionSeamBackground' | 'readMotionSeams'> &
  Pick<typeof import('./check-character.ts'), 'stripCharacterSlotPrefixForSeam'> &
  Pick<typeof import('./check.ts'), 'motionSeamSelection'>;

/** Read a character's scoped motion and restore the composed identities to its rows. */
export function bindComposedMotion({
  FOLD_RENDER_MAX, enrichMotionSeamPoses, motionRootDrawOrderReader, motionSeamLine, readMotionRootSetup,
  readMotionSeamBackground, readMotionSeams, stripCharacterSlotPrefixForSeam, motionSeamSelection,
}: MotionReaders) {
  return (
    c: Parameters<MeasureCharacter>[0],
    ctx: Parameters<MeasureCharacter>[1],
    charRig: Record<string, unknown>,
    charMotion: Record<string, unknown>,
    charAnimNames: string[],
    prefParts: PartsFile,
    charStripped: ReturnType<typeof import('./check-inputs.ts').withoutPhysics>,
    images: unknown,
    scratchDir: string,
  ) => {
    const { mode, rigc, measured, env, reqFile, seams, seamRequired } = ctx;
    let motionSeam: MotionSeamLine;
    let backgroundRows: MotionBackgroundRow[] = [];
    const motionRootProblems: Problem[] = [];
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
    return { motionSeam, backgroundRows, motionRootProblems };
  };
}
