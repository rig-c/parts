import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { motionSeamLines } from '../../src/build.ts';
import {
  barsNotMet, GEOMETRY_FILE, MOTION_SEAM_LINE, type MotionSeamLine, type MotionSeamPair, motionSeamPairs,
  motionSeamSelection, motionSeamLine, motionSeamWorlds, type MotionSeamWorldRow, readMotionRootSetup,
  readMotionSeams, motionRootDrawOrderReader, type RootDrawOrderReader,
} from '../../src/check.ts';
import { type Problem } from '../../src/errors.ts';
import { type PartRecord, type PartsFile, readParts } from '../../src/parts.ts';
import { codes, refusals, temp } from '../../selftest.ts';

/** Child stdout is data in a case detail, never another physical tally line. */
export function soRootDiagnostic(value: Record<string, unknown>): string {
  return JSON.stringify(value);
}

/** Issue #686: named body-root declarations and the existing cell floor, fixed before the gate implementation. */
function soRootFixture(): { parts: PartsFile; rig: {
  bones: Array<{ name: string; parent?: string }>;
  slots: Array<{ name: string; bone: string; attachment: string }>;
  skins: { default: Record<string, Record<string, Record<string, unknown>>> };
} } {
  const record = (name: string, from: string, limb?: PartRecord['limb']): PartRecord => ({
    name, from, x: 0, y: 0, w: 4, h: 4, opaque_px: 16, projected_core_px: 16,
    source_px_taken: 16, refused_drift_px: 0, merged_px: 0, seam_override_px: 0,
    ...(limb === undefined ? {} : { limb }),
  });
  // Names deliberately do not say torso, shoulder or hip: provenance and bindings, not spelling, identify the body.
  const parts: PartsFile = { rig_size: [64, 64], scale_rig_per_source: 1, ghost_px: {}, parts: [
    record('coat', 'full:topwear'), record('skirt', 'full:bottomwear'),
    record('upperarm_r', 'full:handwear-r', { name: 'arm_r', segment: 0, of: 'sleeve_r', bone: 'arm_r0' }),
    record('upperarm_l', 'full:handwear-l', { name: 'arm_l', segment: 0, of: 'sleeve_l', bone: 'arm_l0' }),
    record('thigh_r', 'full:legwear', { name: 'leg_r', segment: 0, of: 'leg_r', bone: 'leg_r0' }),
    record('thigh_l', 'full:legwear', { name: 'leg_l', segment: 0, of: 'leg_l', bone: 'leg_l0' }),
  ] };
  const slots = parts.parts.map(p => ({ name: p.name, bone: p.name === 'coat' ? 'chest' : p.name === 'skirt' ? 'hip' : String(p.limb?.bone), attachment: p.name }));
  const skin: Record<string, Record<string, Record<string, unknown>>> = {};
  for (const p of parts.parts) skin[p.name] = { [p.name]: { type: 'region', path: p.name } };
  return { parts, rig: {
    bones: [{ name: 'root' }, { name: 'hip', parent: 'root' }, { name: 'chest', parent: 'hip' },
      ...parts.parts.filter(p => p.limb !== undefined).map(p => ({ name: String(p.limb?.bone), parent: p.limb?.name.startsWith('arm') ? 'chest' : 'hip' }))],
    slots, skins: { default: skin },
  } };
}

export function runMotionRootSeamCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('motion-root-seam');
  try {
    const fixture = soRootFixture();
    const partsPath = join(dir, 'parts.json');
    writeFileSync(partsPath, JSON.stringify(fixture.parts));
    const parts = readParts(partsPath);
    // Typed stock-sidecar controls, not inferred alpha contact. SO18 and RL03
    // exercise the real stock setup compile/render that supplies these rows.
    const setup = (candidates: readonly MotionSeamPair[]) => candidates.map(p => ({
      pair: p.pair, drawn: 1, banded: 1, status: 'read' as const,
    }));
    const pairs = motionSeamPairs(parts, [], fixture.rig, setup);
    const expected = ['coat|upperarm_r', 'coat|upperarm_l', 'skirt|thigh_r', 'skirt|thigh_l'];
    const covers = (ps: typeof pairs): boolean => JSON.stringify(ps.map(p => p.pair)) === JSON.stringify(expected) &&
      ps.every(p => p.root !== undefined && p.root.bone === parts.parts.find(q => q.name === p.b)?.limb?.bone &&
        p.root.parent === (p.a === 'coat' ? 'chest' : 'hip'));
    const dedup = motionSeamPairs(parts, [{ name: 'shoulder', part: 'upperarm_r', neighbour: 'coat' }], fixture.rig, setup);
    say('SO12_BODY_ROOTS_RESOLVE_BOTH_SHOULDERS_AND_HIPS_BY_PROVENANCE_AND_NAMED_CARRIERS',
      covers(pairs) && !covers(pairs.slice(1)) && dedup.length === 4 && dedup[0].pair === 'upperarm_r|coat' &&
        dedup[0].root !== undefined && dedup[0].declared.length === 2,
      JSON.stringify(pairs) + '; reversed declaration ' + JSON.stringify(dedup[0]),
      'two body carriers and four segment-zero bindings, by hand; a dropped mirror and an internal-only selector cannot cover the four new pairs.');

    type RootHit = { index: number; px: number; cell: number; box: [number, number, number, number] };
    const read = (hits: RootHit[], skip = false, ghosts: RootHit[] = [], order: RootDrawOrderReader = () => 'a', open = hits): ReturnType<typeof readMotionSeams> => {
      mkdirSync(join(dir, 'idle'), { recursive: true });
      writeFileSync(join(dir, 'frames.json'), JSON.stringify({ sets: [{ animation: 'idle', dir: 'idle' }] }));
      const stock = (xs: RootHit[]) => xs.map(h => ({ ...h, time: h.index / 12 }));
      writeFileSync(join(dir, 'idle', 'seam.json'), JSON.stringify({ spec: 'rigc-seam/1', animation: 'idle', fps: 12,
        pairs: pairs.map((p, i) => ({ a: p.a, b: p.b, status: skip ? 'skip' : 'read', drawn: skip ? 0 : 13, banded: skip ? 0 : 13,
          opens: i === 0 ? [...new Set([...hits, ...ghosts].map(h => h.index))] : [], gap: { frames: i === 0 ? stock(hits) : [] }, ghost: { frames: i === 0 ? stock(ghosts) : [] },
          gapOpen: { frames: i === 0 ? stock(open) : [] }, gapCovered: { frames: i === 0 ? stock(hits.flatMap(h => { const px = h.px - (open.find(o => o.index === h.index)?.px ?? 0); return px > 0 ? [{ ...h, px }] : []; })) : [] },
          ghostA: { frames: [] }, ghostB: { frames: i === 0 ? stock(ghosts) : [] } })) }));
      return readMotionSeams(dir, ['idle'], 12, pairs, {}, undefined, order);
    };
    const cleanProblems: Problem[] = [];
    const clean = motionSeamLine(pairs, ['idle'], 12, read([]), undefined, cleanProblems);
    const problems: Problem[] = [];
    // A typed reader fixture, NOT a measured painting or a claim that the current guide reproduces this count.
    const tear = motionSeamLine(pairs, ['idle'], 12, read([{ index: 5, px: 4922, cell: 1, box: [0, 0, 128, 123] }]), undefined, problems);
    const ghostProblems: Problem[] = [];
    const ghostOnly = [331, 4922].map(px => motionSeamLine(pairs, ['idle'], 12,
      read([], false, [{ index: 5, px, cell: 1, box: [0, 0, 128, 123] }]), undefined, ghostProblems));
    const ghostPrinted = ghostOnly.map(line => motionSeamLines(line).join('\n'));
    const names = problems.map(p => p.code + ' ' + p.object + ' ' + p.detail).join(' | ');
    const failed = (line: MotionSeamLine, ps: Problem[]): boolean => line.status === 'FAIL' && line.roots?.status === 'FAIL' &&
      ps.some(p => p.code === 'CHECK_SEAM_OVER_MOTION') &&
      JSON.stringify(barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: line })) === JSON.stringify([MOTION_SEAM_LINE]);
    say('SO13_A_ROOT_TEAR_IS_A_NAMED_BAR_FAILURE_WITH_ITS_ACTUAL_READER_FIGURES',
      clean.status === 'CLEAR' && clean.roots?.status === 'PASS' && cleanProblems.length === 0 && failed(tear, problems) &&
        clean.roots.mode === 'gap-open+under-ghost' && ghostProblems.length === 0 &&
        ghostOnly.every((line, i) => line.roots?.status === 'PASS' && line.roots.mode === 'gap-open+under-ghost' && line.rows[0].opens.length === 0 &&
          line.rows[0].cells?.[0].overGhost === [331, 4922][i] && line.rows[0].cells?.[0].under === 'a' &&
          barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: line }).length === 0 &&
          ghostPrinted[i].includes('INFO seam') && ghostPrinted[i].includes('counted 0') && !ghostPrinted[i].includes('FAIL seam')) &&
        !failed(tear, []) && !failed({ ...tear, status: 'CLEAR' }, problems) &&
        ['coat|upperarm_r', 'idle', '5', '4922', '128', '123', 'cell'].every(s => names.includes(s)),
      names + '; clean ' + JSON.stringify(clean.roots) + '; ghost-only ' + JSON.stringify(ghostOnly.map(line => line.rows[0])) + '; bars ' + barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: tear }),
      'frame5 has4922 GAP cells in a128x123 box at cell1, so the unchanged floor is128. The OVER-owned ghost counts331/4922 remain excluded after explicit per-frame order resolution; UNDER exposure is measured separately.');

    const edgeResults = [1, 0.5].map(cell => {
      const low = motionSeamLine(pairs, ['idle'], 12, read([{ index: 0, px: 8, cell, box: [17, -9, 17 + 8 * cell, -9 + 2 * cell] }]));
      const high = motionSeamLine(pairs, ['idle'], 12, read([{ index: 0, px: 9, cell, box: [17, -9, 17 + 8 * cell, -9 + 2 * cell] }]));
      return low.roots?.status === 'PASS' && low.rows[0].under_floor.join(',') === '0' && high.roots?.status === 'FAIL';
    });
    const unavailable = motionSeamLine(pairs, ['idle'], 12, read([], true));
    const absent = motionSeamLine(pairs, ['idle'], 12, []);
    const noAnimation = motionSeamLine(pairs, [], 12, []);
    say('SO14_ROOTS_KEEP_THE_CELL_FLOOR_AND_UNAVAILABLE_IS_NOT_A_MEASURED_ZERO',
      edgeResults.every(Boolean) && unavailable.roots?.status === 'SKIP' && Boolean(unavailable.roots.reason) &&
        absent.roots?.status === 'SKIP' && Boolean(absent.roots.reason) && noAnimation.roots?.status === 'SKIP' && Boolean(noAnimation.roots.reason),
      'cell1/cell0.5 equality and +1 ' + edgeResults + '; no band ' + JSON.stringify(unavailable.roots) + '; no row ' + JSON.stringify(absent.roots),
      'translated boxes are 8 cells long at either cell size; equality is below the existing strict floor. No band, no returned row and no animation each name the unavailable reading.');

    // Public synthetic stock cells, counted by hand: coverage is not a bbox exemption.
    const boxHit: RootHit = { index: 12, px: 60, cell: 1, box: [0, 0, 44, 10] };
    const nearlyCovered = read([boxHit], false, [], () => 'a', [{ ...boxHit, px: 10, box: [0, 0, 2, 5] }]);
    const rawWorld: MotionSeamWorldRow[] = [];
    readMotionSeams(dir, ['idle'], 12, pairs, {}, rawWorld, () => 'a');
    const tiny = [1, 2, 3].map(px => motionSeamLine(pairs, ['idle'], 12,
      read([{ index: 0, px: 3, cell: 1, box: [0, 0, 2, 2] }], false, [], () => 'a', [{ index: 0, px, cell: 1, box: px === 1 ? [0, 0, 1, 1] : [0, 0, 2, 2] }])));
    const underPositive = motionSeamLine(pairs, ['idle'], 12,
      read([], false, [{ index: 0, px: 3, cell: 1, box: [0, 0, 2, 2] }], () => 'b'));
    const overNegative = motionSeamLine(pairs, ['idle'], 12,
      read([], false, [{ index: 0, px: 3, cell: 1, box: [0, 0, 2, 2] }], () => 'a'));
    say('SO20_OPEN_CELLS_REPLACE_WHOLE_BOX_EXEMPTION_AND_TINY_BOX_KEEPS_ITS_FLOOR',
      nearlyCovered[0].max_px === 0 && nearlyCovered[0].cells?.[0].gapOpen === 10 && nearlyCovered[0].cells?.[0].gapCovered === 50 && nearlyCovered[0].cells?.[0].floor === 44 &&
      rawWorld[0].gap.max_px === 60 && tiny.map(line => line.roots?.status).join(',') === 'PASS,PASS,FAIL' &&
      tiny.every(line => line.rows[0].cells?.[0].floor === 2) && tiny[2].rows[0].px[0] === 3 && underPositive.roots?.status === 'FAIL' && overNegative.roots?.status === 'PASS',
      soRootDiagnostic({ nearlyCovered, tiny: tiny.map(line => line.rows[0]), under: underPositive.rows[0], over: overNegative.rows[0] }),
      'public synthetic 44x10 box: 430/440 cells covered (~98%), raw60 contains50covered+10open; only10 count against the original floor44 even though their partition box2x5 has floor5. A2x2 box with1/2open passes floor2,3fails. UNDER ghost3fails while OVER ghost3does not. Raw reference counts remain60.');

    const orderHome = join(dir, 'orders');
    mkdirSync(join(orderHome, 'idle'), { recursive: true });
    writeFileSync(join(orderHome, 'frames.json'), JSON.stringify({ sets: [{ animation: 'idle', dir: 'idle' }] }));
    writeFileSync(join(orderHome, 'idle', GEOMETRY_FILE), JSON.stringify({ animation: 'idle', frames: [
      { index: 0, time: 0, attachments: [{ slot: pairs[0].a }, { slot: pairs[0].b }] },
      { index: 1, time: 1 / 12, attachments: [{ slot: pairs[0].b }, { slot: pairs[0].a }] },
    ] }));
    const resolvedOrder = motionRootDrawOrderReader(orderHome);
    const reversed = { ...pairs[0], a: pairs[0].b, b: pairs[0].a };
    const orderReads = [resolvedOrder(pairs[0], 'idle', 0, 0), resolvedOrder(pairs[0], 'idle', 1, 1 / 12), resolvedOrder(reversed, 'idle', 0, 0)];
    const wrongTime = refusals(() => resolvedOrder(pairs[0], 'idle', 0, 1));
    read([boxHit]);
    const seamPath = join(dir, 'idle', 'seam.json');
    const valid = readFileSync(seamPath, 'utf8');
    const missingPartition = JSON.parse(valid) as { pairs: Array<Record<string, unknown>> };
    delete missingPartition.pairs[0].gapOpen;
    writeFileSync(seamPath, JSON.stringify(missingPartition));
    const missing = refusals(() => readMotionSeams(dir, ['idle'], 12, pairs));
    const inconsistent = JSON.parse(valid) as { pairs: Array<{ gapOpen: { frames: RootHit[] } }> };
    inconsistent.pairs[0].gapOpen.frames[0].px--;
    writeFileSync(seamPath, JSON.stringify(inconsistent));
    const mismatch = refusals(() => readMotionSeams(dir, ['idle'], 12, pairs));
    const invalidMetadata = ['time', 'cell'].map(field => {
      const doc = JSON.parse(valid) as { pairs: Array<{ gapOpen: { frames: Array<Record<string, unknown>> } }> };
      doc.pairs[0].gapOpen.frames[0][field] = field === 'time' ? 2 : 2;
      writeFileSync(seamPath, JSON.stringify(doc));
      return refusals(() => readMotionSeams(dir, ['idle'], 12, pairs));
    });
    writeFileSync(seamPath, valid);
    read([], false, [{ index: 0, px: 3, cell: 1, box: [0, 0, 2, 2] }]);
    const absentOwner = refusals(() => readMotionSeams(dir, ['idle'], 12, pairs));
    writeFileSync(seamPath, valid);
    say('SO24_FRAME_DRAW_ORDER_AND_PARTITION_REFUSALS_ARE_READ_BY_NAME',
      orderReads.join(',') === 'a,b,b' && [wrongTime, missing, mismatch, absentOwner, ...invalidMetadata].every(e => e?.problems.some(p => p.code === 'FRAMES_SIDECAR')),
      soRootDiagnostic({ orderReads, wrongTime: codes(wrongTime), missing: codes(missing), mismatch: codes(mismatch), invalidMetadata: invalidMetadata.map(codes), absentOwner: codes(absentOwner) }),
      'stock geometry frame order switches owner; reversing pair orientation switches A/B. Wrong frame time, absent partition and inconsistent sum refuse by name, never count zero.');

    const shared = soRootFixture();
    shared.parts.parts.push({ ...shared.parts.parts[0], name: 'second_coat' });
    shared.rig.slots.push({ name: 'second_coat', bone: 'chest', attachment: 'second_coat' });
    shared.rig.skins.default.second_coat = { second_coat: { type: 'region', path: 'second_coat' } };
    const both = motionSeamPairs(shared.parts, [], shared.rig, setup);
    const one = motionSeamPairs(shared.parts, [], shared.rig, candidates => setup(candidates).map(row => row.pair.startsWith('second_coat|')
      ? { ...row, banded: 0, status: 'skip' as const } : row));
    const none = motionSeamSelection(shared.parts, [], shared.rig, candidates => setup(candidates).map(row =>
      row.pair.endsWith('|upperarm_r') ? { ...row, banded: 0, status: 'skip' as const } : row));
    const noReader = refusals(() => motionSeamPairs(shared.parts, [], shared.rig));
    const unread = refusals(() => motionSeamPairs(shared.parts, [], shared.rig, () => []));
    const undrawn = refusals(() => motionSeamPairs(shared.parts, [], shared.rig, candidates => setup(candidates).map(row => ({ ...row, drawn: 0 }))));
    const duplicate = soRootFixture();
    duplicate.rig.slots.push({ ...duplicate.rig.slots[0] });
    const missingBone = soRootFixture(); missingBone.rig.bones = missingBone.rig.bones.filter(b => b.name !== 'arm_r0');
    const wrongSlot = soRootFixture(); wrongSlot.rig.slots.find(s => s.name === 'upperarm_r')!.bone = 'hip';
    const missingDrawing = soRootFixture(); delete missingDrawing.rig.skins.default.upperarm_r;
    const missingParent = soRootFixture(); missingParent.rig.bones.find(b => b.name === 'arm_r0')!.parent = 'absent';
    const missingZero = soRootFixture();
    const orphan = missingZero.parts.parts.find(p => p.name === 'upperarm_r')!;
    orphan.limb = { name: 'arm_r', segment: 1, of: 'sleeve_r', bone: 'arm_r0', joint: 'elbow',
      cap: { at: [2, 2], width: 2, radius: 1, box: [1, 1, 2, 2], layer_px: 1, missing_px: 0 } };
    const errors = [duplicate, missingBone, wrongSlot, missingDrawing, missingParent, missingZero].map(f => refusals(() => motionSeamPairs(f.parts, [], f.rig, setup)));
    const setupDir = join(dir, 'setup-reader');
    mkdirSync(join(setupDir, 'setup'), { recursive: true });
    const setupFile = { spec: 'rigc-frames/1', sets: [{ dir: 'setup', animation: null, fps: 12, sampled: 1, written: 1, stride: 1, duration: 0 }] };
    writeFileSync(join(setupDir, 'frames.json'), JSON.stringify(setupFile));
    const setupRaw = { spec: 'rigc-seam/1', animation: null, fps: 12, pairs: both.map(p => ({ a: p.a, b: p.b,
      drawn: 1, banded: 1, status: 'read', opens: [], maxPx: 0, gap: { frames: [] }, ghost: { frames: [] } })) };
    writeFileSync(join(setupDir, 'setup', 'seam.json'), JSON.stringify(setupRaw));
    const setupRead = readMotionRootSetup(setupDir, 12, both);
    writeFileSync(join(setupDir, 'setup', 'seam.json'), JSON.stringify({ ...setupRaw, animation: 'idle' }));
    const wrongSetup = refusals(() => readMotionRootSetup(setupDir, 12, both));
    const shoulderPairs = both.filter(p => p.b === 'upperarm_r').map(p => p.a);
    const bothLine = motionSeamLine(both, ['idle'], 12, both.map(p => ({ pair: p.pair, animation: 'idle',
      status: 'read' as const, drawn: 13, banded: 13, opens: [], px: [], max_px: 0, under_floor: [] })));
    say('SO15_SETUP_ALPHA_OVERLAP_SELECTS_EVERY_BODY_AND_UNBOUND_IDENTITY_IS_REFUSED',
      errors.every(e => e?.problems.some(p => p.code === 'CHECK_MOTION_SEAM_ROOT') === true) &&
        shoulderPairs.join(',') === 'coat,second_coat' && bothLine.rows.filter(row => row.pair.endsWith('|upperarm_r')).length === 2 &&
        covers(one) && !covers(both) && setupRead.length === both.length && setupRead.every(row => row.banded === 1) && wrongSetup !== null &&
        none.unmeasuredRoots.length === 1 && none.unmeasuredRoots[0].limb === 'arm_r' &&
        none.unmeasuredRoots[0].bone === 'arm_r0' && none.unmeasuredRoots[0].parent === 'chest' &&
        none.unmeasuredRoots[0].part === 'upperarm_r' && none.unmeasuredRoots[0].candidates.join(',') === 'coat,second_coat' &&
        none.unmeasuredRoots[0].reason.includes('not measured') && !none.pairs.some(p => p.b === 'upperarm_r') &&
        noReader !== null && unread !== null && undrawn !== null && codes(errors[0]).includes('coat'),
      JSON.stringify({ both: both.map(p => p.pair), one: one.map(p => p.pair), none, unread: codes(unread),
        noReader: codes(noReader), undrawn: codes(undrawn), setupRows: setupRead.length, wrongSetup: codes(wrongSetup), bindings: errors.map(codes) }),
      'shared chest is legitimate: one positive setup band selects one pair; two select both rows; valid zero bands retain named unmeasured roots, not a refusal or measured PASS. Missing or undrawn setup data still refuses. Duplicate slots, unknown bones, wrong carrier, missing drawing/parent/segment0 still refuse; the stock setup reader rejects an animated sidecar.');

    const allZero = motionSeamSelection(shared.parts, [], shared.rig, candidates => setup(candidates).map(row => ({ ...row, banded: 0, status: 'skip' as const })));
    const zeroLine = motionSeamLine(allZero.pairs, ['idle'], 12, [], undefined, [], allZero.unmeasuredRoots);
    const zeroNoAnimation = motionSeamLine(allZero.pairs, [], 12, [], undefined, [], allZero.unmeasuredRoots);
    const selectedRows = none.pairs.map(pair => ({ pair: pair.pair, animation: 'idle', status: 'read' as const, drawn: 13, banded: 13, opens: [], px: [], max_px: 0, under_floor: [] }));
    const partialPass = motionSeamLine(none.pairs, ['idle'], 12, selectedRows, undefined, [], none.unmeasuredRoots);
    const failedProblems: Problem[] = [];
    const partialFail = motionSeamLine(none.pairs, ['idle'], 12, selectedRows.map((row, i) => i !== 0 ? row : {
      ...row, opens: [12], px: [60], max_px: 60, worst: { kind: 'gap' as const, index: 12, px: 60, cell: 1, box: [37, 4, 47, 10] as RootHit['box'] },
    }), undefined, failedProblems, none.unmeasuredRoots);
    const zeroPrinted = motionSeamLines(zeroLine);
    const partialPrinted = motionSeamLines(partialPass);
    say('SO21_ZERO_SETUP_BANDS_REMAIN_NAMED_SKIPS_AND_MEASURED_FAILURE_WINS',
      allZero.pairs.length === 0 && allZero.unmeasuredRoots.length === 4 && zeroLine.roots?.status === 'SKIP' &&
        zeroLine.status === 'SKIP' && zeroLine.roots.pairs.length === 0 && zeroLine.rows.length === 0 &&
        zeroNoAnimation.roots?.status === 'SKIP' && zeroNoAnimation.roots.unmeasured?.length === 4 &&
        allZero.unmeasuredRoots.every(root => zeroPrinted.some(line => line.includes('root pair for ' + root.limb) &&
          line.includes('SKIP') && line.includes(root.bone) && line.includes(root.parent) && root.candidates.every(name => line.includes(name)))) &&
        partialPass.roots?.status === 'SKIP' && partialPass.roots.unmeasured?.length === 1 && partialPass.roots.pairs.length === none.pairs.length &&
        partialPrinted.some(line => line.includes('gap-open+under-ghost gate SKIP')) && partialPrinted.some(line => line.includes('root pair for arm_r') && line.includes('SKIP')) &&
        partialFail.status === 'FAIL' && partialFail.roots?.status === 'FAIL' && partialFail.roots.unmeasured?.length === 1 &&
        failedProblems.some(problem => problem.code === 'CHECK_SEAM_OVER_MOTION') &&
        barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: partialPass }).length === 0 &&
        JSON.stringify(barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: partialFail })) === JSON.stringify([MOTION_SEAM_LINE]) &&
        clean.roots !== undefined && !Object.hasOwn(clean.roots, 'unmeasured') &&
        noReader !== null && unread !== null && undrawn !== null,
      soRootDiagnostic({ allZero, zero: zeroLine.roots, zeroPrinted, partialPass: partialPass.roots, partialFail: partialFail.roots, failedProblems }),
      'valid zero-band limbs keep bone, parent and candidates without fabricated pairs. All-zero and PASS-plus-SKIP are incomplete; a measured GAP60 over floor10 still fails beside a SKIP. No-animation stays SKIP; unavailable or undrawn setup data still refuses.');

    const weighted = soRootFixture();
    // Both body meshes mention hip. Influence membership must not replace their declared slot carriers.
    for (const name of ['coat', 'skirt']) weighted.rig.skins.default[name][name] = {
      type: 'mesh', path: name, weights: [[{ bone: 'hip', weight: 0.5 }, { bone: 'chest', weight: 0.5 }]],
    };
    const misleading = soRootFixture();
    misleading.parts.parts[0].from = 'full:neckwear';
    const noBody = soRootFixture();
    noBody.parts.parts = noBody.parts.parts.filter(p => p.limb !== undefined);
    const oldPairs = motionSeamPairs(noBody.parts, []);
    const rootFree = soRootFixture();
    rootFree.parts.parts = rootFree.parts.parts.map(p => { const record = { ...p }; delete record.limb; return record; });
    const legacySeams = [{ name: 'legacy body seam', part: 'coat', neighbour: 'skirt' }];
    const rootFreeLegacy = motionSeamPairs(rootFree.parts, legacySeams);
    let rootFreeSetupCalls = 0;
    const rootFreeUnread = motionSeamPairs(rootFree.parts, legacySeams, { bones: [], slots: [], skins: { default: {} } }, candidates => {
      rootFreeSetupCalls++; return setup(candidates);
    });
    say('SO16_ROOT_SELECTION_DOES_NOT_INFER_IDENTITY_FROM_NAMES_OR_MESH_INFLUENCES',
      covers(motionSeamPairs(weighted.parts, [], weighted.rig, setup)) &&
        refusals(() => motionSeamPairs(misleading.parts, [], misleading.rig, setup))?.problems.some(p => p.code === 'CHECK_MOTION_SEAM_ROOT') === true &&
        JSON.stringify(motionSeamPairs(noBody.parts, [], noBody.rig)) === JSON.stringify(oldPairs) &&
        JSON.stringify(rootFreeUnread) === JSON.stringify(rootFreeLegacy) && rootFreeSetupCalls === 0 &&
        motionSeamSelection(rootFree.parts, legacySeams).unmeasuredRoots.length === 0,
      'weighted carriers ' + JSON.stringify(motionSeamPairs(weighted.parts, [], weighted.rig, setup).map(p => p.pair)) + '; old no-body ' + JSON.stringify(oldPairs) + '; root-free unread body keeps ' + JSON.stringify(rootFreeUnread),
      'a shoulder with no eligible body provenance cannot borrow a neckwear drawing. Legacy limb-only inputs have no new body-root declaration; root-free inputs do not inspect unrelated body identity, even when an explicit seam remains.');

    const internal = [{ pair: 'upperarm_r|forearm_r', a: 'upperarm_r', b: 'forearm_r', declared: ['legacy joint'] }];
    const internalRows = [{ pair: internal[0].pair, animation: 'idle', status: 'read' as const, drawn: 13, banded: 13, opens: [5], px: [4922], max_px: 4922, under_floor: [] }];
    const old = motionSeamLine(internal, ['idle'], 12, internalRows);
    const referenceRows: MotionSeamWorldRow[] = [{ pair: pairs[0].pair, animation: 'idle', status: 'read', drawn: 13, banded: 13,
      gap: { max_px: 4922, worst: { index: 5, px: 4922, cell: 1, box: [0, 0, 128, 123] } }, ghost: { max_px: 0, worst: null } }];
    const referenceOnly = { ...clean, worlds: motionSeamWorlds(true, true, () => referenceRows) };
    const printed = motionSeamLines(tear);
    say('SO17_ONLY_ACTIVE_NEW_ROOTS_GATE_AND_OLD_INTERNAL_WARNINGS_KEEP_THEIR_POLICY',
      old.status === 'WARN' && old.warnings === 1 && old.roots === undefined &&
        barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: old }).length === 0 &&
        JSON.stringify(clean.roots) === JSON.stringify(referenceOnly.roots) &&
        barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: referenceOnly }).length === 0 &&
        printed.some(l => l.startsWith(MOTION_SEAM_LINE + ': FAIL')) &&
        !printed.some(l => l.includes('WARN seam "coat|upperarm_r"')),
      'legacy ' + old.status + '/' + old.warnings + '; reference-only ' + JSON.stringify(referenceOnly.roots) + '; root output ' + printed.join(' | '),
      'a 4922-cell old internal joint stays WARN and non-gating; a still/default reference-only tear cannot replace the active clean reading. A new-root FAIL cannot be printed as an old WARN.');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
