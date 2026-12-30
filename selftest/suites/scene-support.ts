import { readModel as readBoundaryModel } from '@rig-c/core/core';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Problem } from '../../src/errors.ts';
import { type SceneDrivenTake } from '../../src/sceneclips.ts';

export const REFUSAL_FILE = 'compose-refusal.json';

export function readComposeRefusal(out: string) {
  const file = join(out, REFUSAL_FILE);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8')) as {
    spec: string; parts_version: string; scene: { path: string; sha256: string | null };
    stage: string; count: number; findings: Array<Problem & { data: unknown }>;
  };
}

/** A compose FAIL line for `code`, as compose prints it under its `[compose]` prefix, or null. */
export function composeFail(out: string, code: string): string | null {
  return out.split('\n').find((l) => l.startsWith(`[compose]   FAIL  ${code}`)) ?? null;
}

/** Independently resolve the published grammar against the serialized Core model. */
export function sceneAddressCoverage(modelText: string, driven: Record<string, SceneDrivenTake>,
  fromScene: (take: string, address: readonly string[]) => boolean) {
  const { animations } = readBoundaryModel(modelText, 'scene address coverage');
  const modelTakes = new Set(animations.map(a => a.name));
  const unresolved: string[] = [], omitted: string[] = [];
  const decode = (label: string): string[] | null => {
    if (label === 'drawOrder') return [label];
    const [family, target, ...extra] = label.split(' ');
    if (target === undefined || extra.length !== 0) return null;
    const parts = family === 'deform' || family === 'sequence' ? target.split('/')
      : family === 'ik' || family === 'transform' ? [target] : target.split('.');
    return [family, ...parts.map(part => part.replace(/%(25|20|2E|2F)/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))))];
  };
  for (const { name, timelines, constraints } of animations) {
    const rows: string[][] = [];
    for (const [family, targets] of [['bone', timelines.bones], ['slot', timelines.slots]] as const) {
      for (const target of targets) for (const timeline of target.timelines) rows.push([family, target.name, timeline.kind]);
    }
    for (const family of ['ik', 'transform'] as const) {
      for (const target of constraints[family]) rows.push([family, target.name]);
    }
    for (const [family, targets] of [['path', constraints.path], ['slider', constraints.slider]] as const) {
      for (const { name, ...fields } of targets) {
        for (const [property, keys] of Object.entries(fields)) if (Array.isArray(keys)) rows.push([family, name, property]);
      }
    }
    for (const timeline of constraints.physicsKeyed ?? []) rows.push(['physics', timeline.name, timeline.kind]);
    for (const row of timelines.attachments) for (const family of ['deform', 'sequence'] as const) {
      if (row[family] !== null) rows.push([family, row.skin, row.slot, row.attachment]);
    }
    if (timelines.drawOrder.length > 0) rows.push(['drawOrder']);
    const model = new Set(rows.map(row => JSON.stringify(row)));
    const reported = new Set<string>();
    for (const label of driven[name]?.timelines ?? []) {
      const address = decode(label);
      const id = JSON.stringify(address);
      if (!model.has(id) || address === null || !fromScene(name, address) || reported.has(id)) unresolved.push(`${name}: ${label}`);
      reported.add(id);
    }
    if (!Object.hasOwn(driven, name)) omitted.push(`take ${name}`);
    for (const address of rows) if (fromScene(name, address) && !reported.has(JSON.stringify(address))) {
      omitted.push(`${name}: ${JSON.stringify(address)}`);
    }
  }
  for (const name of Object.keys(driven)) if (!modelTakes.has(name)) unresolved.push(`take ${name}`);
  return { unresolved, omitted };
}

export function sceneAddressCoverageGreen(coverage: ReturnType<typeof sceneAddressCoverage> | null): boolean {
  return coverage !== null && coverage.unresolved.length === 0 && coverage.omitted.length === 0;
}
