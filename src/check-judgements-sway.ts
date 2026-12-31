import { partBoxProblems } from './check-judgements-boxes.ts';
import { swayRefusal } from './check-idle.ts';
import type { CheckInputs } from './check-inputs.ts';
import { isRecord } from './check-motion.ts';
import type { VisibleSwayRequest } from './requirements.ts';
import { checkSlotParts } from './checkrow.ts';
import { cropToSpineY } from './coords.ts';

/** Resolve one default-skin drawing to its world-space tip and root bands. */
export function bindSway(tipRootBands: typeof import('./instruments.ts').tipRootBands) {
  function resolveVisibleSwaySubject(inp: Pick<CheckInputs, 'rig' | 'parts' | 'stage' | 'composedCharacters'>, request: VisibleSwayRequest, rises: readonly string[]) {
    const object = 'requirements.visible_sway ' + JSON.stringify(request);
    const fail = (detail: string): never => swayRefusal('CHECK_VISIBLE_SWAY_SUBJECT', object, detail);
    const chars = inp.composedCharacters ?? [];
    const owners = chars.filter(c => c.id === request.character);
    if (chars.length > 0 && owners.length !== 1) fail('requires exactly one composed character by its explicit instance id');
    if (chars.length === 0 && request.character !== undefined) fail('the build has no matching composed character instance');
    const owner = owners[0];
    const parts = owner?.parts ?? inp.parts;
    if (parts === null) return fail('requires a parts manifest for the selected build');
    const matches = Array.isArray(parts.parts) ? parts.parts.filter(p => p?.name === request.part) : [];
    if (matches.length !== 1) fail('the selected part is missing or ambiguous in its manifest');
    const [problem] = partBoxProblems(parts, 'manifest');
    if (problem !== undefined) return fail(`${problem.object}: ${problem.detail}`);
    const [part] = matches;
    const qualified = (name: string): string => owner === undefined ? name : `${owner.id}:${name}`;
    const slot = qualified(request.slot), attachment = qualified(request.attachment), partName = qualified(request.part);
    const slots = Array.isArray(inp.rig.slots) ? inp.rig.slots.filter(isRecord).filter(x => x.name === slot) : [];
    const skins = isRecord(inp.rig.skins) && isRecord(inp.rig.skins.default) ? inp.rig.skins.default : {};
    const drawings = Object.hasOwn(skins, slot) ? skins[slot] : undefined;
    if (slots.length !== 1 || !isRecord(drawings)) return fail('the selected slot is missing or ambiguous in the default skin');
    const images = Object.entries(drawings).filter(([key, value]) => isRecord(value) && (value.name ?? key) === attachment);
    if (images.length !== 1) return fail('the selected attachment is missing or ambiguous in the selected slot');
    const [[key, image]] = images;
    const chosen = { skins: { default: { [slot]: { [key]: image } } } };
    const mapped = checkSlotParts(chosen, parts.parts.map(p => qualified(p.name)), parts.alternates?.map(a => a.name));
    if (mapped.get(slot) !== partName) return fail('the selected default-skin attachment does not uniquely draw the selected manifest part');
    const scale = owner?.scale ?? 1;
    const stage = owner === undefined ? inp.stage : {
      x: inp.stage.x + owner.offset[0],
      y: inp.stage.y + cropToSpineY(owner.offset[1] + scale * owner.parts.rig_size[1], inp.stage.height),
      width: scale * owner.parts.rig_size[0],
      height: scale * owner.parts.rig_size[1],
    };
    const box = { x: part.x * scale, y: part.y * scale, w: part.w * scale, h: part.h * scale };
    const toward = rises.includes(partName) || owner?.forwardedExceptions?.rises.includes(partName) ? 'up' : 'down';
    return { slot, attachment, attachmentKey: key, bands: tipRootBands(box, stage, toward) };
  }

  return resolveVisibleSwaySubject;
}
