import { PartsError, type Problem } from './errors.ts';
import {
  DIFF_DRAFTS_SPEC, type DiffDraftBox, type DiffDraftPart, type DiffDraftPartInput, type DiffDraftPartSide,
  type DiffDraftsReport, type DiffDraftSideInput, type DiffDraftsSummary,
} from './diffdrafts-contract.ts';
import { compareRigPixels, cropPixelsEqual } from './diffdrafts-pixels.ts';
import { hasOwnFields, validateSideInput, validRigSize } from './diffdrafts-input.ts';

function hasOwnRigSize(side: DiffDraftSideInput): boolean {
  return hasOwnFields(side, ['rigSize']) && validRigSize(side.rigSize);
}

/** Pure measurement over two already-read assemble outputs. */
export function measureDiffDrafts(left: DiffDraftSideInput, right: DiffDraftSideInput): DiffDraftsReport {
  const problems: Problem[] = [];
  validateSideInput(left, 'left', problems);
  validateSideInput(right, 'right', problems);
  if (
    hasOwnRigSize(left) && hasOwnRigSize(right) &&
    (left.rigSize[0] !== right.rigSize[0] || left.rigSize[1] !== right.rigSize[1])
  ) {
    problems.push({
      code: 'DIFF_DRAFTS_CANVAS',
      object: 'canvas',
      detail: `left is ${left.rigSize[0]}x${left.rigSize[1]} and right is ${right.rigSize[0]}x${right.rigSize[1]}; identical rig_size dimensions are required because the two outputs are not drafts of one rig`,
    });
  }
  if (problems.length > 0) throw new PartsError(problems);

  const [W, H] = left.rigSize;
  const order: 'same' | 'changed' =
    left.parts.length === right.parts.length && left.parts.every((p, i) => p.record.name === right.parts[i].record.name)
      ? 'same'
      : 'changed';

  const leftByName = new Map<string, { entry: DiffDraftPartInput; side: DiffDraftPartSide }>();
  left.parts.forEach((entry, index) => {
    const { x, y, w, h } = entry.record;
    leftByName.set(entry.record.name, { entry, side: { sha256: entry.sha256, box: { x, y, w, h }, index } });
  });

  const rightByName = new Map<string, { entry: DiffDraftPartInput; side: DiffDraftPartSide }>();
  right.parts.forEach((entry, index) => {
    const { x, y, w, h } = entry.record;
    rightByName.set(entry.record.name, { entry, side: { sha256: entry.sha256, box: { x, y, w, h }, index } });
  });

  const names = [...new Set([...leftByName.keys(), ...rightByName.keys()])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const summary: DiffDraftsSummary = { same: 0, changed: 0, added: 0, removed: 0 };
  const parts: DiffDraftPart[] = [];

  for (const name of names) {
    const l = leftByName.get(name);
    const r = rightByName.get(name);
    if (l === undefined && r !== undefined) {
      summary.added++;
      parts.push({ name, status: 'added', right: r.side });
      continue;
    }
    if (l !== undefined && r === undefined) {
      summary.removed++;
      parts.push({ name, status: 'removed', left: l.side });
      continue;
    }
    const leftSide = l!.side;
    const rightSide = r!.side;
    const sameBox =
      leftSide.box.x === rightSide.box.x &&
      leftSide.box.y === rightSide.box.y &&
      leftSide.box.w === rightSide.box.w &&
      leftSide.box.h === rightSide.box.h;
    if (leftSide.sha256 === rightSide.sha256 && sameBox) {
      summary.same++;
      parts.push({ name, status: 'same', left: leftSide, right: rightSide });
    } else {
      summary.changed++;
      parts.push({
        name,
        status: 'changed',
        left: leftSide,
        right: rightSide,
        pixels_equal: cropPixelsEqual(l!.entry.image, r!.entry.image),
        pixels: compareRigPixels(leftSide.box, l!.entry.image, rightSide.box, r!.entry.image),
      });
    }
  }

  const canvasBox: DiffDraftBox = { x: 0, y: 0, w: W, h: H };
  const composite = compareRigPixels(canvasBox, left.recomposite, canvasBox, right.recomposite);

  return {
    spec: DIFF_DRAFTS_SPEC,
    left: { parts_sha256: left.partsSha256, part_count: left.parts.length, composite_sha256: left.compositeSha256 },
    right: { parts_sha256: right.partsSha256, part_count: right.parts.length, composite_sha256: right.compositeSha256 },
    canvas: { width: W, height: H },
    order,
    parts,
    composite,
    summary,
  };
}
