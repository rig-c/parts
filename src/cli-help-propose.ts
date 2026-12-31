export function proposeHelp(values: {
  FRINGE_STEP_PX: number;
  HIP_MIN_FRACTION: number;
  BASIS_FILE: string;
  BASIS_SPEC: string;
  BUST_LANDMARKS_PROVENANCE_SUFFIX: string;
  KEYPOINTS_SPEC: string;
  WRIST_ON_PART_PX: number;
  FIGURE_GRID_DIVISOR: number;
  BUST_LANDMARKS_ACT_SCHEMA: string;
  BUST_LANDMARKS_COMMENT_ACT_SCHEMA: string;
  BUST_LANDMARKS_PROVENANCE_SPEC: string;
}): string {
  return `  rig-parts propose --parts <dir> --source <painting.png> --out <dir> [--compare <config.json>]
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
      no lower than the chin) that drifts more than ${values.FRINGE_STEP_PX} px plus a pixel's
      rounding across the head's down axis (the eye line's perpendicular), for a
      hip that is not below the chest, for a hip above ${values.HIP_MIN_FRACTION} of the figure's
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
      counts the three apart with the roles. Writes <out>/${values.BASIS_FILE} beside
      the proposal (spec "${values.BASIS_SPEC}"): per proposed bone, what its origin
      and its stated tip rest on — a joint (with its state and score as the
      file declared them), a measurement off a part, a ratio with its
      constants, or other bones — and under --compare whether the config's
      bone differs (origin, tip, parent; how far, in px). No confidence is
      computed. It prints "wrote ${values.BASIS_FILE} (…)" after the coverage lines.

  rig-parts propose … (--bust-landmarks <landmarks.json> | --no-bust <reason>)
      Draft the chest-holding topwear as contour. Landmark JSON declares apex_r,
      apex_l and optional cleavage in rig pixels. Without cleavage, intersect
      their segment with the neck-to-hip midline. --no-bust needs a stated reason.
      A record <landmarks.json>${values.BUST_LANDMARKS_PROVENANCE_SUFFIX} beside the file (bust-landmarks
      writes one) must name the drafted chest carrier and the file's own
      sha256; a pending shape in it needs --write-config, which writes it with
      the points and marks the record applied.
  rig-parts propose … [--keypoints <keypoints.json> [--person <id>] [--wrist-snap <px>]]
      Read the figure's pose from one explicit file (spec "${values.KEYPOINTS_SPEC}"):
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
      ${values.WRIST_ON_PART_PX} px of its art (the larger of the x and y gaps); when a hanging
      arm's wrist lands off its arm layer (e.g. on a skirt below the hand), the
      sleeve chain's tip is placed at the bottom extent of the arm layer, the
      elbow cut comes from the limb chain, and a PROPOSE_WRIST_OFF_LAYER note
      names the layer it landed on (issue #491).
      --wrist-snap <px>, an integer above ${values.WRIST_ON_PART_PX}, binds a wrist on no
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
      figure, the default: round(H / ${values.FIGURE_GRID_DIVISOR}) rig px for every lattice, H the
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
      coverage lines after them; no ${values.BASIS_FILE}, as nothing is proposed (takes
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
      ${values.BUST_LANDMARKS_ACT_SCHEMA} act, or of the one chest-landmarks carrier of a
      ${values.BUST_LANDMARKS_COMMENT_ACT_SCHEMA} comment-only act (its file must equal the act's
      source.model), and <out>${values.BUST_LANDMARKS_PROVENANCE_SUFFIX} beside it (spec
      "${values.BUST_LANDMARKS_PROVENANCE_SPEC}": the act's schema, id and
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

`;
}
