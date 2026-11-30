/** Regular-file paths and byte inventories for assembled parts directories. */
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';

export function withinPartsPath(parent: string, path: string): boolean {
  const rel = relative(parent, path);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`));
}

export function inventoryPath(path: string): boolean {
  return !/[\\\0]/.test(path) && path.split('/').every(segment => segment !== '' && segment !== '.' && segment !== '..') &&
    !/^[A-Za-z]:/.test(path);
}

export function readRegularFile(path: string): Buffer {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    if (!fstatSync(fd).isFile()) throw Object.assign(new Error('input is not a regular file'), { code: 'EINVAL' });
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Never descend through symlinks or read special files. Paths are relative, including in refusals. */
export function walkPartsFiles(
  home: string,
  ignore: ReadonlySet<string>,
  file: (name: string, path: string) => void,
  invalid: (name: string, error?: unknown) => void,
): void {
  const visit = (name: string): void => {
    if (ignore.has(name)) return;
    const path = join(home, name);
    try {
      const stat = lstatSync(path);
      if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) {
        invalid(name);
      } else if (stat.isDirectory()) {
        for (const entry of readdirSync(path).sort()) visit(name === '.' ? entry : `${name}/${entry}`);
      } else {
        file(name, path);
      }
    } catch (error) {
      if (error instanceof Error && 'code' in error) invalid(name, error);
      else throw error;
    }
  };
  visit('.');
}

export function partsSha256(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export interface PartsInventoryRow { path: string; bytes: number; sha256: string }

export function partsInventoryDigest(rows: readonly PartsInventoryRow[]): string {
  const ordered = [...rows].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return partsSha256(JSON.stringify(ordered.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 }))) + '\n');
}
