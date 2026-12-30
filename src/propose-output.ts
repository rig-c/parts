import type { BoneEntry, ConfigConstraint, Limb, MeshSpec } from './config-model.ts';
import { PartsError } from './errors.ts';
import type { MotionSeamDeclaration } from './motionseams.ts';
import type { TurnSpec } from './turn.ts';

// ---------------------------------------------------------------------------
// the output shape — config-shaped, key order as the reference writes it
// ---------------------------------------------------------------------------

export interface ProposedSingleTrack {
  bone: string;
  prop: 'rotate' | 'translatey' | 'scalex';
  amp: number;
  period: number;
  phase: number;
  base?: number;
}

export interface ProposedChainTrack {
  chain: string;
  amps: number[];
  period: number;
  phase: number;
  lag: number;
}

/** `brows` and `brow_drop` are absent together when no eyebrow part exists: rigc refuses a group with no members. */
export interface ProposedBlink {
  t: number;
  eyes: string[];
  brows?: string[];
  squash: number;
  brow_drop?: number;
  still?: Record<string, { row: number; bone: string }>;
}

export interface Proposal {
  bones: BoneEntry[];
  meshes: Record<string, MeshSpec>;
  regions: Record<string, string>;
  /** Only under `--keypoints`, where an arm or a leg is drafted from its joints (issue #349): absent otherwise, so a proposal without one is the one written before it. */
  limbs?: Record<string, Limb>;
  /** Source-bound torso/sleeve observations, written only when the structure resolves. */
  motion_seams?: MotionSeamDeclaration[];
  motion: {
    duration: number;
    tracks: Array<ProposedSingleTrack | ProposedChainTrack>;
    /** Absent when no part feeds the `eyes` group ({@link EYE_GROUP_TAGS}): a blink with nothing to blink is not written. */
    blink?: ProposedBlink;
  };
  /** Only with `propose --cloth` (issue #364, `src/cloth.ts`): the physics (and a skirt swing's transforms) of the trees it drafted; absent otherwise, so a proposal without it is the one written before it. */
  constraints?: ConfigConstraint[];
  /** Only with `propose --full`/`--head` (issue #251, {@link draftTurn}); absent otherwise, so a proposal without them is the one written before it. */
  turn?: TurnSpec & { pivot: number; depths: Record<string, number> };
  /** The `assemble.rig_scale` (`parts.json`'s `scale_rig_per_source`) its coordinates were drafted at (issue #354). */
  proposed_rig_scale: number;
  notes: string[];
}

/** Fixed key order, two-space indent, trailing newline: the same inputs write the same bytes. */
export function serializeProposal(p: Proposal): string {
  // JSON would silently substitute null for a non-finite measurement.
  const text = JSON.stringify(p, (key, value: unknown) => {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new PartsError([{ code: 'CONFIG_FIELD_TYPE', object: `proposal field "${key}"`, detail: `is ${value}. A finite number is required before writing proposal.json` }]);
    }
    return value;
  }, 2);
  return `${text}\n`;
}
