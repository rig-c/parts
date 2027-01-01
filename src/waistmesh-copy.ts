import { f32 } from '@rig-c/core/compile';
import { computeExactFrameTransforms, toBoneLocal } from './coords.ts';
import type { LatticeMesh } from './mesh.ts';
import type { MeshAttachment, RigBone, WeightEntry } from './rig.ts';
import { pyRound } from './round.ts';
import { interpolate, mappings, nativePoint, storedWorld, type WaistMapping, waistMoments } from './waistmesh-binding.ts';
import {
  add, arrangement, type Arrangement, at, binary, checkTriangleIndices, clip, type Correspondence, decimal, div,
  exactVertices, fail, geometryPoints, key, type Line, lineOf, locate, mul, number, type P, point, polygons, q, type Q,
  split, sub, twiceArea,
} from './waistmesh-geometry.ts';
import { type PivotArt, type WaistPivotProfile, type WaistPivotRequest, waistPivotProfile } from './waistmesh-profile.ts';

export interface WaistCopyResult {
  mesh: MeshAttachment;
  layout: LatticeMesh;
  mapping: WaistMapping;
  profile: WaistPivotProfile;
  anchor: number;
  oldToNew: number[];
  upperTriangles: number[][];
  storage: WaistCopyStorage;
}
const copies = new WeakMap<MeshAttachment, WaistCopyResult>();
export const waistCopyOf = (mesh: MeshAttachment): WaistCopyResult | undefined => copies.get(mesh);

/** The original stored UV field is the source domain; no regenerated lattice. */
export function suppliedWaistLayout(mesh: MeshAttachment): LatticeMesh {
  const vertices = mesh.weights.map((_, i) => [mesh.uvs[2*i] * mesh.width, mesh.uvs[2*i+1] * mesh.height] as [number, number]);
  return { vertices, triangles: mesh.triangles, hull: mesh.hull, loops: 1, pinchedVertices: 0, cells: 0, passes: 0 };
}
function copyPoints(profile: WaistPivotProfile, origin: readonly [number, number]): P[] {
  return profile.columns.map((x, i) => point(x + 0.5 - origin[0], profile.topRows[i] - origin[1]));
}
function copyLine(x: Q, points: readonly P[]): Line {
  if (sub(x, points[0][0])[0] <= 0n) return [q(0n), q(1n), mul(q(-1n), points[0][1])];
  for (let i = 1; i < points.length; i++) if (sub(x, points[i][0])[0] <= 0n) return lineOf(points[i-1], points[i]);
  return [q(0n), q(1n), mul(q(-1n), points.at(-1)![1])];
}
function copyHeight(x: number, points: readonly P[]): number {
  const l = copyLine(decimal(x), points);
  return number(div(mul(q(-1n), add(mul(l[0], decimal(x)), l[2])), l[1]));
}
/** Stronger than painted-cell sampling: no mixed triangle has positive area below C. */
export function waistCopyCoverage(vertices: readonly (readonly [number, number])[], triangles: readonly number[], onlyWaist: readonly boolean[], profile: WaistPivotProfile, origin: readonly [number, number]): { mixedTriangles: number[] } {
  if (vertices.length !== onlyWaist.length) fail('RIG_WAIST_COPY_COVERAGE', 'copy field', `has ${vertices.length} vertices and ${onlyWaist.length} support entries; requires one boolean per vertex`);
  for (let i = 0; i < onlyWaist.length; i++) {
    if (!Object.hasOwn(onlyWaist, i) || typeof onlyWaist[i] !== 'boolean') fail('RIG_WAIST_COPY_COVERAGE', `copy field support[${i}]`, 'requires an own boolean for this vertex');
  }
  checkTriangleIndices(triangles, vertices.length, 'RIG_WAIST_COPY_COVERAGE', 'copy field');
  const pts = geometryPoints(vertices), points = copyPoints(profile, origin), mixedTriangles: number[] = [];
  for (let t = 0; t < triangles.length; t += 3) {
    const ids = triangles.slice(t,t+3);
    if (ids.every(i => onlyWaist[i])) continue;
    const poly = ids.map(i => pts[i]), xs = poly.map(p => p[0]).sort((a,b) => sub(a,b)[0] < 0n ? -1 : sub(a,b)[0] > 0n ? 1 : 0);
    const cuts = [xs[0], ...points.map(p => p[0]).filter(x => sub(x,xs[0])[0] > 0n && sub(x,xs[2])[0] < 0n), xs[2]];
    for (let i = 1; i < cuts.length; i++) {
      let region = clip(poly, [q(1n),q(0n),mul(q(-1n),cuts[i-1])], 1n);
      region = clip(region, [q(1n),q(0n),mul(q(-1n),cuts[i])], -1n);
      region = clip(region, copyLine(div(add(cuts[i-1],cuts[i]),q(2n)),points), 1n);
      if (twiceArea(region)[0] !== 0n) { mixedTriangles.push(t/3); break; }
    }
  }
  return { mixedTriangles };
}

/** Actual runtime source UVs, kept as exact binary values for the coverage proof. */
export function nativeWaistCopyCoverage(uvs: readonly number[], triangles: readonly number[], onlyWaist: readonly boolean[], width: number, height: number, profile: WaistPivotProfile, origin: readonly [number, number]): { mixedTriangles: number[] } {
  if (uvs.length !== 2 * onlyWaist.length) fail('RIG_WAIST_COPY_COVERAGE', 'native copy field', 'source UV/support populations differ');
  const exact: P[] = [];
  for (let i = 0; i < uvs.length; i += 2) {
    if (!Object.hasOwn(uvs, i) || !Object.hasOwn(uvs, i + 1)) fail('RIG_WAIST_COPY_COVERAGE', `native copy field vertex ${i / 2}`, 'requires two own native UV coordinates');
    exact.push([mul(binary(uvs[i]), q(BigInt(width))), mul(binary(uvs[i + 1]), q(BigInt(height)))]);
  }
  const vertices = exact.map(p => [number(p[0]), number(p[1])] as [number, number]);
  exactVertices.set(vertices, exact);
  return waistCopyCoverage(vertices, triangles, onlyWaist, profile, origin);
}

export interface WaistCopyStorage {
  normalizedCellBound: number;
  sourceXBound: number;
  sourceYBound: number;
  maxSlope: number;
  inward: number;
}
/**
 * Core's f32 spelling and its input round to the SAME binary32. On [0,1],
 * a complete rounding cell is at most 2^-23 wide (including the cell at 1).
 * Thus |dx|<=width*2^-23 and |dy|<=height*2^-23. For Lipschitz C with
 * constant L, y<=C(x)-(dyBound+L*dxBound) implies stored y'<=C(x').
 * This moves support inward; it does not relax the proof's original C.
 */
export function waistCopyStorage(profile: WaistPivotProfile, width: number, height: number): WaistCopyStorage {
  const normalizedCellBound=2**-23;
  const maxSlope=Math.max(0,...profile.topRows.slice(1).map((y,i)=>Math.abs(y-profile.topRows[i])/(profile.columns[i+1]-profile.columns[i])));
  const sourceXBound=width*normalizedCellBound,sourceYBound=height*normalizedCellBound;
  return{normalizedCellBound,sourceXBound,sourceYBound,maxSlope,inward:sourceYBound+maxSlope*sourceXBound};
}
/** Verify the precondition exactly for EVERY actual UV, including arithmetic before f32. */
export function waistCopyStorageViolations(vertices: readonly (readonly [number,number])[], uvs: readonly number[], width: number, height: number): number[] {
  const pts=exactVertices.get(vertices)??vertices.map(([x,y])=>point(x,y)),outside:number[]=[];
  for(let i=0;i<pts.length;i++)for(const k of[0,1]){
    const uv=uvs[2*i+k],size=k===0?width:height;
    if(!Number.isFinite(uv)||uv<0||uv>1){outside.push(i);break;}
    const delta=sub(mul(binary(f32(uv)),q(BigInt(size))),pts[i][k]);
    const abs=q(delta[0]<0n?-delta[0]:delta[0],delta[1]);
    if(sub(abs,q(BigInt(size),1n<<23n))[0]>0n){outside.push(i);break;}
  }
  return outside;
}

/** Only lower polygons are subdivided. Interface points are propagated below A. */
function copyArrangement(old: LatticeMesh, anchor: number, points: readonly P[]): Arrangement {
  const upper: P[][] = [], blend: P[][] = [], lower: P[][] = [];
  const floor = points.reduce((a,p) => sub(p[1],a)[0] < 0n ? p[1] : a, points[0][1]);
  const horizontal: Line = [q(0n),q(1n),mul(q(-1n),floor)];
  for (const poly of polygons(old.vertices,old.triangles)) {
    const ys = poly.map(p => number(p[1]));
    if (Math.max(...ys) <= anchor) { upper.push(poly); continue; }
    if (Math.min(...ys) < anchor) fail('RIG_WAIST_COPY_SOURCE', 'stored upper boundary', `triangle ${JSON.stringify(poly.map(p=>p.map(number)))} crosses existing row ${anchor}; no upper field refinement is allowed`);
    for (const part of split([poly],horizontal)) {
      if (part.every(p => sub(p[1],floor)[0] >= 0n)) lower.push(part); else blend.push(part);
    }
  }
  let slabs = lower;
  for (const p of points) slabs = split(slabs,[q(1n),q(0n),mul(q(-1n),p[0])]);
  const below = slabs.flatMap(poly => {
    const x = div(poly.reduce((sum,p)=>add(sum,p[0]),q(0n)),q(BigInt(poly.length)));
    return split([poly],copyLine(x,points));
  });
  const interfacePoints = new Map<string,P>();
  for (const poly of below) for (const p of poly) if (sub(p[1],floor)[0] === 0n) interfacePoints.set(key(p),p);
  const stitched = blend.map(poly => poly.flatMap((p,i) => {
    const next=poly[(i+1)%poly.length];
    if (sub(p[1],floor)[0] !== 0n || sub(next[1],floor)[0] !== 0n) return [p];
    const direction=sub(next[0],p[0])[0];
    const inside=[...interfacePoints.values()].filter(v=>sub(v[0],p[0])[0]*direction>0n && sub(next[0],v[0])[0]*direction>0n);
    inside.sort((a,b)=>sub(a[0],b[0])[0]*direction<0n?-1:sub(a[0],b[0])[0]*direction>0n?1:0);
    return [p,...inside];
  }));
  return arrangement([...upper,...stitched,...below]);
}

/** Transfer only the supplied top to an existing waist frame, preserving original moments. */
export function sharedWaistCopy(old: MeshAttachment, topArt: PivotArt, bottomArt: PivotArt, bones: readonly RigBone[], request: WaistPivotRequest): WaistCopyResult {
  const world=storedWorld(bones),W=world.get(request.bone),oldLm=suppliedWaistLayout(old),profile=waistPivotProfile(topArt,bottomArt,request.topOrigin,request.bottomOrigin),originalPoints=copyPoints(profile,request.topOrigin),storage=waistCopyStorage(profile,old.width,old.height);
  const points:P[]=originalPoints.map(p=>[p[0],sub(p[1],binary(storage.inward))]);
  if (W===undefined || old.weights.some(ws=>ws.some(w=>w.bone===request.bone))) fail('RIG_WAIST_COPY_FRAME','shared waist copy',`existing frame "${request.bone}" is required and original top must not already use it`);
  const authored=computeExactFrameTransforms(bones);
  for(const name of[request.upper,request.lower,request.bone]){const f=authored.get(name);if(!f||f.a!==1||f.b!==0||f.c!==0||f.d!==1)fail('RIG_WAIST_COPY_FRAME','shared waist copy',`requires original authored unit rest frame "${name}", found ${JSON.stringify(f)}`);}
  const first=Math.min(...profile.topRows)-request.topOrigin[1],rows=oldLm.vertices.map(p=>p[1]).filter(y=>y<first);
  if (!rows.length) fail('RIG_WAIST_COPY_SOURCE','shared waist copy',`no existing source row strictly above copy edge ${first+request.topOrigin[1]}`);
  const anchor=Math.max(...rows),a=copyArrangement(oldLm,anchor,points),layout={...oldLm,vertices:a.vertices,triangles:a.triangles,hull:a.hull};
  if(Math.min(...points.map(p=>number(p[1])))<=anchor)fail('RIG_WAIST_COPY_SOURCE','copy storage support',`derived inward boundary no longer lies above existing upper anchor ${anchor}`);
  const oldIds=new Map(oldLm.vertices.map((p,i)=>[key(point(...p)),i])),oldToNew=oldLm.vertices.map(()=>-1),source:Correspondence[]=[],before=old.weights.map(ws=>nativePoint(ws,world)),uvs:number[]=[],weights:WeightEntry[][]=[],positions=layout.vertices;
  const oldPoints = geometryPoints(oldLm.vertices);
  let maxRestResidual=0,maxUvStorageResidual=0;
  for (let i=0;i<a.exact.length;i++) {
    const p=a.exact[i],original=oldIds.get(key(p)),hit=original===undefined?locate(p,oldPoints,oldLm.triangles):{indices:[original],barycentric:[1]};
    if (hit===null) fail('RIG_WAIST_COPY_SOURCE','shared waist copy',`derived point ${JSON.stringify(p.map(number))} is outside original triangles`);
    source.push(hit);if(original!==undefined)oldToNew[original]=i;
    const target:[number,number]=[interpolate(hit,before.map(p=>p[0])),interpolate(hit,before.map(p=>p[1]))];
    const x=number(p[0]),y=number(p[1]),edge=copyHeight(x,points),l=copyLine(p[0],points);
    const t=y<=anchor?0:at(l,p)[0]>=0n?1:(y-anchor)/(edge-anchor),s=t*t*(3-2*t),moments=waistMoments(old,hit);
    const local=toBoneLocal(W,...target);
    const bound=original!==undefined&&y<=anchor?old.weights[original].map(w=>({...w})):s===0?moments:[...moments.map(w=>({...w,weight:w.weight*(1-s)})).filter(w=>w.weight>0),{bone:request.bone,x:pyRound(local[0],6),y:pyRound(local[1],6),weight:s}];
    weights.push(bound);
    for(const axis of[0,1]){const uv=original===undefined?interpolate(hit,old.weights.map((_,v)=>old.uvs[2*v+axis])):old.uvs[2*original+axis];uvs.push(uv);maxUvStorageResidual=Math.max(maxUvStorageResidual,Math.abs(Math.fround(uv)-uv));}
    const actual=nativePoint(bound,world);maxRestResidual=Math.max(maxRestResidual,Math.abs(actual[0]-target[0]),Math.abs(actual[1]-target[1]));
  }
  if(oldToNew.some(i=>i<0))fail('RIG_WAIST_COPY_SOURCE','shared waist copy','an original support vertex was lost');
  const storageOutside=waistCopyStorageViolations(positions,uvs,old.width,old.height);
  if(storageOutside.length)fail('RIG_WAIST_COPY_COVERAGE','copy storage contract',`source UV vertex(s) ${storageOutside.join(',')} exceed the core float32 rounding-cell bound`);
  const mesh:MeshAttachment={...old,uvs,weights,triangles:a.triangles,hull:a.hull},proof=waistCopyCoverage(positions,a.triangles,weights.map(ws=>ws.length===1&&ws[0].bone===request.bone&&ws[0].weight===1),profile,request.topOrigin);
  if(proof.mixedTriangles.length)fail('RIG_WAIST_COPY_COVERAGE','shared waist copy',`non-W triangle(s) ${proof.mixedTriangles.join(',')} overlap copy support below source C`);
  const upperTriangles:number[][]=[];
  for(let t=0;t<old.triangles.length;t+=3){const ids=old.triangles.slice(t,t+3);if(ids.every(i=>oldLm.vertices[i][1]<=anchor))upperTriangles.push(ids);}
  const actualTriangles=new Set(Array.from({length:a.triangles.length/3},(_,t)=>a.triangles.slice(3*t,3*t+3).sort((x,y)=>x-y).join(',')));
  for(const ids of upperTriangles)if(!actualTriangles.has(ids.map(i=>oldToNew[i]).sort((x,y)=>x-y).join(',')))fail('RIG_WAIST_COPY_SOURCE','upper field',`original triangle [${ids.join(',')}] was changed above row ${anchor}`);
  for(let i=0;i<old.weights.length;i++)if(oldLm.vertices[i][1]<=anchor){const n=oldToNew[i];if(JSON.stringify(old.weights[i])!==JSON.stringify(weights[n])||old.uvs[2*i]!==uvs[2*n]||old.uvs[2*i+1]!==uvs[2*n+1])fail('RIG_WAIST_COPY_SOURCE','upper field',`original vertex ${i} binding or UV changed above row ${anchor}`);}
  const mapping={old,current:mesh,source,positions,maxRestResidual,maxUvStorageResidual},result={mesh,layout,mapping,profile,anchor:anchor+request.topOrigin[1],oldToNew,upperTriangles,storage};
  mappings.set(mesh,mapping);copies.set(mesh,result);return result;
}
