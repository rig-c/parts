import type { counter } from '../support.ts';
import type { PartsError } from '../../src/errors.ts';
import { rigConfig } from '../../fixtures/rig.ts';
import type { ContourWiringSuiteDependencies } from '../../selftest.ts';

export type ContourContext = ContourWiringSuiteDependencies & {
  say: ReturnType<typeof counter>['say'];
  load: (c: Record<string, unknown>) => PartsError | null;
};

export const hasCode = (e: PartsError | null, code: string, ...words: string[]): boolean => e !== null && e.problems.some((p) => p.code === code && words.every((w) => `${p.object} ${p.detail}`.includes(w)));
export const lines = (e: PartsError | null): string => (e === null ? 'nothing' : e.problems.map((p) => `${p.code} ${p.object}: ${p.detail}`).join('; '));

/** The lattice rig fixture's config, edited, without the loader. */
function latticeRaw(edit: (c: Record<string, unknown>) => void): Record<string, unknown> {
  const c = rigConfig();
  edit(c);
  return c;
}

export function contourRegion0(c: Record<string, unknown>, contourCloth: ContourWiringSuiteDependencies['contourCloth']): Record<string, unknown> {
  return (contourCloth(c).regions as Array<Record<string, unknown>>)[0];
}

export function checkContourConfig({ say, load, contourRigConfig, contourCloth }: ContourContext): PartsError | null {
  // CW01 — a contour mesh loads, records and all; the lattice fixture still loads.
  const okContour = load(contourRigConfig());
  const okLattice = load(rigConfig());
  say(
    'CW01_A_CONTOUR_MESH_WITH_A_REGION_AND_RECORDS_LOADS_AND_THE_LATTICE_STILL_DOES',
    okContour === null && okLattice === null,
    `contour: ${lines(okContour)}; lattice: ${lines(okLattice)}`,
    'the x- record convention (#71) holds inside contour and inside a region as in every object the loader vouches for',
  );

  // CW02 — exactly one mode.
  const both = load(contourRigConfig((c) => ((c.meshes as Record<string, Record<string, unknown>>).cloth.grid = 8)));
  const neither = load(contourRigConfig((c) => delete (c.meshes as Record<string, Record<string, unknown>>).cloth.contour));
  say(
    'CW02_A_MESH_WITH_BOTH_GRID_AND_CONTOUR_OR_NEITHER_IS_REFUSED_BY_NAME',
    hasCode(both, 'CONFIG_MESH_MODE', 'config.meshes.cloth', 'has both grid') && hasCode(neither, 'CONFIG_MESH_MODE', 'config.meshes.cloth', 'has neither grid') && okContour === null,
    `both: ${lines(both)}; neither: ${lines(neither)}`,
    'grid keeps its meaning and contour is the other mode; a mesh that is both, or neither, is not a mesh this stage can build',
  );

  // CW03 — the contour block: every field named in one run.
  const block3 = load(
    contourRigConfig((c) => {
      const k = contourCloth(c);
      delete k.margin;
      delete k.spacing;
      k.tolerence = 1;
      k.budget = 2;
      k.stray = -1;
    }),
  );
  const want3: Array<[string, string]> = [
    ['CONFIG_KEY_KNOWN', 'config.meshes.cloth.contour.tolerence'],
    ['CONFIG_FIELD_PRESENT', 'config.meshes.cloth.contour.margin'],
    ['CONFIG_FIELD_PRESENT', 'config.meshes.cloth.contour.spacing'],
    ['CONFIG_FIELD_TYPE', 'config.meshes.cloth.contour.budget'],
    ['CONFIG_FIELD_TYPE', 'config.meshes.cloth.contour.stray'],
  ];
  say(
    'CW03_EVERY_BAD_CONTOUR_FIELD_IS_NAMED_IN_ONE_RUN',
    want3.every(([code, obj]) => block3?.problems.some((p) => p.code === code && p.object === obj)) && block3?.problems.length === want3.length,
    lines(block3),
    'tolerance, margin and spacing are required and nothing defaults them; budget is 3 or more vertices and stray a whole pixel count',
  );

  // CW04 — a region: its bone resolves, its name is unique, its shape is one of two.
  const region4 = load(
    contourRigConfig((c) => {
      const regs = contourCloth(c).regions as Array<Record<string, unknown>>;
      regs[0].bone = 'nobody';
      regs.push({ ...regs[0], bone: 'soft' }, { name: 'sq', shape: 'square', spacing: 1, band: 0, bone: 'soft' }, { name: 'poly', shape: 'polygon', points: [[10, 10], [12, 10]], spacing: 1, band: 0, bone: 'soft' });
    }),
  );
  say(
    'CW04_A_REGIONS_BONE_NAME_SHAPE_AND_POINTS_ARE_EACH_REFUSED_BY_NAME',
    hasCode(region4, 'CONFIG_NAME_RESOLVES', 'regions[0].bone', '"nobody"') &&
      hasCode(region4, 'CONFIG_REGION_NAME_UNIQUE', 'regions[1].name', '"pinch" is declared twice') &&
      hasCode(region4, 'CONFIG_FIELD_TYPE', 'regions[2].shape', '"square"') &&
      hasCode(region4, 'CONFIG_FIELD_TYPE', 'regions[3].points', 'has 2 point(s)'),
    lines(region4),
    'a region\'s bone is resolved by name like every bone reference; two regions of one name would be one name for two falloffs',
  );

  // CW05 — region numbers sit on the 1/256 px grid.
  const off = load(contourRigConfig((c) => (contourRegion0(c, contourCloth).cx = 18.001)));
  const on = load(contourRigConfig((c) => (contourRegion0(c, contourCloth).cx = 18 + 1 / 256)));
  say(
    'CW05_A_REGION_NUMBER_OFF_THE_1_256_PX_GRID_IS_REFUSED_AND_ONE_ON_IT_IS_NOT',
    hasCode(off, 'CONFIG_FIELD_TYPE', 'regions[0].cx', 'is 18.001', 'multiple of 1/256 px') && on === null,
    `cx 18.001: ${lines(off)}; cx 18 + 1/256: ${lines(on)}`,
    'the weight is 1 inside a region and 0 past its band, and those two decisions are made exactly on the grid the mesh is on; a number off it is named, not rounded',
  );

  // CW06 — a lattice mesh's refusals read as they did.
  const noR = load(latticeRaw((c) => delete (c.meshes as Record<string, Record<string, unknown>>).cloth.r));
  const typo = load(latticeRaw((c) => ((c.meshes as Record<string, Record<string, unknown>>).cloth.gird = 8)));
  say(
    'CW06_A_LATTICE_MESHS_REFUSALS_READ_AS_THEY_DID',
    noR?.problems.length === 1 &&
      noR.problems[0].code === 'CONFIG_FIELD_PRESENT' &&
      noR.problems[0].object === 'config.meshes.cloth.r' &&
      noR.problems[0].detail === 'is absent and required' &&
      hasCode(typo, 'CONFIG_KEY_KNOWN', 'config.meshes.cloth.gird', 'known: grid, r, segments, contour'),
    `no r: ${lines(noR)}; a typo: ${lines(typo)}`,
    'the known keys keep their order with contour after them, and r and segments are required in the words the object check uses — the one change a lattice config sees is that contour is now a known key',
  );
  return okContour;
}
