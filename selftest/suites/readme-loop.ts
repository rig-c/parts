import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validationInput } from '../../fixtures/validation_cache.ts';
import { SWING_TAGS } from '../../src/instruments.ts';
import { dustOf } from '../../src/meshdraft.ts';
import { readParts } from '../../src/parts.ts';
import { PROPOSAL_CONFIG_SECTIONS } from '../../src/propose.ts';
import { readPng, type Raster } from '../../src/raster/index.ts';
import { readTag } from '../../src/tags.ts';
import { counter, section } from '../support.ts';
import {
  OLD_README_PASTE_LINE, ROOT, pasteSites, quietSay, readJsonAt, readPartSet, runCli, sampleView, splitPart, temp,
  validationHole,
} from '../../selftest.ts';

// ---------------------------------------------------------------------------
// the README loop, run in order on a fresh config (issue #20)
// ---------------------------------------------------------------------------

/** The `rig-parts …` lines of README.md's "The loop, for an agent" block, in order, comments dropped; a string says why none could be read. */
export function readmeLoopLines(readme: string): string[] | string {
  const at = readme.indexOf('## The loop, for an agent');
  if (at < 0) return 'README.md has no "## The loop, for an agent" section';
  const open = readme.indexOf('```sh\n', at);
  const close = open < 0 ? -1 : readme.indexOf('\n```', open + 6);
  if (open < 0 || close < 0) return 'the loop section has no ```sh block';
  const lines = readme
    .slice(open + 6, close)
    .split('\n')
    .map((l) => l.replace(/\s+#.*$/, '').trim())
    .filter((l) => l.startsWith('rig-parts '));
  return lines.length === 0 ? 'the loop block holds no rig-parts line' : lines;
}

/** The sections the README's loop block says to copy from the proposal into the config; a string says why none could be read. */
export function readmePasteSections(readme: string): string[] | string {
  const at = readme.indexOf('## The loop, for an agent');
  const open = at < 0 ? -1 : readme.indexOf('```sh\n', at);
  const close = open < 0 ? -1 : readme.indexOf('\n```', open + 6);
  if (open < 0 || close < 0) return 'README.md has no "## The loop, for an agent" ```sh block';
  const sites = pasteSites(readme.slice(open + 6, close));
  return sites.length === 1 ? sites[0].names : `the loop block holds ${sites.length} sentences saying which proposal sections to copy into the config; one is required`;
}

interface LoopRun {
  /** The proposal sections pasted into the config at the drafting `propose` step, in order; empty before it runs. */
  pasted: string[];
  /** The drafting `propose` step's proposal as written, or null before it runs. */
  proposal: Record<string, unknown> | null;
  /** Each step as `command status`, in the order run. */
  ran: string[];
  /** The first step that did not exit 0, its status and its first FAIL line (or its last line, when it printed none), and every `FAIL  ` line it printed. */
  refused: { line: string; status: number; first: string; fails: string[] } | null;
}

/**
 * Run the README's loop lines against one fetched example, in `work`, as an
 * agent following the README would: the See-through runs are the fetched
 * layers, every relative path in a line lands in `work` except the painting and
 * the two runs, and what a `#    ->` comment says to paste into the config is
 * pasted — the head box, the plan, and of the proposal's sections each that
 * `paste` names and the proposal wrote (the README's own list, issue #375),
 * nothing else and nothing corrected. With `keypoints`, every `propose --parts`
 * line also takes `--keypoints <file>`, as AUTHORING §4 says to. The config
 * starts as the state after the first step's own fields are authored: `key`,
 * `seethrough` without `head_box`, and `assemble.rig_scale`, copied from the
 * example's config.
 */
export function runReadmeLoop(lines: readonly string[], ex: string, work: string, paste: readonly string[], keypoints: string | null = null, cloth: unknown = null, observe?: (line: string, result: { status: number; out: string }, seconds: number) => void): LoopRun {
  const inputs = join(ex, 'inputs');
  const painting = readPng(join(inputs, 'painting.png'));
  const recorded = JSON.parse(readFileSync(join(ex, 'config.json'), 'utf8')) as { key: string; seethrough: Record<string, unknown>; assemble: { rig_scale: number } };
  const { head_box: _box, ...seethrough } = recorded.seethrough;
  const configPath = join(work, 'config.json');
  const cfg: Record<string, unknown> & { seethrough: Record<string, unknown>; assemble: Record<string, unknown> } = {
    key: recorded.key,
    seethrough,
    assemble: { rig_scale: recorded.assemble.rig_scale },
  };
  // Issue #372: with a cloth recipe, the block is authored into the config and the drafting `propose --parts` line
  // takes `--cloth config.json`, as the README's paste step and AUTHORING §3's recipe say.
  if (cloth !== null) cfg.cloth = cloth;
  mkdirSync(work, { recursive: true });
  const save = (): void => writeFileSync(configPath, `${JSON.stringify(cfg, null, 2)}\n`);
  save();
  const fixed: Record<string, string> = {
    'painting.png': join(inputs, 'painting.png'),
    'layers/full': join(inputs, 'layers', 'full'),
    'layers/head': join(inputs, 'layers', 'head'),
    'config.json': configPath,
  };
  const place = (token: string): string => {
    if (token.startsWith('--')) return token;
    if (/^\d+x\d+$/.test(token)) return `${painting.width}x${painting.height}`;
    return fixed[token] ?? join(work, token);
  };
  const ran: string[] = [];
  const pasted: string[] = [];
  let proposal: Record<string, unknown> | null = null;
  const known = ['inputs', 'layers', 'sheet', 'propose', 'assemble', 'build'];
  for (const line of lines) {
    const [command, ...rest] = line.split(/\s+/).slice(1);
    const args = [command, ...rest.map(place)];
    if (command === 'propose' && args.includes('--parts') && !args.includes('--from-config') && !args.includes('--compare')) {
      const landmarkFlag = args.indexOf('--bust-landmarks');
      if (landmarkFlag >= 0) args.splice(landmarkFlag, 2);
      args.push('--no-bust', 'synthetic fixture has no bust landmarks');
    }
    if (keypoints !== null && command === 'propose' && args.includes('--parts')) args.push('--keypoints', keypoints);
    if (cloth !== null && command === 'propose' && args.includes('--parts') && !args.includes('--from-config') && !args.includes('--compare')) args.push('--cloth', configPath);
    if (!known.includes(command)) return { pasted, proposal, ran, refused: { line, status: -1, first: `"${command}" is not a command this control knows how to run; teach runReadmeLoop what the README says to do with it`, fails: [] } };
    const began = performance.now();
    const r = runCli(args);
    observe?.(line, r, (performance.now() - began) / 1000);
    ran.push(`${command}${args.includes('--head-box') ? ' --head-box' : args.includes('--propose-plan') ? ' --propose-plan' : args.includes('--from-config') ? ' --from-config' : ''} ${r.status}`);
    if (r.status !== 0) {
      const printed = r.out.split('\n').filter((l) => l.trim() !== '');
      // A refusal's first FAIL line; for a crash, its first error line rather than the runtime's banner.
      const first = printed.find((l) => /FAIL {2}/.test(l)) ?? printed.find((l) => /\b(?:[A-Z]+[a-z]*Error|E[A-Z]{3,}):/.test(l)) ?? printed[printed.length - 1] ?? '(nothing printed)';
      return { pasted, proposal, ran, refused: { line, status: r.status, first: first.trim(), fails: printed.filter((l) => /FAIL {2}[A-Z_]+:/.test(l)).map((l) => l.trim()) } };
    }
    const out = (): string => args[args.indexOf('--out') + 1];
    if (command === 'propose' && args.includes('--head-box')) {
      const last = r.out.split('\n').filter((l) => l.trim() !== '').pop() ?? '';
      cfg.seethrough.head_box = (JSON.parse(last) as { head_box: unknown }).head_box;
      save();
    } else if (command === 'assemble' && args.includes('--propose-plan')) {
      const p = JSON.parse(r.out) as { plan: unknown; extend_below_crop: unknown };
      cfg.assemble.plan = p.plan;
      cfg.assemble.extend_below_crop = p.extend_below_crop;
      save();
    } else if (command === 'propose' && !args.includes('--from-config') && !args.includes('--compare')) {
      proposal = JSON.parse(readFileSync(join(out(), 'proposal.json'), 'utf8')) as Record<string, unknown>;
      for (const k of paste) {
        if (proposal[k] === undefined) continue;
        cfg[k] = proposal[k];
        pasted.push(k);
      }
      save();
    }
  }
  return { pasted, proposal, ran, refused: null };
}

/**
 * Where the README loop, pasted uncorrected, must end on one fetched example
 * (issue #118, #227): the parts whose correction the example's tracked config
 * records against its proposal on a part TIP_OVER_ROOT reads, and whether a
 * run ended there — at the build line, exit 1, naming exactly those parts on
 * CHECK_TIP_OVER_ROOT; with none, every step exit 0.
 */
function readmeLoopEnd(ex: string, lines: readonly string[]): { corrected: string[]; describe: string; reached: (r: LoopRun) => boolean } {
  // The meshes the example's tracked config moved off the proposal's lattice into contour mode — the one
  // correction a tracked example records against its proposal's meshes (scarf's bottomwear from issue #118, whose
  // lattice failed TIP_OVER_ROOT measured from the geometry, until issue #262 removed the chest segment that failed
  // it and scarf went back to the lattice). Pasted uncorrected, as this control pastes, the build must stop at
  // check and name exactly those parts on that line, and nothing else; with none, it must build green.
  type ChainEntry = { chain?: string; points?: unknown; tip?: unknown };
  const tracked = readJsonAt(join(ex, 'config.json')) as { meshes?: Record<string, Record<string, unknown>>; bones?: ChainEntry[]; assemble?: { plan?: Array<[string, string, string]> } };
  const proposed = readJsonAt(join(ex, 'proposal.json')) as { meshes?: Record<string, Record<string, unknown>>; bones?: ChainEntry[] };
  // A contour mesh that declares regions moved off the lattice to carry them (a lattice has none; sample's topwear and
  // bottomwear, issue #183), not as a TIP_OVER_ROOT correction, so the uncorrected build is not required to stop on it.
  const moved = Object.keys(tracked.meshes ?? {})
    .filter((m) => 'contour' in (tracked.meshes?.[m] ?? {}) && 'grid' in (proposed.meshes?.[m] ?? {}))
    .filter((m) => ((tracked.meshes?.[m]?.contour as { regions?: unknown[] } | undefined)?.regions ?? []).length === 0);
  // The other correction a tracked example records against TIP_OVER_ROOT (issue #227, the demo's skirt): a chain
  // whose points or tip the config moves off the proposal's, among the segments of a part TIP_OVER_ROOT reads (a
  // See-through handwear or bottomwear layer, by the plan's tag). A chain moved on any other part (scarf's robe_r on
  // topwear, issue #196) is not one, and the uncorrected build is not required to stop on it.
  const chainAt = (b: ChainEntry): string => JSON.stringify([b.points, b.tip]);
  const proposedChains = new Map((proposed.bones ?? []).filter((b) => b.chain !== undefined).map((b) => [b.chain as string, chainAt(b)]));
  const movedChains = new Set((tracked.bones ?? []).filter((b) => b.chain !== undefined && proposedChains.has(b.chain) && proposedChains.get(b.chain) !== chainAt(b)).map((b) => b.chain as string));
  const swingParts = new Set((tracked.assemble?.plan ?? []).filter((e) => (SWING_TAGS as readonly string[]).includes(readTag(e[2])?.base ?? '')).map((e) => e[0]));
  const rechained = Object.keys(tracked.meshes ?? {}).filter((m) => swingParts.has(m) && ((tracked.meshes?.[m]?.segments as unknown[] | undefined) ?? []).some((sg) => typeof sg === 'string' && movedChains.has(sg)));
  const corrected = [...new Set([...moved, ...rechained])].sort();
  const buildAt = lines.findIndex((l) => /^rig-parts build /.test(l));
  const reached = (r: LoopRun): boolean => {
    const named = (r.refused?.fails ?? []).map((l) => /FAIL {2}CHECK_TIP_OVER_ROOT: part "([^"]+)"/.exec(l)?.[1] ?? '');
    return corrected.length === 0
      ? r.refused === null && r.ran.length === lines.length
      : r.refused !== null && r.refused.line === lines[buildAt] && r.refused.status === 1 && r.ran.length === lines.length && [...named].sort().join(',') === corrected.join(',');
  };
  const describe =
    corrected.length === 0
      ? ''
      : `; the tracked config corrects [${corrected.join(', ')}] (${[moved.length > 0 ? `to contour mode: ${moved.join(', ')}` : '', rechained.length > 0 ? `its chains moved: ${rechained.join(', ')}` : ''].filter((x) => x !== '').join('; ')}), so the uncorrected build is required to stop there naming exactly those on CHECK_TIP_OVER_ROOT`;
  return { corrected, describe, reached };
}

/** A loop run in one line: every step in order with its exit, or the step that stopped and its FAIL lines. */
function loopReport(r: LoopRun, lines: readonly string[]): string {
  return r.refused === null
    ? `${r.ran.length} README step(s) in order, each exit 0: ${r.ran.join(', ')}`
    : `step ${r.ran.length + (r.refused.status === -1 ? 1 : 0)} of ${lines.length} refused (exit ${r.refused.status}): \`${r.refused.line}\` — ${r.refused.fails.length > 0 ? r.refused.fails.join(' | ') : r.refused.first}`;
}

/** Controlled uncorrected-chain failure; the good README profile remains the positive. */
export function runValidationReadmeTipDefect(input: string, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const text = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const lines = readmeLoopLines(text), paste = readmePasteSections(text);
  if (typeof lines === 'string' || typeof paste === 'string') throw new Error('README sequence unreadable');
  const ex = sampleView(join(dir, 'views'), 'loop-plain', input);
  const work = join(dir, 'bad');
  const result = runReadmeLoop(lines, ex, work, paste, null, null, (line) => {
    if (!line.startsWith('rig-parts propose ') || line.includes('--from-config') || line.includes('--head-box') || line.includes('--compare')) return;
    const at = join(work, 'work', 'proposal.json');
    const proposal = readJsonAt(at) as { bones: Array<{ chain?: string; points?: number[][]; tip?: number[] }>; meshes: Record<string, { segments: unknown[] }>; motion: { tracks: Array<{ chain?: string; amps?: number[] }> } };
    const mesh = proposal.meshes.bottomwear;
    const chain = proposal.bones.find(bone => bone.chain === mesh.segments.find(segment => typeof segment === 'string'));
    const part = readParts(join(work, 'work', 'rig', 'parts.json')).parts.find(part => part.name === 'bottomwear');
    if (chain?.chain === undefined || chain.points === undefined || chain.tip === undefined || part === undefined) throw new Error('README defect has no declared skirt chain');
    const dy = part.y + part.h - chain.points[0][1];
    chain.points = chain.points.map(point => [point[0], point[1] + dy]); chain.tip = [chain.tip[0], chain.tip[1] + dy];
    mesh.segments = [chain.chain + '0'];
    const track = proposal.motion.tracks.find(track => track.chain === chain.chain);
    if (track === undefined) throw new Error('README defect has no skirt stimulus');
    track.amps = [2, 4, 8];
    writeFileSync(at, JSON.stringify(proposal));
  });
  const corrected = join(dir, 'corrected'); mkdirSync(corrected, { recursive: true });
  cpSync(join(ex, 'config.json'), join(corrected, 'config.json'));
  writeFileSync(join(corrected, 'proposal.json'), JSON.stringify(result.proposal));
  const end = readmeLoopEnd(corrected, lines);
  say('RL07_SAMPLE_UNCORRECTED_CHAIN_STOPS_AT_CHECK_NAMING_ONLY_BOTTOMWEAR',
    end.corrected.join(',') === 'bottomwear' && end.reached(result),
    `${loopReport(result, lines)}; corrected ${end.corrected.join(',')}`, 'actual final check, above the fixed motion floor, exact CHECK_TIP_OVER_ROOT part set; no gate or expected status changed');
}

export function runReadmeLoopSuite(): number | null {
  const part = splitPart('readme-loop');
  if (part.head) section('readme-loop: original sample, plain, posed and cloth authoring');
  const input = validationInput(ROOT);
  if (input === null) return part.head ? validationHole('readme-loop') : null;
  const { say, bad } = counter();
  const text = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const lines = readmeLoopLines(text), paste = readmePasteSections(text);
  if (typeof lines === 'string' || typeof paste === 'string') {
    (part.head ? say : quietSay)('RL01_THE_README_LOOP_RUNS_IN_ORDER_ON_A_FRESH_CONFIG', false, [lines, paste].filter(x => typeof x === 'string').join('; '), 'README sequence must parse');
    return bad();
  }
  const dir = temp('sample-readme');
  try {
    for (const profile of ['loop-plain', 'loop-posed', 'loop-cloth'] as const) {
      if (!part.has(profile)) continue;
      const ex = sampleView(join(dir, 'views'), profile, input);
      const tracked = readJsonAt(join(ex, 'config.json')) as Record<string, unknown>;
      const kp = profile === 'loop-plain' ? null : join(input, 'keypoints.json');
      const cloth = profile === 'loop-cloth' ? tracked.cloth : null;
      const work = join(dir, profile);
      const r = runReadmeLoop(lines, ex, work, paste, kp, cloth);
      const end = readmeLoopEnd(ex, lines);
      say(`RL01_THE_README_LOOP_RUNS_IN_ORDER_ON_A_FRESH_CONFIG[${profile}]`, end.reached(r), loopReport(r, lines), 'actual README commands and paste list, fresh config, every command exits green');
      const P = readPartSet(join(work, 'work', 'rig'));
      const dust = dustOf(P.images.get('topwear') as Raster);
      const mesh = (r.proposal?.meshes as Record<string, { contour?: { stray?: number } }> | undefined)?.topwear;
      const reportAt = join(work, 'out', 'rig', 'mesh_report.json');
      const report = existsSync(reportAt) ? readJsonAt(reportAt) as Array<{ part: string; contour?: { strayPixels: number; strayIslands: number } }> : [];
      const torso = report.find(row => row.part === 'topwear')?.contour;
      const dustPixels = 'keep' in dust ? null : dust.dust.reduce((sum, n) => sum + n, 0);
      const dustMatches = (row: typeof torso): boolean => !('keep' in dust) && dust.stray === 1 && mesh?.contour?.stray === dust.stray && row?.strayPixels === dustPixels && row?.strayIslands === dust.islands.length - 1;
      say(`RL06_CONTOUR_TORSO_DUST_DECLARATION_MATCHES_THE_BUILT_MESH_REPORT[${profile}]`, dustMatches(torso) && torso !== undefined && !dustMatches({ ...torso, strayPixels: torso.strayPixels + 1 }),
        `islands ${dust.islands.join(', ')} px; declared ${mesh?.contour?.stray}; report ${JSON.stringify(torso)}; +1 stray-pixel defect refused`, 'actual assembled sample torso, independent connected-component count');
      if (kp !== null) {
        const drafted = PROPOSAL_CONFIG_SECTIONS.filter(k => r.proposal?.[k] !== undefined);
        say(`RL03_THE_README_LOOP_WITH_KEYPOINTS_PASTES_EVERY_SECTION_THE_PROPOSAL_WROTE[${profile}]`, r.proposal?.limbs !== undefined && r.pasted.join(',') === drafted.join(',') && end.reached(r),
          `drafted ${drafted.join(',')}; pasted ${r.pasted.join(',')}; ${loopReport(r, lines)}`, 'real two-arm keypoint proposal; the old-four paste is the named defect below');
      }
      if (profile === 'loop-posed') {
        const old = pasteSites(OLD_README_PASTE_LINE)[0]?.names ?? [];
        const o = runReadmeLoop(lines, ex, join(dir, 'old-four'), old, kp);
        const fromAt = lines.findIndex(l => /^rig-parts propose /.test(l) && l.includes('--from-config'));
        const segs = Object.values((o.proposal?.limbs ?? {}) as Record<string, { segments: Array<{ part: string; from: string }> }>).flatMap(limb => limb.segments);
        const fails = o.refused?.fails ?? [];
        const resolves = (name: string): boolean => fails.some(line => line.startsWith(`FAIL  CONFIG_NAME_RESOLVES: config.meshes.${name} — `) || line.startsWith(`FAIL  CONFIG_NAME_RESOLVES: config.regions.${name} — `));
        const attached = (name: string): boolean => fails.some(line => line.startsWith(`FAIL  CONFIG_PART_ATTACHED: part "${name}" — `));
        say('RL04_THE_OLD_FOUR_SECTION_PASTE_WITH_KEYPOINTS_STOPS_AT_FROM_CONFIG_NAMING_EVERY_LIMB_PART[loop-posed]',
          old.join(',') === 'bones,meshes,regions,motion' && o.pasted.join(',') === old.join(',') && segs.length > 0 && o.refused?.line === lines[fromAt] && o.refused.status === 1 && segs.every(seg => resolves(seg.part) && attached(seg.from)) && fails.every(line => /^FAIL {2}(?:CONFIG_NAME_RESOLVES|CONFIG_PART_ATTACHED):/.test(line)),
          `${segs.map(seg => `${seg.part}: ${resolves(seg.part)}, ${seg.from}: ${attached(seg.from)}`).join('; ')}; ${loopReport(o, lines)}`, 'actual old paste stops before build and names every absent limb part and source attachment');
      }
      if (profile === 'loop-cloth') {
        const built = readJsonAt(join(work, 'config.json')) as Record<string, unknown>;
        const sections = PROPOSAL_CONFIG_SECTIONS.filter(k => tracked[k] !== undefined);
        const same = (raw: Record<string, unknown>): boolean => sections.every(k => JSON.stringify(raw[k]) === JSON.stringify(tracked[k]));
        const buildAt = lines.findIndex(line => line.startsWith('rig-parts build '));
        const plain = runReadmeLoop(lines.slice(0, buildAt), ex, join(dir, 'without-cloth'), paste, kp);
        const plainCfg = readJsonAt(join(dir, 'without-cloth', 'config.json')) as Record<string, unknown>;
        say('RL05_THE_README_LOOP_WITH_THE_CLOTH_RECIPE_PASTES_ITS_CONSTRAINTS_AND_IS_THE_TRACKED_CONFIG[loop-cloth]',
          end.reached(r) && r.pasted.includes('constraints') && r.pasted.join(',') === sections.join(',') && same(built) && !plain.pasted.includes('constraints') && !same(plainCfg),
          `pasted ${r.pasted.join(',')}; section equality ${same(built)}; no-recipe defect pastes ${plain.pasted.join(',')}, equality ${same(plainCfg)}`, 'actual three-recipe CLI workflow, versus the same draft without the recipe');
      }
    }
    if (part.tail) {
      runValidationReadmeTipDefect(input, join(dir, 'tip-defect'), say);
      const ex = sampleView(join(dir, 'closing'), 'loop-plain', input);
      const assembleAt = lines.findIndex(l => /^rig-parts assemble /.test(l) && !l.includes('--propose-plan'));
      const planAt = lines.findIndex(l => l.includes('--propose-plan'));
      const early = assembleAt > planAt && planAt >= 0 ? [...lines.slice(0, planAt), lines[assembleAt]] : null;
      const planted = early === null ? null : runReadmeLoop(early, ex, join(dir, 'early'), paste);
      const unknown = runReadmeLoop(['rig-parts animate --config config.json'], ex, join(dir, 'unknown'), paste);
      const first = planted?.refused?.first ?? '';
      say('RL02_AN_ASSEMBLE_BEFORE_ITS_PLAN_AND_A_LINE_THE_CONTROL_CANNOT_RUN_ARE_NAMED_AS_THE_STEP_THAT_STOPPED',
        planted?.refused?.line === lines[assembleAt] && first.startsWith('FAIL  CONFIG_FIELD_PRESENT: config.assemble.plan') && first.includes('assemble --propose-plan') && unknown.refused?.status === -1 && unknown.ran.length === 0,
        `early ${first}; unknown ${unknown.refused?.first}`, 'real early-assemble loader refusal and explicit unsupported-command stop');
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}
