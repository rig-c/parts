import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { foldName, PartsError, type Problem } from './errors.ts';
import type { partImageReference, PartsFile, readParts, readPartsManifest } from './parts.ts';
import { decodePngBytes } from './raster/png.ts';
import type { Raster } from './raster/types.ts';
import type { DiffDraftPartInput, DiffDraftSideInput } from './diffdrafts-contract.ts';
import { isDirectory, isRegularFile, physicalPath, withinPath } from './diffdrafts-paths.ts';

interface DraftReaders {
  partImageReference: typeof partImageReference;
  readParts: typeof readParts;
  readPartsManifest: typeof readPartsManifest;
}

const sha256Hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

interface ResolvedDraftLayout {
  partsJsonPath: string;
  partsBaseDir: string;
  recompositePath: string;
  recompositeLabel: string;
}

function resolveDraftLayout(dir: string, flag: '--left' | '--right', problems: Problem[]): ResolvedDraftLayout | null {
  if (!isDirectory(dir)) {
    problems.push({
      code: 'DIFF_DRAFTS_INPUT',
      object: flag,
      detail: `${dir} is not a directory; an assemble or build output directory holding parts.json or rig/parts.json is required`,
    });
    return null;
  }
  const buildManifest = join(dir, 'parts.json');
  const assembleManifest = join(dir, 'rig', 'parts.json');
  const hasBuild = isRegularFile(buildManifest);
  const hasAssemble = isRegularFile(assembleManifest);
  if (!hasBuild && !hasAssemble) {
    problems.push({
      code: 'DIFF_DRAFTS_INPUT',
      object: flag,
      detail: `${dir} holds neither parts.json (build layout) nor rig/parts.json (assemble layout); an assemble or build output directory is required`,
    });
    return null;
  }
  if (hasBuild && hasAssemble) {
    problems.push({
      code: 'DIFF_DRAFTS_INPUT',
      object: flag,
      detail: `${dir} holds both parts.json and rig/parts.json; a single assemble or build output layout is required`,
    });
    return null;
  }
  return hasBuild
    ? {
        partsJsonPath: buildManifest,
        partsBaseDir: dir,
        recompositePath: join(dir, 'recomposite_rig.png'),
        recompositeLabel: 'recomposite_rig.png',
      }
    : {
        partsJsonPath: assembleManifest,
        partsBaseDir: join(dir, 'rig'),
        recompositePath: join(dir, 'render', 'recomposite_rig.png'),
        recompositeLabel: 'render/recomposite_rig.png',
      };
}

/** Follow a local alias only when its target stays inside this draft. */
function containedFile(path: string, root: string, object: string, problems: Problem[]): string | null {
  const target = physicalPath(path);
  if (withinPath(root, target)) return target;
  problems.push({
    code: 'DIFF_DRAFTS_INPUT', object,
    detail: `${path} resolves to ${target}; a file inside the draft directory ${root} is required`,
  });
  return null;
}

export function readSideDirectory(
  dir: string, flag: '--left' | '--right', problems: Problem[], readers: DraftReaders,
): { partsFile: PartsFile | null; input: DiffDraftSideInput | null } {
  const root = physicalPath(dir);
  const layout = resolveDraftLayout(root, flag, problems);
  if (layout === null) return { partsFile: null, input: null };

  const manifest = containedFile(layout.partsJsonPath, root, `${flag} parts.json`, problems);
  let partsBytes: Uint8Array | null = null;
  let partsFile: PartsFile | null = null;
  if (manifest !== null) {
    try {
      partsBytes = new Uint8Array(readFileSync(manifest));
    } catch (err) {
      problems.push({
        code: 'DIFF_DRAFTS_INPUT',
        object: `${flag} parts.json`,
        detail: `cannot read ${layout.partsJsonPath}: ${JSON.stringify(err instanceof Error ? err.message : err)}; readable parts.json bytes are required`,
      });
    }

    try {
      const parsed = readers.readPartsManifest(layout.partsJsonPath);
      const painting = parsed.painting_in_rig;
      if (painting === undefined) partsFile = parsed;
      else if (containedFile(join(layout.partsBaseDir, painting.path), root, `${flag} ${painting.path}`, problems) !== null) {
        partsFile = readers.readParts(layout.partsJsonPath);
      }
    } catch (err) {
      if (err instanceof PartsError) problems.push(...err.problems);
      else {
        problems.push({
          code: 'DIFF_DRAFTS_INPUT',
          object: `${flag} parts.json`,
          detail: `cannot parse ${layout.partsJsonPath}: ${JSON.stringify(err instanceof Error ? err.message : err)}; a valid parts.json is required`,
        });
      }
    }
  }

  let recomposite: Raster | null = null;
  let compositeBytes: Uint8Array | null = null;
  if (!isRegularFile(layout.recompositePath)) {
    problems.push({
      code: 'DIFF_DRAFTS_INPUT',
      object: `${flag} ${layout.recompositeLabel}`,
      detail: `${layout.recompositePath} is missing; ${layout.recompositeLabel} from the assemble or build output is required`,
    });
  } else {
    const target = containedFile(layout.recompositePath, root, `${flag} ${layout.recompositeLabel}`, problems);
    try {
      if (target !== null) {
        const bytes = new Uint8Array(readFileSync(target));
        compositeBytes = bytes;
        recomposite = decodePngBytes(bytes, layout.recompositePath);
      }
    } catch (err) {
      problems.push({
        code: 'DIFF_DRAFTS_INPUT',
        object: `${flag} ${layout.recompositeLabel}`,
        detail: `cannot decode PNG ${layout.recompositePath}: ${JSON.stringify(err instanceof Error ? err.message : err)}; valid PNG bytes are required`,
      });
    }
  }

  if (partsFile !== null && recomposite !== null) {
    const [W, H] = partsFile.rig_size;
    if (recomposite.width !== W || recomposite.height !== H) {
      problems.push({
        code: 'DIFF_DRAFTS_INPUT',
        object: `${flag} ${layout.recompositeLabel}`,
        detail: `is ${recomposite.width}x${recomposite.height}; parts.json rig_size ${W}x${H} is required`,
      });
    }
  }

  const partInputs: DiffDraftPartInput[] = [];
  if (partsFile !== null) {
    const declared = new Map<string, string>();
    for (const record of partsFile.parts) {
      const rel = readers.partImageReference(record).path;
      const object = `${flag} part "${record.name}"`;
      const key = foldName(rel);
      const previous = declared.get(key);
      if (previous !== undefined) {
        problems.push({
          code: 'DIFF_DRAFTS_INPUT', object,
          detail: `${rel} also names the image for "${previous}"; each part requires a unique PNG reference`,
        });
        continue;
      }
      declared.set(key, record.name);
      const fullPath = join(layout.partsBaseDir, rel);
      if (!isRegularFile(fullPath)) {
        problems.push({
          code: 'DIFF_DRAFTS_INPUT',
          object,
          detail: `${fullPath} is missing; ${rel} matching parts.json is required`,
        });
        continue;
      }
      const target = containedFile(fullPath, root, object, problems);
      if (target === null) continue;
      try {
        const bytes = new Uint8Array(readFileSync(target));
        const image = decodePngBytes(bytes, fullPath);
        if (image.width !== record.w || image.height !== record.h) {
          problems.push({
            code: 'DIFF_DRAFTS_INPUT',
            object,
            detail: `${rel} is ${image.width}x${image.height}; parts.json box ${record.w}x${record.h} is required`,
          });
          continue;
        }
        partInputs.push({ record, sha256: sha256Hex(bytes), image });
      } catch (err) {
        problems.push({
          code: 'DIFF_DRAFTS_INPUT',
          object,
          detail: `cannot decode PNG ${fullPath}: ${JSON.stringify(err instanceof Error ? err.message : err)}; valid PNG bytes are required`,
        });
      }
    }
  }

  if (partsBytes === null || partsFile === null || compositeBytes === null || recomposite === null || partInputs.length !== partsFile.parts.length) {
    return { partsFile, input: null };
  }

  return {
    partsFile,
    input: {
      partsSha256: sha256Hex(partsBytes),
      compositeSha256: sha256Hex(compositeBytes),
      rigSize: partsFile.rig_size,
      parts: partInputs,
      recomposite,
    },
  };
}
