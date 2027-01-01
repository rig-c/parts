import { lstatSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, parse, relative, sep } from 'node:path';

export function physicalPath(path: string): string {
  // Resolve each link before consuming a later "..". Bun's realpath normalizes
  // these segments before resolving links, while a file write traverses them.
  const delimiters = sep === '\\' ? /[\\/]+/ : /\/+/;
  const root = parse(path).root;
  const segments = path.slice(root.length).split(delimiters);
  if (segments.includes('..')) {
    let target = root === '' ? realpathSync('.') : root;
    for (const segment of segments) {
      if (segment === '' || segment === '.') continue;
      target = segment === '..' ? dirname(target) : physicalPath(join(target, segment));
    }
    return target;
  }
  try { return realpathSync(path); }
  catch {
    const parent = dirname(path);
    return parent === path ? path : join(physicalPath(parent), basename(path));
  }
}

export function withinPath(parent: string, target: string): boolean {
  const rel = relative(parent, target);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`));
}

export function pathExistsOrLink(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

export function isRegularFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
