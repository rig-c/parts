export function rigHelp(values: {
  RUN_STAMP_FILE: string;
  RUN_STAMP_SPEC: string;
  MESH_DRAFT_REPORT: string;
  MESH_DRAFT_SPEC: string;
  TOLERANCE_FIGURE_DIVISOR: number;
  FIGURE_GRID_DIVISOR: number;
  DUST_MAX_PX: number;
  DUST_MAX_SHARE: number;
  IDLE_BOUND_PX: number;
  BEND_DEGREES: number;
  BEND_WORST_SHARE: number;
  PROVENANCE_FILE: string;
  REMESH_SPEC: string;
  INPUT_CHECK_FILE: string;
  INPUT_CHECK_SPEC: string;
  RETUNE_FILE: string;
  RETUNE_SPEC: string;
}): string {
  return `  rig-parts compare --left <file> --right <file> [--map <bonemap.json>]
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
      motion.json, mesh_report.json and ${values.RUN_STAMP_FILE} (spec "${values.RUN_STAMP_SPEC}") only when it is green. Prints one line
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
      replaced, every other byte as read — and ${values.MESH_DRAFT_REPORT} (spec
      "${values.MESH_DRAFT_SPEC}": the rules, both checks' bars, and per part its
      lattice and candidate triangles and overdraw, the five readings, each
      with its margin to its line, and the note). H is the height of the union of the parts' boxes; the candidate is
      contour {tolerance T, margin T, spacing S, maxEdge S, stray} with
      T = max(1, round(H / ${values.TOLERANCE_FIGURE_DIVISOR})) and S = round(H / ${values.FIGURE_GRID_DIVISOR}) (a figure whose S is 0 is
      refused, MESH_DRAFT_FIGURE), stray the largest dust island (at most
      ${values.DUST_MAX_PX} px and ${values.DUST_MAX_SHARE * 100} % of the part's art); a part with any other extra island
      keeps its lattice. The config as written must build and check PASS first
      (MESH_DRAFT_LATTICE_GREEN). Then each candidate is held to its lattice:
      every check bar that reads the part passes on the drafted rig; within
      ${values.IDLE_BOUND_PX} rig px of the lattice over the idle; at the bend set (every chain
      link the part's segments name turned ${values.BEND_DEGREES} degrees, both ways) no more
      inverted triangles than the lattice and the worst sample within
      ${values.BEND_WORST_SHARE * 100} % of the lattice's, both against a denser lattice of the same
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
      (REMESH_CHECK_HELD). --out receives the revision and ${values.PROVENANCE_FILE}
      (spec "${values.REMESH_SPEC}": the request, both versions, every input file's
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
      --record-input-check writes ${values.INPUT_CHECK_FILE} into --out beside
      ${values.PROVENANCE_FILE} (spec "${values.INPUT_CHECK_SPEC}": both versions — rigc's
      whole --version output — the pack mode, the requirements file's path and
      SHA-256, the rig and parts directories as resolved with every file's
      SHA-256 — every file under --rig, parts.json and every file under
      parts/ — and the input's check side as ${values.PROVENANCE_FILE} carries it).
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
      (RETUNE_CHECK_HELD). --out receives the revision and ${values.RETUNE_FILE}
      (spec "${values.RETUNE_SPEC}": the request, both versions, every input file's
      SHA-256, what was held, which constraint fields and idle tracks changed,
      both checks and their scope) — no path and no clock, so the same request
      writes the same bytes. Prints what changed and a hash table of every file.
      --record-input-check and --input-check are remesh's (one record format,
      one binding; a record either command wrote serves the other over the
      same input), refused as RETUNE_INPUT_CHECK_BOUND,
      RETUNE_INPUT_CHECK_FILE and RETUNE_INPUT_CHECK_MOVED.

`;
}
