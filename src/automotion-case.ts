import type { AcceptedOperation, AlphaMask, ArtFitBounds, MotionAmplitude } from '@rig-c/core/mesh';
import type { AutoMotionSpec } from './config.ts';
import type { Problem } from './errors.ts';
import type { AutoMeshReport, MeshAttachment } from './rig.ts';

/** Everything the rig stage needs to run one automatic part's motion gate, built by `buildRig` beside the part's attachment. */
export interface AutoMotionCase {
  part: string;
  /** `config.meshes.<part>.auto`, the object every refusal names. */
  object: string;
  /** The author's bounds; absent only on a spec built in code past the loader, which the stage refuses by name. */
  motion: AutoMotionSpec | undefined;
  /** The unreduced source as the rig writes a mesh: the reference's attachment. */
  reference: MeshAttachment;
  /** The padded part image's alpha, the art both builds are measured against. */
  mask: AlphaMask;
  /** What the source and the result were each held to by `reduceMesh`: the reference's and the candidate's art fit here. */
  sourceBounds: ArtFitBounds;
  artFit: ArtFitBounds;
  minArtSamples: number;
  /** Each declared region as rig-c held density on it, part-local px, with its art sample floor. */
  regions: Array<{ name: string; polygon: Array<[number, number]>; minArtSamples: number }>;
  /** The bones the reference's weights bind, sorted. */
  boundBones: string[];
  /** The chains the mesh's segments name, in their order: what a declared stimulus may bend (issue #196). */
  segmentChains: string[];
  /** The author's `auto.stimulus`, each chain's links resolved, as a list; null when none was declared. */
  stimulus: StimulusPose[] | null;
  /**
   * The motion amplitude the reduction was handed (`src/autoamplitude.ts`), handed to the comparison too (rig-c
   * 2.29.0, rigc#1291), or null when its derivation stopped — then the comparison's input carries no such key.
   */
  amplitude: MotionAmplitude | null;
  /** What the acceptance loop replays when the full result fails the gate (`src/autoreplay.ts`). */
  search: AutoSearch;
}

/** One replayed step as the rig would write it: its attachment and its row, and the candidates its replay tried. */
export interface ReplayCandidate {
  attachment: MeshAttachment;
  row: AutoMeshReport;
  candidatesTried: number;
}

/** The full run's accepted operations and a replay to any of them (`stopAfterAccepted`, rig-c 2.24.0; counted in operations from 2.25.0), each held to the full result's acceptance. */
export interface AutoSearch {
  /** The full run's `changes.acceptedAt`, one entry per accepted operation: N = its length. */
  acceptedAt: AcceptedOperation[];
  /** The refinement's insertions, the first I accepted operations (`refinementSteps`, found by `kind`). */
  inserted: number;
  /** The step replayed and accepted on geometry, or the problem that refuses it. Pure. */
  replay: (step: number) => ReplayCandidate | Problem;
}

/** One declared bend (issue #196): the chain, its links root first, and the degrees each link turns, both signs measured. */
export interface StimulusPose {
  chain: string;
  degrees: number;
  links: string[];
}
