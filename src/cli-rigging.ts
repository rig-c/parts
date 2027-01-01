import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { loopStage } from './build.ts';
import { parsePageSize, rigcRanClause } from './check.ts';
import { PartsError } from './errors.ts';
import { idleKeysOf, isIdleKeys } from './rig.ts';
import { meshDraftStage, MORE_TRIANGLES_FLAG } from './meshdraft.ts';
import { meshStatsStage } from './meshstats.ts';
import { remeshStage } from './remesh.ts';
import { retuneStage } from './retune.ts';
import { clearComposeSeams, readComposeSeamRequest, verifyComposeSeams } from './compose-seams.ts';
import { clearComposeRefusal, type ComposeInput, composeStage, isComposePreviewWithLoopSeam } from './scene.ts';
import { clearComposeRun } from './runstamp.ts';
import { type CliArguments, isPackShape, isPageEdges, packShapeOf, pageEdgesOf, parseLoopSeamFlags } from './cli-arguments.ts';
import { EXIT_OK, EXIT_REFUSED, printRefusal, usage } from './cli-output.ts';
import type { CliRuntime } from './cli-runtime.ts';

export function riggingCommands(parsing: CliArguments, runtime: Pick<CliRuntime, 'findRigc' | 'rigcRunner'>, version: () => string) {
  const { flags } = parsing;
  const { findRigc, rigcRunner } = runtime;

  function cmdLoop(args: string[]): number {
    const palettes = args.filter((a) => a === '--palette').length;
    if (palettes > 1) return usage('--palette is given twice');
    const f = flags(
      args.filter((a) => a !== '--palette'),
      'loop',
      ['--frames', '--out'],
    );
    if (typeof f === 'string') return usage(f);
    const out = f.get('--out') as string;
    const ext = extname(out).toLowerCase();
    if (ext === '.webp') return usage(`--out ${out}: animated WebP needs a VP8/VP8L encoder, which is out of scope; write .png (APNG) or .gif`);
    if (ext !== '.png' && ext !== '.gif') return usage(`--out ${out} is neither .png (APNG) nor .gif`);
    if (palettes === 1 && ext !== '.png') return usage(`--palette selects the indexed APNG, so --out must be a .png; ${out} is a GIF, which is always one palette`);
    try {
      loopStage(f.get('--frames') as string, out, ext === '.gif' ? 'gif' : palettes === 1 ? 'indexed' : 'apng', console.log);
      return EXIT_OK;
    } catch (err) {
      return printRefusal(err);
    }
  }

  function cmdCompose(args: string[]): number {
    const on = new Set<string>();
    // Keep an output that was parsed before a later syntax error so this invocation clears its stale refusal.
    const values = new Map<string, string>();
    const f = flags(args, 'compose', [], on, values);
    const out = values.get('--out');
    if (out !== undefined) clearComposeRefusal(out);
    if (typeof f === 'string') return usage(f);
    const seamRequest = f.get('--motion-seams');
    const verifySeams = f.get('--verify-motion-seams');
    if (verifySeams !== undefined) {
      if (seamRequest === undefined || f.size !== 2 || on.size > 0) return usage('--verify-motion-seams takes only --motion-seams <request.json>');
      try {
        const verdict = verifyComposeSeams(verifySeams, readComposeSeamRequest(seamRequest));
        console.log(`bound motion seams: ${verdict.status} — ${verdict.reason}, ${verdict.frameCount} verified frame(s); binding SHA-256 ${verdict.bindingSha256}`);
        return verdict.status === 'PASS' ? EXIT_OK : EXIT_REFUSED;
      } catch (err) {
        return printRefusal(err);
      }
    }
    const scene = f.get('--scene');
    if (scene === undefined) return usage('compose needs --scene <value>');
    if (out === undefined) return usage('compose needs --out <value>');
    const profile = f.get('--output-profile');
    if (profile !== undefined && profile !== 'preview') return usage(`--output-profile ${JSON.stringify(profile)}; preview is required when this flag is given`);
    const outputProfile = profile ?? (on.has('--no-extremes') ? 'no-extremes' : undefined);
    const loopSeam = parseLoopSeamFlags(f);
    if (typeof loopSeam === 'string') return usage(loopSeam);
    clearComposeRun(out);
    clearComposeSeams(out);
    let input: ComposeInput;
    try {
      const size = parsePageSize(f.get('--page-size'));
      const req = f.get('--requirements');
      const accept = f.get('--accept');
      const motionSeams = seamRequest === undefined ? undefined : readComposeSeamRequest(seamRequest);
      input = {
        scene, out, ...(size === undefined ? {} : { pageSize: size }),
        ...(req === undefined ? {} : { requirements: req }), ...(accept === undefined ? {} : { accept: accept.split(',') }),
        ...(loopSeam === undefined ? {} : { loopSeam }),
        ...(motionSeams === undefined ? {} : { motionSeams }),
        ...(outputProfile === undefined ? {} : { outputProfile }),
      };
    } catch (err) {
      return printRefusal(err);
    }
    if (isComposePreviewWithLoopSeam(input)) {
      const r = composeStage(input, printRefusal, console.log);
      return r.stoppedAt === null ? EXIT_OK : EXIT_REFUSED;
    }
    let bin: string;
    try {
      bin = findRigc();
    } catch (err) {
      return printRefusal(err);
    }
    const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-compose-'));
    try {
      const r = composeStage(
        input,
        { rig: rigcRunner(bin), check: rigcRunner(bin), checkBin: bin, scratch: join(scratch, 'gate') },
        console.log,
      );
      return r.stoppedAt === null ? EXIT_OK : EXIT_REFUSED;
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }

  function cmdMeshDraft(args: string[]): number {
    // The one switch mesh-draft takes (#295): taken out before the valued flags are read.
    const more = args.filter((a) => a === MORE_TRIANGLES_FLAG).length;
    if (more > 1) return usage(`${MORE_TRIANGLES_FLAG} is given twice`);
    const f = flags(
      args.filter((a) => a !== MORE_TRIANGLES_FLAG),
      'mesh-draft',
      ['--config', '--parts', '--out'],
    );
    if (typeof f === 'string') return usage(f);
    const keys = idleKeysOf(f.get('--idle-keys'));
    if (!isIdleKeys(keys)) return usage(keys);
    const edges = pageEdgesOf(f.get('--page-edges'));
    if (!isPageEdges(edges)) return usage(edges);
    const shape = packShapeOf(f.get('--pack-shape'));
    if (!isPackShape(shape)) return usage(shape);
    let size: number | undefined;
    try {
      size = parsePageSize(f.get('--page-size'));
    } catch (err) {
      return printRefusal(err);
    }
    let bin: string;
    try {
      bin = findRigc();
    } catch (err) {
      return printRefusal(err);
    }
    const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-mesh-draft-'));
    try {
      const req = f.get('--requirements');
      meshDraftStage(
        { config: f.get('--config') as string, parts: f.get('--parts') as string, out: f.get('--out') as string, idleKeys: keys, pageEdges: edges, packShape: shape, ...(size === undefined ? {} : { pageSize: size }), ...(req === undefined ? {} : { requirements: req }), ...(more === 1 ? { moreTriangles: true } : {}) },
        rigcRunner(bin),
        bin,
        scratch,
        console.log,
      );
      return EXIT_OK;
    } catch (err) {
      return printRefusal(err);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }

  /** `mesh-stats --config <config.json> --parts <dir>` (issue #566): every configured mesh's counts, through the rig stage's own `buildRig`, without rigc. Writes nothing. */
  function cmdMeshStats(args: string[]): number {
    const f = flags(args, 'mesh-stats', ['--config', '--parts']);
    if (typeof f === 'string') return usage(f);
    try {
      meshStatsStage({ config: f.get('--config') as string, parts: f.get('--parts') as string }, console.log);
      return EXIT_OK;
    } catch (err) {
      return printRefusal(err);
    }
  }

  /** `remesh` (issue #495): one part of a gated rig re-fitted under a requested mesh entry, into a new revision. */
  function cmdRemesh(args: string[]): number {
    // Issue #617: --record-input-check carries no value, so it is taken out before the valued flags are read.
    const record = args.filter((a) => a === '--record-input-check').length;
    if (record > 1) return usage('--record-input-check is given twice');
    const f = flags(args.filter((a) => a !== '--record-input-check'), 'remesh', ['--rig', '--config', '--parts', '--part', '--out']);
    if (typeof f === 'string') return usage(f);
    if (f.has('--mesh') === f.has('--delta')) return usage('remesh needs exactly one of --mesh, --delta');
    const keys = idleKeysOf(f.get('--idle-keys'));
    if (!isIdleKeys(keys)) return usage(keys);
    const edges = pageEdgesOf(f.get('--page-edges'));
    if (!isPageEdges(edges)) return usage(edges);
    const shape = packShapeOf(f.get('--pack-shape'));
    if (!isPackShape(shape)) return usage(shape);
    let size: number | undefined;
    try {
      size = parsePageSize(f.get('--page-size'));
    } catch (err) {
      return printRefusal(err);
    }
    let bin: string;
    try {
      bin = findRigc();
    } catch (err) {
      return printRefusal(err);
    }
    const runner = rigcRunner(bin);
    const said = runner(['--version']);
    const rigcVersion = said.status === 0 ? (said.out.trim().split('\n')[0] ?? '') : '';
    if (rigcVersion === '') return printRefusal(new PartsError([{ code: 'REMESH_RIGC_GREEN', object: 'rigc --version', detail: `exited ${said.status}${rigcRanClause(said)}; the provenance names the rigc that gated the revision, so its version is required` }]));
    const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-remesh-'));
    try {
      const req = f.get('--requirements');
      const ic = f.get('--input-check');
      remeshStage(
        { rig: f.get('--rig') as string, config: f.get('--config') as string, parts: f.get('--parts') as string, part: f.get('--part') as string, ...(f.has('--mesh') ? { mesh: f.get('--mesh') as string } : { delta: f.get('--delta') as string }), out: f.get('--out') as string, idleKeys: keys, pageEdges: edges, packShape: shape, ...(size === undefined ? {} : { pageSize: size }), ...(req === undefined ? {} : { requirements: req }), ...(ic === undefined ? {} : { inputCheck: ic }), ...(record === 1 ? { recordInputCheck: true } : {}) },
        runner,
        bin,
        { parts: version(), rigc: rigcVersion },
        scratch,
        console.log,
      );
      return EXIT_OK;
    } catch (err) {
      return printRefusal(err);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }

  /** `retune` (issue #527): the constraints and the idle a config states, spliced onto a gated rig, into a new revision. */
  function cmdRetune(args: string[]): number {
    // Issue #617: --record-input-check carries no value, so it is taken out before the valued flags are read.
    const record = args.filter((a) => a === '--record-input-check').length;
    if (record > 1) return usage('--record-input-check is given twice');
    const f = flags(args.filter((a) => a !== '--record-input-check'), 'retune', ['--rig', '--config', '--parts', '--out']);
    if (typeof f === 'string') return usage(f);
    const keys = idleKeysOf(f.get('--idle-keys'));
    if (!isIdleKeys(keys)) return usage(keys);
    const edges = pageEdgesOf(f.get('--page-edges'));
    if (!isPageEdges(edges)) return usage(edges);
    const shape = packShapeOf(f.get('--pack-shape'));
    if (!isPackShape(shape)) return usage(shape);
    let size: number | undefined;
    try {
      size = parsePageSize(f.get('--page-size'));
    } catch (err) {
      return printRefusal(err);
    }
    let bin: string;
    try {
      bin = findRigc();
    } catch (err) {
      return printRefusal(err);
    }
    const runner = rigcRunner(bin);
    const said = runner(['--version']);
    const rigcVersion = said.status === 0 ? (said.out.trim().split('\n')[0] ?? '') : '';
    if (rigcVersion === '') return printRefusal(new PartsError([{ code: 'RETUNE_RIGC_GREEN', object: 'rigc --version', detail: `exited ${said.status}${rigcRanClause(said)}; the provenance names the rigc that gated the revision, so its version is required` }]));
    const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-retune-'));
    try {
      const req = f.get('--requirements');
      const ic = f.get('--input-check');
      retuneStage(
        { rig: f.get('--rig') as string, config: f.get('--config') as string, parts: f.get('--parts') as string, out: f.get('--out') as string, idleKeys: keys, pageEdges: edges, packShape: shape, ...(size === undefined ? {} : { pageSize: size }), ...(req === undefined ? {} : { requirements: req }), ...(ic === undefined ? {} : { inputCheck: ic }), ...(record === 1 ? { recordInputCheck: true } : {}) },
        runner,
        bin,
        { parts: version(), rigc: rigcVersion },
        scratch,
        console.log,
      );
      return EXIT_OK;
    } catch (err) {
      return printRefusal(err);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }

  return { cmdLoop, cmdCompose, cmdMeshDraft, cmdMeshStats, cmdRemesh, cmdRetune };
}
