import { existsSync, readFileSync, statSync } from 'node:fs';
import type { mergeAlternateInputs } from './build-alternate-plan.ts';
import { scaleAlternateSkeleton } from './build-alternate-pose.ts';
import type { AlternateCliInput, AssembleStageInput } from './build-inputs.ts';
import { readSource } from './build-sources.ts';
import { partNameOk } from './config-check.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import type { Raster } from './raster/types.ts';
import { setFocusProblems } from './setfocus.ts';
import type { PosePoints } from './skeleton.ts';

function validPrefix(name: unknown): name is string {
  return typeof name === 'string' && partNameOk(name) && !name.includes('\0') && name.isWellFormed();
}

/** Direct callers bypass the CLI lexer. Check before merging by name can discard a row. */
export function alternateOverrides(input: AssembleStageInput): readonly AlternateCliInput[] {
  if (!('alts' in input)) return [];
  if (!Object.hasOwn(input, 'alts')) throw new PartsError([{ code: 'ASSEMBLE_ALT_INPUT', object: 'assemble.alts', detail: 'inherited list; declare the overrides on the input or omit them' }]);
  const rows = input.alts;
  if (rows === undefined) return [];
  if (!Array.isArray(rows)) throw new PartsError([{ code: 'ASSEMBLE_ALT_INPUT', object: 'assemble.alts', detail: `found ${typeof rows}; an array of alternate sets is required` }]);
  const problems: Problem[] = [];
  const seen = new Map<string, number>();
  for (let i = 0; i < rows.length; i++) {
    const row: AlternateCliInput | undefined = Object.hasOwn(rows, i) ? rows[i] : undefined;
    const at = `assemble.alts[${i}]`;
    if (typeof row !== 'object' || row === null || Array.isArray(row)) {
      problems.push({ code: 'ASSEMBLE_ALT_INPUT', object: at, detail: 'missing or malformed set; each index must hold its own alternate input object' });
      continue;
    }
    if (!Object.hasOwn(row, 'name') || !validPrefix(row.name)) {
      const found = !Object.hasOwn(row, 'name') ? 'no own name' : typeof row.name === 'string' ? JSON.stringify(row.name) : typeof row.name;
      problems.push({ code: 'ASSEMBLE_ALT_INPUT', object: `${at}.name`, detail: `found ${found}; supply a nonempty Unicode file prefix without a leading dot, slash, backslash or NUL` });
    } else {
      const previous = seen.get(row.name);
      if (previous !== undefined) problems.push({ code: 'ASSEMBLE_ALT_INPUT', object: `${at}.name`, detail: `set "${row.name}" repeats alts[${previous}]; supply one override per set` });
      else seen.set(row.name, i);
    }
    for (const key of ['source', 'full', 'head'] as const) {
      if (key === 'head' && !('head' in row)) continue;
      const own = Object.hasOwn(row, key);
      const path = own ? row[key] : undefined;
      if (own && key === 'head' && path === undefined) continue;
      if (typeof path === 'string' && path.length > 0 && !path.includes('\0')) continue;
      const found = !own ? 'no own path' : typeof path === 'string' ? JSON.stringify(path) : typeof path;
      problems.push({ code: 'ASSEMBLE_ALT_INPUT', object: `${at}.${key}`, detail: `found ${found}; supply a nonempty path without NUL bytes` });
    }
  }
  refuseIfAny(problems);
  return rows;
}

/** Read the alternate painting and optional pose before the stage opens its layers. */
export function readAlternateSource(
  alt: ReturnType<typeof mergeAlternateInputs>[number], src: Raster, painting: string, rigSize: readonly [number, number],
): { source: string; full: string; altSrc: Raster; altSkeleton?: PosePoints } | { problems: Problem[] } {
  if (!validPrefix(alt.name)) return { problems: [{ code: 'ASSEMBLE_ALT_INPUT', object: alt.at, detail: 'unsafe set name; supply a well-formed Unicode file prefix without NUL bytes' }] };
  if (alt.source === undefined || alt.full === undefined) {
    return { problems: [{
      code: 'ASSEMBLE_ALT_INPUT_PRESENT',
      object: alt.at,
      detail: 'is missing source or full; declare source and full on the alternate set in config.assemble.alternates, or supply --alt <name>=<source>:<full>[:<head>]',
    }] };
  }
  if (!existsSync(alt.source)) {
    return { problems: [{
      code: 'ASSEMBLE_ALT_INPUT_PRESENT',
      object: `${alt.source} (alternate set "${alt.name}")`,
      detail: 'no such file; the alternate painting is required',
    }] };
  }
  if (!existsSync(alt.full)) {
    return { problems: [{
      code: 'ASSEMBLE_ALT_INPUT_PRESENT',
      object: `${alt.full} (alternate set "${alt.name}")`,
      detail: 'no such file or directory; the alternate full run is required',
    }] };
  }
  if (alt.head !== undefined && !existsSync(alt.head)) {
    return { problems: [{
      code: 'ASSEMBLE_ALT_INPUT_PRESENT',
      object: `${alt.head} (alternate set "${alt.name}")`,
      detail: 'no such file or directory; the alternate head run is required when named',
    }] };
  }
  let altSkeleton: PosePoints | undefined;
  if (alt.skeleton !== undefined) {
    if (!existsSync(alt.skeleton) || !statSync(alt.skeleton).isFile()) {
      return { problems: [{
        code: 'ASSEMBLE_ALT_INPUT_PRESENT',
        object: `${alt.skeleton} (alternate set "${alt.name}")`,
        detail: 'no such file; the alternate pose skeleton is required when named',
      }] };
    }
    try {
      const rawSkel: unknown = JSON.parse(readFileSync(alt.skeleton, 'utf8'));
      const scaled = scaleAlternateSkeleton(rawSkel, rigSize);
      if (scaled === null) {
        return { problems: [{
          code: 'ASSEMBLE_ALT_SKELETON',
          object: `${alt.skeleton} (alternate set "${alt.name}")`,
          detail: 'must hold {"width": W, "height": H, "points": {…the 18 body-18 keypoints}}',
        }] };
      }
      altSkeleton = scaled;
    } catch (err) {
      return { problems: [{
        code: 'ASSEMBLE_ALT_SKELETON',
        object: `${alt.skeleton} (alternate set "${alt.name}")`,
        detail: `does not parse as JSON: ${(err as Error).message}`,
      }] };
    }
  }
  const altSrc = readSource(alt.source);
  if (altSrc.width !== src.width || altSrc.height !== src.height) {
    return { problems: [{
      code: 'ASSEMBLE_ALT_CANVAS_SIZE',
      object: `${alt.source} (alternate set "${alt.name}")`,
      detail: `is ${altSrc.width}x${altSrc.height}, while the primary painting ${painting} is ${src.width}x${src.height}; an alternate painting must share the primary painting's canvas size so its parts land in the same rig frame`,
    }] };
  }
  if (alt.focus !== undefined) {
    const invalidFocus = setFocusProblems(alt.focus, `${alt.at}.focus`, [altSrc.width, altSrc.height]);
    if (invalidFocus.length > 0) return { problems: invalidFocus };
  }
  return { source: alt.source, full: alt.full, altSrc, altSkeleton };
}
