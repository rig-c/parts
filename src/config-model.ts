/** Configuration declarations and their shared projections. */

export {
  type Lora,
  type Sampler,
  type Control,
  type Generation,
  type ArmSplitTag,
  ARM_SPLIT_TAGS,
  type ArmSplit,
  type SeeThrough,
} from './config-model-image.ts';

export {
  type Run,
  type PlanEntry,
  CROP_EDGES,
  type CropEdge,
  type Extend,
  type PatchAlpha,
  PATCH_ALPHAS,
  type PatchDraw,
  type Patch,
  type CutUnderPlate,
  type CutUnder,
  type Cut,
  type AlternateSetConfig,
  type Assemble,
  type LimbSegment,
  type LimbSplit,
  type Limb,
  type LimbFront,
  type LimbLayoutTarget,
  type LimbLayout,
  type WaistDeclaration,
} from './config-model-assembly.ts';

export {
  type Point,
  type RegionSpec,
  regionBone,
  type SingleBone,
  type ChainBones,
  type BoneEntry,
  type Segment,
  ROOT_BONE,
} from './config-model-skeleton.ts';

export {
  type MeshSpec,
  type FixedAbove,
  type InfluenceMeshSpec,
  type WeightRule,
  WEIGHT_RULES,
  type LatticeMeshSpec,
  type ContourMeshSpec,
  type RibsSpec,
  type AutoMeshSpec,
} from './config-model-mesh.ts';

export {
  type ExplicitMeshIslandSpec,
  type ExplicitMeshSpec,
  explicitWeightRows,
  explicitSlotBones,
} from './config-model-explicit.ts';

export {
  type ContourSpec,
  DEFAULT_BUST_ALPHA,
  DEFAULT_BUST_CLEARANCE,
  DEFAULT_BUST_SPACING,
  DEFAULT_BUST_BONE_R,
  DEFAULT_BUST_BONE_L,
  type ContourBustSpec,
  deriveBustRegions,
  contourRegionsOf,
  type ContourRegionSpec,
} from './config-model-contour.ts';

export {
  type AutoSpec,
  type StimulusSpec,
  type AutoMotionSpec,
  type AutoResidualSpec,
  type AutoSelectionSpec,
  type ArtFitBoundsSpec,
  type AutoRegionSpec,
  type AutoWeightRegionSpec,
  type AutoDensityRegionSpec,
  weightsABone,
} from './config-model-auto.ts';

export {
  type SingleTrack,
  type ChainTrack,
  type Track,
  type BlinkStill,
  type Blink,
  type Motion,
  ANIMATIONS_FROM_SPEC,
  type AnimationsFrom,
  type ConfigConstraint,
  type ConfigStop,
  SINGLE_PROPS,
  type SingleProp,
} from './config-model-motion.ts';
