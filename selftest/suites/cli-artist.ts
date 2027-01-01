import { type counter } from '../support.ts';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { artistConfig, writeArtistFixture } from '../../fixtures/artist.ts';
import { layerSetDiff, readPsdLayers, readWrapperLayers, templatePsdBytes } from '../../src/layers.ts';
import { ROOT, runCli, temp } from '../../selftest.ts';

export function runArtistCliCases(say: ReturnType<typeof counter>['say']): void {
  const dir = temp('cli');
  try {
    // CL169 — issue #359: the artist route from the command line. `layers --export` writes the wrapper form and says it
    // read it back; `layers` on the PSD says once that it carries no depth; `layers --template` writes the bytes
    // templatePsdBytes writes; --template without --canvas, --canvas without --template and --template beside a path
    // are usage errors that write nothing; `assemble --propose-plan` with no --head prints every row from the full run.
    const artCl = join(dir, 'cl-artist');
    writeArtistFixture(artCl);
    const psd = join(artCl, 'art.psd');
    const shownArt = runCli(['layers', psd]);
    const exported = runCli(['layers', '--export', join(artCl, 'work'), psd]);
    const tplPath = join(artCl, 'tpl', 'art.psd');
    const tpl = runCli(['layers', '--template', tplPath, '--canvas', '64x64']);
    const noCanvas = runCli(['layers', '--template', join(artCl, 'x.psd')]);
    const strayCanvas = runCli(['layers', '--canvas', '64x64', psd]);
    const withPath = runCli(['layers', '--template', join(artCl, 'y.psd'), '--canvas', '64x64', psd]);
    const plan1 = runCli(['assemble', '--propose-plan', '--source', join(artCl, 'painting.png'), '--full', psd, '--config', join(artCl, 'config.json')]);
    let planRows = '';
    try {
      planRows = (JSON.parse(plan1.out) as { plan: string[][] }).plan.map((r) => r[1]).join(',');
    } catch {
      planRows = 'not JSON';
    }
    say(
      'CL169_LAYERS_EXPORTS_AND_WRITES_THE_TEMPLATE_AND_ASSEMBLE_PROPOSES_FROM_ONE_RUN_WITH_NO_HEAD',
      shownArt.status === 0 &&
        shownArt.out.includes(`  SKIP  depth: ${psd} carries no depth_median (a PSD carries none)`) &&
        exported.status === 0 &&
        exported.out.includes('read back: 6 drawn and 0 hidden-art layer(s), boxes, pixels and order as read') &&
        layerSetDiff(readPsdLayers(psd), readWrapperLayers(join(artCl, 'work'))) === null &&
        tpl.status === 0 &&
        existsSync(tplPath) &&
        Buffer.from(readFileSync(tplPath)).equals(Buffer.from(templatePsdBytes(64, 64))) &&
        tpl.out.includes('29 empty layer(s)') &&
        [noCanvas, strayCanvas, withPath].every((r) => r.status === 2) &&
        !existsSync(join(artCl, 'x.psd')) &&
        !existsSync(join(artCl, 'y.psd')) &&
        plan1.status === 0 &&
        planRows === 'full,full,full,full,full,full',
      `layers on the PSD exit ${shownArt.status}, SKIP depth line ${shownArt.out.includes('  SKIP  depth: ') ? 'printed' : 'MISSING'}; --export exit ${exported.status}, ${exported.out.split('\n').find((l) => l.startsWith('rig-parts layers --export'))?.slice(-80) ?? 'no line'}; --template exit ${tpl.status}, bytes ${existsSync(tplPath) && Buffer.from(readFileSync(tplPath)).equals(Buffer.from(templatePsdBytes(64, 64))) ? 'templatePsdBytes\'s' : 'DIFFERENT'}; no --canvas, a stray --canvas, a path beside --template -> exit ${[noCanvas, strayCanvas, withPath].map((r) => r.status).join(', ')}; --propose-plan with no --head exit ${plan1.status}, runs ${planRows}`,
      'issue #359: an agent drives the artist route from the command line, so each new form is checked there — what it writes, what it prints, and that a form it does not take is a usage error before anything is written',
    );

    const exportFromFixture = (output: string, input: string): number =>
      spawnSync('bun', [join(ROOT, 'cli.ts'), 'layers', '--export', output, input], { cwd: artCl }).status ?? 1;
    const psdArg = './art.psd';
    const firstDir = join(artCl, 'source-first');
    const replayDir = join(artCl, 'source-replay');
    const changedDir = join(artCl, 'source-changed');
    const first = exportFromFixture(firstDir, psdArg);
    const replay = exportFromFixture(replayDir, psdArg);
    const originalPsd = readPsdLayers(psd);
    const originalBytes = readFileSync(psd);
    const changedBytes = Buffer.concat([originalBytes, Buffer.from([0])]);
    writeFileSync(psd, changedBytes);
    const changed = exportFromFixture(changedDir, psdArg);
    writeFileSync(psd, originalBytes);
    const hash = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
    const manifestBytes = (folder: string): Buffer => readFileSync(join(folder, 'layers.json'));
    const sourceOf = (folder: string): Record<string, unknown> | undefined =>
      (JSON.parse(manifestBytes(folder).toString('utf8')) as { source?: Record<string, unknown> }).source;
    const partsVersion = runCli(['--version']).out.trim();
    const sameReceipt = first === 0 && replay === 0 && manifestBytes(firstDir).equals(manifestBytes(replayDir));
    const sameLayers = changed === 0 && layerSetDiff(originalPsd, readWrapperLayers(changedDir)) === null;
    const psdSource = (bytes: Buffer) => ({ path: psdArg, sha256: hash(bytes), format: 'psd', parts_version: partsVersion, command: 'rig-parts layers --export' });
    say(
      'CL1689_PSD_EXPORT_BINDS_THE_TYPED_PATH_AND_DECODED_BYTES',
      sameReceipt && sameLayers && hash(originalBytes) !== hash(changedBytes) &&
        JSON.stringify(sourceOf(firstDir)) === JSON.stringify(psdSource(originalBytes)) &&
        JSON.stringify(sourceOf(changedDir)) === JSON.stringify(psdSource(changedBytes)),
      `export/replay/changed exit ${first}/${replay}/${changed}; identical replay ${sameReceipt}; identical changed-source layers ${sameLayers}; digests ${first === 0 ? sourceOf(firstDir)?.sha256 : '-'} / ${changed === 0 ? sourceOf(changedDir)?.sha256 : '-'}`,
      'issue #1689: a trailing PSD byte changes the input digest while the decoded layers stay the same',
    );
    const wrapperArg = './source-first';
    const manifestArg = `${wrapperArg}/layers.json`;
    const wrapperDir = join(dir, 'source-wrapper');
    const manifestDir = join(dir, 'source-manifest');
    const wrapper = exportFromFixture(wrapperDir, wrapperArg);
    const manifest = exportFromFixture(manifestDir, manifestArg);
    const wrapperMatches = (folder: string, path: string, format: string): boolean => {
      const expected = { path, sha256: hash(manifestBytes(firstDir)), format, parts_version: partsVersion, command: 'rig-parts layers --export' };
      return JSON.stringify(sourceOf(folder)) === JSON.stringify(expected) &&
        layerSetDiff(originalPsd, readWrapperLayers(folder)) === null;
    };
    const wrapperOk = wrapper === 0 && wrapperMatches(wrapperDir, wrapperArg, 'wrapper-directory');
    const manifestOk = manifest === 0 && wrapperMatches(manifestDir, manifestArg, 'layers.json');
    say(
      'CL1690_WRAPPER_REEXPORT_BINDS_ITS_IMMEDIATE_MANIFEST',
      wrapperOk && manifestOk,
      `directory/file export exit ${wrapper}/${manifest}; immediate manifest hash, format, typed path and layer round trip match ${wrapperOk}/${manifestOk}`,
      'issue #1689: both wrapper input forms digest the immediate manifest instead of copying its PSD record',
    );

    // CL180 — issue #366: the portrait file from the command line. `assemble --propose-plan` with no --head over the
    // 75x128 PSD prints the square file's rows; `assemble` prints the `padded:` line under `one run:` and exits 0; the
    // square file at resolution 120 exits 1 with one ASSEMBLE_RUN_CANVAS FAIL line and writes nothing.
    const artPt = join(dir, 'cl-artist-portrait');
    writeArtistFixture(artPt, { portrait: true });
    const ptPsd = join(artPt, 'art.psd');
    const planPt = runCli(['assemble', '--propose-plan', '--source', join(artPt, 'painting.png'), '--full', ptPsd, '--config', join(artPt, 'config.json')]);
    let planPtRows = '';
    try {
      planPtRows = JSON.stringify((JSON.parse(planPt.out) as { plan: string[][] }).plan);
    } catch {
      planPtRows = 'not JSON';
    }
    let planSqRows = '';
    try {
      planSqRows = JSON.stringify((JSON.parse(plan1.out) as { plan: string[][] }).plan);
    } catch {
      planSqRows = 'not JSON';
    }
    const asmPt = runCli(['assemble', '--source', join(artPt, 'painting.png'), '--full', ptPsd, '--config', join(artPt, 'config.json'), '--out', join(artPt, 'out')]);
    const asmLines = asmPt.out.split('\n');
    const oneAt = asmLines.findIndex((l) => l.startsWith('  one run: '));
    const over = join(dir, 'cl-artist-over');
    writeArtistFixture(over, { config: { ...artistConfig(), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), resolution: 120 } } });
    const overRun = runCli(['assemble', '--source', join(over, 'painting.png'), '--full', join(over, 'art.psd'), '--config', join(over, 'config.json'), '--out', join(over, 'out')]);
    const overFail = overRun.out.split('\n').filter((l) => l.includes('FAIL  '));
    say(
      'CL180_ASSEMBLE_PROPOSES_AND_PADS_A_PORTRAIT_FILE_FROM_THE_COMMAND_LINE_AND_REFUSES_ONE_WIDER_THAN_THE_SQUARE',
      planPt.status === 0 &&
        planPtRows === planSqRows &&
        asmPt.status === 0 &&
        oneAt >= 0 &&
        (asmLines[oneAt + 1] ?? '').startsWith(`  padded: ${ptPsd} is 75x128, centred on the 128x128 run square (left 26, right 27, top 0, bottom 0)`) &&
        overRun.status === 1 &&
        overFail.length === 1 &&
        overFail[0].trim().startsWith(`FAIL  ASSEMBLE_RUN_CANVAS: the full run (${join(over, 'art.psd')}) — has a 128x128 canvas; with one run the file is padded to the 120x120 square`) &&
        !existsSync(join(over, 'out')),
      `--propose-plan over the portrait exit ${planPt.status}, rows ${planPtRows === planSqRows ? 'the square file\'s' : planPtRows}; assemble exit ${asmPt.status}, the line under one run: "${(asmLines[oneAt + 1] ?? 'none').trim().slice(0, 100)}…"; resolution 120 over the 128 file exit ${overRun.status}, ${overFail.map((l) => l.trim().slice(0, 120)).join(' | ')}, out ${existsSync(join(over, 'out')) ? 'WRITTEN' : 'not written'}`,
      'issue #366: an agent reaches the artist route from the command line, so the pad is checked there too — what it prints, and the refusal of the one size padding cannot reach, before anything is written',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
