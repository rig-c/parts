import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { clothRecipe } from '../../fixtures/cloth.ts';
import { type ClothRecipes } from '../../src/cloth.ts';
import { clothConfigEdits, writtenClothConfig } from '../../src/clothconfig.ts';
import { propose, DEFAULT_GRID_RULE } from '../../src/propose.ts';
import { WC_ARRAYS, canonJson, failLines, readPartSet, runCli, wcDiffPaths, withValueAt } from '../../selftest.ts';

/**
 * Issue #571, CL209–CL211, on the cloth fixture: `--write-config --from <previous config>`. Generation 1 is the
 * partial config (`key` and `cloth`, recipe A = the fixture's) written by `--write-config`; generation 2 is that
 * config with recipe B (`cloth.bottomwear.links` 3 -> 4). CL209 (the bar): gen 2 with `--from <gen 1>` exits 0 and
 * the written config differs from its input exactly at the entries the drafts of A and B differ at (by entry name,
 * the sections gen 1 holds); two runs write the same bytes; without `--from` the same run is refused,
 * `PROPOSE_WRITE_CONFIG_CONFLICT`, and writes nothing. CL210: gen 2 with one recipe bone's `tip` edited by hand, with
 * `--from`, is refused naming that bone and the three drafts, exit 1, nothing written. CL211: `--from` whose recipe
 * equals `--cloth`'s writes the same bytes as no `--from`, on gen 1 and on the partial config. CL212: `--from` without
 * `--write-config`, twice, and without a value are usage errors, exit 2, nothing written.
 */
export function runWriteConfigFromCases(say: (name: string, ok: boolean, detail: string, why: string) => void, dir: string, painting: string): void {
  const parts = join(dir, 'parts');
  const P = readPartSet(parts);
  const recipeB: ClothRecipes = { ...clothRecipe(), bottomwear: { ...(clothRecipe().bottomwear ?? { wind: [0, 0], gravity: [0, 0] }), links: 4 } };
  const draftA = JSON.parse(JSON.stringify(propose(P, undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' }))) as Record<string, unknown>;
  const draftB = JSON.parse(JSON.stringify(propose(P, undefined, null, DEFAULT_GRID_RULE, recipeB, true, { noBust: 'historical fixture: no bust landmarks recorded' }))) as Record<string, unknown>;
  const base = ['propose', '--parts', parts, '--source', painting];
  const write = (cfg: string, name: string, extra: string[] = []): { r: { status: number; out: string }; text: string | null } => {
    const at = join(dir, `wf-${name}.json`);
    const r = runCli([...base, '--cloth', cfg, '--out', join(dir, `wf-${name}`), '--write-config', at, '--no-bust', 'historical fixture: no bust landmarks recorded', ...extra]);
    return { r, text: existsSync(at) ? readFileSync(at, 'utf8') : null };
  };
  const partial = join(dir, 'wf-partial.json');
  writeFileSync(partial, `${JSON.stringify({ key: 'fixture', cloth: clothRecipe() }, null, 2)}\n`);
  const gen1 = write(partial, 'gen1');
  const gen1At = join(dir, 'wf-gen1.json');
  const g2Text = gen1.text === null ? null : withValueAt(gen1.text, ['cloth', 'bottomwear', 'links'], 4);
  const g2At = join(dir, 'wf-g2-input.json');
  writeFileSync(g2At, g2Text ?? '{}');
  const from = write(g2At, 'from', ['--from', gen1At]);
  const again = write(g2At, 'again', ['--from', gen1At]);
  const without = write(g2At, 'without');
  const g2Obj = JSON.parse(g2Text ?? '{}') as Record<string, unknown>;
  const diff = from.text === null ? ['not written'] : wcDiffPaths(g2Obj, JSON.parse(from.text) as unknown);
  const want = wcDiffPaths(draftA, draftB).filter((q) => q.split('/')[1] in g2Obj && q.split('/')[1] !== 'cloth');
  const same = diff.length === want.length && diff.every((q) => want.includes(q));
  const vouched = /--from \S+: (\d+) entr(?:y|ies) taken as the previous recipe's draft/.exec(from.r.out)?.[1] ?? 'no count';
  const wl = failLines(without.r.out);
  say(
    'CL209_WRITE_CONFIG_FROM_TAKES_THE_PREVIOUS_RECIPES_DRAFT_AS_THE_RECIPES_AND_WRITES_ONLY_WHAT_THE_CHANGE_MOVES',
    gen1.r.status === 0 &&
      g2Text !== null &&
      from.r.status === 0 &&
      again.r.status === 0 &&
      from.text !== null &&
      from.text === again.text &&
      !from.text.includes(dir) &&
      want.length > 0 &&
      same &&
      vouched !== 'no count' &&
      Number(vouched) > 0 &&
      without.r.status === 1 &&
      wl.length > 0 &&
      wl.every((l) => l.startsWith('FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: ')) &&
      without.text === null &&
      !existsSync(join(dir, 'wf-without', 'proposal.json')),
    `gen 1 exit ${gen1.r.status}; gen 2 (bottomwear.links 3 -> 4) with --from gen 1: exit ${from.r.status}/${again.r.status} (two runs ${from.text !== null && from.text === again.text ? 'byte-identical' : 'DIFFER'}), ${vouched} entr(ies) taken as the previous recipe's draft; structural diff ${diff.length} path(s), ${same ? 'equal to' : 'NOT'} the ${want.length} the drafts of A and B differ at: ${diff.join(' ')}; without --from: exit ${without.r.status}, ${wl.length} FAIL line(s), first ${(wl[0] ?? 'none').slice(0, 160)}; config ${without.text === null ? 'not written' : 'WRITTEN'}`,
    'issue #571: a config holding the previous recipe\'s draft untouched is not hand-edited; named as the config the recipe is changed from, its draft is the recipe\'s, and the write moves exactly the entries the change moves',
  );

  // CL210: a hand edit to a recipe bone, in the --from run, is still refused by name.
  const bones = (g2Obj.bones ?? []) as Array<Record<string, unknown>>;
  const bi = bones.findIndex((b) => b.chain === 'skirt0_');
  const tip = bi < 0 ? null : (bones[bi].tip as number[]);
  const handText = g2Text === null || tip === null ? null : withValueAt(g2Text, ['bones', bi, 'tip'], [tip[0] + 3, tip[1]]);
  const handAt = join(dir, 'wf-hand-input.json');
  writeFileSync(handAt, handText ?? '{}');
  const hand = write(handAt, 'hand', ['--from', gen1At]);
  const hl = failLines(hand.r.out);
  say(
    'CL210_WITH_FROM_A_HAND_EDIT_EQUAL_TO_NONE_OF_THE_THREE_DRAFTS_IS_STILL_REFUSED_BY_NAME',
    handText !== null &&
      hand.r.status === 1 &&
      hl.length === 1 &&
      hl[0].startsWith(`FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.bones[${bi}] "skirt0_" — `) &&
      hl[0].includes("it equals neither the draft, the draft without the recipe, nor the previous recipe's draft") &&
      tip !== null &&
      hl[0].includes(`tip [${tip[0] + 3},${tip[1]}]`) &&
      hl[0].includes(`the previous recipe's draft writes tip [${tip[0]},${tip[1]}]`) &&
      hand.text === null &&
      !existsSync(join(dir, 'wf-hand', 'proposal.json')),
    `skirt0_ tip ${tip === null ? 'none' : `[${tip.join(',')}] -> [${tip[0] + 3},${tip[1]}]`} by hand, --from gen 1: exit ${hand.r.status}, ${hl.join(' | ') || 'no FAIL line'}; config ${hand.text === null ? 'not written' : 'WRITTEN'}`,
    'issue #571 bar: --from vouches only for the previous recipe\'s draft; an entry equal to none of the three drafts is a hand edit, refused by the entry and the field read against the draft it was edited from',
  );

  // CL211: a --from whose recipe equals --cloth's changes no byte.
  const g1from = write(gen1At, 'g1-from', ['--from', gen1At]);
  const g1plain = write(gen1At, 'g1-plain');
  const pfrom = write(partial, 'p-from', ['--from', partial]);
  const pplain = write(partial, 'p-plain');
  say(
    'CL211_A_FROM_WHOSE_RECIPE_IS_THE_CURRENT_ONE_WRITES_THE_BYTES_WRITTEN_WITHOUT_IT',
    g1from.r.status === 0 && g1plain.r.status === 0 && g1from.text !== null && g1from.text === g1plain.text && pfrom.r.status === 0 && pplain.r.status === 0 && pfrom.text !== null && pfrom.text === pplain.text && pfrom.text === gen1.text,
    `gen 1 re-drafted with --from itself: exit ${g1from.r.status}, without: exit ${g1plain.r.status}, ${g1from.text !== null && g1from.text === g1plain.text ? 'byte-identical' : 'DIFFER'} (${g1from.text?.length ?? 0} B); the partial config with --from itself: exit ${pfrom.r.status}, without: exit ${pplain.r.status}, ${pfrom.text !== null && pfrom.text === pplain.text ? 'byte-identical' : 'DIFFER'}, ${pfrom.text !== null && pfrom.text === gen1.text ? 'equal to gen 1' : 'NOT gen 1'}`,
    'issue #571: when the previous recipe is the current one its draft is the draft, so --from vouches for nothing the draft does not, and the write is the one without it',
  );

  // CL212: the flag's usage errors.
  const usageRun = (extra: string[], name: string): { status: number; out: string; written: boolean } => {
    const r = runCli([...base, '--cloth', partial, '--out', join(dir, `wf-u-${name}`), '--no-bust', 'historical fixture: no bust landmarks recorded', ...extra]);
    return { ...r, written: existsSync(join(dir, `wf-u-${name}`)) || existsSync(join(dir, `wf-u-${name}.json`)) };
  };
  const noWrite = usageRun(['--from', gen1At], 'nowrite');
  const twice = usageRun(['--write-config', join(dir, 'wf-u-twice.json'), '--from', gen1At, '--from', gen1At], 'twice');
  const noValue = usageRun(['--write-config', join(dir, 'wf-u-novalue.json'), '--from'], 'novalue');
  const missing = usageRun(['--write-config', join(dir, 'wf-u-missing.json'), '--from', join(dir, 'wf-none.json')], 'missing');
  const first = (r: { out: string }): string => r.out.trim().split('\n')[0].slice(0, 110);
  say(
    'CL212_FROM_WITHOUT_WRITE_CONFIG_TWICE_OR_WITHOUT_A_VALUE_IS_A_USAGE_ERROR_AND_WRITES_NOTHING',
    noWrite.status === 2 && noWrite.out.includes('--from names the config the recipe is changed from, for --write-config') && !noWrite.written &&
      twice.status === 2 && twice.out.includes('--from is given twice') && !twice.written &&
      noValue.status === 2 && noValue.out.includes('--from needs a value') && !noValue.written &&
      missing.status === 1 && failLines(missing.out).some((l) => l.includes(join(dir, 'wf-none.json'))) && !missing.written,
    `without --write-config: exit ${noWrite.status}, ${first(noWrite)}; twice: exit ${twice.status}, ${first(twice)}; no value: exit ${noValue.status}, ${first(noValue)}; a --from that does not exist: exit ${missing.status}, ${(failLines(missing.out)[0] ?? 'no FAIL line').replace(dir, '<dir>').slice(0, 110)}; ${[noWrite, twice, noValue, missing].some((r) => r.written) ? 'SOMETHING WRITTEN' : 'nothing written'}`,
    'issue #571: --from means the config a --write-config recipe is changed from, so alone it is a usage error, as a flag given twice or without a value is; a previous config the reader refuses stops the run by the reader\'s own code',
  );
}

/** Each entry of the rig sections `--write-config` splices, by name: `/bones/{hip}`, `/meshes/{skirt}`, `/regions/{face}`. */
function wcEntries(o: unknown): Map<string, string> {
  const m = new Map<string, string>();
  const at = (path: string[]): unknown => path.reduce<unknown>((v, k) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>)[k] : undefined), o);
  for (const s of WC_ARRAYS) {
    const arr = at(s.path);
    if (Array.isArray(arr)) for (const e of arr as Record<string, unknown>[]) m.set(`/${s.path.join('/')}/{${s.id(e)}}`, canonJson(e));
  }
  for (const sec of ['meshes', 'regions']) {
    const obj = at([sec]);
    if (typeof obj === 'object' && obj !== null && !Array.isArray(obj)) for (const [k, e] of Object.entries(obj)) m.set(`/${sec}/{${k}}`, canonJson(e));
  }
  return m;
}

/**
 * Issue #630, CL220–CL223, on the cloth fixture: a `--from` change that drops one tag's recipe (`back hair`) and keeps
 * the others. Generation 1 is the partial config written with the fixture's whole recipe; its input for generation 2
 * is that config with `cloth["back hair"]` deleted. CL220 (the bar): with `--from <gen 1>` the run exits 0, two runs
 * write the same bytes, every entry of the sections the input holds equals the draft of the kept recipe (so the dropped
 * tag's entries equal the draft without any recipe, value for value), the written config differs from its input only
 * at the entries the two recipes' drafts differ at (so no kept-tag entry moves), and the write line counts as returned
 * to the plain draft exactly the entries, counted from the three drafts by definition, that the kept recipe's draft holds
 * equal to the plain draft and the whole recipe's draft holds otherwise. CL221: a hand edit to one of the dropped tag's
 * entries — a tree bone, and its mesh `meshes.hair_back` — is refused by name, exit 1, nothing written. CL222 (the
 * mutant): the writer before #630 (`clothConfigEdits`'s `keepDropped`, the selftest's only door to it) leaves the
 * dropped tag's plain bones and tracks out and its mesh as the previous recipe wrote it. CL223: on the same input,
 * `--from` naming the input itself (its recipe the current one) writes the bytes written without `--from`.
 */
export function runDroppedRecipeCases(say: (name: string, ok: boolean, detail: string, why: string) => void, dir: string, painting: string): void {
  const parts = join(dir, 'parts');
  const P = readPartSet(parts);
  const kept = clothRecipe();
  delete kept['back hair'];
  const draftAll = JSON.parse(JSON.stringify(propose(P, undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' }))) as Record<string, unknown>;
  const draftKept = JSON.parse(JSON.stringify(propose(P, undefined, null, DEFAULT_GRID_RULE, kept, true, { noBust: 'historical fixture: no bust landmarks recorded' }))) as Record<string, unknown>;
  const draftPlain = JSON.parse(JSON.stringify(propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' }))) as Record<string, unknown>;
  const base = ['propose', '--parts', parts, '--source', painting];
  const write = (cfg: string, name: string, extra: string[] = []): { r: { status: number; out: string }; text: string | null } => {
    const at = join(dir, `dr-${name}.json`);
    const r = runCli([...base, '--cloth', cfg, '--out', join(dir, `dr-${name}`), '--write-config', at, '--no-bust', 'historical fixture: no bust landmarks recorded', ...extra]);
    return { r, text: existsSync(at) ? readFileSync(at, 'utf8') : null };
  };
  const partial = join(dir, 'dr-partial.json');
  writeFileSync(partial, `${JSON.stringify({ key: 'fixture', cloth: clothRecipe() }, null, 2)}\n`);
  const gen1 = write(partial, 'gen1');
  const gen1At = join(dir, 'dr-gen1.json');
  const g1Obj = gen1.text === null ? null : (JSON.parse(gen1.text) as Record<string, Record<string, unknown>>);
  const dropText = g1Obj === null ? '{}' : `${JSON.stringify({ ...g1Obj, cloth: kept }, null, 2)}\n`;
  // The input keeps gen 1's bytes except the cloth block: the same text with `back hair` taken out of it.
  const inputText = gen1.text === null ? '{}' : withValueAt(gen1.text, ['cloth'], kept);
  const inputAt = join(dir, 'dr-input.json');
  writeFileSync(inputAt, inputText);
  const from = write(inputAt, 'from', ['--from', gen1At]);
  const again = write(inputAt, 'again', ['--from', gen1At]);
  const inObj = JSON.parse(inputText) as Record<string, unknown>;
  const outObj = from.text === null ? {} : (JSON.parse(from.text) as Record<string, unknown>);
  // Every rig section the input holds, against the kept recipe's draft (motion by its tracks, the member the write splices).
  const held = Object.keys(inObj).filter((k) => k !== 'key' && k !== 'cloth');
  const sectionOf = (o: Record<string, unknown>, k: string): unknown => (k === 'motion' ? (o.motion as { tracks?: unknown } | undefined)?.tracks : o[k]);
  const unequal = held.filter((k) => canonJson(sectionOf(outObj, k)) !== canonJson(sectionOf(draftKept, k)));
  const moved = wcDiffPaths(draftAll, draftKept).filter((q) => q.split('/')[1] in inObj);
  const diff = from.text === null ? ['not written'] : wcDiffPaths(inObj, outObj);
  const confined = diff.length > 0 && diff.every((q) => moved.includes(q));
  // By definition: an entry the kept recipe's draft holds equal to the plain draft and the whole recipe's draft does not.
  const all = wcEntries(draftAll);
  const keptE = wcEntries(draftKept);
  const plainE = wcEntries(draftPlain);
  const returned = [...keptE.keys()].filter((q) => q.split('/')[1] in inObj && keptE.get(q) === plainE.get(q) && all.get(q) !== keptE.get(q));
  const count = /entr(?:y|ies) taken as the previous recipe's draft, (\d+) entr(?:y|ies) returned to the plain draft/.exec(from.r.out)?.[1] ?? 'no count';
  const dropped = [...keptE.keys()].filter((q) => q.includes('{hairback') || q === '/meshes/{hair_back}');
  const asPlain = dropped.length > 0 && dropped.every((q) => wcEntries(outObj).get(q) === plainE.get(q));
  say(
    'CL220_FROM_A_DROPPED_RECIPE_RETURNS_ITS_TAG_TO_THE_PLAIN_DRAFT_AND_KEEPS_THE_KEPT_TAGS',
    gen1.r.status === 0 &&
      dropText !== '{}' &&
      from.r.status === 0 &&
      again.r.status === 0 &&
      from.text !== null &&
      from.text === again.text &&
      !from.text.includes(dir) &&
      held.length > 0 &&
      unequal.length === 0 &&
      confined &&
      asPlain &&
      returned.length > 0 &&
      count === String(returned.length),
    `gen 1 exit ${gen1.r.status}; cloth["back hair"] dropped, --from gen 1: exit ${from.r.status}/${again.r.status} (two runs ${from.text !== null && from.text === again.text ? 'byte-identical' : 'DIFFER'}); ${held.map((k) => (k === 'motion' ? 'motion.tracks' : k)).join(', ')} ${unequal.length === 0 ? 'equal' : `NOT equal at ${unequal.join(', ')}`} to the kept recipe's draft; the dropped tag's ${dropped.length} entries (${dropped.join(' ')}) ${asPlain ? 'equal' : 'NOT equal'} to the plain draft; structural diff ${diff.length} path(s), ${confined ? 'every one' : 'NOT all'} among the ${moved.length} the two recipes' drafts differ at; ${count} returned to the plain draft, by definition ${returned.length}: ${returned.join(' ')}`,
    "issue #630: a tag whose recipe is dropped while another is kept is the draft without the recipe again — its plain bones, tracks and mesh back, the previous recipe's trees out — and the tags the change keeps do not move",
  );

  // CL221: a hand edit to one of the dropped tag's entries is refused by name — a tree bone (the array rule) and its mesh (the entry rule).
  const bones = (inObj.bones ?? []) as Array<Record<string, unknown>>;
  const bi = bones.findIndex((b) => b.chain === 'hairback_r0_');
  const tip = bi < 0 ? null : (bones[bi].tip as number[]);
  const boneText = tip === null ? null : withValueAt(inputText, ['bones', bi, 'tip'], [tip[0] + 3, tip[1]]);
  const boneAt = join(dir, 'dr-hand-bone-input.json');
  writeFileSync(boneAt, boneText ?? '{}');
  const hb = write(boneAt, 'hand-bone', ['--from', gen1At]);
  const hbl = failLines(hb.r.out);
  const meshR = ((inObj.meshes as Record<string, Record<string, unknown>> | undefined)?.hair_back?.r ?? null) as number | null;
  const meshText = meshR === null ? null : withValueAt(inputText, ['meshes', 'hair_back', 'r'], meshR + 1);
  const meshAt = join(dir, 'dr-hand-mesh-input.json');
  writeFileSync(meshAt, meshText ?? '{}');
  const hm = write(meshAt, 'hand-mesh', ['--from', gen1At]);
  const hml = failLines(hm.r.out);
  say(
    'CL221_A_HAND_EDIT_TO_A_DROPPED_TAGS_BONE_OR_MESH_IS_STILL_REFUSED_BY_NAME',
    boneText !== null &&
      hb.r.status === 1 &&
      hbl.length === 1 &&
      hbl[0].startsWith(`FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.bones[${bi}] "hairback_r0_" — `) &&
      tip !== null &&
      hbl[0].includes(`tip [${tip[0] + 3},${tip[1]}]`) &&
      hb.text === null &&
      !existsSync(join(dir, 'dr-hand-bone', 'proposal.json')) &&
      meshText !== null &&
      meshR !== null &&
      hm.r.status === 1 &&
      hml.length === 1 &&
      hml[0].startsWith('FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.meshes.hair_back — ') &&
      hml[0].includes(`it holds r ${meshR + 1} where the previous recipe's draft writes r ${meshR}`) &&
      hm.text === null &&
      !existsSync(join(dir, 'dr-hand-mesh', 'proposal.json')),
    `hairback_r0_ tip ${tip === null ? 'none' : `[${tip.join(',')}] -> [${tip[0] + 3},${tip[1]}]`}: exit ${hb.r.status}, ${hbl.join(' | ').slice(0, 220) || 'no FAIL line'}; meshes.hair_back r ${meshR} -> ${meshR === null ? 'none' : meshR + 1}: exit ${hm.r.status}, ${hml.join(' | ').slice(0, 260) || 'no FAIL line'}; configs ${hb.text === null && hm.text === null ? 'not written' : 'WRITTEN'}`,
    "issue #630 bar: the dropped tag's entries go back to the plain draft only where they are the previous recipe's draft untouched; a hand edit to one is refused by the entry and the field, not dropped",
  );

  // CL222: the mutant, the writer before #630 — the dropped tag's plain entries never come back.
  const g1Draft = propose(P, undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const mutantEdits = clothConfigEdits(propose(P, undefined, null, DEFAULT_GRID_RULE, kept, true, { noBust: 'historical fixture: no bust landmarks recorded' }), propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' }), inObj, false, g1Draft, true);
  const mutantObj = JSON.parse(writtenClothConfig(inputAt, inputText, mutantEdits)) as Record<string, unknown>;
  const mE = wcEntries(mutantObj);
  const missingPlain = ['/bones/{hairback_r}', '/bones/{hairback_l}', '/motion/tracks/{hairback_r}', '/motion/tracks/{hairback_l}'].filter((q) => plainE.has(q) && !mE.has(q));
  const staleMesh = mE.get('/meshes/{hair_back}') === all.get('/meshes/{hair_back}') && all.get('/meshes/{hair_back}') !== plainE.get('/meshes/{hair_back}');
  say(
    'CL222_THE_WRITER_BEFORE_630_LEAVES_THE_DROPPED_TAGS_PLAIN_CHAINS_OUT_AND_ITS_OLD_MESH_IN',
    missingPlain.length === 4 && staleMesh,
    `keepDropped: ${missingPlain.length} of 4 plain entries of the dropped tag missing (${missingPlain.join(' ')}); meshes.hair_back ${staleMesh ? "the previous recipe's, not the plain draft's" : 'NOT stale'}`,
    "issue #630 mutant: a gate nobody has seen fail is not a gate; the writer before #630, kept as a test-only parameter, writes what step 0 measured — the old mesh kept, the plain chains missing — with no refusal",
  );

  // CL223: --from naming a config whose recipe is the current one changes no byte of this input's write.
  const self = write(inputAt, 'self', ['--from', inputAt]);
  const none = write(inputAt, 'none');
  say(
    'CL223_ON_A_DROPPED_RECIPES_INPUT_A_FROM_WHOSE_RECIPE_IS_THE_CURRENT_ONE_WRITES_THE_BYTES_WRITTEN_WITHOUT_IT',
    self.r.status === 0 && none.r.status === 0 && self.text !== null && self.text === none.text && /, 0 entries returned to the plain draft/.test(self.r.out),
    `--from the input itself: exit ${self.r.status}; without --from: exit ${none.r.status}; ${self.text !== null && self.text === none.text ? 'byte-identical' : 'DIFFER'} (${self.text?.length ?? 0} B); ${/, 0 entries returned to the plain draft/.test(self.r.out) ? '0 entries returned' : 'a nonzero or missing returned count'}`,
    "issue #630: the return to the plain draft is the previous recipe's difference from the current one, so a --from whose recipe is the current one returns nothing and writes what no --from writes",
  );
}
