import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALIASES } from '../../scripts/alias_tarball.ts';
import type { FixtureCaseReporter } from '../../selftest.ts';

/** The refusals the unified tag/dispatch resolve step names, each as `::error::<CODE>:` (#555, #1262). */
const REPUBLISH_REFUSALS = [
  'RELEASE_DISPATCH_INPUT',
  'RELEASE_TAG_FORM',
  'RELEASE_ALREADY_PUBLISHED',
  'RELEASE_TAG_BELOW_LATEST',
  'RELEASE_REGISTRY_QUERY',
  'RELEASE_DISPATCH_REF',
  'RELEASE_TAG_UNRESOLVED',
  'PROVENANCE_SHA_MISMATCH',
  'RELEASE_TAG_NOT_ON_MAIN',
  'RELEASE_PACKAGE_VERSION',
] as const;

/** The publication job consumes the resolver job's explicit decision. */
const PUBLISH_CONDITION = "${{ needs.target.outputs.publish == 'true' }}";

/** The line RELEASING.md carries for what a failure after the tag leaves, and the two ways out of it (#555, #1262). */
const UNPUBLISHED_CUT_LINE = 'a failure after the tag is pushed leaves a version unpublished; the next cut carries it, or the tag is republished by dispatch';

export interface AliasStep {
  name?: string;
  if?: string;
  run?: string;
}

interface ReleaseStep extends AliasStep {
  id?: string;
  'continue-on-error'?: boolean | string;
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
}

export interface ReleaseWorkflow {
  on?: {
    push?: { tags?: string[]; branches?: string[] };
    workflow_dispatch?: { inputs?: Record<string, { required?: boolean; type?: string }> };
  };
  jobs?: Record<string, { if?: string; needs?: string | string[]; outputs?: Record<string, string>; steps?: ReleaseStep[] }>;
}

/** The split keeps the resolver decision, checkout and reader on one explicit publish path. */
export function releaseGraphFaults(wf: ReleaseWorkflow): string[] {
  const faults: string[] = [];
  const target = wf.jobs?.target;
  const publish = wf.jobs?.publish;
  if (target === undefined) faults.push('release.yml has no target job');
  if (publish === undefined) return [...faults, 'release.yml has no publish job'];
  const needs = typeof publish.needs === 'string' ? [publish.needs] : publish.needs ?? [];
  if (!needs.includes('target')) faults.push('release.yml: publish job does not need target');
  if (publish.if !== PUBLISH_CONDITION) faults.push(`release.yml: publish job runs under ${JSON.stringify(publish.if ?? null)}, required ${PUBLISH_CONDITION}`);
  for (const name of ['publish', 'tag', 'sha', 'canonical', 'rig_parts', 'spine_parts']) {
    if (target?.outputs?.[name] !== `\${{ steps.target.outputs.${name} }}`) faults.push(`release.yml: target job output ${name} does not expose steps.target.outputs.${name}`);
  }
  const steps = publish.steps ?? [];
  for (const step of steps) {
    const label = step.name ?? step.uses ?? step.id ?? '(unnamed)';
    if (step.if !== undefined) faults.push(`release.yml: "${label}" runs under ${JSON.stringify(step.if)}, required an unconditional step inside the publish job`);
    const text = JSON.stringify(step);
    if (text.includes('steps.target.outputs.')) faults.push(`release.yml: "${label}" reads steps.target.outputs across the job boundary`);
    if (text.includes('steps.release.outputs.')) faults.push(`release.yml: "${label}" reads steps.release.outputs, which a dispatch never sets`);
    if ((step.uses ?? '').startsWith('actions/checkout@') && step.with?.ref !== '${{ needs.target.outputs.sha || needs.target.outputs.tag }}') faults.push(`release.yml: publish checkout takes ${JSON.stringify(step.with?.ref ?? null)}, not the resolved tag or verified SHA`);
  }
  const proofAt = steps.findIndex((step) => step.id === 'reuse');
  const proof = steps[proofAt];
  if (proof === undefined || !/^rig-c\/core\/\.github\/actions\/tree-verdict@[0-9a-f]{40}$/.test(proof.uses ?? '') || proof.if !== undefined || proof['continue-on-error'] !== undefined || proof.with?.purpose !== 'publish' || proof.with?.declaration !== 'scripts/tree-verdict.json') faults.push('release.yml: publication reader has no unconditional pinned publish proof');
  const readerAt = steps.findIndex((step) => step.id === 'publication-reader');
  const reader = steps[readerAt];
  const readerCommand = 'node "$TREE_VERDICT_TOOLS/lifecycle.mjs" --declaration scripts/tree-verdict.json --verdict-path "$TREE_VERDICT_PATH"';
  if (reader === undefined || reader.run !== readerCommand || reader.if !== undefined || reader['continue-on-error'] !== undefined || readerAt <= proofAt || reader.env?.TREE_VERDICT_TOOLS !== '${{ steps.reuse.outputs.tooling-path }}' || reader.env?.TREE_VERDICT_PATH !== '${{ steps.reuse.outputs.verdict-path }}') faults.push('release.yml: publication reader must run unconditionally after its proof with the exact lifecycle command and evidence');
  const beforeGate = steps.findIndex((step) => (step.run ?? '').trim() === 'bun run smoke -- --case clean');
  const publications = steps.flatMap((step, at) => /\bnpm (?:publish|pack)\b|scripts\/alias_tarball\.ts pack/.test(step.run ?? '') ? [at] : []);
  if (readerAt === -1 || beforeGate === -1 || beforeGate >= readerAt || publications.some((at) => readerAt >= at)) faults.push('release.yml: smoke must precede the publication reader, which must precede every pack or publish');
  return faults;
}

/**
 * What is wrong with how `release.yml` validates version-tag pushes and tag dispatches, and with how
 * RELEASING.md says so, one sentence per fault; empty when push triggers on `tags: ['v*']` without release-please,
 * dispatch takes an optional `tag` beside an optional `version`, the `target` job checks out `github.sha` and runs
 * one `target` step naming each refusal in `REPUBLISH_REFUSALS` without requiring a pre-existing GitHub release,
 * the publication job runs under `PUBLISH_CONDITION` and reads the tag from `needs.target`, the `confirm` job runs
 * on a `version` dispatch alone, and no `run:` block interpolates an input.
 */
function republishFaults(ROOT: string, yml: string, doc: string, packageName: string): string[] {
  let wf: ReleaseWorkflow;
  try {
    wf = Bun.YAML.parse(yml) as ReleaseWorkflow;
  } catch (error) {
    return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
  }
  const faults: string[] = [];
  const pushTags = wf.on?.push?.tags ?? [];
  if (wf.on?.push?.branches !== undefined || pushTags.join(',') !== 'v*') {
    faults.push(`release.yml: push trigger is ${JSON.stringify(wf.on?.push ?? null)}, where tags ["v*"] without branches is required`);
  }
  if (existsSync(join(ROOT, 'release-please-config.json')) || existsSync(join(ROOT, '.release-please-manifest.json'))) {
    faults.push('release-please config or manifest still exists in the repository root');
  }
  const ciWf = Bun.YAML.parse(readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')) as { jobs?: Record<string, unknown> };
  if (ciWf.jobs?.ships !== undefined) faults.push('ci.yml still defines the obsolete ships job');
  const inputs = wf.on?.workflow_dispatch?.inputs ?? {};
  for (const name of ['tag', 'version']) {
    const input = inputs[name];
    if (input === undefined) faults.push(`release.yml: workflow_dispatch has no \`${name}\` input`);
    else if (input.required !== false || input.type !== 'string') faults.push(`release.yml: the dispatch input \`${name}\` is ${JSON.stringify({ required: input.required ?? null, type: input.type ?? null })}, where an optional string is what lets a dispatch give the other input alone`);
  }
  const targetJob = wf.jobs?.target;
  const steps = targetJob?.steps ?? [];
  if (targetJob === undefined) faults.push('release.yml has no target job');
  const jobIf = targetJob?.if ?? '';
  if (!jobIf.includes("github.event_name == 'push'") || !jobIf.includes("inputs.tag != ''")) faults.push(`release.yml: the target job runs under ${JSON.stringify(targetJob?.if ?? null)}, which does not admit both a push and a \`tag\` dispatch`);
  const please = steps.findIndex((s) => (s.uses ?? '').startsWith('googleapis/release-please-action@'));
  if (please !== -1) faults.push('release.yml: the target job still runs release-please');
  const targetCheckout = steps.findIndex((s) => (s.uses ?? '').startsWith('actions/checkout@'));
  const target = steps.findIndex((s) => s.id === 'target');
  if (targetCheckout === -1 || steps[targetCheckout]?.with?.ref !== '${{ github.sha }}') {
    faults.push('release.yml: the target job must check out ${{ github.sha }} before resolving the tag');
  }
  if (target === -1) faults.push('release.yml: the target job has no step with id `target` resolving the tag to publish');
  else {
    if (targetCheckout !== -1 && target <= targetCheckout) faults.push('release.yml: the resolve step must run after the target checkout');
    if (steps[target].if !== undefined) faults.push(`release.yml: the resolve step runs under ${JSON.stringify(steps[target].if)}, so a dispatch could skip its refusals`);
    const run = steps[target].run ?? '';
    for (const code of REPUBLISH_REFUSALS) if (!run.includes(`::error::${code}:`)) faults.push(`release.yml: the resolve step never prints \`::error::${code}:\`, so that refusal is not made by name`);
    if (run.includes('RELEASE_TAG_UNRELEASED') || run.includes('gh release view')) faults.push('release.yml: the resolve step still requires a pre-existing GitHub release');
    if (!run.includes('git rev-parse HEAD')) faults.push('release.yml: the resolve step does not verify the checked-out HEAD SHA');
    if (!run.includes('compare/refs%2Fheads%2Fmain...$tag_sha')) faults.push('release.yml: the resolve step does not verify protected-main ancestry');
    if (!run.includes("require('./package.json').version")) faults.push('release.yml: the resolve step does not verify package.json version');
    const already = run.indexOf('::error::RELEASE_ALREADY_PUBLISHED:');
    const below = run.indexOf('::error::RELEASE_TAG_BELOW_LATEST:');
    if (already !== -1 && below !== -1 && below < already) faults.push('release.yml: the resolve step refuses RELEASE_TAG_BELOW_LATEST before RELEASE_ALREADY_PUBLISHED, so a version already served is named as below latest');
    if (!run.includes(`registry_version "${packageName}"`)) faults.push(`release.yml: the resolve step does not read \`npm view "${packageName}" version\`, so a tag below the registry's latest is not refused`);
    if (!run.includes(`for name in ${[packageName, ...ALIASES].join(' ')}; do`) || !run.includes('registry_version "$name@$version"')) faults.push(`release.yml: the resolve step does not read \`npm view "${packageName}@$version" version\`, so a version the registry serves is not refused under the package's name`);
    for (const [variable, source] of [['INPUT_TAG', '${{ inputs.tag }}'], ['INPUT_VERSION', '${{ inputs.version }}']] as const) {
      if (steps[target].env?.[variable] !== source) faults.push(`release.yml: the resolve step's env does not set ${variable} to ${source}`);
    }
  }
  faults.push(...releaseGraphFaults(wf));
  const confirmIf = wf.jobs?.confirm?.if ?? '';
  if (!confirmIf.includes("inputs.version != ''") || !confirmIf.includes("inputs.tag == ''")) faults.push(`release.yml: the confirm job runs under ${JSON.stringify(wf.jobs?.confirm?.if ?? null)}, so it can run on a \`tag\` dispatch or with no version`);
  for (const [job, body] of Object.entries(wf.jobs ?? {})) {
    for (const step of body.steps ?? []) {
      if (/\$\{\{[^}]*\b(?:github\.event\.)?inputs\./.test(step.run ?? '')) faults.push(`release.yml: "${step.name ?? step.uses ?? '(unnamed)'}" in job "${job}" interpolates an input into its script; inputs reach a run block through env only`);
    }
  }
  if (!doc.includes(UNPUBLISHED_CUT_LINE)) faults.push(`RELEASING.md does not carry "${UNPUBLISHED_CUT_LINE}"`);
  if (!/gh workflow run release\.yml --ref (v[\w.-]+) -f tag=\1/.test(doc)) faults.push('RELEASING.md does not give the dispatch with matching --ref and tag');
  for (const code of REPUBLISH_REFUSALS) if (!doc.includes(code)) faults.push(`RELEASING.md does not name the refusal ${code}`);
  if (doc.includes('RELEASE_TAG_UNRELEASED')) faults.push('RELEASING.md still names the removed refusal RELEASE_TAG_UNRELEASED');
  return faults;
}

export function runRepublishControls(
  say: FixtureCaseReporter,
  ROOT: string,
): void {
  const packageName = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string }).name;
  // AL08 — a version tag is published on push or recovered by dispatch through the same unified validation and steps.
  const yml = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  const doc = readFileSync(join(ROOT, 'RELEASING.md'), 'utf8');
  const standing = republishFaults(ROOT, yml, doc, packageName);
  const edit = (text: string, from: string, to: string): string | null => (text.includes(from) ? text.split(from).join(to) : null);
  const aliasCondition = `      - name: Publish the alias ${ALIASES[0]}\n`;
  const publishCondition = `    if: ${PUBLISH_CONDITION}\n`;
  const readerAt = yml.indexOf('      - name: Gate every publication through the lifecycle reader\n');
  const readerStep = readerAt === -1 ? '' : yml.slice(readerAt, yml.indexOf('\n\n', readerAt) + 2);
  const smokeAt = yml.indexOf('      - name: Gate parts output through @rig-c/play\n');
  const smokeStep = smokeAt === -1 ? '' : yml.slice(smokeAt, yml.indexOf('\n\n', smokeAt) + 2);
  const plants: Array<{ what: string; yml: string | null; doc?: string | null; want: string }> = [
    { what: 'push trigger reverts to branches main', yml: edit(yml, "  push:\n    tags: ['v*']", '  push:\n    branches: [main]'), want: 'push trigger is' },
    { what: 'the tag input dropped', yml: edit(yml, '      tag:\n        description:', '      tagged:\n        description:'), want: 'no `tag` input' },
    { what: 'the version input required again', yml: edit(yml, '(leave tag empty)\n        required: false', '(leave tag empty)\n        required: true'), want: 'the dispatch input `version`' },
    { what: 'release-please step reintroduced', yml: edit(yml, '      - name: Resolve the tag to publish\n', '      - uses: googleapis/release-please-action@v4\n      - name: Resolve the tag to publish\n'), want: 'still runs release-please' },
    { what: 'target checkout omitted', yml: edit(yml, '      - uses: actions/checkout@v4\n        with:\n          ref: ${{ github.sha }}\n\n', ''), want: 'must check out ${{ github.sha }}' },
    { what: 'an alias publish keyed on release-please again', yml: edit(yml, aliasCondition, `${aliasCondition}        if: \${{ steps.release.outputs.release_created == 'true' }}\n`), want: `"Publish the alias ${ALIASES[0]}" runs under` },
    { what: 'the confirmation reads the cut tag again', yml: edit(yml, 'TAG_NAME: ${{ needs.target.outputs.tag }}', 'TAG_NAME: ${{ steps.release.outputs.tag_name }}'), want: 'reads steps.release.outputs' },
    { what: 'the checkout takes the cut tag again', yml: edit(yml, 'ref: ${{ needs.target.outputs.sha || needs.target.outputs.tag }}', 'ref: ${{ steps.release.outputs.tag_name }}'), want: 'not the resolved tag' },
    { what: 'the publish job loses its condition', yml: edit(yml, publishCondition, ''), want: 'publish job runs under' },
    { what: 'the publish job loses its target dependency', yml: edit(yml, '    needs: target\n', ''), want: 'publish job does not need target' },
    { what: 'the target job loses a published output', yml: edit(yml, '      canonical: ${{ steps.target.outputs.canonical }}\n', ''), want: 'target job output canonical' },
    { what: 'the publish step reads another job local output', yml: edit(yml, 'PUBLISH_NAME: ${{ needs.target.outputs.canonical }}', 'PUBLISH_NAME: ${{ steps.target.outputs.canonical }}'), want: 'reads steps.target.outputs across the job boundary' },
    { what: 'the publication reader becomes conditional', yml: edit(yml, '        id: publication-reader\n', '        id: publication-reader\n        if: false\n'), want: 'publication reader must run unconditionally' },
    { what: 'the publication reader ignores failure', yml: edit(yml, '        id: publication-reader\n', '        id: publication-reader\n        continue-on-error: true\n'), want: 'publication reader must run unconditionally' },
    { what: 'the pinned publication proof is dropped', yml: edit(yml, '        id: reuse\n', '        id: other-proof\n'), want: 'publication reader has no unconditional pinned publish proof' },
    { what: 'the publication reader is dropped', yml: readerStep === '' ? null : edit(yml, readerStep, ''), want: 'publication reader must run unconditionally' },
    { what: 'smoke runs after the publication reader', yml: readerStep === '' || smokeStep === '' ? null : edit(yml.replace(smokeStep, ''), readerStep, `${readerStep}${smokeStep}`), want: 'smoke must precede the publication reader' },
    { what: 'the form refusal dropped', yml: edit(yml, '::error::RELEASE_TAG_FORM:', '::error::'), want: 'RELEASE_TAG_FORM' },
    { what: 'the main-ancestry refusal dropped', yml: edit(yml, '::error::RELEASE_TAG_NOT_ON_MAIN:', '::error::'), want: 'RELEASE_TAG_NOT_ON_MAIN' },
    { what: 'the package-version refusal dropped', yml: edit(yml, '::error::RELEASE_PACKAGE_VERSION:', '::error::'), want: 'RELEASE_PACKAGE_VERSION' },
    { what: 'a pre-existing GitHub release required again', yml: edit(yml, 'version="${tag#v}"', 'gh release view "$tag"; version="${tag#v}"'), want: 'pre-existing GitHub release' },
    { what: 'the below-latest refusal dropped', yml: edit(yml, '::error::RELEASE_TAG_BELOW_LATEST:', '::error::'), want: 'RELEASE_TAG_BELOW_LATEST' },
    { what: "the latest read dropped", yml: edit(yml, `registry_version "${packageName}"`, `registry_version "${packageName}-other"`), want: "below the registry's latest is not refused" },
    { what: 'the registry read under another name', yml: edit(yml, `for name in ${[packageName, ...ALIASES].join(' ')}; do`, `for name in ${['other', ...ALIASES].join(' ')}; do`), want: "under the package's name" },
    { what: 'an input interpolated into the script', yml: edit(yml, 'version="${tag#v}"', 'version="${{ inputs.tag }}"'), want: 'interpolates an input' },
    { what: 'the confirm job runs on a tag dispatch', yml: edit(yml, " && inputs.version != '' && inputs.tag == '' }}", ' }}'), want: 'the confirm job runs under' },
    { what: 'the release job runs on a push only', yml: edit(yml, "    if: ${{ github.event_name == 'push' || inputs.tag != '' || inputs.version == '' }}", "    if: ${{ github.event_name == 'push' }}"), want: 'the target job runs under' },
    { what: "RELEASING.md drops HQ's line", yml, doc: edit(doc, UNPUBLISHED_CUT_LINE, 'a failure after the tag is somebody else\'s'), want: 'RELEASING.md does not carry' },
  ];
  const cases = plants.map((p) => {
    const plantedDoc = p.doc === undefined ? doc : p.doc;
    if (p.yml === null || plantedDoc === null) return { what: p.what, ok: false, said: 'the edit found nothing to change, so this plant was never made' };
    const raised = republishFaults(ROOT, p.yml, plantedDoc, packageName).filter((f) => !standing.includes(f));
    return { what: p.what, ok: raised.some((f) => f.includes(p.want)), said: raised.join(' | ') || 'no fault' };
  });
  say(
    'AL08_A_CUT_TAG_IS_REPUBLISHED_BY_DISPATCH_THROUGH_THE_SAME_STEPS_AND_EACH_REFUSAL_IS_NAMED',
    standing.length === 0 && cases.every((c) => c.ok),
    `${standing.length === 0 ? `release.yml triggers on push tags v* and workflow_dispatch (optional \`tag\` beside \`version\`), resolves and validates the tag in one step naming ${REPUBLISH_REFUSALS.join(', ')} (below-latest after already-published, without requiring a GitHub release), runs the publish job under ${PUBLISH_CONDITION} from the verified SHA with an unconditional reader, interpolates no input into a script, and RELEASING.md says how to cut and dispatch it` : standing.join('; ')}` +
      ` — planted ${plants.length}: ${cases.map((c) => `${c.what} -> ${c.ok ? 'named' : 'NOT named'} (${c.said.slice(0, 160)})`).join('; ')}`,
    'issue #555, #1262: deliberate version-tag pushes and manual tag dispatches share one resolver, gate and publish path without release-please or a pre-existing GitHub release requirement, and an input reaching a script through anything but env is an injection',
  );
}

/** Port of core #1552's closed shell controls: execute the resolver and actual publish bodies, never services. */
export function runPushProvenanceControls(
  say: FixtureCaseReporter,
  { ROOT, temp }: Pick<typeof import('../../selftest.ts'), 'ROOT' | 'temp'>,
): void {
  if (process.platform === 'win32') {
    console.log('  SKIP  AL09_PUSH_PROVENANCE_MATCHES_THE_CUT_TAG_COMMIT_BEFORE_ANY_NAME_IS_PUBLISHED: windows cannot run the POSIX /bin/bash harness with executable shell stubs');
    return;
  }
  const yml = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  const mock = temp('push-provenance');
  const bin = join(mock, 'bin');
  mkdirSync(bin);
  const trace = join(mock, 'calls.txt');
  const commit = '1'.repeat(40);
  const different = '2'.repeat(40);
  const object = '3'.repeat(40);
  const tag = 'v1.2.3';
  const rule = 'PROVENANCE_SHA_MISMATCH';
  const pinned = '${{ needs.target.outputs.sha || needs.target.outputs.tag }}';
  const bodies: Record<string, string> = {
    git: "printf \"git %s\\n\" \"$*\" >> \"$MOCK_TRACE\"\n[ \"$*\" = \"rev-parse HEAD\" ] || exit 91\nprintf \"%s\\n\" \"$MOCK_HEAD\"\nexit \"$MOCK_GIT_EXIT\"\n",
    gh: "printf \"gh %s\\n\" \"$*\" >> \"$MOCK_TRACE\"\nif [ \"$1\" = api ]; then\n  wanted_tag=\"${GITHUB_REF#refs/tags/}\"\n  if [ \"$EVENT\" = workflow_dispatch ]; then wanted_tag=\"$INPUT_TAG\"; fi\n  case \"$*\" in\n    \"api repos/$REPO/commits/refs%2Ftags%2F$wanted_tag --jq .sha\") printf \"%s\\n\" \"$MOCK_COMMIT\"; exit \"$MOCK_API_EXIT\";;\n    \"api repos/$REPO/commits/tags%2F$wanted_tag --jq .sha\") if [ \"$MOCK_KIND\" = tag ]; then exit 1; fi; printf \"%s\\n\" \"$MOCK_COMMIT\"; exit \"$MOCK_API_EXIT\";;\n    \"api repos/$REPO/git/ref/tags/$wanted_tag --jq .sha\") if [ \"$MOCK_KIND\" = tag ]; then printf \"%s\\n\" \"$MOCK_OBJECT\"; else printf \"%s\\n\" \"$MOCK_COMMIT\"; fi; exit \"$MOCK_API_EXIT\";;\n    \"api repos/$REPO/compare/refs%2Fheads%2Fmain...$MOCK_COMMIT --jq .status\") printf \"%s\\n\" \"$MOCK_MAIN_STATUS\"; exit \"$MOCK_MAIN_EXIT\";;\n    *) exit 94;;\n  esac\nfi\nexit 95\n",
    npm: "printf \"npm %s\\n\" \"$*\" >> \"$MOCK_TRACE\"\nif [ \"$1\" = publish ]; then exit 0; fi\nif [ \"$1\" = pack ]; then printf 'mock-primary.tgz\\n'; exit 0; fi\n[ \"$1\" = view ] && [ \"$3\" = version ] || exit 92\nif [ \"$2\" = \"$MOCK_QUERY_SPEC\" ]; then printf '%s\\n' \"$MOCK_QUERY_REPLY\"; exit \"$MOCK_QUERY_EXIT\"; fi\ncase \"$2\" in\n  @rig-c/parts) value=\"$MOCK_LATEST\";;\n  *@*)\n    spec=\"$2\"; name=\"${spec%@*}\"\n    case \"$MOCK_NAMES\" in *\"|$name|\"*) ;; *) exit 96;; esac\n    case \"$MOCK_PRESENT\" in *\"|$name|\"*) value=\"$MOCK_TARGET_VERSION\";; *) printf '{\"error\":{\"code\":\"E404\"}}\\n'; exit 1;; esac;;\n  *) exit 96;;\nesac\nif [ \"${4:-}\" = --json ]; then printf '\"%s\"\\n' \"$value\"; else printf '%s\\n' \"$value\"; fi\n",
    bun: "printf \"bun %s\\n\" \"$*\" >> \"$MOCK_TRACE\"\nif [ \"$1\" = run ] && [ \"$2\" = \"$MOCK_GATE_FAILURE\" ]; then exit 73; fi\ncase \"$*\" in 'run typecheck'|'run lint'|'run selftest') exit 0;; esac\n[ \"$1\" = scripts/alias_tarball.ts ] && [ \"$2\" = pack ] && [ \"$3\" = --name ] || exit 93\nprintf 'mock-%s.tgz\\n' \"$4\"\n",
  };
  for (const [name, body] of Object.entries(bodies)) writeFileSync(join(bin, name), `#!/bin/bash\nset -euo pipefail\n${body}`, { mode: 0o755 });
  // Only the spelling/semver logic and package version reader use real executables.
  // No service command or credentials are inherited by the child.
  symlinkSync('/usr/bin/grep', join(bin, 'grep'));
  writeFileSync(join(bin, 'node'), `#!/bin/bash\nset -euo pipefail\nif [[ "$1" = */lifecycle.mjs ]]; then\n  bun run typecheck && bun run lint && bun run selftest\n  exit $?\nfi\nexec "$MOCK_NODE_EXECUTABLE" "$@"\n`, { mode: 0o755 });
  writeFileSync(join(mock, 'package.json'), JSON.stringify({ version: '1.2.3' }));
  interface Scenario {
    name: string; event?: string; cutTag?: string; inputTag?: string; inputVersion?: string;
    commit?: string; sha?: string; head?: string; gitExit?: string; apiExit?: string;
    mainStatus?: string; mainExit?: string; pkgVersion?: string; served?: string; latest?: string;
    rule?: string; apiReads?: number; kind?: string; present?: readonly string[];
    querySpec?: string; queryReply?: string; queryExit?: string; gateFailure?: string; exit?: number; ref?: string;
  }
  const names = ['@rig-c/parts', ...ALIASES];
  const plans = ['canonical', 'rig_parts', 'spine_parts'];
  const scenarios: Scenario[] = [
    { name: 'matching lightweight push' },
    { name: 'matching behind-main push', mainStatus: 'behind' },
    { name: 'matching annotated push', kind: 'tag' },
    { name: 'prerelease push keeps rc', cutTag: 'v1.2.3-rc.1' },
    { name: 'push from main branch ref refuses', ref: 'refs/heads/main', rule: 'RELEASE_DISPATCH_REF', apiReads: 0 },
    { name: 'push without workflow ref refuses', ref: '', rule: 'RELEASE_DISPATCH_REF', apiReads: 0 },
    { name: 'invalid push tag form', cutTag: 'not-semver', rule: 'RELEASE_TAG_FORM', apiReads: 0 },
    { name: 'invalid cut tag', cutTag: '../heads/main', rule: 'RELEASE_TAG_FORM', apiReads: 0 },
    { name: 'mismatching rerun retains cut tag', sha: different, rule },
    { name: 'checked-out HEAD differs from tag commit on push', head: different, rule },
    { name: 'checked-out HEAD lookup fails on push', gitExit: '1', rule },
    { name: 'checked-out short HEAD refuses on push', head: commit.slice(0, 7), rule },
    { name: 'annotated tag object is not the commit', kind: 'tag', sha: object, rule },
    { name: 'lookup fails with plausible SHA', apiExit: '1', rule: 'RELEASE_TAG_UNRESOLVED' },
    ...['', 'null', commit.slice(0, 7), 'g'.repeat(40), `${commit}\n${different}`, `{"sha":"${commit}"}`].map((value) => ({ name: `invalid commit ${JSON.stringify(value)}`, commit: value, rule: 'RELEASE_TAG_UNRESOLVED' })),
    { name: 'push commit ahead of main refuses', mainStatus: 'ahead', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'push commit diverged from main refuses', mainStatus: 'diverged', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'push main compare failure refuses', mainExit: '1', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'push package version mismatch refuses', pkgVersion: '1.2.2', rule: 'RELEASE_PACKAGE_VERSION' },
    { name: 'push already published refuses', served: '1.2.3', rule: 'RELEASE_ALREADY_PUBLISHED' },
    { name: 'push below latest refuses', latest: '1.2.4', rule: 'RELEASE_TAG_BELOW_LATEST' },
    { name: 'matching dispatch', event: 'workflow_dispatch' },
    { name: 'matching behind-main dispatch', event: 'workflow_dispatch', mainStatus: 'behind' },
    { name: 'dispatch from main refuses old tag', event: 'workflow_dispatch', ref: 'refs/heads/main', rule: 'RELEASE_DISPATCH_REF' },
    { name: 'dispatch from another tag refuses', event: 'workflow_dispatch', ref: 'refs/tags/v1.2.2', rule: 'RELEASE_DISPATCH_REF' },
    { name: 'dispatch without a workflow ref refuses', event: 'workflow_dispatch', ref: '', rule: 'RELEASE_DISPATCH_REF' },
    { name: 'dispatch from same-named branch refuses', event: 'workflow_dispatch', ref: 'refs/heads/v1.2.3', rule: 'RELEASE_DISPATCH_REF' },
    { name: 'matching annotated dispatch', event: 'workflow_dispatch', kind: 'tag' },
    { name: 'dispatch run SHA differs from tag commit', event: 'workflow_dispatch', sha: different, rule },
    { name: 'dispatch checked-out HEAD differs from tag commit', event: 'workflow_dispatch', head: different, rule },
    { name: 'dispatch annotated object is not commit', event: 'workflow_dispatch', kind: 'tag', sha: object, rule },
    { name: 'dispatch commit lookup fails', event: 'workflow_dispatch', apiExit: '1', rule: 'RELEASE_TAG_UNRESOLVED' },
    { name: 'dispatch short commit refuses', event: 'workflow_dispatch', commit: commit.slice(0, 7), rule: 'RELEASE_TAG_UNRESOLVED' },
    { name: 'dispatch null commit refuses', event: 'workflow_dispatch', commit: 'null', rule: 'RELEASE_TAG_UNRESOLVED' },
    { name: 'dispatch commit ahead of main refuses', event: 'workflow_dispatch', mainStatus: 'ahead', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'dispatch commit diverged from main refuses', event: 'workflow_dispatch', mainStatus: 'diverged', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'dispatch main compare failure refuses', event: 'workflow_dispatch', mainExit: '1', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'dispatch package version mismatch refuses', event: 'workflow_dispatch', pkgVersion: '1.2.2', rule: 'RELEASE_PACKAGE_VERSION' },
    { name: 'prerelease dispatch keeps rc', event: 'workflow_dispatch', inputTag: 'v1.2.3-rc.1' },
    { name: 'both dispatch inputs', event: 'workflow_dispatch', inputVersion: '1.2.3', rule: 'RELEASE_DISPATCH_INPUT' },
    { name: 'neither dispatch input', event: 'workflow_dispatch', inputTag: '', rule: 'RELEASE_DISPATCH_INPUT' },
    { name: 'invalid dispatch form', event: 'workflow_dispatch', inputTag: 'main', rule: 'RELEASE_TAG_FORM' },
    { name: 'already published before below latest', event: 'workflow_dispatch', served: '1.2.3', latest: '1.2.4', rule: 'RELEASE_ALREADY_PUBLISHED' },
    { name: 'below latest', event: 'workflow_dispatch', latest: '1.2.4', rule: 'RELEASE_TAG_BELOW_LATEST' },
    // Fixed before the resolver change: every subset, not just the reported alias failure.
    ...Array.from({ length: 8 }, (_, mask) => ({
      name: `registry subset ${mask}: ${names.filter((_, i) => (mask & (1 << i)) !== 0).join(',') || 'none'} served`,
      event: 'workflow_dispatch', present: names.filter((_, i) => (mask & (1 << i)) !== 0),
      ...(mask === 7 ? { rule: 'RELEASE_ALREADY_PUBLISHED' } : {}),
    })),
    ...['typecheck', 'lint', 'selftest'].map(gateFailure => ({ name: `alias recovery ${gateFailure} fails closed`, event: 'workflow_dispatch', present: names.slice(0, 2), gateFailure, exit: 73 })),
    { name: 'partial below latest', event: 'workflow_dispatch', present: names.slice(0, 2), latest: '1.2.4', rule: 'RELEASE_TAG_BELOW_LATEST' },
    { name: 'partial prerelease below stable latest', event: 'workflow_dispatch', present: names.slice(0, 2), inputTag: 'v1.2.3-rc.1', latest: '1.2.3', rule: 'RELEASE_TAG_BELOW_LATEST' },
    { name: 'partial prerelease numeric ordering', event: 'workflow_dispatch', present: names.slice(0, 2), inputTag: 'v1.2.3-rc.10', latest: '1.2.3-rc.2' },
    { name: 'canonical latest absent', event: 'workflow_dispatch', querySpec: '@rig-c/parts', queryReply: '{"error":{"code":"E404"}}', queryExit: '1' },
    { name: 'npm 11 string view served', event: 'workflow_dispatch', present: [names[0]], querySpec: `${names[0]}@1.2.3`, queryReply: '"1.2.3"', queryExit: '0' },
    ...names.map(name => ({ name: `${name} npm 12 one-element array served`, event: 'workflow_dispatch', present: [name], querySpec: `${name}@1.2.3`, queryReply: '["1.2.3"]', queryExit: '0' })),
    { name: 'latest npm 12 one-element array', event: 'workflow_dispatch', present: names.slice(0, 2), querySpec: '@rig-c/parts', queryReply: '["1.2.2"]', queryExit: '0' },
    { name: 'below latest npm 12 one-element array refuses', event: 'workflow_dispatch', present: names.slice(0, 2), querySpec: '@rig-c/parts', queryReply: '["1.2.4"]', queryExit: '0', rule: 'RELEASE_TAG_BELOW_LATEST' },
    ...names.flatMap(name => [
      ...['EAI_AGAIN', 'ENOTFOUND', 'E401', 'E403', 'E500'].map(code => ({
        name: `${name} registry ${code} is not absent`, event: 'workflow_dispatch', present: names.filter(n => n !== name),
        querySpec: `${name}@1.2.3`, queryReply: JSON.stringify({ error: { code } }), queryExit: '1', rule: 'RELEASE_REGISTRY_QUERY',
      })),
      ...[
        { label: 'E404 text', reply: 'transport failed with E404 in its text', exit: '1' },
        { label: 'E500 mentions E404', reply: '{"error":{"code":"E500","summary":"E404"}}', exit: '1' },
        { label: 'malformed success', reply: '{', exit: '0' },
        { label: 'wrong version', reply: '"1.2.2"', exit: '0' },
        { label: 'two-element array', reply: '["1.2.3","1.2.4"]', exit: '0' },
        { label: 'success with error body', reply: '{"error":{"code":"E404"}}', exit: '0' },
      ].map(response => ({
        name: `${name} ${response.label} is not absent`, event: 'workflow_dispatch', present: names.filter(n => n !== name),
        querySpec: `${name}@1.2.3`, queryReply: response.reply, queryExit: response.exit, rule: 'RELEASE_REGISTRY_QUERY',
      })),
    ]),
    ...[
      { label: 'transport', reply: '{"error":{"code":"EAI_AGAIN"}}', exit: '1' },
      { label: 'malformed', reply: 'not JSON', exit: '0' },
      { label: 'two-element array', reply: '["1.2.2","1.2.3"]', exit: '0' },
      { label: 'empty array', reply: '[]', exit: '0' },
      { label: 'non-string array element', reply: '[123]', exit: '0' },
      { label: 'wrong array version', reply: '["not-semver"]', exit: '0' },
      { label: 'object shape', reply: '{"version":"1.2.2"}', exit: '0' },
    ].map(response => ({ name: `latest ${response.label} is not absent`, event: 'workflow_dispatch', querySpec: '@rig-c/parts', queryReply: response.reply, queryExit: response.exit, rule: 'RELEASE_REGISTRY_QUERY' })),

  ];
  const inspect = (text: string): { faults: string[]; rows: string[] } => {
    const faults: string[] = [];
    const rows: string[] = [];
    const wf = Bun.YAML.parse(text) as ReleaseWorkflow;
    const steps = wf.jobs?.target?.steps ?? [];
    const publicationSteps = wf.jobs?.publish?.steps ?? [];
    faults.push(...releaseGraphFaults(wf));
    const targetAt = steps.findIndex((step) => step.id === 'target');
    const target = steps[targetAt];
    if (target?.run === undefined) return { faults: ['no executable target'], rows };
    const checkoutAt = publicationSteps.findIndex((step) => (step.uses ?? '').startsWith('actions/checkout@'));
    if (checkoutAt === -1 || publicationSteps[checkoutAt]?.with?.ref !== pinned) faults.push('checkout must consume the verified push SHA with dispatch tag fallback after target');
    if (target.if !== undefined || target['continue-on-error'] !== undefined) faults.push('target refusal can be skipped or ignored');
    const publishes = publicationSteps.map((step, at) => ({ step, at })).filter(({ step }) => /\bnpm publish\b/.test(step.run ?? ''));
    if (publishes.length !== 1 + ALIASES.length || publishes.some(({ step, at }) => at <= checkoutAt || step.if !== undefined)) faults.push('every canonical and alias publish must follow the checked target and checkout under the publish condition');
    for (const scenario of scenarios) {
      writeFileSync(trace, '');
      const outputFile = join(mock, 'outputs.txt');
      writeFileSync(outputFile, '');
      const cutFile = join(mock, 'already-cut-tag.txt');
      const cutTag = scenario.cutTag ?? tag;
      const effectiveTag = (scenario.event ?? 'push') === 'workflow_dispatch' ? (scenario.inputTag ?? tag) : cutTag;
      const cut = `${cutTag}\n${commit}\n`;
      writeFileSync(cutFile, cut);
      writeFileSync(join(mock, 'package.json'), JSON.stringify({ version: scenario.pkgVersion ?? effectiveTag.slice(1) }));
      const event = scenario.event ?? 'push';
      const sha = scenario.sha ?? commit;
      const env = {
        MOCK_NODE_EXECUTABLE: process.execPath,
        PATH: bin, MOCK_NAMES: `|${names.join('|')}|`, MOCK_TRACE: trace, MOCK_COMMIT: scenario.commit ?? commit, MOCK_HEAD: scenario.head ?? commit, MOCK_GIT_EXIT: scenario.gitExit ?? '0',
        MOCK_KIND: scenario.kind ?? 'commit', MOCK_OBJECT: object, MOCK_API_EXIT: scenario.apiExit ?? '0', MOCK_MAIN_STATUS: scenario.mainStatus ?? 'identical', MOCK_MAIN_EXIT: scenario.mainExit ?? '0',
        MOCK_PRESENT: `|${(scenario.present ?? (scenario.served ? names : [])).join('|')}|`, MOCK_LATEST: scenario.latest ?? '1.2.2',
        MOCK_GATE_FAILURE: scenario.gateFailure ?? '', MOCK_TARGET_VERSION: effectiveTag.slice(1), MOCK_QUERY_SPEC: scenario.querySpec ?? '', MOCK_QUERY_REPLY: scenario.queryReply ?? '', MOCK_QUERY_EXIT: scenario.queryExit ?? '1',
        EVENT: event, INPUT_TAG: scenario.inputTag ?? tag, INPUT_VERSION: scenario.inputVersion ?? '',
        REPO: 'mock/parts', GITHUB_SHA: sha, GITHUB_REF: scenario.ref ?? `refs/tags/${effectiveTag}`, GITHUB_EVENT_NAME: event, GITHUB_OUTPUT: outputFile, RUNNER_TEMP: 'mock-runner-temp',
      };
      const run = (body: string, stepEnv: Record<string, string> = {}) => spawnSync('/bin/bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', body], { cwd: mock, encoding: 'utf8', timeout: 5000, env: { ...env, ...stepEnv } });
      const resolved = run(target.run);
      const outputs = Object.fromEntries(readFileSync(outputFile, 'utf8').trim().split('\n').filter(Boolean).map((line) => line.split('=')));
      let exit = resolved.status;
      let output = `${resolved.stdout ?? ''}${resolved.stderr ?? ''}${resolved.error === undefined ? '' : String(resolved.error)}`;
      if (exit === 0 && outputs.publish === 'true') {
        const reader = publicationSteps.find((step) => step.id === 'publication-reader');
        const gated = run(reader?.run ?? 'exit 97', { TREE_VERDICT_TOOLS: 'mock-tooling', TREE_VERDICT_PATH: '' });
        exit = gated.status;
        output += `${gated.stdout ?? ''}${gated.stderr ?? ''}`;
        for (const { step } of exit === 0 ? publishes : []) {
          const stepEnv = Object.fromEntries(Object.entries(step.env ?? {}).map(([key, value]) => {
            const field = /^\$\{\{ needs\.target\.outputs\.(\w+) \}\}$/.exec(String(value))?.[1];
            return [key, field === undefined ? String(value) : outputs[field] ?? ''];
          }));
          const ran = run(step.run ?? '', stepEnv);
          exit = ran.status;
          output += `${ran.stdout ?? ''}${ran.stderr ?? ''}${ran.error === undefined ? '' : String(ran.error)}`;
          if (exit !== 0) break;
        }
      }
      const calls = readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean);
      const published = calls.filter((line) => line.startsWith('npm publish '));
      const api = calls.filter((line) => line.startsWith('gh api '));
      const wantExit = scenario.exit ?? (scenario.rule === undefined ? 0 : 1);
      const missing = names.filter(name => !(scenario.present ?? (scenario.served ? names : [])).includes(name));
      const wantNames = wantExit === 0 ? missing : [];
      const wantPublished = wantNames.length;
      const publishedNames = published.map(line => {
        const tarball = /^npm publish mock-(.+)\.tgz /.exec(line)?.[1];
        return tarball === 'primary' ? names[0] : tarball ?? '(folder or unknown publish)';
      });
      if (JSON.stringify(publishedNames) !== JSON.stringify(wantNames)) faults.push(`${scenario.name}: published names ${JSON.stringify(publishedNames)}; required ${JSON.stringify(wantNames)}`);
      const packedNames = calls.filter(line => line.startsWith('bun scripts/alias_tarball.ts pack ')).map(line => /--name (\S+)/.exec(line)?.[1]);
      if (JSON.stringify(packedNames) !== JSON.stringify(wantNames.filter(name => name !== names[0]))) faults.push(`${scenario.name}: packed existing or wrong alias ${JSON.stringify(packedNames)}`);
      const canonicalPacks = calls.filter((line) => line === 'npm pack . --pack-destination .');
      if (canonicalPacks.length !== (wantNames.includes(names[0]) ? 1 : 0)) faults.push(`${scenario.name}: canonical pack count ${canonicalPacks.length}`);
      if (wantPublished > 0) {
        const gates = ['bun run typecheck', 'bun run lint', 'bun run selftest'];
        const firstPack = calls.findIndex((line) => line.startsWith('npm pack ') || line.startsWith('bun scripts/alias_tarball.ts pack '));
        if (gates.some((gate) => calls.filter((line) => line === gate).length !== 1 || calls.indexOf(gate) > firstPack)) faults.push(`${scenario.name}: publication reader must run each gate once before packing`);
      }
      if (exit !== wantExit || published.length !== wantPublished) faults.push(`${scenario.name}: exit ${exit}, publishes ${published.length}; required ${wantExit}/${wantPublished}; ${output}`);
      const beforeCommitApi = ['RELEASE_DISPATCH_INPUT', 'RELEASE_TAG_FORM', 'RELEASE_DISPATCH_REF'].includes(scenario.rule ?? '');
      const beforeCompareApi = beforeCommitApi || ['RELEASE_TAG_UNRESOLVED', 'PROVENANCE_SHA_MISMATCH'].includes(scenario.rule ?? '');
      const wantApi = scenario.apiReads === 0 || beforeCommitApi
        ? []
        : beforeCompareApi
          ? [`gh api repos/mock/parts/commits/refs%2Ftags%2F${effectiveTag} --jq .sha`]
          : [
              `gh api repos/mock/parts/commits/refs%2Ftags%2F${effectiveTag} --jq .sha`,
              `gh api repos/mock/parts/compare/refs%2Fheads%2Fmain...${commit} --jq .status`,
            ];
      if (JSON.stringify(api) !== JSON.stringify(wantApi)) faults.push(`${scenario.name}: unexpected API reads ${JSON.stringify(api)}; required ${JSON.stringify(wantApi)}`);
      if (scenario.rule !== undefined && !output.includes(`::error::${scenario.rule}:`)) faults.push(`${scenario.name}: missing named refusal ${scenario.rule}`);
      if (scenario.rule !== undefined && Object.keys(outputs).length !== 0) faults.push(`${scenario.name}: outputs emitted before refusal`);
      if (scenario.rule === rule && (!output.includes(scenario.head ?? sha) || !output.includes(commit) || !output.includes('the tag remains cut') || !output.includes(`gh workflow run release.yml --ref ${effectiveTag} -f tag=${effectiveTag}`))) faults.push(`${scenario.name}: refusal must name both SHAs and exact tag-ref recovery`);
      if (wantExit === 0 && JSON.stringify(outputs) !== JSON.stringify({ publish: 'true', tag: effectiveTag, sha: commit, ...Object.fromEntries(plans.map((plan, i) => [plan, missing.includes(names[i]) ? 'true' : 'false'])) })) faults.push(`${scenario.name}: wrong verified outputs ${JSON.stringify(outputs)}`);
      if (readFileSync(cutFile, 'utf8') !== cut) faults.push(`${scenario.name}: cut tag changed`);
      if (published.some((line) => !line.includes('--provenance'))) faults.push(`${scenario.name}: provenance dropped`);
      if (effectiveTag.includes('-') && published.some((line) => !line.endsWith('--tag rc'))) faults.push(`${scenario.name}: rc dist-tag dropped`);
      // Issue #977: one row per scenario, its exit and publishes only. With every scenario's calls and shell output this
      // detail was one 108,398-byte line, and `gh run view --log` stopped at it; a scenario that disagrees prints its
      // output in its fault above.
      rows.push(`${scenario.name}: exit ${exit}, publishes ${published.length}/${wantPublished}`);
    }
    return { faults, rows };
  };
  try {
    const standing = inspect(yml);
    const change = (from: string, to: string): string | null => yml.split(from).length === 2 ? yml.replace(from, to) : null;
    const plants = [
      { what: 'push ref prefix guard dropped', text: change('if [[ "${GITHUB_REF:-}" != refs/tags/* ]]; then', 'if false; then') },
      { what: 'tag form guard dropped', text: change('! printf \'%s\' "$tag" | grep -Eq', 'printf \'%s\' "$tag" | grep -Eq') },
      { what: 'workflow ref guard reversed', text: change('"${GITHUB_REF:-}" != "refs/tags/$tag"', '"${GITHUB_REF:-}" = "refs/tags/$tag"') },
      { what: 'SHA comparison reversed', text: change('"$GITHUB_SHA" != "$tag_sha"', '"$GITHUB_SHA" = "$tag_sha"') },
      { what: 'checked-out HEAD comparison reversed', text: change('"$head_sha" != "$tag_sha"', '"$head_sha" = "$tag_sha"') },
      { what: 'checked-out HEAD lookup failure ignored', text: change('if ! head_sha="$(git rev-parse HEAD)"', 'if head_sha="$(git rev-parse HEAD || echo ' + commit + ')"') },
      { what: 'lookup failure ignored', text: change('if ! tag_sha=', 'if tag_sha=') },
      { what: 'short SHA accepted', text: change('[[ ! "$tag_sha" =~ ^[0-9a-f]{40}$ ]]', '[[ ! "$tag_sha" =~ ^[0-9a-f]{7,40}$ ]]') },
      { what: 'short tag commit ref', text: change('commits/refs%2Ftags%2F$tag', 'commits/tags%2F$tag') },
      { what: 'tag object from refs API', text: change('commits/refs%2Ftags%2F$tag', 'git/ref/tags/$tag') },
      { what: 'main ancestry status check dropped', text: change('[ "$main_status" != identical ] && [ "$main_status" != behind ]', 'false') },
      { what: 'main ancestry accepts ahead commit', text: change('[ "$main_status" != behind ]', '[ "$main_status" != ahead ]') },
      { what: 'main compare failure ignored', text: change('if ! main_status=', 'if main_status=') },
      { what: 'package version check dropped', text: change('"$pkg_version" != "$version"', '"$pkg_version" = "$version"') },
      { what: 'publish output before comparison', text: change('if [ "$GITHUB_SHA" != "$tag_sha" ]; then', 'echo "publish=true" >> "$GITHUB_OUTPUT"; if [ "$GITHUB_SHA" != "$tag_sha" ]; then') },
      { what: 'checkout resolves mutable tag again', text: change(`ref: ${pinned}`, 'ref: ${{ needs.target.outputs.tag }}') },
      { what: 'recovery loses tag ref', text: yml.includes('release.yml --ref $tag -f tag=$tag') ? yml.replaceAll('release.yml --ref $tag -f tag=$tag', 'release.yml -f tag=$tag') : null },
      { what: 'target failure ignored', text: change('        id: target\n', '        id: target\n        continue-on-error: true\n') },
      { what: 'skip guards reversed', text: yml.includes('if [ "$PUBLISH_NAME" != true ]; then') ? yml.replaceAll('if [ "$PUBLISH_NAME" != true ]; then', 'if [ "$PUBLISH_NAME" = true ]; then') : null },
      { what: 'alias recovery loses tagged-tree gates', text: change('        run: node "$TREE_VERDICT_TOOLS/lifecycle.mjs" --declaration scripts/tree-verdict.json --verdict-path "$TREE_VERDICT_PATH"', '        run: echo removed-reader') },
      { what: 'canonical publish reverts to a folder', text: change('npm publish "$x" --provenance', 'npm publish --provenance') },
      { what: 'canonical pack writes another destination', text: change('npm pack . --pack-destination .', 'npm pack . --pack-destination elsewhere') },
      { what: 'alias plan fields swapped', text: change('PUBLISH_NAME: ${{ needs.target.outputs.rig_parts }}', 'PUBLISH_NAME: ${{ needs.target.outputs.spine_parts }}') },
      { what: 'registry failure accepted as absent', text: change('process.exit(v?.error?.code === "E404" ? 0 : 1);', 'process.exit(0);') },
      { what: 'registry version string-only parser rejects npm 12 array', text: change('const raw = JSON.parse(process.env.REGISTRY_REPLY); const v = Array.isArray(raw) ? (raw.length === 1 ? raw[0] : null) : raw;', 'const v = JSON.parse(process.env.REGISTRY_REPLY);') },
      { what: 'registry version multi-element array takes first element', text: change('raw.length === 1 ? raw[0] : null', 'raw[0]') },
      { what: 'checkout SHA omitted', text: change('; echo "sha=$tag_sha" >> "$GITHUB_OUTPUT"', '') },
    ];
    const probes: string[] = [];
    const rows = [...standing.rows];
    for (const plant of plants) {
      if (plant.text === null || plant.text === yml) probes.push(`${plant.what}: no edit made`);
      else {
        const found = inspect(plant.text);
        if (found.faults.length === 0) probes.push(`${plant.what}: no fault fired`);
        // One row per mutant, with the affected scenario count and a sample of the first fault.
        const reds = [...new Set(found.faults.map((f) => scenarios.map((sc) => sc.name).filter((n) => f.startsWith(`${n}: `)).sort((a, b) => b.length - a.length)[0] ?? f.split(': ')[0]))];
        const redSummary = reds.length <= 4 ? reds.join(', ') : `${reds.slice(0, 4).join(', ')} (+${reds.length - 4} more)`;
        rows.push(`${plant.what}: ${found.faults.length} fault(s) in ${reds.length} scenario(s) (${redSummary}); first=${found.faults[0]?.slice(0, 160) ?? 'no fault'}`);
      }
    }
    const faults = [...standing.faults, ...probes];
    // Issue #977: keep each fault and each scenario or mutant on its own continuation line.
    const detail = [
      faults.length === 0 ? `${scenarios.length} shell scenarios and ${plants.length} mutants held` : `${faults.length} fault(s)`,
      ...faults,
      ...rows,
    ].map((line) => line.replaceAll('\n', '\\n')).join('\n          ');
    say('AL09_PUSH_PROVENANCE_MATCHES_THE_CUT_TAG_COMMIT_BEFORE_ANY_NAME_IS_PUBLISHED', faults.length === 0, detail,
      'issue #653, #1262: unified tag push and dispatch validation requires a full commit SHA, matching run SHA and checked-out HEAD, protected-main ancestry, package.json version match, and registry/semver checks before any name is published');
  } finally { rmSync(mock, { recursive: true, force: true }); }
}
