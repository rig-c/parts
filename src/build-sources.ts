import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import type { AssembleResult } from './assemble.ts';
import type { AssemblyLimb } from './assembly-reading.ts';
import type { Cut } from './config.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { type LayerSet, readLayers, type WrapperReadings } from './layers.ts';
import type { OccluderPlateRecord } from './parts.ts';
import { PartVisibility } from './partvisibility.ts';
import { encodePngBytes, readPng } from './raster/png.ts';
import type { Raster } from './raster/types.ts';
import type { SourceCoverSet } from './sourcecover.ts';
import { readRunVisibility } from './visibility.ts';

/** The painting, refused by name when it is missing or is not a PNG. */
export function readSource(path: string): Raster {
  if (!existsSync(path)) {
    throw new PartsError([{ code: 'ASSEMBLE_SOURCE_PRESENT', object: path, detail: 'no such file; the painting the two runs were made from is required' }]);
  }
  try {
    return readPng(path);
  } catch (err) {
    throw new PartsError([{ code: 'ASSEMBLE_SOURCE_DECODES', object: path, detail: `${(err as Error).message}; a PNG is required` }]);
  }
}

export type BuildWrapperRole = 'full' | 'head' | `alt[${number}].full` | `alt[${number}].head`;

export interface AssembleWrapperReadings {
  full: WrapperReadings;
  head: WrapperReadings;
  alts?: Array<{ full: WrapperReadings; head: WrapperReadings }>;
  route?: import('./runstamp.ts').PartsRoute;
}

/** Use the stage's actual inputs. Single-run wrappers without a PSD export declaration remain ambiguous. */
export function measuredPartsRoute(runs: ReturnType<typeof readRuns>, full?: WrapperReadings): AssembleWrapperReadings['route'] {
  if (runs.single) return runs.full.form === 'psd' || full?.exportedFromPsd === true ? 'layered-file' : undefined;
  const numericWrapper = (set: LayerSet): boolean =>
    set.form === 'wrapper' && set.layers.some(layer => layer.depth !== null);
  if (runs.visibility !== undefined || numericWrapper(runs.full) || numericWrapper(runs.head)) return 'see-through';
}

/**
 * Read both runs, collecting the refusals of both before throwing. With no
 * head run (`head` null, issue #359) the full run is read once and stands for
 * both, and `single` says so: the stage then holds it to `checkSingleRun`.
 */
export function readRuns(full: string, head: string | null, recordVisibility = false, wrapperReadings?: Record<'full' | 'head', WrapperReadings>): {
  full: LayerSet; head: LayerSet; single: boolean; visibility?: PartVisibility;
} {
  const problems: Problem[] = [];
  let recorded: ReturnType<typeof readRunVisibility>;
  const one = (path: string, verify: boolean, readings?: WrapperReadings): LayerSet | null => {
    try {
      if (verify && !/\.psd$/i.test(path) && existsSync(path)) {
        const isDirectory = statSync(path).isDirectory();
        const wrapperDir = isDirectory ? path : basename(path) === 'layers.json' ? dirname(path) : undefined;
        if (wrapperDir !== undefined) {
          recorded = readRunVisibility(wrapperDir, readings);
          if (recorded !== undefined) {
            // Visibility takes the wrapper directory even when the CLI names its manifest.
            if (readings?.manifest !== undefined) readings.manifest.givenAsDirectory = isDirectory;
            return recorded.set;
          }
        }
      }
      return readLayers(path, undefined, readings);
    } catch (err) {
      if (err instanceof PartsError) {
        problems.push(...err.problems);
        return null;
      }
      throw err;
    }
  };
  const f = one(full, recordVisibility, wrapperReadings?.full);
  const h = head === null ? f : one(head, false, wrapperReadings?.head);
  if (problems.length > 0) throw new PartsError(problems);
  const runs = { full: f as LayerSet, head: h as LayerSet, single: head === null };
  if (recorded === undefined) return runs;
  const visibility = new PartVisibility();
  const { manifest, masks } = recorded;
  const byTag = new Map(manifest.layers.map((layer, i) => [layer.tag, masks[i]]));
  for (const layer of [...runs.full.layers, ...runs.full.hidden]) {
    visibility.layer(layer.pixels, `full:${layer.name}`, byTag.get(layer.name));
  }
  if (!runs.single) for (const layer of [...runs.head.layers, ...runs.head.hidden]) visibility.layer(layer.pixels, `head:${layer.name}`);
  return { ...runs, visibility };
}

/**
 * Each limb segment's `cap` image (issue #349), read from its path relative to
 * the config's directory and keyed `<limb>/<segment index>`. Every one is read
 * before one refusal names them all: no such file
 * (`ASSEMBLE_LIMB_CAP_PRESENT`), or a file that does not decode as a PNG
 * (`ASSEMBLE_LIMB_CAP_DECODES`). The stage holds the image to the cap's box.
 */
export function readCaps(configPath: string, limbs: Readonly<Record<string, AssemblyLimb>>): Map<string, Raster> {
  const problems: Problem[] = [];
  const out = new Map<string, Raster>();
  for (const [l, limb] of Object.entries(limbs)) {
    limb.segments.forEach((sg, k) => {
      if (sg.cap === undefined) return;
      const file = resolve(dirname(resolve(configPath)), sg.cap);
      const object = `config.limbs.${l}.segments[${k}].cap (part "${sg.part}")`;
      if (!existsSync(file) || !statSync(file).isFile()) {
        problems.push({ code: 'ASSEMBLE_LIMB_CAP_PRESENT', object, detail: `names ${file}, which is no such file; a PNG of the cap, its path relative to the config's directory, is required` });
        return;
      }
      try {
        out.set(`${l}/${k}`, readPng(file));
      } catch (err) {
        problems.push({ code: 'ASSEMBLE_LIMB_CAP_DECODES', object, detail: `${file}: ${(err as Error).message.split('\n')[0]}; a PNG is required` });
      }
    });
  }
  refuseIfAny(problems);
  return out;
}

export function verifyUnderPlateMasks(
  result: AssembleResult,
  cuts: readonly Cut[],
  plates: ReadonlyArray<OccluderPlateRecord | null>,
  cutsAt = 'config.assemble.cuts',
): Problem[] {
  const problems: Problem[] = [];
  const masks = result.cutFillMasks ?? [];
  cuts.forEach((q, i) => {
    const plate = plates[i] ?? null;
    if (plate === null) return;
    const entry = masks[i];
    const maskBytes = encodePngBytes(entry.mask);
    const maskSha = createHash('sha256').update(maskBytes).digest('hex');
    if (plate.occluder_sha256 !== maskSha) {
      problems.push({
        code: 'ASSEMBLE_UNDER_PLATE_MASK',
        object: `${cutsAt}[${i}].under (part "${q.into}")`,
        detail: `cut ${i} ("${q.into}") receipt ${plate.receipt} records occluder.sha256 ${plate.occluder_sha256}, while the fill mask derived from the current cut is ${maskSha}; re-run rig-parts assemble --emit-fill-masks then rig-parts comfy plate --mode occluder`,
      });
      return;
    }
    const row = result.parts.cut_ownership?.find((r) => r.into === q.into);
    if (row !== undefined) row.under_plate = plate;
  });
  return problems;
}

/** Bind the pure owner reading to the exact stage inputs. */
export function sourceCoverSet(result: AssembleResult, set: string | null, painting: string,
  runs: ReturnType<typeof readRuns>, wrapperReadings?: Record<'full' | 'head', WrapperReadings>): SourceCoverSet {
  const inputs: SourceCoverSet['inputs'] = [];
  for (const run of (runs.single ? ['full'] : ['full', 'head']) as Array<'full' | 'head'>) {
    const layers = runs[run];
    inputs.push({ run, file: basename(layers.source),
      sha256: wrapperReadings?.[run].manifest?.sha256 ?? createHash('sha256').update(readFileSync(layers.source)).digest('hex'),
      layers: layers.layers.map(layer => ({ layer: layer.name,
        image: layer.file === null ? null : relative(dirname(layers.source), layer.file).split(sep).join('/') })) });
  }
  return { set, painting_sha256: createHash('sha256').update(readFileSync(painting)).digest('hex'),
    grid: result.parts.rig_size, inputs, ...result.sourceCover,
    inherited_parts: [], hidden_parts: [],
    output_assets: result.parts.parts.map(part => ({ part: part.name, image: `${part.name}.png` })) };
}
