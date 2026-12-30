import { type PoseName } from '../../fixtures/poses.ts';
import { type ProposeFixturePart, type writeProposeFixture as originalWriteProposeFixture } from '../../fixtures/propose.ts';
import { type writeRigFixture as originalWriteRigFixture } from '../../fixtures/rig.ts';
import type { writeWrapperFixture as originalWriteWrapperFixture } from '../../fixtures/synthetic.ts';
import { type ValidationBuild } from '../../fixtures/validation_cache.ts';
import type { KeypointJson } from '../../selftest.ts';
import { type RigcSpawn } from '../../src/check.ts';
import { type BoneEntry } from '../../src/config.ts';
import { PartsError } from '../../src/errors.ts';
import { type RigJoints } from '../../src/keypoints.ts';
import {
  type BoneBasis, type Placement, type Proposal, type readPartSet as originalReadPartSet,
} from '../../src/propose.ts';
import type { buildRig as originalBuildRig } from '../../src/rig.ts';

type WindRiderDependencies = {
  ROOT: string;
  buildRig: typeof originalBuildRig;
  codes: (error: PartsError | null) => string;
  readPartSet: typeof originalReadPartSet;
  refusals: (run: () => unknown) => PartsError | null;
  sampleBuild: (variant: 'physics') => ValidationBuild | null;
  sampleScratchConfig: (file: string, destinationDir: string) => Record<string, unknown>;
  validationHole: (subject: string) => null;
};

type ProposeSuiteDependencies = WindRiderDependencies & {
  basisMismatch: (records: readonly BoneBasis[], want: Record<string, [string, string]>) => string[];
  boneAt: (bones: readonly BoneEntry[], name: string) => string;
  failLines: (out: string) => string[];
  jointNoteLines: (proposal: Proposal) => string[];
  placementRow: (placement: Placement | null) => string;
  poseJoints: (name: PoseName, edit?: (keypoints: KeypointJson) => void) => RigJoints;
  proposalConfig: (parts: readonly ProposeFixturePart[], proposal: Proposal) => Record<string, unknown>;
  readJsonAt: (path: string) => unknown;
  readJsonFile: (path: string) => Record<string, unknown> | null;
  runCli: (args: string[]) => { status: number; out: string };
  spawnRigc: RigcSpawn;
  suiteRigc: () => string;
  temp: (label: string) => string;
  writeProposeFixture: typeof originalWriteProposeFixture;
  writeRigFixture: typeof originalWriteRigFixture;
  writeWrapperFixture: typeof originalWriteWrapperFixture;
};

export type { ProposeSuiteDependencies, WindRiderDependencies };
