import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { runEditedPartWriterChecks } from '../../tools/check_edited_part_writer.ts';
import { runEditedPartChecks } from '../../tools/check_edited_parts.ts';
import { runEditorReceiptChecks } from '../../tools/check_editor_receipts.ts';
import { runOutlineSpeckChecks } from '../../tools/check_outline_specks.ts';
import { runReplacePartsChecks } from '../../tools/check_replace_parts.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function runEditorReceiptsSuite(runCli: Parameters<typeof runReplacePartsChecks>[1]): number {
  section('editor-receipts: every edited image carries a receipt held to its bytes');
  const { say, bad } = counter();
  const dir = temp('editor-receipts');
  let index = 0;
  try {
    runEditorReceiptChecks(dir, (name, pass, detail) => say(`ER${String(++index).padStart(2, '0')}_${name}`, pass, detail, 'issue #946: generated rectangles; receipts verified by sha256, demanded only under required'));
    let editedIndex = 0;
    runEditedPartChecks(join(dir, 'edited-parts'), (name, pass, detail) => say(`EP1278${String(++editedIndex).padStart(2, '0')}_${name}`, pass, detail,
      'issue #1278: final rig-space file bytes, receipt census, whole-file trace, strict metadata and refusal atomicity over successful outputs'));
    let writerIndex = 0;
    runEditedPartWriterChecks(join(dir, 'writer'), (name, pass, detail) => say(`EPW${String(++writerIndex).padStart(2, '0')}_${name}`, pass, detail,
      'issue #1328: shipped command, byte-preserving receipt splice, explicit configs, existing receipt readers and build baseline authority'));
    let speckIndex = 0;
    runOutlineSpeckChecks(join(dir, 'outline-specks'), (name, pass, detail) => say(`OSR${String(++speckIndex).padStart(2, '0')}_${name}`, pass, detail,
      'issue #1383: hand-placed outline specks on a part edge, removed by a receipted edit; count and 8-connected boxes computed by hand'));
    const replaceCase = (name: string, pass: boolean, detail: string): void => say(`RPL1635_${name}`, pass, detail,
      'issue #1635: recorded-set derivation through the shipped CLI with independent file and pixel checks');
    runReplacePartsChecks(join(dir, 'replace-parts'), runCli, replaceCase);
  }
  finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runEditorReceiptsSuite };
