import { isRecord, round6, rigTurnTwin, numberArray, type StepBinding } from './check-motion.ts';
import type { CheckRowLabels } from './checkrow.ts';
import type { AttachmentPose, AttachmentRest, Candidate } from '@rig-c/core/render-shared';
import { failLine, PartsError } from './errors.ts';
import type { GeometryPose, MeshRest, StretchAt } from './instruments.ts';
import type { RegionBandSite } from './localweights.ts';
import { edgeLength } from './length.ts';
import type { InputFileRecord } from './check.ts';
import type { StageBox } from './check-inputs.ts';
import type { OfficialRenderer } from './check-pixels.ts';

/**
 * `TEXTURE_STRETCH`'s ceiling on max(ratio, 1/ratio) (issue #31): the worse
 * example's figure (demo, 1.388) squared. The ceiling rule is "twice the worse
 * one's", and it is applied to the quantity whose zero means "nothing
 * happened", as it is for heat: for an edge ratio that is |ln r|, so twice
 * |ln 1.388| is ln(1.388²). Doubling the ratio itself (2.776) was rejected —
 * its zero is not at 1, and it would pass an edge drawn at 2.7 times its rest
 * length, the mutant the line exists to catch included.
 */
export const TEXTURE_STRETCH_CEILING = 1.926544;

export interface IdleGeometry {
  meshes: MeshRest[];
  frames: GeometryPose[];
  /** The rest, carried as read for {@link boneTrackOf}, which checks what it uses: the viewport, the setup pose's and each frame's `bones`, each frame's `time`. */
  viewport: Record<string, unknown> | null;
  setupBones: unknown;
  frameBones: unknown[];
  times: unknown[];
}

export function stretchAtText(s: { triangle: number; vertices: readonly number[]; edge: readonly number[]; frame: number }): string {
  return `triangle ${s.triangle} (vertices ${s.vertices.join(' ')}), edge ${s.edge.join('-')}, idle frame ${s.frame}`;
}

/** Config provenance is optional for standalone check and older generated rigs. */
export interface WeightStepContext {
  config?: InputFileRecord;
  stage?: StageBox;
  rigDir?: string;
}

export const RIG_RUN_STAMP_FILE = 'run.json';
export const RIG_RUN_STAMP_SPEC = 'rig-run/1';
export const CONTOUR_GRID_TOLERANCE = 1e-2;

export function bandSiteLabel(site: RegionBandSite): string {
  if (site === 'band') return 'inside the band';
  if (site === 'cutoff') return 'at its cutoff';
  return site === 'region' ? 'inside the region' : 'outside the band';
}

export function bandTargetShare(part: string, targetBone: string, bindings: readonly StepBinding[]): number {
  const twin = rigTurnTwin(part, targetBone);
  const stopped = `${targetBone}_d`;
  let share = 0;
  for (const b of bindings) {
    if (b.bone === targetBone || b.bone === twin || b.bone === stopped) share += b.weight;
  }
  return round6(share);
}

export const SLIDER_STRETCH_RULE = 'CHECK_SLIDER_STRETCH';
const SLIDER_STRETCH_SAMPLES = 13;

export interface SliderStretchBinding {
  slider: string;
  clip: string;
  bone?: unknown;
  from?: unknown;
  max?: unknown;
}

export type SliderStretchProvider = (candidate: Candidate, binding: SliderStretchBinding, dial: number) => {
  attachments: readonly AttachmentPose[];
  time: number;
};

export interface SliderStretchPeak {
  severity: number;
  gate: number;
  dial_value: number;
  sample: number;
  clip_frame: number | null;
  clip_time_s: number;
  slot: string;
  attachment: string;
  triangle: number;
  vertices: StretchAt['vertices'];
  edge: StretchAt['edge'];
  area_share: number;
  on_hull: boolean;
}

export interface SliderStretchPassingDial {
  lower: number | null;
  upper: number | null;
}

export interface SliderStretchRow {
  slider: string;
  clip: string;
  status: 'PASS' | 'FAIL' | 'SKIP';
  range: [number, number] | null;
  sample_count: number;
  last_passing_dial?: SliderStretchPassingDial;
  peak?: SliderStretchPeak;
  reason?: string;
}

export interface SliderStretchBlock {
  fps: number;
  limit: number;
  rows: Array<SliderStretchRow & CheckRowLabels>;
}

/** Read authored endpoints before the compiler fills in defaults. */
export function sliderStretchBindings(rig: Record<string, unknown>): SliderStretchBinding[] {
  const bindings: SliderStretchBinding[] = [];
  if (!Array.isArray(rig.constraints)) return bindings;
  for (const c of rig.constraints) {
    if (!isRecord(c) || c.type !== 'slider' || typeof c.name !== 'string' || typeof c.animation !== 'string') continue;
    bindings.push({ slider: c.name, clip: c.animation,
      ...(Object.hasOwn(c, 'bone') ? { bone: c.bone } : {}),
      ...(Object.hasOwn(c, 'from') ? { from: c.from } : {}),
      ...(Object.hasOwn(c, 'max') ? { max: c.max } : {}) });
  }
  return bindings;
}

function sliderStretchObject(binding: Pick<SliderStretchBinding, 'slider' | 'clip'>): string {
  return `slider-applied clip ${JSON.stringify(binding.clip)} via dial ${JSON.stringify(binding.slider)}`;
}

export function sliderStretchRefusal(api: OfficialRenderer, err: unknown): string {
  if (err instanceof PartsError) {
    const [first] = err.problems;
    return err.problems.length === 1 && first?.code === SLIDER_STRETCH_RULE ? first.detail : err.message;
  }
  if (err instanceof api.CandidateAtlasError || err instanceof api.CandidatePairError || err instanceof api.CoreInputError ||
    err instanceof api.PoserChoiceError || err instanceof api.SlotSubsetError || err instanceof api.SpineRuntimeError) return err.message;
  throw err;
}

export function sliderSampleLabel(sample: number, dial: number): string {
  return `sample ${sample}, dial ${dial}`;
}

export function finiteSliderNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function sliderDialGrid([from, max]: [number, number]): number[] {
  const span = max - from;
  return Array.from({ length: SLIDER_STRETCH_SAMPLES }, (_, i) => {
    const last = SLIDER_STRETCH_SAMPLES - 1;
    if (i === 0) return from;
    if (i === last) return max;
    const t = i / last;
    return Number.isFinite(span) ? from + span * t : from * (1 - t) + max * t;
  });
}

export type SliderPose = ReturnType<SliderStretchProvider> & { sample: number; dial: number };

export function sliderMeshGeometry(mesh: AttachmentRest, pose: AttachmentPose): string | undefined {
  const { vertices, triangles } = mesh;
  if (!numberArray(vertices) || vertices.length % 2 !== 0 || vertices.length !== pose.vertices.length ||
    !numberArray(triangles) || triangles.length % 3 !== 0 || !triangles.every(i => Number.isInteger(i) && i >= 0 && 2 * i < vertices.length)) {
    return 'requires finite setup vertices matching the posed vertex count and triangle triplets indexing those vertices';
  }
  // Finite vertices can still yield an overflowing length. The shared extrema
  // alone cannot detect a NaN ratio between finite readings of other edges.
  for (let i = 0; i < triangles.length; i += 3) {
    const triangle = triangles.slice(i, i + 3);
    for (let edge = 0; edge < 3; edge++) {
      const a = triangle[edge], b = triangle[(edge + 1) % 3];
      if ([vertices, pose.vertices].some(v => !Number.isFinite(edgeLength(v[2 * a] - v[2 * b], v[2 * a + 1] - v[2 * b + 1])))) {
        return `triangle ${i / 3} edge ${a}-${b} has a non-finite setup or posed length`;
      }
    }
  }
}

export interface SliderMeshFacts {
  triangle: (index: number) => { area_share: number; on_hull: boolean };
}

export function sliderMeshFacts(mesh: MeshRest): SliderMeshFacts | null {
  const { vertices: v, triangles: t } = mesh;
  const twiceAreas: number[] = [];
  const edgeUses = new Map<string, number>();
  const edgeKey = (p: number, q: number) => `${Math.min(p, q)},${Math.max(p, q)}`;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i], b = t[i + 1], c = t[i + 2];
    const twice = Math.abs((v[2 * b] - v[2 * a]) * (v[2 * c + 1] - v[2 * a + 1]) - (v[2 * b + 1] - v[2 * a + 1]) * (v[2 * c] - v[2 * a]));
    if (!Number.isFinite(twice)) return null;
    twiceAreas.push(twice);
    for (const key of new Set([edgeKey(a, b), edgeKey(b, c), edgeKey(c, a)])) {
      edgeUses.set(key, (edgeUses.get(key) ?? 0) + 1);
    }
  }
  const totalTwiceArea = twiceAreas.reduce((sum, area) => sum + area, 0);
  if (!Number.isFinite(totalTwiceArea) || totalTwiceArea <= 0) return null;
  return {
    triangle: index => {
      const i = 3 * index;
      const a = t[i], b = t[i + 1], c = t[i + 2];
      return {
        area_share: round6(twiceAreas[index] / totalTwiceArea),
        on_hull: [edgeKey(a, b), edgeKey(b, c), edgeKey(c, a)].some(key => edgeUses.get(key) === 1),
      };
    },
  };
}

export function sliderLastPassingDial(dials: readonly number[], passes: (sample: number) => boolean): SliderStretchPassingDial {
  const mid = (dials.length - 1) / 2;
  if (!passes(mid)) return { lower: null, upper: null };
  const norm = (d: number) => d === 0 ? 0 : d;
  let lower = norm(dials[mid]);
  for (let i = mid - 1; i >= 0 && passes(i); i--) lower = norm(dials[i]);
  let upper = norm(dials[mid]);
  for (let i = mid + 1; i < dials.length && passes(i); i++) upper = norm(dials[i]);
  return { lower, upper };
}

function sliderPassingText(value: number | null, bound: number | undefined): string {
  if (value === null) return 'none (midpoint fails)';
  return value === bound ? `${value} (range end)` : String(value);
}

export function sliderStretchLine(row: SliderStretchRow, advisory = false): string {
  const object = sliderStretchObject(row);
  const { last_passing_dial: reach, peak, range, reason, sample_count: samples } = row;
  const coverage = samples === SLIDER_STRETCH_SAMPLES ? String(samples) : `${samples} of ${SLIDER_STRETCH_SAMPLES}`;
  const grid = range === null || row.status === 'SKIP' ? '' : `${coverage} dial samples in [${range.join(', ')}]`;
  const reachClause = reach === undefined ? '' :
    `, last passing dial lower ${sliderPassingText(reach.lower, range?.[0])}, upper ${sliderPassingText(reach.upper, range?.[1])}`;
  const reading = peak === undefined ? grid :
    `peak ${peak.severity.toFixed(6)}x (gate ${peak.gate.toFixed(3)}x, limit ${TEXTURE_STRETCH_CEILING}x), ${grid}, ` +
    `dial ${peak.dial_value}, sample ${peak.sample}, clip frame ${peak.clip_frame ?? 'off-grid'} at ${peak.clip_time_s.toFixed(6)} s, ` +
    `mesh ${JSON.stringify(peak.slot)} attachment ${JSON.stringify(peak.attachment)}, triangle ${peak.triangle} (vertices ${peak.vertices.join(' ')}), ` +
    `edge ${peak.edge.join('-')}, area share ${peak.area_share.toFixed(6)}, ${peak.on_hull ? 'hull' : 'interior'}${reachClause}`;
  const detail = [reading, reason].filter(Boolean).join('; ');
  if (row.status === 'FAIL' && !advisory) return failLine({ code: SLIDER_STRETCH_RULE, object, detail });
  const level = row.status === 'FAIL' ? 'WARN' : row.status;
  return `  ${level}  ${SLIDER_STRETCH_RULE}: ${object} — ${detail}`;
}
