import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { PartsError } from './errors.ts';
import { realWhereItExists } from './outputpaths.ts';
import { RUN_STAMP_FILE, type RunStampFileEntry } from './runstamp-types.ts';

export function sha256OnDisk(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

export function sortCodeUnits(paths: readonly string[]): string[] {
  return [...new Set(paths.filter((path) => path !== RUN_STAMP_FILE))].sort();
}

function refuseOutput(object: string, detail: string): never {
  throw new PartsError([{ code: 'RUN_STAMP_OUTPUT_PATH', object, detail }]);
}

function outputPath(entry: unknown, object: string, allowDirectorySuffix: boolean): string {
  if (typeof entry !== 'string') {
    refuseOutput(object, `found ${entry === null ? 'null' : typeof entry}; an explicit output path string is required`);
  }
  const path = allowDirectorySuffix && entry.endsWith('/') ? entry.slice(0, -1) : entry;
  if (/^[a-z]:/i.test(path) || path.includes('\\') || path.includes('\0') ||
      path.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')) {
    refuseOutput(object, `found ${JSON.stringify(entry)}; a canonical slash-delimited path under --out is required`);
  }
  return path;
}

function outputPaths(entries: readonly string[], allowDirectorySuffix: boolean): string[] {
  const paths: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    paths.push(outputPath(Object.hasOwn(entries, i) ? entries[i] : undefined, `outputs[${i}]`, allowDirectorySuffix));
  }
  return paths;
}

function readOutput<T>(path: string, operation: () => T): T {
  try {
    return operation();
  } catch (err) {
    refuseOutput(JSON.stringify(path), `could not read the declared output (${(err as Error).message}); a readable output under --out is required`);
  }
}

function inspectOutput(root: string, path: string, optional: boolean): { file: string; directory: boolean } | undefined {
  const file = readOutput(path, () => {
    try {
      return realpathSync(join(root, path));
    } catch (err) {
      if (optional && (err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw err;
    }
  });
  if (file === undefined) return undefined;
  const fromRoot = relative(root, file);
  if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
    refuseOutput(JSON.stringify(path), 'resolves outside --out; the target must stay under the resolved output directory');
  }
  const stats = readOutput(path, () => statSync(file));
  if (!stats.isFile() && !stats.isDirectory()) {
    refuseOutput(JSON.stringify(path), 'does not name a regular file or directory under --out');
  }
  return { file, directory: stats.isDirectory() };
}

export function stampOutputFiles(outDir: string, entries: readonly string[]): RunStampFileEntry[] {
  const paths = sortCodeUnits(outputPaths(entries, false));
  if (paths.length === 0) return [];
  const root = realWhereItExists(resolve(outDir));
  return paths.map((path) => {
    const output = inspectOutput(root, path, false);
    if (output === undefined || output.directory) {
      refuseOutput(JSON.stringify(path), 'does not name a regular file under --out');
    }
    return { path, sha256: readOutput(path, () => sha256OnDisk(output.file)) };
  });
}

/**
 * A record of a run, not a product of it: `run.json` (rigc's `rigc-run/1` in a packed build directory, a stage's
 * `rig-run/1`) or a `-run.json` record such as this one. Each carries its run's clock, so a record's `outputs` leaves
 * them out and two runs of the same inputs list the same files and digests.
 */
export function isRunRecordFile(path: string): boolean {
  const name = path.split('/').at(-1) ?? path;
  return name === RUN_STAMP_FILE || name.endsWith('-run.json');
}

export function recordOutputFiles(outDir: string, entries: readonly string[]): RunStampFileEntry[] {
  const paths = new Set(outputPaths(entries, true));
  if (paths.size === 0) return [];
  const root = realWhereItExists(resolve(outDir));
  const files = new Map<string, string>();
  const activeDirectories = new Set<string>();
  function collect(path: string, optional: boolean): void {
    const output = inspectOutput(root, path, optional);
    if (output === undefined) return;
    if (!output.directory) {
      if (!isRunRecordFile(path)) files.set(path, output.file);
      return;
    }
    if (activeDirectories.has(output.file)) {
      refuseOutput(JSON.stringify(path), 'links back to an ancestor; output directories must be acyclic');
    }
    activeDirectories.add(output.file);
    for (const name of readOutput(path, () => readdirSync(output.file)).sort()) {
      const child = outputPath(`${path}/${name}`, JSON.stringify(path), false);
      collect(child, false);
    }
    activeDirectories.delete(output.file);
  }
  // Build lists optional report folders and outputs alongside the files it actually wrote.
  for (const path of paths) collect(path, true);
  return [...files.keys()].sort().map((path) => ({
    path,
    sha256: readOutput(path, () => sha256OnDisk(files.get(path)!)),
  }));
}
