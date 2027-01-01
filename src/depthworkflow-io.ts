import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { depthMapFail as fail } from './depthmaps.ts';
import { withinPartsPath } from './partsfiles.ts';

export const text = (raw: unknown): string => JSON.stringify(raw, null, 2) + '\n';

export function readDepthJson(path: string): unknown {
  if (!existsSync(path) || !statSync(path).isFile()) return fail('DEPTH_INPUT_PRESENT', path, 'is missing or not a file; restore the declared input');
  try { return JSON.parse(readFileSync(path, 'utf8')) as unknown; }
  catch { return fail('DEPTH_INPUT_JSON', path, 'is not valid JSON; finite numeric JSON data is required'); }
}

export function readPreparedBytes(file: string, part: string): Uint8Array {
  const refuse = (): never => fail('DEPTH_INPUT_BINDING', part, 'prepared inference PNG is missing, changed or unreadable; restore its exact bytes or prepare again');
  try {
    if (statSync(file).isFile()) return readFileSync(file);
  } catch { return refuse(); }
  return refuse();
}

function canonical(path: string): string {
  return existsSync(path) ? realpathSync(path) : resolve(canonical(dirname(path)), basename(path));
}

export function emptyOutput(out: string, inputs: readonly string[]): void {
  const target = canonical(resolve(out));
  for (const input of inputs) {
    const path = canonical(resolve(input));
    if (withinPartsPath(target, path)) fail('DEPTH_OUTPUT_EMPTY', out, 'contains or is an input path; use a separate absent or empty output directory');
    if (existsSync(input) && statSync(input).isDirectory() && withinPartsPath(path, target)) fail('DEPTH_OUTPUT_EMPTY', out, 'is inside an input directory; choose a separate output so source inputs remain read-only');
  }
  if (existsSync(out) && (!statSync(out).isDirectory() || readdirSync(out).length !== 0)) fail('DEPTH_OUTPUT_EMPTY', out, 'is not an empty directory; choose an absent or empty output, never overwrite inputs or old evidence');

  // Validate the requested spelling as well as its canonical path. An absent
  // directory can be created only below an existing directory.
  try {
    let parent = resolve(out);
    while (lstatSync(parent, { throwIfNoEntry: false }) === undefined) parent = dirname(parent);
    if (statSync(parent).isDirectory()) return;
  } catch { /* The requested path has an unreadable or unresolved component. */ }
  fail('DEPTH_OUTPUT_EMPTY', out, 'has an unusable path component; choose an absent or empty output beneath an existing directory');
}
