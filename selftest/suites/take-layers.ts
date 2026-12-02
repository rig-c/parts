import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { runSplitTakeMetadataChecks, runTakeLayerChecks } from '../../tools/check_take_layers.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function runTakeLayersSuite(): number {
  section('take-layers: exact input identity before cross-run replacement');
  const { say, bad } = counter();
  const dir = temp('take-layers');
  let index = 0;
  try {
    runTakeLayerChecks(dir, (name, pass, detail) => say(`TK${String(++index).padStart(2, '0')}_${name}`, pass, detail, 'issues #866, #869: generated rectangles, exact input identity and preserved See-through roles'));
    runSplitTakeMetadataChecks(join(dir, 'split-meta'), (name, pass, detail) => say(`TK1392_${name}`, pass, detail, 'issue #1392: generated split donor and a stamp without the new field'));
  }
  finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runTakeLayersSuite };
