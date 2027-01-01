import { MeshReductionError, type MeshQualityReport, type MotionBounds, type MotionSchedule } from '@rig-c/core/mesh';
import { compareMeshesInMotion, comparePreparedMotion, prepareMotionReference, type MotionComparisonInput, type MotionReferenceInput, type PreparedMotionReference } from '@rig-c/core/meshcompare';
import type { AutoMotionSpec } from './config.ts';
import type { Problem } from './errors.ts';
import type { AutoMotionCase } from './automotion-case.ts';
import { idleSchedule } from './automotion-schedule.ts';

/** The reference's and the candidate's ids in the comparison's report. */
export const REFERENCE_ID = 'source';
export const CANDIDATE_ID = 'reduced';
/** The comparison's whole input for one part: the two documents, the art, the author's bounds and {@link idleSchedule}. */
export function motionInput(c: AutoMotionCase, motion: AutoMotionSpec, reference: string, candidate: string, schedule: MotionSchedule = idleSchedule()): MotionComparisonInput {
  const bounds: MotionBounds = {
    maxLocalDeformation: motion.maxLocalDeformation,
    ...(motion.maxStretch === undefined ? {} : { maxStretch: motion.maxStretch }),
    ...(motion.minStretch === undefined ? {} : { minStretch: motion.minStretch }),
  };
  return {
    reference: { id: REFERENCE_ID, model: reference },
    candidates: [{ id: CANDIDATE_ID, model: candidate }],
    attachments: [
      {
        attachment: { skin: null, slot: c.part, attachment: c.part },
        art: { mask: c.mask, threshold: 1, frame: { space: 'part-local-drawing-px-y-down', width: c.mask.width, height: c.mask.height, pageScale: 1, conversion: 'texels = px * pageScale' } },
        finalThreshold: 1,
        minArtSamples: c.minArtSamples,
        regions: c.regions.map((r) => ({ name: r.name, polygon: r.polygon.map(([x, y]) => [x, y] as [number, number]), minArtSamples: r.minArtSamples })),
      },
    ],
    referenceArtFit: c.sourceBounds,
    candidateArtFit: c.artFit,
    schedule,
    bounds,
    motionRequired: true,
    perFrame: false,
    // rig-c 2.29.0: read by the setup measurement of each build only — MQ_DEFORM_LOAD measured there, no verdict moved.
    ...(c.amplitude === null ? {} : { motionAmplitude: c.amplitude }),
  };
}

/** One comparison: rig-c's report, or its refusal of the input carried by code. */
export function runComparison(object: string, input: MotionComparisonInput): MeshQualityReport | Problem {
  try {
    return compareMeshesInMotion(input);
  } catch (err) {
    if (!(err instanceof MeshReductionError)) throw err;
    return { code: 'AUTO_MESH_MOTION_INPUT', object, detail: `rig-c's compareMeshesInMotion refused the comparison's input (${err.code}): ${err.message}; nothing is built in the part's place` };
  }
}

/** Bind the exact reference-side input for the sequential replay candidates. */
export function prepareComparison(object: string, input: MotionReferenceInput): PreparedMotionReference | Problem {
  try {
    return prepareMotionReference(input);
  } catch (err) {
    if (!(err instanceof MeshReductionError)) throw err;
    return { code: 'AUTO_MESH_MOTION_INPUT', object, detail: `rig-c's compareMeshesInMotion refused the comparison's input (${err.code}): ${err.message}; nothing is built in the part's place` };
  }
}

/** Compare a fresh gated candidate under the prepared reference and its bound schedule/art/options. */
export function runPreparedComparison(object: string, handle: PreparedMotionReference, input: MotionComparisonInput): MeshQualityReport | Problem {
  try {
    return comparePreparedMotion(handle, input);
  } catch (err) {
    if (!(err instanceof MeshReductionError)) throw err;
    return { code: 'AUTO_MESH_MOTION_INPUT', object, detail: `rig-c's compareMeshesInMotion refused the comparison's input (${err.code}): ${err.message}; nothing is built in the part's place` };
  }
}
