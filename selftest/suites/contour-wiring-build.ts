import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assembleConfig, EXPECTED_PARTS, writeAssembleFixture } from '../../fixtures/assemble_fixture.ts';
import type { ContourContext } from './contour-wiring-config.ts';

export function checkContourBuild({ say, temp, runCli, buildArgs, lastLines }: ContourContext): void {
  // CW21, CW22 — the real build: a contour part through assemble, rig (rigc's gate) and check; and refused before anything is written.
  const dir = temp('contour-wiring');
  try {
    const cfg = assembleConfig();
    const top = EXPECTED_PARTS.parts.find((p) => p.name === 'topwear') as { x: number; y: number; w: number; h: number };
    const skirtTop = EXPECTED_PARTS.parts.find((p) => p.name === 'bottomwear') as { x: number; y: number; w: number };
    cfg.bones = [
      { name: 'anchor', parent: 'root', at: [0, 0] },
      { name: 'chest', parent: 'root', at: [top.x + top.w / 2, top.y] },
      { name: 'soft', parent: 'chest', at: [top.x + top.w / 2, top.y + top.h / 2] },
      { name: 'skirt', parent: 'root', at: [skirtTop.x + skirtTop.w / 2, skirtTop.y] },
    ];
    const regions = { ...(cfg.regions as Record<string, string>), bottomwear: 'skirt' };
    delete (regions as Record<string, string>).topwear;
    cfg.regions = regions;
    const contour = { tolerance: 1, margin: 1, spacing: 8, regions: [{ name: 'soft', shape: 'circle', cx: top.x + top.w / 2, cy: top.y + top.h / 2, r: 4, spacing: 2, band: 4, bone: 'soft' }] };
    cfg.meshes = { topwear: { contour, r: 8, segments: [['chest', [top.x + top.w / 2, top.y], [top.x + top.w / 2, top.y + top.h]]] } };
    cfg.motion = {
      duration: 1,
      tracks: [
        { bone: 'chest', prop: 'translatey', amp: 1, period: 1, phase: 0 },
        { bone: 'skirt', prop: 'rotate', amp: 2, period: 1, phase: 0 },
      ],
    };
    writeAssembleFixture(dir, cfg);
    writeFileSync(join(dir, 'budget.json'), `${JSON.stringify({ ...cfg, meshes: { topwear: { contour: { ...contour, budget: 4 }, r: 8, segments: (cfg.meshes as { topwear: { segments: unknown } }).topwear.segments } } }, null, 2)}\n`);
    const out = join(dir, 'out');
    const green = runCli(buildArgs(dir, out));
    const reportPath = join(out, 'rig', 'mesh_report.json');
    const rows = existsSync(reportPath) ? (JSON.parse(readFileSync(reportPath, 'utf8')) as Array<Record<string, unknown>>) : [];
    const check = existsSync(join(out, 'check', 'check.json')) ? (JSON.parse(readFileSync(join(out, 'check', 'check.json'), 'utf8')) as Record<string, unknown>) : existsSync(join(out, 'check.json')) ? (JSON.parse(readFileSync(join(out, 'check.json'), 'utf8')) as Record<string, unknown>) : null;
    const meshLine = green.out.split('\n').find((l) => l.includes('mesh topwear')) ?? '';
    say(
      'CW21_A_CONTOUR_PART_BUILDS_GREEN_THROUGH_THE_REAL_BUILD_AND_RIGCS_GATE',
      green.status === 0 && rows.length === 1 && rows[0].mode === 'contour' && rows[0].art_coverage === 1 && check !== null && check.gate_spine_html_green === true && meshLine.includes('contour tol=1 margin=1 spacing=8') && meshLine.includes('region soft->soft'),
      `exit ${green.status}; mesh line "${meshLine.trim()}"; mesh_report rows ${rows.length} (${rows.map((r) => `${String(r.part)} ${String(r.mode)} V ${String(r.vertices)} cover ${String(r.art_coverage)}`).join(', ')}); check.json gate_spine_html_green ${String(check?.gate_spine_html_green)}; last line ${lastLines(green.out, 1).join('').trim()}`,
      'the gate is rigc\'s and it decides: a contour mesh with a region on its own bone, weighted by name, compiled, packed and checked by the same build every lattice goes through',
    );
    const outRed = join(dir, 'out-budget');
    const red = runCli(buildArgs(dir, outRed, 'budget.json'));
    say(
      'CW22_A_CONTOUR_REFUSAL_STOPS_THE_BUILD_BEFORE_THE_RIG_IS_WRITTEN',
      red.status !== 0 && red.out.includes('CONTOUR_BUDGET') && red.out.includes('the declared budget is 4') && !existsSync(join(outRed, 'rig', 'rig.json')),
      `exit ${red.status}; ${red.out.split('\n').find((l) => l.includes('CONTOUR_BUDGET'))?.trim() ?? 'no CONTOUR_BUDGET line'}; rig/rig.json written: ${existsSync(join(outRed, 'rig', 'rig.json'))}`,
      'emit only after green: a refusal is named and the rig is not on disk',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
