import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { findSmokeExecutable, runSmokeCommand } from './smoke_process.ts';

/** The repository this script packs — it is the subject, and nothing else reaches the fixture. */
export const ROOT = resolve(import.meta.dir, '..');
export const ROOT_PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string; devDependencies?: Record<string, string> };
/** The package's name, read from the tree's package.json: the directory an install puts it in, the specifier the fixtures import it by, and the registry spec. */
export const PACKAGE = ROOT_PKG.name;
export const REMESH_API_PATH = 'src/remesh-api.ts';
export const REMESH_API_IMPORT = `${PACKAGE}/${REMESH_API_PATH}`;

// ---------------------------------------------------------------------------
// running things
// ---------------------------------------------------------------------------

export interface Ran {
  status: number;
  out: string;
}

export const smokePackages: Record<string, string> = { npm: 'npm', rigc: '@rig-c/core' };

export function run(cmd: string, args: string[], cwd: string, env?: Record<string, string | undefined>): Ran {
  return runSmokeCommand(cmd, args, cwd, env, smokePackages);
}

export function onPath(cmd: string): string | null {
  return findSmokeExecutable(cmd);
}
