import { spawnSync } from 'node:child_process';
import fs, { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import {
  ALIASES, AliasTarballError, compareTarballs, MANIFEST as ALIAS_MANIFEST, packAlias, packInto, renamed,
} from '../../scripts/alias_tarball.ts';
import { confirmAlias, DEFAULT_ALIAS_WAIT_MINUTES, EXIT_ALIAS_WAIT, EXIT_NOT_SERVED } from '../../scripts/install_smoke.ts';
import type { FixtureCaseReporter } from '../../selftest.ts';
import { COMMAND_NAME, FORMER_PACKAGE_NAME, formerNameLines } from './tree-names.ts';
import { type AliasStep, releaseGraphFaults, type ReleaseWorkflow } from './tree-release-workflow.ts';

// ---------------------------------------------------------------------------
// the aliases: one gated tree, published under every name (AL01–AL09)
// ---------------------------------------------------------------------------

/**
 * What is wrong with how `release.yml` publishes and confirms the aliases, and with how RELEASING.md says to confirm
 * them, as one sentence per fault; empty when each name in `ALIASES` is packed by exactly one step, after a gated
 * `npm publish` in the same job and under the same condition, which publishes the path it printed, and every
 * `bun run smoke` call confirms every alias. rig-c's `CUR122`, ported, and widened to two aliases (#222).
 */
function aliasWorkflowFaults(yml: string, doc: string, packageName: string): string[] {
  const faults: string[] = [];
  let wf: { jobs?: Record<string, { steps?: AliasStep[] }> };
  try {
    wf = Bun.YAML.parse(yml) as { jobs?: Record<string, { steps?: AliasStep[] }> };
  } catch (error) {
    return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
  }
  const lines = (step: AliasStep): string[] => (step.run ?? '').split('\n').map((line) => line.trim());
  const packers: Array<{ job: string; at: number; step: AliasStep }> = [];
  const publishers: Array<{ job: string; at: number; step: AliasStep }> = [];
  for (const [job, body] of Object.entries(wf.jobs ?? {})) {
    (body.steps ?? []).forEach((step, at) => {
      if (lines(step).some((line) => line.includes('scripts/alias_tarball.ts pack'))) packers.push({ job, at, step });
      if (lines(step).some((line) => /^npm publish(\s|$)/.test(line))) publishers.push({ job, at, step });
    });
  }
  const packed: string[] = [];
  for (const packer of packers) {
    const packLine = lines(packer.step).find((line) => line.includes('scripts/alias_tarball.ts pack')) ?? '';
    const named = /--name\s+"?([^"\s]+)"?/.exec(packLine)?.[1] ?? null;
    if (named === null || !ALIASES.includes(named)) faults.push(`release.yml: an alias is packed as ${JSON.stringify(named)}, and scripts/alias_tarball.ts names the aliases ${ALIASES.join(', ')}`);
    else packed.push(named);
    const variable = /^([A-Za-z_][A-Za-z_\d]*)="\$\(bun scripts\/alias_tarball\.ts pack\b/.exec(packLine)?.[1] ?? null;
    const publishesIt = variable !== null && lines(packer.step).some((line) => line.startsWith(`npm publish "$${variable}"`));
    if (!publishesIt) faults.push('release.yml: the step that packs the alias does not `npm publish` the path it printed, so what is published is not what was compared');
    const gated = publishers.filter((p) => p.job === packer.job && p.at < packer.at);
    if (gated.length === 0) faults.push(`release.yml: no \`npm publish\` from the checkout runs before the alias in job "${packer.job}", so the alias goes out ahead of — or without — the gated publish`);
    else if (gated.some((p) => p.step.if !== packer.step.if)) {
      faults.push(`release.yml: the alias step "${packer.step.name ?? '(unnamed)'}" runs under ${JSON.stringify(packer.step.if ?? null)} and the gated publish under ${JSON.stringify(gated[0].step.if ?? null)}, so one can run where the other does not`);
    }
  }
  for (const alias of ALIASES) {
    const steps = packed.filter((name) => name === alias).length;
    if (steps !== 1) faults.push(`release.yml: ${steps} step(s) pack the alias ${alias} with scripts/alias_tarball.ts, where one does`);
  }
  const smokeCalls: Array<{ job: string; at: number; step: AliasStep; call: string }> = [];
  for (const [job, body] of Object.entries(wf.jobs ?? {})) {
    (body.steps ?? []).forEach((step, at) => {
      for (const call of lines(step).filter((line) => line.startsWith('bun run smoke'))) smokeCalls.push({ job, at, step, call });
    });
  }
  const firstGated = publishers.find((p) => p.job === 'publish' && !lines(p.step).some((l) => l.includes('scripts/alias_tarball.ts pack')));
  const prePublishGates = smokeCalls.filter((c) => !c.call.includes('--source registry'));
  const registryConfirmations = smokeCalls.filter((c) => c.call.includes('--source registry'));
  if (prePublishGates.length !== 1) {
    faults.push(`release.yml: ${prePublishGates.length} pre-publish \`bun run smoke\` gate step(s) without \`--source registry\`, where 1 (\`bun run smoke -- --case clean\` before \`Publish to npm\`) is required`);
  } else {
    const pre = prePublishGates[0];
    if (pre.job !== 'publish' || pre.call !== 'bun run smoke -- --case clean' || firstGated === undefined || pre.at >= firstGated.at || pre.step.if !== firstGated.step.if) {
      faults.push(`release.yml: the pre-publish smoke gate \`${pre.call}\` in job "${pre.job}" at step ${pre.at + 1} must be \`bun run smoke -- --case clean\` before "Publish to npm" in job "publish" under the same condition`);
    }
  }
  if (registryConfirmations.length === 0) faults.push('release.yml calls no `bun run smoke -- --source registry`, so nothing confirms any name');
  for (const { call } of registryConfirmations) {
    const argv = call.split(/\s+/);
    const given = argv.flatMap((word, i) => (word === '--alias' ? [argv[i + 1] ?? '(nothing)'] : []));
    if ([...given].sort().join() !== [...ALIASES].sort().join()) {
      faults.push(`release.yml: \`${call}\` confirms ${given.length === 0 ? 'no alias' : `the alias(es) ${given.join(', ')}`}, and the aliases published are ${ALIASES.join(', ')}`);
    }
  }
  for (const name of [packageName, ...ALIASES]) {
    if (!doc.includes(`npm view ${name} version`)) faults.push(`RELEASING.md carries no \`npm view ${name} version\`, so the cut's own confirmation of that name is stated nowhere`);
  }
  faults.push(...releaseGraphFaults(wf as ReleaseWorkflow));
  return faults;
}

/** The one clause that picks a publish's dist-tag: `rc` exactly when the version in package.json holds a hyphen. */
const PRERELEASE_TAG_CASE = `case "$(node -p "require('./package.json').version")" in *-*) tag="--tag rc";; esac`;

/**
 * What is wrong with how `release.yml` keeps a prerelease off `latest`, one sentence per fault; empty when there are
 * two `npm publish` steps or more and each one sets `tag=""`, then runs `PRERELEASE_TAG_CASE`, then publishes with
 * `$tag` as its last word and no other `--tag`. A stable version then passes no tag, as before the clause existed.
 */
function prereleaseTagFaults(yml: string): string[] {
  let wf: { jobs?: Record<string, { steps?: AliasStep[] }> };
  try {
    wf = Bun.YAML.parse(yml) as { jobs?: Record<string, { steps?: AliasStep[] }> };
  } catch (error) {
    return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
  }
  const faults: string[] = [];
  let publishes = 0;
  for (const body of Object.values(wf.jobs ?? {})) {
    for (const step of body.steps ?? []) {
      const lines = (step.run ?? '').split('\n').map((line) => line.trim());
      const at = lines.findIndex((line) => /^npm publish(\s|$)/.test(line));
      if (at === -1) continue;
      publishes++;
      const name = step.name ?? '(unnamed step)';
      const reset = lines.indexOf('tag=""');
      const clause = lines.indexOf(PRERELEASE_TAG_CASE);
      if (clause === -1 || clause > at) faults.push(`release.yml "${name}": no \`${PRERELEASE_TAG_CASE}\` before its \`npm publish\`, so a prerelease would go out on latest`);
      else if (reset === -1 || reset > clause) faults.push(`release.yml "${name}": \`tag=""\` is not set before the clause, so a stable version's tag is not empty`);
      const words = lines[at].split(/\s+/);
      if (words[words.length - 1] !== '$tag') faults.push(`release.yml "${name}": \`${lines[at]}\` does not end with $tag, so the clause's tag never reaches npm`);
      if (words.includes('--tag')) faults.push(`release.yml "${name}": \`${lines[at]}\` names a --tag of its own, so the tag does not follow the version`);
    }
  }
  if (publishes < 1 + ALIASES.length) faults.push(`release.yml: ${publishes} \`npm publish\` step(s), where the gated publish and the ${ALIASES.length} aliases are ${1 + ALIASES.length}`);
  return faults;
}

/** One file's bytes inside a tarball, read with tar rather than with the comparison under test. */
function tarMember(tgz: string, path: string): Buffer | null {
  const r = spawnSync('tar', ['-xzOf', `./${basename(tgz)}`, path], { cwd: dirname(tgz), maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

/** The regular files a tarball lists, by `tar -tzf`, independent of the comparison's own directory walk. */
function tarFileCount(tgz: string): number {
  const r = spawnSync('tar', ['-tzf', `./${basename(tgz)}`], { cwd: dirname(tgz), encoding: 'utf8' });
  return r.status === 0 ? r.stdout.split(/\r?\n/).filter((l) => l.trim() !== '' && !l.endsWith('/')).length : -1;
}

/** A copy of `tgz` repacked after `edit` ran on its extraction (`<dir>/package/...`), written into `out`. */
function editedTarball(tgz: string, out: string, edit: (pkgDir: string) => void): string {
  const dir = mkdtempSync(join(out, 'edit-'));
  const fd = fs.openSync(tgz, process.platform === 'win32' ? 'r' : fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error(`tar -xzf ${tgz} could not read its archive: archive is not a regular file`);
    const unpacked = spawnSync('tar', ['-xzf', '-'], { cwd: dir, stdio: [fd, 'pipe', 'pipe'] });
    if (unpacked.status !== 0) throw new Error(`tar -xzf ${tgz} exited ${unpacked.status}`);
  } finally {
    fs.closeSync(fd);
  }
  edit(join(dir, 'package'));
  return packInto(join(dir, 'package'), mkdtempSync(join(out, 'packed-')));
}

export function runAliasControls(
  say: FixtureCaseReporter,
  { ROOT, temp }: Pick<typeof import('../../selftest.ts'), 'ROOT' | 'temp'>,
): void {
  const packageName = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string }).name;

  // AL01 — release.yml publishes each alias it confirms, after the gate, from the tarball it compared.
  const [firstAlias, lastAlias] = [ALIASES[0], ALIASES[ALIASES.length - 1]];
  const confirmed = ALIASES.map((name) => ` --alias ${name}`).join('');
  const yml = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  const doc = readFileSync(join(ROOT, 'RELEASING.md'), 'utf8');
  const standing = aliasWorkflowFaults(yml, doc, packageName);
  const edit = (text: string, from: string, to: string): string | null => (text.includes(from) ? text.split(from).join(to) : null);
  const aliasStepAt = yml.indexOf('      - name: Publish the alias');
  const aliasStep = aliasStepAt === -1 ? '' : yml.slice(aliasStepAt, yml.indexOf('\n\n', aliasStepAt) + 2);
  const preGateAt = yml.indexOf('      - name: Gate parts output through @rig-c/play\n');
  const preGateStep = preGateAt === -1 ? '' : yml.slice(preGateAt, yml.indexOf('\n\n', preGateAt) + 2);
  const gatedStep = '      - name: Publish to npm\n';
  const condition = "    if: ${{ needs.target.outputs.publish == 'true' }}\n";
  const plants: Array<{ what: string; yml: string | null; doc?: string | null; quiet?: boolean }> = [
    { what: `the release run stops confirming ${lastAlias}`, yml: edit(yml, `"$version" --wait 15 --case clean${confirmed}`, `"$version" --wait 15 --case clean${confirmed.replace(` --alias ${lastAlias}`, '')}`) },
    { what: `the re-run stops confirming ${firstAlias}`, yml: edit(yml, `"$VERSION" --wait 15 --case clean${confirmed}`, `"$VERSION" --wait 15 --case clean${confirmed.replace(` --alias ${firstAlias}`, '')}`) },
    { what: `${lastAlias} is packed under another name`, yml: edit(yml, `pack --name ${lastAlias} `, `pack --name ${lastAlias}-other `) },
    { what: `${firstAlias} is packed twice and ${lastAlias} not at all`, yml: edit(yml, `pack --name ${lastAlias} `, `pack --name ${firstAlias} `) },
    { what: 'the alias step is dropped', yml: aliasStep === '' ? null : edit(yml, aliasStep, '') },
    { what: 'the alias is published ahead of the gated publish', yml: aliasStep === '' ? null : edit(yml.replace(aliasStep, ''), gatedStep, `${aliasStep}${gatedStep}`) },
    { what: 'the alias step publishes the checkout instead of the tarball', yml: edit(yml, 'npm publish "$alias_tgz" --provenance', 'npm publish --provenance') },
    { what: 'the publish job loses the release condition', yml: edit(yml, condition, '') },
    { what: 'the pre-publish smoke gate step is dropped', yml: preGateStep === '' ? null : edit(yml, preGateStep, '') },
    { what: 'the pre-publish smoke gate is moved after Publish to npm', yml: preGateStep === '' ? null : edit(yml.replace(preGateStep, ''), aliasStep, `${preGateStep}${aliasStep}`) },
    { what: `RELEASING.md stops confirming ${firstAlias}`, yml, doc: edit(doc, `npm view ${firstAlias} version`, `npm view ${firstAlias} dist-tags`) },
    { what: 'an alias step is renamed', yml: edit(yml, `name: Publish the alias ${lastAlias}`, 'name: Another name'), quiet: true },
  ];
  const probes: string[] = [];
  const cases: string[] = [];
  for (const plant of plants) {
    const plantedDoc = plant.doc === undefined ? doc : plant.doc;
    if (plant.yml === null || plantedDoc === null) {
      probes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
      continue;
    }
    const raised = aliasWorkflowFaults(plant.yml, plantedDoc, packageName).filter((f) => !standing.includes(f));
    if (plant.quiet === true) {
      if (raised.length > 0) probes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
      cases.push(`${plant.what} -> quiet`);
      continue;
    }
    if (raised.length === 0) probes.push(`"${plant.what}" was planted and this gate did not fire`);
    cases.push(`${plant.what} -> ${raised.length}: ${raised[0]?.slice(0, 160) ?? 'no fault'}`);
  }
  say(
    'AL01_RELEASE_YML_PUBLISHES_THE_ALIAS_AFTER_THE_GATED_PUBLISH_FROM_THE_TARBALL_IT_COMPARED_AND_CONFIRMS_THE_SAME_ALIAS',
    standing.length === 0 && probes.length === 0,
    `${standing.length === 0 ? `release.yml packs each of ${ALIASES.join(' and ')} — the names scripts/alias_tarball.ts holds — in a step of its own after the gated \`npm publish\` in the same job, under the same condition, and publishes the tarball it printed; every \`bun run smoke\` call confirms both; RELEASING.md carries \`npm view\` for ${[packageName, ...ALIASES].join(', ')}` : standing.join('; ')}` +
      `${probes.length === 0 ? '' : `; ${probes.join('; ')}`} — over ${plants.length} plant(s): ${cases.join('; ')}`,
    "an alias named in three places drifts in the one nobody reads, and an alias published ahead of the gate or from another tree than the one compared is the same files only by luck (rig-c's CUR122, rigc#1258); with two aliases (#222), one dropped from a step or a confirmation is the same drift",
  );

  // AL02–AL05 read tarballs packed from this tree into a temporary directory; the checkout is held untouched.
  const work = temp('alias');
  const rootBefore = readdirSync(ROOT).sort().join('\n');
  const manifestBefore = readFileSync(join(ROOT, 'package.json'));
  // The control a refusal from the script is reported under, so a pack that cannot be made is a named FAIL, not a crash.
  let pending = 'AL02_THIS_TREE_PACKED_UNDER_THE_ALIAS_CARRIES_THE_SAME_FILES_AND_THE_CHECKOUT_IS_NOT_TOUCHED';
  try {
    const primary = packInto(ROOT, join(work, 'package'));
    const listed = tarFileCount(primary);
    // Every alias packed from the package tarball, as the release steps do; the first also straight from the tree.
    const packs = ALIASES.map((name) => {
      const pack = packAlias(name, join(work, `alias-${name}`), primary);
      const manifest = tarMember(pack.tgz, ALIAS_MANIFEST);
      return { name, pack, declared: manifest === null ? null : (JSON.parse(manifest.toString('utf8')) as { name?: string }).name };
    });
    const made = packs[0].pack;
    const reread = packAlias(ALIASES[0], join(work, 'alias-from-tree'));
    const untouched = readdirSync(ROOT).sort().join('\n') === rootBefore && readFileSync(join(ROOT, 'package.json')).equals(manifestBefore);
    say(
      'AL02_THIS_TREE_PACKED_UNDER_THE_ALIAS_CARRIES_THE_SAME_FILES_AND_THE_CHECKOUT_IS_NOT_TOUCHED',
      packs.every(
        ({ name, pack, declared }) =>
          pack.comparison.faults.length === 0 && pack.comparison.name === packageName && pack.comparison.alias === name && declared === name && pack.comparison.files === listed,
      ) &&
        reread.comparison.faults.length === 0 &&
        listed > 0 &&
        reread.comparison.files === listed &&
        untouched,
      `${packageName} packed from this tree and repacked as ${packs
        .map(({ declared, pack }) => `${declared ?? '(no manifest)'}: ${pack.comparison.faults.length === 0 ? `no difference but the name line over ${pack.comparison.files} file(s)` : pack.comparison.faults.join('; ')}`)
        .join(' | ')}; \`tar -tzf\` lists ${listed}; ` +
        `${ALIASES[0]} packed again from the tree with no --tarball: ${reread.comparison.faults.length === 0 ? `${reread.comparison.files} file(s), no difference` : reread.comparison.faults.join('; ')}; the checkout's entries and package.json ${untouched ? 'unchanged' : 'CHANGED'}`,
      "the positive control the planted ones below stand beside: the alias is this tree's own pack with one line changed, and making it writes nothing where the gate and the confirmation read",
    );

    pending = 'AL03_ONE_BYTE_APPENDED_TO_ONE_FILE_OF_THE_ALIAS_IS_NAMED_BY_PATH_SIZES_AND_OFFSET';
    // AL03 — one byte appended to one file of the alias is named by its path, both sizes and where they part.
    const readme = readFileSync(join(ROOT, 'README.md')).length;
    const oneByte = editedTarball(made.tgz, work, (pkg) => writeFileSync(join(pkg, 'README.md'), Buffer.concat([readFileSync(join(pkg, 'README.md')), Buffer.from('x')])));
    const byteReading = compareTarballs(primary, oneByte);
    const wantByte = `package/README.md differs: ${readme} byte(s) in ${packageName}'s tarball and ${readme + 1} in ${ALIASES[0]}'s, first parting at byte ${readme}`;
    say(
      'AL03_ONE_BYTE_APPENDED_TO_ONE_FILE_OF_THE_ALIAS_IS_NAMED_BY_PATH_SIZES_AND_OFFSET',
      byteReading.faults.length === 1 && byteReading.faults[0] === wantByte && made.comparison.faults.length === 0,
      `planted: one byte appended to package/README.md of the alias -> ${byteReading.faults.length} fault(s): ${byteReading.faults.join('; ') || 'none'} (by hand: the README is ${readme} byte(s) in this tree, so "${wantByte}"); the unplanted pair: ${made.comparison.faults.length} fault(s)`,
      'the two tarballs cannot share a hash, so the promise is the unpacked content; a difference the size of one byte is the smallest it has to see, and it has to say where',
    );

    pending = 'AL04_A_FILE_ADDED_OR_REMOVED_A_NAME_UNCHANGED_AND_A_MANIFEST_EDITED_BEYOND_ITS_NAME_ARE_EACH_NAMED';
    // AL04 — a file added, a file removed, the name left as it was, and a manifest edited beyond its name line.
    const extra = editedTarball(made.tgz, work, (pkg) => writeFileSync(join(pkg, 'src', 'planted_extra.ts'), 'export {};\n'));
    const missing = editedTarball(made.tgz, work, (pkg) => rmSync(join(pkg, 'NOTICE.md')));
    const versioned = editedTarball(made.tgz, work, (pkg) => {
      const m = join(pkg, 'package.json');
      writeFileSync(m, readFileSync(m, 'utf8').replace(/^(\s*"version"\s*:\s*")[^"]*(")/m, '$19.9.9$2'));
    });
    const readings: Array<[string, string[], string]> = [
      ['a file added to the alias', compareTarballs(primary, extra).faults, `package/src/planted_extra.ts is in ${ALIASES[0]}'s tarball and not in ${packageName}'s`],
      ['a file removed from the alias', compareTarballs(primary, missing).faults, `package/NOTICE.md is in ${packageName}'s tarball and not in ${ALIASES[0]}'s`],
      ['the package compared with itself', compareTarballs(primary, primary).faults, `${ALIAS_MANIFEST} names the alias ${JSON.stringify(packageName)}, the package's own name, so the second tarball is not under another name`],
      ['the alias version edited', compareTarballs(primary, versioned).faults, `${ALIAS_MANIFEST} differs beyond its name line`],
    ];
    const misread = readings.filter(([, faults, want]) => faults.length !== 1 || !faults[0].startsWith(want));
    say(
      'AL04_A_FILE_ADDED_OR_REMOVED_A_NAME_UNCHANGED_AND_A_MANIFEST_EDITED_BEYOND_ITS_NAME_ARE_EACH_NAMED',
      misread.length === 0,
      readings.map(([what, faults]) => `${what} -> ${faults.length} fault(s): ${faults.join(' | ').slice(0, 220) || 'none'}`).join('; ') +
        (misread.length === 0 ? '' : `; not read as required: ${misread.map(([what, , want]) => `${what} (one fault starting "${want}")`).join('; ')}`),
      'the one permitted difference is the name line; every other way two tarballs can part has to be named by the path it parts at, or the alias carries different files and the confirmation says it does not',
    );

    pending = 'AL05_THE_COMPARE_EXITS_0_1_2_AND_THE_SMOKE_REFUSES_AN_ALIAS_IT_COULD_NOT_CONFIRM';
    // AL05 — the script's command line: exit 0 on the pair, 1 on the planted one, 2 on a call that measures nothing;
    // the smoke's --alias refused where it would confirm nothing, before any network.
    const cli = (args: string[]): { status: number; out: string } => {
      const r = spawnSync('bun', [join(ROOT, 'scripts', 'alias_tarball.ts'), ...args], { cwd: work, encoding: 'utf8' });
      return { status: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
    };
    const smoke = (args: string[]): { status: number; out: string } => {
      const r = spawnSync('bun', [join(ROOT, 'scripts', 'install_smoke.ts'), ...args], { cwd: work, encoding: 'utf8' });
      return { status: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
    };
    const same = cli(['compare', primary, made.tgz]);
    const differs = cli(['compare', primary, oneByte]);
    const absent = cli(['compare', primary, join(work, 'no-such.tgz')]);
    const ownName = cli(['pack', '--name', packageName, '--out', join(work, 'own'), '--tarball', primary]);
    const twoNames = renamed(`{\n  "name": "${packageName}",\n  "x": {\n    "name": "${packageName}"\n  }\n}\n`, packageName, ALIASES[0]);
    const noName = renamed('{\n  "version": "1.0.0"\n}\n', packageName, ALIASES[0]);
    // `--case` names no case and `--wait 0` asks once, so a smoke that lost a refusal ends in seconds rather than a battery.
    const tree = smoke(['--case', 'no-such-case', '--alias', ALIASES[0]]);
    const self = smoke(['--case', 'no-such-case', '--wait', '0', '--source', 'registry', '--alias', ALIASES[0], '--alias', packageName]);
    const bare = smoke(['--case', 'no-such-case', '--wait', '0', '--source', 'registry', '--alias', ALIASES[0], '--alias']);
    const twice = smoke(['--case', 'no-such-case', '--wait', '0', '--source', 'registry', '--alias', ALIASES[0], '--alias', ALIASES[0]]);
    const barePlay = smoke(['--case', 'no-such-case', '--play-version']);
    const twicePlay = smoke(['--case', 'no-such-case', '--play-version', '1.17.0', '--play-version', 'latest']);
    const help = smoke(['--help']);
    const cliOk =
      same.status === 0 &&
      same.out.includes('PASS  ALIAS_SAME_CONTENT') &&
      differs.status === 1 &&
      differs.out.includes('package/README.md differs') &&
      absent.status === 2 &&
      ownName.status === 2 &&
      ownName.out.includes("is the package's own name") &&
      twoNames === null &&
      noName === null;
    const refusal = 'FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES';
    const retryLines: string[] = [];
    const retryNaps: number[] = [];
    let packCalls = 0;
    const retryReading = confirmAlias(`${packageName}@1.60.2`, primary, `${ALIASES[0]}@1.60.2`, DEFAULT_ALIAS_WAIT_MINUTES, '1.60.2', 'by-hand', {
      run: (_cmd, args) => {
        if (args[0] === 'view') return { status: 0, out: '1.60.2\n' };
        packCalls += 1;
        if (packCalls === 1) return { status: 1, out: 'npm error code ETARGET\n' };
        const dest = args[args.indexOf('--pack-destination') + 1];
        copyFileSync(made.tgz, join(dest, 'alias.tgz'));
        return { status: 0, out: '' };
      },
      sleep: (ms) => retryNaps.push(ms),
      log: (line) => retryLines.push(line),
    });
    const lateLines: string[] = [];
    const lateReading = confirmAlias(`${packageName}@1.60.2`, primary, `${ALIASES[0]}@1.60.2`, 0, '1.60.2', 'by-hand', {
      run: () => ({ status: 1, out: 'npm error code E404\n' }),
      sleep: () => {},
      log: (line) => lateLines.push(line),
    });
    const waitOk =
      DEFAULT_ALIAS_WAIT_MINUTES === 15 &&
      EXIT_NOT_SERVED === 3 &&
      EXIT_ALIAS_WAIT === 4 &&
      retryReading === 'same' &&
      retryNaps.join(',') === '5000' &&
      retryLines.some((l) => l.includes(`waiting up to 15 min for the registry to serve ${ALIASES[0]}@1.60.2 (packument and tarball)`)) &&
      retryLines.some((l) => l.includes('packument served on attempt 1') && l.includes('tarball not served yet') && l.includes('into its 15 min wait')) &&
      retryLines.some((l) => l.includes(`PASS  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry served ${ALIASES[0]}@1.60.2`)) &&
      lateReading === 'late' &&
      lateLines.some((l) => l.includes(`waiting up to 0 min for the registry to serve ${ALIASES[0]}@1.60.2 (packument and tarball)`)) &&
      lateLines.some((l) => l.includes(`WAIT  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry did not serve ${ALIASES[0]}@1.60.2 within its 0 min wait`) && l.includes(`${packageName}@1.60.2 installed and passed, and the alias is still waiting on the registry`)) &&
      !lateLines.some((l) => l.includes(refusal)) &&
      doc.includes('40021159671') &&
      doc.includes('2m 26s') &&
      doc.includes('| `4` |');
    const smokeOk =
      tree.status === 1 &&
      tree.out.includes(refusal) &&
      tree.out.includes('is for `--source registry`') &&
      self.status === 1 &&
      self.out.includes('is the name this tree publishes') &&
      bare.status === 1 &&
      bare.out.includes('needs the other name') &&
      twice.status === 1 &&
      twice.out.includes('is given twice') &&
      barePlay.status === 1 &&
      barePlay.out.includes('FAIL  SMOKE_PLAY_LOADS_THE_BUILD: --play-version needs a version or dist-tag') &&
      twicePlay.status === 1 &&
      twicePlay.out.includes('FAIL  SMOKE_PLAY_LOADS_THE_BUILD: --play-version is given twice') &&
      help.status === 0 &&
      help.out.includes('--alias <name>') &&
      help.out.includes('--play-version <ver>') &&
      help.out.includes('4  the main package installed and passed') &&
      ![tree, self, bare, twice, barePlay, twicePlay].some((r) => r.out.includes('install smoke —')) &&
      waitOk;
    say(
      'AL05_THE_COMPARE_EXITS_0_1_2_AND_THE_SMOKE_REFUSES_AN_ALIAS_IT_COULD_NOT_CONFIRM',
      cliOk && smokeOk,
      `compare: the pair ${same.status}, the one-byte plant ${differs.status}, an absent tarball ${absent.status}; pack under the package's own name ${ownName.status}; a manifest with two name lines and one with none -> ${twoNames === null ? 'refused' : 'rewritten'}, ${noName === null ? 'refused' : 'rewritten'} (0, 1, 2, 2, refused, refused required); ` +
        `smoke: --alias on a tree source ${tree.status}, a second --alias naming the package itself ${self.status}, a second --alias with no name ${bare.status}, the same --alias twice ${twice.status} (1, 1, 1, 1 required, each before the run's header line), --help ${help.status} and ${help.out.includes('--alias <name>') ? 'lists' : 'does NOT list'} --alias; ` +
        `alias wait: ${DEFAULT_ALIAS_WAIT_MINUTES} min per alias, packument-first tarball retry -> ${retryReading} after ${retryNaps.length} sleep(s), unserved alias after main passed -> ${lateReading} (WAIT, exit ${EXIT_ALIAS_WAIT} vs main exit ${EXIT_NOT_SERVED})`,
      'a confirmation given a flag it cannot use would print a reading nobody took; the refusal has to come before the registry is asked anything, and an alias whose tarball lags its packument or is still arriving after the main package passed is retried within its own 15 min wait and reported as WAIT (exit 4), never as a broken cut',
    );
  } catch (error) {
    if (!(error instanceof AliasTarballError)) throw error;
    say(pending, false, `scripts/alias_tarball.ts refused: ${error.message.slice(0, 600)}`, 'the pack or the extraction this control reads could not be made, so it measured nothing');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  // AL06 — the alias spellings TY12 admits, and only those.
  const forms: Array<[string, number]> = [
    [`Publish the alias ${FORMER_PACKAGE_NAME}`, 0],
    [`and the alias \`${FORMER_PACKAGE_NAME}\`, the name`, 0],
    [`bun scripts/alias_tarball.ts pack --name ${FORMER_PACKAGE_NAME} --out x`, 0],
    [`bun run smoke -- --case clean --alias ${FORMER_PACKAGE_NAME}`, 0],
    [`npm view ${FORMER_PACKAGE_NAME} version`, 0],
    [`npm install -g ${FORMER_PACKAGE_NAME}`, 1],
    [`npm view ${FORMER_PACKAGE_NAME} dist-tags`, 1],
    [`--alias ${FORMER_PACKAGE_NAME}-other`, 1],
    [`the ${FORMER_PACKAGE_NAME} alias`, 1],
  ];
  const read = forms.map(([line, want]) => [line, want, formerNameLines('plant.md', line).length] as const);
  const wrong = read.filter(([, want, got]) => want !== got);
  say(
    'AL06_THE_ALIAS_IS_SPELLED_ONLY_WHERE_IT_IS_NAMED_AS_THE_ALIAS',
    ALIASES.join() === [COMMAND_NAME, FORMER_PACKAGE_NAME].join() && wrong.length === 0,
    `ALIASES ${ALIASES.join(', ')} ${ALIASES.join() === [COMMAND_NAME, FORMER_PACKAGE_NAME].join() ? 'are' : 'are NOT'} the command's name and the first former name; ${read.map(([line, want, got]) => `"${line}" -> ${got} hit(s) (${want} required)`).join('; ')}`,
    'the former name stays published as the alias, which is permanent rather than a transition; TY12 admits it introduced as the alias, in the pack and confirmation flags and in the registry confirmation, so an install line or a command naming it still goes red',
  );

  // AL07 — a prerelease goes out under the `rc` dist-tag on both publishes, and a stable version under none.
  const tagFaults = prereleaseTagFaults(yml);
  const gatedLine = 'npm publish "$x" --provenance --access public $tag';
  const clauseLine = `          ${PRERELEASE_TAG_CASE}\n`;
  const firstClause = yml.indexOf(clauseLine);
  const lastClause = yml.lastIndexOf(clauseLine);
  const cut = (at: number): string | null => (at === -1 ? null : yml.slice(0, at) + yml.slice(at + clauseLine.length));
  const tagPlants: Array<{ what: string; yml: string | null; want: string }> = [
    { what: 'the gated publish drops $tag', yml: edit(yml, gatedLine, 'npm publish "$x" --provenance --access public'), want: 'does not end with $tag' },
    { what: "the alias's clause removed", yml: firstClause === lastClause ? null : cut(lastClause), want: 'Publish the alias' },
    { what: 'the clause matches rc instead of a hyphen', yml: edit(yml, 'in *-*) tag="--tag rc"', 'in *rc*) tag="--tag rc"'), want: 'a prerelease would go out on latest' },
    { what: 'the gated publish always tags rc', yml: yml.includes(`          tag=""\n${clauseLine}`) ? yml.replace(`          tag=""\n${clauseLine}`, '          tag="--tag rc"\n') : null, want: '"Publish to npm": no `case' },
    { what: 'a hard --tag next beside $tag', yml: edit(yml, gatedLine, 'npm publish "$x" --provenance --access public --tag next $tag'), want: 'names a --tag of its own' },
  ];
  const tagCases = tagPlants.map((p) => {
    if (p.yml === null) return { what: p.what, ok: false, said: 'the edit found nothing to change, so this plant was never made' };
    const raised = prereleaseTagFaults(p.yml).filter((f) => !tagFaults.includes(f));
    return { what: p.what, ok: raised.some((f) => f.includes(p.want)), said: raised.join(' | ') || 'no fault' };
  });
  const releasingSays = doc.includes('prereleases go out under the `rc` dist-tag');
  say(
    'AL07_BOTH_PUBLISHES_TAG_A_HYPHENATED_VERSION_RC_AND_A_STABLE_ONE_NOT_AT_ALL',
    tagFaults.length === 0 && tagCases.every((c) => c.ok) && releasingSays,
    `${tagFaults.length === 0 ? `every \`npm publish\` in release.yml sets tag="" and runs \`${PRERELEASE_TAG_CASE}\` before publishing with $tag last` : tagFaults.join('; ')}; RELEASING.md ${releasingSays ? 'says' : 'does NOT say'} prereleases go out under rc` +
      ` — planted: ${tagCases.map((c) => `${c.what} -> ${c.ok ? 'named' : 'NOT named'} (${c.said.slice(0, 160)})`).join('; ')}`,
    'a 0.16.0 user\'s plain install must not receive a release candidate: npm puts an untagged publish on latest (npm 12 refuses a prerelease without --tag; npm 10 publishes it there), so both names take rc exactly when the version holds a hyphen, and a stable cut passes no tag and publishes as it always did',
  );
}
