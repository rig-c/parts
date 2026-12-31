import { DIFF_DRAFTS_SPEC } from './diffdrafts.ts';
import { BUST_LANDMARKS_ACT_SCHEMA, BUST_LANDMARKS_COMMENT_ACT_SCHEMA, BUST_LANDMARKS_PROVENANCE_SPEC, BUST_LANDMARKS_PROVENANCE_SUFFIX } from './bustlandmarks.ts';
import { DEFAULT_PROJECT_RULE, DEFAULT_SEAM_RULE, HOLES_LISTED } from './assemble.ts';
import { ERROR_MAP_FILE } from './build.ts';
import { ACCEPTABLE_BARS, DEFAULT_PACK_SHAPE, DEFAULT_PAGE_EDGES, PACK_PAGE_SIZE, PARTS_HOME_SENTENCE, RIGC_GEOMETRY_VERSION, NO_PARTS_SENTENCE, SEAM_MEAN_BAR, SOURCE_SENTENCE, SEAM_PX_BAR, SEAM_PX_LEVEL, SPINEBOY_YARDSTICK, TEXTURE_STRETCH_CEILING } from './check.ts';
import { GUIDE_DOC } from './guide.ts';
import { KEYPOINTS_SPEC } from './keypoints.ts';
import { FIGURE_GRID_DIVISOR, FRINGE_STEP_PX, HIP_MIN_FRACTION, WRIST_ON_PART_PX } from './propose.ts';
import { BASIS_FILE, BASIS_SPEC } from './diagnostics.ts';
import { BEND_DEGREES, BEND_WORST_SHARE, DUST_MAX_PX, DUST_MAX_SHARE, IDLE_BOUND_PX, MESH_DRAFT_REPORT, MESH_DRAFT_SPEC, TOLERANCE_FIGURE_DIVISOR } from './meshdraft.ts';
import { INPUT_CHECK_FILE, INPUT_CHECK_SPEC, PROVENANCE_FILE, REMESH_SPEC } from './remesh.ts';
import { RETUNE_FILE, RETUNE_SPEC } from './retune.ts';
import { DEFAULT_PAINTING_FORM, PAINTING_FORMS } from './paintcheck.ts';
import { REQUIREMENTS_SENTENCE } from './requirements.ts';
import { IMAGE_SEP, PLATE, PROVENANCES, SCENE_CAMERA_REPORT_SPEC, SCENE_REPORT_FILE, SCENE_REPORT_SPEC, SCENE_SPEC } from './scene.ts';
import { RUN_STAMP_FILE, RUN_STAMP_SPEC } from './runstamp.ts';
import { inputsHelp } from './cli-help-inputs.ts';
import { proposeHelp } from './cli-help-propose.ts';
import { rigHelp } from './cli-help-rig.ts';
import { checkHelp } from './cli-help-check.ts';
import { buildHelp } from './cli-help-build.ts';
import { composeHelp } from './cli-help-compose.ts';

/** Supply live command constants here so the help sections have no runtime dependencies. */
export function cliHelp(version: string, later: ReadonlyArray<[string, string]>): string {
  return `rig-parts ${version} — Spine-ready parts from one painting and its See-through layers

usage:
` +
  inputsHelp({
    DIFF_DRAFTS_SPEC,
  }) +
  proposeHelp({
    FRINGE_STEP_PX,
    HIP_MIN_FRACTION,
    BASIS_FILE,
    BASIS_SPEC,
    BUST_LANDMARKS_PROVENANCE_SUFFIX,
    KEYPOINTS_SPEC,
    WRIST_ON_PART_PX,
    FIGURE_GRID_DIVISOR,
    BUST_LANDMARKS_ACT_SCHEMA,
    BUST_LANDMARKS_COMMENT_ACT_SCHEMA,
    BUST_LANDMARKS_PROVENANCE_SPEC,
  }) +
  rigHelp({
    RUN_STAMP_FILE,
    RUN_STAMP_SPEC,
    MESH_DRAFT_REPORT,
    MESH_DRAFT_SPEC,
    TOLERANCE_FIGURE_DIVISOR,
    FIGURE_GRID_DIVISOR,
    DUST_MAX_PX,
    DUST_MAX_SHARE,
    IDLE_BOUND_PX,
    BEND_DEGREES,
    BEND_WORST_SHARE,
    PROVENANCE_FILE,
    REMESH_SPEC,
    INPUT_CHECK_FILE,
    INPUT_CHECK_SPEC,
    RETUNE_FILE,
    RETUNE_SPEC,
  }) +
  checkHelp({
    PARTS_HOME_SENTENCE,
    NO_PARTS_SENTENCE,
    SEAM_MEAN_BAR,
    SEAM_PX_BAR,
    SEAM_PX_LEVEL,
    TEXTURE_STRETCH_CEILING,
    RIGC_GEOMETRY_VERSION,
    SOURCE_SENTENCE,
    SPINEBOY_YARDSTICK,
    DEFAULT_PAGE_EDGES,
    DEFAULT_PACK_SHAPE,
    PACK_PAGE_SIZE,
    REQUIREMENTS_SENTENCE,
  }) +
  buildHelp({
    ERROR_MAP_FILE,
    RUN_STAMP_FILE,
    RUN_STAMP_SPEC,
    HOLES_LISTED,
    DEFAULT_SEAM_RULE,
    DEFAULT_PROJECT_RULE,
    DEFAULT_PAGE_EDGES,
    DEFAULT_PACK_SHAPE,
  }) +
  composeHelp({
    SCENE_SPEC,
    PROVENANCES,
    IMAGE_SEP,
    PLATE,
    SCENE_REPORT_FILE,
    SCENE_REPORT_SPEC,
    SCENE_CAMERA_REPORT_SPEC,
    ACCEPTABLE_BARS,
    DEFAULT_PAINTING_FORM,
    PAINTING_FORMS,
    GUIDE_DOC,
  }) +
  `${later.length === 0 ? '' : `not implemented in this version (each exits 2):\n${later.map(([name, what]) => `  ${name.padEnd(9)} ${what}`).join('\n')}\n\n`}exit codes: 0 done, 1 input refused (FAIL lines name every reason), 2 usage or not implemented
`;
}
