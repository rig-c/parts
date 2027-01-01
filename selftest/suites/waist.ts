import { rmSync } from 'node:fs';
import { runWaistChecks } from '../../tools/check_waist.ts';
import { runWaistDeclarationChecks } from '../../tools/check_waist_declaration.ts';
import { PartsError } from '../../src/errors.ts';
import type { LatticeMesh } from '../../src/mesh.ts';
import type { MeshAttachment } from '../../src/rig.ts';
import {
  nativePoint, refineWaistMesh, remapWaistDeforms, storedWaistHem, storedWorld, waistCopyCoverage, waistCorrespondence,
} from '../../src/waistmesh.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function checkWaistBoundaries(say: ReturnType<typeof counter>['say']): void {
  const refusal = (run: () => unknown): string => {
    try { run(); } catch (error) {
      if (!(error instanceof PartsError)) throw error;
      return error.problems.map(({ code, object }) => `${code} ${object}`).join('; ');
    }
    return 'accepted';
  };
  const lattice: LatticeMesh = {
    vertices: [[0, 0], [1, 0], [0, 1]], triangles: [0, 1, 2],
    hull: 3, loops: 1, pinchedVertices: 0, cells: 1, passes: 0,
  };
  const missing = refusal(() => refineWaistMesh({ ...lattice, triangles: [0, 1, 9] }, []));
  const repeated = refusal(() => waistCorrespondence([[0, 0]], { ...lattice, triangles: [0, 1, 0] }));
  say('WH1858_TRIANGLE_REFERENCES', refineWaistMesh(lattice, [0.5]).vertices.length === 5 &&
    missing === 'RIG_WAIST_TOPOLOGY waist arrangement triangles[2]' &&
    repeated === 'RIG_WAIST_TOPOLOGY waist arrangement triangle 0', `${missing}; ${repeated}`,
  'A complete source triangle can be split. A missing vertex or a zero-area source cannot define the correspondence.');

  const atlas = {
    pageWidth: 1, pageHeight: 1, scale: null, x: 0, y: 0, width: 1, height: 1,
    offsetX: 0, offsetY: 0, originalWidth: 1, originalHeight: 1, degrees: 0,
  };
  const hem = (indices: number[]) => storedWaistHem(
    [0, 0, 1, 0, 0, 1, 1, 1], indices, [true, true, true, true], { width: 1, height: 1, data: [255] }, atlas,
  );
  const triangles = [0, 1, 2, 1, 3, 2];
  const inherited = [...triangles];
  delete inherited[5];
  Object.setPrototypeOf(inherited, Object.assign(Object.create(Array.prototype), { 5: 2 }));
  const inheritedRefusal = refusal(() => hem(inherited));
  const profile = { columns: [0], topRows: [0], centre: [0.5, 0] as [number, number], lower: 1, hem: 2 };
  const coverage = (support: boolean[]) => waistCopyCoverage(lattice.vertices, lattice.triangles, support, profile, [0, 0]);
  const sparseSupport = refusal(() => coverage(Array<boolean>(3)));
  say('WH1858_PROOFS_REQUIRE_OWN_DATA', hem(triangles).pass && coverage([true, true, true]).mixedTriangles.length === 0 &&
    inheritedRefusal === 'RIG_WAIST_STORED_UV native waist mesh triangles[5]' &&
    sparseSupport === 'RIG_WAIST_COPY_COVERAGE copy field support[0]', `${inheritedRefusal}; ${sparseSupport}`,
  'A coverage proof needs supplied indices and a support flag for every vertex.');

  const weights = [{ bone: 'root', x: 0, y: 0, weight: 1 }];
  const world = storedWorld([{ name: 'root', x: 2, y: 3 }]);
  const unresolved = refusal(() => nativePoint(weights, new Map()));
  say('WH1858_REST_FRAME_RESOLVES', nativePoint(weights, world).join(',') === '2,3' &&
    unresolved === 'RIG_WAIST_BINDING waist rest weights[0].bone', unresolved,
  'The authored weight evaluates through its declared rest frame.');

  const old: MeshAttachment = {
    type: 'mesh', image: 'panel', width: 1, height: 1, uvs: [0, 0, 1, 0, 0, 1],
    triangles: lattice.triangles, hull: 3, weights: [weights, weights, weights],
  };
  const run = (vertices: number[], weight = 1) => {
    const current = { ...old, weights: [[{ ...weights[0], weight }], weights, weights] };
    const target = { old, current, source: [{ indices: [0], barycentric: [1] }], positions: [], maxRestResidual: 0, maxUvStorageResidual: 0 };
    const animation = (data: number[]) => ({ deform: [{ slot: 'panel', attachment: 'panel', keys: [{ t: 0, vertices: data }] }] });
    const good = animation([3]), plant = animation(vertices);
    const motion = { animations: { good, plant } };
    const result = refusal(() => remapWaistDeforms(motion, new Map([['default/panel/panel', target]])));
    return { result, good: motion.animations.good.deform[0].keys[0].vertices.join(','), untouched: motion.animations.good === good && motion.animations.plant === plant };
  };
  const odd = run([4]);
  const sparse = Array<number>(2);
  sparse[1] = 1;
  const invalidRuns = [run(sparse), run([1e100]), run([1e30], 1e-30)];
  const expected = 'RIG_WAIST_DEFORM_RUN animation "plant" deform default/panel/panel t=0';
  say('WH1858_FINITE_DENSE_DEFORM_RUNS', odd.result === 'accepted' && odd.good === '3,0' &&
    invalidRuns.every(({ result, untouched }) => result === expected && untouched),
  invalidRuns.map(({ result, untouched }) => `${result} (unchanged ${untouched})`).join('; '),
  'Odd numeric runs can expand. Missing values and overflow in either native input or output refuse before publishing any remapped animation.');
}

function runWaistSuite(): number {
  section('waist: generated paired geometry and native package gates');
  const { say, bad } = counter();
  checkWaistBoundaries(say);
  const dir = temp('waist');
  try {
    runWaistChecks(dir, (name, ok, detail) => say(name, ok, detail, 'generated flat controls; actual consumer storage and walk remain separate acceptance checks'));
    runWaistDeclarationChecks(dir, (name, ok, detail) => say(name, ok, detail, 'explicit opt-in; generated controls do not establish visual acceptance'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runWaistSuite };
