import { type CharacterConfig, parseConfig } from '../../src/config.ts';
import { blockOutline } from '../../fixtures/contour.ts';
import { configRoles } from '../../src/structure.ts';
import { islandImages, islandParts, rigImages, rigParts } from '../../fixtures/rig.ts';
import { type MeshAttachment, rigJsonText, type RigOutput } from '../../src/rig.ts';
import { pyRound } from '../../src/round.ts';
import { type ContourContext, contourRegion0, hasCode, lines } from './contour-wiring-config.ts';

export function checkContourRig({
  say, buildRig, contourRigConfig, contourCloth, refusals, rigCfg,
}: ContourContext): { r13: RigOutput; again20: RigOutput } {
  // CW13, CW14 — the rig stage writes the contour mesh by hand; the region is carried from rig px by a translation.
  const r13 = buildRig(parseConfig(contourRigConfig()), rigParts(), rigImages());
  const cloth13 = r13.rig.skins.default.cloth.cloth as MeshAttachment;
  const at13 = (x: number, y: number): number => {
    for (let i = 0; i < cloth13.uvs.length / 2; i++) if (cloth13.uvs[2 * i] === pyRound(x / 24, 6) && cloth13.uvs[2 * i + 1] === pyRound(y / 16, 6)) return i;
    return -1;
  };
  const centre13 = at13(12, 8);
  const band13 = at13(12, 11);
  const row13 = r13.meshReport.find((m) => m.part === 'cloth');
  const hull13 = cloth13.uvs.slice(0, 24).join(',');
  say(
    'CW13_THE_RIG_STAGE_WRITES_A_CONTOUR_MESH_WITH_ITS_REGION_WEIGHTS_DERIVED_BY_HAND',
    cloth13.hull === 12 &&
      hull13 === blockOutline(4, 4, 16, 8).flatMap(([x, y]) => [x / 24, y / 16]).map((v) => pyRound(v, 6)).join(',') &&
      centre13 >= 0 &&
      JSON.stringify(cloth13.weights[centre13]) === '[{"bone":"soft","x":0,"y":0,"weight":1}]' &&
      band13 >= 0 &&
      JSON.stringify(cloth13.weights[band13]) === '[{"bone":"soft","x":0,"y":-3,"weight":0.5},{"bone":"hem0","x":4,"y":-3,"weight":0.29138},{"bone":"hem1","x":-4,"y":-3,"weight":0.20862}]' &&
      cloth13.weights.every((ws) => pyRound(ws.reduce((t, w) => t + w.weight, 0), 5) === 1) &&
      row13 !== undefined &&
      'mode' in row13 &&
      row13.mode === 'contour' &&
      row13.art_coverage === 1 &&
      row13.params.spacing === 4 &&
      row13.params.budget === null &&
      row13.regions[0].bone === 'soft' &&
      row13.regions[0].whole > 0 &&
      row13.regions[0].reached > row13.regions[0].whole &&
      row13.bones.join(',') === 'hem0,hem1,soft' &&
      r13.rig.slots.find((s) => s.name === 'cloth')?.bone === 'hem0',
    `hull uvs ${hull13}; padded (12, 8) = rig (18, 14): vertex ${centre13} ${JSON.stringify(cloth13.weights[centre13] ?? null)}; padded (12, 11) = rig (18, 17): vertex ${band13} ${JSON.stringify(cloth13.weights[band13] ?? null)}; report ${JSON.stringify(row13 === undefined ? null : { ...row13, contour: undefined })}`,
    'fixture by hand (contourRigConfig): the outline is the 16x8 block grown by 1 px — its four neighbours\' rows and columns, not its corners; at the centre g = 1, the bone alone; 3 px below it g = 0.5, and the segments share the other half as w = 1/(d + 8)^2 at d = 3 (hem0, nearest (18, 14)) and d = 5 (hem1, nearest (22, 14)): 169/290 and 121/290, halved, 0.29138 and 0.20862; bind offsets in Spine axes from each bone\'s origin',
  );
  const shifted = buildRig(parseConfig(contourRigConfig((c) => Object.assign(contourRegion0(c, contourCloth), { cx: 12, cy: 8 }))), rigParts(), rigImages());
  const cloth14 = shifted.rig.skins.default.cloth.cloth as MeshAttachment;
  // Planted: the same numbers read as part px — the region written at rig (12, 8), padded (6, 2). Every vertex it
  // holds whole lies within its radius 2 of padded (6, 2), and none is at padded (12, 8).
  const whole14: Array<[number, number]> = [];
  cloth14.weights.forEach((ws, i) => {
    if (ws.length === 1 && ws[0].bone === 'soft') whole14.push([cloth14.uvs[2 * i] * 24, cloth14.uvs[2 * i + 1] * 16]);
  });
  const near14 = whole14.every(([x, y]) => Math.hypot(x - 6, y - 2) <= 2 + 1e-4);
  const notAtCentre = !cloth14.weights.some((ws, i) => cloth14.uvs[2 * i] === 0.5 && cloth14.uvs[2 * i + 1] === 0.5 && ws.length === 1 && ws[0].bone === 'soft');
  say(
    'CW14_A_REGION_IS_WRITTEN_IN_RIG_PX_AND_MOVED_INTO_THE_PART_BY_A_TRANSLATION',
    centre13 >= 0 && whole14.length > 0 && near14 && notAtCentre,
    `the region at rig (18, 14) puts a whole-weight vertex at padded (12, 8) (vertex ${centre13}); planted, the region at rig (12, 8): ${whole14.length} whole-weight vertex(es), all within 2 px of padded (6, 2): ${near14}; none at padded (12, 8): ${notAtCentre}`,
    'a config length is a rig length; the part image is the rig less (p.x − PAD, p.y − PAD), so a position moves and a length does not',
  );

  // CW15 — two regions reaching one vertex: refused, naming both.
  const overlap = refusals(() =>
    buildRig(
      parseConfig(contourRigConfig((c) => (contourCloth(c).regions as unknown[]).push({ name: 'other', shape: 'circle', cx: 20, cy: 14, r: 1, spacing: 1, band: 1, bone: 'soft' }))),
      rigParts(),
      rigImages(),
    ),
  );
  const apart = refusals(() =>
    buildRig(
      parseConfig(contourRigConfig((c) => (contourCloth(c).regions as unknown[]).push({ name: 'other', shape: 'circle', cx: 25, cy: 14, r: 1, spacing: 1, band: 0, bone: 'soft' }))),
      rigParts(),
      rigImages(),
    ),
  );
  say(
    'CW15_A_VERTEX_TWO_REGIONS_REACH_IS_REFUSED_NAMING_BOTH',
    hasCode(overlap, 'RIG_CONTOUR_REGIONS_OVERLAP', 'config.meshes.cloth.contour.regions', 'region "pinch"', 'region "other"') && apart === null,
    `overlapping: ${lines(overlap)}; apart (the second at rig (25, 14), r 1, band 0 — 7 px from the first's centre, past its 4): ${lines(apart)}`,
    'each vertex holds one region\'s falloff; a sum or a maximum would rewrite the declared g = 1 inside one region wherever another\'s band reaches it',
  );

  // CW16 — every contour refusal is collected with the others.
  const twoBad = refusals(() =>
    buildRig(
      parseConfig(
        contourRigConfig((c) => {
          c.meshes = { ...(c.meshes as object), eye: { contour: { tolerance: 1, margin: 1, spacing: 4, budget: 3 }, r: 8, segments: ['eye'] } };
          c.regions = {};
          (c.bones as Array<Record<string, unknown>>).find((b) => b.name === 'eye')!.tip = [17, 20];
          delete (c.motion as Record<string, unknown>).blink;
        }),
      ),
      islandParts(),
      islandImages(),
    ),
  );
  say(
    'CW16_EVERY_CONTOUR_REFUSAL_IS_COLLECTED_WITH_THE_OTHERS_IN_ONE_RUN',
    hasCode(twoBad, 'CONTOUR_ONE_ISLAND', 'contour mesh "cloth"') && hasCode(twoBad, 'CONTOUR_BUDGET', 'contour mesh "eye"', 'the declared budget is 3'),
    lines(twoBad),
    'cloth as two islands and eye over a 3-vertex budget: one run names both, and nothing falls back to the lattice',
  );

  // CW17 — a lattice part's bytes do not move when another part is a contour mesh.
  const plain = buildRig(rigCfg(), rigParts(), rigImages());
  const mixedCfg = (grid: number): CharacterConfig =>
    rigCfg((c) => {
      (c.meshes as Record<string, unknown>).cloth = { grid, r: 8, segments: ['hem'] };
      (c.meshes as Record<string, unknown>).eye = { contour: { tolerance: 1, margin: 1, spacing: 4 }, r: 8, segments: [['eye', [17, 28], [17, 20]]] };
      c.regions = {};
      delete (c.motion as Record<string, unknown>).blink;
    });
  const mixed = buildRig(mixedCfg(8), rigParts(), rigImages());
  const coarse = buildRig(mixedCfg(4), rigParts(), rigImages());
  const clothText = (r: ReturnType<typeof buildRig>): string => JSON.stringify([r.rig.skins.default.cloth, r.meshReport.find((m) => m.part === 'cloth')]);
  say(
    'CW17_A_LATTICE_PARTS_ATTACHMENT_AND_REPORT_ROW_DO_NOT_MOVE_BESIDE_A_CONTOUR_PART',
    clothText(plain) === clothText(mixed) && clothText(coarse) !== clothText(mixed) && !('mode' in (mixed.meshReport.find((m) => m.part === 'cloth') ?? {})),
    `cloth beside a region eye and beside a contour eye: ${clothText(plain) === clothText(mixed) ? 'the same bytes' : 'DIFFERENT'}; planted grid 4: ${clothText(coarse) === clothText(mixed) ? 'the same' : 'different'}`,
    'the lattice row carries no mode key and the same figures; the two examples\' builds against expected/ (chain suite) hold every other byte',
  );

  // CW18 — a region bone keyed by the idle moves its keys to a control under ctl, as a segment bone's do.
  const keyed = buildRig(parseConfig(contourRigConfig((c) => (c.motion as { tracks: unknown[] }).tracks.push({ bone: 'soft', prop: 'rotate', amp: 1, period: 4, phase: 0 }))), rigParts(), rigImages());
  say(
    'CW18_A_REGION_BONE_THE_IDLE_KEYS_GETS_ITS_CONTROL_LIKE_A_SEGMENT_BONE',
    keyed.controls.includes('soft') && keyed.rig.bones.some((b) => b.name === 'soft_ctl') && !r13.controls.includes('soft'),
    `keyed: controls ${keyed.controls.join(', ')}; unkeyed: controls ${r13.controls.join(', ')}`,
    'a region\'s bone is weighted to, so A15_IDLE_NO_MESH_BONE_KEYS reads it as a mesh bone; under ctl its keys move to soft_ctl',
  );

  // CW19 — configRoles reads a region's bone as bound.
  const roles = configRoles(parseConfig(contourRigConfig()));
  say(
    'CW19_A_REGION_BONE_IS_A_DEFORMING_BONE_IN_THE_ROLES_PROPOSE_AND_STRUCTURE_READ',
    roles.get('soft')?.role === 'deforms' && (roles.get('soft')?.why ?? '').includes('meshes.cloth.contour.regions[0]') && configRoles(rigCfg()).get('soft') === undefined,
    `soft: ${JSON.stringify(roles.get('soft'))}`,
    'without it the control bone would read as binding nothing and keyed by nothing — unclassified — though a mesh is weighted to it',
  );

  // CW20 — the same inputs, the same bytes.
  const again20 = buildRig(parseConfig(contourRigConfig()), rigParts(), rigImages());
  say(
    'CW20_A_CONTOUR_RIG_IS_THE_SAME_BYTES_TWICE',
    rigJsonText(r13.rig) === rigJsonText(again20.rig) && rigJsonText(r13.meshReport) === rigJsonText(again20.meshReport) && rigJsonText(r13.rig) !== rigJsonText(shifted.rig),
    `rig.json ${rigJsonText(r13.rig).length} bytes, mesh_report.json ${rigJsonText(r13.meshReport).length} bytes, twice; planted region at (12, 8): ${rigJsonText(r13.rig) === rigJsonText(shifted.rig) ? 'the same' : 'different'}`,
    'determinism is a contract: no clock, no randomness, a fixed order everywhere',
  );
  return { r13, again20 };
}
