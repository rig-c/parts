import { existsSync, readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { validationInput } from '../../fixtures/validation_cache.ts';
import { validationPinholeView } from '../../fixtures/validation_pinholes.ts';
import { ASSEMBLE_STAGES, type AssembleStage, ROOT, hazeLayer, sampleProduction, sampleView, splitPart, temp, validationHole, withLayer } from '../../selftest.ts';
import { DEFAULT_PROJECT_RULE, DEFAULT_SEAM_RULE, PINHOLES_RULE, assemble, figuresLine, measurePinholes, holeBox as pinholeBox944, proposeFields, proposePlan, sourceInRig, sourceInRig as sourceInRig944, stageFields } from '../../src/assemble.ts';
import { assembleStage, readSource as readSource944 } from '../../src/build.ts';
import { loadConfig, loadEarlyConfig } from '../../src/config.ts';
import { implausibleRules, layerFigures, readLayers } from '../../src/layers.ts';
import { serializeParts } from '../../src/parts.ts';
import { provenanceAddsUp, provenanceLines } from '../../src/provenance.ts';
import { encodePngBytes, readPng } from '../../src/raster/index.ts';
import { pinholesRequired, readRequirements } from '../../src/requirements.ts';
import { type TagReading, readTag } from '../../src/tags.ts';
import { publicDiffControl } from '../../tools/check_diffcomponents.ts';
import { counter, section } from '../support.ts';

/** The original case blocks, each in an ordinary child with its own address space. */
export function runAssembleExampleStage(ex: string, stage: AssembleStage): number {
  const name = basename(ex);
  const { say, bad } = counter();
  switch (stage) {
  case 'AE01': {
    let detail: string;
    let ok = false;
    try {
      const input = {
        source: readPng(join(ex, 'inputs', 'painting.png')),
        full: readLayers(join(ex, 'inputs', 'layers', 'full')),
        head: readLayers(join(ex, 'inputs', 'layers', 'head')),
        ...stageFields(loadConfig(join(ex, 'config.json'))),
      };
      const a = assemble({ ...input, seamRule: DEFAULT_SEAM_RULE, projectRule: DEFAULT_PROJECT_RULE });
      const b = assemble({ ...input, seamRule: DEFAULT_SEAM_RULE, projectRule: DEFAULT_PROJECT_RULE });
      for (const line of provenanceLines(a.parts.parts)) console.log(line);
      const provenanceOk = a.parts.parts.every(p => p.provenance !== undefined && provenanceAddsUp(p.provenance, p.opaque_px) &&
        !provenanceAddsUp({ ...p.provenance, edits: [...p.provenance.edits, { edit: 'cuts[999]', px: 1 }] }, p.opaque_px));
      const same = serializeParts(a.parts) === serializeParts(b.parts) && a.images.every((p, i) => Buffer.compare(Buffer.from(encodePngBytes(p.image)), Buffer.from(encodePngBytes(b.images[i].image))) === 0);
      const inside1005 = a.figure === null ? null : Uint8Array.from({length:a.figure.width*a.figure.height},(_,p)=>a.figure!.data[p*4]===255?1:0);
      const dc1005 = publicDiffControl(a.recomposite, sourceInRig(input.source, ...a.parts.rig_size), a.images, inside1005);
      ok = same && provenanceOk && dc1005.ok && a.parts.parts.every((p) => p.opaque_px > 0);
      detail = `${a.parts.parts.length} parts, two runs identical: ${same}; final provenance sums and each planted +1 edit refusal: ${provenanceOk}; ${dc1005.detail}; ${figuresLine(a.figures)}`;
    } catch (err) {
      detail = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
    }
    say(`AE01_EXAMPLE_ASSEMBLES_GREEN_AND_DETERMINISTIC[${name}]`, ok, detail, "Original flat-block assembly: byte determinism, per-part provenance, and independent diff-map controls.");

    break;
  }
  case 'AE02': {
    let pDetail: string;
    let pOk = false;
    try {
      const painting = readPng(join(ex, 'inputs', 'painting.png'));
      const full = readLayers(join(ex, 'inputs', 'layers', 'full'));
      const head = readLayers(join(ex, 'inputs', 'layers', 'head'));
      const g = { sourceW: painting.width, sourceH: painting.height, ...proposeFields(loadEarlyConfig(join(ex, 'config.json'), 'layers')) };
      const crossed = [...layerFigures(full).map((f) => ['full', f] as const), ...layerFigures(head).map((f) => ['head', f] as const)].filter(([, f]) => implausibleRules(f).length > 0);
      const clean = proposePlan(full, head, g);
      const rest = layerFigures(full).find((f) => f.name === 'wings');
      const side = full.canvas.w;
      const hazed = rest === undefined ? null : proposePlan(withLayer(full, hazeLayer('wings', side, 2 * rest.restPx)), head, g);
      const topwear = full.layers.find((l) => l.name === 'topwear');
      const copied = topwear === undefined ? null : proposePlan(withLayer(full, { ...topwear, name: 'wings', tag: readTag('wings') as TagReading }), head, g);
      const hazeNotes = hazed?.notes.filter((n) => n.startsWith('wings: full run layer ')) ?? [];
      const note = hazeNotes[0] ?? '';
      pOk =
        crossed.length === 0 &&
        !clean.notes.some((n) => n.includes('PLAN_LAYER_')) &&
        hazed !== null &&
        JSON.stringify(hazed.plan) === JSON.stringify(clean.plan) &&
        JSON.stringify(hazed.extend_below_crop) === JSON.stringify(clean.extend_below_crop) &&
        // Issue #308: the wings' in-no-row note follows the full run's layer from empty to the haze; every other note is as before.
        hazeNotes.length === 1 &&
        hazed.notes.filter((n) => n !== note && !n.startsWith('wings: in no plan row — ')).join('|') === clean.notes.filter((n) => !n.startsWith('wings: in no plan row — ')).join('|') &&
        hazed.notes.filter((n) => n.startsWith('wings: in no plan row — full run: ') && n.includes(', crosses PLAN_LAYER_TRANSLUCENT, PLAN_LAYER_BACKGROUND (named with its figures in the note below)')).length === 1 &&
        note.startsWith('wings: full run layer 80.0% translucent, 100.0% background-coloured, 2.000x the rest of the figure -> not proposed by PLAN_LAYER_TRANSLUCENT') &&
        copied !== null &&
        copied.plan.some((p) => p[2] === 'wings') &&
        !copied.notes.some((n) => n.includes('PLAN_LAYER_'));
      pDetail = `${full.layers.length + head.layers.length} layers, ${crossed.length} crossing a rule${crossed.length > 0 ? ` (${crossed.map(([run, f]) => `${run}:${f.name} ${implausibleRules(f).join('+')}`).join(', ')})` : ''}; haze over ${rest === undefined ? '?' : 2 * rest.restPx} px -> "${note}"; a topwear copy as wings -> ${copied?.plan.some((p) => p[2] === 'wings') ? 'proposed' : 'NOT proposed'}`;
      if (!pOk) pDetail += '; diagnostic ' + JSON.stringify({ samePlan: JSON.stringify(hazed?.plan) === JSON.stringify(clean.plan), sameExtend: JSON.stringify(hazed?.extend_below_crop) === JSON.stringify(clean.extend_below_crop), clean: clean.notes, haze: hazed?.notes, copied: copied?.notes });
    } catch (err) {
      pDetail = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
    }
    say(
      `AE02_EXAMPLE_LAYERS_PASS_EVERY_PLAUSIBILITY_RULE_AND_A_PLANTED_HAZE_DOES_NOT[${name}]`,
      pOk,
      pDetail,
      "Original full/head layers pass plausibility; the planted translucent background haze is named and omitted without changing the other plan entries.",
    );

    break;
  }
  case 'AE03': {
    let uDetail: string;
    let uOk = false;
    try {
      const painting = readPng(join(ex, 'inputs', 'painting.png'));
      const full = readLayers(join(ex, 'inputs', 'layers', 'full'));
      const head = readLayers(join(ex, 'inputs', 'layers', 'head'));
      const prop = proposePlan(full, head, { sourceW: painting.width, sourceH: painting.height, ...proposeFields(loadEarlyConfig(join(ex, 'config.json'), 'layers')) });
      const rows = new Set([...prop.plan.map((e) => e[2]), ...prop.extend_below_crop.map((e) => e.tag)]);
      const tags = [...new Set([...full.layers, ...head.layers].map((l) => l.name))];
      const named = (t: string): number => prop.notes.filter((n) => n.startsWith(`${t}: in no plan row — `)).length;
      const wrong = tags.filter((t) => (rows.has(t) ? 1 : 0) + named(t) !== 1);
      const left = tags.filter((t) => !rows.has(t));
      const nose = prop.notes.find((n) => n.startsWith('nose: in no plan row — ')) ?? '';
      const accounts = (notes: readonly string[]): boolean => tags.every(tag => (rows.has(tag) ? 1 : 0) + notes.filter(note => note.startsWith(`${tag}: in no plan row — `)).length === 1);
      const missingNote = prop.notes.filter(note => !note.startsWith('nose: in no plan row — '));
      uOk = wrong.length === 0 && left.length > 0 && nose.includes('add ["nose", "head", "nose"] to assemble.plan after the row that takes "face"') && accounts(prop.notes) && !accounts(missingNote);
      uDetail = `${tags.length} tags over both runs, ${tags.length - left.length} in a row, ${left.length} named in no row (${left.join(', ')}); named other than once: ${wrong.join(', ') || 'none'}; nose note ${nose === '' ? 'ABSENT' : 'names the head-run row'}`;
    } catch (err) {
      uDetail = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
    }
    say(
      `AE03_EVERY_TAG_OF_EITHER_RUN_IS_IN_A_ROW_OR_NAMED_ONCE_IN_NO_ROW[${name}]`,
      uOk,
      uDetail,
      "Every original full/head tag occurs in a plan row or exactly one explicit no-row note. Deleting the nose note fails this same accounting.",
    );
    break;
  }
  case 'AE04': {
    // Issue #944: an example declares the pinhole bar in its tracked requirements.json and must stay green at 0; one
    // that does not must SKIP, and its README must name every pinhole the stack holds (boxes, and #953 for why).
    const declaredAt = join(ex, 'requirements.json');
    let detail = '';
    let ok = false;
    const out = temp(`pinholes-${name}`);
    try {
      const declared = existsSync(declaredAt) && pinholesRequired(readRequirements(declaredAt));
      const lines: string[] = [];
      const r = assembleStage(
        { source: join(ex, 'inputs', 'painting.png'), full: join(ex, 'inputs', 'layers', 'full'), head: join(ex, 'inputs', 'layers', 'head'), config: join(ex, 'config.json'), project: DEFAULT_PROJECT_RULE, ...(declared ? { requirements: declaredAt } : {}) },
        { partsJson: join(out, 'rig', 'parts.json'), partsDir: join(out, 'rig', 'parts'), recomposite: join(out, 'render', 'recomposite_rig.png'), errorMap: join(out, 'render', 'recomposite_error_rig.png') },
        (l) => lines.push(l),
      );
      const rule = lines.filter((l) => l.startsWith(`${PINHOLES_RULE}: `));
      const noFigureMaskLine = r.figure === null && r.figureMask === undefined && !lines.some((l) => l.includes('figure mask (') || l.includes('figure rim '));
      if (declared) {
        ok = noFigureMaskLine && rule.length === 1 && rule[0].startsWith(`${PINHOLES_RULE}: PASS — 0 pinholes`);
        detail = `declared in requirements.json: ${rule.map((l) => l.slice(0, 100)).join(' | ') || 'no pinhole line'}; figure mask line absent without scene: ${noFigureMaskLine}`;
      } else {
        const [W, H] = r.parts.rig_size;
        const measured = measurePinholes(sourceInRig944(readSource944(join(ex, 'inputs', 'painting.png')), W, H), r.images).map(pinholeBox944).sort();
        const readmeLines = readFileSync(join(ex, 'README.md'), 'utf8').split('\n').filter((l) => l.includes(`\`${PINHOLES_RULE}: SKIP\``));
        const named = readmeLines.flatMap((l) => [...l.matchAll(/`(\d+,\d+ \d+x\d+)`/g)].map((m) => m[1])).sort();
        const linked = readmeLines.some((l) => l.includes('https://github.com/rig-c/parts/issues/953'));
        ok = noFigureMaskLine && rule.length === 1 && rule[0].startsWith(`${PINHOLES_RULE}: SKIP — not measured, not a pass`) && measured.length > 0 && named.join('|') === measured.join('|') && linked;
        detail = `undeclared: ${rule.map((l) => l.slice(0, 60)).join(' | ') || 'no pinhole line'}; measured ${measured.length} pinhole(s) ${measured.join(', ') || '(none: declare the bar in requirements.json)'}; README names ${named.join(', ') || 'none'}${linked ? ', links #953' : ', does NOT link #953'}; figure mask line absent without scene: ${noFigureMaskLine}`;
      }
    } catch (err) {
      detail = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
    say(
      `AE04_EXAMPLE_PINHOLES_DECLARED_PASS_AT_0_OR_UNDECLARED_SKIP_WITH_THE_README_NAMING_THEM[${name}]`,
      ok,
      detail,
      "Declared zero pinholes pass. A private missing-texel derivative SKIPs only with exact documented boxes; declaring that same defect is refused in CH945.",
    );
    break;
  }
  }
  return bad();
}

export function runAssembleExamplesSuite(_corpus: string | null = null, pre = false): number | null {
  const part = splitPart('assemble-examples');
  if (part.head) section('assemble: original sample provenance, masks, layer accounting and pinholes');
  const input = validationInput(ROOT);
  if (input === null) return part.head ? validationHole('assemble-examples') : null;
  if (!part.has('standard')) return 0;
  const dir = temp('sample-assemble');
  let failures = 0;
  try {
    const view = sampleView(join(dir, 'views'), 'standard', input);
    for (const stage of (pre ? ['AE02'] as const : ASSEMBLE_STAGES)) failures += sampleProduction('assemble:' + stage, () => runAssembleExampleStage(view, stage));
    if (!pre) failures += sampleProduction('assemble:undeclared-pinhole', () => runAssembleExampleStage(validationPinholeView(input, join(dir, 'pinhole')), 'AE04'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return failures;
}
