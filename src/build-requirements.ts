import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { PartsError } from './errors.ts';

/** The requirements file build's check reads (issue #556): `read` is where it is opened, `recorded` what `check.json` names it by. */
export interface BuildRequirements {
  read: string;
  recorded: string;
}

/**
 * Which requirements file a build reads (issue #556): the `--requirements`
 * flag as typed, else `config.requirements` resolved against the config's
 * directory and recorded as declared, else none. Both given, they must name
 * one file — the same path once resolved, or a file of the same bytes — and the
 * declaration is the one read and recorded, so the build writes what a rebuild
 * from the config alone writes; two files of different bytes are
 * `BUILD_REQUIREMENTS_CONFLICT`, naming both.
 */
export function buildRequirements(flag: string | undefined, declared: string | undefined, configPath: string): BuildRequirements | null {
  if (declared === undefined) return flag === undefined ? null : { read: flag, recorded: flag };
  const fromConfig = resolve(dirname(resolve(configPath)), declared);
  if (flag === undefined || resolve(flag) === fromConfig) return { read: fromConfig, recorded: declared };
  const digestOf = (path: string): string | null => (existsSync(path) && statSync(path).isFile() ? createHash('sha256').update(readFileSync(path)).digest('hex') : null);
  const flagDigest = digestOf(resolve(flag));
  const configDigest = digestOf(fromConfig);
  if (flagDigest !== null && flagDigest === configDigest) return { read: fromConfig, recorded: declared };
  const shown = (d: string | null): string => (d === null ? 'no such file' : `sha256 ${d.slice(0, 16)}`);
  throw new PartsError([
    {
      code: 'BUILD_REQUIREMENTS_CONFLICT',
      object: `--requirements ${flag} and config.requirements "${declared}"`,
      detail: `the flag names ${resolve(flag)} (${shown(flagDigest)}) and the config declares ${fromConfig} (${shown(configDigest)}). assemble and build read one requirements file, the one config.requirements names, so the flag must name the same file (the same resolved file, or a file of the same bytes) — drop the flag to read the config's file, or point config.requirements at the flag's`,
    },
  ]);
}

/**
 * Issue #1418: `assemble` and `build` read a region take's tolerance and the
 * busy-visible figure mask from the `--requirements` file, while
 * `assembly_config` reads `config.requirements` only. So when `reaching` names
 * a field of that file that assembly uses, the flag must name the file the
 * config declares: the same file once resolved (the flag against the current
 * directory, the declaration against the config's directory), or a file of the
 * same bytes, the rule {@link buildRequirements} holds. With no declaration it
 * is `ASSEMBLE_REQUIREMENTS_UNDECLARED`; two different files are
 * `BUILD_REQUIREMENTS_CONFLICT`, naming the fields. A flag none of whose
 * content reaches assembly is not judged here.
 */
export function refuseUnnamedAssemblyRequirements(flag: string | undefined, declared: string | undefined, configPath: string, reaching: readonly string[]): void {
  if (flag === undefined || reaching.length === 0) return;
  const fields = reaching.join(' and ');
  if (declared === undefined) {
    const path = resolve(flag);
    const digest = existsSync(path) && statSync(path).isFile() ? `sha256 ${createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 16)}` : 'no such file';
    throw new PartsError([{
      code: 'ASSEMBLE_REQUIREMENTS_UNDECLARED',
      object: `--requirements ${flag}`,
      detail: `${path} (${digest}) gives assembly ${fields}, and config.requirements is absent; assembly_config reads only config.requirements, so a file that reaches assembly must be named there — add "requirements": ${JSON.stringify(relative(dirname(resolve(configPath)), path).split(sep).join('/'))} to ${configPath}`,
    }]);
  }
  try { buildRequirements(flag, declared, configPath); } catch (error) {
    if (!(error instanceof PartsError)) throw error;
    throw new PartsError(error.problems.map(problem => ({ ...problem, detail: `${problem.detail}; the flag's file gives assembly ${fields}` })));
  }
}
