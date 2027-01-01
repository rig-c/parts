/** Draft-to-draft difference report between two assemble or build outputs (issue #1369). */
import { writeFileSync } from 'node:fs';
import { PartsError, type Problem } from './errors.ts';
import { partImageReference, readParts, readPartsManifest } from './parts.ts';
import type { DiffDraftsReport } from './diffdrafts-contract.ts';
import { readSideDirectory } from './diffdrafts-directory.ts';
import { measureDiffDrafts } from './diffdrafts-measure.ts';
import { pathExistsOrLink, physicalPath, withinPath } from './diffdrafts-paths.ts';

export { DIFF_DRAFTS_SPEC } from './diffdrafts-contract.ts';
export type {
  DiffDraftSideSummary, DiffDraftBox, DiffDraftBounds, DiffDraftPixels, DiffDraftPartSide, DiffDraftPartStatus,
  DiffDraftPart, DiffDraftsSummary, DiffDraftsReport, DiffDraftPartInput, DiffDraftSideInput,
} from './diffdrafts-contract.ts';
export { compareRigPixels, cropPixelsEqual } from './diffdrafts-pixels.ts';
export { measureDiffDrafts } from './diffdrafts-measure.ts';

export function serializeDiffDrafts(report: DiffDraftsReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/** CLI adapter: read two assemble or build outputs, refuse any invalid input or output collision once, and write rig-parts-draft-diff/1. */
export function diffDraftsCommand(args: string[]): DiffDraftsReport {
  const allowed = ['--left', '--right', '--out'];
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    const value = args[i + 1];
    if (!allowed.includes(key) || flags.has(key) || value === undefined || value.startsWith('--')) {
      throw new PartsError([{ code: 'DIFF_DRAFTS_INPUT', object: 'arguments', detail: `requires unique ${allowed.join(', ')} flags with values; found ${key}` }]);
    }
    if (value.trim().length === 0) {
      throw new PartsError([{ code: 'DIFF_DRAFTS_INPUT', object: key, detail: `is ${JSON.stringify(value)}; a nonempty path is required` }]);
    }
    flags.set(key, value);
  }
  const missing: Problem[] = [];
  for (const key of allowed) {
    if (!flags.has(key)) missing.push({ code: 'DIFF_DRAFTS_INPUT', object: key, detail: 'is missing; an explicit path is required' });
  }
  if (missing.length > 0) throw new PartsError(missing);

  const leftDir = flags.get('--left')!;
  const rightDir = flags.get('--right')!;
  const outPath = flags.get('--out')!;

  const problems: Problem[] = [];
  if (pathExistsOrLink(outPath)) {
    problems.push({
      code: 'DIFF_DRAFTS_OUT',
      object: '--out',
      detail: `${outPath} already exists; a fresh output file path that does not exist is required`,
    });
  }
  const realOut = physicalPath(outPath);
  const realLeft = physicalPath(leftDir);
  const realRight = physicalPath(rightDir);
  if (withinPath(realLeft, realOut)) {
    problems.push({
      code: 'DIFF_DRAFTS_OUT',
      object: '--out',
      detail: `${outPath} is inside --left (${leftDir}); an output file path outside both input directories is required`,
    });
  }
  if (withinPath(realRight, realOut)) {
    problems.push({
      code: 'DIFF_DRAFTS_OUT',
      object: '--out',
      detail: `${outPath} is inside --right (${rightDir}); an output file path outside both input directories is required`,
    });
  }

  const readers = { partImageReference, readParts, readPartsManifest };
  const leftLoaded = readSideDirectory(leftDir, '--left', problems, readers);
  const rightLoaded = readSideDirectory(rightDir, '--right', problems, readers);

  if (leftLoaded.partsFile !== null && rightLoaded.partsFile !== null) {
    const [lW, lH] = leftLoaded.partsFile.rig_size;
    const [rW, rH] = rightLoaded.partsFile.rig_size;
    if (lW !== rW || lH !== rH) {
      problems.push({
        code: 'DIFF_DRAFTS_CANVAS',
        object: 'canvas',
        detail: `left is ${lW}x${lH} and right is ${rW}x${rH}; identical rig_size dimensions are required because the two outputs are not drafts of one rig`,
      });
    }
  }

  if (problems.length > 0) throw new PartsError(problems);

  const report = measureDiffDrafts(leftLoaded.input!, rightLoaded.input!);
  try {
    writeFileSync(outPath, serializeDiffDrafts(report), { flag: 'wx' });
  } catch (err) {
    throw new PartsError([
      {
        code: 'DIFF_DRAFTS_OUT',
        object: '--out',
        detail: `cannot write ${outPath}: ${JSON.stringify(err instanceof Error ? err.message : err)}; a fresh writable output file path is required`,
      },
    ]);
  }
  return report;
}
