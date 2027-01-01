import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { ENVIRONMENT_SPEC, EnvironmentError, readEnvironmentSchedule } from '@rig-c/core/environment';
import { PartsError } from './errors.ts';

/** The refusal of a schedule `check --environment` names: rigc's reader's sentence, or rigc render's, verbatim. */
export const ENVIRONMENT_RULE = 'CHECK_ENVIRONMENT';

/** What `check.json` records of the schedule under `--environment`: provenance, not a bar. */
export interface CheckEnvironment {
  /** The path as the command line gave it — never resolved, so the record holds no directory the caller did not type. */
  path: string;
  /** The sha256 of the file's bytes as read, the bytes rigc's reader read. */
  sha256: string;
  /** How many steps rigc's reader read off it. */
  steps: number;
}

export function environmentRefused(given: string, sentence: string): PartsError {
  return new PartsError([{ code: ENVIRONMENT_RULE, object: given, detail: sentence }]);
}

/**
 * `--environment <file>` read once, before anything is built (issue #538): the file's bytes hashed and handed to
 * rig-c's own reader, `readEnvironmentSchedule` (`@rig-c/core/environment`), which refuses every malformed schedule
 * — a `spec` other than {@link ENVIRONMENT_SPEC}, a key it does not read, no step, a `t` that is not finite, at or
 * above 0 and after the step before, a `wind` or `gravity` that is not a pair of finite numbers, a step that changes
 * nothing — by entry, field, the value found and the value required. Nothing here reads the schedule's meaning: its
 * sentence is carried as {@link ENVIRONMENT_RULE}'s detail, verbatim, and a path with no file at it is worded as
 * `rigc render --environment` words it. What a well-formed schedule cannot do to this rig — move a rig with no
 * physics constraint, change a half no constraint answers, fall after the last frame drawn — is rigc render's to
 * refuse, and `check` carries that sentence the same way.
 */
export function readCheckEnvironment(given: string): CheckEnvironment {
  const path = resolve(given);
  let bytes: Buffer;
  try {
    if (!statSync(path, { throwIfNoEntry: false })?.isFile()) {
      throw environmentRefused(given, `--environment ${given}: nothing at ${path} — it takes a schedule file { "spec": "${ENVIRONMENT_SPEC}", "steps": [...] }`);
    }
    bytes = readFileSync(path);
  } catch (err) {
    if (err instanceof PartsError) throw err;
    throw environmentRefused(given, `--environment ${given}: not readable — ${(err as Error).message}`);
  }
  try {
    const steps = readEnvironmentSchedule(bytes.toString('utf8'), given);
    return { path: given, sha256: createHash('sha256').update(bytes).digest('hex'), steps: steps.length };
  } catch (err) {
    if (err instanceof EnvironmentError) throw environmentRefused(given, err.message);
    throw err;
  }
}

/** The line `check` prints under `--environment`, beside rigc's identity: which schedule, by path and digest, and which renders it poses. */
export function environmentLine(env: CheckEnvironment): string {
  return `environment: ${env.path}, ${ENVIRONMENT_SPEC}, ${env.steps} step(s), sha256 ${env.sha256.slice(0, 16)} — every render a bar or a warning reads with the physics on is posed under it; the physics-off, setup-pose and loop renders are not`;
}
