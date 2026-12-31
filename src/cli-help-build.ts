export function buildHelp(values: {
  ERROR_MAP_FILE: string;
  RUN_STAMP_FILE: string;
  RUN_STAMP_SPEC: string;
  HOLES_LISTED: number;
  DEFAULT_SEAM_RULE: string;
  DEFAULT_PROJECT_RULE: string;
  DEFAULT_PAGE_EDGES: string;
  DEFAULT_PACK_SHAPE: string;
}): string {
  return `  rig-parts assemble --source <painting.png> --full <dir|psd> [--head <dir|psd>]
                       --config <config.json> (--out <dir> | --emit-fill-masks <dir>)
                       [--seam near-white|silhouette]
                       [--project core|visible] [--alt <name>=<source>:<full>[:<head>]]
                       [--requirements <file.json>]
      With cut_material declared, records original source edges bound to emitted parts for check.
      With pinholes.required: true declared, refuses every pinhole of the flat parts
      stack by name, ASSEMBLE_PINHOLES, before writing; otherwise prints its SKIP line.
      Merge the full-body and head-crop See-through runs into rig-space parts:
      <out>/rig/parts/<name>.png (each cropped to its alpha box), <out>/rig/parts.json,
      <out>/render/recomposite_rig.png, <out>/render/${values.ERROR_MAP_FILE} (the error
      map: uncovered error px red, covered error px blue, the rest the painting in
      light grey) and <out>/${values.RUN_STAMP_FILE} (spec "${values.RUN_STAMP_SPEC}"). Reads config.seethrough.head_box and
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
      largest ${values.HOLES_LISTED}, each \`uncovered hole N: <px> px at x,y wxh (between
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
      --seam overrides config.assemble.seam, otherwise ${values.DEFAULT_SEAM_RULE}. --project says where a layer takes
      the painting's pixel: core (the reference's) erodes every layer's top-most
      opaque area by 5x5 first, so a part a few pixels wide takes none; visible
      erodes only along a rim where a later layer is in front, and resolves the
      parts' edges from the painting (the line and coverage where two parts
      meet, issue #953). --project overrides config.assemble.project, otherwise
      ${values.DEFAULT_PROJECT_RULE}.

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
      ${values.ERROR_MAP_FILE} (assemble),
      rig/ (rig), check/ (check, with the packed build in check/build/), and with
      --loop idle.png (lossless APNG), idle-indexed.png (indexed APNG) and
      idle.gif from check/idle_frames/, then one loop: line with the three sizes
      and the two palette errors. --lead-in <n> (with --loop) encodes them
      instead from the last of n + 1 idle periods played back to back, for a
      rig whose physics does not end where rigc's render starts it. The paths it writes are cleared first. A
      green build ends with the pack line beside the spineboy yardstick and the
      three artifact paths — skeleton .json, .atlas and the packed page: the
      packed atlas is the result, the loose parts are the intermediate it was
      made from. --seam overrides config.assemble.seam, otherwise ${values.DEFAULT_SEAM_RULE}; --project overrides
      config.assemble.project, otherwise ${values.DEFAULT_PROJECT_RULE} (both as for assemble), --page-edges to ${values.DEFAULT_PAGE_EDGES} and
      --pack-shape to ${values.DEFAULT_PACK_SHAPE} (as for check; both packed builds, rig's gate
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

`;
}
