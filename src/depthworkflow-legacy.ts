import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { depthMapFail as fail } from './depthmaps.ts';
import { text } from './depthworkflow-io.ts';
import type { Obj } from './depthworkflow-recipe.ts';

export function collectDepthFiles(source: string): Map<string, Uint8Array> {
  // Retain auxiliary art (including alternate sets) and diagnostics byte-for-byte.
  // Symlink inputs would obscure ownership and can escape this assembled directory.
  const retained = new Map<string, Uint8Array>();
  const collect = (dir: string, prefix: string): void => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, ent.name), key = prefix + ent.name;
      if (ent.isDirectory()) collect(path, key + '/');
      else if (ent.isFile()) retained.set(key, readFileSync(path));
      else fail('DEPTH_INPUT_PRESENT', path, 'is not a regular owned file/directory; supply a self-contained assembled directory without symlinks');
    }
  };
  collect(source, '');
  return retained;
}

export function writeLegacyDepth(
  out: string, retained: ReadonlyMap<string, Uint8Array>, writes: ReadonlyMap<string, Uint8Array>,
  rawParts: Obj, raw: Obj, report: Obj,
): void {
  mkdirSync(join(out, 'parts'), { recursive: true });
  for (const [file, bytes] of retained) {
    if (['parts.json', 'config.json', 'depth-report.json'].includes(file)) continue;
    const target = join(out, file); mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, bytes);
  }
  for (const [file, bytes] of writes) writeFileSync(join(out, 'parts', file), bytes);
  writeFileSync(join(out, 'parts.json'), text(rawParts));
  writeFileSync(join(out, 'config.json'), text(raw));
  writeFileSync(join(out, 'depth-report.json'), text(report));
}
