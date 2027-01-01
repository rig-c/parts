import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePngBytes, encodePngBytes } from '../../src/raster/index.ts';
import { readParts, serializeParts } from '../../src/parts.ts';
import {
  compareExpected, firstKeyOutOfOrder, keyOrderDigest, machineClass, MACHINE_CLASS_FILE, machineClassLine,
  recordedKeyOrder,
} from '../../tools/expected_form.ts';
import { builtPartsOverPixels } from '../../tools/png_identity.ts';
import { noLeadInBuildSeamFault } from '../../tools/regenerate_examples.ts';
import type { FixtureCaseReporter } from '../../selftest.ts';

type LegacyFormDependencies = Pick<typeof import('../../selftest.ts'), 'ROOT' | 'refusals' | 'withoutAssemblyConfig'>;

// SHA-256 of the exact tracked validation manifests before assembly_config was inserted. The public
// examples' entries were retired by issue #1439: their parts.json is regenerated on Linux by
// tools/regenerate_examples.ts, held in content by its --check in CI and in form by EXP01.
const EXPECTED_PARTS_LEGACY_HASHES = new Map([
  ['fixtures/validation-inputs/expected/cloth/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/gesture/parts.json', 'a314ce7d8e0cfbd4a6b8a862f9de59a9684a02ca7626400d715a18257215ca7d'],
  ['fixtures/validation-inputs/expected/no-neck/parts.json', '156073edc68e28a673afb477230053b489de717cf4e834b16639f1c535b7e311'],
  ['fixtures/validation-inputs/expected/physics-driven/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/physics-mixed/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/physics/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/standard/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/structure/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/travel/parts.json', '7239884f86d5cc539fff0aa111fd18ce591ceb1220271dd676c9721c04c971b6'],
]);

export function expectedPartsLegacyCase(
  text: ReadonlyArray<readonly [string, string]>,
  say: FixtureCaseReporter,
  { ROOT, refusals, withoutAssemblyConfig }: LegacyFormDependencies,
): void {
  const files = text.filter(([file]) => /^fixtures\/validation-inputs\/expected\/[^/]+\/parts\.json$/.test(file));
  const missing = [...EXPECTED_PARTS_LEGACY_HASHES.keys()].filter(file => !files.some(([path]) => file === path));
  const keepsLegacyBytes = (body: string, sha256: string): boolean => {
    const stripped = withoutAssemblyConfig(body);
    return stripped !== body && createHash('sha256').update(stripped).digest('hex') === sha256;
  };
  const faults = [...missing.map(file => `${file}: missing snapshot`)];
  for (const [file, body] of files) {
    const expected = EXPECTED_PARTS_LEGACY_HASHES.get(file);
    if (expected === undefined) faults.push(`${file}: missing pre-migration hash`);
    else if (!keepsLegacyBytes(body, expected)) faults.push(`${file}: pre-migration bytes differ after stripping assembly_config`);
    else {
      const parsed = refusals(() => readParts(join(ROOT, file)));
      if (parsed !== null) faults.push(`${file}: ${parsed.message}`);
    }
  }
  const plantPath = 'fixtures/validation-inputs/expected/standard/parts.json';
  const plant = files.find(([file]) => file === plantPath)?.[1];
  const expected = EXPECTED_PARTS_LEGACY_HASHES.get(plantPath);
  const plantsRefused = plant !== undefined && expected !== undefined &&
    !keepsLegacyBytes(plant + '\n', expected) && !keepsLegacyBytes(withoutAssemblyConfig(plant), expected);
  say('TY1385_EXPECTED_PARTS_KEEP_PRE_MIGRATION_BYTES',
    faults.length === 0 && plantsRefused,
    `${files.length} expected validation manifests; ${faults.join(' | ') || 'all legacy hashes match'}; whitespace and missing field refused: ${plantsRefused}`,
    'Removing the assembly config record recovers the original file bytes. A whitespace change or removal of the record fails the same check.');
}

/** The expected parts.json and check.json files the regeneration tool writes (issue #1439). */
const EXPECTED_PARTS_FILE = /^(?:examples\/[^/]+\/expected(?:-wave)?|fixtures\/validation-inputs\/expected\/[^/]+)\/parts\.json$/;
const EXPECTED_CHECK_FILE = /^(?:examples\/[^/]+\/expected|fixtures\/validation-inputs\/expected\/[^/]+)\/check\.json$/;

/** A parts.json's form fault: null when the bytes are the writer's serialization of their own parse. */
function expectedPartsFormFault(file: string, body: string, at: string): string | null {
  let written: string;
  try { written = serializeParts(readParts(at)); }
  catch (e) { return `${file}: ${e instanceof Error ? e.message : String(e)}`; }
  if (written === body) return null;
  const key = firstKeyOutOfOrder(body, written);
  if (key !== null) return `${file}: key order is not the writer's; first key out of order ${key}`;
  const line = body.split('\n').findIndex((l, i) => l !== written.split('\n')[i]);
  return `${file}: bytes are not the writer's; line ${line + 1}`;
}

/** A check.json's form fault against its sidecar: null when the key order is the one the regeneration recorded and the indent is its writer's. */
function expectedCheckFormFault(file: string, body: string, sidecar: string | undefined): string | null {
  if (sidecar === undefined) return `${file}: no ${MACHINE_CLASS_FILE} beside it`;
  const recorded = recordedKeyOrder(sidecar);
  if (recorded === null) return `${file}: ${MACHINE_CLASS_FILE} is not the regeneration's one line`;
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch (e) { return `${file}: ${e instanceof Error ? e.message : String(e)}`; }
  const indent = file.startsWith('fixtures/') ? 2 : 1;
  if (`${JSON.stringify(parsed, null, indent)}\n` !== body) return `${file}: bytes are not JSON.stringify(parse, null, ${indent})`;
  const found = keyOrderDigest(body);
  return found === recorded ? null : `${file}: key order sha256 ${found} is not the ${recorded} the regeneration recorded (a key added, removed or moved by hand)`;
}

export function expectedFormCases(
  text: ReadonlyArray<readonly [string, string]>,
  say: FixtureCaseReporter,
  { ROOT, temp }: Pick<typeof import('../../selftest.ts'), 'ROOT' | 'temp'>,
): void {
  const byPath = new Map(text);
  const parts = text.filter(([f]) => EXPECTED_PARTS_FILE.test(f));
  const partsFaults = parts.flatMap(([f, body]) => { const fault = expectedPartsFormFault(f, body, join(ROOT, f)); return fault === null ? [] : [fault]; });
  // Plant: demo's parts.json with its first record's first two keys swapped.
  const plantFile = 'examples/demo/expected/parts.json';
  const plantBody = byPath.get(plantFile);
  let plantFault: string | null = null;
  if (plantBody !== undefined) {
    const doc = JSON.parse(plantBody) as { parts: Array<Record<string, unknown>> };
    const [k0, k1, ...rest] = Object.keys(doc.parts[0]);
    const swapped: Record<string, unknown> = { [k1]: doc.parts[0][k1], [k0]: doc.parts[0][k0] };
    for (const k of rest) swapped[k] = doc.parts[0][k];
    doc.parts[0] = swapped;
    const dir = temp('exp01-plant');
    try {
      const at = join(dir, 'parts.json');
      const planted = JSON.stringify(doc, null, 1) + '\n';
      writeFileSync(at, planted);
      // readParts reads the painting the manifest declares beside it.
      cpSync(join(ROOT, 'examples', 'demo', 'expected', 'painting_in_rig.png'), join(dir, 'painting_in_rig.png'));
      plantFault = expectedPartsFormFault(plantFile, planted, at);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  say('EXP01_EXPECTED_PARTS_ARE_THE_WRITERS_SERIALIZATION',
    parts.length >= 15 && partsFaults.length === 0 && plantFault !== null && plantFault.includes('first key out of order parts[0].'),
    `${parts.length} expected parts.json: ${partsFaults.join(' | ') || 'each is serializeParts(readParts(file))'}; planted key swap -> ${plantFault ?? 'not caught'}`,
    'issue #1439: an expected parts.json is the writer\'s bytes, so a hand edit that reorders, respaces or splices it is refused by name without a build; its values are held by the regeneration tool\'s --check');

  const checks = text.filter(([f]) => EXPECTED_CHECK_FILE.test(f));
  const sidecarOf = (f: string): string | undefined => byPath.get(f.replace(/check\.json$/, MACHINE_CLASS_FILE));
  const checkFaults = checks.flatMap(([f, body]) => { const fault = expectedCheckFormFault(f, body, sidecarOf(f)); return fault === null ? [] : [fault]; });
  const demoCheck = 'examples/demo/expected/check.json';
  const demoBody = byPath.get(demoCheck) ?? '{}';
  const spliceDoc = JSON.parse(demoBody) as Record<string, unknown>;
  spliceDoc.SPLICED_BY_HAND = { status: 'PASS' };
  const spliced = expectedCheckFormFault(demoCheck, JSON.stringify(spliceDoc, null, 1) + '\n', sidecarOf(demoCheck));
  const respaced = expectedCheckFormFault(demoCheck, JSON.stringify(JSON.parse(demoBody), null, 2) + '\n', sidecarOf(demoCheck));
  const fresh = expectedCheckFormFault(demoCheck, demoBody, machineClassLine(demoBody));
  say('EXP02_EXPECTED_CHECK_JSON_HOLDS_THE_WRITERS_KEY_ORDER',
    checks.length >= 14 && checkFaults.length === 0 && spliced !== null && spliced.includes('key order sha256') && respaced !== null && fresh === null,
    `${checks.length} expected check.json: ${checkFaults.join(' | ') || `each holds the key order its ${MACHINE_CLASS_FILE} records`}; planted top-level key -> ${spliced ?? 'not caught'}; respaced -> ${respaced ?? 'not caught'}`,
    'issue #1439: the sidecar records the sha256 of check.json\'s key paths as the regeneration wrote it, so a key spliced, dropped or moved by hand is refused without a build');

  // The --check comparison itself, on demo's tracked files against planted builds.
  const partsBody = byPath.get(plantFile) ?? '{"parts":[]}';
  const self = compareExpected(demoCheck, demoBody, demoBody, 'linux', true);
  const splice = compareExpected(demoCheck, demoBody, JSON.stringify(spliceDoc, null, 1) + '\n', 'linux', true);
  const staleDoc = JSON.parse(partsBody) as { parts: Array<{ opaque_px: number }> };
  const opaque = staleDoc.parts[0]?.opaque_px ?? 0;
  staleDoc.parts[0].opaque_px = opaque + 1;
  const stale = compareExpected(plantFile, JSON.stringify(staleDoc, null, 1) + '\n', partsBody, 'linux', true);
  const poseDoc = JSON.parse(demoBody) as { seam_scope: { domain: { states: Array<{ pose_sha256: string }> } } };
  poseDoc.seam_scope.domain.states[0].pose_sha256 = '0'.repeat(64);
  const posed = JSON.stringify(poseDoc, null, 1) + '\n';
  const serialize = (v: unknown): string => JSON.stringify(v, null, 1) + '\n';
  const poseLinux = compareExpected(demoCheck, demoBody, posed, 'linux', true, serialize);
  const poseMac = compareExpected(demoCheck, demoBody, posed, 'darwin', true, serialize);
  const ok = self.faults.length === 0 &&
    splice.faults.length === 1 && splice.faults[0].includes('SPLICED_BY_HAND: expected absent') &&
    stale.faults.length === 1 && stale.faults[0].includes(`parts[0].opaque_px: expected ${opaque + 1}, built ${opaque}`) &&
    poseLinux.faults.length === 1 && poseLinux.faults[0].includes('seam_scope.domain.states[0].pose_sha256') &&
    poseMac.faults.length === 0 && poseMac.machine.length === 1 && poseMac.machine[0].includes('differs by machine class: held to Linux') &&
    !machineClass('build.model_sha256', 'a', 'b') && !machineClass('parts[0].opaque_px', 1, 2);
  say('EXP03_THE_REGENERATION_CHECK_NAMES_A_SPLICE_A_STALE_VALUE_AND_A_MACHINE_CLASS_FIELD', ok,
    JSON.stringify({ self: self.faults.length, splice: splice.faults, stale: stale.faults, poseLinux: poseLinux.faults, poseMac: poseMac.machine }),
    'issue #1439: tools/regenerate_examples.ts --check fails a spliced key and a stale value by path with both values, fails a changed pose_sha256 on Linux and reports it as machine class, exit 0, on another platform');

  // Same values, other bytes: an expected file is held to the build's bytes, not to the tool's serializer (#1439 review).
  const respacedCheck = JSON.stringify(JSON.parse(demoBody), null, 2) + '\n';
  const indentLinux = compareExpected(demoCheck, respacedCheck, demoBody, 'linux', true, serialize);
  const indentMac = compareExpected(demoCheck, respacedCheck, demoBody, 'darwin', true, serialize);
  const partsRespaced = compareExpected(plantFile, JSON.stringify(JSON.parse(partsBody), null, '\t') + '\n', partsBody, 'linux', true);
  // A build the serializer does not reproduce (the writer changed its indent) with a machine-class difference.
  const posedWide = JSON.stringify(poseDoc, null, 2) + '\n';
  const otherWriter = compareExpected(demoCheck, demoBody, posedWide, 'darwin', true, serialize);
  const okBytes = indentLinux.faults.length === 1 && indentLinux.faults[0].includes('same values, other bytes than the build: line 2') &&
    indentMac.faults.length === 1 && indentMac.machine.length === 0 && indentMac.faults[0].includes('other bytes than the build') &&
    partsRespaced.faults.length === 1 && partsRespaced.faults[0].includes('other bytes than the build') &&
    otherWriter.faults.length === 1 && otherWriter.faults[0].includes('the serializer is not the writer on this build');
  say('EXP04_SAME_VALUES_IN_OTHER_BYTES_ARE_NOT_THE_BUILD', okBytes,
    JSON.stringify({ indentLinux: indentLinux.faults, indentMac: indentMac.faults, partsRespaced: partsRespaced.faults, otherWriter: otherWriter.faults }),
    'issue #1439 review: with no value difference the bytes are compared with the build\'s, on every platform; with machine-class differences only, the serializer must first reproduce the built bytes');

  // Issue #1740: demo's tracked painting against itself with one channel of one pixel a level off, as a file and through parts.json.
  const paintingFile = 'examples/demo/expected/painting_in_rig.png';
  const paintingBytes = new Uint8Array(readFileSync(join(ROOT, paintingFile)));
  const offRaster = decodePngBytes(paintingBytes, paintingFile);
  const reencoded = encodePngBytes(offRaster);
  offRaster.data[0] ^= 1;
  const offBytes = encodePngBytes(offRaster);
  const recorded = (JSON.parse(partsBody) as { painting_in_rig: { sha256: string } }).painting_in_rig.sha256;
  const boundTo = (painting: Uint8Array): string => partsBody.replace(recorded, createHash('sha256').update(painting).digest('hex'));
  const againstParts = (painting: Uint8Array): string[] => compareExpected(plantFile, partsBody,
    builtPartsOverPixels({ json: partsBody, painting: paintingBytes }, { json: boundTo(painting), painting }), 'linux', true).faults;
  const samePng = compareExpected(paintingFile, paintingBytes, reencoded, 'linux', false).faults, offPng = compareExpected(paintingFile, paintingBytes, offBytes, 'linux', false).faults;
  const sameParts = againstParts(reencoded), offParts = againstParts(offBytes);
  say('EXP05_AN_EXPECTED_PAINTING_AND_ITS_RECORDED_HASH_ARE_HELD_TO_THE_PIXELS',
    samePng.length === 0 && sameParts.length === 0 && offPng.length === 1 && offPng[0].includes('pixels differ') &&
      offParts.length === 1 && offParts[0].includes('painting_in_rig.sha256: expected'),
    JSON.stringify({ reencodedSameBytes: Buffer.from(reencoded).equals(Buffer.from(paintingBytes)), samePng, sameParts, offPng, offParts }),
    'issue #1740: the package\'s own encoding of the expected pixels is no difference, and one changed pixel is named in the PNG and in parts.json');

  const trackedExampleLoopSeams = text.filter(([f]) => f.startsWith('examples/') && f.includes('loop-seam'));
  const seamCheckDir = temp('exp1699-seam');
  let cleanOutFault: string | null = 'not run';
  let plantedDirFault: string | null = null;
  let plantedRunFault: string | null = null;
  try {
    const cleanDir = join(seamCheckDir, 'clean');
    mkdirSync(cleanDir, { recursive: true });
    writeFileSync(join(cleanDir, 'build-run.json'), JSON.stringify({ outputs: [{ path: 'parts.json', sha256: '0'.repeat(64) }] }));
    cleanOutFault = noLeadInBuildSeamFault('demo', cleanDir);

    const plantedDir = join(seamCheckDir, 'planted-dir');
    mkdirSync(join(plantedDir, 'loop-seam'), { recursive: true });
    writeFileSync(join(plantedDir, 'loop-seam', 'receipt.json'), '{}\n');
    plantedDirFault = noLeadInBuildSeamFault('demo', plantedDir);

    const plantedRun = join(seamCheckDir, 'planted-run');
    mkdirSync(plantedRun, { recursive: true });
    writeFileSync(join(plantedRun, 'build-run.json'), JSON.stringify({ outputs: [{ path: 'loop-seam/first.png', sha256: '0'.repeat(64) }] }));
    plantedRunFault = noLeadInBuildSeamFault('demo', plantedRun);
  } finally {
    rmSync(seamCheckDir, { recursive: true, force: true });
  }
  say(
    'EXP1699_PUBLIC_EXAMPLE_BUILDS_WITHOUT_LEAD_IN_FORBID_LOOP_SEAM_OUTPUTS',
    trackedExampleLoopSeams.length === 0 &&
      cleanOutFault === null &&
      plantedDirFault?.includes('build wrote loop-seam/ without --lead-in') === true &&
      plantedRunFault?.includes('build-run.json outputs[] names loop-seam/first.png without --lead-in') === true,
    `tracked example loop-seam files: ${trackedExampleLoopSeams.length}; clean out -> ${cleanOutFault ?? 'null'}; planted loop-seam/ -> ${plantedDirFault ?? 'missed'}; planted build-run.json output -> ${plantedRunFault ?? 'missed'}`,
    'issue #1699: public example builds run without --lead-in, so tools/regenerate_examples.ts --check holds their expected files byte-identical and refuses any unsolicited loop-seam/ directory or build-run.json entry',
  );
}
