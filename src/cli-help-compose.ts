export function composeHelp(values: {
  SCENE_SPEC: string;
  PROVENANCES: readonly string[];
  IMAGE_SEP: string;
  PLATE: string;
  SCENE_REPORT_FILE: string;
  SCENE_REPORT_SPEC: string;
  SCENE_CAMERA_REPORT_SPEC: string;
  ACCEPTABLE_BARS: readonly string[];
  DEFAULT_PAINTING_FORM: string;
  PAINTING_FORMS: readonly string[];
  GUIDE_DOC: string;
}): string {
  return `  rig-parts compose --scene <scene.json> --out <dir> [--requirements <file.json>] [--accept <bar>[,<bar>...]] [--page-size <px>]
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
      "${values.SCENE_SPEC}") states the canvas {width, height}, an optional plate
      {image, provenance: ${values.PROVENANCES.join(' | ')}, note?}, the characters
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
      "<id>:<name>" under one shared root; its images "<id>${values.IMAGE_SEP}<file>" (an
      atlas region cannot hold ":"). The offset is added once, to what the
      character places in root's own frame: its first-level bones, and a
      region on a slot root carries or a weight bound to root. The root is
      shared, so a character whose idle keys it, or whose constraint names it,
      is refused. The plate is a region on bone "${values.PLATE}" under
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
      motion.json, images/) and ${values.SCENE_REPORT_FILE} (spec "${values.SCENE_REPORT_SPEC}"
      without a camera, "${values.SCENE_CAMERA_REPORT_SPEC}" with a camera):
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
      whose own check failed only the bars named — ${values.ACCEPTABLE_BARS.join(', ')};
      the gate, a declared requirement and an unknown name are refused
      (SCENE_ACCEPT_KNOWN). It is for looking, not shipping: the [compose]
      line and ${values.SCENE_REPORT_FILE} name what was accepted, and the run exits 1.
      Exit 0 when the check is PASS and nothing was accepted, 1 otherwise.

  rig-parts painting --keypoints <keypoints.json> [--person <id>] [--form standee|illustration] <painting.png>
      Before See-through: read the painting against its body-18 joints (the
      file propose --keypoints reads, measured on this painting) and refuse,
      by name, what a rig cannot be cut from. --form defaults to
      ${values.DEFAULT_PAINTING_FORM} (${values.PAINTING_FORMS.join(', ')}). Under standee,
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
      Print a slice of ${values.GUIDE_DOC}, the guide this package ships, read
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

`;
}
