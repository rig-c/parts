/** Shared helpers for tools/check_depthmaps.ts and tools/depthmaps_checks_*.ts. */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type applyDepth } from '../src/depthworkflow.ts';
import { failLine, PartsError } from '../src/errors.ts';
import { type EditedPartReceipt } from '../src/editedparts.ts';

export type Say = (name: string, ok: boolean, detail: string) => void;
export type RunCli = (args: string[]) => { status: number | null; out: string };
export type Obj = Record<string, unknown>;
export type EditedBlock = { dir: string; receipts: EditedPartReceipt[] };

export const json = (p: string, v: unknown): void => writeFileSync(p, JSON.stringify(v) + '\n');
export const codes = (fn: () => unknown): string[] => { try { fn(); return []; } catch (e) { if (!(e instanceof PartsError)) throw e; return e.problems.map(p => `${p.code}: ${p.object}`); } };
export function files(dir: string, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const ent of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, ent.name), key = prefix + ent.name;
    if (ent.isDirectory()) Object.assign(out, files(path, key + '/')); else out[key] = readFileSync(path).toString('hex');
  }
  return out;
}
export const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
export const pretty = (raw: unknown): string => JSON.stringify(raw, null, 2) + '\n';
export const equalJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function runDepthCli(args: readonly string[], extraEnv?: NodeJS.ProcessEnv) {
  const child = spawnSync(process.execPath, [resolve(import.meta.dir, '../cli.ts'), ...args], {
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 1 << 23,
    ...(extraEnv === undefined ? {} : { env: extraEnv }),
  });
  if (child.error) throw child.error;
  return child;
}

export function depthApplyArgs(input: Parameters<typeof applyDepth>[0], sourceSha256?: string): string[] {
  const { parts, manifest, config, rigConfig, out, groups } = input;
  return ['depth-apply', '--parts', parts,
    '--manifest', manifest, '--config', config, '--rig-config', rigConfig, '--out', out,
    ...(groups === undefined ? [] : ['--groups', groups.join(',')]),
    ...(sourceSha256 === undefined ? [] : ['--source-sha256', sourceSha256])];
}

export function runDepthApplyCli(input: Parameters<typeof applyDepth>[0]) {
  const { out } = input;
  const run = runDepthCli(depthApplyArgs(input));
  const stdout = run.stdout ?? '', outputExists = existsSync(out);
  return {
    status: run.status, outputExists,
    failures: stdout.split(/\r?\n/).filter(line => line.startsWith('  FAIL  ')),
    evidence: JSON.stringify({ exit: run.status, outputExists, stdout: stdout.trim(), stderr: run.stderr?.trim(), error: run.error?.message }),
  };
}

export function clippedLine(part: string, detail: string): string {
  return failLine({ code: 'DEPTH_APPLY_CLIPPED', object: `part "${part}"`, detail });
}

export function refusedDepthApply(run: ReturnType<typeof runDepthApplyCli>, expected: string[]): boolean {
  return run.status === 1 && !run.outputExists && JSON.stringify(run.failures) === JSON.stringify(expected);
}

export function depthClipRows(out: string): [unknown, unknown][] {
  const path = join(out, 'depth-report.json');
  if (!existsSync(path)) return [];
  const { parts } = JSON.parse(readFileSync(path, 'utf8')) as { parts: Obj[] };
  return parts.map(row => [row.part, row.clipFraction]);
}


export function checkDepthPlacementCase(say: Say, name: string, check: () => [boolean, string]): void {
  try {
    const [ok, detail] = check();
    say(name, ok, detail);
  } catch (error) {
    say(name, false, error instanceof PartsError ? error.problems.map(p => `${p.code}: ${p.object}`).join('; ') : String(error));
  }
}
