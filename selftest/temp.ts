import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function newTemp(label: string): string {
  return mkdtempSync(join(tmpdir(), `rig-parts-selftest-${label}-`));
}
