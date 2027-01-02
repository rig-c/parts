import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validationInput } from '../../fixtures/validation_cache.ts';
import type { PartSet, Proposal } from '../../src/propose.ts';

export interface WindWriteConfigDependencies {
  ROOT: string;
  temp: (label: string) => string;
  sampleView: (holder: string, variant: 'authoring', input: string) => string;
  validationHole: (subject: string) => null;
  runCli: (args: string[]) => { status: number; out: string };
  readPartSet: (dir: string) => PartSet;
  expectedContourProposal: (ex: string, P: PartSet) => Proposal;
  withValueAt: (text: string, path: (string | number)[], value: unknown) => string;
  failLines: (out: string) => string[];
  canonJson: (v: unknown) => string;
}

/** The array sections `--write-config` splices entry by entry (issue #552), and what names an entry, as the selftest reads them. */
export const WC_ARRAYS: ReadonlyArray<{ path: string[]; id: (e: Record<string, unknown>) => string }> = [
  { path: ['bones'], id: (e) => String(e.name ?? e.chain) },
  { path: ['constraints'], id: (e) => String(e.name) },
  { path: ['motion', 'tracks'], id: (e) => (e.chain !== undefined ? String(e.chain) : `${String(e.bone)} ${String(e.prop)}`) },
];

/**
 * Every JSON path where `a` and `b` differ, key order aside: objects member by member, the arrays of
 * {@link WC_ARRAYS} entry by entry by name (`/bones/{hip}`), any other array whole.
 */
export function wcDiffPaths(canonJson: (v: unknown) => string, a: unknown, b: unknown, path: string[] = []): string[] {
  const named = WC_ARRAYS.find((s) => s.path.join('/') === path.join('/'));
  if (named !== undefined && (Array.isArray(a) || a === undefined) && (Array.isArray(b) || b === undefined) && (Array.isArray(a) || Array.isArray(b))) {
    const ka = new Map(((a ?? []) as Record<string, unknown>[]).map((e) => [named.id(e), e]));
    const kb = new Map(((b ?? []) as Record<string, unknown>[]).map((e) => [named.id(e), e]));
    return [...new Set([...ka.keys(), ...kb.keys()])].filter((k) => canonJson(ka.get(k)) !== canonJson(kb.get(k))).map((k) => `/${path.join('/')}/{${k}}`);
  }
  const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (obj(a) && obj(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => wcDiffPaths(canonJson, a[k], b[k], [...path, k]));
  return canonJson(a) === canonJson(b) ? [] : [`/${path.join('/')}`];
}

export function runWindWriteConfigFromCases(
  deps: WindWriteConfigDependencies,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
): void {
  const { ROOT, temp, sampleView, validationHole, runCli, readPartSet, expectedContourProposal, withValueAt, failLines, canonJson } = deps;
  const diffPaths = (a: unknown, b: unknown): string[] => wcDiffPaths(canonJson, a, b);
  const input = validationInput(ROOT);
  if (input === null) { validationHole('previous-recipe writer'); return; }
  const dir = temp('wind-from');
  try {
    const wind = sampleView(join(dir, 'view'), 'authoring', input);
    const inputs = join(wind, 'inputs');
    const asm = runCli(['assemble', '--source', join(inputs, 'painting.png'), '--full', join(inputs, 'layers', 'full'), '--head', join(inputs, 'layers', 'head'), '--config', join(wind, 'config.json'), '--out', join(dir, 'asm')]);
    const pdir = join(dir, 'asm', 'rig');
    // The config and what it names by a relative path, beside each other, so the written config builds where it is.
    for (const file of ['pose.json', 'requirements.json', 'animations.json', 'keypoints.json']) copyFileSync(join(wind, file), join(dir, file));
    const trackedConfig = JSON.parse(readFileSync(join(wind, 'config.json'), 'utf8')) as { meshes: Record<string, unknown> };
    trackedConfig.meshes.topwear = expectedContourProposal(wind, readPartSet(pdir)).meshes.topwear;
    const tracked = JSON.stringify(trackedConfig, null, 2);
    const fromConfig = join(dir, 'previous-config.json');
    writeFileSync(fromConfig, tracked);
    const changedText = withValueAt(tracked, ['cloth', 'bottomwear', 'links'], 4);
    const changed = join(dir, 'config.json');
    writeFileSync(changed, changedText);
    const base = ['propose', '--parts', pdir, '--source', join(inputs, 'painting.png'), '--keypoints', join(wind, 'keypoints.json')];
    const write = (cfg: string, name: string, extra: string[]): { r: { status: number; out: string }; at: string; text: string | null } => {
      const at = join(dir, `${name}.json`);
      const r = runCli([...base, '--cloth', cfg, '--out', join(dir, name), '--write-config', at, '--no-bust', 'synthetic fixture has no bust landmarks', ...extra]);
      return { r, at, text: existsSync(at) ? readFileSync(at, 'utf8') : null };
    };
    const from = write(changed, 'from', ['--from', fromConfig]);
    const without = write(changed, 'without', []);
    const diff = from.text === null ? ['not written'] : diffPaths(JSON.parse(changedText) as unknown, JSON.parse(from.text) as unknown);
    const sections = new Set(diff.map((q) => q.replace(/\/\{[^}]*\}$/, '')));
    const names = diff.map((q) => /\{([^}]*)\}$/.exec(q)?.[1] ?? '');
    const confined = diff.length > 0 && [...sections].every((q) => ['/bones', '/constraints', '/motion/tracks'].includes(q)) && names.every((n) => n.startsWith('skirt'));
    const vouched = /--from \S+: (\d+) entr(?:y|ies) taken as the previous recipe's draft/.exec(from.r.out)?.[1] ?? 'no count';
    const wl = failLines(without.r.out);
    const propAt = join(dir, 'from', 'proposal.json');
    const prop = existsSync(propAt) ? (JSON.parse(readFileSync(propAt, 'utf8')) as Record<string, unknown>) : {};
    const outObj = from.text === null ? {} : (JSON.parse(from.text) as Record<string, unknown>);
    const rigKeys = ['bones', 'constraints', 'meshes', 'regions', 'limbs'];
    const asProposed = from.text !== null && rigKeys.every((k) => canonJson(outObj[k]) === canonJson(prop[k])) && canonJson((outObj.motion as { tracks?: unknown } | undefined)?.tracks) === canonJson((prop.motion as { tracks?: unknown } | undefined)?.tracks);
    say(
      'CL213_ON_WIND_A_CHANGED_SKIRT_RECIPE_WITH_FROM_WRITES_ONLY_THE_SKIRTS_ENTRIES_AS_PROPOSED',
      asm.status === 0 &&
        from.r.status === 0 &&
        from.text !== null &&
        !from.text.includes(dir) &&
        confined &&
        asProposed &&
        vouched !== 'no count' &&
        without.r.status === 1 &&
        wl.length > 0 &&
        wl.every((l) => l.startsWith('FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: ')) &&
        without.text === null,
      `assemble exit ${asm.status}; links 3 -> 4 with --from the tracked config: exit ${from.r.status}, ${vouched} entr(ies) taken as the previous recipe's draft; structural diff ${diff.length} path(s) in ${[...sections].join(', ')}, ${confined ? 'every one a skirt entry' : 'NOT CONFINED'}: ${diff.join(' ')}; ${rigKeys.join(', ')} and motion.tracks ${asProposed ? 'equal' : 'NOT equal to'} proposal.json's; without --from: exit ${without.r.status}, ${wl.length} FAIL line(s), first ${(wl[0] ?? 'none').slice(0, 200)}`,
      'The actual sample recipe update changes only its skirt entries; the same update without --from is named as conflicts.',
    );

    const obj = JSON.parse(changedText) as { bones: Array<Record<string, unknown>> };
    const bi = obj.bones.findIndex((b) => b.chain === 'skirt1_');
    const tip = bi < 0 ? null : (obj.bones[bi].tip as number[]);
    const handText = tip === null ? null : withValueAt(changedText, ['bones', bi, 'tip'], [tip[0] - 4, tip[1]]);
    const handAt = join(dir, 'hand-config.json');
    writeFileSync(handAt, handText ?? '{}');
    const hand = write(handAt, 'hand', ['--from', fromConfig]);
    const hl = failLines(hand.r.out);
    say(
      'CL214_ON_WIND_A_HAND_EDITED_SKIRT_BONE_IS_REFUSED_BY_NAME_IN_THE_FROM_RUN',
      handText !== null &&
        hand.r.status === 1 &&
        hl.length === 1 &&
        hl[0].startsWith(`FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.bones[${bi}] "skirt1_" — `) &&
        hl[0].includes("it equals neither the draft, the draft without the recipe, nor the previous recipe's draft") &&
        hand.text === null &&
        !existsSync(join(dir, 'hand', 'proposal.json')),
      `skirt1_ tip ${tip === null ? 'none' : `[${tip.join(',')}] -> [${tip[0] - 4},${tip[1]}]`} by hand, --from the tracked config: exit ${hand.r.status}, ${hl.join(' | ') || 'no FAIL line'}; config ${hand.text === null ? 'not written' : 'WRITTEN'}`,
      'An actual sample skirt tip edited by hand is refused by name under --from.',
    );

    // CL215: a --from write builds green — links 3 -> 2, whose write removes the previous recipe's third link.
    const shorterText = withValueAt(tracked, ['cloth', 'bottomwear', 'links'], 2);
    const shorter = join(dir, 'shorter-config.json');
    writeFileSync(shorter, shorterText);
    const sh = write(shorter, 'shorter', ['--from', fromConfig]);
    const removed = /spliced in from the draft/.test(sh.r.out) ? ((/text with (.+) spliced in from the draft/.exec(sh.r.out)?.[1] ?? '').split(', ').filter((l) => l.endsWith(' removed'))) : [];
    const shDiff = sh.text === null ? ['not written'] : diffPaths(JSON.parse(shorterText) as unknown, JSON.parse(sh.text) as unknown);
    const shConfined = shDiff.length > 0 && shDiff.every((q) => /^\/(bones|constraints|motion\/tracks)\/\{skirt[^}]*\}$/.test(q));
    const built = sh.text === null ? { status: -1, out: '' } : runCli(['build', '--config', sh.at, '--source', join(inputs, 'painting.png'), '--full', join(inputs, 'layers', 'full'), '--head', join(inputs, 'layers', 'head'), '--out', join(dir, 'build')]);
    const checkLine = built.out.split('\n').map((l) => l.replace(/^\[\w+\]\s*/, '').trim()).find((l) => l.startsWith('check: ')) ?? 'no check line';
    say(
      'CL215_ON_WIND_A_FROM_WRITE_BUILDS_GREEN_AND_REMOVES_THE_LINK_THE_CHANGE_TAKES_AWAY',
      sh.r.status === 0 && sh.text !== null && shConfined && removed.length > 0 && removed.every((l) => l.includes('skirt')) && built.status === 0 && checkLine.startsWith('check: PASS'),
      `links 3 -> 2 with --from the tracked config: exit ${sh.r.status}; structural diff ${shDiff.length} path(s), ${shConfined ? 'every one a skirt entry' : 'NOT CONFINED'}; ${removed.length} removed: ${removed.join(', ')}; build exit ${built.status}: "${checkLine}"`,
      'The actual changed sample config builds through the full gate and removes exactly the links and constraints the recipe no longer declares.',
    );

    // CL224 (issue #630): the back hair's recipe dropped, the skirt's and the front hair's kept.
    const keptObj = JSON.parse(tracked) as { cloth: Record<string, unknown> };
    const keptCloth = { ...keptObj.cloth };
    delete keptCloth['back hair'];
    const dropText = withValueAt(tracked, ['cloth'], keptCloth);
    const dropAt = join(dir, 'drop-config.json');
    writeFileSync(dropAt, dropText);
    const d1 = write(dropAt, 'drop', ['--from', fromConfig]);
    const d2 = write(dropAt, 'drop-again', ['--from', fromConfig]);
    const dPropAt = join(dir, 'drop', 'proposal.json');
    const dProp = existsSync(dPropAt) ? (JSON.parse(readFileSync(dPropAt, 'utf8')) as Record<string, unknown>) : {};
    const dObj = d1.text === null ? {} : (JSON.parse(d1.text) as Record<string, unknown>);
    const dUnequal = [...rigKeys.filter((k) => canonJson(dObj[k]) !== canonJson(dProp[k])), ...(canonJson((dObj.motion as { tracks?: unknown } | undefined)?.tracks) === canonJson((dProp.motion as { tracks?: unknown } | undefined)?.tracks) ? [] : ['motion.tracks'])];
    const dDiff = d1.text === null ? ['not written'] : diffPaths(JSON.parse(dropText) as unknown, dObj);
    // The kept tags' entries — the skirt's trees and the front hair's (bang_) chains, and their meshes — keep the tracked config's values.
    const keptMoved = dDiff.filter((q) => /\{(skirt|bang_)[^}]*\}$/.test(q) || q.startsWith('/meshes/bottomwear') || q.startsWith('/meshes/hair_front'));
    const dCount = /taken as the previous recipe's draft, (\d+) entr(?:y|ies) returned to the plain draft/.exec(d1.r.out)?.[1] ?? 'no count';
    say(
      'CL224_ON_WIND_A_DROPPED_BACK_HAIR_RECIPE_WRITES_THE_PROPOSAL_AND_KEEPS_THE_SKIRT_AND_FRONT_HAIR',
      d1.r.status === 0 && d2.r.status === 0 && d1.text !== null && d1.text === d2.text && !d1.text.includes(dir) && dDiff.length > 0 && dUnequal.length === 0 && keptMoved.length === 0 && dCount !== 'no count' && Number(dCount) > 0,
      `cloth["back hair"] dropped, --from the tracked config: exit ${d1.r.status}/${d2.r.status} (two runs ${d1.text !== null && d1.text === d2.text ? 'byte-identical' : 'DIFFER'}); ${rigKeys.join(', ')} and motion.tracks ${dUnequal.length === 0 ? 'equal' : `NOT equal at ${dUnequal.join(', ')}`} to proposal.json's; structural diff ${dDiff.length} path(s): ${dDiff.join(' ')}; kept tags' entries moved: ${keptMoved.length === 0 ? 'none' : keptMoved.join(' ')}; ${dCount} returned to the plain draft`,
      'The actual dropped hair recipe retains the unchanged skirt/front-hair recipe entries and produces identical repeated writes.',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
