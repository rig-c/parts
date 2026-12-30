import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { isSmokePathInside } from './smoke_process.ts';
import { PACKAGE, ROOT_PKG, run } from './install_smoke_runtime.ts';

// Consumer import of the top-level config section list from the installed package (issues #948, #954).
export const SECTIONS_PROBE = `import { CONFIG_SECTIONS } from '${PACKAGE}/src/config.ts';
console.log('RESOLVED ' + import.meta.resolve('${PACKAGE}/src/config.ts'));
console.log('CONFIG_SECTIONS ' + JSON.stringify(CONFIG_SECTIONS));
`;
const SECTIONS_TYPECHECK_FILE = 'sections_typecheck.ts';
const SECTIONS_TYPECHECK_SOURCE = `import { CONFIG_SECTIONS } from '${PACKAGE}/src/config.ts'; console.log(CONFIG_SECTIONS);\n`;
const SECTIONS_TYPECHECK_DEPS = ['typescript', '@types/bun'] as const;
const SECTIONS_TSCONFIG = {
  compilerOptions: {
    target: 'ESNext',
    module: 'ESNext',
    moduleResolution: 'Bundler',
    allowImportingTsExtensions: true,
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    // TypeScript 7 loads only the `@types` packages named here.
    types: ['bun'],
  },
  files: [SECTIONS_TYPECHECK_FILE],
};
/**
 * The section list the installed `src/config.ts` declares, read from its text: the runner must not import
 * `src/config.ts` itself, since that module loads package dependencies a fresh checkout has not installed.
 */
export function declaredSections(source: string): string[] {
  const literal = /export const CONFIG_SECTIONS = \[([^\]]*)\] as const/.exec(source)?.[1] ?? '';
  return [...literal.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

/**
 * Type-check a one-line file importing `CONFIG_SECTIONS` from the installed package in `home`, with `typescript`
 * and `@types/bun` added at the versions this repository's `package.json` pins under `devDependencies` and no
 * `@esotericsoftware/*` installed (issue #954).
 */
export function checkInstalledSectionsTypecheck(
  home: string,
  installer: 'npm' | 'bun',
): { fault: string | null; note: string; output: string } {
  const specs: string[] = [];
  for (const dep of SECTIONS_TYPECHECK_DEPS) {
    const pin = ROOT_PKG.devDependencies?.[dep];
    if (typeof pin !== 'string' || pin.trim() === '') {
      return {
        fault: `SMOKE_CONFIG_SECTIONS_TYPECHECK_FROM_THE_INSTALL: package.json devDependencies has no version for ${dep}`,
        note: '',
        output: '',
      };
    }
    specs.push(`${dep}@${pin}`);
  }
  const addDeps =
    installer === 'npm'
      ? run('npm', ['install', ...specs, '--no-audit', '--no-fund'], home)
      : run('bun', ['add', ...specs, '--backend=copyfile'], home);
  let output = addDeps.out;
  const spineScopeDir = join(home, 'node_modules', '@esotericsoftware');
  if (existsSync(spineScopeDir)) {
    return {
      fault: `SMOKE_CONFIG_SECTIONS_TYPECHECK_FROM_THE_INSTALL: ${spineScopeDir} exists in ${home}; the type-check requires no @esotericsoftware/* present`,
      note: '',
      output,
    };
  }
  const tscEntry = join(home, 'node_modules', 'typescript', 'bin', 'tsc');
  if (addDeps.status !== 0 || !existsSync(tscEntry)) {
    return {
      fault: `SMOKE_CONFIG_SECTIONS_TYPECHECK_FROM_THE_INSTALL: ${installer} install of ${specs.join(', ')} exited ${addDeps.status} and left no ${tscEntry}. ${addDeps.out.trim().slice(0, 1500)}`,
      note: '',
      output,
    };
  }
  writeFileSync(join(home, SECTIONS_TYPECHECK_FILE), SECTIONS_TYPECHECK_SOURCE);
  writeFileSync(join(home, 'tsconfig.json'), `${JSON.stringify(SECTIONS_TSCONFIG, null, 2)}\n`);
  const tscCheck = run('bun', [tscEntry, '-p', '.', '--pretty', 'false'], home);
  output += tscCheck.out;
  if (tscCheck.status !== 0) {
    return {
      fault: `SMOKE_CONFIG_SECTIONS_TYPECHECK_FROM_THE_INSTALL: \`tsc -p .\` on ${SECTIONS_TYPECHECK_FILE} exited ${tscCheck.status}; exit 0 with no @esotericsoftware/* installed was required. ${tscCheck.out.trim().slice(0, 2000)}`,
      note: '',
      output,
    };
  }
  return {
    fault: null,
    note: `tsc -p . passed on ${SECTIONS_TYPECHECK_FILE} (${specs.join(', ')}, no @esotericsoftware/*)`,
    output,
  };
}

/** Inspect actual installed package owners; equal versions under two names are still two cores. */
export function coreInstallFault(home: string): string | null {
  const cores: Array<{ name: unknown; root: string; entry: unknown }> = [];
  const owners: string[] = [];
  const seen = new Set<string>();
  const modules = (directory: string): void => {
    if (!existsSync(directory)) return;
    for (const item of readdirSync(directory, { withFileTypes: true })) {
      if (item.name.startsWith('.')) continue;
      const path = join(directory, item.name);
      if (item.name.startsWith('@')) { modules(path); continue; }
      const manifest = join(path, 'package.json');
      if (!existsSync(manifest)) continue;
      const root = realpathSync.native(path);
      if (seen.has(root)) continue;
      seen.add(root);
      const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: unknown; bin?: Record<string, unknown> };
      const entry = pkg.bin?.rigc;
      if (entry !== undefined) owners.push(root);
      if (pkg.name === 'rig-c' || pkg.name === '@rig-c/core') cores.push({ name: pkg.name, root, entry });
      modules(join(path, 'node_modules'));
    }
  };
  modules(join(home, 'node_modules'));
  if (cores.length !== 1 || cores[0].name !== '@rig-c/core' || owners.length !== 1 || owners[0] !== cores[0].root)
    return 'SMOKE_ONE_CORE: required exactly one @rig-c/core and one rigc package owner; found cores ' + JSON.stringify(cores.map(c => c.name)) + ', rigc owners ' + owners.length;
  const core = cores[0];
  if (typeof core.entry !== 'string' || !isSmokePathInside(core.root, resolve(core.root, core.entry)))
    return 'SMOKE_ONE_CORE: @rig-c/core must declare a rigc entry inside its package';
  // POSIX installers link the selected command directly. Windows script/native launcher shapes
  // remain covered by the existing process and selected-launcher controls plus rigc --version.
  if (process.platform !== 'win32') {
    const bin = join(home, 'node_modules', '.bin', 'rigc');
    if (!existsSync(bin) || realpathSync.native(bin) !== realpathSync.native(resolve(core.root, core.entry)))
      return 'SMOKE_ONE_CORE: selected .bin/rigc does not target the unique @rig-c/core launcher';
  }
  return null;
}

/** Small generated controls; none of these mutations touches the source tree. */
export function checkCoreInstall(): void {
  const root = mkdtempSync(join(tmpdir(), 'parts-core-identity-'));
  const expect = (ok: boolean, name: string): void => {
    if (!ok) throw new Error(name);
    console.log('  PASS  ' + name);
  };
  const add = (home: string, name: string): string => {
    const pkg = join(home, 'node_modules', name);
    mkdirSync(join(pkg, 'bin'), { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name, version: '2.82.0', bin: { rigc: 'bin/rigc.cjs' } }));
    const entry = join(pkg, 'bin', 'rigc.cjs');
    writeFileSync(entry, '#!/usr/bin/env node\n');
    return entry;
  };
  const link = (home: string, entry: string): void => {
    if (process.platform === 'win32') return;
    const bin = join(home, 'node_modules', '.bin');
    mkdirSync(bin, { recursive: true });
    symlinkSync(relative(bin, entry), join(bin, 'rigc'));
  };
  try {
    const positive = join(root, 'scoped'); link(positive, add(positive, '@rig-c/core'));
    expect(coreInstallFault(positive) === null, 'SMOKE_ONE_CORE_SCOPED_CONTROL');
    const legacy = join(root, 'legacy'); link(legacy, add(legacy, 'rig-c'));
    expect(coreInstallFault(legacy)?.includes('SMOKE_ONE_CORE') === true, 'SMOKE_ONE_CORE_LEGACY_REFUSED');
    const both = join(root, 'both'); link(both, add(both, '@rig-c/core')); add(both, 'rig-c');
    expect(coreInstallFault(both)?.includes('SMOKE_ONE_CORE') === true, 'SMOKE_ONE_CORE_BOTH_NAMES_REFUSED');
    if (process.platform !== 'win32') {
      const wrong = join(root, 'wrong-bin'); add(wrong, '@rig-c/core');
      const foreign = join(wrong, 'foreign.cjs'); writeFileSync(foreign, ''); link(wrong, foreign);
      expect(coreInstallFault(wrong)?.includes('does not target') === true, 'SMOKE_ONE_CORE_WRONG_BIN_REFUSED');
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
}
