import { join } from 'node:path';

/**
 * A {@link treeDiff} normaliser for two builds from two config files (issue #607): `check/check.json`'s `config`
 * record names the config each build read, by path and digest, so it differs by construction. The config record
 * itself is held where it is the claim (BU210–BU212).
 */
function withoutConfigRecord(bytes: Buffer, file: string): Buffer {
  if (file !== join('check', 'check.json')) return bytes;
  const { config: _record, ...rest } = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
  return Buffer.from(JSON.stringify(rest, null, 1));
}

export { withoutConfigRecord };
