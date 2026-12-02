import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { barsNotMet, rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import { SETUP_PAINTING_LINE as SETUP_PAINTING_LINE978 } from '../../src/setuppainting.ts';
import { runSetupPaintingChecks } from '../../tools/check_setup_painting.ts';
import { counter, section } from '../support.ts';

type CheckReport = Record<string, unknown> | null;

type SetupPaintingSuiteDependencies = {
  suiteRigc: () => string;
  spawnRigc: RigcSpawn;
  temp: (label: string) => string;
  readJsonFile: (path: string) => CheckReport;
  onlyFailedCheckBar: (fig: CheckReport, id: typeof SETUP_PAINTING_LINE978) => boolean;
  checkBarIs: (fig: CheckReport, id: typeof SETUP_PAINTING_LINE978, wanted: 'PASS' | 'no-limit') => boolean;
  failedCheckBars: (fig: CheckReport) => string[];
  checkBarOutcomes: (fig: CheckReport) => Record<string, unknown>;
};

function runSetupPaintingSuite(
  {
    suiteRigc, spawnRigc, temp,
    readJsonFile, onlyFailedCheckBar, checkBarIs, failedCheckBars, checkBarOutcomes,
  }: SetupPaintingSuiteDependencies,
): number {
  section('setup-painting: authored source limits over actual textured setup');
  const { say, bad } = counter();
  const dir = temp('setup-painting');
  try {
    runSetupPaintingChecks(dir, (name, pass, detail) => say(name, pass, detail,
      'issue #887: source-painting differences, native renderer ownership, declared limits and inverted-source controls'), rigcRunnerAt(suiteRigc(), spawnRigc));
    const defect = readJsonFile(join(dir, 'json-defect', 'check.json'));
    const clean = readJsonFile(join(dir, 'json-clean', 'check.json'));
    const unlimited = readJsonFile(join(dir, 'skip', 'check.json'));
    say('ZO1372_SETUP_PAINTING_FAILURE_IS_REPORTED_WITHOUT_CHANGING_LEGACY_ACCEPTANCE',
      onlyFailedCheckBar(defect, SETUP_PAINTING_LINE978) && barsNotMet(defect ?? {}).length === 0 &&
        checkBarIs(clean, SETUP_PAINTING_LINE978, 'PASS') && clean?.PASS === true &&
        checkBarIs(unlimited, SETUP_PAINTING_LINE978, 'no-limit') && unlimited?.PASS === true,
      JSON.stringify({ failed: failedCheckBars(defect), legacy: barsNotMet(defect ?? {}), clean: checkBarOutcomes(clean)[SETUP_PAINTING_LINE978], unlimited: checkBarOutcomes(unlimited)[SETUP_PAINTING_LINE978] }),
      'The existing source-pixel CLI plant exits red with its own bar id. The legacy barsNotMet reader continues to omit this id.');
  }
  finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runSetupPaintingSuite };
