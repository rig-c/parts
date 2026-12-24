/** A type-derived census catches newly introduced string/file fields before fixtures omit them. */
import ts from 'typescript-api';
import { join } from 'node:path';

// Every string-bearing leaf is classified, including identity/provenance strings.
// Image membership itself is checked against the fully populated fixture.
const PART_STRING_FIELDS = [
  'cut_from',
  'depth.image',
  'depth.near',
  'depth.sources[].from',
  'depth.sources[].image',
  'depth.sources[].reading.relation',
  'depth.sources[].sha256',
  'fringe_pushed_back[].part',
  'from',
  'limb.band.upper',
  'limb.bone',
  'limb.cap.edge',
  'limb.cap.image_layer',
  'limb.cap.shape',
  'limb.hybrid.part',
  'limb.hybrid.upper',
  'limb.joint',
  'limb.name',
  'limb.of',
  'name',
  'provenance.automatic[].stage',
  'provenance.depth.kind',
  'provenance.depth.values[].bone',
  'provenance.depth.values[].group',
  // Historical edit identity, author label and hashes; not current asset paths.
  'provenance.edited_part.edit',
  'provenance.edited_part.receipt.editor',
  'provenance.edited_part.receipt.from_sha256',
  'provenance.edited_part.receipt.part',
  'provenance.edited_part.receipt.producer.checkpoint_sha256',
  'provenance.edited_part.receipt.producer.graph_sha256',
  'provenance.edited_part.receipt.producer.model',
  'provenance.edited_part.receipt.producer.script_sha256',
  'provenance.edited_part.receipt.producer.tool',
  'provenance.edited_part.receipt.sha256',
  'provenance.edits[].edit',
  // The source-state map beside a recorded part (#1473): a file in parts/, bound by its hash.
  'source_state_map.image',
  'source_state_map.sha256',
  // Original run-qualified layer identities and the part names they overlap.
  'source_overlaps[].front',
  'source_overlaps[].source_layers[]',
  'source_visibility.source_layers[]',
  'taken_layers[].prompt_id',
  'taken_layers[].run',
  'taken_layers[].run_dir',
  'taken_layers[].split.image',
  'taken_layers[].split.sha256',
  'taken_layers[].st_input',
  'taken_layers[].tag',
  'taken_layers[].transport.after_rgba_sha256',
  'taken_layers[].transport.before_rgba_sha256',
  'taken_layers[].transport.filter',
  'taken_layers[].transport.input_rgba_sha256',
];
// These paths describe the original config's author inputs. PartsFile consumers
// retain the receipt without reopening those inputs or relocating them into parts/.
const PART_HISTORICAL_EDIT_PATH_FIELDS = [
  'provenance.edited_part.dir',
  'provenance.edited_part.receipt.file',
];
const OTHER_STRING_FIELDS = [
  'alternates[].base_anchor.*.axes[]',
  'alternates[].base_anchor.*.paired[]',
  'alternates[].cut_ownership[].edit',
  'alternates[].cut_ownership[].from',
  'alternates[].cut_ownership[].into',
  'alternates[].cut_ownership[].under_plate.mask_sha256',
  'alternates[].cut_ownership[].under_plate.occluder_sha256',
  'alternates[].cut_ownership[].under_plate.output_sha256',
  'alternates[].cut_ownership[].under_plate.painting_sha256',
  'alternates[].cut_ownership[].under_plate.receipt',
  'alternates[].cut_ownership[].under_plate.receipt_sha256',
  'alternates[].front[]',
  'alternates[].hides[]',
  'alternates[].name',
  'alternates[].parts[]',
  'alternates[].recomposite.holes[].borders[].part',
  'alternates[].scene.figure_mask',
  'alternates[].slots.*',
  'assembly_config.fields[].name',
  'assembly_config.fields[].sha256',
  'assembly_config.sha256',
  'cut_ownership[].edit',
  'cut_ownership[].from',
  'cut_ownership[].into',
  'cut_ownership[].under_plate.mask_sha256',
  'cut_ownership[].under_plate.occluder_sha256',
  'cut_ownership[].under_plate.output_sha256',
  'cut_ownership[].under_plate.painting_sha256',
  'cut_ownership[].under_plate.receipt',
  'cut_ownership[].under_plate.receipt_sha256',
  'motion_seams[].neighbour',
  'motion_seams[].part',
  'occluder_grow[].image',
  'occluder_guard[].image',
  'occluder_plates[].mask_sha256',
  'occluder_plates[].occluder_sha256',
  'occluder_plates[].output_sha256',
  'occluder_plates[].painting_sha256',
  'occluder_plates[].receipt',
  'occluder_plates[].receipt_sha256',
  'painting_in_rig.path',
  'painting_in_rig.resample',
  'painting_in_rig.sha256',
  'recomposite.holes[].borders[].part',
  // Local JSON lineage record. Rig verifies it separately from PNG membership.
  'replacement_record',
  'scene.figure_mask',
];

export function partsStringFieldFaults(root: string): string[] {
  const file = join(root, 'src/parts.ts');
  const program = ts.createProgram([file], { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, skipLibCheck: true, strict: true });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  const declaration = source?.statements.find(node => ts.isInterfaceDeclaration(node) && node.name.text === 'PartsFile');
  if (declaration === undefined) throw new Error('PartsFile declaration is absent');
  const leaves = new Set<string>();
  const walk = (type: ts.Type, path: string, parents: ReadonlySet<ts.Type>): void => {
    if (type.isUnion() || type.isIntersection()) {
      for (const member of type.types) walk(member, path, parents);
      return;
    }
    if (type.flags & ts.TypeFlags.StringLike) { leaves.add(path); return; }
    if (!(type.flags & ts.TypeFlags.Object) || parents.has(type)) return;
    const seen = new Set(parents).add(type);
    if (checker.isArrayType(type) || checker.isTupleType(type)) {
      for (const member of checker.getTypeArguments(type as ts.TypeReference)) walk(member, `${path}[]`, seen);
      return;
    }
    const index = checker.getIndexTypeOfType(type, ts.IndexKind.String);
    if (index !== undefined) walk(index, `${path}.*`, seen);
    for (const property of type.getProperties()) {
      const at = property.valueDeclaration ?? property.declarations?.[0];
      if (at !== undefined) walk(checker.getTypeOfSymbolAtLocation(property, at), path === '' ? property.name : `${path}.${property.name}`, seen);
    }
  };
  walk(checker.getTypeAtLocation(declaration), '', new Set());
  const classified = new Set([
    ...OTHER_STRING_FIELDS,
    ...[...PART_STRING_FIELDS, ...PART_HISTORICAL_EDIT_PATH_FIELDS].flatMap(field => [`parts[].${field}`, `alternates[].records[].${field}`]),
  ]);
  return [...[...leaves].filter(field => !classified.has(field)).map(field => `unclassified string/file field ${field}`),
    ...[...classified].filter(field => !leaves.has(field)).map(field => `classified field disappeared ${field}`)].sort();
}
