// ---------------------------------------------------------------------------
// the config written: the input's own text, with the drafted entries spliced in
// ---------------------------------------------------------------------------

/**
 * Where a JSON value starts and ends in a text, by a path of object keys and array indices (a number steps to that
 * element of an array, issue #552), and (for a non-empty path) where the last step starts (`key`: a member's opening
 * quote, or the element itself). Throws when the path does not resolve.
 */
export function jsonValueSpan(text: string, path: readonly (string | number)[]): { start: number; end: number; key?: number } {
  let i = 0;
  const ws = (): void => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };
  const str = (): string => {
    const start = i;
    i++;
    while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    i++;
    return JSON.parse(text.slice(start, i)) as string;
  };
  const skip = (): void => {
    ws();
    const ch = text[i];
    if (ch === '"') {
      str();
      return;
    }
    if (ch === '{' || ch === '[') {
      const close = ch === '{' ? '}' : ']';
      i++;
      ws();
      if (text[i] === close) {
        i++;
        return;
      }
      for (;;) {
        if (ch === '{') {
          ws();
          str();
          ws();
          i++; // ':'
        }
        skip();
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        i++; // the close
        return;
      }
    }
    while (i < text.length && !/[\s,}\]]/.test(text[i])) i++;
  };
  let keyAt: number | undefined;
  const find = (depth: number): { start: number; end: number; key?: number } => {
    ws();
    if (depth === path.length) {
      const start = i;
      skip();
      return keyAt === undefined ? { start, end: i } : { start, end: i, key: keyAt };
    }
    const step = path[depth];
    if (typeof step === 'number') {
      if (text[i] !== '[') throw new Error(`jsonValueSpan: ${path.slice(0, depth).join('.') || 'the document'} is not an array`);
      i++;
      for (let n = 0; ; n++) {
        ws();
        if (text[i] === ']') throw new Error(`jsonValueSpan: no element ${step} at ${path.slice(0, depth).join('.') || 'the top'}`);
        if (n === step) {
          keyAt = i;
          return find(depth + 1);
        }
        skip();
        ws();
        if (text[i] === ',') i++;
      }
    }
    if (text[i] !== '{') throw new Error(`jsonValueSpan: ${path.slice(0, depth).join('.') || 'the document'} is not an object`);
    i++;
    for (;;) {
      ws();
      if (text[i] === '}') throw new Error(`jsonValueSpan: no key "${path[depth]}" at ${path.slice(0, depth).join('.') || 'the top'}`);
      const at = i;
      const key = str();
      ws();
      i++; // ':'
      if (key === path[depth]) {
        keyAt = at;
        return find(depth + 1);
      }
      skip();
      ws();
      if (text[i] === ',') i++;
    }
  };
  return find(0);
}

/**
 * One edit {@link splicedEdits} makes: the value at `path` set (replaced, or inserted when absent), or, `undefined`,
 * removed. A path whose last step is an index (issue #552) addresses an array element: set replaces it, `undefined`
 * removes it, and `insert` puts `value` before it (at the array's length: after its last element), every later
 * element moving up one.
 */
export interface ConfigEdit {
  path: readonly (string | number)[];
  value: unknown;
  insert?: boolean;
  /**
   * With `insert` (issue #671): in an array written on one line, the element goes in as `JSON.stringify(value)`
   * beside its neighbours on that line, so a one-line plan stays one line; elsewhere it changes nothing.
   */
  inline?: boolean;
}

/** The span at `path`, or null where the path does not resolve (a key absent, or a step that is not an object). */
function spanOrNull(text: string, path: readonly (string | number)[]): { start: number; end: number; key?: number } | null {
  try {
    return jsonValueSpan(text, path);
  } catch {
    return null;
  }
}

/** The white space a line starts with, for the line `at` lies on. */
function indentAt(text: string, at: number): string {
  const lineStart = text.lastIndexOf('\n', at) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? '';
}

/** An element inserted into the array at `arrayPath` before its element `index` (at its length: after the last). */
function insertElement(text: string, arrayPath: readonly (string | number)[], index: number, value: unknown, inline = false): string {
  const arr = spanOrNull(text, arrayPath);
  if (arr === null || text[arr.start] !== '[') throw new Error(`splicedEdits: ${arrayPath.join('.') || 'the document'} is not an array`);
  const next = spanOrNull(text, [...arrayPath, index]);
  if (inline && !text.slice(arr.start, arr.end).includes('\n')) {
    const body = JSON.stringify(value);
    if (next !== null) return `${text.slice(0, next.start)}${body},${text.slice(next.start)}`;
    const last = index > 0 ? spanOrNull(text, [...arrayPath, index - 1]) : null;
    if (index > 0 && last === null) throw new Error(`splicedEdits: ${arrayPath.join('.')} has no element ${index - 1}`);
    if (last === null) return `${text.slice(0, arr.start + 1)}${body}${text.slice(arr.end - 1)}`;
    return `${text.slice(0, last.end)},${body}${text.slice(last.end)}`;
  }
  if (next !== null) {
    // Before the element: the new one takes its line, and the old one follows on a line of its own at the same indent.
    const indent = indentAt(text, next.start);
    const body = JSON.stringify(value, null, 2).split('\n').join(`\n${indent}`);
    return `${text.slice(0, next.start)}${body},\n${indent}${text.slice(next.start)}`;
  }
  const prev = index > 0 ? spanOrNull(text, [...arrayPath, index - 1]) : null;
  if (index > 0 && prev === null) throw new Error(`splicedEdits: ${arrayPath.join('.')} has no element ${index - 1}`);
  const indent = prev !== null ? indentAt(text, prev.start) : `${indentAt(text, arr.start)}  `;
  const body = JSON.stringify(value, null, 2).split('\n').join(`\n${indent}`);
  if (prev === null) return `${text.slice(0, arr.start + 1)}\n${indent}${body}\n${indentAt(text, arr.start)}${text.slice(arr.end - 1)}`;
  return `${text.slice(0, prev.end)},\n${indent}${body}${text.slice(prev.end)}`;
}

/** One edit on `text`; every byte it does not name is the input's. */
function spliceOne(text: string, path: readonly (string | number)[], value: unknown, insert = false, inline = false): string {
  const step = path[path.length - 1];
  if (insert) {
    if (typeof step !== 'number') throw new Error(`splicedEdits: an insert names an array index; ${path.join('.')} does not`);
    return insertElement(text, path.slice(0, -1), step, value, inline);
  }
  const at = spanOrNull(text, path);
  if (value === undefined) {
    if (at === null || at.key === undefined) return text;
    // The member and one comma beside it: the one before it, or (the first member) the one after it.
    let before = at.key - 1;
    while (before >= 0 && /\s/.test(text[before])) before--;
    if (text[before] === ',') return `${text.slice(0, before)}${text.slice(at.end)}`;
    let after = at.end;
    while (after < text.length && /\s/.test(text[after])) after++;
    // An array's only element: the brackets close on each other.
    if (typeof step === 'number' && text[before] === '[' && text[after] === ']') return `${text.slice(0, before + 1)}${text.slice(after)}`;
    if (text[after] === ',') {
      after++;
      while (after < text.length && /\s/.test(text[after])) after++;
      return `${text.slice(0, at.key)}${text.slice(after)}`;
    }
    return `${text.slice(0, at.key)}${text.slice(at.end)}`;
  }
  if (at !== null) {
    const body = JSON.stringify(value, null, 2).split('\n').join(`\n${indentAt(text, at.start)}`);
    return `${text.slice(0, at.start)}${body}${text.slice(at.end)}`;
  }
  if (typeof step === 'number') throw new Error(`splicedEdits: ${path.join('.')} names no element; an element is added by an insert`);
  const parentPath = path.slice(0, -1);
  const parent = spanOrNull(text, parentPath);
  // A parent the text lacks is inserted whole, holding this one member.
  if (parent === null) return spliceOne(text, parentPath, { [step]: value });
  if (text[parent.start] !== '{') throw new Error(`splicedEdits: ${parentPath.join('.') || 'the document'} is not an object`);
  const indent = `${indentAt(text, parent.start)}  `;
  const member = `"${step}": ${JSON.stringify(value, null, 2).split('\n').join(`\n${indent}`)}`;
  let last = parent.end - 2;
  while (last > parent.start && /\s/.test(text[last])) last--;
  if (last === parent.start) return `${text.slice(0, parent.start + 1)}\n${indent}${member}\n${indentAt(text, parent.start)}${text.slice(parent.end - 1)}`;
  return `${text.slice(0, last + 1)},\n${indent}${member}${text.slice(last + 1)}`;
}

/** The first path, depth first in the intended document's key order, where `got` and `want` differ. */
function firstMoved(got: unknown, want: unknown, path: readonly string[]): string | null {
  const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (plain(got) && plain(want)) {
    for (const k of [...Object.keys(want), ...Object.keys(got).filter((k) => !(k in want))]) {
      const m = firstMoved(got[k], want[k], [...path, k]);
      if (m !== null) return m;
    }
    return null;
  }
  return JSON.stringify(got) === JSON.stringify(want) ? null : path.join('.') || 'the document';
}

/**
 * The input's own text with each edit made in order: a value present is replaced, as `JSON.stringify(value, null, 2)`
 * indented to the line it starts on; one absent is inserted as the last member of its object (an absent parent
 * inserted with it); `undefined` removes the member. An index step addresses an array element (issue #552): replaced
 * or removed in place, or, `insert`, put before that element on a line of its own at the neighbours' indent (after
 * the last element at the array's length), and a removed element takes one comma beside it. Every other byte is the
 * input's. The result is parsed and held
 * to the intended document — the input parsed with the same edits made on it — and `moved` names the first path
 * where it is not (a key the text states twice is the way it is not: the edit lands on the first, the parse keeps the
 * last); null when it is.
 */
export function splicedEdits(text: string, edits: readonly ConfigEdit[]): { text: string; moved: string | null } {
  let out = text;
  for (const e of edits) out = spliceOne(out, e.path, e.value, e.insert === true, e.inline === true);
  const want = JSON.parse(text) as Record<string, unknown>;
  for (const e of edits) {
    let o: Record<string | number, unknown> | unknown[] = want;
    for (const k of e.path.slice(0, -1)) {
      const rec = o as Record<string | number, unknown>;
      if (typeof rec[k] !== 'object' || rec[k] === null) rec[k] = {};
      o = rec[k] as Record<string | number, unknown> | unknown[];
    }
    const last = e.path[e.path.length - 1];
    if (Array.isArray(o) && typeof last === 'number') {
      if (e.insert === true) o.splice(last, 0, e.value);
      else if (e.value === undefined) o.splice(last, 1);
      else o[last] = e.value;
    } else {
      const rec = o as Record<string | number, unknown>;
      if (e.value === undefined) delete rec[last];
      else rec[last] = e.value;
    }
  }
  return { text: out, moved: firstMoved(JSON.parse(out), want, []) };
}

/**
 * The config written: `text` with `meshes.<part>` replaced for every part in `drafted`, each entry as
 * `JSON.stringify(entry, null, 2)` indented to the line its key starts on ({@link splicedEdits}). Every other byte is
 * the input's, so a config with nothing drafted is written byte for byte as read, and a part that keeps its lattice
 * keeps its text. The result is parsed and held to the intended document before it is returned.
 */
export function splicedConfig(text: string, drafted: ReadonlyMap<string, unknown>): string {
  for (const part of drafted.keys()) jsonValueSpan(text, ['meshes', part]);
  const r = splicedEdits(text, [...drafted].map(([part, entry]) => ({ path: ['meshes', part], value: entry })));
  if (r.moved !== null) throw new Error('splicedConfig: the spliced text does not parse to the intended config');
  return r.text;
}
