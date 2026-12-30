import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { REMESH_API_IMPORT, REMESH_API_PATH, ROOT, type Ran, run } from './install_smoke_runtime.ts';

// ---------------------------------------------------------------------------
// the tarball, and the plants that patch a COPY of it
// ---------------------------------------------------------------------------

const BUILD_PROCESS_PATH = 'tools/build-process.ts';
export type Plant = 'none' | 'drop-src-module' | 'drop-remesh-api' | 'drop-build-process' | 'drop-rigc' | 'drop-psd' | 'add-spine-core';
const REMOVED_MODULES: Partial<Record<Plant, string>> = {
  'drop-src-module': 'src/layers.ts',
  'drop-remesh-api': REMESH_API_PATH,
  'drop-build-process': BUILD_PROCESS_PATH,
};

/** The runtime the add-spine-core plant puts into the packed package.json's dependencies, at the pin rig-c develops against. */
export const SPINE_CORE = '@esotericsoftware/spine-core';
const SPINE_CORE_PIN = '4.3.13';

export const PLANTED: Record<Exclude<Plant, 'none'>, { names: string[]; steps: string[]; what: string; missingImport?: string }> = {
  'drop-src-module': {
    names: ['layers.ts'],
    steps: ['layers'],
    what: '`src/layers.ts` removed from the packed tree. `files` names the `src` DIRECTORY, so a module leaves the package by leaving the tree, and the install is where `layers` cannot find its reader',
  },
  'drop-remesh-api': {
    names: [REMESH_API_PATH],
    steps: ['remesh-api'],
    missingImport: REMESH_API_IMPORT,
    what: '`src/remesh-api.ts` removed from the packed tree. The installed Bun consumer must fail at the remesh API import',
  },
  'drop-build-process': {
    names: [BUILD_PROCESS_PATH],
    steps: ['remesh-api'],
    missingImport: `../${BUILD_PROCESS_PATH}`,
    what: '`tools/build-process.ts` removed from the packed tree. The installed Bun consumer must fail at the remesh API import',
  },
  'drop-rigc': {
    names: ['@rig-c/core'],
    steps: ['fixture', 'layers', 'contour', 'auto'],
    what: '`@rig-c/core` removed from `dependencies`. A checkout would not notice — it is already in node_modules — and the install is where the PNG codec, the coordinate door and the contour mesh outline functions have nothing to import',
  },
  'drop-psd': {
    names: ['ag-psd'],
    steps: ['fixture', 'layers'],
    what: '`ag-psd` removed from `dependencies`: the PSD reader is imported by every `layers` call, so the whole command goes, not just the PSD half',
  },
  'add-spine-core': {
    names: ['@esotericsoftware/spine-core'],
    steps: ['rigc-entry'],
    what: "`@esotericsoftware/spine-core` ADDED to `dependencies`: the installed rigc's launcher then finds the runtime and runs cli.ts, the round trip — the shape this repository's CI has, not the shape an install has, so a smoke that cannot tell the two apart would certify the wrong one",
  },
};

function tarPaths(tgz: string, cwd: string): string[] {
  const listed = run('tar', ['-tzf', tgz], cwd);
  if (listed.status !== 0) return [];
  return listed.out
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.endsWith('/'))
    .map((l) => (l.startsWith('package/') ? l.slice('package/'.length) : l));
}

export function tarballFor(work: string, source: { kind: 'tree' } | { kind: 'registry'; spec: string }, plant: Plant, fetchedTgz?: string): { tgz: string; faults: string[]; packedPaths: number; evidence: string } {
  const faults: string[] = [];
  const packDir = join(work, 'pack');
  mkdirSync(packDir, { recursive: true });
  let packed: Ran = { status: 0, out: '' };
  if (source.kind === 'registry' && fetchedTgz !== undefined && fetchedTgz !== '' && existsSync(fetchedTgz)) {
    copyFileSync(fetchedTgz, join(packDir, basename(fetchedTgz)));
  } else {
    packed =
      source.kind === 'tree'
        ? run('npm', ['pack', ROOT, '--pack-destination', packDir, '--silent'], work)
        : run('npm', ['pack', source.spec, '--pack-destination', packDir, '--silent', '--prefer-online'], work);
  }
  const tarballs = existsSync(packDir) ? readdirSync(packDir).filter((f) => f.endsWith('.tgz')) : [];
  if (packed.status !== 0 || tarballs.length !== 1) {
    faults.push(`SMOKE_PACK_WROTE_A_TARBALL: \`npm pack\` exited ${packed.status} and left ${tarballs.length} tarball(s) in ${packDir}; one was required. ${packed.out.trim()}`);
    return { tgz: '', faults, packedPaths: 0, evidence: '' };
  }
  const first = join(packDir, tarballs[0]);
  const paths = tarPaths(first, work);
  if (plant === 'none') return { tgz: first, faults, packedPaths: paths.length, evidence: '' };

  const patchDir = join(work, 'patched');
  mkdirSync(patchDir, { recursive: true });
  const untar = run('tar', ['-xzf', first, '-C', patchDir], work);
  const pkgDir = join(patchDir, 'package');
  const pkgPath = join(pkgDir, 'package.json');
  if (untar.status !== 0 || !existsSync(pkgPath)) {
    faults.push(`SMOKE_PLANT_APPLIED: extracting ${first} left no package/package.json under ${patchDir}. ${untar.out.trim()}`);
    return { tgz: '', faults, packedPaths: 0, evidence: '' };
  }
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { dependencies?: Record<string, string> };
  const removedPath = REMOVED_MODULES[plant];
  if (plant === 'drop-rigc' || plant === 'drop-psd') {
    delete (pkg.dependencies ?? {})[plant === 'drop-rigc' ? '@rig-c/core' : 'ag-psd'];
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  } else if (plant === 'add-spine-core') {
    pkg.dependencies = { ...(pkg.dependencies ?? {}), [SPINE_CORE]: SPINE_CORE_PIN };
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  } else if (removedPath !== undefined) {
    const victim = join(pkgDir, removedPath);
    if (!paths.includes(removedPath) || !existsSync(victim)) {
      faults.push(`SMOKE_PLANT_APPLIED: ${removedPath} is not in the packed tree, so removing it plants nothing`);
      return { tgz: '', faults, packedPaths: 0, evidence: '' };
    }
    rmSync(victim);
  }
  const repackDir = join(work, 'repack');
  mkdirSync(repackDir, { recursive: true });
  const repacked = run('npm', ['pack', pkgDir, '--pack-destination', repackDir, '--silent'], work);
  const again = readdirSync(repackDir).filter((f) => f.endsWith('.tgz'));
  if (repacked.status !== 0 || again.length !== 1) {
    faults.push(`SMOKE_PLANT_APPLIED: re-packing the patched copy exited ${repacked.status} with ${again.length} tarball(s). ${repacked.out.trim()}`);
    return { tgz: '', faults, packedPaths: 0, evidence: '' };
  }
  const second = join(repackDir, again[0]);
  // 🚨 The control on the plant itself, read out of the tarball that will be
  // installed: a plant that removed nothing would let the inverted verdict
  // report that a correct package fails.
  const after = tarPaths(second, work);
  let evidence = '';
  if (removedPath !== undefined) {
    if (after.length === 0 || after.includes(removedPath)) faults.push(`SMOKE_PLANT_APPLIED: the repacked path list did not establish removal of ${removedPath}`);
    else evidence = `the plant took ${removedPath} out of the pack`;
  } else {
    const dep = plant === 'drop-rigc' ? '@rig-c/core' : plant === 'drop-psd' ? 'ag-psd' : SPINE_CORE;
    const shipped = run('tar', ['-xzOf', second, 'package/package.json'], work);
    const deps = shipped.status === 0 ? ((JSON.parse(shipped.out) as { dependencies?: Record<string, string> }).dependencies ?? {}) : {};
    const applied = plant === 'add-spine-core' ? dep in deps : !(dep in deps);
    if (shipped.status !== 0 || !applied) faults.push(`SMOKE_PLANT_APPLIED: the packed package.json ${plant === 'add-spine-core' ? 'does not declare' : 'still declares'} ${dep}, so nothing was planted`);
    else evidence = `the packed package.json declares ${Object.keys(deps).join(', ') || 'no dependency'}${plant === 'add-spine-core' ? '' : `, without ${dep}`}`;
  }
  return { tgz: second, faults, packedPaths: after.length, evidence };
}
