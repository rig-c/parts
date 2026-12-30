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

export function cliHelp(version: string, later: ReadonlyArray<[string, string]>): string {
  return `rig-parts ${version} — Spine-ready parts from one painting and its See-through layers

usage:
  rig-parts edited-part --config <config.json> --part <name> --file <edited.png> --from <assembled.png> (--producer <json> | --editor <text>) [--parts <parts.json>] [--rig-config <config.json>]
  rig-parts external-receipt --kind mask --file <png> --painting <png> --producer <json> --out <receipt.json>
  rig-parts external-receipt --verify <receipt.json>
      Record both file hashes and the declared editor in one edited_parts receipt.
      Update only explicitly named configs; build verifies the assembled baseline.

  rig-parts replace-parts --parts <dir> --edits <json> --out <dir> [--source-sha256 <sha256>]
      Derive a new parts set from a recorded set and hash-bound replacement PNGs.
      Write the derivation record and retain independent files byte for byte.

  rig-parts diff-components --stack <png> --painting <png> --parts <parts.json> --floor <px>
      [--threshold <channel>] [--figure <binary-png>] [--owners] (--out <json> | --verify <json>)
      Exhaustive native difference inventory; default max RGB channel > 40.

  rig-parts diff-drafts --left <dir> --right <dir> --out <json>
      Compare two assemble or build outputs and write ${DIFF_DRAFTS_SPEC} JSON:
      per-part status (same, changed, added, removed), file sha256, rig-pixel
      box and draw-order index per present side, pixels_equal and rig-space
      pixel diff counts/bounds on changed parts, and the composite pixel diff.


  rig-parts depth-prepare --parts <assembled-dir> --config <depth-recipe.json> --out <empty-dir>
      Write per-part inference PNGs on neutral gray, upscaled and padded as
      declared, plus a source-hashed manifest. No model is bundled or called.

  rig-parts depth-place --parts <assembled-dir> --config <depth-recipe.json> --rig-config <config.json> --out <empty-dir> [--check-turn]
      Place body parts using a painting-frame depth map and declared polarity,
      scale and anchor. Write recipe.json, config.json and depth-place-report.json.
      --check-turn applies the placed recipe and runs the rig gate in scratch.

  rig-parts depth-map --array <file.npy> --input <prepared.png> --kind <depth|normals>
                      --part <name> --out <map.json> [--padding LEFT,TOP,RIGHT,BOTTOM]
      Convert little-endian float32/float64 C-order NumPy values to rig-parts-map/1.
      Crop declared array padding before integer box pooling to the prepared PNG
      size. Normalize signed XYZ normals after pooling. Print the depth-bind command.

  rig-parts depth-bind --map <numeric-map.json> --input <prepared.png> --part <name>
      Write <map>.binding.json with both file hashes; never overwrite a receipt.
      Attests the current files, not that inference used this input.

  rig-parts depth-apply --parts <assembled-dir> --manifest <manifest.json> --config <depth-recipe.json> --rig-config <config.json> --out <dir> [--groups <name>[,<name>...]] [--source-sha256 <sha256>]
      Register floating-point JSON depth or signed normals, normalize inside
      alpha >=128, apply declared median/relief and group near/zScale/pivot,
      extend past alpha, and write parts, relocated config and depth-report.json.
      Normals require one closed convex island. See AUTHORING for the schemas.
      --groups applies only the named recipe groups; the others' parts get no
      sheet, and the selection is recorded in depth-report.json.
      --source-sha256 verifies the source tree and writes a derivation receipt
      inside <dir>/set, with config.json and depth-report.json beside set.
      This bundle requires an absent output directory. Without the flag, an
      absent or empty output directory receives the parts and both sidecars.

  rig-parts layers <dir | layers.json | file.psd>
      Read a See-through decomposition — the ComfyUI wrapper form (a directory
      holding layers.json and one PNG per layer) or an upstream .psd — and print
      every layer: draw order, name, tag group, box, size, opaque pixels, depth,
      and three plausibility figures over its opaque pixels — translucent share
      (alpha below 128), background share (min channel above 235) and area as a
      multiple of the rest of the figure (the other layers' union). A layer that
      crosses a plausibility rule gets a WARN line naming the rule and the bar;
      --propose-plan leaves it out. A layer named author:<label> is one the
      author made by hand: its group is author, and a line says it has no
      role. A layer named <layer>:hidden (issue #359) is that layer's art
      where something covers it: listed apart, never drawn, never a part. An
      input with no depth (a PSD, or depth_median null on every layer, whose
      manifest order is then the draw order) prints one SKIP depth line.
      Trailing boxes name both source-alpha cuts: drawn(a>8), and opaque
      (a>=250, CORE_ALPHA). The legacy opaque_px still counts alpha above 8.
      Right/bottom are exclusive, in INPUT-CANVAS px; absent boxes are named.
      The body-group union height uses alpha >=250, with the >8 union shown
      separately: no cleanup, ownership, anatomical height or painting map.
      Refuses, by name, a missing file, an unknown tag, a PNG whose
      size is not its box, and anything else outside the input contract —
      never a WARN.

  rig-parts layers <head-run> --full <full-run> --source <painting.png> --config <config.json>
      Read PLAN_HEAD_GARMENT_OVERLAP on planned head parts against full-run
      garments registered into the declared crop. Alpha >=250, any overlap;
      names part, garment, count, half-open head-canvas box and source remedy.

  rig-parts layers --export <dir> <dir | layers.json | file.psd>
      Print the table, then write the input as the wrapper form into <dir>
      (absent or empty, LAYERS_EXPORT_DIR_EMPTY): layers.json and one RGBA PNG
      per layer, <index>_<name>.png, drawn layers in draw order then the
      hidden-art layers, depth_median as read (null for a PSD). The export is
      read back at once and must hold the same layers, boxes, pixels and order
      (LAYERS_EXPORT_ROUND_TRIP). Correct the parse there with any image
      library and hand <dir> to any command that reads layers
      (docs/AUTHORING.md, the correction loop).

  rig-parts layers --template <out.psd> --canvas <W>x<H>
      Write a PSD for an artist: one empty layer per tag name the rig reads,
      bottom first (back hair, the body, the face, front hair; the six split
      tags as their -r and -l halves; no head). The same canvas writes the
      same bytes. Read back, every layer is refused as empty
      (PSD_LAYER_HAS_PIXELS) until painted: paint the ones the figure has,
      delete the rest.

  rig-parts sheet --source <painting.png> --layers <path> [--layers <path> ...]
                    --out <sheet.png> [--cell <px>] [--cols <n>]
      A contact sheet: the painting, then every layer or part, each on a
      checkerboard and labelled with its name, size and opaque pixel count.
      --layers takes anything \`layers\` reads, or a parts.json (its PNGs are read
      from parts/ beside it). --cell defaults to 220, --cols to 8; both are
      printed. The same information is printed as text.

  rig-parts propose --parts <dir> --source <painting.png> --out <dir> [--compare <config.json>]
      Propose bones, meshes, regions and an idle from the assembled parts (<dir>
      holds parts.json and parts/). Roles come from each part's See-through tag,
      never its name; a part from an author:<label> layer has no role and
      rides the nearest trunk bone until the config names one. Writes <out>/proposal.json (config-shaped: bones, meshes,
      regions, motion with its blink — and a blink.still cut for a lash that
      reaches far above its eyewhite, when a clear row allows one; no blink
      when no part is an eyewhite, and no brows in it when no part is an
      eyebrow, each said in a note; an iris or lash on a side with no
      eyewhite rides head, said in a note — and notes)
      and the overlay to correct against, <out>/render/landmarks.png and
      landmarks_head.png. A figure with no face part gets a face box derived
      from the head run's hair and neck, said in the first note; with no
      head-run hair or neck it is refused (PROPOSE_FACE_PRESENT). Prints every
      note and a LINT line for each chain link that lies off its mesh's art, for a
      link of a fringe chain (hung from head on a head-run front hair mesh, its tip
      no lower than the chin) that drifts more than ${FRINGE_STEP_PX} px plus a pixel's
      rounding across the head's down axis (the eye line's perpendicular), for a
      hip that is not below the chest, for a hip above ${HIP_MIN_FRACTION} of the figure's
      height (the shoulders), and for two keyed chains on one lattice mesh whose
      own swing, every other bone held, takes an edge of the rig stage's lattice
      past check's TEXTURE_STRETCH bar (with each chain alone, the tips'
      distance, and each remedy's own figure: one sign for opposed amplitudes,
      dropping a chain; a contour or automatic mesh, or rule "heat", is said in
      a "squeeze not read" note); the fringe's three chains stand in the head's frame,
      rooted on the part's art, and a note says they are a template, not its
      locks; a headwear/earwear layer with hanging strands
      gets one pendulum chain per strand and a note with each strand's x, rows
      and width ("-- no chain proposed" is the one to act on; AUTHORING §3).
      --compare prints each shared bone's distance, proposal to config, in px.
      It reads bone origins only — not parents, tips, lengths, directions or
      names, so a changed parent or tip scores 0; rig-parts compare reads those.
      After the LINT lines, one "coverage" line per bone says which check read
      it ("checked, clean" or "checked, LINT") or that none did and why ("not
      checked": its role — a control binds nothing and may sit off the art —
      a single bone or an explicit [bone, from, to] segment, which the off-art
      check does not read, a region, a mesh naming no part), and a summary
      counts the three apart with the roles. Writes <out>/${BASIS_FILE} beside
      the proposal (spec "${BASIS_SPEC}"): per proposed bone, what its origin
      and its stated tip rest on — a joint (with its state and score as the
      file declared them), a measurement off a part, a ratio with its
      constants, or other bones — and under --compare whether the config's
      bone differs (origin, tip, parent; how far, in px). No confidence is
      computed. It prints "wrote ${BASIS_FILE} (…)" after the coverage lines.

  rig-parts propose … (--bust-landmarks <landmarks.json> | --no-bust <reason>)
      Draft the chest-holding topwear as contour. Landmark JSON declares apex_r,
      apex_l and optional cleavage in rig pixels. Without cleavage, intersect
      their segment with the neck-to-hip midline. --no-bust needs a stated reason.
      A record <landmarks.json>${BUST_LANDMARKS_PROVENANCE_SUFFIX} beside the file (bust-landmarks
      writes one) must name the drafted chest carrier and the file's own
      sha256; a pending shape in it needs --write-config, which writes it with
      the points and marks the record applied.
  rig-parts propose … [--keypoints <keypoints.json> [--person <id>] [--wrist-snap <px>]]
      Read the figure's pose from one explicit file (spec "${KEYPOINTS_SPEC}"):
      its space (painting-px, origin top-left, y down — another is refused),
      the image's width and height (held to --source's, KEYPOINTS_IMAGE_SIZE),
      its source, and people, each an id and body-18 joints (r and l are the
      subject's sides), each observed with a position, occluded with an
      optional position (the producer's estimate) or missing; an unlisted
      joint is missing. More than one person needs --person (nothing picks
      one). Painting px reach rig px by the overlay's map, x * W/width,
      y * H/height. A joint with a position places its bone as given: neck,
      hip (the midpoint of r_hip and l_hip), the chest half way along neck ->
      hip, and each sleeve chain shoulder -> elbow with its tip at the wrist
      when every handwear part holds a wrist; a missing joint leaves its bone to
      the rule. One note per joint says which. Each arm and leg so placed is a
      limb (issue #349): proposal.json's "limbs" cuts its layer at the elbow or
      the knee into parts rigid on its links (and, when every ankle lies on a
      footwear part, a foot on a bone of its own at the ankle that keeps its
      setup angle); assemble with the block makes the cut. LINT then reads the torso along
      the neck -> hips line and each sleeve chain along shoulder -> wrist
      instead of by screen y, and prints the rule set it used first. Without
      --keypoints nothing changes. A wrist holds a part when it lies within
      ${WRIST_ON_PART_PX} px of its art (the larger of the x and y gaps); when a hanging
      arm's wrist lands off its arm layer (e.g. on a skirt below the hand), the
      sleeve chain's tip is placed at the bottom extent of the arm layer, the
      elbow cut comes from the limb chain, and a PROPOSE_WRIST_OFF_LAYER note
      names the layer it landed on (issue #491).
      --wrist-snap <px>, an integer above ${WRIST_ON_PART_PX}, binds a wrist on no
      part to the one nearest part within <px>, said in a "wrist snap:" note
      (with --keypoints, not with --from-config). Without it nothing changes.

  rig-parts propose … [--full <dir | layers.json>] [--head <dir | layers.json>]
      Draft the turn control (issue #251) into proposal.json's "turn": the
      See-through runs the parts came from, read for each part's layer
      depth_median (larger = further back). turn.depths holds every part's
      depth, turn.pivot their mean weighted by opaque_px — the depth at which
      the painted pixels' centroid stays put. The rig stage adds a bone "turn"
      under root that nothing keys; each part travels (pivot - depth) /
      (pivot - nearest depth) of its x, the nearest part all of it, a part
      behind the pivot the other way. A note states the pivot and every
      fraction with its depth; a painting patch has no depth, is not carried,
      and is named in a note. A part from a run not given, a tag the run lacks
      or a layer with no depth is refused by name. Without either flag nothing
      changes.

  rig-parts propose … --full <run> --head <run> --write-config <existing.json>
      When the target declares turn.body and one neck plan row, preserve its
      sampled turn and authored rig, take a clean full-run neck, and draft one
      rigid sibling unit under the body carrier. Reassembled art is written to
      <out>/rig; depth comes from the existing scalar input, named in note:.
      Missing depth, landmarks or clean source is refused, never invented.
      With --bust-landmarks or --no-bust instead of --full and --head, write
      only the chest carrier's contour.bust and bones boob_r/boob_l, every
      other entry as read; a cleavage the file omits is derived from the
      config's own neck and hip bones, and the output says which source.

  rig-parts propose … [--grid-rule figure|part]
      How each drafted lattice's spacing (meshes.<part>.grid) is chosen.
      figure, the default: round(H / ${FIGURE_GRID_DIVISOR}) rig px for every lattice, H the
      height of every part's box together, and a part whose own spacing is
      already coarser keeps it; a note says which parts took it, that it was
      calibrated on three figures of similar size, and what it costs (the
      idle moved against the finer lattice, which no bar reads). part: the
      reference's rule, a tenth of the part's short side clamped to 5..36.
      r is the part rule's under both.

  rig-parts propose … [--cloth <config.json>]
      Draft cloth and hair as trees that answer the world (issue #364), from
      the config's "cloth" block — a recipe per tag, bottomwear, back hair
      and front hair (AUTHORING §3, *Recipe: cloth and hair*). Each tagged
      piece hangs "chains" trees of "links" links from its attachment bone
      (hip, or head), forked by "split", the links shortening toward the tip;
      proposal.json's "constraints" puts a physics constraint on every link,
      its strength by trunk, branch or edge, its wind and gravity response
      on a ramp from the declared root value to the tip value (multipliers
      of the consumer's environment — no direction is drafted), and drafts no
      idle key on them. A bottomwear recipe's "swing" drives each tree's
      first link from one shared pendulum. A recipe that drafts nothing is
      refused (PROPOSE_CLOTH_DRAFTED). A topwear part shaped like a skirt (a
      dress) is named in a note, never drafted on its shape; a bottomwear
      recipe's "part" declares it, and its trees hang from the hip over the
      part's art below it (PROPOSE_CLOTH_PART). A recipe's "influence"
      ({across, max, shape}, issue #518) drafts the parts it meshes in the
      influence mode at their lattice's cell, the radius as stated or drafted
      as the farthest lattice vertex from its nearest link plus 3 cells, and
      a LINT line names each drafted radius and both figures. A keyed bone
      the recipe leaves the only keyed child of its parent joins it in one
      chain CHAIN_LAG holds to non-decreasing amplitudes (issue #572): a LINT
      line names each link of such a chain below the link above, with both
      amplitudes and the least that passes; no amplitude is changed. Without
      --cloth nothing changes.

  rig-parts propose … --cloth <config.json> [--write-config <out.json> [--from <previous.json>]]
      Also write the --cloth config's own text with what the recipe drafts
      spliced in (issue #537), the way mesh-draft writes its config, so that
      rig --config <out.json> builds it. What is spliced is measured: the
      same parts drafted again without the recipe, and each config section
      that differs, entry by entry: meshes.<part> and regions.<part>, and
      bones, constraints and motion.tracks by each entry's name (issue
      #552) — an entry the recipe drafts replaced or inserted, one it
      replaces removed, and every other entry, a hand-added one among
      them, kept in its place; a section the input lacks is inserted;
      every other byte as read. The text is written as stated, so a
      relative path in it resolves against <out.json>'s directory (a note
      names each when that is not the input's). Only with --cloth and not
      with --from-config (usage errors); refused, before anything is
      written, when <out.json> exists or is a file this run writes
      (PROPOSE_WRITE_CONFIG_FRESH), when an entry the recipe re-drafts or
      removes was changed by hand, naming the entry and the field
      (PROPOSE_WRITE_CONFIG_CONFLICT), or when the spliced text does not
      parse to the config with the sections set, naming the first key
      that moved (PROPOSE_WRITE_CONFIG_SPLICE).
      --from <previous.json> (issue #571, only with --write-config) names
      the config the recipe is changed from: its cloth block is read as
      --cloth's is, the same parts are drafted a third time with it, and an
      entry equal to that previous recipe's draft is the recipe's, replaced
      (or removed) as one equal to the draft without the recipe is; an entry
      equal to none of the three drafts is still refused by name, its field
      read against the previous recipe's draft. An entry the previous recipe
      drafted that the recipe now leaves plain (a tag whose recipe was
      dropped) goes back to the draft without the recipe (issue #630). The
      write line counts the entries the previous draft vouched for and the
      entries returned to the plain draft. Without --from nothing changes.

  rig-parts propose --parts <dir> --source <painting.png> --out <dir> --from-config <config.json>
      Draw the config's CURRENT bones instead (<out>/render/landmarks_config.png
      and _head) and LINT them (by the joints too, given --keypoints [--person]), with the
      coverage lines after them; no ${BASIS_FILE}, as nothing is proposed (takes
      --parts, --source, --out, --from-config and optional --keypoints [--person]
      only). Exits 1 when any LINT line is printed.

  rig-parts propose … --write-config <config.json>
      Without --cloth, update an existing config with the whole proposal's
      present config sections, including proposed_rig_scale; notes stay in the
      proposal. Absent optional sections and all other fields are kept. The
      full config loader validates a same-directory candidate before atomic
      replacement; relative paths resolve beside the config. An equal update
      keeps the original bytes and mtime. A changed source, an artifact alias
      or a failed write is refused by name. Change lines go to stderr.

  rig-parts propose --parts <dir> --source <painting.png> --out <dir> --write-config <config.json> --only-missing
      Add to the existing config only what it lacks for the parts it attaches
      by neither meshes.<part> nor regions.<part> (issue #671: a config proposed
      before 1.37.0 meets the drape_<s> and hand_<s> parts the arm split makes,
      issue #490; docs/MIGRATION.md). A part from full:drape-<s> or
      full:hand-<s> that assemble.plan does not name gains its plan row where
      assemble's rewrite puts it: the drape just before the full run's
      handwear-<s> row, the hand just after it. Each part then gains its entry
      as the proposal drafts it. Each row and entry is spliced in alone; every
      existing row and entry and every other byte stays as read, and nothing
      else of the proposal (bones, motion, …) is written. An unplanned part of
      any other origin gets no row. The full config loader validates the
      candidate first, so an added entry on a bone the config does not declare
      is refused naming the part and the bone, and nothing is written. Nothing
      missing keeps the bytes and mtime. One change line per added row and
      entry goes to stderr. A usage error with --head-box, --cloth or
      --from-config, or without --parts or --write-config.

  rig-parts propose --head-box --full <dir | layers.json | file.psd> --canvas <W>x<H> [--no-back-hair]
                         [--write-config <config.json>]
      Propose seethrough.head_box (source px, square) from the full run's
      layers for a painting of WxH px (portrait or landscape: the full run is
      mapped back through the pad inputs added), held inside the painting; a
      shift is printed when one was needed. When "back hair" contributes, prints
      the box without it and how much of the side and area it took;
      --no-back-hair leaves "back hair" out of the box. --write-config updates
      only seethrough.head_box in an existing config through the layers loader.

  rig-parts bust-landmarks --from-act <act.json> --parts <dir> --config <config.json> --out <landmarks.json> [--write-config]
      Write the file propose --bust-landmarks reads (apex_r, apex_l and
      optional cleavage, rig px) from the one chest row of a Review
      ${BUST_LANDMARKS_ACT_SCHEMA} act, or of the one chest-landmarks carrier of a
      ${BUST_LANDMARKS_COMMENT_ACT_SCHEMA} comment-only act (its file must equal the act's
      source.model), and <out>${BUST_LANDMARKS_PROVENANCE_SUFFIX} beside it (spec
      "${BUST_LANDMARKS_PROVENANCE_SPEC}": the act's schema, id and
      file sha256, the carrier's file for a comment-only act, the row's
      sha256, verified against the row's edit, the slot, the source hash and
      frame). The row's slot must be a part of
      parts.json whose config mesh is a contour, its frame parts.json's
      rig_size, and its alpha, clearance, spacing, bone_r and bone_l those of
      the config's contour.bust. --write-config instead takes those five into
      the config's existing contour.bust, a field the act omits removed,
      through the config loader; the config is untouched when none differs.
      With no contour.bust yet, fields that differ from the defaults are
      recorded as a pending shape in the record, and propose --write-config
      --bust-landmarks writes them with the points and marks them applied.
      Writes nothing on a refusal; the outputs are renamed into place only
      once both are staged.

  rig-parts head-crop-preflight --full <run> --canvas <W>x<H> --head-box '[left,top,right,bottom]'
      Report full-run drawn pixels beyond the crop: JSON stdout, advice stderr; no head run needed.

  rig-parts compare --left <file> --right <file> [--map <bonemap.json>]
      Compare two skeletons bone by bone. Each file is a config, a proposal.json
      or a rig.json (rigc-rig/1), told apart by what it states: "spec" (read by
      rig-c's own reader), "key" (the config loader) or "bones". No parts and
      no painting are read. Both sides are brought to one form — rig px, y down;
      a rig.json through its stage (skeleton x, y, width, height), the y flip
      through rig-c's — and each pair prints its origin distance, its
      parent (the same through the pairing; the right's or the left's ancestor
      at depth k, with the bones between that are in no pair; DIFFERENT, naming
      both; or NOT MAPPED), its tip distance, both lengths and their
      difference, and the turn of its direction in degrees (clockwise as
      drawn). A bone of length 0 has no tip: those three say SKIP with the
      reason, never 0. A rig with no stage, or two configs at different
      rig_scale, are not in one frame: origin, tip, the length difference and
      direction say SKIP "frames not related", and parents, required bones and
      roles still run. Then the unmapped bones of each side by name, the
      required bones, and each side's roles read off the spec — target (an ik
      target, a transform source), deforms (a mesh weight or segment, a region),
      control (binds nothing; keyed, or parents others), unclassified (said why)
      — with the control and target counts, reported and never failed.
      With no --map a bone pairs only with the bone of the same name; nothing
      pairs by resemblance. --map is {"spec": "spine-parts-bonemap/1"} with
      optional "pairs" ([[left, right], ...]: the whole pairing), "required"
      (left names that must be present on both sides) and "frame" ({"scale",
      "offset": [x, y]}: right = scale * left + offset, numbers the author
      wrote — nothing is fitted). Exit 1 names each required bone missing
      (STRUCTURE_REQUIRED_PRESENT) or each refusal of a file; every other row is
      a figure and exits 0.

  rig-parts rig --config <config.json> --parts <dir> --out <dir> [--idle-keys ctl|direct]
                  [--page-edges pot|free] [--pack-shape rect|polygon] [--page-size <px>]
      Author the rig: bones at the config's landmarks (a chain makes
      <chain>0..n, each link turned along its chain with its length, so a
      physics constraint added later has a lever; every offset under a turned
      link is in its frame, so nothing moves; a translate key under a turned
      link or a scale/shear key on one is refused, RIG_KEY_FRAME_UNTURNED),
      a square lattice mesh over every part in config.meshes (a contour
      mesh where the entry says contour, with its regions' bones weighted
      by their declared falloff, AUTHORING §3)
      weighted by distance to its candidate bone segments, a region for every
      part in config.regions (a motion.blink.still part as two: the rows above
      its row on a second slot <part>_still, which the blink does not move),
      and one idle of sines and a blink whose closed hold is at least one
      12 fps frame, so the idle frames and the loop show the eyes shut
      (RIG_BLINK_HOLD_SPANS_A_FRAME otherwise); no blink when the config
      states no motion.blink, and a blink group that names no bone, or one
      bone twice, is refused by the loader, CONFIG_BLINK_GROUP_MEMBERS or
      CONFIG_BLINK_GROUP_UNIQUE, before rigc starts, as are two tracks on one
      bone property, CONFIG_BONE_PROPERTY_KEYED_ONCE. Beside the idle,
      every animation of the file config.motion.animations_from names is
      written into motion.json as read, for rigc's gate to judge (AUTHORING
      §3). --parts is the
      directory holding parts.json and parts/<name>.png. The result is built
      through rig-c (profile rig-play, packed with --page-edges and
      --pack-shape as for check; rigc's build gates the compile and the packed pages on disk) in a
      scratch directory first, and --out receives images/*.png, rig.json,
      motion.json, mesh_report.json and ${RUN_STAMP_FILE} (spec "${RUN_STAMP_SPEC}") only when it is green. Prints one line
      per mesh and the rigc gate lines.
      --idle-keys says where the idle's keys on a bone a mesh is weighted to go:
      ctl (the default) keys a same-origin <bone>_ctl parent instead, which
      passes A15_IDLE_NO_MESH_BONE_KEYS on any rig-c; direct keys the bone
      itself and declares invariants.idleDrivesMeshes in rig.json, which needs
      rig-c 1.3.0 or later and makes A15 a SKIP that prints its cost (the
      stage prints that SKIP line). The pose is the same to one level of float
      rounding, and so is the per-frame mesh work (AUTHORING §5).
  rig-parts mesh-draft --config <config.json> --parts <dir> --out <dir> [--requirements <file.json>]
                  [--idle-keys ctl|direct] [--page-edges pot|free] [--pack-shape rect|polygon] [--page-size <px>]
                  [--more-triangles]
      Draft a traced outline around a coarse grid for every lattice mesh the
      config states, and keep it only where it holds against that part's
      lattice (issue #265). The config is read, never written: --out receives
      config.json — the input's own text with each drafted part's meshes entry
      replaced, every other byte as read — and ${MESH_DRAFT_REPORT} (spec
      "${MESH_DRAFT_SPEC}": the rules, both checks' bars, and per part its
      lattice and candidate triangles and overdraw, the five readings, each
      with its margin to its line, and the note). H is the height of the union of the parts' boxes; the candidate is
      contour {tolerance T, margin T, spacing S, maxEdge S, stray} with
      T = max(1, round(H / ${TOLERANCE_FIGURE_DIVISOR})) and S = round(H / ${FIGURE_GRID_DIVISOR}) (a figure whose S is 0 is
      refused, MESH_DRAFT_FIGURE), stray the largest dust island (at most
      ${DUST_MAX_PX} px and ${DUST_MAX_SHARE * 100} % of the part's art); a part with any other extra island
      keeps its lattice. The config as written must build and check PASS first
      (MESH_DRAFT_LATTICE_GREEN). Then each candidate is held to its lattice:
      every check bar that reads the part passes on the drafted rig; within
      ${IDLE_BOUND_PX} rig px of the lattice over the idle; at the bend set (every chain
      link the part's segments name turned ${BEND_DEGREES} degrees, both ways) no more
      inverted triangles than the lattice and the worst sample within
      ${BEND_WORST_SHARE * 100} % of the lattice's, both against a denser lattice of the same
      part; and no more triangles than the lattice — every motion reading
      rig-c's (check, and compareMeshesInMotion over three unpacked gate
      builds). The lattice is the config's own grid entry: for a proposed
      config, the figure's spacing propose drafts. The gate is a judgment
      relative to that lattice, not an absolute quality: when the lattice
      coarsens, the reference moves with it. --more-triangles drafts a
      candidate that holds the four motion readings even with more triangles
      than its lattice, and the report records each part's triangle and
      overdraw difference. A part that passes is drafted, its note saying
      what it was measured against; one that fails keeps its entry, and the
      report names each failed reading and by how much. An auto or contour
      entry is neither drafted nor compared with anything: a NOT COMPARED line
      and the report's not_compared name each, so build it once on a lattice
      and compare the rig stage's mesh lines (AUTHORING §3, issue #307).
      Written only when the drafted config's check is PASS. --requirements, --idle-keys,
      --page-edges and --pack-shape are as for rig and check.

  rig-parts mesh-stats --config <config.json> --parts <dir>
      Print the vertices and triangles of every mesh the config states, as the
      rig stage would make them from the parts in --parts (the directory
      holding parts.json and parts/ — work/rig from assemble --out work, or
      out from build --out out), and their total, in seconds:
      the rig stage's own mesh construction, without rigc, without assemble
      and without check (issue #566). One line per mesh in parts.json's order,
      "mesh-stats: <part> — <mode> <V> vertices, <T> triangles" (mode lattice,
      contour, auto or influence), then "mesh-stats: total <N> triangles over
      <M> mesh(es)"; the counts are the ones the rig stage writes to
      mesh_report.json, except an auto part's when rigc's motion gate refuses
      its reduction and the rig stage replays an earlier accepted step, which
      the auto line says. A problem the rig stage refuses (a missing part PNG,
      an outline that does not close, a bone no config entry declares) is the
      rig stage's own refusal, exit 1. Writes nothing.

  rig-parts remesh --rig <dir> --config <config.json> --parts <dir> --part <name>
                   --mesh <entry.json> --out <dir> [--requirements <file.json>]
                   (or --delta <mesh-edit.json> in place of --mesh)
                   [--idle-keys ctl|direct] [--page-edges pot|free] [--pack-shape rect|polygon] [--page-size <px>]
                   [--record-input-check] [--input-check <input-check.json>]
      Re-fit one part's mesh of a gated rig (the directory rig writes) under
      the mesh entry --mesh holds — what config.json would hold at
      meshes.<name>: a grid, a contour or an auto entry, its bounds the
      entry's own — and write a new revision into --out, which must not
      exist (REMESH_OUT_FRESH); the input is never written. --config and
      --parts are what the input was built from: the config as written must
      reproduce the input's part (its attachment, image and mesh_report.json
      row) and its bones, and for an auto entry its motion
      (REMESH_BASELINE_MISMATCH); every other part is carried over as bytes,
      whether or not the config reproduces it. The part must be a mesh nothing
      else is bound to — no linked mesh, no deform timeline
      (REMESH_TARGET_MESH, REMESH_TARGET_CLOSED). The entry is built through
      the rig stage, its mode's own checks and an auto entry's motion gate
      (REMESH_CANDIDATE_REFUSED, quoting each), and may not move a bone, a
      motion key or the part's image (REMESH_REQUEST_HELD). Every file but
      rig.json and mesh_report.json is the input's bytes, rig.json is the
      input's outside the part's attachment, and every other report row is
      the input's (REMESH_PRESERVED); rigc's build gate passes over the
      revision (REMESH_RIGC_GREEN); check measures every bar on it that it
      measures on the input and fails none the input meets
      (REMESH_CHECK_HELD). --out receives the revision and ${PROVENANCE_FILE}
      (spec "${REMESH_SPEC}": the request, both versions, every input file's
      SHA-256, the part's counts before and after, both checks and their
      scope) — no path and no clock, so the same request writes the same bytes.
      Prints the part's counts and a hash table of every file.
      --delta, in place of --mesh (exactly one of the two): rig-c/review's
      mesh edit (rig-review-mesh-edit/1, basis "setup", at most 300 ops of
      move, add, remove, edge and unedge, crop px of the rig canvas), whose
      source counts and source.hash must be the input part's
      (REMESH_DELTA_SOURCE). The ops are replayed in order over the input's
      own mesh — moved vertices rebound, added ones weighted from their
      edge's or triangle's corners, removed ones' rings re-triangulated,
      Delaunay restored by flips that keep the hull and every constraint —
      and the result is held to the outline rules (REMESH_DELTA_JSON,
      REMESH_DELTA_BASIS, REMESH_DELTA_OPS, REMESH_DELTA_OP naming ops[i],
      REMESH_DELTA_TOPOLOGY). No config entry is built: the baseline is the
      input itself; the splice, the gate and check are as for --mesh.
      --record-input-check writes ${INPUT_CHECK_FILE} into --out beside
      ${PROVENANCE_FILE} (spec "${INPUT_CHECK_SPEC}": both versions — rigc's
      whole --version output — the pack mode, the requirements file's path and
      SHA-256, the rig and parts directories as resolved with every file's
      SHA-256 — every file under --rig, parts.json and every file under
      parts/ — and the input's check side as ${PROVENANCE_FILE} carries it).
      --input-check <input-check.json> reuses that check instead of running
      check on the input again (a line says so, with the number of SHA-256
      rows that bound it), and the provenance's check.input is the recorded
      one, byte for byte. Every row must be this run's: a file added, missing
      or of other bytes, another directory, requirements file, pack mode,
      rig-parts or rigc is refused by name with the row, the value recorded
      and the value required (REMESH_INPUT_CHECK_BOUND); a file that is not
      the record is REMESH_INPUT_CHECK_FILE. Both are read before anything is
      built, and nothing is written. The record's rows are hashed again
      right after check-input has read the input; a file that moved in
      between is refused with both digests (REMESH_INPUT_CHECK_MOVED), and no
      record or revision is written. Without either flag nothing written
      moves.

  rig-parts retune --rig <dir> --config <config.json> --parts <dir> --out <dir>
                   [--requirements <file.json>] [--idle-keys ctl|direct]
                   [--page-edges pot|free] [--pack-shape rect|polygon] [--page-size <px>]
                   [--record-input-check] [--input-check <input-check.json>]
      Splice the constraints and the idle a config states onto a gated rig
      (the directory rig writes) and write a new revision into --out, which
      must not exist (RETUNE_OUT_FRESH); the input is never written. The
      config is built once through the rig stage (RETUNE_CONFIG_REFUSED,
      quoting each problem), and that build must state the input's stops,
      bones, slots, skeleton, images, every invariant but detached and every
      byte of motion.json but animations.idle (RETUNE_REQUEST_HELD): a moved
      bone, a redrawn image, a stops change or an animations_from change is
      no retune. No attachment is compared — the input's meshes are carried
      over as bytes, repairs included, and a meshes change in the config is
      never read (remesh is a mesh's producer). rig.json takes the build's
      constraints and invariants.detached, motion.json its animations.idle,
      every other byte is the input's (RETUNE_PRESERVED); rigc's build gate
      passes over the revision (RETUNE_RIGC_GREEN); check measures every bar
      on it that it measures on the input and fails none the input meets
      (RETUNE_CHECK_HELD). --out receives the revision and ${RETUNE_FILE}
      (spec "${RETUNE_SPEC}": the request, both versions, every input file's
      SHA-256, what was held, which constraint fields and idle tracks changed,
      both checks and their scope) — no path and no clock, so the same request
      writes the same bytes. Prints what changed and a hash table of every file.
      --record-input-check and --input-check are remesh's (one record format,
      one binding; a record either command wrote serves the other over the
      same input), refused as RETUNE_INPUT_CHECK_BOUND,
      RETUNE_INPUT_CHECK_FILE and RETUNE_INPUT_CHECK_MOVED.

  rig-parts check-parts --parts <dir> --out <dir> [--json]
      Read assemble outputs, bind their bytes and write parts-check.json.
      --out is disjoint from --parts. No rig or renderer is required.
      Exit 0 records input integrity. The four plate classes are not applicable
      when a bound run record declares layered-file; otherwise they remain HOLEs.
      --json prints the completed report only, with the recorded exit code.

  rig-parts check --rig <dir> --out <dir> [--parts <dir>] [--source <painting.png>] [--no-extremes]
                    [--page-edges pot|free] [--pack-shape rect|polygon] [--page-size <px>]
                    [--requirements <file.json>] [--seam-pairs] [--keep-stills]
                    [--set <name> | --all-sets] [--environment <schedule.json>]
                    [--wind-band <spec.json>] [--json]
                    [--loop-seam-bar <channel-delta,pixels> --loop-seam-cap <loops>]
      Diagnostic form: rig-parts check --clip-stretch <scene.json>
      Measures played side clips and the declared scene idle. Slider-applied
      clips have a separate reading over the authored dial range.
      This form takes only the scene path and prints a text diagnostic.
      --json prints the completed check.json object only, with unchanged exit codes.
      The loop seam flags together require a positive idle period. Core selects
      the first whole-loop warm-up from 0 through the cap whose idle wrap meets
      the RGBA pixel bar at the shipped render's viewport. Incompatible with
      --environment. The keyed endpoint check still applies.
      check-run.json (rig-run/2, STABILITY) records a completed run: the package,
      the times, every file written with its sha256, and argv, the command and
      the options as given, each path relative to --out and --out as ".": these
      arguments reproduce the check with the same package version, run from the
      --out directory.
      Build, gate, render and measure a rig through rig-c's CLI (the rigc at
      node_modules/.bin/rigc, or on PATH). --rig holds rig.json and motion.json:
      a rig spec, which rigc build compiles, not a compiled skeleton.json.
      motion.json is required (rigc build takes --motion; "animations": {}
      builds); an "idle" in it is not.
      ${PARTS_HOME_SENTENCE}; ${NO_PARTS_SENTENCE}.
      Both are only read. Into --out:
      build/ (rigc build --profile rig-play --pack --page-edges <value>
      --pack-shape <value>: the packed atlas is the artifact), build-report.json
      (rigc's own build-report/1 for that compile, written verbatim beside
      build/ on a failing compile as on a green one), gate_spine-html.txt (the gate lines
      verbatim), idle_frames/ (rigc render --animation idle --fps 12 --max 640
      --geometry: the frames and geometry.json, the skinned vertices and
      every bone's world transform per frame),
      extremes/<anim>/extremes.png and extremes.json (core's min/max/diff
      observations at 12 fps and scale 1; EXTREMES lines name frames/distance
      or core's SKIP reason). --no-extremes skips these extra renders and
      removes stale extremes/. Observations never change the bars or verdict.
      contact.png, motion_heat.png and check.json (with rigc_entry, the rigc
      entry that gated the build, and pack_mode, the two pack flags). PASS needs every gate summary
      "0 failed", the seam (setup pose vs the flat composite of parts/) at mean
      |d| <= ${SEAM_MEAN_BAR.toFixed(1)} with <= ${SEAM_PX_BAR} rig px over ${SEAM_PX_LEVEL} (the frame pixels over ${SEAM_PX_LEVEL}
      divided by s², s the frame scale the seam: line prints and check.json's
      seam_frame_scale holds, so the bar means the same at every scale), and
      the loop (idle frame 0 vs the frame at t = duration) at max |d| 0. A
      failing seam, or any seam under --seam-pairs, is split by the pair of
      parts each counted pixel lies between: one "seam pair" line each, worst
      first, with its count in frame px, frame and rig boxes and a picture
      under seam/, and check.json's seam_pairs (AUTHORING §7). A seam picture
      is the setup-pose frame with that pair's counted pixels painted magenta
      (255, 0, 255) — magenta = a counted pixel — and a cyan (0, 255, 255)
      box one pixel outside them. --keep-stills leaves the setup-pose still the seam reads,
      rigc's render directory with its frames.json (viewport and background),
      under setup_still/. Then six judgement lines, each in
      check.json and on the console as NAME: PASS|FAIL|SKIP with its figures and
      bars (AUTHORING §7): BREATH_VISIBLE (the topwear moves, the footwear does
      not, each rendered alone), BLINK_NO_HOLE (the setup pose with the blink
      held shut shows no background inside the eyewhite box), CHAIN_LAG (every
      rotate track lags its keyed ancestor and amplitude grows down each
      chain, read off motion.json), TIP_OVER_ROOT (each handwear/bottomwear
      part's lower half travels further than its upper half, measured from
      the idle's posed geometry, so the render size does not move it),
      STILL_REGIONS_DARK (the face and the parts over it the head bone alone
      carries keep their place relative to that bone, and the feet theirs on
      the screen, from the idle's posed geometry up to the arithmetic's own
      rounding; how deep any other slot's art swings into the face is
      reported, with no bar) and
      TEXTURE_STRETCH (every mesh triangle's edges over the idle against their
      rest length, max(ratio, 1/ratio) <= ${TEXTURE_STRETCH_CEILING}; the worst
      triangle is named by slot, triangle, vertices, edge and frame).
      Needs rig-c ${RIGC_GEOMETRY_VERSION} or later, whose render writes
      geometry.json; an older rigc is refused, CHECK_RIGC_VERSION, before
      anything is built.
      Regions come from parts.json's See-through tags; a line with nothing to
      read says SKIP and why — neither a pass nor a failure — and PASS needs
      every line that measured to be PASS. Then RECOMPOSITE_HOLES: REPORTED,
      read from parts.json's recomposite block (uncovered error px, hole count,
      the largest hole's box and the parts bordering it) — a line with no bar,
      never a FAIL, because a pixel no part holds is missing from both sides of
      the seam; SKIP when parts.json has no such block. What a bar cannot
      read it says SKIP for, by name, with the reason (AUTHORING §7, Measuring a
      rig rig-parts did not assemble): without parts.json the seam,
      BREATH_VISIBLE, BLINK_NO_HOLE, TIP_OVER_ROOT, STILL_REGIONS_DARK and
      RECOMPOSITE_HOLES; without an idle the loop and every line that reads idle
      frames, and no idle is rendered. The gate always runs. When motion.json
      holds an animation, ANIMATIONS_DO_NOT_FOLD reads each, the idle included,
      with rigc render --folds, physics constraints left out: a mesh triangle turned
      over against the setup pose fails, unless the --requirements file's
      may_fold declares that slot and animation with a why. Where a footwear
      part rides a bone that hangs from another, FEET_STAY_LEVEL reads the
      same render's geometry: while a bone above that bone is turned, the
      part's drawing must stay within ±10 degrees of its setup pose (HQ's
      line); config.bones' "inherit" on the foot is what keeps it there. The
      last line says how many of the bars measured — nine, ten with the fold
      bar, eleven with the feet-level bar — and names the skipped ones.
      --source adds SETUP_POSE_VS_SOURCE: REPORTED, never a FAIL — the setup
      pose against the painting by assemble's own recomposite figures (mean |d|,
      % within 8, error px over 40, uncovered error px where the pose has alpha
      128 or less, holes). ${SOURCE_SENTENCE}; a painting that is not this
      rig's is refused, CHECK_SOURCE_SIZE, before anything is built. Prints the pack line
      beside the spineboy yardstick (${SPINEBOY_YARDSTICK}), a reference and not
      a bar. Exit 0 on PASS, 1 on FAIL — every FAIL line names the bar, the value
      and the value required.
      --page-edges is handed to rigc verbatim and defaults to ${DEFAULT_PAGE_EDGES}: the
      least-area page the parts need (on the two public examples, rect, 967x1338
      and 479x1166, where pot writes 1024x2048 and 512x2048), at the cost rigc
      states — region attachments sample within 1 LSB of the loose build
      rather than exactly (measured on both examples: every idle frame within
      1 level of the pot build's; AUTHORING §5, Page edges). pot is a power of two on both edges, for a consumer
      that mipmaps or repeats the page (the atlas declares filter Linear,
      Linear and no repeat). rigc's pack line carries ", page edges free" under
      free; a line that disagrees with the value passed, or a pot page that is
      not a power of two, is refused, CHECK_PACK_PAGE_EDGES.
      --pack-shape is handed to rigc verbatim and defaults to ${DEFAULT_PACK_SHAPE}:
      a region only meshes draw is packed by its emitted hull, so a neighbour
      may sit inside its rectangle where the hull is not (on the two public
      examples, under free, 922x1348 and 477x1151 where rect writes 967x1338
      and 479x1166), at the cost of the same 1-level class as free (measured
      on both examples: every idle frame within 1 level of the rect build's;
      AUTHORING §5, Pack shape). rect keeps every region's cell apart and
      writes the page earlier releases wrote. rigc's pack line ends
      ", shape rect" or ", shape polygon"; a line that disagrees with the
      value passed is refused, CHECK_PACK_SHAPE.
      --page-size <px> is handed to rigc verbatim when given (a positive
      integer, refused as ${PACK_PAGE_SIZE} otherwise; rigc's default when
      absent) and recorded as check.json's pack_mode.page_size.
      ${REQUIREMENTS_SENTENCE} (AUTHORING §7, Declared requirements). It is
      read and every name in it resolved against rig.json and motion.json
      before anything is built: a bone, constraint, slot, mesh attachment or
      animation that does not resolve, a missing field or bar, or a follow
      naming a property its constraint does not drive is refused by name
      (REQUIREMENTS_*). Each named animation is rendered once with --geometry
      into requirements/as-declared/<animation>/; scene targets (a bone whose
      parent is the root, placed at a stage point or at stage points at stated
      times) are written onto a throwaway copy, never the rig. Each follow is
      measured from three poses of the same frames — as declared, released
      (that mix forced to 0, its keys removed) and full (forced to 1) — into
      requirements/released/<name>/ and requirements/full/<name>/. One line per
      requirement, NAME: PASS|FAIL|NOT MEASURABLE with its figures, the bar as
      declared and the worst frame, a requirements block in check.json, and a
      summary line naming the kinds not declared. A FAIL is
      CHECK_REQUIREMENT_MET; a NOT MEASURABLE (a tip or an axis on a bone of
      length 0, an aim whose target sits on the origin on every frame, a
      follow no frame of which reaches its least drive) is
      CHECK_REQUIREMENT_MEASURABLE, and the run is not PASS. Without the flag
      nothing is read, written or printed for it.
      --environment <schedule.json> takes the readings in the world a person
      watched: a rigc-environment/1 schedule ({ "spec": "rigc-environment/1",
      "steps": [{ "t": <seconds>, "wind"?: [x, y], "gravity"?: [x, y] }, ...] },
      x right, y down — what rigc render --environment reads, and what the
      review editor exports). It is read once, by rig-c's own reader, before
      anything is built; a malformed one, or a path with nothing at it, is
      refused, CHECK_ENVIRONMENT, rigc's sentence verbatim, and --out is not
      written. Every render a bar or a warning reads with the physics on is
      posed under it — the idle (TIP_OVER_ROOT, STILL_REGIONS_DARK,
      TEXTURE_STRETCH, CLOTH_SETTLES), the physics-on half of
      ANIMATIONS_DO_NOT_FOLD, the parts BREATH_VISIBLE renders alone,
      SEAM_OVER_MOTION and the --requirements renders; the physics-off renders
      (the loop's, the fold bar's other half, STRESS_OFF_CHAIN,
      SEAM_OVER_RANGE), the setup-pose stills and build's loop take none. What
      rigc render refuses of the schedule on this rig (no physics constraint,
      a half no constraint answers, a step after the last frame) is
      CHECK_ENVIRONMENT with rigc's line. The world before the first step is
      the runtime's, wind [1, 0] and gravity [0, 1]: a schedule stating that
      reads what a run without the flag reads, and wind [0, 0] is a calm, not
      the default (AUTHORING §6, The world the readings are taken in). One
      environment: line names the path, the step count and the sha256's first
      16 hex; check.json's environment holds path (relative to --out), sha256
      and steps. Without the flag no environment provenance key is written.
      Physics rigs with readable declared seam pairs also report independent
      default wind [1, 0] and still wind [0, 0], gravity [0, 1], under
      SEAM_OVER_MOTION.worlds: gap/ghost maximum and worst frame only;
      dir points to retained raw seam renders relative to check.json. No
      new bar or warning, and the custom reading is unchanged. No wind
      response or no band is SKIP; no pair or animation gives no worlds.
      Nonphysics output is unchanged. In rig-play environment(null) returns
      to the default world, not still air (AUTHORING, Physics seam environments).
      --wind-band <spec.json> sweeps steady wind [x, 0], gravity [0, 1] at t = 0
      over [min, max] in step increments through rigc render --seam (spec
      "rig-parts-wind-band/1"; every field required: spec, min, max, step, fps,
      max_gap, max_ghost, pairs; refused by CHECK_WIND_BAND before anything is
      written). Prints WIND_BAND: REPORTED with the steady-wind band and one
      WIND_BAND: line per pair that breaks inside [min, max], and records
      WIND_BAND in check.json. Steady wind only; it does not measure gusts or
      transient overshoot (AUTHORING §6, Steady-wind seam band).

  rig-parts loop --frames <dir> --out <file.png | file.gif> [--palette]
      Encode a frame set rigc render wrote (its --out directory, or the set
      directory inside it) as a looping animation: .png writes an APNG
      (acTL/fcTL/fdAT, lossless — the exactness record), .png with --palette an
      indexed APNG (colour type 3, one palette for every frame: 255 median-cut
      colours plus one transparent entry, alpha graded per entry, no dithering,
      filter None — the README-sized file), .gif a GIF89a (the same 255-colour
      median cut, no dithering, LZW, delays rounded so the loop's length is
      exact). The indexed APNG and the GIF print their palette error, per
      channel over every frame. The fps is read from frames.json. When the last
      frame equals frame 0 it is dropped, and the output says so: the loop wraps
      onto frame 0 itself. Animated WebP is not written — it needs a VP8/VP8L
      encoder, out of scope.

  rig-parts assemble --source <painting.png> --full <dir|psd> [--head <dir|psd>]
                       --config <config.json> (--out <dir> | --emit-fill-masks <dir>)
                       [--seam near-white|silhouette]
                       [--project core|visible] [--alt <name>=<source>:<full>[:<head>]]
                       [--requirements <file.json>]
      With cut_material declared, records original source edges bound to emitted parts for check.
      With pinholes.required: true declared, refuses every pinhole of the flat parts
      stack by name, ASSEMBLE_PINHOLES, before writing; otherwise prints its SKIP line.
      Merge the full-body and head-crop See-through runs into rig-space parts:
      <out>/rig/parts/<name>.png (each cropped to its alpha box), <out>/rig/parts.json,
      <out>/render/recomposite_rig.png, <out>/render/${ERROR_MAP_FILE} (the error
      map: uncovered error px red, covered error px blue, the rest the painting in
      light grey) and <out>/${RUN_STAMP_FILE} (spec "${RUN_STAMP_SPEC}"). Reads config.seethrough.head_box and
      .resolution and config.assemble.rig_scale, .plan, .extend_below_crop,
      .patches — extra parts cut from the painting itself over a rig-pixel box
      (alpha "silhouette": the painting's figure inside it; "box": all of it),
      drawn "back", "front" or {"before": <plan part>}, recorded in parts.json
      as from "painting:<name>" and counted 100 % source — and .cuts — a plan
      part's pixels inside a rig-pixel polygon taken into a new part, drawn the
      same way, recorded with the plan part's from — and .limbs (issue #349),
      with the bones they name: each limb's layer cut at its joints into one
      part per segment, each lower part carrying a cap past its joint, the
      upper drawn over the lower — and no other rig section:
      bones, meshes, regions and motion need not exist yet, because propose
      drafts them from these parts (AUTHORING §4, the table).
      Prints one line per part, one \`cut:\` line per part a cut split (its
      opaque pixels = what it kept + what each cut took), one \`limb cut:\`
      line per part a limb took and one \`limb cap:\` line per joint (the cap's
      pixels from the layer and missing, and the box to paint them into), the seam override
      counts, the \`pixels:\` totals
      (opaque = visible + occluded; taken from the painting; visible but not
      projected), and \`recomposite vs source\` (mean |d| and % within 8 over the
      mean channel; error px: max channel > 40; uncovered: of those, where no
      part has alpha above 128), then the uncovered holes (8-connected) and the
      largest ${HOLES_LISTED}, each \`uncovered hole N: <px> px at x,y wxh (between
      "<part>" <px> px, …)\` — the list parts.json holds under recomposite —
      and one \`uncovered:\` line per full-run layer the plan does not take from
      the full run whose uncovered error holds a body (5x5-opened, 8-connected,
      at least 150 full-run px in rig px), naming the layer, its pixels and the
      rule that left it out. One \`hidden art:\` line per hidden-art layer
      (<layer>:hidden, issue #359) names what read it: the under of a cut of
      its layer's part, or the cap of a limb segment below a joint that takes
      that part, when neither names a file (both: ASSEMBLE_HIDDEN_ONE_SOURCE).
      With no --head, the full run is the one run (an artist's own file): it
      must hold face, eyewhite-r and eyewhite-l, painted
      (ASSEMBLE_SINGLE_RUN_FACE), every plan row takes "full" and none
      extends below a crop (ASSEMBLE_SINGLE_RUN_PLAN), and the config sets no
      seethrough.head_box (ASSEMBLE_SINGLE_RUN_HEAD_BOX).
      Writes nothing unless every check passed.
      --seam overrides config.assemble.seam, otherwise ${DEFAULT_SEAM_RULE}. --project says where a layer takes
      the painting's pixel: core (the reference's) erodes every layer's top-most
      opaque area by 5x5 first, so a part a few pixels wide takes none; visible
      erodes only along a rim where a later layer is in front, and resolves the
      parts' edges from the painting (the line and coverage where two parts
      meet, issue #953). --project overrides config.assemble.project, otherwise
      ${DEFAULT_PROJECT_RULE}.

  rig-parts assemble --propose-plan --source <painting.png> --full <dir|psd>
                       [--head <dir|psd>] --config <config.json> [--write-config <config.json>]
      Print {plan, extend_below_crop, notes} for config.assemble, from the two
      runs. A layer \`layers\` WARNs about (PLAN_LAYER_TRANSLUCENT,
      PLAN_LAYER_BACKGROUND, PLAN_LAYER_OVERSIZED) is not proposed, and a note
      names it, its figures and the rule. A full-run layer holding a body no
      planned part covers (a lock the head run's part does not reach and
      extend_below_crop cannot continue) is named in a note with the body, the
      rule that skipped it and the continuation; the plan itself is not
      changed. Reads only config.seethrough.head_box,
      config.seethrough.resolution and config.assemble.rig_scale — the rest of
      the config need not exist yet. With no --head, the one run is held as
      assemble holds it and every row is written from it, and the first note
      says so. --write-config must name --config itself; it updates the whole
      assemble.plan and assemble.extend_below_crop through the assemble loader.

  rig-parts inputs --source <painting.png> --config <config.json> --out <dir>
      Cut the two images See-through is fed: <out>/st_input_full.png (the
      painting centred on a white square of its longer side: white left and
      right of a portrait painting, above and below a landscape one) and, when
      the config sets seethrough.head_box, <out>/st_input_head.png (that box,
      cropped at its exact size). Refuses a translucent painting and a head box
      outside the painting, by name.

  rig-parts comfy seethrough --image <png> --out <dir> [--host <url>]
                    [--resolution 1024] [--steps 30] [--seed 42] [--offload | --no-offload] [--lama] [--nf4]
                    [--prefix spine_parts] [--wait 1800] [--timeout 3600] [--poll 3]
                    [--config <config.json>] [--depth-run <full|head>]
      Optional. Run See-through on a ComfyUI box with the jtydhr88/ComfyUI-See-through
      wrapper installed, and write the wrapper form \`layers\` reads into <out>
      (absent or empty): layers.json, parts/<tag>.png, meta.json, previews/.
      The host is --host or COMFY_HOST and has no default. Checks every node and
      input against the box's /object_info before uploading, appends the job
      behind any other (never in front, nothing cancelled; a job still pending
      after --wait s is refused with its queue place), polls /history (at most
      --timeout s), and writes <out> only after the layer reader accepts what
      came back.
      --lama turns the wrapper's LaMa inpainting on and --nf4 its nf4
      quantisation; both are off unless given. Without --config, resolution, steps,
      seed and offload default to 1024, 30, 42 and false; with --config, explicit
      flags override config.seethrough, and an omitted steps, seed or offload with
      no matching flag is refused (CONFIG_FIELD_PRESENT). The resolved resolution must be an integer of at
      least 64, including config values. --no-offload overrides a config's true; it cannot
      be combined with --offload. Each value prints its source. No config is
      discovered automatically: give --config <config.json> to use its settings.
      Depth hints are inactive by default. --config also reads its optional
      depth block; with that block --depth-run explicitly selects full or head.
      Active declared sheets are fetched and validated, never inferred.

  rig-parts comfy paint --config <config.json> --out <dir> [--host <url>]
                    [--seeds 1] [--seed0 <generation.seed>] [--wait 1800] [--timeout 3600] [--poll 3]
      Optional. Generate the painting from the config's inline generation block:
      <out>/painting_<seed>.png and painting_<seed>_meta.json (the prompts
      verbatim, checkpoint, LoRAs, sampler, control, elapsed) for --seeds
      seeds from --seed0, and control_<skeleton>.png when generation.control
      is set. The pose words are generation.pose, or the control skeleton's own.
      The config needs only key and generation here; the rest comes later.

  rig-parts comfy matte --painting <png> --out <dir>
                    --node BiRefNetRMBG --model BiRefNet-HR-matting --checkpoint-sha256 <hex>
                    [--resolution 1024] [--threshold 10] [--host <url>]
                    [--wait 1800] [--timeout 3600] [--poll 3]
      A receipted model source: raw model-mask.png, painting-grid mask.png and
      receipt.json. No blur, dilation or cleanup. Threshold is grayscale > value;
      non-square inputs use the recorded square transform, square uploads stay
      unchanged. A selector alone is not installation: model files are checked.

  rig-parts comfy plate --mode background|foreground|occluder --painting <png>
                    --mask-from seethrough:<dir>|figure-mask:<dir>|matte:<dir>|classified:<manifest.json>
                    | --occluder <rgba png> [--holes]
                    --out <dir> [--graph lama|core] [--model <name>] [--checkpoint-sha256 <hex>]
                    [--seed 0] [--grow 8] [--steps 30] [--cfg 6] [--prompt <text>] [--negative <text>]
                    [--host <url>] [--wait 1800] [--timeout 3600] [--poll 3]
      A step-4 plate with a receipt: <out>/plate.png, mask.png and receipt.json
      (spec rig-parts-plate-receipt/1). The mask comes from a source only — the
      figure layers of a See-through run on the painting or on inputs'
      st_input_full.png (for the padded square, pass the original --painting);
      the assemble output's rig/ child from assemble with config.scene;
      a receipted matte; or an assemble-backed manifest with explicit component roles.
      background grows on the painting grid and clips declared background prop
      pixels from a classified source before inpainting on a ComfyUI
      box (--graph lama, the default: the inpaint pack's LaMa model, --model
      big-lama.pt unless named; --graph core: the checkpoint --model names, core
      nodes only), checks every node and model against /object_info before
      uploading, appends the job behind any other (never in front, nothing
      cancelled; a job still pending after --wait s is refused with its queue
      place), and pastes the result into the painting inside the mask only.
      --checkpoint-sha256 is required for background and is recorded as declared.
      foreground runs no box: the painting's pixels inside the mask, transparent
      outside. occluder runs the background route over the mask an RGBA image of
      what stands in front of the character gives (alpha above 0, on the
      painting's grid, enclosed holes filled with --holes, grown --grow px): the
      painting with the occluder inpainted away, its receipt binding the occluder.

  rig-parts build --config <config.json> --source <painting.png> --full <dir|psd>
                    [--head <dir|psd>] --out <dir> [--seam near-white|silhouette]
                    [--project core|visible] [--page-edges pot|free]
                    [--pack-shape rect|polygon] [--page-size <px>] [--loop] [--requirements <file.json>]
                    [--idle-keys ctl|direct] [--lead-in <periods>] [--seam-pairs] [--keep-stills] [--no-extremes]
                    [--alt <name>=<source>:<full>[:<head>]] [--set <name> | --all-sets]
                    [--environment <schedule.json>] [--wind-band <spec.json>]
      build-run.json (rig-run/3, STABILITY) records a run whose check completed,
      with input paths and SHA-256 digests. Its argv reproduces the check with
      the same package version, run from the --out directory.
      assemble, then rig, then check, in one process, each stage's own lines
      printed under [assemble], [rig] and [check]; the first stage that refuses
      stops the build with its own FAIL lines. The config must already carry
      bones, meshes, regions and motion — propose is not a step of build: run it,
      correct the proposal against its overlay, and write the result into the
      config. Into --out: parts/ + parts.json + recomposite_rig.png +
      ${ERROR_MAP_FILE} (assemble),
      rig/ (rig), check/ (check, with the packed build in check/build/), and with
      --loop idle.png (lossless APNG), idle-indexed.png (indexed APNG) and
      idle.gif from check/idle_frames/, then one loop: line with the three sizes
      and the two palette errors. --lead-in <n> (with --loop) encodes them
      instead from the last of n + 1 idle periods played back to back, for a
      rig whose physics does not end where rigc's render starts it. The paths it writes are cleared first. A
      green build ends with the pack line beside the spineboy yardstick and the
      three artifact paths — skeleton .json, .atlas and the packed page: the
      packed atlas is the result, the loose parts are the intermediate it was
      made from. --seam overrides config.assemble.seam, otherwise ${DEFAULT_SEAM_RULE}; --project overrides
      config.assemble.project, otherwise ${DEFAULT_PROJECT_RULE} (both as for assemble), --page-edges to ${DEFAULT_PAGE_EDGES} and
      --pack-shape to ${DEFAULT_PACK_SHAPE} (as for check; both packed builds, rig's gate
      and check's artifact, take them). --requirements is forwarded to check
      (as for check); the file's own shape is read before assemble runs, and
      its names resolve against the rig in the check, before it builds.
      Without the flag, config.requirements (a path beside the config) is
      read in its place; a flag naming other bytes than the declaration is
      BUILD_REQUIREMENTS_CONFLICT, before assemble. check.json's
      requirements.file records the path relative to <out>/check, its sha256
      and the file's keys.
      --environment is forwarded to check (as for check); the schedule is read
      by rig-c's reader before assemble runs, so a malformed one is refused,
      CHECK_ENVIRONMENT, under [assemble] before anything is assembled.
      --wind-band is forwarded to check (as for check); the spec is read before
      assemble runs, so a malformed one is refused, CHECK_WIND_BAND, under
      [assemble] before anything is assembled.
      --no-extremes is forwarded to check to skip its diagnostic renders.
      --seam-pairs and --keep-stills are forwarded to check (as for check:
      the seam split by pair on a pass too, under check/seam/; the setup-pose
      still under check/setup_still/). check's --rig and --parts are refused:
      build's check reads the rig and the parts it wrote, <out>/rig and <out>.
      build's --source is the painting assemble reads; it is handed to the
      check only when the requirements file declares setup_painting, which
      needs it (CHECK_SETUP_PAINTING_SOURCE otherwise), so the verdict is
      check --source's. Without that declaration check.json carries no
      SETUP_POSE_VS_SOURCE; run check --rig <out>/rig --parts <out> --source
      <painting> for that line.
      --idle-keys is forwarded to the rig stage (as for rig) and defaults to
      ctl; the first line names it when it is direct. A config with a
      two-bone ik over chain links the idle keys needs --idle-keys direct:
      rigc refuses the pair a control splits, and the RIG_RIGC_GREEN line
      names the flag on the command that ran.

  rig-parts compose --scene <scene.json> --out <dir> [--requirements <file.json>] [--accept <bar>[,<bar>...]] [--page-size <px>]
                    [--loop-seam-bar <channel-delta,pixels> --loop-seam-cap <loops>]
                    [--output-profile preview] [--no-extremes] [--motion-seams <request.json>]
  rig-parts compose --verify-motion-seams <compose-out> --motion-seams <request.json>
      --motion-seams publishes a bound render and its own seam verdict in
      motion-seams/. The verification mode re-reads the build and PNG bytes
      and exits 0 for a verified PASS, or 1 for FAIL, SKIP or a mismatch.
      The loop seam flags measure the composed idle in check/, as for check.
      --no-extremes omits the extra extremes renders. --output-profile preview
      also omits published idle_frames/, contact.png and motion_heat.png, and
      implies --no-extremes. The gate and check requirements still apply.
      Opt-in success prints PREVIEW or NO EXTREMES and records output_profile
      in compose-run.json. When both flags are given, preview takes precedence.
      Preview uses the stock idle render for checks, then removes it.
      Preview refuses --loop-seam-bar (COMPOSE_PREVIEW_REQUIRED_CHECK) because
      check.json binds the first and wrap PNGs that must remain in idle_frames/.
      Bind several finished characters into one rig. The scene file (spec
      "${SCENE_SPEC}") states the canvas {width, height}, an optional plate
      {image, provenance: ${PROVENANCES.join(' | ')}, note?}, the characters
      [{id, build, offset: [x, y], scale?}] — each build the --out of a green
      \`rig-parts build\` (its check/check.json PASS), each offset a
      translation from its rig px to canvas px, each scale (a positive
      number, 1 when absent) the character's size about its stage's top-left
      corner: every length it carries is scaled as Spine's loader scales a
      skeleton (bones, regions, weight binds, constraint lengths, translate
      keys), and a physics wind or gravity, which no per-character value
      can scale, is refused (SCENE_SCALE_EXACT) — and order: the draw order,
      back to front, of character ids (that character's remaining slots, in
      its own order) and "<id>:<slot>" entries, every slot exactly once.
      Paths are relative to the scene file. Every bone, slot, attachment,
      constraint, track, group and easing of a character is renamed
      "<id>:<name>" under one shared root; its images "<id>${IMAGE_SEP}<file>" (an
      atlas region cannot hold ":"). The offset is added once, to what the
      character places in root's own frame: its first-level bones, and a
      region on a slot root carries or a weight bound to root. The root is
      shared, so a character whose idle keys it, or whose constraint names it,
      is refused. The plate is a region on bone "${PLATE}" under
      root, drawn first, its image at canvas (0, 0). One idle holds every
      character's tracks; an animation beside a character's idle (its
      config's motion.animations_from) rides along as "<id>:<name>",
      prefixed as the idle is and scheduled by nothing. Refused by name, every problem at once: an id
      repeated, empty or holding ":" (or "/", "\\", a leading "."); a build
      missing a file or whose own check is not green; characters built at
      different rig_scale; a character whose parts' boxes, placed, leave the
      canvas; an order entry naming no character or slot; a slot named twice
      or never; a constraint, or a --requirements name, that names a bone of
      another character without its prefix (SCENE_NAME_PREFIXED); a plate not
      of the canvas size; idles of different durations; a key in a build's
      rig or motion compose does not know. The result is gated through
      rig-c as rig gates its own (build --profile rig-play --pack, the
      compile and the packed pages on disk); --out receives rig/ (rig.json,
      motion.json, images/) and ${SCENE_REPORT_FILE} (spec "${SCENE_REPORT_SPEC}"
      without a camera, "${SCENE_CAMERA_REPORT_SPEC}" with a camera):
      every setting, each character's offset, scale, bounds and shift (and what it
      moved),
      the plate's provenance, the declared and the composed order, only when
      it is green; then check runs over rig/ into check/, as on a rig it did
      not build (no parts.json: the seam, BREATH_VISIBLE, BLINK_NO_HOLE,
      TIP_OVER_ROOT, STILL_REGIONS_DARK and RECOMPOSITE_HOLES say SKIP and
      why), --requirements forwarded. Nothing is inferred: not the order, not
      an overlap, not a scale, not a person; the plate's provenance and the
      order are the author's and judged by nothing. --accept (or a
      character's "accept": [...] in the scene file; the two lists are
      joined, the command line's applying to every character) takes a build
      whose own check failed only the bars named — ${ACCEPTABLE_BARS.join(', ')};
      the gate, a declared requirement and an unknown name are refused
      (SCENE_ACCEPT_KNOWN). It is for looking, not shipping: the [compose]
      line and ${SCENE_REPORT_FILE} name what was accepted, and the run exits 1.
      Exit 0 when the check is PASS and nothing was accepted, 1 otherwise.

  rig-parts painting --keypoints <keypoints.json> [--person <id>] [--form standee|illustration] <painting.png>
      Before See-through: read the painting against its body-18 joints (the
      file propose --keypoints reads, measured on this painting) and refuse,
      by name, what a rig cannot be cut from. --form defaults to
      ${DEFAULT_PAINTING_FORM} (${PAINTING_FORMS.join(', ')}). Under standee,
      background is near-white (every channel above 235) or unpainted (alpha 8
      or less) ground connected to the edge; the figure is the rest; a gap is
      one background pixel on the line between two joints.
      PAINTING_BACKGROUND_PLAIN (a border pixel that is not ground),
      PAINTING_JOINTS_STATED (a wrist, knee or ankle not observed, or a hip
      neither observed nor occluded with a position), PAINTING_JOINT_ON_FIGURE
      (an observed joint, or an occluded hip, on the background),
      PAINTING_ARM_CLEAR (no gap from a wrist to its hip),
      PAINTING_HANDS_APART (none between the wrists), PAINTING_LEGS_APART
      (none between the knees, or the ankles). Under --form illustration (a
      framed illustration with a painted room or a figure cut by the crop),
      the source, keypoint canvas and bounds checks still run,
      PAINTING_JOINTS_STATED requires at least one joint with a position and
      PAINTING_JOINT_ON_FIGURE requires every stated joint's pixel to be
      painted (alpha above 8); the standee border, 8-joint and gap rules do
      not apply and print SKIP with the reason, never PASS. Prints the
      figure, every joint and every gap or SKIP line; writes nothing.
      docs/PAINTING.md says why each one matters. Exit 0 PASS, 1 refused.

  rig-parts guide <RULE | §<n> | §<n>.<m> | §<n>.<m>.<k>>
      Print a slice of ${GUIDE_DOC}, the guide this package ships, read
      from the installed file at the moment of the call; nothing is kept
      apart from it. Every FAIL line ends with the command that prints its
      rule's row: "(see rig-parts guide <RULE>)". guide <RULE> prints
      "docs/AUTHORING.md §<addr>, line <N> — under "<heading>"" and the one
      row naming the rule; a refusal and the bar it enforces (CHECK_<LINE>
      and <LINE>) print one after the other, joined by "paired with
      <OTHER>:". A name no row holds is refused on stderr
      (GUIDE_RULE_KNOWN), with the three nearest names the guide holds,
      and nothing printed in their place. guide §<n> prints section n,
      after its subsections' numbers and sizes in KB; §<n>.<m>
      is the m-th ### heading under it and §<n>.<m>.<k> the k-th #### under
      that, counted as the file stands (the headings carry no number), and
      §<n>.<m> lists its ####s as §<n> lists its ###s. Exit 0 printed, 1
      refused, 2 usage.

  rig-parts --version
  rig-parts --help

${later.length === 0 ? '' : `not implemented in this version (each exits 2):\n${later.map(([name, what]) => `  ${name.padEnd(9)} ${what}`).join('\n')}\n\n`}exit codes: 0 done, 1 input refused (FAIL lines name every reason), 2 usage or not implemented
`;
}
