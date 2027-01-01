import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLOTH_PARTS, CLOTH_RIG, clothRecipe } from '../../fixtures/cloth.ts';
import { clothConfigEdits, writtenClothConfig } from '../../src/clothconfig.ts';
import { loadClothConfig } from '../../src/config.ts';
import { propose, proposalAssemble, DEFAULT_GRID_RULE } from '../../src/propose.ts';
import { jsonValueSpan } from '../../src/meshdraft.ts';
import { WC_ARRAYS, readPartSet, runCli, wcDiffPaths, writeProposeFixture } from '../../selftest.ts';

/** The text of the `section` element named `name` in a config's text, or null when the config holds none. */
function wcEntryText(text: string, path: string[], id: (e: Record<string, unknown>) => string, name: string): string | null {
  let arr: unknown = JSON.parse(text);
  for (const k of path) arr = (arr as Record<string, unknown>)[k];
  const i = (arr as Record<string, unknown>[]).findIndex((e) => id(e) === name);
  if (i < 0) return null;
  const sp = jsonValueSpan(text, [...path, i]);
  return text.slice(sp.start, sp.end);
}

/**
 * Issue #552, CL205–CL208: `--write-config` splices `bones`, `constraints` and `motion.tracks` entry by entry. The
 * input is the cloth fixture's plain draft (as CL201's) tuned by hand: a single bone `ribbon` (between the plain
 * back-hair chains `hairback_r` and `hairback_l`) and a chain `tassel_`, a physics constraint on each, an idle
 * track on `ribbon`, and a `bow` part (the cloth fixture's parts and one neckwear block) moved from `regions` to a
 * mesh the recipe does not draft, bound to both, whose author removed a segment from it. CL205 (the bar): the written config differs from the input only at
 * the entries the recipe drafts — the structural diff, by entry name, equals the set the two drafts differ at — the
 * hand-added entries and `meshes.bow` keep their bytes, two runs write the same bytes, and `rig` then `check` on it
 * exit 0. CL206 (the mutant): the #537 writer (`clothConfigEdits`'s `whole`, the selftest's only door to it) drops
 * the hand-added names, and `rig` refuses `CONFIG_NAME_RESOLVES` naming them. CL207: a recipe constraint's
 * `damping` changed by hand in the written config, re-drafted, is `PROPOSE_WRITE_CONFIG_CONFLICT` naming the
 * constraint and the field, exit 1, nothing written. CL208 (order): a bone added by hand between two recipe bones of
 * the written config, and a recipe constraint removed by hand, re-drafted: the bone stays between them, the
 * constraint is inserted back after its drafted neighbour, and nothing else moves.
 */
export function runEntrySpliceCases(say: (name: string, ok: boolean, detail: string, why: string) => void, dir: string): void {
  // The cloth fixture and a bow at the neck (a full:neckwear block, 24x12 px), which the plain draft binds to chest as a region.
  const parts = join(dir, 'es-parts');
  const painting = writeProposeFixture(parts, [...CLOTH_PARTS, { name: 'bow', from: 'full:neckwear', x: 108, y: 96, w: 24, h: 12, colour: [180, 40, 60] }], CLOTH_RIG);
  const P = readPartSet(parts);
  const plain = propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const draft = propose(P, undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const handBone = { name: 'ribbon', parent: 'chest', at: [126, 100], tip: [134, 110] };
  const handChain = { chain: 'tassel_', parent: 'chest', points: [[114, 100], [112, 104]], tip: [111, 108] };
  const handCons = [
    { type: 'physics', name: 'ribbon_physics', bone: 'ribbon', rotate: 1, strength: 100, wind: 1, gravity: 4 },
    { type: 'physics', name: 'tassel_0_physics', bone: 'tassel_0', rotate: 1, strength: 100, wind: 1, gravity: 4 },
  ];
  const headTrack = plain.motion.tracks.find((t) => 'bone' in t && t.bone === 'head');
  const handTrack = { bone: 'ribbon', prop: 'rotate', amp: 3, period: headTrack === undefined ? 0 : headTrack.period, phase: 0.2 };
  const at = plain.bones.findIndex((b) => 'chain' in b && b.chain === 'hairback_l');
  const bones: unknown[] = [...plain.bones.slice(0, at), handBone, ...plain.bones.slice(at), handChain];
  // The bow's mesh as its author left it: bound to the hand-added bones, a neck segment removed by hand.
  const bowMesh = { grid: 4, r: 2, segments: [['chest', [120, 134], [120, 100]], 'ribbon', 'tassel_'] };
  const regions = Object.fromEntries(Object.entries(plain.regions).filter(([k]) => k !== 'bow'));
  const input = join(dir, 'es-config.json');
  const inputText = `${JSON.stringify({ key: 'fixture', cloth: clothRecipe(), assemble: proposalAssemble(P), bones, meshes: { ...plain.meshes, bow: bowMesh }, regions, motion: { ...plain.motion, tracks: [...plain.motion.tracks, handTrack] }, constraints: handCons, proposed_rig_scale: plain.proposed_rig_scale }, null, 2)}\n`;
  writeFileSync(input, inputText);
  const base = ['propose', '--parts', parts, '--source', painting, '--cloth'];
  const run = (cfg: string, name: string): { r: { status: number; out: string }; at: string; text: string | null } => {
    const out = join(dir, `es-${name}.json`);
    const r = runCli([...base, cfg, '--out', join(dir, `es-${name}`), '--write-config', out, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    return { r, at: out, text: existsSync(out) ? readFileSync(out, 'utf8') : null };
  };
  const one = run(input, 'one');
  const two = run(input, 'two');
  const outText = one.text ?? '{}';
  const inObj = JSON.parse(inputText) as Record<string, unknown>;
  const outObj = JSON.parse(outText) as Record<string, unknown>;
  // What the recipe drafts, by the definition: each named entry the two drafts differ at, and each mesh they differ at.
  const plainObj = JSON.parse(JSON.stringify(plain)) as Record<string, unknown>;
  const draftObj = JSON.parse(JSON.stringify(draft)) as Record<string, unknown>;
  const owned = new Set([...wcDiffPaths(plainObj, draftObj)].filter((p) => !p.startsWith('/notes')));
  const diff = wcDiffPaths(inObj, outObj);
  const hand: Array<{ path: string[]; name: string }> = [
    { path: ['bones'], name: 'ribbon' },
    { path: ['bones'], name: 'tassel_' },
    { path: ['constraints'], name: 'ribbon_physics' },
    { path: ['constraints'], name: 'tassel_0_physics' },
    { path: ['motion', 'tracks'], name: 'ribbon rotate' },
  ];
  const idOf = (path: string[]): ((e: Record<string, unknown>) => string) => (WC_ARRAYS.find((s) => s.path.join('.') === path.join('.')) ?? WC_ARRAYS[0]).id;
  const handRows = hand.map((h) => {
    const a = wcEntryText(inputText, h.path, idOf(h.path), h.name);
    const b = one.text === null ? null : wcEntryText(outText, h.path, idOf(h.path), h.name);
    return { ...h, ok: a !== null && a === b, text: `${h.path.join('.')}["${h.name}"] ${b === null ? 'MISSING' : a === b ? 'byte-equal' : 'MOVED'}` };
  });
  const span = (text: string, path: string[]): string | null => {
    try {
      const sp = jsonValueSpan(text, path);
      return text.slice(sp.start, sp.end);
    } catch {
      return null;
    }
  };
  const bowKept = span(inputText, ['meshes', 'bow']) !== null && span(inputText, ['meshes', 'bow']) === span(outText, ['meshes', 'bow']);
  const regionsKept = span(inputText, ['regions']) === span(outText, ['regions']);
  const outBones = ((outObj.bones as Record<string, unknown>[] | undefined) ?? []).map((b) => String(b.name ?? b.chain));
  const order = outBones.indexOf('head') < outBones.indexOf('ribbon') && outBones.indexOf('ribbon') === outBones.indexOf('bang_r') - 1;
  const rigDir = join(dir, 'es-rig');
  const rig = one.text === null ? { status: -1, out: '' } : runCli(['rig', '--config', one.at, '--parts', parts, '--out', rigDir]);
  const chk = rig.status !== 0 ? { status: -1, out: '' } : runCli(['check', '--rig', rigDir, '--parts', parts, '--out', join(dir, 'es-check')]);
  const summary = chk.out.split('\n').find((l) => l.startsWith('check: ')) ?? 'no check line';
  const sameSet = diff.length === owned.size && diff.every((p) => owned.has(p));
  say(
    'CL205_PROPOSE_WRITE_CONFIG_SPLICES_BONES_CONSTRAINTS_AND_TRACKS_BY_ENTRY_AND_KEEPS_THE_HAND_ADDED_ONES',
    one.r.status === 0 &&
      two.r.status === 0 &&
      one.text !== null &&
      one.text === two.text &&
      !outText.includes(dir) &&
      sameSet &&
      handRows.every((h) => h.ok) &&
      bowKept &&
      regionsKept &&
      order &&
      rig.status === 0 &&
      chk.status === 0 &&
      summary.startsWith('check: PASS'),
    `propose exit ${one.r.status}/${two.r.status} (two runs ${one.text !== null && one.text === two.text ? 'byte-identical' : 'DIFFER'}, ${outText.length} B from ${inputText.length} B); structural diff ${diff.length} path(s), ${sameSet ? 'equal to' : 'NOT'} the ${owned.size} the two drafts differ at: ${diff.join(' ')}; hand-added: ${handRows.map((h) => h.text).join(', ')}; meshes.bow ${bowKept ? 'byte-equal' : 'MOVED'}, regions ${regionsKept ? 'byte-equal' : 'MOVED'}; ribbon ${order ? 'between head and bang_r' : `at ${outBones.indexOf('ribbon')} of ${outBones.join(' ')}`}; rig exit ${rig.status}, check exit ${chk.status}: "${summary}"`,
    'issue #552 bar: an unchanged recipe re-drafted over a config tuned by hand writes only the entries the recipe drafts (measured as the entries the drafts with and without it differ at), keeps every hand-added entry and a mesh the recipe does not draft byte for byte, and the written config builds and checks green',
  );

  // CL206: the mutant, the #537 writer — bones, constraints and motion.tracks whole.
  const mutantEdits = clothConfigEdits(propose(P, undefined, null, DEFAULT_GRID_RULE, loadClothConfig(input).cloth, true, { noBust: 'historical fixture: no bust landmarks recorded' }), plain, inObj, true);
  const mutantAt = join(dir, 'es-mutant.json');
  writeFileSync(mutantAt, writtenClothConfig(input, inputText, mutantEdits));
  const mutantObj = JSON.parse(readFileSync(mutantAt, 'utf8')) as Record<string, unknown>;
  const missing = hand.filter((h) => wcEntryText(readFileSync(mutantAt, 'utf8'), h.path, idOf(h.path), h.name) === null).map((h) => h.name);
  const mrig = runCli(['rig', '--config', mutantAt, '--parts', parts, '--out', join(dir, 'es-mutant-rig')]);
  const resolves = mrig.out.split('\n').filter((l) => l.includes('FAIL  CONFIG_NAME_RESOLVES: ')).map((l) => l.trim());
  say(
    'CL206_THE_WHOLE_ARRAY_WRITER_DROPS_THE_HAND_ADDED_NAMES_AND_THE_BUILD_REFUSES_THEM_BY_NAME',
    Object.keys(mutantObj).length > 0 &&
      missing.length === hand.length &&
      mrig.status === 1 &&
      resolves.some((l) => l.includes('"ribbon"')) &&
      resolves.some((l) => l.includes('"tassel_"')),
    `whole replacement: ${missing.length} of ${hand.length} hand-added entries missing (${missing.join(', ')}); rig exit ${mrig.status}: ${resolves.join(' | ') || 'no CONFIG_NAME_RESOLVES line'}`,
    'issue #552 mutant: a gate nobody has seen fail is not a gate; the #537 writer, kept as a test-only parameter, loses what the author added and the build names each loss',
  );

  // CL207: a hand edit inside a recipe-owned constraint or track, re-drafted, is a conflict by name; nothing is written,
  // and the refusal names the recovery step (remove the hand-edited entry from config.<section> and run propose --cloth again).
  const physName = 'skirt0a_0_physics';
  const tuned = JSON.parse(outText) as { constraints: Array<Record<string, unknown>>; motion: { tracks: Array<Record<string, unknown>> } };
  const tunedAt = join(dir, 'es-tuned.json');
  const physIndex = tuned.constraints.findIndex((c) => c.name === physName);
  const sp = physIndex < 0 ? null : jsonValueSpan(outText, ['constraints', physIndex]);
  const tunedText = sp === null ? outText : `${outText.slice(0, sp.start)}${outText.slice(sp.start, sp.end).replace('"damping": 0.85', '"damping": 0.6')}${outText.slice(sp.end)}`;
  writeFileSync(tunedAt, tunedText);
  const cf = run(tunedAt, 'conflict');
  const cfLines = cf.r.out.split('\n').filter((l) => l.includes('FAIL  ')).map((l) => l.trim());
  const trackName = 'hairback_r';
  const trackIndex = plain.motion.tracks.findIndex((t) => 'chain' in t && t.chain === trackName);
  const trackSpan = trackIndex < 0 ? null : jsonValueSpan(inputText, ['motion', 'tracks', trackIndex, 'amps', 0]);
  const handTrackText = trackSpan === null ? inputText : `${inputText.slice(0, trackSpan.start)}5${inputText.slice(trackSpan.end)}`;
  const handTrackAt = join(dir, 'es-hand-track.json');
  writeFileSync(handTrackAt, handTrackText);
  const tf = run(handTrackAt, 'track-conflict');
  const tfLines = tf.r.out.split('\n').filter((l) => l.includes('FAIL  ')).map((l) => l.trim());
  const namesRecovery = (line: string, kind: string, name: string, sec: string): boolean =>
    line.includes(`remove the hand-edited ${kind} "${name}" from config.${sec}`) && line.includes('propose --cloth');
  const oldConflictLine = 'FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.motion.tracks[0] "hairback_r" — motion.tracks entry "hairback_r" is the recipe\'s, and it was changed by hand: take the draft by removing the hand edit (or the entry), or leave the recipe out for that part (its config.cloth block)';
  // Removing the hand-edited track as the message says lets propose --cloth write the recipe's draft.
  const recoveredObj = JSON.parse(handTrackText) as { motion: { tracks: Array<Record<string, unknown>> } };
  recoveredObj.motion.tracks = recoveredObj.motion.tracks.filter((t) => t.chain !== trackName);
  const recoveredAt = join(dir, 'es-recovered-input.json');
  writeFileSync(recoveredAt, `${JSON.stringify(recoveredObj, null, 2)}\n`);
  const rec = run(recoveredAt, 'recovered');
  say(
    'CL207_A_HAND_EDIT_TO_A_RECIPE_ENTRY_IS_REFUSED_BY_NAME_AND_NOTHING_IS_WRITTEN',
    tunedText !== outText &&
      cf.r.status === 1 &&
      cfLines.length === 1 &&
      cfLines[0].startsWith(`FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.constraints[${physIndex}] "${physName}" — `) &&
      cfLines[0].includes('damping 0.6') &&
      cfLines[0].includes('damping 0.85') &&
      namesRecovery(cfLines[0], 'constraint', physName, 'constraints') &&
      cf.text === null &&
      !existsSync(join(dir, 'es-conflict', 'proposal.json')) &&
      handTrackText !== inputText &&
      tf.r.status === 1 &&
      tfLines.length === 1 &&
      tfLines[0].startsWith(`FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.motion.tracks[${trackIndex}] "${trackName}" — `) &&
      namesRecovery(tfLines[0], 'track', trackName, 'motion.tracks') &&
      !namesRecovery(oldConflictLine, 'track', trackName, 'motion.tracks') &&
      tf.text === null &&
      rec.r.status === 0 &&
      rec.text !== null,
    `damping 0.85 -> 0.6 on ${physName}: exit ${cf.r.status}, ${cfLines.join(' | ') || 'no FAIL line'}; hand-edited track ${trackName}: exit ${tf.r.status}, ${tfLines.join(' | ') || 'no FAIL line'}; after removing track ${trackName} as instructed: exit ${rec.r.status}; planted pre-#753 line -> ${namesRecovery(oldConflictLine, 'track', trackName, 'motion.tracks') ? 'PASSES' : 'fails the bar'}`,
    'issues #552, #753: a re-draft that would drop a hand edit to an entry the recipe owns refuses by the entry and the field before anything is written, and names the recovery step — remove the hand-edited track/bone/constraint from config.<section> and run propose --cloth again',
  );

  // CL208: order — a hand bone between two recipe bones stays there; a recipe constraint removed by hand comes back after its drafted neighbour.
  const gen2 = JSON.parse(outText) as { bones: Array<Record<string, unknown>>; constraints: Array<Record<string, unknown>> };
  const b0 = gen2.bones.findIndex((b) => b.chain === 'skirt0_');
  const c0 = gen2.constraints.findIndex((c) => c.name === physName);
  let g2 = outText;
  if (b0 >= 0 && c0 >= 0) {
    const cs = jsonValueSpan(g2, ['constraints', c0]);
    let cut = cs.start;
    while (g2[cut - 1] !== ',') cut--;
    g2 = `${g2.slice(0, cut - 1)}${g2.slice(cs.end)}`;
    const bs = jsonValueSpan(g2, ['bones', b0]);
    const indent = '    ';
    g2 = `${g2.slice(0, bs.end)},\n${indent}${JSON.stringify({ name: 'ribbon2', parent: 'hip', at: [120, 175] }, null, 2).split('\n').join(`\n${indent}`)}${g2.slice(bs.end)}`;
  }
  const g2At = join(dir, 'es-gen2.json');
  writeFileSync(g2At, g2);
  const re = run(g2At, 're');
  const reObj = re.text === null ? { bones: [] as Array<Record<string, unknown>>, constraints: [] as Array<Record<string, unknown>> } : (JSON.parse(re.text) as { bones: Array<Record<string, unknown>>; constraints: Array<Record<string, unknown>> });
  const reBones = reObj.bones.map((b) => String(b.name ?? b.chain));
  const reCons = reObj.constraints.map((c) => String(c.name));
  const draftCons = (draft.constraints ?? []).map((c) => c.name);
  const neighbour = draftCons[draftCons.indexOf(physName) - 1];
  const reDiff = re.text === null ? ['not written'] : wcDiffPaths(JSON.parse(g2) as unknown, reObj);
  const sameAsFirst = re.text !== null && wcDiffPaths(outObj, reObj).join(' ') === '/bones/{ribbon2}';
  say(
    'CL208_A_HAND_BONE_BETWEEN_RECIPE_BONES_KEEPS_ITS_PLACE_AND_A_REMOVED_RECIPE_ENTRY_RETURNS_BESIDE_ITS_DRAFTED_NEIGHBOUR',
    g2 !== outText &&
      re.r.status === 0 &&
      reBones[reBones.indexOf('ribbon2') - 1] === 'skirt0_' &&
      reBones[reBones.indexOf('ribbon2') + 1] === 'skirt0a_' &&
      reCons[reCons.indexOf(physName) - 1] === neighbour &&
      reDiff.join(' ') === `/constraints/{${physName}}` &&
      sameAsFirst &&
      re.r.out.includes(`constraints["${physName}"] inserted spliced in from the draft`),
    `exit ${re.r.status}; ribbon2 between ${reBones[reBones.indexOf('ribbon2') - 1]} and ${reBones[reBones.indexOf('ribbon2') + 1]}; ${physName} after ${reCons[reCons.indexOf(physName) - 1]} (drafted neighbour ${neighbour}); diff from its input: ${reDiff.join(' ')}; from the first write: ${re.text === null ? 'none' : wcDiffPaths(outObj, reObj).join(' ')}`,
    'issue #552: a kept entry keeps its place among the recipe\'s, and an owned entry the input lacks is inserted after the entry that precedes it in the draft',
  );
}
