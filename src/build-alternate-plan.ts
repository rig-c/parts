import { resolve } from 'node:path';
import { alternateLayerSources } from './alternatelayers.ts';
import type { AssemblyLimb } from './assembly-reading.ts';
import type { AlternateCliInput } from './build-inputs.ts';
import type { AlternateSetConfig, Cut, Extend, Patch, PlanEntry } from './config-model.ts';

interface AlternateAssemblyInput {
  name: string;
  cliIndex?: number;
  base_anchor?: AlternateSetConfig['base_anchor'];
  at: string;
  source?: string;
  full?: string;
  head?: string;
  parts?: string[];
  layers?: Record<string, string>;
  hides?: string[];
  head_box?: [number, number, number, number];
  cuts?: Cut[];
  skeleton?: string;
  anchor?: AlternateSetConfig['anchor'];
  drawn?: Record<string, number>;
  tips?: Record<string, [number, number]>;
  focus?: [number, number];
  front?: string[];
}

/** Issue #454: config order first, then CLI-only sets in CLI order. */
export function mergeAlternateInputs(
  cfgAlts: readonly AlternateSetConfig[],
  cliAlts: readonly AlternateCliInput[],
  configDir: string,
): AlternateAssemblyInput[] {
  const cliByName = new Map<string, AlternateCliInput>();
  const cliIndexByName = new Map<string, number>();
  cliAlts.forEach((a, idx) => {
    cliByName.set(a.name, a);
    cliIndexByName.set(a.name, idx);
  });
  const mergedAlts: AlternateAssemblyInput[] = cfgAlts.map((a, i) => {
    const cli = cliByName.get(a.name);
    if (cli !== undefined) cliByName.delete(a.name);
    return {
      name: a.name,
      ...(cli === undefined ? {} : { cliIndex: cliIndexByName.get(cli.name) }),
      base_anchor: a.base_anchor,
      at: `config.assemble.alternates[${i}] (set "${a.name}")`,
      source: cli?.source ?? (a.source === undefined ? undefined : resolve(configDir, a.source)),
      full: cli?.full ?? (a.full === undefined ? undefined : resolve(configDir, a.full)),
      head: cli !== undefined ? cli.head : a.head === undefined ? undefined : resolve(configDir, a.head),
      parts: a.parts,
      layers: a.layers,
      hides: a.hides,
      head_box: a.head_box,
      cuts: a.cuts,
      skeleton: a.skeleton === undefined ? undefined : resolve(configDir, a.skeleton),
      anchor: a.anchor,
      drawn: a.drawn,
      tips: a.tips,
      focus: a.focus,
      front: a.front,
    };
  });
  for (const cli of cliByName.values()) {
    mergedAlts.push({
      name: cli.name,
      cliIndex: cliIndexByName.get(cli.name),
      at: `--alt ${cli.name}`,
      source: cli.source,
      full: cli.full,
      head: cli.head,
    });
  }
  return mergedAlts;
}

/** Select covered slots, complete limbs and the source layers their cuts need. */
export function selectAlternatePlan(
  alt: AlternateAssemblyInput,
  fields: { plan: readonly PlanEntry[]; cuts: readonly Cut[]; limbs?: Readonly<Record<string, AssemblyLimb>> },
  baseSlots: readonly string[],
  single: boolean,
) {
  const hidesSet = new Set(alt.hides ?? []);
  const declaredSlots = alt.parts !== undefined ? alt.parts.filter((p) => !hidesSet.has(p)) : baseSlots.filter((p) => !hidesSet.has(p));
  const coveredSet = new Set(declaredSlots);
  const generatedBands: string[] = [];
  for (const limb of Object.values(fields.limbs ?? {})) if (limb.segments.every((sg) => coveredSet.has(sg.part))) {
    for (const sg of limb.segments) if (sg.hybrid !== undefined) { coveredSet.add(sg.hybrid.part); generatedBands.push(sg.hybrid.part); }
  }
  const rawCuts = alt.cuts !== undefined ? alt.cuts : fields.cuts.filter((c) => coveredSet.has(c.into) && coveredSet.has(c.from)).map((c) => ({ ...c, under: undefined }));
  const originalAltLimbs: Record<string, AssemblyLimb> = {};
  if (fields.limbs !== undefined) {
    for (const [ln, limb] of Object.entries(fields.limbs)) {
      if (limb.segments.every((sg) => coveredSet.has(sg.part))) {
        originalAltLimbs[ln] = { ...limb, segments: limb.segments.map((sg) => ({ ...sg, cap: undefined })) };
      }
    }
  }
  const neededPlan = new Set<string>();
  for (const [name] of fields.plan) {
    if (
      coveredSet.has(name) ||
      rawCuts.some((c) => c.from === name) ||
      Object.values(originalAltLimbs).some((l) => l.segments.some((sg) => sg.from === name))
    ) {
      neededPlan.add(name);
    }
  }
  const plan: PlanEntry[] = fields.plan
    .filter(([name]) => neededPlan.has(name))
    .map(([name, run, tag]): PlanEntry => (single ? [name, 'full', tag] : [name, run, tag]));
  const selectedLayers = alternateLayerSources(plan, rawCuts, originalAltLimbs, coveredSet, alt.layers);
  const selectedCutLayers: PlanEntry[] = selectedLayers.cuts.flatMap(c => {
    const tag = selectedLayers.cutLayers.get(c.into);
    const parent = selectedLayers.plan.find(([name]) => name === c.from);
    return tag === undefined || parent === undefined ? [] : [[c.into, parent[1], tag]];
  });
  return { hidesSet, coveredSet, generatedBands, originalAltLimbs, selectedLayers, selectedCutLayers };
}

/** Retarget draw positions only after the selected layers have been checked. */
export function remapAlternateDraw(
  fields: { plan: readonly PlanEntry[]; extend: readonly Extend[]; patches: readonly Patch[] },
  altPlan: readonly PlanEntry[],
  rawCuts: readonly Cut[],
  coveredSet: ReadonlySet<string>,
  single: boolean,
) {
  const altPlanNames = new Set(altPlan.map((e) => e[0]));
  const remapDraw = (d: Patch['draw']): Patch['draw'] => {
    if (typeof d !== 'object') return d;
    if (altPlanNames.has(d.before)) return d;
    const baseIdx = fields.plan.findIndex((e) => e[0] === d.before);
    for (let i = Math.max(0, baseIdx); i < fields.plan.length; i++) {
      if (altPlanNames.has(fields.plan[i][0])) return { before: fields.plan[i][0] };
    }
    return 'front';
  };
  const altExtend: Extend[] = single ? [] : fields.extend.filter((e) => altPlanNames.has(e.part));
  const altPatches: Patch[] = fields.patches.filter((p) => coveredSet.has(p.name)).map((p) => ({ ...p, draw: remapDraw(p.draw) }));
  const altCuts: Cut[] = rawCuts.map((c) => ({ ...c, draw: remapDraw(c.draw) }));
  return { altPlanNames, altExtend, altPatches, altCuts };
}
