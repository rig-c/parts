import { type counter } from '../support.ts';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { PROPOSE_PARTS } from '../../fixtures/propose.ts';
import { layerRaster, minimalConfig, WRAPPER_LAYERS } from '../../fixtures/synthetic.ts';
import { armRig, base, baseWith } from '../../fixtures/structure.ts';
import { writeReqRig } from '../../fixtures/reqrig.ts';
import { loadConfig } from '../../src/config.ts';
import { decodePngBytes, encodePngBytes } from '../../src/raster/index.ts';
import { BONEMAP_SPEC } from '../../src/structure.ts';
import { compare, compareLines, lint, lintLine, propose, proposeWithBasis } from '../../src/propose.ts';
import { BASIS_FILE, BASIS_SPEC, basisFile, basisLine, coverageLines, legChainChoice, serializeBasis } from '../../src/diagnostics.ts';
import { KEYPOINTS_SPEC } from '../../src/keypoints.ts';
import { constraintConfig } from '../../fixtures/rig.ts';
import {
  ROOT, proposalConfig, readJsonFile, readPartSet, runCli, temp, writeProposeFixture,
  writeRigFixture, writeWrapperFixture,
} from '../../selftest.ts';
import { runCliArgumentCases } from './cli-arguments.ts';

export function runSurfaceCliCases(say: ReturnType<typeof counter>['say']): void {
  runCliArgumentCases(say);
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
  const v = runCli(['--version']);
  say(
    'CL01_VERSION_PRINTS_THE_PACKAGE_VERSION',
    v.status === 0 && v.out.trim() === pkg.version,
    `--version -> exit ${v.status}, "${v.out.trim()}"; package.json says ${pkg.version}`,
    'the version a user reports is the one the package carries, read at run time rather than copied',
  );

  const later: string[] = [];
  const help = runCli(['--help']);
  const stubs = later.map((c) => ({ c, r: runCli([c]) }));
  const honest = stubs.filter(({ r }) => r.status === 2 && r.out.includes('NOT_IMPLEMENTED') && r.out.includes('not implemented in this version'));
  say(
    'CL02_EVERY_LATER_COMMAND_IS_LISTED_AND_EXITS_TWO_SAYING_SO',
    help.status === 0 && [...later, 'layers', 'sheet', 'assemble', 'propose', 'rig', 'check', 'loop', 'inputs', 'comfy seethrough', 'comfy paint', 'build'].every((c) => help.out.includes(c)) && honest.length === later.length,
    `${honest.length} of ${later.length} stubs exit 2 with NOT_IMPLEMENTED (${stubs.map(({ c, r }) => `${c}=${r.status}`).join(', ')}); --help names all of them`,
    'the surface is visible before it exists, and the help does not promise a command that would do nothing',
  );

  const dir = temp('cli');
  try {
    writeWrapperFixture(dir);
    const table = runCli(['layers', dir]);
    const rows = table.out.split('\n').filter((l) => /^ {2}\d+ {2}/.test(l));
    const empty = WRAPPER_LAYERS.filter((l) => l.painted === 0).length;
    say(
      'CL03_LAYERS_PRINTS_ONE_ROW_PER_LAYER_AND_A_LINE_DERIVED_FROM_THEM',
      table.status === 0 && rows.length === WRAPPER_LAYERS.length && table.out.includes(`${WRAPPER_LAYERS.length} layer(s): ${WRAPPER_LAYERS.length - empty} with opaque pixels, ${empty} with none`),
      `exit ${table.status}, ${rows.length} row(s) for ${WRAPPER_LAYERS.length} fixture layers; first row "${rows[0]?.trim() ?? ''}"`,
      'an agent reads this table instead of the images, so every layer is a row and the closing line counts the rows it printed',
    );

    const refused = runCli(['layers', join(dir, 'nowhere')]);
    const usage = runCli(['layers']);
    say(
      'CL04_A_REFUSAL_EXITS_ONE_WITH_FAIL_LINES_AND_A_USAGE_ERROR_EXITS_TWO',
      refused.status === 1 && /^ {2}FAIL {2}LAYERS_INPUT_KIND: /m.test(refused.out) && usage.status === 2,
      `a missing path -> exit ${refused.status} "${refused.out.split('\n')[0].trim()}"; no path -> exit ${usage.status}`,
      'exit codes are part of the interface: 1 means the input was refused and says why, 2 means the call was malformed',
    );

    const src = join(dir, 'painting.png');
    writeFileSync(src, encodePngBytes(layerRaster({ ...WRAPPER_LAYERS[0] })));
    const out = join(dir, 'sheet.png');
    const cell = 60;
    const cols = 3;
    const sheet = runCli(['sheet', '--source', src, '--layers', dir, '--out', out, '--cell', String(cell), '--cols', String(cols)]);
    const written = existsSync(out) ? decodePngBytes(new Uint8Array(readFileSync(out)), out) : null;
    const tiles = WRAPPER_LAYERS.length + 1;
    const w = cols * cell;
    const h = Math.ceil(tiles / cols) * cell;
    say(
      'CL05_SHEET_WRITES_A_PNG_OF_THE_SIZE_IT_PRINTS',
      sheet.status === 0 && written !== null && written.width === w && written.height === h && sheet.out.includes(`sheet ${w}x${h}`) && (sheet.out.match(/^ {2}tile /gm) ?? []).length === tiles,
      `exit ${sheet.status}; ${written === null ? 'no file' : `${written.width}x${written.height}`} for the source plus ${WRAPPER_LAYERS.length} layers in ${cols} columns of ${cell} px`,
      'the printed tile list is the sheet for a reader that cannot open it, so it has to describe the sheet that was written',
    );

    const shim = spawnSync('node', [join(ROOT, 'bin', 'rig-parts.cjs'), '--version'], { encoding: 'utf8' });
    say(
      'CL06_THE_BIN_SHIM_HANDS_OFF_TO_BUN',
      shim.status === 0 && (shim.stdout ?? '').trim() === pkg.version,
      `node bin/rig-parts.cjs --version -> exit ${shim.status}, "${(shim.stdout ?? '').trim()}"`,
      'npm installs the bin as a Node script; the shim is what makes a Bun program runnable from it, and the smoke checks its no-Bun half on an install',
    );

    const checkHelp = help.out.slice(help.out.indexOf('rig-parts check'), help.out.indexOf('rig-parts loop'));
    const bare = runCli(['check', '--rig', dir, '--out', join(dir, 'src-bare'), '--source']);
    say(
      'CL07_CHECK_HELP_NAMES_SOURCE_AND_THE_SKIPS_AND_A_SOURCE_WITH_NO_VALUE_IS_A_USAGE_ERROR',
      ['[--source <painting.png>]', 'SETUP_POSE_VS_SOURCE', 'CHECK_SOURCE_SIZE', 'not a compiled skeleton.json', 'say SKIP, by name'].every((t) => checkHelp.includes(t)) && bare.status === 2 && bare.out.includes('--source needs a value') && !existsSync(join(dir, 'src-bare')),
      `help names --source, the line, its refusal, the spec and the skips: ${['[--source <painting.png>]', 'SETUP_POSE_VS_SOURCE', 'CHECK_SOURCE_SIZE', 'not a compiled skeleton.json', 'say SKIP, by name'].map((t) => `${t} ${checkHelp.includes(t)}`).join(', ')}; --source with no value -> exit ${bare.status}, ${(bare.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}`,
      'issue #77: the help is where an agent learns that check takes a rig spec, that a missing parts.json or idle is measured around by name, and what --source adds; a malformed call is exit 2 before anything runs',
    );

    const twice = runCli(['check', '--rig', dir, '--out', join(dir, 'src-twice'), '--source', 'a.png', '--source', 'b.png']);
    say(
      'CL08_A_SOURCE_GIVEN_TWICE_IS_A_USAGE_ERROR',
      twice.status === 2 && twice.out.includes('--source is given twice') && !existsSync(join(dir, 'src-twice')),
      `exit ${twice.status}; ${(twice.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}`,
      'two paintings would be two measurements and the line has one; which one was meant is not this package\'s guess',
    );

    // Issue #538: --environment is a valued flag of check (and of build, forwarded); malformed calls are usage errors.
    const envBare = runCli(['check', '--rig', dir, '--out', join(dir, 'env-bare'), '--environment']);
    const envTwice = runCli(['check', '--rig', dir, '--out', join(dir, 'env-twice'), '--environment', 'a.json', '--environment', 'b.json']);
    const envGuide = runCli(['guide', 'CHECK_ENVIRONMENT']);
    const buildHelp = help.out.slice(help.out.indexOf('rig-parts build'), help.out.indexOf('rig-parts compose'));
    const envTexts = ['[--environment <schedule.json>]', 'CHECK_ENVIRONMENT', 'rigc-environment/1', 'wind [1, 0] and gravity [0, 1]'];
    say(
      'CL204_CHECK_AND_BUILD_HELP_NAME_ENVIRONMENT_AND_ITS_REFUSAL_AND_A_MISSING_OR_TWICE_GIVEN_VALUE_IS_A_USAGE_ERROR',
      envTexts.every((t) => checkHelp.includes(t)) &&
        buildHelp.includes('[--environment <schedule.json>]') &&
        buildHelp.includes('--environment is forwarded to check') &&
        envBare.status === 2 &&
        envBare.out.includes('--environment needs a value') &&
        !existsSync(join(dir, 'env-bare')) &&
        envTwice.status === 2 &&
        envTwice.out.includes('--environment is given twice') &&
        !existsSync(join(dir, 'env-twice')) &&
        envGuide.status === 0 &&
        envGuide.out.includes('CHECK_ENVIRONMENT') &&
        envGuide.out.includes('readEnvironmentSchedule'),
      `check help: ${envTexts.map((t) => `${t} ${checkHelp.includes(t)}`).join(', ')}; build help names it ${buildHelp.includes('[--environment <schedule.json>]')}; no value -> exit ${envBare.status}, ${(envBare.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}; twice -> exit ${envTwice.status}, ${(envTwice.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}; guide CHECK_ENVIRONMENT -> exit ${envGuide.status}, ${envGuide.out.split('\n').length} line(s)`,
      'issue #538: the help is where an agent learns that the readings can be taken in a stated world, what a still schedule states and what refuses; one schedule per run, as one painting per --source',
    );

    // ---- issue #85: rig-parts compare ----
    const sk = join(dir, 'skeletons');
    mkdirSync(sk, { recursive: true });
    const put = (name: string, v: unknown): string => {
      writeFileSync(join(sk, name), typeof v === 'string' ? v : JSON.stringify(v));
      return join(sk, name);
    };
    const baseFile = put('base.json', base());
    const movedFile = put('moved.json', baseWith('eye', (e) => ({ ...e, at: [100, 80] })));
    const wingMap = put('wing.json', { spec: BONEMAP_SPEC, required: ['hip', 'wing'] });
    const shown = runCli(['compare', '--left', baseFile, '--right', movedFile]);
    const missed = runCli(['compare', '--left', baseFile, '--right', movedFile, '--map', wingMap]);
    const broken = runCli(['compare', '--left', put('empty.json', { meshes: {} }), '--right', put('cut.json', '{"bones": [')]);
    const noRight = runCli(['compare', '--left', baseFile]);
    const leftTwice = runCli(['compare', '--left', baseFile, '--left', baseFile, '--right', baseFile]);
    const failLines = (out: string): string[] => out.split('\n').filter((l) => l.startsWith('  FAIL  '));
    say(
      'CL12_COMPARE_EXITS_0_ON_A_REPORT_1_ON_A_MISSING_REQUIRED_BONE_OR_A_REFUSED_FILE_AND_2_ON_A_MALFORMED_CALL',
      shown.status === 0 &&
        shown.out.includes('  eye: origin 10.000 px · parent same: head') &&
        failLines(shown.out).length === 0 &&
        missed.status === 1 &&
        failLines(missed.out).length === 1 &&
        failLines(missed.out)[0].startsWith('  FAIL  STRUCTURE_REQUIRED_PRESENT: bone "wing" — is required by ') &&
        broken.status === 1 &&
        failLines(broken.out).map((l) => l.split(':')[0].trim()).join(',') === 'FAIL  STRUCTURE_FORM,FAIL  STRUCTURE_FILE_IS_JSON' &&
        broken.out.includes('refused: 2 problem(s)') &&
        noRight.status === 2 &&
        noRight.out.includes('compare needs --right') &&
        leftTwice.status === 2 &&
        leftTwice.out.includes('--left is given twice'),
      `a moved bone -> exit ${shown.status}; a required bone missing -> exit ${missed.status}, ${failLines(missed.out)[0]?.trim().slice(0, 60) ?? 'no FAIL line'}…; two bad files -> exit ${broken.status}, ${failLines(broken.out).length} FAIL line(s) in one run; no --right -> exit ${noRight.status}; --left twice -> exit ${leftTwice.status}`,
      'issue #85: a distance is a report and exits 0; only a required bone missing through the map fails a comparison; a file that cannot be read is refused with every reason across both files at once (1, this CLI\'s refusal code), and a malformed call is a usage error (2)',
    );

    const cfgAsRig = put('rig.json', minimalConfig());
    const byContent = runCli(['compare', '--left', cfgAsRig, '--right', put('config.json', armRig())]);
    const proposeHelp = help.out.slice(help.out.indexOf('rig-parts propose --parts'), help.out.indexOf('rig-parts propose --parts', help.out.indexOf('rig-parts propose --parts') + 1));
    const compareHelp = help.out.slice(help.out.indexOf('rig-parts compare'), help.out.indexOf('rig-parts rig'));
    say(
      'CL13_THE_HELP_NAMES_COMPARE_AND_WHAT_PROPOSE_COMPARE_DOES_NOT_READ_AND_A_FILE_IS_READ_BY_WHAT_IT_STATES',
      compareHelp.includes('rig-parts compare --left <file> --right <file> [--map <bonemap.json>]') &&
        compareHelp.includes('spine-parts-bonemap/1') &&
        proposeHelp.includes('It reads bone origins only') &&
        proposeHelp.includes('rig-parts compare reads those') &&
        byContent.status === 0 &&
        byContent.out.includes('  left: config "fixture"') &&
        byContent.out.includes('  right: rig.json "arm_rig"'),
      `help: compare ${compareHelp.length > 0 ? 'listed' : 'MISSING'}, --compare's sentence ${proposeHelp.includes('rig-parts compare reads those') ? 'present' : 'MISSING'}; a config saved as rig.json and a rig saved as config.json -> exit ${byContent.status}, ${byContent.out.split('\n').filter((l) => /^ {2}(left|right): /.test(l)).map((l) => l.trim().split(',')[0]).join(' / ')}`,
      'issue #85: the flag that reads origins only says so where it is documented, and names the command that reads the rest; a skeleton file is a config, a proposal or a rig.json by its content, never its name',
    );

    const px = join(dir, 'propose-fixture');
    writeProposeFixture(px);
    const prop = propose(readPartSet(px), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const head = prop.bones.find((b) => 'name' in b && b.name === 'head');
    const headParent = head !== undefined && 'name' in head ? head.parent : '';
    const reparent = proposalConfig(PROPOSE_PARTS, prop);
    reparent.bones = prop.bones.map((b) => ('name' in b && b.name === 'head' ? { ...b, parent: 'chest' } : b));
    const cleanCfg = put('px-clean.json', proposalConfig(PROPOSE_PARTS, prop));
    const reparentCfg = put('px-reparent.json', reparent);
    const tail = (out: string, n: number): string => out.split('\n').filter((l) => l !== '').slice(-n).join('\n');
    const want = compareLines(compare(prop.bones, prop.bones));
    const viaClean = runCli(['propose', '--parts', px, '--source', join(px, 'painting.png'), '--out', join(px, 'out-clean'), '--compare', cleanCfg, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const viaReparent = runCli(['propose', '--parts', px, '--source', join(px, 'painting.png'), '--out', join(px, 'out-reparent'), '--compare', reparentCfg, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const structural = runCli(['compare', '--left', join(px, 'out-clean', 'proposal.json'), '--right', reparentCfg]);
    say(
      'CL14_PROPOSE_COMPARE_PRINTS_ITS_TABLE_UNCHANGED_AND_COMPARE_NAMES_THE_PARENT_IT_CANNOT_SEE',
      headParent !== 'chest' &&
        viaClean.status === 0 &&
        viaReparent.status === 0 &&
        tail(viaClean.out, want.length) === want.join('\n') &&
        tail(viaReparent.out, want.length) === want.join('\n') &&
        structural.status === 0 &&
        structural.out.includes(`  head: origin 0.000 px · parent DIFFERENT: left ${headParent}, right chest`),
      `propose --compare's last ${want.length} lines are compareLines(compare()) for the clean and the re-parented config alike (head's parent ${headParent} -> chest); compare --left proposal.json --right the re-parented config -> exit ${structural.status}, "${structural.out.split('\n').find((l) => l.startsWith('  head:'))?.trim().slice(0, 80) ?? 'no head line'}…"`,
      'issue #85: the --compare printout is the distance table it was, line for line — a different parent scores 0.0 px there by its definition — and the new command, reading the proposal propose wrote, is where the parent shows',
    );

    // Issue #75: the propose help names the keypoint door; malformed calls are usage errors before anything is read.
    const kpHelp = help.out.slice(help.out.indexOf('rig-parts propose --parts'), help.out.indexOf('rig-parts propose --head-box'));
    const kpTokens = ['[--keypoints <keypoints.json> [--person <id>] [--wrist-snap <px>]]', '--wrist-snap <px>, an integer above 15', `"${KEYPOINTS_SPEC}"`, 'painting-px, origin top-left, y down', 'KEYPOINTS_IMAGE_SIZE', 'x * W/width', 'nothing picks', 'Without\n      --keypoints nothing changes'];
    const checkSlice = help.out.slice(help.out.indexOf('rig-parts check'), help.out.indexOf('rig-parts loop'));
    say(
      'CL09_PROPOSE_HELP_NAMES_THE_KEYPOINT_FILE_ITS_SPACE_THE_PERSON_AND_THE_MAP',
      kpTokens.every((t) => kpHelp.includes(t)) && !kpTokens.every((t) => checkSlice.includes(t)),
      kpTokens.map((t) => `${JSON.stringify(t)} ${kpHelp.includes(t)}`).join(', '),
      'the help is where an agent learns that the file states its own space, size and people, that a person is chosen and never picked, and which map takes painting px to the rig; the same tokens are looked for in the check section, which must not hold them',
    );

    const parts = join(dir, 'kp-parts');
    writeProposeFixture(parts);
    const callP = (extra: string[]): { status: number; out: string } => runCli(['propose', '--parts', parts, '--source', join(parts, 'painting.png'), '--out', join(dir, 'kp-out'), ...extra]);
    const personAlone = callP(['--person', 'a']);
    say(
      'CL10_PERSON_WITHOUT_KEYPOINTS_IS_A_USAGE_ERROR',
      personAlone.status === 2 && personAlone.out.includes('--person names a person in the --keypoints file; give --keypoints <file>') && !existsSync(join(dir, 'kp-out')),
      `exit ${personAlone.status}; ${(personAlone.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}`,
      'a person with no file to find it in is a call that cannot mean anything; it is refused before the parts are read',
    );

    const twiceKp = callP(['--keypoints', 'a.json', '--keypoints', 'b.json']);
    const bareKp = callP(['--keypoints']);
    const headBoxKp = runCli(['propose', '--head-box', '--full', parts, '--canvas', '10x10', '--keypoints', 'a.json']);
    say(
      'CL11_KEYPOINTS_TWICE_WITHOUT_A_VALUE_OR_BESIDE_HEAD_BOX_IS_A_USAGE_ERROR',
      twiceKp.status === 2 && twiceKp.out.includes('--keypoints is given twice') && bareKp.status === 2 && bareKp.out.includes('--keypoints needs a value') && headBoxKp.status === 2 && headBoxKp.out.includes('--head-box takes --full, --canvas and optional --write-config only; got --keypoints') && !existsSync(join(dir, 'kp-out')),
      `twice -> exit ${twiceKp.status}; no value -> exit ${bareKp.status}; beside --head-box -> exit ${headBoxKp.status}, ${(headBoxKp.out.split('\n').find((l) => l.includes('FAIL')) ?? '').trim()}`,
      'two files would be two poses and the proposer reads one; the head box is read off the full run before any parts exist, so a pose has nothing to place there',
    );

    // Issue #86: the help names the coverage lines and the basis file; a refused run writes no basis file and
    // --from-config writes none (nothing is proposed); the new lines sit between the LINT summary and the compare table,
    // and every other line is the one printed before them.
    const help86 = help.out.slice(help.out.indexOf('rig-parts propose --parts'), help.out.indexOf('rig-parts propose --head-box'));
    const tokens86 = ['one "coverage" line per bone', '("checked, clean" or "checked, LINT")', `Writes <out>/${BASIS_FILE} beside`, `(spec "${BASIS_SPEC}")`, 'No confidence is', `no ${BASIS_FILE}, as nothing is proposed`];
    say(
      'CL15_PROPOSE_HELP_NAMES_THE_COVERAGE_LINES_AND_THE_BASIS_FILE',
      tokens86.every((t) => help86.includes(t)) && !tokens86.some((t) => checkSlice.includes(t)),
      tokens86.map((t) => `${JSON.stringify(t)} ${help86.includes(t)}`).join(', '),
      'the help is where an agent learns that "checked, clean" and "not checked" are different lines and that a file beside the proposal says what each bone rests on; the same tokens are looked for in the check section, which must not hold them',
    );

    const PX = readPartSet(px);
    const refusedOut = join(px, 'out-refused');
    const refused86 = runCli(['propose', '--parts', px, '--source', join(px, 'painting.png'), '--out', refusedOut, '--compare', join(px, 'no-such-config.json'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const fcOut = join(px, 'out-fc');
    const fromCfg = runCli(['propose', '--parts', px, '--source', join(px, 'painting.png'), '--out', fcOut, '--from-config', cleanCfg]);
    const writtenBasis = existsSync(join(px, 'out-clean', BASIS_FILE)) ? readFileSync(join(px, 'out-clean', BASIS_FILE), 'utf8') : '';
    const wantBasis = serializeBasis(basisFile(PX, prop, proposeWithBasis(PX, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis, { where: cleanCfg, config: loadConfig(cleanCfg) }));
    say(
      'CL16_A_REFUSED_PROPOSE_WRITES_NO_BASIS_FILE_FROM_CONFIG_WRITES_NONE_AND_A_GREEN_ONE_WRITES_THE_SERIALISED_RECORD',
      refused86.status === 1 &&
        !existsSync(join(refusedOut, BASIS_FILE)) &&
        !existsSync(join(refusedOut, 'proposal.json')) &&
        fromCfg.status === 0 &&
        existsSync(join(fcOut, 'render', 'landmarks_config.png')) &&
        !existsSync(join(fcOut, BASIS_FILE)) &&
        writtenBasis === wantBasis,
      `--compare naming no file: exit ${refused86.status}, basis.json ${existsSync(join(refusedOut, BASIS_FILE)) ? 'WRITTEN' : 'absent'}; --from-config: exit ${fromCfg.status}, basis.json ${existsSync(join(fcOut, BASIS_FILE)) ? 'WRITTEN' : 'absent'}; green --compare: basis.json ${writtenBasis === wantBasis ? `is the serialised record (${writtenBasis.length} bytes)` : 'is NOT the serialised record'}`,
      'emit only after green: the record is written beside the proposal or not at all, and only where something was proposed',
    );

    // The printout. `block` holds the lines issue #86 adds; they must be one run right after the LINT summary, the compare
    // table right after them, and the rest, line for line, what the functions that printed before them print.
    const lines86 = viaReparent.out.replace(/\n$/, '').split('\n');
    const isNew = (l: string): boolean => l.startsWith('coverage') || l.startsWith(`wrote ${BASIS_FILE} `);
    const placed = (ls: readonly string[]): string | null => {
      const first = ls.findIndex(isNew);
      const last = ls.length - 1 - [...ls].reverse().findIndex(isNew);
      if (first < 0) return 'no line added';
      if (!/^\d+ LINT line\(s\) over /.test(ls[first - 1] ?? '')) return `the first added line follows "${ls[first - 1]}", not the LINT summary`;
      if (ls.slice(first, last + 1).some((l) => !isNew(l))) return 'the added lines are not one run';
      if (!ls[last].startsWith(`wrote ${BASIS_FILE} `)) return 'the basis line is not the last added line';
      return null;
    };
    const reparentOut = join(px, 'out-reparent');
    const RP86 = loadConfig(reparentCfg);
    const lint86 = lint(PX, prop);
    const old86 = [
      `wrote proposal.json (${prop.bones.length} bone entries, ${Object.keys(prop.meshes).length} meshes) and render/landmarks.png (+_head) under ${reparentOut}`,
      ...prop.notes.map((n) => `note: ${n}`),
      ...lint86.findings.map(lintLine),
      `${lint86.findings.length} LINT line(s) over ${Object.keys(prop.meshes).length} mesh(es) and the hip`,
      ...compareLines(compare(prop.bones, RP86.bones)),
    ];
    const added86 = [...coverageLines(lint86.coverage, legChainChoice(PX, prop)), basisLine(basisFile(PX, prop, proposeWithBasis(PX, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis, { where: reparentCfg, config: RP86 }), reparentOut)];
    const stray = [...lines86.filter((l) => !isNew(l))];
    stray.splice(2, 0, 'note: a line nobody printed before');
    const movedUp = [...lines86];
    const firstNew = movedUp.findIndex(isNew);
    movedUp.splice(1, 0, ...movedUp.splice(firstNew, 1));
    say(
      'CL17_THE_ADDED_LINES_RUN_FROM_THE_LINT_SUMMARY_TO_THE_COMPARE_TABLE_AND_EVERY_OTHER_LINE_IS_AS_IT_WAS',
      viaReparent.status === 0 &&
        placed(lines86) === null &&
        lines86.filter((l) => !isNew(l)).join('\n') === old86.join('\n') &&
        lines86.filter(isNew).join('\n') === added86.join('\n') &&
        stray.join('\n') !== old86.join('\n') &&
        placed(movedUp) !== null,
      `${lines86.length} line(s): ${lines86.filter(isNew).length} added, placed ${placed(lines86) ?? 'after the LINT summary, before the compare table'}; the other ${lines86.filter((l) => !isNew(l)).length} ${lines86.filter((l) => !isNew(l)).join('\n') === old86.join('\n') ? 'are' : 'are NOT'} the printout before issue #86; planted: a stray line ${stray.join('\n') === old86.join('\n') ? 'NOT caught' : 'caught'}, a coverage line moved up: ${placed(movedUp) ?? 'NOT caught'}`,
      'additions only: an agent that read propose\'s printout before issue #86 reads it the same, and CL14 still finds the compare table last',
    );

    // Issue #92 on the command surface: a constraint's refusals are printed as every other refusal is.
    const conDir = join(dir, 'constraints');
    const ghost = writeRigFixture(join(conDir, 'ghost'), constraintConfig([{ name: 'aim', type: 'ik', bones: ['hem1'], target: 'ghost' }]));
    const ghostRun = runCli(['rig', '--config', ghost.config, '--parts', ghost.parts, '--out', join(conDir, 'ghost', 'out')]);
    const ghostFail = ghostRun.out.split('\n').filter((l) => l.includes('FAIL'));
    say(
      'CL18_A_CONSTRAINT_NAMING_A_BONE_NO_CONFIG_DECLARES_EXITS_1_WITH_ONE_FAIL_LINE_AND_WRITES_NOTHING',
      ghostRun.status === 1 &&
        ghostFail.length === 1 &&
        ghostFail[0].trim().startsWith('FAIL  CONFIG_NAME_RESOLVES: config.constraints[0].target — names "ghost", which config.bones does not declare (ik constraint "aim"); the bones that exist: root, body, hem0, hem1, eye, tgt') &&
        !existsSync(join(conDir, 'ghost', 'out')),
      `rig with an ik following "ghost" -> exit ${ghostRun.status}, ${ghostFail.length} FAIL line(s): ${ghostFail[0]?.trim() ?? ''}; --out written: ${existsSync(join(conDir, 'ghost', 'out'))}`,
      'the messages are the UI: the agent that wrote the constraint reads the rule, the field, the name and the names it could have written, in one line, from the exit it got',
    );

    const pair = constraintConfig([{ name: 'reach', type: 'ik', bones: ['hem0', 'hem1'], target: 'tgt' }]);
    const ctlFix = writeRigFixture(join(conDir, 'ctl'), pair);
    const directFix = writeRigFixture(join(conDir, 'direct'), pair);
    const ctlRun = runCli(['rig', '--config', ctlFix.config, '--parts', ctlFix.parts, '--out', join(conDir, 'ctl', 'out')]);
    const directRun = runCli(['rig', '--config', directFix.config, '--parts', directFix.parts, '--out', join(conDir, 'direct', 'out'), '--idle-keys', 'direct']);
    const ctlFail = ctlRun.out.split('\n').filter((l) => l.includes('FAIL'));
    const directRig = readJsonFile(join(conDir, 'direct', 'out', 'rig.json'));
    const inv = (directRig?.invariants ?? {}) as Record<string, unknown>;
    say(
      'CL19_A_TWO_BONE_IK_ON_KEYED_LINKS_IS_REFUSED_UNDER_THE_DEFAULT_IDLE_KEYS_NAMING_DIRECT_AND_BUILDS_UNDER_DIRECT',
      ctlRun.status === 1 &&
        ctlFail.length === 1 &&
        ctlFail[0].trim().startsWith('FAIL  RIG_RIGC_GREEN: ') &&
        ctlFail[0].includes('ik constraint "reach": "hem1" is not a child of "hem0" ("hem1_ctl" stands between)') &&
        ctlFail[0].includes('run `rig --idle-keys direct`') &&
        !existsSync(join(conDir, 'ctl', 'out')) &&
        directRun.status === 0 &&
        Object.keys(inv).join(',') === 'idleDrivesMeshes,detached' &&
        JSON.stringify(directRig?.constraints) === JSON.stringify(pair.constraints),
      `no --idle-keys -> exit ${ctlRun.status}, ${ctlFail.length} FAIL line(s): …${ctlFail[0]?.slice(ctlFail[0].indexOf('ik constraint'), ctlFail[0].indexOf('ik constraint') + 100) ?? ''}…${ctlFail[0]?.includes('run `rig --idle-keys direct`') === true ? ' naming `rig --idle-keys direct`' : ''}; --idle-keys direct -> exit ${directRun.status}, rig.json invariants ${Object.keys(inv).join(', ')}, constraints ${JSON.stringify(directRig?.constraints ?? null)}`,
      'issue #92, ruling 4: the default ctl puts a control between the links, which a two-bone ik cannot read; from rig-c 2.15.0 rigc refuses that pair by name and the line names the value of the flag under which the same config builds (issue #103)',
    );

    // Issue #93: --requirements on check and build.
    const helpText = runCli(['--help']).out;
    say(
      'CL20_THE_HELP_NAMES_REQUIREMENTS_UNDER_CHECK_AND_UNDER_BUILD',
      helpText.split('\n').filter((l) => l.includes('[--requirements <file.json>]')).length === 7 && helpText.split('\n').some((l) => l.trim().startsWith('rig-parts compose') && l.includes('[--requirements <file.json>]')) && helpText.split('\n').some((l) => l.trim().startsWith('rig-parts mesh-draft') && l.includes('[--requirements <file.json>]')) && helpText.split('\n').some((l) => l.trim().startsWith('--mesh <entry.json>') && l.includes('[--requirements <file.json>]')) && helpText.split('\n').some((l, i, all) => l.trim().startsWith('rig-parts retune') && (all[i + 1] ?? '').trim().startsWith('[--requirements <file.json>]')) && helpText.includes('--requirements is forwarded to check') && helpText.includes('CHECK_REQUIREMENT_MEASURABLE'),
      `${helpText.split('\n').filter((l) => l.includes('[--requirements <file.json>]')).map((l) => l.trim()).join(' | ')}`,
      'an agent learns a flag from --help: check, build, compose (issue #74), mesh-draft (issue #265, which forwards it to its checks), remesh (issue #495, likewise) and retune (issue #527, likewise) each show it, and the check text names the two codes a requirement line can be refused with',
    );
    const bareReq = runCli(['check', '--rig', join(dir, 'nowhere'), '--out', join(dir, 'req-usage'), '--requirements']);
    const twiceReq = runCli(['build', '--config', 'c', '--source', 's', '--full', 'f', '--head', 'h', '--out', join(dir, 'req-usage-build'), '--requirements', 'a.json', '--requirements', 'b.json']);
    say(
      'CL21_REQUIREMENTS_WITHOUT_A_VALUE_OR_GIVEN_TWICE_IS_A_USAGE_ERROR',
      bareReq.status === 2 && bareReq.out.includes('  FAIL  USAGE: --requirements needs a value') && twiceReq.status === 2 && twiceReq.out.includes('  FAIL  USAGE: --requirements is given twice') && !existsSync(join(dir, 'req-usage')) && !existsSync(join(dir, 'req-usage-build')),
      `check with no value: exit ${bareReq.status}, ${bareReq.out.split('\n')[0].trim()}; build twice: exit ${twiceReq.status}, ${twiceReq.out.split('\n')[0].trim()}`,
      'a flag without its value, or two values, is a usage error before anything runs, like every other valued flag',
    );
    const reqRig = join(dir, 'req-rig');
    writeReqRig(reqRig);
    rmSync(join(reqRig, 'motion.json'));
    const both = runCli(['check', '--rig', reqRig, '--out', join(dir, 'req-both'), '--requirements', join(dir, 'absent-requirements.json')]);
    const bothFails = both.out.split('\n').filter((l) => l.startsWith('  FAIL  '));
    say(
      'CL22_A_RIG_AND_A_REQUIREMENTS_FILE_THAT_CANNOT_BE_READ_ARE_NAMED_TOGETHER_BEFORE_ANYTHING_IS_BUILT',
      both.status === 1 &&
        bothFails.length === 2 &&
        bothFails[0].startsWith(`  FAIL  CHECK_INPUT_PRESENT: ${join(reqRig, 'motion.json')}`) &&
        bothFails[1].startsWith(`  FAIL  REQUIREMENTS_FILE: ${join(dir, 'absent-requirements.json')}`) &&
        both.out.includes('refused: 2 problem(s)') &&
        !existsSync(join(dir, 'req-both', 'build')),
      `exit ${both.status}; ${bothFails.map((l) => l.trim().slice(0, 100)).join(' | ')}`,
      'readers collect every problem and throw once: the rig directory and the requirements file are both read before rigc builds anything, and one run names what is wrong with each',
    );

    // Issue #95: build takes --idle-keys as rig does.
    const buildUsage = helpText.slice(helpText.indexOf('  rig-parts build '), helpText.indexOf('  rig-parts --version'));
    const rigUsage = helpText.slice(helpText.indexOf('  rig-parts rig '), helpText.indexOf('  rig-parts check '));
    say(
      'CL24_THE_HELP_NAMES_IDLE_KEYS_UNDER_BUILD_AS_UNDER_RIG_AND_SAYS_WHERE_IT_GOES',
      buildUsage.includes('[--idle-keys ctl|direct]') && rigUsage.includes('[--idle-keys ctl|direct]') && buildUsage.includes('--idle-keys is forwarded to the rig stage') && buildUsage.includes('rigc refuses the pair a control splits, and the RIG_RIGC_GREEN line') && !helpText.includes('takes no --idle-keys'),
      `build usage: ${buildUsage.split('\n').filter((l) => l.includes('--idle-keys')).map((l) => l.trim()).join(' | ')}; rig usage carries the same option: ${rigUsage.includes('[--idle-keys ctl|direct]')}`,
      'an agent learns a flag from --help: build shows it in the same spelling as rig, and says it goes to the rig stage and which refusal asks for it',
    );
    const both2 = (extra: string[]): Array<{ status: number; line: string }> =>
      [
        runCli(['rig', '--config', 'c', '--parts', 'p', '--out', join(dir, 'ik-usage-rig'), ...extra]),
        runCli(['build', '--config', 'c', '--source', 's', '--full', 'f', '--head', 'h', '--out', join(dir, 'ik-usage-build'), ...extra]),
      ].map((r) => ({ status: r.status, line: r.out.split('\n')[0] }));
    const cases: Array<[string, string[], string]> = [
      ['a value neither command knows', ['--idle-keys', 'controls'], '  FAIL  USAGE: --idle-keys controls; one of ctl, direct is required (see rig-parts guide USAGE)'],
      ['the flag twice', ['--idle-keys', 'ctl', '--idle-keys', 'direct'], '  FAIL  USAGE: --idle-keys is given twice (see rig-parts guide USAGE)'],
      ['no value', ['--idle-keys'], '  FAIL  USAGE: --idle-keys needs a value (see rig-parts guide USAGE)'],
    ];
    const got = cases.map(([what, extra, want]) => ({ what, want, runs: both2(extra) }));
    say(
      'CL25_BUILD_REFUSES_A_BAD_IDLE_KEYS_IN_RIGS_OWN_WORDS_EXIT_2_BEFORE_ANYTHING_IS_WRITTEN',
      got.every((g) => g.runs.every((r) => r.status === 2 && r.line === g.want)) && !existsSync(join(dir, 'ik-usage-rig')) && !existsSync(join(dir, 'ik-usage-build')),
      got.map((g) => `${g.what}: rig exit ${g.runs[0].status} "${g.runs[0].line.trim()}", build exit ${g.runs[1].status} "${g.runs[1].line.trim()}"`).join('; '),
      'ruling 1 of issue #95: one parser for the value (idleKeysOf in src/rig.ts), so the two commands refuse the same input with the same line; the three plants are the three ways a valued flag is malformed',
    );

  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
