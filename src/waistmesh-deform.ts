import type { WaistMapping } from './waistmesh-binding.ts';
import { fail } from './waistmesh-geometry.ts';

/** Targeted numeric deformation only. Sparse/odd runs are expanded against OLD per-influence indexing. */
export function remapWaistDeforms(motion: { animations: Record<string, unknown> }, targets: ReadonlyMap<string, WaistMapping>, regionTargets: ReadonlySet<string> = new Set(), beforeRebind: ReadonlyMap<string, string> = new Map()): void {
  const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const remapped = new Map<string, unknown>();
  for (const [animation, value] of Object.entries(motion.animations)) {
    if (!record(value) || !Array.isArray(value.deform)) continue;
    if (!value.deform.some((t) => record(t) && (targets.has(`${String(t.skin ?? 'default')}/${String(t.slot)}/${String(t.attachment)}`) || regionTargets.has(`${String(t.skin ?? 'default')}/${String(t.slot)}/${String(t.attachment)}`)))) continue;
    const tracks: unknown[] = value.deform.map((t) => record(t) && targets.has(`${String(t.skin ?? 'default')}/${String(t.slot)}/${String(t.attachment)}`) && Array.isArray(t.keys) ? { ...t, keys: t.keys.map((k) => record(k) ? { ...k } : k) } : t);
    for (const track of tracks) {
      if (!record(track)) continue;
      const name = `${String(track.skin ?? 'default')}/${String(track.slot)}/${String(track.attachment)}`, map = targets.get(name);
      if (regionTargets.has(name)) fail('RIG_WAIST_DEFORM_REGION', `animation "${animation}" deform ${name}`, 'the authored bottomwear was a rigid region without a deform array; conversion cannot reinterpret an authored mesh timeline');
      if (map === undefined || !Array.isArray(track.keys)) continue;
      for (const key of track.keys) {
        if (!record(key)) continue;
        const object = `animation "${animation}" deform ${name} t=${String(key.t)}`;
        if (key.transform !== undefined) fail('RIG_WAIST_DEFORM_MODEL', object, 'whole-attachment transform on a subdivided waist mesh is not proven equivalent to the old evaluated field; supply a representable numeric old-topology run');
        if (key.vertices === undefined || key.vertices === null) continue;
        if (!Array.isArray(key.vertices)) fail('RIG_WAIST_DEFORM_RUN', object, 'requires a finite numeric old-topology run');
        const old = map.old.weights, offsets = [0];
        for (const v of old) offsets.push(offsets[offsets.length - 1] + 2 * v.length);
        if (key.offset !== undefined && key.fromVertex !== undefined) fail('RIG_WAIST_DEFORM_RUN', object, 'offset and fromVertex cannot coexist');
        const start = key.fromVertex === undefined ? key.offset ?? 0 : typeof key.fromVertex === 'number' ? offsets[key.fromVertex] : undefined;
        if (typeof start !== 'number' || !Number.isInteger(start) || start < 0 || start + key.vertices.length > offsets[offsets.length - 1] || key.vertices.length === 0) fail('RIG_WAIST_DEFORM_RUN', object, `old deform length is ${offsets[offsets.length - 1]}; sparse run start ${String(start)}, length ${key.vertices.length} does not fit`);
        const run = new Array<number>(offsets[offsets.length - 1]).fill(0);
        for (let i = 0; i < key.vertices.length; i++) {
          const value: unknown = Object.hasOwn(key.vertices, i) ? key.vertices[i] : undefined;
          if (typeof value !== 'number' || !Number.isFinite(Math.fround(value))) fail('RIG_WAIST_DEFORM_RUN', object, `vertices[${i}] is ${String(value)}; requires an own number finite in float32`);
          run[start + i] = Math.fround(value);
        }
        if (run.some((n) => n !== 0) && beforeRebind.has(name) && JSON.stringify(map.current.weights) !== beforeRebind.get(name)) fail('RIG_WAIST_DEFORM_REBIND', object, 'stops/turn changed the waist binding frames; old numeric local offsets have no proved rebind correspondence');
        const result: number[] = [];
        for (const [vi, source] of map.source.entries()) {
          const moments = new Map<string, [number, number]>();
          source.indices.forEach((oi, k) => old[oi].forEach((w, j) => {
            const n = source.barycentric[k] * Math.fround(w.weight), d = moments.get(w.bone) ?? [0, 0];
            d[0] += n * run[offsets[oi] + 2*j]; d[1] += n * run[offsets[oi] + 2*j + 1]; moments.set(w.bone, d);
          }));
          const bindings = map.current.weights[vi];
          for (const [bone, d] of moments) if (!bindings.some((w) => w.bone === bone) && (d[0] !== 0 || d[1] !== 0)) fail('RIG_WAIST_DEFORM_SUPPORT', object, `new vertex ${vi} has no "${bone}" influence but its old barycentric deform moment is [${d.join(', ')}]; arbitrary bone motion cannot carry that moment through another bone`);
          for (const w of bindings) {
            const d = moments.get(w.bone) ?? [0, 0], weight = Math.fround(w.weight);
            const x = d[0] / weight, y = d[1] / weight;
            if (!Number.isFinite(Math.fround(x)) || !Number.isFinite(Math.fround(y))) fail('RIG_WAIST_DEFORM_RUN', object, `new vertex ${vi} bone "${w.bone}" has offset [${x}, ${y}]; requires offsets finite in float32`);
            result.push(x, y);
          }
        }
        delete key.offset; delete key.fromVertex; key.vertices = result;
      }
    }
    remapped.set(animation, { ...value, deform: tracks });
  }
  for (const [animation, value] of remapped) motion.animations[animation] = value;
}
