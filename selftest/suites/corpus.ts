import { readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { validationInput } from '../../fixtures/validation_cache.ts';
import type { CorpusSuiteDependencies } from '../../selftest.ts';
import { readWrapperLayers } from '../../src/layers.ts';
import { readParts } from '../../src/parts.ts';
import { counter, section } from '../support.ts';

function findFiles(dir: string, name: string, depth: number, out: string[] = []): string[] {
  if (depth < 0) return out;
  for (const entry of readdirSync(dir).sort()) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) findFiles(p, name, depth - 1, out);
    else if (entry === name) out.push(p);
  }
  return out;
}

/** How deep under the corpus root a `layers.json` or `parts.json` is looked for. */
const CORPUS_DEPTH = 6;

export function runCorpusSuite(
  dir: string | null,
  { ROOT, runValidationReaderProbe, sampleBuild, temp, validationHole }: CorpusSuiteDependencies,
): number | null {
  section('corpus: real See-through output (extra, read only)');
  const input = validationInput(ROOT);
  if (dir === null && input === null) return validationHole('corpus');
  const { say, bad } = counter();
  if (input !== null) {
    const built = sampleBuild();
    if (built === null) throw new Error('sample disappeared');
    const scratch = temp('sample-corpus');
    try { runValidationReaderProbe(input, built.out, scratch, say); }
    finally { rmSync(scratch, { recursive: true, force: true }); }
  }
  if (dir === null) return bad();
  const manifests = findFiles(dir, 'layers.json', CORPUS_DEPTH);
  const partsFiles = findFiles(dir, 'parts.json', CORPUS_DEPTH);
  let layers = 0;
  const failed: string[] = [];
  for (const m of manifests) {
    try {
      layers += readWrapperLayers(m).layers.length;
    } catch (err) {
      failed.push(`${relative(dir, m)}: ${(err as Error).message.split('\n')[0]}`);
    }
  }
  say(
    'CO01_EVERY_LAYER_SET_UNDER_THE_CORPUS_READS_GREEN',
    manifests.length > 0 && failed.length === 0,
    manifests.length === 0
      ? `no layers.json within ${CORPUS_DEPTH} levels of ${dir}, so the corpus named here holds nothing this suite reads`
      : `${manifests.length - failed.length} of ${manifests.length} layer set(s) read, ${layers} layer(s)${failed.length > 0 ? `; refused: ${failed.join(' | ')}` : ''}`,
    'the fixtures stand in for real output; this is the question only real output answers — does the reader accept what See-through actually wrote?',
  );
  const partsFailed: string[] = [];
  for (const p of partsFiles) {
    try {
      readParts(p);
    } catch (err) {
      partsFailed.push(`${relative(dir, p)}: ${(err as Error).message.split('\n')[0]}`);
    }
  }
  say(
    'CO02_EVERY_PARTS_JSON_UNDER_THE_CORPUS_READS_GREEN',
    partsFailed.length === 0,
    `${partsFiles.length - partsFailed.length} of ${partsFiles.length} parts.json read${partsFailed.length > 0 ? `; refused: ${partsFailed.join(' | ')}` : ''}`,
    'a parts.json the reference wrote is the contract this port has to keep reading; zero files is reported rather than failed, because a corpus may hold only layers',
  );
  return bad();
}
