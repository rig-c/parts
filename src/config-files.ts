import { existsSync, readFileSync } from 'node:fs';
import { type Check, isPlainObject, type Json } from './config-check.ts';
import { repeatedKeys } from './config-json.ts';
import { SHA256_PATTERN } from './editreceipt.ts';
import { refuseIfAny } from './errors.ts';
import { type OccluderDeclaration, occluderFileProblems } from './occluders.ts';

/** The file's bytes as read and as parsed JSON, or a refusal naming why not. Every loader reads through it. */
export function readConfigBytes(path: string): { raw: Json; bytes: Buffer } {
  if (!existsSync(path)) refuseIfAny([{ code: 'CONFIG_FILE_PRESENT', object: path, detail: 'no such file' }]);
  const bytes = readFileSync(path);
  const text = bytes.toString('utf8');
  let raw: Json;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    refuseIfAny([{ code: 'CONFIG_IS_JSON', object: path, detail: `does not parse as JSON: ${(err as Error).message}` }]);
  }
  // Check the original spelling before the last occurrence silently wins.
  refuseIfAny(repeatedKeys(text).map(({ at, key, count }) => ({
    code: 'CONFIG_KEY_UNIQUE',
    object: at === '' ? 'config' : `config.${at}`,
    detail: `names ${JSON.stringify(key)} ${count} times in ${path}; each key must occur once — JSON keeps only the last value`,
  })));
  return { raw, bytes };
}

/** The file as parsed JSON, or a refusal naming why not. */
export function readConfigFile(path: string): Json {
  return readConfigBytes(path).raw;
}

/** The occluder files, at the doors that know the config's directory but read the plan elsewhere. */
export function checkOccluderFiles(c: Check, assemble: Json, base: string | null): void {
  if (base === null || !isPlainObject(assemble) || !Array.isArray(assemble.occluders)) return;
  const declarations = (assemble.occluders as Json[]).flatMap((d): OccluderDeclaration[] => {
    if (!isPlainObject(d) || typeof d.image !== 'string' || d.image === '' || typeof d.sha256 !== 'string' || !SHA256_PATTERN.test(d.sha256)) return [];
    const plate = 'plate' in d && typeof d.plate === 'string' && d.plate !== '' ? { plate: d.plate } : {};
    return [{ image: d.image, sha256: d.sha256, under: [], rgb_within: 0, ...plate }];
  });
  c.problems.push(...occluderFileProblems(declarations, base));
}
