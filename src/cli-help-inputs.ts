export function inputsHelp(values: {
  DIFF_DRAFTS_SPEC: string;
}): string {
  return `  rig-parts edited-part --config <config.json> --part <name> --file <edited.png> --from <assembled.png> (--producer <json> | --editor <text>) [--parts <parts.json>] [--rig-config <config.json>]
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
      Compare two assemble or build outputs and write ${values.DIFF_DRAFTS_SPEC} JSON:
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

`;
}
