/** Source-space waist subdivision. Exact predicates identify shared edges; emitted bindings keep OFFSET6/f32. */
export { type Correspondence, refineWaistMesh, waistCorrespondence } from './waistmesh-geometry.ts';
export { type StoredWaistAtlas, storedWaistHem } from './waistmesh-stored.ts';
export {
  nativePoint, preserveWaistRest, storedWorld, waistBottomLayoutOf, waistBottomMesh,
  type WaistMapping, waistMappingOf, waistMoments,
} from './waistmesh-binding.ts';
export { remapWaistDeforms } from './waistmesh-deform.ts';
export { type WaistPivotProfile, type WaistPivotRequest, waistPivotProfile } from './waistmesh-profile.ts';
export { pivotWaistMesh, waistPivotConstraint, waistPivotOf, type WaistPivotResult } from './waistmesh-pivot.ts';
export {
  nativeWaistCopyCoverage, sharedWaistCopy, suppliedWaistLayout, waistCopyCoverage, waistCopyOf,
  type WaistCopyResult, waistCopyStorage, type WaistCopyStorage, waistCopyStorageViolations,
} from './waistmesh-copy.ts';
