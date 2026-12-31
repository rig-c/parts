export function checkHelp(values: {
  PARTS_HOME_SENTENCE: string;
  NO_PARTS_SENTENCE: string;
  SEAM_MEAN_BAR: number;
  SEAM_PX_BAR: number;
  SEAM_PX_LEVEL: number;
  TEXTURE_STRETCH_CEILING: number;
  RIGC_GEOMETRY_VERSION: string;
  SOURCE_SENTENCE: string;
  SPINEBOY_YARDSTICK: string;
  DEFAULT_PAGE_EDGES: string;
  DEFAULT_PACK_SHAPE: string;
  PACK_PAGE_SIZE: string;
  REQUIREMENTS_SENTENCE: string;
}): string {
  return `  rig-parts check-parts --parts <dir> --out <dir> [--json]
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
      ${values.PARTS_HOME_SENTENCE}; ${values.NO_PARTS_SENTENCE}.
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
      |d| <= ${values.SEAM_MEAN_BAR.toFixed(1)} with <= ${values.SEAM_PX_BAR} rig px over ${values.SEAM_PX_LEVEL} (the frame pixels over ${values.SEAM_PX_LEVEL}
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
      rest length, max(ratio, 1/ratio) <= ${values.TEXTURE_STRETCH_CEILING}; the worst
      triangle is named by slot, triangle, vertices, edge and frame).
      Needs rig-c ${values.RIGC_GEOMETRY_VERSION} or later, whose render writes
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
      128 or less, holes). ${values.SOURCE_SENTENCE}; a painting that is not this
      rig's is refused, CHECK_SOURCE_SIZE, before anything is built. Prints the pack line
      beside the spineboy yardstick (${values.SPINEBOY_YARDSTICK}), a reference and not
      a bar. Exit 0 on PASS, 1 on FAIL — every FAIL line names the bar, the value
      and the value required.
      --page-edges is handed to rigc verbatim and defaults to ${values.DEFAULT_PAGE_EDGES}: the
      least-area page the parts need (on the two public examples, rect, 967x1338
      and 479x1166, where pot writes 1024x2048 and 512x2048), at the cost rigc
      states — region attachments sample within 1 LSB of the loose build
      rather than exactly (measured on both examples: every idle frame within
      1 level of the pot build's; AUTHORING §5, Page edges). pot is a power of two on both edges, for a consumer
      that mipmaps or repeats the page (the atlas declares filter Linear,
      Linear and no repeat). rigc's pack line carries ", page edges free" under
      free; a line that disagrees with the value passed, or a pot page that is
      not a power of two, is refused, CHECK_PACK_PAGE_EDGES.
      --pack-shape is handed to rigc verbatim and defaults to ${values.DEFAULT_PACK_SHAPE}:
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
      integer, refused as ${values.PACK_PAGE_SIZE} otherwise; rigc's default when
      absent) and recorded as check.json's pack_mode.page_size.
      ${values.REQUIREMENTS_SENTENCE} (AUTHORING §7, Declared requirements). It is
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

`;
}
