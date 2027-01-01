import type { Problem } from './errors.ts';
import { isActArray, isActId, isActRecord, isActVec, isId, isRecord, isRoundedActVec, isVec, ownField } from './remeshdelta-document-fields.ts';

const OP_FIELDS: Record<string, readonly string[]> = { move: ['op', 'v', 'from', 'to'], add: ['op', 'at', 'onEdge'], remove: ['op', 'v'], edge: ['op', 'a', 'b'], unedge: ['op', 'a', 'b'] };

export function meshEditOpProblems(op: unknown, object: string, act: boolean, show: (v: unknown) => string): Problem[] {
  const problems: Problem[] = [];
  const bad = (why: string): void => {
    problems.push({ code: 'REMESH_DELTA_OP', object, detail: `${show(op)} ${why}` });
  };
  if (!isRecord(op) || (act && !isActRecord(op))) {
    bad(act ? 'must be a plain JSON object with enumerable data fields' : 'has an unknown op kind ; one of move, add, remove, edge, unedge is required');
    return problems;
  }
  const kind = ownField(op, 'op');
  if (typeof kind !== 'string' || !Object.hasOwn(OP_FIELDS, kind)) {
    bad(`has an unknown op kind ${show(kind)}; one of move, add, remove, edge, unedge is required`);
    return problems;
  }
  const fields = OP_FIELDS[kind];
  const extra = Object.keys(op).filter(k => !fields.includes(k));
  if (extra.length > 0) bad(`carries ${extra.join(', ')}, which a ${kind} op does not take`);
  if (act) {
    const required = kind === 'add' ? ['op', 'at'] : fields;
    const missing = required.filter(k => !Object.hasOwn(op, k));
    if (missing.length > 0) bad(`is missing the required field(s) ${missing.join(', ')}`);
  }

  const validId = act ? isActId : isId;
  const vec = act ? isActVec : isVec;
  if (kind === 'move') {
    const to = ownField(op, 'to');
    if (!validId(ownField(op, 'v'))) bad('needs a whole vertex id v');
    if (!vec(ownField(op, 'from')) || !vec(to)) bad('needs finite from and to pairs');
    else if (act && !isRoundedActVec(to)) bad('needs a to pair rounded to 0.01 px');
  } else if (kind === 'add') {
    const at = ownField(op, 'at');
    if (!vec(at)) bad('needs a finite at pair');
    else if (act && !isRoundedActVec(at)) bad('needs an at pair rounded to 0.01 px');
    const edge = ownField(op, 'onEdge');
    if (edge !== undefined || (act && Object.hasOwn(op, 'onEdge'))) {
      if (!(Array.isArray(edge) && (!act || isActArray(edge)) && edge.length === 2 &&
          Object.hasOwn(edge, 0) && Object.hasOwn(edge, 1) && validId(edge[0]) && validId(edge[1]))) {
        bad('needs onEdge as a pair of whole vertex ids, when it is given');
      } else if (edge[0] === edge[1]) bad('splits an edge that joins a vertex to itself');
    }
  } else if (kind === 'remove') {
    if (!validId(ownField(op, 'v'))) bad('needs a whole vertex id v');
  } else {
    const a = ownField(op, 'a');
    const b = ownField(op, 'b');
    if (!validId(a) || !validId(b)) bad('needs whole vertex ids a and b');
    else if (a === b) bad('joins a vertex to itself');
  }
  return problems;
}
