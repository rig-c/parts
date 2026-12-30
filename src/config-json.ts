/**
 * Every key an object in the JSON `text` names more than once, with the
 * object's dotted path (`""` for the top level, `animations.smile.tracks[0]`
 * below it) and how many times — what `JSON.parse` folds into its last value
 * without a word. `text` must already parse; the walk is a reader of valid
 * JSON only, and keys are compared after their escapes are decoded.
 */
export function repeatedKeys(text: string): Array<{ at: string; key: string; count: number }> {
  const out: Array<{ at: string; key: string; count: number }> = [];
  let i = 0;
  const ws = (): void => {
    while (i < text.length && ' \t\n\r'.includes(text[i])) i++;
  };
  const str = (): string => {
    const start = i;
    i++;
    while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    i++;
    return JSON.parse(text.slice(start, i)) as string;
  };
  const value = (at: string): void => {
    ws();
    const ch = text[i];
    if (ch === '{') {
      i++;
      const seen = new Map<string, number>();
      ws();
      if (text[i] === '}') {
        i++;
        return;
      }
      for (;;) {
        ws();
        const key = str();
        seen.set(key, (seen.get(key) ?? 0) + 1);
        ws();
        i++; // the colon
        value(at === '' ? key : `${at}.${key}`);
        ws();
        if (text[i++] === '}') break;
      }
      for (const [key, count] of seen) if (count > 1) out.push({ at, key, count });
    } else if (ch === '[') {
      i++;
      ws();
      if (text[i] === ']') {
        i++;
        return;
      }
      for (let k = 0; ; k++) {
        value(`${at}[${k}]`);
        ws();
        if (text[i++] === ']') break;
      }
    } else if (ch === '"') str();
    else while (i < text.length && !',]} \t\n\r'.includes(text[i])) i++;
  };
  value('');
  return out;
}
