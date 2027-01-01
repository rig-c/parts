import { assemblyChangeDetail, assemblyConfigChanges } from './assembly-reading.ts';
import { BUST_POINT_SHAPE_FIELDS, bustShapeClause, type BustSidecar, effectiveBustShape, planBustLandmarks, readBustSidecar, stageBustLandmarks, stageReplacements, type StagedBustLandmarks } from './bustlandmarks.ts';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { proposeNeck } from '../tools/neck-propose.ts';
import { type CharacterConfig, loadClothConfig, loadConfig, loadEarlyConfig } from './config.ts';
import { type ConfigWritePatch, onlyMissingAttachments } from './configwrite.ts';
import { configWriteLines, type ConfigWriteTarget, readConfigWriteTarget, separateConfigWriteTarget, stageConfigWrite, type StagedConfigWrite } from '../tools/configwrite.ts';
import { PartsError, type Problem } from './errors.ts';
import { proposeHeadBox } from './headbox.ts';
import { readLayers } from './layers.ts';
import { checkImageSize, choosePerson, loadKeypointsWithBytes, type RigJoints, toRigJoints } from './keypoints.ts';
import { basisLines, branchSqueezeLine, bustCleavage, checkProposal, compare, compareLines, DEFAULT_GRID_RULE, draftTurn, drawLandmarks, GRID_RULES, type GridRule, type BustDraft, type Proposal, type DraftLintFinding, lint, lintLine, type PartSet, PROPOSAL_CONFIG_SECTIONS, proposalAsConfig, proposeWithBasis, readBustLandmarks, readPartSet, serializeProposal, withTurn, WRIST_ON_PART_PX } from './propose.ts';
import { BASIS_FILE, basisFile, basisLine, coverageLines, legChainChoice, serializeBasis } from './diagnostics.ts';
import { relativeConfigPaths } from './meshdraft.ts';
import { chainsLeftBehind, clothConfigEdits, editPaths, plainCount, previousCount, writtenClothConfig } from './clothconfig.ts';
import { readPng, writePng } from './raster/png.ts';
import { realWhereItExists } from './runstamp.ts';
import { type CliArguments, parseCanvas } from './cli-arguments.ts';
import { EXIT_OK, EXIT_REFUSED, printRefusal, usage } from './cli-output.ts';

export function proposalCommands(parsing: CliArguments, randomUUID: () => string) {
  const { takesValued, notTaken, flags } = parsing;

  function printLint(P: PartSet, spec: { bones: CharacterConfig['bones']; meshes: CharacterConfig['meshes']; regions: CharacterConfig['regions']; motion: CharacterConfig['motion']; constraints?: CharacterConfig['constraints']; limbs?: CharacterConfig['limbs']; notes?: readonly string[] }, joints?: RigJoints, drafted: readonly DraftLintFinding[] = []): number {
    const res = lint(P, spec, joints, drafted);
    // Under --keypoints only: which rule set read the torso and the chains, and on what basis.
    if (res.basis !== undefined) for (const l of basisLines(res.basis)) console.log(l);
    for (const f of res.findings) console.log(lintLine(f));
    for (const m of res.unknownMeshes) console.log(`note: mesh ${JSON.stringify(m)} names no part in parts.json, so it was not linted`);
    for (const w of res.lockUnread) console.log(`note: off-lock not read: ${w}`);
    for (const w of res.squeezeUnread) console.log(`note: squeeze not read: ${w}`);
    for (const b of res.branchSqueezes) console.log(branchSqueezeLine(b));
    for (const b of res.missingTorsoBones) {
      console.log(
        res.basis?.torso.read === true
          ? `note: no single bone named ${JSON.stringify(b)}, so it was not linted against the torso joints`
          : `note: no single bone named ${JSON.stringify(b)}, so the hip was not linted against the chest${b === 'hip' ? ' or the figure height' : ''}`,
      );
    }
    console.log(`${res.findings.length} LINT line(s) over ${Object.keys(spec.meshes).length - res.unknownMeshes.length} mesh(es) and the hip`);
    // Issue #86: after every line above, which check read each bone, or why none did.
    for (const l of coverageLines(res.coverage, legChainChoice(P, spec, joints))) console.log(l);
    return res.findings.length;
  }

  const PROPOSE_WRITE_RECEIPT_FILE = 'propose-write-config.json';

  function proposalWriteReceiptProblem(path: string, action: string, error: unknown): PartsError {
    return new PartsError([{ code: 'PROPOSE_WRITE_CONFIG_RECEIPT', object: path, detail: `${action}: ${error instanceof Error ? error.message : String(error)}; check the output directory and permissions` }]);
  }

  function publishProposalWriteReceipt(path: string, keypointsPath: string, keypointsBytes: Buffer, configPath: string, configBytes: Buffer): void {
    const identity = (file: string, bytes: Buffer) => ({ file: basename(file), sha256: createHash('sha256').update(bytes).digest('hex') });
    const record = {
      spec: 'rig-parts-propose-write-config/1',
      operation: 'propose --write-config',
      keypoints: identity(keypointsPath, keypointsBytes),
      config: identity(configPath, configBytes),
    };
    const temporary = join(dirname(path), `.${PROPOSE_WRITE_RECEIPT_FILE}.${randomUUID()}.tmp`);
    let staged = false;
    try {
      writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
      staged = true;
      renameSync(temporary, path);
    } catch (error) {
      const failure = proposalWriteReceiptProblem(path, 'publishing the receipt failed', error);
      if (!staged && error instanceof Error && 'code' in error && error.code === 'EEXIST') throw failure;
      try { rmSync(temporary, { force: true }); }
      catch (cleanup) { throw new PartsError([...failure.problems, ...proposalWriteReceiptProblem(temporary, 'removing the staged receipt failed', cleanup).problems]); }
      throw failure;
    }
  }

  function cmdPropose(args: string[]): number {
    const flags = new Map<string, string>();
    let headBox = false;
    let noBackHair = false;
    let onlyMissing = false;
    for (let i = 0; i < args.length; i++) {
      const flag = args[i];
      if (flag === '--head-box') {
        headBox = true;
        continue;
      }
      if (flag === '--only-missing') {
        if (onlyMissing) return usage('--only-missing is given twice');
        onlyMissing = true;
        continue;
      }
      if (flag === '--no-back-hair') {
        if (noBackHair) return usage('--no-back-hair is given twice');
        noBackHair = true;
        continue;
      }
      if (!takesValued('propose', flag)) return usage(notTaken('propose', flag));
      const value = args[i + 1];
      if (value === undefined) return usage(`${flag} needs a value`);
      if (flags.has(flag)) return usage(`${flag} is given twice`);
      flags.set(flag, value);
      i++;
    }
    // Issue #671: --only-missing adds entries to an existing config for the parts it attaches by neither section; it
    // belongs to the ordinary proposal's --write-config alone.
    const fromConfigTakes = '(takes --parts, --source, --out, --from-config and optional --keypoints [--person] only)';
    const out = flags.get('--out');
    const writeArg = flags.get('--write-config');
    const kpPath = flags.get('--keypoints');
    const receiptPath = !headBox && out !== undefined && writeArg !== undefined ? join(out, PROPOSE_WRITE_RECEIPT_FILE) : undefined;
    let staged: StagedConfigWrite | null = null;
    // Issue #1382: the landmarks file's record, marked applied beside the config write that applies its pending shape.
    let sidecarStaged: StagedBustLandmarks | null = null;
    try {
      if (receiptPath !== undefined) {
        try {
          const physicalEntry = (path: string) => join(realWhereItExists(dirname(resolve(path))), basename(path));
          const reserved = physicalEntry(receiptPath);
          const existing = existsSync(receiptPath) ? realpathSync(receiptPath) : reserved;
          for (const flag of ['--write-config', '--keypoints', '--cloth', '--from', '--parts', '--source', '--compare', '--from-config', '--full', '--head', '--bust-landmarks']) {
            const path = flags.get(flag);
            if (path !== undefined && (physicalEntry(path) === reserved || (existsSync(path) && realpathSync(path) === existing))) {
              throw new Error(`${flag} names the reserved receipt path; choose another file`);
            }
          }
          rmSync(receiptPath, { force: true });
        } catch (error) { throw proposalWriteReceiptProblem(receiptPath, 'clearing the previous receipt failed', error); }
      }
      if (onlyMissing) {
        const mode = 'propose --parts … --write-config <config.json> --only-missing';
        if (headBox) return usage(`--only-missing belongs to ${mode}; --head-box writes seethrough.head_box only`);
        if (!flags.has('--parts')) return usage(`--only-missing belongs to ${mode}; give --parts <dir>, the parts the entries are drafted from`);
        if (flags.has('--from-config')) return usage(`--only-missing belongs to ${mode}; --from-config proposes nothing ${fromConfigTakes}`);
        if (flags.has('--cloth')) return usage(`--only-missing belongs to ${mode}; --cloth writes a new config with the recipe's entries spliced in`);
        if (writeArg === undefined) return usage(`--only-missing belongs to ${mode}; give --write-config <config.json>, the existing config the entries are added to`);
      }
      if (headBox) {
        const stray = [...flags.keys()].filter((f) => f !== '--full' && f !== '--canvas' && f !== '--write-config');
        if (stray.length > 0) return usage(`--head-box takes --full, --canvas and optional --write-config only; got ${stray.join(', ')}`);
        const full = flags.get('--full');
        const canvasArg = flags.get('--canvas');
        if (full === undefined) return usage('--head-box needs --full <dir | layers.json | file.psd>, the full run\'s layers');
        if (canvasArg === undefined) return usage('--head-box needs --canvas <W>x<H>, the painting\'s size in px');
        const canvas = parseCanvas(canvasArg);
        if (canvas === null) return usage(`--canvas ${canvasArg} is not <W>x<H> in integer px`);
        const target = flags.has('--write-config') ? readConfigWriteTarget(flags.get('--write-config') as string) : null;
        const r = proposeHeadBox(readLayers(full), canvas, { backHair: !noBackHair });
        if (target !== null) {
          staged = stageConfigWrite(target, { kind: 'head-box', head_box: r.head_box });
          staged.commit();
          for (const line of configWriteLines(target, staged.changes)) console.error(line);
        }
        console.log(`rig-parts propose --head-box: ${full}`);
        console.log(`  painting ${canvas.w}x${canvas.h}; head layers ${r.layers.map(([n, c]) => `${n} ${c} px`).join(', ')}`);
        if (r.shift[0] !== 0 || r.shift[1] !== 0) {
          console.log(`  clamped: the proposed box [${r.unclamped.join(', ')}] leaves the ${canvas.w}x${canvas.h} painting; shifted by ${r.shift[0]},${r.shift[1]} px at the same size`);
        } else console.log('  inside the painting, no shift');
        const edge = r.head_box[2] - r.head_box[0];
        const w = r.without_back_hair;
        if (w !== undefined) {
          const share = edge > 0 ? Math.round((1 - (w.edge * w.edge) / (edge * edge)) * 100) : 0;
          console.log(`  back hair: without "back hair" the box is ${w.head_box !== null ? `[${w.head_box.join(', ')}], ` : ''}${w.edge}x${w.edge} ("back hair" adds ${edge - w.edge} px to the side, ${share}% of the box's area; pass --no-back-hair to leave it out)`);
        }
        console.log(`  head_box [${r.head_box.join(', ')}], ${edge}x${r.head_box[3] - r.head_box[1]}`);
        console.log(JSON.stringify({ head_box: r.head_box }));
        return EXIT_OK;
      }
      if (noBackHair) return usage('--no-back-hair belongs to --head-box');
      if (flags.has('--canvas')) return usage('--canvas belongs to --head-box');
      const partsArg = flags.get('--parts');
      const source = flags.get('--source');
      if (partsArg === undefined) return usage('propose needs --parts <dir>, the directory holding parts.json and parts/');
      if (source === undefined) return usage('propose needs --source <painting.png>, drawn under the overlay');
      if (out === undefined) return usage('propose needs --out <dir>');
      if (flags.has('--from-config') && flags.has('--compare')) return usage(`--from-config and --compare are two modes; give one (--from-config ${fromConfigTakes.slice(1, -1)})`);
      if (flags.has('--person') && !flags.has('--keypoints')) return usage('--person names a person in the --keypoints file; give --keypoints <file>');
      // Issue #251: the See-through runs the turn control's depths are read from; without them nothing is drafted.
      if (flags.has('--from-config') && (flags.has('--full') || flags.has('--head'))) return usage(`--full and --head draft the turn control while proposing; --from-config proposes nothing ${fromConfigTakes}`);
      // Issue #199: a declared tolerance for a wrist on no handwear part. Whole px above the built-in one: the distance is
      // counted in whole px, so a fraction would bind what its floor binds, and a value at or under the built-in binds nothing.
      const snapArg = flags.get('--wrist-snap');
      let wristSnap: number | null = null;
      if (snapArg !== undefined) {
        if (!flags.has('--keypoints')) return usage('--wrist-snap binds a wrist joint to a handwear part; give --keypoints <file>');
        if (flags.has('--from-config')) return usage(`--wrist-snap binds a wrist while proposing; --from-config proposes nothing ${fromConfigTakes}`);
        if (!/^[0-9]+$/.test(snapArg) || Number(snapArg) <= WRIST_ON_PART_PX) {
          return usage(`--wrist-snap ${snapArg} is not an integer above ${WRIST_ON_PART_PX}, the px within which a wrist already holds a part`);
        }
        wristSnap = Number(snapArg);
      }
      // Issue #265: the drafted lattice's spacing; the figure's unless the reference's per-part rule is asked for.
      const ruleArg = flags.get('--grid-rule');
      if (ruleArg !== undefined && flags.has('--from-config')) return usage(`--grid-rule chooses the drafted spacing; --from-config proposes nothing ${fromConfigTakes}`);
      if (ruleArg !== undefined && !(GRID_RULES as readonly string[]).includes(ruleArg)) return usage(`--grid-rule ${ruleArg}; one of ${GRID_RULES.join(', ')} is required`);
      const gridRule = (ruleArg ?? DEFAULT_GRID_RULE) as GridRule;
      // Issue #364: the cloth and hair recipe, read from a config's cloth block; without it nothing changes.
      const clothArg = flags.get('--cloth');
      if (clothArg !== undefined && flags.has('--from-config')) return usage(`--cloth drafts trees while proposing; --from-config proposes nothing ${fromConfigTakes}`);
      // Issue #537: the --cloth config's own text with what its recipe drafts spliced in, beside proposal.json.
      if (writeArg !== undefined && flags.has('--from-config')) return usage(`--write-config writes what the recipe drafts into its config; --from-config proposes nothing ${fromConfigTakes}`);
      // Issue #571: the config the recipe is changed from; an entry equal to its recipe's draft is the recipe's, not a hand edit.
      const fromArg = flags.get('--from');
      if (fromArg !== undefined && writeArg === undefined) return usage('--from names the config the recipe is changed from, for --write-config; give --write-config <out.json>');
      if (fromArg !== undefined && clothArg === undefined) return usage('--from names a previous cloth recipe; give --cloth <config.json>');
      if (writeArg !== undefined && clothArg !== undefined) {
        const ours = ['proposal.json', BASIS_FILE, 'render/landmarks.png', 'render/landmarks_head.png'].map((f) => resolve(out, f));
        if (existsSync(writeArg) || ours.includes(resolve(writeArg))) {
          throw new PartsError([{ code: 'PROPOSE_WRITE_CONFIG_FRESH', object: writeArg, detail: existsSync(writeArg) ? 'exists; the config is written to a new file, never over the --cloth config or an earlier one (unlike assemble --propose-plan and propose without --cloth, which update an existing --config in place)' : `is a file this run writes under ${out}; name another file` }]);
        }
        separateConfigWriteTarget({ path: resolve(writeArg) }, ours, 'PROPOSE_WRITE_CONFIG_FRESH');
      }
      // The existing cloth writer keeps its fresh-file, per-entry splice contract.
      // Without --cloth, #356 updates only an existing config through the stage loader.
      const target = writeArg === undefined || clothArg !== undefined ? null : readConfigWriteTarget(writeArg);
      if (target !== null) separateConfigWriteTarget(target, [join(out, 'proposal.json'), join(out, BASIS_FILE), join(out, 'render', 'landmarks.png'), join(out, 'render', 'landmarks_head.png')]);
      const cloth = clothArg === undefined ? null : loadClothConfig(clothArg).cloth;
      const previousCloth = fromArg === undefined ? null : loadClothConfig(fromArg).cloth;
      const partsDir = existsSync(partsArg) && statSync(partsArg).isFile() ? dirname(partsArg) : partsArg;
      if (!existsSync(source)) {
        throw new PartsError([{ code: 'PROPOSE_SOURCE_PRESENT', object: source, detail: 'no such file; the painting is drawn under the overlay' }]);
      }
      // Issue #1436: on a sampled body-turn neck config the chest flags without the runs write the chest alone.
      let chestOnly = false;
      if (target !== null && typeof target.raw === 'object' && target.raw !== null && 'turn' in target.raw) {
        const turn = target.raw.turn;
        if (typeof turn === 'object' && turn !== null && 'body' in turn && (loadEarlyConfig(target.path, 'assemble').assemble.plan.some(([, , tag]) => tag === 'neck'))) {
          const chestFlags = ['--bust-landmarks', '--no-bust'].filter((f) => flags.has(f));
          const runs = ['--full', '--head'].filter((f) => flags.has(f));
          const chestCommand = `rig-parts propose --parts <dir> --source <painting.png> --out <dir> --write-config ${writeArg} ${chestFlags.includes('--no-bust') ? '--no-bust "<reason>"' : '--bust-landmarks <landmarks.json>'}`;
          if (chestFlags.length > 0 && runs.length > 0) {
            throw new PartsError([{ code: 'PROPOSE_NECK_MODE', object: [...chestFlags, ...runs].join(', '), detail: `the neck draft (--full, --head) and the chest-only write (${chestFlags.join(', ')}) are separate runs on a sampled body-turn neck config; write the chest with ${chestCommand}, without --full and --head, and draft the neck in its own run` }]);
          }
          chestOnly = chestFlags.length > 0;
          const allowed = chestOnly ? ['--parts', '--source', '--out', '--write-config', '--bust-landmarks', '--no-bust'] : ['--parts', '--source', '--out', '--full', '--head', '--write-config'];
          const unsupported = [...flags.keys()].filter(f => !allowed.includes(f));
          if (unsupported.length > 0) {
            throw new PartsError([{ code: 'PROPOSE_NECK_MODE', object: unsupported.join(', '), detail: chestOnly
              ? `cannot be combined with the chest-only write on a sampled body-turn neck config; use --parts, --source, --out, --write-config and ${chestFlags.join(', ')} only (${chestCommand}); run comparison or other drafting separately`
              : 'cannot be combined with the authored sampled-turn neck draft; use --parts, --source, --out, --full, --head and --write-config only; run comparison or landmark drafting separately' }]);
          }
          if (onlyMissing) throw new PartsError([{ code: 'PROPOSE_NECK_MODE', object: '--only-missing', detail: 'cannot replace an attached neck; omit --only-missing for the explicit sampled body-turn neck draft' }]);
          if (!chestOnly) {
            proposeNeck(target, { source, parts: partsDir, out, full: flags.get('--full'), head: flags.get('--head') });
            return EXIT_OK;
          }
        }
      }
      if (flags.has('--from-config') && (flags.has('--bust-landmarks') || flags.has('--no-bust'))) return usage('--bust-landmarks and --no-bust draft a torso. --from-config reads authored meshes');
      const P = readPartSet(partsDir);
      const painting = readPng(source);
      // Issue #75: the keypoint file, held to this painting's size and taken to rig px by the overlay's map.
      let joints: RigJoints | undefined;
      let keypointsBytes: Buffer | undefined;
      if (kpPath !== undefined) {
        const { keypoints: kp, bytes } = loadKeypointsWithBytes(kpPath);
        keypointsBytes = bytes;
        checkImageSize(kp, painting.width, painting.height, kpPath, source);
        joints = toRigJoints(kp, choosePerson(kp, flags.get('--person'), kpPath), P.W, P.H);
      }
      const render = join(out, 'render');
      const fromConfig = flags.get('--from-config');
      if (fromConfig !== undefined) {
        const cfg = loadConfig(fromConfig);
        const img = drawLandmarks(P, painting, cfg.bones, 'config bones');
        mkdirSync(render, { recursive: true });
        writePng(join(render, 'landmarks_config.png'), img.full);
        if (img.head !== null) writePng(join(render, 'landmarks_config_head.png'), img.head);
        console.log(`wrote ${join(render, 'landmarks_config.png')}${img.head !== null ? ' (+_head)' : ' (no bone named "head", so no head crop)'}`);
        return printLint(P, cfg, joints) > 0 ? EXIT_REFUSED : EXIT_OK;
      }
      const cmpPath = flags.get('--compare');
      const cfg = cmpPath === undefined ? null : loadConfig(cmpPath);
      const noBust = flags.get('--no-bust');
      const bustPath = flags.get('--bust-landmarks');
      if (noBust !== undefined && (noBust.trim().length === 0 || bustPath !== undefined)) return usage('--no-bust requires a non-blank reason and cannot accompany --bust-landmarks');
      const bust: BustDraft = {};
      if (noBust !== undefined) bust.noBust = noBust;
      let sidecar: BustSidecar | null = null;
      if (bustPath !== undefined) {
        let bytes: Buffer;
        try {
          bytes = readFileSync(bustPath);
          bust.landmarks = readBustLandmarks(JSON.parse(bytes.toString('utf8')) as unknown);
        } catch (error) {
          if (error instanceof PartsError) throw error;
          throw new PartsError([{
            code: 'PROPOSE_BUST_INPUT', object: '--bust-landmarks',
            detail: `cannot read the declared JSON file (${error instanceof Error ? error.message : String(error)}). Give an object with apex_r, apex_l and optional cleavage in rig pixels`,
          }]);
        }
        // Issue #1382: no record beside the file is the hand-written fallback, read as before.
        sidecar = readBustSidecar(bustPath, bytes);
        if (sidecar?.pending != null) {
          const what = `${sidecar.path} holds a pending shape (${pendingFields(sidecar.pending.fields)}) from act ${JSON.stringify(sidecar.provenance.act.act_id)}`;
          if (writeArg === undefined) throw new PartsError([{ code: 'PROPOSE_BUST_PENDING', object: '--bust-landmarks', detail: `${what}, which only a config write keeps; give --write-config <config.json> so propose writes it into contour.bust with the three points, or it is lost — nothing was written` }]);
          if (target === null || onlyMissing) throw new PartsError([{ code: 'PROPOSE_BUST_PENDING', object: onlyMissing ? '--only-missing' : '--cloth', detail: `${what}; propose writes it only through an ordinary --write-config update of an existing config, not with ${onlyMissing ? '--only-missing' : '--cloth'} — nothing was written` }]);
          separateConfigWriteTarget(target, [sidecar.path]);
        }
      }
      // Issue #1436: the config is the record, so a cleavage the file leaves out is derived from the config's own midline.
      let cleavageSource: string | null = null;
      if (chestOnly && bust.landmarks !== undefined) {
        if (bust.landmarks.cleavage === undefined) {
          const declared = loadConfig(target!.path).bones;
          const at = (name: string): [number, number] => {
            const bone = declared.find((b) => 'name' in b && b.name === name);
            if (bone === undefined || !('at' in bone)) throw new PartsError([{ code: 'PROPOSE_BUST_INPUT', object: 'landmarks.cleavage', detail: `is absent and config.bones declares no "${name}" bone with an origin; the config's neck-to-hip midline is required to derive it, or declare cleavage in the landmarks file` }]);
            return [bone.at[0], bone.at[1]];
          };
          const neckAt = at('neck'), hipAt = at('hip');
          bust.landmarks = { ...bust.landmarks, cleavage: bustCleavage(bust.landmarks.apex_r, bust.landmarks.apex_l, neckAt, hipAt) };
          cleavageSource = `derived at the apex segment crossing of the config's neck [${neckAt.join(', ')}] -> hip [${hipAt.join(', ')}] midline`;
          bust.cleavageFrom = cleavageSource;
        } else cleavageSource = 'from the landmarks file';
      }
      const { proposal: drafted, basis, draftLint } = proposeWithBasis(P, joints, wristSnap, gridRule, cloth, true, bust);
      const fullRun = flags.get('--full');
      const headRun = flags.get('--head');
      const prop =
        fullRun === undefined && headRun === undefined
          ? drafted
          : withTurn(drafted, draftTurn(P, { ...(fullRun === undefined ? {} : { full: readLayers(fullRun) }), ...(headRun === undefined ? {} : { head: readLayers(headRun) }) }, drafted));
      // Emit only after green: a proposal the config loader would refuse is not written, nor a basis record that does not hold to it.
      // Issue #1441: the chest carrier's points are checked with the shape the config write will hold.
      checkProposalWithBustShape(P, prop, target, sidecar, onlyMissing);
      if (sidecar !== null) {
        // The record's part must be the chest carrier this draft makes: points placed on another part are not these.
        const carriers = Object.entries(prop.meshes).filter(([, mesh]) => 'contour' in mesh && mesh.contour.bust !== undefined).map(([part]) => part);
        if (!carriers.includes(sidecar.provenance.slot)) {
          throw new PartsError([{ code: 'PROPOSE_BUST_SIDECAR_PART', object: `${sidecar.path} slot`, detail: `is "${sidecar.provenance.slot}"; the chest carrier this draft makes (${carriers.length === 0 ? 'none' : carriers.map((c) => `"${c}"`).join(', ')}) is required: the record's points were placed on another part` }]);
        }
      }
      // The same parts drafted without the recipe: what --write-config measures its edits against, and what issue #572's chain reading compares with.
      const plain = cloth === null ? null : proposeWithBasis(P, joints, wristSnap, gridRule, null, true, bust).proposal;
      // Issue #537: the sections the recipe moves, measured against the same parts drafted without it, spliced before anything is written.
      const written =
        writeArg === undefined || clothArg === undefined || plain === null
          ? null
          : (() => {
              const text = readFileSync(clothArg, 'utf8');
              // Issue #552: bones, constraints and motion.tracks entry by entry; a hand edit the recipe would drop is refused by name.
              // Issue #571: with --from, the same parts drafted a third time with the previous recipe.
              const previous = previousCloth === null ? null : proposeWithBasis(P, joints, wristSnap, gridRule, previousCloth, true, bust).proposal;
              const edits = clothConfigEdits(drafted, plain, JSON.parse(text) as unknown, false, previous);
              return { at: writeArg, input: text, text: writtenClothConfig(clothArg, text, edits), paths: editPaths(edits), vouched: previousCount(edits), returned: plainCount(edits), relative: relativeConfigPaths(dirname(resolve(clothArg)), JSON.parse(text) as Record<string, unknown>) };
            })();
      // Issue #572: the keyed chains CHAIN_LAG reads only once the recipe took its trees' idle keys — in the config written
      // against the --cloth config with --write-config, else in the proposal against the draft without the recipe.
      const leftBehind: { findings: DraftLintFinding[]; unread: string | null } = (() => {
        if (plain === null) return { findings: [], unread: null };
        if (written === null) return { findings: chainsLeftBehind(proposalAsConfig(P, plain), proposalAsConfig(P, prop)), unread: null };
        const read = (what: string, text: string): CharacterConfig | string => {
          try {
            return proposalAsConfig(P, JSON.parse(text) as Record<string, unknown>);
          } catch (err) {
            if (!(err instanceof PartsError)) throw err;
            return `${what} does not load as a config (${err.problems[0].code}: ${err.problems[0].object})`;
          }
        };
        const before = read(String(clothArg), written.input);
        const after = read(written.at, written.text);
        if (typeof before === 'string') return { findings: [], unread: before };
        if (typeof after === 'string') return { findings: [], unread: after };
        return { findings: chainsLeftBehind(before, after), unread: null };
      })();
      const bfile = basisFile(P, prop, basis, cfg === null || cmpPath === undefined ? null : { where: cmpPath, config: cfg });
      const img = drawLandmarks(P, painting, prop.bones, 'PROPOSAL - CORRECT ME');
      const pending = sidecar?.pending ?? null;
      let chest: { patch: Extract<ConfigWritePatch, { kind: 'bust' }>; line: string } | null = null;
      if (target !== null && chestOnly) {
        chest = chestOnlyPatch(target, prop, bust, cleavageSource);
        staged = stageConfigWrite(target, { ...chest.patch, ...(pending === null ? {} : { bustShape: pending }) });
      } else if (target !== null) staged = stageConfigWrite(target, onlyMissing ? { kind: 'proposal-missing', proposal: prop, parts: P.recs } : { kind: 'proposal', proposal: prop, sections: PROPOSAL_CONFIG_SECTIONS, ...(pending === null ? {} : { bustShape: pending }) });
      else if (written !== null) staged = stageConfigWrite({ kind: 'fresh', path: written.at, text: written.text });
      // The record marked applied is staged after the config and renamed in before the config's commit; a failed
      // config commit puts the record back, so the two change together or not at all.
      if (sidecar !== null && sidecar.appliedText !== null && staged !== null) sidecarStaged = stageReplacements([[sidecar.path, sidecar.appliedText]]);
      mkdirSync(render, { recursive: true });
      writeFileSync(join(out, 'proposal.json'), serializeProposal(prop));
      writeFileSync(join(out, BASIS_FILE), serializeBasis(bfile));
      writePng(join(render, 'landmarks.png'), img.full);
      if (img.head !== null) writePng(join(render, 'landmarks_head.png'), img.head);
      let configBytes: Buffer | undefined;
      if (staged !== null) {
        const marked = sidecarStaged;
        if (marked !== null) { marked.commit(); sidecarStaged = null; }
        try { configBytes = staged.commit(); }
        catch (error) {
          if (marked === null) throw error;
          const problems = error instanceof PartsError ? [...error.problems] : [];
          try { marked.undo(); } catch (cleanup) { if (cleanup instanceof PartsError) problems.push(...cleanup.problems); }
          staged = null;
          if (problems.length === 0) throw error;
          throw new PartsError(problems);
        }
        if (target !== null) for (const line of configWriteLines(target, staged.changes)) console.error(line);
        if (chest !== null) console.log(chest.line);
        if (marked !== null && pending !== null && sidecar !== null) {
          console.log(`propose: wrote the pending shape of act ${JSON.stringify(sidecar.provenance.act.act_id)} into meshes.${pending.part}.contour.bust (${pendingFields(pending.fields)}) with the three points; marked it applied in ${sidecar.path}`);
        }
        const writtenPath = target?.path ?? written?.at;
        if (writtenPath !== undefined && P.manifest.assembly_config !== undefined) {
          try {
            const changes = assemblyConfigChanges(writtenPath, P.manifest);
            if (changes.length > 0) console.log(`note: ${assemblyChangeDetail(changes)}`);
          } catch (error) {
            if (!(error instanceof PartsError)) throw error;
            console.log('note: the written config is not ready for assemble; complete its assembly inputs and re-run assemble');
          }
        }
      }
      console.log(`wrote proposal.json (${prop.bones.length} bone entries, ${Object.keys(prop.meshes).length} meshes) and render/landmarks.png (+_head) under ${out}`);
      for (const n of prop.notes) console.log(n.startsWith('WARN  PROPOSE_TORSO_ISLAND_LEFT_OUT:') ? n : `note: ${n}`);
      if (leftBehind.unread !== null) console.log(`note: the keyed chains were not read after the recipe (issue #572): ${leftBehind.unread}`);
      printLint(P, prop, joints, [...draftLint, ...leftBehind.findings]);
      console.log(basisLine(bfile, out));
      if (written !== null && clothArg !== undefined) {
        // Issue #630: the entries a recipe dropped since --from gives back to the draft without the recipe.
        const from = fromArg === undefined ? '' : `; --from ${fromArg}: ${written.vouched} ${written.vouched === 1 ? 'entry' : 'entries'} taken as the previous recipe's draft, ${written.returned} ${written.returned === 1 ? 'entry' : 'entries'} returned to the plain draft`;
        console.log(
          written.paths.length > 0
            ? `wrote ${written.at}: ${clothArg}'s text with ${written.paths.join(', ')} spliced in from the draft; every other byte as read${from}`
            : `wrote ${written.at}: ${clothArg}'s text byte for byte; every entry the recipe drafts is already as drafted${from}`,
        );
        if (written.relative.length > 0 && dirname(resolve(written.at)) !== dirname(resolve(clothArg))) {
          console.log(`note: ${written.relative.map((r) => `${r.at} "${r.value}"`).join(', ')} written as stated; the loader resolves each against the directory the config sits in, ${dirname(written.at)} for ${written.at}, not ${dirname(clothArg)}; put the config beside ${clothArg} or rewrite them`);
        }
      }
      if (cfg !== null) for (const l of compareLines(compare(prop.bones, cfg.bones))) console.log(l);
      if (receiptPath !== undefined && kpPath !== undefined && keypointsBytes !== undefined && writeArg !== undefined && configBytes !== undefined) {
        publishProposalWriteReceipt(receiptPath, kpPath, keypointsBytes, writeArg, configBytes);
      }
      return EXIT_OK;
    } catch (err) {
      if (sidecarStaged !== null) {
        try { sidecarStaged.cancel(); } catch (cleanup) { if (!(cleanup instanceof PartsError)) throw cleanup; }
      }
      if (staged !== null) {
        try { staged.abort(err); } catch (combined) { return printRefusal(combined); }
      }
      return printRefusal(err);
    } finally {
      staged?.cancel();
    }
  }

  /** A pending shape's fields, as `alpha 0.3, bone_r "chest"`. */
  function pendingFields(fields: Readonly<Record<string, number | string | undefined>>): string {
    return Object.entries(fields).filter(([, v]) => v !== undefined).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(', ');
  }

  /**
   * The chest-only write on a sampled body-turn neck config (issue #1436): the chest carrier this draft makes, its
   * `contour.bust` points (none with --no-bust) and the `boob_r` / `boob_l` bones, as one `bust` patch, and the line
   * that says what it writes and where the cleavage came from. The config's carrier must already be a contour mesh.
   */
  /**
   * Issue #1441: `checkProposal`, with the chest carrier's `contour.bust` checked against the effective shape
   * (`effectiveBustShape`): the config's declared shape fields on that part, a pending record's over them, the
   * defaults for the rest, which is what the config write keeps. The proposal written is the draft as it was. With
   * no declared or pending alpha or clearance the check is the draft's own, so its refusals read as before; otherwise a
   * clearance refusal names the shape it used and where each value came from.
   */
  function checkProposalWithBustShape(P: PartSet, prop: Proposal, target: ConfigWriteTarget | null, sidecar: BustSidecar | null, onlyMissing: boolean): void {
    const carrier = Object.entries(prop.meshes).find(([, mesh]) => 'contour' in mesh && mesh.contour.bust !== undefined);
    if (carrier === undefined || !('contour' in carrier[1]) || carrier[1].contour.bust === undefined) { checkProposal(P, prop); return; }
    const [part, mesh] = carrier;
    // --only-missing skips a part the config attaches (the write's own decision), so the draft's points are not
    // written and the declared shape is not theirs: the draft is checked as drafted, as before #1441.
    if (onlyMissing && target !== null && onlyMissingAttachments(target.raw).has(part)) { checkProposal(P, prop); return; }
    const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
    const raw = target === null ? undefined : target.raw;
    const meshes = isObject(raw) && isObject(raw.meshes) ? raw.meshes : undefined;
    const declaredMesh = meshes !== undefined && Object.hasOwn(meshes, part) ? meshes[part] : undefined;
    const declared = isObject(declaredMesh) && isObject(declaredMesh.contour) && isObject(declaredMesh.contour.bust) ? declaredMesh.contour.bust : undefined;
    const pending = sidecar?.pending?.part === part ? sidecar.pending.fields : undefined;
    const shape = effectiveBustShape(declared, pending);
    const used = BUST_POINT_SHAPE_FIELDS.filter((key) => shape[key].source !== 'the default');
    if (used.length === 0) { checkProposal(P, prop); return; }
    const bust = { ...mesh.contour.bust, ...Object.fromEntries(used.map((key) => [key, shape[key].value])) };
    // checkProposal's own reader (proposalAsConfig), given the shape values as read: the loader types them.
    const meshesChecked: Record<string, unknown> = { ...prop.meshes, [part]: { ...mesh, contour: { ...mesh.contour, bust } } };
    try { proposalAsConfig(P, { ...prop, meshes: meshesChecked }); }
    catch (error) {
      if (!(error instanceof PartsError)) throw error;
      const at = `config.meshes.${part}.contour.bust.clearance`;
      throw new PartsError(error.problems.map((p) => p.code === 'CONFIG_BUST_CLEARANCE' && p.object === at ? { ...p, detail: `${p.detail}; ${bustShapeClause(shape)}` } : p));
    }
  }

  function chestOnlyPatch(target: ConfigWriteTarget, prop: Proposal, bust: BustDraft, cleavageSource: string | null): { patch: Extract<ConfigWritePatch, { kind: 'bust' }>; line: string } {
    const omitted = (part: string): boolean => prop.notes.some((n) => n.startsWith(`${part}: contour bust omitted for the declared reason: `));
    const carrier = Object.entries(prop.meshes).find(([part, mesh]) => 'contour' in mesh && (mesh.contour.bust !== undefined || omitted(part)));
    if (carrier === undefined) {
      const chestBone = prop.bones.find((b) => 'name' in b && b.name === 'chest');
      const where = chestBone !== undefined && 'at' in chestBone ? ` at [${chestBone.at.join(', ')}]` : '';
      throw new PartsError([{ code: 'PROPOSE_BUST_INPUT', object: 'chest carrier', detail: `no topwear art covers chest${where}. A chest-holding topwear part is required for the declared bust input` }]);
    }
    const [part, mesh] = carrier;
    const raw = target.raw as { meshes?: Record<string, unknown> };
    const declared = typeof raw.meshes === 'object' && raw.meshes !== null ? raw.meshes[part] : undefined;
    if (typeof declared !== 'object' || declared === null || !('contour' in declared)) {
      const found = typeof declared !== 'object' || declared === null ? 'no mesh' : `a ${['grid', 'auto', 'influence', 'explicit'].find((m) => m in declared) ?? 'non-contour'} mesh`;
      throw new PartsError([{ code: 'PROPOSE_BUST_CARRIER_MESH', object: `config.meshes.${part}`, detail: `is ${found}; the chest-only write on a sampled body-turn neck config sets contour.bust on the chest carrier's contour mesh, which it does not draft. Produce one in this order: rig-parts propose … --write-config <config> --no-bust "<reason>" before turn.body is written, then write turn.body and draft the neck` }]);
    }
    const points = 'contour' in mesh ? mesh.contour.bust : undefined;
    const bones = prop.bones.filter((b): b is { name: string; parent: string; at: [number, number] } => 'name' in b && (b.name === 'boob_r' || b.name === 'boob_l') && 'at' in b).map((b) => ({ name: b.name, parent: b.parent, at: [b.at[0], b.at[1]] }));
    const patch: Extract<ConfigWritePatch, { kind: 'bust' }> = { kind: 'bust', part, bust: points === undefined || points.cleavage === undefined ? null : { apex_r: [...points.apex_r], apex_l: [...points.apex_l], cleavage: [...points.cleavage] }, bones };
    const line = patch.bust === null
      ? `propose: chest-only write on the sampled body-turn neck config: meshes.${part}.contour.bust and bones boob_r, boob_l removed where present (--no-bust: ${bust.noBust ?? ''}); every other entry as read`
      : `propose: chest-only write on the sampled body-turn neck config: meshes.${part}.contour.bust apex_r ${JSON.stringify(patch.bust.apex_r)} apex_l ${JSON.stringify(patch.bust.apex_l)} cleavage ${JSON.stringify(patch.bust.cleavage)} (${cleavageSource ?? 'from the landmarks file'}); bones boob_r, boob_l under chest at the apices; every other entry as read`;
    return { patch, line };
  }

  function cmdBustLandmarks(args: string[]): number {
    // The one switch (issue #1382, round 2): taken out before the valued flags are read.
    const writes = args.filter((a) => a === '--write-config').length;
    if (writes > 1) return usage('--write-config is given twice');
    const f = flags(args.filter((a) => a !== '--write-config'), 'bust-landmarks', ['--from-act', '--parts', '--config', '--out']);
    if (typeof f === 'string') return usage(f);
    try {
      const input = { act: f.get('--from-act')!, parts: f.get('--parts')!, config: f.get('--config')!, out: f.get('--out')!, writeConfig: writes === 1 };
      // The config to write is read before it is checked, so its commit refuses a change made in between; a refusal
      // reading it joins the act's and the inputs' in one report.
      const prior: Problem[] = [];
      let target: ConfigWriteTarget | null = null;
      if (input.writeConfig) {
        try { target = readConfigWriteTarget(input.config); }
        catch (error) { if (error instanceof PartsError) prior.push(...error.problems); else throw error; }
      }
      const plan = planBustLandmarks(input, prior);
      if (target !== null) separateConfigWriteTarget(target, [plan.out, plan.provenancePath], 'BUST_LANDMARKS_OUT');
      // propose's order: the config staged (and checked through the loader) first, then the outputs written, then the
      // config committed; a failure before the config's commit leaves it as it was, and a failed config commit puts
      // the earlier outputs back.
      const staged: StagedConfigWrite | null = target !== null && plan.configPatch !== null ? stageConfigWrite(target, plan.configPatch) : null;
      let outputs: StagedBustLandmarks;
      try {
        outputs = stageBustLandmarks(plan);
        outputs.commit();
      } catch (error) {
        if (staged !== null) staged.abort(error);
        throw error;
      }
      if (staged !== null) {
        try { staged.commit(); }
        catch (error) {
          const problems = error instanceof PartsError ? [...error.problems] : [];
          try { outputs.undo(); } catch (cleanup) { if (cleanup instanceof PartsError) problems.push(...cleanup.problems); }
          if (problems.length === 0) throw error;
          throw new PartsError(problems);
        }
      }
      const { landmarks, provenance } = plan;
      if (target !== null) for (const line of configWriteLines(target, staged?.changes ?? [])) console.error(line);
      console.log(`bust-landmarks: slot "${provenance.slot}" apex_r ${JSON.stringify(landmarks.apex_r)} apex_l ${JSON.stringify(landmarks.apex_l)} cleavage ${landmarks.cleavage === undefined ? 'absent (propose derives it)' : JSON.stringify(landmarks.cleavage)}; act ${JSON.stringify(provenance.act.act_id)} sha256=${provenance.act.file_sha256} row sha256=${provenance.row_sha256} (verified against the row's edit)`);
      const shape = provenance.shape;
      // Issue #1436: both lines name the command that writes the points into the config; without --write-config,
      // propose writes only proposal.json.
      const next = `wrote ${plan.out} and ${plan.provenancePath}; next, to apply it: rig-parts propose … --write-config ${resolve(input.config)} --bust-landmarks ${plan.out}`;
      if (shape === undefined) console.log(next);
      else {
        // Issue #1382: the config declares no contour.bust, so the reviewed shape waits in the record for propose.
        // Issue #1443: or the act moved the declared points, and the shape is not written against the old ones.
        const why = plan.moved ? `the act moves the points of meshes.${provenance.slot}.contour.bust, so the config is not written and` : 'the config declares no contour.bust yet, so';
        console.log(`bust-landmarks: pending shape for "${provenance.slot}": ${pendingFields(shape.fields)}; ${why} ${plan.provenancePath} carries it until propose writes it with the three points`);
        console.log(next);
      }
      return EXIT_OK;
    } catch (error) { return printRefusal(error); }
  }

  return { cmdPropose, cmdBustLandmarks };
}
