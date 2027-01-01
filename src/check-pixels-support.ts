import { checkRow } from './checkrow.ts';
import { refuseIfAny } from './errors.ts';

export interface SeamSupportUnavailable {
  code: 'RENDERER_API_UNAVAILABLE' | 'SOURCE_RIG_UNREADABLE' | 'SOURCE_SKIN_UNSUPPORTED' |
    'SOURCE_ATTACHMENT_MISSING' | 'SOURCE_ATTACHMENT_AMBIGUOUS' | 'SOURCE_MAPPING_UNSUPPORTED' |
    'SOURCE_IMAGE_UNREADABLE' | 'POSE_EXPORT_UNREADABLE' | 'POSE_MISMATCH' |
    'POSE_ATTACHMENT_MISSING' | 'RASTER_READ_UNAVAILABLE';
  slot?: string;
  attachment?: string;
  feature?: 'clipping' | 'sequence-or-non-image-attachment';
}

export class SeamSupportError extends Error {
  constructor(readonly reason: SeamSupportUnavailable) { super(reason.code); }
}

/** Sort object keys only; array order is part of UV/topology/weight semantics. */
export function seamSourceValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(seamSourceValue);
  if (isRecord(value)) return Object.fromEntries(Object.keys(value).sort().map(k => [k, seamSourceValue(value[k])]));
  return value;
}

/**
 * One semantic drawing identity, never an atlas or a frame ordinal. Source
 * UVs, triangles, weights and all other declared attachment fields stay in the
 * signature. Only the image path is replaced by its resolved OWN image content;
 * page UVs, packed page bytes, and piece bookkeeping are not arguments.
 */
export function seamDrawingSignature(input: {
  slot: string; attachment: string; source: Record<string, unknown>;
  image: { width: number; height: number; rgba_sha256: string };
  vertices: readonly number[]; color: readonly number[];
}): string {
  const source = Object.fromEntries(Object.entries(input.source).filter(([key]) => key !== 'image'));
  return JSON.stringify(seamSourceValue({ slot: input.slot, attachment: input.attachment, source, image: input.image, vertices: input.vertices, color: input.color }));
}

/** The image mapping supported by seam and boundary-colour source readers. */
export function seamImageSource(source: unknown): source is Record<string, unknown> & { image: string } {
  if (!isRecord(source)) return false;
  const type = own(source, 'type');
  const image = own(source, 'image');
  return ['region', 'mesh'].includes(typeof type === 'string' ? type : 'region') &&
    typeof image === 'string' && image.length > 0 && own(source, 'sequence') === undefined;
}

/** Resolve only the actually selected default-skin identity, not a filename suffix. */
export function seamSourceAttachment(rig: Record<string, unknown>, slot: string, attachment: string): Record<string, unknown> {
  const skins = own(rig, 'skins');
  const skin = isRecord(skins) ? own(skins, 'default') : undefined;
  if (!isRecord(skin)) throw new SeamSupportError({ code: 'SOURCE_SKIN_UNSUPPORTED', slot, attachment });
  const drawings = own(skin, slot);
  const matches = Object.entries(isRecord(drawings) ? drawings : {}).filter(([key, value]) => {
    if (!isRecord(value)) return false;
    const name = own(value, 'name');
    return (typeof name === 'string' ? name : key) === attachment;
  });
  if (matches.length !== 1) throw new SeamSupportError({ code: matches.length === 0 ? 'SOURCE_ATTACHMENT_MISSING' : 'SOURCE_ATTACHMENT_AMBIGUOUS', slot, attachment });
  const source = matches[0][1];
  if (!seamImageSource(source)) {
    throw new SeamSupportError({ code: 'SOURCE_MAPPING_UNSUPPORTED', slot, attachment, feature: 'sequence-or-non-image-attachment' });
  }
  return source;
}

/** #705: ordered contributor identities on the fixed source grid, before residuals. */
export interface SeamSupport {
  reference: Int32Array;
  posed: Int32Array;
  referenceDepth: Uint8Array;
  posedDepth: Uint8Array;
  unavailable?: SeamSupportUnavailable;
  drawings?: Array<{ scope: 'reference' | 'posed'; name: string; identity: string; order: number; geometry: string; art: string; source_png_sha256?: string }>;
}

export interface SeamEffects {
  mask: Uint8Array;
  /** Indices into SEAM_EFFECT_REASONS, used only for the raw pair audit. */
  cellReasons: Uint8Array;
  reasons: { reference_changed: number; posed_changed: number; no_art_or_singleton: number; unavailable: number; inherited: number };
  changes: Array<{ scope: 'reference' | 'posed'; drawing: string; reasons: string[] }>;
}

export const SEAM_EFFECT_REASONS = ['reference_changed', 'posed_changed', 'no_art_or_singleton', 'unavailable', 'inherited'] as const;

/** Exact stack equality proves inheritance; missing/singleton provenance never proves exclusion. */
export function seamEffectSelection(base: SeamSupport, selected: SeamSupport): SeamEffects {
  const n = base.reference.length;
  if ([base.posed, base.referenceDepth, base.posedDepth, selected.reference, selected.posed, selected.referenceDepth, selected.posedDepth].some(a => a.length !== n)) {
    refuseIfAny([{ code: 'CHECK_SEAM_SUPPORT', object: 'the alternate effect grid', detail: 'does not have the base source grid size' }]);
  }
  const mask = new Uint8Array(n), cellReasons = new Uint8Array(n);
  const reasons: SeamEffects['reasons'] = { reference_changed: 0, posed_changed: 0, no_art_or_singleton: 0, unavailable: 0, inherited: 0 };
  // Resolve the audit codes once per grid. The first matching reason owns the cell.
  if (base.unavailable !== undefined || selected.unavailable !== undefined) {
    mask.fill(1);
    cellReasons.fill(SEAM_EFFECT_REASONS.indexOf('unavailable'));
    reasons.unavailable = n;
  } else {
    const reference = SEAM_EFFECT_REASONS.indexOf('reference_changed');
    const posed = SEAM_EFFECT_REASONS.indexOf('posed_changed');
    const singleton = SEAM_EFFECT_REASONS.indexOf('no_art_or_singleton');
    const inherited = SEAM_EFFECT_REASONS.indexOf('inherited');
    for (let q = 0; q < n; q++) {
      if (base.reference[q] !== selected.reference[q]) {
        reasons.reference_changed++;
        cellReasons[q] = reference;
      } else if (base.posed[q] !== selected.posed[q]) {
        reasons.posed_changed++;
        cellReasons[q] = posed;
      } else if (base.referenceDepth[q] < 2 || selected.referenceDepth[q] < 2) {
        reasons.no_art_or_singleton++;
        cellReasons[q] = singleton;
      } else {
        reasons.inherited++;
        cellReasons[q] = inherited;
        continue;
      }
      mask[q] = 1;
    }
  }
  const changes: SeamEffects['changes'] = [];
  const before = base.drawings ?? [], after = selected.drawings ?? [];
  for (const scope of ['reference', 'posed'] as const) {
    const names = [...new Set([...before, ...after].filter(d => d.scope === scope).map(d => d.name))];
    for (const name of names) {
      const b = before.find(d => d.scope === scope && d.name === name), a = after.find(d => d.scope === scope && d.name === name);
      const fields = b === undefined ? ['added'] : a === undefined ? ['hidden/removed'] :
        (['identity', 'order', 'geometry', 'art'] as const).filter(k => b[k] !== a[k]);
      if (fields.length > 0) changes.push({ ...checkRow('seam_scope.changes', 'rig', false, []), scope, drawing: name, reasons: fields });
    }
  }
  return { mask, cellReasons, reasons, changes };
}

/** Collision-free interning: a stack is its exact preceding stack and drawing identity. */
export class SeamStacks {
  private readonly signatures = new Map<string, number>();
  private readonly links = new Map<string, number>();
  append(previous: number, signature: string): number {
    let drawing = this.signatures.get(signature);
    if (drawing === undefined) { drawing = this.signatures.size + 1; this.signatures.set(signature, drawing); }
    const key = `${previous},${drawing}`;
    let id = this.links.get(key);
    if (id === undefined) {
      id = this.links.size + 1;
      if (id > 0x7fffffff) refuseIfAny([{ code: 'CHECK_SEAM_SUPPORT', object: 'the contributor stack', detail: 'exceeds the signed 32-bit index domain' }]);
      this.links.set(key, id);
    }
    return id;
  }
}


function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function own(record: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
