import type { Problem } from './errors.ts';
import { BONE_ROLES, type Figure, type PairRow, type ParentVerdict, type Skeleton, type StructureComparison, roleCounts } from './structure-comparison.ts';

/** Three places; a figure, not a rounding of a bar — every figure is printed and none is judged. */
function f3(v: number): string {
  return v.toFixed(3);
}

function signed(v: number): string {
  const s = v.toFixed(3);
  return s.startsWith('-') ? s : `+${s}`;
}

function figure(f: Figure, unit: string, sign = false): string {
  return 'value' in f ? `${sign ? signed(f.value) : f3(f.value)} ${unit}` : `SKIP (${f.skip})`;
}

function parentText(p: ParentVerdict): string {
  switch (p.kind) {
    case 'roots':
      return 'parent: both roots';
    case 'same':
      return p.left === p.right ? `parent same: ${p.left}` : `parent same: ${p.left} -> ${p.right}`;
    case 'inserted-right':
      return `parent ${p.left}${p.left === p.right ? '' : ` -> ${p.right}`} is the right's ancestor at depth ${p.depth}, ${p.between.join(', ')} between (in no pair)`;
    case 'inserted-left':
      return `parent ${p.right}${p.left === p.right ? '' : ` (left ${p.left})`} is the left's ancestor at depth ${p.depth}, ${p.between.join(', ')} between (in no pair)`;
    case 'different':
      return `parent DIFFERENT: left ${p.left ?? '(none: a root)'}${p.left !== null && p.mapped !== null && p.mapped !== p.left ? ` -> ${p.mapped}` : ''}, right ${p.right ?? '(none: a root)'}`;
    case 'not-mapped':
      return `parent NOT MAPPED: the left parent ${p.left} is in no pair`;
  }
}

function rowLine(r: PairRow): string {
  const name = r.left === r.right ? r.left : `${r.left} -> ${r.right}`;
  const cells = [`origin ${figure(r.origin, 'px')}`, parentText(r.parent)];
  const tipSkip = 'skip' in r.tip && 'skip' in r.direction && 'skip' in r.length.difference && r.length.left === null && r.length.right === null;
  if (tipSkip && 'skip' in r.tip) cells.push(`tip, length, direction SKIP (${r.tip.skip})`);
  else {
    cells.push(`tip ${figure(r.tip, 'px')}`);
    const ll = r.length.left === null ? '-' : f3(r.length.left);
    const rl = r.length.right === null ? '-' : f3(r.length.right);
    cells.push(`length ${ll} -> ${rl}, difference ${figure(r.length.difference, 'px', true)}`);
    cells.push(`direction ${figure(r.direction, 'deg', true)}`);
  }
  return `  ${name}: ${cells.join(' · ')}`;
}

function summary(label: string, rows: PairRow[], pick: (r: PairRow) => Figure, unit: string, abs: boolean): string {
  let n = 0;
  let skip = 0;
  let max = -1;
  let at = '';
  for (const r of rows) {
    const f = pick(r);
    if ('skip' in f) {
      skip++;
      continue;
    }
    n++;
    const v = abs ? Math.abs(f.value) : f.value;
    if (v > max) {
      max = v;
      at = r.left === r.right ? r.left : `${r.left} -> ${r.right}`;
    }
  }
  return `  ${label}: ${n} measured${n > 0 ? `, max ${abs ? '|difference| ' : ''}${f3(max)} ${unit} (${at})` : ''}, ${skip} SKIP`;
}

function roleLine(side: 'left' | 'right', s: Skeleton): string[] {
  const c = roleCounts(s);
  const out = [`  roles, ${side} (${s.label}): ${BONE_ROLES.map((r) => `${c[r]} ${r}`).join(', ')}`];
  for (const [n, r] of s.roles) if (r.role === 'unclassified') out.push(`    unclassified ${n}: ${r.why}`);
  return out;
}

/** The comparison as printed lines; the CLI adds the FAIL lines for missing required bones. */
export function structureLines(c: StructureComparison): string[] {
  const out: string[] = [];
  out.push(`  left: ${c.left.label}, ${c.left.bones.length} bone(s); ${c.left.frame.rule}`);
  out.push(`  right: ${c.right.label}, ${c.right.bones.length} bone(s); ${c.right.frame.rule}`);
  out.push(`  frames: ${c.relation.why}${c.relation.kind === 'none' ? '; origin, tip, the length difference and direction say SKIP, and parents, required bones and roles still run' : ''}`);
  out.push(c.pairing === 'name' ? `  pairing: by equal name, ${c.rows.length} pair(s); nothing pairs by resemblance` : `  pairing: by the map's pairs only, ${c.rows.length} pair(s); a bone in no pair is listed below`);
  for (const r of c.rows) out.push(rowLine(r));
  out.push(summary('origin', c.rows, (r) => r.origin, 'px', false));
  const k = (kind: ParentVerdict['kind']): number => c.rows.filter((r) => r.parent.kind === kind).length;
  out.push(
    `  parent: ${k('same')} same, ${k('inserted-right') + k('inserted-left')} with a bone between (in no pair), ${k('different')} DIFFERENT, ${k('not-mapped')} NOT MAPPED, ${k('roots')} both roots`,
  );
  out.push(summary('tip', c.rows, (r) => r.tip, 'px', false));
  out.push(summary('length', c.rows, (r) => r.length.difference, 'px', true));
  out.push(summary('direction', c.rows, (r) => r.direction, 'deg', true));
  out.push(`  unmapped on the left (${c.unmappedLeft.length}): ${c.unmappedLeft.join(', ') || '-'}`);
  out.push(`  unmapped on the right (${c.unmappedRight.length}): ${c.unmappedRight.join(', ') || '-'}`);
  out.push(
    c.required.length === 0
      ? '  required: none named (a map\'s "required" lists them)'
      : c.missing.length === 0
        ? `  required: ${c.required.length} named, every one present on both sides through the pairing`
        : `  required: ${c.required.length} named, ${c.missing.length} missing (FAIL lines below)`,
  );
  out.push(...roleLine('left', c.left), ...roleLine('right', c.right));
  const lc = roleCounts(c.left);
  const rc = roleCounts(c.right);
  const differ = lc.control !== rc.control || lc.target !== rc.target;
  out.push(`  controls: left ${lc.control}, right ${rc.control}; targets: left ${lc.target}, right ${rc.target} — ${differ ? 'the counts differ; reported, not failed' : 'the counts agree'}`);
  return out;
}

/** The FAIL problems of a comparison: one per required bone missing. */
export function requiredProblems(c: StructureComparison, mapWhere: string): Problem[] {
  return c.missing.map((m) => ({ code: 'STRUCTURE_REQUIRED_PRESENT', object: `bone "${m.bone}"`, detail: `is required by ${mapWhere}, and ${m.why}; it must be present on both sides through the pairing` }));
}
